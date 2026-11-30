export type PeakWindow = 'morning' | 'afternoon' | 'evening' | 'custom';

export type TaskCategory = 'work_study' | 'tech_dev' | 'sports' | 'rest' | 'personal';

export type EisenhowerQuad = 'urgent_important' | 'important_not_urgent' | 'deferrable';

export type BlockType = 'deep_work' | 'break' | 'routine' | 'buffer' | 'fixed';

export type BlockStatus = 'pending' | 'active' | 'completed' | 'deferred';

export type EnergyLevel = 'high' | 'moderate' | 'drained';

export type AiModelMode = 'flash-lite' | 'flash';

export type CognitiveLoad = 'heavy' | 'medium' | 'light';

export interface TimeBlock {
  id: string;
  title: string;
  startTime: string; // HH:MM
  endTime: string; // HH:MM
  durationMinutes: number;
  blockType: BlockType;
  eisenhower: EisenhowerQuad;
  category: TaskCategory;
  status: BlockStatus;
  reasoning: string;
  cognitiveLoad?: CognitiveLoad;
  linkedGoalId?: string;
}

export interface Top3Item {
  title: string;
  category: TaskCategory;
  whyHighLeverage: string;
}

export interface FiveMinuteStarter {
  taskTitle: string;
  actionStep: string;
  durationMinutes: number;
}

export interface OverloadWarning {
  isOverloaded: boolean;
  message: string;
  deferredSuggestions: string[];
}

export interface BalanceSummary {
  workStudyMins: number;
  techDevMins: number;
  sportsMins: number;
  restMins: number;
  bufferMins: number;
}

export interface UserProfile {
  uid: string;
  displayName: string;
  email: string;
  defaultSleepTime: string;
  defaultWakeTime: string;
  defaultPeakWindow: PeakWindow;
  defaultCustomPeakStart?: string;
  defaultCustomPeakEnd?: string;
  focusMinutes: number;
  breakMinutes: number;
  bufferPercent: number;
  notifyEnabled?: boolean;
  notifyLeadMinutes?: number;
  notifySound?: boolean;
  notifyPreBreak?: boolean;
  enrolledClassId?: string;
  enrolledClassName?: string;
  preferredAiMode?: AiModelMode;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SmartNotification {
  id: string;
  kind: 'pre_block' | 'phase_warning' | 'phase_end';
  title: string;
  body: string;
  cue: string;
  blockId?: string;
  startTime?: string;
  endTime?: string;
  minsUntil?: number;
}

export interface Commitment {
  id: string;
  userId: string;
  title: string;
  category: TaskCategory;
  startTime: string;
  endTime: string;
  daysOfWeek: number[]; // 0 = Sun ... 6 = Sat
  isActive: boolean;
  notes?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DailyPlan {
  dateKey: string; // YYYY-MM-DD
  userId: string;
  sleepTime: string;
  wakeTime: string;
  peakWindow: PeakWindow;
  peakStart: string;
  peakEnd: string;
  rawInput: string;
  overloadWarning: OverloadWarning;
  top3NonNegotiables: Top3Item[];
  fiveMinuteStarter: FiveMinuteStarter;
  blocks: TimeBlock[];
  balanceSummary: BalanceSummary;
  captainBrief: string;
  isShutdownCompleted?: boolean;
  middayEnergyCheck?: EnergyLevel;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DeferredItem {
  title: string;
  reason: string;
}

export interface ImplementationIntention {
  ifTrigger: string;
  thenAction: string;
}

export interface EveningReview {
  dateKey: string;
  userId: string;
  completedCount: number;
  totalCount: number;
  completionRate: number;
  energyLevel: EnergyLevel;
  deferredItems: DeferredItem[];
  userReflection: string;
  procrastinationPattern: string;
  tomorrowAdjustment: string;
  sleepProtected: boolean;
  implementationIntention?: ImplementationIntention;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface SmartTaskAssessment {
  taskTitle: string;
  matchedPattern: string;
  suggestedReason: string;
  probableReasons: string[];
}

export interface SmartAssessmentResult {
  overallDiagnosis: string;
  taskAssessments: SmartTaskAssessment[];
}

export type JournalMood = 'grateful' | 'proud' | 'calm' | 'reflective' | 'challenged';

export interface JournalEntry {
  dateKey: string; // YYYY-MM-DD
  userId: string;
  title: string;
  mood: JournalMood;
  content: string;
  highlight: string;
  isFavorite: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface MonthlyGoal {
  id: string;
  userId: string;
  monthKey: string; // YYYY-MM
  title: string;
  description: string;
  category: TaskCategory;
  targetValue: number;
  currentValue: number;
  unit: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export type AssistantAction =
  | {
      type: 'add_time_block';
      dateKey: string;
      block: TimeBlock;
    }
  | {
      type: 'update_time_block_status';
      dateKey: string;
      blockId: string;
      title: string;
      status: BlockStatus;
    }
  | {
      type: 'delete_time_block';
      dateKey: string;
      blockId: string;
      title: string;
    }
  | {
      type: 'add_commitment';
      commitment: Omit<Commitment, 'userId' | 'createdAt' | 'updatedAt'>;
    }
  | {
      type: 'add_monthly_goal';
      goal: Omit<MonthlyGoal, 'userId' | 'createdAt' | 'updatedAt'>;
    }
  | {
      type: 'update_monthly_goal_progress';
      goalId: string;
      title: string;
      currentValue: number;
    };

export interface WorkspaceCalendarEvent {
  id: string;
  summary: string;
  description: string;
  dateKey: string;
  startTime: string;
  endTime: string;
  durationMinutes: number;
  isAllDay: boolean;
  location?: string;
}

export interface WorkspaceTaskItem {
  id: string;
  taskListId: string;
  listTitle: string;
  title: string;
  notes: string;
  dueDateKey: string | null;
  status: 'needsAction' | 'completed';
}

export type WorkspaceMutationProposal =
  | {
      type: 'create_calendar_event';
      dateKey: string;
      title: string;
      startTime: string;
      endTime: string;
      description?: string;
    }
  | {
      type: 'create_google_task';
      title: string;
      notes?: string;
      dueDateKey?: string;
    };

export interface AssistantChatMessage {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  actions?: AssistantAction[];
  workspaceProposals?: WorkspaceMutationProposal[];
}

export interface Classroom {
  id: string;
  title: string;
  teacherId: string;
  teacherName: string;
  isActive: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassroomMember {
  studentId: string;
  classId: string;
  teacherId: string;
  studentName: string;
  consentAccepted: boolean;
  latestCompletedBlocks: number;
  latestTotalBlocks: number;
  latestCompletionRate: number;
  lastPlanDateKey: string;
  joinedAt?: unknown;
  updatedAt?: unknown;
}

export interface InboxTask {
  id: string;
  userId: string;
  title: string;
  category: TaskCategory;
  cognitiveLoad: CognitiveLoad;
  estimatedMinutes: number;
  linkedGoalId?: string;
  isCompleted: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassroomActivityLog {
  id: string;
  classId: string;
  teacherId: string;
  studentId: string;
  studentName: string;
  dateKey: string;
  promptText: string;
  assistantReply: string;
  actionsSummary: string[];
  trackedBlockIds: string[];
  appliedCount: number;
  totalSuggestedCount: number;
  teacherFeedback?: string;
  feedbackAt?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ClassroomAssignment {
  id: string;
  classId: string;
  teacherId: string;
  title: string;
  description: string;
  category: TaskCategory;
  estimatedMinutes: number;
  dueDateKey: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}


