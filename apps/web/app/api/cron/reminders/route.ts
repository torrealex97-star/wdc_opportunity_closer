import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { publicBaseUrl } from '../../../../lib/adminAuth';
import { runAccessSync } from '../../../../lib/accessSync';
import { runReminders } from '../../../../lib/studentReminders';
import { liveReminderDeps } from '../../../../lib/studentRemindersStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
const BUDGET_MS = 40_000;

// Vercel Cron llama aquí con `Authorization: Bearer $CRON_SECRET`. El flujo nace apagado y solo envía
// a alumnas con recordatorios activados; cada correo lleva una baja firmada que funciona sin sesión.
export async function GET(request: NextRequest) {
  const expected = process.env.CRON_SECRET ?? '', given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given), b = Buffer.from(expected);
  if (expected.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ detail: 'No autorizado.' }, { status: 401 });
  const end = Date.now() + BUDGET_MS;
  // Primero los accesos (hasta 20 s): a quien se le acaba de pausar no se le manda un recordatorio. Sin conexión con
  // Scalix no hace nada, y en simulación solo calcula. Un fallo aquí no puede dejar sin recordatorios a las demás.
  const syncEnd = Date.now() + 20_000;
  const access = await runAccessSync({ apply: true, redirectTo: `${publicBaseUrl(request)}/alumna/reset`, outOfTime: () => Date.now() > syncEnd })
    .catch(() => ({ ok: false as const, detail: 'La sincronización de accesos falló.' }));
  const result = await runReminders(await liveReminderDeps(() => Date.now() > end));
  return Response.json({ ...result, accesos: access && (access.ok ? { encendida: access.live, hechos: access.applied, fallidos: access.failed, en_espera: access.held } : { error: access.detail }) }, { headers: { 'Cache-Control': 'no-store' } });
}
