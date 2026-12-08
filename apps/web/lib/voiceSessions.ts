import { ORG } from './external';
import { serviceRest } from './supabaseAuth';

// Llamadas de voz abiertas, guardadas en el servidor (`voice_sessions`, migración 20261209). Con ellas: el boleto vale una sola vez, una alumna
// no abre varias llamadas a la vez para saltarse el tope y una llamada que nunca se cerró se cobra al tope de su sesión.
export type OpenSession = { id: string; opened_at: string; max_seconds: number };
const GRACE_MS = 30_000, CHARGE_GRACE_SECONDS = 5;

/** Activas = dentro de su ventana (tope + 30 s de margen). Caducadas = pasaron la ventana y nadie las cerró. */
export function classifyOpenSessions(rows: OpenSession[], now = Date.now()) {
  const active: OpenSession[] = [], expired: OpenSession[] = [];
  for (const row of rows) (now - Date.parse(row.opened_at) > row.max_seconds * 1000 + GRACE_MS ? expired : active).push(row);
  return { active, expired };
}
/** Segundos a cobrar con el reloj del servidor, nunca más que el tope de la sesión (+5 s de margen de red). */
export const secondsToCharge = (row: Pick<OpenSession, 'opened_at' | 'max_seconds'>, now = Date.now()) =>
  Math.max(0, Math.min(Math.floor((now - Date.parse(row.opened_at)) / 1000), row.max_seconds + CHARGE_GRACE_SECONDS));

export async function readOpenSessions(studentId: string): Promise<OpenSession[] | null> {
  const r = await serviceRest(`voice_sessions?org_id=eq.${ORG}&student_id=eq.${studentId}&closed_at=is.null&select=id,opened_at,max_seconds&limit=20`).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : null;
  return Array.isArray(rows) ? rows as OpenSession[] : null;
}
export async function openSession(studentId: string, provider: string, maxSeconds: number): Promise<string | null> {
  const r = await serviceRest('voice_sessions', { method: 'POST', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ org_id: ORG, student_id: studentId, provider, max_seconds: Math.max(1, Math.min(600, Math.floor(maxSeconds))) }) }).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : null;
  return Array.isArray(rows) && typeof rows[0]?.id === 'string' ? rows[0].id : null;
}
/** Cierra UNA vez: devuelve la fila solo si estaba abierta (un segundo cierre del mismo boleto no encuentra nada y no cobra de nuevo). */
export async function closeSession(id: string, studentId: string, seconds: number): Promise<{ provider: string; opened_at: string; max_seconds: number } | null> {
  const r = await serviceRest(`voice_sessions?id=eq.${id}&org_id=eq.${ORG}&student_id=eq.${studentId}&closed_at=is.null`, {
    method: 'PATCH', headers: { Prefer: 'return=representation' }, body: JSON.stringify({ closed_at: new Date().toISOString(), seconds: Math.max(0, Math.min(700, Math.floor(seconds))) }),
  }).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : null;
  return Array.isArray(rows) && rows[0] ? rows[0] : null;
}
