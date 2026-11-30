import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, X } from 'lucide-react';
import { motion } from 'motion/react';
import type { DailyPlan, TimeBlock, UserProfile } from '../types';
import { authFetch } from '../utils/authFetch';
import { getCurrentHHMM } from '../utils/labels';
import { VoiceInputButton } from './VoiceInputButton';

interface RescheduleSheetProps {
  isOpen: boolean;
  plan: DailyPlan;
  profile: UserProfile;
  onClose: () => void;
  onSavePlan: (plan: Omit<DailyPlan, 'userId' | 'createdAt' | 'updatedAt'>, existsAlready: boolean) => Promise<void>;
}

export function RescheduleSheet({
  isOpen,
  plan,
  profile,
  onClose,
  onSavePlan,
}: RescheduleSheetProps) {
  const [currentTime, setCurrentTime] = useState(getCurrentHHMM());
  const [emergencyNote, setEmergencyNote] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !loading) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, loading, onClose]);

  if (!isOpen) return null;

  const completedBlocks = plan.blocks.filter((b) => b.status === 'completed');
  const remainingBlocks = plan.blocks.filter((b) => b.status !== 'completed');

  async function handleReschedule(e: React.FormEvent) {
    e.preventDefault();
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await authFetch('/api/plan/reschedule', {
        method: 'POST',
        body: JSON.stringify({
          currentTime,
          sleepTime: plan.sleepTime,
          peakStart: plan.peakStart,
          peakEnd: plan.peakEnd,
          focusMinutes: profile.focusMinutes || 50,
          breakMinutes: profile.breakMinutes || 10,
          bufferPercent: profile.bufferPercent || 15,
          aiMode: profile.preferredAiMode || 'flash-lite',
          emergencyNote: emergencyNote.trim() || 'تأخر في التنفيذ أو ظرف طارئ خلال اليوم',
          top3NonNegotiables: plan.top3NonNegotiables,
          remainingBlocks,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'تعذّر إعادة الجدولة.');
      }

      const mergedBlocks: TimeBlock[] = [...completedBlocks, ...(data.blocks || [])].slice(0, 40);

      await onSavePlan(
        {
          dateKey: plan.dateKey,
          sleepTime: plan.sleepTime,
          wakeTime: plan.wakeTime,
          peakWindow: plan.peakWindow,
          peakStart: plan.peakStart,
          peakEnd: plan.peakEnd,
          rawInput: plan.rawInput,
          overloadWarning: data.overloadWarning,
          top3NonNegotiables:
            Array.isArray(data.top3NonNegotiables) && data.top3NonNegotiables.length > 0
              ? data.top3NonNegotiables
              : plan.top3NonNegotiables,
          fiveMinuteStarter: data.fiveMinuteStarter || plan.fiveMinuteStarter,
          blocks: mergedBlocks,
          balanceSummary: data.balanceSummary || plan.balanceSummary,
          captainBrief: data.captainBrief || plan.captainBrief,
        },
        true
      );
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'حدث خطأ أثناء إعادة الجدولة.');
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
      aria-label="إعادة جدولة المتبقي من اليوم"
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.18, ease: [0.16, 1, 0.3, 1] }}
        className="w-full lg:max-w-lg studio-panel rounded-t-3xl lg:rounded-3xl overflow-hidden"
      >
        <div className="lg:hidden w-10 h-1.5 bg-slate-400/35 dark:bg-white/20 rounded-full mx-auto mt-3" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-4">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              إعادة جدولة ديناميكية
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              {remainingBlocks.length} كتلة متبقية · النوم محمي عند {plan.sleepTime}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06]"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleReschedule} className="p-5 sm:p-6 space-y-4">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-xs">
              {errorMsg}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              الوقت الحالي للبدء من جديد
            </span>
            <input
              type="time"
              value={currentTime}
              onChange={(e) => setCurrentTime(e.target.value)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
            />
          </label>

          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label htmlFor="emergency-note" className="text-xs font-medium text-slate-700 dark:text-slate-300">
                ما الذي طرأ؟ (اختياري)
              </label>
              <VoiceInputButton
                compact
                onTranscribed={(txt) =>
                  setEmergencyNote((prev) => (prev.trim() ? `${prev.trim()} ${txt}` : txt))
                }
                onError={(msg) => setErrorMsg(msg)}
              />
            </div>
            <textarea
              id="emergency-note"
              rows={3}
              value={emergencyNote}
              onChange={(e) => setEmergencyNote(e.target.value)}
              placeholder="مثال: استغرق الاجتماع وقتاً أطول بساعة، أريد حماية مهام البرمجة والنوم..."
              className="w-full p-3.5 rounded-2xl studio-well text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 text-sm focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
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
                <span>جارٍ إعادة توزيع اليوم...</span>
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" />
                <span>إعادة جدولة الساعات المتبقية</span>
              </>
            )}
          </button>
        </form>
      </motion.div>
    </div>
  );
}
