import type { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { RANGE_DAYS } from '../../../../lib/funnel';
import { loadQualifiedCost } from '../../../../lib/qualifiedCost';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Coste por oferta cualificada del periodo (y del tramo anterior), con desglose por mercado y fuente. Solo lectura,
// para cualquier operador. Usa la definición de cualificada del embudo y todo el gasto registrado del periodo.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const days = Number(request.nextUrl.searchParams.get('days'));
  const cost = await loadQualifiedCost((RANGE_DAYS as readonly number[]).includes(days) ? days : 7);
  if (!cost) return Response.json({ detail: 'No se pudo calcular el coste por oferta cualificada.' }, { status: 503 });
  return withCookies(Response.json(cost, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
