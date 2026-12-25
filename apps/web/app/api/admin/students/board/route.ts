import { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../../lib/adminAuth';
import { loadStudentBoard } from '../../../../../lib/studentBoard';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Tablero de Alumnas: paso de cada una y qué la frena. Solo lectura; del perfil solo sale si está listo.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const board = await loadStudentBoard();
  if (!board) return Response.json({ detail: 'No se pudieron leer las alumnas y sus candidaturas ahora mismo.' }, { status: 503 });
  return withCookies(Response.json(board, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
