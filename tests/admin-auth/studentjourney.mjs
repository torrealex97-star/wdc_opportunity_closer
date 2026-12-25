// Camino de la alumna y tablero de Alumnas: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/studentjourney.mjs
import assert from 'node:assert/strict';
import { journey } from '../../apps/web/lib/studentJourney';
import { boardRow } from '../../apps/web/lib/studentBoard';
import { boardTotals, byNeed, lastText, seenOf } from '../../apps/web/lib/studentBoardView';
import { madridWeek } from '../../apps/web/lib/madridWeek';
import { madridDay, mondayOf } from '../../apps/web/lib/studentActivity';

let n = 0; const ok = name => { n += 1; console.log(`PASS  ${name}`); };
const now = new Date('2026-12-24T11:00:00Z'); // jueves
const app = (status, applied_at = null) => ({ status, applied_at });

{
  const empty = journey([], [], false, now);
  assert.deepEqual([empty.week.sent, empty.week.target, empty.sent_total, empty.follow_up], [0, 5, 0, null]);
  assert.deepEqual(empty.week.days.map(d => d.state), ['rest', 'rest', 'rest', 'today', 'ahead', 'ahead', 'ahead']);
  assert.ok(empty.milestones.every(m => !m.done)); assert.match(empty.milestones.find(m => m.id === 'ten').detail, /Llevas 0: te faltan 10/);
  ok('alumna nueva: semana a cero, sin hitos y sin seguimientos');
}
{
  const j = journey([{ kind: 'practice', created_at: '2026-12-22T10:00:00Z' }, { kind: 'session', created_at: '2026-12-23T10:00:00Z' }],
    [app('applied', '2026-12-21T09:00:00Z'), app('interview', '2026-12-24T08:00:00Z'), app('applied', '2026-12-19T09:00:00Z'), app('applied', '2026-12-10T09:00:00Z'), app('draft')], true, now);
  assert.deepEqual(j.week.days.map(d => d.state), ['done', 'done', 'rest', 'done', 'ahead', 'ahead', 'ahead'], 'entrar sin hacer nada es descanso, no actividad');
  assert.equal(j.week.sent, 2, 'solo las de esta semana'); assert.equal(j.sent_total, 4, 'el borrador no cuenta');
  assert.deepEqual(j.today, { sent: true, practiced: false, picked: true });
  assert.deepEqual(j.follow_up, { count: 2, days: 5 }, 'cinco días o más sin respuesta; las que tienen entrevista no');
  assert.deepEqual(j.milestones.map(m => m.done), [true, true, true, false, true, false]);
  assert.deepEqual([j.week.practiced, j.week.practice_target], [1, 3], 'las prácticas de la semana, aparte de las candidaturas');
  assert.match(journey([], Array.from({ length: 9 }, () => app('applied', '2026-12-01T09:00:00Z')), true, now).milestones.find(m => m.id === 'ten').detail, /te falta 1$/);
  ok('semana, pasos de hoy, hitos y seguimientos salen de lo registrado');
}
{
  // 23:30 UTC del domingo ya es lunes en Madrid: cuenta en la semana nueva, también en el navegador.
  const monday = new Date('2026-12-20T23:30:00Z');
  assert.equal(journey([], [app('applied', '2026-12-20T23:10:00Z')], true, monday).week.sent, 1);
  for (const at of [now, monday, new Date('2026-12-27T22:59:00Z'), new Date('2027-01-01T00:30:00Z')]) assert.equal(madridWeek(at).monday, mondayOf(madridDay(at)), 'navegador y servidor cuentan la misma semana');
  ok('la semana empieza el lunes de Madrid en los dos lados');
}
const student = (over = {}) => ({ id: 's1', email: 'ana@t.dev', user_id: 'u1', status: 'active', invited_by: null, created_at: '2026-11-01T00:00:00Z', ...over });
{
  const row = (s, activity, apps, ready = true) => boardRow(student(s), activity, apps, ready, now);
  assert.deepEqual([row({ status: 'invited', user_id: null }, [], []).stage, row({}, [], []).stage, row({}, [], [app('applied', '2026-12-22T09:00:00Z')]).stage, row({}, [], [app('interview', '2026-12-01T09:00:00Z')]).stage, row({}, [], [app('offer', '2026-12-01T09:00:00Z')]).stage, row({ status: 'paused' }, [], [app('offer')]).stage],
    ['new', 'entered', 'applying', 'interview', 'offer', 'paused']);
  const practice = [{ kind: 'practice', created_at: '2026-12-20T09:00:00Z' }];
  assert.equal(row({}, practice, [], false).why, 'profile'); assert.equal(row({}, practice, [app('draft')]).why, 'unsent'); assert.equal(row({}, practice, []).why, 'practises'); assert.equal(row({}, [], []).why, 'idle');
  assert.equal(row({}, [], [], null).why, 'idle', 'si el perfil no se pudo leer no se dice que esté sin terminar');
  assert.equal(row({}, [], [app('applied', '2026-12-10T09:00:00Z')]).why, 'slowed'); assert.equal(row({}, [], [app('rejected', '2026-12-22T09:00:00Z')]).why, 'answered');
  assert.equal(row({}, [], [app('discarded', '2026-12-22T09:00:00Z')]).sent, 1, 'enviada y luego descartada sigue siendo enviada');
  ok('cada alumna cae en un solo paso y con un motivo comprobable');
  const blind = row({}, null, []);
  assert.deepEqual([blind.last, blind.practices, lastText(blind, false)], [null, null, '—'], 'actividad ilegible no es cero');
  assert.deepEqual([lastText(row({}, practice, []), true), seenOf(row({}, practice, [])), lastText(row({}, [], []), true), seenOf(row({ status: 'invited', user_id: null }, [], []))], ['Hace 4 días', 'week', 'Más de 90 días', 'never']);
  assert.equal(row({}, practice, [app('applied', '2026-12-24T08:00:00Z')]).last, 0, 'enviar una candidatura es actividad: no puede decir «hace 4 días»');
  ok('última actividad: hueco, días y nunca se distinguen');
  const rows = [row({ id: 'a' }, practice, [app('applied', '2026-12-22T09:00:00Z'), app('applied', '2026-12-23T09:00:00Z'), app('applied', '2026-12-16T09:00:00Z')]), row({ id: 'b' }, [], []), row({ id: 'c', status: 'invited', user_id: null }, [], []), row({ id: 'd', status: 'paused' }, [], [app('applied', '2026-12-22T09:00:00Z')])];
  const t = boardTotals(rows);
  assert.deepEqual([t.total, t.entered, t.stalled, t.now, t.before, t.average], [3, 2, 1, { sent: 2, people: 1 }, { sent: 1, people: 1 }, 2], 'la pausada no cuenta');
  assert.deepEqual(t.goal, [1, 0, 1, 0, 0, 0]); assert.deepEqual(t.path.map(p => p.value), [3, 2, 1, 0, 0]);
  assert.equal(boardTotals([]).average, null, 'sin nadie aplicando no hay media');
  assert.deepEqual(rows.slice(0, 2).sort(byNeed).map(r => r.id), ['b', 'a'], 'primero quien lleva más tiempo parada');
  ok('totales, meta semanal, recorrido y orden');
}
{
  // Volver con la sesión abierta cuenta como entrada: una por día, sin duplicar, y un fallo no impide entrar.
  process.env.SUPABASE_URL = 'http://db.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'; process.env.SUPABASE_PUBLISHABLE_KEY = 'k';
  const { recordVisit } = await import('../../apps/web/lib/studentVisit');
  const id = '11111111-1111-4111-8111-111111111111', rows = [{ id: 'x', student_id: id, kind: 'session', created_at: '2026-12-23T10:00:00Z' }]; let down = false;
  const real = globalThis.fetch; globalThis.fetch = async (url, init = {}) => {
    if (down) return new Response('{}', { status: 503 });
    if (String(url).includes('/students?')) return Response.json([{ id, email: 'ana@t.dev', status: 'active' }]);
    if (init.method === 'POST') { rows.unshift({ id: 'n', created_at: now.toISOString(), ...JSON.parse(init.body) }); return new Response(null, { status: 201 }); }
    return Response.json(rows);
  };
  down = true; assert.equal(await recordVisit('ana@t.dev', now), false, 'con la base caída no se rompe');
  down = false; assert.equal(await recordVisit('ana@t.dev', now), true, 'otro día con la sesión abierta: se anota');
  assert.equal(await recordVisit('ana@t.dev', now), false); assert.equal(rows.length, 2, 'una por día');
  assert.equal(await recordVisit('ana@t.dev', new Date('2026-12-25T09:00:00Z')), true, 'al día siguiente, otra');
  globalThis.fetch = real; ok('entrada diaria: se anota al volver, una vez por día, y se reintenta si falló');
}
console.log(`${n}/${n} camino y tablero OK`);
