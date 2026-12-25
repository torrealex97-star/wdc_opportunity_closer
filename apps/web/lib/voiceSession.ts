import { createHmac, hkdfSync, timingSafeEqual } from 'node:crypto';

// Sesión de voz continua con ElevenLabs Agents. El navegador abre la conversación con una URL firmada de un solo uso; el CONSUMO no lo
// declara el navegador: el servidor firma un boleto al abrir (con la hora y el tope de duración) y, al cerrar, cuenta desde su propio reloj.
export type Ticket = { id: string; sid: string; provider: string; startedAt: number; maxSeconds: number };
const TICKET_TTL_MS = 2 * 3_600_000;
const GRACE_SECONDS = 5;

const secret = () => {
  const root = process.env.ADMIN_SECRETS_KEY ?? process.env.SUPABASE_SERVICE_ROLE_KEY ?? process.env.SUPABASE_SECRET_KEY;
  if (!root) throw new Error('Sin clave de firma configurada');
  return Buffer.from(hkdfSync('sha256', root, 'wdc-voice', 'voice-ticket-v1', 32));
};
const mac = (body: string) => createHmac('sha256', secret()).update(body).digest('base64url');

export function signTicket(ticket: Ticket): string {
  const body = Buffer.from(JSON.stringify(ticket)).toString('base64url');
  return `${body}.${mac(body)}`;
}
export function verifyTicket(token: string, now = Date.now()): Ticket | null {
  const [body, sig] = String(token).split('.');
  if (!body || !sig) return null;
  const want = Buffer.from(mac(body)), got = Buffer.from(sig);
  if (want.length !== got.length || !timingSafeEqual(want, got)) return null;
  try {
    const t = JSON.parse(Buffer.from(body, 'base64url').toString('utf8')) as Ticket;
    if (typeof t.id !== 'string' || typeof t.sid !== 'string' || typeof t.provider !== 'string' || !Number.isFinite(t.startedAt) || !Number.isFinite(t.maxSeconds)) return null;
    return now - t.startedAt > TICKET_TTL_MS ? null : t;
  } catch { return null; }
}
/** Segundos a anotar: reloj del servidor, acotado al tope de la sesión más un pequeño margen de red. */
export const ticketSeconds = (t: Ticket, now = Date.now()) => Math.max(0, Math.min(Math.floor((now - t.startedAt) / 1000), t.maxSeconds + GRACE_SECONDS));

export const elevenOverrides = (input: { prompt: string; firstMessage?: string; voiceId?: string | null }) => ({
  agent: { prompt: { prompt: input.prompt }, ...(input.firstMessage ? { firstMessage: input.firstMessage } : {}), language: 'es' },
  ...(input.voiceId ? { tts: { voiceId: input.voiceId } } : {}),
});

/** Cómo contó el proveedor el fallo: lo que la cascada guarda como incidencia. */
export const classifyProviderStatus = (status: number): 'auth' | 'payment' | 'error' =>
  status === 401 || status === 403 ? 'auth' : status === 402 || status === 429 ? 'payment' : 'error';
