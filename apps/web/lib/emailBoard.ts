// «¿A quién no le llegó?»: cruza lo que se envió, lo que Resend confirmó y la lista de alumnas.
// Función pura. `null` = no se pudo leer; nunca se convierte en «todo ha llegado».
export type LogLine = { recipient: string; template_key: string; kind: string; status: string; detail: string | null; provider_id?: string | null; created_at: string };
export type EventLine = { recipient: string | null; event_type: string; detail: Record<string, unknown> | null; occurred_at: string | null; created_at: string };
export type Suppressed = { email: string; reason: string; detail: string | null; created_at: string };
export type StudentLine = { email: string; status: string; created_at: string };
export type ProblemKind = 'bloqueado' | 'rebote' | 'fallo' | 'sin_confirmar';
export type Problem = { email: string; kind: ProblemKind; template_key: string | null; at: string; detail: string | null; student: boolean };
export type EmailBoard = {
  status: 'llegan' | 'revisar' | 'sin_envios' | 'sin_leer';
  problems: Problem[] | null;
  /** Personas distintas a las que se escribió de verdad y a cuántas consta que les llegó. */
  people: number | null; reached: number | null;
  /** Invitadas sin ningún correo de acceso enviado que conste. */
  no_access: { count: number; of: number; since: string | null } | null;
  days: Array<{ day: string; sent: number; failed: number }> | null;
};
const DAY = 86_400_000;
/** Resend suele confirmar en segundos; antes de este margen no es un problema, es que aún viaja. */
export const CONFIRM_MS = 60 * 60_000;
const low = (value: string | null | undefined) => (value ?? '').trim().toLowerCase();
const text = (value: unknown) => typeof value === 'string' && value ? value : null;
const madrid = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });

export function emailBoard({ logs, access, events, suppressions, students, webhook, now, window = 30 }: {
  logs: LogLine[] | null; access: LogLine[] | null; events: EventLine[] | null; suppressions: Suppressed[] | null; students: StudentLine[] | null;
  webhook: boolean; now: number; window?: number;
}): EmailBoard {
  const real = logs?.filter(row => row.kind !== 'test') ?? null;
  const isStudent = new Set(students?.map(row => low(row.email)));
  let problems: Problem[] | null = null, people: number | null = null, reached: number | null = null;

  if (real && events && suppressions) {
    const byPerson = new Map<string, LogLine[]>(), seen = new Map<string, EventLine[]>();
    for (const row of real) byPerson.set(low(row.recipient), [...(byPerson.get(low(row.recipient)) ?? []), row]);
    for (const row of events) seen.set(low(row.recipient), [...(seen.get(low(row.recipient)) ?? []), row]);
    const when = (row: EventLine) => Date.parse(row.occurred_at ?? row.created_at);
    const list: Problem[] = [], blocked = new Set<string>();
    for (const row of suppressions) {
      const email = low(row.email); blocked.add(email);
      list.push({ email, kind: 'bloqueado', template_key: null, at: row.created_at, detail: row.detail ?? row.reason, student: isStudent.has(email) });
    }
    people = 0; reached = 0;
    for (const [email, rows] of byPerson) {
      // Cuenta cómo acabó lo último que se le escribió: un fallo antiguo ya resuelto no es un problema.
      const last = rows.reduce((a, b) => Date.parse(b.created_at) > Date.parse(a.created_at) ? b : a), sentAt = Date.parse(last.created_at);
      const after = (seen.get(email) ?? []).filter(row => when(row) >= sentAt - 60_000);
      const arrived = after.some(row => row.event_type === 'email.delivered'), bounce = after.find(row => row.event_type === 'email.bounced');
      people++;
      if (blocked.has(email)) continue;
      const base = { email, template_key: last.template_key, at: last.created_at, student: isStudent.has(email) };
      if (last.status !== 'sent') list.push({ ...base, kind: 'fallo', detail: last.detail });
      else if (bounce) list.push({ ...base, kind: 'rebote', detail: text(bounce.detail?.reason) });
      else if (arrived) reached++;
      // Lo que sale por el correo de Supabase (sin identificador de Resend) no se puede confirmar: no se acusa.
      else if (webhook && last.provider_id && now - sentAt > CONFIRM_MS) list.push({ ...base, kind: 'sin_confirmar', detail: null });
    }
    const order: ProblemKind[] = ['bloqueado', 'rebote', 'fallo', 'sin_confirmar'];
    problems = list.sort((a, b) => Number(b.student) - Number(a.student) || order.indexOf(a.kind) - order.indexOf(b.kind) || Date.parse(b.at) - Date.parse(a.at));
  }

  let no_access: EmailBoard['no_access'] = null;
  if (students && access) {
    const written = new Set(access.filter(row => row.kind !== 'test' && row.status === 'sent').map(row => low(row.recipient)));
    const invited = students.filter(row => row.status === 'invited'), missing = invited.filter(row => !written.has(low(row.email)));
    no_access = { count: missing.length, of: invited.length, since: missing.map(row => row.created_at).sort()[0] ?? null };
  }

  const days = real && Array.from({ length: window }, (_, i) => madrid.format(now - (window - 1 - i) * DAY)).map(day => {
    const rows = real.filter(row => madrid.format(Date.parse(row.created_at)) === day);
    return { day, sent: rows.filter(row => row.status === 'sent').length, failed: rows.filter(row => row.status !== 'sent').length };
  });
  const status = problems === null || no_access === null ? 'sin_leer' : problems.length || no_access.count ? 'revisar' : !people ? 'sin_envios' : 'llegan';
  return { status, problems, people, reached, no_access, days };
}
