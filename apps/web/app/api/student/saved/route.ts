import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { MAX_SAVED, addSaved, cleanRefs, listSaved, removeSaved } from '../../../../lib/savedOffersStore';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Guardadas de la alumna logueada. PATCH añade y quita, y es repetible sin efectos: devuelve siempre la lista completa.
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, saved: null }, 200, gate.preview.setCookies); // guarda en su navegador
  const saved = await listSaved(gate.auth.student.user_id);
  return saved ? noStoreJson({ saved }, 200, gate.auth.setCookies) : noStoreJson({ detail: 'No se pudieron leer tus guardadas.' }, 503, gate.auth.setCookies);
}

export async function PATCH(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const reply = (body: unknown, status = 200) => noStoreJson(body, status, gate.auth.setCookies);
  const body = await request.json().catch(() => null) as { add?: unknown; remove?: unknown } | null;
  const add = cleanRefs(body?.add ?? []), remove = cleanRefs(body?.remove ?? []);
  if (!add || !remove || !add.length && !remove.length) return reply({ detail: 'Oferta no válida.' }, 422);
  const uid = gate.auth.student.user_id;
  if (remove.length && !await removeSaved(uid, remove)) return reply({ detail: 'No se pudo quitar de guardadas.' }, 503);
  const added = await addSaved(uid, add);
  if (added === 'full') return reply({ detail: `Puedes guardar hasta ${MAX_SAVED} ofertas. Quita alguna para guardar otra.` }, 409);
  const saved = added === 'ok' ? await listSaved(uid) : null;
  return saved ? reply({ saved }) : reply({ detail: 'No se pudo guardar la oferta.' }, 503);
}
