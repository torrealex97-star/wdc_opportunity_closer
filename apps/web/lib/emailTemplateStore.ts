import { ORG } from './external';
import { serviceRest } from './supabaseAuth';
import { DEFAULT_TEMPLATES, EMAIL_KEYS, isEmailKey, validateTemplateInput, type EmailKey, type EmailTemplate } from './emailTemplates';

// Acceso a las plantillas de correo guardadas en Supabase. Si la tabla aún no existe (migración sin aplicar),
// se sigue usando la plantilla por defecto del código y el panel lo declara: nunca se pierde un correo ni se
// finge que se guardó. Todo el acceso va con la service role y filtrado por org (RLS sin políticas públicas).
export const EMAIL_MIGRATION = 'supabase/migrations/20261215_email_templates.sql';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export type StoredTemplate = EmailTemplate & { source: 'db' | 'default'; updated_by: string | null; updated_at: string | null };
export type VersionRow = { id: string; subject: string; preheader: string; html: string; text_body: string | null; saved_by: string | null; created_at: string };
export type EmailLogRow = { id: string; template_key: string; recipient: string; subject: string; kind: string; status: string; detail: string | null; created_at: string };

const json = async (response: Response | null) => response ? response.json().catch(() => null) : null;

async function problemOf(response: Response | null, what: string): Promise<string> {
  if (!response) return `No se pudo contactar con la base para ${what}.`;
  const body = await json(response) as { code?: string } | null;
  const missing = response.status === 404 || body?.code === 'PGRST205' || body?.code === '42P01';
  return missing ? `Falta aplicar la migración ${EMAIL_MIGRATION} en Supabase.` : `No se pudo ${what} (HTTP ${response.status}).`;
}

export function defaultStored(key: EmailKey): StoredTemplate {
  return { ...DEFAULT_TEMPLATES[key], source: 'default', updated_by: null, updated_at: null };
}

function rowToTemplate(key: EmailKey, row: Record<string, unknown>): StoredTemplate {
  return {
    key,
    subject: typeof row.subject === 'string' ? row.subject : '',
    preheader: typeof row.preheader === 'string' ? row.preheader : '',
    html: typeof row.html === 'string' ? row.html : '',
    text_body: typeof row.text_body === 'string' ? row.text_body : '',
    source: 'db',
    updated_by: typeof row.updated_by === 'string' ? row.updated_by : null,
    updated_at: typeof row.updated_at === 'string' ? row.updated_at : null,
  };
}

export async function loadEmailTemplates(): Promise<{ available: boolean; problem: string | null; templates: StoredTemplate[] }> {
  const defaults = () => EMAIL_KEYS.map(defaultStored);
  const response = await serviceRest(`email_templates?org_id=eq.${ORG}&select=key,subject,preheader,html,text_body,updated_by,updated_at`).catch(() => null);
  if (!response?.ok) return { available: false, problem: await problemOf(response, 'leer las plantillas'), templates: defaults() };
  const rows = await json(response);
  if (!Array.isArray(rows)) return { available: false, problem: 'La lectura de plantillas no devolvió filas legibles.', templates: defaults() };
  const byKey = new Map<string, Record<string, unknown>>();
  for (const row of rows as Array<Record<string, unknown>>) if (typeof row.key === 'string') byKey.set(row.key, row);
  const templates = EMAIL_KEYS.map(key => {
    const row = byKey.get(key);
    if (!row) return defaultStored(key);
    const template = rowToTemplate(key, row);
    // Una fila corrupta (asunto o HTML vacíos) no puede dejar un correo sin contenido: cae a la de por defecto.
    if (!template.subject.trim() || !template.html.trim()) return defaultStored(key);
    return template;
  });
  return { available: true, problem: null, templates };
}

export async function loadEmailTemplate(key: EmailKey): Promise<{ available: boolean; problem: string | null; template: StoredTemplate }> {
  const fallback = defaultStored(key);
  const response = await serviceRest(`email_templates?org_id=eq.${ORG}&key=eq.${key}&select=key,subject,preheader,html,text_body,updated_by,updated_at&limit=1`).catch(() => null);
  if (!response?.ok) return { available: false, problem: await problemOf(response, 'leer la plantilla'), template: fallback };
  const rows = await json(response);
  const row = Array.isArray(rows) ? rows[0] as Record<string, unknown> | undefined : undefined;
  if (!row) return { available: true, problem: null, template: fallback };
  const template = rowToTemplate(key, row);
  return { available: true, problem: null, template: !template.subject.trim() || !template.html.trim() ? fallback : template };
}

export type SaveResult =
  | { ok: true; template: StoredTemplate; version_recorded: boolean }
  | { ok: false; status: number; detail: string };

export async function saveEmailTemplate(key: EmailKey, input: unknown, by: string): Promise<SaveResult> {
  const checked = validateTemplateInput(key, input);
  if (!checked.ok) return { ok: false, status: 422, detail: checked.detail };
  const now = new Date().toISOString();
  const response = await serviceRest('email_templates?on_conflict=org_id,key', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=representation' },
    body: JSON.stringify({ org_id: ORG, key, subject: checked.template.subject, preheader: checked.template.preheader, html: checked.template.html, text_body: checked.template.text_body || null, updated_by: by, updated_at: now }),
  }).catch(() => null);
  if (!response?.ok) return { ok: false, status: 503, detail: await problemOf(response, 'guardar la plantilla') };
  const rows = await json(response);
  const row = Array.isArray(rows) ? rows[0] as Record<string, unknown> | undefined : undefined;
  const saved: StoredTemplate = row
    ? { ...rowToTemplate(key, row), updated_by: by, updated_at: typeof row.updated_at === 'string' ? row.updated_at : now }
    : { ...checked.template, source: 'db', updated_by: by, updated_at: now };
  // El historial es best-effort: si falla, la plantilla vigente ya quedó guardada y se declara que no se anotó.
  const version = await serviceRest('email_template_versions', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ org_id: ORG, template_key: key, subject: saved.subject, preheader: saved.preheader, html: saved.html, text_body: saved.text_body || null, saved_by: by }),
  }).catch(() => null);
  return { ok: true, template: saved, version_recorded: Boolean(version?.ok) };
}

export async function listEmailVersions(key: EmailKey, limit = 15): Promise<{ available: boolean; problem: string | null; rows: VersionRow[] }> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit) || 15)));
  const response = await serviceRest(`email_template_versions?org_id=eq.${ORG}&template_key=eq.${key}&select=id,subject,preheader,html,text_body,saved_by,created_at&order=created_at.desc&limit=${safeLimit}`).catch(() => null);
  if (!response?.ok) return { available: false, problem: await problemOf(response, 'leer el historial'), rows: [] };
  const rows = await json(response);
  return Array.isArray(rows) ? { available: true, problem: null, rows: rows as VersionRow[] } : { available: false, problem: 'El historial no devolvió filas legibles.', rows: [] };
}

export async function getEmailVersion(id: string, key: EmailKey): Promise<VersionRow | null> {
  if (!UUID.test(id)) return null;
  const response = await serviceRest(`email_template_versions?org_id=eq.${ORG}&id=eq.${id}&template_key=eq.${key}&select=id,subject,preheader,html,text_body,saved_by,created_at&limit=1`).catch(() => null);
  if (!response?.ok) return null;
  const rows = await json(response);
  return Array.isArray(rows) && rows[0] ? rows[0] as VersionRow : null;
}

export async function resetEmailTemplate(key: EmailKey): Promise<{ ok: true } | { ok: false; status: number; detail: string }> {
  const response = await serviceRest(`email_templates?org_id=eq.${ORG}&key=eq.${key}`, { method: 'DELETE' }).catch(() => null);
  if (!response?.ok) return { ok: false, status: 503, detail: await problemOf(response, 'restaurar la plantilla por defecto') };
  return { ok: true };
}

export type EmailLogInput = { template_key: string; recipient: string; subject: string; kind?: 'send' | 'test'; status: 'sent' | 'failed' | 'skipped'; detail?: string | null; provider_id?: string | null };

/** Best-effort: nunca lanza ni bloquea el envío. Devuelve si la fila quedó anotada. */
export async function logEmailSend(entry: EmailLogInput): Promise<boolean> {
  if (!isEmailKey(entry.template_key) && entry.template_key !== 'unknown') return false;
  const response = await serviceRest('email_log', {
    method: 'POST', headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      org_id: ORG, template_key: entry.template_key, recipient: entry.recipient.slice(0, 320), subject: entry.subject.slice(0, 300),
      kind: entry.kind ?? 'send', status: entry.status, detail: entry.detail ? entry.detail.slice(0, 500) : null, provider_id: entry.provider_id ?? null,
    }),
  }).catch(() => null);
  return Boolean(response?.ok);
}

export async function recentEmailLog(limit = 10): Promise<{ available: boolean; problem: string | null; rows: EmailLogRow[] }> {
  const safeLimit = Math.min(50, Math.max(1, Math.floor(Number(limit) || 10)));
  const response = await serviceRest(`email_log?org_id=eq.${ORG}&select=id,template_key,recipient,subject,kind,status,detail,created_at&order=created_at.desc&limit=${safeLimit}`).catch(() => null);
  if (!response?.ok) return { available: false, problem: await problemOf(response, 'leer el registro de envíos'), rows: [] };
  const rows = await json(response);
  return Array.isArray(rows) ? { available: true, problem: null, rows: rows as EmailLogRow[] } : { available: false, problem: 'El registro de envíos no devolvió filas legibles.', rows: [] };
}
