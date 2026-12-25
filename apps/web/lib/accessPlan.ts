// Qué acceso le toca a cada alumna según la app de ventas. Puro: no lee ni escribe nada.
// Regla del propietario (2026-12-25): al día → entra; impago con más de N días → pausa; al pagar → vuelve;
// devolución, cancelación o contracargo → sin acceso. Se pausa, nunca se borra. Quien no está en la lista no se toca.
export const CLIENT_STATES = ['al_dia', 'impago', 'reserva', 'contracargo', 'devolucion', 'cancelacion'] as const;
export type ClientState = (typeof CLIENT_STATES)[number];
export type Client = { email: string; estado: ClientState; dias_impago: number; acceso_retirado: boolean };
export type Account = { id: string; email: string; status: 'invited' | 'active' | 'paused'; user_id: string | null; access_by: 'scalix' | 'manual' | null };
export type Change = { action: 'add' | 'pause' | 'resume'; id: string | null; email: string; reason: string; to: 'invited' | 'active' | 'paused' };
export type AccessPlan = { changes: Change[]; same: number; unlisted: string[]; manual: Array<{ id: string; email: string }>; late: Array<{ email: string; days: number }>; reserved: number };

/** Una pasada no pausa a más gente de la que cabe esperar en un día normal: por encima, lo confirma una persona. */
export const pauseCap = (accounts: number) => Math.max(5, Math.ceil(accounts * 0.15));
/** Altas por pasada: cada una manda un correo. El resto entra en la siguiente. */
export const ADD_CAP = 20;
/** Una lista que encoge de golpe es casi siempre un fallo de lectura, no una oleada de bajas. */
export const shrunk = (total: number, before: number | null) => before !== null && total < before * 0.7;

const BLOCKED: Partial<Record<ClientState, string>> = { contracargo: 'Contracargo', devolucion: 'Devolución', cancelacion: 'Venta cancelada' };
export function blockReason(client: Client, graceDays: number): string | null {
  const gone = BLOCKED[client.estado];
  if (gone) return gone;
  if (client.acceso_retirado) return 'Acceso retirado por el equipo de ventas';
  return client.estado === 'impago' && client.dias_impago > graceDays ? `${client.dias_impago} días sin pagar` : null;
}

export function planAccess(accounts: readonly Account[], clients: readonly Client[], graceDays: number): AccessPlan {
  const plan: AccessPlan = { changes: [], same: 0, unlisted: [], manual: [], late: [], reserved: 0 };
  const byEmail = new Map(clients.map(client => [client.email.toLowerCase(), client]));
  for (const { id, email, status, user_id, access_by } of accounts) {
    const client = byEmail.get(email.toLowerCase());
    byEmail.delete(email.toLowerCase());
    if (access_by === 'manual') { plan.manual.push({ id, email }); continue; }
    if (!client) { plan.unlisted.push(email); continue; }
    if (client.estado === 'reserva') { plan.reserved++; continue; } // todavía no ha comprado: ni se da ni se quita
    const reason = blockReason(client, graceDays);
    if (reason && status !== 'paused') plan.changes.push({ action: 'pause', id, email, reason, to: 'paused' });
    // Solo vuelve sola quien pausó la sincronización: una pausa anterior del equipo se respeta.
    else if (!reason && status === 'paused' && access_by === 'scalix') plan.changes.push({ action: 'resume', id, email, reason: 'Vuelve a estar al día', to: user_id ? 'active' : 'invited' });
    else plan.same++;
    if (!reason && client.estado === 'impago') plan.late.push({ email, days: client.dias_impago });
  }
  for (const client of byEmail.values()) {
    if (client.estado === 'reserva') plan.reserved++;
    else if (!blockReason(client, graceDays)) plan.changes.push({ action: 'add', id: null, email: client.email.toLowerCase(), reason: 'Ha comprado', to: 'invited' });
  }
  return plan;
}

/** Respuesta de la app de ventas, o `null` si no es una lista completa y conocida: con la duda no se toca a nadie. */
export function parseClients(body: unknown): Client[] | null {
  const data = body as { version?: unknown; total?: unknown; clientes?: unknown } | null;
  if (data?.version !== 1 || !Array.isArray(data.clientes) || data.total !== data.clientes.length) return null;
  const out: Client[] = [];
  for (const item of data.clientes as Array<Record<string, unknown>>) {
    const days = item?.dias_impago;
    if (typeof item?.email !== 'string' || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(item.email) || !CLIENT_STATES.includes(item.estado as ClientState)
      || typeof days !== 'number' || !Number.isInteger(days) || days < 0 || typeof item.acceso_retirado !== 'boolean') return null;
    out.push({ email: item.email.toLowerCase(), estado: item.estado as ClientState, dias_impago: days, acceso_retirado: item.acceso_retirado });
  }
  return new Set(out.map(client => client.email)).size === out.length ? out : null;
}
