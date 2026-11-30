import { useState } from 'react';
import { Bell, Calendar, Check, Cpu, Download, Moon, Plus, Sun, Trash2, Volume2 } from 'lucide-react';
import { useTheme } from '../hooks/useTheme';
import type { AiModelMode, Commitment, DailyPlan, PeakWindow, TaskCategory, UserProfile } from '../types';
import {
  getBrowserNotifyStatus,
  requestBrowserNotifyPermission,
  type BrowserNotifyStatus,
} from '../services/notificationService';
import { CATEGORY_LABELS, DAYS_OF_WEEK, PEAK_WINDOW_PRESETS } from '../utils/labels';

interface CommitmentsViewProps {
  profile: UserProfile;
  commitments: Commitment[];
  currentPlan?: DailyPlan | null;
  onSaveCommitment: (
    commitment: Omit<Commitment, 'userId' | 'createdAt' | 'updatedAt'>,
    isNew: boolean
  ) => Promise<void>;
  onDeleteCommitment: (id: string) => Promise<void>;
  onUpdateProfile: (
    updates: Partial<
      Pick<
        UserProfile,
        | 'defaultSleepTime'
        | 'defaultWakeTime'
        | 'defaultPeakWindow'
        | 'focusMinutes'
        | 'breakMinutes'
        | 'bufferPercent'
        | 'notifyEnabled'
        | 'notifyLeadMinutes'
        | 'notifySound'
        | 'notifyPreBreak'
        | 'preferredAiMode'
      >
    >
  ) => Promise<void>;
  onTestNotification: () => void;
  onExportICS?: () => void;
  onExportBackup?: () => void;
}

export function CommitmentsView({
  profile,
  commitments,
  currentPlan,
  onSaveCommitment,
  onDeleteCommitment,
  onUpdateProfile,
  onTestNotification,
  onExportICS,
  onExportBackup,
}: CommitmentsViewProps) {
  const { theme, setTheme } = useTheme();
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState<TaskCategory>('work_study');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('11:00');
  const [daysOfWeek, setDaysOfWeek] = useState<number[]>([0, 1, 2, 3, 4]);
  const [notes, setNotes] = useState('');
  const [saving, setSaving] = useState(false);

  const [sleepTime, setSleepTime] = useState(profile.defaultSleepTime);
  const [wakeTime, setWakeTime] = useState(profile.defaultWakeTime);
  const [peakWindow, setPeakWindow] = useState<PeakWindow>(profile.defaultPeakWindow);
  const [focusMinutes, setFocusMinutes] = useState(profile.focusMinutes);
  const [breakMinutes, setBreakMinutes] = useState(profile.breakMinutes);
  const [bufferPercent, setBufferPercent] = useState(profile.bufferPercent);
  const [notifyEnabled, setNotifyEnabled] = useState(profile.notifyEnabled ?? true);
  const [notifyLeadMinutes, setNotifyLeadMinutes] = useState(profile.notifyLeadMinutes ?? 5);
  const [notifySound, setNotifySound] = useState(profile.notifySound ?? true);
  const [notifyPreBreak, setNotifyPreBreak] = useState(profile.notifyPreBreak ?? true);
  const [preferredAiMode, setPreferredAiMode] = useState<AiModelMode>(
    profile.preferredAiMode || 'flash-lite'
  );
  const [browserPerm, setBrowserPerm] = useState<BrowserNotifyStatus>(getBrowserNotifyStatus());
  const [profileSavedMsg, setProfileSavedMsg] = useState('');

  function toggleDay(dayIdx: number) {
    setDaysOfWeek((prev) =>
      prev.includes(dayIdx)
        ? prev.length > 1
          ? prev.filter((d) => d !== dayIdx)
          : prev
        : [...prev, dayIdx]
    );
  }

  async function handleAddCommitment(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const id = `cm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
      await onSaveCommitment(
        {
          id,
          title: title.trim(),
          category,
          startTime,
          endTime,
          daysOfWeek,
          isActive: true,
          notes: notes.trim(),
        },
        true
      );
      setTitle('');
      setNotes('');
    } finally {
      setSaving(false);
    }
  }

  async function handleSaveDefaults(e: React.FormEvent) {
    e.preventDefault();
    setProfileSavedMsg('');
    await onUpdateProfile({
      defaultSleepTime: sleepTime,
      defaultWakeTime: wakeTime,
      defaultPeakWindow: peakWindow,
      focusMinutes,
      breakMinutes,
      bufferPercent,
      notifyEnabled,
      notifyLeadMinutes,
      notifySound,
      notifyPreBreak,
      preferredAiMode,
    });
    setProfileSavedMsg('تم حفظ إعدادات الطاقة والتنبيهات ونموذج الذكاء الاصطناعي.');
    window.setTimeout(() => setProfileSavedMsg(''), 3000);
  }

  async function handleRequestPermission() {
    const status = await requestBrowserNotifyPermission();
    setBrowserPerm(status);
  }

  return (
    <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
      <div className="lg:col-span-7 space-y-5">
        <div className="studio-panel rounded-3xl p-5 sm:p-6 space-y-5">
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              الالتزامات الثابتة المتكررة
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              تُدمج تلقائياً في كل جدول يومي دون تعارض (محاضرات، ساعات عمل، حصص رياضية).
            </p>
          </div>

          <form
            onSubmit={handleAddCommitment}
            className="space-y-3.5 pt-3 border-t border-slate-200/80 dark:border-white/[0.08]"
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs text-slate-700 dark:text-slate-300">عنوان الالتزام</span>
                <input
                  type="text"
                  required
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="مثال: محاضرة أو تمرين النادي"
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                />
              </label>

              <label className="block space-y-1.5">
                <span className="text-xs text-slate-700 dark:text-slate-300">المجال</span>
                <select
                  value={category}
                  onChange={(e) => setCategory(e.target.value as TaskCategory)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                >
                  {(Object.keys(CATEGORY_LABELS) as TaskCategory[]).map((cat) => (
                    <option key={cat} value={cat}>
                      {CATEGORY_LABELS[cat]}
                    </option>
                  ))}
                </select>
              </label>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1.5">
                <span className="text-xs text-slate-700 dark:text-slate-300">من</span>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-sm font-mono-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                />
              </label>
              <label className="block space-y-1.5">
                <span className="text-xs text-slate-700 dark:text-slate-300">إلى</span>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-sm font-mono-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                />
              </label>
            </div>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-700 dark:text-slate-300 block">أيام التكرار</span>
              <div className="flex flex-wrap gap-1.5">
                {DAYS_OF_WEEK.map((d) => {
                  const active = daysOfWeek.includes(d.index);
                  return (
                    <button
                      key={d.index}
                      type="button"
                      onClick={() => toggleDay(d.index)}
                      className={`min-h-[40px] px-3 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                        active
                          ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8]'
                          : 'studio-well text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                      }`}
                    >
                      {d.short}
                    </button>
                  );
                })}
              </div>
            </div>

            <button
              type="submit"
              disabled={saving}
              className="w-full sm:w-auto min-h-[44px] px-5 py-2.5 rounded-xl studio-cta font-bold text-xs transition-all flex items-center justify-center gap-2 whitespace-nowrap"
            >
              <Plus className="w-4 h-4" />
              <span>{saving ? 'جارٍ الحفظ...' : 'إضافة التزام ثابت'}</span>
            </button>
          </form>

          <div className="divide-y divide-slate-200/80 dark:divide-white/[0.08] pt-2 border-t border-slate-200/80 dark:border-white/[0.08]">
            {commitments.length === 0 ? (
              <p className="py-6 text-center text-sm text-slate-500">
                لا توجد التزامات ثابتة محفوظة بعد.
              </p>
            ) : (
              commitments.map((cm) => (
                <div key={cm.id} className="py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0 space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {cm.title}
                      </span>
                      {!cm.isActive && (
                        <span className="text-xs text-slate-500">· متوقف</span>
                      )}
                    </div>
                    <div className="text-xs text-slate-600 dark:text-slate-400">
                      <span className="font-mono-nums font-medium text-emerald-700 dark:text-[#14F1B8]">
                        {cm.startTime} – {cm.endTime}
                      </span>
                      <span className="mx-1.5 text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                      <span>{CATEGORY_LABELS[cm.category]}</span>
                      <span className="mx-1.5 text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                      <span>
                        {DAYS_OF_WEEK.filter((d) => cm.daysOfWeek.includes(d.index))
                          .map((d) => d.short)
                          .join('، ')}
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onSaveCommitment({ ...cm, isActive: !cm.isActive }, false)
                      }
                      aria-label={cm.isActive ? 'تعطيل الالتزام' : 'تفعيل الالتزام'}
                      className={`min-h-[42px] min-w-[42px] rounded-xl border flex items-center justify-center transition-colors ${
                        cm.isActive
                          ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/45 dark:border-[#14F1B8]/50 text-emerald-700 dark:text-[#14F1B8]'
                          : 'studio-well text-slate-400 dark:text-slate-500'
                      }`}
                    >
                      <Check className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeleteCommitment(cm.id)}
                      aria-label="حذف الالتزام"
                      className="min-h-[42px] min-w-[42px] rounded-xl studio-well text-slate-500 dark:text-slate-400 hover:text-amber-600 dark:hover:text-[#FBBF24] flex items-center justify-center transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      <div className="lg:col-span-5">
        <form
          onSubmit={handleSaveDefaults}
          className="studio-panel-quiet rounded-3xl p-5 sm:p-6 space-y-4"
        >
          <div className="space-y-1">
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              إعدادات الطاقة والمظهر
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              القيم الافتراضية التي يبني الكابتن عليها الجداول اليومية.
            </p>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs text-slate-700 dark:text-slate-300 block">وضع العرض</span>
            <div className="grid grid-cols-2 gap-2 p-1 studio-well rounded-xl">
              <button
                type="button"
                onClick={() => setTheme('dark')}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                  theme === 'dark'
                    ? 'bg-white/[0.12] text-[#14F1B8] shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Moon className="w-3.5 h-3.5" />
                <span>الوضع الداكن الحيوي</span>
              </button>
              <button
                type="button"
                onClick={() => setTheme('light')}
                className={`min-h-[40px] px-3 py-1.5 rounded-lg text-xs font-semibold flex items-center justify-center gap-2 transition-all ${
                  theme === 'light'
                    ? 'bg-white text-emerald-700 shadow-xs'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                <Sun className="w-3.5 h-3.5" />
                <span>الوضع النهاري</span>
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 gap-3">
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-700 dark:text-slate-300">الاستيقاظ المعتاد</span>
              <input
                type="time"
                value={wakeTime}
                onChange={(e) => setWakeTime(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-sm font-mono-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block space-y-1.5">
              <span className="text-xs text-slate-700 dark:text-slate-300">ساعة النوم المستهدفة</span>
              <input
                type="time"
                value={sleepTime}
                onChange={(e) => setSleepTime(e.target.value)}
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-sm font-mono-nums text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <label className="block space-y-1.5">
            <span className="text-xs text-slate-700 dark:text-slate-300">الذروة الافتراضية</span>
            <select
              value={peakWindow}
              onChange={(e) => setPeakWindow(e.target.value as PeakWindow)}
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-sm text-slate-900 dark:text-slate-100"
            >
              {(['morning', 'afternoon', 'evening', 'custom'] as PeakWindow[]).map((k) => (
                <option key={k} value={k}>
                  {PEAK_WINDOW_PRESETS[k].label} ({PEAK_WINDOW_PRESETS[k].rangeLabel})
                </option>
              ))}
            </select>
          </label>

          <div className="grid grid-cols-3 gap-2.5">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">عمل عميق (د)</span>
              <input
                type="number"
                min={15}
                max={120}
                value={focusMinutes}
                onChange={(e) => setFocusMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl studio-well text-sm font-mono-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">راحة (د)</span>
              <input
                type="number"
                min={5}
                max={30}
                value={breakMinutes}
                onChange={(e) => setBreakMinutes(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl studio-well text-sm font-mono-nums text-slate-900 dark:text-slate-100"
              />
            </label>
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-600 dark:text-slate-400">هامش (%)</span>
              <input
                type="number"
                min={5}
                max={35}
                value={bufferPercent}
                onChange={(e) => setBufferPercent(Number(e.target.value))}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl studio-well text-sm font-mono-nums text-slate-900 dark:text-slate-100"
              />
            </label>
          </div>

          <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08] space-y-3">
            <div className="flex items-center gap-2">
              <Bell className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                نظام التنبيهات الذكية (50/10)
              </h3>
            </div>

            <button
              type="button"
              onClick={() => setNotifyEnabled((v) => !v)}
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center justify-between text-xs font-semibold transition-colors ${
                notifyEnabled
                  ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/12 border-emerald-600/40 dark:border-[#14F1B8]/40 text-emerald-800 dark:text-[#A7FDE5]'
                  : 'studio-well text-slate-600 dark:text-slate-400'
              }`}
            >
              <span>تنبيه تلقائي قبل كل كتلة زمنية</span>
              <span>{notifyEnabled ? 'مفعّل' : 'متوقف'}</span>
            </button>

            <div className="space-y-1.5">
              <span className="text-xs text-slate-700 dark:text-slate-300 block">
                وقت التنبيه قبل بدء الكتلة
              </span>
              <div className="grid grid-cols-4 gap-2">
                {[1, 3, 5, 10].map((mins) => (
                  <button
                    key={mins}
                    type="button"
                    onClick={() => setNotifyLeadMinutes(mins)}
                    className={`min-h-[40px] px-2 py-1.5 rounded-xl border text-xs font-mono-nums font-semibold transition-colors ${
                      notifyLeadMinutes === mins
                        ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8]'
                        : 'studio-well text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                    }`}
                  >
                    {mins} د
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={() => setNotifyPreBreak((v) => !v)}
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center justify-between text-xs font-semibold transition-colors ${
                notifyPreBreak
                  ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/12 border-emerald-600/40 dark:border-[#14F1B8]/40 text-emerald-800 dark:text-[#A7FDE5]'
                  : 'studio-well text-slate-600 dark:text-slate-400'
              }`}
            >
              <span>تنبيه انتقال 50/10 (قبل 5 د من نهاية التركيز)</span>
              <span>{notifyPreBreak ? 'مفعّل' : 'متوقف'}</span>
            </button>

            <button
              type="button"
              onClick={() => setNotifySound((v) => !v)}
              className={`w-full min-h-[44px] px-3.5 py-2 rounded-xl border flex items-center justify-between text-xs font-semibold transition-colors ${
                notifySound
                  ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/12 border-emerald-600/40 dark:border-[#14F1B8]/40 text-emerald-800 dark:text-[#A7FDE5]'
                  : 'studio-well text-slate-600 dark:text-slate-400'
              }`}
            >
              <span className="flex items-center gap-2">
                <Volume2 className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
                <span>نغمة تنبيه هادئة</span>
              </span>
              <span>{notifySound ? 'مفعّلة' : 'صامت'}</span>
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={handleRequestPermission}
                disabled={browserPerm === 'granted' || browserPerm === 'unsupported'}
                className="min-h-[44px] px-3 py-2 rounded-xl studio-well text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 disabled:opacity-70 transition-colors"
              >
                {browserPerm === 'granted'
                  ? 'إشعارات المتصفح مفعّلة'
                  : browserPerm === 'denied'
                    ? 'محظورة من إعدادات المتصفح'
                    : browserPerm === 'unsupported'
                      ? 'المتصفح يدعم التنبيه الداخلي فقط'
                      : 'تفعيل إشعارات المتصفح'}
              </button>

              <button
                type="button"
                onClick={onTestNotification}
                className="min-h-[44px] px-3 py-2 rounded-xl studio-well text-xs font-semibold text-emerald-700 dark:text-[#14F1B8] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 transition-colors"
              >
                اختبار التنبيه الآن
              </button>
            </div>
          </div>

          <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2.5">
            <div className="flex items-center gap-2">
              <Cpu className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                محرك الذكاء الاصطناعي (حصة استخدام أطول)
              </h3>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPreferredAiMode('flash-lite')}
                className={`p-3 rounded-xl border text-right transition-colors ${
                  preferredAiMode === 'flash-lite'
                    ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-800 dark:text-[#A7FDE5]'
                    : 'studio-well text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="text-xs font-bold">Flash Lite (الافتراضي · موفّر للحصة)</div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  استجابة فائقة السرعة وأعلى حد استخدام دون نفاد سريع
                </div>
              </button>
              <button
                type="button"
                onClick={() => setPreferredAiMode('flash')}
                className={`p-3 rounded-xl border text-right transition-colors ${
                  preferredAiMode === 'flash'
                    ? 'bg-sky-500/12 dark:bg-[#38BDF8]/14 border-sky-500/50 dark:border-[#38BDF8]/55 text-sky-800 dark:text-[#BAE6FD]'
                    : 'studio-well text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="text-xs font-bold">Gemini Flash (تفكير أعمق)</div>
                <div className="text-[11px] opacity-80 mt-0.5">
                  مع احتياطي تلقائي إلى Flash Lite عند ضغط الطلبات
                </div>
              </button>
            </div>
          </div>

          {profileSavedMsg && (
            <div className="text-xs text-emerald-700 dark:text-[#14F1B8] font-medium">
              {profileSavedMsg}
            </div>
          )}

          <button
            type="submit"
            className="w-full min-h-[46px] px-4 py-2.5 rounded-xl bg-emerald-500/12 dark:bg-white/[0.08] border border-emerald-600/40 dark:border-[#14F1B8]/45 text-emerald-700 dark:text-[#14F1B8] font-bold text-xs hover:bg-emerald-500/18 dark:hover:bg-[#14F1B8]/14 transition-colors"
          >
            حفظ الإعدادات الافتراضية
          </button>

          {(onExportICS || onExportBackup) && (
            <div className="pt-4 border-t border-slate-200/80 dark:border-white/[0.08] space-y-2.5">
              <h3 className="text-sm font-bold text-slate-900 dark:text-slate-100">
                تصدير البيانات والنسخ الاحتياطي
              </h3>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {onExportICS && (
                  <button
                    type="button"
                    disabled={!currentPlan}
                    onClick={onExportICS}
                    className="min-h-[42px] px-3 py-2 rounded-xl studio-well text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-sky-500/45 disabled:opacity-50 flex items-center justify-center gap-1.5"
                  >
                    <Calendar className="w-3.5 h-3.5 text-sky-600 dark:text-[#38BDF8]" />
                    <span>تصدير جدول اليوم (.ics)</span>
                  </button>
                )}
                {onExportBackup && (
                  <button
                    type="button"
                    onClick={onExportBackup}
                    className="min-h-[42px] px-3 py-2 rounded-xl studio-well text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-emerald-500/45 flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8]" />
                    <span>نسخ احتياطي كامل (JSON)</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </form>
      </div>
    </div>
  );
}
