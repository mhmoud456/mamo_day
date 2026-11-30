import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
} from 'firebase/firestore';
import { auth, db } from '../firebase';
import { computeBalanceSummary } from './planUtils';
import type {
  AssistantChatMessage,
  Classroom,
  ClassroomActivityLog,
  ClassroomAssignment,
  ClassroomMember,
  Commitment,
  DailyPlan,
  EnergyLevel,
  EveningReview,
  InboxTask,
  JournalEntry,
  MonthlyGoal,
  TimeBlock,
  UserProfile,
} from '../types';

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

function clampStr(val: string | undefined, max: number, fallback = ''): string {
  return (val ?? fallback).trim().slice(0, max);
}

function clampTime(val: string | undefined, fallback = '09:00'): string {
  if (val && /^([01]\d|2[0-3]):[0-5]\d$/.test(val.trim())) return val.trim();
  return fallback;
}

function clampInt(val: number, min: number, max: number): number {
  if (!Number.isFinite(val)) return min;
  return Math.max(min, Math.min(max, Math.round(val)));
}

function clampMonthKey(val: string | undefined): string {
  if (val && /^\d{4}-(0[1-9]|1[0-2])$/.test(val.trim())) return val.trim();
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
}

export async function ensureUserProfile(user: User): Promise<UserProfile> {
  const path = `users/${user.uid}`;
  const ref = doc(db, 'users', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      return snap.data() as UserProfile;
    }
    const newProfile: UserProfile = {
      uid: user.uid,
      displayName: clampStr(user.displayName || user.email?.split('@')[0], 120, 'مستخدم'),
      email: clampStr(user.email || '', 254, 'user@example.com'),
      defaultSleepTime: '23:00',
      defaultWakeTime: '06:30',
      defaultPeakWindow: 'morning',
      defaultCustomPeakStart: '08:00',
      defaultCustomPeakEnd: '12:00',
      focusMinutes: 50,
      breakMinutes: 10,
      bufferPercent: 15,
      notifyEnabled: true,
      notifyLeadMinutes: 5,
      notifySound: true,
      notifyPreBreak: true,
      preferredAiMode: 'flash-lite',
    };
    await setDoc(ref, {
      ...newProfile,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return newProfile;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export function subscribeUserProfile(
  uid: string,
  onData: (profile: UserProfile | null) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}`;
  return onSnapshot(
    doc(db, 'users', uid),
    (snap) => {
      onData(snap.exists() ? (snap.data() as UserProfile) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function updateUserProfile(
  uid: string,
  updates: Partial<
    Pick<
      UserProfile,
      | 'displayName'
      | 'defaultSleepTime'
      | 'defaultWakeTime'
      | 'defaultPeakWindow'
      | 'defaultCustomPeakStart'
      | 'defaultCustomPeakEnd'
      | 'focusMinutes'
      | 'breakMinutes'
      | 'bufferPercent'
      | 'notifyEnabled'
      | 'notifyLeadMinutes'
      | 'notifySound'
      | 'notifyPreBreak'
      | 'enrolledClassId'
      | 'enrolledClassName'
      | 'preferredAiMode'
    >
  >
): Promise<void> {
  const path = `users/${uid}`;
  try {
    const payload: Record<string, unknown> = {
      updatedAt: serverTimestamp(),
    };
    if (updates.displayName !== undefined) payload.displayName = clampStr(updates.displayName, 120, 'مستخدم');
    if (updates.defaultSleepTime !== undefined) payload.defaultSleepTime = clampTime(updates.defaultSleepTime, '23:00');
    if (updates.defaultWakeTime !== undefined) payload.defaultWakeTime = clampTime(updates.defaultWakeTime, '06:30');
    if (updates.defaultPeakWindow !== undefined) payload.defaultPeakWindow = updates.defaultPeakWindow;
    if (updates.defaultCustomPeakStart !== undefined) {
      payload.defaultCustomPeakStart = clampTime(updates.defaultCustomPeakStart, '08:00');
    }
    if (updates.defaultCustomPeakEnd !== undefined) {
      payload.defaultCustomPeakEnd = clampTime(updates.defaultCustomPeakEnd, '12:00');
    }
    if (updates.focusMinutes !== undefined) payload.focusMinutes = clampInt(updates.focusMinutes, 15, 120);
    if (updates.breakMinutes !== undefined) payload.breakMinutes = clampInt(updates.breakMinutes, 5, 30);
    if (updates.bufferPercent !== undefined) payload.bufferPercent = clampInt(updates.bufferPercent, 5, 35);
    if (updates.notifyEnabled !== undefined) payload.notifyEnabled = Boolean(updates.notifyEnabled);
    if (updates.notifyLeadMinutes !== undefined) {
      payload.notifyLeadMinutes = clampInt(updates.notifyLeadMinutes, 1, 15);
    }
    if (updates.notifySound !== undefined) payload.notifySound = Boolean(updates.notifySound);
    if (updates.notifyPreBreak !== undefined) payload.notifyPreBreak = Boolean(updates.notifyPreBreak);
    if (updates.enrolledClassId !== undefined) {
      const cleanId = updates.enrolledClassId.trim().replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64);
      payload.enrolledClassId = cleanId;
    }
    if (updates.enrolledClassName !== undefined) {
      payload.enrolledClassName = clampStr(updates.enrolledClassName, 120, '');
    }
    if (updates.preferredAiMode !== undefined) {
      payload.preferredAiMode = updates.preferredAiMode === 'flash' ? 'flash' : 'flash-lite';
    }

    await updateDoc(doc(db, 'users', uid), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeCommitments(
  uid: string,
  onData: (commitments: Commitment[]) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}/commitments`;
  const q = query(
    collection(db, 'users', uid, 'commitments'),
    where('userId', '==', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as Commitment)
        .sort((a, b) => a.startTime.localeCompare(b.startTime));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveCommitment(
  uid: string,
  commitment: Omit<Commitment, 'userId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const id = clampStr(commitment.id, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `users/${uid}/commitments/${id}`;
  const days = Array.from(new Set(commitment.daysOfWeek.filter((d) => d >= 0 && d <= 6))).slice(0, 7);
  if (days.length === 0) days.push(0, 1, 2, 3, 4);

  try {
    if (isNew) {
      await setDoc(doc(db, 'users', uid, 'commitments', id), {
        id,
        userId: uid,
        title: clampStr(commitment.title, 160, 'التزام ثابت'),
        category: commitment.category,
        startTime: clampTime(commitment.startTime, '09:00'),
        endTime: clampTime(commitment.endTime, '10:00'),
        daysOfWeek: days,
        isActive: Boolean(commitment.isActive),
        notes: clampStr(commitment.notes, 300, ''),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'commitments', id), {
        title: clampStr(commitment.title, 160, 'التزام ثابت'),
        category: commitment.category,
        startTime: clampTime(commitment.startTime, '09:00'),
        endTime: clampTime(commitment.endTime, '10:00'),
        daysOfWeek: days,
        isActive: Boolean(commitment.isActive),
        notes: clampStr(commitment.notes, 300, ''),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function deleteCommitment(uid: string, commitmentId: string): Promise<void> {
  const path = `users/${uid}/commitments/${commitmentId}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'commitments', commitmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeDailyPlan(
  uid: string,
  dateKey: string,
  onData: (plan: DailyPlan | null) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}/dailyPlans/${dateKey}`;
  return onSnapshot(
    doc(db, 'users', uid, 'dailyPlans', dateKey),
    (snap) => {
      onData(snap.exists() ? (snap.data() as DailyPlan) : null);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeRecentPlans(
  uid: string,
  onData: (plans: DailyPlan[]) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}/dailyPlans`;
  const q = query(
    collection(db, 'users', uid, 'dailyPlans'),
    where('userId', '==', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as DailyPlan)
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveDailyPlan(
  uid: string,
  plan: Omit<DailyPlan, 'userId' | 'createdAt' | 'updatedAt'>,
  existsAlready: boolean
): Promise<void> {
  const path = `users/${uid}/dailyPlans/${plan.dateKey}`;
  const sanitizedData = {
    sleepTime: clampTime(plan.sleepTime, '23:00'),
    wakeTime: clampTime(plan.wakeTime, '06:30'),
    peakWindow: plan.peakWindow,
    peakStart: clampTime(plan.peakStart, '08:00'),
    peakEnd: clampTime(plan.peakEnd, '12:00'),
    rawInput: clampStr(plan.rawInput, 4000, ''),
    overloadWarning: {
      isOverloaded: Boolean(plan.overloadWarning?.isOverloaded),
      message: clampStr(plan.overloadWarning?.message, 580, ''),
      deferredSuggestions: (plan.overloadWarning?.deferredSuggestions || [])
        .slice(0, 10)
        .map((s) => clampStr(s, 140)),
    },
    top3NonNegotiables: (plan.top3NonNegotiables || []).slice(0, 3),
    fiveMinuteStarter: {
      taskTitle: clampStr(plan.fiveMinuteStarter?.taskTitle, 180, ''),
      actionStep: clampStr(plan.fiveMinuteStarter?.actionStep, 380, ''),
      durationMinutes: clampInt(plan.fiveMinuteStarter?.durationMinutes ?? 5, 1, 15),
    },
    blocks: (plan.blocks || []).slice(0, 40),
    balanceSummary: {
      workStudyMins: clampInt(plan.balanceSummary?.workStudyMins ?? 0, 0, 1440),
      techDevMins: clampInt(plan.balanceSummary?.techDevMins ?? 0, 0, 1440),
      sportsMins: clampInt(plan.balanceSummary?.sportsMins ?? 0, 0, 1440),
      restMins: clampInt(plan.balanceSummary?.restMins ?? 0, 0, 1440),
      bufferMins: clampInt(plan.balanceSummary?.bufferMins ?? 0, 0, 1440),
    },
    captainBrief: clampStr(plan.captainBrief, 580, ''),
  };

  try {
    if (!existsAlready) {
      await setDoc(doc(db, 'users', uid, 'dailyPlans', plan.dateKey), {
        dateKey: plan.dateKey,
        userId: uid,
        ...sanitizedData,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'dailyPlans', plan.dateKey), {
        ...sanitizedData,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existsAlready ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function updatePlanBlocks(
  uid: string,
  dateKey: string,
  blocks: TimeBlock[]
): Promise<void> {
  const path = `users/${uid}/dailyPlans/${dateKey}`;
  const clampedBlocks = blocks.slice(0, 40);
  try {
    await updateDoc(doc(db, 'users', uid, 'dailyPlans', dateKey), {
      blocks: clampedBlocks,
      balanceSummary: computeBalanceSummary(clampedBlocks),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setDailyPlanShutdown(
  uid: string,
  dateKey: string,
  isShutdownCompleted: boolean
): Promise<void> {
  const path = `users/${uid}/dailyPlans/${dateKey}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'dailyPlans', dateKey), {
      isShutdownCompleted: Boolean(isShutdownCompleted),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function setMiddayEnergyCheck(
  uid: string,
  dateKey: string,
  middayEnergyCheck: EnergyLevel
): Promise<void> {
  const path = `users/${uid}/dailyPlans/${dateKey}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'dailyPlans', dateKey), {
      middayEnergyCheck,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeEveningReviews(
  uid: string,
  onData: (reviews: EveningReview[]) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}/eveningReviews`;
  const q = query(
    collection(db, 'users', uid, 'eveningReviews'),
    where('userId', '==', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as EveningReview)
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveEveningReview(
  uid: string,
  review: Omit<EveningReview, 'userId' | 'createdAt' | 'updatedAt'>,
  existsAlready: boolean
): Promise<void> {
  const path = `users/${uid}/eveningReviews/${review.dateKey}`;
  const payload: Record<string, unknown> = {
    completedCount: clampInt(review.completedCount, 0, 100),
    totalCount: clampInt(review.totalCount, 0, 100),
    completionRate: clampInt(review.completionRate, 0, 100),
    energyLevel: review.energyLevel,
    deferredItems: (review.deferredItems || []).slice(0, 20),
    userReflection: clampStr(review.userReflection, 2000, ''),
    procrastinationPattern: clampStr(review.procrastinationPattern, 780, ''),
    tomorrowAdjustment: clampStr(review.tomorrowAdjustment, 780, ''),
    sleepProtected: Boolean(review.sleepProtected),
  };

  if (review.implementationIntention) {
    payload.implementationIntention = {
      ifTrigger: clampStr(review.implementationIntention.ifTrigger, 300, ''),
      thenAction: clampStr(review.implementationIntention.thenAction, 300, ''),
    };
  }

  try {
    if (!existsAlready) {
      await setDoc(doc(db, 'users', uid, 'eveningReviews', review.dateKey), {
        dateKey: review.dateKey,
        userId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'eveningReviews', review.dateKey), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existsAlready ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export function subscribeJournalEntries(
  uid: string,
  onData: (entries: JournalEntry[]) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}/journalEntries`;
  const q = query(
    collection(db, 'users', uid, 'journalEntries'),
    where('userId', '==', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as JournalEntry)
        .sort((a, b) => b.dateKey.localeCompare(a.dateKey));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveJournalEntry(
  uid: string,
  entry: Omit<JournalEntry, 'userId' | 'createdAt' | 'updatedAt'>,
  existsAlready: boolean
): Promise<void> {
  const path = `users/${uid}/journalEntries/${entry.dateKey}`;
  const payload = {
    title: clampStr(entry.title, 180, 'أبرز أحداث اليوم'),
    mood: entry.mood,
    content: clampStr(entry.content, 6000, ''),
    highlight: clampStr(entry.highlight, 400, ''),
    isFavorite: Boolean(entry.isFavorite),
  };

  if (!payload.content) {
    throw new Error('يرجى كتابة أحداث اليوم أو الذكرى قبل الحفظ.');
  }

  try {
    if (!existsAlready) {
      await setDoc(doc(db, 'users', uid, 'journalEntries', entry.dateKey), {
        dateKey: entry.dateKey,
        userId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'journalEntries', entry.dateKey), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, existsAlready ? OperationType.UPDATE : OperationType.CREATE, path);
  }
}

export async function toggleJournalFavorite(
  uid: string,
  dateKey: string,
  isFavorite: boolean
): Promise<void> {
  const path = `users/${uid}/journalEntries/${dateKey}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'journalEntries', dateKey), {
      isFavorite: Boolean(isFavorite),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteJournalEntry(uid: string, dateKey: string): Promise<void> {
  const path = `users/${uid}/journalEntries/${dateKey}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'journalEntries', dateKey));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

export function subscribeMonthlyGoals(
  uid: string,
  onData: (goals: MonthlyGoal[]) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}/monthlyGoals`;
  const q = query(
    collection(db, 'users', uid, 'monthlyGoals'),
    where('userId', '==', uid)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as MonthlyGoal)
        .sort((a, b) => {
          const monthCmp = b.monthKey.localeCompare(a.monthKey);
          if (monthCmp !== 0) return monthCmp;
          return a.title.localeCompare(b.title, 'ar');
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveMonthlyGoal(
  uid: string,
  goal: Omit<MonthlyGoal, 'userId' | 'createdAt' | 'updatedAt'>,
  isNew: boolean
): Promise<void> {
  const id = clampStr(goal.id, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) {
    throw new Error('معرّف الهدف غير صالح.');
  }
  const path = `users/${uid}/monthlyGoals/${id}`;
  const targetValue = clampInt(goal.targetValue, 1, 10000);
  const currentValue = clampInt(goal.currentValue, 0, 10000);
  const payload = {
    monthKey: clampMonthKey(goal.monthKey),
    title: clampStr(goal.title, 160, 'هدف شهري'),
    description: clampStr(goal.description, 400, ''),
    category: goal.category,
    targetValue,
    currentValue,
    unit: clampStr(goal.unit, 32, 'مهمة'),
  };

  try {
    if (isNew) {
      await setDoc(doc(db, 'users', uid, 'monthlyGoals', id), {
        id,
        userId: uid,
        ...payload,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(doc(db, 'users', uid, 'monthlyGoals', id), {
        ...payload,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, isNew ? OperationType.CREATE : OperationType.UPDATE, path);
  }
}

export async function updateMonthlyGoalProgress(
  uid: string,
  goalId: string,
  currentValue: number
): Promise<void> {
  const id = clampStr(goalId, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `users/${uid}/monthlyGoals/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'monthlyGoals', id), {
      currentValue: clampInt(currentValue, 0, 10000),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteMonthlyGoal(uid: string, goalId: string): Promise<void> {
  const id = clampStr(goalId, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `users/${uid}/monthlyGoals/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'monthlyGoals', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function clampClassCode(code: string): string {
  return code
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9_-]/g, '')
    .slice(0, 64);
}

function clampDateKeySafe(val: string | undefined): string {
  if (val && /^\d{4}-\d{2}-\d{2}$/.test(val.trim())) return val.trim();
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;
}

export function subscribeMyClassrooms(
  teacherId: string,
  onData: (classrooms: Classroom[]) => void,
  onError: (err: Error) => void
) {
  const path = 'classrooms';
  const q = query(collection(db, 'classrooms'), where('teacherId', '==', teacherId));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs.map((d) => d.data() as Classroom);
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createClassroom(
  teacherId: string,
  teacherName: string,
  title: string,
  customCode?: string
): Promise<Classroom> {
  const generatedCode = `MAMO-${Math.random().toString(36).slice(2, 6).toUpperCase()}`;
  const classId = clampClassCode(customCode || generatedCode) || generatedCode;
  const path = `classrooms/${classId}`;

  try {
    const existingSnap = await getDoc(doc(db, 'classrooms', classId));
    if (existingSnap.exists()) {
      throw new Error('رمز الصف هذا مستخدم بالفعل، اختر رمزاً آخر.');
    }

    const classroom: Classroom = {
      id: classId,
      title: clampStr(title, 120, 'صف دراسي'),
      teacherId,
      teacherName: clampStr(teacherName, 120, 'المعلم'),
      isActive: true,
    };

    await setDoc(doc(db, 'classrooms', classId), {
      ...classroom,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    return classroom;
  } catch (error) {
    if (error instanceof Error && error.message.includes('رمز الصف')) {
      throw error;
    }
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleClassroomActive(
  classroom: Classroom,
  isActive: boolean
): Promise<void> {
  const path = `classrooms/${classroom.id}`;
  try {
    await updateDoc(doc(db, 'classrooms', classroom.id), {
      title: clampStr(classroom.title, 120, 'صف دراسي'),
      isActive: Boolean(isActive),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function lookupClassroom(classCode: string): Promise<Classroom | null> {
  const classId = clampClassCode(classCode);
  if (!classId) return null;
  const path = `classrooms/${classId}`;
  try {
    const snap = await getDoc(doc(db, 'classrooms', classId));
    if (!snap.exists()) return null;
    return snap.data() as Classroom;
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function joinClassroomWithConsent(params: {
  classCode: string;
  studentId: string;
  studentName: string;
  completedBlocks: number;
  totalBlocks: number;
  dateKey: string;
}): Promise<Classroom> {
  const classId = clampClassCode(params.classCode);
  if (!classId) {
    throw new Error('يرجى إدخال رمز الصف بشكل صحيح.');
  }
  const classroom = await lookupClassroom(classId);
  if (!classroom) {
    throw new Error('لم يتم العثور على صف بهذا الرمز.');
  }
  if (!classroom.isActive) {
    throw new Error('هذا الصف متوقف حالياً عن استقبال انضمامات جديدة.');
  }

  const total = clampInt(params.totalBlocks, 0, 100);
  const completed = clampInt(params.completedBlocks, 0, Math.max(0, total));
  const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

  const memberPath = `classrooms/${classId}/members/${params.studentId}`;
  try {
    await setDoc(doc(db, 'classrooms', classId, 'members', params.studentId), {
      studentId: params.studentId,
      classId,
      teacherId: classroom.teacherId,
      studentName: clampStr(params.studentName, 120, 'طالب'),
      consentAccepted: true,
      latestCompletedBlocks: completed,
      latestTotalBlocks: total,
      latestCompletionRate: rate,
      lastPlanDateKey: clampDateKeySafe(params.dateKey),
      joinedAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await updateUserProfile(params.studentId, {
      enrolledClassId: classId,
      enrolledClassName: classroom.title,
    });

    return classroom;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, memberPath);
  }
}

export async function leaveClassroom(classId: string, studentId: string): Promise<void> {
  const cleanId = clampClassCode(classId);
  const memberPath = `classrooms/${cleanId}/members/${studentId}`;
  try {
    await updateUserProfile(studentId, {
      enrolledClassId: '',
      enrolledClassName: '',
    });
    if (cleanId) {
      await deleteDoc(doc(db, 'classrooms', cleanId, 'members', studentId));
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, memberPath);
  }
}

export async function syncMemberExecutionProgress(params: {
  classId: string;
  studentId: string;
  studentName: string;
  completedBlocks: number;
  totalBlocks: number;
  dateKey: string;
}): Promise<void> {
  const cleanId = clampClassCode(params.classId);
  if (!cleanId) return;
  const path = `classrooms/${cleanId}/members/${params.studentId}`;
  const total = clampInt(params.totalBlocks, 0, 100);
  const completed = clampInt(params.completedBlocks, 0, Math.max(0, total));
  const rate = total > 0 ? Math.round((completed / total) * 100) : 0;

  try {
    await updateDoc(doc(db, 'classrooms', cleanId, 'members', params.studentId), {
      studentName: clampStr(params.studentName, 120, 'طالب'),
      latestCompletedBlocks: completed,
      latestTotalBlocks: total,
      latestCompletionRate: rate,
      lastPlanDateKey: clampDateKeySafe(params.dateKey),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Member doc may have been removed by teacher or student left class
  }
}

export async function logClassroomAssistantActivity(params: {
  classId: string;
  studentId: string;
  studentName: string;
  dateKey: string;
  promptText: string;
  assistantReply: string;
  actionsSummary: string[];
  trackedBlockIds: string[];
}): Promise<void> {
  const cleanId = clampClassCode(params.classId);
  if (!cleanId) return;

  const classroom = await lookupClassroom(cleanId);
  if (!classroom || !classroom.isActive) return;

  const logId = `log-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `classrooms/${cleanId}/activityLogs/${logId}`;

  const cleanActions = params.actionsSummary
    .slice(0, 10)
    .map((s) => clampStr(s, 200))
    .filter(Boolean);
  const cleanBlockIds = params.trackedBlockIds
    .slice(0, 15)
    .map((id) => clampStr(id, 128).replace(/[^a-zA-Z0-9_-]/g, ''))
    .filter(Boolean);

  try {
    await setDoc(doc(db, 'classrooms', cleanId, 'activityLogs', logId), {
      id: logId,
      classId: cleanId,
      teacherId: classroom.teacherId,
      studentId: params.studentId,
      studentName: clampStr(params.studentName, 120, 'طالب'),
      dateKey: clampDateKeySafe(params.dateKey),
      promptText: clampStr(params.promptText, 2000, 'استفسار'),
      assistantReply: clampStr(params.assistantReply, 4000, 'تم الرد'),
      actionsSummary: cleanActions,
      trackedBlockIds: cleanBlockIds,
      appliedCount: 0,
      totalSuggestedCount: cleanBlockIds.length,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateActivityLogAppliedCount(
  classId: string,
  logId: string,
  appliedCount: number
): Promise<void> {
  const cleanId = clampClassCode(classId);
  if (!cleanId) return;
  const path = `classrooms/${cleanId}/activityLogs/${logId}`;
  try {
    await updateDoc(doc(db, 'classrooms', cleanId, 'activityLogs', logId), {
      appliedCount: clampInt(appliedCount, 0, 100),
      updatedAt: serverTimestamp(),
    });
  } catch {
    // Ignore if log was deleted
  }
}

export function subscribeClassroomMembers(
  classId: string,
  teacherId: string,
  onData: (members: ClassroomMember[]) => void,
  onError: (err: Error) => void
) {
  const cleanId = clampClassCode(classId);
  const path = `classrooms/${cleanId}/members`;
  const q = query(
    collection(db, 'classrooms', cleanId, 'members'),
    where('teacherId', '==', teacherId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ClassroomMember)
        .sort((a, b) => a.studentName.localeCompare(b.studentName, 'ar'));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeClassroomActivityLogs(
  classId: string,
  teacherId: string,
  onData: (logs: ClassroomActivityLog[]) => void,
  onError: (err: Error) => void
) {
  const cleanId = clampClassCode(classId);
  const path = `classrooms/${cleanId}/activityLogs`;
  const q = query(
    collection(db, 'classrooms', cleanId, 'activityLogs'),
    where('teacherId', '==', teacherId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ClassroomActivityLog)
        .sort((a, b) => {
          const dateCmp = b.dateKey.localeCompare(a.dateKey);
          if (dateCmp !== 0) return dateCmp;
          return b.id.localeCompare(a.id);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export function subscribeStudentOwnActivityLogs(
  classId: string,
  studentId: string,
  onData: (logs: ClassroomActivityLog[]) => void,
  onError: (err: Error) => void
) {
  const cleanId = clampClassCode(classId);
  const path = `classrooms/${cleanId}/activityLogs`;
  const q = query(
    collection(db, 'classrooms', cleanId, 'activityLogs'),
    where('studentId', '==', studentId)
  );
  return onSnapshot(
    q,
    (snap) => {
      onData(snap.docs.map((d) => d.data() as ClassroomActivityLog));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

// ---------- Quick Capture Inbox Tasks ----------

export function subscribeInboxTasks(
  uid: string,
  onData: (tasks: InboxTask[]) => void,
  onError: (err: Error) => void
) {
  const path = `users/${uid}/inboxTasks`;
  const q = query(collection(db, 'users', uid, 'inboxTasks'), where('userId', '==', uid));
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as InboxTask)
        .sort((a, b) => {
          if (a.isCompleted !== b.isCompleted) return a.isCompleted ? 1 : -1;
          return b.id.localeCompare(a.id);
        });
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function saveInboxTask(
  uid: string,
  task: Omit<InboxTask, 'userId' | 'createdAt' | 'updatedAt'>
): Promise<void> {
  const id = clampStr(task.id, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  if (!id) throw new Error('معرّف المهمة غير صالح.');
  const path = `users/${uid}/inboxTasks/${id}`;
  const payload: Record<string, unknown> = {
    id,
    userId: uid,
    title: clampStr(task.title, 180, 'مهمة سريعة'),
    category: task.category,
    cognitiveLoad: task.cognitiveLoad,
    estimatedMinutes: clampInt(task.estimatedMinutes, 5, 240),
    isCompleted: Boolean(task.isCompleted),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };
  if (task.linkedGoalId) {
    const cleanGoal = clampStr(task.linkedGoalId, 128).replace(/[^a-zA-Z0-9_-]/g, '');
    if (cleanGoal) payload.linkedGoalId = cleanGoal;
  }
  try {
    await setDoc(doc(db, 'users', uid, 'inboxTasks', id), payload);
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function toggleInboxTaskCompleted(
  uid: string,
  taskId: string,
  isCompleted: boolean
): Promise<void> {
  const id = clampStr(taskId, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `users/${uid}/inboxTasks/${id}`;
  try {
    await updateDoc(doc(db, 'users', uid, 'inboxTasks', id), {
      isCompleted: Boolean(isCompleted),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteInboxTask(uid: string, taskId: string): Promise<void> {
  const id = clampStr(taskId, 128).replace(/[^a-zA-Z0-9_-]/g, '');
  const path = `users/${uid}/inboxTasks/${id}`;
  try {
    await deleteDoc(doc(db, 'users', uid, 'inboxTasks', id));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

// ---------- Persistent Captain Assistant Chat ----------

export function subscribeAssistantChat(
  uid: string,
  dateKey: string,
  onData: (messages: AssistantChatMessage[]) => void
) {
  return onSnapshot(
    doc(db, 'users', uid, 'assistantChats', dateKey),
    (snap) => {
      if (!snap.exists()) {
        onData([]);
        return;
      }
      const raw = snap.data() as { messages?: AssistantChatMessage[] };
      onData(Array.isArray(raw.messages) ? raw.messages : []);
    },
    () => {
      onData([]);
    }
  );
}

export async function saveAssistantChat(
  uid: string,
  dateKey: string,
  messages: AssistantChatMessage[]
): Promise<void> {
  const safeDateKey = clampDateKeySafe(dateKey);
  const path = `users/${uid}/assistantChats/${safeDateKey}`;
  const trimmed = messages.slice(-60).map((m) => ({
    id: clampStr(m.id, 64, `m-${Date.now()}`),
    role: m.role === 'assistant' ? ('assistant' as const) : ('user' as const),
    text: clampStr(m.text, 2500, ''),
    ...(m.actions ? { actions: m.actions.slice(0, 8) } : {}),
    ...(m.workspaceProposals ? { workspaceProposals: m.workspaceProposals.slice(0, 8) } : {}),
  }));

  try {
    const ref = doc(db, 'users', uid, 'assistantChats', safeDateKey);
    const existingSnap = await getDoc(ref);
    if (!existingSnap.exists()) {
      await setDoc(ref, {
        dateKey: safeDateKey,
        userId: uid,
        messages: trimmed,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } else {
      await updateDoc(ref, {
        messages: trimmed,
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

// ---------- Two-Way Interactive Classroom Mentoring ----------

export async function saveTeacherFeedback(
  classId: string,
  logId: string,
  teacherFeedback: string
): Promise<void> {
  const cleanId = clampClassCode(classId);
  if (!cleanId) return;
  const path = `classrooms/${cleanId}/activityLogs/${logId}`;
  try {
    await updateDoc(doc(db, 'classrooms', cleanId, 'activityLogs', logId), {
      teacherFeedback: clampStr(teacherFeedback, 1500, ''),
      feedbackAt: new Date().toISOString().slice(0, 64),
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeClassroomAssignments(
  classId: string,
  onData: (assignments: ClassroomAssignment[]) => void,
  onError: (err: Error) => void
) {
  const cleanId = clampClassCode(classId);
  const path = `classrooms/${cleanId}/assignments`;
  const q = query(
    collection(db, 'classrooms', cleanId, 'assignments'),
    where('classId', '==', cleanId)
  );
  return onSnapshot(
    q,
    (snap) => {
      const items = snap.docs
        .map((d) => d.data() as ClassroomAssignment)
        .sort((a, b) => b.dueDateKey.localeCompare(a.dueDateKey));
      onData(items);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        onError(wrapped as Error);
      }
    }
  );
}

export async function createClassroomAssignment(params: {
  classId: string;
  teacherId: string;
  title: string;
  description: string;
  category: ClassroomAssignment['category'];
  estimatedMinutes: number;
  dueDateKey: string;
}): Promise<ClassroomAssignment> {
  const cleanId = clampClassCode(params.classId);
  const id = `asg-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const path = `classrooms/${cleanId}/assignments/${id}`;
  const assignment: ClassroomAssignment = {
    id,
    classId: cleanId,
    teacherId: params.teacherId,
    title: clampStr(params.title, 160, 'واجب صفي'),
    description: clampStr(params.description, 500, ''),
    category: params.category,
    estimatedMinutes: clampInt(params.estimatedMinutes, 5, 240),
    dueDateKey: clampDateKeySafe(params.dueDateKey),
  };
  try {
    await setDoc(doc(db, 'classrooms', cleanId, 'assignments', id), {
      ...assignment,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return assignment;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function deleteClassroomAssignment(
  classId: string,
  assignmentId: string
): Promise<void> {
  const cleanId = clampClassCode(classId);
  const path = `classrooms/${cleanId}/assignments/${assignmentId}`;
  try {
    await deleteDoc(doc(db, 'classrooms', cleanId, 'assignments', assignmentId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}
