// `/api/status` cuenta `raw_items` por RUTA DE ESCRITURA.
//
// El problema que corrige: la evidencia de vigencia se guarda en `raw_items` con `source='verification'`,
// así que el total las sumaba con los anuncios y el panel las presentaba juntas como «registros
// recogidos» (el 2026-11-11 eran 574 de 5.168). Una cifra que mezcla dos cosas no sirve para decidir.
//
// Lo que fija:
//   · `raw_items` sigue siendo el total (compatibilidad con quien ya lo lee);
//   · `raw_items_by_route` da `collection` y `verification` separados, y el reparto se hace en SQL por
//     `source='verification'`, no adivinando en el cliente;
//   · una ruta sin filas es un CERO medido (es un conteo de la misma tabla), no un hueco; y un fallo de
//     la consulta no se convierte en ceros: `/api/status` responde 503 con su causa, no un 200 ni un 1101.
// No necesita red ni Cloudflare: D1 es un stub que responde a las tres consultas del estado.
// Uso: node tests/engine/status.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-status-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const worker = (await import(pathToFileURL(stage).href)).default;

// D1 mínimo: responde a las tres consultas del estado y anota el SQL para poder mirar QUÉ se pidió.
// `run` siembra la fila del último `collection_runs` (lo que se publica como `latest_run`); `runs`, el
// histórico que se publica como `runs` (últimas pasadas, de la más reciente a la más vieja).
function fakeDb({ total = 0, catalog = 0, routes = [], run = null, runs = [] } = {}) {
  const log = [];
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        log.push({ kind: 'all', sql, args: stmt.args });
        return { results: /FROM collection_runs/.test(sql) ? runs : [] };
      },
      async first() {
        log.push({ kind: 'first', sql, args: stmt.args });
        return /FROM collection_runs/.test(sql) ? run : null;
      },
      async run() { log.push({ kind: 'run', sql, args: stmt.args }); return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  return {
    log,
    prepare: statement,
    async batch(stmts) {
      return stmts.map(stmt => {
        log.push({ kind: 'batch', sql: stmt.sql, args: stmt.args });
        if (/count\(\*\) AS n FROM raw_items WHERE org_id=\?$/.test(stmt.sql.trim())) return { results: [{ n: total }] };
        if (/count\(\*\) AS n FROM catalog_entries/.test(stmt.sql)) return { results: [{ n: catalog }] };
        if (/GROUP BY route/.test(stmt.sql)) return { results: routes };
        if (/SUM\(writes\)/.test(stmt.sql)) return { results: [{ writes: 0 }] };
        if (/SELECT writes FROM write_ledger/.test(stmt.sql)) return { results: [{ writes: 0 }] };
        return { meta: { changes: 0 } };
      });
    },
  };
}

const status = async db => {
  const response = await worker.fetch(new Request('https://engine.test/api/status'), { DB: db }, {});
  return { status: response.status, body: await response.json() };
};

// 1) Con las dos rutas: el total sigue estando y el desglose coincide con lo sembrado.
{
  const db = fakeDb({ total: 5168, catalog: 1120, routes: [{ route: 'collection', n: 4594 }, { route: 'verification', n: 574 }] });
  const { status: code, body } = await status(db);
  assert.equal(code, 200);
  assert.equal(body.raw_items, 5168, 'el total se mantiene: quien ya lo leía no se rompe');
  assert.deepEqual(body.raw_items_by_route, { collection: 4594, verification: 574 }, 'anuncios y evidencias, cada uno en su sitio');
  assert.equal(body.raw_items_by_route.collection + body.raw_items_by_route.verification, body.raw_items, 'las dos rutas suman el total: el desglose no pierde filas');
  // El reparto se hace en la base, por la COLUMNA que lo dice (`source`), no por una lista del cliente.
  const grouped = db.log.find(entry => /GROUP BY route/.test(entry.sql ?? ''));
  assert.ok(grouped, 'se pide el desglose en la misma ronda que el total');
  assert.match(grouped.sql, /source='verification'/);
  assert.deepEqual(grouped.args, ['cloud-wdc'], 'acotado a la organización, como el resto del estado');
}

// 2) Una ruta sin filas es un cero medido (el stub devuelve solo la otra), no un hueco ni un `null`.
{
  const { body } = await status(fakeDb({ total: 12, catalog: 3, routes: [{ route: 'collection', n: 12 }] }));
  assert.deepEqual(body.raw_items_by_route, { collection: 12, verification: 0 }, 'sin evidencia de verificación: 0, y se dice');
  const vacio = await status(fakeDb({ total: 0, catalog: 0, routes: [] }));
  assert.deepEqual(vacio.body.raw_items_by_route, { collection: 0, verification: 0 }, 'base vacía: dos ceros medidos');
}

// 3) Si la consulta del desglose falla, el estado falla en voz alta: no se publican ceros que parezcan
//    medidos. Falla como RESPUESTA con su causa (503), no como excepción: una excepción sin capturar
//    llegaba al cliente como `error code: 1101`, sin cuerpo ni motivo que enseñar en el panel.
{
  const db = fakeDb({ total: 5, catalog: 1, routes: [] });
  const original = db.batch;
  db.batch = async stmts => {
    if (stmts.some(stmt => /GROUP BY route/.test(stmt.sql))) throw new Error('D1_ERROR: boom');
    return original(stmts);
  };
  const out = await status(db);
  assert.equal(out.status, 503, 'transitorio: 503, no un 200 con ceros ni un 1101');
  assert.match(out.body.detail, /boom/, 'la causa viaja en la respuesta');
}

// 4) El paso crudo → catálogo viaja por FUENTE y con motivo. Una fuente que no corrió no publica
//    ceros inventados: `ingest: null` (el «—» del panel), nunca un desglose a cero que parezca medido.
{
  const ingest = { ingerido: 10, duplicado: 4, caducado: 1, rechazado: 2, nuevo: 3, pendiente: 0 };
  const db = fakeDb({ total: 10, catalog: 3, routes: [{ route: 'collection', n: 10 }], run: {
    id: 'run-1', day: '2026-12-05', status: 'completed',
    created_at: '2026-12-05T06:00:00Z', completed_at: '2026-12-05T06:01:00Z',
    sources: JSON.stringify([
      { code: 'jobtoday', status: 'completed', fetched: 10, accepted: 10, ingest },
      { code: 'freehire-closer', status: 'deferred', fetched: 0, accepted: 0, warning: 'Aplazada: no cabe en el presupuesto de 16 peticiones' },
    ]),
  } });
  const { body } = await status(db);
  const [done, deferred] = body.latest_run.sources;
  assert.deepEqual(done.ingest, ingest, 'el desglose por fuente se publica tal cual se midió');
  assert.equal(done.ingest.ingerido,
    done.ingest.duplicado + done.ingest.caducado + done.ingest.rechazado + done.ingest.nuevo + done.ingest.pendiente,
    'crudo = duplicado + caducado + rechazado + nuevo + pendiente');
  assert.equal(deferred.ingest, null, 'una fuente aplazada no tiene desglose: null explícito, no ceros');
  assert.ok(deferred.warning, 'y la causa sigue al lado, para que el «—» se pueda leer');
}

// 5) También POR RUN: los últimos cinco, cada uno con lo que midió por fuente, para comparar pasada
//    contra pasada (una mejora o una regresión se ve sin abrir la base). Un run anterior a la medida
//    no publica ceros: `sources: {}` y `measured: 0`.
{
  const ingest = { ingerido: 5, duplicado: 2, caducado: 1, rechazado: 1, nuevo: 1, pendiente: 0, rechazado_por: { sin_enlace: 1 } };
  const idioma = { titulo_es_cuerpo_en: 2 };
  const db = fakeDb({
    total: 5, catalog: 1, routes: [{ route: 'collection', n: 5 }],
    run: { id: 'run-2', day: '2026-12-05', status: 'completed', created_at: '2026-12-05T06:00:00Z', completed_at: '2026-12-05T06:01:00Z',
      sources: JSON.stringify([{ code: 'jobtoday', status: 'completed', ingest, idioma }]) },
    runs: [
      { id: 'run-2', day: '2026-12-05', status: 'completed', completed_at: '2026-12-05T06:01:00Z',
        sources: JSON.stringify([{ code: 'jobtoday', status: 'completed', ingest, idioma }, { code: 'freehire', status: 'deferred' }]) },
      { id: 'run-1', day: '2026-12-04', status: 'completed', completed_at: '2026-12-04T06:01:00Z',
        sources: JSON.stringify([{ code: 'jobtoday', status: 'completed', fetched: 3 }]) },
    ],
  });
  const { body } = await status(db);
  assert.equal(body.runs.length, 2, 'se publican las pasadas');
  assert.equal(body.runs[0].id, 'run-2', 'la más reciente primero');
  assert.deepEqual(body.runs[0].sources, { jobtoday: ingest }, 'por fuente y solo lo medido');
  assert.deepEqual(body.latest_run.sources[0].idioma, idioma, 'el contador del rescate de idioma viaja por fuente');
  assert.equal(body.runs[0].measured, 1, 'una fuente midió; la aplazada no entra');
  assert.deepEqual(body.runs[1].sources, {}, 'un run sin desglose no inventa ceros');
  assert.equal(body.runs[1].measured, 0);
  assert.equal(body.runs[1].id, 'run-1');
}

// 6) Una lectura sobrecargada de D1 en `/api/status` se reintenta una vez, como el embudo: un pico de
//    la ventana de 10 s no debe tumbar la sonda del panel ni disparar «El motor no responde».
{
  const db = fakeDb({ total: 42, catalog: 7, routes: [{ route: 'collection', n: 42 }] });
  const original = db.batch;
  let remaining = 1;
  db.batch = async stmts => {
    if (stmts.some(stmt => /SELECT count\(\*\) AS n FROM raw_items/.test(stmt.sql)) && remaining > 0) {
      remaining -= 1;
      throw new Error('D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.');
    }
    return original(stmts);
  };
  const out = await status(db);
  assert.equal(out.status, 200, 'la sonda se recupera del pico en el segundo intento');
  assert.equal(out.body.raw_items, 42, 'y devuelve el recuento real, no ceros');
  assert.equal(out.body.d1_reintentos, 1, 'la respuesta declara que hizo un reintento');
}

// 7) Si la sobrecarga insiste, el 503 dice que la lectura ya se reintentó y conserva la causa.
{
  const db = fakeDb({ total: 5, catalog: 1, routes: [] });
  const original = db.batch;
  db.batch = async stmts => {
    if (stmts.some(stmt => /SELECT count\(\*\) AS n FROM raw_items/.test(stmt.sql))) {
      throw new Error('D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.');
    }
    return original(stmts);
  };
  const out = await status(db);
  assert.equal(out.status, 503, 'sin reintento posible, 503 con causa');
  assert.match(out.body.detail, /D1 DB is overloaded/);
  assert.match(out.body.detail, /tras 2 intentos/);
}

console.log('PASS  motor: /api/status separa anuncios recogidos de evidencia de verificación, el total sigue cuadrando y cada fuente publica su paso crudo → catálogo (en el último run y por run)');
