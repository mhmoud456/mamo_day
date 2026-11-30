import { useMemo, useState } from 'react';
import {
  BarChart3,
  CalendarPlus,
  Flame,
  Minus,
  Moon,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import {
  Area,
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { useTheme } from '../hooks/useTheme';
import {
  buildWeeklyProductivitySummary,
  type DailyCommitmentPoint,
} from '../services/insightsAnalyticsService';
import { computeForgivingStreak } from '../services/planUtils';
import type { DailyPlan, EveningReview, MonthlyGoal } from '../types';
import {
  ENERGY_LABELS,
  formatArabicDateLabel,
  getTodayDateKey,
} from '../utils/labels';
import { MonthlyGoals } from './MonthlyGoals';

interface InsightsViewProps {
  reviews: EveningReview[];
  plans: DailyPlan[];
  monthlyGoals: MonthlyGoal[];
  onSaveMonthlyGoal: (
    goal: Omit<MonthlyGoal, 'userId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean
  ) => Promise<void>;
  onUpdateMonthlyGoalProgress: (goalId: string, currentValue: number) => Promise<void>;
  onDeleteMonthlyGoal: (goalId: string) => Promise<void>;
  onSelectDateAndGoToday: (dateKey: string) => void;
}

interface ChartTooltipProps {
  active?: boolean;
  payload?: Array<{ payload: DailyCommitmentPoint }>;
}

function AdherenceTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div
      dir="rtl"
      className="studio-panel rounded-xl px-3.5 py-2.5 text-xs space-y-1.5 min-w-[195px]"
    >
      <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between gap-3">
        <span>{point.fullLabel}</span>
        <span className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
          {point.dateKey}
        </span>
      </div>
      {!point.hasData ? (
        <div className="text-slate-500 dark:text-slate-400">لا توجد خطة أو مراجعة مسجلة</div>
      ) : (
        <div className="space-y-1 pt-1 border-t border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center justify-between gap-4">
            <span className="text-emerald-700 dark:text-[#14F1B8]">الالتزام بكتل العمل</span>
            <span className="font-mono-nums font-semibold text-slate-900 dark:text-slate-100">
              {point.workAdherenceRate !== null ? `${point.workAdherenceRate}%` : '—'}
              {point.plannedWorkBlocks > 0 && (
                <span className="text-slate-500 dark:text-slate-400 font-normal">
                  {' '}
                  ({point.completedWorkBlocks}/{point.plannedWorkBlocks})
                </span>
              )}
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sky-600 dark:text-[#38BDF8]">الالتزام بكتل الراحة</span>
            <span className="font-mono-nums font-semibold text-slate-900 dark:text-slate-100">
              {point.restAdherenceRate !== null ? `${point.restAdherenceRate}%` : '—'}
              {point.plannedRestBlocks > 0 && (
                <span className="text-slate-500 dark:text-slate-400 font-normal">
                  {' '}
                  ({point.completedRestBlocks}/{point.plannedRestBlocks})
                </span>
              )}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

function MinutesTooltip({ active, payload }: ChartTooltipProps) {
  if (!active || !payload || payload.length === 0) return null;
  const point = payload[0].payload;

  return (
    <div
      dir="rtl"
      className="studio-panel rounded-xl px-3.5 py-2.5 text-xs space-y-1.5 min-w-[205px]"
    >
      <div className="font-bold text-slate-900 dark:text-white flex items-center justify-between gap-3">
        <span>{point.fullLabel}</span>
        <span className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
          {point.dateKey}
        </span>
      </div>
      {!point.hasData ? (
        <div className="text-slate-500 dark:text-slate-400">لا توجد كتل زمنية مسجلة</div>
      ) : (
        <div className="space-y-1 pt-1 border-t border-slate-200/80 dark:border-white/[0.08]">
          <div className="flex items-center justify-between gap-4">
            <span className="text-emerald-700 dark:text-[#14F1B8]">عمل منجز</span>
            <span className="font-mono-nums font-semibold text-slate-900 dark:text-slate-100">
              {point.completedWorkMins} د
              <span className="text-slate-500 dark:text-slate-400 font-normal">
                {' '}
                / {point.plannedWorkMins} د
              </span>
            </span>
          </div>
          <div className="flex items-center justify-between gap-4">
            <span className="text-sky-600 dark:text-[#38BDF8]">راحة واستشفاء</span>
            <span className="font-mono-nums font-semibold text-slate-900 dark:text-slate-100">
              {point.completedRestMins} د
              <span className="text-slate-500 dark:text-slate-400 font-normal">
                {' '}
                / {point.plannedRestMins} د
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function InsightsView({
  reviews,
  plans,
  monthlyGoals,
  onSaveMonthlyGoal,
  onUpdateMonthlyGoalProgress,
  onDeleteMonthlyGoal,
  onSelectDateAndGoToday,
}: InsightsViewProps) {
  const [windowDays, setWindowDays] = useState<7 | 14>(7);
  const { isDark } = useTheme();

  const summary = useMemo(
    () => buildWeeklyProductivitySummary(plans, reviews, windowDays),
    [plans, reviews, windowDays]
  );

  const avgCompletion =
    reviews.length > 0
      ? Math.round(reviews.reduce((sum, r) => sum + r.completionRate, 0) / reviews.length)
      : summary.workAdherenceAvg;

  const sleepProtectedCount = reviews.filter((r) => r.sleepProtected).length;
  const completedWorkHours = (summary.totalCompletedWorkMins / 60).toFixed(1);
  const forgivingStreak = useMemo(
    () => computeForgivingStreak(plans, reviews),
    [plans, reviews]
  );

  const workColor = isDark ? '#14F1B8' : '#059669';
  const restColor = isDark ? '#38BDF8' : '#0284C7';
  const gridStroke = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.08)';
  const axisTickColor = isDark ? '#9FB0C8' : '#475569';
  const axisLineColor = isDark ? 'rgba(255,255,255,0.1)' : 'rgba(15,23,42,0.12)';
  const refLineColor = isDark ? 'rgba(255,255,255,0.24)' : 'rgba(15,23,42,0.22)';
  const dotOutlineColor = isDark ? '#060913' : '#FFFFFF';
  const activeDotOutline = isDark ? '#F3F7FF' : '#0F172A';
  const cursorFill = isDark ? 'rgba(255,255,255,0.05)' : 'rgba(15,23,42,0.04)';

  return (
    <div className="space-y-6">
      <div className="studio-panel rounded-3xl grid grid-cols-2 lg:grid-cols-4 divide-y lg:divide-y-0 lg:divide-x lg:divide-x-reverse divide-slate-200/80 dark:divide-white/[0.08] overflow-hidden">
        <div className="p-5 space-y-1.5">
          <div className="text-xs text-slate-600 dark:text-slate-400">الالتزام بكتل العمل</div>
          <div className="font-mono-nums text-3xl font-bold text-emerald-600 dark:text-[#14F1B8]">
            {summary.workAdherenceAvg}%
          </div>
          <div className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
            {completedWorkHours} ساعة منجزة
          </div>
        </div>

        <div className="p-5 space-y-1.5 border-r border-slate-200/80 dark:border-white/[0.08] lg:border-r-0">
          <div className="text-xs text-slate-600 dark:text-slate-400">الالتزام بكتل الراحة</div>
          <div className="font-mono-nums text-3xl font-bold text-sky-600 dark:text-[#38BDF8]">
            {summary.restAdherenceAvg}%
          </div>
          <div className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
            {summary.totalCompletedRestMins} د استشفاء
          </div>
        </div>

        <div className="p-5 space-y-1.5">
          <div className="text-xs text-slate-600 dark:text-slate-400">متوسط الإنجاز والاستمرارية</div>
          <div className="font-mono-nums text-3xl font-bold text-slate-900 dark:text-white flex items-baseline gap-2.5">
            <span>{avgCompletion}%</span>
            <span className="text-sm text-amber-600 dark:text-[#FBBF24] inline-flex items-center gap-1">
              <Flame className="w-3.5 h-3.5" />
              {forgivingStreak.currentStreak} ي
            </span>
          </div>
          <div className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
            {reviews.length} مراجعة · {forgivingStreak.activeDaysLast7}/7 أيام مرنة
          </div>
        </div>

        <div className="p-5 space-y-1.5 border-r border-slate-200/80 dark:border-white/[0.08] lg:border-r-0">
          <div className="text-xs text-slate-600 dark:text-slate-400">حماية النوم</div>
          <div className="font-mono-nums text-3xl font-bold text-amber-600 dark:text-[#FBBF24]">
            {sleepProtectedCount}/{reviews.length}
          </div>
          <div className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
            {plans.length} خطة محفوظة
          </div>
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
        <section className="xl:col-span-7 studio-panel rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1.5">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                تحليل الالتزام بكتل العمل والراحة
              </h2>
            </div>

            <div className="flex items-center gap-2 text-xs">
              {summary.trendDirection === 'up' && (
                <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
              )}
              {summary.trendDirection === 'down' && (
                <TrendingDown className="w-4 h-4 text-amber-600 dark:text-[#FBBF24] shrink-0" />
              )}
              {(summary.trendDirection === 'steady' ||
                summary.trendDirection === 'insufficient') && (
                <Minus className="w-4 h-4 text-slate-500 dark:text-slate-400 shrink-0" />
              )}
              <span
                className={
                  summary.trendDirection === 'up'
                    ? 'text-emerald-700 dark:text-[#14F1B8]'
                    : summary.trendDirection === 'down'
                      ? 'text-amber-600 dark:text-[#FBBF24]'
                      : 'text-slate-600 dark:text-slate-400'
                }
              >
                {summary.trendSummaryText}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-1 p-1 studio-well rounded-xl">
            <button
              type="button"
              onClick={() => setWindowDays(7)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                windowDays === 7
                  ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8] dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              آخر 7 أيام
            </button>
            <button
              type="button"
              onClick={() => setWindowDays(14)}
              className={`min-h-[38px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap shrink-0 ${
                windowDays === 14
                  ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8] dark:shadow-none'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              آخر 14 يوماً
            </button>
          </div>
        </div>

        {summary.activeDaysCount === 0 ? (
          <div className="py-10 text-center space-y-4 border-t border-slate-200/80 dark:border-white/[0.08]">
            <p className="text-sm text-slate-600 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              لا توجد بيانات كتل زمنية كافية للرسم البياني بعد. أنشئ خطة اليوم وأنجز كتل العمل والراحة لتتبع تحسن إنتاجيتك أسبوعياً.
            </p>
            <button
              type="button"
              onClick={() => onSelectDateAndGoToday(getTodayDateKey())}
              className="min-h-[44px] px-5 py-2.5 rounded-xl studio-cta font-bold text-xs transition-all inline-flex items-center gap-2 whitespace-nowrap"
            >
              <CalendarPlus className="w-4 h-4" />
              <span>تخطيط اليوم الآن</span>
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-1 gap-6 pt-4 border-t border-slate-200/80 dark:border-white/[0.08]">
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  نسبة الالتزام اليومي (%)
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-emerald-600 dark:bg-[#14F1B8] inline-block" aria-hidden="true" />
                    كتل العمل
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-0.5 bg-sky-600 dark:bg-[#38BDF8] inline-block" aria-hidden="true" />
                    كتل الراحة
                  </span>
                </div>
              </div>

              <div dir="ltr" className="w-full h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <ComposedChart
                    data={summary.days}
                    margin={{ top: 10, right: 12, left: -18, bottom: 0 }}
                  >
                    <defs>
                      <linearGradient id="workAdherenceGrad" x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={workColor} stopOpacity={0.32} />
                        <stop offset="95%" stopColor={workColor} stopOpacity={0.0} />
                      </linearGradient>
                    </defs>
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      stroke={axisTickColor}
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={{ stroke: axisLineColor }}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      ticks={[0, 25, 50, 75, 100]}
                      stroke={axisTickColor}
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                      unit="%"
                    />
                    <ReferenceLine
                      y={80}
                      stroke={refLineColor}
                      strokeDasharray="4 4"
                    />
                    <Tooltip
                      content={<AdherenceTooltip />}
                      cursor={{ stroke: axisLineColor, strokeWidth: 1 }}
                    />
                    <Area
                      type="monotone"
                      dataKey="workAdherenceRate"
                      name="الالتزام بكتل العمل"
                      stroke={workColor}
                      strokeWidth={2.5}
                      fillOpacity={1}
                      fill="url(#workAdherenceGrad)"
                      connectNulls
                      dot={{ r: 3.5, fill: workColor, stroke: dotOutlineColor, strokeWidth: 1.5 }}
                      activeDot={{ r: 5, fill: workColor, stroke: activeDotOutline, strokeWidth: 1.5 }}
                    />
                    <Line
                      type="monotone"
                      dataKey="restAdherenceRate"
                      name="الالتزام بكتل الراحة"
                      stroke={restColor}
                      strokeWidth={2}
                      connectNulls
                      dot={{ r: 3, fill: restColor, stroke: dotOutlineColor, strokeWidth: 1.5 }}
                      activeDot={{ r: 5, fill: restColor, stroke: activeDotOutline, strokeWidth: 1.5 }}
                    />
                  </ComposedChart>
                </ResponsiveContainer>
              </div>
            </div>

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  توزيع الدقائق المنجزة (عمل مقابل راحة)
                </h3>
                <div className="flex items-center gap-3 text-[11px] text-slate-600 dark:text-slate-300">
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-emerald-600 dark:bg-[#14F1B8] inline-block" aria-hidden="true" />
                    عمل منجز
                  </span>
                  <span className="inline-flex items-center gap-1.5">
                    <span className="w-2.5 h-2.5 rounded-xs bg-sky-600 dark:bg-[#38BDF8] inline-block" aria-hidden="true" />
                    راحة منجزة
                  </span>
                </div>
              </div>

              <div dir="ltr" className="w-full h-[250px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart
                    data={summary.days}
                    margin={{ top: 10, right: 12, left: -12, bottom: 0 }}
                    barGap={4}
                  >
                    <CartesianGrid stroke={gridStroke} strokeDasharray="3 3" vertical={false} />
                    <XAxis
                      dataKey="shortLabel"
                      stroke={axisTickColor}
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={{ stroke: axisLineColor }}
                      tickLine={false}
                    />
                    <YAxis
                      stroke={axisTickColor}
                      tick={{ fill: axisTickColor, fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip
                      content={<MinutesTooltip />}
                      cursor={{ fill: cursorFill }}
                    />
                    <Bar
                      dataKey="completedWorkMins"
                      name="دقائق العمل المنجزة"
                      fill={workColor}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={24}
                    />
                    <Bar
                      dataKey="completedRestMins"
                      name="دقائق الراحة المنجزة"
                      fill={restColor}
                      radius={[6, 6, 0, 0]}
                      maxBarSize={24}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>
        )}
        </section>

        <div className="xl:col-span-5">
          <MonthlyGoals
            goals={monthlyGoals}
            onSaveGoal={onSaveMonthlyGoal}
            onUpdateProgress={onUpdateMonthlyGoalProgress}
            onDeleteGoal={onDeleteMonthlyGoal}
          />
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 studio-panel-quiet rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              سجل أنماط التسويف والتوصيات
            </h2>
          </div>

          {reviews.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">
              سجّل أول مراجعة مسائية ليبدأ الكابتن بتكوين ذاكرة أنماط التسويف والطاقة الخاصة بك.
            </p>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-white/[0.08]">
              {reviews.map((rev) => (
                <div key={rev.dateKey} className="py-4 first:pt-0 last:pb-0 space-y-2">
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-slate-800 dark:text-slate-100">
                      {formatArabicDateLabel(rev.dateKey)} ·{' '}
                      <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                        {rev.dateKey}
                      </span>
                    </span>
                    <span className="text-slate-500 dark:text-slate-400">
                      <span className="font-mono-nums font-semibold text-emerald-700 dark:text-[#14F1B8]">
                        {rev.completionRate}%
                      </span>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                      <span>{ENERGY_LABELS[rev.energyLevel]}</span>
                      <span className="mx-1.5 text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                      <span className="inline-flex items-center gap-1">
                        <Moon className="w-3 h-3 text-sky-600 dark:text-[#38BDF8]" />
                        {rev.sleepProtected ? 'نوم محمي' : 'سهر'}
                      </span>
                    </span>
                  </div>

                  <p className="text-xs text-amber-700 dark:text-[#FBBF24]/95 leading-relaxed">
                    النمط: {rev.procrastinationPattern}
                  </p>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    التوصية: {rev.tomorrowAdjustment}
                  </p>
                  {rev.implementationIntention?.ifTrigger && rev.implementationIntention?.thenAction && (
                    <p className="text-[11px] text-emerald-700 dark:text-[#14F1B8] leading-relaxed">
                      نية التنفيذ (إذا ← إذن): إذا {rev.implementationIntention.ifTrigger} ←{' '}
                      {rev.implementationIntention.thenAction}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 studio-panel-quiet rounded-3xl p-5 sm:p-6 space-y-4">
          <h2 className="text-lg font-bold text-slate-900 dark:text-white">أرشيف الجداول اليومية</h2>
          {plans.length === 0 ? (
            <p className="py-6 text-sm text-slate-500">لا توجد خطط سابقة محفوظة بعد.</p>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-white/[0.08]">
              {plans.slice(0, 14).map((p) => {
                const done = p.blocks.filter((b) => b.status === 'completed').length;
                return (
                  <button
                    key={p.dateKey}
                    type="button"
                    onClick={() => onSelectDateAndGoToday(p.dateKey)}
                    className="w-full py-3 flex items-center justify-between gap-3 text-right hover:bg-slate-900/[0.035] dark:hover:bg-white/[0.04] px-2.5 -mx-2.5 rounded-xl transition-colors min-h-[52px]"
                  >
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900 dark:text-slate-100">
                        {formatArabicDateLabel(p.dateKey)}
                      </div>
                      <div className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-[220px]">
                        {p.top3NonNegotiables[0]?.title || p.captainBrief}
                      </div>
                    </div>
                    <div className="text-left shrink-0">
                      <div className="font-mono-nums text-xs font-semibold text-emerald-700 dark:text-[#14F1B8]">
                        {done}/{p.blocks.length}
                      </div>
                      <div className="font-mono-nums text-[11px] text-slate-500">
                        {p.dateKey}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
