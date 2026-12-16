import { createHmac, timingSafeEqual } from 'node:crypto';

// Recordatorios de práctica: módulo puro con dependencias inyectadas para poder probar todas las reglas
// sin red. Se envían SOLO a alumnas con recordatorios activados, como máximo uno por periodo,
// y cada correo lleva una baja firmada que funciona sin iniciar sesión.
export const REMINDER_SECRET_MIN = 16;
export const remindersSecret = (env: Record<string, string | undefined>): string | null => {
  const value = (env.EMAIL_UNSUB_SECRET || env.ALERTS_SECRET || '').trim();
  return value.length >= REMINDER_SECRET_MIN ? value : null;
};

const sign = (purpose: string, userId: string, secret: string) =>
  createHmac('sha256', secret).update(`wdc-email-unsubscribe|${purpose}|${userId}`).digest('hex').slice(0, 40);
export const signReminderUnsub = (userId: string, secret: string) => sign('reminders', userId, secret);
export function verifyReminderUnsub(userId: string, token: string, secret: string): boolean {
  if (typeof token !== 'string' || token.length !== 40) return false;
  const a = Buffer.from(token), b = Buffer.from(sign('reminders', userId, secret));
  return a.length === b.length && timingSafeEqual(a, b);
}

export type ReminderDeps = {
  env: Record<string, string | undefined>;
  now: () => number;
  flow: () => Promise<{ enabled: boolean; delay_days: number | null; problem?: string | null }>;
  hasKey: () => Promise<boolean>;
  listOptedIn: () => Promise<Array<{ user_id: string; email: string; student_id: string }> | null>;
  hasRecentActivity: (studentId: string, sinceIso: string) => Promise<boolean | null>;
  recentlyReminded: (email: string, sinceIso: string) => Promise<boolean | null>;
  send: (input: { to: string; data: Record<string, unknown> }) => Promise<{ ok: boolean; detail: string }>;
  deadline: () => boolean;
};

export type ReminderRun = {
  enabled: boolean; reason?: string; opted_in: number; considered: number; sent: number; failed: number;
  skipped_active: number; skipped_recent: number; unreadable: number; truncated: boolean;
};

const empty = (over: Partial<ReminderRun> = {}): ReminderRun => ({
  enabled: true, opted_in: 0, considered: 0, sent: 0, failed: 0, skipped_active: 0, skipped_recent: 0, unreadable: 0, truncated: false, ...over,
});

export async function runReminders(deps: ReminderDeps): Promise<ReminderRun> {
  const flow = await deps.flow();
  if (!flow.enabled) return empty({ enabled: false, reason: 'Recordatorios desactivados en Correos → Flujos y recordatorios.' });
  const secret = remindersSecret(deps.env);
  if (!secret) return empty({ reason: 'Falta EMAIL_UNSUB_SECRET o ALERTS_SECRET (mínimo 16 caracteres): sin firma de baja no se envía nada.' });
  if (!(await deps.hasKey())) return empty({ reason: 'Falta la clave de Resend (Panel → APIs): no se envía nada.' });
  const delayDays = [flow.delay_days].map(n => typeof n === 'number' && n >= 1 && n <= 30 ? Math.floor(n) : 7)[0];
  const students = await deps.listOptedIn();
  if (!students) return empty({ reason: 'No se pudo leer la lista de alumnas con recordatorios activados: no se envía nada.' });
  const now = deps.now(), inactiveSince = new Date(now - delayDays * 86_400_000).toISOString();
  const base = (deps.env.ADMIN_PUBLIC_URL ?? 'https://app.womendigitalclosers.com').replace(/\/$/, '');
  const out = empty({ opted_in: students.length });
  for (const student of students) {
    if (deps.deadline()) { out.truncated = true; break; }
    out.considered++;
    const active = await deps.hasRecentActivity(student.student_id, inactiveSince);
    if (active === null) { out.unreadable++; continue; }
    if (active) { out.skipped_active++; continue; }
    const reminded = await deps.recentlyReminded(student.email, inactiveSince);
    if (reminded === null) { out.unreadable++; continue; }
    if (reminded) { out.skipped_recent++; continue; }
    const unsubscribe = `${base}/api/email/unsubscribe?u=${student.user_id}&k=reminders&t=${signReminderUnsub(student.user_id, secret)}`;
    const result = await deps.send({
      to: student.email,
      data: { email: student.email, portal_url: `${base}/alumna`, unsubscribe_url: unsubscribe },
    }).catch(() => ({ ok: false, detail: 'No se pudo contactar con Resend.' }));
    if (result.ok) out.sent++; else out.failed++;
  }
  return out;
}
