import { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookOpen,
  CalendarPlus,
  Check,
  CheckCircle2,
  Copy,
  GraduationCap,
  Link2,
  Loader2,
  LogOut,
  MessageSquareText,
  Plus,
  Search,
  Send,
  ShieldCheck,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import {
  createClassroom,
  createClassroomAssignment,
  deleteClassroomAssignment,
  joinClassroomWithConsent,
  leaveClassroom,
  lookupClassroom,
  saveTeacherFeedback,
  subscribeClassroomActivityLogs,
  subscribeClassroomAssignments,
  subscribeClassroomMembers,
  subscribeMyClassrooms,
  subscribeStudentOwnActivityLogs,
  toggleClassroomActive,
} from '../services/firestoreService';
import type {
  Classroom,
  ClassroomActivityLog,
  ClassroomAssignment,
  ClassroomMember,
  DailyPlan,
  TaskCategory,
  UserProfile,
} from '../types';
import { CATEGORY_LABELS, formatArabicDateLabel } from '../utils/labels';

interface ClassroomViewProps {
  uid: string;
  profile: UserProfile;
  currentPlan: DailyPlan | null;
  dateKey: string;
  initialJoinCode?: string;
  onAddAssignmentToPlan?: (assignment: ClassroomAssignment) => Promise<void>;
}

export function ClassroomView({
  uid,
  profile,
  currentPlan,
  dateKey,
  initialJoinCode = '',
  onAddAssignmentToPlan,
}: ClassroomViewProps) {
  // Teacher state
  const [myClassrooms, setMyClassrooms] = useState<Classroom[]>([]);
  const [selectedClassId, setSelectedClassId] = useState<string>('');
  const [members, setMembers] = useState<ClassroomMember[]>([]);
  const [logs, setLogs] = useState<ClassroomActivityLog[]>([]);
  const [teacherAssignments, setTeacherAssignments] = useState<ClassroomAssignment[]>([]);
  const [newClassTitle, setNewClassTitle] = useState('');
  const [newClassCode, setNewClassCode] = useState('');
  const [creatingClass, setCreatingClass] = useState(false);
  const [teacherError, setTeacherError] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [studentFilter, setStudentFilter] = useState('');
  const [expandedStudentId, setExpandedStudentId] = useState<string | null>(null);

  // Teacher feedback & assignment form state
  const [feedbackDrafts, setFeedbackDrafts] = useState<Record<string, string>>({});
  const [savingFeedbackId, setSavingFeedbackId] = useState<string | null>(null);
  const [asgTitle, setAsgTitle] = useState('');
  const [asgDesc, setAsgDesc] = useState('');
  const [asgCategory, setAsgCategory] = useState<TaskCategory>('work_study');
  const [asgMinutes, setAsgMinutes] = useState(45);
  const [asgDueDate, setAsgDueDate] = useState(dateKey);
  const [creatingAsg, setCreatingAsg] = useState(false);

  // Student join & enrolled state
  const [joinCodeInput, setJoinCodeInput] = useState(initialJoinCode);
  const [foundClassroom, setFoundClassroom] = useState<Classroom | null>(null);
  const [consentChecked, setConsentChecked] = useState(false);
  const [lookingUp, setLookingUp] = useState(false);
  const [joining, setJoining] = useState(false);
  const [leaving, setLeaving] = useState(false);
  const [studentError, setStudentError] = useState<string | null>(null);
  const [studentSuccess, setStudentSuccess] = useState<string | null>(null);
  const [studentOwnLogs, setStudentOwnLogs] = useState<ClassroomActivityLog[]>([]);
  const [studentAssignments, setStudentAssignments] = useState<ClassroomAssignment[]>([]);
  const [addingAsgId, setAddingAsgId] = useState<string | null>(null);
  const [addedAsgIds, setAddedAsgIds] = useState<Record<string, boolean>>({});

  useEffect(() => {
    if (initialJoinCode) {
      setJoinCodeInput(initialJoinCode);
    }
  }, [initialJoinCode]);

  useEffect(() => {
    return subscribeMyClassrooms(
      uid,
      (list) => {
        setMyClassrooms(list);
        if (list.length > 0 && !selectedClassId) {
          setSelectedClassId(list[0].id);
        }
      },
      (err) => setTeacherError(err.message)
    );
  }, [uid, selectedClassId]);

  const activeClassroom = useMemo(
    () => myClassrooms.find((c) => c.id === selectedClassId) || myClassrooms[0] || null,
    [myClassrooms, selectedClassId]
  );

  useEffect(() => {
    setAsgDueDate(dateKey);
  }, [dateKey]);

  useEffect(() => {
    if (!activeClassroom) {
      setMembers([]);
      setLogs([]);
      setTeacherAssignments([]);
      return;
    }
    const unsubMembers = subscribeClassroomMembers(
      activeClassroom.id,
      uid,
      setMembers,
      (err) => setTeacherError(err.message)
    );
    const unsubLogs = subscribeClassroomActivityLogs(
      activeClassroom.id,
      uid,
      setLogs,
      (err) => setTeacherError(err.message)
    );
    const unsubAssignments = subscribeClassroomAssignments(
      activeClassroom.id,
      setTeacherAssignments,
      (err) => setTeacherError(err.message)
    );
    return () => {
      unsubMembers();
      unsubLogs();
      unsubAssignments();
    };
  }, [activeClassroom?.id, uid]);

  useEffect(() => {
    if (!profile.enrolledClassId) {
      setStudentOwnLogs([]);
      setStudentAssignments([]);
      return;
    }
    const unsubOwnLogs = subscribeStudentOwnActivityLogs(
      profile.enrolledClassId,
      uid,
      (list) => setStudentOwnLogs(list),
      () => {}
    );
    const unsubStudentAsg = subscribeClassroomAssignments(
      profile.enrolledClassId,
      (list) => setStudentAssignments(list),
      () => {}
    );
    return () => {
      unsubOwnLogs();
      unsubStudentAsg();
    };
  }, [profile.enrolledClassId, uid]);

  async function handleCreateClassroom(e: React.FormEvent) {
    e.preventDefault();
    if (!newClassTitle.trim() || creatingClass) return;
    setCreatingClass(true);
    setTeacherError(null);
    try {
      const created = await createClassroom(
        uid,
        profile.displayName,
        newClassTitle.trim(),
        newClassCode.trim() || undefined
      );
      setSelectedClassId(created.id);
      setNewClassTitle('');
      setNewClassCode('');
    } catch (err) {
      setTeacherError(err instanceof Error ? err.message : 'تعذّر إنشاء الصف الدراسي.');
    } finally {
      setCreatingClass(false);
    }
  }

  async function handleLookupClass(e: React.FormEvent) {
    e.preventDefault();
    const code = joinCodeInput.trim().toUpperCase();
    if (!code || lookingUp) return;
    setLookingUp(true);
    setStudentError(null);
    setStudentSuccess(null);
    setFoundClassroom(null);
    setConsentChecked(false);
    try {
      const cls = await lookupClassroom(code);
      if (!cls) {
        setStudentError('لم يتم العثور على صف بهذا الرمز، تأكد من الرمز وحاول مرة أخرى.');
      } else if (!cls.isActive) {
        setStudentError('هذا الصف متوقف حالياً عن استقبال انضمامات جديدة.');
      } else {
        setFoundClassroom(cls);
      }
    } catch (err) {
      setStudentError(err instanceof Error ? err.message : 'تعذّر البحث عن الصف.');
    } finally {
      setLookingUp(false);
    }
  }

  async function handleConfirmJoin() {
    if (!foundClassroom || !consentChecked || joining) return;
    setJoining(true);
    setStudentError(null);
    try {
      const completed = currentPlan
        ? currentPlan.blocks.filter((b) => b.status === 'completed').length
        : 0;
      const total = currentPlan ? currentPlan.blocks.length : 0;
      await joinClassroomWithConsent({
        classCode: foundClassroom.id,
        studentId: uid,
        studentName: profile.displayName,
        completedBlocks: completed,
        totalBlocks: total,
        dateKey,
      });
      setFoundClassroom(null);
      setJoinCodeInput('');
      setConsentChecked(false);
      setStudentSuccess(`تم انضمامك بنجاح إلى صف "${foundClassroom.title}".`);
    } catch (err) {
      setStudentError(err instanceof Error ? err.message : 'تعذّر الانضمام للصف.');
    } finally {
      setJoining(false);
    }
  }

  async function handleLeaveClass() {
    if (!profile.enrolledClassId || leaving) return;
    setLeaving(true);
    setStudentError(null);
    setStudentSuccess(null);
    try {
      await leaveClassroom(profile.enrolledClassId, uid);
      setStudentSuccess('تمت مغادرة الصف الدراسي وإيقاف مشاركة المحادثات مع المعلم.');
    } catch (err) {
      setStudentError(err instanceof Error ? err.message : 'تعذّر مغادرة الصف.');
    } finally {
      setLeaving(false);
    }
  }

  async function copyText(key: string, text: string) {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Ignore clipboard error
    }
  }

  async function handleSendTeacherFeedback(log: ClassroomActivityLog) {
    if (!activeClassroom) return;
    const draft = (feedbackDrafts[log.id] ?? log.teacherFeedback ?? '').trim();
    if (!draft || savingFeedbackId) return;
    setSavingFeedbackId(log.id);
    setTeacherError(null);
    try {
      await saveTeacherFeedback(activeClassroom.id, log.id, draft);
      setFeedbackDrafts((prev) => {
        const next = { ...prev };
        delete next[log.id];
        return next;
      });
    } catch (err) {
      setTeacherError(err instanceof Error ? err.message : 'تعذّر إرسال التوجيه للطالب.');
    } finally {
      setSavingFeedbackId(null);
    }
  }

  async function handleCreateAssignment(e: React.FormEvent) {
    e.preventDefault();
    if (!activeClassroom || !asgTitle.trim() || creatingAsg) return;
    setCreatingAsg(true);
    setTeacherError(null);
    try {
      await createClassroomAssignment({
        classId: activeClassroom.id,
        teacherId: uid,
        title: asgTitle.trim(),
        description: asgDesc.trim(),
        category: asgCategory,
        estimatedMinutes: asgMinutes,
        dueDateKey: asgDueDate || dateKey,
      });
      setAsgTitle('');
      setAsgDesc('');
    } catch (err) {
      setTeacherError(err instanceof Error ? err.message : 'تعذّر نشر الواجب الصفي.');
    } finally {
      setCreatingAsg(false);
    }
  }

  async function handleStudentAddAssignment(asg: ClassroomAssignment) {
    if (!onAddAssignmentToPlan || addingAsgId) return;
    setAddingAsgId(asg.id);
    setStudentError(null);
    try {
      await onAddAssignmentToPlan(asg);
      setAddedAsgIds((prev) => ({ ...prev, [asg.id]: true }));
      setStudentSuccess(`تمت إضافة "${asg.title}" إلى جدولك في أقرب فترة فراغ متاحة.`);
    } catch (err) {
      setStudentError(err instanceof Error ? err.message : 'تعذّر إضافة الواجب لجدولك.');
    } finally {
      setAddingAsgId(null);
    }
  }

  // Group activity logs under each enrolled student (and include logs even if member left)
  const groupedStudents = useMemo(() => {
    const map = new Map<
      string,
      {
        studentId: string;
        studentName: string;
        member?: ClassroomMember;
        logs: ClassroomActivityLog[];
      }
    >();

    for (const m of members) {
      map.set(m.studentId, {
        studentId: m.studentId,
        studentName: m.studentName,
        member: m,
        logs: [],
      });
    }

    for (const log of logs) {
      const existing = map.get(log.studentId);
      if (existing) {
        existing.logs.push(log);
      } else {
        map.set(log.studentId, {
          studentId: log.studentId,
          studentName: log.studentName,
          logs: [log],
        });
      }
    }

    const q = studentFilter.trim().toLowerCase();
    return Array.from(map.values()).filter((entry) =>
      q ? entry.studentName.toLowerCase().includes(q) : true
    );
  }, [members, logs, studentFilter]);

  const inviteUrl = activeClassroom
    ? `${window.location.origin}/?join=${encodeURIComponent(activeClassroom.id)}`
    : '';

  return (
    <div className="space-y-6">
      {/* Header Banner */}
      <div className="studio-panel rounded-3xl p-5 sm:p-6 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="w-11 h-11 rounded-2xl bg-emerald-500/12 dark:bg-[#14F1B8]/14 border border-emerald-500/30 dark:border-[#14F1B8]/35 flex items-center justify-center shrink-0">
            <GraduationCap className="w-5 h-5 text-emerald-700 dark:text-[#14F1B8]" />
          </div>
          <div className="min-w-0">
            <h1 className="text-xl sm:text-2xl font-bold text-slate-900 dark:text-white">
              الصف الدراسي والمتابعة التعليمية
            </h1>
            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 mt-0.5">
              انضم إلى صف معلمك بموافقتك الشفافة، أو أنشئ صفاً لمتابعة أسئلة طلابك ونصائح الكابتن وتنفيذهم للمهام.
            </p>
          </div>
        </div>
      </div>

      {/* Student Enrollment / Consent Card */}
      <div className="studio-panel rounded-3xl p-5 sm:p-6 space-y-4">
        <div className="flex items-center gap-2 text-sm font-bold text-slate-900 dark:text-white">
          <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
          <span>حالة اشتراكك كطالب (مشاركة شفافة بموافقتك)</span>
        </div>

        {studentError && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{studentError}</span>
          </div>
        )}

        {studentSuccess && (
          <div className="rounded-2xl bg-emerald-500/10 dark:bg-[#14F1B8]/10 border border-emerald-500/35 px-4 py-3 flex items-center gap-2 text-xs text-emerald-700 dark:text-[#14F1B8]">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>{studentSuccess}</span>
          </div>
        )}

        {profile.enrolledClassId ? (
          <div className="space-y-4">
            <div className="studio-well rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
              <div className="space-y-1.5 min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    أنت منضم حالياً إلى: {profile.enrolledClassName || profile.enrolledClassId}
                  </span>
                  <span className="font-mono-nums text-xs px-2 py-0.5 rounded-md bg-emerald-500/12 text-emerald-700 dark:text-[#14F1B8] font-bold">
                    {profile.enrolledClassId}
                  </span>
                </div>
                <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                  بموافقتك، يتم حفظ أسئلتك وصياغاتك في كابتن AI، النصائح التي يعرضها لك الكابتن، ونسبة تنفيذك للمهام تحت اسمك ({profile.displayName}) ليراجعها معلمك. يمكنك المغادرة في أي لحظة.
                </p>
              </div>
              <button
                type="button"
                disabled={leaving}
                onClick={handleLeaveClass}
                className="min-h-[42px] px-4 py-2 rounded-xl studio-panel-quiet text-amber-700 dark:text-[#FBBF24] hover:border-amber-500/45 text-xs font-bold flex items-center gap-1.5 shrink-0"
              >
                {leaving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <LogOut className="w-3.5 h-3.5" />}
                <span>مغادرة الصف</span>
              </button>
            </div>

            {/* Student: Teacher Direct Feedbacks */}
            {studentOwnLogs.some((l) => Boolean(l.teacherFeedback)) && (
              <div className="rounded-2xl bg-sky-500/[0.07] dark:bg-[#38BDF8]/[0.07] border border-sky-500/25 p-4 space-y-2.5">
                <div className="flex items-center gap-2 text-xs font-bold text-sky-700 dark:text-[#38BDF8]">
                  <MessageSquareText className="w-4 h-4 shrink-0" />
                  <span>توجيهات وتعليقات معلمك لك</span>
                </div>
                <div className="space-y-2">
                  {studentOwnLogs
                    .filter((l) => Boolean(l.teacherFeedback))
                    .map((l) => (
                      <div key={l.id} className="studio-panel-quiet rounded-xl p-3 space-y-1">
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
                          على استفسارك ({formatArabicDateLabel(l.dateKey)}): «{l.promptText}»
                        </div>
                        <div className="text-xs sm:text-[13px] font-medium text-slate-900 dark:text-white whitespace-pre-wrap leading-relaxed">
                          {l.teacherFeedback}
                        </div>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Student: Shared Classroom Assignments */}
            {studentAssignments.length > 0 && (
              <div className="studio-panel-quiet rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
                    <span>الواجبات والمهام المنشورة من معلمك</span>
                  </span>
                  <span className="font-mono-nums text-slate-500">{studentAssignments.length}</span>
                </div>
                <div className="space-y-2">
                  {studentAssignments.map((asg) => {
                    const added = addedAsgIds[asg.id];
                    const busy = addingAsgId === asg.id;
                    return (
                      <div
                        key={asg.id}
                        className="studio-well rounded-xl px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white">
                            {asg.title}
                          </div>
                          <div className="text-[11px] font-mono-nums text-slate-500 dark:text-slate-400">
                            {CATEGORY_LABELS[asg.category]} · {asg.estimatedMinutes} د · الاستحقاق {formatArabicDateLabel(asg.dueDateKey)}
                          </div>
                          {asg.description && (
                            <p className="text-xs text-slate-600 dark:text-slate-300 pt-0.5">
                              {asg.description}
                            </p>
                          )}
                        </div>
                        {onAddAssignmentToPlan && (
                          <button
                            type="button"
                            disabled={busy || added}
                            onClick={() => handleStudentAddAssignment(asg)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/12 border border-emerald-500/35 text-emerald-700 dark:text-[#14F1B8] disabled:opacity-55 text-xs font-bold flex items-center gap-1.5 shrink-0"
                          >
                            {busy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : added ? (
                              <Check className="w-3.5 h-3.5" />
                            ) : (
                              <CalendarPlus className="w-3.5 h-3.5" />
                            )}
                            <span>{added ? 'أُضيف للجدول' : 'أضف لجدول اليوم'}</span>
                          </button>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-4">
            <form onSubmit={handleLookupClass} className="flex flex-wrap items-center gap-2.5">
              <input
                type="text"
                value={joinCodeInput}
                onChange={(e) => setJoinCodeInput(e.target.value.toUpperCase())}
                placeholder="أدخل رمز الصف من المعلم (مثل MAMO-2026)"
                className="flex-1 min-w-[220px] min-h-[44px] studio-well rounded-xl px-4 text-sm font-mono-nums text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500/50"
              />
              <button
                type="submit"
                disabled={lookingUp || !joinCodeInput.trim()}
                className="min-h-[44px] px-5 py-2 rounded-xl studio-cta font-bold text-xs disabled:opacity-50 flex items-center gap-1.5"
              >
                {lookingUp ? <Loader2 className="w-4 h-4 animate-spin" /> : <Search className="w-4 h-4" />}
                <span>تحقق من رمز الصف</span>
              </button>
            </form>

            {foundClassroom && (
              <div className="rounded-2xl bg-emerald-500/[0.07] dark:bg-[#14F1B8]/[0.07] border border-emerald-500/35 p-4 space-y-3">
                <div className="space-y-1">
                  <div className="text-sm font-bold text-slate-900 dark:text-white">
                    {foundClassroom.title} · المعلم: {foundClassroom.teacherName}
                  </div>
                  <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                    تنبيه واضح قبل الانضمام: عند موافقتك، سيتم حفظ محادثاتك مع المساعد الذكي (كابتن AI)، النصائح المقدمة لك، وحالة تطبيقك للمهام تحت اسمك (<span className="font-bold">{profile.displayName}</span>) ليتمكن معلمك من متابعتك وتوجيهك.
                  </p>
                </div>

                <label className="flex items-start gap-2.5 text-xs text-slate-800 dark:text-slate-200 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={consentChecked}
                    onChange={(e) => setConsentChecked(e.target.checked)}
                    className="mt-0.5 rounded accent-emerald-600"
                  />
                  <span>
                    أوافق على حفظ محادثاتي مع المساعد الذكي وعرضها مع تقدمي في المهام للمعلم تحت اسمي.
                  </span>
                </label>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={!consentChecked || joining}
                    onClick={handleConfirmJoin}
                    className="min-h-[40px] px-4 py-2 rounded-xl studio-cta font-bold text-xs disabled:opacity-50 flex items-center gap-1.5"
                  >
                    {joining ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Check className="w-3.5 h-3.5" />}
                    <span>تأكيد الانضمام للصف</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setFoundClassroom(null);
                      setConsentChecked(false);
                    }}
                    className="min-h-[40px] px-4 py-2 rounded-xl studio-well text-xs font-semibold text-slate-600 dark:text-slate-300"
                  >
                    إلغاء
                  </button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Teacher Dashboard Section */}
      <div className="studio-panel rounded-3xl p-5 sm:p-6 space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <Users className="w-5 h-5 text-sky-600 dark:text-[#38BDF8]" />
            <h2 className="text-lg font-bold text-slate-900 dark:text-white">
              لوحة المعلم — متابعة الطلاب وتطبيقهم للنصائح
            </h2>
          </div>

          {myClassrooms.length > 0 && (
            <div className="flex items-center gap-2">
              <select
                value={activeClassroom?.id || ''}
                onChange={(e) => setSelectedClassId(e.target.value)}
                className="min-h-[40px] studio-well rounded-xl px-3 text-xs font-semibold text-slate-900 dark:text-white"
              >
                {myClassrooms.map((cls) => (
                  <option key={cls.id} value={cls.id}>
                    {cls.title} ({cls.id})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {teacherError && (
          <div className="rounded-2xl bg-rose-500/10 border border-rose-500/30 px-4 py-3 text-xs text-rose-700 dark:text-rose-300">
            {teacherError}
          </div>
        )}

        {/* Create Classroom Form */}
        <form onSubmit={handleCreateClassroom} className="studio-well rounded-2xl p-4 space-y-3">
          <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
            إنشاء صف دراسي جديد لطلابك
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5">
            <input
              type="text"
              value={newClassTitle}
              onChange={(e) => setNewClassTitle(e.target.value)}
              placeholder="اسم الصف (مثلاً: دورة البرمجة — المجموعة أ)"
              className="sm:col-span-6 min-h-[42px] studio-panel-quiet rounded-xl px-3.5 text-sm text-slate-900 dark:text-white placeholder:text-slate-400"
            />
            <input
              type="text"
              value={newClassCode}
              onChange={(e) => setNewClassCode(e.target.value.toUpperCase())}
              placeholder="رمز مخصص (اختياري، مثل MAMO-1)"
              className="sm:col-span-4 min-h-[42px] studio-panel-quiet rounded-xl px-3.5 text-sm font-mono-nums text-slate-900 dark:text-white placeholder:text-slate-400"
            />
            <button
              type="submit"
              disabled={creatingClass || !newClassTitle.trim()}
              className="sm:col-span-2 min-h-[42px] px-4 rounded-xl studio-cta font-bold text-xs disabled:opacity-50 flex items-center justify-center gap-1.5"
            >
              {creatingClass ? <Loader2 className="w-4 h-4 animate-spin" /> : <Plus className="w-4 h-4" />}
              <span>إنشاء</span>
            </button>
          </div>
        </form>

        {activeClassroom && (
          <div className="space-y-4">
            {/* Active Class Share Bar */}
            <div className="studio-panel-quiet rounded-2xl p-4 flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-sm font-bold text-slate-900 dark:text-white">
                    {activeClassroom.title}
                  </span>
                  <span className="font-mono-nums text-xs px-2 py-0.5 rounded-md bg-sky-500/12 text-sky-700 dark:text-[#38BDF8] font-bold">
                    الرمز: {activeClassroom.id}
                  </span>
                  <span className="text-xs text-slate-500 dark:text-slate-400">
                    · {members.length} طالب · {logs.length} استفسار مسجّل
                  </span>
                </div>
                <div className="text-xs text-slate-600 dark:text-slate-400">
                  شارك الرمز أو رابط الدعوة مع طلابك ليظهر لك كل طالب وسجلاته وتطبيقه للمهام.
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText('code', activeClassroom.id)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl studio-well text-xs font-semibold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"
                >
                  {copiedKey === 'code' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'code' ? 'تم نسخ الرمز' : 'نسخ الرمز'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => copyText('link', inviteUrl)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl studio-well text-xs font-semibold text-sky-700 dark:text-[#38BDF8] flex items-center gap-1.5"
                >
                  {copiedKey === 'link' ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Link2 className="w-3.5 h-3.5" />}
                  <span>{copiedKey === 'link' ? 'تم نسخ الرابط' : 'نسخ رابط الانضمام'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => toggleClassroomActive(activeClassroom, !activeClassroom.isActive)}
                  className="min-h-[38px] px-3 py-1.5 rounded-xl studio-well text-xs font-semibold text-slate-700 dark:text-slate-300"
                >
                  {activeClassroom.isActive ? 'إيقاف الانضمام' : 'تفعيل الصف'}
                </button>
              </div>
            </div>

            {/* Teacher: Classroom Assignments Publisher */}
            <div className="studio-well rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-bold text-slate-800 dark:text-slate-100">
                  <BookOpen className="w-4 h-4 text-emerald-600 dark:text-[#14F1B8]" />
                  <span>المهام والواجبات الصفية (إرسال مباشر لجدول الطلاب)</span>
                </div>
                <span className="font-mono-nums text-[11px] text-slate-500">
                  {teacherAssignments.length} مهمة منشورة
                </span>
              </div>

              <form onSubmit={handleCreateAssignment} className="grid grid-cols-1 sm:grid-cols-12 gap-2">
                <input
                  type="text"
                  value={asgTitle}
                  onChange={(e) => setAsgTitle(e.target.value)}
                  placeholder="عنوان الواجب أو المهمة (مثل: حل تمارين الخوارزميات 1–5)"
                  className="sm:col-span-5 min-h-[40px] studio-panel-quiet rounded-xl px-3 text-xs sm:text-sm text-slate-900 dark:text-white"
                />
                <select
                  value={asgCategory}
                  onChange={(e) => setAsgCategory(e.target.value as TaskCategory)}
                  className="sm:col-span-2 min-h-[40px] studio-panel-quiet rounded-xl px-2.5 text-xs text-slate-800 dark:text-slate-200"
                >
                  {Object.entries(CATEGORY_LABELS).map(([k, lbl]) => (
                    <option key={k} value={k}>
                      {lbl}
                    </option>
                  ))}
                </select>
                <select
                  value={asgMinutes}
                  onChange={(e) => setAsgMinutes(Number(e.target.value))}
                  className="sm:col-span-2 min-h-[40px] studio-panel-quiet rounded-xl px-2.5 text-xs font-mono-nums text-slate-800 dark:text-slate-200"
                >
                  <option value={20}>20 دقيقة</option>
                  <option value={30}>30 دقيقة</option>
                  <option value={45}>45 دقيقة</option>
                  <option value={60}>60 دقيقة</option>
                  <option value={90}>90 دقيقة</option>
                </select>
                <input
                  type="date"
                  value={asgDueDate}
                  onChange={(e) => setAsgDueDate(e.target.value)}
                  className="sm:col-span-3 min-h-[40px] studio-panel-quiet rounded-xl px-2.5 text-xs font-mono-nums text-slate-800 dark:text-slate-200"
                />
                <input
                  type="text"
                  value={asgDesc}
                  onChange={(e) => setAsgDesc(e.target.value)}
                  placeholder="ملاحظات أو تعليمات إضافية للطلاب (اختياري)"
                  className="sm:col-span-10 min-h-[38px] studio-panel-quiet rounded-xl px-3 text-xs text-slate-800 dark:text-slate-200"
                />
                <button
                  type="submit"
                  disabled={creatingAsg || !asgTitle.trim()}
                  className="sm:col-span-2 min-h-[38px] px-3 rounded-xl studio-cta font-bold text-xs disabled:opacity-50 flex items-center justify-center gap-1.5"
                >
                  {creatingAsg ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Plus className="w-3.5 h-3.5" />}
                  <span>نشر</span>
                </button>
              </form>

              {teacherAssignments.length > 0 && (
                <div className="divide-y divide-slate-200/70 dark:divide-white/[0.06]">
                  {teacherAssignments.map((asg) => (
                    <div
                      key={asg.id}
                      className="py-2.5 flex items-center justify-between gap-3 text-xs"
                    >
                      <div className="min-w-0">
                        <span className="font-bold text-slate-900 dark:text-white">
                          {asg.title}
                        </span>
                        <span className="mx-1.5 text-slate-400">·</span>
                        <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                          {CATEGORY_LABELS[asg.category]} · {asg.estimatedMinutes} د · {asg.dueDateKey}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => deleteClassroomAssignment(activeClassroom.id, asg.id)}
                        aria-label="حذف الواجب"
                        className="p-1.5 rounded-lg text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Filter Students */}
            <div className="flex items-center gap-2">
              <Search className="w-4 h-4 text-slate-400 shrink-0" />
              <input
                type="text"
                value={studentFilter}
                onChange={(e) => setStudentFilter(e.target.value)}
                placeholder="ابحث باسم الطالب..."
                className="flex-1 min-h-[40px] studio-well rounded-xl px-3.5 text-xs sm:text-sm text-slate-900 dark:text-white placeholder:text-slate-400"
              />
            </div>

            {/* Students & Grouped Activity Logs */}
            {groupedStudents.length === 0 ? (
              <div className="studio-well rounded-2xl p-6 text-center text-xs sm:text-sm text-slate-500 dark:text-slate-400">
                لم ينضم طلاب لهذا الصف بعد. شاركهم الرمز <span className="font-mono-nums font-bold">{activeClassroom.id}</span> ليظهر نشاطهم هنا.
              </div>
            ) : (
              <div className="space-y-3">
                {groupedStudents.map((student) => {
                  const isExpanded =
                    expandedStudentId === student.studentId || groupedStudents.length <= 3;
                  const completionRate = student.member?.latestCompletionRate ?? 0;
                  const completedBlocks = student.member?.latestCompletedBlocks ?? 0;
                  const totalBlocks = student.member?.latestTotalBlocks ?? 0;

                  return (
                    <div
                      key={student.studentId}
                      className="studio-well rounded-2xl overflow-hidden"
                    >
                      <button
                        type="button"
                        onClick={() =>
                          setExpandedStudentId((prev) =>
                            prev === student.studentId ? null : student.studentId
                          )
                        }
                        className="w-full text-right px-4 py-3.5 flex flex-wrap items-center justify-between gap-3 hover:bg-slate-900/[0.03] dark:hover:bg-white/[0.03] transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-sky-500/12 dark:bg-[#38BDF8]/14 text-sky-700 dark:text-[#38BDF8] font-bold text-sm flex items-center justify-center shrink-0">
                            {student.studentName.slice(0, 1)}
                          </div>
                          <div className="min-w-0">
                            <div className="text-sm font-bold text-slate-900 dark:text-white truncate">
                              {student.studentName}
                            </div>
                            <div className="text-xs text-slate-500 dark:text-slate-400 font-mono-nums">
                              {student.logs.length} استفسار مسجّل
                              {student.member && (
                                <> · خطة {formatArabicDateLabel(student.member.lastPlanDateKey)}</>
                              )}
                            </div>
                          </div>
                        </div>

                        {student.member && (
                          <div className="flex items-center gap-2.5 shrink-0">
                            <span className="text-xs font-mono-nums font-semibold text-slate-600 dark:text-slate-300">
                              إنجاز الجدول: {completedBlocks}/{totalBlocks}
                            </span>
                            <span
                              className={`text-xs font-mono-nums font-bold px-2.5 py-1 rounded-lg ${
                                completionRate >= 70
                                  ? 'bg-emerald-500/12 text-emerald-700 dark:text-[#14F1B8]'
                                  : completionRate >= 30
                                    ? 'bg-sky-500/12 text-sky-700 dark:text-[#38BDF8]'
                                    : 'bg-amber-500/12 text-amber-700 dark:text-[#FBBF24]'
                              }`}
                            >
                              {completionRate}%
                            </span>
                          </div>
                        )}
                      </button>

                      {isExpanded && (
                        <div className="px-4 pb-4 pt-2 border-t border-slate-200/70 dark:border-white/[0.06] space-y-3">
                          {student.logs.length === 0 ? (
                            <p className="text-xs text-slate-500 dark:text-slate-400 py-2">
                              انضم الطالب مؤخراً ولم يرسل استفسارات عبر كابتن AI بعد.
                            </p>
                          ) : (
                            student.logs.map((log) => {
                              const hasTracked = log.totalSuggestedCount > 0;
                              const fullyApplied =
                                hasTracked && log.appliedCount >= log.totalSuggestedCount;
                              const partiallyApplied = hasTracked && log.appliedCount > 0;

                              return (
                                <div
                                  key={log.id}
                                  className="studio-panel-quiet rounded-xl p-3.5 space-y-2.5"
                                >
                                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                                    <span className="font-mono-nums text-slate-500 dark:text-slate-400">
                                      {formatArabicDateLabel(log.dateKey)} · {log.dateKey}
                                    </span>
                                    {hasTracked ? (
                                      <span
                                        className={`font-bold px-2 py-0.5 rounded-md font-mono-nums ${
                                          fullyApplied
                                            ? 'bg-emerald-500/12 text-emerald-700 dark:text-[#14F1B8]'
                                            : partiallyApplied
                                              ? 'bg-sky-500/12 text-sky-700 dark:text-[#38BDF8]'
                                              : 'bg-amber-500/12 text-amber-700 dark:text-[#FBBF24]'
                                        }`}
                                      >
                                        {fullyApplied
                                          ? `تم التطبيق (${log.appliedCount}/${log.totalSuggestedCount})`
                                          : partiallyApplied
                                            ? `تطبيق جزئي (${log.appliedCount}/${log.totalSuggestedCount})`
                                            : `لم يطبّق المهام بعد (0/${log.totalSuggestedCount})`}
                                      </span>
                                    ) : (
                                      <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                        استشارة / سؤال عام
                                      </span>
                                    )}
                                  </div>

                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-sky-700 dark:text-[#38BDF8]">
                                      <MessageSquareText className="w-3.5 h-3.5" />
                                      <span>ما كتبه / بحث عنه الطالب:</span>
                                    </div>
                                    <div className="text-xs sm:text-[13px] text-slate-900 dark:text-white whitespace-pre-wrap bg-slate-900/[0.03] dark:bg-white/[0.03] rounded-lg px-3 py-2">
                                      {log.promptText}
                                    </div>
                                  </div>

                                  <div className="space-y-1">
                                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-emerald-700 dark:text-[#14F1B8]">
                                      <Sparkles className="w-3.5 h-3.5" />
                                      <span>ردّ ونصيحة الكابتن:</span>
                                    </div>
                                    <div className="text-xs text-slate-700 dark:text-slate-300 whitespace-pre-wrap leading-relaxed px-1">
                                      {log.assistantReply}
                                    </div>
                                  </div>

                                  {log.actionsSummary.length > 0 && (
                                    <div className="pt-1.5 border-t border-slate-200/70 dark:border-white/[0.06] flex flex-wrap gap-1.5">
                                      {log.actionsSummary.map((act, idx) => (
                                        <span
                                          key={idx}
                                          className="text-[11px] px-2 py-0.5 rounded-md studio-well text-slate-700 dark:text-slate-200"
                                        >
                                          {act}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {/* Teacher Feedback / Reply Section */}
                                  <div className="pt-2 border-t border-slate-200/70 dark:border-white/[0.06] space-y-2">
                                    {log.teacherFeedback && (
                                      <div className="rounded-lg bg-sky-500/[0.08] border border-sky-500/25 px-3 py-2 text-xs text-slate-800 dark:text-slate-100">
                                        <span className="font-bold text-sky-700 dark:text-[#38BDF8]">
                                          توجيهك الحالي للطالب:
                                        </span>{' '}
                                        {log.teacherFeedback}
                                      </div>
                                    )}
                                    <div className="flex items-center gap-2">
                                      <input
                                        type="text"
                                        value={feedbackDrafts[log.id] ?? ''}
                                        onChange={(e) =>
                                          setFeedbackDrafts((prev) => ({
                                            ...prev,
                                            [log.id]: e.target.value,
                                          }))
                                        }
                                        placeholder={
                                          log.teacherFeedback
                                            ? 'تحديث توجيهك أو إضافة ملاحظة جديدة...'
                                            : 'اكتب توجيهاً أو نصيحة تصل للطالب مباشرة...'
                                        }
                                        className="flex-1 min-h-[36px] studio-well rounded-lg px-3 text-xs text-slate-900 dark:text-white placeholder:text-slate-400"
                                      />
                                      <button
                                        type="button"
                                        disabled={
                                          savingFeedbackId === log.id ||
                                          !(feedbackDrafts[log.id] || '').trim()
                                        }
                                        onClick={() => handleSendTeacherFeedback(log)}
                                        className="min-h-[36px] px-3 py-1 rounded-lg studio-cta text-[11px] font-bold disabled:opacity-50 flex items-center gap-1 shrink-0"
                                      >
                                        {savingFeedbackId === log.id ? (
                                          <Loader2 className="w-3 h-3 animate-spin" />
                                        ) : (
                                          <Send className="w-3 h-3" />
                                        )}
                                        <span>إرسال التوجيه</span>
                                      </button>
                                    </div>
                                  </div>
                                </div>
                              );
                            })
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
