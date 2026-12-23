import type { NextRequest } from 'next/server';
import { remindersSecret, verifyReminderUnsub } from '../../../../lib/studentReminders';
import { optOutRemindersByUserId } from '../../../../lib/emailFlowStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Baja de recordatorios desde el enlace del correo. Como en la baja de ofertas, GET solo muestra la
// confirmación (los escáneres de enlaces abren los enlaces del correo); la baja real es el POST.
const HTML = { 'content-type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex' };
const page = (title: string, body: string, status = 200) => new Response(
  `<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>body{font:16px/1.5 system-ui,sans-serif;max-width:32rem;margin:3rem auto;padding:0 1rem}button{font:inherit;padding:.6rem 1rem;cursor:pointer}</style></head><body><h1>${title}</h1>${body}</body></html>`,
  { status, headers: HTML },
);
const parse = (params: URLSearchParams) => {
  const u = params.get('u') ?? '', t = params.get('t') ?? '', kind = params.get('k') ?? 'reminders', secret = remindersSecret(process.env);
  return secret && kind === 'reminders' && /^[0-9a-f-]{36}$/i.test(u) && verifyReminderUnsub(u, t, secret) ? { u, t } : null;
};
const invalid = () => page('Enlace no válido', '<p>Este enlace de baja no es válido o ha caducado. Puedes desactivar los recordatorios desde tu perfil en la plataforma.</p>', 400);

export async function GET(request: NextRequest) {
  const ok = parse(request.nextUrl.searchParams);
  if (!ok) return invalid();
  return page('Darte de baja de los recordatorios', '<p>Dejarás de recibir recordatorios de práctica por email. Puedes volver a activarlos cuando quieras desde tu perfil.</p><form method="post" action="/api/email/unsubscribe?u=' + encodeURIComponent(ok.u) + '&amp;k=reminders&amp;t=' + encodeURIComponent(ok.t) + '"><button type="submit">Darme de baja de los recordatorios</button></form>');
}
export async function POST(request: NextRequest) {
  const ok = parse(request.nextUrl.searchParams);
  if (!ok) return invalid();
  const saved = await optOutRemindersByUserId(ok.u);
  return saved
    ? page('Baja confirmada', '<p>Listo: no recibirás más recordatorios de práctica por email.</p>')
    : page('No pudimos darte de baja', '<p>Ha habido un problema. Inténtalo de nuevo en unos minutos o desactívalos desde tu perfil.</p>', 503);
}
