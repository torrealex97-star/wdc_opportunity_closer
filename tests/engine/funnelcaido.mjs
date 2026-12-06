// `/api/funnel` cuando D1 se queja: respuesta con causa, nunca un 1101.
//
// El 2026-12-06, ya desplegado el build nuevo, `GET /api/funnel` alternaba 200 y **500 `error code:
// 1101`**: `wrangler tail` enseñó la excepción sin capturar `D1_ERROR: D1 DB is overloaded. Too many
// resources consumed within a 10 second window.` (dos peticiones seguidas a un diagnóstico que lee 800
// filas de pool y todo el catálogo). Lo que se fija aquí: (1) un fallo de base se dice con 503 y su
// causa, que es lo que el panel pinta como «—» con motivo; (2) una medición buena se cachea 60 s en el
// borde, que es lo que evita que dos peticiones seguidas vuelvan a pisarse en D1.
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

// D1 que falla como falló el de verdad: cualquier consulta lanza.
const brokenDb = () => {
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { throw new Error(OVERLOAD); },
      async first() { throw new Error(OVERLOAD); },
      async run() { throw new Error(OVERLOAD); },
    };
    return stmt;
  };
  return { prepare: statement, async batch() { throw new Error(OVERLOAD); } };
};

// D1 sano y vacío: basta para que el embudo mida cero fuentes.
const emptyDb = () => {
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
};

// 1) D1 caído: 503 con la causa, sin excepción que se lleve el Worker por delante.
{
  const response = await worker.fetch(new Request('https://engine.test/api/funnel'), { DB: brokenDb() }, {});
  assert.equal(response.status, 503, 'un fallo de base es 503, no un 1101');
  assert.equal(response.headers.get('Retry-After'), '10', 'dice cuándo reintentar');
  assert.equal(response.headers.get('Cache-Control'), 'no-store', 'un fallo no se cachea');
  const body = await response.json();
  assert.match(body.detail, /D1 DB is overloaded/, 'la causa viaja en la respuesta');
  assert.doesNotMatch(body.detail, /error code: 1101/, 'no se disfraza el fallo de 1101');
}

// 2) Medición buena: 200 y caché corta en el borde (el diagnóstico no cambia en un minuto).
{
  const response = await worker.fetch(new Request('https://engine.test/api/funnel'), { DB: emptyDb() }, {});
  assert.equal(response.status, 200);
  assert.equal(response.headers.get('Cache-Control'), 'public, max-age=60');
  const body = await response.json();
  assert.equal(body.totales.elegible, 0, 'sin catálogo, cero elegibles medidos (no null: la consulta corrió)');
}

// 3) La caché es lo que evita la sobrecarga: la segunda petición sale de caché y NO toca D1.
{
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(req) { const hit = store.get(String(req.url ?? req)); return hit ? hit.clone() : undefined; },
      async put(req, res) { store.set(String(req.url ?? req), res.clone()); },
    },
  };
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
  const first = await worker.fetch(new Request('https://engine.test/api/funnel'), { DB: countingDb() }, {});
  assert.equal(first.status, 200);
  const afterFirst = queries;
  const second = await worker.fetch(new Request('https://engine.test/api/funnel'), { DB: countingDb() }, {});
  assert.equal(second.status, 200, 'la segunda petición se sirve igual de bien');
  assert.equal(queries, afterFirst, 'la segunda no vuelve a consultar D1: es lo que tumbaba la base');
  assert.equal((await second.json()).sources.length, 0, 'sirve el mismo cuerpo cacheado');
  globalThis.caches = undefined;
}

// 4) El fallo NO se cachea: el reintento tiene que poder medir.
{
  const store = new Map();
  globalThis.caches = {
    default: {
      async match(req) { const hit = store.get(String(req.url ?? req)); return hit ? hit.clone() : undefined; },
      async put(req, res) { store.set(String(req.url ?? req), res.clone()); },
    },
  };
  const failed = await worker.fetch(new Request('https://engine.test/api/funnel'), { DB: brokenDb() }, {});
  assert.equal(failed.status, 503);
  assert.equal(store.size, 0, 'un 503 no se guarda: el siguiente intento mide otra vez');
  globalThis.caches = undefined;
}

console.log('PASS  embudo: un fallo de D1 se dice con 503 y su causa, y una medición buena se cachea 60 s');
