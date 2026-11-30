import { BellRing, Play, X } from 'lucide-react';
import type { SmartNotification } from '../types';

interface SmartAlertBannerProps {
  alert: SmartNotification | null;
  onStartFocus?: (blockId: string) => void;
  onDismiss: () => void;
}

export function SmartAlertBanner({
  alert,
  onStartFocus,
  onDismiss,
}: SmartAlertBannerProps) {
  if (!alert) return null;

  const isPhaseNotice = alert.kind !== 'pre_block';

  return (
    <div
      role="status"
      aria-live="polite"
      className={`studio-panel rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
        isPhaseNotice
          ? 'border-amber-500/40'
          : 'border-emerald-500/40 dark:border-[#14F1B8]/40'
      }`}
    >
      <div className="flex items-start gap-3 min-w-0">
        <div
          className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${
            isPhaseNotice
              ? 'bg-amber-500/12 text-amber-600 dark:text-[#FBBF24]'
              : 'bg-emerald-500/12 dark:bg-[#14F1B8]/12 text-emerald-600 dark:text-[#14F1B8]'
          }`}
        >
          <BellRing className="w-5 h-5" />
        </div>
        <div className="space-y-1 min-w-0">
          <div className="text-sm font-bold text-slate-900 dark:text-white leading-snug">
            {alert.title}
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
            {alert.body}
          </p>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 self-end sm:self-center">
        {alert.blockId && onStartFocus && (
          <button
            type="button"
            onClick={() => onStartFocus(alert.blockId!)}
            className="min-h-[42px] px-4 py-2 rounded-xl studio-cta font-bold text-xs transition-all flex items-center gap-1.5 whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5" />
            <span>ابدأ التركيز (50/10)</span>
          </button>
        )}
        <button
          type="button"
          onClick={onDismiss}
          aria-label="إغلاق التنبيه"
          className="min-h-[42px] min-w-[42px] rounded-xl studio-well text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors"
        >
          <X className="w-4 h-4" />
        </button>
      </div>
    </div>
  );
}
