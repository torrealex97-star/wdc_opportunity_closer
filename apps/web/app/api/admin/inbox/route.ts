import { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { loadInbox } from '../../../../lib/inbox';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Bandeja: las ofertas que esperan a una persona, con lo que cumplen y con cuántas alumnas encajan. Solo lectura; decidir va por /api/admin/external.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const board = await loadInbox();
  if (!board) return withCookies(Response.json({ detail: 'No se pudieron leer las ofertas que esperan decisión.' }, { status: 503 }), auth.setCookies);
  return withCookies(Response.json(board, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
