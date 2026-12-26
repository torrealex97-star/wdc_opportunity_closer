import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { recommendForStudent } from '../../../../lib/matching';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Ofertas recomendadas para la alumna logueada (solo lectura; nada se envía ni se guarda). El user_id sale de la sesión.
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  if (gate.kind === 'preview') return noStoreJson({ preview: true, ready: false, hint: 'Completa y guarda tu perfil para ver ofertas para ti.', matches: [] }, 200, gate.preview.setCookies);
  return noStoreJson(await recommendForStudent(gate.auth.student.user_id), 200, gate.auth.setCookies);
}
