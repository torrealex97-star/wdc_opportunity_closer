import { classifyProviderStatus } from './voiceSession';

// Llamadas a la API de ElevenLabs (agentes de voz). Todo con la clave guardada en APIs; nada de esto llega al navegador salvo la URL firmada.
const base = () => (process.env.ELEVENLABS_API_BASE ?? 'https://api.elevenlabs.io').replace(/\/$/, '');
export type ElevenResult<T> = { ok: true; value: T } | { ok: false; kind: 'auth' | 'payment' | 'error'; status: number; detail: string };

export async function call<T>(key: string, path: string, init: RequestInit, pick: (data: Record<string, unknown>) => T | null): Promise<ElevenResult<T>> {
  try {
    const response = await fetch(`${base()}${path}`, { ...init, headers: { 'xi-api-key': key, 'Content-Type': 'application/json', ...(init.headers ?? {}) }, signal: AbortSignal.timeout(15000), cache: 'no-store' });
    const data = await response.json().catch(() => ({})) as Record<string, unknown>;
    if (!response.ok) {
      const d = data.detail as { message?: string } | string | undefined;
      const detail = (typeof d === 'string' ? d : d?.message) ?? `HTTP ${response.status}`;
      return { ok: false, kind: classifyProviderStatus(response.status), status: response.status, detail: String(detail).slice(0, 200) };
    }
    const value = pick(data);
    return value === null ? { ok: false, kind: 'error', status: 502, detail: 'Respuesta inesperada de ElevenLabs.' } : { ok: true, value };
  } catch {
    return { ok: false, kind: 'error', status: 0, detail: 'ElevenLabs no responde.' };
  }
}

export const signedUrl = (key: string, agentId: string) =>
  call(key, `/v1/convai/conversation/get-signed-url?agent_id=${encodeURIComponent(agentId)}`, { method: 'GET' }, d => typeof d.signed_url === 'string' ? d.signed_url : null);

export const createAgent = (key: string, body: object) =>
  call(key, '/v1/convai/agents/create', { method: 'POST', body: JSON.stringify(body) }, d => typeof d.agent_id === 'string' ? d.agent_id : null);

export type VoicePlan = 'gratis' | 'pago';
const plans = new Map<string, { plan: VoicePlan; at: number }>();
/** Plan de la cuenta. `null` = no se pudo leer (hay claves sin ese permiso): no se da por gratuita. */
export async function voicePlan(key: string, now = Date.now()): Promise<VoicePlan | null> {
  const known = plans.get(key);
  if (known && now - known.at < 600_000) return known.plan;
  const read = await call(key, '/v1/user/subscription', { method: 'GET' }, d => typeof d.tier === 'string' ? d.tier : null);
  if (!read.ok) return null;
  const plan: VoicePlan = read.value === 'free' ? 'gratis' : 'pago';
  plans.set(key, { plan, at: now });
  return plan;
}
