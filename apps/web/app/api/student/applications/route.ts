import type { NextRequest } from 'next/server';
import { jsonObject } from '../../../../lib/jsonBody';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { getAppProfile } from '../../../../lib/applicationProfile';
import { buildCopyData, deleteApplication, listApplications, markApplied, prepareApplication, updateApplication } from '../../../../lib/applications';
import { getProfile } from '../../../../lib/students';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Candidaturas ASISTIDAS de la alumna logueada: borrador + datos para copiar + seguimiento. Aquí NO hay envío: ni correo, ni
// formularios de terceros, ni contacto con la empresa. El user_id sale siempre de la sesión.
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, applications: [], truncated: false, copy: [], assisted_only: true }, 200, gate.preview.setCookies);
  const uid = gate.auth.student.user_id;
  const [page, base, app] = await Promise.all([listApplications(uid), getProfile(uid), getAppProfile(uid)]);
  if (!page) return Response.json({ detail: 'No se pudieron leer tus candidaturas.' }, { status: 503 });
  // `truncated`: se leyó hasta el tope. La vista lo dice en vez de dar una lista corta por completa.
  return noStoreJson({ applications: page.rows, truncated: page.truncated, copy: buildCopyData(base, app), assisted_only: true }, 200, gate.auth.setCookies);
}

export async function POST(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const body = await jsonObject(request) as { offer_id?: unknown; applied?: unknown; title?: unknown; company?: unknown; url?: unknown; source?: unknown };
  // `applied: true` marca la oferta como enviada sin necesitar borrador previo (ofertas del motor y externas).
  const out = body.applied === true
    ? await markApplied(gate.auth.student.user_id, { id: body.offer_id, title: body.title, company: body.company, url: body.url, source: body.source })
    : await prepareApplication(gate.auth.student.user_id, { id: body.offer_id, title: body.title, company: body.company, url: body.url, source: body.source });
  return out.ok ? noStoreJson({ ok: true, created: out.created, application: out.application }, out.created ? 201 : 200, gate.auth.setCookies) : Response.json({ detail: out.detail }, { status: out.status });
}

export async function PATCH(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const body = await jsonObject(request) as { id?: unknown; status?: unknown; cover_message?: unknown; notes?: unknown };
  const out = await updateApplication(gate.auth.student.user_id, body.id, { status: body.status, cover_message: body.cover_message, notes: body.notes });
  return out.ok ? noStoreJson({ ok: true, application: out.application }, 200, gate.auth.setCookies) : Response.json({ detail: out.detail }, { status: out.status });
}

export async function DELETE(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  return await deleteApplication(gate.auth.student.user_id, request.nextUrl.searchParams.get('id')) ? noStoreJson({ ok: true }, 200, gate.auth.setCookies) : Response.json({ detail: 'Candidatura no encontrada.' }, { status: 404 });
}
