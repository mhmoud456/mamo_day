import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BellOff,
  Check,
  CheckCircle2,
  Coffee,
  Maximize2,
  Minimize2,
  Pause,
  Play,
  RotateCcw,
  Sparkles,
  Target,
  Timer,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import type { SmartNotification, TimeBlock } from '../types';
import { playSmartChime, sendBrowserNotification } from '../services/notificationService';
import { BLOCK_TYPE_LABELS, CATEGORY_LABELS, EISENHOWER_LABELS } from '../utils/labels';

interface FocusTimerBannerProps {
  activeBlock: TimeBlock | null;
  starterTitle: string | null;
  starterActionStep?: string;
  nextBlockPreview?: { title: string; startTime: string } | null;
  focusMinutes: number;
  breakMinutes: number;
  notifySound: boolean;
  notifyPreBreak: boolean;
  isFullscreen: boolean;
  onToggleFullscreen: () => void;
  onPhaseNotify?: (notice: SmartNotification) => void;
  onCompleteBlock: (blockId: string) => void;
  onClose: () => void;
}

export function FocusTimerBanner({
  activeBlock,
  starterTitle,
  starterActionStep,
  nextBlockPreview,
  focusMinutes,
  breakMinutes,
  notifySound,
  notifyPreBreak,
  isFullscreen,
  onToggleFullscreen,
  onPhaseNotify,
  onCompleteBlock,
  onClose,
}: FocusTimerBannerProps) {
  const isStarter = Boolean(starterTitle && !activeBlock);
  const initialMins = isStarter
    ? 5
    : activeBlock?.blockType === 'break'
      ? breakMinutes
      : activeBlock
        ? Math.min(activeBlock.durationMinutes, focusMinutes)
        : focusMinutes;

  const [phase, setPhase] = useState<'work' | 'break'>(
    activeBlock?.blockType === 'break' ? 'break' : 'work'
  );
  const [secondsLeft, setSecondsLeft] = useState(initialMins * 60);
  const [running, setRunning] = useState(true);
  const [focusMuted, setFocusMuted] = useState(false);
  const [inlineNotice, setInlineNotice] = useState<string | null>(null);
  const [intention, setIntention] = useState('');
  const [celebrating, setCelebrating] = useState(false);

  const targetEndMsRef = useRef<number | null>(Date.now() + initialMins * 60 * 1000);
  const prevSecondsRef = useRef<number>(initialMins * 60);
  const firedMilestonesRef = useRef<Set<string>>(new Set());

  const phaseTotalSeconds =
    (isStarter ? 5 : phase === 'break' ? breakMinutes : initialMins) * 60;

  useEffect(() => {
    const nextPhase = activeBlock?.blockType === 'break' ? 'break' : 'work';
    setPhase(nextPhase);
    const mins = isStarter
      ? 5
      : nextPhase === 'break'
        ? breakMinutes
        : activeBlock
          ? Math.min(activeBlock.durationMinutes, focusMinutes)
          : focusMinutes;
    const totalSecs = mins * 60;
    setSecondsLeft(totalSecs);
    prevSecondsRef.current = totalSecs;
    targetEndMsRef.current = Date.now() + totalSecs * 1000;
    setRunning(true);
    setInlineNotice(null);
    setCelebrating(false);
    setIntention('');
    firedMilestonesRef.current.clear();
  }, [activeBlock?.id, starterTitle, focusMinutes, breakMinutes, isStarter, activeBlock]);

  useEffect(() => {
    if (!isFullscreen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape') {
        onToggleFullscreen();
      }
    }
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [isFullscreen, onToggleFullscreen]);

  const syncFromWallClock = useCallback(() => {
    if (!running || !targetEndMsRef.current) return;
    const rem = Math.max(0, Math.ceil((targetEndMsRef.current - Date.now()) / 1000));
    setSecondsLeft(rem);
    if (rem <= 0) {
      targetEndMsRef.current = null;
      setRunning(false);
    }
  }, [running]);

  useEffect(() => {
    if (!running) {
      targetEndMsRef.current = null;
      return;
    }
    if (!targetEndMsRef.current) {
      targetEndMsRef.current = Date.now() + secondsLeft * 1000;
    }
    const id = window.setInterval(syncFromWallClock, 400);
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncFromWallClock();
      }
    };
    document.addEventListener('visibilitychange', handleVisibility);
    return () => {
      window.clearInterval(id);
      document.removeEventListener('visibilitychange', handleVisibility);
    };
  }, [running, syncFromWallClock, secondsLeft]);

  useEffect(() => {
    if (!activeBlock && !starterTitle) return;

    const prevSecs = prevSecondsRef.current;
    prevSecondsRef.current = secondsLeft;

    const taskName = activeBlock ? activeBlock.title : starterTitle || 'التركيز';
    const allowSound = notifySound && !(isFullscreen && focusMuted);

    if (
      notifyPreBreak &&
      !isStarter &&
      phase === 'work' &&
      initialMins >= 20 &&
      prevSecs > 300 &&
      secondsLeft <= 300 &&
      secondsLeft > 0
    ) {
      const key = `${phase}:5min:${activeBlock?.id}`;
      if (!firedMilestonesRef.current.has(key)) {
        firedMilestonesRef.current.add(key);
        if (allowSound) playSmartChime('phase_warning');
        const title = `تبقى 5 دقائق على انتهاء التركيز · ${taskName}`;
        const body = `اختم الفكرة الحالية استعداداً لاستراحة الـ ${breakMinutes} دقائق.`;
        setInlineNotice(body);
        if (!isFullscreen) {
          sendBrowserNotification(title, body, key);
          onPhaseNotify?.({
            id: key,
            kind: 'phase_warning',
            title,
            body,
            cue: body,
          });
        }
      }
    }

    if (
      notifyPreBreak &&
      !isStarter &&
      phase === 'break' &&
      breakMinutes >= 3 &&
      prevSecs > 60 &&
      secondsLeft <= 60 &&
      secondsLeft > 0
    ) {
      const key = `${phase}:1min:${activeBlock?.id}`;
      if (!firedMilestonesRef.current.has(key)) {
        firedMilestonesRef.current.add(key);
        if (allowSound) playSmartChime('phase_warning');
        const title = 'تبقى دقيقة واحدة من الاستراحة';
        const body = 'استعد للعودة إلى دورة التركيز 50/10 التالية.';
        setInlineNotice(body);
        if (!isFullscreen) {
          sendBrowserNotification(title, body, key);
          onPhaseNotify?.({
            id: key,
            kind: 'phase_warning',
            title,
            body,
            cue: body,
          });
        }
      }
    }

    if (secondsLeft === 0) {
      const key = `${phase}:done:${activeBlock?.id || starterTitle}`;
      if (!firedMilestonesRef.current.has(key)) {
        firedMilestonesRef.current.add(key);
        setCelebrating(true);
        if (allowSound) playSmartChime('phase_end');

        const title = isStarter
          ? `انتهت انطلاقة الـ 5 دقائق · ${taskName}`
          : phase === 'work'
            ? `اكتملت كتلة التركيز (${initialMins} د) · ${taskName}`
            : `انتهت استراحة الـ ${breakMinutes} دقائق`;
        const body = isStarter
          ? 'تم كسر حاجز البداية! واصل الآن إلى دورة الـ 50 دقيقة كاملة.'
          : phase === 'work'
            ? `انتقل الآن لاستراحة ${breakMinutes} دقائق بعيداً عن الشاشة لتجديد طاقتك.`
            : 'انتعشت طاقتك — ابدأ الكتلة الزمنية التالية.';

        setInlineNotice(body);
        if (!isFullscreen) {
          sendBrowserNotification(title, body, key);
          onPhaseNotify?.({
            id: key,
            kind: 'phase_end',
            title,
            body,
            cue: body,
          });
        }
      }
    }
  }, [
    secondsLeft,
    phase,
    isStarter,
    initialMins,
    breakMinutes,
    activeBlock,
    starterTitle,
    notifySound,
    notifyPreBreak,
    isFullscreen,
    focusMuted,
    onPhaseNotify,
  ]);

  if (!activeBlock && !starterTitle) return null;

  const mm = String(Math.floor(secondsLeft / 60)).padStart(2, '0');
  const ss = String(secondsLeft % 60).padStart(2, '0');

  function togglePlayPause() {
    if (running) {
      targetEndMsRef.current = null;
      setRunning(false);
    } else {
      const baseSecs = secondsLeft === 0 ? phaseTotalSeconds : secondsLeft;
      if (secondsLeft === 0) {
        setSecondsLeft(baseSecs);
        prevSecondsRef.current = baseSecs;
        setCelebrating(false);
        firedMilestonesRef.current.clear();
      }
      targetEndMsRef.current = Date.now() + baseSecs * 1000;
      setRunning(true);
    }
  }

  function switchToBreak() {
    const breakSecs = breakMinutes * 60;
    setPhase('break');
    setSecondsLeft(breakSecs);
    prevSecondsRef.current = breakSecs;
    targetEndMsRef.current = Date.now() + breakSecs * 1000;
    setRunning(true);
    setInlineNotice(null);
    setCelebrating(false);
    firedMilestonesRef.current.clear();
  }

  function resetTimer() {
    const mins = isStarter ? 5 : phase === 'break' ? breakMinutes : initialMins;
    const secs = mins * 60;
    targetEndMsRef.current = null;
    setSecondsLeft(secs);
    prevSecondsRef.current = secs;
    setRunning(false);
    setInlineNotice(null);
    setCelebrating(false);
    firedMilestonesRef.current.clear();
  }

  function handleCompleteClick() {
    if (!activeBlock) return;
    setCelebrating(true);
    window.setTimeout(() => {
      onCompleteBlock(activeBlock.id);
    }, 350);
  }

  if (isFullscreen) {
    const progress =
      phaseTotalSeconds > 0
        ? Math.max(0, Math.min(1, (phaseTotalSeconds - secondsLeft) / phaseTotalSeconds))
        : 0;
    const radius = 112;
    const circumference = 2 * Math.PI * radius;
    const strokeOffset = circumference * (1 - progress);
    const activeStroke =
      phase === 'break'
        ? 'stroke-sky-600 dark:stroke-[#38BDF8]'
        : 'stroke-emerald-600 dark:stroke-[#14F1B8]';

    return (
      <div
        role="dialog"
        aria-modal="true"
        aria-label="وضعية التركيز الشامل"
        className="fixed inset-0 z-50 bg-[#F4F7FB] dark:bg-[#050812] text-slate-900 dark:text-[#F3F7FF] flex flex-col justify-between p-5 sm:p-8 overflow-y-auto"
        style={{
          backgroundImage:
            phase === 'break'
              ? 'radial-gradient(circle at 50% 42%, rgba(56, 189, 248, 0.14), transparent 62%)'
              : 'radial-gradient(circle at 50% 42%, rgba(20, 241, 184, 0.13), transparent 62%)',
        }}
      >
        <div className="max-w-3xl w-full mx-auto flex items-center justify-between gap-4">
          <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400">
            <BellOff className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
            <span>وضعية التركيز الشامل · مؤقت دقيق مرتبط بساعة النظام</span>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setFocusMuted((m) => !m)}
              aria-label={focusMuted ? 'تفعيل صوت المؤقت' : 'كتم صوت المؤقت'}
              className="min-h-[44px] min-w-[44px] px-3 rounded-xl studio-panel-quiet text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white flex items-center justify-center gap-1.5 text-xs transition-colors"
            >
              {focusMuted ? (
                <VolumeX className="w-4 h-4 text-amber-600 dark:text-[#FBBF24]" />
              ) : (
                <Volume2 className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
              )}
              <span className="hidden sm:inline">{focusMuted ? 'صامت' : 'صوت هادئ'}</span>
            </button>

            <button
              type="button"
              onClick={onToggleFullscreen}
              className="min-h-[44px] px-3.5 rounded-xl studio-panel-quiet text-slate-800 dark:text-slate-100 hover:border-emerald-500/40 dark:hover:border-[#14F1B8]/40 flex items-center gap-1.5 text-xs font-semibold transition-colors whitespace-nowrap"
            >
              <Minimize2 className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
              <span>تصغير</span>
            </button>

            <button
              type="button"
              onClick={onClose}
              aria-label="إنهاء وإغلاق المؤقت"
              className="min-h-[44px] min-w-[44px] rounded-xl studio-panel-quiet text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        <div className="max-w-2xl w-full mx-auto my-auto py-8 flex flex-col items-center text-center space-y-6">
          <div className={`flex items-center gap-2 text-sm font-semibold ${phase === 'break' ? 'text-sky-600 dark:text-[#38BDF8]' : 'text-emerald-700 dark:text-[#14F1B8]'}`}>
            {phase === 'break' ? (
              <Coffee className="w-4 h-4 shrink-0" />
            ) : (
              <Timer className="w-4 h-4 shrink-0" />
            )}
            <span>
              {isStarter
                ? 'انطلاقة الـ 5 دقائق لكسر التسويف'
                : phase === 'break'
                  ? `استراحة استشفاء · ${breakMinutes} دقيقة`
                  : `جلسة تركيز عميق · ${initialMins} دقيقة (نمط ${focusMinutes}/${breakMinutes})`}
            </span>
          </div>

          <div className="relative w-64 h-64 sm:w-76 sm:h-76 flex items-center justify-center">
            <svg
              className="w-full h-full -rotate-90"
              viewBox="0 0 256 256"
              aria-hidden="true"
            >
              <circle
                cx="128"
                cy="128"
                r={122}
                fill="none"
                className="stroke-slate-300/60 dark:stroke-white/10"
                strokeWidth="2"
                strokeDasharray="2 9.5"
              />
              <circle
                cx="128"
                cy="128"
                r={radius}
                fill="none"
                className="stroke-slate-200 dark:stroke-white/10"
                strokeWidth="7"
              />
              <circle
                cx="128"
                cy="128"
                r={radius}
                fill="none"
                strokeWidth="7"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={strokeOffset}
                className={`${activeStroke} transition-[stroke-dashoffset] duration-700 ease-out`}
              />
            </svg>
            <div className="absolute inset-0 flex flex-col items-center justify-center">
              <div className="font-mono-nums text-6xl sm:text-7xl font-bold tracking-tight text-slate-900 dark:text-white">
                {mm}:{ss}
              </div>
              <span className="text-xs text-slate-500 dark:text-slate-400 mt-2">
                {running ? 'الجلسة قيد التنفيذ' : secondsLeft === 0 ? 'اكتملت الدورة' : 'متوقفة مؤقتاً'}
              </span>
            </div>
          </div>

          <div className="space-y-3 max-w-xl w-full">
            <h2 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white text-balance leading-snug">
              {activeBlock ? activeBlock.title : starterTitle}
            </h2>

            {activeBlock ? (
              <div className="text-xs sm:text-sm text-slate-600 dark:text-slate-400">
                <span className="font-mono-nums text-emerald-700 dark:text-[#14F1B8] font-semibold">
                  {activeBlock.startTime} – {activeBlock.endTime}
                </span>
                <span className="mx-2 text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                <span>{BLOCK_TYPE_LABELS[activeBlock.blockType]}</span>
                <span className="mx-2 text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                <span>{EISENHOWER_LABELS[activeBlock.eisenhower]}</span>
                <span className="mx-2 text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                <span>{CATEGORY_LABELS[activeBlock.category]}</span>
              </div>
            ) : starterActionStep ? (
              <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed">{starterActionStep}</p>
            ) : null}

            {phase === 'work' && (
              <div className="max-w-md mx-auto flex items-center gap-2 px-3.5 py-2 rounded-xl studio-well">
                <Target className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
                <input
                  type="text"
                  value={intention}
                  onChange={(e) => setIntention(e.target.value)}
                  placeholder="نيتك لهذه الجلسة: ما النتيجة المحددة بنهاية المؤقت؟"
                  className="w-full bg-transparent text-xs sm:text-[13px] text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
                />
              </div>
            )}
          </div>

          {(inlineNotice || celebrating) && (
            <div className="max-w-md w-full p-3.5 rounded-2xl studio-panel border-emerald-500/45 dark:border-[#14F1B8]/45 text-xs sm:text-sm text-emerald-800 dark:text-[#A7FDE5] leading-relaxed flex items-center justify-center gap-2">
              <Sparkles className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
              <span>{inlineNotice || 'أحسنت! أتممت دورة التركيز بنجاح.'}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <button
              type="button"
              onClick={togglePlayPause}
              className="min-h-[48px] px-7 py-3 rounded-2xl studio-cta font-bold text-sm flex items-center gap-2 active:scale-[0.98] transition-all whitespace-nowrap"
            >
              {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
              <span>{running ? 'إيقاف مؤقت' : secondsLeft === 0 ? 'بدء من جديد' : 'استئناف الجلسة'}</span>
            </button>

            <button
              type="button"
              onClick={resetTimer}
              aria-label="إعادة ضبط المؤقت"
              className="min-h-[48px] px-4 py-3 rounded-2xl studio-panel-quiet text-slate-800 dark:text-slate-100 hover:border-slate-300 dark:hover:border-white/25 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <RotateCcw className="w-4 h-4" />
              <span>إعادة ضبط</span>
            </button>

            {!isStarter && phase === 'work' && (
              <button
                type="button"
                onClick={switchToBreak}
                className="min-h-[48px] px-4 py-3 rounded-2xl studio-panel-quiet text-sky-600 dark:text-[#38BDF8] hover:border-sky-500/45 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Coffee className="w-4 h-4" />
                <span>استراحة {breakMinutes} د</span>
              </button>
            )}

            {activeBlock && (
              <button
                type="button"
                onClick={handleCompleteClick}
                className="min-h-[48px] px-5 py-3 rounded-2xl studio-panel-quiet border-emerald-500/35 dark:border-[#14F1B8]/40 text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/10 dark:hover:bg-[#14F1B8]/12 text-xs font-bold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Check className="w-4 h-4" />
                <span>إنهاء الكتلة وإكمالها</span>
              </button>
            )}
          </div>
        </div>

        <div className="max-w-3xl w-full mx-auto text-center text-xs text-slate-500 dark:text-slate-400">
          {nextBlockPreview ? (
            <span>
              الكتلة التالية: <span className="text-slate-800 dark:text-slate-200 font-medium">{nextBlockPreview.title}</span> ·{' '}
              <span className="font-mono-nums">{nextBlockPreview.startTime}</span>
            </span>
          ) : (
            <span>اضغط Esc للتصغير والعودة إلى خطة اليوم</span>
          )}
        </div>
      </div>
    );
  }

  const inlineProgress =
    phaseTotalSeconds > 0
      ? Math.max(0, Math.min(1, (phaseTotalSeconds - secondsLeft) / phaseTotalSeconds))
      : 0;
  const miniR = 16;
  const miniC = 2 * Math.PI * miniR;
  const miniOffset = miniC * (1 - inlineProgress);

  return (
    <div className="studio-panel border-emerald-500/35 dark:border-[#14F1B8]/35 rounded-3xl p-4 sm:p-5 space-y-3.5">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 space-y-0.5">
          <div className={`flex items-center gap-2 text-xs sm:text-[13px] font-bold ${phase === 'break' ? 'text-sky-600 dark:text-[#38BDF8]' : 'text-emerald-700 dark:text-[#14F1B8]'}`}>
            {phase === 'break' ? <Coffee className="w-4 h-4 shrink-0" /> : <Timer className="w-4 h-4 shrink-0" />}
            <span>
              {isStarter
                ? 'انطلاقة الـ 5 دقائق لكسر التسويف'
                : phase === 'break'
                  ? `استراحة استشفاء · ${breakMinutes} دقيقة`
                  : `تركيز عميق · ${focusMinutes} دقيقة`}
            </span>
          </div>
          <p className="text-[15px] font-bold text-slate-900 dark:text-white truncate">
            {activeBlock ? activeBlock.title : starterTitle}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          <button
            type="button"
            onClick={onToggleFullscreen}
            aria-label="تفعيل وضعية التركيز الشامل"
            title="وضعية التركيز الشامل"
            className="min-h-[42px] px-3 flex items-center justify-center gap-1.5 rounded-xl studio-well text-emerald-700 dark:text-[#14F1B8] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs font-semibold transition-colors whitespace-nowrap"
          >
            <Maximize2 className="w-3.5 h-3.5" />
            <span>تكبير</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق المؤقت"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06] transition-colors shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {phase === 'work' && !celebrating && (
        <div className="flex items-center gap-2 px-3 py-1.5 rounded-xl studio-well">
          <Target className="w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
          <input
            type="text"
            value={intention}
            onChange={(e) => setIntention(e.target.value)}
            placeholder="ما نتيجتك المحددة لهذه الجلسة؟ (اختياري)"
            className="w-full bg-transparent text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none"
          />
        </div>
      )}

      {celebrating && (
        <div className="rounded-xl bg-emerald-500/12 dark:bg-[#14F1B8]/12 border border-emerald-500/35 px-3 py-2 flex items-center gap-2 text-xs text-emerald-800 dark:text-[#A7FDE5] font-semibold">
          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
          <span>{inlineNotice || 'أحسنت! اكتملت الجلسة بنجاح.'}</span>
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <svg className="w-10 h-10 -rotate-90 shrink-0" viewBox="0 0 40 40" aria-hidden="true">
            <circle
              cx="20"
              cy="20"
              r={miniR}
              fill="none"
              className="stroke-slate-200 dark:stroke-white/10"
              strokeWidth="3.2"
            />
            <circle
              cx="20"
              cy="20"
              r={miniR}
              fill="none"
              strokeWidth="3.2"
              strokeLinecap="round"
              strokeDasharray={miniC}
              strokeDashoffset={miniOffset}
              className={`${
                phase === 'break'
                  ? 'stroke-sky-600 dark:stroke-[#38BDF8]'
                  : 'stroke-emerald-600 dark:stroke-[#14F1B8]'
              } transition-[stroke-dashoffset] duration-700 ease-out`}
            />
          </svg>
          <div className="font-mono-nums text-3xl font-bold tracking-tight text-slate-900 dark:text-white">
            {mm}:{ss}
          </div>
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={togglePlayPause}
            className="min-h-[42px] px-4 py-2 rounded-xl studio-cta font-bold text-xs flex items-center gap-1.5 transition-all whitespace-nowrap"
          >
            {running ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
            <span>{running ? 'إيقاف مؤقت' : secondsLeft === 0 ? 'إعادة البدء' : 'استئناف'}</span>
          </button>

          <button
            type="button"
            onClick={resetTimer}
            aria-label="إعادة ضبط المؤقت"
            className="min-h-[42px] min-w-[42px] flex items-center justify-center rounded-xl studio-well text-slate-700 dark:text-slate-200 hover:text-slate-950 dark:hover:text-white transition-colors"
          >
            <RotateCcw className="w-4 h-4" />
          </button>

          {!isStarter && phase === 'work' && secondsLeft === 0 && (
            <button
              type="button"
              onClick={switchToBreak}
              className="min-h-[42px] px-3 py-2 rounded-xl studio-well text-sky-600 dark:text-[#38BDF8] text-xs font-semibold hover:border-sky-500/45 transition-colors whitespace-nowrap"
            >
              ابدأ استراحة {breakMinutes} د
            </button>
          )}

          {activeBlock && (
            <button
              type="button"
              onClick={handleCompleteClick}
              className="min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-slate-800 dark:text-slate-100 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
            >
              <Check className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
              <span>إنهاء الكتلة</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
