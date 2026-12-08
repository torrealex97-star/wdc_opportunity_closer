import { ORG } from './external';
import { serviceRest } from './supabaseAuth';
import { dailyVoiceSeconds, globalVoiceUsd } from './voiceQuota';

// Ajustes de voz que el propietario cambia DESDE LA APP (tabla `voice_settings`): interruptor, topes y el agente de ElevenLabs.
// Las variables de entorno quedan como valor de respaldo: una fila guardada manda, también para apagar. Sin fila, nada cambia.
export type VoiceSettingsRow = { enabled?: boolean | null; monthly_usd?: number | null; daily_minutes?: number | null; elevenlabs_agent_id?: string | null };
export type EffectiveVoiceSettings = { enabled: boolean; monthlyUsd: number; dailySeconds: number; elevenlabsAgentId: string | null; source: 'propietario' | 'entorno' };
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
    source: row ? 'propietario' : 'entorno',
  };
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
  return { ok: true, value };
}

export async function readVoiceSettings(): Promise<VoiceSettingsRow | null> {
  const r = await serviceRest(`voice_settings?org_id=eq.${ORG}&select=enabled,monthly_usd,daily_minutes,elevenlabs_agent_id&limit=1`).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : null;
  return Array.isArray(rows) ? (rows[0] ?? null) : null;
}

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
