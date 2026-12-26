import type { NextRequest } from 'next/server';
import { originBlocked } from '../../../../../lib/adminAuth';
import { jsonObject } from '../../../../../lib/jsonBody';
import { noStoreJson, studentGate } from '../../../../../lib/studentAuth';
import { studentByEmail } from '../../../../../lib/students';
import { voiceStatus } from '../../../../../lib/voice';
import { voiceGate } from '../../../../../lib/voiceQuota';
import { monthSummary, usedSecondsToday } from '../../../../../lib/voiceUsage';
import { effectiveVoiceSettings, readVoiceSettings, voiceEnv } from '../../../../../lib/voiceSettings';
import { currentCascade, recordVoiceEvent, secretFor } from '../../../../../lib/voiceEvents';
import { signedUrl, voicePlan } from '../../../../../lib/voiceElevenlabs';
import { elevenOverrides, signTicket } from '../../../../../lib/voiceSession';
import { ensureAgent } from '../../../../../lib/voiceAgent';
import { CAST, freePlanVoice, reserveVoice } from '../../../../../lib/voiceCast';
import { loadPracticeContext, type PracticeContext } from '../../../../../lib/practiceContext';
import { loadPracticeConfig } from '../../../../../lib/practiceRubricStore';
import { estimateUsd } from '../../../../../lib/voiceProvider';
import { classifyOpenSessions, closeSession, openSession, readOpenSessions } from '../../../../../lib/voiceSessions';
import { recordVoiceUsage } from '../../../../../lib/voiceUsage';
import { scenarioById } from '../../../../../components/practiceScenarios';
import { buildVoicePrompt, voiceOpening } from '../../../practice/prompts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lo hablado antes de un corte, para retomarlo. Lo manda el navegador: se acota y solo cuenta como conversación. */
function readHistory(value: unknown): Array<{ role: 'user' | 'coach'; content: string }> {
  if (!Array.isArray(value)) return [];
  return value.slice(-16).flatMap(item => {
    const { role, content } = (item ?? {}) as { role?: unknown; content?: unknown };
    return (role === 'user' || role === 'coach') && typeof content === 'string' && content.trim() ? [{ role: role as 'user' | 'coach', content: content.replace(/\s+/g, ' ').trim().slice(0, 400) }] : [];
  });
}

// Abre una conversación de voz continua para la sala de práctica. Comprueba interruptor, consentimiento, topes (diario y mensual) y proveedor
// sano; devuelve la URL firmada, el guion del personaje y un boleto firmado. Si algo falla, `fallback: 'browser'` dice a la interfaz que siga
// con la voz del navegador (siempre hay una vía): nunca se deja a la alumna sin sala.
export async function POST(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, detail: 'La llamada de voz no está disponible en la vista previa.', reason: 'preview', fallback: 'browser' }, 403, gate.preview.setCookies);
  const auth = gate.auth;
  const reply = (body: unknown, status = 200) => noStoreJson(body, status, auth.setCookies);
  const row = await studentByEmail(auth.student.email);
  if (!row) return reply({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403);
  const body = await jsonObject(request) as { scenario_id?: unknown; application_id?: unknown; include_profile?: unknown; history?: unknown; retry?: unknown; stock_voice?: unknown };
  const scenario = typeof body.scenario_id === 'string' ? scenarioById(body.scenario_id) : null;
  if (!scenario) return reply({ detail: 'Situación no válida.' }, 422);

  // Con una candidatura suya, quien entrevista conoce el anuncio. Se comprueba que es suya antes de gastar nada.
  let context: PracticeContext | null = null;
  if (body.application_id !== undefined && body.application_id !== null) {
    if (typeof body.application_id !== 'string' || !uuid.test(body.application_id)) return reply({ detail: 'Candidatura no válida.' }, 422);
    const loaded = await loadPracticeContext(auth.student.user_id, body.application_id, body.include_profile === true);
    if (!loaded.ok) return reply({ detail: loaded.detail, reason: 'candidatura' }, loaded.status);
    context = loaded.context;
  }

  const status = await voiceStatus(row.id);
  if (!status.enabled) return reply({ detail: 'La voz no está disponible ahora mismo.', reason: status.reason, fallback: 'browser' }, 403);
  const settingsRow = await readVoiceSettings();
  const env = voiceEnv(settingsRow);
  const settings = effectiveVoiceSettings(settingsRow);
  // Llamadas abiertas: las que pasaron su tope sin cerrarse se cobran al tope; si queda una viva, no se abre otra (una sola llamada por alumna).
  const open = await readOpenSessions(row.id);
  if (open === null) return reply({ detail: 'No se pudo comprobar tus llamadas abiertas.', fallback: 'browser' }, 503);
  const { active, expired } = classifyOpenSessions(open);
  for (const old of expired) {
    const closed = await closeSession(old.id, row.id, old.max_seconds);
    if (closed) await recordVoiceUsage({ studentId: row.id, provider: closed.provider, seconds: closed.max_seconds, prices: settings.prices }, env);
  }
  if (active.length > 0) return reply({ detail: 'Ya tienes una llamada abierta. Ciérrala antes de abrir otra.', reason: 'already_open', fallback: 'browser' }, 409);
  const [used, month] = await Promise.all([usedSecondsToday(row.id), monthSummary()]);
  const voice = voiceGate({ usedSecondsToday: used, spentUsdMonth: month?.spentUsd ?? null, sessionEstimateUsd: estimateUsd('elevenlabs_agents', 60, settings.prices) ?? 0 }, env);
  if (!voice.allowed) return reply({ detail: 'Has llegado al límite de voz.', reason: voice.reason, fallback: 'browser' }, 429);

  // Hoy el cliente de voz habla con ElevenLabs. Si la cascada lo ha pausado o no hay clave/agente, se cae a la voz del navegador.
  const cascade = await currentCascade();
  const eleven = cascade.order.find(e => e.id === 'elevenlabs_agents');
  const agentId = settings.elevenlabsAgentId ?? process.env.ELEVENLABS_AGENT_ID ?? null;
  if (!eleven || eleven.state !== 'activo') return reply({ detail: 'El proveedor de voz no está disponible.', reason: eleven?.state ?? 'sin_leer', fallback: 'browser' }, 503);
  if (!agentId) return reply({ detail: 'Falta crear el agente de voz en el panel (sección Voz).', reason: 'sin_agente', fallback: 'browser' }, 503);
  const key = await secretFor('elevenlabs_agents');
  if (!key) return reply({ detail: 'No se pudo leer la clave de ElevenLabs.', fallback: 'browser' }, 503);

  const [agent, plan] = await Promise.all([ensureAgent(key, agentId), voicePlan(key)]);
  if (!agent.ok) {
    await recordVoiceEvent('elevenlabs_agents', agent.kind, `Al preparar el agente: ${agent.detail}`);
    return reply({ detail: 'El proveedor de voz no ha respondido.', reason: agent.kind, fallback: 'browser' }, 502);
  }
  const onlyFree = plan === 'gratis' ? freePlanVoice(scenario.id) : undefined;
  if (onlyFree === null) return reply({ detail: 'La llamada de voz no está disponible ahora.', reason: 'plan_gratis', fallback: 'browser' }, 503);
  const url = await signedUrl(key, agentId);
  if (!url.ok) {
    await recordVoiceEvent('elevenlabs_agents', url.kind, url.detail);
    return reply({ detail: 'El proveedor de voz no ha respondido.', reason: url.kind, fallback: 'browser' }, 502);
  }

  const history = readHistory(body.history), criteria = await loadPracticeConfig();
  // Repetir un momento: el personaje vuelve a decir su última frase y ella contesta otra vez.
  const last = history.at(-1), retry = body.retry === true && last?.role === 'coach';
  const prompt = buildVoicePrompt(scenario, context, { rubrics: criteria.rubrics, history, retry });
  const firstMessage = retry ? last.content : voiceOpening(scenario, context, history.length > 0);
  // Manda la voz que eligió el propietario; si no, la del reparto. `stock_voice` es el segundo intento, cuando esa voz no abre la llamada.
  // Con la cuenta gratuita solo suena una voz «Default»: se usa directamente, sin perder un intento.
  const voiceId = onlyFree ?? (body.stock_voice === true ? reserveVoice(scenario.id).id : settings.voiceIds[scenario.id] ?? settings.defaultVoiceId ?? CAST[scenario.id]?.id);
  const maxSeconds = Math.min(voice.remainingSeconds, settings.dailySeconds);
  const sessionId = await openSession(row.id, 'elevenlabs_agents', maxSeconds);
  if (!sessionId) return reply({ detail: 'No se pudo abrir la llamada.', fallback: 'browser' }, 503);
  const ticket = signTicket({ id: sessionId, sid: row.id, provider: 'elevenlabs_agents', startedAt: Date.now(), maxSeconds });
  return reply({ provider: 'elevenlabs_agents', signed_url: url.value, overrides: elevenOverrides({ prompt, firstMessage, voiceId }), max_seconds: maxSeconds, ticket });
}
