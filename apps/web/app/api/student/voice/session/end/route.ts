import { NextRequest } from 'next/server';
import { withCookies } from '../../../../../../lib/adminAuth';
import { authenticateStudent } from '../../../../../../lib/studentAuth';
import { studentByEmail } from '../../../../../../lib/students';
import { recordVoiceUsage } from '../../../../../../lib/voiceUsage';
import { recordVoiceEvent } from '../../../../../../lib/voiceEvents';
import { voiceEnv, readVoiceSettings } from '../../../../../../lib/voiceSettings';
import { ticketSeconds, verifyTicket } from '../../../../../../lib/voiceSession';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Cierra la conversación y anota el consumo. Los segundos salen del reloj del servidor desde el boleto firmado al abrir: el navegador no
// declara cuánto ha gastado. El tope diario acota lo anotado aunque el cierre se repita; el cliente lo envía una sola vez.
export async function POST(request: NextRequest) {
  const auth = await authenticateStudent(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const reply = (body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
  const row = await studentByEmail(auth.student.email);
  if (!row) return reply({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403);
  const body = await request.json().catch(() => ({})) as { ticket?: unknown; failed?: unknown };
  const ticket = typeof body.ticket === 'string' ? verifyTicket(body.ticket) : null;
  if (!ticket || ticket.sid !== row.id) return reply({ detail: 'Boleto no válido.' }, 422);
  if (body.failed === true) { await recordVoiceEvent(ticket.provider, 'error', 'La conexión de voz falló en el navegador.'); }
  const seconds = ticketSeconds(ticket);
  if (seconds < 1) return reply({ recorded_seconds: 0 });
  const env = voiceEnv(await readVoiceSettings());
  const result = await recordVoiceUsage({ studentId: row.id, provider: ticket.provider, seconds }, env);
  if (result.ok) { if (body.failed !== true) await recordVoiceEvent(ticket.provider, 'ok'); return reply({ recorded_seconds: result.seconds, remaining_seconds: result.remainingSeconds }); }
  return reply({ detail: result.error }, result.kind === 'cap' ? 200 : 503);
}
