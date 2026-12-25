import { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { loadSourceBoard } from '../../../../lib/sourceBoardData';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Panel de fuentes: recuentos por fuente, día, mercado y puesto, búsquedas y gasto. Solo lectura, para cualquier operador.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const board = await loadSourceBoard();
  if (!board) return withCookies(Response.json({ detail: 'No se pudo leer lo que han dado las fuentes ahora mismo.' }, { status: 503 }), auth.setCookies);
  return withCookies(Response.json(board, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
