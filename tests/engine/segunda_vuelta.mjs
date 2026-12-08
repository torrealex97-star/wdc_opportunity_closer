// Cobertura de la PASADA, no solo de la ventana (2026-12-08). La pasada de las 13:57Z midió **27 de
// las 30** gratuitas declaradas —`himalayas-closer` y las dos de Workable cayeron con **HTTP 429** en
// su primer término— y el embudo publicó el porcentaje sobre 27. Lo que fija esta prueba:
//   · una fuente que cae por un fallo TRANSITORIO (429/503/timeout) se vuelve a medir en la MISMA
//     pasada, al final, y queda `completed`: una pasada completa mide las 30;
//   · lo reintentado y lo recuperado se declara en la respuesta (`segunda_vuelta`), no se esconde;
//   · un fallo que NO cambia solo (404/410/JSON roto) no se reintenta: gastar presupuesto ahí no
//     mide nada nuevo;
//   · una pasada de fondo (con reloj) no reintenta: mide 2 fuentes a propósito y aplaza el resto.
//
// Uso: node --experimental-strip-types tests/engine/segunda_vuelta.mjs
// No necesita red ni Cloudflare: `fetch` se simula y D1 es un stub. Los `sleep` del motor (los 30 s de
// la segunda vuelta y los huecos de cada portal) se resuelven al instante: lo que se mide es la
// COBERTURA, no cuánto tarda.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-segunda-vuelta-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const t = (await import(pathToFileURL(stage).href)).__test;

// D1 mínimo, el mismo del resto de pruebas del motor: el esquema no escribe filas, el registro de
// cuota lee ceros y `collection_runs` se devuelve sembrado (aquí no hace falta: la pasada es forzada).
function fakeDb() {
  const DDL = /^(CREATE|ALTER|INSERT OR IGNORE INTO schema_version)/i;
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { return { results: [] }; },
      async first() { return null; },
      async run() {
        if (/^ALTER/i.test(sql)) throw new Error('duplicate column name');
        return { meta: { changes: DDL.test(sql) ? 0 : 1 } };
      },
    };
    return stmt;
  };
  return {
    prepare: statement,
    async batch(stmts) {
      return stmts.map(s => {
        if (/AS writes FROM write_ledger/.test(s.sql)) return { results: [{ writes: 0 }] };
        if (/SELECT writes FROM write_ledger/.test(s.sql)) return { results: [{ writes: 0 }] };
        if (/count\(\*\)/i.test(s.sql)) return { results: [{ n: 0 }] };
        return { results: [], meta: { changes: DDL.test(s.sql) ? 0 : 1 } };
      });
    },
  };
}

const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;
// El `sleep` del motor es un `setTimeout`: aquí se resuelve al instante.
globalThis.setTimeout = fn => { fn(); return 0; };

try {
  // 1) Cada URL responde 429 sus TRES primeros intentos (1 + los 2 reintentos que declaran himalayas y
  //    Workable) y 200 después. La primera vuelta no puede medirlas; la segunda, sí.
  {
    const hits = new Map();
    const RATE_LIMITED = 3;
    globalThis.fetch = async url => {
      const key = String(url);
      const n = (hits.get(key) ?? 0) + 1;
      hits.set(key, n);
      if (n <= RATE_LIMITED) return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } });
      return new Response('{"data":[],"jobs":[],"meta":{}}', { status: 200 });
    };

    const result = await t.runCollection({ DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true);
    const state = code => result.sources.find(s => s.code === code);
    const CAIDAS = ['himalayas-closer', 'workable-es', 'workable-latam'];

    // Fueron TRES las que cayeron con 429 en la pasada real y son las tres que se reintentan.
    for (const code of CAIDAS) {
      assert.ok(result.segunda_vuelta.intentadas.includes(code), `${code}: se reintenta en la misma pasada`);
      assert.equal(state(code).status, 'completed', `${code}: la segunda vuelta la mide (no se queda en failed)`);
      assert.equal(state(code).cualificadas, 0, `${code}: medida de verdad, aunque no dé ofertas cualificadas`);
      assert.ok(result.segunda_vuelta.recuperadas.includes(code), `${code}: cuenta como recuperada`);
    }
    assert.equal(result.segunda_vuelta.pausa_ms, 30000, 'la segunda vuelta espera a que el límite por IP abra');
    // Y lo que no se mide queda declarado: la fuente no se convierte en un cero silencioso.
    for (const s of result.sources) {
      if (s.status === 'failed') assert.ok(s.warning, `${s.code}: una caída publica su causa`);
    }
    assert.equal(result.fuentes.medidas, result.sources.filter(s => s.status === 'completed').length,
      'el umbral de la pasada cuenta exactamente las que terminaron');
  }

  // 2) Un fallo que no cambia solo (404) NO se reintenta: no gasta presupuesto en balde.
  {
    globalThis.fetch = async () => new Response('no está', { status: 404 });
    const result = await t.runCollection({ DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true);
    assert.deepEqual(result.segunda_vuelta.intentadas, [], 'un 404 no se reintenta');
    assert.deepEqual(result.segunda_vuelta.recuperadas, []);
    const declarado = t.SOURCES.reduce((n, s) => n + t.fetchCost(s), 0);
    assert.equal(result.subrequests.spent, declarado, 'sin reintentos se gasta lo declarado, ni una petición más');
    // Lo que termina con el cuerpo vacío de un 404 son los conectores que degradan a lista vacía; el
    // resto publica su 404. Lo que se afirma aquí es que NINGUNA se reintenta y que el veredicto se
    // calcula sobre lo que de verdad terminó, no sobre el catálogo entero.
    assert.equal(result.fuentes.medidas, result.sources.filter(s => s.status === 'completed').length,
      'el veredicto cuenta solo las que terminaron');
    assert.ok(result.sources.every(s => s.status === 'completed' || /HTTP 404/.test(s.warning)), 'cada caída dice el 404');
  }

  // 3) La pasada de fondo (con reloj) no reintenta: mide poco a propósito y aplaza el resto.
  {
    const reloj = Date.now();
    const realNow = Date.now;
    let tic = 0;
    Date.now = () => reloj + (tic += 100);
    globalThis.fetch = async () => new Response('', { status: 429 });
    try {
      const result = await t.runCollection({ DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true, { timeBudgetMs: 50 });
      assert.deepEqual(result.segunda_vuelta.intentadas, [], 'la pasada de fondo no tiene margen para reintentos');
      assert.equal(result.segunda_vuelta.pausa_ms, 0);
    } finally { Date.now = realNow; }
  }
} finally {
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realSetTimeout;
}

console.log('PASS  segunda vuelta: una pasada completa mide también lo que cayó con 429 (y no reintenta un 404 ni una pasada de fondo)');
