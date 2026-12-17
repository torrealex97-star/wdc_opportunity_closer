// El paso crudo → catálogo, con motivo y por fuente.
//
// El problema que corrige: `/api/status` publica cuántas filas entregó cada fuente (`fetched`) y
// cuántas pasaron el filtro de rol (`filtered_by_reason`), pero NO qué pasó con el resto. Medido el
// 2026-12-05: 36.053 filas crudas frente a 8.476 en el catálogo — 27.577 (76 %) sin motivo escrito.
// Sin ese reparto, «la fuente no rinde» se confunde con «el catálogo no la dejó entrar».
//
// Lo que fija esta prueba:
//   · cada fila entregada a la ingesta toma EXACTAMENTE un camino, y el camino se cuenta;
//   · `duplicado` es la conocida con vigencia fresca (coste 0) y `caducado` la conocida cuya vigencia
//     venció o no se conoce (hay que refrescarla): no son el mismo caso ni el mismo coste;
//   · `rechazado` es la fila sin título o sin enlace (no hay oferta verificable) — el descarte que
//     hoy ocurre en silencio;
//   · `nuevo` es el alta en el catálogo, y `pendiente` es el RESTO: si alguien añade un `continue`
//     que no cuenta, deja de ser 0 y se ve. Un cero tiene que ser medido, no supuesto.
// Sin red ni Cloudflare: la base es un stub que cuenta las sentencias.
// Uso: node --experimental-strip-types tests/engine/ingeststep.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-ingest-step-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const worker = await import(pathToFileURL(stage).href);
const t = worker.__testShape;

const CAPTURED = '2026-12-05T06:00:00Z';
const LIVE = Date.parse(CAPTURED) + 8 * 86400000;  // 8 días: por delante del margen de refresco (2 d)
const EXPIRED = Date.parse(CAPTURED) - 86400000;   // ayer: la fila del catálogo ya venció

const payload = (extra = {}) => ({ title: 'Closer de ventas', company: 'Acme', url: 'https://empleo.example.com/oferta', ...extra });

// 1) Los seis contadores y el paso de una fila, caso por caso.
{
  assert.deepEqual(t.ingestTally(), { ingerido: 0, duplicado: 0, caducado: 0, rechazado: 0, nuevo: 0, pendiente: 0, rechazado_por: {} },
    'el desglose arranca en ceros MEDIDOS (es el acumulador de la pasada, no un hueco)');

  assert.equal(t.ingestStep(payload({ url: null }), 'ext-1', 'hash', new Map(), CAPTURED), 'rechazado',
    'sin enlace no hay oferta verificable');
  assert.equal(t.ingestStep(payload({ title: '' }), 'ext-1', 'hash', new Map(), CAPTURED), 'rechazado',
    'sin título tampoco');

  assert.equal(t.ingestStep(payload(), 'ext-1', 'hash', new Map(), CAPTURED), 'nuevo',
    'desconocida: alta en el catálogo');

  assert.equal(t.ingestStep(payload(), 'ext-1', 'hash', new Map([['ext-1|hash', LIVE]]), CAPTURED), 'duplicado',
    'conocida y con vigencia fresca: camino barato, 0 escrituras');

  assert.equal(t.ingestStep(payload(), 'ext-1', 'hash', new Map([['ext-1|hash', EXPIRED]]), CAPTURED), 'caducado',
    'conocida pero vencida: hay que refrescar la vigencia');

  assert.equal(t.ingestStep(payload(), 'ext-1', 'hash', new Map([['ext-1|hash', NaN]]), CAPTURED), 'caducado',
    'conocida sin vigencia legible: se refresca, no se da por fresca');
}

// 1b) El rechazo lleva MOTIVO: «sin título» y «sin enlace» son causas distintas (una se arregla en el
//     extractor, la otra en el conector) y un rechazo sin motivo no se puede quedar en el aire.
{
  assert.equal(t.rejectReason({}), 'sin_titulo');
  assert.equal(t.rejectReason({ title: 'Closer' }), 'sin_enlace');
  assert.equal(t.rejectReason(payload()), null, 'con título y enlace no hay rechazo');

  const tally = t.ingestTally();
  t.countIngest(tally, 'rechazado', 'sin_enlace');
  t.countIngest(tally, 'rechazado', 'sin_enlace');
  t.countIngest(tally, 'rechazado', 'sin_titulo');
  t.countIngest(tally, 'nuevo');
  assert.deepEqual(tally.rechazado_por, { sin_enlace: 2, sin_titulo: 1 }, 'cada rechazo, con su causa');
  const closed = t.closeIngest(tally);
  assert.equal(closed.rechazado, 3);
  assert.equal(Object.values(closed.rechazado_por).reduce((n, v) => n + v, 0), closed.rechazado,
    'los motivos suman los rechazos: ninguno se queda sin causa');

  // Un rechazo contado sin motivo se declara aparte en vez de desaparecer.
  const huerfano = t.ingestTally();
  t.countIngest(huerfano, 'rechazado');
  assert.deepEqual(huerfano.rechazado_por, { sin_motivo: 1 }, 'sin causa declarada sigue siendo visible');
}

// 2) La identidad: crudo = duplicado + caducado + rechazado + nuevo + pendiente.
{
  const tally = t.ingestTally();
  for (const step of ['nuevo', 'nuevo', 'duplicado', 'caducado', 'rechazado']) t.countIngest(tally, step);
  const closed = t.closeIngest(tally);
  assert.equal(closed.ingerido, 5, 'cinco filas entregadas');
  assert.equal(closed.nuevo, 2);
  assert.equal(closed.duplicado, 1);
  assert.equal(closed.caducado, 1);
  assert.equal(closed.rechazado, 1);
  assert.equal(closed.pendiente, 0, 'ninguna fila se queda sin camino: el resto es 0 medido');
  assert.equal(closed.ingerido, closed.duplicado + closed.caducado + closed.rechazado + closed.nuevo + closed.pendiente,
    'la suma cuadra con lo entregado');

  // Una fila que alguien contó como ingerida y no clasificó deja de ser invisible: aparece en `pendiente`.
  const conHueco = t.ingestTally();
  t.countIngest(conHueco, 'nuevo');
  conHueco.ingerido += 1;
  assert.equal(t.closeIngest(conHueco).pendiente, 1,
    'un `continue` que no cuenta se declara en `pendiente` en vez de desaparecer');

  // Cerrar dos veces no infla el resto: es una resta, no un acumulador.
  assert.equal(t.closeIngest(closed).pendiente, 0);
}

// 3) `ingestBatch` llena el desglose: alta, repetida con la misma hash, fila editada y fila sin enlace.
{
  const db = {
    prepare(sql) {
      const stmt = { sql, args: [], bind(...args) { stmt.args = args; return stmt; }, async all() { return { results: [] }; }, async first() { return null; }, async run() { return { meta: { changes: 1 } }; } };
      return stmt;
    },
    async batch(stmts) { return stmts.map(() => ({ meta: { changes: 1 } })); },
  };
  const source = { code: 'freehire-closer' };
  const known = new Map();
  const tally = t.ingestTally();

  const writesNew = await t.ingestBatch(db, source, [{ external_id: 'ext-1', payload: payload() }], known, tally);
  assert.ok(writesNew > 0, 'el alta escribe');
  assert.equal(tally.ingerido, 1);
  assert.equal(tally.nuevo, 1, 'una fila desconocida es un alta');

  // El duplicado y el caducado dependen de la vigencia que trae `known`; el paso se prueba arriba
  // caso por caso, así que aquí basta con el alta y el rechazo (los dos caminos que tocaban la base).

  // Sin enlace: no escribe, pero SÍ se cuenta.
  const writesRejected = await t.ingestBatch(db, source, [{ external_id: 'ext-2', payload: payload({ url: null }) }], known, tally);
  assert.equal(writesRejected, 0, 'una fila sin enlace no escribe nada');
  assert.equal(tally.rechazado, 1, 'y no se pierde: queda contada');
  assert.deepEqual(tally.rechazado_por, { sin_enlace: 1 }, 'y con su motivo: la fila venía sin enlace');

  const closed = t.closeIngest(tally);
  assert.equal(closed.pendiente, 0, 'ninguna fila se queda sin camino');
}

// 4) Lote de ingesta con D1 sobrecargada: se reintenta solo la firma de sobrecarga y el lote se guarda.
{
  const OVERLOAD = 'D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.';
  const makeDb = (failures, error = new Error(OVERLOAD)) => {
    const db = { batches: 0 };
    db.prepare = sql => { const stmt = { sql, bind() { return stmt; } }; return stmt; };
    db.batch = async batch => {
      db.batches += 1;
      if (db.batches <= failures) throw error;
      return batch.map(() => ({ meta: { changes: 1 } }));
    };
    return db;
  };
  const db = makeDb(1);
  const writes = await t.ingestBatch(db, { code: 'freehire-closer' }, [{ external_id: 'ext-retry', payload: payload() }], new Map());
  assert.ok(writes > 0, 'el lote se guarda tras el reintento');
  assert.equal(db.batches, 2, 'la sobrecarga pasajera se reintenta una vez');
  const sano = makeDb(0);
  await t.ingestBatch(sano, { code: 'freehire-closer' }, [{ external_id: 'ext-retry-2', payload: payload() }], new Map());
  assert.equal(sano.batches, 1, 'sin sobrecarga no se repite el lote');
  const sqlError = makeDb(5, new Error('SQLITE_ERROR: no such table: raw_items'));
  await assert.rejects(() => t.ingestBatch(sqlError, { code: 'freehire-closer' }, [{ external_id: 'ext-retry-3', payload: payload() }], new Map()), /no such table/);
  assert.equal(sqlError.batches, 1, 'un error de SQL no se reintenta');
}

console.log('PASS  motor: el paso crudo → catálogo se cuenta por fila (duplicado, caducado, rechazado, nuevo, pendiente), la suma cuadra y un lote con D1 sobrecargada se reintenta');
