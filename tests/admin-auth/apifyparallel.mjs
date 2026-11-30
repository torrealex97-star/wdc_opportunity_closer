// Apify en el cron: los portales se lanzan EN PARALELO dentro de su reserva de tiempo (2026-11-30). Medido: en serie solo arrancaba
// 1 de 15 (cada lanzamiento hace varias llamadas a Supabase y Apify y los 11 s reservados no daban para más).
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apifyparallel.mjs
import assert from 'node:assert/strict';
process.env.SUPABASE_URL ??= 'http://127.0.0.1:9'; process.env.SUPABASE_SERVICE_ROLE_KEY ??= 'k'; process.env.SUPABASE_PUBLISHABLE_KEY ??= 'k';
const { launchInParallel } = await import('../../apps/web/lib/apifyAuto.ts');
const sleep = ms => new Promise(r => setTimeout(r, ms));

// 1) Seis portales de 300 ms con 1 s de reloj: en serie arrancarían 3; en paralelo (3 a la vez) arrancan los 6 y en el orden del plan.
let live = 0, peak = 0; const ran = [];
const t0 = Date.now();
const out = await launchInParallel([1, 2, 3, 4, 5, 6], async n => { live++; peak = Math.max(peak, live); await sleep(300); live--; ran.push(n); return `ok${n}`; },
  { concurrency: 3, deadline: Date.now() + 1000, minMs: 100, onSkip: n => `skip${n}` });
assert.deepEqual(out, ['ok1', 'ok2', 'ok3', 'ok4', 'ok5', 'ok6'], 'los seis arrancan y el resultado conserva el orden del plan');
assert.ok(peak <= 3, `nunca más de 3 a la vez (pico ${peak})`);
assert.ok(Date.now() - t0 < 900, 'tarda como dos tandas, no como seis lanzamientos seguidos');
console.log('PASS  en paralelo arrancan todos los que caben, en el orden del plan y sin pasar del límite de concurrencia');

// 2) Sin reloj: lo que no ha empezado se declara (no se lanza a ciegas ni se pierde en silencio).
const late = await launchInParallel([1, 2, 3], async n => `ok${n}`, { concurrency: 2, deadline: Date.now() + 50, minMs: 100, onSkip: n => `skip${n}` });
assert.deepEqual(late, ['skip1', 'skip2', 'skip3']);
// 3) Un lanzamiento que falla no tumba a los demás.
const mixed = await launchInParallel([1, 2, 3], async n => { if (n === 2) throw new Error('caído'); return `ok${n}`; },
  { concurrency: 3, deadline: Date.now() + 5000, minMs: 100, onSkip: n => `skip${n}`, onError: (n, e) => `err${n}:${e.message}` });
assert.deepEqual(mixed, ['ok1', 'err2:caído', 'ok3']);
console.log('PASS  sin reloj se declara «sin tiempo»; un fallo no tumba a los demás');
