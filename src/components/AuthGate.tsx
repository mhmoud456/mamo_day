import { useState } from 'react';
import { Check, Clock, Moon, ShieldCheck } from 'lucide-react';
import { motion } from 'motion/react';
import { signInWithGoogleWorkspace } from '../firebase';
import { MamoLogo } from './MamoLogo';
import { ThemeToggleButton } from './ThemeToggleButton';

export function AuthGate() {
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  async function handleGoogleLogin() {
    setLoading(true);
    setErrorMsg('');
    try {
      await signInWithGoogleWorkspace();
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'تعذّر تسجيل الدخول عبر Google.';
      setErrorMsg(msg);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen text-slate-900 dark:text-[#F3F7FF] flex flex-col justify-center px-4 sm:px-6 py-10">
      <motion.div
        initial={{ opacity: 0, y: 12 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
        className="max-w-5xl w-full mx-auto grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-stretch"
      >
        <div className="lg:col-span-7 flex flex-col justify-between space-y-8 py-2">
          <div className="space-y-6">
            <div className="flex items-center justify-between gap-4">
              <MamoLogo
                size={40}
                showTagline
                wordmarkClassName="text-xl sm:text-2xl font-bold tracking-tight text-slate-900 dark:text-[#F3F7FF]"
              />
              <ThemeToggleButton showLabel />
            </div>

            <div className="space-y-3.5">
              <h1 className="text-3xl sm:text-4xl lg:text-[42px] font-bold leading-[1.22] tracking-tight text-balance text-slate-900 dark:text-white">
                من الفوضى الذهنية إلى جدول تنفيذي يحمي طاقتك ونومك
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-xl">
                اكتب أو سجّل مهامك صوتياً، وسيقوم الكابتن بتصنيفها وفق مصفوفة أيزنهاور، وحساب يومك عكسياً من ساعة النوم بنظام 50/10 وهامش أمان 15%.
              </p>
            </div>
          </div>

          <div className="divide-y divide-slate-200/80 dark:divide-white/[0.08] border-y border-slate-200/80 dark:border-white/[0.08]">
            <div className="py-3.5 flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-xl studio-well flex items-center justify-center shrink-0 mt-0.5">
                <Clock className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
              </div>
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  هندسة التركيز العميق 50/10
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  وضع المهام الذهنية الثقيلة في ساعات ذروتك مع فواصل استشفاء إلزامية.
                </p>
              </div>
            </div>

            <div className="py-3.5 flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-xl studio-well flex items-center justify-center shrink-0 mt-0.5">
                <Moon className="w-4 h-4 text-sky-600 dark:text-[#38BDF8]" />
              </div>
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  حماية النوم وكشف الإرهاق
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  جدولة عكسية تنطلق من ساعة نومك المستهدفة وتنبهك عند ضغط ساعات العمل.
                </p>
              </div>
            </div>

            <div className="py-3.5 flex items-start gap-3.5">
              <div className="w-9 h-9 rounded-xl studio-well flex items-center justify-center shrink-0 mt-0.5">
                <ShieldCheck className="w-4 h-4 text-amber-600 dark:text-[#FBBF24]" />
              </div>
              <div className="space-y-0.5">
                <h2 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                  ذاكرة أنماط التسويف ويومياتك
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
                  تقييم مسائي يتعلم أسباب تأجيلك، مع دفتر ذكريات ومزامنة سحابية خاصة بك.
                </p>
              </div>
            </div>
          </div>

          <div className="space-y-3">
            {errorMsg && (
              <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-xs leading-relaxed">
                {errorMsg}
              </div>
            )}

            <div className="flex flex-col sm:flex-row sm:items-center gap-3">
              <button
                type="button"
                onClick={handleGoogleLogin}
                disabled={loading}
                className="min-h-[50px] px-6 py-3 rounded-2xl bg-white text-slate-900 border border-slate-200 hover:bg-slate-50 shadow-sm font-bold text-sm active:scale-[0.985] transition-all disabled:opacity-60 flex items-center justify-center gap-3 whitespace-nowrap"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>{loading ? 'جارٍ فتح نافذة الدخول...' : 'Sign in with Google · الدخول بحساب Google'}</span>
              </button>
              <span className="text-xs text-slate-500 dark:text-slate-400">
                تُحفظ خططك والتزاماتك وذكرياتك بشكل مشفّر وخاص لحسابك.
              </span>
            </div>
          </div>
        </div>

        <div className="lg:col-span-5 studio-panel rounded-3xl p-6 flex flex-col justify-between gap-6">
          <div className="flex items-center justify-between gap-4">
            <MamoLogo
              size={64}
              variant="emblem"
              showWordmark={false}
            />
            <div className="text-left">
              <div className="text-[11px] font-mono-nums text-emerald-600 dark:text-[#14F1B8] font-semibold">
                CAPTAIN SYSTEM · 50/10
              </div>
              <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                نموذج خطة محمية الطاقة
              </div>
            </div>
          </div>

          <div className="space-y-2.5">
            <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 px-1">
              <span>إيقاع اليوم الهندسي</span>
              <span className="font-mono-nums text-slate-700 dark:text-slate-300">النوم 23:00</span>
            </div>

            <div className="studio-well rounded-2xl divide-y divide-slate-200/80 dark:divide-white/[0.07] overflow-hidden">
              <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-emerald-500/15 dark:bg-[#14F1B8]/15 text-emerald-600 dark:text-[#14F1B8] flex items-center justify-center shrink-0">
                    <Check className="w-3.5 h-3.5" />
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-semibold text-slate-500 dark:text-slate-300 line-through truncate">
                      بناء واجهة برمجة التطبيقات الأساسية
                    </div>
                    <div className="text-[11px] text-slate-500">ذروة التركيز · منجز</div>
                  </div>
                </div>
                <span className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">08:00</span>
              </div>

              <div className="px-3.5 py-3 bg-emerald-500/[0.08] dark:bg-[#14F1B8]/[0.09] flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-emerald-600 dark:bg-[#14F1B8] text-white dark:text-[#03130F] font-mono-nums text-[11px] font-bold flex items-center justify-center shrink-0">
                    50
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-bold text-slate-900 dark:text-white truncate">
                      مراجعة محاضرة الذكاء الاصطناعي
                    </div>
                    <div className="text-[11px] text-emerald-700 dark:text-[#14F1B8]">
                      جارٍ الآن · مهم وغير عاجل
                    </div>
                  </div>
                </div>
                <span className="font-mono-nums text-[11px] text-emerald-700 dark:text-[#14F1B8] font-semibold shrink-0">
                  09:00
                </span>
              </div>

              <div className="px-3.5 py-3 flex items-center justify-between gap-3">
                <div className="flex items-center gap-3 min-w-0">
                  <span className="w-6 h-6 rounded-lg bg-sky-500/15 dark:bg-[#38BDF8]/15 text-sky-600 dark:text-[#38BDF8] font-mono-nums text-[11px] font-semibold flex items-center justify-center shrink-0">
                    10
                  </span>
                  <div className="min-w-0">
                    <div className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate">
                      استراحة استشفاء وحركة خفيفة
                    </div>
                    <div className="text-[11px] text-slate-500">حماية الطاقة الذهنية</div>
                  </div>
                </div>
                <span className="font-mono-nums text-[11px] text-slate-500 dark:text-slate-400 shrink-0">09:50</span>
              </div>
            </div>
          </div>

          <div className="pt-3 border-t border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between text-xs">
            <span className="text-slate-600 dark:text-slate-400">هامش طوارئ مدمج تلقائياً</span>
            <span className="font-mono-nums font-semibold text-amber-600 dark:text-[#FBBF24]">
              15% Buffer
            </span>
          </div>
        </div>
      </motion.div>
    </div>
  );
}
