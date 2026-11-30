import { clearWorkspaceAccessToken } from '../firebase';
import type { WorkspaceCalendarEvent, WorkspaceTaskItem } from '../types';

const CALENDAR_BASE = 'https://www.googleapis.com/calendar/v3';
const TASKS_BASE = 'https://tasks.googleapis.com/tasks/v1';

export class WorkspaceAuthExpiredError extends Error {
  constructor(message = 'انتهت صلاحية جلسة Google Workspace، يرجى إعادة الربط.') {
    super(message);
    this.name = 'WorkspaceAuthExpiredError';
  }
}

async function workspaceFetch<T>(
  url: string,
  accessToken: string,
  init?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    if (res.status === 401) {
      clearWorkspaceAccessToken();
      throw new WorkspaceAuthExpiredError();
    }
    const errBody = await res.json().catch(() => ({}));
    throw new Error(
      errBody?.error?.message ||
        'لا توجد صلاحيات كافية لقراءة تقويم أو مهام Google. أعد ربط حساب Google.'
    );
  }

  if (!res.ok) {
    const errBody = await res.json().catch(() => ({}));
    throw new Error(errBody?.error?.message || `خطأ من Google API (${res.status})`);
  }

  if (res.status === 204) {
    return {} as T;
  }

  return res.json() as Promise<T>;
}

function dateBoundsIso(dateKey: string): { timeMin: string; timeMax: string } {
  const [y, m, d] = dateKey.split('-').map(Number);
  const start = new Date(y, (m || 1) - 1, d || 1, 0, 0, 0, 0);
  const end = new Date(y, (m || 1) - 1, d || 1, 23, 59, 59, 999);
  return {
    timeMin: start.toISOString(),
    timeMax: end.toISOString(),
  };
}

function toLocalHHMM(dateTimeStr: string): string {
  const dt = new Date(dateTimeStr);
  if (Number.isNaN(dt.getTime())) return '09:00';
  return `${String(dt.getHours()).padStart(2, '0')}:${String(dt.getMinutes()).padStart(2, '0')}`;
}

function durationBetween(startHHMM: string, endHHMM: string): number {
  const [sh, sm] = startHHMM.split(':').map(Number);
  const [eh, em] = endHHMM.split(':').map(Number);
  const s = (sh || 0) * 60 + (sm || 0);
  let e = (eh || 0) * 60 + (em || 0);
  if (e <= s) e += 1440;
  return Math.max(10, Math.min(480, e - s));
}

export async function fetchCalendarEventsForDate(
  accessToken: string,
  dateKey: string
): Promise<WorkspaceCalendarEvent[]> {
  const { timeMin, timeMax } = dateBoundsIso(dateKey);
  const params = new URLSearchParams({
    timeMin,
    timeMax,
    singleEvents: 'true',
    orderBy: 'startTime',
    maxResults: '40',
  });

  const data = await workspaceFetch<{
    items?: Array<{
      id: string;
      summary?: string;
      description?: string;
      location?: string;
      status?: string;
      start?: { dateTime?: string; date?: string };
      end?: { dateTime?: string; date?: string };
    }>;
  }>(`${CALENDAR_BASE}/calendars/primary/events?${params.toString()}`, accessToken);

  const items = Array.isArray(data.items) ? data.items : [];
  return items
    .filter((ev) => ev.status !== 'cancelled')
    .map((ev) => {
      const isAllDay = !ev.start?.dateTime;
      const startTime = isAllDay ? '09:00' : toLocalHHMM(ev.start!.dateTime!);
      const endTime = isAllDay ? '09:50' : toLocalHHMM(ev.end?.dateTime || ev.start!.dateTime!);
      return {
        id: ev.id,
        summary: ev.summary || 'موعد في التقويم',
        description: ev.description || '',
        dateKey,
        startTime,
        endTime: startTime === endTime ? '09:50' : endTime,
        durationMinutes: isAllDay ? 50 : durationBetween(startTime, endTime),
        isAllDay,
        location: ev.location,
      };
    });
}

export async function fetchGoogleTasks(
  accessToken: string,
  includeCompleted = false
): Promise<WorkspaceTaskItem[]> {
  const listsData = await workspaceFetch<{
    items?: Array<{ id: string; title: string }>;
  }>(`${TASKS_BASE}/users/@me/lists?maxResults=5`, accessToken);

  const lists = Array.isArray(listsData.items) && listsData.items.length > 0
    ? listsData.items.slice(0, 3)
    : [{ id: '@default', title: 'مهامي' }];

  const allTasks: WorkspaceTaskItem[] = [];

  for (const list of lists) {
    const params = new URLSearchParams({
      showCompleted: includeCompleted ? 'true' : 'false',
      showHidden: 'false',
      maxResults: '30',
    });
    const tasksData = await workspaceFetch<{
      items?: Array<{
        id: string;
        title?: string;
        notes?: string;
        due?: string;
        status?: 'needsAction' | 'completed';
      }>;
    }>(`${TASKS_BASE}/lists/${encodeURIComponent(list.id)}/tasks?${params.toString()}`, accessToken);

    const items = Array.isArray(tasksData.items) ? tasksData.items : [];
    for (const t of items) {
      if (!t.title?.trim()) continue;
      allTasks.push({
        id: t.id,
        taskListId: list.id,
        listTitle: list.title,
        title: t.title.trim(),
        notes: t.notes?.trim() || '',
        dueDateKey: t.due ? t.due.slice(0, 10) : null,
        status: t.status === 'completed' ? 'completed' : 'needsAction',
      });
    }
  }

  return allTasks;
}

function localDateTimeIso(dateKey: string, hhmm: string): string {
  const [y, m, d] = dateKey.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  const dt = new Date(y, (m || 1) - 1, d || 1, hh || 9, mm || 0, 0, 0);
  return dt.toISOString();
}

export async function createCalendarEvent(
  accessToken: string,
  input: {
    dateKey: string;
    title: string;
    startTime: string;
    endTime: string;
    description?: string;
  }
): Promise<{ id: string; htmlLink?: string }> {
  const startIso = localDateTimeIso(input.dateKey, input.startTime);
  let endIso = localDateTimeIso(input.dateKey, input.endTime);
  if (new Date(endIso).getTime() <= new Date(startIso).getTime()) {
    const nextDt = new Date(new Date(startIso).getTime() + 50 * 60000);
    endIso = nextDt.toISOString();
  }

  return workspaceFetch<{ id: string; htmlLink?: string }>(
    `${CALENDAR_BASE}/calendars/primary/events`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        summary: input.title,
        description: input.description || 'تمت الإضافة من تطبيق Mamo Daily',
        start: { dateTime: startIso },
        end: { dateTime: endIso },
      }),
    }
  );
}

export async function createGoogleTask(
  accessToken: string,
  input: {
    title: string;
    notes?: string;
    dueDateKey?: string;
    taskListId?: string;
  }
): Promise<{ id: string; title: string }> {
  const listId = input.taskListId || '@default';
  const payload: Record<string, string> = {
    title: input.title,
  };
  if (input.notes) payload.notes = input.notes;
  if (input.dueDateKey && /^\d{4}-\d{2}-\d{2}$/.test(input.dueDateKey)) {
    payload.due = `${input.dueDateKey}T00:00:00.000Z`;
  }

  return workspaceFetch<{ id: string; title: string }>(
    `${TASKS_BASE}/lists/${encodeURIComponent(listId)}/tasks`,
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify(payload),
    }
  );
}

export async function toggleGoogleTaskStatus(
  accessToken: string,
  taskListId: string,
  taskId: string,
  completed: boolean
): Promise<void> {
  await workspaceFetch(
    `${TASKS_BASE}/lists/${encodeURIComponent(taskListId)}/tasks/${encodeURIComponent(taskId)}`,
    accessToken,
    {
      method: 'PATCH',
      body: JSON.stringify({
        status: completed ? 'completed' : 'needsAction',
      }),
    }
  );
}
