import { ORG } from './external';
import { madridDay, mondayOf, readActivity, type ActivityRow } from './studentActivity';
import { listOrgApplicationStatuses } from './applications';
import { wasSent } from './studentJourney';
import { listStudents, type StudentRow } from './students';
import { pagedRest } from './supabaseAuth';
import { WEEKS, type BoardRow, type BoardStage, type StudentBoard } from './studentBoardView';

// Tablero de Alumnas: en qué paso está cada una y qué la frena. SOLO LECTURA. Del perfil solo sale si está listo.
const DAYS = 90;
type App = { user_id: string; status: string; applied_at: string | null };
type ProfileRow = { user_id: string; consent_at: string | null; target_roles: string[] | null };
const gap = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);

export function boardRow(student: StudentRow, activity: Pick<ActivityRow, 'kind' | 'created_at'>[] | null, apps: App[], profileReady: boolean | null, now = new Date()): BoardRow {
  const today = madridDay(now), monday = mondayOf(today);
  const weeks = Array<number>(WEEKS).fill(0);
  const sent = apps.filter(wasSent);
  for (const app of sent) if (app.applied_at) {
    const i = WEEKS - 1 - gap(mondayOf(madridDay(app.applied_at)), monday) / 7;
    if (i >= 0 && i < WEEKS) weeks[i] += 1;
  }
  const has = (...statuses: string[]) => apps.filter(app => statuses.includes(app.status)).length;
  const entered = student.status === 'active' && Boolean(student.user_id);
  const practices = activity ? activity.filter(row => row.kind === 'practice' && gap(madridDay(row.created_at), today) < 30).length : null;
  // Enviar una candidatura también es actividad: sin esto salía «5 esta semana» junto a «hace 8 días».
  const seenDays = activity ? [...activity.map(row => row.created_at), ...sent.flatMap(app => app.applied_at ?? [])].map(at => gap(madridDay(at), today)).filter(days => days <= DAYS) : [];
  const last = seenDays.length ? Math.max(0, Math.min(...seenDays)) : null;
  const drafts = has('draft', 'opened'), responded = has('responded', 'interview', 'offer', 'rejected');
  const stage: BoardStage = student.status === 'paused' ? 'paused' : has('offer') ? 'offer' : has('interview') ? 'interview' : sent.length ? 'applying' : entered ? 'entered' : 'new';
  const why: BoardRow['why'] = stage === 'paused' ? 'paused' : stage === 'new' ? 'never' : stage === 'offer' ? 'offer' : stage === 'interview' ? 'interview'
    : stage === 'entered' ? (profileReady === false ? 'profile' : drafts ? 'unsent' : practices ? 'practises' : 'idle')
    : responded ? 'answered' : weeks[WEEKS - 1] ? 'waiting' : 'slowed';
  return { id: student.id, email: student.email, status: student.status, stage, why, last, weeks, practices, sent: sent.length, responded, drafts };
}

export async function loadStudentBoard(now = new Date()): Promise<StudentBoard | null> {
  const [students, apps, activity, profiles] = await Promise.all([
    listStudents().catch(() => null), listOrgApplicationStatuses().catch(() => null),
    readActivity({ sinceIso: new Date(now.getTime() - DAYS * 86_400_000).toISOString() }).catch(() => null),
    pagedRest<ProfileRow>(`student_profiles?org_id=eq.${ORG}&select=user_id,consent_at,target_roles`, 'user_id.asc').catch(() => null),
  ]);
  // Sin candidaturas no se sabe en qué paso está cada una: se dice, no se la coloca en «sin aplicar».
  if (!students || !apps) return null;
  const group = <T,>(rows: T[], key: (row: T) => string | undefined) => { const out = new Map<string, T[]>(); for (const row of rows) { const id = key(row); if (id) out.set(id, [...(out.get(id) ?? []), row]); } return out; };
  const appsBy = group(apps.rows, row => row.user_id), activityBy = activity && group(activity.rows, row => row.student_id);
  const ready = profiles && new Set(profiles.rows.filter(row => row.consent_at && row.target_roles?.length).map(row => row.user_id));
  return {
    generated_at: now.toISOString(), activity: Boolean(activity), truncated: Boolean(students.truncated || apps.truncated || activity?.truncated || profiles?.truncated),
    students: students.rows.map(row => boardRow(row, activityBy ? activityBy.get(row.id) ?? [] : null, row.user_id ? appsBy.get(row.user_id) ?? [] : [], ready ? Boolean(row.user_id && ready.has(row.user_id)) : null, now)),
  };
}
