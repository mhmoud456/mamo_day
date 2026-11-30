import type { DailyPlan, EveningReview, TimeBlock } from '../types';
import { getTodayDateKey, shiftDateKey } from '../utils/labels';

export interface DailyCommitmentPoint {
  dateKey: string;
  shortLabel: string;
  fullLabel: string;
  hasData: boolean;
  plannedWorkBlocks: number;
  completedWorkBlocks: number;
  plannedRestBlocks: number;
  completedRestBlocks: number;
  plannedWorkMins: number;
  completedWorkMins: number;
  plannedRestMins: number;
  completedRestMins: number;
  workAdherenceRate: number | null;
  restAdherenceRate: number | null;
  overallAdherenceRate: number | null;
}

export interface WeeklyProductivitySummary {
  days: DailyCommitmentPoint[];
  activeDaysCount: number;
  workAdherenceAvg: number;
  restAdherenceAvg: number;
  totalCompletedWorkMins: number;
  totalCompletedRestMins: number;
  totalPlannedWorkMins: number;
  totalPlannedRestMins: number;
  improvementDelta: number | null;
  trendDirection: 'up' | 'down' | 'steady' | 'insufficient';
  trendSummaryText: string;
}

function isRestBlock(block: TimeBlock): boolean {
  return (
    block.blockType === 'break' ||
    block.blockType === 'buffer' ||
    block.category === 'rest'
  );
}

function isWorkBlock(block: TimeBlock): boolean {
  return !isRestBlock(block) && block.category !== 'sports';
}

function formatChartDayLabel(dateKey: string): { shortLabel: string; fullLabel: string } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  const weekday = new Intl.DateTimeFormat('ar-EG', { weekday: 'short' }).format(dt);
  const dayMonth = `${d}/${m}`;
  return {
    shortLabel: weekday,
    fullLabel: `${weekday} ${dayMonth}`,
  };
}

function computePointForDay(
  dateKey: string,
  plan: DailyPlan | undefined,
  review: EveningReview | undefined
): DailyCommitmentPoint {
  const { shortLabel, fullLabel } = formatChartDayLabel(dateKey);

  if (!plan && !review) {
    return {
      dateKey,
      shortLabel,
      fullLabel,
      hasData: false,
      plannedWorkBlocks: 0,
      completedWorkBlocks: 0,
      plannedRestBlocks: 0,
      completedRestBlocks: 0,
      plannedWorkMins: 0,
      completedWorkMins: 0,
      plannedRestMins: 0,
      completedRestMins: 0,
      workAdherenceRate: null,
      restAdherenceRate: null,
      overallAdherenceRate: null,
    };
  }

  let plannedWorkBlocks = 0;
  let completedWorkBlocks = 0;
  let plannedRestBlocks = 0;
  let completedRestBlocks = 0;
  let plannedWorkMins = 0;
  let completedWorkMins = 0;
  let plannedRestMins = 0;
  let completedRestMins = 0;

  if (plan) {
    for (const block of plan.blocks) {
      const dur = Math.max(0, block.durationMinutes || 0);
      if (isRestBlock(block)) {
        plannedRestBlocks += 1;
        plannedRestMins += dur;
        if (block.status === 'completed') {
          completedRestBlocks += 1;
          completedRestMins += dur;
        }
      } else if (isWorkBlock(block)) {
        plannedWorkBlocks += 1;
        plannedWorkMins += dur;
        if (block.status === 'completed') {
          completedWorkBlocks += 1;
          completedWorkMins += dur;
        }
      }
    }
  }

  const workAdherenceRate =
    plannedWorkBlocks > 0
      ? Math.round((completedWorkBlocks / plannedWorkBlocks) * 100)
      : review
        ? review.completionRate
        : null;

  const restAdherenceRate =
    plannedRestBlocks > 0
      ? Math.round((completedRestBlocks / plannedRestBlocks) * 100)
      : null;

  const totalTrackedBlocks = plannedWorkBlocks + plannedRestBlocks;
  const completedTrackedBlocks = completedWorkBlocks + completedRestBlocks;
  const overallAdherenceRate =
    totalTrackedBlocks > 0
      ? Math.round((completedTrackedBlocks / totalTrackedBlocks) * 100)
      : review
        ? review.completionRate
        : null;

  return {
    dateKey,
    shortLabel,
    fullLabel,
    hasData: true,
    plannedWorkBlocks,
    completedWorkBlocks,
    plannedRestBlocks,
    completedRestBlocks,
    plannedWorkMins,
    completedWorkMins,
    plannedRestMins,
    completedRestMins,
    workAdherenceRate,
    restAdherenceRate,
    overallAdherenceRate,
  };
}

export function buildWeeklyProductivitySummary(
  plans: DailyPlan[],
  reviews: EveningReview[],
  windowDays: 7 | 14 = 7
): WeeklyProductivitySummary {
  const planByDate = new Map<string, DailyPlan>();
  for (const p of plans) planByDate.set(p.dateKey, p);

  const reviewByDate = new Map<string, EveningReview>();
  for (const r of reviews) reviewByDate.set(r.dateKey, r);

  const today = getTodayDateKey();
  const allDates = [
    today,
    ...plans.map((p) => p.dateKey),
    ...reviews.map((r) => r.dateKey),
  ].sort();
  const endDate = allDates[allDates.length - 1] || today;

  const days: DailyCommitmentPoint[] = [];
  for (let offset = -(windowDays - 1); offset <= 0; offset++) {
    const dk = shiftDateKey(endDate, offset);
    days.push(computePointForDay(dk, planByDate.get(dk), reviewByDate.get(dk)));
  }

  const activeDays = days.filter((d) => d.hasData);
  const workRates = activeDays
    .map((d) => d.workAdherenceRate)
    .filter((v): v is number => v !== null);
  const restRates = activeDays
    .map((d) => d.restAdherenceRate)
    .filter((v): v is number => v !== null);

  const workAdherenceAvg =
    workRates.length > 0
      ? Math.round(workRates.reduce((sum, v) => sum + v, 0) / workRates.length)
      : 0;

  const restAdherenceAvg =
    restRates.length > 0
      ? Math.round(restRates.reduce((sum, v) => sum + v, 0) / restRates.length)
      : 0;

  const totalCompletedWorkMins = activeDays.reduce((s, d) => s + d.completedWorkMins, 0);
  const totalCompletedRestMins = activeDays.reduce((s, d) => s + d.completedRestMins, 0);
  const totalPlannedWorkMins = activeDays.reduce((s, d) => s + d.plannedWorkMins, 0);
  const totalPlannedRestMins = activeDays.reduce((s, d) => s + d.plannedRestMins, 0);

  // Measure improvement comparing previous period vs current window when possible,
  // or first half vs second half of active days within the window.
  let improvementDelta: number | null = null;
  const prevEnd = shiftDateKey(endDate, -windowDays);
  const prevRates: number[] = [];
  for (let offset = -(windowDays - 1); offset <= 0; offset++) {
    const dk = shiftDateKey(prevEnd, offset);
    const pt = computePointForDay(dk, planByDate.get(dk), reviewByDate.get(dk));
    if (pt.workAdherenceRate !== null) {
      prevRates.push(pt.workAdherenceRate);
    }
  }

  if (prevRates.length > 0 && workRates.length > 0) {
    const prevAvg = Math.round(prevRates.reduce((s, v) => s + v, 0) / prevRates.length);
    improvementDelta = workAdherenceAvg - prevAvg;
  } else if (workRates.length >= 2) {
    const mid = Math.floor(workRates.length / 2);
    const early = workRates.slice(0, mid);
    const recent = workRates.slice(mid);
    const earlyAvg = early.reduce((s, v) => s + v, 0) / early.length;
    const recentAvg = recent.reduce((s, v) => s + v, 0) / recent.length;
    improvementDelta = Math.round(recentAvg - earlyAvg);
  }

  let trendDirection: WeeklyProductivitySummary['trendDirection'] = 'insufficient';
  let trendSummaryText = 'سجّل خطتين يوميتين على الأقل لحساب اتجاه التحسن الأسبوعي بدقة.';

  if (improvementDelta !== null) {
    if (improvementDelta >= 5) {
      trendDirection = 'up';
      trendSummaryText = `التزامك بكتل العمل ارتفع بمقدار ${improvementDelta}% مقارنة بالفترة السابقة.`;
    } else if (improvementDelta <= -5) {
      trendDirection = 'down';
      trendSummaryText = `انخفض الالتزام بكتل العمل بمقدار ${Math.abs(improvementDelta)}%؛ راجع طول الكتل وفترات الاستراحة.`;
    } else {
      trendDirection = 'steady';
      trendSummaryText = `مستوى التزامك ثابت ومستقر حول ${workAdherenceAvg}% خلال هذه الفترة.`;
    }
  }

  return {
    days,
    activeDaysCount: activeDays.length,
    workAdherenceAvg,
    restAdherenceAvg,
    totalCompletedWorkMins,
    totalCompletedRestMins,
    totalPlannedWorkMins,
    totalPlannedRestMins,
    improvementDelta,
    trendDirection,
    trendSummaryText,
  };
}
