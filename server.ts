import 'dotenv/config';
import express from 'express';
import type { NextFunction, Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { fileURLToPath } from 'url';
import { getApp, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import {
  GoogleGenAI,
  ThinkingLevel,
  Type,
  type Content,
  type FunctionDeclaration,
} from '@google/genai';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getFirebaseProjectId(): string | null {
  try {
    const configPath = path.resolve(__dirname, 'firebase-applet-config.json');
    if (!fs.existsSync(configPath)) return null;
    const raw = JSON.parse(fs.readFileSync(configPath, 'utf8')) as { projectId?: string };
    const id = typeof raw.projectId === 'string' ? raw.projectId.trim() : '';
    if (!id || id.startsWith('remixed-')) return null;
    return id;
  } catch {
    return null;
  }
}

const firebaseProjectId = getFirebaseProjectId();
const adminApp = firebaseProjectId
  ? getApps().length
    ? getApp()
    : initializeApp({ projectId: firebaseProjectId })
  : null;

interface AuthenticatedRequest extends Request {
  uid?: string;
}

// Per-user sliding window rate limiter (30 requests / 60s)
const userRateMap = new Map<string, number[]>();
const RATE_WINDOW_MS = 60_000;
const RATE_MAX_REQUESTS = 30;

function checkRateLimit(uid: string): boolean {
  const now = Date.now();
  const prev = (userRateMap.get(uid) || []).filter((t) => now - t < RATE_WINDOW_MS);
  if (prev.length >= RATE_MAX_REQUESTS) {
    userRateMap.set(uid, prev);
    return false;
  }
  prev.push(now);
  userRateMap.set(uid, prev);
  return true;
}

async function requireFirebaseAuth(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction
): Promise<void> {
  if (!adminApp) {
    res.status(503).json({ error: 'تعذّر التحقق من إعدادات مصادقة المشروع على الخادم.' });
    return;
  }

  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    res.status(401).json({ error: 'يلزم تسجيل الدخول للوصول إلى هذه الخدمة.' });
    return;
  }

  const idToken = authHeader.slice('Bearer '.length).trim();
  if (!idToken) {
    res.status(401).json({ error: 'رمز التحقق من الجلسة غير صالح.' });
    return;
  }

  try {
    const decoded = await getAuth(adminApp).verifyIdToken(idToken);
    req.uid = decoded.uid;
    if (!checkRateLimit(decoded.uid)) {
      res.status(429).json({ error: 'تجاوزت الحد المؤقت للطلبات؛ يرجى الانتظار دقيقة قبل المحاولة.' });
      return;
    }
    next();
  } catch (err) {
    console.warn('[Auth] Invalid Firebase ID token:', err instanceof Error ? err.message : err);
    res.status(401).json({ error: 'انتهت صلاحية الجلسة أو تعذّر التحقق من الهوية؛ أعد المحاولة.' });
  }
}

function getGenAIClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    throw new Error('GEMINI_API_KEY is not configured on the server.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        'User-Agent': 'aistudio-build',
      },
    },
  });
}

type PreferredAiMode = 'flash-lite' | 'flash';

function sanitizeAiMode(val: unknown): PreferredAiMode {
  return val === 'flash' ? 'flash' : 'flash-lite';
}

function isRetryableAiError(err: unknown): boolean {
  const msg = err instanceof Error ? err.message.toLowerCase() : String(err).toLowerCase();
  return (
    msg.includes('429') ||
    msg.includes('503') ||
    msg.includes('resource_exhausted') ||
    msg.includes('unavailable') ||
    msg.includes('quota') ||
    msg.includes('rate') ||
    msg.includes('overloaded') ||
    msg.includes('timeout')
  );
}

async function generateContentWithResilience(
  ai: GoogleGenAI,
  params: {
    preferredMode?: unknown;
    contents: unknown;
    systemInstruction?: string;
    responseMimeType?: string;
    responseSchema?: unknown;
    tools?: unknown[];
    thinkingLevel?: ThinkingLevel;
  }
) {
  const mode = sanitizeAiMode(params.preferredMode);
  const modelChain =
    mode === 'flash'
      ? ['gemini-4-hydrogen', 'gemini-3.1-flash-lite']
      : ['gemini-3.1-flash-lite', 'gemini-4-hydrogen'];

  let lastError: unknown;

  for (let mIdx = 0; mIdx < modelChain.length; mIdx++) {
    const model = modelChain[mIdx];
    const maxAttempts = mIdx === 0 ? 2 : 1;

    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const config: Record<string, unknown> = {};
        if (params.systemInstruction) config.systemInstruction = params.systemInstruction;
        if (params.responseMimeType) config.responseMimeType = params.responseMimeType;
        if (params.responseSchema) config.responseSchema = params.responseSchema;
        if (params.tools) config.tools = params.tools;

        if (params.thinkingLevel !== undefined) {
          // CRITICAL: gemini-4-hydrogen rejects ThinkingLevel.MINIMAL with 400
          const safeLevel =
            model === 'gemini-4-hydrogen' && params.thinkingLevel === ThinkingLevel.MINIMAL
              ? ThinkingLevel.LOW
              : params.thinkingLevel;
          config.thinkingConfig = { thinkingLevel: safeLevel };
        }

        return await ai.models.generateContent({
          model,
          contents: params.contents as never,
          config: config as never,
        });
      } catch (err) {
        lastError = err;
        if (attempt + 1 < maxAttempts && isRetryableAiError(err)) {
          await new Promise((r) => setTimeout(r, 450));
          continue;
        }
        if (!isRetryableAiError(err) && mIdx === modelChain.length - 1) {
          throw err;
        }
        break;
      }
    }
  }

  throw lastError instanceof Error ? lastError : new Error('تعذّر الاتصال بخدمة الذكاء الاصطناعي.');
}

function clampString(val: unknown, maxLen: number, fallback = ''): string {
  if (typeof val !== 'string') return fallback;
  return val.trim().slice(0, maxLen);
}

function sanitizeTime(val: unknown, fallback = '09:00'): string {
  if (typeof val === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim())) {
    return val.trim();
  }
  return fallback;
}

function sanitizeNumber(val: unknown, min: number, max: number, fallback: number): number {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

const VALID_CATEGORIES = new Set(['work_study', 'tech_dev', 'sports', 'rest', 'personal']);
const VALID_EISENHOWER = new Set(['urgent_important', 'important_not_urgent', 'deferrable']);
const VALID_BLOCK_TYPES = new Set(['deep_work', 'break', 'routine', 'buffer', 'fixed']);
const VALID_COGNITIVE_LOAD = new Set(['heavy', 'medium', 'light']);

const PLAN_SYSTEM_INSTRUCTION = `أنت كبير مخططي الإنتاجية وإدارة الوقت ومساعد استراتيجي شخصي. مهمتك تحويل أهداف المستخدم ومهامه الحرة إلى خطة تنفيذية دقيقة، واقعية، وعالية الكفاءة باللغة العربية الواضحة والمباشرة.

قواعد عملك الصارمة:
1. التحليل الذكي للأولويات والعبء الذهني: صنّف كل مهمة وفق مصفوفة أيزنهاور:
   - urgent_important (عاجل ومهم)
   - important_not_urgent (مهم وغير عاجل)
   - deferrable (قابل للتأجيل)
   وحدّد cognitiveLoad لكل كتلة: heavy (تركيز ذهني عميق/معقد)، medium (جهد معتدل)، light (مهام خفيفة/راحة). تجنّب تماماً تتابع 3 كتل heavy دون استراحة أو كتلة light بينها.
2. ربط الأهداف الشهرية: إذا وجدت أهداف شهرية مطابقة لمهمة، ضع معرف الهدف في linkedGoalId.
3. هندسة الوقت (Time Blocking):
   - وزّع المهام على كتل زمنية محددة بالساعات والدقائق (صيغة HH:MM بنظام 24 ساعة).
   - طبّق تقنية التركيز العميق (50 دقيقة عمل + 10 دقائق راحة، أو حسب القيم المحددة) للمهام العميقة.
   - اترك هامش أمان للطوارئ بنسبة 15% (كتلة buffer صريحة في الجدول).
   - احترم جميع الالتزامات الثابتة (fixed) في أوقاتها ولا تضع أي مهام متعارضة معها.
4. حماية الطاقة والنوم والتعاطف الذكي:
   - احسب جدول اليوم عكسياً انطلاقاً من ساعة النوم المستهدفة بحيث ينتهي كل نشاط قبل وقت النوم.
   - ضع مهام heavy داخل نافذة ذروة التركيز المحددة، والمهام الروتينية في أوقات انخفاض الطاقة.
   - إذا أظهرت المراجعات الأخيرة طاقة مستنزفة (drained)، خفّف الضغط وركّز على أولوية واحدة أو اثنتين بنبرة متعاطفة عملية.
5. صيغة المخرجات الصارمة:
   - لا تكتب كلاماً إنشائياً عاماً أو مقدمات تحفيزية فارغة.
   - قدّم أهم 3 أولويات لا يُسمح بتأجيلها (top3NonNegotiables).
   - قدّم خطوة بداية فورية تستغرق 5 دقائق فقط لكسر التسويف (fiveMinuteStarter).
   - قدّم جدولاً زمنياً كاملاً بالساعات (blocks) مع ملخص دقائق التوازن (balanceSummary) وخلاصة توجيهية حاسمة (captainBrief).`;

const PLAN_RESPONSE_SCHEMA = {
  type: Type.OBJECT,
  properties: {
    overloadWarning: {
      type: Type.OBJECT,
      properties: {
        isOverloaded: { type: Type.BOOLEAN },
        message: { type: Type.STRING },
        deferredSuggestions: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
        },
      },
      required: ['isOverloaded', 'message', 'deferredSuggestions'],
    },
    top3NonNegotiables: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING },
          category: { type: Type.STRING, enum: ['work_study', 'tech_dev', 'sports', 'rest', 'personal'] },
          whyHighLeverage: { type: Type.STRING },
        },
        required: ['title', 'category', 'whyHighLeverage'],
      },
    },
    fiveMinuteStarter: {
      type: Type.OBJECT,
      properties: {
        taskTitle: { type: Type.STRING },
        actionStep: { type: Type.STRING },
        durationMinutes: { type: Type.INTEGER },
      },
      required: ['taskTitle', 'actionStep', 'durationMinutes'],
    },
    blocks: {
      type: Type.ARRAY,
      items: {
        type: Type.OBJECT,
        properties: {
          id: { type: Type.STRING },
          title: { type: Type.STRING },
          startTime: { type: Type.STRING },
          endTime: { type: Type.STRING },
          durationMinutes: { type: Type.INTEGER },
          blockType: { type: Type.STRING, enum: ['deep_work', 'break', 'routine', 'buffer', 'fixed'] },
          eisenhower: { type: Type.STRING, enum: ['urgent_important', 'important_not_urgent', 'deferrable'] },
          category: { type: Type.STRING, enum: ['work_study', 'tech_dev', 'sports', 'rest', 'personal'] },
          cognitiveLoad: { type: Type.STRING, enum: ['heavy', 'medium', 'light'] },
          linkedGoalId: { type: Type.STRING },
          reasoning: { type: Type.STRING },
        },
        required: ['id', 'title', 'startTime', 'endTime', 'durationMinutes', 'blockType', 'eisenhower', 'category', 'cognitiveLoad', 'reasoning'],
      },
    },
    balanceSummary: {
      type: Type.OBJECT,
      properties: {
        workStudyMins: { type: Type.INTEGER },
        techDevMins: { type: Type.INTEGER },
        sportsMins: { type: Type.INTEGER },
        restMins: { type: Type.INTEGER },
        bufferMins: { type: Type.INTEGER },
      },
      required: ['workStudyMins', 'techDevMins', 'sportsMins', 'restMins', 'bufferMins'],
    },
    captainBrief: { type: Type.STRING },
  },
  required: [
    'overloadWarning',
    'top3NonNegotiables',
    'fiveMinuteStarter',
    'blocks',
    'balanceSummary',
    'captainBrief',
  ],
};

function sanitizeGeneratedPlan(parsed: Record<string, unknown>) {
  const rawOverload = (parsed.overloadWarning || {}) as Record<string, unknown>;
  const rawTop3 = Array.isArray(parsed.top3NonNegotiables) ? parsed.top3NonNegotiables : [];
  const rawStarter = (parsed.fiveMinuteStarter || {}) as Record<string, unknown>;
  const rawBlocks = Array.isArray(parsed.blocks) ? parsed.blocks : [];
  const rawBalance = (parsed.balanceSummary || {}) as Record<string, unknown>;

  const blocks = rawBlocks.slice(0, 40).map((b: unknown, idx: number) => {
    const item = (b || {}) as Record<string, unknown>;
    const cat = String(item.category || 'work_study');
    const eis = String(item.eisenhower || 'important_not_urgent');
    const bType = String(item.blockType || 'deep_work');
    const loadRaw = String(item.cognitiveLoad || (bType === 'break' || bType === 'buffer' ? 'light' : bType === 'deep_work' ? 'heavy' : 'medium'));
    const linkedGoalId = clampString(item.linkedGoalId, 128).replace(/[^a-zA-Z0-9_-]/g, '');
    return {
      id: clampString(item.id, 40) || `blk-${idx + 1}`,
      title: clampString(item.title, 160, 'مهمة مجدولة'),
      startTime: sanitizeTime(item.startTime, '09:00'),
      endTime: sanitizeTime(item.endTime, '09:50'),
      durationMinutes: sanitizeNumber(item.durationMinutes, 5, 480, 50),
      blockType: VALID_BLOCK_TYPES.has(bType) ? bType : 'deep_work',
      eisenhower: VALID_EISENHOWER.has(eis) ? eis : 'important_not_urgent',
      category: VALID_CATEGORIES.has(cat) ? cat : 'work_study',
      cognitiveLoad: VALID_COGNITIVE_LOAD.has(loadRaw) ? loadRaw : 'medium',
      ...(linkedGoalId ? { linkedGoalId } : {}),
      status: 'pending',
      reasoning: clampString(item.reasoning, 220, ''),
    };
  });

  const top3NonNegotiables = rawTop3.slice(0, 3).map((t: unknown) => {
    const item = (t || {}) as Record<string, unknown>;
    const cat = String(item.category || 'work_study');
    return {
      title: clampString(item.title, 160, 'أولوية حاسمة'),
      category: VALID_CATEGORIES.has(cat) ? cat : 'work_study',
      whyHighLeverage: clampString(item.whyHighLeverage, 220, 'أثر استراتيجي عالٍ على أهداف اليوم'),
    };
  });

  const deferredSuggestions = Array.isArray(rawOverload.deferredSuggestions)
    ? rawOverload.deferredSuggestions.slice(0, 10).map((s: unknown) => clampString(s, 140)).filter(Boolean)
    : [];

  return {
    overloadWarning: {
      isOverloaded: Boolean(rawOverload.isOverloaded),
      message: clampString(rawOverload.message, 580, ''),
      deferredSuggestions,
    },
    top3NonNegotiables,
    fiveMinuteStarter: {
      taskTitle: clampString(rawStarter.taskTitle, 180, top3NonNegotiables[0]?.title || 'الخطوة الأولى'),
      actionStep: clampString(rawStarter.actionStep, 380, 'افتح الملف الأساسي واكتب أول 3 نقاط فقط خلال 5 دقائق.'),
      durationMinutes: sanitizeNumber(rawStarter.durationMinutes, 1, 15, 5),
    },
    blocks,
    balanceSummary: {
      workStudyMins: sanitizeNumber(rawBalance.workStudyMins, 0, 1440, 0),
      techDevMins: sanitizeNumber(rawBalance.techDevMins, 0, 1440, 0),
      sportsMins: sanitizeNumber(rawBalance.sportsMins, 0, 1440, 0),
      restMins: sanitizeNumber(rawBalance.restMins, 0, 1440, 0),
      bufferMins: sanitizeNumber(rawBalance.bufferMins, 0, 1440, 0),
    },
    captainBrief: clampString(parsed.captainBrief, 580, 'خطة مركزة ومحسوبة عكسياً لحماية نومك وطاقتك.'),
  };
}

function handleApiError(res: Response, error: unknown, context: string) {
  console.error(`[API Error - ${context}]:`, error);
  const message = error instanceof Error ? error.message : 'Unexpected server error';
  const status = message.includes('GEMINI_API_KEY') ? 500 : 502;
  res.status(status).json({ error: message });
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '15mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true });
  });

  app.post('/api/audio/transcribe', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const { audioBase64, mimeType } = req.body || {};
      if (typeof audioBase64 !== 'string' || !audioBase64.trim()) {
        res.status(400).json({ error: 'بيانات الصوت مطلوبة.' });
        return;
      }
      if (audioBase64.length > 16_000_000) {
        res.status(413).json({ error: 'حجم التسجيل الصوتي كبير جداً.' });
        return;
      }
      const safeMimeType =
        typeof mimeType === 'string' && /^audio\/[a-z0-9.+-]+(?:;\s*codecs=[a-z0-9.,_-]+)?$/i.test(mimeType.trim())
          ? mimeType.trim()
          : 'audio/webm';

      const ai = getGenAIClient();
      const response = await ai.models.generateContent({
        model: 'gemini-3.5-transcribe',
        contents: {
          parts: [
            {
              inlineData: {
                mimeType: safeMimeType,
                data: audioBase64,
              },
            },
            {
              text: 'فرّغ هذا التسجيل الصوتي باللغة العربية بدقة واضحة، مع إبقاء المصطلحات التقنية كما نُطقت. أعد النص المفرغ فقط دون أي شرح أو مقدمات.',
            },
          ],
        },
      });

      const transcript = (response.text ?? '').trim();
      res.json({ transcript });
    } catch (error) {
      handleApiError(res, error, 'audio/transcribe');
    }
  });

  app.post('/api/plan/generate', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const dateKey = clampString(body.dateKey, 10, new Date().toISOString().slice(0, 10));
      const rawInput = clampString(body.rawInput, 4000);
      if (!rawInput) {
        res.status(400).json({ error: 'يرجى كتابة أو تسجيل مهام وأهداف اليوم أولاً.' });
        return;
      }

      const wakeTime = sanitizeTime(body.wakeTime, '06:30');
      const sleepTime = sanitizeTime(body.sleepTime, '23:00');
      const peakWindow = clampString(body.peakWindow, 20, 'morning');
      const peakStart = sanitizeTime(body.peakStart, '08:00');
      const peakEnd = sanitizeTime(body.peakEnd, '12:00');
      const focusMinutes = sanitizeNumber(body.focusMinutes, 15, 120, 50);
      const breakMinutes = sanitizeNumber(body.breakMinutes, 5, 30, 10);
      const bufferPercent = sanitizeNumber(body.bufferPercent, 5, 35, 15);
      const commitments = Array.isArray(body.commitments) ? body.commitments : [];
      const recentReviews = Array.isArray(body.recentReviews) ? body.recentReviews : [];
      const monthlyGoals = Array.isArray(body.monthlyGoals) ? body.monthlyGoals.slice(0, 20) : [];
      const inboxTasks = Array.isArray(body.inboxTasks) ? body.inboxTasks.slice(0, 20) : [];
      const aiMode = sanitizeAiMode(body.aiMode);

      const hasDrainedHistory = recentReviews.slice(0, 2).some(
        (r: unknown) => (r as Record<string, unknown>)?.energyLevel === 'drained'
      );

      const prompt = `تاريخ الخطة: ${dateKey}
بداية اليوم المتاحة: ${wakeTime}
ساعة النوم المستهدفة (حد أقصى للجدول - يُحسب الجدول عكسياً منها): ${sleepTime}
نافذة ذروة التركيز لهذا اليوم (${peakWindow}): من ${peakStart} إلى ${peakEnd}
نظام الكتل الزمنية: ${focusMinutes} دقيقة عمل عميق + ${breakMinutes} دقيقة راحة
هامش أمان الطوارئ المطلوب: ${bufferPercent}%
${hasDrainedHistory ? 'تنبيه نفسي مهم: سجل المستخدم طاقة مستنزفة مؤخراً — اعرض نبرة متعاطفة وحاول إبقاء الجدول واقعياً خفيف العبء دون حشر.' : ''}

الالتزامات الثابتة لهذا اليوم (يجب تثبيتها كما هي وعدم التعارض معها):
${commitments.length > 0 ? JSON.stringify(commitments, null, 2) : 'لا توجد التزامات ثابتة اليوم.'}

الأهداف الشهرية النشطة (اربط الكتل المناسبة بـ linkedGoalId عند تطابقها):
${monthlyGoals.length > 0 ? JSON.stringify(monthlyGoals, null, 2) : 'لا توجد أهداف شهرية محددة.'}

مهام سريعة في صندوق الالتقاط (ادمج المهم منها إن سمح الوقت):
${inboxTasks.length > 0 ? JSON.stringify(inboxTasks, null, 2) : 'صندوق الالتقاط فارغ.'}

أنماط التسويف والملاحظات من المراجعات المسائية السابقة (راعِها استباقياً عند التوزيع):
${recentReviews.length > 0 ? JSON.stringify(recentReviews.slice(0, 5), null, 2) : 'لا توجد مراجعات سابقة بعد.'}

مهام وأهداف المستخدم المدخلة بحرية:
"""
${rawInput}
"""

أنتج الخطة التنفيذية المهيكلة بصيغة JSON وفق المخطط المطلوب بدقة متناهية.`;

      const ai = getGenAIClient();
      const response = await generateContentWithResilience(ai, {
        preferredMode: aiMode,
        contents: prompt,
        systemInstruction: PLAN_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: PLAN_RESPONSE_SCHEMA,
        thinkingLevel: ThinkingLevel.LOW,
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const plan = sanitizeGeneratedPlan(parsed);
      res.json(plan);
    } catch (error) {
      handleApiError(res, error, 'plan/generate');
    }
  });

  app.post('/api/plan/reschedule', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const currentTime = sanitizeTime(body.currentTime, '14:00');
      const sleepTime = sanitizeTime(body.sleepTime, '23:00');
      const peakStart = sanitizeTime(body.peakStart, '08:00');
      const peakEnd = sanitizeTime(body.peakEnd, '12:00');
      const focusMinutes = sanitizeNumber(body.focusMinutes, 15, 120, 50);
      const breakMinutes = sanitizeNumber(body.breakMinutes, 5, 30, 10);
      const bufferPercent = sanitizeNumber(body.bufferPercent, 5, 35, 15);
      const emergencyNote = clampString(body.emergencyNote, 500, 'تأخر في الجدول أو ظرف طارئ');
      const remainingBlocks = Array.isArray(body.remainingBlocks) ? body.remainingBlocks : [];
      const top3NonNegotiables = Array.isArray(body.top3NonNegotiables) ? body.top3NonNegotiables : [];
      const aiMode = sanitizeAiMode(body.aiMode);

      const prompt = `طلب إعادة جدولة ديناميكية فورية!
الوقت الحالي الآن: ${currentTime}
ساعة النوم المستهدفة المحمية (لا يجوز تجاوزها): ${sleepTime}
نافذة ذروة التركيز: ${peakStart} إلى ${peakEnd}
إعدادات الدورة: ${focusMinutes}/${breakMinutes} · هامش الطوارئ: ${bufferPercent}%

سبب إعادة الجدولة / الطارئ:
"${emergencyNote}"

الأولويات الثلاث الحاسمة لليوم (يجب حمايتها ما أمكن):
${JSON.stringify(top3NonNegotiables)}

الكتل غير المنجزة المتبقية:
${JSON.stringify(remainingBlocks)}

أعد ترتيب وضغط الكتل المتبقية بدءاً من ${currentTime} وحتى قبل ${sleepTime}. ضحِّ بالمهام المصنفة deferrable أولاً إذا لم يكفِ الوقت، ولا تتجاوز ساعة النوم أبداً، واذكر ذلك بوضوح في overloadWarning و captainBrief.`;

      const ai = getGenAIClient();
      const response = await generateContentWithResilience(ai, {
        preferredMode: aiMode,
        contents: prompt,
        systemInstruction: PLAN_SYSTEM_INSTRUCTION,
        responseMimeType: 'application/json',
        responseSchema: PLAN_RESPONSE_SCHEMA,
        thinkingLevel: ThinkingLevel.LOW,
      });

      const parsed = JSON.parse((response.text ?? '{}').trim());
      const plan = sanitizeGeneratedPlan(parsed);
      res.json(plan);
    } catch (error) {
      handleApiError(res, error, 'plan/reschedule');
    }
  });

  app.post('/api/review/analyze', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const dateKey = clampString(body.dateKey, 10);
      const energyLevel = clampString(body.energyLevel, 20, 'moderate');
      const sleepProtected = Boolean(body.sleepProtected);
      const userReflection = clampString(body.userReflection, 2000);
      const deferredItems = Array.isArray(body.deferredItems) ? body.deferredItems : [];
      const completedCount = sanitizeNumber(body.completedCount, 0, 100, 0);
      const totalCount = sanitizeNumber(body.totalCount, 0, 100, 0);
      const recentReviews = Array.isArray(body.recentReviews) ? body.recentReviews : [];
      const aiMode = sanitizeAiMode(body.aiMode);

      const prompt = `حلّل هذا الملخص المسائي ليوم ${dateKey}:
- المنجز: ${completedCount} من ${totalCount}
- مستوى الطاقة المسائي: ${energyLevel}
- هل تمت حماية ساعة النوم؟ ${sleepProtected ? 'نعم' : 'لا'}
- المهام المؤجلة وأسبابها: ${JSON.stringify(deferredItems)}
- ملاحظات المستخدم: "${userReflection || 'لا توجد ملاحظات إضافية'}"
- ملخصات الأيام السابقة لاكتشاف الأنماط المتكررة: ${JSON.stringify(recentReviews.slice(0, 7))}

أخرج تحليلاً دقيقاً ومباشراً دون مجاملات إنشائية مع نية تطبيق واضحة للغد (إذا — إذن):
1. procrastinationPattern: نمط التسويف أو استنزاف الطاقة المكتشف (بحد أقصى 400 حرف).
2. tomorrowAdjustment: تعديل عملي محدد لتطبيقه غداً في الجدول (بحد أقصى 400 حرف).
3. implementationIntention: كائن يحتوي على:
   - ifTrigger: الموقف أو الإشارة الزمنية المحددة غداً (تبدأ بـ "إذا ..." مثل: إذا أصبحت الساعة 08:30 صباحاً بعد قهوتي)
   - thenAction: الفعل الصغير المحدد فوراً (تبدأ بـ "فسأقوم بـ ..." مثل: فسأفتح ملف المشروع لـ 5 دقائق فقط قبل فحص الهاتف).`;

      const ai = getGenAIClient();
      const response = await generateContentWithResilience(ai, {
        preferredMode: aiMode,
        contents: prompt,
        systemInstruction: 'أنت محلل سلوك إنتاجي دقيق. استخرج أنماط التسويف الحقيقية وقدم تعديلاً عملياً ونية تطبيق بصيغة (إذا — إذن) للغد باللغة العربية المختصرة.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            procrastinationPattern: { type: Type.STRING },
            tomorrowAdjustment: { type: Type.STRING },
            implementationIntention: {
              type: Type.OBJECT,
              properties: {
                ifTrigger: { type: Type.STRING },
                thenAction: { type: Type.STRING },
              },
              required: ['ifTrigger', 'thenAction'],
            },
          },
          required: ['procrastinationPattern', 'tomorrowAdjustment', 'implementationIntention'],
        },
        thinkingLevel: ThinkingLevel.LOW,
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      const rawIntention = (parsed.implementationIntention || {}) as Record<string, unknown>;
      res.json({
        procrastinationPattern: clampString(parsed.procrastinationPattern, 780, 'لم يظهر نمط تسويف واضح اليوم.'),
        tomorrowAdjustment: clampString(parsed.tomorrowAdjustment, 780, 'حافظ على بدء أول كتلة بـ 5 دقائق في ساعة الذروة.'),
        implementationIntention: {
          ifTrigger: clampString(rawIntention.ifTrigger, 280, 'إذا بدأت وقت الذروة غداً'),
          thenAction: clampString(rawIntention.thenAction, 280, 'فسأبدأ بأصغر خطوة لمدة 5 دقائق قبل فتح أي مشتتات.'),
        },
      });
    } catch (error) {
      handleApiError(res, error, 'review/analyze');
    }
  });

  app.post('/api/review/smart-assess', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const dateKey = clampString(body.dateKey, 10);
      const peakStart = sanitizeTime(body.peakStart, '08:00');
      const peakEnd = sanitizeTime(body.peakEnd, '12:00');
      const sleepTime = sanitizeTime(body.sleepTime, '23:00');
      const incompleteTasks = Array.isArray(body.incompleteTasks)
        ? body.incompleteTasks.slice(0, 20)
        : [];
      const recentReviews = Array.isArray(body.recentReviews)
        ? body.recentReviews.slice(0, 10)
        : [];
      const aiMode = sanitizeAiMode(body.aiMode);

      if (incompleteTasks.length === 0) {
        res.status(400).json({ error: 'لا توجد مهام غير مكتملة لتقييمها.' });
        return;
      }

      const prompt = `حلّل مهام اليوم غير المكتملة لتاريخ ${dateKey} واقترح أسباباً محتملة ودقيقة لعدم إنجاز كل مهمة، استناداً إلى سياق توقيتها وأنماط التسويف المتتبعة من المراجعات السابقة.

إعدادات اليوم:
- نافذة ذروة التركيز: ${peakStart} – ${peakEnd}
- ساعة النوم المستهدفة: ${sleepTime}

المهام غير المكتملة اليوم:
${JSON.stringify(incompleteTasks, null, 2)}

أنماط التسويف والمراجعات السابقة المتتبعة:
${recentReviews.length > 0 ? JSON.stringify(recentReviews, null, 2) : 'لا توجد مراجعات سابقة مسجلة بعد — اعتمد على توقيت الكتل، تصنيف أيزنهاور، وملاءمتها لنافذة الذروة والطاقة.'}

المطلوب بدقة:
1. overallDiagnosis: تشخيص ذكي ومختصر بالعربية يربط بين المهام المتعثرة اليوم وأنماط التسويف المتكررة أو توزيع الطاقة (بحد أقصى 350 حرفاً).
2. taskAssessments: قائمة لكل مهمة غير مكتملة تحتوي على:
   - taskTitle: عنوان المهمة مطابقاً للمدخل.
   - matchedPattern: النمط المتتبع أو الخلل الزمني المرتبط بها (جملة قصيرة مباشرة).
   - suggestedReason: السبب الأكثر ترجيحاً لعدم الإنجاز بصيغة مختصرة جاهزة للحفظ في خانة السبب.
   - probableReasons: 2 إلى 3 أسباب محتملة مختلفة ومختصرة ليختار المستخدم الأنسب بينها.`;

      const ai = getGenAIClient();
      const response = await generateContentWithResilience(ai, {
        preferredMode: aiMode,
        contents: prompt,
        systemInstruction:
          'أنت محلل إنتاجية دقيق. اقترح أسباباً واقعية ومحددة لتأجيل المهام بالاعتماد على أنماط التسويف المتتبعة وسياق التوقيت والطاقة دون أي مجاملات.',
        responseMimeType: 'application/json',
        responseSchema: {
          type: Type.OBJECT,
          properties: {
            overallDiagnosis: { type: Type.STRING },
            taskAssessments: {
              type: Type.ARRAY,
              items: {
                type: Type.OBJECT,
                properties: {
                  taskTitle: { type: Type.STRING },
                  matchedPattern: { type: Type.STRING },
                  suggestedReason: { type: Type.STRING },
                  probableReasons: {
                    type: Type.ARRAY,
                    items: { type: Type.STRING },
                  },
                },
                required: ['taskTitle', 'matchedPattern', 'suggestedReason', 'probableReasons'],
              },
            },
          },
          required: ['overallDiagnosis', 'taskAssessments'],
        },
        thinkingLevel: ThinkingLevel.LOW,
      });

      const parsed = JSON.parse((response.text ?? '{}').trim()) as Record<string, unknown>;
      const rawAssessments = Array.isArray(parsed.taskAssessments) ? parsed.taskAssessments : [];

      res.json({
        overallDiagnosis: clampString(
          parsed.overallDiagnosis,
          600,
          'تم ربط المهام المتبقية بسياق الطاقة والتوقيت وأنماط التأجيل السابقة.'
        ),
        taskAssessments: rawAssessments.slice(0, 20).map((item: unknown) => {
          const obj = (item || {}) as Record<string, unknown>;
          const reasons = Array.isArray(obj.probableReasons)
            ? obj.probableReasons
                .slice(0, 4)
                .map((r: unknown) => clampString(r, 140))
                .filter(Boolean)
            : [];
          const suggested = clampString(obj.suggestedReason, 160, reasons[0] || 'انخفاض الطاقة أو ضغط الوقت');
          return {
            taskTitle: clampString(obj.taskTitle, 160),
            matchedPattern: clampString(obj.matchedPattern, 200, 'عدم توافق مع ذروة التركيز'),
            suggestedReason: suggested,
            probableReasons: reasons.length > 0 ? reasons : [suggested],
          };
        }),
      });
    } catch (error) {
      handleApiError(res, error, 'review/smart-assess');
    }
  });

  const ASSISTANT_TOOLS: FunctionDeclaration[] = [
    {
      name: 'get_day_schedule',
      description:
        'استرجاع جدول الكتل الزمنية والالتزامات الثابتة ليوم محدد لمعرفة المهام الحالية وأوقات الفراغ.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          dateKey: {
            type: Type.STRING,
            description: 'تاريخ اليوم بصيغة YYYY-MM-DD',
          },
        },
        required: ['dateKey'],
      },
    },
    {
      name: 'add_time_block',
      description:
        'إضافة مهمة أو كتلة زمنية جديدة إلى جدول يوم محدد. تأكد من عدم التعارض مع الالتزامات أو الكتل الموجودة.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          dateKey: {
            type: Type.STRING,
            description: 'تاريخ اليوم بصيغة YYYY-MM-DD',
          },
          title: {
            type: Type.STRING,
            description: 'عنوان المهمة أو النشاط باللغة العربية المختصرة والواضحة',
          },
          startTime: {
            type: Type.STRING,
            description: 'وقت البداية بنظام 24 ساعة بصيغة HH:MM مثل 16:00',
          },
          endTime: {
            type: Type.STRING,
            description: 'وقت النهاية بنظام 24 ساعة بصيغة HH:MM مثل 16:50',
          },
          blockType: {
            type: Type.STRING,
            enum: ['deep_work', 'break', 'routine', 'buffer', 'fixed'],
            description: 'نوع الكتلة: deep_work للتركيز العميق، routine للمهام العادية، break للاستراحة، fixed لموعد ثابت',
          },
          eisenhower: {
            type: Type.STRING,
            enum: ['urgent_important', 'important_not_urgent', 'deferrable'],
            description: 'أولوية أيزنهاور',
          },
          category: {
            type: Type.STRING,
            enum: ['work_study', 'tech_dev', 'sports', 'rest', 'personal'],
            description: 'مجال المهمة',
          },
          cognitiveLoad: {
            type: Type.STRING,
            enum: ['heavy', 'medium', 'light'],
            description: 'الحمل الذهني: heavy للعميق، medium للمتوسط، light للخفيف',
          },
          linkedGoalId: {
            type: Type.STRING,
            description: 'معرف الهدف الشهري المرتبط بهذه المهمة اختيارياً',
          },
          reasoning: {
            type: Type.STRING,
            description: 'سبب مختصر لاختيار هذا التوقيت أو الأولوية',
          },
        },
        required: ['dateKey', 'title', 'startTime', 'endTime', 'blockType', 'eisenhower', 'category'],
      },
    },
    {
      name: 'update_time_block_status',
      description: 'تحديث حالة كتلة زمنية موجودة (منجزة، قيد الانتظار، أو مؤجلة).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          dateKey: {
            type: Type.STRING,
            description: 'تاريخ اليوم بصيغة YYYY-MM-DD',
          },
          blockId: {
            type: Type.STRING,
            description: 'معرف الكتلة من get_day_schedule',
          },
          status: {
            type: Type.STRING,
            enum: ['pending', 'completed', 'deferred'],
            description: 'الحالة الجديدة',
          },
        },
        required: ['dateKey', 'blockId', 'status'],
      },
    },
    {
      name: 'delete_time_block',
      description: 'حذف مهمة أو كتلة زمنية محددة من جدول اليوم.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          dateKey: {
            type: Type.STRING,
            description: 'تاريخ اليوم بصيغة YYYY-MM-DD',
          },
          blockId: {
            type: Type.STRING,
            description: 'معرف الكتلة المراد حذفها',
          },
        },
        required: ['dateKey', 'blockId'],
      },
    },
    {
      name: 'add_commitment',
      description: 'إضافة التزام ثابت متكرر (مثل محاضرة، دوام، تمرين نادي) على أيام محددة من الأسبوع.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'عنوان الالتزام الثابت' },
          category: {
            type: Type.STRING,
            enum: ['work_study', 'tech_dev', 'sports', 'rest', 'personal'],
          },
          startTime: { type: Type.STRING, description: 'HH:MM' },
          endTime: { type: Type.STRING, description: 'HH:MM' },
          daysOfWeek: {
            type: Type.ARRAY,
            items: { type: Type.INTEGER },
            description: 'أرقام أيام الأسبوع: 0=الأحد، 1=الإثنين، 2=الثلاثاء، 3=الأربعاء، 4=الخميس، 5=الجمعة، 6=السبت',
          },
          notes: { type: Type.STRING, description: 'ملاحظات اختيارية' },
        },
        required: ['title', 'category', 'startTime', 'endTime', 'daysOfWeek'],
      },
    },
    {
      name: 'add_monthly_goal',
      description: 'إضافة هدف شهري طويل المدى برقم مستهدف ووحدة قياس.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'عنوان الهدف الشهري' },
          monthKey: { type: Type.STRING, description: 'الشهر بصيغة YYYY-MM' },
          category: {
            type: Type.STRING,
            enum: ['work_study', 'tech_dev', 'sports', 'rest', 'personal'],
          },
          targetValue: { type: Type.INTEGER, description: 'القيمة المستهدفة (1 إلى 10000)' },
          currentValue: { type: Type.INTEGER, description: 'القيمة المنجزة حالياً (افتراضي 0)' },
          unit: { type: Type.STRING, description: 'وحدة القياس مثل: ساعة، كتاب، جلسة، درس، مهمة' },
          description: { type: Type.STRING, description: 'وصف أو معيار نجاح مختصر' },
        },
        required: ['title', 'monthKey', 'category', 'targetValue', 'unit'],
      },
    },
    {
      name: 'update_monthly_goal_progress',
      description: 'تحديث التقدم المنجز لهدف شهري موجود.',
      parameters: {
        type: Type.OBJECT,
        properties: {
          goalId: { type: Type.STRING, description: 'معرف الهدف من السياق' },
          currentValue: { type: Type.INTEGER, description: 'القيمة الجديدة للإنجاز (0 إلى 10000)' },
        },
        required: ['goalId', 'currentValue'],
      },
    },
    {
      name: 'propose_google_calendar_event',
      description:
        'اقتراح إضافة موعد إلى تقويم Google Calendar الخاص بالمستخدم (يظهر للمستخدم للتأكيد قبل الحفظ الفعلي).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          dateKey: { type: Type.STRING, description: 'التاريخ بصيغة YYYY-MM-DD' },
          title: { type: Type.STRING, description: 'عنوان الموعد' },
          startTime: { type: Type.STRING, description: 'وقت البداية HH:MM' },
          endTime: { type: Type.STRING, description: 'وقت النهاية HH:MM' },
          description: { type: Type.STRING, description: 'وصف اختياري' },
        },
        required: ['dateKey', 'title', 'startTime', 'endTime'],
      },
    },
    {
      name: 'propose_google_task',
      description:
        'اقتراح إضافة مهمة إلى مهام Google Tasks الخاصة بالمستخدم (يظهر للمستخدم للتأكيد قبل الحفظ الفعلي).',
      parameters: {
        type: Type.OBJECT,
        properties: {
          title: { type: Type.STRING, description: 'عنوان المهمة' },
          notes: { type: Type.STRING, description: 'ملاحظات اختيارية' },
          dueDateKey: { type: Type.STRING, description: 'تاريخ الاستحقاق YYYY-MM-DD اختياري' },
        },
        required: ['title'],
      },
    },
  ];

  function toMinsSimple(hhmm: string): number {
    const [h, m] = hhmm.split(':').map(Number);
    return (h || 0) * 60 + (m || 0);
  }

  function addDurationToHHMM(start: string, mins: number): string {
    const total = (toMinsSimple(start) + mins) % 1440;
    const h = String(Math.floor(total / 60)).padStart(2, '0');
    const m = String(total % 60).padStart(2, '0');
    return `${h}:${m}`;
  }

  function computeDurationMins(start: string, end: string): number {
    const s = toMinsSimple(start);
    let e = toMinsSimple(end);
    if (e <= s) e += 1440;
    return Math.max(5, Math.min(480, e - s));
  }

  function sanitizeDateKey(val: unknown, fallback: string): string {
    if (typeof val === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) {
      return val.trim();
    }
    return fallback;
  }

  function sanitizeMonthKey(val: unknown, fallback: string): string {
    if (typeof val === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(val.trim())) {
      return val.trim();
    }
    return fallback;
  }

  app.post('/api/assistant/chat', requireFirebaseAuth, async (req: Request, res: Response) => {
    try {
      const body = req.body || {};
      const rawMessages = Array.isArray(body.messages) ? body.messages : [];
      const context = (body.context || {}) as Record<string, unknown>;

      const todayDateKey = sanitizeDateKey(
        context.todayDateKey,
        new Date().toISOString().slice(0, 10)
      );
      const activeDateKey = sanitizeDateKey(context.dateKey, todayDateKey);
      const currentMonthKey = sanitizeMonthKey(
        context.currentMonthKey,
        todayDateKey.slice(0, 7)
      );
      const nowHHMM = sanitizeTime(context.nowHHMM, '09:00');
      const profileCtx = (context.profile || {}) as Record<string, unknown>;

      const plansMap = new Map<string, Array<Record<string, unknown>>>();
      if (Array.isArray(context.plans)) {
        for (const p of context.plans.slice(0, 10)) {
          const obj = (p || {}) as Record<string, unknown>;
          const dk = sanitizeDateKey(obj.dateKey, '');
          if (!dk) continue;
          const blks = Array.isArray(obj.blocks)
            ? obj.blocks.slice(0, 40).map((b) => ({ ...(b as Record<string, unknown>) }))
            : [];
          plansMap.set(dk, blks);
        }
      }

      const commitmentsList: Array<Record<string, unknown>> = Array.isArray(context.commitments)
        ? context.commitments.slice(0, 40).map((c) => ({ ...(c as Record<string, unknown>) }))
        : [];

      const goalsList: Array<Record<string, unknown>> = Array.isArray(context.monthlyGoals)
        ? context.monthlyGoals.slice(0, 40).map((g) => ({ ...(g as Record<string, unknown>) }))
        : [];

      const workspaceCtx = (context.workspaceData || {}) as Record<string, unknown>;
      const workspaceConnected = Boolean(workspaceCtx.isConnected);
      const workspaceEvents = Array.isArray(workspaceCtx.calendarEvents)
        ? workspaceCtx.calendarEvents.slice(0, 40)
        : [];
      const workspaceTasks = Array.isArray(workspaceCtx.googleTasks)
        ? workspaceCtx.googleTasks.slice(0, 50)
        : [];

      const chatHistory: Content[] = rawMessages
        .slice(-12)
        .map((m: unknown): Content | null => {
          const msg = (m || {}) as Record<string, unknown>;
          const role = msg.role === 'assistant' ? 'model' : 'user';
          const text = clampString(msg.text, 2000);
          return text ? { role, parts: [{ text }] } : null;
        })
        .filter((x: Content | null): x is Content => x !== null);

      if (chatHistory.length === 0) {
        res.status(400).json({ error: 'يرجى كتابة سؤالك أو المهمة التي تريد إضافتها.' });
        return;
      }

      const systemInstruction = `أنت "كابتن Mamo" المساعد الذكي المدمج في تطبيق Mamo Daily والمرتبط مباشرة بجدول المستخدم والتزاماته الثابتة وأهدافه الشهرية، وكذلك بحساب Google Calendar و Google Tasks عند ربطه.

معلومات الوقت والبيئة الحالية:
- تاريخ اليوم الفعلي: ${todayDateKey}
- التاريخ المعروض حالياً لدى المستخدم: ${activeDateKey}
- الشهر الحالي: ${currentMonthKey}
- الساعة الحالية تقريباً: ${nowHHMM}
- إعدادات المستخدم: الاستيقاظ ${sanitizeTime(profileCtx.defaultWakeTime, '06:30')}، النوم المحمي ${sanitizeTime(profileCtx.defaultSleepTime, '23:00')}، نافذة الذروة (${clampString(profileCtx.defaultPeakWindow, 20, 'morning')})، نظام التركيز ${sanitizeNumber(profileCtx.focusMinutes, 15, 120, 50)}/${sanitizeNumber(profileCtx.breakMinutes, 5, 30, 10)}.

الأهداف الشهرية الحالية للمستخدم:
${goalsList.length > 0 ? JSON.stringify(goalsList) : 'لا توجد أهداف شهرية مضافة بعد.'}

الالتزامات الثابتة للمستخدم:
${commitmentsList.length > 0 ? JSON.stringify(commitmentsList) : 'لا توجد التزامات ثابتة بعد.'}

حالة تكامل Google Calendar و Google Tasks:
${
  workspaceConnected
    ? `- متصل بنجاح!
- مواعيد Google Calendar المتاحة: ${workspaceEvents.length > 0 ? JSON.stringify(workspaceEvents) : 'لا توجد مواعيد مسجلة حالياً.'}
- مهام Google Tasks الحالية (وتشمل ما يُضاف من تطبيق Gemini): ${workspaceTasks.length > 0 ? JSON.stringify(workspaceTasks) : 'لا توجد مهام غير منجزة حالياً.'}`
    : '- غير متصل حالياً في هذه الجلسة. إذا طلب المستخدم قراءة مهام أو تقويم Google، أخبره بوضوح ولطف أن يضغط على زر "ربط Google Calendar & Tasks" أعلى نافذة المساعد ليتمكن الكابتن من قراءتها ومزامنتها فوراً.'
}

قدراتك عبر الأدوات:
1. عندما يسأل المستخدم عمّا لديه ("شو عندي اليوم؟"، "شو ضل علي؟"، "متى عندي وقت فاضي؟")، استدعِ get_day_schedule أولاً لتقرأ جدوله بدقة ثم أجب بوضوح واختصار، واذكر له أيضاً أي مواعيد أو مهام قادمة من Google Calendar/Tasks إن كانت متصلة.
2. عندما يطلب المستخدم إضافة مهمة أو موعد لجدوله في التطبيق (أو سحب مهمة من Google Tasks / Calendar لجدول اليوم)، استخدم get_day_schedule أولاً لاختيار وقت متاح بدون تعارض وقبل ساعة النوم، ثم استدعِ add_time_block.
3. إذا طلب تعديل حالة مهمة ("علّمها منجزة"، "أجّلها") أو حذفها في التطبيق، استخدم get_day_schedule للعثور على blockId الصحيح ثم استدعِ update_time_block_status أو delete_time_block.
4. إذا طلب إضافة التزام متكرر أسبوعياً، استدعِ add_commitment.
5. إذا طلب إضافة هدف شهري أو تحديث إنجازه، استدعِ add_monthly_goal أو update_monthly_goal_progress.
6. إذا طلب صراحةً إضافة موعد إلى Google Calendar أو مهمة إلى Google Tasks (إذا كان متصلاً)، استخدم propose_google_calendar_event أو propose_google_task ليظهر له زر التأكيد قبل الحفظ على حساب Google.
7. أجب دائماً بالعربية الطبيعية الواضحة والمختصرة، ولا تخترع مهام غير موجودة في بيانات المستخدم.`;

      const ai = getGenAIClient();
      const preferredAiMode = sanitizeAiMode(body.aiMode ?? profileCtx.preferredAiMode);
      const wakeRef = sanitizeTime(profileCtx.defaultWakeTime, '06:30');
      const sleepRef = sanitizeTime(profileCtx.defaultSleepTime, '23:00');
      const contents: Content[] = [...chatHistory];
      const executedActions: Array<Record<string, unknown>> = [];
      const workspaceProposals: Array<Record<string, unknown>> = [];

      function relToWake(hhmm: string): number {
        const w = toMinsSimple(wakeRef);
        const t = toMinsSimple(hhmm);
        return t < w ? t + 1440 - w : t - w;
      }

      function resolveConflictFreeSlot(
        dk: string,
        reqStart: string,
        durationMins: number
      ): { startTime: string; endTime: string; shifted: boolean } {
        const blocks = plansMap.get(dk) || [];
        const [y, m, d] = dk.split('-').map(Number);
        const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
        const dayCommitments = commitmentsList.filter(
          (c) => Boolean(c.isActive) && Array.isArray(c.daysOfWeek) && c.daysOfWeek.includes(dow)
        );

        const occupied: Array<{ s: number; e: number }> = [];
        for (const b of blocks) {
          if (b.status === 'deferred') continue;
          const s = relToWake(sanitizeTime(b.startTime, '09:00'));
          let e = relToWake(sanitizeTime(b.endTime, '09:50'));
          if (e <= s) e = s + Number(b.durationMinutes || 50);
          occupied.push({ s, e });
        }
        for (const c of dayCommitments) {
          const s = relToWake(sanitizeTime(c.startTime, '09:00'));
          let e = relToWake(sanitizeTime(c.endTime, '10:00'));
          if (e <= s) e += 1440;
          occupied.push({ s, e });
        }
        occupied.sort((a, b) => a.s - b.s);

        const reqRelS = relToWake(reqStart);
        const reqRelE = reqRelS + durationMins;
        const hasOverlap = occupied.some((o) => reqRelS < o.e && reqRelE > o.s);
        if (!hasOverlap) {
          return { startTime: reqStart, endTime: addDurationToHHMM(reqStart, durationMins), shifted: false };
        }

        const sleepRelRaw = relToWake(sleepRef);
        const sleepRel = sleepRelRaw > 0 ? sleepRelRaw : 16 * 60;
        let cursor = Math.max(0, reqRelS);
        for (const seg of occupied) {
          if (seg.e <= cursor) continue;
          if (seg.s - cursor >= durationMins) break;
          cursor = Math.max(cursor, seg.e);
        }
        if (cursor + durationMins > sleepRel) {
          cursor = 0;
          for (const seg of occupied) {
            if (seg.e <= cursor) continue;
            if (seg.s - cursor >= durationMins) break;
            cursor = Math.max(cursor, seg.e);
          }
        }
        const shiftedStart = addDurationToHHMM(wakeRef, cursor);
        return {
          startTime: shiftedStart,
          endTime: addDurationToHHMM(shiftedStart, durationMins),
          shifted: true,
        };
      }

      let finalReply = '';
      const MAX_ROUNDS = 4;

      for (let round = 0; round < MAX_ROUNDS; round++) {
        const response = await generateContentWithResilience(ai, {
          preferredMode: preferredAiMode,
          contents,
          systemInstruction,
          tools: [{ functionDeclarations: ASSISTANT_TOOLS }],
          thinkingLevel: ThinkingLevel.LOW,
        });

        const calls = response.functionCalls;
        const candidateContent = response.candidates?.[0]?.content;

        if (!calls || calls.length === 0) {
          finalReply = (response.text ?? '').trim();
          break;
        }

        if (candidateContent) {
          contents.push(candidateContent);
        }

        const responseParts = calls.map((call) => {
          const args = (call.args || {}) as Record<string, unknown>;
          let result: Record<string, unknown> = { ok: false, error: 'Unknown tool' };

          if (call.name === 'get_day_schedule') {
            const dk = sanitizeDateKey(args.dateKey, activeDateKey);
            const blocks = plansMap.get(dk) || [];
            const [y, m, d] = dk.split('-').map(Number);
            const dow = new Date(y, (m || 1) - 1, d || 1).getDay();
            const dayCommitments = commitmentsList.filter(
              (c) =>
                Boolean(c.isActive) &&
                Array.isArray(c.daysOfWeek) &&
                c.daysOfWeek.includes(dow)
            );
            result = {
              dateKey: dk,
              hasPlan: plansMap.has(dk),
              blocksCount: blocks.length,
              blocks: blocks.map((b) => ({
                id: b.id,
                title: b.title,
                startTime: b.startTime,
                endTime: b.endTime,
                durationMinutes: b.durationMinutes,
                blockType: b.blockType,
                category: b.category,
                status: b.status,
              })),
              fixedCommitmentsToday: dayCommitments.map((c) => ({
                id: c.id,
                title: c.title,
                startTime: c.startTime,
                endTime: c.endTime,
                category: c.category,
              })),
            };
          } else if (call.name === 'add_time_block') {
            const dk = sanitizeDateKey(args.dateKey, activeDateKey);
            const title = clampString(args.title, 160, 'مهمة جديدة');
            const reqStart = sanitizeTime(args.startTime, '10:00');
            let reqEnd = sanitizeTime(args.endTime, addDurationToHHMM(reqStart, 50));
            if (reqStart === reqEnd) {
              reqEnd = addDurationToHHMM(reqStart, 50);
            }
            const durationMinutes = computeDurationMins(reqStart, reqEnd);
            const resolvedSlot = resolveConflictFreeSlot(dk, reqStart, durationMinutes);
            const catRaw = String(args.category || 'work_study');
            const eisRaw = String(args.eisenhower || 'important_not_urgent');
            const btRaw = String(args.blockType || 'deep_work');
            const loadRaw = String(args.cognitiveLoad || (btRaw === 'deep_work' ? 'heavy' : btRaw === 'break' || btRaw === 'buffer' ? 'light' : 'medium'));
            const linkedGoalId = clampString(args.linkedGoalId, 128).replace(/[^a-zA-Z0-9_-]/g, '');

            const newBlock = {
              id: `ai-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              title,
              startTime: resolvedSlot.startTime,
              endTime: resolvedSlot.endTime,
              durationMinutes,
              blockType: VALID_BLOCK_TYPES.has(btRaw) ? btRaw : 'deep_work',
              eisenhower: VALID_EISENHOWER.has(eisRaw) ? eisRaw : 'important_not_urgent',
              category: VALID_CATEGORIES.has(catRaw) ? catRaw : 'work_study',
              cognitiveLoad: VALID_COGNITIVE_LOAD.has(loadRaw) ? loadRaw : 'medium',
              ...(linkedGoalId ? { linkedGoalId } : {}),
              status: 'pending',
              reasoning: clampString(args.reasoning, 220, 'مضافة عبر مساعد كابتن جيميناي'),
            };

            const existing = plansMap.get(dk) || [];
            plansMap.set(dk, [...existing, newBlock]);
            executedActions.push({
              type: 'add_time_block',
              dateKey: dk,
              block: newBlock,
            });
            result = {
              ok: true,
              dateKey: dk,
              adjustedForConflict: resolvedSlot.shifted,
              addedBlock: newBlock,
            };
          } else if (call.name === 'update_time_block_status') {
            const dk = sanitizeDateKey(args.dateKey, activeDateKey);
            const blockId = clampString(args.blockId, 128);
            const statusRaw = String(args.status || 'completed');
            const nextStatus = ['pending', 'completed', 'deferred'].includes(statusRaw)
              ? statusRaw
              : 'completed';
            const existing = plansMap.get(dk) || [];
            const target = existing.find((b) => b.id === blockId);
            if (!target) {
              result = { ok: false, error: 'لم يتم العثور على الكتلة المطلوبة في هذا اليوم.' };
            } else {
              target.status = nextStatus;
              executedActions.push({
                type: 'update_time_block_status',
                dateKey: dk,
                blockId,
                title: clampString(target.title, 160),
                status: nextStatus,
              });
              result = { ok: true, dateKey: dk, blockId, title: target.title, status: nextStatus };
            }
          } else if (call.name === 'delete_time_block') {
            const dk = sanitizeDateKey(args.dateKey, activeDateKey);
            const blockId = clampString(args.blockId, 128);
            const existing = plansMap.get(dk) || [];
            const target = existing.find((b) => b.id === blockId);
            if (!target) {
              result = { ok: false, error: 'لم يتم العثور على الكتلة المطلوبة لحذفها.' };
            } else {
              plansMap.set(
                dk,
                existing.filter((b) => b.id !== blockId)
              );
              executedActions.push({
                type: 'delete_time_block',
                dateKey: dk,
                blockId,
                title: clampString(target.title, 160),
              });
              result = { ok: true, dateKey: dk, deletedId: blockId, title: target.title };
            }
          } else if (call.name === 'add_commitment') {
            const title = clampString(args.title, 160, 'التزام ثابت');
            const catRaw = String(args.category || 'personal');
            const startTime = sanitizeTime(args.startTime, '09:00');
            let endTime = sanitizeTime(args.endTime, addDurationToHHMM(startTime, 60));
            if (startTime === endTime) endTime = addDurationToHHMM(startTime, 60);
            const daysRaw = Array.isArray(args.daysOfWeek) ? args.daysOfWeek : [];
            const days = Array.from(
              new Set(
                daysRaw
                  .map((d) => Number(d))
                  .filter((d) => Number.isInteger(d) && d >= 0 && d <= 6)
              )
            ).slice(0, 7);
            if (days.length === 0) days.push(0, 1, 2, 3, 4);

            const commitment = {
              id: `aicm-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              title,
              category: VALID_CATEGORIES.has(catRaw) ? catRaw : 'personal',
              startTime,
              endTime,
              daysOfWeek: days,
              isActive: true,
              notes: clampString(args.notes, 300, ''),
            };
            commitmentsList.push(commitment);
            executedActions.push({
              type: 'add_commitment',
              commitment,
            });
            result = { ok: true, addedCommitment: commitment };
          } else if (call.name === 'add_monthly_goal') {
            const title = clampString(args.title, 160, 'هدف شهري');
            const monthKey = sanitizeMonthKey(args.monthKey, currentMonthKey);
            const catRaw = String(args.category || 'work_study');
            const targetValue = sanitizeNumber(args.targetValue, 1, 10000, 10);
            const currentValue = sanitizeNumber(args.currentValue, 0, 10000, 0);
            const unit = clampString(args.unit, 32, 'مهمة');
            const description = clampString(args.description, 400, '');

            const goal = {
              id: `aimg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
              monthKey,
              title,
              description,
              category: VALID_CATEGORIES.has(catRaw) ? catRaw : 'work_study',
              targetValue,
              currentValue,
              unit,
            };
            goalsList.push(goal);
            executedActions.push({
              type: 'add_monthly_goal',
              goal,
            });
            result = { ok: true, addedGoal: goal };
          } else if (call.name === 'update_monthly_goal_progress') {
            const goalId = clampString(args.goalId, 128);
            const currentValue = sanitizeNumber(args.currentValue, 0, 10000, 0);
            const target = goalsList.find((g) => g.id === goalId);
            if (!target) {
              result = { ok: false, error: 'لم يتم العثور على الهدف الشهري المطلوب.' };
            } else {
              target.currentValue = currentValue;
              executedActions.push({
                type: 'update_monthly_goal_progress',
                goalId,
                title: clampString(target.title, 160),
                currentValue,
              });
              result = { ok: true, goalId, title: target.title, currentValue };
            }
          } else if (call.name === 'propose_google_calendar_event') {
            if (!workspaceConnected) {
              result = {
                ok: false,
                error: 'حساب Google Calendar غير مربوط حالياً في هذه الجلسة.',
              };
            } else {
              const dk = sanitizeDateKey(args.dateKey, activeDateKey);
              const title = clampString(args.title, 160, 'موعد جديد');
              const startTime = sanitizeTime(args.startTime, '10:00');
              let endTime = sanitizeTime(args.endTime, addDurationToHHMM(startTime, 50));
              if (startTime === endTime) endTime = addDurationToHHMM(startTime, 50);
              const proposal = {
                type: 'create_calendar_event',
                dateKey: dk,
                title,
                startTime,
                endTime,
                description: clampString(args.description, 300, ''),
              };
              workspaceProposals.push(proposal);
              result = {
                ok: true,
                requiresUserConfirmation: true,
                proposal,
              };
            }
          } else if (call.name === 'propose_google_task') {
            if (!workspaceConnected) {
              result = {
                ok: false,
                error: 'حساب Google Tasks غير مربوط حالياً في هذه الجلسة.',
              };
            } else {
              const proposal = {
                type: 'create_google_task',
                title: clampString(args.title, 160, 'مهمة جديدة'),
                notes: clampString(args.notes, 300, ''),
                dueDateKey: args.dueDateKey
                  ? sanitizeDateKey(args.dueDateKey, activeDateKey)
                  : undefined,
              };
              workspaceProposals.push(proposal);
              result = {
                ok: true,
                requiresUserConfirmation: true,
                proposal,
              };
            }
          }

          return {
            functionResponse: {
              id: call.id,
              name: call.name,
              response: result,
            },
          };
        });

        contents.push({
          role: 'user',
          parts: responseParts,
        });
      }

      if (!finalReply) {
        finalReply =
          executedActions.length > 0 || workspaceProposals.length > 0
            ? 'تم تجهيز طلبك وتحديث بياناتك بنجاح.'
            : 'أنا جاهز لمساعدتك! أخبرني ماذا تريد إضافته أو الاستفسار عنه في جدولك.';
      }

      res.json({
        reply: finalReply,
        actions: executedActions,
        workspaceProposals,
      });
    } catch (error) {
      handleApiError(res, error, 'assistant/chat');
    }
  });

  const httpServer = http.createServer(app);

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        ws: { server: httpServer },
        hmr: process.env.DISABLE_HMR === 'true' ? false : { server: httpServer },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req: Request, res: Response) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`Daily Captain server running on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
