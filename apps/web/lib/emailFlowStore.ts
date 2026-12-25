import { ORG } from './external';
import { serviceRest, pagedRest } from './supabaseAuth';
import { EDITABLE_FLOW_KEYS, EMAIL_FLOW_META, EMAIL_KEYS, EMAIL_META, isEmailKey, type EmailFlowKey, type EmailKey } from './emailTemplates';
import type { EmailLogRow } from './emailTemplateStore';
import { emailBoard, type EmailBoard, type LogLine, type StudentLine } from './emailBoard';

// Flujos, salud de envíos y supresiones de correo. Todo va con service role y por organización.
// Si la migración nueva aún no está aplicada, los flujos usan su valor por defecto y las métricas
// declaran el hueco: nunca se presenta un 0 inventado como si fuera una medición.
export const FLOW_MIGRATION = 'supabase/migrations/20261216_email_flows_events.sql';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Resend manda `bounce.type` como Permanent | Transient | Undetermined (el subtipo va aparte); también se aceptan
// los alias hard/soft. Un `email.bounced` sin tipo es un rechazo permanente según su documentación.
const SOFT_BOUNCE_TYPES = new Set(['transient', 'soft', 'undetermined']);
export const isHardBounceType = (value: unknown) => !SOFT_BOUNCE_TYPES.has(typeof value === 'string' ? value.trim().toLowerCase() : '');

const json = async (response: Response | null) => response ? response.json().catch(() => null) : null;
const rowsOf = async <T,>(response: Response | null): Promise<T[] | null> => {
  if (!response?.ok) return null;
  const data = await json(response);
  return Array.isArray(data) ? data as T[] : null;
};

async function problemOf(response: Response | null, what: string): Promise<string> {
  if (!response) return `No se pudo contactar con la base para ${what}.`;
  const body = await json(response) as { code?: string } | null;
  const missing = response.status === 404 || body?.code === 'PGRST205' || body?.code === '42P01';
  return missing ? `Falta aplicar la migración ${FLOW_MIGRATION} en Supabase.` : `No se pudo ${what} (HTTP ${response.status}).`;
}

// Lee todas las páginas (PostgREST corta en 1.000 filas por respuesta) y declara si llegó al tope.
// Si falla, sondea una vez para conservar el motivo exacto (migración sin aplicar / HTTP).
async function pagedRows<T>(path: string, order: string, what: string): Promise<{ ok: true; rows: T[]; truncated: boolean } | { ok: false; problem: string; rows: []; truncated: false }> {
  const pages = await pagedRest<T>(path, order).catch(() => null);
  if (pages) return { ok: true, ...pages };
  const probe = await serviceRest(`${path}&order=${order}&limit=1`).catch(() => null);
  return { ok: false, problem: await problemOf(probe, what), rows: [], truncated: false };
}

export const normalizeSuppressedEmail = (email: unknown) => typeof email === 'string' ? email.trim().toLowerCase() : '';
export const isEditableFlowKey = (value: unknown): value is EmailFlowKey =>
  typeof value === 'string' && (EDITABLE_FLOW_KEYS as readonly string[]).includes(value);

export type StoredFlow = {
  key: EmailFlowKey; name: string; description: string; template: EmailKey; internal: boolean;
  enabled: boolean; default_enabled: boolean; delay_days: number | null; updated_by: string | null;
  updated_at: string | null; source: 'db' | 'default';
};

const defaultFlow = (key: EmailFlowKey): StoredFlow => {
  const meta = EMAIL_FLOW_META[key];
  return {
    key, name: meta.name, description: meta.description, template: meta.template, internal: Boolean(meta.internal),
    enabled: meta.defaultEnabled, default_enabled: meta.defaultEnabled, delay_days: meta.delayDays ?? null,
    updated_by: null, updated_at: null, source: 'default',
  };
};

const validDelay = (value: unknown) => typeof value === 'number' && Number.isInteger(value) && value >= 1 && value <= 30 ? value : null;

export async function loadEmailFlows(): Promise<{ available: boolean; problem: string | null; flows: StoredFlow[] }> {
  const defaults = () => EDITABLE_FLOW_KEYS.map(defaultFlow);
  const response = await serviceRest(`email_flows?org_id=eq.${ORG}&select=key,enabled,delay_days,updated_by,updated_at`).catch(() => null);
  if (!response?.ok) return { available: false, problem: await problemOf(response, 'leer los flujos de correo'), flows: defaults() };
  const rows = await json(response);
  if (!Array.isArray(rows)) return { available: false, problem: 'La lectura de flujos no devolvió filas legibles.', flows: defaults() };
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of rows as Array<Record<string, unknown>>) if (typeof row.key === 'string') byKey.set(row.key, row);
  const flows = EDITABLE_FLOW_KEYS.map(key => {
    const base = defaultFlow(key), row = byKey.get(key);
    if (!row) return base;
    const delay = key === 'reminders' ? validDelay(row.delay_days) ?? base.delay_days : null;
    return {
      ...base, source: 'db' as const,
      enabled: typeof row.enabled === 'boolean' ? row.enabled : base.enabled,
      delay_days: delay,
      updated_by: typeof row.updated_by === 'string' ? row.updated_by : null,
      updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
    };
  });
  return { available: true, problem: null, flows };
}

/** Interruptor de un flujo con valor por defecto si la tabla no existe o falla la lectura. */
export async function isFlowEnabled(key: EmailFlowKey): Promise<boolean> {
  const fallback = EMAIL_FLOW_META[key].defaultEnabled;
  const response = await serviceRest(`email_flows?org_id=eq.${ORG}&key=eq.${key}&select=enabled&limit=1`).catch(() => null);
  if (!response?.ok) return fallback;
  const rows = await json(response);
  const row = Array.isArray(rows) ? rows[0] as { enabled?: unknown } | undefined : undefined;
  return typeof row?.enabled === 'boolean' ? row.enabled : fallback;
}

export async function flowSettings(key: EmailFlowKey): Promise<{ enabled: boolean; delay_days: number | null; source: 'db' | 'default' }> {
  const meta = EMAIL_FLOW_META[key];
  const response = await serviceRest(`email_flows?org_id=eq.${ORG}&key=eq.${key}&select=enabled,delay_days&limit=1`).catch(() => null);
  const rows = response?.ok ? await json(response) : null;
  const row = Array.isArray(rows) ? rows[0] as { enabled?: unknown; delay_days?: unknown } | undefined : undefined;
  if (!row) return { enabled: meta.defaultEnabled, delay_days: meta.delayDays ?? null, source: 'default' };
  return {
    enabled: typeof row.enabled === 'boolean' ? row.enabled : meta.defaultEnabled,
    delay_days: key === 'reminders' ? validDelay(row.delay_days) ?? meta.delayDays ?? null : null,
    source: 'db',
  };
}

export type SaveFlowResult = { ok: true; flow: StoredFlow } | { ok: false; status: number; detail: string };

export async function saveEmailFlow(key: unknown, input: unknown, by: string): Promise<SaveFlowResult> {
  if (!isEditableFlowKey(key)) return { ok: false, status: 422, detail: 'Flujo no editable.' };
  const body = (input && typeof input === 'object' ? input : {}) as { enabled?: unknown; delay_days?: unknown };
  if (typeof body.enabled !== 'boolean') return { ok: false, status: 422, detail: 'Indica si el flujo está activo (sí o no).' };
  const current = await flowSettings(key);
  let delay: number | null = null;
  if (key === 'reminders') {
    if (body.delay_days !== undefined) {
      delay = validDelay(Number(body.delay_days));
      if (delay === null) return { ok: false, status: 422, detail: 'El retardo debe ser un número entero de 1 a 30 días.' };
    } else delay = current.delay_days ?? 7;
  }
  const now = new Date().toISOString();
  const response = await serviceRest('email_flows?on_conflict=org_id,key', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ org_id: ORG, key, enabled: body.enabled, delay_days: delay, updated_by: by, updated_at: now }),
  }).catch(() => null);
  if (!response?.ok) return { ok: false, status: 503, detail: await problemOf(response, 'guardar el flujo') };
  const saved = await json(response);
  const row = Array.isArray(saved) ? saved[0] as Record<string, unknown> | undefined : undefined;
  const meta = EMAIL_FLOW_META[key];
  return {
    ok: true,
    flow: {
      key, name: meta.name, description: meta.description, template: meta.template, internal: Boolean(meta.internal),
      enabled: typeof row?.enabled === 'boolean' ? row.enabled : body.enabled,
      default_enabled: meta.defaultEnabled,
      delay_days: key === 'reminders' ? validDelay(row?.delay_days) ?? delay : null,
      updated_by: by, updated_at: typeof row?.updated_at === 'string' ? row.updated_at : now, source: 'db',
    },
  };
}

// ── Supresiones ────────────────────────────────────────────────────────────────────────────────────────
export async function isEmailSuppressed(email: string): Promise<boolean> {
  const clean = normalizeSuppressedEmail(email);
  if (!clean) return false;
  const response = await serviceRest(`email_suppressions?org_id=eq.${ORG}&email=eq.${encodeURIComponent(clean)}&select=email&limit=1`).catch(() => null);
  if (!response?.ok) return false; // si la tabla no existe, el envío sigue como antes
  const rows = await json(response);
  return Array.isArray(rows) && rows.length > 0;
}

export async function addEmailSuppression(email: unknown, reason: 'bounce' | 'complaint' | 'manual', detail: string | null, createdBy: string): Promise<{ ok: boolean; problem: string | null }> {
  const clean = normalizeSuppressedEmail(email);
  if (!EMAIL_RE.test(clean) || clean.length > 320) return { ok: false, problem: 'Email no válido.' };
  const response = await serviceRest('email_suppressions?on_conflict=org_id,email', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ org_id: ORG, email: clean, reason, detail: detail ? detail.slice(0, 500) : null, created_by: createdBy.slice(0, 320) }),
  }).catch(() => null);
  return response?.ok ? { ok: true, problem: null } : { ok: false, problem: await problemOf(response, 'guardar el bloqueo') };
}

export async function removeEmailSuppression(email: unknown): Promise<{ ok: boolean; problem: string | null }> {
  const clean = normalizeSuppressedEmail(email);
  if (!EMAIL_RE.test(clean)) return { ok: false, problem: 'Email no válido.' };
  const response = await serviceRest(`email_suppressions?org_id=eq.${ORG}&email=eq.${encodeURIComponent(clean)}`, { method: 'DELETE' }).catch(() => null);
  return response?.ok ? { ok: true, problem: null } : { ok: false, problem: await problemOf(response, 'quitar el bloqueo') };
}

// ── Eventos del webhook de Resend ──────────────────────────────────────────────────────────────────────
export type ResendEventInput = { id: string; type: string; recipient: string; providerId: string | null; occurredAt: string | null; detail: Record<string, unknown> };

export async function ingestResendEvent(event: ResendEventInput): Promise<{ ok: boolean; problem: string | null; suppressed: boolean }> {
  const response = await serviceRest('email_events?on_conflict=id', {
    method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify({
      id: event.id.slice(0, 120), org_id: ORG, provider_id: event.providerId, event_type: event.type.slice(0, 80),
      recipient: event.recipient ? event.recipient.slice(0, 320) : null, occurred_at: event.occurredAt, detail: event.detail,
    }),
  }).catch(() => null);
  if (!response?.ok) return { ok: false, problem: await problemOf(response, 'anotar el evento de correo'), suppressed: false };
  const hardBounce = event.type === 'email.bounced' && isHardBounceType(event.detail.bounce_type);
  const complaint = event.type === 'email.complained';
  if (hardBounce || complaint) {
    if (!EMAIL_RE.test(event.recipient)) return { ok: true, problem: null, suppressed: false };
    const added = await addEmailSuppression(event.recipient, hardBounce ? 'bounce' : 'complaint', typeof event.detail.reason === 'string' ? event.detail.reason : null, 'webhook:resend');
    // Si el bloqueo no se guardó, se responde error para que Resend reintente: el evento ya es idempotente.
    if (!added.ok) return { ok: false, problem: added.problem ?? 'No se pudo guardar el bloqueo automático.', suppressed: false };
    return { ok: true, problem: null, suppressed: true };
  }
  return { ok: true, problem: null, suppressed: false };
}

// ── Métricas y salud ───────────────────────────────────────────────────────────────────────────────────
export type EventRow = { id: string; event_type: string; recipient: string | null; occurred_at: string | null; created_at: string; detail: Record<string, unknown> | null };
export type SuppressionRow = { email: string; reason: string; detail: string | null; created_at: string };

export type EmailHealth = {
  days: number;
  since: string;
  webhook_configured: boolean;
  log_available: boolean; log_problem: string | null;
  events_available: boolean; events_problem: string | null;
  suppressions_available: boolean; suppressions_problem: string | null;
  totals: { sent: number; failed: number; skipped: number; tests: number };
  by_template: Array<{ key: string; name: string; sent: number; failed: number; skipped: number }>;
  events: { delivered: number; bounced: number; hard_bounced: number; complained: number } | null;
  bounce_rate: number | null;
  complaint_rate: number | null;
  suppressions: SuppressionRow[];
  status: 'ok' | 'watch' | 'unknown';
  alerts: string[];
  recent_log: EmailLogRow[];
};

export type HealthInput = {
  now: number; days: number; webhookConfigured: boolean;
  logs: { ok: boolean; problem: string | null; rows: EmailLogRow[]; truncated?: boolean };
  events: { ok: boolean; problem: string | null; rows: EventRow[]; truncated?: boolean };
  suppressions: { ok: boolean; problem: string | null; rows: SuppressionRow[] };
};

/** Función pura: agrega las filas leídas y deja en `null` lo que no se pudo medir. */
export function summarizeEmailHealth(input: HealthInput): EmailHealth {
  const since = new Date(input.now - input.days * 86_400_000).toISOString();
  const sentLogs = input.logs.rows.filter(r => r.kind !== 'test');
  const totals = {
    sent: sentLogs.filter(r => r.status === 'sent').length,
    failed: sentLogs.filter(r => r.status === 'failed').length,
    skipped: sentLogs.filter(r => r.status === 'skipped').length,
    tests: input.logs.rows.filter(r => r.kind === 'test').length,
  };
  const by = new Map<string, { sent: number; failed: number; skipped: number }>();
  for (const key of EMAIL_KEYS) by.set(key, { sent: 0, failed: 0, skipped: 0 });
  for (const row of sentLogs) {
    const bucket = by.get(row.template_key) ?? { sent: 0, failed: 0, skipped: 0 };
    if (row.status === 'sent') bucket.sent++; else if (row.status === 'failed') bucket.failed++; else if (row.status === 'skipped') bucket.skipped++;
    by.set(row.template_key, bucket);
  }
  const by_template = [...by.entries()].map(([key, counts]) => ({
    key, name: isEmailKey(key) ? EMAIL_META[key].name : key, ...counts,
  }));

  let events: EmailHealth['events'] = null;
  let bounce_rate: number | null = null, complaint_rate: number | null = null;
  const alerts: string[] = [];
  if (input.events.ok) {
    let delivered = 0, bounced = 0, hard_bounced = 0, complained = 0;
    for (const row of input.events.rows) {
      if (row.event_type === 'email.delivered') delivered++;
      else if (row.event_type === 'email.bounced' || row.event_type === 'email.delivery_delayed') {
        bounced++;
        if (row.event_type === 'email.bounced' && isHardBounceType(row.detail?.bounce_type)) hard_bounced++;
      } else if (row.event_type === 'email.complained') complained++;
    }
    events = { delivered, bounced, hard_bounced, complained };
    const denom = totals.sent + totals.failed;
    bounce_rate = denom > 0 ? Math.round((bounced / denom) * 10_000) / 100 : null;
    complaint_rate = denom > 0 ? Math.round((complained / denom) * 10_000) / 100 : null;
    if (hard_bounced > 0) alerts.push(`${hard_bounced} rebote(s) duro(s): esas direcciones quedan bloqueadas y no recibirán más correos.`);
    if (complained > 0) alerts.push(`${complained} queja(s) de spam: esas direcciones quedan bloqueadas.`);
    if (bounced > 0 && hard_bounced === 0) alerts.push(`${bounced} rebote(s) temporal(es): revisa si se repiten antes de bloquear.`);
  } else {
    alerts.push('Los rebotes y quejas no se pueden medir todavía: falta la tabla de eventos o el webhook de Resend.');
  }
  if (!input.webhookConfigured) alerts.push('El webhook de Resend no está configurado (falta RESEND_WEBHOOK_SECRET): los rebotes y quejas no llegarán solos.');
  if (!input.logs.ok) alerts.push('No se pudo leer el registro de envíos.');
  if (!input.suppressions.ok) alerts.push('No se pudo leer la lista de direcciones bloqueadas.');
  if (input.logs.truncated) alerts.push('Hay más de 10.000 envíos en el periodo: las métricas son parciales.');
  if (input.events.truncated) alerts.push('Hay más de 10.000 eventos de correo en el periodo: las métricas son parciales.');

  if (!input.logs.ok || !input.events.ok || input.logs.truncated || input.events.truncated) return {
    days: input.days, since, webhook_configured: input.webhookConfigured,
    log_available: input.logs.ok, log_problem: input.logs.problem,
    events_available: input.events.ok, events_problem: input.events.problem,
    suppressions_available: input.suppressions.ok, suppressions_problem: input.suppressions.problem,
    totals, by_template, events, bounce_rate, complaint_rate, suppressions: input.suppressions.rows,
    status: 'unknown', alerts: [...new Set(alerts)], recent_log: input.logs.rows.slice(0, 100),
  };
  const status: EmailHealth['status'] = (events?.hard_bounced ?? 0) > 0 || (events?.complained ?? 0) > 0 || (events?.bounced ?? 0) > 0 || totals.failed > 0 ? 'watch' : 'ok';
  return {
    days: input.days, since, webhook_configured: input.webhookConfigured,
    log_available: true, log_problem: null, events_available: true, events_problem: null,
    suppressions_available: input.suppressions.ok, suppressions_problem: input.suppressions.problem,
    totals, by_template, events, bounce_rate, complaint_rate, suppressions: input.suppressions.rows,
    status, alerts: [...new Set(alerts)], recent_log: input.logs.rows.slice(0, 100),
  };
}

export async function loadEmailHealth(options: { days?: number; now?: number; env?: Record<string, string | undefined> } = {}): Promise<EmailHealth & { board: EmailBoard }> {
  const now = options.now ?? Date.now();
  const days = Math.min(90, Math.max(1, Math.floor(Number(options.days) || 30)));
  const env = options.env ?? process.env;
  const since = encodeURIComponent(new Date(now - days * 86_400_000).toISOString());
  const [logPages, eventPages, suppRes, students, access] = await Promise.all([
    pagedRows<EmailLogRow>(`email_log?org_id=eq.${ORG}&created_at=gte.${since}&select=id,template_key,recipient,subject,kind,status,detail,provider_id,created_at`, 'created_at.desc', 'leer el registro de envíos'),
    pagedRows<EventRow>(`email_events?org_id=eq.${ORG}&created_at=gte.${since}&select=id,event_type,recipient,occurred_at,created_at,detail`, 'created_at.desc', 'leer los eventos de correo'),
    serviceRest(`email_suppressions?org_id=eq.${ORG}&select=email,reason,detail,created_at&order=created_at.desc&limit=200`).catch(() => null),
    pagedRest<StudentLine>(`students?org_id=eq.${ORG}&select=email,status,created_at`, 'created_at.desc,id.desc').catch(() => null),
    // Sin límite de fechas: una invitación de hace dos meses sigue contando como enviada.
    pagedRest<LogLine>(`email_log?org_id=eq.${ORG}&template_key=in.(access,recovery,welcome)&select=recipient,template_key,kind,status,detail,created_at`, 'created_at.desc,id.desc').catch(() => null),
  ]);
  const suppressions = await rowsOf<SuppressionRow>(suppRes);
  const webhookConfigured = (env.RESEND_WEBHOOK_SECRET ?? '').trim().length >= 16;
  const board = emailBoard({
    logs: logPages.ok && !logPages.truncated ? logPages.rows : null, events: eventPages.ok && !eventPages.truncated ? eventPages.rows : null, suppressions,
    students: students && !students.truncated ? students.rows : null, access: access && !access.truncated ? access.rows : null,
    webhook: webhookConfigured, now, window: days,
  });
  return { board, ...summarizeEmailHealth({
    now, days, webhookConfigured,
    logs: logPages.ok ? { ok: true, problem: null, rows: logPages.rows, truncated: logPages.truncated } : { ok: false, problem: logPages.problem, rows: [] },
    events: eventPages.ok ? { ok: true, problem: null, rows: eventPages.rows, truncated: eventPages.truncated } : { ok: false, problem: eventPages.problem, rows: [] },
    suppressions: suppressions ? { ok: true, problem: null, rows: suppressions } : { ok: false, problem: await problemOf(suppRes, 'leer los bloqueos'), rows: [] },
  }) };
}

// ── Preferencias de recordatorios de las alumnas ───────────────────────────────────────────────────────
export const REMINDER_OPT_IN_VERSION = 'recordatorios-borrador-v1';

export async function getReminderPref(userId: string): Promise<{ opted_in: boolean; at: string | null } | null> {
  if (!UUID.test(userId)) return null;
  const found = await rowsOf<{ reminders_opted_in_at: string | null }>(await serviceRest(`student_email_prefs?org_id=eq.${ORG}&user_id=eq.${userId}&select=reminders_opted_in_at&limit=1`).catch(() => null));
  if (!found) return null;
  return { opted_in: Boolean(found[0]?.reminders_opted_in_at), at: found[0]?.reminders_opted_in_at ?? null };
}

export async function setReminderPref(userId: string, on: boolean, now = new Date()): Promise<{ opted_in: boolean; at: string | null } | null> {
  if (!UUID.test(userId)) return null;
  const at = on ? now.toISOString() : null;
  const body = { org_id: ORG, user_id: userId, reminders_opted_in_at: at, reminders_opt_in_version: on ? REMINDER_OPT_IN_VERSION : null, updated_at: now.toISOString() };
  const saved = await rowsOf<{ reminders_opted_in_at: string | null }>(await serviceRest('student_email_prefs?on_conflict=org_id,user_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' }, body: JSON.stringify(body),
  }).catch(() => null));
  return saved?.length === 1 ? { opted_in: on, at } : null;
}

export async function listReminderOptedIn(): Promise<Array<{ user_id: string; email: string; student_id: string }> | null> {
  const prefs = await pagedRest<{ user_id: string }>(`student_email_prefs?org_id=eq.${ORG}&reminders_opted_in_at=not.is.null&select=user_id`, 'user_id.asc').catch(() => null);
  if (!prefs) return null;
  const ids = prefs.rows.map(r => r.user_id).filter(id => UUID.test(id)), out: Array<{ user_id: string; email: string; student_id: string }> = [];
  for (let i = 0; i < ids.length; i += 50) {
    const chunk = await rowsOf<{ id: string; user_id: string; email: string }>(await serviceRest(`students?org_id=eq.${ORG}&status=eq.active&user_id=in.(${ids.slice(i, i + 50).join(',')})&select=id,user_id,email`).catch(() => null));
    if (!chunk) return null;
    for (const s of chunk) if (s.user_id && s.email && s.id) out.push({ user_id: s.user_id, email: s.email, student_id: s.id });
  }
  return out;
}

export async function optOutRemindersByUserId(userId: string): Promise<boolean> {
  const saved = await setReminderPref(userId, false);
  return Boolean(saved && saved.opted_in === false);
}

/** Cuenta las bajas de recordatorios y alumnas con recordatorios activos para el panel. */
export async function reminderOverview(now = Date.now()) {
  const [active, recent] = await Promise.all([
    pagedRest<{ user_id: string }>(`student_email_prefs?org_id=eq.${ORG}&reminders_opted_in_at=not.is.null&select=user_id`, 'user_id.asc').catch(() => null),
    pagedRest<{ status: string }>(`email_log?org_id=eq.${ORG}&template_key=eq.reminder&created_at=gte.${encodeURIComponent(new Date(now - 30 * 86_400_000).toISOString())}&select=status`, 'created_at.desc').catch(() => null),
  ]);
  const by: Record<string, number> = { sent: 0, failed: 0, skipped: 0 };
  for (const row of recent?.rows ?? []) by[row.status] = (by[row.status] ?? 0) + 1;
  return { opted_in: active ? active.rows.length : null, month: recent ? by : null };
}
