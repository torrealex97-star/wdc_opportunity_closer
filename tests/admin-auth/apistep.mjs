// APIs oficiales del cron: tiempo suficiente y rastro de las que se saltan.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apistep.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { API_STEP_MS, DEFAULT_TOTAL_MS, REVIEW_RESERVE_MS, MIN_STEP_MS } from '../../apps/web/lib/cronBudget.ts';
import { apiSkipNotes } from '../../apps/web/lib/collectors.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

step('las APIs oficiales tienen 15 s (con 10 s Jooble salía «cortada por presupuesto de tiempo» cada día) y dejan hueco al resto del cron', () => {
  assert.equal(API_STEP_MS, 15_000);
  assert.ok(DEFAULT_TOTAL_MS - API_STEP_MS - REVIEW_RESERVE_MS >= MIN_STEP_MS * 3, 'tras las APIs queda reloj para cascada, Apify y revisión');
  const src = readFileSync(new URL('../../apps/web/app/api/cron/collect/route.ts', import.meta.url), 'utf8');
  assert.match(src, /collectAll\('cron', undefined, budget\.deadline\(API_STEP_MS\)\)/);
});

step('una API sin clave, pausada o fallida deja su nota en el registro del cron; las que corrieron, no', () => {
  const notes = apiSkipNotes([
    { provider: 'infojobs', ok: false, error: 'Sin clave guardada' },
    { provider: 'adzuna', ok: false, error: 'Fuente pausada' },
    { provider: 'jooble', ok: true, received: 10, accepted: 10 },
  ]);
  assert.deepEqual(notes, ['etapa=api-infojobs · saltada · Sin clave guardada', 'etapa=api-adzuna · saltada · Fuente pausada']);
  assert.equal(apiSkipNotes([{ provider: 'x', ok: false }])[0], 'etapa=api-x · saltada · sin motivo');
  const src = readFileSync(new URL('../../apps/web/app/api/cron/collect/route.ts', import.meta.url), 'utf8');
  assert.match(src, /apiSkipNotes\(outcomes\)/);
});

for (const r of results) console.log(r[0] === 'PASS' ? 'PASS ' : 'FAIL ', r[1], r[2] ?? '');
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`); process.exit(failed ? 1 : 0);
