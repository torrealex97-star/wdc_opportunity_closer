import { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { loadPreview, readProfile } from '../../../../lib/preview';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Probar ofertas: lo que vería una alumna con el perfil indicado y por qué no ve el resto. Solo lectura; el perfil es inventado, no de una persona.
export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const params = request.nextUrl.searchParams, board = await loadPreview(readProfile(params), params.get('fresh') === '1');
  if (!board) return withCookies(Response.json({ detail: 'No se pudieron leer las ofertas publicadas.' }, { status: 503 }), auth.setCookies);
  return withCookies(Response.json(board, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
