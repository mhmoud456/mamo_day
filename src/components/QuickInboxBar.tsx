import { useState } from 'react';
import { CalendarPlus, Check, Inbox, Loader2, Plus, Trash2 } from 'lucide-react';
import type { InboxTask, TaskCategory } from '../types';
import { CATEGORY_LABELS, COGNITIVE_LOAD_LABELS } from '../utils/labels';

interface QuickInboxBarProps {
  inboxTasks: InboxTask[];
  hasActivePlan: boolean;
  onAddInboxTask: (
    title: string,
    estimatedMinutes: number,
    category: TaskCategory
  ) => Promise<void>;
  onScheduleInboxTask: (task: InboxTask) => Promise<void>;
  onToggleInboxTask: (taskId: string, isCompleted: boolean) => Promise<void>;
  onDeleteInboxTask: (taskId: string) => Promise<void>;
}

export function QuickInboxBar({
  inboxTasks,
  hasActivePlan,
  onAddInboxTask,
  onScheduleInboxTask,
  onToggleInboxTask,
  onDeleteInboxTask,
}: QuickInboxBarProps) {
  const [title, setTitle] = useState('');
  const [minutes, setMinutes] = useState(30);
  const [category, setCategory] = useState<TaskCategory>('work_study');
  const [saving, setSaving] = useState(false);
  const [schedulingId, setSchedulingId] = useState<string | null>(null);
  const [showCompleted, setShowCompleted] = useState(false);

  const pendingTasks = inboxTasks.filter((t) => !t.isCompleted);
  const completedTasks = inboxTasks.filter((t) => t.isCompleted);

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    const clean = title.trim();
    if (!clean || saving) return;
    setSaving(true);
    try {
      await onAddInboxTask(clean, minutes, category);
      setTitle('');
    } finally {
      setSaving(false);
    }
  }

  async function handleSchedule(task: InboxTask) {
    if (schedulingId) return;
    setSchedulingId(task.id);
    try {
      await onScheduleInboxTask(task);
    } finally {
      setSchedulingId(null);
    }
  }

  return (
    <section className="studio-panel-quiet rounded-2xl p-4 sm:p-5 space-y-3.5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
          <Inbox className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
          <span>صندوق الالتقاط السريع</span>
          {pendingTasks.length > 0 && (
            <span className="font-mono-nums text-xs text-emerald-700 dark:text-[#14F1B8]">
              · {pendingTasks.length} بانتظار الجدولة
            </span>
          )}
        </div>

        {completedTasks.length > 0 && (
          <button
            type="button"
            onClick={() => setShowCompleted((v) => !v)}
            className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100"
          >
            {showCompleted ? 'إخفاء المنجزة' : `عرض المنجزة (${completedTasks.length})`}
          </button>
        )}
      </div>

      <form onSubmit={handleSubmit} className="flex flex-wrap items-center gap-2">
        <input
          type="text"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="التقاط سريع: اكتب فكرة أو مهمة عابرة واضغط Enter..."
          className="flex-1 min-w-[200px] min-h-[42px] px-3.5 py-2 rounded-xl studio-well text-xs sm:text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 dark:placeholder:text-slate-500 focus:outline-none focus:border-emerald-500/60 dark:focus:border-[#14F1B8]/60"
        />

        <select
          value={minutes}
          onChange={(e) => setMinutes(Number(e.target.value))}
          aria-label="المدة التقديرية"
          className="min-h-[42px] px-2.5 rounded-xl studio-well text-xs font-mono-nums text-slate-800 dark:text-slate-100"
        >
          <option value={15}>15 د</option>
          <option value={30}>30 د</option>
          <option value={50}>50 د</option>
          <option value={90}>90 د</option>
        </select>

        <select
          value={category}
          onChange={(e) => setCategory(e.target.value as TaskCategory)}
          aria-label="مجال المهمة"
          className="min-h-[42px] px-2.5 rounded-xl studio-well text-xs text-slate-800 dark:text-slate-100"
        >
          {(Object.keys(CATEGORY_LABELS) as TaskCategory[]).map((cat) => (
            <option key={cat} value={cat}>
              {CATEGORY_LABELS[cat]}
            </option>
          ))}
        </select>

        <button
          type="submit"
          disabled={saving || !title.trim()}
          className="min-h-[42px] px-4 rounded-xl studio-cta font-bold text-xs disabled:opacity-50 flex items-center gap-1.5 whitespace-nowrap"
        >
          {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
          <span>التقاط</span>
        </button>
      </form>

      {pendingTasks.length > 0 && (
        <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06] studio-well rounded-xl px-3">
          {pendingTasks.map((task) => {
            const busy = schedulingId === task.id;
            return (
              <div key={task.id} className="py-2.5 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex items-center gap-2.5 min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onToggleInboxTask(task.id, true)}
                    aria-label="تعليم كمنجزة"
                    className="min-h-[30px] min-w-[30px] rounded-full border border-slate-300 dark:border-white/25 hover:border-emerald-600 dark:hover:border-[#14F1B8] flex items-center justify-center shrink-0 text-transparent hover:text-emerald-600"
                  >
                    <Check className="w-3.5 h-3.5" />
                  </button>
                  <div className="min-w-0">
                    <div className="text-xs sm:text-[13px] font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {task.title}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      <span className="font-mono-nums">{task.estimatedMinutes} د</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{CATEGORY_LABELS[task.category]}</span>
                      <span className="mx-1.5" aria-hidden="true">·</span>
                      <span>{COGNITIVE_LOAD_LABELS[task.cognitiveLoad]}</span>
                    </div>
                  </div>
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleSchedule(task)}
                    className="min-h-[34px] px-3 py-1 rounded-lg bg-emerald-500/12 dark:bg-[#14F1B8]/12 border border-emerald-600/35 dark:border-[#14F1B8]/40 text-emerald-700 dark:text-[#14F1B8] hover:bg-emerald-500/20 disabled:opacity-50 text-[11px] font-bold flex items-center gap-1.5 whitespace-nowrap"
                  >
                    {busy ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <CalendarPlus className="w-3.5 h-3.5" />
                    )}
                    <span>{hasActivePlan ? 'جدولة بأول فراغ' : 'جدولة اليوم'}</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onDeleteInboxTask(task.id)}
                    aria-label="حذف المهمة"
                    className="min-h-[34px] min-w-[34px] rounded-lg studio-panel-quiet text-slate-500 hover:text-amber-600 dark:hover:text-[#FBBF24] flex items-center justify-center"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {showCompleted && completedTasks.length > 0 && (
        <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06] opacity-70 px-1">
          {completedTasks.slice(0, 6).map((task) => (
            <div key={task.id} className="py-2 flex items-center justify-between gap-2 text-xs">
              <button
                type="button"
                onClick={() => onToggleInboxTask(task.id, false)}
                className="flex items-center gap-2 min-w-0 text-right"
              >
                <span className="w-5 h-5 rounded-full bg-emerald-600 dark:bg-[#14F1B8] text-white dark:text-[#041813] flex items-center justify-center shrink-0">
                  <Check className="w-3 h-3" />
                </span>
                <span className="line-through text-slate-500 truncate">{task.title}</span>
              </button>
              <button
                type="button"
                onClick={() => onDeleteInboxTask(task.id)}
                aria-label="حذف نهائي"
                className="text-slate-400 hover:text-amber-600 px-1.5"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
