import { ORG } from './external';
import { flowSettings, listReminderOptedIn } from './emailFlowStore';
import { sendTemplatedEmail } from './email';
import { remindersSecret, type ReminderDeps } from './studentReminders';
import { getSecret } from './integrations';
import { serviceRest } from './supabaseAuth';

// Dependencias reales de los recordatorios de práctica. Si falta la tabla de actividad o de registro,
// se declara `unreadable` y esa alumna no recibe nada: no se confunde «no se pudo leer» con «inactiva».
const rows = async <T,>(response: Response | null): Promise<T[] | null> => {
  if (!response?.ok) return null;
  const data = await response.json().catch(() => null);
  return Array.isArray(data) ? data as T[] : null;
};

export async function liveReminderDeps(deadline: () => boolean, env: Record<string, string | undefined> = process.env, fetchImpl: typeof fetch = fetch): Promise<ReminderDeps> {
  const key = await getSecret('resend').catch(() => null);
  return {
    env, now: () => Date.now(),
    flow: async () => {
      const settings = await flowSettings('reminders');
      return { enabled: settings.enabled, delay_days: settings.delay_days };
    },
    hasKey: async () => Boolean(key),
    listOptedIn: listReminderOptedIn,
    hasRecentActivity: async (studentId, sinceIso) => {
      const found = await rows<{ id: string }>(await serviceRest(`student_activity?org_id=eq.${ORG}&student_id=eq.${encodeURIComponent(studentId)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=id&limit=1`).catch(() => null));
      return found ? found.length > 0 : null;
    },
    recentlyReminded: async (email, sinceIso) => {
      const found = await rows<{ id: string }>(await serviceRest(`email_log?org_id=eq.${ORG}&template_key=eq.reminder&recipient=eq.${encodeURIComponent(email)}&created_at=gte.${encodeURIComponent(sinceIso)}&select=id&limit=1`).catch(() => null));
      return found ? found.length > 0 : null;
    },
    send: async ({ to, data }) => {
      if (!remindersSecret(env)) return { ok: false, detail: 'Falta el secreto de baja de recordatorios.' };
      const out = await sendTemplatedEmail({ key: 'reminder', to, data, env, fetchImpl });
      return { ok: out.ok, detail: out.detail };
    },
    deadline,
  };
}
