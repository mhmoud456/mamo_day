import { WifiOff } from 'lucide-react';
import { useOnlineStatus } from '../hooks/useOnlineStatus';

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div
      role="status"
      aria-live="polite"
      className="studio-panel border-amber-500/40 rounded-2xl px-4 py-2.5 flex items-center justify-between gap-3 text-xs text-amber-800 dark:text-amber-200"
    >
      <div className="flex items-center gap-2">
        <WifiOff className="w-4 h-4 text-amber-600 dark:text-[#FBBF24] shrink-0" />
        <span>
          أنت في وضع عدم الاتصال — يمكنك تصفح خطتك ومؤقت 50/10 ودفتر اليوميات، وتُحفظ التعديلات تلقائياً فور عودة الإنترنت.
        </span>
      </div>
    </div>
  );
}
