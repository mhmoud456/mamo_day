import { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  Loader2,
  RefreshCw,
  Send,
  X,
} from 'lucide-react';
import {
  getWorkspaceAccessToken,
  getWorkspaceTokenRemainingMinutes,
  isWorkspaceTokenExpiringSoon,
  signInWithGoogleWorkspace,
  subscribeWorkspaceToken,
} from '../firebase';
import {
  createCalendarEvent,
  createGoogleTask,
  fetchCalendarEventsForDate,
  fetchGoogleTasks,
  toggleGoogleTaskStatus,
  WorkspaceAuthExpiredError,
} from '../services/googleWorkspaceService';
import { findFirstFreeSlot } from '../services/planUtils';
import type {
  DailyPlan,
  TimeBlock,
  UserProfile,
  WorkspaceCalendarEvent,
  WorkspaceTaskItem,
} from '../types';
import { formatArabicDateLabel } from '../utils/labels';

interface WorkspaceSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  dateKey: string;
  profile: UserProfile;
  currentPlan: DailyPlan | null;
  onImportBlocks: (dateKey: string, blocks: TimeBlock[]) => Promise<void>;
}

type PendingGoogleAction =
  | {
      kind: 'complete_task';
      task: WorkspaceTaskItem;
      summaryText: string;
    }
  | {
      kind: 'export_calendar';
      block: TimeBlock;
      summaryText: string;
    }
  | {
      kind: 'export_task';
      block: TimeBlock;
      summaryText: string;
    };

export function WorkspaceSyncModal({
  isOpen,
  onClose,
  dateKey,
  profile,
  currentPlan,
  onImportBlocks,
}: WorkspaceSyncModalProps) {
  const [accessToken, setAccessToken] = useState<string | null>(() =>
    getWorkspaceAccessToken()
  );
  const [connecting, setConnecting] = useState(false);
  const [loadingData, setLoadingData] = useState(false);
  const [activeSubTab, setActiveSubTab] = useState<'import' | 'export'>('import');
  const [events, setEvents] = useState<WorkspaceCalendarEvent[]>([]);
  const [tasks, setTasks] = useState<WorkspaceTaskItem[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<string | null>(null);
  const [importingId, setImportingId] = useState<string | null>(null);
  const [pendingAction, setPendingAction] = useState<PendingGoogleAction | null>(null);
  const [confirmBusy, setConfirmBusy] = useState(false);
  const [tokenRemainingMins, setTokenRemainingMins] = useState<number | null>(() =>
    getWorkspaceTokenRemainingMinutes()
  );

  useEffect(() => {
    return subscribeWorkspaceToken((tok) => {
      setAccessToken(tok);
      setTokenRemainingMins(getWorkspaceTokenRemainingMinutes());
    });
  }, []);

  useEffect(() => {
    if (!isOpen || !accessToken) return;
    setTokenRemainingMins(getWorkspaceTokenRemainingMinutes());
    const id = window.setInterval(() => {
      setTokenRemainingMins(getWorkspaceTokenRemainingMinutes());
    }, 30000);
    return () => window.clearInterval(id);
  }, [isOpen, accessToken]);

  const loadWorkspaceData = useCallback(
    async (token: string) => {
      setLoadingData(true);
      setError(null);
      try {
        const [evList, taskList] = await Promise.all([
          fetchCalendarEventsForDate(token, dateKey),
          fetchGoogleTasks(token, false),
        ]);
        setEvents(evList);
        setTasks(taskList);
      } catch (err) {
        if (err instanceof WorkspaceAuthExpiredError) {
          setAccessToken(null);
        }
        setError(
          err instanceof Error
            ? err.message
            : 'تعذّر تحميل بيانات تقويم ومهام Google.'
        );
      } finally {
        setLoadingData(false);
      }
    },
    [dateKey]
  );

  useEffect(() => {
    if (isOpen && accessToken) {
      loadWorkspaceData(accessToken);
    }
  }, [isOpen, accessToken, loadWorkspaceData]);

  useEffect(() => {
    if (!isOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !confirmBusy && !connecting) {
        if (pendingAction) {
          setPendingAction(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isOpen, confirmBusy, connecting, pendingAction, onClose]);

  if (!isOpen) return null;

  async function handleConnectGoogle() {
    setConnecting(true);
    setError(null);
    setFeedback(null);
    try {
      const res = await signInWithGoogleWorkspace();
      if (!res.accessToken) {
        throw new Error('لم يتم استلام إذن الوصول من Google، حاول مرة أخرى.');
      }
      setAccessToken(res.accessToken);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : 'تعذّر ربط حساب Google.'
      );
    } finally {
      setConnecting(false);
    }
  }

  async function handleImportEvent(ev: WorkspaceCalendarEvent) {
    setImportingId(`ev-${ev.id}`);
    setError(null);
    setFeedback(null);
    try {
      const block: TimeBlock = {
        id: `gcal-${ev.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
        title: ev.summary,
        startTime: ev.startTime,
        endTime: ev.endTime,
        durationMinutes: ev.durationMinutes,
        blockType: 'fixed',
        eisenhower: 'urgent_important',
        category: 'work_study',
        status: 'pending',
        reasoning: 'مستورد من تقويم Google Calendar',
      };
      await onImportBlocks(dateKey, [block]);
      setFeedback(`تم استيراد الموعد "${ev.summary}" إلى جدول ${formatArabicDateLabel(dateKey)}.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر استيراد الموعد.');
    } finally {
      setImportingId(null);
    }
  }

  async function handleImportTask(task: WorkspaceTaskItem) {
    setImportingId(`task-${task.id}`);
    setError(null);
    setFeedback(null);
    try {
      const dur = profile.focusMinutes || 50;
      const slot = findFirstFreeSlot(
        currentPlan?.blocks || [],
        currentPlan?.wakeTime || profile.defaultWakeTime || '06:30',
        currentPlan?.sleepTime || profile.defaultSleepTime || '23:00',
        dur
      );
      const block: TimeBlock = {
        id: `gtask-${task.id.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`,
        title: task.title,
        startTime: slot.startTime,
        endTime: slot.endTime,
        durationMinutes: profile.focusMinutes || 50,
        blockType: 'deep_work',
        eisenhower: 'important_not_urgent',
        category: 'work_study',
        status: 'pending',
        reasoning: `مستوردة من Google Tasks (${task.listTitle})`,
      };
      await onImportBlocks(dateKey, [block]);
      setFeedback(
        `تمت جدولة "${task.title}" في ${slot.startTime}–${slot.endTime} ليوم ${formatArabicDateLabel(dateKey)}.`
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : 'تعذّر استيراد المهمة.');
    } finally {
      setImportingId(null);
    }
  }

  async function handleConfirmPendingAction() {
    if (!pendingAction || !accessToken) return;
    setConfirmBusy(true);
    setError(null);
    setFeedback(null);
    try {
      if (pendingAction.kind === 'complete_task') {
        await toggleGoogleTaskStatus(
          accessToken,
          pendingAction.task.taskListId,
          pendingAction.task.id,
          true
        );
        setTasks((prev) => prev.filter((t) => t.id !== pendingAction.task.id));
        setFeedback(`تم تعليم "${pendingAction.task.title}" كمنجزة في Google Tasks.`);
      } else if (pendingAction.kind === 'export_calendar') {
        await createCalendarEvent(accessToken, {
          dateKey,
          title: pendingAction.block.title,
          startTime: pendingAction.block.startTime,
          endTime: pendingAction.block.endTime,
          description: pendingAction.block.reasoning,
        });
        setFeedback(`تم حفظ "${pendingAction.block.title}" في Google Calendar.`);
        await loadWorkspaceData(accessToken);
      } else if (pendingAction.kind === 'export_task') {
        await createGoogleTask(accessToken, {
          title: pendingAction.block.title,
          notes: `مجدولة في Mamo Daily (${pendingAction.block.startTime}–${pendingAction.block.endTime})`,
          dueDateKey: dateKey,
        });
        setFeedback(`تم حفظ "${pendingAction.block.title}" في Google Tasks.`);
        await loadWorkspaceData(accessToken);
      }
      setPendingAction(null);
    } catch (err) {
      if (err instanceof WorkspaceAuthExpiredError) {
        setAccessToken(null);
      }
      setError(err instanceof Error ? err.message : 'تعذّر تنفيذ العملية في Google.');
    } finally {
      setConfirmBusy(false);
    }
  }

  const existingTitles = new Set(
    (currentPlan?.blocks || []).map((b) => b.title.trim().toLowerCase())
  );

  const exportableBlocks = (currentPlan?.blocks || []).filter(
    (b) => b.blockType !== 'break' && b.blockType !== 'buffer'
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-950/55 dark:bg-black/75 backdrop-blur-sm p-0 sm:p-4"
      onClick={(e) => {
        if (e.target === e.currentTarget && !confirmBusy && !connecting) {
          onClose();
        }
      }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="workspace-sync-title"
        className="w-full sm:max-w-2xl max-h-[88vh] studio-panel rounded-t-3xl sm:rounded-3xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-5 py-4 border-b border-slate-200/80 dark:border-white/[0.08] flex items-center justify-between gap-3 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-sky-500/12 dark:bg-[#38BDF8]/14 border border-sky-500/30 dark:border-[#38BDF8]/35 flex items-center justify-center shrink-0">
              <Calendar className="w-5 h-5 text-sky-700 dark:text-[#38BDF8]" />
            </div>
            <div className="min-w-0">
              <h2
                id="workspace-sync-title"
                className="text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate"
              >
                مزامنة Google Calendar & Tasks
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate">
                اسحب مهامك ومواعيدك من حساب Google (بما فيها مهام Gemini) إلى يوم {formatArabicDateLabel(dateKey)}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {accessToken && tokenRemainingMins !== null && (
              <span className="hidden sm:inline font-mono-nums text-[11px] text-slate-500 dark:text-slate-400 px-2">
                الجلسة: {tokenRemainingMins} د
              </span>
            )}
            {accessToken && isWorkspaceTokenExpiringSoon() && (
              <button
                type="button"
                disabled={connecting}
                onClick={handleConnectGoogle}
                className="min-h-[36px] px-2.5 py-1 rounded-xl bg-amber-500/15 border border-amber-500/35 text-amber-700 dark:text-[#FBBF24] text-[11px] font-bold"
              >
                تجديد الإذن
              </button>
            )}
            {accessToken && (
              <button
                type="button"
                disabled={loadingData}
                onClick={() => loadWorkspaceData(accessToken)}
                aria-label="تحديث البيانات من Google"
                title="تحديث البيانات من Google"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl studio-well text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors"
              >
                <RefreshCw className={`w-4 h-4 ${loadingData ? 'animate-spin' : ''}`} />
              </button>
            )}
            <button
              type="button"
              disabled={confirmBusy || connecting}
              onClick={onClose}
              aria-label="إغلاق نافذة المزامنة"
              className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl studio-well text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white disabled:opacity-50 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {error && (
            <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 flex items-start gap-2.5 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {feedback && (
            <div className="rounded-2xl bg-emerald-500/10 dark:bg-[#14F1B8]/10 border border-emerald-500/35 dark:border-[#14F1B8]/35 px-4 py-3 flex items-center gap-2.5 text-xs text-emerald-700 dark:text-[#14F1B8]">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>{feedback}</span>
            </div>
          )}

          {/* Explicit Confirmation Overlay / Card for Mutating Google Data */}
          {pendingAction && (
            <div className="rounded-2xl bg-amber-500/10 border border-amber-500/40 p-4 space-y-3">
              <div className="text-sm font-bold text-slate-900 dark:text-white">
                تأكيد التعديل على حساب Google الخاص بك
              </div>
              <p className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed">
                {pendingAction.summaryText}
              </p>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={confirmBusy}
                  onClick={handleConfirmPendingAction}
                  className="min-h-[40px] px-4 py-2 rounded-xl studio-cta font-bold text-xs disabled:opacity-60 flex items-center gap-1.5"
                >
                  {confirmBusy ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Check className="w-3.5 h-3.5" />
                  )}
                  <span>تأكيد التنفيذ</span>
                </button>
                <button
                  type="button"
                  disabled={confirmBusy}
                  onClick={() => setPendingAction(null)}
                  className="min-h-[40px] px-4 py-2 rounded-xl studio-well text-slate-700 dark:text-slate-200 text-xs font-semibold"
                >
                  إلغاء
                </button>
              </div>
            </div>
          )}

          {!accessToken ? (
            <div className="studio-well rounded-2xl p-5 sm:p-6 space-y-4">
              <div className="space-y-1.5">
                <h3 className="text-base font-bold text-slate-900 dark:text-white">
                  ربط تقويم ومهام Google بجلسة آمنة
                </h3>
                <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  عندما تسجّل موعداً أو مهمة عبر تطبيق Gemini على جوالك، يتم حفظها في تقويم Google أو Google Tasks. اضغط الزر أدناه لمنح الإذن بعرضها واستيرادها إلى جدولك في Mamo Daily.
                </p>
              </div>

              <button
                type="button"
                onClick={handleConnectGoogle}
                disabled={connecting}
                className="min-h-[48px] px-5 py-2.5 rounded-xl bg-white text-slate-900 border border-slate-300 hover:bg-slate-50 shadow-xs font-bold text-xs sm:text-sm active:scale-[0.99] transition-all disabled:opacity-60 inline-flex items-center gap-3"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
                  <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
                  <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
                  <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
                </svg>
                <span>
                  {connecting
                    ? 'جارٍ الربط مع Google...'
                    : 'Sign in with Google · ربط التقويم والمهام'}
                </span>
              </button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="flex items-center gap-1 p-1 studio-well rounded-xl w-fit">
                <button
                  type="button"
                  onClick={() => setActiveSubTab('import')}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeSubTab === 'import'
                      ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8]'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  استيراد من Google ({events.length + tasks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActiveSubTab('export')}
                  className={`min-h-[36px] px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    activeSubTab === 'export'
                      ? 'bg-white shadow-xs text-emerald-700 dark:bg-white/[0.11] dark:text-[#14F1B8]'
                      : 'text-slate-600 dark:text-slate-400'
                  }`}
                >
                  إرسال إلى Google ({exportableBlocks.length})
                </button>
              </div>

              {loadingData ? (
                <div className="py-10 flex items-center justify-center gap-2.5 text-xs text-slate-500 dark:text-slate-400">
                  <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#14F1B8]" />
                  <span>جارٍ قراءة مواعيد Google Calendar ومهام Google Tasks...</span>
                </div>
              ) : activeSubTab === 'import' ? (
                <div className="space-y-5">
                  {/* Calendar Events */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                      <span className="flex items-center gap-1.5">
                        <Calendar className="w-4 h-4 text-sky-600 dark:text-[#38BDF8]" />
                        <span>مواعيد Google Calendar ليوم {formatArabicDateLabel(dateKey)}</span>
                      </span>
                      <span className="font-mono-nums text-slate-500">{events.length}</span>
                    </div>

                    {events.length === 0 ? (
                      <div className="studio-well rounded-2xl p-4 text-xs text-slate-500 dark:text-slate-400">
                        لا توجد مواعيد مسجلة في تقويم Google لهذا اليوم.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {events.map((ev) => {
                          const alreadyAdded = existingTitles.has(ev.summary.trim().toLowerCase());
                          const busy = importingId === `ev-${ev.id}`;
                          return (
                            <div
                              key={ev.id}
                              className="studio-well rounded-2xl px-4 py-3 flex items-center justify-between gap-3"
                            >
                              <div className="min-w-0">
                                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {ev.summary}
                                </div>
                                <div className="text-xs font-mono-nums text-slate-500 dark:text-slate-400 mt-0.5">
                                  {ev.isAllDay ? 'طوال اليوم' : `${ev.startTime} – ${ev.endTime}`} · {ev.durationMinutes} د
                                </div>
                              </div>

                              <button
                                type="button"
                                disabled={busy || alreadyAdded}
                                onClick={() => handleImportEvent(ev)}
                                className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-sky-500/12 border border-sky-500/35 text-sky-700 dark:text-[#38BDF8] disabled:opacity-50 text-xs font-bold flex items-center gap-1.5 shrink-0"
                              >
                                {busy ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : alreadyAdded ? (
                                  <Check className="w-3.5 h-3.5" />
                                ) : (
                                  <CalendarPlus className="w-3.5 h-3.5" />
                                )}
                                <span>{alreadyAdded ? 'مضاف للخطة' : 'استيراد للجدول'}</span>
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>

                  {/* Google Tasks */}
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between text-xs font-bold text-slate-700 dark:text-slate-200">
                      <span className="flex items-center gap-1.5">
                        <CheckSquare className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
                        <span>مهام Google Tasks غير المنجزة (بما فيها مهام Gemini)</span>
                      </span>
                      <span className="font-mono-nums text-slate-500">{tasks.length}</span>
                    </div>

                    {tasks.length === 0 ? (
                      <div className="studio-well rounded-2xl p-4 text-xs text-slate-500 dark:text-slate-400">
                        لا توجد مهام غير منجزة في Google Tasks حالياً.
                      </div>
                    ) : (
                      <div className="space-y-2">
                        {tasks.map((task) => {
                          const alreadyAdded = existingTitles.has(task.title.trim().toLowerCase());
                          const busy = importingId === `task-${task.id}`;
                          return (
                            <div
                              key={task.id}
                              className="studio-well rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                            >
                              <div className="min-w-0 flex-1">
                                <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                                  {task.title}
                                </div>
                                <div className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 flex items-center gap-2">
                                  <span>{task.listTitle}</span>
                                  {task.dueDateKey && (
                                    <span className="font-mono-nums">· موعدها: {task.dueDateKey}</span>
                                  )}
                                </div>
                              </div>

                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  disabled={busy || alreadyAdded}
                                  onClick={() => handleImportTask(task)}
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-[#14F1B8] disabled:opacity-50 text-xs font-bold flex items-center gap-1.5"
                                >
                                  {busy ? (
                                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                  ) : alreadyAdded ? (
                                    <Check className="w-3.5 h-3.5" />
                                  ) : (
                                    <CalendarPlus className="w-3.5 h-3.5" />
                                  )}
                                  <span>{alreadyAdded ? 'مضافة' : 'جدولة اليوم'}</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPendingAction({
                                      kind: 'complete_task',
                                      task,
                                      summaryText: `سيتم تعليم المهمة "${task.title}" كمُنجزة داخل قائمة "${task.listTitle}" في Google Tasks.`,
                                    })
                                  }
                                  className="min-h-[38px] px-3 py-1.5 rounded-xl studio-panel-quiet text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-[#14F1B8] text-xs font-semibold"
                                >
                                  إنهاء في Google
                                </button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {exportableBlocks.length === 0 ? (
                    <div className="studio-well rounded-2xl p-4 text-xs text-slate-500 dark:text-slate-400">
                      لا توجد مهام في جدول {formatArabicDateLabel(dateKey)} لإرسالها إلى Google بعد.
                    </div>
                  ) : (
                    exportableBlocks.map((block) => (
                      <div
                        key={block.id}
                        className="studio-well rounded-2xl px-4 py-3 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                            {block.title}
                          </div>
                          <div className="text-xs font-mono-nums text-slate-500 dark:text-slate-400 mt-0.5">
                            {block.startTime} – {block.endTime} · {block.durationMinutes} د
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAction({
                                kind: 'export_calendar',
                                block,
                                summaryText: `سيتم إنشاء موعد في Google Calendar بعنوان "${block.title}" بتاريخ ${dateKey} من ${block.startTime} إلى ${block.endTime}.`,
                              })
                            }
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-sky-500/12 border border-sky-500/35 text-sky-700 dark:text-[#38BDF8] text-xs font-bold flex items-center gap-1.5"
                          >
                            <Send className="w-3.5 h-3.5" />
                            <span>إلى التقويم</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setPendingAction({
                                kind: 'export_task',
                                block,
                                summaryText: `سيتم إنشاء مهمة جديدة في Google Tasks بعنوان "${block.title}" بتاريخ استحقاق ${dateKey}.`,
                              })
                            }
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-[#14F1B8] text-xs font-bold flex items-center gap-1.5"
                          >
                            <CheckSquare className="w-3.5 h-3.5" />
                            <span>إلى المهام</span>
                          </button>
                        </div>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
