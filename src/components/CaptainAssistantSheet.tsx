import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ArrowUpLeft,
  Bot,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  Layers,
  Loader2,
  RefreshCw,
  RotateCcw,
  Send,
  ShieldCheck,
  Sparkles,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  getWorkspaceTokenRemainingMinutes,
  isWorkspaceTokenExpiringSoon,
  signInWithGoogleWorkspace,
  subscribeWorkspaceToken,
} from '../firebase';
import {
  createCalendarEvent,
  createGoogleTask,
  fetchCalendarEventsForDate,
  fetchGoogleTasks,
  WorkspaceAuthExpiredError,
} from '../services/googleWorkspaceService';
import {
  logClassroomAssistantActivity,
  saveAssistantChat,
  subscribeAssistantChat,
} from '../services/firestoreService';
import type {
  AssistantAction,
  AssistantChatMessage,
  Commitment,
  DailyPlan,
  MonthlyGoal,
  UserProfile,
  WorkspaceCalendarEvent,
  WorkspaceMutationProposal,
  WorkspaceTaskItem,
} from '../types';
import { authFetch } from '../utils/authFetch';
import {
  BLOCK_STATUS_LABELS,
  formatArabicDateLabel,
  getCurrentHHMM,
  getCurrentMonthKey,
  getTodayDateKey,
} from '../utils/labels';
import { VoiceInputButton } from './VoiceInputButton';

interface CaptainAssistantSheetProps {
  isOpen: boolean;
  onClose: () => void;
  uid: string;
  dateKey: string;
  profile: UserProfile;
  currentPlan: DailyPlan | null;
  plans: DailyPlan[];
  commitments: Commitment[];
  monthlyGoals: MonthlyGoal[];
  onExecuteActions: (actions: AssistantAction[]) => Promise<void>;
  onNavigateToAction: (action: AssistantAction) => void;
  onOpenWorkspaceSync?: () => void;
}

const STARTER_PROMPTS = [
  'شو عندي اليوم وشو أوقات فراغي؟',
  'شو عندي بمهام وتقويم Google اليوم؟ اسحبها لجدولي',
  'أضف مهمة مراجعة البريد لمدة 30 دقيقة في وقت مناسب اليوم',
  'أضف هدف شهري قراءة 3 كتب هذا الشهر',
];

function createMessageId(): string {
  return `msg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
}

function describeAction(action: AssistantAction): {
  title: string;
  meta: string;
  icon: typeof CalendarPlus;
  accentClass: string;
} {
  switch (action.type) {
    case 'add_time_block':
      return {
        title: `تمت إضافة: ${action.block.title}`,
        meta: `${formatArabicDateLabel(action.dateKey)} · ${action.block.startTime}–${action.block.endTime}`,
        icon: CalendarPlus,
        accentClass: 'text-emerald-700 dark:text-[#14F1B8]',
      };
    case 'update_time_block_status':
      return {
        title: `تحديث الحالة: ${action.title}`,
        meta: `${formatArabicDateLabel(action.dateKey)} · ${BLOCK_STATUS_LABELS[action.status]}`,
        icon: CheckCircle2,
        accentClass: 'text-sky-700 dark:text-[#38BDF8]',
      };
    case 'delete_time_block':
      return {
        title: `تم حذف: ${action.title}`,
        meta: formatArabicDateLabel(action.dateKey),
        icon: Trash2,
        accentClass: 'text-amber-700 dark:text-[#FBBF24]',
      };
    case 'add_commitment':
      return {
        title: `التزام ثابت: ${action.commitment.title}`,
        meta: `${action.commitment.startTime}–${action.commitment.endTime}`,
        icon: Layers,
        accentClass: 'text-emerald-700 dark:text-[#14F1B8]',
      };
    case 'add_monthly_goal':
      return {
        title: `هدف شهري: ${action.goal.title}`,
        meta: `${action.goal.targetValue} ${action.goal.unit}`,
        icon: Target,
        accentClass: 'text-sky-700 dark:text-[#38BDF8]',
      };
    case 'update_monthly_goal_progress':
      return {
        title: `تحديث الهدف: ${action.title}`,
        meta: `الإنجاز الحالي: ${action.currentValue}`,
        icon: Target,
        accentClass: 'text-emerald-700 dark:text-[#14F1B8]',
      };
  }
}

export function CaptainAssistantSheet({
  isOpen,
  onClose,
  uid,
  dateKey,
  profile,
  currentPlan,
  plans,
  commitments,
  monthlyGoals,
  onExecuteActions,
  onNavigateToAction,
  onOpenWorkspaceSync,
}: CaptainAssistantSheetProps) {
  const [messages, setMessages] = useState<AssistantChatMessage[]>([]);
  const [input, setInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [workspaceToken, setWorkspaceToken] = useState<string | null>(() =>
    getWorkspaceAccessToken()
  );
  const [connectingWorkspace, setConnectingWorkspace] = useState(false);
  const [loadingWorkspace, setLoadingWorkspace] = useState(false);
  const [workspaceEvents, setWorkspaceEvents] = useState<WorkspaceCalendarEvent[]>([]);
  const [workspaceTasks, setWorkspaceTasks] = useState<WorkspaceTaskItem[]>([]);
  const [proposalStates, setProposalStates] = useState<
    Record<string, 'confirmed' | 'dismissed' | 'saving'>
  >({});

  const [tokenRemainingMins, setTokenRemainingMins] = useState<number | null>(() =>
    getWorkspaceTokenRemainingMinutes()
  );

  const endOfMessagesRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);
  const loadingRef = useRef(false);
  loadingRef.current = loading;

  useEffect(() => {
    return subscribeWorkspaceToken((tok) => {
      setWorkspaceToken(tok);
      setTokenRemainingMins(getWorkspaceTokenRemainingMinutes());
    });
  }, []);

  useEffect(() => {
    if (!isOpen || !workspaceToken) return;
    setTokenRemainingMins(getWorkspaceTokenRemainingMinutes());
    const id = window.setInterval(() => {
      setTokenRemainingMins(getWorkspaceTokenRemainingMinutes());
    }, 30000);
    return () => window.clearInterval(id);
  }, [isOpen, workspaceToken]);

  useEffect(() => {
    if (!uid || !dateKey) return;
    return subscribeAssistantChat(uid, dateKey, (persisted) => {
      if (!loadingRef.current) {
        setMessages(persisted);
      }
    });
  }, [uid, dateKey]);

  const refreshWorkspaceContext = useCallback(
    async (token: string) => {
      setLoadingWorkspace(true);
      try {
        const todayKey = getTodayDateKey();
        const eventPromises = [fetchCalendarEventsForDate(token, dateKey)];
        if (todayKey !== dateKey) {
          eventPromises.push(fetchCalendarEventsForDate(token, todayKey));
        }
        const [eventArrays, taskList] = await Promise.all([
          Promise.all(eventPromises),
          fetchGoogleTasks(token, false),
        ]);
        const mergedEvents = new Map<string, WorkspaceCalendarEvent>();
        for (const arr of eventArrays) {
          for (const ev of arr) {
            mergedEvents.set(`${ev.dateKey}:${ev.id}`, ev);
          }
        }
        setWorkspaceEvents(Array.from(mergedEvents.values()));
        setWorkspaceTasks(taskList);
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          setWorkspaceToken(null);
        }
      } finally {
        setLoadingWorkspace(false);
      }
    },
    [dateKey]
  );

  useEffect(() => {
    if (isOpen && workspaceToken) {
      refreshWorkspaceContext(workspaceToken);
    }
  }, [isOpen, workspaceToken, refreshWorkspaceContext]);

  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !loading) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, loading, onClose]);

  useEffect(() => {
    if (isOpen) {
      window.setTimeout(() => {
        inputRef.current?.focus();
      }, 60);
    }
  }, [isOpen]);

  useEffect(() => {
    endOfMessagesRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, loading]);

  if (!isOpen) return null;

  async function handleConnectWorkspace() {
    setConnectingWorkspace(true);
    setError(null);
    try {
      const res = await signInWithGoogleWorkspace();
      if (!res.accessToken) {
        throw new Error('لم يتم منح إذن الوصول لتقويم ومهام Google.');
      }
      setWorkspaceToken(res.accessToken);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر ربط Google Calendar & Tasks.');
    } finally {
      setConnectingWorkspace(false);
    }
  }

  async function handleConfirmProposal(
    key: string,
    proposal: WorkspaceMutationProposal
  ) {
    if (!workspaceToken) {
      setError('يرجى ربط حساب Google أولاً لتنفيذ هذا التعديل.');
      return;
    }
    setProposalStates((prev) => ({ ...prev, [key]: 'saving' }));
    setError(null);
    try {
      if (proposal.type === 'create_calendar_event') {
        await createCalendarEvent(workspaceToken, {
          dateKey: proposal.dateKey,
          title: proposal.title,
          startTime: proposal.startTime,
          endTime: proposal.endTime,
          description: proposal.description,
        });
      } else {
        await createGoogleTask(workspaceToken, {
          title: proposal.title,
          notes: proposal.notes,
          dueDateKey: proposal.dueDateKey,
        });
      }
      setProposalStates((prev) => ({ ...prev, [key]: 'confirmed' }));
      await refreshWorkspaceContext(workspaceToken);
    } catch (err) {
      setProposalStates((prev) => {
        const copy = { ...prev };
        delete copy[key];
        return copy;
      });
      if (err instanceof WorkspaceAuthExpiredError) {
        setWorkspaceToken(null);
      }
      setError(err instanceof Error ? err.message : 'تعذّر حفظ التعديل في Google.');
    }
  }

  function buildContextPayload() {
    const todayKey = getTodayDateKey();
    const mergedMap = new Map<string, DailyPlan>();
    if (currentPlan) {
      mergedMap.set(currentPlan.dateKey, currentPlan);
    }
    for (const p of plans) {
      if (!mergedMap.has(p.dateKey)) {
        mergedMap.set(p.dateKey, p);
      }
    }

    const orderedPlans: DailyPlan[] = [];
    const seen = new Set<string>();
    const pushIfPresent = (dk: string) => {
      const found = mergedMap.get(dk);
      if (found && !seen.has(dk)) {
        seen.add(dk);
        orderedPlans.push(found);
      }
    };

    pushIfPresent(dateKey);
    pushIfPresent(todayKey);
    for (const p of mergedMap.values()) {
      if (orderedPlans.length >= 10) break;
      if (!seen.has(p.dateKey)) {
        seen.add(p.dateKey);
        orderedPlans.push(p);
      }
    }

    return {
      todayDateKey: todayKey,
      dateKey,
      currentMonthKey: getCurrentMonthKey(),
      nowHHMM: getCurrentHHMM(),
      profile: {
        defaultWakeTime: profile.defaultWakeTime,
        defaultSleepTime: profile.defaultSleepTime,
        defaultPeakWindow: profile.defaultPeakWindow,
        focusMinutes: profile.focusMinutes,
        breakMinutes: profile.breakMinutes,
        preferredAiMode: profile.preferredAiMode || 'flash-lite',
      },
      plans: orderedPlans.map((p) => ({
        dateKey: p.dateKey,
        wakeTime: p.wakeTime,
        sleepTime: p.sleepTime,
        blocks: p.blocks,
      })),
      commitments: commitments.map((c) => ({
        id: c.id,
        title: c.title,
        category: c.category,
        startTime: c.startTime,
        endTime: c.endTime,
        daysOfWeek: c.daysOfWeek,
        isActive: c.isActive,
      })),
      monthlyGoals: monthlyGoals.map((g) => ({
        id: g.id,
        monthKey: g.monthKey,
        title: g.title,
        category: g.category,
        targetValue: g.targetValue,
        currentValue: g.currentValue,
        unit: g.unit,
      })),
      workspaceData: workspaceToken
        ? {
            isConnected: true,
            calendarEvents: workspaceEvents,
            googleTasks: workspaceTasks,
          }
        : { isConnected: false },
    };
  }

  async function sendMessage(overrideText?: string) {
    const text = (overrideText ?? input).trim();
    if (!text || loading) return;

    setError(null);
    if (!overrideText) {
      setInput('');
    }

    const userMessage: AssistantChatMessage = {
      id: createMessageId(),
      role: 'user',
      text,
    };

    const nextMessages = [...messages, userMessage];
    setMessages(nextMessages);
    setLoading(true);

    try {
      const res = await authFetch('/api/assistant/chat', {
        method: 'POST',
        body: JSON.stringify({
          aiMode: profile.preferredAiMode || 'flash-lite',
          messages: nextMessages.map((m) => ({
            role: m.role,
            text: m.text,
          })),
          context: buildContextPayload(),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر التواصل مع مساعد كابتن جيميناي.');
      }

      const actions: AssistantAction[] = Array.isArray(data.actions) ? data.actions : [];
      if (actions.length > 0) {
        await onExecuteActions(actions);
      }

      const workspaceProposals: WorkspaceMutationProposal[] = Array.isArray(
        data.workspaceProposals
      )
        ? data.workspaceProposals
        : [];

      const replyText = String(data.reply || 'تم تحديث جدولك بنجاح.');

      const assistantMessage: AssistantChatMessage = {
        id: createMessageId(),
        role: 'assistant',
        text: replyText,
        actions,
        workspaceProposals,
      };
      const finalMessages = [...nextMessages, assistantMessage];
      setMessages(finalMessages);
      saveAssistantChat(uid, dateKey, finalMessages).catch(() => {});

      if (profile.enrolledClassId) {
        const actionsSummary = actions.map((a) => {
          const desc = describeAction(a);
          return `${desc.title} (${desc.meta})`;
        });
        const trackedBlockIds = actions
          .filter(
            (a): a is Extract<AssistantAction, { type: 'add_time_block' }> =>
              a.type === 'add_time_block'
          )
          .map((a) => a.block.id);
        const targetDateKey =
          actions.find(
            (a): a is Extract<AssistantAction, { type: 'add_time_block' }> =>
              a.type === 'add_time_block'
          )?.dateKey || dateKey;

        logClassroomAssistantActivity({
          classId: profile.enrolledClassId,
          studentId: uid,
          studentName: profile.displayName,
          dateKey: targetDateKey,
          promptText: text,
          assistantReply: replyText,
          actionsSummary,
          trackedBlockIds,
        }).catch(() => {});
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'حدث خطأ أثناء تنفيذ طلبك.');
    } finally {
      setLoading(false);
    }
  }

  function handleKeyDown(e: React.KeyboardEvent<HTMLTextAreaElement>) {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      sendMessage();
    }
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 dark:bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="captain-assistant-title"
        className="w-full sm:max-w-2xl h-[90vh] sm:h-[82vh] max-h-[780px] studio-panel rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/12 dark:bg-[#14F1B8]/14 border border-emerald-500/30 dark:border-[#14F1B8]/35 flex items-center justify-center shrink-0">
              <Bot className="w-5 h-5 text-emerald-700 dark:text-[#14F1B8]" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2">
                <h2
                  id="captain-assistant-title"
                  className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
                >
                  كابتن Mamo الذكي
                </h2>
                <span className="text-[11px] font-mono-nums font-bold text-emerald-700 dark:text-[#14F1B8] px-1.5 py-0.5 rounded-md bg-emerald-500/10 dark:bg-[#14F1B8]/12">
                  {profile.preferredAiMode === 'flash' ? 'Flash' : 'Flash Lite'}
                </span>
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                يقرأ جدولك ومهام Google ويضيف المهام والالتزامات والأهداف مباشرة (محادثة اليوم محفوظة)
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {messages.length > 0 && (
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setMessages([]);
                  setError(null);
                  saveAssistantChat(uid, dateKey, []).catch(() => {});
                }}
                aria-label="محادثة جديدة"
                title="محادثة جديدة"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl studio-well text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              disabled={loading}
              onClick={onClose}
              aria-label="إغلاق المساعد الذكي"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl studio-well text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Google Calendar & Tasks Status Bar */}
        <div className="px-5 py-2.5 bg-slate-900/[0.025] dark:bg-white/[0.025] border-b border-slate-200/80 dark:border-white/[0.07] flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
          {workspaceToken ? (
            <>
              <div className="flex items-center gap-2 text-emerald-700 dark:text-[#14F1B8] font-medium">
                <Calendar className="w-3.5 h-3.5 shrink-0" />
                <span>
                  متصل بـ Google · {workspaceEvents.length} موعد و {workspaceTasks.length} مهمة
                  {tokenRemainingMins !== null && (
                    <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                      {' '}
                      · الجلسة {tokenRemainingMins} د
                    </span>
                  )}
                </span>
              </div>
              <div className="flex items-center gap-2">
                {isWorkspaceTokenExpiringSoon() && (
                  <button
                    type="button"
                    disabled={connectingWorkspace}
                    onClick={handleConnectWorkspace}
                    className="px-2.5 py-1 rounded-lg bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-[#FBBF24] font-semibold"
                  >
                    تجديد الإذن
                  </button>
                )}
                <button
                  type="button"
                  disabled={loadingWorkspace}
                  onClick={() => refreshWorkspaceContext(workspaceToken)}
                  className="px-2.5 py-1 rounded-lg studio-well text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-[#14F1B8] flex items-center gap-1"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingWorkspace ? 'animate-spin' : ''}`} />
                  <span>تحديث</span>
                </button>
                {onOpenWorkspaceSync && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenWorkspaceSync();
                    }}
                    className="px-2.5 py-1 rounded-lg studio-well text-sky-700 dark:text-[#38BDF8] font-semibold"
                  >
                    عرض الكل
                  </button>
                )}
              </div>
            </>
          ) : (
            <>
              <div className="flex items-center gap-2 text-slate-600 dark:text-slate-400">
                <Calendar className="w-3.5 h-3.5 shrink-0 text-sky-600 dark:text-[#38BDF8]" />
                <span>اربط تقويم ومهام Google ليقرأ الكابتن مهامك من Gemini الخارجي</span>
              </div>
              <button
                type="button"
                disabled={connectingWorkspace}
                onClick={handleConnectWorkspace}
                className="px-3 py-1.5 rounded-lg bg-white text-slate-900 border border-slate-300 hover:bg-slate-50 font-bold text-[11px] flex items-center gap-1.5 shadow-2xs shrink-0"
              >
                <svg className="w-3.5 h-3.5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>{connectingWorkspace ? 'جارٍ الربط...' : 'ربط Google'}</span>
              </button>
            </>
          )}
        </div>

        {profile.enrolledClassId && (
          <div className="px-5 py-2 bg-emerald-500/[0.08] dark:bg-[#14F1B8]/[0.08] border-b border-emerald-500/20 flex items-center gap-2 text-[11px] sm:text-xs text-emerald-800 dark:text-[#14F1B8] shrink-0">
            <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
            <span>
              أنت مشارك في صف <span className="font-bold">{profile.enrolledClassName || profile.enrolledClassId}</span>: يتم حفظ محادثاتك ونسبة تطبيق المهام ليراجعها معلمك تحت اسمك.
            </span>
          </div>
        )}

        {/* Messages / Empty State */}
        <div className="flex-1 overflow-y-auto px-4 sm:px-5 py-4 space-y-4">
          {messages.length === 0 ? (
            <div className="space-y-5 py-2">
              <div className="studio-well rounded-2xl p-4 sm:p-5 space-y-2">
                <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-[#14F1B8]">
                  <Sparkles className="w-4 h-4" />
                  <span>اسأل عن يومك أو اسحب مهام Google مباشرة</span>
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  يمكنك سؤالي عن مهامك المتبقية وأوقات الفراغ، أو طلب قراءة مهامك ومواعيدك من Google Calendar و Google Tasks وجدولتها داخل يومك تلقائياً.
                </p>
                <div className="flex flex-wrap items-center gap-3 pt-1 text-xs text-slate-500 dark:text-slate-400 font-mono-nums">
                  <span>اليوم المعروض: {formatArabicDateLabel(dateKey)}</span>
                  <span aria-hidden="true">·</span>
                  <span>الكتل الحالية: {currentPlan?.blocks.length ?? 0}</span>
                  <span aria-hidden="true">·</span>
                  <span>الالتزامات: {commitments.filter((c) => c.isActive).length}</span>
                  <span aria-hidden="true">·</span>
                  <span>الأهداف: {monthlyGoals.length}</span>
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-xs font-semibold text-slate-600 dark:text-slate-400">
                  جرّب إحدى هذه الأوامر السريعة:
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {STARTER_PROMPTS.map((prompt) => (
                    <button
                      key={prompt}
                      type="button"
                      disabled={loading}
                      onClick={() => sendMessage(prompt)}
                      className="text-right p-3.5 rounded-2xl studio-well hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs sm:text-[13px] font-medium text-slate-800 dark:text-slate-100 leading-relaxed transition-colors"
                    >
                      {prompt}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <div className="space-y-3.5">
              {messages.map((msg) => {
                const isUser = msg.role === 'user';
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isUser ? 'items-start' : 'items-end'}`}
                  >
                    <div
                      className={`max-w-[90%] sm:max-w-[82%] rounded-2xl px-4 py-3 text-sm leading-relaxed whitespace-pre-wrap ${
                        isUser
                          ? 'bg-emerald-600 text-white dark:bg-[#14F1B8] dark:text-[#041813] font-medium'
                          : 'studio-well text-slate-900 dark:text-slate-100'
                      }`}
                    >
                      {msg.text}
                    </div>

                    {!isUser && msg.actions && msg.actions.length > 0 && (
                      <div className="mt-2 max-w-[90%] sm:max-w-[82%] w-full space-y-1.5">
                        {msg.actions.map((action, idx) => {
                          const info = describeAction(action);
                          const ActionIcon = info.icon;
                          return (
                            <button
                              key={`${msg.id}-act-${idx}`}
                              type="button"
                              onClick={() => onNavigateToAction(action)}
                              className="w-full text-right studio-panel-quiet rounded-xl px-3.5 py-2.5 flex items-center justify-between gap-3 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 transition-colors"
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <ActionIcon className={`w-4 h-4 shrink-0 ${info.accentClass}`} />
                                <div className="min-w-0">
                                  <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                                    {info.title}
                                  </div>
                                  <div className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400 truncate">
                                    {info.meta}
                                  </div>
                                </div>
                              </div>
                              <span className={`inline-flex items-center gap-1 text-[11px] font-semibold shrink-0 ${info.accentClass}`}>
                                <span>عرض</span>
                                <ArrowUpLeft className="w-3.5 h-3.5" />
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}

                    {/* Pending Workspace Mutations Requiring Explicit User Confirmation */}
                    {!isUser && msg.workspaceProposals && msg.workspaceProposals.length > 0 && (
                      <div className="mt-2 max-w-[90%] sm:max-w-[82%] w-full space-y-2">
                        {msg.workspaceProposals.map((prop, idx) => {
                          const pKey = `${msg.id}-prop-${idx}`;
                          const status = proposalStates[pKey];
                          const isCal = prop.type === 'create_calendar_event';
                          return (
                            <div
                              key={pKey}
                              className="rounded-xl bg-amber-500/10 border border-amber-500/35 p-3.5 space-y-2.5"
                            >
                              <div className="text-xs font-bold text-slate-900 dark:text-white">
                                {isCal
                                  ? `تأكيد إضافة موعد إلى Google Calendar: ${prop.title}`
                                  : `تأكيد إضافة مهمة إلى Google Tasks: ${prop.title}`}
                              </div>
                              <div className="text-[11px] font-mono-nums text-slate-600 dark:text-slate-300">
                                {isCal
                                  ? `${prop.dateKey} · ${prop.startTime}–${prop.endTime}`
                                  : prop.dueDateKey
                                    ? `تاريخ الاستحقاق: ${prop.dueDateKey}`
                                    : 'بدون تاريخ محدد'}
                              </div>

                              {status === 'confirmed' ? (
                                <div className="text-xs font-bold text-emerald-700 dark:text-[#14F1B8] flex items-center gap-1.5">
                                  <Check className="w-3.5 h-3.5" />
                                  <span>تم الحفظ في حساب Google بنجاح</span>
                                </div>
                              ) : status === 'dismissed' ? (
                                <div className="text-xs text-slate-500">تم إلغاء الطلب</div>
                              ) : (
                                <div className="flex items-center gap-2">
                                  <button
                                    type="button"
                                    disabled={status === 'saving'}
                                    onClick={() => handleConfirmProposal(pKey, prop)}
                                    className="min-h-[34px] px-3 py-1.5 rounded-lg studio-cta text-xs font-bold disabled:opacity-50 flex items-center gap-1.5"
                                  >
                                    {status === 'saving' ? (
                                      <Loader2 className="w-3 h-3 animate-spin" />
                                    ) : (
                                      <Check className="w-3 h-3" />
                                    )}
                                    <span>تأكيد الحفظ في Google</span>
                                  </button>
                                  <button
                                    type="button"
                                    disabled={status === 'saving'}
                                    onClick={() =>
                                      setProposalStates((prev) => ({
                                        ...prev,
                                        [pKey]: 'dismissed',
                                      }))
                                    }
                                    className="min-h-[34px] px-3 py-1.5 rounded-lg studio-well text-xs font-semibold text-slate-700 dark:text-slate-300"
                                  >
                                    إلغاء
                                  </button>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}

              {loading && (
                <div className="flex justify-end">
                  <div className="studio-well rounded-2xl px-4 py-3 flex items-center gap-2.5 text-xs text-slate-600 dark:text-slate-300">
                    <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#14F1B8]" />
                    <span>كابتن Mamo يراجع جدولك وينفّذ الطلب...</span>
                  </div>
                </div>
              )}
              <div ref={endOfMessagesRef} />
            </div>
          )}
        </div>

        {/* Footer Composer */}
        <div className="px-4 sm:px-5 py-3.5 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2.5 shrink-0">
          {error && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3.5 py-2 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-end gap-2">
            <VoiceInputButton
              compact
              onTranscribed={(transcript) => {
                setInput((prev) => (prev ? `${prev.trim()} ${transcript}` : transcript));
              }}
              onError={(msg) => setError(msg)}
            />

            <textarea
              ref={inputRef}
              value={input}
              onChange={(e) => setInput(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
              placeholder="اسأل عن مهامك أو مهام Google أو اكتب ما تريد إضافته..."
              className="flex-1 min-h-[44px] max-h-28 studio-well rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 resize-none focus:outline-none focus:border-emerald-500/50 dark:focus:border-[#14F1B8]/50"
            />

            <button
              type="button"
              disabled={loading || !input.trim()}
              onClick={() => sendMessage()}
              aria-label="إرسال"
              className="min-h-[44px] min-w-[44px] px-4 rounded-xl studio-cta font-bold text-xs disabled:opacity-50 active:scale-[0.98] transition-all flex items-center justify-center gap-1.5 shrink-0"
            >
              {loading ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">إرسال</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
