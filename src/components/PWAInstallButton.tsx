import { useState } from 'react';
import { Download, Share, X } from 'lucide-react';
import { usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { canInstall, isInstalled, isIOS, promptInstall } = usePWAInstall();
  const [showIOSGuide, setShowIOSGuide] = useState(false);

  if (isInstalled || (!canInstall && !isIOS)) {
    return null;
  }

  return (
    <>
      <button
        type="button"
        onClick={() => {
          if (canInstall) {
            void promptInstall();
          } else {
            setShowIOSGuide(true);
          }
        }}
        className="min-h-[40px] px-3 py-1.5 rounded-xl studio-well text-slate-700 dark:text-slate-200 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 hover:text-emerald-700 dark:hover:text-[#14F1B8] text-xs font-semibold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
      >
        <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8]" />
        <span className="hidden sm:inline">تثبيت التطبيق</span>
        <span className="sm:hidden">تثبيت</span>
      </button>

      {showIOSGuide && (
        <div
          onClick={(e) => {
            if (e.target === e.currentTarget) setShowIOSGuide(false);
          }}
          className="fixed inset-0 z-50 bg-slate-950/45 dark:bg-black/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تثبيت التطبيق على iPhone و iPad"
        >
          <div className="w-full max-w-sm studio-panel rounded-3xl p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-base font-bold text-slate-900 dark:text-white">
                تثبيت Mamo Daily على جهازك
              </h3>
              <button
                type="button"
                onClick={() => setShowIOSGuide(false)}
                aria-label="إغلاق"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-900/[0.05] dark:hover:bg-white/[0.06]"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <ol className="space-y-2.5 text-xs text-slate-600 dark:text-slate-300 leading-relaxed list-decimal list-inside">
              <li>
                اضغط على أيقونة المشاركة{' '}
                <Share className="inline w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8] mx-0.5" /> في شريط متصفح Safari.
              </li>
              <li>اختر «إضافة إلى الشاشة الرئيسية» (Add to Home Screen).</li>
              <li>اضغط «إضافة» ليفتح التطبيق بوضع ملء الشاشة مثل التطبيقات الأصلية.</li>
            </ol>
            <button
              type="button"
              onClick={() => setShowIOSGuide(false)}
              className="w-full min-h-[44px] rounded-xl studio-cta font-bold text-xs transition-all"
            >
              فهمت
            </button>
          </div>
        </div>
      )}
    </>
  );
}
