import type {
  BlockStatus,
  BlockType,
  CognitiveLoad,
  EisenhowerQuad,
  EnergyLevel,
  JournalMood,
  PeakWindow,
  TaskCategory,
} from '../types';

export const CATEGORY_LABELS: Record<TaskCategory, string> = {
  work_study: 'مهني ودراسة',
  tech_dev: 'تطوير تقني',
  sports: 'رياضة وصحة',
  rest: 'راحة واستشفاء',
  personal: 'شخصي',
};

export const COGNITIVE_LOAD_LABELS: Record<CognitiveLoad, string> = {
  heavy: 'تركيز ثقيل',
  medium: 'جهد متوسط',
  light: 'خفيف',
};

export const EISENHOWER_LABELS: Record<EisenhowerQuad, string> = {
  urgent_important: 'عاجل ومهم',
  important_not_urgent: 'مهم وغير عاجل',
  deferrable: 'قابل للتأجيل',
};

export const BLOCK_TYPE_LABELS: Record<BlockType, string> = {
  deep_work: 'تركيز عميق',
  break: 'استراحة',
  routine: 'مهام روتينية',
  buffer: 'هامش طوارئ 15%',
  fixed: 'التزام ثابت',
};

export const BLOCK_STATUS_LABELS: Record<BlockStatus, string> = {
  pending: 'قيد الانتظار',
  active: 'جارٍ الآن',
  completed: 'مُنجز',
  deferred: 'مؤجّل',
};

export const PEAK_WINDOW_PRESETS: Record<
  PeakWindow,
  { label: string; rangeLabel: string; start: string; end: string }
> = {
  morning: {
    label: 'صباحي',
    rangeLabel: '08:00 – 12:00',
    start: '08:00',
    end: '12:00',
  },
  afternoon: {
    label: 'بعد الظهر',
    rangeLabel: '13:00 – 17:00',
    start: '13:00',
    end: '17:00',
  },
  evening: {
    label: 'مسائي',
    rangeLabel: '19:00 – 23:00',
    start: '19:00',
    end: '23:00',
  },
  custom: {
    label: 'مخصص',
    rangeLabel: 'تحديد يدوي',
    start: '09:00',
    end: '13:00',
  },
};

export const ENERGY_LABELS: Record<EnergyLevel, string> = {
  high: 'طاقة عالية',
  moderate: 'طاقة متوازنة',
  drained: 'مستنزفة',
};

export const JOURNAL_MOOD_LABELS: Record<JournalMood, string> = {
  grateful: 'ممتن',
  proud: 'فخور بإنجاز',
  calm: 'هادئ',
  reflective: 'متأمل',
  challenged: 'يوم تحدٍ',
};

export const DAYS_OF_WEEK = [
  { index: 6, short: 'سبت', full: 'السبت' },
  { index: 0, short: 'أحد', full: 'الأحد' },
  { index: 1, short: 'إثنين', full: 'الإثنين' },
  { index: 2, short: 'ثلاثاء', full: 'الثلاثاء' },
  { index: 3, short: 'أربعاء', full: 'الأربعاء' },
  { index: 4, short: 'خميس', full: 'الخميس' },
  { index: 5, short: 'جمعة', full: 'الجمعة' },
];

export function getTodayDateKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function shiftDateKey(dateKey: string, deltaDays: number): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  dt.setDate(dt.getDate() + deltaDays);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  const nd = String(dt.getDate()).padStart(2, '0');
  return `${ny}-${nm}-${nd}`;
}

export function getDayOfWeekFromDateKey(dateKey: string): number {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1).getDay();
}

export function formatArabicDateLabel(dateKey: string): string {
  const today = getTodayDateKey();
  if (dateKey === today) return 'اليوم';
  if (dateKey === shiftDateKey(today, 1)) return 'غداً';
  if (dateKey === shiftDateKey(today, -1)) return 'أمس';
  const [y, m, d] = dateKey.split('-').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1);
  return new Intl.DateTimeFormat('ar-EG', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  }).format(dt);
}

export function getCurrentHHMM(): string {
  const now = new Date();
  return `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
}

export function getCurrentMonthKey(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  return `${y}-${m}`;
}

export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [y, m] = monthKey.split('-').map(Number);
  const dt = new Date(y || new Date().getFullYear(), (m || 1) - 1 + deltaMonths, 1);
  const ny = dt.getFullYear();
  const nm = String(dt.getMonth() + 1).padStart(2, '0');
  return `${ny}-${nm}`;
}

export function formatArabicMonthLabel(monthKey: string): string {
  const [y, m] = monthKey.split('-').map(Number);
  if (!y || !m) return monthKey;
  const dt = new Date(y, m - 1, 1);
  return new Intl.DateTimeFormat('ar-EG', {
    month: 'long',
    year: 'numeric',
  }).format(dt);
}

