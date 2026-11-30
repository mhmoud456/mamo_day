import type { DailyPlan, TimeBlock } from '../types';
import {
  parseTimeRelativeToDay,
  resolveBlockInterval,
} from './notificationService';

export interface ContinuousStretch {
  id: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  severity: 'warning' | 'critical';
  involvedBlockIds: string[];
  involvedTitles: string[];
  suggestedBreakStart: string;
  suggestedBreakDuration: number;
  canAutoInsert: boolean;
  suggestionText: string;
}

export interface ScheduleHealthReport {
  isHealthy: boolean;
  totalWorkMinutes: number;
  totalRecoveryMinutes: number;
  maxContinuousMinutes: number;
  stretches: ContinuousStretch[];
  canAutoInsertAny: boolean;
  summaryMessage: string;
}

const RECOMMENDED_MAX_CONTINUOUS_MINS = 90; // 1.5 hours max healthy continuous work
const CRITICAL_CONTINUOUS_MINS = 120; // 2+ hours critical cognitive fatigue
const MIN_RECOVERY_GAP_MINS = 10; // minimum gap to reset a continuous work streak

export function formatMinutesToHHMM(totalMins: number): string {
  const clamped = ((Math.round(totalMins) % 1440) + 1440) % 1440;
  const h = Math.floor(clamped / 60);
  const m = clamped % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function isWorkBlock(block: TimeBlock): boolean {
  if (block.status === 'deferred') return false;
  if (block.blockType === 'break' || block.blockType === 'buffer') return false;
  if (block.category === 'rest' || block.category === 'sports') return false;
  return true;
}

function isRecoveryBlock(block: TimeBlock): boolean {
  return (
    block.blockType === 'break' ||
    block.blockType === 'buffer' ||
    block.category === 'rest'
  );
}

function formatDurationArabic(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  if (h === 0) return `${m} دقيقة`;
  if (m === 0) return h === 1 ? 'ساعة واحدة' : h === 2 ? 'ساعتين' : `${h} ساعات`;
  const hourPart = h === 1 ? 'ساعة' : h === 2 ? 'ساعتين' : `${h} ساعات`;
  return `${hourPart} و${m} دقيقة`;
}

export function analyzeScheduleHealth(
  plan: DailyPlan,
  defaultBreakMins = 10
): ScheduleHealthReport {
  const anchorWake = plan.wakeTime || '05:00';
  const sorted = plan.blocks
    .slice()
    .sort(
      (a, b) =>
        parseTimeRelativeToDay(a.startTime, anchorWake) -
        parseTimeRelativeToDay(b.startTime, anchorWake)
    );

  let totalWorkMinutes = 0;
  let totalRecoveryMinutes = 0;

  for (const b of sorted) {
    if (isWorkBlock(b)) totalWorkMinutes += b.durationMinutes;
    else if (isRecoveryBlock(b)) totalRecoveryMinutes += b.durationMinutes;
  }

  // Group contiguous work blocks into streaks (gap < 10 mins without recovery)
  const streaks: TimeBlock[][] = [];
  let currentStreak: TimeBlock[] = [];
  let lastWorkEnd = -1;

  for (const block of sorted) {
    const { start, end } = resolveBlockInterval(block, anchorWake);

    if (!isWorkBlock(block)) {
      if (isRecoveryBlock(block) && block.durationMinutes >= MIN_RECOVERY_GAP_MINS) {
        if (currentStreak.length > 0) {
          streaks.push(currentStreak);
          currentStreak = [];
          lastWorkEnd = -1;
        }
      }
      continue;
    }

    if (currentStreak.length === 0) {
      currentStreak = [block];
      lastWorkEnd = end;
    } else {
      const gap = start - lastWorkEnd;
      if (gap < MIN_RECOVERY_GAP_MINS) {
        currentStreak.push(block);
        lastWorkEnd = Math.max(lastWorkEnd, end);
      } else {
        streaks.push(currentStreak);
        currentStreak = [block];
        lastWorkEnd = end;
      }
    }
  }

  if (currentStreak.length > 0) {
    streaks.push(currentStreak);
  }

  const stretches: ContinuousStretch[] = [];
  let maxContinuousMinutes = 0;

  streaks.forEach((group, idx) => {
    const startMins = parseTimeRelativeToDay(group[0].startTime, anchorWake);
    const lastBlock = group[group.length - 1];
    const endMins = resolveBlockInterval(lastBlock, anchorWake).end;
    const spanMins = Math.max(
      endMins - startMins,
      group.reduce((sum, b) => sum + b.durationMinutes, 0)
    );

    if (spanMins > maxContinuousMinutes) {
      maxContinuousMinutes = spanMins;
    }

    if (spanMins > RECOMMENDED_MAX_CONTINUOUS_MINS) {
      const severity: 'warning' | 'critical' =
        spanMins >= CRITICAL_CONTINUOUS_MINS ? 'critical' : 'warning';
      const suggestedBreakDuration =
        spanMins >= 150 ? Math.max(15, defaultBreakMins) : Math.max(10, defaultBreakMins);

      // Find best split point near 50–90 mins mark, preferring flexible boundaries
      let splitTime = group[0].endTime;
      let anchorTitle = group[0].title;
      const hasFlexible = group.some((b) => b.blockType !== 'fixed' && b.durationMinutes >= 30 + suggestedBreakDuration);
      if (group.length === 1) {
        splitTime = formatMinutesToHHMM(startMins + Math.min(50, Math.floor(spanMins / 2)));
      } else {
        let cumulative = 0;
        for (let gIdx = 0; gIdx < group.length; gIdx++) {
          const blk = group[gIdx];
          cumulative += blk.durationMinutes;
          splitTime = blk.endTime;
          anchorTitle = blk.title;
          const nextBlk = group[gIdx + 1];
          const boundaryFlexible =
            blk.blockType !== 'fixed' || (nextBlk && nextBlk.blockType !== 'fixed');
          if (cumulative >= 50 && (boundaryFlexible || gIdx === group.length - 1)) break;
        }
      }

      const allFixed = group.every((b) => b.blockType === 'fixed');
      const canAutoInsert = !allFixed || hasFlexible || group.length > 1;

      stretches.push({
        id: `stretch-${idx}-${group[0].id}`,
        startTime: group[0].startTime,
        endTime: lastBlock.endTime,
        durationMinutes: spanMins,
        severity,
        involvedBlockIds: group.map((b) => b.id),
        involvedTitles: group.map((b) => b.title),
        suggestedBreakStart: splitTime,
        suggestedBreakDuration,
        canAutoInsert,
        suggestionText:
          group.length === 1 && group[0].blockType !== 'fixed'
            ? `كتلة "${anchorTitle}" تمتد ${formatDurationArabic(spanMins)} متواصلة؛ يُنصح بتقسيمها وإدراج استراحة إجبارية ${suggestedBreakDuration} دقيقة عند الساعة ${splitTime}.`
            : allFixed
              ? `التزامات ثابتة متتالية لمدة ${formatDurationArabic(spanMins)} (${group[0].startTime} – ${lastBlock.endTime})؛ يُنصح باستراحة ${suggestedBreakDuration} دقيقة فور الانتهاء الساعة ${lastBlock.endTime}.`
              : `عمل متواصل لمدة ${formatDurationArabic(spanMins)} (${group[0].startTime} – ${lastBlock.endTime})؛ يُنصح بإدراج استراحة إجبارية ${suggestedBreakDuration} دقيقة عند الساعة ${splitTime} بعد "${anchorTitle}".`,
      });
    }
  });

  const isHealthy = stretches.length === 0;
  const canAutoInsertAny = stretches.some((s) => s.canAutoInsert);
  const summaryMessage = isHealthy
    ? 'توزيع فترات العمل والراحة متوازن ولا تتجاوز الساعات المتواصلة الحد الصحي الموصى به (90 دقيقة).'
    : `تم رصد ${stretches.length === 1 ? 'فترة عمل متواصلة واحدة' : `${stretches.length} فترات عمل متواصلة`} تتجاوز الحد الصحي الموصى به (90 دقيقة دون استراحة)، بحد أقصى ${formatDurationArabic(maxContinuousMinutes)}.`;

  return {
    isHealthy,
    totalWorkMinutes,
    totalRecoveryMinutes,
    maxContinuousMinutes,
    stretches,
    canAutoInsertAny,
    summaryMessage,
  };
}

/**
 * Inserts mandatory breaks into unhealthy continuous work stretches while
 * protecting fixed commitments, sleepTime, and Firestore's 40-block limit.
 */
export function buildScheduleWithMandatoryBreaks(
  plan: DailyPlan,
  report: ScheduleHealthReport
): TimeBlock[] {
  if (report.stretches.length === 0) return plan.blocks;

  const anchorWake = plan.wakeTime || '05:00';
  const sleepMinsRaw = parseTimeRelativeToDay(plan.sleepTime, anchorWake);
  const workingBlocks = plan.blocks
    .slice()
    .sort(
      (a, b) =>
        parseTimeRelativeToDay(a.startTime, anchorWake) -
        parseTimeRelativeToDay(b.startTime, anchorWake)
    )
    .map((b) => ({ ...b }));

  const result: TimeBlock[] = [];
  const handledStretchIds = new Set<string>();

  for (let i = 0; i < workingBlocks.length; i++) {
    const block = workingBlocks[i];
    const matchingStretch = report.stretches.find(
      (s) => !handledStretchIds.has(s.id) && s.involvedBlockIds.includes(block.id)
    );

    if (!matchingStretch) {
      result.push(block);
      continue;
    }

    const breakDur = matchingStretch.suggestedBreakDuration;
    const { start: startMins, end: endMins } = resolveBlockInterval(block, anchorWake);

    // Case 1: Single oversized flexible block (> 90m) -> split around 50m mark
    if (
      matchingStretch.involvedBlockIds.length === 1 &&
      block.blockType !== 'fixed' &&
      block.durationMinutes > RECOMMENDED_MAX_CONTINUOUS_MINS
    ) {
      handledStretchIds.add(matchingStretch.id);
      const firstDur = Math.min(50, Math.floor((block.durationMinutes - breakDur) / 2));
      const secondDur = Math.max(20, block.durationMinutes - firstDur - breakDur);
      const breakStart = startMins + firstDur;
      const breakEnd = breakStart + breakDur;
      const secondEnd = Math.min(endMins, breakEnd + secondDur);

      result.push({
        ...block,
        endTime: formatMinutesToHHMM(breakStart),
        durationMinutes: firstDur,
      });

      result.push({
        id: `mandatory-brk-${Date.now()}-${i}`,
        title: 'استراحة إجبارية لاستعادة التركيز',
        startTime: formatMinutesToHHMM(breakStart),
        endTime: formatMinutesToHHMM(breakEnd),
        durationMinutes: breakDur,
        blockType: 'break',
        eisenhower: 'important_not_urgent',
        category: 'rest',
        status: 'pending',
        reasoning: 'أُدرجت تلقائياً لكسر فترة العمل المتواصلة وحماية جودة التركيز.',
      });

      result.push({
        ...block,
        id: `${block.id}-p2`,
        title: `${block.title} (استكمال)`,
        startTime: formatMinutesToHHMM(breakEnd),
        endTime: formatMinutesToHHMM(secondEnd),
        durationMinutes: Math.max(15, secondEnd - breakEnd),
      });
      continue;
    }

    // Case 2: Multi-block streak -> insert break at suggested split boundary or end of fixed run
    const isLastInStretch =
      block.id === matchingStretch.involvedBlockIds[matchingStretch.involvedBlockIds.length - 1];
    const isSuggestedAnchor = block.endTime === matchingStretch.suggestedBreakStart;

    if (isSuggestedAnchor || isLastInStretch) {
      const nextBlock = workingBlocks[i + 1];
      const effectiveSleepEnd = sleepMinsRaw > startMins ? sleepMinsRaw : startMins + 1440;
      const nextStart = nextBlock
        ? parseTimeRelativeToDay(nextBlock.startTime, anchorWake)
        : effectiveSleepEnd;
      const gapAvailable = nextStart - endMins;

      let breakStart = endMins;
      let adjustedCurrent = { ...block };
      let inserted = false;

      if (gapAvailable >= breakDur) {
        // Fits naturally into existing open gap before next block or sleepTime
        breakStart = endMins;
        inserted = true;
      } else if (block.blockType !== 'fixed' && block.durationMinutes >= 30 + breakDur) {
        // Carve break out of tail of current flexible block so fixed commitments & sleep remain untouched
        breakStart = endMins - breakDur;
        adjustedCurrent = {
          ...block,
          endTime: formatMinutesToHHMM(breakStart),
          durationMinutes: block.durationMinutes - breakDur,
        };
        inserted = true;
      } else if (
        nextBlock &&
        nextBlock.blockType !== 'fixed' &&
        nextBlock.durationMinutes >= 25 + breakDur
      ) {
        // Carve break from head of next flexible block
        breakStart = endMins;
        const shiftedNextStart = endMins + breakDur;
        const nextEnd = resolveBlockInterval(nextBlock, anchorWake).end;
        workingBlocks[i + 1] = {
          ...nextBlock,
          startTime: formatMinutesToHHMM(shiftedNextStart),
          durationMinutes: Math.max(20, nextEnd - shiftedNextStart),
        };
        inserted = true;
      }

      if (inserted) {
        handledStretchIds.add(matchingStretch.id);
        result.push(adjustedCurrent);
        result.push({
          id: `mandatory-brk-${Date.now()}-${i}`,
          title: 'استراحة إجبارية لاستعادة التركيز',
          startTime: formatMinutesToHHMM(breakStart),
          endTime: formatMinutesToHHMM(breakStart + breakDur),
          durationMinutes: breakDur,
          blockType: 'break',
          eisenhower: 'important_not_urgent',
          category: 'rest',
          status: 'pending',
          reasoning: 'أُدرجت تلقائياً لمنع الإرهاق المعرفي بعد فترة عمل متواصلة.',
        });
        continue;
      }
    }

    result.push(block);
  }

  return result
    .sort(
      (a, b) =>
        parseTimeRelativeToDay(a.startTime, anchorWake) -
        parseTimeRelativeToDay(b.startTime, anchorWake)
    )
    .slice(0, 40);
}
