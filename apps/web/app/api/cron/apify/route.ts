import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { publicBaseUrl } from '../../../../lib/adminAuth';
import { dailyAuto } from '../../../../lib/apifyAuto';
import { loadMetrics } from '../../../../lib/metrics';
import { loadMeter } from '../../../../lib/providerCaps';
import { skipPaidTier } from '../../../../lib/sourceTiers';
import { waterfallState } from '../../../../lib/waterfallStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;

// Los portales de Apify con reloj propio (2026-12-26). En la recogida general les quedaban 9 s y muchas pasadas acababan en «0 de 12
// arrancó». Mismas puertas que allí: solo si falta objetivo del día y cabe en el tope global; cada portal respeta su ritmo y su cuenta. Si
// el hueco o el gasto no se pueden leer, no se lanza nada nuevo y solo se recoge lo que ya estaba en marcha.
export async function GET(request: NextRequest) {
  const expected = process.env.CRON_SECRET ?? '', given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given), b = Buffer.from(expected);
  if (expected.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ detail: 'No autorizado.' }, { status: 401 });
  const deadline = Date.now() + 50_000;
  const [state, meter, metrics] = await Promise.all([waterfallState().catch(() => null), loadMeter().catch(() => null), loadMetrics().catch(() => null)]);
  const paid = skipPaidTier(metrics);
  const room = meter?.global.check(1), gap = state?.gap ?? null;
  const why = gap === null ? 'No se pudo leer cuánto falta para el objetivo de hoy.' : gap <= 0 ? 'Objetivo de hoy cubierto.' : !room?.ok ? room?.reason ?? 'No se pudo leer el gasto del mes.' : paid.skip ? paid.reason ?? 'Las fuentes gratuitas ya cubren el objetivo.' : null;
  const out = await dailyAuto(publicBaseUrl(request), { start: why === null, deadline }).catch((error: unknown) => ({ error: error instanceof Error ? error.message : String(error) }));
  const failed = 'error' in out;
  return Response.json({ lanza: why === null, ...(why ? { motivo: why } : {}), falta_hoy: gap, ...out }, { status: failed ? 500 : 200, headers: { 'Cache-Control': 'no-store' } });
}
