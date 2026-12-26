import type { NextRequest } from 'next/server';
import { originBlocked } from '../../../../../../lib/adminAuth';
import { jsonObject } from '../../../../../../lib/jsonBody';
import { noStoreJson, studentGate } from '../../../../../../lib/studentAuth';
import { studentByEmail } from '../../../../../../lib/students';
import { recordVoiceUsage } from '../../../../../../lib/voiceUsage';
import { closeSession } from '../../../../../../lib/voiceSessions';
import { effectiveVoiceSettings, voiceEnv, readVoiceSettings } from '../../../../../../lib/voiceSettings';
import { ticketSeconds, verifyTicket } from '../../../../../../lib/voiceSession';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Cierra la conversación y anota el consumo. Los segundos salen del reloj del servidor desde el boleto firmado al abrir: el navegador no
// declara cuánto ha gastado. Un cierre repetido no vuelve a cobrar (voice_sessions.closed_at).
export async function POST(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ recorded_seconds: 0, preview: true }, 200, gate.preview.setCookies);
  const auth = gate.auth;
  const row = await studentByEmail(auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, auth.setCookies);
  const body = await jsonObject(request) as { ticket?: unknown; failed?: unknown };
  const ticket = typeof body.ticket === 'string' ? verifyTicket(body.ticket) : null;
  if (!ticket || ticket.sid !== row.id) return noStoreJson({ detail: 'Boleto no válido.' }, 422, auth.setCookies);
  // `failed` lo declara el navegador: sirve para el mensaje de la alumna, pero NO alimenta la cascada (una alumna no puede pausar el proveedor de todas).
  const seconds = ticketSeconds(ticket);
  // El boleto vale UNA vez: si la llamada ya estaba cerrada (reintento, doble clic o barrido), no se cobra de nuevo.
  const closed = await closeSession(ticket.id, row.id, seconds);
  if (!closed) return noStoreJson({ recorded_seconds: 0, already_closed: true }, 200, auth.setCookies);
  if (seconds < 1) return noStoreJson({ recorded_seconds: 0 }, 200, auth.setCookies);
  const settingsRow = await readVoiceSettings();
  const env = voiceEnv(settingsRow);
  const result = await recordVoiceUsage({ studentId: row.id, provider: ticket.provider, seconds, prices: effectiveVoiceSettings(settingsRow).prices }, env);
  if (result.ok) return noStoreJson({ recorded_seconds: result.seconds, remaining_seconds: result.remainingSeconds }, 200, auth.setCookies);
  return noStoreJson({ detail: result.error }, result.kind === 'cap' ? 200 : 503, auth.setCookies);
}
