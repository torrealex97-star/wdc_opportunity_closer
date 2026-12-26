import { NextRequest } from 'next/server';
import { originBlocked, withCookies } from '../../../../lib/adminAuth';
import { authenticateStudent } from '../../../../lib/studentAuth';
import { MAX_SAVED, addSaved, cleanRefs, listSaved, removeSaved } from '../../../../lib/savedOffersStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Guardadas de la alumna logueada. PATCH añade y quita, y es repetible sin efectos: devuelve siempre la lista completa.
const headers = { 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  const auth = await authenticateStudent(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status, headers });
  const saved = await listSaved(auth.student.user_id);
  return withCookies(saved ? Response.json({ saved }, { headers }) : Response.json({ detail: 'No se pudieron leer tus guardadas.' }, { status: 503, headers }), auth.setCookies);
}

export async function PATCH(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const auth = await authenticateStudent(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status, headers });
  const reply = (body: unknown, status = 200) => withCookies(Response.json(body, { status, headers }), auth.setCookies);
  const body = await request.json().catch(() => null) as { add?: unknown; remove?: unknown } | null;
  const add = cleanRefs(body?.add ?? []), remove = cleanRefs(body?.remove ?? []);
  if (!add || !remove || !add.length && !remove.length) return reply({ detail: 'Oferta no válida.' }, 422);
  const uid = auth.student.user_id;
  if (remove.length && !await removeSaved(uid, remove)) return reply({ detail: 'No se pudo quitar de guardadas.' }, 503);
  const added = await addSaved(uid, add);
  if (added === 'full') return reply({ detail: `Puedes guardar hasta ${MAX_SAVED} ofertas. Quita alguna para guardar otra.` }, 409);
  const saved = added === 'ok' ? await listSaved(uid) : null;
  return saved ? reply({ saved }) : reply({ detail: 'No se pudo guardar la oferta.' }, 503);
}
