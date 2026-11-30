import { useMemo, useState } from 'react';
import {
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Minus,
  Pencil,
  Plus,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import type { MonthlyGoal, TaskCategory } from '../types';
import {
  CATEGORY_LABELS,
  formatArabicMonthLabel,
  getCurrentMonthKey,
  shiftMonthKey,
} from '../utils/labels';

interface MonthlyGoalsProps {
  goals: MonthlyGoal[];
  onSaveGoal: (
    goal: Omit<MonthlyGoal, 'userId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean
  ) => Promise<void>;
  onUpdateProgress: (goalId: string, currentValue: number) => Promise<void>;
  onDeleteGoal: (goalId: string) => Promise<void>;
}

const UNIT_PRESETS = ['ساعة', 'جلسة', 'درس', 'كتاب', 'مهمة', '%'];

const CATEGORY_ACCENT: Record<TaskCategory, string> = {
  work_study: 'text-emerald-700 dark:text-[#14F1B8]',
  tech_dev: 'text-sky-600 dark:text-[#38BDF8]',
  sports: 'text-teal-700 dark:text-emerald-300',
  rest: 'text-indigo-600 dark:text-indigo-300',
  personal: 'text-amber-600 dark:text-[#FBBF24]',
};

function generateGoalId(): string {
  return `mg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

export function MonthlyGoals({
  goals,
  onSaveGoal,
  onUpdateProgress,
  onDeleteGoal,
}: MonthlyGoalsProps) {
  const currentMonth = getCurrentMonthKey();
  const [selectedMonth, setSelectedMonth] = useState<string>(currentMonth);
  const [formOpen, setFormOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<TaskCategory>('tech_dev');
  const [targetValue, setTargetValue] = useState(20);
  const [currentValue, setCurrentValue] = useState(0);
  const [unit, setUnit] = useState('ساعة');
  const [goalMonthKey, setGoalMonthKey] = useState(selectedMonth);

  const [saving, setSaving] = useState(false);
  const [busyGoalId, setBusyGoalId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const monthGoals = useMemo(
    () => goals.filter((g) => g.monthKey === selectedMonth),
    [goals, selectedMonth]
  );

  const stats = useMemo(() => {
    if (monthGoals.length === 0) {
      return { completedCount: 0, overallPct: 0 };
    }
    let pctSum = 0;
    let completedCount = 0;
    for (const g of monthGoals) {
      const target = Math.max(1, g.targetValue);
      const pct = Math.min(100, Math.round((g.currentValue / target) * 100));
      pctSum += pct;
      if (g.currentValue >= g.targetValue) completedCount++;
    }
    return {
      completedCount,
      overallPct: Math.round(pctSum / monthGoals.length),
    };
  }, [monthGoals]);

  function openNewForm() {
    setEditingId(null);
    setTitle('');
    setDescription('');
    setCategory('tech_dev');
    setTargetValue(20);
    setCurrentValue(0);
    setUnit('ساعة');
    setGoalMonthKey(selectedMonth);
    setErrorMsg(null);
    setFormOpen(true);
  }

  function openEditForm(goal: MonthlyGoal) {
    setEditingId(goal.id);
    setTitle(goal.title);
    setDescription(goal.description);
    setCategory(goal.category);
    setTargetValue(goal.targetValue);
    setCurrentValue(goal.currentValue);
    setUnit(goal.unit);
    setGoalMonthKey(goal.monthKey);
    setErrorMsg(null);
    setFormOpen(true);
  }

  function closeForm() {
    setFormOpen(false);
    setEditingId(null);
    setErrorMsg(null);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const trimmedTitle = title.trim();
    if (!trimmedTitle) {
      setErrorMsg('يرجى إدخال عنوان الهدف الشهري.');
      return;
    }
    const cleanTarget = Math.max(1, Math.min(10000, Math.round(Number(targetValue) || 1)));
    const cleanCurrent = Math.max(0, Math.min(10000, Math.round(Number(currentValue) || 0)));
    const cleanUnit = unit.trim() || 'مهمة';
    const cleanMonth = /^\d{4}-(0[1-9]|1[0-2])$/.test(goalMonthKey) ? goalMonthKey : selectedMonth;

    setSaving(true);
    setErrorMsg(null);
    try {
      await onSaveGoal(
        {
          id: editingId || generateGoalId(),
          monthKey: cleanMonth,
          title: trimmedTitle.slice(0, 160),
          description: description.trim().slice(0, 400),
          category,
          targetValue: cleanTarget,
          currentValue: cleanCurrent,
          unit: cleanUnit.slice(0, 32),
        },
        !editingId
      );
      setSelectedMonth(cleanMonth);
      closeForm();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر حفظ الهدف.');
    } finally {
      setSaving(false);
    }
  }

  async function handleStep(goal: MonthlyGoal, delta: number) {
    const nextVal = Math.max(0, Math.min(10000, goal.currentValue + delta));
    if (nextVal === goal.currentValue) return;
    setBusyGoalId(goal.id);
    setErrorMsg(null);
    try {
      await onUpdateProgress(goal.id, nextVal);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تحديث التقدم.');
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handleMarkComplete(goal: MonthlyGoal) {
    if (goal.currentValue >= goal.targetValue) return;
    setBusyGoalId(goal.id);
    setErrorMsg(null);
    try {
      await onUpdateProgress(goal.id, goal.targetValue);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر تحديث التقدم.');
    } finally {
      setBusyGoalId(null);
    }
  }

  async function handleDelete(goalId: string) {
    setBusyGoalId(goalId);
    setErrorMsg(null);
    try {
      await onDeleteGoal(goalId);
      setConfirmDeleteId(null);
      if (editingId === goalId) {
        closeForm();
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر حذف الهدف.');
    } finally {
      setBusyGoalId(null);
    }
  }

  return (
    <section className="studio-panel rounded-3xl p-5 sm:p-6 space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Target className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              الأهداف الشهرية طويلة المدى
            </h2>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400">
            حوّل طموحاتك الشهرية إلى أرقام ملموسة وتابع تقدمك خطوة بخطوة.
          </p>
        </div>

        <button
          type="button"
          onClick={formOpen ? closeForm : openNewForm}
          className={`min-h-[40px] px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 transition-all whitespace-nowrap shrink-0 ${
            formOpen
              ? 'studio-well text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white'
              : 'studio-cta active:scale-[0.98]'
          }`}
        >
          {formOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
          <span>{formOpen ? 'إغلاق' : 'هدف جديد'}</span>
        </button>
      </div>

      <div className="studio-well rounded-2xl p-2.5 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setSelectedMonth(shiftMonthKey(selectedMonth, -1))}
            aria-label="الشهر السابق"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300 transition-colors"
          >
            <ChevronRight className="w-4 h-4" />
          </button>

          <div className="px-2 text-center min-w-[116px]">
            <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
              {formatArabicMonthLabel(selectedMonth)}
            </div>
            <div className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400">
              {selectedMonth}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setSelectedMonth(shiftMonthKey(selectedMonth, 1))}
            aria-label="الشهر التالي"
            className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300 transition-colors"
          >
            <ChevronLeft className="w-4 h-4" />
          </button>
        </div>

        <div className="flex items-center gap-2 px-1">
          {selectedMonth !== currentMonth && (
            <button
              type="button"
              onClick={() => setSelectedMonth(currentMonth)}
              className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-500/10 dark:bg-[#14F1B8]/10 border border-emerald-500/35 dark:border-[#14F1B8]/35 text-[11px] font-semibold text-emerald-700 dark:text-[#14F1B8] whitespace-nowrap"
            >
              هذا الشهر
            </button>
          )}
          <div className="text-xs font-mono-nums font-bold text-slate-800 dark:text-slate-100">
            {stats.completedCount}/{monthGoals.length}{' '}
            <span className="font-sans font-normal text-slate-500 dark:text-slate-400">مكتمل</span>
          </div>
        </div>
      </div>

      {monthGoals.length > 0 && (
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">متوسط الإنجاز الشهري</span>
            <span className="font-mono-nums font-bold text-emerald-700 dark:text-[#14F1B8]">
              {stats.overallPct}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-slate-200 dark:bg-[#060913]/90 overflow-hidden">
            <div
              className="h-full rounded-full bg-gradient-to-l from-emerald-500 to-teal-500 dark:from-[#14F1B8] dark:to-[#38BDF8] transition-all duration-300"
              style={{ width: `${stats.overallPct}%` }}
            />
          </div>
        </div>
      )}

      {errorMsg && (
        <div className="rounded-xl bg-amber-500/10 border border-amber-500/35 px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
          {errorMsg}
        </div>
      )}

      {formOpen && (
        <form
          onSubmit={handleSubmit}
          className="studio-well rounded-2xl p-4 space-y-3.5 border border-emerald-500/30 dark:border-[#14F1B8]/30"
        >
          <div className="flex items-center justify-between">
            <h3 className="text-sm font-bold text-slate-900 dark:text-white">
              {editingId ? 'تعديل الهدف الشهري' : 'إضافة هدف شهري جديد'}
            </h3>
            <span className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400">
              {goalMonthKey}
            </span>
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              عنوان الهدف
            </label>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              maxLength={160}
              required
              placeholder="مثال: إنهاء دورة هندسة الذكاء الاصطناعي أو قراءة كتابين"
              className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white/80 dark:bg-[#060913]/75 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs sm:text-sm placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
            />
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                المجال
              </label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TaskCategory)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white/80 dark:bg-[#060913]/75 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              >
                {(Object.keys(CATEGORY_LABELS) as TaskCategory[]).map((cat) => (
                  <option key={cat} value={cat}>
                    {CATEGORY_LABELS[cat]}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                الشهر المستهدف
              </label>
              <input
                type="month"
                value={goalMonthKey}
                onChange={(e) => setGoalMonthKey(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white/80 dark:bg-[#060913]/75 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              />
            </div>
          </div>

          <div className="grid grid-cols-3 gap-2.5">
            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                الهدف الرقمي
              </label>
              <input
                type="number"
                min={1}
                max={10000}
                value={targetValue}
                onChange={(e) => setTargetValue(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white/80 dark:bg-[#060913]/75 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                المنجز حالياً
              </label>
              <input
                type="number"
                min={0}
                max={10000}
                value={currentValue}
                onChange={(e) => setCurrentValue(Number(e.target.value))}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white/80 dark:bg-[#060913]/75 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              />
            </div>

            <div className="space-y-1">
              <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                الوحدة
              </label>
              <input
                type="text"
                value={unit}
                onChange={(e) => setUnit(e.target.value)}
                maxLength={32}
                placeholder="ساعة"
                className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white/80 dark:bg-[#060913]/75 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {UNIT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => setUnit(preset)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-colors ${
                  unit === preset
                    ? 'bg-emerald-500/15 dark:bg-[#14F1B8]/15 border-emerald-500/45 dark:border-[#14F1B8]/45 text-emerald-700 dark:text-[#14F1B8]'
                    : 'border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                {preset}
              </button>
            ))}
          </div>

          <div className="space-y-1">
            <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
              معيار النجاح أو الدافع (اختياري)
            </label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              maxLength={400}
              placeholder="مثال: 5 ساعات أسبوعياً في وقت الذروة الصباحي"
              className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-white/80 dark:bg-[#060913]/75 border border-slate-200 dark:border-white/10 text-slate-900 dark:text-slate-100 text-xs placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
            />
          </div>

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[42px] px-4 py-2 rounded-xl studio-cta font-bold text-xs flex items-center justify-center gap-1.5 disabled:opacity-60 transition-all"
            >
              {saving ? (
                <>
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  <span>جارٍ الحفظ...</span>
                </>
              ) : (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>{editingId ? 'حفظ التعديلات' : 'إضافة الهدف'}</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={closeForm}
              className="min-h-[42px] px-3.5 py-2 rounded-xl border border-slate-200 dark:border-white/10 text-xs font-semibold text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white transition-colors"
            >
              إلغاء
            </button>
          </div>
        </form>
      )}

      {monthGoals.length === 0 ? (
        <div className="py-8 text-center space-y-3 border-t border-slate-200/80 dark:border-white/[0.08]">
          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-400 leading-relaxed max-w-xs mx-auto">
            لا توجد أهداف مسجلة لشهر {formatArabicMonthLabel(selectedMonth)} بعد. حدّد هدفاً طويل المدى لتربط التزامك اليومي بنتائجه الكبرى.
          </p>
          {!formOpen && (
            <button
              type="button"
              onClick={openNewForm}
              className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500/10 dark:bg-[#14F1B8]/10 border border-emerald-500/35 dark:border-[#14F1B8]/35 text-xs font-bold text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/15 dark:hover:bg-[#14F1B8]/18 transition-colors inline-flex items-center gap-1.5"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>أضف أول هدف للشهر</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {monthGoals.map((goal) => {
            const safeTarget = Math.max(1, goal.targetValue);
            const pct = Math.min(100, Math.round((goal.currentValue / safeTarget) * 100));
            const isCompleted = goal.currentValue >= goal.targetValue;
            const isBusy = busyGoalId === goal.id;
            const stepJump = goal.targetValue >= 20 ? 5 : 2;

            return (
              <div
                key={goal.id}
                className={`studio-well rounded-2xl p-3.5 sm:p-4 space-y-2.5 transition-colors ${
                  isCompleted
                    ? 'border-emerald-500/40 dark:border-[#14F1B8]/40 bg-emerald-500/[0.04] dark:bg-[#14F1B8]/[0.05]'
                    : ''
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-0.5 min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                      <span className={`font-semibold ${CATEGORY_ACCENT[goal.category]}`}>
                        {CATEGORY_LABELS[goal.category]}
                      </span>
                      {isCompleted && (
                        <>
                          <span className="text-slate-400 dark:text-slate-600" aria-hidden="true">
                            ·
                          </span>
                          <span className="inline-flex items-center gap-1 text-emerald-700 dark:text-[#14F1B8] font-bold">
                            <CheckCircle2 className="w-3 h-3" />
                            <span>منجز</span>
                          </span>
                        </>
                      )}
                    </div>
                    <h3 className="text-sm font-bold text-slate-900 dark:text-slate-50 leading-snug">
                      {goal.title}
                    </h3>
                    {goal.description && (
                      <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                        {goal.description}
                      </p>
                    )}
                  </div>

                  <span
                    className={`font-mono-nums text-xs font-bold shrink-0 px-2 py-0.5 rounded-lg ${
                      isCompleted
                        ? 'bg-emerald-500/15 dark:bg-[#14F1B8]/15 text-emerald-700 dark:text-[#14F1B8]'
                        : 'bg-slate-200/70 dark:bg-white/[0.06] text-slate-800 dark:text-slate-200'
                    }`}
                  >
                    {pct}%
                  </span>
                </div>

                <div className="space-y-1.5">
                  <div className="h-1.5 rounded-full bg-slate-200 dark:bg-[#060913]/90 overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all duration-300 ${
                        isCompleted
                          ? 'bg-emerald-600 dark:bg-[#14F1B8]'
                          : 'bg-gradient-to-l from-emerald-500 to-sky-500 dark:from-[#14F1B8] dark:to-[#38BDF8]'
                      }`}
                      style={{ width: `${pct}%` }}
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                    <div className="text-xs font-mono-nums text-slate-700 dark:text-slate-300">
                      <span className="font-bold text-slate-900 dark:text-white">
                        {goal.currentValue}
                      </span>{' '}
                      <span className="text-slate-400 dark:text-slate-500">/</span>{' '}
                      <span>{goal.targetValue}</span>{' '}
                      <span className="font-sans text-slate-600 dark:text-slate-400">
                        {goal.unit}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        disabled={isBusy || goal.currentValue <= 0}
                        onClick={() => handleStep(goal, -1)}
                        aria-label="إنقاص التقدم بمقدار 1"
                        className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-40 flex items-center justify-center transition-colors"
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>

                      <button
                        type="button"
                        disabled={isBusy || goal.currentValue >= 10000}
                        onClick={() => handleStep(goal, 1)}
                        aria-label="زيادة التقدم بمقدار 1"
                        className="min-h-[32px] px-2 rounded-lg border border-emerald-500/35 dark:border-[#14F1B8]/35 bg-emerald-500/10 dark:bg-[#14F1B8]/10 text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/20 disabled:opacity-40 text-[11px] font-mono-nums font-bold flex items-center justify-center transition-colors"
                      >
                        +1
                      </button>

                      {stepJump > 1 && (
                        <button
                          type="button"
                          disabled={isBusy || goal.currentValue >= 10000}
                          onClick={() => handleStep(goal, stepJump)}
                          aria-label={`زيادة التقدم بمقدار ${stepJump}`}
                          className="min-h-[32px] px-2 rounded-lg border border-slate-200 dark:border-white/10 text-slate-700 dark:text-slate-200 hover:border-emerald-500/40 dark:hover:border-[#14F1B8]/40 disabled:opacity-40 text-[11px] font-mono-nums font-semibold flex items-center justify-center transition-colors"
                        >
                          +{stepJump}
                        </button>
                      )}

                      {!isCompleted && (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => handleMarkComplete(goal)}
                          title="إتمام الهدف"
                          aria-label="إتمام الهدف بالكامل"
                          className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 dark:border-white/10 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-[#14F1B8] hover:border-emerald-500/40 disabled:opacity-40 flex items-center justify-center transition-colors"
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => openEditForm(goal)}
                        title="تعديل الهدف"
                        aria-label="تعديل الهدف"
                        className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white disabled:opacity-40 flex items-center justify-center transition-colors"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>

                      {confirmDeleteId === goal.id ? (
                        <div className="flex items-center gap-1 mr-1">
                          <button
                            type="button"
                            disabled={isBusy}
                            onClick={() => handleDelete(goal.id)}
                            className="min-h-[32px] px-2 rounded-lg bg-rose-500/15 border border-rose-500/45 text-[11px] font-bold text-rose-700 dark:text-rose-300"
                          >
                            حذف
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="min-h-[32px] px-1.5 rounded-lg text-[11px] text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                          >
                            لا
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => setConfirmDeleteId(goal.id)}
                          title="حذف الهدف"
                          aria-label="حذف الهدف"
                          className="min-h-[32px] min-w-[32px] rounded-lg border border-slate-200 dark:border-white/10 text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:border-rose-500/35 disabled:opacity-40 flex items-center justify-center transition-colors"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
