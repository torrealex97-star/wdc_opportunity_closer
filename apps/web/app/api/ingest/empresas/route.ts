import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { companiesToProbe } from '../../../../lib/companyDiscovery';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 30;

// Qué empresas debe comprobar hoy el colector de portales de empresa y qué portales ya dieron ofertas. Solo con INGEST_TOKEN (el mismo que envía).
export async function GET(request: NextRequest) {
  const expected = process.env.INGEST_TOKEN ?? '', given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given), b = Buffer.from(expected);
  if (expected.length < 24 || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ detail: 'No autorizado.' }, { status: 401 });
  const result = await companiesToProbe().catch(() => null);
  if (!result) return Response.json({ detail: 'No se pudieron leer las ofertas.' }, { status: 503 });
  return Response.json(result, { headers: { 'Cache-Control': 'no-store' } });
}
