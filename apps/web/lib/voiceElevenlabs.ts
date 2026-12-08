import { classifyProviderStatus } from './voiceSession';

// Llamadas a la API de ElevenLabs (agentes de voz). Todo con la clave guardada en APIs; nada de esto llega al navegador salvo la URL firmada.
const base = () => (process.env.ELEVENLABS_API_BASE ?? 'https://api.elevenlabs.io').replace(/\/$/, '');
export type ElevenResult<T> = { ok: true; value: T } | { ok: false; kind: 'auth' | 'payment' | 'error'; status: number; detail: string };

async function call<T>(key: string, path: string, init: RequestInit, pick: (data: Record<string, unknown>) => T | null): Promise<ElevenResult<T>> {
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

/** Voz por defecto de ElevenLabs («Rachel», multilingüe); se cambia después desde el panel de ElevenLabs sin tocar el código. */
const DEFAULT_VOICE = '21m00Tcm4TlvDq8ikWAM';
export const createAgent = (key: string, name: string, overridesBody: object) =>
  call(key, '/v1/convai/agents/create', {
    method: 'POST',
    body: JSON.stringify({
      name,
      conversation_config: { agent: { language: 'es', first_message: '', prompt: { prompt: 'Eres un interlocutor de práctica comercial. El guion real se envía en cada sesión.', llm: 'gpt-4o-mini' } }, tts: { model_id: 'eleven_flash_v2_5', voice_id: DEFAULT_VOICE }, turn: { turn_timeout: 8 } },
      ...overridesBody,
    }),
  }, d => typeof d.agent_id === 'string' ? d.agent_id : null);
