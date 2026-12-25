// Avance de Formación leído de su cuenta: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/trainingprogress.mjs
import assert from 'node:assert/strict';
const { bestReviews, mergeBest, currentCourse, approved, roomFor, spoken } = await import('../../apps/web/lib/trainingProgress.ts');
const { TRAINING_COURSES } = await import('../../apps/web/lib/trainingCourses.ts');
let n = 0; const step = (name, fn) => { fn(); n += 1; console.log('PASS ', name); };
const row = (ref, met, day, extra = {}) => ({ kind: 'training_review', ref, created_at: `2026-12-${day}T10:00:00Z`, detail: { met, total: 2, missed: met === 2 ? [] : [`${ref}-1`], ...extra } });
step('cuenta el mejor intento aunque lleguen desordenados, y un repaso peor no quita el aprobado', () => {
  const best = bestReviews([row('onboarding', 1, 20), row('onboarding', 2, 11), row('onboarding', 0, 10)]); assert.deepEqual(best.onboarding, { correct: 2, total: 2, missed: [] }); assert.equal(approved(best, 'onboarding'), true);
  assert.equal(currentCourse(TRAINING_COURSES, best).order, 2);
});
step('una lección suelta, otra actividad o un dato roto no aprueban un curso', () => assert.deepEqual(bestReviews([row('onboarding', 2, 10, { lesson: '1.1' }), { ...row('onboarding', 2, 10), kind: 'practice' }, row('onboarding', '2', 10), row(null, 2, 10)]), {}));
step('la cuenta manda; lo del navegador solo suma si es mejor', () => {
  const a = { correct: 1, total: 2, missed: ['x'] }, b = { correct: 2, total: 2, missed: [] }; assert.deepEqual(mergeBest({ c: a, d: b, e: a }, { c: b, d: a, f: a }), { c: b, d: b, e: a, f: a });
});
step('sin nada hecho empieza por el primero y con todo aprobado no queda ninguno; cada curso tiene su sala', () => {
  assert.equal(currentCourse(TRAINING_COURSES, {}).id, 'onboarding'); assert.equal(currentCourse(TRAINING_COURSES, Object.fromEntries(TRAINING_COURSES.map(c => [c.id, { correct: 2, total: 2, missed: [] }]))), null);
  assert.equal(roomFor('captacion-de-proyectos'), 'entrevista'); assert.equal(roomFor('gestion-de-las-objeciones'), 'closer');
  assert.deepEqual(['0:19:23', '3:50:53', '0:00:10', '1:59:40', '2:00:00', 'x'].map(spoken), ['19 min', '3 h 51 min', '1 min', '2 h', '2 h', 'x']);
});
console.log(`${n}/4 OK`);
