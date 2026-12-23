import type { NextRequest } from 'next/server';
import { normalizeResendEvent, verifyResendSignature } from '../../../../lib/resendWebhook';
import { ingestResendEvent } from '../../../../lib/emailFlowStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Webhook de Resend: firma Svix verificada con el cuerpo crudo. Guarda el evento en `email_events`
// y bloquea automáticamente los rebotes duros y las quejas para cuidar la reputación de la cuenta.
export async function POST(request: NextRequest) {
  const secret = (process.env.RESEND_WEBHOOK_SECRET ?? '').trim();
  if (secret.length < 16) return Response.json({ detail: 'Webhook de Resend no configurado (falta RESEND_WEBHOOK_SECRET).' }, { status: 503 });
  const rawBody = await request.text();
  const verified = verifyResendSignature({
    secret, rawBody,
    id: request.headers.get('svix-id'), timestamp: request.headers.get('svix-timestamp'), signature: request.headers.get('svix-signature'),
  });
  if (!verified.ok) return Response.json({ detail: verified.detail }, { status: 400 });
  let payload: unknown;
  try { payload = JSON.parse(rawBody); } catch { return Response.json({ detail: 'Cuerpo JSON no válido.' }, { status: 400 }); }
  const event = normalizeResendEvent(payload, request.headers.get('svix-id'));
  if (!event) return Response.json({ detail: 'Evento sin tipo o identificador.' }, { status: 400 });
  const out = await ingestResendEvent(event);
  if (!out.ok) return Response.json({ detail: out.problem }, { status: 503 });
  return Response.json({ ok: true, suppressed: out.suppressed });
}
