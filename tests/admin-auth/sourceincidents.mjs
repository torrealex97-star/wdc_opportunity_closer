// Registro de incidencias de fuentes (SOFIA §8.5): qué está abierto, qué revisión venció y en qué orden se atiende.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/sourceincidents.mjs
import assert from 'node:assert/strict';
const { summarizeIncidents, OPEN_STATES, STATE_LABEL, CAUSE_LABEL } = await import('../../apps/web/lib/sourceIncidents.ts');
const now = new Date('2026-12-01T09:00:00Z');
const inc = (o = {}) => ({ id: o.source ?? 'x', source: 'apify-x', state: 'INVESTIGATING', cause: 'KEYWORD_FAILURE', evidence: 'e', next_step: 'n', review_on: '2026-12-03', opened_at: '2026-11-30T20:00:00Z', closed_at: null, ...o });

const s = summarizeIncidents([
  inc({ source: 'a', review_on: '2026-12-04' }),
  inc({ source: 'b', review_on: '2026-11-30' }),                       // vencida
  inc({ source: 'c', state: 'REPLACED', closed_at: '2026-11-30T21:00:00Z', review_on: null }),
  inc({ source: 'd', state: 'TECHNICAL_BLOCKER', review_on: '2026-12-01' }), // vence hoy: no está vencida
], now);
assert.deepEqual(s.open.map(i => i.source), ['b', 'd', 'a'], 'abiertas, primero las vencidas y luego por fecha de revisión');
assert.deepEqual(s.overdue.map(i => i.source), ['b'], 'vencida = revisión anterior a hoy');
assert.deepEqual(s.closed.map(i => i.source), ['c']);
assert.equal(s.byState.INVESTIGATING, 2); assert.equal(s.byState.REPLACED, 1);
assert.ok(OPEN_STATES.includes('BLOCKED') && !OPEN_STATES.includes('RECOVERED'));
assert.equal(STATE_LABEL.NO_DEMAND, 'Sin demanda'); assert.match(CAUSE_LABEL.SEARCH_SCOPE_FAILURE, /alcance/);
assert.deepEqual(summarizeIncidents([], now).open, []);
console.log('PASS  incidencias: abiertas por urgencia, vencidas aparte, cerradas conservadas y recuento por estado');
