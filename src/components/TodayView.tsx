import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Battery,
  Bell,
  Bot,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Coffee,
  Download,
  Flame,
  HeartPulse,
  Layers,
  LayoutList,
  LifeBuoy,
  Lock,
  Maximize2,
  Moon,
  PenLine,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Shield,
  Sparkles,
  Zap,
} from 'lucide-react';
import type {
  BlockStatus,
  Commitment,
  DailyPlan,
  EnergyLevel,
  EveningReview,
  InboxTask,
  MonthlyGoal,
  SmartNotification,
  TaskCategory,
  TimeBlock,
  UserProfile,
} from '../types';
import {
  getNextOrOngoingBlock,
  getNowMinutesRelativeToDay,
  parseTimeRelativeToDay,
  parseTimeToMinutes,
  resolveBlockInterval,
} from '../services/notificationService';
import { computeForgivingStreak } from '../services/planUtils';
import {
  analyzeScheduleHealth,
  buildScheduleWithMandatoryBreaks,
  formatMinutesToHHMM,
} from '../services/scheduleHealthService';
import {
  BLOCK_TYPE_LABELS,
  CATEGORY_LABELS,
  COGNITIVE_LOAD_LABELS,
  EISENHOWER_LABELS,
  ENERGY_LABELS,
  formatArabicDateLabel,
  getDayOfWeekFromDateKey,
  getTodayDateKey,
  PEAK_WINDOW_PRESETS,
  shiftDateKey,
} from '../utils/labels';
import { BlockEditorModal } from './BlockEditorModal';
import { FocusTimerBanner } from './FocusTimerBanner';
import { QuickInboxBar } from './QuickInboxBar';
import { VisualTimeline } from './VisualTimeline';

interface TodayViewProps {
  dateKey: string;
  onChangeDateKey: (next: string) => void;
  profile: UserProfile;
  plan: DailyPlan | null;
  recentPlans?: DailyPlan[];
  eveningReviews?: EveningReview[];
  monthlyGoals?: MonthlyGoal[];
  inboxTasks?: InboxTask[];
  hasAnySavedPlan?: boolean;
  commitments: Commitment[];
  externalTimerBlockId: string | null;
  onClearExternalTimerBlock: () => void;
  isFocusMode: boolean;
  onSetFocusMode: (active: boolean) => void;
  onPhaseNotify: (notice: SmartNotification) => void;
  onOpenNotifySettings: () => void;
  onOpenCommitments?: () => void;
  onOpenComposer: () => void;
  onOpenAssistant?: () => void;
  onOpenWorkspaceSync?: () => void;
  onOpenReschedule: () => void;
  onUpdateBlocks: (blocks: TimeBlock[]) => Promise<void>;
  onBootstrapFromCommitments?: () => Promise<void>;
  onMinimumViableDay?: () => Promise<void>;
  onShutdownDay?: (rolloverBlocks: TimeBlock[]) => Promise<void>;
  onUpdateMiddayEnergy?: (energy: EnergyLevel) => Promise<void>;
  onExportICS?: () => void;
  onAddInboxTask?: (
    title: string,
    estimatedMinutes: number,
    category: TaskCategory
  ) => Promise<void>;
  onScheduleInboxTask?: (task: InboxTask) => Promise<void>;
  onToggleInboxTask?: (taskId: string, isCompleted: boolean) => Promise<void>;
  onDeleteInboxTask?: (taskId: string) => Promise<void>;
}

export function TodayView({
  dateKey,
  onChangeDateKey,
  profile,
  plan,
  recentPlans = [],
  eveningReviews = [],
  monthlyGoals = [],
  inboxTasks = [],
  hasAnySavedPlan = true,
  commitments,
  externalTimerBlockId,
  onClearExternalTimerBlock,
  isFocusMode,
  onSetFocusMode,
  onPhaseNotify,
  onOpenNotifySettings,
  onOpenCommitments,
  onOpenComposer,
  onOpenAssistant,
  onOpenWorkspaceSync,
  onOpenReschedule,
  onUpdateBlocks,
  onBootstrapFromCommitments,
  onMinimumViableDay,
  onShutdownDay,
  onUpdateMiddayEnergy,
  onExportICS,
  onAddInboxTask,
  onScheduleInboxTask,
  onToggleInboxTask,
  onDeleteInboxTask,
}: TodayViewProps) {
  const anchorWake = plan?.wakeTime || profile.defaultWakeTime || '05:00';
  const [filter, setFilter] = useState<'all' | 'pending' | 'completed'>('all');
  const [viewMode, setViewMode] = useState<'cards' | 'timeline'>('cards');
  const [timerBlock, setTimerBlock] = useState<TimeBlock | null>(null);
  const [starterTimerTitle, setStarterTimerTitle] = useState<string | null>(null);
  const [nowMins, setNowMins] = useState<number>(() => getNowMinutesRelativeToDay(anchorWake));
  const [dismissedHealthKey, setDismissedHealthKey] = useState<string | null>(null);
  const [applyingBreaks, setApplyingBreaks] = useState(false);
  const [breaksFeedback, setBreaksFeedback] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingBlock, setEditingBlock] = useState<TimeBlock | null>(null);
  const [slotDefaultRange, setSlotDefaultRange] = useState<{ startTime: string; endTime: string } | null>(null);
  const [bootstrapping, setBootstrapping] = useState(false);
  const [applyingRescue, setApplyingRescue] = useState(false);
  const [shuttingDown, setShuttingDown] = useState(false);
  const [rolloverOnShutdown, setRolloverOnShutdown] = useState(true);

  useEffect(() => {
    setNowMins(getNowMinutesRelativeToDay(anchorWake));
    const id = window.setInterval(() => setNowMins(getNowMinutesRelativeToDay(anchorWake)), 30000);
    return () => window.clearInterval(id);
  }, [anchorWake]);

  useEffect(() => {
    setBreaksFeedback(null);
  }, [dateKey]);

  useEffect(() => {
    if (!externalTimerBlockId || !plan) return;
    const found = plan.blocks.find((b) => b.id === externalTimerBlockId);
    if (found) {
      setStarterTimerTitle(null);
      setTimerBlock(found);
      onClearExternalTimerBlock();
    }
  }, [externalTimerBlockId, plan, onClearExternalTimerBlock]);

  const streak = useMemo(
    () => computeForgivingStreak(recentPlans, eveningReviews),
    [recentPlans, eveningReviews]
  );

  const goalMap = useMemo(
    () => new Map(monthlyGoals.map((g) => [g.id, g])),
    [monthlyGoals]
  );

  const dayOfWeek = getDayOfWeekFromDateKey(dateKey);
  const activeDayCommitments = commitments.filter(
    (c) => c.isActive && c.daysOfWeek.includes(dayOfWeek)
  );

  async function toggleBlockStatus(blockId: string) {
    if (!plan) return;
    const updated = plan.blocks.map((b) => {
      if (b.id !== blockId) return b;
      const nextStatus: BlockStatus = b.status === 'completed' ? 'pending' : 'completed';
      return { ...b, status: nextStatus };
    });
    if (timerBlock?.id === blockId) {
      setTimerBlock(null);
    }
    await onUpdateBlocks(updated);
  }

  async function markBlockDeferred(blockId: string) {
    if (!plan) return;
    const updated = plan.blocks.map((b) =>
      b.id === blockId
        ? { ...b, status: b.status === 'deferred' ? ('pending' as const) : ('deferred' as const) }
        : b
    );
    await onUpdateBlocks(updated);
  }

  async function handleCompleteFromTimer(blockId: string) {
    if (!plan) return;
    const updated = plan.blocks.map((b) =>
      b.id === blockId ? { ...b, status: 'completed' as const } : b
    );
    setTimerBlock(null);
    onSetFocusMode(false);
    await onUpdateBlocks(updated);
  }

  function enterFocusMode(preferredBlock?: TimeBlock) {
    if (!plan) return;
    if (preferredBlock) {
      setStarterTimerTitle(null);
      setTimerBlock(preferredBlock);
      onSetFocusMode(true);
      return;
    }
    if (timerBlock || starterTimerTitle) {
      onSetFocusMode(true);
      return;
    }
    const nextInfo = getNextOrOngoingBlock(plan, nowMins);
    const fallbackPending = plan.blocks.find((b) => b.status !== 'completed' && b.status !== 'deferred');
    const target = nextInfo?.block || fallbackPending || null;
    if (target) {
      setStarterTimerTitle(null);
      setTimerBlock(target);
    } else {
      setTimerBlock(null);
      setStarterTimerTitle(plan.fiveMinuteStarter.taskTitle);
    }
    onSetFocusMode(true);
  }

  const completedCount = plan ? plan.blocks.filter((b) => b.status === 'completed').length : 0;
  const totalCount = plan ? plan.blocks.length : 0;
  const completionPct = totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : 0;

  const visibleBlocks = plan
    ? plan.blocks.filter((b) => {
        if (filter === 'pending') return b.status !== 'completed';
        if (filter === 'completed') return b.status === 'completed';
        return true;
      })
    : [];

  const pendingFlexibleBlocks = plan
    ? plan.blocks.filter(
        (b) =>
          b.status !== 'completed' &&
          b.blockType !== 'break' &&
          b.blockType !== 'buffer' &&
          b.blockType !== 'fixed'
      )
    : [];

  const totalBalanceMins = plan
    ? Math.max(
        1,
        plan.balanceSummary.workStudyMins +
          plan.balanceSummary.techDevMins +
          plan.balanceSummary.sportsMins +
          plan.balanceSummary.restMins +
          plan.balanceSummary.bufferMins
      )
    : 1;

  const healthReport = plan
    ? analyzeScheduleHealth(plan, profile.breakMinutes || 10)
    : null;

  const healthSignature =
    plan && healthReport
      ? `${plan.dateKey}:${plan.blocks.map((b) => `${b.id}-${b.startTime}-${b.endTime}-${b.status}`).join('|')}`
      : '';

  const showHealthAlert =
    Boolean(healthReport && !healthReport.isHealthy) &&
    dismissedHealthKey !== healthSignature;

  async function handleInsertMandatoryBreaks() {
    if (!plan || !healthReport || healthReport.isHealthy) return;
    setApplyingBreaks(true);
    setBreaksFeedback(null);
    try {
      const updated = buildScheduleWithMandatoryBreaks(plan, healthReport);
      const insertedCount = updated.length - plan.blocks.length;
      await onUpdateBlocks(updated);
      setBreaksFeedback(
        insertedCount > 0
          ? 'تم إدراج فترات الراحة الإجبارية في جدولك لحماية تركيزك.'
          : 'تم تعديل الجدول وإدراج الاستراحة دون المساس بالتزاماتك الثابتة.'
      );
    } catch {
      setBreaksFeedback('تعذّر تحديث الجدول حالياً؛ يرجى المحاولة مرة أخرى.');
    } finally {
      setApplyingBreaks(false);
    }
  }

  async function handleSaveSingleBlock(saved: TimeBlock, isNew: boolean) {
    if (!plan) return;
    const nextBlocks = isNew
      ? [...plan.blocks, saved]
      : plan.blocks.map((b) => (b.id === saved.id ? saved : b));
    const sorted = nextBlocks
      .slice()
      .sort(
        (a, b) =>
          parseTimeRelativeToDay(a.startTime, anchorWake) -
          parseTimeRelativeToDay(b.startTime, anchorWake)
      )
      .slice(0, 40);
    await onUpdateBlocks(sorted);
  }

  async function handleDeleteSingleBlock(blockId: string) {
    if (!plan) return;
    if (timerBlock?.id === blockId) {
      setTimerBlock(null);
    }
    const nextBlocks = plan.blocks.filter((b) => b.id !== blockId);
    await onUpdateBlocks(nextBlocks);
  }

  async function handleShiftBlockQuick(blockId: string, deltaMins: number) {
    if (!plan) return;
    const updated = plan.blocks
      .map((b) => {
        if (b.id !== blockId) return b;
        const startAbs = parseTimeToMinutes(b.startTime) + deltaMins;
        const endAbs = parseTimeToMinutes(b.endTime) + deltaMins;
        return {
          ...b,
          startTime: formatMinutesToHHMM(startAbs),
          endTime: formatMinutesToHHMM(endAbs),
        };
      })
      .sort(
        (a, b) =>
          parseTimeRelativeToDay(a.startTime, anchorWake) -
          parseTimeRelativeToDay(b.startTime, anchorWake)
      );
    await onUpdateBlocks(updated);
  }

  async function handleMoveBlockToTime(blockId: string, newStartTime: string) {
    if (!plan) return;
    const updated = plan.blocks
      .map((b) => {
        if (b.id !== blockId) return b;
        const startAbs = parseTimeToMinutes(newStartTime);
        const endAbs = startAbs + (b.durationMinutes || 50);
        return {
          ...b,
          startTime: newStartTime,
          endTime: formatMinutesToHHMM(endAbs),
        };
      })
      .sort(
        (a, b) =>
          parseTimeRelativeToDay(a.startTime, anchorWake) -
          parseTimeRelativeToDay(b.startTime, anchorWake)
      );
    await onUpdateBlocks(updated);
  }

  async function handleBootstrapClick() {
    if (!onBootstrapFromCommitments || bootstrapping) return;
    setBootstrapping(true);
    try {
      await onBootstrapFromCommitments();
    } finally {
      setBootstrapping(false);
    }
  }

  async function handleRescueClick() {
    if (!onMinimumViableDay || applyingRescue) return;
    setApplyingRescue(true);
    setBreaksFeedback(null);
    try {
      await onMinimumViableDay();
      setBreaksFeedback('تم تفعيل وضع الإنقاذ: أبقينا الالتزامات الثابتة ووضعنا خطوة واحدة لمدة 15 دقيقة لحماية طاقتك.');
    } finally {
      setApplyingRescue(false);
    }
  }

  async function handleShutdownClick() {
    if (!onShutdownDay || shuttingDown) return;
    setShuttingDown(true);
    try {
      await onShutdownDay(rolloverOnShutdown ? pendingFlexibleBlocks : []);
    } finally {
      setShuttingDown(false);
    }
  }

  const ringRadius = 15;
  const ringCircumference = 2 * Math.PI * ringRadius;
  const ringOffset = ringCircumference * (1 - completionPct / 100);

  return (
    <div className="space-y-5">
      <div className="studio-panel-quiet rounded-2xl p-3 sm:px-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onChangeDateKey(shiftDateKey(dateKey, -1))}
            aria-label="اليوم السابق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300 transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <div className="px-2.5 text-center min-w-[126px]">
            <div className="text-base sm:text-[17px] font-bold font-display text-slate-900 dark:text-white leading-tight">
              {formatArabicDateLabel(dateKey)}
            </div>
            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums mt-0.5">
              {dateKey}
            </div>
          </div>

          <button
            type="button"
            onClick={() => onChangeDateKey(shiftDateKey(dateKey, 1))}
            aria-label="اليوم التالي"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300 transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          {dateKey !== getTodayDateKey() && (
            <button
              type="button"
              onClick={() => onChangeDateKey(getTodayDateKey())}
              className="min-h-[38px] px-3.5 py-1.5 mr-1 rounded-xl studio-well text-emerald-700 dark:text-[#14F1B8] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              العودة لليوم
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 px-2">
          <span
            className="flex items-center gap-1.5"
            title={
              streak.graceDayUsed
                ? 'سلسلة استمرارية مرنة: يوم التعافي الأسبوعي لا يكسر تقدمك'
                : 'سلسلة الاستمرارية المرنة (تسمح بيوم راحة أسبوعي دون كسر)'
            }
          >
            <Flame className="w-4 h-4 text-amber-500 dark:text-[#FBBF24]" />
            <span className="font-mono-nums font-bold text-slate-900 dark:text-slate-100">
              {streak.currentStreak} ي
            </span>
            <span className="hidden md:inline text-[11px] text-slate-500">
              ({streak.activeDaysLast7}/7)
            </span>
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span className="flex items-center gap-1.5">
            <Moon className="w-4 h-4 text-sky-600 dark:text-[#38BDF8]" />
            <span>النوم</span>
            <span className="font-mono-nums text-sm text-slate-900 dark:text-slate-100 font-semibold">
              {plan ? plan.sleepTime : profile.defaultSleepTime}
            </span>
          </span>
          <span className="text-slate-300 dark:text-slate-700" aria-hidden="true">·</span>
          <span>
            الذروة{' '}
            <span className="font-mono-nums text-sm text-slate-900 dark:text-slate-100 font-semibold">
              {plan
                ? `${plan.peakStart}–${plan.peakEnd}`
                : PEAK_WINDOW_PRESETS[profile.defaultPeakWindow].rangeLabel}
            </span>
          </span>
          {plan && (
            <>
              <span className="text-slate-300 dark:text-slate-700 hidden sm:inline" aria-hidden="true">·</span>
              <span className="hidden sm:inline-flex items-center gap-2">
                <svg className="w-8 h-8 -rotate-90" viewBox="0 0 38 38" aria-hidden="true">
                  <circle
                    cx="19"
                    cy="19"
                    r={ringRadius}
                    fill="none"
                    className="stroke-slate-200 dark:stroke-white/10"
                    strokeWidth="3"
                  />
                  <circle
                    cx="19"
                    cy="19"
                    r={ringRadius}
                    fill="none"
                    className="stroke-emerald-600 dark:stroke-[#14F1B8] transition-[stroke-dashoffset] duration-500 ease-out"
                    strokeWidth="3"
                    strokeLinecap="round"
                    strokeDasharray={ringCircumference}
                    strokeDashoffset={ringOffset}
                  />
                </svg>
                <span className="font-mono-nums text-sm text-slate-900 dark:text-slate-100 font-bold">
                  {completionPct}%
                </span>
              </span>
            </>
          )}
        </div>
      </div>

      {onAddInboxTask && onScheduleInboxTask && onToggleInboxTask && onDeleteInboxTask && (
        <QuickInboxBar
          inboxTasks={inboxTasks}
          hasActivePlan={Boolean(plan)}
          onAddInboxTask={onAddInboxTask}
          onScheduleInboxTask={onScheduleInboxTask}
          onToggleInboxTask={onToggleInboxTask}
          onDeleteInboxTask={onDeleteInboxTask}
        />
      )}

      {plan && dateKey === getTodayDateKey() && (() => {
        const nextInfo = getNextOrOngoingBlock(plan, nowMins);
        if (!nextInfo) return null;
        const notifyOn = profile.notifyEnabled ?? true;
        const leadMins = profile.notifyLeadMinutes ?? 5;
        return (
          <div className="studio-panel rounded-2xl px-4 py-3.5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="w-10 h-10 rounded-xl studio-well flex items-center justify-center shrink-0">
                <Bell className={`w-4 h-4 ${notifyOn ? 'text-emerald-600 dark:text-[#14F1B8]' : 'text-slate-400 dark:text-slate-500'}`} />
              </div>
              <div className="min-w-0 space-y-0.5">
                <div className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400">
                  {nextInfo.state === 'ongoing'
                    ? `الكتلة الجارية · متبقي ${nextInfo.minsRemaining} د`
                    : `الكتلة القادمة خلال ${nextInfo.minsUntilStart} د`}
                </div>
                <div className="flex items-center gap-2 min-w-0">
                  <span className="text-sm sm:text-[15px] font-bold text-slate-900 dark:text-white truncate">
                    {nextInfo.block.title}
                  </span>
                  <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                  <span className="font-mono-nums text-sm text-emerald-700 dark:text-[#14F1B8] font-semibold shrink-0">
                    {nextInfo.block.startTime}
                  </span>
                </div>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={onOpenNotifySettings}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl studio-well text-xs font-medium text-slate-700 dark:text-slate-200 hover:border-slate-300 dark:hover:border-white/25 transition-colors whitespace-nowrap"
              >
                {notifyOn ? `تنبيه قبل ${leadMins} د` : 'التنبيهات متوقفة'}
              </button>
              <button
                type="button"
                onClick={() => {
                  setStarterTimerTitle(null);
                  setTimerBlock(nextInfo.block);
                }}
                className="min-h-[40px] px-3.5 py-1.5 rounded-xl bg-emerald-500/10 dark:bg-white/[0.06] border border-emerald-600/35 dark:border-[#14F1B8]/40 text-xs font-bold text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/15 dark:hover:bg-[#14F1B8]/12 transition-colors whitespace-nowrap"
              >
                ابدأ 50/10
              </button>
              <button
                type="button"
                onClick={() => enterFocusMode(nextInfo.block)}
                className="min-h-[40px] px-4 py-1.5 rounded-xl studio-cta text-xs font-bold transition-all flex items-center gap-1.5 whitespace-nowrap"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                <span>التركيز الشامل</span>
              </button>
            </div>
          </div>
        );
      })()}

      {!plan ? (
        <div className="max-w-3xl mx-auto space-y-5">
          <div className="studio-panel rounded-3xl p-6 sm:p-9 space-y-6">
            <div className="space-y-3">
              <div className="text-xs font-mono-nums text-emerald-700 dark:text-[#14F1B8] font-semibold">
                CAPTAIN BRIEF · {dateKey}
              </div>
              <h2 className="text-2xl sm:text-[32px] font-bold text-slate-900 dark:text-white text-balance leading-tight">
                لا توجد خطة مهيكلة ليوم {formatArabicDateLabel(dateKey)} بعد
              </h2>
              <p className="text-sm sm:text-[15px] text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                تحدّث بصوتك أو اكتب مهامك بحرية، وسيقوم الكابتن بترتيبها وفق مصفوفة أيزنهاور، وتطبيق كتل {profile.focusMinutes}/{profile.breakMinutes}، وحماية ساعة نومك ({profile.defaultSleepTime}).
              </p>
            </div>

            <div className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-2 pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
              <span>الالتزامات الثابتة لهذا اليوم:</span>
              <span className="font-mono-nums text-slate-900 dark:text-slate-100 font-bold">
                {activeDayCommitments.length}
              </span>
              {activeDayCommitments.length > 0 && (
                <>
                  <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                  <span className="truncate max-w-md text-slate-700 dark:text-slate-300">
                    {activeDayCommitments.map((c) => `${c.title} (${c.startTime})`).join('، ')}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={onOpenComposer}
                className="w-full sm:w-auto min-h-[48px] px-7 py-3 rounded-2xl studio-cta font-bold text-sm active:scale-[0.985] transition-all flex items-center justify-center gap-2 whitespace-nowrap"
              >
                <Sparkles className="w-4 h-4" />
                <span>تخطيط اليوم بالصوت أو الكتابة</span>
              </button>

              {onBootstrapFromCommitments && (
                <button
                  type="button"
                  disabled={bootstrapping}
                  onClick={handleBootstrapClick}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-2xl studio-well text-slate-800 dark:text-slate-100 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 font-bold text-sm transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <CalendarPlus className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
                  <span>
                    {bootstrapping
                      ? 'جارٍ التهيئة...'
                      : `بدء اليوم من الالتزامات الثابتة (${activeDayCommitments.length})`}
                  </span>
                </button>
              )}

              {onOpenAssistant && (
                <button
                  type="button"
                  onClick={onOpenAssistant}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-2xl studio-well text-emerald-700 dark:text-[#14F1B8] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 font-bold text-sm active:scale-[0.985] transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Bot className="w-4 h-4" />
                  <span>اسأل كابتن AI وأضف مهامك</span>
                </button>
              )}
              {onOpenWorkspaceSync && (
                <button
                  type="button"
                  onClick={onOpenWorkspaceSync}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-3 rounded-2xl studio-well text-sky-700 dark:text-[#38BDF8] hover:border-sky-500/45 dark:hover:border-[#38BDF8]/45 font-bold text-sm active:scale-[0.985] transition-all flex items-center justify-center gap-2 whitespace-nowrap"
                >
                  <Calendar className="w-4 h-4" />
                  <span>مزامنة تقويم ومهام Google</span>
                </button>
              )}
            </div>
          </div>

          {!hasAnySavedPlan && (
            <div className="studio-panel-quiet rounded-3xl p-6 space-y-4">
              <div className="space-y-1">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  دليل البداية السريعة في Mamo Daily
                </h3>
                <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400">
                  ثلاث خطوات بسيطة لتحصل على جدول يومي واقعي يحترم طاقتك ونومك:
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 divide-y sm:divide-y-0 sm:divide-x sm:divide-x-reverse divide-slate-200/80 dark:divide-white/[0.08] border-t border-slate-200/80 dark:border-white/[0.08] pt-3">
                <button
                  type="button"
                  onClick={() => (onOpenCommitments || onOpenNotifySettings)()}
                  className="text-right py-3 sm:py-1 sm:pl-4 hover:opacity-90 transition-opacity space-y-1.5"
                >
                  <div className="text-sm font-mono-nums font-bold text-emerald-600 dark:text-[#14F1B8]">01</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">ضبط النوم والالتزامات</div>
                  <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    حدّد ساعة نومك، ذروة تركيزك، ومحاضراتك أو مواعيدك الثابتة.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={onOpenComposer}
                  className="text-right py-3 sm:py-1 sm:px-4 hover:opacity-90 transition-opacity space-y-1.5"
                >
                  <div className="text-sm font-mono-nums font-bold text-amber-600 dark:text-[#FBBF24]">02</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">أفرغ مهامك بحرية</div>
                  <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    سجّل صوتياً أو اكتب أهداف اليوم ليوزعها الكابتن بنظام 50/10.
                  </p>
                </button>
                <div className="text-right py-3 sm:py-1 sm:pr-4 space-y-1.5">
                  <div className="text-sm font-mono-nums font-bold text-sky-600 dark:text-[#38BDF8]">03</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-slate-100">ابدأ بـ 5 دقائق وراجع مساءً</div>
                  <p className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                    اكسر التسويف بوضعية التركيز الشامل وقيّم يومك قبل النوم.
                  </p>
                </div>
              </div>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-5 space-y-5">
            {(timerBlock || starterTimerTitle) && (() => {
              const nextBlockPreview = timerBlock
                ? (() => {
                    const idx = plan.blocks.findIndex((b) => b.id === timerBlock.id);
                    const next = idx >= 0
                      ? plan.blocks.slice(idx + 1).find((b) => b.status !== 'completed')
                      : null;
                    return next ? { title: next.title, startTime: next.startTime } : null;
                  })()
                : null;
              return (
                <FocusTimerBanner
                  activeBlock={timerBlock}
                  starterTitle={starterTimerTitle}
                  starterActionStep={plan.fiveMinuteStarter.actionStep}
                  nextBlockPreview={nextBlockPreview}
                  focusMinutes={profile.focusMinutes || 50}
                  breakMinutes={profile.breakMinutes || 10}
                  notifySound={profile.notifySound ?? true}
                  notifyPreBreak={profile.notifyPreBreak ?? true}
                  isFullscreen={isFocusMode}
                  onToggleFullscreen={() => onSetFocusMode(!isFocusMode)}
                  onPhaseNotify={onPhaseNotify}
                  onCompleteBlock={handleCompleteFromTimer}
                  onClose={() => {
                    setTimerBlock(null);
                    setStarterTimerTitle(null);
                    onSetFocusMode(false);
                  }}
                />
              );
            })()}

            {onUpdateMiddayEnergy && (
              <div className="studio-panel-quiet rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-slate-900 dark:text-white">
                    <Battery className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
                    <span>فحص طاقة منتصف اليوم</span>
                  </div>
                  {plan.middayEnergyCheck && (
                    <span className="text-[11px] font-semibold text-emerald-700 dark:text-[#14F1B8]">
                      {ENERGY_LABELS[plan.middayEnergyCheck]}
                    </span>
                  )}
                </div>

                <div className="grid grid-cols-3 gap-2">
                  {(['high', 'moderate', 'drained'] as EnergyLevel[]).map((lvl) => {
                    const active = plan.middayEnergyCheck === lvl;
                    return (
                      <button
                        key={lvl}
                        type="button"
                        onClick={() => onUpdateMiddayEnergy(lvl)}
                        className={`min-h-[38px] px-2 py-1.5 rounded-xl border text-xs font-semibold transition-colors ${
                          active
                            ? lvl === 'drained'
                              ? 'bg-amber-500/12 border-amber-500/45 text-amber-700 dark:text-[#FBBF24]'
                              : 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8]'
                            : 'studio-well text-slate-600 dark:text-slate-300 hover:border-slate-300'
                        }`}
                      >
                        {ENERGY_LABELS[lvl]}
                      </button>
                    );
                  })}
                </div>

                {plan.middayEnergyCheck === 'drained' && (
                  <div className="rounded-xl bg-amber-500/[0.08] border border-amber-500/30 p-3 space-y-2 text-xs text-slate-700 dark:text-slate-200">
                    <p className="leading-relaxed">
                      الأيام الثقيلة طبيعية جداً — لا تضغط على نفسك بإنجاز كامل القائمة. اكتفِ بمهمة إنقاذ واحدة لمدة 15 دقيقة لتحافظ على الإيقاع دون احتراق.
                    </p>
                    {onMinimumViableDay && (
                      <button
                        type="button"
                        disabled={applyingRescue}
                        onClick={handleRescueClick}
                        className="w-full min-h-[38px] px-3 py-1.5 rounded-lg bg-amber-500 dark:bg-[#FBBF24] text-white dark:text-[#060913] font-bold text-xs flex items-center justify-center gap-1.5"
                      >
                        <LifeBuoy className="w-3.5 h-3.5" />
                        <span>{applyingRescue ? 'جارٍ التبسيط...' : 'تفعيل وضع الإنقاذ (مهمة واحدة 15 د)'}</span>
                      </button>
                    )}
                  </div>
                )}
              </div>
            )}

            {plan.overloadWarning?.isOverloaded && (
              <div className="studio-panel-quiet rounded-2xl bg-amber-500/[0.08] border-amber-500/35 p-4 sm:p-5 space-y-2.5">
                <div className="flex items-center gap-2 text-amber-700 dark:text-[#FBBF24]">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <h3 className="text-sm sm:text-[15px] font-bold">تنبيه السعة والطاقة الواقعية</h3>
                </div>
                <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed">
                  {plan.overloadWarning.message}
                </p>
                {plan.overloadWarning.deferredSuggestions.length > 0 && (
                  <div className="pt-2 border-t border-amber-500/20 space-y-1">
                    <div className="text-xs font-semibold text-amber-700 dark:text-[#FBBF24]">
                      مقترح تأجيله لحماية طاقتك:
                    </div>
                    <ul className="space-y-1 text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 list-disc list-inside">
                      {plan.overloadWarning.deferredSuggestions.map((item, i) => (
                        <li key={i}>{item}</li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {showHealthAlert && healthReport && (
              <div className="studio-panel-quiet rounded-2xl bg-amber-500/[0.08] border-amber-500/35 p-4 sm:p-5 space-y-3">
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-[#FBBF24]">
                    <HeartPulse className="w-4 h-4 shrink-0" />
                    <h3 className="text-sm sm:text-[15px] font-bold">
                      {healthReport.stretches.some((s) => s.severity === 'critical')
                        ? 'خطر إرهاق ذهني: عمل متواصل يتجاوز الساعتين'
                        : 'تنبيه صحي: فترات عمل متواصلة بلا استراحة'}
                    </h3>
                  </div>
                  <span className="text-xs font-mono-nums font-bold text-amber-700 dark:text-[#FBBF24] shrink-0">
                    {healthReport.maxContinuousMinutes} د
                  </span>
                </div>

                <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed">
                  {healthReport.summaryMessage}
                </p>

                <ul className="space-y-2 border-t border-amber-500/20 pt-2.5">
                  {healthReport.stretches.map((stretch) => (
                    <li key={stretch.id} className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-300 leading-relaxed space-y-0.5">
                      <div className="flex items-center gap-2 font-mono-nums text-xs text-amber-700 dark:text-[#FBBF24]">
                        <span>
                          {stretch.severity === 'critical' ? 'إجهاد مرتفع' : 'تجاوز الحد الصحي'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>
                          {stretch.startTime} – {stretch.endTime}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{stretch.durationMinutes} دقيقة</span>
                      </div>
                      <p>{stretch.suggestionText}</p>
                    </li>
                  ))}
                </ul>

                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {healthReport.canAutoInsertAny && (
                    <button
                      type="button"
                      disabled={applyingBreaks}
                      onClick={handleInsertMandatoryBreaks}
                      className="flex-1 min-h-[44px] px-4 py-2 rounded-xl bg-amber-500 dark:bg-[#FBBF24] text-white dark:text-[#060913] font-bold text-xs hover:bg-amber-600 dark:hover:bg-amber-300 disabled:opacity-60 transition-colors flex items-center justify-center gap-1.5 whitespace-nowrap"
                    >
                      <Coffee className="w-4 h-4 shrink-0" />
                      <span>
                        {applyingBreaks ? 'جاري إدراج الاستراحات...' : 'إدراج فترات الراحة الإجبارية'}
                      </span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setDismissedHealthKey(healthSignature)}
                    className="min-h-[44px] px-4 py-2 rounded-xl studio-well text-slate-700 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white text-xs font-semibold transition-colors whitespace-nowrap"
                  >
                    تجاهل
                  </button>
                </div>
              </div>
            )}

            {breaksFeedback && (
              <div className="studio-panel-quiet border-emerald-500/40 dark:border-[#14F1B8]/40 rounded-2xl px-4 py-3 flex items-center justify-between gap-3 text-xs sm:text-[13px] text-emerald-700 dark:text-[#14F1B8]">
                <div className="flex items-center gap-2">
                  <Coffee className="w-4 h-4 shrink-0" />
                  <span>{breaksFeedback}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setBreaksFeedback(null)}
                  className="text-xs text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100 px-2 py-1"
                >
                  إغلاق
                </button>
              </div>
            )}

            <div className="studio-panel rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-amber-600 dark:text-[#FBBF24] text-xs sm:text-[13px] font-bold">
                  <Zap className="w-4 h-4 shrink-0" />
                  <span>خطوة البداية الفورية · {plan.fiveMinuteStarter.durationMinutes} دقائق</span>
                </div>
                <span className="font-mono-nums text-xs font-semibold text-slate-500 dark:text-slate-400">
                  05:00
                </span>
              </div>
              <div className="space-y-1.5">
                <h3 className="text-base sm:text-[17px] font-bold text-slate-900 dark:text-white leading-snug">
                  {plan.fiveMinuteStarter.taskTitle}
                </h3>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  {plan.fiveMinuteStarter.actionStep}
                </p>
              </div>
              <button
                type="button"
                onClick={() => {
                  setTimerBlock(null);
                  setStarterTimerTitle(plan.fiveMinuteStarter.taskTitle);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-xl bg-emerald-500/10 dark:bg-[#14F1B8]/10 border border-emerald-600/35 dark:border-[#14F1B8]/40 text-emerald-700 dark:text-[#14F1B8] font-bold text-xs sm:text-[13px] hover:bg-emerald-500/15 dark:hover:bg-[#14F1B8]/18 transition-colors flex items-center justify-center gap-2"
              >
                <Play className="w-4 h-4" />
                <span>ابدأ مؤقت الـ 5 دقائق لكسر التسويف</span>
              </button>
            </div>

            <div className="studio-panel rounded-3xl p-5 sm:p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-base sm:text-[17px] font-bold text-slate-900 dark:text-white">
                  أهم 3 أولويات لا يُسمح بتأجيلها
                </h3>
                <span className="text-xs text-amber-600 dark:text-[#FBBF24] font-mono-nums font-bold">
                  TOP 3
                </span>
              </div>

              <div className="divide-y divide-slate-200/80 dark:divide-white/[0.08]">
                {plan.top3NonNegotiables.map((item, idx) => (
                  <div key={idx} className="py-3.5 first:pt-0 last:pb-0 flex items-start gap-3.5">
                    <span className="font-mono-nums text-base font-bold text-amber-600 dark:text-[#FBBF24] pt-0.5 shrink-0">
                      0{idx + 1}
                    </span>
                    <div className="space-y-1 min-w-0">
                      <div className="text-[15px] font-bold text-slate-900 dark:text-slate-50 leading-snug">
                        {item.title}
                      </div>
                      <div className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed">
                        <span className="font-medium text-slate-800 dark:text-slate-200">
                          {CATEGORY_LABELS[item.category]}
                        </span>
                        <span className="mx-1.5 text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                        <span>{item.whyHighLeverage}</span>
                      </div>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="studio-panel-quiet rounded-3xl p-5 sm:p-6 space-y-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-base font-bold text-slate-900 dark:text-slate-100">
                  توازن اليوم المحسوب
                </h3>
                {healthReport && (
                  <span
                    className={`text-xs font-mono-nums font-semibold ${
                      healthReport.isHealthy
                        ? 'text-emerald-700 dark:text-[#14F1B8]'
                        : 'text-amber-600 dark:text-[#FBBF24]'
                    }`}
                  >
                    {healthReport.isHealthy ? 'وتيرة صحية' : 'ضغط عمل متواصل'} · أقصى مدة{' '}
                    {healthReport.maxContinuousMinutes} د
                  </span>
                )}
              </div>
              <div className="space-y-2.5 text-xs sm:text-[13px]">
                {[
                  { label: 'مهني ودراسة', mins: plan.balanceSummary.workStudyMins, color: 'bg-emerald-500 dark:bg-[#14F1B8]' },
                  { label: 'تطوير تقني', mins: plan.balanceSummary.techDevMins, color: 'bg-sky-500 dark:bg-[#38BDF8]' },
                  { label: 'رياضة وصحة', mins: plan.balanceSummary.sportsMins, color: 'bg-teal-500 dark:bg-emerald-400' },
                  { label: 'راحة واستشفاء', mins: plan.balanceSummary.restMins, color: 'bg-slate-400' },
                  { label: 'هامش طوارئ 15%', mins: plan.balanceSummary.bufferMins, color: 'bg-amber-500 dark:bg-[#FBBF24]' },
                ].map((row) => (
                  <div key={row.label} className="space-y-1">
                    <div className="flex items-center justify-between text-slate-700 dark:text-slate-200">
                      <span>{row.label}</span>
                      <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                        {row.mins} دقيقة
                      </span>
                    </div>
                    <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#060913]/90 overflow-hidden">
                      <div
                        className={`h-full rounded-full ${row.color}`}
                        style={{
                          width: `${Math.min(100, Math.round((row.mins / totalBalanceMins) * 100))}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>

          <div className="lg:col-span-7 space-y-5">
            <div className="studio-panel rounded-3xl p-5 sm:p-6 space-y-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-3">
                    <h3 className="text-xl sm:text-2xl font-bold tracking-tight text-slate-950 dark:text-white">
                      الجدول الزمني بالساعات
                    </h3>
                    <span className="text-sm font-mono-nums font-bold text-emerald-700 dark:text-[#14F1B8]">
                      {completedCount}/{totalCount}
                    </span>
                  </div>
                  <p className="text-[13px] sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                    {plan.captainBrief}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => enterFocusMode()}
                    className="min-h-[42px] px-4 py-2 rounded-xl studio-cta text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    <span>وضعية التركيز الشامل</span>
                  </button>
                  <button
                    type="button"
                    onClick={onOpenReschedule}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-slate-800 dark:text-slate-100 hover:border-amber-500/45 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <RefreshCw className="w-3.5 h-3.5 text-amber-600 dark:text-[#FBBF24]" />
                    <span>طارئ / إعادة جدولة</span>
                  </button>
                  {onMinimumViableDay && (
                    <button
                      type="button"
                      disabled={applyingRescue}
                      onClick={handleRescueClick}
                      title="تبسيط اليوم لمهمة واحدة لمدة 15 دقيقة مع حفظ الالتزامات الثابتة"
                      className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-amber-700 dark:text-[#FBBF24] hover:border-amber-500/45 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <LifeBuoy className="w-3.5 h-3.5" />
                      <span>وضع الإنقاذ 15د</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setEditingBlock(null);
                      setSlotDefaultRange(null);
                      setEditorOpen(true);
                    }}
                    disabled={plan.blocks.length >= 40}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-slate-800 dark:text-slate-100 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 disabled:opacity-50 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8]" />
                    <span>إضافة كتلة</span>
                  </button>
                  {onOpenAssistant && (
                    <button
                      type="button"
                      onClick={onOpenAssistant}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-emerald-700 dark:text-[#14F1B8] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Bot className="w-3.5 h-3.5" />
                      <span>كابتن AI</span>
                    </button>
                  )}
                  {onOpenWorkspaceSync && (
                    <button
                      type="button"
                      onClick={onOpenWorkspaceSync}
                      className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-sky-700 dark:text-[#38BDF8] hover:border-sky-500/45 dark:hover:border-[#38BDF8]/45 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Calendar className="w-3.5 h-3.5" />
                      <span>مزامنة Google</span>
                    </button>
                  )}
                  {onExportICS && (
                    <button
                      type="button"
                      onClick={onExportICS}
                      title="تصدير ملف تقويم .ics"
                      className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                    >
                      <Download className="w-3.5 h-3.5 text-sky-600 dark:text-[#38BDF8]" />
                      <span>تصدير .ics</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onOpenComposer}
                    className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-slate-800 dark:text-slate-100 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
                  >
                    <PenLine className="w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8]" />
                    <span>إعادة بناء الخطة</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
                <div className="flex flex-wrap items-center gap-2">
                  <div className="flex items-center gap-1 p-1 studio-well rounded-xl w-fit">
                    {(
                      [
                        { id: 'all', label: 'الكل' },
                        { id: 'pending', label: 'المتبقي' },
                        { id: 'completed', label: 'المنجز' },
                      ] as const
                    ).map((tab) => (
                      <button
                        key={tab.id}
                        type="button"
                        onClick={() => setFilter(tab.id)}
                        className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                          filter === tab.id
                            ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8] dark:shadow-none'
                            : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                        }`}
                      >
                        {tab.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1 p-1 studio-well rounded-xl w-fit">
                    <button
                      type="button"
                      onClick={() => setViewMode('cards')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap ${
                        viewMode === 'cards'
                          ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8] dark:shadow-none'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <LayoutList className="w-3.5 h-3.5" />
                      <span>قائمة</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode('timeline')}
                      className={`min-h-[36px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition-all whitespace-nowrap ${
                        viewMode === 'timeline'
                          ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8] dark:shadow-none'
                          : 'text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5" />
                      <span>الخط الزمني</span>
                    </button>
                  </div>
                </div>

                {totalCount > 0 && (
                  <div className="flex items-center gap-2.5 min-w-[140px] flex-1 sm:max-w-[200px]">
                    <div className="flex-1 h-2 rounded-full bg-slate-200 dark:bg-[#060913]/90 overflow-hidden">
                      <div
                        className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-teal-500 dark:from-[#14F1B8] dark:to-[#38BDF8] transition-all duration-300"
                        style={{
                          width: `${completionPct}%`,
                        }}
                      />
                    </div>
                    <span className="font-mono-nums text-xs font-bold text-slate-700 dark:text-slate-200 shrink-0">
                      {completionPct}%
                    </span>
                  </div>
                )}
              </div>

              {viewMode === 'timeline' ? (
                <VisualTimeline
                  plan={plan}
                  blocks={visibleBlocks}
                  dateKey={dateKey}
                  nowMins={nowMins}
                  monthlyGoals={monthlyGoals}
                  timerBlockId={timerBlock?.id || null}
                  onToggleStatus={toggleBlockStatus}
                  onStartTimer={(blk) => {
                    setStarterTimerTitle(null);
                    setTimerBlock(blk);
                  }}
                  onEditBlock={(blk) => {
                    setEditingBlock(blk);
                    setSlotDefaultRange(null);
                    setEditorOpen(true);
                  }}
                  onShiftBlock={handleShiftBlockQuick}
                  onMoveBlockToTime={handleMoveBlockToTime}
                  onAddAtSlot={(startTime, endTime) => {
                    setEditingBlock(null);
                    setSlotDefaultRange({ startTime, endTime });
                    setEditorOpen(true);
                  }}
                />
              ) : (
                <div className="space-y-1.5">
                  {visibleBlocks.length === 0 ? (
                    <p className="py-10 text-center text-sm text-slate-500">
                      لا توجد كتل زمنية ضمن هذا الفلتر.
                    </p>
                  ) : (
                    visibleBlocks.map((block, idx) => {
                      const isDone = block.status === 'completed';
                      const isDeferred = block.status === 'deferred';
                      const isTimerActive = timerBlock?.id === block.id;
                      const { start: startMins, end: endMins } = resolveBlockInterval(block, anchorWake);
                      const isCurrentBlock =
                        dateKey === getTodayDateKey() &&
                        !isDone &&
                        !isDeferred &&
                        nowMins >= startMins &&
                        nowMins < endMins;
                      const isRestOrBuffer =
                        block.blockType === 'break' || block.blockType === 'buffer';
                      const isLast = idx === visibleBlocks.length - 1;
                      const linkedGoal = block.linkedGoalId ? goalMap.get(block.linkedGoalId) : undefined;

                      const BlockIcon =
                        block.blockType === 'break'
                          ? Coffee
                          : block.blockType === 'fixed'
                            ? Lock
                            : block.blockType === 'buffer'
                              ? Shield
                              : block.blockType === 'deep_work'
                                ? Zap
                                : Layers;

                      return (
                        <div
                          key={block.id}
                          className={`relative flex items-stretch gap-3 sm:gap-4 rounded-2xl px-2.5 sm:px-3.5 py-3.5 transition-colors ${
                            isDone
                              ? 'opacity-55'
                              : isCurrentBlock
                                ? 'bg-emerald-500/[0.08] dark:bg-[#14F1B8]/[0.09] ring-1 ring-inset ring-emerald-500/35 dark:ring-[#14F1B8]/40'
                                : isRestOrBuffer
                                  ? 'bg-slate-900/[0.025] dark:bg-white/[0.025] hover:bg-slate-900/[0.045] dark:hover:bg-white/[0.045]'
                                  : 'hover:bg-slate-900/[0.04] dark:hover:bg-white/[0.045]'
                          }`}
                        >
                          <div className="hidden sm:flex flex-col items-end justify-start w-16 pt-0.5 shrink-0 font-mono-nums">
                            <span
                              className={`text-sm sm:text-[15px] font-bold ${
                                isCurrentBlock
                                  ? 'text-emerald-700 dark:text-[#14F1B8]'
                                  : isRestOrBuffer
                                    ? 'text-sky-600 dark:text-[#38BDF8]'
                                    : 'text-slate-800 dark:text-slate-100'
                              }`}
                            >
                              {block.startTime}
                            </span>
                            <span className="text-xs text-slate-500 dark:text-slate-400">
                              {block.durationMinutes} د
                            </span>
                          </div>

                          <div className="relative flex flex-col items-center pt-1 shrink-0">
                            <button
                              type="button"
                              onClick={() => toggleBlockStatus(block.id)}
                              aria-label={isDone ? 'إلغاء الإنجاز' : 'تعليم كمنجز'}
                              className={`relative z-10 min-h-[38px] min-w-[38px] sm:min-h-[34px] sm:min-w-[34px] rounded-full flex items-center justify-center transition-all ${
                                isDone
                                  ? 'bg-emerald-600 dark:bg-[#14F1B8] text-white dark:text-[#03130F]'
                                  : isCurrentBlock
                                    ? 'bg-white dark:bg-[#060913] border-2 border-emerald-600 dark:border-[#14F1B8] text-emerald-600 dark:text-[#14F1B8] shadow-[0_0_0_4px_rgba(16,185,129,0.16)] dark:shadow-[0_0_0_4px_rgba(20,241,184,0.18)]'
                                    : isRestOrBuffer
                                      ? 'bg-white dark:bg-[#060913] border border-sky-500/45 dark:border-[#38BDF8]/45 text-sky-600 dark:text-[#38BDF8] hover:border-sky-500 dark:hover:border-[#38BDF8]'
                                      : 'bg-white dark:bg-[#060913] border border-slate-300 dark:border-white/20 text-slate-500 dark:text-slate-300 hover:border-emerald-600 dark:hover:border-[#14F1B8] hover:text-emerald-600 dark:hover:text-[#14F1B8]'
                              }`}
                            >
                              {isDone ? (
                                <Check className="w-4 h-4 stroke-[2.5]" />
                              ) : (
                                <BlockIcon className="w-3.5 h-3.5" />
                              )}
                            </button>
                            {!isLast && (
                              <span
                                aria-hidden="true"
                                className="w-px flex-1 bg-slate-200 dark:bg-white/[0.10] mt-1.5 -mb-4"
                              />
                            )}
                          </div>

                          <div className="flex-1 min-w-0 flex items-start justify-between gap-2.5 pt-0.5">
                            <div className="space-y-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs sm:text-[13px]">
                                <span
                                  className={`sm:hidden font-mono-nums font-bold ${
                                    isCurrentBlock
                                      ? 'text-emerald-700 dark:text-[#14F1B8]'
                                      : 'text-slate-700 dark:text-slate-200'
                                  }`}
                                >
                                  {block.startTime}–{block.endTime}
                                </span>
                                <span className="hidden sm:inline font-mono-nums text-slate-500 dark:text-slate-400 font-medium">
                                  {block.startTime} – {block.endTime}
                                </span>
                                <span className="text-slate-400 dark:text-slate-600 sm:hidden" aria-hidden="true">·</span>
                                <span className="text-slate-500 dark:text-slate-400 font-mono-nums sm:hidden">
                                  {block.durationMinutes} د
                                </span>
                                {isCurrentBlock && (
                                  <>
                                    <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                                    <span className="text-emerald-700 dark:text-[#14F1B8] font-bold">
                                      جارٍ الآن
                                    </span>
                                  </>
                                )}
                                {isDeferred && (
                                  <>
                                    <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                                    <span className="text-amber-600 dark:text-[#FBBF24] font-semibold">
                                      مؤجّل
                                    </span>
                                  </>
                                )}
                              </div>

                              <div
                                className={`text-[15px] sm:text-base font-bold leading-snug ${
                                  isDone
                                    ? 'line-through text-slate-400 dark:text-slate-500'
                                    : 'text-slate-900 dark:text-white'
                                }`}
                              >
                                {block.title}
                              </div>

                              <div className="text-xs sm:text-[13px] text-slate-600 dark:text-slate-400 leading-relaxed flex flex-wrap items-center gap-x-1.5">
                                <span
                                  className={
                                    isRestOrBuffer
                                      ? 'text-sky-600 dark:text-[#38BDF8] font-medium'
                                      : 'text-slate-800 dark:text-slate-200 font-medium'
                                  }
                                >
                                  {BLOCK_TYPE_LABELS[block.blockType]}
                                </span>
                                <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                                <span>{EISENHOWER_LABELS[block.eisenhower]}</span>
                                <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                                <span>{CATEGORY_LABELS[block.category]}</span>
                                {block.cognitiveLoad && (
                                  <>
                                    <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                                    <span>{COGNITIVE_LOAD_LABELS[block.cognitiveLoad]}</span>
                                  </>
                                )}
                                {linkedGoal && (
                                  <>
                                    <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                                    <span className="text-emerald-700 dark:text-[#14F1B8] font-medium">
                                      هدف: {linkedGoal.title}
                                    </span>
                                  </>
                                )}
                              </div>

                              {block.reasoning && (
                                <p className="text-xs sm:text-[13px] text-slate-500 dark:text-slate-400 leading-relaxed">
                                  {block.reasoning}
                                </p>
                              )}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              {!isDone && block.blockType !== 'buffer' && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    setStarterTimerTitle(null);
                                    setTimerBlock(block);
                                  }}
                                  aria-label="تشغيل مؤقت التركيز لهذه الكتلة"
                                  className={`min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center border transition-colors ${
                                    isTimerActive
                                      ? 'bg-emerald-500/15 dark:bg-[#14F1B8]/18 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8]'
                                      : 'studio-well text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/50 hover:text-emerald-700 dark:hover:text-[#14F1B8]'
                                  }`}
                                >
                                  <Play className="w-4 h-4" />
                                </button>
                              )}

                              <button
                                type="button"
                                onClick={() => {
                                  setEditingBlock(block);
                                  setSlotDefaultRange(null);
                                  setEditorOpen(true);
                                }}
                                aria-label="تعديل هذه الكتلة"
                                title="تعديل الكتلة"
                                className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center studio-well text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/25 hover:text-slate-950 dark:hover:text-white transition-colors"
                              >
                                <Pencil className="w-4 h-4" />
                              </button>

                              {!isDone && block.blockType !== 'fixed' && (
                                <button
                                  type="button"
                                  onClick={() => markBlockDeferred(block.id)}
                                  aria-label="تأجيل المهمة"
                                  title="تأجيل"
                                  className={`min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center border transition-colors ${
                                    isDeferred
                                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-[#FBBF24]'
                                      : 'studio-well text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-[#FBBF24]'
                                  }`}
                                >
                                  <Clock className="w-4 h-4" />
                                </button>
                              )}
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              )}
            </div>

            {onShutdownDay && (
              <div className="studio-panel-quiet rounded-3xl p-5 sm:p-6 space-y-3.5">
                {plan.isShutdownCompleted ? (
                  <div className="flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3">
                      <CheckCircle2 className="w-5 h-5 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
                      <div>
                        <div className="text-sm font-bold text-slate-900 dark:text-white">
                          تم إغلاق اليوم بسلام وأمان النوم
                        </div>
                        <p className="text-xs text-slate-600 dark:text-slate-400">
                          ذهنك خالٍ الآن للراحة والاستشفاء قبل ساعة نومك ({plan.sleepTime}).
                        </p>
                      </div>
                    </div>
                  </div>
                ) : (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
                        <Moon className="w-4 h-4 text-sky-600 dark:text-[#38BDF8]" />
                        <span>طقوس إغلاق اليوم وأمان النوم</span>
                      </div>
                      <span className="text-xs font-mono-nums text-slate-500 dark:text-slate-400">
                        أُنجز {completedCount}/{totalCount}
                      </span>
                    </div>

                    <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                      أغلق يومك بوعي لتفريغ الحمل الذهني قبل النوم ({plan.sleepTime}). المهام المؤجلة أو المتبقية يمكن حفظها بأمان في صندوق الالتقاط السريع حتى لا تبقى في ذهنك ليلاً.
                    </p>

                    {pendingFlexibleBlocks.length > 0 && (
                      <label className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={rolloverOnShutdown}
                          onChange={(e) => setRolloverOnShutdown(e.target.checked)}
                          className="rounded accent-emerald-600"
                        />
                        <span>
                          نقل {pendingFlexibleBlocks.length} مهام مرنة غير مكتملة تلقائياً إلى صندوق الالتقاط السريع للغد
                        </span>
                      </label>
                    )}

                    <button
                      type="button"
                      disabled={shuttingDown}
                      onClick={handleShutdownClick}
                      className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl bg-sky-500/12 dark:bg-[#38BDF8]/12 border border-sky-500/35 text-sky-700 dark:text-[#38BDF8] hover:bg-sky-500/20 font-bold text-xs flex items-center justify-center gap-2 transition-colors"
                    >
                      <Moon className="w-4 h-4" />
                      <span>{shuttingDown ? 'جارٍ إغلاق اليوم...' : 'إغلاق اليوم وأمان النوم'}</span>
                    </button>
                  </>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      <BlockEditorModal
        isOpen={editorOpen}
        block={editingBlock}
        defaultRange={slotDefaultRange}
        monthlyGoals={monthlyGoals}
        anchorWakeTime={anchorWake}
        onClose={() => {
          setEditorOpen(false);
          setEditingBlock(null);
          setSlotDefaultRange(null);
        }}
        onSaveBlock={handleSaveSingleBlock}
        onDeleteBlock={handleDeleteSingleBlock}
      />
    </div>
  );
}
