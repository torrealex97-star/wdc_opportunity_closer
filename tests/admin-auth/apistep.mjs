// APIs oficiales del cron: tiempo suficiente y rastro de las que se saltan.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apistep.mjs
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { API_STEP_MS, APIFY_RESERVE_MS, DEFAULT_TOTAL_MS, DETAIL_RESERVE_MS, REVIEW_RESERVE_MS, MIN_STEP_MS, reservePlan, totalFromEnv } from '../../apps/web/lib/cronBudget.ts';
import { apiSkipNotes } from '../../apps/web/lib/collectors.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

step('las APIs oficiales tienen 15 s (con 10 s Jooble salía «cortada por presupuesto de tiempo» cada día) y dejan hueco al resto del cron', () => {
  assert.equal(API_STEP_MS, 15_000);
  // Peor día: las APIs gastan sus 15 s. Lo que queda debe cubrir las reservas de Apify y de la revisión y aún dejar 2 pasos de cascada.
  assert.equal(DEFAULT_TOTAL_MS, 46_000); assert.equal(totalFromEnv({}), 46_000);
  assert.ok(DEFAULT_TOTAL_MS - API_STEP_MS - reservePlan(true).start >= MIN_STEP_MS * 2, 'tras las APIs queda reloj para la cascada');
  assert.equal(reservePlan(true).start, APIFY_RESERVE_MS + REVIEW_RESERVE_MS + DETAIL_RESERVE_MS);
  assert.ok(8_000 + DEFAULT_TOTAL_MS <= 55_000, 'motor (8 s) + cron muy por debajo de maxDuration (60 s)');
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
  const fail = apiSkipNotes([{ provider: 'adzuna', ok: false, error: 'HTTP 401 https://api.adzuna.com/v1?app_id=AAA&app_key=BBB coste_usd=1' }, { provider: 'jooble', ok: false, error: 'Sin tiempo en el presupuesto', truncated: true }]);
  assert.match(fail[0], /^etapa=api-adzuna · fallida · HTTP 401 \[url\] coste=1$/, 'ni URL ni claves ni marca de gasto');
  assert.doesNotMatch(fail[0], /AAA|BBB|coste_usd/); assert.match(fail[1], /^etapa=api-jooble · cortada · /);
  assert.equal(apiSkipNotes([{ provider: 'x', ok: false }])[0], 'etapa=api-x · fallida · sin motivo');
  const src = readFileSync(new URL('../../apps/web/app/api/cron/collect/route.ts', import.meta.url), 'utf8');
  assert.match(src, /apiSkipNotes\(outcomes, recentRows\)/);
});

step('la misma nota no se repite en 24 h (una API sin clave dejaba una fila por ejecución)', () => {
  const o = [{ provider: 'infojobs', ok: false, error: 'Sin clave guardada' }];
  const note = 'etapa=api-infojobs · saltada · Sin clave guardada';
  assert.deepEqual(apiSkipNotes(o, [{ note }]), []);
  assert.deepEqual(apiSkipNotes(o, [{ note: 'otra cosa' }]), [note]);
  assert.deepEqual(apiSkipNotes(o, null), [note], 'sin historial legible se anota igual');
});

for (const r of results) console.log(r[0] === 'PASS' ? 'PASS ' : 'FAIL ', r[1], r[2] ?? '');
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`); process.exit(failed ? 1 : 0);
