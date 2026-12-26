import { NextRequest } from 'next/server';
import { noStoreJson, studentGate } from '../../../../lib/studentAuth';
import { getProfile, studentByEmail } from '../../../../lib/students';
import { journey } from '../../../../lib/studentJourney';
import { listApplications } from '../../../../lib/applications';
import { periodDays, readActivity, summarize } from '../../../../lib/studentActivity';
import { directReview, idleNudge, sentThisWeek, weeklyGoals } from '../../../../lib/studentRetention';
import { applicationFunnel, masteryByScenario, xpAndLevel } from '../../../../lib/studentMetrics';

import { bestReviews } from '../../../../lib/trainingProgress';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Progreso de la alumna logueada: ventana de 7/30/90 días + resumen «de siempre» (logros y racha no dependen del periodo).
export async function GET(request: NextRequest) {
  const gate = await studentGate(request);
  if (gate.kind === 'error') return gate.response;
  const days = periodDays(request.nextUrl.searchParams.get('days'));
  if (gate.kind === 'preview') {
    // Alumna nueva sin actividad: ceros y «—» reales, sin leer datos de ninguna alumna.
    return noStoreJson({
      preview: true,
      journey: journey([], [], true),
      training: bestReviews([]),
      progress: summarize([], days, new Date(), false),
      metrics: { xp: xpAndLevel([], []), mastery: masteryByScenario([]), applications: applicationFunnel([]), applications_truncated: false },
      retention: { nudge: idleNudge([]), review: directReview([]), goals: weeklyGoals([], 0) },
    }, 200, gate.preview.setCookies);
  }
  const auth = gate.auth;
  const row = await studentByEmail(auth.student.email);
  if (!row) return noStoreJson({ detail: 'Tu cuenta no tiene acceso al portal de alumnas.' }, 403, auth.setCookies);
  const read = await readActivity({ studentId: row.id });
  // Sin lectura no se inventan ceros: la vista dice que no se pudo cargar.
  if (!read) return noStoreJson({ detail: 'No se pudo cargar tu progreso ahora mismo.' }, 503, auth.setCookies);
  // Candidaturas: si no se pueden leer se declara (`applications: null`), no se cuentan como cero. Si la lectura
  // llegó al tope se dice (`applications_truncated`) en vez de presentar cifras y XP cortos como exactos.
  const [appPage, profile] = await Promise.all([listApplications(auth.student.user_id).catch(() => null), getProfile(auth.student.user_id).catch(() => null)]);
  const apps = appPage?.rows ?? null;
  const statuses = apps ? apps.map(app => app.status) : null;
  return noStoreJson({
    // Camino diario y semanal: sin candidaturas legibles no hay camino (`null`), no uno a cero.
    journey: apps ? journey(read.rows, apps, Boolean(profile?.consent_at && profile.target_roles.length)) : null,
    progress: summarize(read.rows, days, new Date(), read.truncated),
    metrics: { xp: xpAndLevel(read.rows, statuses), mastery: masteryByScenario(read.rows), applications: statuses ? applicationFunnel(statuses) : null, applications_truncated: appPage?.truncated ?? null },
    training: bestReviews(read.rows),
    retention: { nudge: idleNudge(read.rows), review: directReview(read.rows), goals: weeklyGoals(read.rows, apps && !appPage?.truncated ? sentThisWeek(apps) : null) },
  }, 200, auth.setCookies);
}
