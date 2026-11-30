import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  BrainCircuit,
  CheckCheck,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Moon,
  Sparkles,
} from 'lucide-react';
import type {
  DailyPlan,
  DeferredItem,
  EnergyLevel,
  EveningReview,
  SmartAssessmentResult,
  SmartTaskAssessment,
  UserProfile,
} from '../types';
import { authFetch } from '../utils/authFetch';
import {
  ENERGY_LABELS,
  formatArabicDateLabel,
  getTodayDateKey,
  shiftDateKey,
} from '../utils/labels';
import { VoiceInputButton } from './VoiceInputButton';

interface EveningReviewViewProps {
  dateKey: string;
  onChangeDateKey?: (next: string) => void;
  profile?: UserProfile;
  plan: DailyPlan | null;
  existingReview: EveningReview | null;
  recentReviews: EveningReview[];
  onSaveReview: (
    review: Omit<EveningReview, 'userId' | 'createdAt' | 'updatedAt'>,
    existsAlready: boolean
  ) => Promise<void>;
  onCarryOverToTomorrow?: (tomorrowDateKey: string, seedTasksText: string) => void;
}

export function EveningReviewView({
  dateKey,
  onChangeDateKey,
  profile,
  plan,
  existingReview,
  recentReviews,
  onSaveReview,
  onCarryOverToTomorrow,
}: EveningReviewViewProps) {
  const [energyLevel, setEnergyLevel] = useState<EnergyLevel>('moderate');
  const [sleepProtected, setSleepProtected] = useState(true);
  const [userReflection, setUserReflection] = useState('');
  const [deferredItems, setDeferredItems] = useState<DeferredItem[]>([]);
  const [smartAssessment, setSmartAssessment] = useState<SmartAssessmentResult | null>(null);
  const [assessLoading, setAssessLoading] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [savedNotice, setSavedNotice] = useState('');

  useEffect(() => {
    setErrorMsg('');
    setSavedNotice('');
    setSmartAssessment(null);
    if (existingReview) {
      setEnergyLevel(existingReview.energyLevel);
      setSleepProtected(existingReview.sleepProtected);
      setUserReflection(existingReview.userReflection);
      setDeferredItems(existingReview.deferredItems || []);
      return;
    }

    if (plan) {
      const uncompleted = plan.blocks
        .filter((b) => b.status !== 'completed' && b.blockType !== 'break' && b.blockType !== 'buffer')
        .map((b) => ({ title: b.title, reason: '' }));
      setDeferredItems(uncompleted);
    } else {
      setDeferredItems([]);
    }
  }, [dateKey, existingReview, plan]);

  const completedCount = plan
    ? plan.blocks.filter((b) => b.status === 'completed').length
    : existingReview?.completedCount ?? 0;
  const totalCount = plan ? plan.blocks.length : existingReview?.totalCount ?? 0;
  const completionRate =
    totalCount > 0 ? Math.round((completedCount / totalCount) * 100) : existingReview?.completionRate ?? 0;

  function findAssessmentForTask(taskTitle: string): SmartTaskAssessment | undefined {
    if (!smartAssessment) return undefined;
    return (
      smartAssessment.taskAssessments.find((a) => a.taskTitle === taskTitle) ||
      smartAssessment.taskAssessments.find(
        (a) => a.taskTitle.includes(taskTitle) || taskTitle.includes(a.taskTitle)
      )
    );
  }

  async function handleSmartAssess() {
    if (deferredItems.length === 0) return;
    setAssessLoading(true);
    setErrorMsg('');
    try {
      const enrichedTasks = deferredItems.slice(0, 20).map((item) => {
        const matchedBlock = plan?.blocks.find((b) => b.title === item.title);
        return {
          title: item.title,
          existingReason: item.reason,
          startTime: matchedBlock?.startTime,
          endTime: matchedBlock?.endTime,
          durationMinutes: matchedBlock?.durationMinutes,
          blockType: matchedBlock?.blockType,
          eisenhower: matchedBlock?.eisenhower,
          category: matchedBlock?.category,
          status: matchedBlock?.status,
        };
      });

      const pastReviews = recentReviews
        .filter((r) => r.dateKey !== dateKey)
        .slice(0, 10)
        .map((r) => ({
          dateKey: r.dateKey,
          completionRate: r.completionRate,
          energyLevel: r.energyLevel,
          sleepProtected: r.sleepProtected,
          procrastinationPattern: r.procrastinationPattern,
          deferredItems: r.deferredItems,
        }));

      const res = await authFetch('/api/review/smart-assess', {
        method: 'POST',
        body: JSON.stringify({
          dateKey,
          peakStart: plan?.peakStart || '08:00',
          peakEnd: plan?.peakEnd || '12:00',
          sleepTime: plan?.sleepTime || '23:00',
          aiMode: profile?.preferredAiMode || 'flash-lite',
          incompleteTasks: enrichedTasks,
          recentReviews: pastReviews,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر تشغيل التقييم الذكي.');
      }

      setSmartAssessment(data as SmartAssessmentResult);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء التقييم الذكي.');
    } finally {
      setAssessLoading(false);
    }
  }

  function applyAllSuggestedReasons() {
    if (!smartAssessment) return;
    setDeferredItems((prev) =>
      prev.map((item) => {
        if (item.reason.trim()) return item;
        const match = findAssessmentForTask(item.title);
        return match ? { ...item, reason: match.suggestedReason } : item;
      })
    );
  }

  async function handleAnalyzeAndSave(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    setSavedNotice('');

    try {
      const res = await authFetch('/api/review/analyze', {
        method: 'POST',
        body: JSON.stringify({
          dateKey,
          completedCount,
          totalCount,
          energyLevel,
          sleepProtected,
          deferredItems,
          userReflection: userReflection.trim(),
          aiMode: profile?.preferredAiMode || 'flash-lite',
          recentReviews: recentReviews.slice(0, 7).map((r) => ({
            dateKey: r.dateKey,
            completionRate: r.completionRate,
            procrastinationPattern: r.procrastinationPattern,
          })),
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر تحليل الملخص المسائي.');
      }

      await onSaveReview(
        {
          dateKey,
          completedCount,
          totalCount,
          completionRate,
          energyLevel,
          deferredItems,
          userReflection: userReflection.trim(),
          procrastinationPattern: data.procrastinationPattern,
          tomorrowAdjustment: data.tomorrowAdjustment,
          sleepProtected,
          ...(data.implementationIntention
            ? { implementationIntention: data.implementationIntention }
            : {}),
        },
        Boolean(existingReview)
      );
      setSavedNotice('تم حفظ الملخص المسائي وتحديث ذاكرة أنماط التسويف.');
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء التحليل.');
    } finally {
      setLoading(false);
    }
  }

  const pastReviewsCount = recentReviews.filter((r) => r.dateKey !== dateKey).length;

  function handleCarryOverClick() {
    if (!onCarryOverToTomorrow || deferredItems.length === 0) return;
    const tomorrowKey = shiftDateKey(dateKey, 1);
    const seedLines = deferredItems
      .map((item) =>
        item.reason.trim()
          ? `- ${item.title} (مرحّلة من الأمس بسبب: ${item.reason.trim()})`
          : `- ${item.title} (مرحّلة من ${dateKey})`
      )
      .join('\n');
    onCarryOverToTomorrow(tomorrowKey, `مهام مرحّلة لاستكمالها اليوم:\n${seedLines}`);
  }

  return (
    <div className="space-y-5">
      {onChangeDateKey && (
        <div className="studio-panel-quiet rounded-2xl p-2.5 sm:px-4 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => onChangeDateKey(shiftDateKey(dateKey, -1))}
              aria-label="اليوم السابق"
              className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] text-slate-700 dark:text-slate-300 transition-colors"
            >
              <ChevronRight className="w-5 h-5" />
            </button>
            <div className="px-2.5 text-center min-w-[116px]">
              <div className="text-sm font-bold text-slate-900 dark:text-slate-100">
                {formatArabicDateLabel(dateKey)}
              </div>
              <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-nums">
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
                className="min-h-[38px] px-3 py-1.5 mr-1 rounded-xl studio-well text-emerald-700 dark:text-[#14F1B8] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs font-semibold transition-colors whitespace-nowrap"
              >
                العودة لليوم
              </button>
            )}
          </div>

          {deferredItems.length > 0 && onCarryOverToTomorrow && (
            <button
              type="button"
              onClick={handleCarryOverClick}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-emerald-500/10 dark:bg-white/[0.06] border border-emerald-600/35 dark:border-[#14F1B8]/40 text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/15 dark:hover:bg-[#14F1B8]/12 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
            >
              <span>ترحيل {deferredItems.length} مهام غير مكتملة للغد</span>
              <ArrowLeft className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <form
        onSubmit={handleAnalyzeAndSave}
        className="lg:col-span-7 studio-panel rounded-3xl p-5 sm:p-6 space-y-5"
      >
        <div className="flex items-start justify-between gap-4">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              المراجعة المسائية · {formatArabicDateLabel(dateKey)}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              تحليل أسباب التأجيل لإعطاء الكابتن رؤية استباقية في خطة الغد.
            </p>
          </div>
          <div className="text-left shrink-0">
            <div className="font-mono-nums text-2xl font-bold text-emerald-600 dark:text-[#14F1B8]">
              {completionRate}%
            </div>
            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono-nums">
              {completedCount}/{totalCount} كتلة
            </div>
          </div>
        </div>

        {errorMsg && (
          <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-xs">
            {errorMsg}
          </div>
        )}
        {savedNotice && (
          <div className="p-3 rounded-xl bg-emerald-500/12 dark:bg-[#14F1B8]/12 border border-emerald-600/35 dark:border-[#14F1B8]/40 text-emerald-800 dark:text-[#A7FDE5] text-xs">
            {savedNotice}
          </div>
        )}

        <div className="space-y-2">
          <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
            مستوى طاقتك بنهاية اليوم
          </span>
          <div className="grid grid-cols-3 gap-2">
            {(['high', 'moderate', 'drained'] as EnergyLevel[]).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => setEnergyLevel(lvl)}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-semibold transition-colors ${
                  energyLevel === lvl
                    ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8]'
                    : 'studio-well text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                }`}
              >
                {ENERGY_LABELS[lvl]}
              </button>
            ))}
          </div>
          {energyLevel === 'drained' && (
            <p className="text-xs text-amber-700 dark:text-[#FBBF24] bg-amber-500/[0.08] border border-amber-500/25 rounded-xl px-3.5 py-2.5 leading-relaxed">
              تقدير طاقتك بصدق إنجاز بحد ذاته — سيخفّف الكابتن خطة الغد تلقائياً ويركّز على الاستشفاء وأهم خطوة واحدة فقط.
            </p>
          )}
        </div>

        <button
          type="button"
          onClick={() => setSleepProtected((p) => !p)}
          className={`w-full min-h-[44px] px-4 py-2.5 rounded-xl border flex items-center justify-between text-xs font-semibold transition-colors ${
            sleepProtected
              ? 'bg-sky-500/12 dark:bg-[#38BDF8]/12 border-sky-500/40 text-sky-800 dark:text-sky-200'
              : 'studio-well text-slate-600 dark:text-slate-400'
          }`}
        >
          <span className="flex items-center gap-2">
            <Moon className="w-4 h-4 text-sky-600 dark:text-[#38BDF8]" />
            <span>هل توقفت عن العمل قبل ساعة النوم المستهدفة؟</span>
          </span>
          <span>{sleepProtected ? 'نعم · محمي' : 'لا · تجاوزت الوقت'}</span>
        </button>

        {deferredItems.length > 0 && (
          <div className="space-y-3 pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="space-y-0.5">
                <span className="text-xs font-medium text-slate-800 dark:text-slate-200 block">
                  مهام لم تكتمل ({deferredItems.length})
                </span>
                <span className="text-[11px] text-slate-500 block">
                  {pastReviewsCount > 0
                    ? `التقييم الذكي يحلل أنماطك من ${pastReviewsCount} مراجعات سابقة`
                    : 'التقييم الذكي يقارن التوقيت والطاقة لاقتراح السبب'}
                </span>
              </div>

              <button
                type="button"
                onClick={handleSmartAssess}
                disabled={assessLoading}
                className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well border-emerald-600/35 dark:border-[#14F1B8]/40 text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/10 dark:hover:bg-[#14F1B8]/12 text-xs font-semibold flex items-center gap-2 transition-colors disabled:opacity-60 whitespace-nowrap"
              >
                {assessLoading ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>جارٍ التقييم الذكي...</span>
                  </>
                ) : (
                  <>
                    <BrainCircuit className="w-4 h-4" />
                    <span>التقييم الذكي للأسباب</span>
                  </>
                )}
              </button>
            </div>

            {smartAssessment && (
              <div className="p-4 rounded-2xl bg-emerald-500/[0.08] dark:bg-[#14F1B8]/[0.08] border border-emerald-600/30 dark:border-[#14F1B8]/35 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs font-bold text-emerald-700 dark:text-[#14F1B8]">
                    <BrainCircuit className="w-4 h-4 shrink-0" />
                    <span>تشخيص التقييم الذكي</span>
                  </div>
                  <button
                    type="button"
                    onClick={applyAllSuggestedReasons}
                    className="min-h-[36px] px-3 py-1.5 rounded-xl studio-cta font-bold text-[11px] transition-all flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <CheckCheck className="w-3.5 h-3.5" />
                    <span>اعتماد الأسباب المقترحة للكل</span>
                  </button>
                </div>
                <p className="text-xs text-slate-700 dark:text-slate-200 leading-relaxed">
                  {smartAssessment.overallDiagnosis}
                </p>
              </div>
            )}

            <div className="divide-y divide-slate-200/80 dark:divide-white/[0.07] studio-well rounded-2xl px-4">
              {deferredItems.slice(0, 8).map((item, idx) => {
                const taskAssessment = findAssessmentForTask(item.title);
                return (
                  <div
                    key={idx}
                    className="py-3.5 space-y-2.5"
                  >
                    <div className="space-y-0.5">
                      <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                        {item.title}
                      </div>
                      {taskAssessment && (
                        <div className="text-[11px] text-amber-600 dark:text-[#FBBF24]">
                          النمط المرتبط: {taskAssessment.matchedPattern}
                        </div>
                      )}
                    </div>

                    {taskAssessment && taskAssessment.probableReasons.length > 0 && (
                      <div className="space-y-1.5">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400">
                          أسباب محتملة مقترحة (اضغط للاختيار):
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {taskAssessment.probableReasons.map((reasonOption, rIdx) => {
                            const selected = item.reason.trim() === reasonOption.trim();
                            return (
                              <button
                                key={rIdx}
                                type="button"
                                onClick={() =>
                                  setDeferredItems((prev) =>
                                    prev.map((d, i) =>
                                      i === idx ? { ...d, reason: reasonOption } : d
                                    )
                                  )
                                }
                                className={`min-h-[36px] px-3 py-1.5 rounded-lg border text-[11px] text-right transition-colors ${
                                  selected
                                    ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8] font-semibold'
                                    : 'bg-white/60 dark:bg-white/[0.04] border-slate-200 dark:border-white/[0.09] text-slate-700 dark:text-slate-300 hover:border-emerald-500/40'
                                }`}
                              >
                                {reasonOption}
                              </button>
                            );
                          })}
                        </div>
                      </div>
                    )}

                    <input
                      type="text"
                      value={item.reason}
                      onChange={(e) => {
                        const val = e.target.value;
                        setDeferredItems((prev) =>
                          prev.map((d, i) => (i === idx ? { ...d, reason: val } : d))
                        );
                      }}
                      placeholder="مثال: تعب مسائي، تشتت، أو تقدير وقت غير واقعي..."
                      className="w-full min-h-[40px] px-3 py-1.5 rounded-lg bg-white/80 dark:bg-[#060913]/85 border border-slate-200 dark:border-white/[0.09] text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                    />
                  </div>
                );
              })}
            </div>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label htmlFor="evening-reflection" className="text-xs font-medium text-slate-700 dark:text-slate-300">
              ملخصك أو ملاحظتك المسائية
            </label>
            <VoiceInputButton
              compact
              onTranscribed={(txt) =>
                setUserReflection((prev) => (prev.trim() ? `${prev.trim()}\n${txt}` : txt))
              }
              onError={(msg) => setErrorMsg(msg)}
            />
          </div>
          <textarea
            id="evening-reflection"
            rows={3}
            value={userReflection}
            onChange={(e) => setUserReflection(e.target.value)}
            placeholder="ما الذي أنجزته بشكل ممتاز اليوم؟ وما الذي استنزف تركيزك؟"
            className="w-full p-3.5 rounded-2xl studio-well text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full min-h-[48px] px-5 py-3 rounded-2xl studio-cta font-bold text-sm transition-all disabled:opacity-60 flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>جارٍ استخراج أنماط التسويف وحفظ الملخص...</span>
            </>
          ) : (
            <>
              <Sparkles className="w-4 h-4" />
              <span>تحليل وحفظ الملخص المسائي</span>
            </>
          )}
        </button>
      </form>

      <div className="lg:col-span-5 space-y-4">
        <div className="studio-panel-quiet rounded-3xl p-5 sm:p-6 space-y-4">
          <h3 className="text-base font-bold text-slate-900 dark:text-white">
            تشخيص الكابتن للغد
          </h3>
          {existingReview ? (
            <div className="space-y-4">
              <div className="space-y-1">
                <div className="text-xs font-semibold text-amber-600 dark:text-[#FBBF24]">
                  نمط التسويف أو الاستنزاف المكتشف
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {existingReview.procrastinationPattern}
                </p>
              </div>
              <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-1">
                <div className="text-xs font-semibold text-emerald-700 dark:text-[#14F1B8]">
                  تعديل عملي لخطة الغد
                </div>
                <p className="text-sm text-slate-700 dark:text-slate-200 leading-relaxed">
                  {existingReview.tomorrowAdjustment}
                </p>
              </div>
              {existingReview.implementationIntention && (
                <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2">
                  <div className="text-xs font-semibold text-sky-700 dark:text-[#38BDF8]">
                    خطة التطبيق الذكية للغد (إذا — إذن)
                  </div>
                  <div className="studio-well rounded-2xl p-3.5 space-y-1.5 text-xs sm:text-[13px]">
                    <div className="text-slate-800 dark:text-slate-100 font-semibold">
                      {existingReview.implementationIntention.ifTrigger}
                    </div>
                    <div className="text-emerald-700 dark:text-[#14F1B8] font-medium">
                      {existingReview.implementationIntention.thenAction}
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
              عند حفظ الملخص المسائي، سيستخرج Gemini نمط التسويف المتكرر لديك ويقترح تعديلاً فورياً ونية تطبيق (إذا — إذن) تُؤخذ بالاعتبار تلقائياً عند توليد خطة الغد.
            </p>
          )}
        </div>
      </div>
      </div>
    </div>
  );
}
