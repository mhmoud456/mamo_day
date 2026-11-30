import test from 'node:test';
import assert from 'node:assert/strict';
import {
  analyzeScheduleHealth,
  buildScheduleWithMandatoryBreaks,
} from '../src/services/scheduleHealthService';
import {
  getNextOrOngoingBlock,
  parseTimeRelativeToDay,
  resolveBlockInterval,
} from '../src/services/notificationService';
import { buildWeeklyProductivitySummary } from '../src/services/insightsAnalyticsService';
import {
  buildInitialPlanFromCommitments,
  buildMinimumViableDayBlocks,
  computeBalanceSummary,
  computeForgivingStreak,
  createSkeletonPlanForDate,
  findFirstFreeSlot,
} from '../src/services/planUtils';
import { buildIcsContent } from '../src/services/exportService';
import { getTodayDateKey, shiftDateKey } from '../src/utils/labels';
import type {
  Commitment,
  DailyPlan,
  EveningReview,
  TimeBlock,
  UserProfile,
} from '../src/types';

function makePlan(overrides: Partial<DailyPlan> = {}): DailyPlan {
  return {
    dateKey: '2026-11-23',
    userId: 'test-user',
    sleepTime: '23:30',
    wakeTime: '06:30',
    peakWindow: 'morning',
    peakStart: '08:00',
    peakEnd: '12:00',
    rawInput: 'مهام اختبارية',
    overloadWarning: {
      isOverloaded: false,
      message: '',
      deferredSuggestions: [],
    },
    top3NonNegotiables: [],
    fiveMinuteStarter: {
      taskTitle: 'مهمة',
      actionStep: 'ابدأ 5 دقائق',
      durationMinutes: 5,
    },
    blocks: [],
    balanceSummary: {
      workStudyMins: 0,
      techDevMins: 0,
      sportsMins: 0,
      restMins: 0,
      bufferMins: 0,
    },
    captainBrief: 'ملخص',
    ...overrides,
  };
}

function makeBlock(overrides: Partial<TimeBlock> = {}): TimeBlock {
  return {
    id: 'b1',
    title: 'جلسة برمجة',
    startTime: '08:00',
    endTime: '09:00',
    durationMinutes: 60,
    blockType: 'deep_work',
    eisenhower: 'urgent_important',
    category: 'tech_dev',
    status: 'pending',
    reasoning: '',
    ...overrides,
  };
}

test('scheduleHealthService detects >=120m continuous stretch and inserts mandatory break without breaking fixed commitments', () => {
  const plan = makePlan({
    blocks: [
      makeBlock({
        id: 'fixed-1',
        title: 'محاضرة صباحية',
        startTime: '08:00',
        endTime: '09:00',
        durationMinutes: 60,
        blockType: 'fixed',
        category: 'work_study',
      }),
      makeBlock({
        id: 'work-2',
        title: 'تطوير واجهة API',
        startTime: '09:00',
        endTime: '10:15',
        durationMinutes: 75,
        blockType: 'deep_work',
      }),
    ],
  });

  const report = analyzeScheduleHealth(plan, 10);
  assert.equal(report.isHealthy, false);
  assert.equal(report.maxContinuousMinutes, 135);
  assert.equal(report.stretches.length, 1);
  assert.equal(report.stretches[0].severity, 'critical');

  const updated = buildScheduleWithMandatoryBreaks(plan, report);
  const insertedBreak = updated.find((b) => b.blockType === 'break');
  assert.ok(insertedBreak, 'Mandatory break should be inserted');

  const fixedAfter = updated.find((b) => b.id === 'fixed-1');
  assert.equal(fixedAfter?.startTime, '08:00');
  assert.equal(fixedAfter?.endTime, '09:00');
  assert.equal(fixedAfter?.durationMinutes, 60);
});

test('notificationService handles midnight wrap-around intervals cleanly', () => {
  const startLate = parseTimeRelativeToDay('23:10', '06:30');
  const afterMidnight = parseTimeRelativeToDay('00:25', '06:30');
  assert.ok(afterMidnight > startLate, '00:25 should sort after 23:10');

  const interval = resolveBlockInterval(
    makeBlock({ startTime: '23:30', endTime: '00:20', durationMinutes: 50 }),
    '06:30'
  );
  assert.equal(interval.end - interval.start, 50);

  const plan = makePlan({
    sleepTime: '01:00',
    blocks: [
      makeBlock({
        id: 'late-block',
        title: 'مراجعة نهائية',
        startTime: '23:40',
        endTime: '00:30',
        durationMinutes: 50,
      }),
    ],
  });

  const ongoing = getNextOrOngoingBlock(plan, 10); // 00:10 AM
  assert.ok(ongoing);
  assert.equal(ongoing.state, 'ongoing');
  assert.equal(ongoing.minsRemaining, 20);
});

test('insightsAnalyticsService computes weekly work/rest adherence and positive improvement trend', () => {
  const todayKey = getTodayDateKey();
  const fourDaysAgo = shiftDateKey(todayKey, -4);
  const yesterday = shiftDateKey(todayKey, -1);

  const plans: DailyPlan[] = [
    makePlan({
      dateKey: fourDaysAgo,
      blocks: [
        makeBlock({ id: 'd1-w1', status: 'completed', durationMinutes: 50 }),
        makeBlock({ id: 'd1-w2', status: 'pending', durationMinutes: 50 }),
        makeBlock({
          id: 'd1-r1',
          blockType: 'break',
          category: 'rest',
          status: 'pending',
          durationMinutes: 10,
        }),
      ],
    }),
    makePlan({
      dateKey: yesterday,
      blocks: [
        makeBlock({ id: 'd2-w1', status: 'completed', durationMinutes: 50 }),
        makeBlock({ id: 'd2-w2', status: 'completed', durationMinutes: 50 }),
        makeBlock({
          id: 'd2-r1',
          blockType: 'break',
          category: 'rest',
          status: 'completed',
          durationMinutes: 10,
        }),
      ],
    }),
  ];

  const reviews: EveningReview[] = [];
  const summary = buildWeeklyProductivitySummary(plans, reviews, 7);

  assert.equal(summary.activeDaysCount, 2);
  assert.equal(summary.workAdherenceAvg, 75); // (50 + 100) / 2
  assert.equal(summary.restAdherenceAvg, 50); // (0 + 100) / 2
  assert.equal(summary.improvementDelta, 50);
  assert.equal(summary.trendDirection, 'up');
});

test('planUtils creates skeleton plans for empty days and accurately computes balance summary', () => {
  const profile: UserProfile = {
    uid: 'u1',
    displayName: 'Mamo',
    email: 'mamo@example.com',
    defaultWakeTime: '06:30',
    defaultSleepTime: '23:00',
    defaultPeakWindow: 'morning',
    focusMinutes: 50,
    breakMinutes: 10,
    bufferPercent: 15,
  };

  const blocks: TimeBlock[] = [
    makeBlock({
      id: 'b-late',
      title: 'تمرين جري',
      startTime: '18:00',
      endTime: '18:45',
      durationMinutes: 45,
      blockType: 'routine',
      category: 'sports',
    }),
    makeBlock({
      id: 'b-early',
      title: 'برمجة الميزة الجديدة',
      startTime: '09:00',
      endTime: '09:50',
      durationMinutes: 50,
      blockType: 'deep_work',
      category: 'tech_dev',
    }),
    makeBlock({
      id: 'b-break',
      title: 'استراحة',
      startTime: '09:50',
      endTime: '10:00',
      durationMinutes: 10,
      blockType: 'break',
      category: 'rest',
    }),
  ];

  const plan = createSkeletonPlanForDate('2026-11-26', profile, blocks);
  assert.equal(plan.dateKey, '2026-11-26');
  assert.equal(plan.blocks[0].id, 'b-early');
  assert.equal(plan.blocks[2].id, 'b-late');
  assert.equal(plan.top3NonNegotiables[0].title, 'برمجة الميزة الجديدة');
  assert.deepEqual(computeBalanceSummary(plan.blocks), {
    workStudyMins: 0,
    techDevMins: 50,
    sportsMins: 45,
    restMins: 10,
    bufferMins: 0,
  });
});

test('findFirstFreeSlot finds non-overlapping gaps respecting minStartHHMM', () => {
  const blocks: TimeBlock[] = [
    makeBlock({ id: 'b1', startTime: '08:00', endTime: '09:30', durationMinutes: 90 }),
    makeBlock({ id: 'b2', startTime: '10:30', endTime: '12:00', durationMinutes: 90 }),
  ];

  const slot1 = findFirstFreeSlot(blocks, '06:30', '23:00', 45, '08:00');
  assert.equal(slot1.startTime, '09:30');
  assert.equal(slot1.endTime, '10:15');
  assert.equal(slot1.fitsBeforeSleep, true);

  const slot2 = findFirstFreeSlot(blocks, '06:30', '23:00', 75, '08:00');
  assert.equal(slot2.startTime, '12:00');
  assert.equal(slot2.endTime, '13:15');
});

test('buildInitialPlanFromCommitments pulls active commitments matching weekday', () => {
  const profile: UserProfile = {
    uid: 'u1',
    displayName: 'Mamo',
    email: 'mamo@example.com',
    defaultWakeTime: '06:30',
    defaultSleepTime: '23:00',
    defaultPeakWindow: 'morning',
    focusMinutes: 50,
    breakMinutes: 10,
    bufferPercent: 15,
  };
  const dateKey = '2026-11-25'; // Wednesday (getDay() === 3)
  const commitments: Commitment[] = [
    {
      id: 'c-wed',
      userId: 'u1',
      title: 'محاضرة الأربعاء',
      category: 'work_study',
      startTime: '10:00',
      endTime: '11:30',
      daysOfWeek: [3],
      isActive: true,
    },
    {
      id: 'c-fri',
      userId: 'u1',
      title: 'تمرين الجمعة',
      category: 'sports',
      startTime: '17:00',
      endTime: '18:00',
      daysOfWeek: [5],
      isActive: true,
    },
  ];

  const plan = buildInitialPlanFromCommitments(dateKey, profile, commitments);
  assert.equal(plan.blocks.length, 1);
  assert.equal(plan.blocks[0].title, 'محاضرة الأربعاء');
  assert.equal(plan.blocks[0].blockType, 'fixed');
  assert.equal(plan.blocks[0].durationMinutes, 90);
});

test('buildMinimumViableDayBlocks preserves fixed/completed blocks and adds a 15-minute rescue step', () => {
  const plan = makePlan({
    blocks: [
      makeBlock({
        id: 'done-1',
        title: 'مهمة منجزة',
        startTime: '07:00',
        endTime: '07:45',
        durationMinutes: 45,
        status: 'completed',
      }),
      makeBlock({
        id: 'fixed-1',
        title: 'اجتماع ثابت',
        startTime: '09:00',
        endTime: '10:00',
        durationMinutes: 60,
        blockType: 'fixed',
        status: 'pending',
      }),
      makeBlock({
        id: 'heavy-1',
        title: 'كتابة التقرير الشامل',
        startTime: '10:30',
        endTime: '12:30',
        durationMinutes: 120,
        status: 'pending',
      }),
      makeBlock({
        id: 'heavy-2',
        title: 'تنظيف قاعدة البيانات',
        startTime: '13:00',
        endTime: '14:00',
        durationMinutes: 60,
        status: 'pending',
      }),
    ],
  });

  const mvdBlocks = buildMinimumViableDayBlocks(plan, '10:15');
  const rescue = mvdBlocks.find((b) => b.id.startsWith('mvd-'));
  assert.ok(rescue);
  assert.equal(rescue.durationMinutes, 15);
  assert.equal(rescue.cognitiveLoad, 'light');
  assert.equal(mvdBlocks.find((b) => b.id === 'done-1')?.status, 'completed');
  assert.equal(mvdBlocks.find((b) => b.id === 'heavy-2')?.status, 'deferred');
});

test('computeForgivingStreak tolerates 1 missed grace day without resetting', () => {
  const todayKey = '2026-11-25';
  const plans: DailyPlan[] = [
    makePlan({ dateKey: '2026-11-25', blocks: [makeBlock({ status: 'completed' })] }),
    makePlan({ dateKey: '2026-11-24', blocks: [makeBlock({ status: 'completed' })] }),
    // 2026-11-23 missed (grace day)
    makePlan({ dateKey: '2026-11-22', blocks: [makeBlock({ status: 'completed' })] }),
  ];

  const streak = computeForgivingStreak(plans, [], todayKey);
  assert.equal(streak.currentStreak, 3);
  assert.equal(streak.graceDayUsed, true);
  assert.equal(streak.activeDaysLast7, 3);
});

test('buildIcsContent produces valid VCALENDAR with VEVENT entries', () => {
  const plan = makePlan({
    dateKey: '2026-11-25',
    blocks: [
      makeBlock({
        id: 'ev1',
        title: 'برمجة مشروع التخرج',
        startTime: '09:00',
        endTime: '10:00',
        durationMinutes: 60,
        reasoning: 'وقت الذروة الصباحي',
      }),
      makeBlock({
        id: 'buf1',
        title: 'هامش احتياطي',
        startTime: '10:00',
        endTime: '10:15',
        durationMinutes: 15,
        blockType: 'buffer',
      }),
    ],
  });

  const ics = buildIcsContent(plan);
  assert.ok(ics.includes('BEGIN:VCALENDAR'));
  assert.ok(ics.includes('BEGIN:VEVENT'));
  assert.ok(ics.includes('SUMMARY:برمجة مشروع التخرج'));
  assert.ok(!ics.includes('هامش احتياطي'));
  assert.ok(ics.includes('END:VCALENDAR'));
});

