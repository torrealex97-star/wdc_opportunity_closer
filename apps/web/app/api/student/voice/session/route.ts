import { NextRequest } from 'next/server';
import { withCookies } from '../../../../../lib/adminAuth';
import { authenticateStudent, operatorPreview } from '../../../../../lib/studentAuth';
import { studentByEmail } from '../../../../../lib/students';
import { voiceStatus } from '../../../../../lib/voice';
import { voiceGate } from '../../../../../lib/voiceQuota';
import { monthSummary, usedSecondsToday } from '../../../../../lib/voiceUsage';
import { effectiveVoiceSettings, readVoiceSettings, voiceEnv } from '../../../../../lib/voiceSettings';
import { currentCascade, recordVoiceEvent, secretFor } from '../../../../../lib/voiceEvents';
import { signedUrl } from '../../../../../lib/voiceElevenlabs';
import { elevenOverrides, signTicket, voiceSuffix } from '../../../../../lib/voiceSession';
import { estimateUsd } from '../../../../../lib/voiceProvider';
import { classifyOpenSessions, closeSession, openSession, readOpenSessions } from '../../../../../lib/voiceSessions';
import { recordVoiceUsage } from '../../../../../lib/voiceUsage';
import { scenarioById } from '../../../../../components/practiceScenarios';
import { buildPersonaPrompt } from '../../../practice/prompts';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Abre una conversación de voz continua para la sala de práctica. Comprueba interruptor, consentimiento, topes (diario y mensual) y proveedor
// sano; devuelve la URL firmada, el guion del personaje y un boleto firmado. Si algo falla, `fallback: 'browser'` dice a la interfaz que siga
// con la voz del navegador (siempre hay una vía): nunca se deja a la alumna sin sala.
export async function POST(request: NextRequest) {
  const auth = await authenticateStudent(request);
  if (!auth.ok) {
    const preview = auth.status === 401 ? await operatorPreview(request) : null;
    if (preview) return Response.json({ preview: true, detail: 'La llamada de voz no está disponible en la vista previa.', reason: 'preview', fallback: 'browser' }, { status: 403, headers: { 'Cache-Control': 'no-store' } });
    return Response.json({ detail: auth.detail }, { status: auth.status });
  }
  const reply = (body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
  const row = await studentByEmail(auth.student.email);
  if (!row) return reply({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403);
  const body = await request.json().catch(() => ({})) as { scenario_id?: unknown };
  const scenario = typeof body.scenario_id === 'string' ? scenarioById(body.scenario_id) : null;
  if (!scenario) return reply({ detail: 'Situación no válida.' }, 422);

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
  const gate = voiceGate({ usedSecondsToday: used, spentUsdMonth: month?.spentUsd ?? null, sessionEstimateUsd: estimateUsd('elevenlabs_agents', 60, settings.prices) ?? 0 }, env);
  if (!gate.allowed) return reply({ detail: 'Has llegado al límite de voz.', reason: gate.reason, fallback: 'browser' }, 429);

  // Hoy el cliente de voz habla con ElevenLabs. Si la cascada lo ha pausado o no hay clave/agente, se cae a la voz del navegador.
  const cascade = await currentCascade();
  const eleven = cascade.order.find(e => e.id === 'elevenlabs_agents');
  const agentId = settings.elevenlabsAgentId ?? process.env.ELEVENLABS_AGENT_ID ?? null;
  if (!eleven || eleven.state !== 'activo') return reply({ detail: 'El proveedor de voz no está disponible.', reason: eleven?.state ?? 'sin_leer', fallback: 'browser' }, 503);
  if (!agentId) return reply({ detail: 'Falta crear el agente de voz en el panel (sección Voz).', reason: 'sin_agente', fallback: 'browser' }, 503);
  const key = await secretFor('elevenlabs_agents');
  if (!key) return reply({ detail: 'No se pudo leer la clave de ElevenLabs.', fallback: 'browser' }, 503);

  const url = await signedUrl(key, agentId);
  if (!url.ok) {
    await recordVoiceEvent('elevenlabs_agents', url.kind, url.detail);
    return reply({ detail: 'El proveedor de voz no ha respondido.', reason: url.kind, fallback: 'browser' }, 502);
  }

  const role = scenario.kind === 'entrevista' ? 'entrevistador' : 'cliente';
  const prompt = buildPersonaPrompt(scenario, 1, null) + voiceSuffix(role);
  const maxSeconds = Math.min(gate.remainingSeconds, settings.dailySeconds);
  const sessionId = await openSession(row.id, 'elevenlabs_agents', maxSeconds);
  if (!sessionId) return reply({ detail: 'No se pudo abrir la llamada.', fallback: 'browser' }, 503);
  const ticket = signTicket({ id: sessionId, sid: row.id, provider: 'elevenlabs_agents', startedAt: Date.now(), maxSeconds });
  return reply({ provider: 'elevenlabs_agents', signed_url: url.value, overrides: elevenOverrides({ prompt, firstMessage: scenario.opening, voiceId: settings.voiceIds[scenario.id] ?? settings.defaultVoiceId }), max_seconds: maxSeconds, ticket });
}
