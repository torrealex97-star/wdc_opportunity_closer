import { ORG } from './external';
import { pagedRest, serviceRest } from './supabaseAuth';

// Ofertas guardadas en la cuenta de la alumna. Solo servidor: el `userId` sale siempre de la sesión.
export const MAX_SAVED = 300;
const mine = (userId: string) => `student_saved_offers?org_id=eq.${ORG}&user_id=eq.${encodeURIComponent(userId)}`;

/** Referencias válidas y sin repetir. `null` si no es una lista o trae algo que no es una referencia. */
export function cleanRefs(value: unknown): string[] | null {
  if (!Array.isArray(value) || value.length > MAX_SAVED) return null;
  if (!value.every(ref => typeof ref === 'string' && /^[\w:.-]{1,64}$/.test(ref))) return null;
  return [...new Set(value as string[])];
}

/** Las más recientes primero; `null` si no se pudieron leer (nunca «ninguna»). */
export async function listSaved(userId: string): Promise<string[] | null> {
  const read = await pagedRest<{ offer_ref: string }>(`${mine(userId)}&select=offer_ref`, 'created_at.desc,offer_ref.asc');
  return read ? read.rows.map(row => row.offer_ref) : null;
}

export async function addSaved(userId: string, refs: string[]): Promise<'ok' | 'full' | 'error'> {
  if (!refs.length) return 'ok';
  const current = await listSaved(userId);
  if (!current) return 'error';
  const fresh = refs.filter(ref => !current.includes(ref));
  if (!fresh.length) return 'ok';
  if (current.length + fresh.length > MAX_SAVED) return 'full';
  const r = await serviceRest('student_saved_offers?on_conflict=user_id,offer_ref', { method: 'POST', headers: { Prefer: 'resolution=ignore-duplicates,return=minimal' },
    body: JSON.stringify(fresh.map(offer_ref => ({ user_id: userId, org_id: ORG, offer_ref }))) }).catch(() => null);
  return r?.ok ? 'ok' : 'error';
}

export async function removeSaved(userId: string, refs: string[]): Promise<boolean> {
  // En tandas: la dirección de la petición tiene un largo máximo.
  for (let i = 0; i < refs.length; i += 50) {
    const list = refs.slice(i, i + 50).map(ref => `"${ref}"`).join(',');
    const r = await serviceRest(`${mine(userId)}&offer_ref=in.(${encodeURIComponent(list)})`, { method: 'DELETE' }).catch(() => null);
    if (!r?.ok) return false;
  }
  return true;
}

export async function eraseSaved(userId: string): Promise<boolean> {
  const r = await serviceRest(mine(userId), { method: 'DELETE' }).catch(() => null);
  return Boolean(r?.ok);
}
