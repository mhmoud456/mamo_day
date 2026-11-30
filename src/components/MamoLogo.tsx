interface MamoLogoProps {
  size?: number;
  showWordmark?: boolean;
  showTagline?: boolean;
  variant?: 'vector' | 'emblem';
  wordmarkClassName?: string;
}

export const MAMO_EMBLEM_SRC = '/src/assets/images/mamo_daily_emblem_1795422776469.jpg';

export function MamoLogo({
  size = 34,
  showWordmark = true,
  showTagline = false,
  variant = 'vector',
  wordmarkClassName = 'text-base sm:text-[17px] font-bold tracking-tight text-slate-900 dark:text-[#F3F7FF]',
}: MamoLogoProps) {
  return (
    <span className="inline-flex items-center gap-2.5 whitespace-nowrap shrink-0">
      {variant === 'emblem' ? (
        <span
          style={{ width: size, height: size }}
          className="relative rounded-[24%] overflow-hidden bg-[#060913] border border-slate-900/15 dark:border-white/20 shadow-[0_14px_34px_-12px_rgba(16,185,129,0.35),inset_0_1px_0_rgba(255,255,255,0.16)] flex items-center justify-center shrink-0"
        >
          <img
            src={MAMO_EMBLEM_SRC}
            alt="شعار Mamo Daily — بوصلة الكابتن والتركيز"
            className="w-full h-full object-cover scale-[1.45]"
          />
        </span>
      ) : (
        <span
          style={{ width: size, height: size }}
          className="relative rounded-[28%] overflow-hidden bg-gradient-to-b from-[#172338] to-[#080C17] border border-slate-900/15 dark:border-white/20 shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_8px_18px_-8px_rgba(20,241,184,0.45)] flex items-center justify-center shrink-0"
        >
          <svg
            viewBox="0 0 64 64"
            fill="none"
            className="w-[84%] h-[84%]"
            aria-hidden="true"
          >
            <defs>
              <linearGradient id="mamoWing" x1="16" y1="16" x2="48" y2="48" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#F8FAFC" />
                <stop offset="100%" stopColor="#94A3B8" />
              </linearGradient>
              <linearGradient id="mamoStar" x1="32" y1="12" x2="32" y2="52" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#52FAD1" />
                <stop offset="100%" stopColor="#10B981" />
              </linearGradient>
              <linearGradient id="mamoGold" x1="16" y1="32" x2="48" y2="32" gradientUnits="userSpaceOnUse">
                <stop offset="0%" stopColor="#FDE68A" />
                <stop offset="100%" stopColor="#F59E0B" />
              </linearGradient>
            </defs>
            <circle cx="32" cy="32" r="15.5" stroke="rgba(226,232,240,0.24)" strokeWidth="2.2" />
            <path
              d="M15.5 46.5V18.5L32 33L48.5 18.5V46.5"
              stroke="url(#mamoWing)"
              strokeWidth="4.4"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <path
              d="M32 12.5L35.4 28.6L51.5 32L35.4 35.4L32 51.5L28.6 35.4L12.5 32L28.6 28.6L32 12.5Z"
              fill="url(#mamoStar)"
            />
            <path
              d="M32 13V51M13 32H51"
              stroke="url(#mamoGold)"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </svg>
        </span>
      )}

      {showWordmark && (
        <span className="inline-flex flex-col leading-none">
          <span dir="ltr" className={`font-display flex items-baseline gap-1 ${wordmarkClassName}`}>
            <span>Mamo</span>
            <span className="text-emerald-600 dark:text-[#14F1B8] font-semibold">Daily</span>
          </span>
          {showTagline && (
            <span className="text-[10px] font-medium text-slate-500 dark:text-slate-400 mt-1 text-right">
              كابتن التركيز والوقت
            </span>
          )}
        </span>
      )}
    </span>
  );
}
