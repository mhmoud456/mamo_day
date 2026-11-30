import { useEffect, useMemo, useState } from 'react';
import {
  BookHeart,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Loader2,
  Search,
  Sparkles,
  Star,
  Trash2,
} from 'lucide-react';
import type { DailyPlan, JournalEntry, JournalMood } from '../types';
import {
  formatArabicDateLabel,
  JOURNAL_MOOD_LABELS,
  shiftDateKey,
} from '../utils/labels';
import { VoiceInputButton } from './VoiceInputButton';

interface JournalViewProps {
  dateKey: string;
  onChangeDateKey: (next: string) => void;
  entries: JournalEntry[];
  plans: DailyPlan[];
  onSaveEntry: (
    entry: Omit<JournalEntry, 'userId' | 'createdAt' | 'updatedAt'>,
    existsAlready: boolean
  ) => Promise<void>;
  onToggleFavorite: (dateKey: string, isFavorite: boolean) => Promise<void>;
  onDeleteEntry: (dateKey: string) => Promise<void>;
}

const MOOD_OPTIONS: JournalMood[] = [
  'grateful',
  'proud',
  'calm',
  'reflective',
  'challenged',
];

export function JournalView({
  dateKey,
  onChangeDateKey,
  entries,
  plans,
  onSaveEntry,
  onToggleFavorite,
  onDeleteEntry,
}: JournalViewProps) {
  const existingEntry = useMemo(
    () => entries.find((e) => e.dateKey === dateKey) || null,
    [entries, dateKey]
  );

  const dayPlan = useMemo(
    () => plans.find((p) => p.dateKey === dateKey) || null,
    [plans, dateKey]
  );

  const [title, setTitle] = useState('');
  const [mood, setMood] = useState<JournalMood>('grateful');
  const [content, setContent] = useState('');
  const [highlight, setHighlight] = useState('');
  const [isFavorite, setIsFavorite] = useState(false);

  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [searchQuery, setSearchQuery] = useState('');
  const [archiveFilter, setArchiveFilter] = useState<'all' | 'favorites'>('all');

  useEffect(() => {
    if (existingEntry) {
      setTitle(existingEntry.title);
      setMood(existingEntry.mood);
      setContent(existingEntry.content);
      setHighlight(existingEntry.highlight || '');
      setIsFavorite(Boolean(existingEntry.isFavorite));
    } else {
      setTitle('');
      setMood('grateful');
      setContent('');
      setHighlight('');
      setIsFavorite(false);
    }
    setConfirmDelete(false);
    setFeedback(null);
    setErrorMsg(null);
  }, [dateKey, existingEntry]);

  const completedPlanTasks = useMemo(() => {
    if (!dayPlan) return [];
    return dayPlan.blocks.filter(
      (b) =>
        b.status === 'completed' &&
        b.blockType !== 'break' &&
        b.blockType !== 'buffer'
    );
  }, [dayPlan]);

  const favoriteCount = useMemo(
    () => entries.filter((e) => e.isFavorite).length,
    [entries]
  );

  const filteredArchive = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return entries.filter((entry) => {
      if (archiveFilter === 'favorites' && !entry.isFavorite) return false;
      if (!q) return true;
      return (
        entry.title.toLowerCase().includes(q) ||
        entry.content.toLowerCase().includes(q) ||
        entry.highlight.toLowerCase().includes(q) ||
        entry.dateKey.includes(q)
      );
    });
  }, [entries, archiveFilter, searchQuery]);

  function handleAppendAchievements() {
    if (completedPlanTasks.length === 0) return;
    const summaryLine = `أهم ما أنجزته اليوم: ${completedPlanTasks
      .map((t) => t.title)
      .join('، ')}.`;
    setContent((prev) => (prev.trim() ? `${prev.trim()}\n\n${summaryLine}` : summaryLine));
    if (!title.trim()) {
      setTitle(`إنجاز ${completedPlanTasks[0].title}`);
    }
  }

  async function handleSave(e: React.FormEvent) {
    e.preventDefault();
    const trimmedContent = content.trim();
    if (!trimmedContent) {
      setErrorMsg('اكتب أهم أحداث اليوم أو اللحظات التي تود حفظها للذكرى.');
      return;
    }

    setSaving(true);
    setErrorMsg(null);
    setFeedback(null);

    try {
      await onSaveEntry(
        {
          dateKey,
          title: title.trim() || `يوميات ${formatArabicDateLabel(dateKey)}`,
          mood,
          content: trimmedContent,
          highlight: highlight.trim(),
          isFavorite,
        },
        Boolean(existingEntry)
      );
      setFeedback(
        existingEntry
          ? 'تم تحديث صفحة اليوميات وحفظها في أرشيف ذكرياتك.'
          : 'تم حفظ أحداث اليوم في دفتر الذكريات بنجاح.'
      );
    } catch (err) {
      setErrorMsg(
        err instanceof Error ? err.message : 'تعذّر حفظ التدوينة؛ يرجى المحاولة مرة أخرى.'
      );
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!existingEntry) return;
    setDeleting(true);
    setErrorMsg(null);
    try {
      await onDeleteEntry(existingEntry.dateKey);
      setConfirmDelete(false);
      setFeedback('تم حذف التدوينة.');
    } catch {
      setErrorMsg('تعذّر حذف التدوينة حالياً.');
    } finally {
      setDeleting(false);
    }
  }

  return (
    <div className="space-y-5">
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

          <div className="px-2.5 text-center min-w-[120px]">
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
        </div>

        <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-400 px-2">
          <span>
            الذكريات المحفوظة{' '}
            <span className="font-mono-nums font-semibold text-slate-900 dark:text-slate-100">
              {entries.length}
            </span>
          </span>
          <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
          <span>
            المميزة{' '}
            <span className="font-mono-nums font-semibold text-amber-600 dark:text-[#FBBF24]">
              {favoriteCount}
            </span>
          </span>
        </div>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <form
          onSubmit={handleSave}
          className="lg:col-span-7 studio-panel rounded-3xl p-5 sm:p-6 space-y-5"
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-xl studio-well flex items-center justify-center shrink-0">
                <BookHeart className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
              </div>
              <div>
                <h2 className="text-lg font-bold text-slate-900 dark:text-white">
                  دفتر اليوميات والذكريات
                </h2>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  دوّن أهم أحداث يومك والمواقف التي تحب الرجوع إليها لاحقاً.
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={() => setIsFavorite((prev) => !prev)}
              aria-pressed={isFavorite}
              className={`min-h-[42px] px-3.5 py-2 rounded-xl border text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 ${
                isFavorite
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-[#FBBF24]'
                  : 'studio-well text-slate-700 dark:text-slate-300 hover:border-amber-500/40'
              }`}
            >
              <Star
                className={`w-4 h-4 ${
                  isFavorite
                    ? 'fill-amber-500 text-amber-500 dark:fill-[#FBBF24] dark:text-[#FBBF24]'
                    : 'text-slate-400'
                }`}
              />
              <span>{isFavorite ? 'ذكرى مميزة' : 'تمييز للذكرى'}</span>
            </button>
          </div>

          {completedPlanTasks.length > 0 && (
            <div className="studio-well rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="text-slate-700 dark:text-slate-300">
                أنجزت اليوم{' '}
                <span className="font-mono-nums text-emerald-700 dark:text-[#14F1B8] font-semibold">
                  {completedPlanTasks.length}
                </span>{' '}
                {completedPlanTasks.length === 1 ? 'مهمة' : 'مهام'} في خطتك.
              </span>
              <button
                type="button"
                onClick={handleAppendAchievements}
                className="min-h-[36px] px-3 py-1 rounded-lg bg-emerald-500/10 dark:bg-white/[0.06] text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/15 dark:hover:bg-[#14F1B8]/14 font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>إدراج الإنجازات في التدوينة</span>
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="journal-title" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              عنوان اليوم أو الحدث الأبرز
            </label>
            <input
              id="journal-title"
              type="text"
              maxLength={180}
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: إنجاز إطلاق الميزة الجديدة ولقاء ممتع مع الأصدقاء"
              className="w-full min-h-[44px] studio-well rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
            />
          </div>

          <div className="space-y-2">
            <span className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              شعور اليوم
            </span>
            <div className="flex flex-wrap gap-2">
              {MOOD_OPTIONS.map((m) => {
                const active = mood === m;
                return (
                  <button
                    key={m}
                    type="button"
                    onClick={() => setMood(m)}
                    className={`min-h-[40px] px-3.5 py-1.5 rounded-xl border text-xs font-semibold transition-colors whitespace-nowrap ${
                      active
                        ? 'bg-emerald-500/12 dark:bg-[#14F1B8]/14 border-emerald-600/50 dark:border-[#14F1B8]/55 text-emerald-700 dark:text-[#14F1B8]'
                        : 'studio-well text-slate-700 dark:text-slate-300 hover:border-slate-300 dark:hover:border-white/20'
                    }`}
                  >
                    {JOURNAL_MOOD_LABELS[m]}
                  </button>
                );
              })}
            </div>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label htmlFor="journal-content" className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                أهم أحداث اليوم وتفاصيل الذكرى
              </label>
              <VoiceInputButton
                compact={false}
                onTranscribed={(transcript) =>
                  setContent((prev) =>
                    prev.trim() ? `${prev.trim()}\n${transcript}` : transcript
                  )
                }
                onError={(msg) => setErrorMsg(msg)}
              />
            </div>

            <textarea
              id="journal-content"
              rows={7}
              maxLength={6000}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              placeholder="ماذا حدث اليوم؟ ما المواقف الجميلة أو الدروس التي مررت بها وتريد أن تتذكرها دائماً؟"
              className="w-full studio-well rounded-2xl px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 leading-relaxed focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60 resize-y"
            />
            <div className="flex items-center justify-between text-[11px] text-slate-500 font-mono-nums">
              <span>محفوظ سحابياً بأمان لحسابك</span>
              <span>{content.length}/6000</span>
            </div>
          </div>

          <div className="space-y-1.5">
            <label htmlFor="journal-highlight" className="block text-xs font-semibold text-slate-700 dark:text-slate-300">
              جملة أو حكمة تبقى للذكرى (اختياري)
            </label>
            <input
              id="journal-highlight"
              type="text"
              maxLength={400}
              value={highlight}
              onChange={(e) => setHighlight(e.target.value)}
              placeholder="مثال: الاستمرارية الهادئة تصنع نتائج لا تصنعها العجلة."
              className="w-full min-h-[44px] studio-well rounded-xl px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
            />
          </div>

          {errorMsg && (
            <div className="bg-amber-500/12 border border-amber-500/35 rounded-xl px-3.5 py-2.5 text-xs text-amber-800 dark:text-amber-200">
              {errorMsg}
            </div>
          )}

          {feedback && (
            <div className="bg-emerald-500/12 dark:bg-[#14F1B8]/12 border border-emerald-600/35 dark:border-[#14F1B8]/40 rounded-xl px-3.5 py-2.5 text-xs text-emerald-800 dark:text-[#A7FDE5] flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 sm:flex-none min-h-[48px] px-6 py-3 rounded-2xl studio-cta font-bold text-sm disabled:opacity-60 transition-all flex items-center justify-center gap-2 whitespace-nowrap"
            >
              {saving && <Loader2 className="w-4 h-4 animate-spin" />}
              <span>{existingEntry ? 'تحديث الذكرى المحفوظة' : 'حفظ في دفتر اليوميات'}</span>
            </button>

            {existingEntry && !confirmDelete && (
              <button
                type="button"
                onClick={() => setConfirmDelete(true)}
                className="min-h-[44px] px-4 py-2 rounded-xl studio-well text-slate-600 dark:text-slate-400 hover:text-amber-600 dark:hover:text-[#FBBF24] hover:border-amber-500/40 text-xs font-semibold flex items-center gap-1.5 transition-colors whitespace-nowrap"
              >
                <Trash2 className="w-4 h-4" />
                <span>حذف التدوينة</span>
              </button>
            )}

            {existingEntry && confirmDelete && (
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={deleting}
                  onClick={handleDelete}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl bg-amber-500/20 border border-amber-500/60 text-amber-800 dark:text-amber-200 text-xs font-bold hover:bg-amber-500/30 transition-colors whitespace-nowrap"
                >
                  {deleting ? 'جارٍ الحذف...' : 'تأكيد الحذف'}
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmDelete(false)}
                  className="min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-700 dark:text-slate-300 text-xs font-semibold whitespace-nowrap"
                >
                  إلغاء
                </button>
              </div>
            )}
          </div>
        </form>

        <section className="lg:col-span-5 studio-panel-quiet rounded-3xl p-5 sm:p-6 space-y-4">
          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-lg font-bold text-slate-900 dark:text-white">أرشيف الذكريات</h2>
              <span className="font-mono-nums text-xs text-slate-500 dark:text-slate-400">
                {filteredArchive.length} تدوينة
              </span>
            </div>

            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute right-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="ابحث في أحداثك أو تواريخك..."
                className="w-full min-h-[44px] studio-well rounded-xl pr-10 pl-3.5 py-2 text-xs text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              />
            </div>

            <div className="flex items-center gap-1 p-1 studio-well rounded-xl w-fit">
              <button
                type="button"
                onClick={() => setArchiveFilter('all')}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  archiveFilter === 'all'
                    ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8] dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                الكل ({entries.length})
              </button>
              <button
                type="button"
                onClick={() => setArchiveFilter('favorites')}
                className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all whitespace-nowrap ${
                  archiveFilter === 'favorites'
                    ? 'bg-white shadow-xs text-amber-600 dark:bg-white/[0.11] dark:text-[#FBBF24] dark:shadow-none'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                }`}
              >
                المميزة ({favoriteCount})
              </button>
            </div>
          </div>

          {filteredArchive.length === 0 ? (
            <p className="py-8 text-center text-sm text-slate-500 leading-relaxed">
              {entries.length === 0
                ? 'لم تدون أي يوميات بعد. اكتب أول صفحة لتبقى محفوظة للذكرى هنا.'
                : 'لا توجد تدوينات مطابقة للبحث أو الفلتر المختار.'}
            </p>
          ) : (
            <div className="divide-y divide-slate-200/80 dark:divide-white/[0.08]">
              {filteredArchive.map((entry) => {
                const isSelected = entry.dateKey === dateKey;
                return (
                  <div
                    key={entry.dateKey}
                    className={`py-3.5 first:pt-1 last:pb-1 flex items-start justify-between gap-2 rounded-2xl px-2.5 -mx-2.5 transition-colors ${
                      isSelected
                        ? 'bg-emerald-500/[0.08] dark:bg-[#14F1B8]/[0.08] ring-1 ring-inset ring-emerald-500/30 dark:ring-[#14F1B8]/30'
                        : 'hover:bg-slate-900/[0.035] dark:hover:bg-white/[0.04]'
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => onChangeDateKey(entry.dateKey)}
                      className="flex-1 text-right space-y-1.5 min-w-0 py-0.5"
                    >
                      <div className="flex flex-wrap items-center gap-x-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                        <span className="font-semibold text-emerald-700 dark:text-[#14F1B8]">
                          {formatArabicDateLabel(entry.dateKey)}
                        </span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span className="font-mono-nums">{entry.dateKey}</span>
                        <span className="text-slate-300 dark:text-slate-600" aria-hidden="true">·</span>
                        <span>{JOURNAL_MOOD_LABELS[entry.mood]}</span>
                      </div>

                      <div className="text-sm font-bold text-slate-900 dark:text-slate-100 truncate">
                        {entry.title}
                      </div>

                      <p className="text-xs text-slate-600 dark:text-slate-300 line-clamp-2 leading-relaxed">
                        {entry.content}
                      </p>

                      {entry.highlight && (
                        <p className="text-[11px] text-amber-600 dark:text-[#FBBF24]/95 italic truncate">
                          «{entry.highlight}»
                        </p>
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => onToggleFavorite(entry.dateKey, !entry.isFavorite)}
                      aria-label={entry.isFavorite ? 'إزالة من الذكريات المميزة' : 'إضافة للذكريات المميزة'}
                      className="min-h-[42px] min-w-[42px] rounded-xl flex items-center justify-center shrink-0 text-slate-400 hover:text-amber-500 dark:hover:text-[#FBBF24] transition-colors"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          entry.isFavorite
                            ? 'fill-amber-500 text-amber-500 dark:fill-[#FBBF24] dark:text-[#FBBF24]'
                            : ''
                        }`}
                      />
                    </button>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
