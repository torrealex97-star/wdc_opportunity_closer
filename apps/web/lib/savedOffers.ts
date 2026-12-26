import { SAVED_OFFERS_KEY, SAVED_SYNCED_KEY } from './studentLocalData';

// Guardadas vistas desde el navegador. Con sesión mandan las de la cuenta y el navegador es solo una copia; sin sesión, o si
// la cuenta no responde, se sigue guardando aquí. `SAVED_SYNCED_KEY` dice si la copia ya está subida: mientras falte, lo del
// navegador se SUMA a la cuenta; cuando está, gana la cuenta (así, quitar una en el móvil la quita también en el ordenador).
type Box = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
export type Saved = { ids: string[]; account: boolean };
const box = (): Box | null => { try { return window.localStorage; } catch { return null; } };

export function localSaved(storage: Box | null = box()): string[] {
  try {
    const value: unknown = JSON.parse(storage?.getItem(SAVED_OFFERS_KEY) ?? '[]');
    return Array.isArray(value) ? value.filter((id): id is string => typeof id === 'string') : [];
  } catch { return []; }
}
function keep(storage: Box | null, ids: string[], synced: boolean) {
  try {
    storage?.setItem(SAVED_OFFERS_KEY, JSON.stringify(ids));
    if (synced) storage?.setItem(SAVED_SYNCED_KEY, '1'); else storage?.removeItem(SAVED_SYNCED_KEY);
  } catch { if (!synced) throw new Error('Este navegador no deja guardar ofertas. Entra en tu espacio para guardarlas en tu cuenta.'); }
}
async function call(method: 'GET' | 'PATCH', body?: unknown): Promise<{ status: number; saved: string[] | null; detail?: string }> {
  const r = await fetch('/api/student/saved', { method, cache: 'no-store', ...(body ? { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) } : {}) });
  const data = await r.json().catch(() => null) as { saved?: unknown; detail?: string } | null;
  return { status: r.status, saved: r.ok && Array.isArray(data?.saved) ? data.saved as string[] : null, detail: data?.detail };
}

export async function loadSaved(storage: Box | null = box()): Promise<Saved> {
  const here = localSaved(storage);
  try {
    let { saved } = await call('GET');
    if (!saved) return { ids: here, account: false };
    let synced = false; try { synced = storage?.getItem(SAVED_SYNCED_KEY) === '1'; } catch { /* sin almacenamiento */ }
    const missing = synced ? [] : here.filter(id => !saved!.includes(id));
    if (missing.length) {
      saved = (await call('PATCH', { add: missing })).saved;
      if (!saved) return { ids: here, account: false }; // no se pudo subir: lo de aquí sigue intacto y se reintenta al volver
    }
    keep(storage, saved, true);
    return { ids: saved, account: true };
  } catch { return { ids: here, account: false }; }
}

/** Añade o quita. Con cuenta, si falla se lanza el motivo y no cambia nada; sin ella se guarda aquí y se subirá al entrar. */
export async function changeSaved(now: Saved, change: { add?: string[]; remove?: string[] }, storage: Box | null = box()): Promise<Saved> {
  if (now.account) {
    const out = await call('PATCH', change);
    if (out.saved) { keep(storage, out.saved, true); return { ids: out.saved, account: true }; }
    if (out.status !== 401) throw new Error(out.detail ?? 'No se pudo guardar la oferta.');
  }
  const ids = [...now.ids.filter(id => !change.remove?.includes(id)), ...(change.add ?? []).filter(id => !now.ids.includes(id))];
  keep(storage, ids, false);
  return { ids, account: false };
}
