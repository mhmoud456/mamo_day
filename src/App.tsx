import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signOut } from 'firebase/auth';
import type { User } from 'firebase/auth';
import { AnimatePresence, motion } from 'motion/react';
import {
  BarChart2,
  BookHeart,
  Bot,
  CalendarClock,
  GraduationCap,
  Layers,
  Loader2,
  LogOut,
  MoonStar,
  Plus,
} from 'lucide-react';
import { auth } from './firebase';
import {
  deleteCommitment,
  deleteInboxTask,
  deleteJournalEntry,
  deleteMonthlyGoal,
  ensureUserProfile,
  saveCommitment,
  saveDailyPlan,
  saveEveningReview,
  saveInboxTask,
  saveJournalEntry,
  saveMonthlyGoal,
  setDailyPlanShutdown,
  setMiddayEnergyCheck,
  subscribeCommitments,
  subscribeDailyPlan,
  subscribeEveningReviews,
  subscribeInboxTasks,
  subscribeJournalEntries,
  subscribeMonthlyGoals,
  subscribeRecentPlans,
  subscribeStudentOwnActivityLogs,
  subscribeUserProfile,
  syncMemberExecutionProgress,
  toggleInboxTaskCompleted,
  toggleJournalFavorite,
  updateActivityLogAppliedCount,
  updateMonthlyGoalProgress,
  updatePlanBlocks,
  updateUserProfile,
} from './services/firestoreService';
import {
  downloadDailyPlanICS,
  downloadWorkspaceJsonBackup,
} from './services/exportService';
import {
  buildPreBlockNotification,
  getNowMinutesRelativeToDay,
  parseTimeRelativeToDay,
  playSmartChime,
  sendBrowserNotification,
} from './services/notificationService';
import {
  buildInitialPlanFromCommitments,
  buildMinimumViableDayBlocks,
  computeBalanceSummary,
  createSkeletonPlanForDate,
  findFirstFreeSlot,
  sortBlocksByWake,
} from './services/planUtils';
import type {
  AssistantAction,
  ClassroomActivityLog,
  ClassroomAssignment,
  Commitment,
  DailyPlan,
  EnergyLevel,
  EveningReview,
  InboxTask,
  JournalEntry,
  MonthlyGoal,
  SmartNotification,
  TaskCategory,
  TimeBlock,
  UserProfile,
} from './types';
import { getTodayDateKey } from './utils/labels';
import { AuthGate } from './components/AuthGate';
import { CaptainAssistantSheet } from './components/CaptainAssistantSheet';
import { ClassroomView } from './components/ClassroomView';
import { CommitmentsView } from './components/CommitmentsView';
import { EveningReviewView } from './components/EveningReviewView';
import { InsightsView } from './components/InsightsView';
import { JournalView } from './components/JournalView';
import { MamoLogo } from './components/MamoLogo';
import { OfflineIndicator } from './components/OfflineIndicator';
import { PWAInstallButton } from './components/PWAInstallButton';
import { PlanComposerSheet } from './components/PlanComposerSheet';
import { RescheduleSheet } from './components/RescheduleSheet';
import { SmartAlertBanner } from './components/SmartAlertBanner';
import { ThemeToggleButton } from './components/ThemeToggleButton';
import { TodayView } from './components/TodayView';
import { WorkspaceSyncModal } from './components/WorkspaceSyncModal';

type TabId = 'today' | 'commitments' | 'review' | 'journal' | 'insights' | 'classroom';

export default function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [activeTab, setActiveTab] = useState<TabId>('today');
  const [dateKey, setDateKey] = useState<string>(getTodayDateKey());

  const [commitments, setCommitments] = useState<Commitment[]>([]);
  const [currentPlan, setCurrentPlan] = useState<DailyPlan | null>(null);
  const [recentPlans, setRecentPlans] = useState<DailyPlan[]>([]);
  const [eveningReviews, setEveningReviews] = useState<EveningReview[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntry[]>([]);
  const [monthlyGoals, setMonthlyGoals] = useState<MonthlyGoal[]>([]);
  const [inboxTasks, setInboxTasks] = useState<InboxTask[]>([]);
  const [studentActivityLogs, setStudentActivityLogs] = useState<ClassroomActivityLog[]>([]);
  const [pendingJoinCode] = useState<string>(() => {
    try {
      const params = new URLSearchParams(window.location.search);
      return params.get('join')?.trim().toUpperCase() || '';
    } catch {
      return '';
    }
  });

  const [composerOpen, setComposerOpen] = useState(false);
  const [composerDraftInput, setComposerDraftInput] = useState<string | undefined>(undefined);
  const [rescheduleOpen, setRescheduleOpen] = useState(false);
  const [assistantOpen, setAssistantOpen] = useState(false);
  const [workspaceSyncOpen, setWorkspaceSyncOpen] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [activeAlert, setActiveAlert] = useState<SmartNotification | null>(null);
  const [externalTimerBlockId, setExternalTimerBlockId] = useState<string | null>(null);
  const [asyncError, setAsyncError] = useState<Error | null>(null);

  const firedAlertsRef = useRef<Set<string>>(new Set());
  const isFocusModeRef = useRef<boolean>(false);
  const handledJoinRedirectRef = useRef<boolean>(false);
  const lastSyncedProgressRef = useRef<string>('');
  const lastSyncedLogCountsRef = useRef<Record<string, number>>({});

  useEffect(() => {
    isFocusModeRef.current = isFocusMode;
    if (isFocusMode) {
      setActiveAlert(null);
    }
  }, [isFocusMode]);

  if (asyncError) {
    throw asyncError;
  }

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (u) => {
      setUser(u);
      if (u) {
        try {
          const p = await ensureUserProfile(u);
          setProfile(p);
        } catch (err) {
          setAsyncError(err instanceof Error ? err : new Error(String(err)));
        }
      } else {
        setProfile(null);
        setCommitments([]);
        setCurrentPlan(null);
        setRecentPlans([]);
        setEveningReviews([]);
        setJournalEntries([]);
        setMonthlyGoals([]);
        setInboxTasks([]);
      }
      setAuthReady(true);
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!user || !profile) return;

    const unsubProfile = subscribeUserProfile(
      user.uid,
      (p) => {
        if (p) setProfile(p);
      },
      (err) => setAsyncError(err)
    );

    const unsubCommitments = subscribeCommitments(
      user.uid,
      setCommitments,
      (err) => setAsyncError(err)
    );

    const unsubPlans = subscribeRecentPlans(
      user.uid,
      setRecentPlans,
      (err) => setAsyncError(err)
    );

    const unsubReviews = subscribeEveningReviews(
      user.uid,
      setEveningReviews,
      (err) => setAsyncError(err)
    );

    const unsubJournal = subscribeJournalEntries(
      user.uid,
      setJournalEntries,
      (err) => setAsyncError(err)
    );

    const unsubGoals = subscribeMonthlyGoals(
      user.uid,
      setMonthlyGoals,
      (err) => setAsyncError(err)
    );

    const unsubInbox = subscribeInboxTasks(
      user.uid,
      setInboxTasks,
      (err) => setAsyncError(err)
    );

    return () => {
      unsubProfile();
      unsubCommitments();
      unsubPlans();
      unsubReviews();
      unsubJournal();
      unsubGoals();
      unsubInbox();
    };
  }, [user?.uid, Boolean(profile)]);

  useEffect(() => {
    if (!user || !profile) return;
    const unsubDay = subscribeDailyPlan(
      user.uid,
      dateKey,
      setCurrentPlan,
      (err) => setAsyncError(err)
    );
    return () => unsubDay();
  }, [user?.uid, Boolean(profile), dateKey]);

  useEffect(() => {
    if (!user || !profile || !pendingJoinCode || handledJoinRedirectRef.current) return;
    handledJoinRedirectRef.current = true;
    setActiveTab('classroom');
    try {
      window.history.replaceState({}, '', window.location.pathname);
    } catch {
      // Ignore history errors
    }
  }, [user?.uid, Boolean(profile), pendingJoinCode]);

  useEffect(() => {
    if (!user || !profile?.enrolledClassId) {
      setStudentActivityLogs([]);
      return;
    }
    return subscribeStudentOwnActivityLogs(
      profile.enrolledClassId,
      user.uid,
      setStudentActivityLogs,
      () => {
        // Non-fatal if student was removed or class closed
      }
    );
  }, [user?.uid, profile?.enrolledClassId]);

  useEffect(() => {
    if (!user || !profile?.enrolledClassId) {
      lastSyncedProgressRef.current = '';
      lastSyncedLogCountsRef.current = {};
      return;
    }
    const classId = profile.enrolledClassId;
    const todayKey = getTodayDateKey();
    const targetPlan =
      recentPlans.find((p) => p.dateKey === todayKey) ||
      (currentPlan?.dateKey === dateKey ? currentPlan : null) ||
      recentPlans[0] ||
      currentPlan;

    if (targetPlan) {
      const totalBlocks = targetPlan.blocks.length;
      const completedBlocks = targetPlan.blocks.filter((b) => b.status === 'completed').length;
      const sig = `${classId}:${targetPlan.dateKey}:${completedBlocks}/${totalBlocks}:${profile.displayName}`;
      if (sig !== lastSyncedProgressRef.current) {
        lastSyncedProgressRef.current = sig;
        syncMemberExecutionProgress({
          classId,
          studentId: user.uid,
          studentName: profile.displayName,
          completedBlocks,
          totalBlocks,
          dateKey: targetPlan.dateKey,
        });
      }
    }

    if (studentActivityLogs.length > 0) {
      const allBlocksMap = new Map<string, TimeBlock>();
      for (const p of recentPlans) {
        for (const b of p.blocks) {
          allBlocksMap.set(b.id, b);
        }
      }
      if (currentPlan) {
        for (const b of currentPlan.blocks) {
          allBlocksMap.set(b.id, b);
        }
      }

      for (const log of studentActivityLogs) {
        if (!log.trackedBlockIds || log.trackedBlockIds.length === 0) continue;
        let completedCount = 0;
        for (const bid of log.trackedBlockIds) {
          const blk = allBlocksMap.get(bid);
          if (blk && blk.status === 'completed') {
            completedCount += 1;
          }
        }
        const prevSent = lastSyncedLogCountsRef.current[log.id];
        if (completedCount !== log.appliedCount && completedCount !== prevSent) {
          lastSyncedLogCountsRef.current[log.id] = completedCount;
          updateActivityLogAppliedCount(classId, log.id, completedCount);
        }
      }
    }
  }, [
    user?.uid,
    profile?.enrolledClassId,
    profile?.displayName,
    currentPlan,
    recentPlans,
    dateKey,
    studentActivityLogs,
  ]);

  // Smart pre-block notification scheduler for today's time blocks
  useEffect(() => {
    if (!profile) return;
    const notifyEnabled = profile.notifyEnabled ?? true;
    if (!notifyEnabled) return;

    const todayKey = getTodayDateKey();
    const todaysPlan =
      recentPlans.find((p) => p.dateKey === todayKey) ||
      (dateKey === todayKey ? currentPlan : null);

    if (!todaysPlan || todaysPlan.blocks.length === 0) return;

    const leadMinutes = profile.notifyLeadMinutes ?? 5;
    const focusMinutes = profile.focusMinutes || 50;
    const breakMinutes = profile.breakMinutes || 10;
    const notifySound = profile.notifySound ?? true;

    function checkUpcomingBlocks() {
      if (!todaysPlan || isFocusModeRef.current) return;
      const anchorWake = todaysPlan.wakeTime || '05:00';
      const nowMins = getNowMinutesRelativeToDay(anchorWake);
      for (const block of todaysPlan.blocks) {
        if (block.status !== 'pending') continue;
        const startMins = parseTimeRelativeToDay(block.startTime, anchorWake);
        const minsUntil = startMins - nowMins;
        if (minsUntil >= 0 && minsUntil <= leadMinutes) {
          const dedupeKey = `${todayKey}:${block.id}:lead${leadMinutes}`;
          if (!firedAlertsRef.current.has(dedupeKey)) {
            firedAlertsRef.current.add(dedupeKey);
            const notice = buildPreBlockNotification(
              todaysPlan,
              block,
              minsUntil,
              focusMinutes,
              breakMinutes
            );
            setActiveAlert(notice);
            if (notifySound) {
              playSmartChime('pre_block');
            }
            sendBrowserNotification(notice.title, notice.body, dedupeKey);
            break;
          }
        }
      }
    }

    checkUpcomingBlocks();
    const intervalId = window.setInterval(checkUpcomingBlocks, 15000);
    return () => window.clearInterval(intervalId);
  }, [profile, recentPlans, currentPlan, dateKey]);

  const handleClearExternalTimer = useCallback(() => {
    setExternalTimerBlockId(null);
  }, []);

  const handlePhaseNotify = useCallback((notice: SmartNotification) => {
    if (isFocusModeRef.current) return;
    setActiveAlert(notice);
  }, []);

  function handleTestNotification() {
    if (!profile) return;
    const focusMins = profile.focusMinutes || 50;
    const breakMins = profile.breakMinutes || 10;
    const leadMins = profile.notifyLeadMinutes ?? 5;
    const sampleNotice: SmartNotification = {
      id: `test-${Date.now()}`,
      kind: 'pre_block',
      title: `تبدأ خلال ${leadMins} دقائق: جلسة تركيز عميق تجريبية`,
      body: `جهّز بيئة العمل لدورة ${focusMins}/${breakMins} (${focusMins} د تركيز + ${breakMins} د راحة) وأغلق المشتتات.`,
      cue: 'تنبيه تجريبي',
    };
    setActiveAlert(sampleNotice);
    if (profile.notifySound ?? true) {
      playSmartChime('pre_block');
    }
    sendBrowserNotification(sampleNotice.title, sampleNotice.body, sampleNotice.id);
  }

  if (!authReady) {
    return (
      <div className="min-h-screen text-slate-600 dark:text-slate-300 flex items-center justify-center">
        <div className="flex items-center gap-3 text-sm studio-panel-quiet px-5 py-3.5 rounded-2xl">
          <Loader2 className="w-4 h-4 animate-spin text-emerald-600 dark:text-[#14F1B8]" />
          <span>جارٍ التحقق من الجلسة...</span>
        </div>
      </div>
    );
  }

  if (!user || !profile) {
    return <AuthGate />;
  }

  const currentReview =
    eveningReviews.find((r) => r.dateKey === dateKey) || null;

  const navItems: { id: TabId; label: string; mobileLabel: string; icon: typeof CalendarClock }[] = [
    { id: 'today', label: 'خطة اليوم', mobileLabel: 'اليوم', icon: CalendarClock },
    { id: 'commitments', label: 'الالتزامات والطاقة', mobileLabel: 'الالتزامات', icon: Layers },
    { id: 'review', label: 'المراجعة المسائية', mobileLabel: 'المساء', icon: MoonStar },
    { id: 'journal', label: 'دفتر اليوميات', mobileLabel: 'يومياتي', icon: BookHeart },
    { id: 'insights', label: 'الأنماط والأرشيف', mobileLabel: 'الأنماط', icon: BarChart2 },
  ];

  async function syncLinkedGoalProgressOnBlockChanges(
    oldBlocks: TimeBlock[],
    newBlocks: TimeBlock[]
  ) {
    if (!user || monthlyGoals.length === 0) return;
    const oldStatusById = new Map(oldBlocks.map((b) => [b.id, b.status]));
    const deltas = new Map<string, number>();

    for (const blk of newBlocks) {
      if (!blk.linkedGoalId) continue;
      const wasCompleted = oldStatusById.get(blk.id) === 'completed';
      const isCompleted = blk.status === 'completed';
      if (!wasCompleted && isCompleted) {
        deltas.set(blk.linkedGoalId, (deltas.get(blk.linkedGoalId) || 0) + 1);
      } else if (wasCompleted && !isCompleted) {
        deltas.set(blk.linkedGoalId, (deltas.get(blk.linkedGoalId) || 0) - 1);
      }
    }

    for (const [goalId, delta] of deltas.entries()) {
      if (delta === 0) continue;
      const goal = monthlyGoals.find((g) => g.id === goalId);
      if (!goal) continue;
      const nextVal = Math.max(0, Math.min(goal.targetValue, goal.currentValue + delta));
      if (nextVal !== goal.currentValue) {
        await updateMonthlyGoalProgress(user.uid, goal.id, nextVal);
      }
    }
  }

  async function handleSavePlan(
    planData: Omit<DailyPlan, 'userId' | 'createdAt' | 'updatedAt'>,
    existsAlready: boolean
  ) {
    await saveDailyPlan(user!.uid, planData, existsAlready);
  }

  async function handleUpdateBlocks(blocks: TimeBlock[]) {
    const prevBlocks = currentPlan?.blocks || [];
    await updatePlanBlocks(user!.uid, dateKey, blocks);
    await syncLinkedGoalProgressOnBlockChanges(prevBlocks, blocks);
  }

  async function handleBootstrapFromCommitments() {
    const skeleton = buildInitialPlanFromCommitments(dateKey, profile!, commitments);
    await saveDailyPlan(user!.uid, skeleton, Boolean(currentPlan));
  }

  async function handleMinimumViableDay() {
    if (!currentPlan) return;
    const nextBlocks = buildMinimumViableDayBlocks(currentPlan);
    await handleUpdateBlocks(nextBlocks);
  }

  async function handleShutdownDay(rolloverBlocks: TimeBlock[]) {
    if (!currentPlan) return;
    for (const blk of rolloverBlocks) {
      await saveInboxTask(user!.uid, {
        id: `inbox-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
        title: blk.title,
        category: blk.category,
        cognitiveLoad: blk.cognitiveLoad || 'medium',
        estimatedMinutes: Math.max(5, Math.min(240, blk.durationMinutes || 30)),
        linkedGoalId: blk.linkedGoalId,
        isCompleted: false,
      });
    }
    if (rolloverBlocks.length > 0) {
      const rolloverIds = new Set(rolloverBlocks.map((b) => b.id));
      const updatedBlocks = currentPlan.blocks.map((b) =>
        rolloverIds.has(b.id) ? { ...b, status: 'deferred' as const } : b
      );
      await updatePlanBlocks(user!.uid, dateKey, updatedBlocks);
    }
    await setDailyPlanShutdown(user!.uid, dateKey, true);
  }

  async function handleUpdateMiddayEnergy(energy: EnergyLevel) {
    if (!currentPlan) return;
    await setMiddayEnergyCheck(user!.uid, dateKey, energy);
  }

  async function handleAddInboxTask(
    title: string,
    estimatedMinutes: number,
    category: TaskCategory
  ) {
    await saveInboxTask(user!.uid, {
      id: `inbox-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      title,
      category,
      cognitiveLoad:
        estimatedMinutes >= 60 ? 'heavy' : estimatedMinutes >= 30 ? 'medium' : 'light',
      estimatedMinutes,
      isCompleted: false,
    });
  }

  async function handleScheduleInboxTask(task: InboxTask) {
    const basePlan =
      currentPlan || buildInitialPlanFromCommitments(dateKey, profile!, commitments);
    const slot = findFirstFreeSlot(
      basePlan.blocks,
      basePlan.wakeTime,
      basePlan.sleepTime,
      task.estimatedMinutes
    );
    const newBlock: TimeBlock = {
      id: `blk-inb-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`,
      title: task.title,
      startTime: slot.startTime,
      endTime: slot.endTime,
      durationMinutes: task.estimatedMinutes,
      blockType: task.estimatedMinutes >= 45 ? 'deep_work' : 'routine',
      eisenhower: 'important_not_urgent',
      category: task.category,
      status: 'pending',
      cognitiveLoad: task.cognitiveLoad,
      linkedGoalId: task.linkedGoalId,
      reasoning: 'مجدولة من صندوق الالتقاط السريع',
    };
    const nextBlocks = sortBlocksByWake([...basePlan.blocks, newBlock], basePlan.wakeTime);
    if (currentPlan) {
      await updatePlanBlocks(user!.uid, dateKey, nextBlocks);
    } else {
      await saveDailyPlan(
        user!.uid,
        {
          ...basePlan,
          blocks: nextBlocks,
          balanceSummary: computeBalanceSummary(nextBlocks),
        },
        false
      );
    }
    await toggleInboxTaskCompleted(user!.uid, task.id, true);
  }

  async function handleAddAssignmentToPlan(asg: ClassroomAssignment) {
    const targetKey = dateKey;
    const existingForDay =
      currentPlan?.dateKey === targetKey
        ? currentPlan
        : recentPlans.find((p) => p.dateKey === targetKey) || null;
    const basePlan =
      existingForDay || buildInitialPlanFromCommitments(targetKey, profile!, commitments);
    const slot = findFirstFreeSlot(
      basePlan.blocks,
      basePlan.wakeTime,
      basePlan.sleepTime,
      asg.estimatedMinutes
    );
    const newBlock: TimeBlock = {
      id: `blk-asg-${asg.id.slice(0, 12)}-${Date.now().toString(36)}`,
      title: asg.title,
      startTime: slot.startTime,
      endTime: slot.endTime,
      durationMinutes: asg.estimatedMinutes,
      blockType: 'deep_work',
      eisenhower: 'urgent_important',
      category: asg.category,
      status: 'pending',
      cognitiveLoad: asg.estimatedMinutes >= 60 ? 'heavy' : 'medium',
      reasoning: asg.description || 'واجب صفي من المعلم',
    };
    const nextBlocks = sortBlocksByWake([...basePlan.blocks, newBlock], basePlan.wakeTime);
    await saveDailyPlan(
      user!.uid,
      {
        ...basePlan,
        blocks: nextBlocks,
        balanceSummary: computeBalanceSummary(nextBlocks),
      },
      Boolean(existingForDay)
    );
  }

  async function handleExecuteAssistantActions(actions: AssistantAction[]) {
    const uid = user!.uid;
    const activeProfile = profile!;
    const workingPlans = new Map<
      string,
      { plan: Omit<DailyPlan, 'userId' | 'createdAt' | 'updatedAt'>; existsAlready: boolean }
    >();
    const initialBlocksByKey = new Map<string, TimeBlock[]>();

    for (const p of recentPlans) {
      initialBlocksByKey.set(p.dateKey, p.blocks);
      workingPlans.set(p.dateKey, {
        plan: {
          dateKey: p.dateKey,
          sleepTime: p.sleepTime,
          wakeTime: p.wakeTime,
          peakWindow: p.peakWindow,
          peakStart: p.peakStart,
          peakEnd: p.peakEnd,
          rawInput: p.rawInput,
          overloadWarning: p.overloadWarning,
          top3NonNegotiables: p.top3NonNegotiables,
          fiveMinuteStarter: p.fiveMinuteStarter,
          blocks: p.blocks,
          balanceSummary: p.balanceSummary,
          captainBrief: p.captainBrief,
        },
        existsAlready: true,
      });
    }

    if (currentPlan && !workingPlans.has(currentPlan.dateKey)) {
      initialBlocksByKey.set(currentPlan.dateKey, currentPlan.blocks);
      workingPlans.set(currentPlan.dateKey, {
        plan: {
          dateKey: currentPlan.dateKey,
          sleepTime: currentPlan.sleepTime,
          wakeTime: currentPlan.wakeTime,
          peakWindow: currentPlan.peakWindow,
          peakStart: currentPlan.peakStart,
          peakEnd: currentPlan.peakEnd,
          rawInput: currentPlan.rawInput,
          overloadWarning: currentPlan.overloadWarning,
          top3NonNegotiables: currentPlan.top3NonNegotiables,
          fiveMinuteStarter: currentPlan.fiveMinuteStarter,
          blocks: currentPlan.blocks,
          balanceSummary: currentPlan.balanceSummary,
          captainBrief: currentPlan.captainBrief,
        },
        existsAlready: true,
      });
    }

    const dirtyPlanKeys = new Set<string>();

    for (const action of actions) {
      if (action.type === 'add_time_block') {
        const entry = workingPlans.get(action.dateKey);
        if (entry) {
          const filtered = entry.plan.blocks.filter((b) => b.id !== action.block.id);
          const sorted = sortBlocksByWake([...filtered, action.block], entry.plan.wakeTime);
          entry.plan = {
            ...entry.plan,
            blocks: sorted,
            balanceSummary: computeBalanceSummary(sorted),
          };
        } else {
          workingPlans.set(action.dateKey, {
            plan: createSkeletonPlanForDate(action.dateKey, activeProfile, [action.block]),
            existsAlready: false,
          });
        }
        dirtyPlanKeys.add(action.dateKey);
      } else if (action.type === 'update_time_block_status') {
        const entry = workingPlans.get(action.dateKey);
        if (entry) {
          const nextBlocks = entry.plan.blocks.map((b) =>
            b.id === action.blockId ? { ...b, status: action.status } : b
          );
          entry.plan = {
            ...entry.plan,
            blocks: nextBlocks,
            balanceSummary: computeBalanceSummary(nextBlocks),
          };
          dirtyPlanKeys.add(action.dateKey);
        }
      } else if (action.type === 'delete_time_block') {
        const entry = workingPlans.get(action.dateKey);
        if (entry) {
          const nextBlocks = entry.plan.blocks.filter((b) => b.id !== action.blockId);
          entry.plan = {
            ...entry.plan,
            blocks: nextBlocks,
            balanceSummary: computeBalanceSummary(nextBlocks),
          };
          dirtyPlanKeys.add(action.dateKey);
        }
      } else if (action.type === 'add_commitment') {
        await saveCommitment(uid, action.commitment, true);
      } else if (action.type === 'add_monthly_goal') {
        await saveMonthlyGoal(uid, action.goal, true);
      } else if (action.type === 'update_monthly_goal_progress') {
        await updateMonthlyGoalProgress(uid, action.goalId, action.currentValue);
      }
    }

    for (const dk of dirtyPlanKeys) {
      const entry = workingPlans.get(dk);
      if (entry) {
        await saveDailyPlan(uid, entry.plan, entry.existsAlready);
        await syncLinkedGoalProgressOnBlockChanges(
          initialBlocksByKey.get(dk) || [],
          entry.plan.blocks
        );
      }
    }
  }

  function handleNavigateToAssistantAction(action: AssistantAction) {
    if (
      action.type === 'add_time_block' ||
      action.type === 'update_time_block_status' ||
      action.type === 'delete_time_block'
    ) {
      setDateKey(action.dateKey);
      setActiveTab('today');
    } else if (action.type === 'add_commitment') {
      setActiveTab('commitments');
    } else {
      setActiveTab('insights');
    }
    setAssistantOpen(false);
  }

  return (
    <div className="min-h-screen text-slate-900 dark:text-[#F3F7FF]">
      <header className="sticky top-0 z-30 h-[60px] studio-glass-header border-b">
        <div className="max-w-6xl mx-auto h-full px-4 sm:px-6 flex items-center justify-between gap-4 sm:gap-6">
          <button
            type="button"
            onClick={() => setActiveTab('today')}
            aria-label="Mamo Daily - العودة إلى خطة اليوم"
            className="whitespace-nowrap shrink-0 rounded-xl py-1 focus-visible:outline-none"
          >
            <MamoLogo size={34} />
          </button>

          <nav className="hidden md:flex items-center gap-7 h-full text-sm font-medium">
            {navItems.map((item) => {
              const active = activeTab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveTab(item.id)}
                  className={`relative h-full flex items-center whitespace-nowrap shrink-0 transition-colors ${
                    active
                      ? 'text-slate-950 dark:text-[#F3F7FF] font-semibold'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  <span>{item.label}</span>
                  {active && (
                    <motion.span
                      layoutId="desktop-nav-active"
                      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                      className="absolute bottom-0 inset-x-0 h-[2.5px] rounded-full bg-gradient-to-r from-emerald-500 to-teal-500 dark:from-[#14F1B8] dark:to-[#38BDF8]"
                    />
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('classroom')}
              aria-label="الصف الدراسي والمتابعة"
              className={`relative min-h-[40px] px-2.5 sm:px-3 py-2 rounded-xl studio-well text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0 ${
                activeTab === 'classroom'
                  ? 'border-emerald-500/50 dark:border-[#14F1B8]/50 text-emerald-700 dark:text-[#14F1B8]'
                  : 'text-slate-700 dark:text-slate-200 hover:border-emerald-500/40'
              }`}
            >
              <GraduationCap className="w-4 h-4 shrink-0 text-sky-600 dark:text-[#38BDF8]" />
              <span className="hidden lg:inline">الصف الدراسي</span>
              {profile.enrolledClassId && (
                <span
                  aria-label="مشارك في صف دراسي"
                  className="w-2 h-2 rounded-full bg-emerald-500 dark:bg-[#14F1B8]"
                />
              )}
            </button>
            <ThemeToggleButton />
            <PWAInstallButton />
            <button
              type="button"
              onClick={() => setAssistantOpen(true)}
              aria-label="كابتن Mamo الذكي"
              className="min-h-[40px] px-3 sm:px-3.5 py-2 rounded-xl studio-well text-emerald-700 dark:text-[#14F1B8] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45 text-xs font-bold transition-colors flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Bot className="w-4 h-4 shrink-0" />
              <span className="hidden sm:inline">كابتن AI</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setComposerDraftInput(undefined);
                setActiveTab('today');
                setComposerOpen(true);
              }}
              className="min-h-[40px] px-4 py-2 rounded-xl studio-cta font-bold text-xs active:scale-[0.98] transition-all flex items-center gap-1.5 whitespace-nowrap shrink-0"
            >
              <Plus className="w-4 h-4" />
              <span>تخطيط اليوم</span>
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-6 pb-28 md:pb-14 space-y-5">
        {!isFocusMode && <OfflineIndicator />}
        {!isFocusMode && (
          <SmartAlertBanner
            alert={activeAlert}
            onStartFocus={(blockId) => {
              setDateKey(getTodayDateKey());
              setActiveTab('today');
              setExternalTimerBlockId(blockId);
              setActiveAlert(null);
            }}
            onDismiss={() => setActiveAlert(null)}
          />
        )}

        <AnimatePresence mode="wait" initial={false}>
          <motion.div
            key={activeTab}
            initial={{ opacity: 0, y: 6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -4 }}
            transition={{ duration: 0.16, ease: [0.16, 1, 0.3, 1] }}
          >
            {activeTab === 'today' && (
              <TodayView
                dateKey={dateKey}
                onChangeDateKey={setDateKey}
                profile={profile}
                plan={currentPlan}
                recentPlans={recentPlans}
                eveningReviews={eveningReviews}
                monthlyGoals={monthlyGoals}
                inboxTasks={inboxTasks}
                hasAnySavedPlan={recentPlans.length > 0}
                commitments={commitments}
                externalTimerBlockId={externalTimerBlockId}
                onClearExternalTimerBlock={handleClearExternalTimer}
                isFocusMode={isFocusMode}
                onSetFocusMode={setIsFocusMode}
                onPhaseNotify={handlePhaseNotify}
                onOpenNotifySettings={() => setActiveTab('commitments')}
                onOpenCommitments={() => setActiveTab('commitments')}
                onOpenComposer={() => {
                  setComposerDraftInput(undefined);
                  setComposerOpen(true);
                }}
                onOpenAssistant={() => setAssistantOpen(true)}
                onOpenWorkspaceSync={() => setWorkspaceSyncOpen(true)}
                onOpenReschedule={() => setRescheduleOpen(true)}
                onUpdateBlocks={handleUpdateBlocks}
                onBootstrapFromCommitments={handleBootstrapFromCommitments}
                onMinimumViableDay={handleMinimumViableDay}
                onShutdownDay={handleShutdownDay}
                onUpdateMiddayEnergy={handleUpdateMiddayEnergy}
                onExportICS={currentPlan ? () => downloadDailyPlanICS(currentPlan) : undefined}
                onAddInboxTask={handleAddInboxTask}
                onScheduleInboxTask={handleScheduleInboxTask}
                onToggleInboxTask={(id, done) => toggleInboxTaskCompleted(user.uid, id, done)}
                onDeleteInboxTask={(id) => deleteInboxTask(user.uid, id)}
              />
            )}

            {activeTab === 'commitments' && (
              <div className="space-y-6">
                <CommitmentsView
                  profile={profile}
                  commitments={commitments}
                  currentPlan={currentPlan}
                  onSaveCommitment={(cm, isNew) => saveCommitment(user.uid, cm, isNew)}
                  onDeleteCommitment={(id) => deleteCommitment(user.uid, id)}
                  onUpdateProfile={(updates) => updateUserProfile(user.uid, updates)}
                  onTestNotification={handleTestNotification}
                  onExportICS={currentPlan ? () => downloadDailyPlanICS(currentPlan) : undefined}
                  onExportBackup={() =>
                    downloadWorkspaceJsonBackup({
                      profile,
                      commitments,
                      plans: recentPlans,
                      reviews: eveningReviews,
                      journalEntries,
                      monthlyGoals,
                      inboxTasks,
                    })
                  }
                />

                <div className="studio-panel-quiet rounded-2xl p-4 sm:px-5 flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs text-slate-600 dark:text-slate-400">
                    مسجل الدخول باسم{' '}
                    <span className="text-slate-900 dark:text-slate-100 font-semibold">
                      {profile.displayName}
                    </span>
                    <span className="mx-1.5 text-slate-400 dark:text-slate-600" aria-hidden="true">·</span>
                    <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                      {profile.email}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setActiveTab('classroom')}
                      className="min-h-[44px] px-4 py-2 rounded-xl studio-well text-sky-700 dark:text-[#38BDF8] hover:border-sky-500/40 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <GraduationCap className="w-4 h-4" />
                      <span>الصف الدراسي</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => signOut(auth)}
                      className="min-h-[44px] px-4 py-2 rounded-xl studio-well text-slate-700 dark:text-slate-300 hover:text-amber-600 dark:hover:text-amber-300 hover:border-amber-500/40 text-xs font-semibold flex items-center gap-2 transition-colors whitespace-nowrap"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>تسجيل الخروج</span>
                    </button>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'review' && (
              <EveningReviewView
                dateKey={dateKey}
                onChangeDateKey={setDateKey}
                profile={profile}
                plan={currentPlan}
                existingReview={currentReview}
                recentReviews={eveningReviews}
                onSaveReview={(rev, exists) => saveEveningReview(user.uid, rev, exists)}
                onCarryOverToTomorrow={(tomorrowKey, seedText) => {
                  setDateKey(tomorrowKey);
                  setComposerDraftInput(seedText);
                  setActiveTab('today');
                  setComposerOpen(true);
                }}
              />
            )}

            {activeTab === 'journal' && (
              <JournalView
                dateKey={dateKey}
                onChangeDateKey={setDateKey}
                entries={journalEntries}
                plans={recentPlans}
                onSaveEntry={(entry, exists) => saveJournalEntry(user.uid, entry, exists)}
                onToggleFavorite={(dk, fav) => toggleJournalFavorite(user.uid, dk, fav)}
                onDeleteEntry={(dk) => deleteJournalEntry(user.uid, dk)}
              />
            )}

            {activeTab === 'insights' && (
              <InsightsView
                reviews={eveningReviews}
                plans={recentPlans}
                monthlyGoals={monthlyGoals}
                onSaveMonthlyGoal={(goal, isNew) => saveMonthlyGoal(user.uid, goal, isNew)}
                onUpdateMonthlyGoalProgress={(goalId, val) =>
                  updateMonthlyGoalProgress(user.uid, goalId, val)
                }
                onDeleteMonthlyGoal={(goalId) => deleteMonthlyGoal(user.uid, goalId)}
                onSelectDateAndGoToday={(dk) => {
                  setDateKey(dk);
                  setActiveTab('today');
                }}
              />
            )}

            {activeTab === 'classroom' && (
              <ClassroomView
                uid={user.uid}
                profile={profile}
                currentPlan={currentPlan}
                dateKey={dateKey}
                initialJoinCode={pendingJoinCode}
                onAddAssignmentToPlan={handleAddAssignmentToPlan}
              />
            )}
          </motion.div>
        </AnimatePresence>
      </main>

      <nav
        aria-label="التنقل الرئيسي"
        className="md:hidden fixed bottom-0 left-0 right-0 z-40 studio-glass-header border-t pb-safe"
      >
        <div className="grid grid-cols-5 h-16 items-center px-1">
          {navItems.map((item) => {
            const Icon = item.icon;
            const active = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`relative h-full flex flex-col items-center justify-center gap-1 transition-colors ${
                  active
                    ? 'text-emerald-700 dark:text-[#14F1B8]'
                    : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {active && (
                  <motion.span
                    layoutId="mobile-nav-active"
                    transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
                    aria-hidden="true"
                    className="absolute top-0 w-8 h-[2.5px] rounded-full bg-emerald-600 dark:bg-[#14F1B8]"
                  />
                )}
                <Icon className="w-[19px] h-[19px]" />
                <span className="text-[11px] font-medium tracking-tight whitespace-nowrap">
                  {item.mobileLabel}
                </span>
              </button>
            );
          })}
        </div>
      </nav>

      <PlanComposerSheet
        isOpen={composerOpen}
        dateKey={dateKey}
        profile={profile}
        existingPlan={currentPlan}
        commitments={commitments}
        recentReviews={eveningReviews}
        monthlyGoals={monthlyGoals}
        inboxTasks={inboxTasks}
        initialDraftInput={composerDraftInput}
        onClose={() => {
          setComposerOpen(false);
          setComposerDraftInput(undefined);
        }}
        onSavePlan={handleSavePlan}
      />

      {currentPlan && (
        <RescheduleSheet
          isOpen={rescheduleOpen}
          plan={currentPlan}
          profile={profile}
          onClose={() => setRescheduleOpen(false)}
          onSavePlan={handleSavePlan}
        />
      )}

      <CaptainAssistantSheet
        isOpen={assistantOpen}
        onClose={() => setAssistantOpen(false)}
        uid={user.uid}
        dateKey={dateKey}
        profile={profile}
        currentPlan={currentPlan}
        plans={recentPlans}
        commitments={commitments}
        monthlyGoals={monthlyGoals}
        onExecuteActions={handleExecuteAssistantActions}
        onNavigateToAction={handleNavigateToAssistantAction}
        onOpenWorkspaceSync={() => setWorkspaceSyncOpen(true)}
      />

      <WorkspaceSyncModal
        isOpen={workspaceSyncOpen}
        onClose={() => setWorkspaceSyncOpen(false)}
        dateKey={dateKey}
        profile={profile}
        currentPlan={currentPlan}
        onImportBlocks={async (dk, blocks) => {
          await handleExecuteAssistantActions(
            blocks.map((block) => ({
              type: 'add_time_block',
              dateKey: dk,
              block,
            }))
          );
        }}
      />
    </div>
  );
}
