// APIs: ¿me quedo sin servicio o sin presupuesto? Une la clave de cada proveedor con lo que lleva gastado este mes y dice
// cuándo tocaría su tope al ritmo actual. Módulo puro: el gasto y los topes llegan ya leídos.
export type Connection = { provider: string; name: string; hint?: string; paid_probe?: boolean; configured: boolean; last4: string | null; updated_by: string | null; updated_at: string | null; last_test_at: string | null; last_test_ok: boolean | null; last_test_detail: string | null };
type Cap = { cap_usd: number; cap_source: 'tabla' | 'entorno' | 'defecto' | 'propietario'; cap_updated_by: string | null; cap_updated_at: string | null; spent_usd: number | null };
export type SpendPayload = {
  month_from: string; table_ok: boolean; spent_readable: boolean; keys_readable: boolean;
  /** El tope que manda: la suma de todos los proveedores no puede pasar de aquí. */
  global: { cap_usd: number; spent_usd: number | null };
  providers: Array<Cap & { provider: string; name: string; configured: boolean | null; requests: number | null; partial: boolean; usd_per_request: number; note: string }>;
  apify: Cap & { configured: boolean; note: string | null };
};
export type Pace = { spent: number | null; cap: number; forecast: number | null; /** Día en que toca el tope este mes, `null` si no llega. */ ends: string | null; empty: boolean };
export type ApiKey = 'sin_clave' | 'sin_probar' | 'valida' | 'falla';
export type ApiRow = Connection & { group: ApiGroup; key: ApiKey; pace: Pace | null; money: (Cap & { requests: number | null; partial: boolean; usd_per_request: number | null; note: string }) | null; alert: string | null };

export const GROUPS = { ofertas: 'Traen ofertas', ia: 'IA', voz: 'Voz', correo: 'Correo' } as const;
export type ApiGroup = keyof typeof GROUPS;
const GROUP: Record<string, ApiGroup> = { groq: 'ia', openai: 'ia', elevenlabs: 'voz', deepgram: 'voz', resend: 'correo' };
const DAY = 864e5;

/** Ritmo = gasto del mes entre los días transcurridos (como mínimo uno: el primer día no se multiplica por horas sueltas). */
export function pace(spent: number | null, cap: number, now = new Date()): Pace {
  const from = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1), to = Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1);
  if (spent === null) return { spent, cap, forecast: null, ends: null, empty: false };
  const gone = Math.max(1, (now.getTime() - from) / DAY), perDay = spent / gone, forecast = spent + perDay * (to - now.getTime()) / DAY;
  const empty = cap > 0 && spent >= cap;
  const left = perDay > 0 && cap > 0 ? (cap - spent) / perDay : Infinity, at = now.getTime() + left * DAY;
  return { spent, cap, forecast, ends: !empty && at < to ? new Date(at).toISOString() : null, empty };
}

export function apiRows(connections: Connection[], spend: SpendPayload | null, now = new Date()): ApiRow[] {
  const rows = connections.map((c): ApiRow => {
    const metered = spend?.providers.find(p => p.provider === c.provider);
    const money = c.provider === 'apify' && spend ? { ...spend.apify, requests: null, partial: false, usd_per_request: null, note: 'Cuenta principal. Cobra por resultado de cada buscador.' } : metered ?? null;
    // La clave de Apify puede venir del servidor y no de esta pantalla: entonces también está conectada.
    const configured = c.configured || (c.provider === 'apify' && Boolean(spend?.apify.configured));
    const key: ApiKey = !configured ? 'sin_clave' : c.last_test_ok === null ? 'sin_probar' : c.last_test_ok ? 'valida' : 'falla';
    const p = money ? pace(money.spent_usd, money.cap_usd, now) : null;
    const alert = !configured ? null : key === 'falla' ? 'La clave falla' : p?.empty ? 'Tope agotado' : money?.cap_usd === 0 ? 'Tope a cero: no gasta' : p?.spent === null ? 'Gasto sin leer' : p?.ends ? 'Se queda sin tope' : null;
    return { ...c, configured, group: GROUP[c.provider] ?? 'ofertas', key, pace: p, money, alert };
  });
  const order = (r: ApiRow) => !r.configured ? 2 : r.alert ? 0 : 1;
  return rows.sort((a, b) => order(a) - order(b) || (b.pace?.spent ?? 0) - (a.pace?.spent ?? 0) || a.name.localeCompare(b.name, 'es'));
}
