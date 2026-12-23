import type { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { loadMission } from '../../../../lib/missionLoad';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Métricas de la misión (solo lectura): válidas, coste, CPOV, duplicados, por fuente y término, anomalías y próximos ajustes.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const mission = await loadMission().catch(() => null);
  if (!mission) return Response.json({ detail: 'No se pudieron calcular las métricas de la misión.' }, { status: 503 });
  return withCookies(Response.json(mission, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
