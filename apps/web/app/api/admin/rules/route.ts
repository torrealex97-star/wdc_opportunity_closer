import { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { loadRuleBoard } from '../../../../lib/ruleBoard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Recogida y reglas: qué se pierde en cada regla, con ejemplos. Solo lectura, para cualquier operador.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const days = Number(request.nextUrl.searchParams.get('days') ?? 30), source = request.nextUrl.searchParams.get('source') ?? '';
  if (![7, 30].includes(days) || !/^[a-z0-9-]{0,60}$/.test(source)) return withCookies(Response.json({ detail: 'Periodo o fuente no válidos.' }, { status: 422 }), auth.setCookies);
  const board = await loadRuleBoard(days, source);
  if (!board) return withCookies(Response.json({ detail: 'No se pudo leer lo que han descartado las reglas.' }, { status: 503 }), auth.setCookies);
  return withCookies(Response.json(board, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
