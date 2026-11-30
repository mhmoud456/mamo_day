import { Moon, Sun } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';

interface ThemeToggleButtonProps {
  showLabel?: boolean;
  className?: string;
}

export function ThemeToggleButton({
  showLabel = false,
  className = '',
}: ThemeToggleButtonProps) {
  const { isDark, toggleTheme } = useTheme();
  const nextLabel = isDark ? 'الوضع النهاري' : 'الوضع الداكن';

  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'التبديل إلى الوضع النهاري' : 'التبديل إلى الوضع الداكن'}
      title={nextLabel}
      className={`min-h-[40px] ${
        showLabel ? 'px-3.5 gap-2' : 'min-w-[40px] px-2.5'
      } rounded-xl studio-well text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/50 hover:text-emerald-700 dark:hover:text-[#14F1B8] text-xs font-semibold transition-all flex items-center justify-center whitespace-nowrap shrink-0 ${className}`}
    >
      {isDark ? (
        <Sun className="w-4 h-4 text-amber-300 shrink-0" />
      ) : (
        <Moon className="w-4 h-4 text-sky-600 shrink-0" />
      )}
      {showLabel && <span>{nextLabel}</span>}
    </button>
  );
}
