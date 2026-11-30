import type { DailyPlan, SmartNotification, TimeBlock } from '../types';

export type BrowserNotifyStatus = 'granted' | 'denied' | 'default' | 'unsupported';

export function getBrowserNotifyStatus(): BrowserNotifyStatus {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  return Notification.permission;
}

export async function requestBrowserNotifyPermission(): Promise<BrowserNotifyStatus> {
  if (typeof window === 'undefined' || !('Notification' in window)) {
    return 'unsupported';
  }
  try {
    const result = await Notification.requestPermission();
    return result;
  } catch {
    return getBrowserNotifyStatus();
  }
}

export function sendBrowserNotification(title: string, body: string, tag: string): void {
  if (typeof window === 'undefined' || !('Notification' in window)) return;
  if (Notification.permission !== 'granted') return;
  try {
    new Notification(title, {
      body,
      tag,
      dir: 'rtl',
      lang: 'ar',
    });
  } catch {
    // Some mobile contexts disallow direct new Notification()
  }
}

export function playSmartChime(kind: 'pre_block' | 'phase_warning' | 'phase_end'): void {
  try {
    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    const ctx = new AudioCtx();
    const notes =
      kind === 'pre_block'
        ? [523.25, 659.25] // C5 -> E5 gentle readiness chime
        : kind === 'phase_warning'
          ? [440] // A4 single soft cue
          : [587.33, 783.99]; // D5 -> G5 completion chime

    notes.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const startAt = ctx.currentTime + idx * 0.16;
      osc.type = 'sine';
      osc.frequency.setValueAtTime(freq, startAt);
      gain.gain.setValueAtTime(0.001, startAt);
      gain.gain.exponentialRampToValueAtTime(0.08, startAt + 0.03);
      gain.gain.exponentialRampToValueAtTime(0.001, startAt + 0.45);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(startAt);
      osc.stop(startAt + 0.46);
    });
  } catch {
    // Audio playback optional if blocked by autoplay policy
  }
}

export function parseTimeToMinutes(hhmm: string): number {
  const [h, m] = hhmm.split(':').map(Number);
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 0;
  return h * 60 + m;
}

/**
 * Normalizes HH:MM onto an extended timeline relative to wakeTime so late-night
 * blocks past midnight (00:00–03:59) order strictly after late-evening blocks.
 */
export function parseTimeRelativeToDay(hhmm: string, anchorWakeTime = '05:00'): number {
  const mins = parseTimeToMinutes(hhmm);
  const anchor = parseTimeToMinutes(anchorWakeTime);
  const cutoff = Math.max(0, anchor - 90);
  return mins < cutoff ? mins + 1440 : mins;
}

export function resolveBlockInterval(
  block: Pick<TimeBlock, 'startTime' | 'endTime' | 'durationMinutes'>,
  anchorWakeTime = '05:00'
): { start: number; end: number } {
  const start = parseTimeRelativeToDay(block.startTime, anchorWakeTime);
  let end = parseTimeRelativeToDay(block.endTime, anchorWakeTime);
  if (end < start) {
    end += 1440;
  }
  return {
    start,
    end: Math.max(start + Math.max(1, block.durationMinutes || 0), end),
  };
}

export function getNowMinutesOfDay(): number {
  const now = new Date();
  return now.getHours() * 60 + now.getMinutes();
}

export function getNowMinutesRelativeToDay(anchorWakeTime = '05:00'): number {
  const mins = getNowMinutesOfDay();
  const anchor = parseTimeToMinutes(anchorWakeTime);
  const cutoff = Math.max(0, anchor - 90);
  return mins < cutoff ? mins + 1440 : mins;
}

export interface NextBlockInfo {
  block: TimeBlock;
  state: 'ongoing' | 'upcoming';
  minsUntilStart: number;
  minsRemaining: number;
}

export function getNextOrOngoingBlock(
  plan: DailyPlan,
  nowMins: number
): NextBlockInfo | null {
  const anchorWake = plan.wakeTime || '05:00';
  const anchorCutoff = Math.max(0, parseTimeToMinutes(anchorWake) - 90);
  const normalizedNow = nowMins < anchorCutoff ? nowMins + 1440 : nowMins;

  const pendingBlocks = plan.blocks
    .filter((b) => b.status !== 'completed' && b.status !== 'deferred')
    .slice()
    .sort(
      (a, b) =>
        parseTimeRelativeToDay(a.startTime, anchorWake) -
        parseTimeRelativeToDay(b.startTime, anchorWake)
    );

  for (const b of pendingBlocks) {
    const { start, end } = resolveBlockInterval(b, anchorWake);
    if (normalizedNow >= start && normalizedNow < end) {
      return {
        block: b,
        state: 'ongoing',
        minsUntilStart: 0,
        minsRemaining: Math.max(1, end - normalizedNow),
      };
    }
    if (start > normalizedNow) {
      return {
        block: b,
        state: 'upcoming',
        minsUntilStart: start - normalizedNow,
        minsRemaining: Math.max(1, end - start),
      };
    }
  }
  return null;
}

export function buildPreBlockNotification(
  plan: DailyPlan,
  block: TimeBlock,
  minsUntil: number,
  focusMinutes: number,
  breakMinutes: number
): SmartNotification {
  const isTop3 = plan.top3NonNegotiables.some(
    (t) =>
      block.title.includes(t.title) ||
      t.title.includes(block.title)
  );

  const timeLabel =
    minsUntil <= 0
      ? 'تبدأ الآن'
      : minsUntil === 1
        ? 'تبدأ خلال دقيقة واحدة'
        : `تبدأ خلال ${minsUntil} دقائق`;

  let cue = `التزم بالكتلة في موعدها (${block.startTime} – ${block.endTime}).`;
  if (block.blockType === 'deep_work') {
    cue = isTop3
      ? `أولوية حاسمة · جهّز بيئة التركيز لدورة ${focusMinutes}/${breakMinutes} دون مشتتات.`
      : `دورة تركيز عميق (${focusMinutes} د عمل + ${breakMinutes} د راحة) — أغلق الإشعارات الجانبية وابدأ بأول 5 دقائق.`;
  } else if (block.blockType === 'break') {
    cue = `استراحة ${breakMinutes} دقائق لاستعادة التركيز الذهني — ابتعد عن الشاشة.`;
  } else if (block.blockType === 'buffer') {
    cue = 'هامش أمان 15% — استخدمه لإغلاق أي تأخير أو التقاط أنفاسك قبل الكتلة التالية.';
  } else if (block.blockType === 'fixed') {
    cue = 'التزام ثابت مجدول — استعد للانتقال بسلاسة في الوقت المحدد.';
  }

  return {
    id: `${plan.dateKey}:${block.id}`,
    kind: 'pre_block',
    title: `${timeLabel}: ${block.title}`,
    body: `${block.startTime} – ${block.endTime} · ${cue}`,
    cue,
    blockId: block.id,
    startTime: block.startTime,
    endTime: block.endTime,
    minsUntil,
  };
}
