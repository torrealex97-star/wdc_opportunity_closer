import { ORG } from './external';
import { isIP } from './ipLiteral';
import { decryptSecret, encryptSecret } from './secrets';
import { inviteStudent } from './students';
import { pagedRest, serviceRest } from './supabaseAuth';
import { ADD_CAP, parseClients, pauseCap, planAccess, shrunk, type Account, type AccessPlan, type Client } from './accessPlan';

// Accesos según la app de ventas (Scalix): se lee por su API con una clave propia de solo lectura. Este repo no usa su base
// ni sus claves. Nace en simulación (`live: false`): calcula y enseña, no cambia nada.
type Stored = { url: string; secret_ciphertext: string; last4: string; live: boolean; grace_days: number; last_total: number | null; last_run_at: string | null; last_ok: boolean | null; last_detail: string | null };
export type SyncSettings = Omit<Stored, 'secret_ciphertext' | 'last_total'>;
export type LogRow = { action: 'add' | 'pause' | 'resume'; reason: string; created_at: string; email: string | null };
/** `held`: por qué no se ha aplicado todo. `applied`/`failed`: cambios hechos y fallidos en esta pasada. */
export type SyncResult = { ok: true; live: boolean; plan: AccessPlan; applied: number; failed: number; emailsFailed: number; held: string | null; needsConfirm: boolean } | { ok: false; detail: string };

const TABLE = `access_sync_settings?org_id=eq.${ORG}`;
const list = async <T,>(response: Response | null): Promise<T[] | null> => {
  const rows = response?.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows as T[] : null;
};

/** `null` = no se pudo leer; `ready: false` = la migración 20261226 no está aplicada. */
async function readSettings(): Promise<{ ready: boolean; row: Stored | null } | null> {
  const response = await serviceRest(`${TABLE}&select=url,secret_ciphertext,last4,live,grace_days,last_total,last_run_at,last_ok,last_detail&limit=1`).catch(() => null);
  if (response?.status === 404) return { ready: false, row: null };
  const rows = await list<Stored>(response);
  return rows && { ready: true, row: rows[0] ?? null };
}

export async function accessOverview(): Promise<{ ready: boolean; settings: SyncSettings | null; log: LogRow[] } | null> {
  const read = await readSettings();
  if (!read) return null;
  if (!read.ready || !read.row) return { ready: read.ready, settings: null, log: [] };
  const log = await list<Omit<LogRow, 'email'> & { students: { email: string } | null }>(await serviceRest(`student_access_log?org_id=eq.${ORG}&select=action,reason,created_at,students(email)&order=created_at.desc&limit=30`).catch(() => null));
  if (!log) return null;
  const { secret_ciphertext: _s, last_total: _t, ...settings } = read.row; void _s; void _t;
  return { ready: true, settings, log: log.map(({ students, ...row }) => ({ ...row, email: students?.email ?? null })) };
}

/** Dirección de la API de ventas: https, sin credenciales, con dominio real. La clave viaja a ella, así que no vale cualquiera. */
export function parseSalesUrl(value: unknown): string | null {
  let url: URL;
  try { url = new URL(typeof value === 'string' ? value.trim() : ''); } catch { return null; }
  if (url.username || url.password || url.search || url.hash || url.href.length > 300) return null;
  if (/^https?:$/.test(url.protocol) && (process.env.URL_GUARD_TEST_ALLOW ?? '').split(',').includes(url.host)) return url.href;
  const host = url.hostname.toLowerCase();
  if (url.protocol !== 'https:' || url.port || !host.includes('.') || host.startsWith('[') || isIP(host) || /\.(local|internal|localhost|lan|intranet)$/.test(host)) return null;
  return url.href;
}

async function fetchClients(url: string, key: string): Promise<{ clients: Client[] } | { error: string }> {
  // `manual`: una redirección no se sigue, para que la clave no acabe en otro sitio.
  const response = await fetch(url, { cache: 'no-store', redirect: 'manual', signal: AbortSignal.timeout(30_000), headers: { Authorization: `Bearer ${key}`, Accept: 'application/json' } }).catch(() => null);
  if (!response) return { error: 'Scalix no respondió. No se ha cambiado ningún acceso.' };
  if (response.status === 401 || response.status === 403) return { error: 'Scalix rechazó la clave: puede que la hayan desconectado allí. No se ha cambiado ningún acceso.' };
  if (!response.ok) return { error: `Scalix no pudo dar la lista completa (respuesta ${response.status}). No se ha cambiado ningún acceso.` };
  const clients = parseClients(await response.json().catch(() => null));
  if (!clients) return { error: 'La respuesta de Scalix no es una lista completa de clientes. Revisa que la dirección sea la de «API». No se ha cambiado ningún acceso.' };
  return clients.length ? { clients } : { error: 'Scalix devolvió una lista vacía. No se ha cambiado ningún acceso.' };
}

type Saved = { ok: true } | { ok: false; status: number; detail: string };
const no = (status: number, detail: string): Saved => ({ ok: false, status, detail });
/** Guarda la conexión o sus ajustes. Una dirección o clave nueva se prueba antes y vuelve siempre a simulación. */
export async function saveSettings(input: { url?: unknown; secret?: unknown; grace_days?: unknown; live?: unknown }, by: string): Promise<Saved> {
  const read = await readSettings();
  if (!read) return no(503, 'No se pudo leer la conexión.');
  if (!read.ready) return no(503, 'Falta aplicar la migración 20261226_access_sync.sql (la aplica el propietario).');
  const change: Record<string, unknown> = { updated_by: by, updated_at: new Date().toISOString() };
  if (input.grace_days !== undefined) {
    if (!Number.isInteger(input.grace_days) || (input.grace_days as number) < 0 || (input.grace_days as number) > 90) return no(422, 'Los días de margen van de 0 a 90.');
    change.grace_days = input.grace_days;
  }
  if (input.url !== undefined || input.secret !== undefined) {
    const url = parseSalesUrl(input.url), secret = typeof input.secret === 'string' ? input.secret.trim() : '';
    if (!url) return no(422, 'Pega la dirección de la API que enseña Scalix, con https.');
    if (secret.length < 20 || secret.length > 200 || /\s/.test(secret)) return no(422, 'La clave no parece válida.');
    const test = await fetchClients(url, secret);
    if ('error' in test) return no(422, test.error);
    Object.assign(change, { url, secret_ciphertext: encryptSecret(secret), last4: secret.slice(-4), live: false, last_total: test.clients.length, last_run_at: null, last_ok: null, last_detail: null });
  } else {
    if (!read.row) return no(409, 'Primero conecta Scalix.');
    if (typeof input.live === 'boolean') change.live = input.live;
  }
  const response = read.row
    ? await serviceRest(TABLE, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify(change) }).catch(() => null)
    : await serviceRest('access_sync_settings', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ org_id: ORG, ...change }) }).catch(() => null);
  return response?.ok ? { ok: true } : no(503, 'No se pudo guardar la conexión.');
}
export const disconnect = async () => (await serviceRest(TABLE, { method: 'DELETE' }).catch(() => null))?.ok === true;

/** Deja de decidirse a mano: la próxima pasada vuelve a seguir a la app de ventas. */
export async function followSales(id: string): Promise<boolean> {
  if (!/^[0-9a-f-]{36}$/.test(id)) return false;
  // Una pausa a mano pasa a poder levantarse sola; si está activa, simplemente deja de estar fijada.
  const patch = (filter: string, access_by: string | null) => serviceRest(`students?org_id=eq.${ORG}&id=eq.${id}&${filter}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ access_by }) }).catch(() => null);
  const paused = await list(await patch('status=eq.paused', 'scalix'));
  if (paused?.length) return true;
  return Boolean((await list(await patch('status=neq.paused', null)))?.length);
}

/**
 * Una pasada. Con `apply` y la sincronización encendida cambia accesos; si no, solo enseña qué haría.
 * `confirm`: una persona ha visto que hay muchas pausas (o que la lista ha encogido) y dice que es correcto.
 */
export async function runAccessSync({ apply, confirm = false, redirectTo, outOfTime = () => false }: { apply: boolean; confirm?: boolean; redirectTo: string; outOfTime?: () => boolean }): Promise<SyncResult | null> {
  const read = await readSettings();
  if (!read) return { ok: false, detail: 'No se pudo leer la conexión con Scalix.' };
  if (!read.row) return null;
  const { row } = read;
  const note = (ok: boolean, detail: string, total?: number) => serviceRest(TABLE, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ last_run_at: new Date().toISOString(), last_ok: ok, last_detail: detail.slice(0, 300), ...(total === undefined ? {} : { last_total: total }) }) }).catch(() => null);
  const stop = async (detail: string): Promise<SyncResult> => { await note(false, detail); return { ok: false, detail }; };

  let key: string;
  try { key = decryptSecret(row.secret_ciphertext); } catch { return stop('No se pudo abrir la clave guardada: vuelve a conectar Scalix.'); }
  const [found, accounts] = await Promise.all([
    fetchClients(row.url, key),
    pagedRest<Account>(`students?org_id=eq.${ORG}&select=id,email,user_id,status,access_by,created_at`, 'created_at.desc,id.desc'),
  ]);
  if ('error' in found) return stop(found.error);
  if (!accounts || accounts.truncated) return stop('No se pudo leer la lista completa de alumnas. No se ha cambiado ningún acceso.');

  const plan = planAccess(accounts.rows, found.clients, row.grace_days), total = found.clients.length;
  const pauses = plan.changes.filter(change => change.action === 'pause').length, cap = pauseCap(accounts.rows.length);
  const small = shrunk(total, row.last_total), needsConfirm = !confirm && (small || pauses > cap);
  const live = apply && row.live;
  let held = !needsConfirm ? null
    : small ? `La lista de Scalix ha pasado de ${row.last_total} a ${total} clientes. No se cambia nada hasta que lo confirmes.`
      : `Hay ${pauses} pausas de golpe, más de las ${cap} normales. Las altas y reactivaciones siguen; las pausas esperan a que las confirmes.`;
  let applied = 0, failed = 0, emailsFailed = 0, adds = 0;
  if (live && !(needsConfirm && small)) for (const change of plan.changes) {
    if (outOfTime()) { held ??= 'No dio tiempo a todo: el resto se hará en la próxima pasada.'; break; }
    if (change.action === 'pause' && needsConfirm) continue;
    if (change.action === 'add' && adds >= ADD_CAP) { held ??= `Se dan ${ADD_CAP} altas por pasada: el resto, en la próxima.`; continue; }
    let id = change.id;
    if (change.action === 'add') {
      adds++;
      const out = await inviteStudent(change.email, 'Scalix', redirectTo).catch(() => ({ ok: false, emailSent: false }));
      if (!out.ok) { failed++; continue; }
      if (!out.emailSent) emailsFailed++;
      id = (await list<{ id: string }>(await serviceRest(`students?org_id=eq.${ORG}&email=eq.${encodeURIComponent(change.email)}&select=id&limit=1`).catch(() => null)))?.[0]?.id ?? null;
    } else {
      // El filtro vuelve a mirar el origen al escribir: si alguien del equipo acaba de decidir a mano, gana.
      const guard = change.action === 'pause' ? 'status=neq.paused&or=(access_by.is.null,access_by.eq.scalix)' : 'status=eq.paused&access_by=eq.scalix';
      const done = await list(await serviceRest(`students?org_id=eq.${ORG}&id=eq.${id}&${guard}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ status: change.to, access_by: change.action === 'pause' ? 'scalix' : null }) }).catch(() => null));
      if (!done?.length) { failed++; continue; }
    }
    applied++;
    if (id) await serviceRest('student_access_log', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ org_id: ORG, student_id: id, action: change.action, reason: change.reason }) }).catch(() => null);
  }
  const detail = held ?? (failed ? `${failed} cambios no se pudieron hacer: se reintentan en la próxima pasada.` : live ? `${applied} cambios hechos.` : `Simulación: ${plan.changes.length} cambios posibles.`);
  // La referencia de tamaño no se baja mientras la lista encogida esté sin confirmar.
  await note(!held && !failed, detail, needsConfirm && small ? undefined : total);
  return { ok: true, live, plan, applied, failed, emailsFailed, held, needsConfirm };
}
