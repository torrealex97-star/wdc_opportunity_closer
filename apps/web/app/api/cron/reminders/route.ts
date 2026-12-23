import type { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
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
  const result = await runReminders(await liveReminderDeps(() => Date.now() > end));
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
