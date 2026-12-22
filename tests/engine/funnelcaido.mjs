// Fallos que se responden con su causa: el embudo (`/api/funnel`) y, en general, cualquier ruta.
//
// El 2026-12-06, ya desplegado el build nuevo, `GET /api/funnel` alternaba 200 y **500 `error code:
// 1101`**: `wrangler tail` enseñó la excepción sin capturar `D1_ERROR: D1 DB is overloaded. Too many
// resources consumed within a 10 second window.` (dos peticiones seguidas a un diagnóstico que lee 800
// filas de pool y todo el catálogo). Lo que se fija aquí: (1) un fallo de base en el embudo se dice con
// 503 y su causa; (2) una medición buena se cachea 120 s en el borde, que es lo que evita que dos
// peticiones seguidas vuelvan a pisarse en D1; (3) un 503 no se cachea; (4) **ninguna otra ruta** puede
// morir con un 1101: el mismo fallo en `/api/status` y un error de programación también vuelven como
// respuesta con causa.
// Sin red ni Cloudflare. Uso: node --experimental-strip-types tests/engine/funnelcaido.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-funnelcaido-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const workerModule = await import(pathToFileURL(stage).href);
const worker = workerModule.default;
const { forgetLastGood } = workerModule.__testFunnel;

const OVERLOAD = 'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.';
// `FUNNEL_RETRY_WAIT_MS=1`: las esperas reales del embudo son de 5 s para cruzar la ventana de 10 s de
// D1; en la prueba se acortan para no tardar medio minuto y comprobar los mismos reintentos.
const get = (path, DB) => worker.fetch(new Request(`https://engine.test${path}`), { DB, FUNNEL_RETRY_WAIT_MS: '1' }, {});

// D1 que falla como falló el de verdad: cualquier consulta lanza. `calls` cuenta sentencias para
// poder distinguir «se reintentó» de «se rindió a la primera».
function brokenDb(error = new Error(OVERLOAD)) {
  const db = { calls: 0 };
  db.prepare = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { db.calls += 1; throw error; },
      async first() { db.calls += 1; throw error; },
      async run() { db.calls += 1; throw error; },
    };
    return stmt;
  };
  db.batch = async () => { db.calls += 1; throw error; };
  return db;
}

// D1 sana que falla las primeras N sentencias con la firma de sobrecarga: es lo que pasa cuando la
// consulta cae en el pico de escrituras de una recogida.
function flakyDb(failures = 1) {
  const db = { calls: 0, failures };
  const attempt = () => {
    db.calls += 1;
    if (db.failures > 0) { db.failures -= 1; throw new Error(OVERLOAD); }
  };
  db.prepare = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { attempt(); return { results: [] }; },
      async first() { attempt(); return null; },
      async run() { attempt(); return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  db.batch = async stmts => { attempt(); return stmts.map(() => ({ results: [] })); };
  return db;
}

// D1 sano que falla SOLO la consulta de la vista de alumna: la ruta que la sirve también dispara la
// recogida en segundo plano, y el fallo tiene que ser el de la lectura, no el de esa escritura.
function flakySurfaceDb(failures = 1) {
  const db = { calls: 0, failures };
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        db.calls += 1;
        if (db.failures > 0 && /FROM opportunities o/.test(sql)) { db.failures -= 1; throw new Error(OVERLOAD); }
        return { results: [] };
      },
      async first() { db.calls += 1; return null; },
      async run() { db.calls += 1; return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  return { ...db, prepare: statement, async batch(stmts) { db.calls += 1; return stmts.map(() => ({ results: [] })); }, get failures() { return db.failures; } };
}

// D1 sano y vacío que cuenta sentencias (para medir cuántas consultas hace una medición).
// D1 sano que lanza `overloaded` en UNA lectura concreta (por defecto, la del catálogo) las primeras
// `times` veces: distingue «se reintentó esa lectura» de «se repitió la medición entera».
function overloadedReadDb({ sql = /FROM catalog_entries c/, times = 1 } = {}) {
  const db = { calls: 0, hits: 0 };
  const statement = q => {
    const stmt = {
      sql: q, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        db.calls += 1;
        if (sql.test(q) && db.hits < times) { db.hits += 1; throw new Error(OVERLOAD); }
        return { results: [] };
      },
      async first() { db.calls += 1; return null; },
      async run() { db.calls += 1; return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  return { ...db, prepare: statement, async batch(stmts) { db.calls += 1; return stmts.map(() => ({ results: [] })); }, get hits() { return db.hits; } };
}

function meteredDb() {
  const db = { calls: 0 };
  db.prepare = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { db.calls += 1; return { results: [] }; },
      async first() { db.calls += 1; return null; },
      async run() { db.calls += 1; return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  db.batch = async stmts => { db.calls += 1; return stmts.map(() => ({ results: [] })); };
  return db;
}

// D1 sano y vacío: basta para que el embudo mida cero fuentes.
function emptyDb() {
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { return { results: [] }; },
      async first() { return null; },
      async run() { return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  return { prepare: statement, async batch(stmts) { return stmts.map(() => ({ results: [] })); } };
}

// Caché de borde mínima: lo que hay que comprobar es que la segunda petición no vuelve a tocar D1.
function fakeCache() {
  const store = new Map();
  const cache = {
    store,
    default: {
      async match(req) { const hit = store.get(String(req.url)); return hit ? hit.clone() : undefined; },
      async put(req, res) { store.set(String(req.url), res.clone()); },
    },
  };
  globalThis.caches = cache;
  return { ...cache, restore() { globalThis.caches = undefined; } };
}

// 1) Embudo con D1 caída: 503 con la causa, sin excepción que se lleve el Worker por delante.
{
  const response = await get('/api/funnel', brokenDb());
  assert.equal(response.status, 503, 'un fallo transitorio de base es 503, no un 1101');
  assert.equal(response.headers.get('Retry-After'), '10', 'dice cuándo reintentar');
  assert.equal(response.headers.get('Cache-Control'), 'no-store', 'un fallo no se cachea');
  const body = await response.json();
  assert.match(body.detail, /D1 DB is overloaded/, 'la causa viaja en la respuesta');
  assert.doesNotMatch(body.detail, /error code: 1101/, 'no se disfraza el fallo de 1101');
}

// 2) Medición buena: 200 y caché corta en el borde (el diagnóstico no cambia en un minuto).
{
  const response = await get('/api/funnel', emptyDb());
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=120');
  const body = await response.json();
  assert.equal(body.totales.elegible, 0, 'sin catálogo, cero elegibles medidos (no null: la consulta corrió)');
}

// 3) La caché es lo que evita la sobrecarga: la segunda petición sale de caché y NO toca D1.
{
  const cache = fakeCache();
  try {
    let queries = 0;
    const countingDb = () => {
      const statement = sql => {
        const stmt = {
          sql, args: [],
          bind(...args) { stmt.args = args; return stmt; },
          async all() { queries += 1; return { results: [] }; },
          async first() { queries += 1; return null; },
          async run() { queries += 1; return { meta: { changes: 0 } }; },
        };
        return stmt;
      };
      return { prepare: statement, async batch(stmts) { queries += 1; return stmts.map(() => ({ results: [] })); } };
    };
    assert.equal((await get('/api/funnel', countingDb())).status, 200);
    const afterFirst = queries;
    const second = await get('/api/funnel', countingDb());
    assert.equal(second.status, 200, 'la segunda petición se sirve igual de bien');
    assert.equal(queries, afterFirst, 'la segunda no vuelve a consultar D1: es lo que tumbaba la base');
    assert.equal((await second.json()).sources.length, 0, 'sirve el mismo cuerpo cacheado');
  } finally { cache.restore(); }
}

// 3b) `?cb` = el chequeo de CI justo después de un deploy: no puede leer un cuerpo cacheado de antes.
//     Con la caché de borde llena, una lectura normal la usa; la que lleva `cb` vuelve a medir y sale
//     `Cache-Control: no-store` (ni la sirve el borde ni la guarda).
{
  const cache = fakeCache();
  try {
    const db = meteredDb();
    const normal = await get('/api/funnel', db);
    assert.equal(normal.status, 200);
    assert.ok(cache.store.size >= 1, 'la lectura normal sí deja la medición en la caché de 60 s');
    const before = db.calls;
    const fresh = await get(`/api/funnel?cb=${Date.now()}`, db);
    assert.equal(fresh.status, 200);
    assert.equal(fresh.headers.get('Cache-Control'), 'no-store', 'con `cb` la respuesta no se cachea');
    assert.ok(db.calls > before, 'con `cb` se mide de nuevo: no se lee el cuerpo guardado');
  } finally { cache.restore(); }
}

// 4) El fallo NO se cachea: el reintento tiene que poder medir.
{
  forgetLastGood();
  const cache = fakeCache();
  try {
    assert.equal((await get('/api/funnel', brokenDb())).status, 503);
    assert.equal(cache.store.size, 0, 'un 503 no se guarda: el siguiente intento mide otra vez');
  } finally { cache.restore(); }
}

// 5) Ninguna otra ruta puede devolver un 1101: el mismo fallo en `/api/status` vuelve con su causa.
{
  const response = await get('/api/status', brokenDb());
  assert.equal(response.status, 503);
  const body = await response.json();
  assert.match(body.detail, /D1 DB is overloaded/);
  assert.equal(response.headers.get('Cache-Control'), 'no-store');
}

// 6) Un fallo del código (no transitorio) también es una respuesta: 500 con causa, sin disfrazar de 503.
{
  const response = await get('/api/status', brokenDb(new TypeError("Cannot read properties of undefined (reading 'n')")));
  assert.equal(response.status, 500, 'un error del código no se anuncia como «reintenta en 10 s»');
  assert.equal(response.headers.get('Retry-After'), null);
  assert.match((await response.json()).detail, /motor sin medir: Cannot read properties/);
}

// 7) La causa del 2026-12-07 era el pico: una consulta que cae en él se reintenta y mide.
{
  const db = flakyDb(1);
  const response = await get('/api/funnel', db);
  assert.equal(response.status, 200, 'el pico de D1 se reintenta y la medición sale');
  assert.equal(db.failures, 0, 'se consumió el fallo y el segundo intento midió');
  assert.ok(db.calls >= 2, 'se volvió a intentar la misma lectura');
}

// 8) La lectura de la alumna, en el mismo pico, tampoco se cae.
{
  const db = flakySurfaceDb(1);
  const response = await worker.fetch(new Request('https://engine.test/v1/opportunities/search', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ market: 'any', days: 10 }),
  }), { DB: db }, { waitUntil() {} });
  assert.equal(response.status, 200, 'la vista de la alumna sobrevive al arranque de una recogida');
  assert.equal(db.failures, 0, 'su consulta cayó una vez y se reintentó');
  assert.equal((await response.json()).total, 0);
}

// 9) Un error que NO es sobrecarga no se reintenta: esperar no lo arregla y hay que verlo al momento.
{
  forgetLastGood();
  const db = brokenDb(new TypeError("Cannot read properties of undefined (reading 'n')"));
  const response = await get('/api/funnel', db);
  assert.equal(response.status, 500);
  assert.equal(db.calls, 1, 'un error de código se devuelve a la primera');
}

// 10) Si D1 sigue sin dejar medir y hay una medición anterior, se sirve ETIQUETADA en vez de un 503.
{
  const cache = fakeCache();
  try {
    const fresh = await (await get('/api/funnel', emptyDb())).json();
    // El borde caduca la copia de 60 s: la última buena (6 h) tiene que seguir ahí.
    for (const key of [...cache.store.keys()]) if (!key.endsWith('/last-good')) cache.store.delete(key);
    const response = await get('/api/funnel', brokenDb());
    assert.equal(response.status, 200, 'sin medición nueva se sirve la última buena, no un 503');
    assert.equal(response.headers.get('Cache-Control'), 'no-store', 'lo viejo no se cachea como si fuera de ahora');
    const body = await response.json();
    assert.equal(body.stale, true, 'la respuesta dice que es una medición anterior');
    assert.equal(body.generated_at, fresh.generated_at, 'con la cifra y la hora de la última medición buena');
    assert.equal(typeof body.stale_age_seconds, 'number', 'y su edad, no un hueco');
    assert.match(body.stale_cause, /D1 DB is overloaded/, 'con la causa de por qué no se midió ahora');
    assert.equal(cache.store.size, 1, 'la copia de 60 s no se rellena con una medición vieja');
  } finally { cache.restore(); }
}

// 10b) El audit cacheado del día también sobrevive a una lectura sobrecargada de D1: la sonda del
//      panel pulsa /api/status, /api/funnel y /api/audit a la vez, y un pico en el audit no puede
//      tumbar el resumen como si el motor estuviera caído.
{
  const rows = Array.from({ length: 200 }, (_, i) => ({
    source: `fuente-${i}`, slug: `slug-${i}`, status: 'ok', http_status: 200, canonical_url: null,
    renamed_from: null, checked_at: '2026-12-17T00:00:00Z',
  }));
  let remaining = 1;
  const db = {
    prepare(sql) {
      const stmt = {
        sql, bind() { return stmt; },
        async all() {
          if (/FROM slug_audit/.test(sql)) {
            if (remaining > 0) { remaining -= 1; throw new Error(OVERLOAD); }
            return { results: rows };
          }
          return { results: [] };
        },
        async first() { return null; },
        async run() { return { meta: { changes: 0 } }; },
      };
      return stmt;
    },
    async batch(stmts) { return stmts.map(() => ({ results: [] })); },
  };
  const response = await get('/api/audit', db);
  assert.equal(response.status, 200, 'el audit cacheado se sirve tras el reintento');
  const body = await response.json();
  assert.equal(body.cached, true, 'sale del audit del día, sin relanzar fetches');
  assert.equal(body.d1_reintentos, 1, 'declara el reintento');
  assert.equal(body.slugs.length, rows.length);
}

// 11) Una LECTURA concreta que cae en el pico se reintenta UNA vez y la respuesta lo declara. Antes el
//     reintento era de la medición entera con esperas de 200-800 ms: las tres caían dentro de la misma
//     ventana de 10 s de D1 y el embudo seguía saliendo 503.
{
  const db = overloadedReadDb({ times: 1 });
  const response = await get('/api/funnel', db);
  assert.equal(response.status, 200, 'la lectura sobrecargada se reintenta y la medición sale');
  assert.equal(db.hits, 1, 'se consumió el único fallo de esa lectura');
  const body = await response.json();
  assert.equal(body.d1_reintentos, 1, 'la respuesta declara que hizo UN reintento');
}

// 12) Si la lectura insiste, el fallo dice que ya se reintentó (no un 503 mudo).
{
  forgetLastGood();
  const cache = fakeCache();
  try {
    const db = overloadedReadDb({ times: 99 });
    const response = await get('/api/funnel', db);
    assert.equal(response.status, 503, 'sin medición nueva y sin copia anterior, 503 con causa');
    assert.equal(response.headers.get('Cache-Control'), 'no-store');
    const body = await response.json();
    assert.match(body.detail, /D1 DB is overloaded/, 'la causa del proveedor sigue ahí');
    assert.match(body.detail, /tras 3 intentos/, 'y se declara que la lectura ya se reintentó');
    assert.equal(cache.store.size, 0, 'el 503 no se cachea');
  } finally { cache.restore(); }
}

// 13) Un fallo en la lectura del catálogo no repite la consulta cara de la superficie: solo se reintenta
//     la lectura que falló. Antes el reintento era de toda la medición y, en plena sobrecarga, volvía a
//     ejecutar el pool de 800 payloads y el GROUP BY, alargando la ventana de D1.
{
  const db = { calls: 0, surface: 0, catalog: 0 };
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        db.calls += 1;
        if (/GROUP BY code/.test(sql) && /FROM catalog_entries/.test(sql)) {
          db.catalog += 1;
          if (db.catalog === 1) throw new Error(OVERLOAD);
          return { results: [] };
        }
        if (/FROM catalog_entries c/.test(sql) && /ORDER BY c\.first_seen_at/.test(sql)) db.surface += 1;
        return { results: [] };
      },
      async first() { db.calls += 1; return null; },
      async run() { db.calls += 1; return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  const flaky = { ...db, prepare: statement, async batch(stmts) { db.calls += 1; return stmts.map(() => ({ results: [] })); } };
  const response = await get('/api/funnel', flaky);
  assert.equal(response.status, 200, 'la lectura del catálogo se reintenta y el embudo mide');
  assert.equal(db.catalog, 2, 'la lectura fallida se reintenta una vez');
  assert.equal(db.surface, 1, 'la medición cara de la superficie NO se repite');
  const body = await response.json();
  assert.equal(body.d1_reintentos, 1, 'la respuesta declara el reintento');
}

// 11) Un pico de peticiones simultáneas mide UNA vez: era lo que agotaba la ventana de D1.
{
  const alone = meteredDb();
  await get('/api/funnel', alone);
  const shared = meteredDb();
  const burst = await Promise.all(Array.from({ length: 6 }, () => get('/api/funnel', shared)));
  assert.deepEqual(burst.map(r => r.status), [200, 200, 200, 200, 200, 200]);
  assert.equal(shared.calls, alone.calls, 'seis peticiones simultáneas comparten una sola medición');
}

// 14) La última medición buena no depende del borde: la caché de Workers es por colo y puede
//     desalojarse o no existir todavía tras un despliegue. Sin copia en memoria, un pico de D1 en
//     ese colo daba 503 aunque el aislado hubiera medido bien minutos antes.
{
  forgetLastGood();
  const cache = fakeCache();
  let fresh;
  try {
    fresh = await (await get('/api/funnel', emptyDb())).json();
  } finally { cache.restore(); }
  const response = await get('/api/funnel', brokenDb());
  assert.equal(response.status, 200, 'sin borde, la última buena en memoria evita el 503');
  assert.equal(response.headers.get('Cache-Control'), 'no-store', 'la copia vieja no se cachea como de ahora');
  const body = await response.json();
  assert.equal(body.stale, true, 'se etiqueta como copia vieja');
  assert.equal(body.generated_at, fresh.generated_at, 'sirve la última medición buena con su hora');
  assert.match(body.stale_cause, /D1 DB is overloaded/, 'con la causa del pico');
}

// 15) Un fallo del borde al guardar no puede tirar una medición recién hecha (ni dar `stale` o 503
//     con la base sana). El error de caché se declara y la medición sale igual.
{
  forgetLastGood();
  globalThis.caches = { default: {
    async match() { return undefined; },
    async put() { throw new Error('cache caida'); },
  } };
  try {
    const fresh = await get('/api/funnel', emptyDb());
    assert.equal(fresh.status, 200, 'la medición nueva sale aunque el borde no la guarde');
    const body = await fresh.json();
    assert.equal(body.stale, undefined, 'no se disfraza de copia vieja');
    const next = await get('/api/funnel', brokenDb());
    assert.equal(next.status, 200, 'y queda en memoria para el siguiente pico');
    assert.equal((await next.json()).stale, true);
  } finally { globalThis.caches = undefined; }
}

// 16) La copia en memoria caduca como la del borde (6 h): una medición de ayer no puede pasar por
//     «última buena» cuando el motor lleva horas sin poder medir.
{
  forgetLastGood();
  assert.equal((await get('/api/funnel', emptyDb())).status, 200);
  const realNow = Date.now;
  Date.now = () => realNow() + 7 * 60 * 60 * 1000;
  try {
    const response = await get('/api/funnel', brokenDb());
    assert.equal(response.status, 503, 'pasadas 6 h la copia en memoria ya no vale: 503 con causa');
  } finally { Date.now = realNow; }
}

console.log('PASS  fallos: el embudo y cualquier ruta responden con su causa (503 transitorio, 500 del código), la medición buena se cachea 120 s, el pico de D1 se reintenta y, si no hay medición nueva, se sirve la última buena etiquetada (borde o memoria del aislado, 6 h)');
