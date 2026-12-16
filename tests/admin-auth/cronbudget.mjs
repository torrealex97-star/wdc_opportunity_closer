// Presupuesto de tiempo del cron: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/cronbudget.mjs
import assert from 'node:assert/strict';
import http from 'node:http';

// --- Supabase REST simulado ---
const upserts = [], offers = new Map(); let secretCipher = '';
const rest = http.createServer((req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const url = new URL(req.url, 'http://x'); const send = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (url.pathname === '/rest/v1/source_settings') return send(200, []);
    if (url.pathname === '/rest/v1/integration_connections') return send(200, [{ secret_ciphertext: secretCipher }]);
    if (url.pathname === '/rest/v1/rpc/external_upsert') { upserts.push(...JSON.parse(body).p_rows); return send(200, JSON.parse(body).p_rows.length); }
    if (url.pathname === '/rest/v1/external_ingest_runs') return send(201, {});
    if (url.pathname === '/rest/v1/external_offers') {
      if (req.method === 'PATCH') return send(200, []);
      return send(200, [...offers.values()].map(o => ({ id: o.id })));
    }
    send(404, {});
  });
});
// --- Jooble simulado: cada consulta tarda 400 ms ---
let jooCalls = 0;
const jooble = http.createServer((req, res) => { jooCalls++; setTimeout(() => { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ jobs: [{ id: `j${jooCalls}`, title: `Closer ${jooCalls}`, company: 'Acme', location: 'Madrid', link: `https://jobs.example.com/${jooCalls}` }] })); }, 400); });
// --- Página de oferta lenta para la vigencia: 600 ms ---
let pageCalls = 0;
const pages = http.createServer((req, res) => { pageCalls++; setTimeout(() => { res.writeHead(200); res.end('Closer Acme'); }, 600); });
await Promise.all([rest, jooble, pages].map(s => new Promise(r => s.listen(0, '127.0.0.1', r))));
process.env.SUPABASE_URL = `http://127.0.0.1:${rest.address().port}`; process.env.SUPABASE_SERVICE_ROLE_KEY = 'service-key'; process.env.SUPABASE_PUBLISHABLE_KEY = 'a';
process.env.JOOBLE_API_BASE = `http://127.0.0.1:${jooble.address().port}`;
const { encryptSecret } = await import('../../apps/web/lib/secrets.ts');
secretCipher = encryptSecret('clave-jooble');
const B = await import('../../apps/web/lib/cronBudget.ts');
const C = await import('../../apps/web/lib/collectors.ts');
const E = await import('../../apps/web/lib/external.ts');

// 1) Reloj: reparto y recortes
let t = 1_000_000; const clock = () => t;
const b = B.createBudget(40_000, clock);
assert.equal(b.remaining(), 40_000); assert.equal(b.expired(), false);
assert.equal(b.deadline(18_000), 1_018_000, 'un paso no pasa de su tope');
t += 30_000; assert.equal(b.remaining(), 10_000); assert.equal(b.deadline(18_000), 1_040_000, 'ni del fin global');
t += 20_000; assert.equal(b.expired(), true); assert.equal(b.remaining(), 0);
b.cut('apis'); b.cut('apis'); b.cut('vigencia'); assert.deepEqual(b.truncated, ['apis', 'vigencia'], 'cortes sin duplicar');
assert.equal(B.timeLeft(undefined), Infinity); assert.equal(B.callTimeout(20000, 1_005_000, () => 1_000_000), 5000); assert.equal(B.callTimeout(20000, undefined), 20000);
assert.ok(Number.isInteger(B.callTimeout(20000, 1_014_000.6667, () => 1_000_000)), 'AbortSignal.timeout exige un entero (fallo real con deadline fraccionario)');
assert.equal(B.totalFromEnv({}), 46_000); assert.equal(B.totalFromEnv({ CRON_BUDGET_MS: '25000' }), 25_000); assert.equal(B.totalFromEnv({ CRON_BUDGET_MS: '90000' }), 46_000, 'fuera de rango: valor seguro');
assert.equal(B.totalFromEnv({ CRON_BUDGET_MS: 'x' }), 46_000);
console.log('PASS  reloj: fin por paso y global, recortes, cortes sin duplicar y límites de la variable');

// 1b) Reserva para Apify (2026-11-28): el cron anotaba «0 de 15 arrancó · sin tiempo en el presupuesto» porque las etapas anteriores, con techos que
// suman más de 40 s, se comían el reloj antes de llegar a Apify. Mientras hay reserva, lo que ven las etapas anteriores descuenta lo reservado.
{
  let now = 5_000_000; const c2 = () => now;
  const r = B.createBudget(40_000, c2);
  assert.equal(r.reserved(), 0, 'sin reserva todo igual que antes'); assert.equal(r.remaining(), 40_000); assert.equal(r.deadline(18_000), 5_018_000);
  r.reserve(11_000);
  assert.equal(r.reserved(), 11_000); assert.equal(r.remaining(), 29_000, 'las etapas previas ven el reloj menos la reserva');
  assert.equal(r.deadline(35_000), 5_029_000, 'y su fin nunca invade la reserva');
  now += 29_000; assert.equal(r.remaining(), 0, 'agotado lo no reservado, las previas no empiezan');
  assert.equal(r.expired(), true, 'para las etapas previas el reloj se acabó');
  assert.equal(r.end - now, 11_000, 'pero la reserva sigue entera para Apify');
  r.release();
  assert.equal(r.reserved(), 0); assert.equal(r.remaining(), 11_000, 'liberada, Apify recibe todo lo reservado'); assert.equal(r.deadline(9_000), now + 9_000);
  assert.equal(r.expired(), false);
  r.reserve(-5); assert.equal(r.reserved(), 0, 'una reserva negativa no existe'); r.reserve(999_000); assert.equal(r.reserved(), 40_000, 'ni puede pasar del total');
  const z = B.createBudget(40_000, c2); z.reserve(11_000); z.release(); z.release(); assert.equal(z.remaining(), 40_000, 'liberar dos veces es inocuo');
}

// 1c) Reserva para la revisión automática (2026-12-02, ciclo SOFIA, medido): la pasada de las 06:00 recibió 726 ofertas y la revisión NO juzgó
// ninguna (última a las 16:33 del día anterior): va al final y Apify, vigencia y descripciones se comían el reloj. La cola de borradores subió de
// 944 a 1.191. Se reserva tiempo para juzgar desde el principio y se mantiene en el turno de Apify; se libera justo antes de la revisión.
{
  const src = (await import('node:fs')).readFileSync(new URL('../../apps/web/app/api/cron/collect/route.ts', import.meta.url), 'utf8');
  assert.ok(B.REVIEW_RESERVE_MS >= B.MIN_STEP_MS * 2, 'la revisión tiene al menos dos pasos mínimos de reloj');
  for (const apify of [true, false]) {
    let now = 9_000_000; const c3 = () => now;
    const r = B.createBudget(40_000, c3);
    const plan = B.reservePlan(apify);
    assert.equal(plan.start, (apify ? B.APIFY_RESERVE_MS : 0) + B.REVIEW_RESERVE_MS + B.DETAIL_RESERVE_MS, 'al empezar se guardan Apify (si lanza), la revisión y el enriquecimiento');
    r.reserve(plan.start);
    now += r.remaining(); // las etapas gratuitas agotan todo lo que ven
    r.reserve(plan.atApify); // turno de Apify: la revisión y el enriquecimiento siguen guardados
    assert.equal(r.remaining(), apify ? B.APIFY_RESERVE_MS : 0, 'Apify y vigencia ven solo su parte');
    now += r.remaining(); // y también la agotan
    r.reserve(plan.atDetail); // turno del enriquecimiento: recupera su parte; la revisión sigue guardada
    assert.ok(r.remaining() >= B.DETAIL_RESERVE_MS, `el enriquecimiento arranca con ${r.remaining()} ms (antes: 0)`);
    assert.ok(r.deadline(B.DETAIL_RESERVE_MS) <= r.end - B.REVIEW_RESERVE_MS, 'su fin no invade la revisión');
    now += r.remaining();
    r.release(); // justo antes de la revisión
    assert.ok(r.remaining() >= B.REVIEW_RESERVE_MS, `la revisión arranca con ${r.remaining()} ms (antes: 0)`);
    assert.ok(r.remaining() >= B.MIN_STEP_MS, 'supera el mínimo de paso: no se salta');
  }
  const atApify = src.indexOf('budget.reserve(reserve.atApify)'), atDetail = src.indexOf('budget.reserve(reserve.atDetail)'), detailCall = src.indexOf('await enrichDescriptions('), release = src.lastIndexOf('budget.release()'), auto = src.indexOf('await runAutoReview(');
  assert.ok(src.includes('budget.reserve(reserve.start)'), 'el cron reserva con el plan al empezar');
  assert.ok(atApify > 0 && atApify < auto, 'en el turno de Apify mantiene la reserva de la revisión (antes la soltaba entera)');
  assert.ok(atDetail > atApify && atDetail < detailCall, 'el enriquecimiento recupera su reserva justo antes de leer');
  assert.ok(detailCall < release && release < auto, 'la revisión conserva la suya hasta el final');
  assert.ok(release > atApify && release < auto, 'la libera justo antes de juzgar');
  assert.ok(/id: 'auto_review'/.test(src), 'la revisión deja su etapa en el registro (hoy no había forma de ver que no corrió)');
  assert.ok(/id: 'detail'/.test(src), 'el enriquecimiento deja su etapa con checked/enriched/truncated');
  console.log('PASS  reserva de la revisión: con o sin Apify, la revisión arranca con ≥ 6 s aunque las etapas previas agoten su parte; y deja rastro');
}
console.log('PASS  reserva: las etapas previas no se comen el tiempo de Apify, y liberada se recupera entera');

// 2) APIs oficiales: con poco tiempo se corta, se guarda lo recogido y se declara; sin tiempo ni empieza
upserts.length = 0; jooCalls = 0;
const cut = await C.collectProvider('jooble', 'test', Date.now() + 1500); // ≈ una consulta por término × 400 ms > 1500 − 3000 de margen
assert.equal(cut.truncated, true); assert.equal(cut.ok, false, 'con <3 s de margen desde el principio ni empieza');
upserts.length = 0; jooCalls = 0;
const part = await C.collectProvider('jooble', 'test', Date.now() + 4800); // margen mínimo 3 s: 1,8 s ≈ 4 consultas de 400 ms
assert.equal(part.ok, true); assert.equal(part.truncated, true, 'declara el corte'); assert.ok(jooCalls >= 3 && jooCalls < C.QUERIES.length, `consultas hechas: ${jooCalls}`);
assert.equal(upserts.length, jooCalls, 'se guarda todo lo recogido antes del corte');
upserts.length = 0; jooCalls = 0;
const full = await C.collectProvider('jooble', 'test', Date.now() + 30_000);
assert.equal(full.ok, true); assert.equal(full.truncated, undefined); assert.equal(jooCalls, C.QUERIES.length);
const all = await C.collectAll('test', undefined, Date.now() + 1000);
assert.ok(all.every(o => o.truncated === true && /Sin tiempo/.test(o.error)), 'con <3 s, ningún proveedor empieza');
console.log('PASS  APIs: corte declarado, lo recogido se guarda, sin tiempo no empieza, sin deadline = comportamiento de siempre');

// 3) Vigencia: las comprobaciones paran cuando no queda tiempo
for (let i = 0; i < 12; i++) offers.set(`o${i}`, { id: `00000000-0000-4000-8000-${String(i).padStart(12, '0')}` });
// El detalle de cada oferta lo sirve el mismo mock: devolvemos una oferta con URL de la página lenta
rest.removeAllListeners('request');
rest.on('request', (req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const url = new URL(req.url, 'http://x'); const send = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    const q = Object.fromEntries(url.searchParams);
    if (url.pathname !== '/rest/v1/external_offers') return send(200, []);
    if (req.method === 'PATCH') return send(200, []);
    if (q.select === 'id') return send(200, [...offers.values()].map(o => ({ id: o.id })));
    const id = (q.id ?? '').slice(3); return send(200, [{ id, title: 'Closer Acme', company: 'Acme', url: `http://127.0.0.1:${pages.address().port}/p`, source: 's', external_id: id }]);
  });
});
process.env.URL_GUARD_TEST_ALLOW = `127.0.0.1:${pages.address().port}`; // la página lenta es local: solo ese host:port exacto pasa la guarda SSRF
pageCalls = 0;
const quick = await E.refreshVigencia(12, Date.now() + 2500); // 4 en paralelo × 600 ms: caben 1-2 rondas
assert.equal(quick.truncated, true); assert.ok(quick.checked >= 4 && quick.checked < 12, `comprobadas: ${quick.checked}`);
pageCalls = 0;
const none = await E.refreshVigencia(12, Date.now() + 500); assert.equal(none.checked, 0); assert.equal(none.truncated, true, 'sin tiempo no empieza');
pageCalls = 0;
const unbounded = await E.refreshVigencia(12); assert.equal(unbounded.checked, 12); assert.equal(unbounded.truncated, undefined);
console.log('PASS  vigencia: el reloj gobierna cada comprobación, corte declarado, sin deadline comprueba todas');

// 4) Jooble: sin JOOBLE_API_BASE se pega al dominio de España. Cada país emite su propia clave y la de jooble.org
// solo devuelve ofertas de EE. UU., así que un dominio equivocado deja la fuente vacía sin dar error.
rest.removeAllListeners('request');
rest.on('request', (req, res) => {
  let body = ''; req.on('data', c => body += c); req.on('end', () => {
    const url = new URL(req.url, 'http://x'); const send = (s, d) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(d)); };
    if (url.pathname === '/rest/v1/integration_connections') return send(200, [{ secret_ciphertext: secretCipher }]);
    if (url.pathname === '/rest/v1/rpc/external_upsert') return send(200, JSON.parse(body).p_rows.length);
    if (url.pathname === '/rest/v1/external_ingest_runs') return send(201, {});
    send(200, []);
  });
});
const seen = [];
const realFetch = globalThis.fetch;
globalThis.fetch = async (url, init) => {
  const target = String(url);
  if (!/^https?:\/\/[^/]*jooble/.test(target)) return realFetch(url, init); // solo el host de Jooble: la URL simulada de Supabase también lleva «jooble» en la consulta
  seen.push(target);
  return new Response(JSON.stringify({ jobs: [{ id: 'es1', title: 'Closer', company: 'Acme', location: 'Madrid', link: 'https://es.example.com/1' }] }), { status: 200, headers: { 'content-type': 'application/json' } });
};
delete process.env.JOOBLE_API_BASE;
const es = await C.collectProvider('jooble', 'test', Date.now() + 30_000);
globalThis.fetch = realFetch;
process.env.JOOBLE_API_BASE = `http://127.0.0.1:${jooble.address().port}`;
assert.equal(es.ok, true, `recogida: ${es.error}`); assert.equal(seen.length, C.QUERIES.length);
assert.ok(seen.every(u => u.startsWith('https://es.jooble.org/api/')), `dominio por defecto: ${seen[0]}`);
console.log('PASS  Jooble: por defecto pega a es.jooble.org (clave por país)');
for (const s of [rest, jooble, pages]) s.closeAllConnections?.(), s.close();
