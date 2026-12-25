import { reserveVoice } from './voiceCast';
import { call, type ElevenResult } from './voiceElevenlabs';

// Cómo es el agente de voz en ElevenLabs. Esta es la única configuración buena: la app la crea y, si el agente guardado es de otra versión,
// la pone al día sola antes de abrir una llamada. Así nadie toca el panel de ElevenLabs y un cambio aquí llega a todas las llamadas.
export const AGENT_VERSION = 'wdc-voz-4';

export const agentBody = (name = 'WDC · Sala de práctica') => ({
  name, tags: [AGENT_VERSION],
  conversation_config: {
    agent: {
      language: 'es', first_message: '',
      prompt: {
        prompt: 'Eres un interlocutor de práctica comercial. El guion real se envía en cada sesión.',
        llm: 'claude-haiku-5-5', reasoning_effort: 'none', temperature: 0.8, max_tokens: 220, ignore_default_personality: true,
        built_in_tools: {
          // Cuelga quien llama o quien recibe, como en la vida real.
          end_call: { type: 'system', name: 'end_call', description: 'Cuelga cuando os habéis despedido, o cuando tu personaje colgaría de verdad. Despídete siempre antes con una frase corta.', params: { system_tool_type: 'end_call' } },
          skip_turn: { type: 'system', name: 'skip_turn', description: 'Quédate en silencio si te piden un momento para pensar o para mirar algo.', params: { system_tool_type: 'skip_turn' } },
        },
      },
    },
    asr: { quality: 'high', provider: 'scribe_v3_live', keywords: ['closer', 'setter', 'high ticket', 'CRM', 'lead', 'ticket', 'tasa de cierre', 'no-show', 'funnel', 'comisión'] },
    tts: { model_id: 'eleven_v4_turbo', expressive_mode: true, voice_id: reserveVoice('').id, stability: 0.45, similarity_boost: 0.8, speed: 1 },
    turn: {
      turn_model: 'turn_v3', turn_eagerness: 'normal', speculative_turn: true,
      // El método enseña a callar tras el precio: el cliente aguanta unos segundos antes de hablar.
      turn_timeout: 10, silence_end_call_timeout: 60,
      // «Ajá» o «vale» mientras el otro habla es escuchar, no interrumpir.
      interruption_ignore_terms: ['ajá', 'mm', 'mhm', 'vale', 'ya', 'claro', 'sí', 'ok', 'entiendo'],
      soft_timeout_config: { timeout_seconds: 2.5, message: 'Mm…', additional_soft_timeout_messages: ['A ver…', 'Pues…'], randomize_fillers: true, max_soft_timeouts_per_generation: 1, disable_until_first_user_message: true },
    },
    conversation: { max_duration_seconds: 600 },
  },
  platform_settings: {
    overrides: { conversation_config_override: { agent: { prompt: { prompt: true }, first_message: true, language: true }, tts: { voice_id: true } } },
    // A la alumna se le promete que no se guarda su audio: ni grabación ni conversaciones conservadas en el proveedor.
    privacy: { record_voice: false, retention_days: 0, delete_audio: true, delete_transcript_and_pii: true },
    // Sin una URL firmada por la app no se puede llamar: el identificador solo no basta para gastar minutos.
    auth: { enable_auth: true },
    call_limits: { daily_limit: 200, bursting_enabled: false },
  },
});

type Remote = { tags?: unknown; platform_settings?: { privacy?: { record_voice?: unknown; retention_days?: unknown }; auth?: { enable_auth?: unknown } } };
const isPrivate = (a: Remote) => a.platform_settings?.privacy?.record_voice === false && a.platform_settings.privacy.retention_days === 0;
/** Al día = nuestra versión y, pase lo que pase con ella, sin grabar. */
export const agentIsCurrent = (a: Remote) => Array.isArray(a.tags) && a.tags.includes(AGENT_VERSION) && isPrivate(a) && a.platform_settings?.auth?.enable_auth === true;

/** La misma ficha sin voz propia. Cada llamada manda la suya, así que una voz que la cuenta no pueda usar no impide lo importante: no grabar. */
export const withoutVoice = (body: ReturnType<typeof agentBody>) => {
  const { voice_id: _, ...tts } = body.conversation_config.tts;
  return { ...body, conversation_config: { ...body.conversation_config, tts } };
};
/** Falló por lo que pedimos (una voz, por ejemplo) y no por la clave ni porque ElevenLabs no responda. */
export const retryWithoutVoice = (r: { status: number }) => [400, 402, 403, 422].includes(r.status);

const path = (id: string) => `/v1/convai/agents/${encodeURIComponent(id)}`;
export const readAgent = (key: string, id: string) => call(key, path(id), { method: 'GET' }, d => d as Remote);

const checked = new Map<string, number>();
const RECHECK_MS = 3_600_000;
/** Deja el agente al día antes de llamar. Si no se puede confirmar que no graba, no hay llamada. */
export async function ensureAgent(key: string, id: string, { force = false, now = Date.now() } = {}): Promise<ElevenResult<'al_dia' | 'actualizado'>> {
  if (!force && now - (checked.get(id) ?? -Infinity) < RECHECK_MS) return { ok: true, value: 'al_dia' };
  const current = await readAgent(key, id);
  if (!current.ok) return current;
  if (!force && agentIsCurrent(current.value)) { checked.set(id, now); return { ok: true, value: 'al_dia' }; }
  const save = (body: object) => call(key, path(id), { method: 'PATCH', body: JSON.stringify(body) }, d => d as Remote);
  let saved = await save(agentBody());
  if (!saved.ok && retryWithoutVoice(saved)) saved = await save(withoutVoice(agentBody()));
  if (!saved.ok) return saved;
  if (!isPrivate(saved.value)) return { ok: false, kind: 'error', status: 502, detail: 'ElevenLabs no confirma que el agente no grabe la voz.' };
  checked.set(id, now);
  return { ok: true, value: 'actualizado' };
}
export const forgetAgents = () => checked.clear();
