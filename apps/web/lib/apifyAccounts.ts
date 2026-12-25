import { ORG } from './external';
import { decryptSecret, encryptSecret } from './secrets';
import { parseMonthlyUsd } from './spendPlan';
import { serviceRest } from './supabaseAuth';

// Cuentas de Apify además de la principal. Cada portal usa UNA cuenta, la que elige el propietario; sin elección, la principal.
// Cuando una cuenta se queda sin saldo, sus portales esperan: la app no salta sola a otra cuenta (cada una tiene su tope y
// Apify no permite repartirse el uso entre cuentas personales sin su autorización).
export type ApifyAccount = { id: string; name: string; last4: string; monthly_usd: number; enabled: boolean; sources: string[] };
/** `ready: false` = la migración 20261225 no está aplicada: solo existe la cuenta principal. */
export type Accounts = { ready: boolean; rows: ApifyAccount[] };
type Stored = { id: string; name: string; last4: string; monthly_usd: number | string; enabled: boolean };

const TABLE = `apify_accounts?org_id=eq.${ORG}`, LINKS = `apify_account_sources?org_id=eq.${ORG}`;
export const ACCOUNT_ID_RE = /^[0-9a-f]{8}-[0-9a-f-]{27}$/;

/** `null` = no se pudo leer. Quien vaya a gastar debe parar: no se sabe de qué cuenta saldría. */
export async function listAccounts(): Promise<Accounts | null> {
  const accounts = await serviceRest(`${TABLE}&select=id,name,last4,monthly_usd,enabled&order=created_at.asc`).catch(() => null);
  if (!accounts) return null;
  if (accounts.status === 404) return { ready: false, rows: [] };
  const rows = accounts.ok ? await accounts.json().catch(() => null) as Stored[] | null : null;
  if (!Array.isArray(rows)) return null;
  if (!rows.length) return { ready: true, rows: [] };
  const linked = await serviceRest(`${LINKS}&select=source,account_id`).catch(() => null);
  const links = linked?.ok ? await linked.json().catch(() => null) as Array<{ source: string; account_id: string }> | null : null;
  if (!Array.isArray(links)) return null;
  return { ready: true, rows: rows.map(({ id, name, last4, monthly_usd, enabled }) => ({ id, name, last4, enabled, monthly_usd: Number(monthly_usd), sources: links.filter(link => link.account_id === id).map(link => link.source) })) };
}
export const accountOf = (accounts: Accounts, source: string): ApifyAccount | null => accounts.rows.find(row => row.sources.includes(source)) ?? null;

export async function accountToken(id: string): Promise<string | null> {
  const response = await serviceRest(`${TABLE}&id=eq.${id}&select=secret_ciphertext&limit=1`).catch(() => null);
  const rows = response?.ok ? await response.json().catch(() => null) as Array<{ secret_ciphertext: string }> | null : null;
  try { return rows?.[0] ? decryptSecret(rows[0].secret_ciphertext) : null; } catch { return null; }
}

/** Dueño de una clave según Apify. Lectura de cuenta: no gasta. */
export async function whoIs(token: string): Promise<{ ok: true; user: string | null } | { ok: false; error: string }> {
  const response = await fetch(`${(process.env.APIFY_API_BASE ?? 'https://api.apify.com').replace(/\/$/, '')}/v2/users/me`, { cache: 'no-store', signal: AbortSignal.timeout(15000), headers: { Authorization: `Bearer ${token}` } }).catch(() => null);
  if (!response) return { ok: false, error: 'Apify no respondió. Reintenta en un momento.' };
  if (!response.ok) return { ok: false, error: response.status === 401 || response.status === 403 ? 'Apify rechazó la clave.' : `Apify respondió con un error (HTTP ${response.status}).` };
  const body = await response.json().catch(() => null) as { data?: { id?: unknown } } | null;
  return { ok: true, user: typeof body?.data?.id === 'string' ? body.data.id : null };
}

export type AccountInput = { name?: unknown; secret?: unknown; monthly_usd?: unknown; enabled?: unknown };
type Saved = { ok: true } | { ok: false; status: number; error: string };
const no = (status: number, error: string): Saved => ({ ok: false, status, error });

/** Crea (`id` null) o cambia una cuenta. Una clave nueva se comprueba con Apify antes de guardarla. */
export async function saveAccount(id: string | null, input: AccountInput, by: string, mainToken: string | null): Promise<Saved> {
  const row: Record<string, unknown> = {};
  if (input.name !== undefined || !id) {
    const name = typeof input.name === 'string' ? input.name.trim() : '';
    if (name.length < 2 || name.length > 60) return no(422, 'Pon un nombre de 2 a 60 letras.');
    row.name = name;
  }
  if (input.monthly_usd !== undefined || !id) {
    const usd = parseMonthlyUsd(input.monthly_usd);
    if (usd === null) return no(422, 'El tope del mes debe estar entre 1 y 5000 US$.');
    row.monthly_usd = usd;
  }
  if (input.enabled !== undefined) { if (typeof input.enabled !== 'boolean') return no(422, 'Valor no válido.'); row.enabled = input.enabled; }
  if (input.secret !== undefined || !id) {
    const secret = typeof input.secret === 'string' ? input.secret.trim() : '';
    if (secret.length < 8 || secret.length > 400 || /\s/.test(secret)) return no(422, 'La clave no parece válida.');
    const [owner, main] = await Promise.all([whoIs(secret), mainToken ? whoIs(mainToken) : null]);
    if (!owner.ok) return no(422, owner.error);
    // La misma cuenta dos veces gastaría el mismo saldo con dos topes distintos.
    if (secret === mainToken || (owner.user && main?.ok && main.user === owner.user)) return no(409, 'Esa clave es de tu cuenta principal, que ya está conectada.');
    Object.assign(row, { secret_ciphertext: encryptSecret(secret), last4: secret.slice(-4), apify_user_id: owner.user });
  }
  if (!Object.keys(row).length) return no(422, 'No hay nada que cambiar.');
  Object.assign(row, { updated_by: by, updated_at: new Date().toISOString() });
  const response = await (id
    ? serviceRest(`${TABLE}&id=eq.${id}`, { method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify(row) })
    : serviceRest('apify_accounts', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ org_id: ORG, ...row }) })).catch(() => null);
  if (response?.status === 409) return no(409, 'Esa cuenta de Apify ya está añadida.');
  if (response?.status === 404) return no(503, 'Falta activar las cuentas en la base de datos (migración 20261225_apify_accounts.sql).');
  if (!response?.ok) return no(503, 'No se pudo guardar la cuenta.');
  const saved = await response.json().catch(() => null);
  return id && Array.isArray(saved) && !saved.length ? no(404, 'Esa cuenta ya no existe. Recarga la página.') : { ok: true };
}

/** Con búsquedas en marcha no se borra: sin su clave no se podría recoger lo que ya se ha pagado. */
export async function deleteAccount(id: string): Promise<Saved> {
  const running = await serviceRest(`apify_runs?org_id=eq.${ORG}&account_id=eq.${id}&finished_at=is.null&status=in.(RUNNING,SUCCEEDED)&select=id&limit=1`).catch(() => null);
  const rows = running?.ok ? await running.json().catch(() => null) : null;
  if (!Array.isArray(rows)) return no(503, 'No se pudo comprobar si tiene búsquedas en marcha.');
  if (rows.length) return no(409, 'Tiene una búsqueda en marcha. Espera a que termine para borrarla.');
  const response = await serviceRest(`${TABLE}&id=eq.${id}`, { method: 'DELETE' }).catch(() => null);
  return response?.ok ? { ok: true } : no(503, 'No se pudo borrar la cuenta.');
}

/** Asigna un portal a una cuenta; `null` lo devuelve a la principal. */
export async function assignSource(source: string, account: string | null, by: string): Promise<Saved> {
  const response = await (account
    ? serviceRest('apify_account_sources?on_conflict=org_id,source', { method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' }, body: JSON.stringify({ org_id: ORG, source, account_id: account, updated_by: by, updated_at: new Date().toISOString() }) })
    : serviceRest(`${LINKS}&source=eq.${encodeURIComponent(source)}`, { method: 'DELETE' })).catch(() => null);
  return response?.ok ? { ok: true } : no(503, 'No se pudo cambiar la cuenta del portal.');
}
