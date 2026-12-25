import { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { loadInsights } from '../../../../lib/insightsData';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Datos del Resumen y de Resultados por fuente en una sola lectura, sin datos personales. Solo lectura.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const insights = await loadInsights();
  if (!insights) return Response.json({ detail: 'No se pudieron leer las ofertas ni las candidaturas ahora mismo.' }, { status: 503 });
  return withCookies(Response.json(insights, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
