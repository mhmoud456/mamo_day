import { useEffect, useState } from 'react';
import { Check, Clock, Trash2, X } from 'lucide-react';
import { motion } from 'motion/react';
import type {
  BlockType,
  CognitiveLoad,
  EisenhowerQuad,
  MonthlyGoal,
  TaskCategory,
  TimeBlock,
} from '../types';
import {
  parseTimeRelativeToDay,
  parseTimeToMinutes,
} from '../services/notificationService';
import { formatMinutesToHHMM } from '../services/scheduleHealthService';
import {
  BLOCK_TYPE_LABELS,
  CATEGORY_LABELS,
  COGNITIVE_LOAD_LABELS,
  EISENHOWER_LABELS,
} from '../utils/labels';

interface BlockEditorModalProps {
  isOpen: boolean;
  block: TimeBlock | null;
  defaultRange?: { startTime: string; endTime: string } | null;
  monthlyGoals?: MonthlyGoal[];
  anchorWakeTime?: string;
  onClose: () => void;
  onSaveBlock: (saved: TimeBlock, isNew: boolean) => Promise<void>;
  onDeleteBlock?: (blockId: string) => Promise<void>;
}

export function BlockEditorModal({
  isOpen,
  block,
  defaultRange = null,
  monthlyGoals = [],
  anchorWakeTime = '06:30',
  onClose,
  onSaveBlock,
  onDeleteBlock,
}: BlockEditorModalProps) {
  const [title, setTitle] = useState('');
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('09:50');
  const [blockType, setBlockType] = useState<BlockType>('deep_work');
  const [eisenhower, setEisenhower] = useState<EisenhowerQuad>('important_not_urgent');
  const [category, setCategory] = useState<TaskCategory>('work_study');
  const [cognitiveLoad, setCognitiveLoad] = useState<CognitiveLoad>('medium');
  const [linkedGoalId, setLinkedGoalId] = useState('');
  const [reasoning, setReasoning] = useState('');
  const [saving, setSaving] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg('');
    if (block) {
      setTitle(block.title);
      setStartTime(block.startTime);
      setEndTime(block.endTime);
      setBlockType(block.blockType);
      setEisenhower(block.eisenhower);
      setCategory(block.category);
      setCognitiveLoad(
        block.cognitiveLoad ||
          (block.blockType === 'deep_work'
            ? 'heavy'
            : block.blockType === 'break' || block.blockType === 'buffer'
              ? 'light'
              : 'medium')
      );
      setLinkedGoalId(block.linkedGoalId || '');
      setReasoning(block.reasoning || '');
    } else {
      setTitle('');
      setStartTime(defaultRange?.startTime || '10:00');
      setEndTime(defaultRange?.endTime || '10:50');
      setBlockType('deep_work');
      setEisenhower('important_not_urgent');
      setCategory('work_study');
      setCognitiveLoad('medium');
      setLinkedGoalId('');
      setReasoning('');
    }
  }, [isOpen, block, defaultRange]);

  useEffect(() => {
    if (!isOpen) return;
    function onKeyDown(e: KeyboardEvent) {
      if (e.key === 'Escape' && !saving) onClose();
    }
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, saving, onClose]);

  if (!isOpen) return null;

  function computeDuration(): number {
    const start = parseTimeRelativeToDay(startTime, anchorWakeTime);
    let end = parseTimeRelativeToDay(endTime, anchorWakeTime);
    if (end <= start) {
      const rawStart = parseTimeToMinutes(startTime);
      const rawEnd = parseTimeToMinutes(endTime);
      if (rawEnd < rawStart) end = start + (1440 - rawStart + rawEnd);
    }
    return Math.max(5, end - start);
  }

  function shiftBlockTime(deltaMins: number) {
    const start = parseTimeToMinutes(startTime);
    const end = parseTimeToMinutes(endTime);
    setStartTime(formatMinutesToHHMM(start + deltaMins));
    setEndTime(formatMinutesToHHMM(end + deltaMins));
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!title.trim()) {
      setErrorMsg('يرجى إدخال عنوان للكتلة الزمنية.');
      return;
    }

    const durationMinutes = computeDuration();
    if (durationMinutes > 480) {
      setErrorMsg('مدة الكتلة الواحدة لا تتجاوز 8 ساعات؛ يُنصح بتقسيمها لكتل أصغر.');
      return;
    }

    setSaving(true);
    setErrorMsg('');
    try {
      const nextBlock: TimeBlock = {
        id: block?.id || `manual-${Date.now()}`,
        title: title.trim(),
        startTime,
        endTime,
        durationMinutes,
        blockType,
        eisenhower,
        category,
        cognitiveLoad,
        ...(linkedGoalId ? { linkedGoalId } : {}),
        status: block?.status || 'pending',
        reasoning: reasoning.trim(),
      };
      await onSaveBlock(nextBlock, !block);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر حفظ تعديل الكتلة.');
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete() {
    if (!block || !onDeleteBlock) return;
    setSaving(true);
    try {
      await onDeleteBlock(block.id);
      onClose();
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'تعذّر حذف الكتلة.');
    } finally {
      setSaving(false);
    }
  }

  const computedDuration = computeDuration();

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
      className="fixed inset-0 z-50 bg-slate-950/45 dark:bg-black/75 backdrop-blur-md flex items-end lg:items-center justify-center"
      role="dialog"
      aria-modal="true"
      aria-label={block ? 'تعديل الكتلة الزمنية' : 'إضافة كتلة زمنية يدوية'}
    >
      <motion.div
        initial={{ opacity: 0, y: 16 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
        className="w-full lg:max-w-lg studio-panel rounded-t-3xl lg:rounded-3xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        <div className="lg:hidden w-10 h-1.5 bg-slate-400/35 dark:bg-white/20 rounded-full mx-auto mt-3 shrink-0" />

        <div className="px-5 sm:px-6 py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div>
            <h2 className="text-base font-bold text-slate-900 dark:text-white">
              {block ? 'تعديل كتلة زمنية' : 'إضافة كتلة زمنية يدوية'}
            </h2>
            <p className="text-xs text-slate-600 dark:text-slate-400">
              تعديل مباشر وسريع دون إعادة بناء جدول اليوم بالكامل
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

        <form onSubmit={handleSubmit} className="p-5 sm:p-6 space-y-4 overflow-y-auto flex-1">
          {errorMsg && (
            <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-500/35 text-amber-800 dark:text-amber-200 text-xs">
              {errorMsg}
            </div>
          )}

          <label className="block space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
              عنوان المهمة أو الكتلة
            </span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="مثال: جلسة برمجة مركزة للوحدة الجديدة"
              className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
            />
          </label>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <span className="text-xs font-medium text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8]" />
                <span>التوقيت ({computedDuration} دقيقة)</span>
              </span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => shiftBlockTime(-15)}
                  className="min-h-[32px] px-2.5 rounded-lg studio-well text-[11px] font-mono-nums text-slate-700 dark:text-slate-300 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45"
                >
                  -15 د
                </button>
                <button
                  type="button"
                  onClick={() => shiftBlockTime(15)}
                  className="min-h-[32px] px-2.5 rounded-lg studio-well text-[11px] font-mono-nums text-slate-700 dark:text-slate-300 hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45"
                >
                  +15 د
                </button>
              </div>
            </div>

            <div className="grid grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">من الساعة</span>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                />
              </label>
              <label className="block space-y-1">
                <span className="text-[11px] text-slate-500 dark:text-slate-400">إلى الساعة</span>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full min-h-[44px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-sm font-mono-nums focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
                />
              </label>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">نوع الكتلة</span>
              <select
                value={blockType}
                onChange={(e) => setBlockType(e.target.value as BlockType)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              >
                {(Object.keys(BLOCK_TYPE_LABELS) as BlockType[]).map((key) => (
                  <option key={key} value={key}>
                    {BLOCK_TYPE_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">أولوية أيزنهاور</span>
              <select
                value={eisenhower}
                onChange={(e) => setEisenhower(e.target.value as EisenhowerQuad)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              >
                {(Object.keys(EISENHOWER_LABELS) as EisenhowerQuad[]).map((key) => (
                  <option key={key} value={key}>
                    {EISENHOWER_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">المجال</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as TaskCategory)}
                className="w-full min-h-[44px] px-3 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              >
                {(Object.keys(CATEGORY_LABELS) as TaskCategory[]).map((key) => (
                  <option key={key} value={key}>
                    {CATEGORY_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block space-y-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">العبء الذهني للكتلة</span>
              <select
                value={cognitiveLoad}
                onChange={(e) => setCognitiveLoad(e.target.value as CognitiveLoad)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              >
                {(Object.keys(COGNITIVE_LOAD_LABELS) as CognitiveLoad[]).map((key) => (
                  <option key={key} value={key}>
                    {COGNITIVE_LOAD_LABELS[key]}
                  </option>
                ))}
              </select>
            </label>

            <label className="block space-y-1">
              <span className="text-[11px] text-slate-500 dark:text-slate-400">ربط بهدف شهري (يزداد +1 عند الإنجاز)</span>
              <select
                value={linkedGoalId}
                onChange={(e) => setLinkedGoalId(e.target.value)}
                className="w-full min-h-[42px] px-3 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
              >
                <option value="">بدون ربط بهدف شهري</option>
                {monthlyGoals.map((goal) => (
                  <option key={goal.id} value={goal.id}>
                    {goal.title} ({goal.currentValue}/{goal.targetValue} {goal.unit})
                  </option>
                ))}
              </select>
            </label>
          </div>

          <label className="block space-y-1">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              ملاحظة أو سبب الجدولة (اختياري)
            </span>
            <input
              type="text"
              value={reasoning}
              onChange={(e) => setReasoning(e.target.value)}
              placeholder="مثال: موضوعة في ذروة التركيز الصباحية"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-slate-900 dark:text-slate-100 text-xs focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
            />
          </label>

          <div className="flex flex-wrap items-center gap-2 pt-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 min-h-[48px] px-5 py-2.5 rounded-2xl studio-cta font-bold text-sm disabled:opacity-60 transition-all flex items-center justify-center gap-2"
            >
              <Check className="w-4 h-4" />
              <span>{saving ? 'جاري الحفظ...' : 'حفظ الكتلة'}</span>
            </button>

            {block && onDeleteBlock && (
              <button
                type="button"
                disabled={saving}
                onClick={handleDelete}
                className="min-h-[48px] px-4 py-2.5 rounded-2xl studio-well text-slate-700 dark:text-slate-300 hover:text-amber-600 dark:hover:text-[#FBBF24] hover:border-amber-500/45 text-xs font-semibold flex items-center gap-1.5 transition-colors"
              >
                <Trash2 className="w-4 h-4" />
                <span>حذف</span>
              </button>
            )}
          </div>
        </form>
      </motion.div>
    </div>
  );
}
