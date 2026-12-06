// Fallos que se responden con su causa: el embudo (`/api/funnel`) y, en general, cualquier ruta.
//
// El 2026-12-06, ya desplegado el build nuevo, `GET /api/funnel` alternaba 200 y **500 `error code:
// 1101`**: `wrangler tail` enseñó la excepción sin capturar `D1_ERROR: D1 DB is overloaded. Too many
// resources consumed within a 10 second window.` (dos peticiones seguidas a un diagnóstico que lee 800
// filas de pool y todo el catálogo). Lo que se fija aquí: (1) un fallo de base en el embudo se dice con
// 503 y su causa; (2) una medición buena se cachea 60 s en el borde, que es lo que evita que dos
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
const worker = (await import(pathToFileURL(stage).href)).default;

const OVERLOAD = 'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.';
const get = (path, DB) => worker.fetch(new Request(`https://engine.test${path}`), { DB }, {});

// D1 que falla como falló el de verdad: cualquier consulta lanza.
function brokenDb(error = new Error(OVERLOAD)) {
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { throw error; },
      async first() { throw error; },
      async run() { throw error; },
    };
    return stmt;
  };
  return { prepare: statement, async batch() { throw error; } };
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
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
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

// 4) El fallo NO se cachea: el reintento tiene que poder medir.
{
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

console.log('PASS  fallos: el embudo y cualquier ruta responden con su causa (503 transitorio, 500 del código), y la medición buena se cachea 60 s');
