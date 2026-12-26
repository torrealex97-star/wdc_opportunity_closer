import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { eraseAppProfile } from '../../../../lib/applicationProfile';
import { eraseApplications } from '../../../../lib/applications';
import { eraseProfile, getProfile, saveProfile, sanitizeProfile, CONSENT_VERSION } from '../../../../lib/students';
import { eraseSaved } from '../../../../lib/savedOffersStore';
import { recordVisit } from '../../../../lib/studentVisit';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Perfil de la alumna logueada. El user_id sale SIEMPRE de la sesión, nunca del cuerpo ni de la URL.
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, email: gate.preview.email, profile: null, consent_version: CONSENT_VERSION }, 200, gate.preview.setCookies);
  const auth = gate.auth;
  const [profile] = await Promise.all([getProfile(auth.student.user_id), recordVisit(auth.student.email)]);
  return noStoreJson({ email: auth.student.email, profile, consent_version: CONSENT_VERSION }, 200, auth.setCookies);
}

export async function PUT(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const out = await saveProfile(gate.auth.student.user_id, sanitizeProfile(await request.json().catch(() => null)));
  return out.ok ? noStoreJson({ ok: true, profile: out.profile }, 200, gate.auth.setCookies) : Response.json({ detail: out.detail }, { status: out.status });
}

// Supresión del perfil (RGPD): borra los datos de perfil y el enlace al vídeo.
export async function DELETE(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  // Supresión completa de SUS datos: perfil, formulario base, ofertas guardadas y candidaturas (borradores, mensajes, notas).
  const uid = gate.auth.student.user_id;
  const done = await Promise.all([eraseApplications(uid), eraseAppProfile(uid), eraseSaved(uid), eraseProfile(uid)]);
  return done.every(Boolean) ? noStoreJson({ ok: true }, 200, gate.auth.setCookies) : Response.json({ detail: 'No se pudo borrar todo; vuelve a intentarlo.' }, { status: 503 });
}
