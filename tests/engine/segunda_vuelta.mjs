// Cobertura de la PASADA, no solo de la ventana (2026-12-08). La pasada de las 13:57Z midió **27 de
// las 30** gratuitas declaradas —`himalayas-closer` y las dos de Workable cayeron con **HTTP 429** en
// su primer término— y el embudo publicó el porcentaje sobre 27. Lo que fija esta prueba:
//   · una fuente que cae por un fallo TRANSITORIO (429/503/timeout) se vuelve a medir en la MISMA
//     pasada, al final, y queda `completed`: una pasada completa mide su catálogo entero;
//   · el reintento pide UN término (no los 2–6 del plan) para que la segunda vuelta quepa en su reloj;
//   · lo reintentado y lo recuperado se declara en la respuesta (`segunda_vuelta`), no se esconde;
//   · un fallo que NO cambia solo (404, formato cambiado) no se reintenta: no mide nada nuevo;
//   · una pasada de fondo (con reloj) no reintenta: mide 2 fuentes a propósito y aplaza el resto.
//
// Uso: node --experimental-strip-types tests/engine/segunda_vuelta.mjs
// No necesita red ni Cloudflare: `fetch` se simula y D1 es un stub. Los `sleep` del motor (los 30 s de
// la segunda vuelta y los huecos de cada portal) se resuelven al instante y la pausa de la segunda
// vuelta sirve de señal: antes de ella el portal limitado responde 429, después responde 200.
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
// cuota lee ceros y las lecturas devuelven vacío.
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

// Cuerpo genérico: los conectores que solo leen listas (JSON/XML) lo aceptan y terminan con 0 filas.
// Los que esperan el listado embebido de su portal (JobToday, FreeHire) fallan con «formato cambiado»,
// que NO es transitorio: eso es justo lo que comprueba el punto de «no se reintenta».
const CUERPO = JSON.stringify({ data: [], jobs: [], meta: { total_pages: 1 }, results: [], offers: [], items: [], hits: [], total: 0 });
const LIMITADOS = ['himalayas.app', 'jobs.workable.com'];

const realFetch = globalThis.fetch;
const realSetTimeout = globalThis.setTimeout;

try {
  // 1) Los dos portales que limitan por IP responden 429 hasta la pausa de la segunda vuelta.
  {
    let segundaVuelta = false;
    // El `sleep` del motor es un `setTimeout`: se resuelve al instante, y la pausa de 30 s marca el
    // cambio de vuelta (es la única espera de ese tamaño en la pasada).
    globalThis.setTimeout = (fn, ms) => { if (ms >= 30000) segundaVuelta = true; fn(); return 0; };
    globalThis.fetch = async url => {
      const host = (() => { try { return new URL(String(url)).host; } catch { return ''; } })();
      if (!segundaVuelta && LIMITADOS.some(h => host.endsWith(h))) {
        return new Response('rate limited', { status: 429, headers: { 'retry-after': '0' } });
      }
      return new Response(CUERPO, { status: 200 });
    };

    const result = await t.runCollection({ DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true);
    const state = code => result.sources.find(s => s.code === code);
    const CAIDAS = ['himalayas-closer', 'workable-es', 'workable-latam'];

    assert.deepEqual([...result.segunda_vuelta.intentadas].sort(), [...CAIDAS].sort(),
      'solo se reintenta lo que cayó por un 429, no lo que falló por formato');
    for (const code of CAIDAS) {
      assert.equal(state(code).status, 'completed', `${code}: la segunda vuelta la mide (no se queda en failed)`);
      assert.equal(state(code).cualificadas, 0, `${code}: medida de verdad, aunque no dé ofertas cualificadas`);
      assert.equal(state(code).terms?.terms?.length, 1, `${code}: el reintento pide un término`);
      assert.match(String(state(code).note), /Segunda vuelta: 1 término/, `${code}: el estado dice que fue la segunda vuelta`);
      assert.ok(result.segunda_vuelta.recuperadas.includes(code), `${code}: cuenta como recuperada`);
    }
    assert.equal(result.segunda_vuelta.pausa_ms, 60000, 'la segunda vuelta espera a que el límite por IP abra (60 s desde 2026-12-10: con 30 s el 429 de himalayas seguía abierto)');
    assert.deepEqual(result.segunda_vuelta.sin_tiempo, [], 'caben todas: el reloj del reintento no se agota');
    // El umbral de la pasada cuenta exactamente las que terminaron y ninguna más.
    assert.equal(result.fuentes.medidas, result.sources.filter(s => s.status === 'completed').length,
      'el umbral de la pasada cuenta exactamente las que terminaron');
    // Y lo que no se mide queda declarado con su causa, nunca como un cero.
    for (const s of result.sources) if (s.status === 'failed') assert.ok(s.warning, `${s.code}: una caída publica su causa`);
  }

  // 2) Un fallo que no cambia solo (404) NO se reintenta: no gasta presupuesto en balde.
  {
    globalThis.setTimeout = fn => { fn(); return 0; };
    globalThis.fetch = async () => new Response('no está', { status: 404 });
    const result = await t.runCollection({ DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true);
    assert.deepEqual(result.segunda_vuelta.intentadas, [], 'un 404 no se reintenta');
    assert.deepEqual(result.segunda_vuelta.recuperadas, []);
    const declarado = t.SOURCES.reduce((n, s) => n + t.fetchCost(s), 0);
    assert.equal(result.subrequests.spent, declarado, 'sin reintentos se gasta lo declarado, ni una petición más');
    // Lo que termina con el cuerpo vacío de un 404 son los conectores que degradan a lista vacía; el
    // resto publica su 404. El veredicto se calcula sobre lo que de verdad terminó, no sobre el catálogo.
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
    globalThis.setTimeout = fn => { fn(); return 0; };
    globalThis.fetch = async () => new Response('', { status: 429 });
    try {
      const result = await t.runCollection({ DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true, { timeBudgetMs: 50 });
      assert.deepEqual(result.segunda_vuelta.intentadas, [], 'la pasada de fondo no tiene margen para reintentos');
                assert.equal(result.segunda_vuelta.pausa_ms, 0);
    } finally { Date.now = realNow; }
  }

  // 4) Fallo INYECTADO por el entorno de pruebas (`INJECT_429_SOURCES`), que es el mismo camino que usa
  //    la prueba de extremo a extremo contra el motor desplegado: la fuente cae una vez y la segunda
  //    vuelta la mide. Sin el inyector, el entorno de producción no ve nada de esto.
  {
    globalThis.setTimeout = fn => { fn(); return 0; };
    globalThis.fetch = async () => new Response(CUERPO, { status: 200 });
    const result = await t.runCollection({
      DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000',
      INJECT_429_SOURCES: 'himalayas-closer', INJECT_429_ATTEMPTS: '1',
    }, true);
    const estado = result.sources.find(s => s.code === 'himalayas-closer');
    assert.ok(result.segunda_vuelta.intentadas.includes('himalayas-closer'), 'el 429 inyectado se reintenta');
    assert.ok(result.segunda_vuelta.recuperadas.includes('himalayas-closer'), 'y se recupera en la misma pasada');
    assert.equal(estado.status, 'completed');
    assert.equal(estado.terms?.terms?.length, 1, 'con un término, como todo reintento');
  }

  // 5) Fallo inyectado PERSISTENTE (`INJECT_FAIL_SOURCES`): la segunda vuelta lo intenta y no lo
  //    recupera, y la pasada NO publica tasa: queda declarada incompleta con la fuente y su causa.
  {
    globalThis.setTimeout = fn => { fn(); return 0; };
    globalThis.fetch = async () => new Response(CUERPO, { status: 200 });
    const result = await t.runCollection({
      DB: fakeDb(), SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000',
      INJECT_FAIL_SOURCES: 'himalayas-closer',
    }, true);
    const estado = result.sources.find(s => s.code === 'himalayas-closer');
    assert.equal(estado.status, 'failed', 'sigue fallando tras el reintento');
    assert.ok(result.segunda_vuelta.intentadas.includes('himalayas-closer'));
    assert.ok(!result.segunda_vuelta.recuperadas.includes('himalayas-closer'));
    assert.equal(result.fuentes.pct, null, 'una pasada incompleta no publica tasa de ofertas');
    assert.equal(result.fuentes.cumple, null);
    assert.equal(result.fuentes.completa, false);
    const faltan = result.fuentes.sin_medir;
    const caida = faltan.find(e => e.code === 'himalayas-closer');
    assert.ok(caida, 'la fuente sin medir se nombra en `sin_medir`');
    assert.match(String(caida.causa), /429/, 'con su causa');
    // El aviso lleva las seis primeras con causa y cuenta el resto (el array va completo).
    assert.match(String(result.fuentes.warning), /sin tasa de ofertas/i);
    assert.match(String(result.fuentes.warning), /sin medir:/);
    assert.match(String(estado.warning), /segunda vuelta intentada/, 'la fila del run dice que se reintentó y no bastó');
  }
  // 6) D1 sobrecargado en la recogida: una lectura del `known` que choca con la ventana de 10 s de D1 se
  //    reintenta esperando 3 s y 6 s (no 200–800 ms, que caen en la misma ventana) y la fuente termina
  //    `completed` sin gastar la segunda vuelta. 2026-12-17: seis fuentes sin medir por esta firma.
  {
    const OVERLOAD = 'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.';
    const base = fakeDb();
    let hits = 0;
    const db = { ...base, prepare: sql => {
      const stmt = base.prepare(sql);
      if (/FROM raw_items r/.test(sql)) {
        const all = stmt.all.bind(stmt);
        stmt.all = async () => {
          if (stmt.args?.[1] === 'jobicy-marketing' && hits < 2) { hits += 1; throw new Error(OVERLOAD); }
          return all();
        };
      }
      return stmt;
    } };
    const waited = [];
    globalThis.setTimeout = (fn, ms) => { waited.push(ms); fn(); return 0; };
    globalThis.fetch = async () => new Response(CUERPO, { status: 200 });
    const result = await t.runCollection({ DB: db, SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true);
    const estado = result.sources.find(s => s.code === 'jobicy-marketing');
    assert.equal(estado.status, 'completed', 'tras dos choques con D1 la fuente se mide, no queda sin medir');
    assert.equal(hits, 2, 'el D1 sobrecargado se reintentó hasta responder');
    assert.ok(waited.includes(3000) && waited.includes(6000), `espera 3 s y 6 s para caer en la ventana siguiente (vio: ${waited.join(',')})`);
    assert.ok(!result.segunda_vuelta.intentadas.includes('jobicy-marketing'), 'no hace falta gastar la segunda vuelta');
  }

  // 7) Un fallo de D1 que persiste tras los 4 intentos de la primera vuelta es transitorio: la segunda
  //    vuelta lo vuelve a medir y la fuente termina `completed`, no `failed`.
  {
    const OVERLOAD = 'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.';
    globalThis.setTimeout = fn => { fn(); return 0; };
    globalThis.fetch = async () => new Response(CUERPO, { status: 200 });
    const base = fakeDb();
    let caidas = 0;
    const db = { ...base, prepare: sql => {
      const stmt = base.prepare(sql);
      if (/FROM raw_items r/.test(sql)) {
        stmt.all = async () => {
          if (stmt.args?.[1] === 'jobicy-marketing') {
            caidas += 1;
            if (caidas <= 4) throw new Error(OVERLOAD);
          }
          return { results: [] };
        };
      }
      return stmt;
    } };
    const result = await t.runCollection({ DB: db, SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' }, true);
    const estado = result.sources.find(s => s.code === 'jobicy-marketing');
    assert.equal(estado.status, 'completed', 'el D1 que agota la primera vuelta se recupera en la segunda');
    assert.ok(result.segunda_vuelta.intentadas.includes('jobicy-marketing'), 'cuenta como intentada');
  }
} finally {
  globalThis.fetch = realFetch;
  globalThis.setTimeout = realSetTimeout;
}

console.log('PASS  segunda vuelta: lo que cayó con 429 se mide en la misma pasada con un término; si sigue fallando, la pasada queda incompleta sin tasa (y no se reintenta un 404 ni una pasada de fondo)');
