import { useEffect, useState } from 'react';
import { Loader2, Sparkles, X } from 'lucide-react';
import { motion } from 'motion/react';
import type {
  Commitment,
  DailyPlan,
  EveningReview,
  InboxTask,
  MonthlyGoal,
  PeakWindow,
  UserProfile,
} from '../types';
import { authFetch } from '../utils/authFetch';
import { getDayOfWeekFromDateKey, PEAK_WINDOW_PRESETS } from '../utils/labels';
import { VoiceInputButton } from './VoiceInputButton';

interface PlanComposerSheetProps {
  isOpen: boolean;
  dateKey: string;
  profile: UserProfile;
  existingPlan: DailyPlan | null;
  commitments: Commitment[];
  recentReviews: EveningReview[];
  monthlyGoals?: MonthlyGoal[];
  inboxTasks?: InboxTask[];
  initialDraftInput?: string;
  onClose: () => void;
  onSavePlan: (plan: Omit<DailyPlan, 'userId' | 'createdAt' | 'updatedAt'>, existsAlready: boolean) => Promise<void>;
}

export function PlanComposerSheet({
  isOpen,
  dateKey,
  profile,
  existingPlan,
  commitments,
  recentReviews,
  monthlyGoals = [],
  inboxTasks = [],
  initialDraftInput,
  onClose,
  onSavePlan,
}: PlanComposerSheetProps) {
  const [rawInput, setRawInput] = useState('');
  const [wakeTime, setWakeTime] = useState(profile.defaultWakeTime || '06:30');
  const [sleepTime, setSleepTime] = useState(profile.defaultSleepTime || '23:00');
  const [peakWindow, setPeakWindow] = useState<PeakWindow>(profile.defaultPeakWindow || 'morning');
  const [customPeakStart, setCustomPeakStart] = useState(profile.defaultCustomPeakStart || '08:00');
  const [customPeakEnd, setCustomPeakEnd] = useState(profile.defaultCustomPeakEnd || '12:00');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (existingPlan) {
      const existingRaw = existingPlan.rawInput || '';
      const mergedRaw =
        initialDraftInput && initialDraftInput.trim()
          ? existingRaw.trim()
            ? `${existingRaw.trim()}\n${initialDraftInput.trim()}`
            : initialDraftInput.trim()
          : existingRaw;
      setRawInput(mergedRaw);
      setWakeTime(existingPlan.wakeTime);
      setSleepTime(existingPlan.sleepTime);
      setPeakWindow(existingPlan.peakWindow);
      setCustomPeakStart(existingPlan.peakStart);
      setCustomPeakEnd(existingPlan.peakEnd);
    } else {
      setRawInput(initialDraftInput?.trim() || '');
      setWakeTime(profile.defaultWakeTime || '06:30');
      setSleepTime(profile.defaultSleepTime || '23:00');
      setPeakWindow(profile.defaultPeakWindow || 'morning');
      setCustomPeakStart(profile.defaultCustomPeakStart || '08:00');
      setCustomPeakEnd(profile.defaultCustomPeakEnd || '12:00');
    }
  }, [isOpen, existingPlan, profile, initialDraftInput]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !loading) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const dayOfWeek = getDayOfWeekFromDateKey(dateKey);
  const todaysCommitments = commitments.filter(
    (c) => c.isActive && c.daysOfWeek.includes(dayOfWeek)
  );

  const resolvedPeakStart =
    peakWindow === 'custom' ? customPeakStart : PEAK_WINDOW_PRESETS[peakWindow].start;
  const resolvedPeakEnd =
    peakWindow === 'custom' ? customPeakEnd : PEAK_WINDOW_PRESETS[peakWindow].end;

  async function handleGenerate(e: React.FormEvent) {
    e.preventDefault();
    if (!rawInput.trim()) {
      setErrorMsg('اكتب أو سجّل مهامك وأهدافك أولاً ليقوم الكابتن بهندسة يومك.');
      return;
    }

    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authFetch('/api/plan/generate', {
        method: 'POST',
        body: JSON.stringify({
          dateKey,
          rawInput: rawInput.trim(),
          wakeTime,
          sleepTime,
          peakWindow,
          peakStart: resolvedPeakStart,
          peakEnd: resolvedPeakEnd,
          focusMinutes: profile.focusMinutes || 50,
          breakMinutes: profile.breakMinutes || 10,
          bufferPercent: profile.bufferPercent || 15,
          aiMode: profile.preferredAiMode || 'flash-lite',
          commitments: todaysCommitments.map((c) => ({
            title: c.title,
            category: c.category,
            startTime: c.startTime,
            endTime: c.endTime,
          })),
          monthlyGoals: monthlyGoals.map((g) => ({
            id: g.id,
            title: g.title,
            category: g.category,
            targetValue: g.targetValue,
            currentValue: g.currentValue,
            unit: g.unit,
          })),
          inboxTasks: inboxTasks
            .filter((t) => !t.isCompleted)
            .slice(0, 12)
            .map((t) => ({
              title: t.title,
              category: t.category,
              estimatedMinutes: t.estimatedMinutes,
            })),
          recentReviews: recentReviews.slice(0, 5).map((r) => ({
            dateKey: r.dateKey,
            completionRate: r.completionRate,
            energyLevel: r.energyLevel,
            procrastinationPattern: r.procrastinationPattern,
            tomorrowAdjustment: r.tomorrowAdjustment,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر توليد الخطة اليومية.');
      }

      await onSavePlan(
        {
          dateKey,
          sleepTime,
          wakeTime,
          peakWindow,
          peakStart: resolvedPeakStart,
          peakEnd: resolvedPeakEnd,
          rawInput: rawInput.trim(),
          overloadWarning: data.overloadWarning,
          top3NonNegotiables: data.top3NonNegotiables,
          fiveMinuteStarter: data.fiveMinuteStarter,
          blocks: data.blocks,
          balanceSummary: data.balanceSummary,
          captainBrief: data.captainBrief,
        },
        Boolean(existingPlan)
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء توليد الخطة.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !loading) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-950/45 dark:bg-black/75 backdrop-blur-md flex items-end lg:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label="تخطيط اليوم الذكي"
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="w-full lg:max-w-2xl studio-panel rounded-t-3xl lg:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="lg:hidden w-10 h-1.5 bg-slate-400/35 dark:bg-white/20 rounded-full mx-auto mt-3 shrink-0" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-4 shrink-0">
          <div>
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              تخطيط وهندسة اليوم
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              تاريخ {dateKey} · {todaysCommitments.length} التزام ثابت نشط · نظام {profile.focusMinutes}/{profile.breakMinutes}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] transition-colors"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleGenerate} className="p-5 sm:p-6 space-y-5 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-xs leading-relaxed">
              {errorMsg}
            </div>
          )}

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                بداية اليوم المتاحة
              </span>
              <input
                type="time"
                value={wakeTime}
                onChange={(e) => setWakeTime(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                ساعة النوم المحمية
              </span>
              <input
                type="time"
                value={sleepTime}
                onChange={(e) => setSleepTime(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              />
            </label>
          </div>

          <div className="space-y-2">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
              ذروة التركيز الذهني لهذا اليوم (للمهام العميقة)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              {(['morning', 'afternoon', 'evening', 'custom'] as PeakWindow[]).map((key) => {
                const preset = PEAK_WINDOW_PRESETS[key];
                const active = peakWindow === key;
                return (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setPeakWindow(key)}
                    className={`min-h-[44px] px-3 py-2 rounded-xl border text-right transition-colors ${
                      active
                        ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8]'
                        : 'studio-well text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    <div className="text-xs font-semibold">{preset.label}</div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-nums">
                      {preset.rangeLabel}
                    </div>
                  </button>
                );
              })}
            </div>

            {peakWindow === 'custom' && (
              <div className="grid grid-cols-2 gap-3 pt-2">
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">من الساعة</span>
                  <input
                    type="time"
                    value={customPeakStart}
                    onChange={(e) => setCustomPeakStart(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                  />
                </label>
                <label className="block space-y-1">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">إلى الساعة</span>
                  <input
                    type="time"
                    value={customPeakEnd}
                    onChange={(e) => setCustomPeakEnd(e.target.value)}
                    className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                  />
                </label>
              </div>
            )}
          </div>

          <div className="space-y-2">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="raw-tasks-input" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                أهداف ومهام اليوم (اكتب بحرية أو سجّل صوتياً)
              </label>
              <VoiceInputButton
                onTranscribed={(txt) =>
                  setRawInput((prev) => (prev.trim() ? `${prev.trim()}\n${txt}` : txt))
                }
                onError={(msg) => setErrorMsg(msg)}
              />
            </div>
            <textarea
              id="raw-tasks-input"
              rows={5}
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              placeholder="مثال: عندي تسليم ميزة API قبل المغرب، مذاكرة فصل من الذكاء الاصطناعي، تحضير محاضرة الغد، تمرين مقاومة 45 دقيقة، ومراجعة رسائل البريد..."
              className="w-full p-3.5 rounded-2xl studio-well text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm leading-relaxed focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60 resize-y"
            />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] px-5 py-3 rounded-2xl studio-cta font-bold text-sm active:scale-[0.99] transition-all disabled:opacity-60 flex items-center justify-center gap-2"
          >
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                <span>جارٍ تحليل الأولويات وهندسة الكتل الزمنية...</span>
              </>
            ) : (
              <>
                <Sparkles className="w-4 h-4" />
                <span>{existingPlan ? 'إعادة بناء خطة اليوم' : 'هندسة جدول اليوم'}</span>
              </>
            )}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
