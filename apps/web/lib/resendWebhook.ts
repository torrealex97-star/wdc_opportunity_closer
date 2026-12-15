import { createHmac, timingSafeEqual } from 'node:crypto';

// Verificación de webhook de Resend con la firma Svix (sin dependencias externas).
// Cabeceras: svix-id, svix-timestamp, svix-signature (varias firmas separadas por espacio, formato `v1,<base64>`).
export const WEBHOOK_TOLERANCE_SECONDS = 5 * 60;

export function verifyResendSignature(input: {
  secret: string; id: string | null; timestamp: string | null; signature: string | null; rawBody: string; now?: number;
}): { ok: boolean; detail: string } {
  const secret = input.secret.trim();
  if (secret.length < 16) return { ok: false, detail: 'Falta RESEND_WEBHOOK_SECRET (mínimo 16 caracteres).' };
  if (!input.id || !input.timestamp || !input.signature) return { ok: false, detail: 'Faltan cabeceras de firma del webhook.' };
  const ts = Number(input.timestamp);
  if (!Number.isFinite(ts)) return { ok: false, detail: 'Marca de tiempo inválida.' };
  const nowSec = Math.floor((input.now ?? Date.now()) / 1000);
  if (Math.abs(nowSec - ts) > WEBHOOK_TOLERANCE_SECONDS) return { ok: false, detail: 'Firma caducada.' };
  const key = Buffer.from(secret.startsWith('whsec_') ? secret.slice(6) : secret, 'base64');
  const expected = createHmac('sha256', key).update(`${input.id}.${input.timestamp}.${input.rawBody}`).digest('base64');
  const candidates = input.signature.split(' ').map(part => part.trim()).filter(Boolean).map(part => part.includes(',') ? part.split(',').slice(1).join(',') : part);
  const a = Buffer.from(expected);
  const ok = candidates.some(candidate => {
    const b = Buffer.from(candidate);
    return a.length === b.length && timingSafeEqual(a, b);
  });
  return ok ? { ok: true, detail: 'Firma válida.' } : { ok: false, detail: 'Firma no válida.' };
}

export type NormalizedResendEvent = {
  id: string; type: string; recipient: string; providerId: string | null; occurredAt: string | null;
  detail: Record<string, unknown>;
};

/** Normaliza los campos que usamos del evento de Resend. Devuelve `null` si no hay tipo o destinatario. */
export function normalizeResendEvent(payload: unknown, fallbackId: string | null): NormalizedResendEvent | null {
  if (!payload || typeof payload !== 'object') return null;
  const root = payload as Record<string, unknown>;
  const type = typeof root.type === 'string' ? root.type.trim() : '';
  if (!type) return null;
  const data = (root.data && typeof root.data === 'object' ? root.data : {}) as Record<string, unknown>;
  const to = Array.isArray(data.to) ? data.to : typeof data.to === 'string' ? [data.to] : [];
  const recipient = to.map(value => typeof value === 'string' ? value.trim().toLowerCase() : '').find(Boolean) ?? '';
  const bounce = (data.bounce && typeof data.bounce === 'object' ? data.bounce : null) as Record<string, unknown> | null;
  const detail: Record<string, unknown> = {};
  if (typeof data.subject === 'string') detail.subject = data.subject.slice(0, 300);
  if (typeof data.from === 'string') detail.from = data.from.slice(0, 320);
  if (bounce && typeof bounce.type === 'string') detail.bounce_type = bounce.type.toLowerCase();
  if (bounce && typeof bounce.message === 'string') detail.reason = bounce.message.replace(/\s+/g, ' ').slice(0, 300);
  if (typeof data.reason === 'string') detail.reason = data.reason.replace(/\s+/g, ' ').slice(0, 300);
  const occurred = typeof root.created_at === 'string' && !Number.isNaN(Date.parse(root.created_at)) ? new Date(root.created_at).toISOString() : null;
  const id = typeof root.id === 'string' && root.id.trim() ? root.id.trim() : (fallbackId ?? '');
  if (!id) return null;
  return { id, type, recipient, providerId: typeof data.email_id === 'string' ? data.email_id : null, occurredAt: occurred, detail };
}
