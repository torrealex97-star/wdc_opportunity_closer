import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { studentByEmail } from '../../../../lib/students';
import { readActivity } from '../../../../lib/studentActivity';
import { challengeViews, readChallenges } from '../../../../lib/studentChallenges';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Retos que la coordinadora ha asignado a la alumna logueada, con el estado DERIVADO de su actividad.
// Si la tabla no está migrada se declara (`available:false`, `challenges:null`); no se devuelve «ningún reto».
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, available: false, challenges: null, activity_available: null, detail: 'Vista previa: sin retos asignados.' }, 200, gate.preview.setCookies);
  const auth = gate.auth;
  const row = await studentByEmail(auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, auth.setCookies);
  const challenges = await readChallenges(row.id);
  if (!challenges) return noStoreJson({ available: false, challenges: null, activity_available: null, detail: 'Los retos asignados todavía no están disponibles en este despliegue.' }, 200, auth.setCookies);
  // Sin lectura de actividad el reto existe, pero su estado es «—» (unknown), no «pendiente» ni «cero intentos».
  const read = await readActivity({ studentId: row.id });
  return noStoreJson({ available: true, activity_available: read !== null, challenges: challengeViews(challenges, read?.rows ?? null) }, 200, auth.setCookies);
}
