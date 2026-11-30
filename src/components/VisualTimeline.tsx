import { useState } from 'react';
import {
  Check,
  Clock,
  Coffee,
  GripVertical,
  Layers,
  Lock,
  Pencil,
  Play,
  Plus,
  Shield,
  Zap,
} from 'lucide-react';
import type { DailyPlan, MonthlyGoal, TimeBlock } from '../types';
import {
  parseTimeRelativeToDay,
  parseTimeToMinutes,
  resolveBlockInterval,
} from '../services/notificationService';
import { formatMinutesToHHMM } from '../services/scheduleHealthService';
import {
  BLOCK_TYPE_LABELS,
  CATEGORY_LABELS,
  COGNITIVE_LOAD_LABELS,
  getTodayDateKey,
} from '../utils/labels';

interface VisualTimelineProps {
  plan: DailyPlan;
  blocks: TimeBlock[];
  dateKey: string;
  nowMins: number;
  monthlyGoals?: MonthlyGoal[];
  timerBlockId?: string | null;
  onToggleStatus: (blockId: string) => void;
  onStartTimer: (block: TimeBlock) => void;
  onEditBlock: (block: TimeBlock) => void;
  onShiftBlock: (blockId: string, deltaMins: number) => void;
  onMoveBlockToTime: (blockId: string, newStartTime: string) => void;
  onAddAtSlot: (startTime: string, endTime: string) => void;
}

type TimelineItem =
  | {
      kind: 'block';
      block: TimeBlock;
      startRel: number;
      endRel: number;
    }
  | {
      kind: 'gap';
      id: string;
      startTime: string;
      endTime: string;
      durationMinutes: number;
      startRel: number;
      endRel: number;
    };

export function VisualTimeline({
  plan,
  blocks,
  dateKey,
  nowMins,
  monthlyGoals = [],
  timerBlockId,
  onToggleStatus,
  onStartTimer,
  onEditBlock,
  onShiftBlock,
  onMoveBlockToTime,
  onAddAtSlot,
}: VisualTimelineProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTargetId, setDropTargetId] = useState<string | null>(null);

  const anchorWake = plan.wakeTime || '06:30';
  const wakeAbs = parseTimeToMinutes(anchorWake);
  const sleepRelRaw = parseTimeRelativeToDay(plan.sleepTime || '23:00', anchorWake);
  const sleepRel = sleepRelRaw > 0 ? sleepRelRaw : 16 * 60;

  const sortedBlocks = blocks
    .slice()
    .map((block) => {
      const seg = resolveBlockInterval(block, anchorWake);
      return { block, startRel: seg.start, endRel: seg.end };
    })
    .sort((a, b) => a.startRel - b.startRel);

  const items: TimelineItem[] = [];
  let cursor = 0;

  for (const entry of sortedBlocks) {
    if (entry.block.status !== 'deferred' && entry.startRel - cursor >= 20) {
      const gapMins = entry.startRel - cursor;
      const gapStartHHMM = formatMinutesToHHMM(wakeAbs + cursor);
      const gapEndHHMM = formatMinutesToHHMM(wakeAbs + entry.startRel);
      items.push({
        kind: 'gap',
        id: `gap-${cursor}-${entry.startRel}`,
        startTime: gapStartHHMM,
        endTime: gapEndHHMM,
        durationMinutes: gapMins,
        startRel: cursor,
        endRel: entry.startRel,
      });
    }

    items.push({
      kind: 'block',
      block: entry.block,
      startRel: entry.startRel,
      endRel: entry.endRel,
    });

    if (entry.block.status !== 'deferred') {
      cursor = Math.max(cursor, entry.endRel);
    }
  }

  if (sleepRel - cursor >= 20) {
    const gapMins = sleepRel - cursor;
    const gapStartHHMM = formatMinutesToHHMM(wakeAbs + cursor);
    const gapEndHHMM = formatMinutesToHHMM(wakeAbs + sleepRel);
    items.push({
      kind: 'gap',
      id: `gap-tail-${cursor}`,
      startTime: gapStartHHMM,
      endTime: gapEndHHMM,
      durationMinutes: gapMins,
      startRel: cursor,
      endRel: sleepRel,
    });
  }

  const isToday = dateKey === getTodayDateKey();
  const goalMap = new Map(monthlyGoals.map((g) => [g.id, g]));

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400 px-1">
        <span>
          نطاق اليوم: <span className="font-mono-nums font-semibold">{plan.wakeTime}</span> –{' '}
          <span className="font-mono-nums font-semibold">{plan.sleepTime}</span>
        </span>
        <span>اسحب أي كتلة إلى وقت فراغ أو اضغط على أي فجوة زمنية لإضافة مهمة</span>
      </div>

      {items.length === 0 ? (
        <div className="py-10 text-center space-y-3">
          <p className="text-sm text-slate-500">لا توجد كتل زمنية مطابقة للعرض الحالي.</p>
        </div>
      ) : (
        <div className="space-y-1.5">
          {items.map((item) => {
            if (item.kind === 'gap') {
              const isDropTarget = dropTargetId === item.id;
              return (
                <div
                  key={item.id}
                  onDragOver={(e) => {
                    if (!draggingId) return;
                    e.preventDefault();
                    setDropTargetId(item.id);
                  }}
                  onDragLeave={() => {
                    if (dropTargetId === item.id) setDropTargetId(null);
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const droppedId = e.dataTransfer.getData('text/plain') || draggingId;
                    setDraggingId(null);
                    setDropTargetId(null);
                    if (droppedId) {
                      onMoveBlockToTime(droppedId, item.startTime);
                    }
                  }}
                  className={`flex items-center gap-3 rounded-xl border border-dashed px-3 py-2 transition-colors ${
                    isDropTarget
                      ? 'border-emerald-500 bg-emerald-500/12 dark:border-[#14F1B8] dark:bg-[#14F1B8]/12'
                      : 'border-slate-300/75 dark:border-white/[0.10] hover:border-emerald-500/45 dark:hover:border-[#14F1B8]/45'
                  }`}
                >
                  <div className="w-14 shrink-0 font-mono-nums text-[11px] text-slate-500 dark:text-slate-400">
                    {item.startTime}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      const suggestedEndMins =
                        parseTimeToMinutes(item.startTime) + Math.min(50, item.durationMinutes);
                      onAddAtSlot(item.startTime, formatMinutesToHHMM(suggestedEndMins));
                    }}
                    className="flex-1 text-right text-xs text-slate-600 dark:text-slate-400 hover:text-emerald-700 dark:hover:text-[#14F1B8] flex items-center justify-between gap-2 min-h-[30px]"
                  >
                    <span className="flex items-center gap-1.5">
                      <Plus className="w-3.5 h-3.5 text-emerald-600 dark:text-[#14F1B8] shrink-0" />
                      <span>
                        فراغ متاح ({item.durationMinutes} د · {item.startTime}–{item.endTime}) — اضغط للإضافة
                      </span>
                    </span>
                    {isDropTarget && (
                      <span className="text-[11px] font-bold text-emerald-700 dark:text-[#14F1B8]">
                        أفلت هنا للجدولة
                      </span>
                    )}
                  </button>
                </div>
              );
            }

            const { block, startRel, endRel } = item;
            const isDone = block.status === 'completed';
            const isDeferred = block.status === 'deferred';
            const isCurrent = isToday && !isDone && !isDeferred && nowMins >= startRel && nowMins < endRel;
            const isRestOrBuffer = block.blockType === 'break' || block.blockType === 'buffer';
            const linkedGoal = block.linkedGoalId ? goalMap.get(block.linkedGoalId) : undefined;
            const isTimerActive = timerBlockId === block.id;

            const BlockIcon =
              block.blockType === 'break'
                ? Coffee
                : block.blockType === 'fixed'
                  ? Lock
                  : block.blockType === 'buffer'
                    ? Shield
                    : block.blockType === 'deep_work'
                      ? Zap
                      : Layers;

            const heightHintClass =
              block.durationMinutes >= 75
                ? 'py-4'
                : block.durationMinutes <= 20
                  ? 'py-2.5'
                  : 'py-3';

            return (
              <div key={block.id} className="space-y-1">
                {isCurrent && (
                  <div className="flex items-center gap-2 px-1 text-[11px] font-bold text-emerald-700 dark:text-[#14F1B8]">
                    <span className="font-mono-nums">{formatMinutesToHHMM(wakeAbs + nowMins)}</span>
                    <span className="flex-1 h-[2px] rounded-full bg-emerald-500 dark:bg-[#14F1B8]" />
                    <span>الوقت الحالي</span>
                  </div>
                )}

                <div
                  draggable={block.blockType !== 'fixed'}
                  onDragStart={(e) => {
                    if (block.blockType === 'fixed') return;
                    setDraggingId(block.id);
                    e.dataTransfer.setData('text/plain', block.id);
                    e.dataTransfer.effectAllowed = 'move';
                  }}
                  onDragEnd={() => {
                    setDraggingId(null);
                    setDropTargetId(null);
                  }}
                  className={`flex items-stretch gap-2.5 sm:gap-3 rounded-2xl px-3 ${heightHintClass} transition-colors ${
                    draggingId === block.id
                      ? 'opacity-50 ring-1 ring-emerald-500/50'
                      : isDone
                        ? 'opacity-55 studio-well'
                        : isCurrent
                          ? 'bg-emerald-500/[0.09] dark:bg-[#14F1B8]/[0.10] ring-1 ring-inset ring-emerald-500/40 dark:ring-[#14F1B8]/45'
                          : isRestOrBuffer
                            ? 'bg-sky-500/[0.05] dark:bg-[#38BDF8]/[0.05] border border-sky-500/20'
                            : 'studio-well hover:border-slate-300 dark:hover:border-white/20'
                  }`}
                >
                  <div className="flex flex-col items-center justify-between w-14 shrink-0 font-mono-nums text-xs">
                    <span className="font-bold text-slate-900 dark:text-white">{block.startTime}</span>
                    <span className="text-[10px] text-slate-500 dark:text-slate-400">
                      {block.durationMinutes} د
                    </span>
                    <span className="text-[11px] text-slate-500 dark:text-slate-400">{block.endTime}</span>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    {block.blockType !== 'fixed' && (
                      <span
                        title="اسحب لتغيير الموعد"
                        className="hidden sm:flex text-slate-400 dark:text-slate-500 cursor-grab active:cursor-grabbing p-1"
                      >
                        <GripVertical className="w-3.5 h-3.5" />
                      </span>
                    )}
                    <button
                      type="button"
                      onClick={() => onToggleStatus(block.id)}
                      aria-label={isDone ? 'إلغاء الإنجاز' : 'تعليم كمنجز'}
                      className={`min-h-[34px] min-w-[34px] rounded-full flex items-center justify-center transition-all ${
                        isDone
                          ? 'bg-emerald-600 dark:bg-[#14F1B8] text-white dark:text-[#03130F]'
                          : 'bg-white dark:bg-[#060913] border border-slate-300 dark:border-white/20 text-slate-500 dark:text-slate-300 hover:border-emerald-600 dark:hover:border-[#14F1B8]'
                      }`}
                    >
                      {isDone ? <Check className="w-4 h-4 stroke-[2.5]" /> : <BlockIcon className="w-3.5 h-3.5" />}
                    </button>
                  </div>

                  <div className="flex-1 min-w-0 flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0 space-y-0.5">
                      <div
                        className={`text-sm font-bold leading-snug truncate ${
                          isDone ? 'line-through text-slate-400 dark:text-slate-500' : 'text-slate-900 dark:text-white'
                        }`}
                      >
                        {block.title}
                      </div>
                      <div className="text-[11px] text-slate-600 dark:text-slate-400 flex flex-wrap items-center gap-x-1.5">
                        <span>{BLOCK_TYPE_LABELS[block.blockType]}</span>
                        <span aria-hidden="true">·</span>
                        <span>{CATEGORY_LABELS[block.category]}</span>
                        {block.cognitiveLoad && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{COGNITIVE_LOAD_LABELS[block.cognitiveLoad]}</span>
                          </>
                        )}
                        {linkedGoal && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-emerald-700 dark:text-[#14F1B8] font-medium">
                              هدف: {linkedGoal.title}
                            </span>
                          </>
                        )}
                        {isDeferred && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="text-amber-600 dark:text-[#FBBF24] font-semibold">مؤجّل</span>
                          </>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      {block.blockType !== 'fixed' && !isDone && (
                        <>
                          <button
                            type="button"
                            onClick={() => onShiftBlock(block.id, -15)}
                            title="تقديم 15 دقيقة"
                            className="min-h-[34px] px-2 rounded-lg studio-panel-quiet text-[11px] font-mono-nums text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-[#14F1B8]"
                          >
                            -15د
                          </button>
                          <button
                            type="button"
                            onClick={() => onShiftBlock(block.id, 15)}
                            title="تأخير 15 دقيقة"
                            className="min-h-[34px] px-2 rounded-lg studio-panel-quiet text-[11px] font-mono-nums text-slate-600 dark:text-slate-300 hover:text-emerald-700 dark:hover:text-[#14F1B8]"
                          >
                            +15د
                          </button>
                        </>
                      )}

                      {!isDone && block.blockType !== 'buffer' && (
                        <button
                          type="button"
                          onClick={() => onStartTimer(block)}
                          aria-label="بدء المؤقت"
                          className={`min-h-[34px] min-w-[34px] rounded-lg flex items-center justify-center border transition-colors ${
                            isTimerActive
                              ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-[#14F1B8]'
                              : 'studio-panel-quiet text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-[#14F1B8]'
                          }`}
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <button
                        type="button"
                        onClick={() => onEditBlock(block)}
                        aria-label="تعديل الكتلة"
                        className="min-h-[34px] min-w-[34px] rounded-lg studio-panel-quiet text-slate-600 dark:text-slate-300 hover:text-slate-950 dark:hover:text-white flex items-center justify-center"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
