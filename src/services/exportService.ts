import type {
  Commitment,
  DailyPlan,
  EveningReview,
  InboxTask,
  JournalEntry,
  MonthlyGoal,
  TimeBlock,
  UserProfile,
} from '../types';
import { getTodayDateKey } from '../utils/labels';
import { resolveBlockInterval } from './notificationService';

function formatIcsDateTime(dateKey: string, hhmm: string): string {
  const cleanDate = dateKey.replace(/-/g, '');
  const [h, m] = hhmm.split(':');
  return `${cleanDate}T${(h || '09').padStart(2, '0')}${(m || '00').padStart(2, '0')}00`;
}

function escapeIcsText(val: string): string {
  return val
    .replace(/\\/g, '\\\\')
    .replace(/\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function triggerBlobDownload(filename: string, content: string, mimeType: string): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function buildIcsContent(plan: DailyPlan): string {
  const anchorWake = plan.wakeTime || '06:30';
  const [y, m, d] = plan.dateKey.split('-').map(Number);

  const lines: string[] = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//Mamo Daily//Daily Captain//AR',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
  ];

  for (const block of plan.blocks) {
    if (block.blockType === 'buffer') continue;
    const { start, end } = resolveBlockInterval(block, anchorWake);

    let startDateKey = plan.dateKey;
    let endDateKey = plan.dateKey;
    if (y && m && d) {
      const baseDt = new Date(y, m - 1, d);
      if (start >= 1440) {
        const dtS = new Date(baseDt);
        dtS.setDate(dtS.getDate() + 1);
        startDateKey = `${dtS.getFullYear()}-${String(dtS.getMonth() + 1).padStart(2, '0')}-${String(dtS.getDate()).padStart(2, '0')}`;
      }
      if (end >= 1440) {
        const dtE = new Date(baseDt);
        dtE.setDate(dtE.getDate() + 1);
        endDateKey = `${dtE.getFullYear()}-${String(dtE.getMonth() + 1).padStart(2, '0')}-${String(dtE.getDate()).padStart(2, '0')}`;
      }
    }

    lines.push('BEGIN:VEVENT');
    lines.push(`UID:${block.id}-${plan.dateKey}@mamodaily.app`);
    lines.push(`DTSTART:${formatIcsDateTime(startDateKey, block.startTime)}`);
    lines.push(`DTEND:${formatIcsDateTime(endDateKey, block.endTime)}`);
    lines.push(`SUMMARY:${escapeIcsText(block.title)}`);
    if (block.reasoning) {
      lines.push(`DESCRIPTION:${escapeIcsText(block.reasoning)}`);
    }
    lines.push('END:VEVENT');
  }

  lines.push('END:VCALENDAR');
  return lines.join('\r\n');
}

export function downloadDailyPlanICS(plan: DailyPlan): void {
  const ics = buildIcsContent(plan);
  triggerBlobDownload(`mamo-daily-${plan.dateKey}.ics`, ics, 'text/calendar;charset=utf-8');
}

export function downloadWorkspaceJsonBackup(payload: {
  profile: UserProfile;
  commitments: Commitment[];
  plans: DailyPlan[];
  reviews: EveningReview[];
  journalEntries: JournalEntry[];
  monthlyGoals: MonthlyGoal[];
  inboxTasks: InboxTask[];
}): void {
  const todayKey = getTodayDateKey();
  const safeExport = {
    exportedAt: new Date().toISOString(),
    app: 'Mamo Daily',
    profile: {
      displayName: payload.profile.displayName,
      defaultWakeTime: payload.profile.defaultWakeTime,
      defaultSleepTime: payload.profile.defaultSleepTime,
      defaultPeakWindow: payload.profile.defaultPeakWindow,
      focusMinutes: payload.profile.focusMinutes,
      breakMinutes: payload.profile.breakMinutes,
      bufferPercent: payload.profile.bufferPercent,
      preferredAiMode: payload.profile.preferredAiMode || 'flash-lite',
    },
    commitments: payload.commitments,
    plans: payload.plans,
    reviews: payload.reviews,
    journalEntries: payload.journalEntries,
    monthlyGoals: payload.monthlyGoals,
    inboxTasks: payload.inboxTasks,
  };
  triggerBlobDownload(
    `mamo-daily-backup-${todayKey}.json`,
    JSON.stringify(safeExport, null, 2),
    'application/json;charset=utf-8'
  );
}
