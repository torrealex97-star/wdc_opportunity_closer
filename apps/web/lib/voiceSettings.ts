import { ORG } from './external';
import { serviceRest } from './supabaseAuth';
import { dailyVoiceSeconds, globalVoiceUsd } from './voiceQuota';
import { parsePrices, type PriceOverride } from './voiceProvider';

// Ajustes de voz que el propietario cambia DESDE LA APP (tabla `voice_settings`): interruptor, topes y el agente de ElevenLabs.
// Las variables de entorno quedan como valor de respaldo: una fila guardada manda, también para apagar. Sin fila, nada cambia.
export type VoiceSettingsRow = { enabled?: boolean | null; monthly_usd?: number | null; daily_minutes?: number | null; elevenlabs_agent_id?: string | null; prices?: unknown; default_voice_id?: string | null; voice_ids?: unknown };
export type EffectiveVoiceSettings = { enabled: boolean; monthlyUsd: number; dailySeconds: number; elevenlabsAgentId: string | null; prices: PriceOverride; defaultVoiceId: string | null; voiceIds: Record<string, string>; source: 'propietario' | 'entorno' };
type Env = Record<string, string | undefined>;
const switchOn = (env: Env) => (env.VOICE_ROLEPLAY ?? '').trim().toLowerCase() === 'on';

export function effectiveVoiceSettings(row: VoiceSettingsRow | null, env: Env = process.env): EffectiveVoiceSettings {
  const dailyEnv = dailyVoiceSeconds(env);
  const daily = typeof row?.daily_minutes === 'number' && row.daily_minutes > 0 ? Math.min(600, Math.floor(row.daily_minutes * 60)) : dailyEnv;
  return {
    enabled: typeof row?.enabled === 'boolean' ? row.enabled : switchOn(env),
    monthlyUsd: typeof row?.monthly_usd === 'number' && row.monthly_usd > 0 ? row.monthly_usd : globalVoiceUsd(env),
    dailySeconds: daily,
    elevenlabsAgentId: row?.elevenlabs_agent_id ?? null,
    prices: parsePrices(row?.prices),
    defaultVoiceId: row?.default_voice_id ?? null,
    voiceIds: parseVoiceIds(row?.voice_ids),
    source: row ? 'propietario' : 'entorno',
  };
}

const VOICE_ID = /^[A-Za-z0-9]{6,60}$/;
const SCENARIO_ID = /^[a-z0-9-]{2,60}$/;
/** Voz por situación: solo ids de situación y de voz con forma válida; el resto se descarta. */
export function parseVoiceIds(input: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (input && typeof input === 'object') for (const [k, v] of Object.entries(input)) if (SCENARIO_ID.test(k) && typeof v === 'string' && VOICE_ID.test(v.trim())) out[k] = v.trim();
  return out;
}
const AGENT_ID = /^[A-Za-z0-9_-]{6,80}$/;
export function parseVoiceSettingsInput(input: unknown): { ok: true; value: VoiceSettingsRow } | { ok: false; error: string } {
  const body = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>;
  const value: VoiceSettingsRow = {};
  if ('enabled' in body) { if (typeof body.enabled !== 'boolean') return { ok: false, error: 'El interruptor debe ser sí o no.' }; value.enabled = body.enabled; }
  if ('monthly_usd' in body) {
    const n = Number(body.monthly_usd);
    if (!Number.isFinite(n) || n <= 0 || n > 5000) return { ok: false, error: 'El tope mensual debe ser un importe en USD entre 0 y 5000.' };
    value.monthly_usd = n;
  }
  if ('daily_minutes' in body) {
    const n = Number(body.daily_minutes);
    if (!Number.isFinite(n) || n <= 0 || n > 10) return { ok: false, error: 'Los minutos diarios por alumna van de 0 a 10.' };
    value.daily_minutes = n;
  }
  if ('elevenlabs_agent_id' in body) {
    const raw = typeof body.elevenlabs_agent_id === 'string' ? body.elevenlabs_agent_id.trim() : null;
    if (raw === null) return { ok: false, error: 'El agent_id debe ser texto.' };
    if (raw && !AGENT_ID.test(raw)) return { ok: false, error: 'El agent_id solo lleva letras, números, guiones y guion bajo.' };
    value.elevenlabs_agent_id = raw || null;
  }
  if ('prices' in body) {
    const prices = parsePrices(body.prices);
    const sent = body.prices && typeof body.prices === 'object' ? Object.keys(body.prices as object).length : 0;
    if (Object.keys(prices).length !== sent) return { ok: false, error: 'Algún precio no es válido: usa US$ por minuto, mayor que 0, con «bajo» menor o igual que «alto» y como máximo 5.' };
    value.prices = prices;
  }
  if ('default_voice_id' in body) {
    const raw = typeof body.default_voice_id === 'string' ? body.default_voice_id.trim() : null;
    if (raw === null) return { ok: false, error: 'La voz por defecto debe ser texto.' };
    if (raw && !VOICE_ID.test(raw)) return { ok: false, error: 'El id de voz solo lleva letras y números (6 a 60).' };
    value.default_voice_id = raw || null;
  }
  if ('voice_ids' in body) {
    const ids = parseVoiceIds(body.voice_ids);
    const sent = body.voice_ids && typeof body.voice_ids === 'object' ? Object.keys(body.voice_ids as object).length : 0;
    if (Object.keys(ids).length !== sent) return { ok: false, error: 'Alguna voz por situación no es válida (solo letras y números, 6 a 60).' };
    value.voice_ids = ids;
  }
  return { ok: true, value };
}

/** Con `readable`: el panel no puede confundir «no hay ajustes» con «no se pudieron leer», o guardaría los de fábrica encima de los buenos. */
export async function readVoiceSettingsState(): Promise<{ readable: boolean; row: VoiceSettingsRow | null }> {
  const r = await serviceRest(`voice_settings?org_id=eq.${ORG}&select=enabled,monthly_usd,daily_minutes,elevenlabs_agent_id,prices,default_voice_id,voice_ids&limit=1`).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : null;
  return { readable: Array.isArray(rows), row: Array.isArray(rows) ? (rows[0] ?? null) : null };
}
export const readVoiceSettings = async (): Promise<VoiceSettingsRow | null> => (await readVoiceSettingsState()).row;

export async function writeVoiceSettings(value: VoiceSettingsRow, by: string): Promise<{ ok: true } | { ok: false; error: string }> {
  const r = await serviceRest('voice_settings?on_conflict=org_id', {
    method: 'POST', headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({ org_id: ORG, ...value, updated_by: by, updated_at: new Date().toISOString() }),
  }).catch(() => null);
  if (r?.ok) return { ok: true };
  return { ok: false, error: r?.status === 404 ? 'Falta aplicar la migración 20261208_voice_settings.sql.' : 'No se pudo guardar.' };
}

/** Entorno efectivo: lo guardado en la app pisa las variables, para que `voiceStatus` y `voiceGate` lean un solo sitio. */
export function voiceEnv(row: VoiceSettingsRow | null, env: Env = process.env): Env {
  const e = effectiveVoiceSettings(row, env);
  return { ...env, VOICE_ROLEPLAY: e.enabled ? 'on' : 'off', VOICE_DAILY_MINUTES: String(e.dailySeconds / 60), VOICE_MONTHLY_USD: String(e.monthlyUsd) };
}
