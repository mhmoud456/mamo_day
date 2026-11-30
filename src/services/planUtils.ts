import type {
  BalanceSummary,
  Commitment,
  DailyPlan,
  EveningReview,
  TimeBlock,
  UserProfile,
} from '../types';
import {
  getNowMinutesRelativeToDay,
  parseTimeRelativeToDay,
  resolveBlockInterval,
} from './notificationService';
import { formatMinutesToHHMM } from './scheduleHealthService';
import {
  getDayOfWeekFromDateKey,
  getTodayDateKey,
  PEAK_WINDOW_PRESETS,
  shiftDateKey,
} from '../utils/labels';

export function computeBalanceSummary(blocks: TimeBlock[]): BalanceSummary {
  let workStudyMins = 0;
  let techDevMins = 0;
  let sportsMins = 0;
  let restMins = 0;
  let bufferMins = 0;

  for (const b of blocks) {
    const mins = Math.max(0, Math.round(b.durationMinutes || 0));
    if (b.blockType === 'buffer') {
      bufferMins += mins;
    } else if (b.blockType === 'break' || b.category === 'rest') {
      restMins += mins;
    } else if (b.category === 'tech_dev') {
      techDevMins += mins;
    } else if (b.category === 'sports') {
      sportsMins += mins;
    } else {
      workStudyMins += mins;
    }
  }

  return {
    workStudyMins,
    techDevMins,
    sportsMins,
    restMins,
    bufferMins,
  };
}

export function sortBlocksByWake(blocks: TimeBlock[], anchorWakeTime: string): TimeBlock[] {
  return blocks
    .slice()
    .sort(
      (a, b) =>
        parseTimeRelativeToDay(a.startTime, anchorWakeTime) -
        parseTimeRelativeToDay(b.startTime, anchorWakeTime)
    )
    .slice(0, 40);
}

export function createSkeletonPlanForDate(
  dateKey: string,
  profile: UserProfile,
  initialBlocks: TimeBlock[],
  briefOverride?: string
): Omit<DailyPlan, 'userId' | 'createdAt' | 'updatedAt'> {
  const wakeTime = profile.defaultWakeTime || '06:30';
  const sleepTime = profile.defaultSleepTime || '23:00';
  const peakWindow = profile.defaultPeakWindow || 'morning';
  const peakStart =
    peakWindow === 'custom'
      ? profile.defaultCustomPeakStart || '08:00'
      : PEAK_WINDOW_PRESETS[peakWindow].start;
  const peakEnd =
    peakWindow === 'custom'
      ? profile.defaultCustomPeakEnd || '12:00'
      : PEAK_WINDOW_PRESETS[peakWindow].end;

  const sorted = sortBlocksByWake(initialBlocks, wakeTime);
  const firstWork = sorted.find((b) => b.blockType !== 'break' && b.blockType !== 'buffer');

  return {
    dateKey,
    sleepTime,
    wakeTime,
    peakWindow,
    peakStart,
    peakEnd,
    rawInput: sorted.map((b) => `${b.startTime}–${b.endTime}: ${b.title}`).join('\n'),
    overloadWarning: {
      isOverloaded: false,
      message: '',
      deferredSuggestions: [],
    },
    top3NonNegotiables: firstWork
      ? [
          {
            title: firstWork.title,
            category: firstWork.category,
            whyHighLeverage: firstWork.reasoning || 'مضافة عبر مساعد كابتن جيميناي',
          },
        ]
      : [],
    fiveMinuteStarter: {
      taskTitle: firstWork?.title || 'الخطوة الأولى',
      actionStep: firstWork
        ? `ابدأ بأول 5 دقائق من مهمة "${firstWork.title}" لتفعيل الزخم فوراً.`
        : 'أضف أول مهمة أو ابدأ بجلسة تركيز لمدة 5 دقائق.',
      durationMinutes: 5,
    },
    blocks: sorted,
    balanceSummary: computeBalanceSummary(sorted),
    captainBrief: briefOverride || 'خطة مبدئية مُنشأة ومحدّثة عبر مساعد كابتن جيميناي.',
  };
}

export function buildInitialPlanFromCommitments(
  dateKey: string,
  profile: UserProfile,
  commitments: Commitment[]
): Omit<DailyPlan, 'userId' | 'createdAt' | 'updatedAt'> {
  const dow = getDayOfWeekFromDateKey(dateKey);
  const activeToday = commitments.filter((c) => c.isActive && c.daysOfWeek.includes(dow));
  const wakeTime = profile.defaultWakeTime || '06:30';

  const fixedBlocks: TimeBlock[] = activeToday.map((c, idx) => {
    const startRel = parseTimeRelativeToDay(c.startTime, wakeTime);
    let endRel = parseTimeRelativeToDay(c.endTime, wakeTime);
    if (endRel <= startRel) endRel += 1440;
    return {
      id: `cm-blk-${c.id.slice(0, 12)}-${idx}`,
      title: c.title,
      startTime: c.startTime,
      endTime: c.endTime,
      durationMinutes: Math.max(15, Math.min(480, endRel - startRel)),
      blockType: 'fixed',
      eisenhower: 'urgent_important',
      category: c.category,
      status: 'pending',
      cognitiveLoad: 'medium',
      reasoning: c.notes || 'التزام ثابت من إعداداتك المتكررة',
    };
  });

  return createSkeletonPlanForDate(
    dateKey,
    profile,
    fixedBlocks,
    fixedBlocks.length > 0
      ? `خطة مبدئية تضم ${fixedBlocks.length} التزاماً ثابتاً لهذا اليوم. يمكنك إضافة المهام من صندوق الالتقاط أو تعديل الجدول بحرية.`
      : 'جدول يوم مبدئي فارغ وجاهز لتوزيع مهامك بحرية مع حماية ساعة نومك.'
  );
}

/**
 * Finds the earliest non-overlapping slot >= startFromMins inside [wakeTime, sleepTime].
 */
export function findFirstFreeSlot(
  blocks: TimeBlock[],
  wakeTime: string,
  sleepTime: string,
  durationMinutes: number,
  minStartHHMM?: string
): { startTime: string; endTime: string; fitsBeforeSleep: boolean } {
  const wakeRel = parseTimeRelativeToDay(wakeTime, wakeTime);
  const sleepRelRaw = parseTimeRelativeToDay(sleepTime, wakeTime);
  const sleepRel = sleepRelRaw > wakeRel ? sleepRelRaw : wakeRel + 16 * 60;

  const minRel = minStartHHMM
    ? Math.max(wakeRel, parseTimeRelativeToDay(minStartHHMM, wakeTime))
    : wakeRel;

  const occupied = blocks
    .filter((b) => b.status !== 'deferred')
    .map((b) => resolveBlockInterval(b, wakeTime))
    .sort((a, b) => a.start - b.start);

  let cursor = minRel;
  for (const seg of occupied) {
    if (seg.end <= cursor) continue;
    if (seg.start - cursor >= durationMinutes) {
      break;
    }
    cursor = Math.max(cursor, seg.end);
  }

  const fitsBeforeSleep = cursor + durationMinutes <= sleepRel;
  const startAbs = cursor;
  const endAbs = cursor + durationMinutes;

  return {
    startTime: formatMinutesToHHMM(startAbs),
    endTime: formatMinutesToHHMM(endAbs),
    fitsBeforeSleep,
  };
}

/**
 * Minimum Viable Day ("وضع الإنقاذ — مهمة واحدة 15 د"):
 * Preserves completed & fixed commitments, defers non-essential unfinished work,
 * and inserts one realistic 15-minute high-leverage action block right now.
 */
export function buildMinimumViableDayBlocks(
  plan: DailyPlan,
  nowHHMM?: string
): TimeBlock[] {
  const wakeTime = plan.wakeTime || '06:30';
  const preserved: TimeBlock[] = [];
  let candidateTask: TimeBlock | null = null;

  for (const blk of plan.blocks) {
    if (blk.status === 'completed' || blk.blockType === 'fixed') {
      preserved.push(blk);
      continue;
    }
    if (
      !candidateTask &&
      blk.status !== 'deferred' &&
      blk.blockType !== 'break' &&
      blk.blockType !== 'buffer'
    ) {
      candidateTask = blk;
      continue;
    }
    if (blk.blockType !== 'break' && blk.blockType !== 'buffer') {
      preserved.push({ ...blk, status: 'deferred' });
    }
  }

  const fallbackTitle =
    candidateTask?.title || plan.top3NonNegotiables[0]?.title || 'خطوة إنقاذ سريعة';
  const nowRel = getNowMinutesRelativeToDay(wakeTime);
  const startHint = nowHHMM || formatMinutesToHHMM(nowRel);
  const slot = findFirstFreeSlot(preserved, wakeTime, plan.sleepTime, 15, startHint);

  const rescueBlock: TimeBlock = {
    id: `mvd-${Date.now().toString(36)}`,
    title: `وضع الإنقاذ: ${fallbackTitle}`,
    startTime: slot.startTime,
    endTime: slot.endTime,
    durationMinutes: 15,
    blockType: 'deep_work',
    eisenhower: 'urgent_important',
    category: candidateTask?.category || plan.top3NonNegotiables[0]?.category || 'work_study',
    status: 'pending',
    cognitiveLoad: 'light',
    linkedGoalId: candidateTask?.linkedGoalId,
    reasoning: 'وضع الحد الأدنى الممكن (15 دقيقة فقط) للحفاظ على استمراريتك دون إرهاق.',
  };

  return sortBlocksByWake([...preserved, rescueBlock], wakeTime);
}

/**
 * Computes a forgiving, non-punitive consistency streak.
 * Up to 1 missed day inside any 7-day window acts as a recovery/grace day without breaking the streak.
 */
export function computeForgivingStreak(
  plans: DailyPlan[],
  reviews: EveningReview[],
  todayKey = getTodayDateKey()
): { currentStreak: number; activeDaysLast7: number; graceDayUsed: boolean } {
  const activeDates = new Set<string>();
  for (const p of plans) {
    const hasCompleted = p.blocks.some((b) => b.status === 'completed');
    if (hasCompleted || p.isShutdownCompleted) {
      activeDates.add(p.dateKey);
    }
  }
  for (const r of reviews) {
    activeDates.add(r.dateKey);
  }

  let activeDaysLast7 = 0;
  for (let i = 0; i < 7; i++) {
    if (activeDates.has(shiftDateKey(todayKey, -i))) {
      activeDaysLast7 += 1;
    }
  }

  let currentStreak = 0;
  let missesAllowed = 1;
  let graceDayUsed = false;

  // Start checking from today; if today hasn't started yet, don't penalize immediately
  const startOffset = activeDates.has(todayKey) ? 0 : 1;
  for (let offset = startOffset; offset < 60; offset++) {
    const dk = shiftDateKey(todayKey, -offset);
    if (activeDates.has(dk)) {
      currentStreak += 1;
    } else if (missesAllowed > 0 && currentStreak > 0) {
      missesAllowed -= 1;
      graceDayUsed = true;
    } else {
      break;
    }
  }

  return { currentStreak, activeDaysLast7, graceDayUsed };
}

