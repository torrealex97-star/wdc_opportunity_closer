import type { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { studentByEmail } from '../../../../lib/students';
import { allowWrite, checkActivity, recordActivity } from '../../../../lib/studentActivity';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Registra una revisión de formación, el examen de egreso o una práctica de la alumna logueada.
// La alumna sale SIEMPRE de la sesión; la nota del examen la calcula el servidor (no se fía del `score` del navegador).
export async function POST(request: NextRequest) {
  const gate = await studentGate(request, { write: true });
  if (gate.kind === 'error') return gate.response;
  const auth = gate.auth;
  const checked = checkActivity(await request.json().catch(() => null));
  if (!checked.ok) return noStoreJson({ detail: checked.detail }, 422, auth.setCookies);
  const row = await studentByEmail(auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, auth.setCookies);
  if (!allowWrite(row.id)) return noStoreJson({ detail: 'Demasiados registros seguidos. Espera unos minutos.' }, 429, auth.setCookies);
  if (!await recordActivity(row.id, checked.value)) return noStoreJson({ detail: 'No se pudo guardar tu actividad ahora mismo.' }, 503, auth.setCookies);
  return noStoreJson({ ok: true, score: checked.value.score, passed: checked.passed }, 201, auth.setCookies);
}
