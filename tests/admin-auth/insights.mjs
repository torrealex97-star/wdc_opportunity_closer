// Resumen y Resultados por fuente: filtros, periodos, recorrido y privacidad de la lectura.
import assert from 'node:assert/strict';
import * as I from '../../apps/web/lib/insights.ts';

const now = new Date('2026-12-25T00:30:00Z'); // 01:30 en España
assert.equal(I.daysAgo('2026-12-24T23:10:00Z', now), 0, 'el día es el de España, no el de Londres');
assert.equal(I.daysAgo('2026-12-24T22:50:00Z', now), 1);
assert.equal(I.daysAgo('2026-12-26T10:00:00Z', now), 0, 'una fecha futura no resta');
assert.equal(I.daysAgo(null, now), null); assert.equal(I.daysAgo('nada', now), null);
assert.equal(I.dayIso(1, now).slice(0, 10), '2026-12-24');

const offer = (s, a, live, m = 'ES', r = 'closer') => ({ s, a, live, m, r, p: 'fijo', w: 'si' });
const app = (st, a, u, s = 'jooble', m = 'ES') => ({ st, a, u, s, m, r: 'closer', p: 'fijo', w: 'si' });
assert.ok(I.inPeriod(6, 7) && !I.inPeriod(7, 7) && I.inPeriod(7, 7, 1) && !I.inPeriod(14, 7, 1), 'periodos contiguos, sin solaparse');
assert.deepEqual(I.daily([{ a: 0 }, { a: 0 }, { a: 2 }, { a: 9 }], 3), [1, 0, 2]);
assert.deepEqual(I.weekly([{ a: 0 }, { a: 6 }, { a: 7 }, { a: 99 }], 2), [1, 2]);

const apps = [app('applied', 1, 0), app('responded', 2, 0), app('rejected', 3, 1), app('interview', 3, 1), app('offer', 4, 2), app('discarded', 5, 2), app('applied', 5, 2, null, null)];
const total = I.outcome(apps);
assert.deepEqual(total, { sent: 7, responded: 4, interviews: 2, offers: 1, rejected: 1, silent: 3, talking: 1 });
assert.equal(I.people(apps), 3);
assert.equal(apps.filter(row => I.matches(row, { m: 'ES' })).length, 6, 'una oferta ya borrada no entra en ningún filtro');
assert.equal(apps.filter(row => I.matches(row, {})).length, 7);
assert.equal(apps.filter(row => I.matches(row, { m: '' })).length, 7, 'un filtro vacío no filtra');

const groups = I.compare('s', [offer('jooble', 1, true), offer('talent', 1, true), offer('talent', 1, false)], apps, ['apify-skool']);
assert.deepEqual(groups.map(g => [g.key, g.live, g.sent]), [['jooble', 1, 6], [I.DELETED, 0, 1], ['talent', 1, 0], ['apify-skool', 0, 0]], 'primero lo que acaba en entrevista; la fuente que solo gasta también sale');
assert.equal(groups.reduce((n, g) => n + g.sent, 0), total.sent, 'el reparto suma el total');

assert.deepEqual(I.sourceInfo('apify-infojobs'), { name: 'InfoJobs', paid: true, via: 'De pago · Apify' });
assert.equal(I.sourceInfo('google-jobs').paid, true); assert.equal(I.sourceInfo('jooble').paid, false);
assert.equal(I.payOf('no_indicado'), I.NONE); assert.equal(I.workOf(null), I.NONE); assert.equal(I.workOf(false), 'no');

// Lectura del servidor con una base simulada: sin correos ni identificadores, y un bloque caído queda en null.
process.env.SUPABASE_URL = 'http://base.test'; process.env.SUPABASE_SERVICE_ROLE_KEY = 'k'; process.env.SUPABASE_PUBLISHABLE_KEY = 'k';
const { loadInsights } = await import('../../apps/web/lib/insightsData.ts');
const id = '11111111-1111-4111-8111-111111111111', gone = '22222222-2222-4222-8222-222222222222';
const row = { id, source: 'jooble', role: 'closer', market: 'ES', market_basis: null, pay_model: 'mixto', remote: null, first_seen_at: '2026-12-20T10:00:00Z', expires_at: '2027-01-20T10:00:00Z' };
let fail = '';
const tables = {
  external_offers: [row],
  student_applications: [
    { user_id: 'usuario-a', offer_ref: `ext-${id}`, status: 'interview', applied_at: '2026-12-22T10:00:00Z' },
    { user_id: 'usuario-a', offer_ref: `ext-${gone}`, status: 'applied', applied_at: '2026-12-23T10:00:00Z' },
    { user_id: 'usuario-a', offer_ref: 'job-eng-1', offer_source: 'himalayas', status: 'applied', applied_at: '2026-12-24T10:00:00Z' },
    { user_id: 'usuario-b', offer_ref: `ext-${id}`, status: 'draft', applied_at: null }],
  students: [
    { id: '1', email: 'ana@ejemplo.test', user_id: 'usuario-a', status: 'active' }, { id: '2', email: 'bea@ejemplo.test', user_id: 'usuario-b', status: 'active' },
    { id: '3', email: 'eva@ejemplo.test', user_id: null, status: 'invited' }, { id: '4', email: 'mar@ejemplo.test', user_id: 'usuario-c', status: 'paused' }],
};
globalThis.fetch = async input => {
  const url = new URL(String(input)); const table = url.pathname.split('/').at(-1);
  if (table === fail) return new Response('{}', { status: 500 });
  return Response.json(Number(url.searchParams.get('offset')) > 0 ? [] : tables[table]);
};
const data = await loadInsights(now);
assert.deepEqual(data.students, { total: 3, entered: 2, applied: 1, interview: 1, offer: 0 }, 'las pausadas no cuentan y un borrador no es aplicar');
assert.deepEqual(data.apps.map(a => [a.s, a.u, a.st]), [['jooble', 0, 'interview'], [null, 0, 'applied'], ['himalayas', 0, 'applied']], 'la oferta del motor cuenta por la fuente guardada al marcarla');
assert.deepEqual([data.offers.length, data.offers[0].p, data.offers[0].w, data.offers[0].live], [1, 'mixto', I.NONE, true]);
assert.doesNotMatch(JSON.stringify(data), /ejemplo\.test|usuario-|11111111/, 'no sale ningún dato personal ni identificador');
fail = 'student_applications';
const partial = await loadInsights(now);
assert.equal(partial.apps, null); assert.equal(partial.students, null); assert.equal(partial.offers.length, 1, 'un fallo no arrastra al resto ni se lee como cero');
console.log('✓ insights: periodos, filtros, recorrido, reparto y lectura sin datos personales');
