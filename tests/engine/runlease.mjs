// Lease y latido del run: un run colgado se recupera como `truncated` con la fase alcanzada, y el
// embudo NO pinta ceros de un run que todavía está en curso.
//
// El caso real (2026-12-05): `run-011af7c4-…` llevaba 40 minutos en `running` con las 40 fuentes a
// `accepted: 0`. El run se inserta con todas las fuentes en `queued` y `accepted: 0`, y esa fila no
// se vuelve a escribir hasta el final; `/api/funnel` publicaba ese 0 como `revisadas`, así que el
// panel decía «0 revisadas» de 40 fuentes cuando en realidad no se sabía. El guardián de «recogida
// en curso» solo miraba `created_at < 15 min`, así que pasado ese rato un run colgado dejaba de
// bloquear y se quedaba `running` para siempre: nadie lo cerraba ni decía dónde se quedó.
//
// Lo que fija esta prueba:
//   · un run `running` con latido viejo se presenta como `truncated` y conserva su FASE;
//   · un run con latido fresco sigue `running` (no se le roba el lease a quien trabaja);
//   · un run terminado no se toca, y una fila sin latido cae a `created_at` (compatibilidad);
//   · al recuperarlo, las fuentes que no terminaron quedan `truncated` con la causa, y lo completado
//     se conserva tal cual;
//   · `/api/status` publica `status: truncated`, `phase`, `lease_expired: true`;
//   · el embudo devuelve `revisadas: null` (—) para lo que no llegó a medirse, nunca 0.
// Sin red ni Cloudflare: D1 es un stub.
// Uso: node --experimental-strip-types tests/engine/runlease.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-runlease-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const mod = await import(pathToFileURL(stage).href);
const worker = mod.default;
const t = mod.__test;

const MIN = 60_000;
const iso = ms => new Date(ms).toISOString();
const NOW = Date.parse('2026-12-05T14:45:00Z');

const states = [
  { code: 'jobtoday', name: 'JobToday', status: 'completed', fetched: 12, accepted: 12 },
  { code: 'getonbrd', name: 'GetOnBoard', status: 'running', fetched: 0, accepted: 0 },
  { code: 'jooble', name: 'Jooble', status: 'queued', fetched: 0, accepted: 0 },
];

// 1) Lease: un run colgado se presenta como truncated y dice en qué fase se quedó.
{
  const stale = { id: 'run-viejo', status: 'running', created_at: iso(NOW - 41 * MIN), heartbeat_at: iso(NOW - 41 * MIN), phase: 'fuente:getonbrd', sources: JSON.stringify(states) };
  const lease = t.runLeaseState(stale, NOW);
  assert.equal(lease.status, 'truncated', 'sin latido durante más que el lease, el run está truncado');
  assert.equal(lease.expired, true);
  assert.equal(lease.phase, 'fuente:getonbrd', 'se conserva la fase alcanzada');
  assert.equal(lease.heartbeat_at, iso(NOW - 41 * MIN), 'se publica el último latido, no se inventa');
}

// 2) Latido fresco: el run sigue en curso y no se le roba el lease.
{
  const fresh = { id: 'run-nuevo', status: 'running', created_at: iso(NOW - 41 * MIN), heartbeat_at: iso(NOW - 2 * MIN), phase: 'fuente:jooble' };
  const lease = t.runLeaseState(fresh, NOW);
  assert.equal(lease.status, 'running');
  assert.equal(lease.expired, false);
  assert.equal(lease.phase, 'fuente:jooble');
}

// 3) Terminado manda sobre el latido; y una fila antigua sin latido cae a `created_at`.
{
  assert.equal(t.runLeaseState({ status: 'completed', created_at: iso(NOW - 90 * MIN), heartbeat_at: iso(NOW - 90 * MIN) }, NOW).status, 'completed');
  const legacy = { status: 'running', created_at: iso(NOW - 41 * MIN), phase: 'plan' };
  const lease = t.runLeaseState(legacy, NOW);
  assert.equal(lease.status, 'truncated', 'sin columna de latido se usa created_at: un run colgado no se queda running');
  assert.equal(lease.heartbeat_at, iso(NOW - 41 * MIN));
  assert.equal(t.runLeaseState(null, NOW), null);
}

// 4) Al recuperarlo: lo que no terminó queda truncated con la causa; lo completado no se toca.
{
  const marked = t.markStaleSources(states, 'fuente:getonbrd');
  assert.equal(marked[0].status, 'completed', 'lo medido se conserva');
  assert.equal(marked[0].accepted, 12);
  assert.equal(marked[1].status, 'truncated');
  assert.equal(marked[2].status, 'truncated');
  assert.match(marked[1].warning, /getonbrd/, 'la causa dice la fase alcanzada');
  assert.match(marked[2].warning, /interrumpido/i);
  assert.equal(marked[1].accepted, 0, 'el 0 queda como 0 sin medir; el estado truncated dice que no cuenta');
}

// 5) El embudo: de un run colgado no se publica ningún 0 como si fuera una medición.
{
  const lease = t.runLeaseState({ status: 'running', created_at: iso(NOW - 41 * MIN), heartbeat_at: iso(NOW - 41 * MIN), phase: 'fuente:getonbrd' }, NOW);
  const running = t.funnelSourceRow({ code: 'getonbrd', revisadas: 0 }, { code: 'getonbrd', status: 'running', accepted: 0 }, lease);
  assert.equal(running.revisadas, null, 'un run en curso no pinta 0: publica «—»');
  assert.equal(running.run_status, 'truncated', 'y dice que el run está truncado');
  assert.match(running.fuente, /getonbrd/, 'con la fase alcanzada');
  const queued = t.funnelSourceRow({ code: 'jooble', revisadas: 0 }, { code: 'jooble', status: 'queued', accepted: 0 }, lease);
  assert.equal(queued.revisadas, null);
  // Un run terminado sí publica lo medido, ceros incluidos: eso es una medición, no un hueco.
  const done = t.runLeaseState({ status: 'completed', created_at: iso(NOW - 41 * MIN), heartbeat_at: iso(NOW - 41 * MIN) }, NOW);
  assert.equal(t.funnelSourceRow({ code: 'jooble', revisadas: 0 }, { code: 'jooble', status: 'completed', accepted: 0 }, done).revisadas, 0);
  assert.equal(t.funnelSourceRow({ code: 'jooble', revisadas: 3 }, null, done).revisadas, null, 'sin estado en el run sigue siendo «—»');
}

// 6) `/api/status`: el run colgado se publica truncado, con fase y con el lease vencido declarado.
{
  const run = { id: 'run-viejo', day: '2026-12-05', status: 'running', created_at: iso(NOW - 41 * MIN), heartbeat_at: iso(NOW - 41 * MIN), phase: 'fuente:getonbrd', sources: JSON.stringify(states) };
  const db = fakeDb({ run });
  const response = await worker.fetch(new Request('https://engine.test/api/status'), { DB: db }, {});
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.latest_run.status, 'truncated', 'un run colgado no se sirve como «running» para siempre');
  assert.equal(body.latest_run.lease_expired, true);
  assert.equal(body.latest_run.phase, 'fuente:getonbrd');
  assert.equal(body.latest_run.sources.find(s => s.code === 'jobtoday').accepted, 12, 'lo medido se sigue viendo');
}

// 7) La recuperación escribe el run como truncated, con su fase, y solo si sigue `running` (claim atómico).
{
  const db = fakeDb({ run: { id: 'run-viejo', day: '2026-12-05', status: 'running', created_at: iso(NOW - 41 * MIN), heartbeat_at: iso(NOW - 41 * MIN), phase: 'fuente:getonbrd', sources: JSON.stringify(states) } , stale: true });
  const recovered = await t.sweepStaleRuns(db, { nowMs: NOW });
  assert.equal(recovered.length, 1);
  assert.equal(recovered[0].phase, 'fuente:getonbrd');
  const update = db.log.find(entry => entry.kind === 'batch' && /UPDATE collection_runs SET status=/.test(entry.sql));
  assert.ok(update, 'se escribe la recuperación');
  assert.equal(update.args[0], 'truncated');
  assert.match(update.args[1], /"truncated"/, 'las fuentes sin terminar quedan declaradas');
  assert.equal(update.args[3], 'run-viejo');
  // El estado vivo va en el WHERE, no como QUINTO valor: D1 rechaza el statement si los parámetros no
  // cuadran, y durante semanas ese rechazo dejó el sweep sin cerrar ni una fila (0 `truncated` en 383
  // runs, medido el 2026-12-07). El stub comprueba la aridad como D1; la prueba, también.
  assert.equal(update.args.length, 4, 'cuatro huecos, cuatro valores');
  assert.match(update.sql, /AND status='running'/);
  // Sin runs colgados no se escribe nada.
  const clean = fakeDb({ run: null });
  assert.deepEqual(await t.sweepStaleRuns(clean, { nowMs: NOW }), []);
  assert.equal(clean.log.filter(entry => /UPDATE collection_runs SET status=/.test(entry.sql)).length, 0);
}

// 8) El sweep drena la cola en una sola pasada: 12 colgados entran y los 12 se cierran.
{
  const many = Array.from({ length: 12 }, (_, i) => ({
    id: `run-cola-${i}`, day: '2026-12-05', status: 'running',
    created_at: iso(NOW - (60 + i) * MIN), heartbeat_at: iso(NOW - (60 + i) * MIN),
    phase: 'fuente:openradar', sources: JSON.stringify(states),
  }));
  const db = fakeDb({ runs: many, stale: true });
  const recovered = await t.sweepStaleRuns(db, { nowMs: NOW });
  assert.equal(recovered.length, 12, 'una pasada cierra toda la cola que cabe en su tope');
  assert.equal(db.stats.batches, 1, 'doce cierres caben en un solo lote');
  const updates = db.log.filter(entry => entry.kind === 'batch' && /UPDATE collection_runs SET status=/.test(entry.sql));
  assert.equal(updates.length, 12);
  assert.ok(updates.every(entry => entry.args.length === 4), 'cada cierre con sus cuatro valores');
}

// 9) LA COLA REAL: 231 colgados se vacían en UNA pasada y en 5 lotes, no en 231 viajes ni en 47
//    pasadas como con el defecto de 5. Es lo que el 2026-12-07 dejó 231 filas en `running`: el sweep
//    cerraba cero (aridad) y, arreglado eso, a 5 por pasada la cola tardaba días.
{
  const many = Array.from({ length: 231 }, (_, i) => ({
    id: `run-cola-${i}`, day: '2026-12-05', status: 'running',
    created_at: iso(NOW - (60 + i) * MIN), heartbeat_at: iso(NOW - (60 + i) * MIN),
    phase: 'fuente:virtualvocations', sources: JSON.stringify(states),
  }));
  const db = fakeDb({ runs: many, stale: true });
  const recovered = await t.sweepStaleRuns(db, { nowMs: NOW });
  assert.equal(recovered.length, 231, 'una pasada cierra TODA la cola, no un goteo');
  assert.equal(db.stats.batches, 5, 'en 5 lotes de 50: 231 viajes no caben en el presupuesto de la pasada');
  const updates = db.log.filter(entry => entry.kind === 'batch' && /^UPDATE collection_runs SET status=/.test(entry.sql.trim()));
  assert.equal(updates.length, 231, 'una escritura por run');
  assert.equal(new Set(updates.map(entry => entry.args[3])).size, 231, 'cada fila con su id, ninguna repetida');
  assert.ok(updates.every(entry => entry.args.length === 4));
  assert.ok(updates.every(entry => /virtualvocations/.test(entry.args[1])), 'la causa lleva la fase real');
  // El tope sigue disponible para acotar a mano (una reparación que no debe barrer todo).
  assert.equal(await t.sweepStaleRuns(fakeDb({ runs: many, stale: true }), { nowMs: NOW, limit: 10 }).then(r => r.length), 10, 'el tope se puede acotar');
}

// D1 real exige que el número de valores atados cuadre con los `?` del SQL; el stub lo imita para
// que un desajuste no pase inadvertido (fue justo lo que dejó el sweep sin cerrar ni una fila).
function assertArity(sql, args) {
  const holes = (sql.match(/\?/g) || []).length;
  if (holes !== args.length) {
    throw new Error(`D1_ERROR: Wrong number of parameter bindings for SQL query given. Expected ${holes} but received ${args.length}`);
  }
}

// D1 mínimo del estado (mismas consultas que tests/engine/status.mjs), más la fila de run sembrada.
function fakeDb({ total = 0, catalog = 0, routes = [], run = null, runs = [], stale = false } = {}) {
  const log = [];
  const stats = { batches: 0, updates: 0 };
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        assertArity(sql, stmt.args);
        log.push({ kind: 'all', sql, args: stmt.args, stmt });
        if (/FROM collection_runs/.test(sql)) {
          const rows = stale && run ? [run] : runs;
          // El stub respeta el LIMIT del SQL: si no, no se puede probar el tope por pasada.
          const limit = Number((sql.match(/LIMIT (\d+)/) ?? [])[1]);
          return { results: Number.isFinite(limit) ? rows.slice(0, limit) : rows };
        }
        return { results: [] };
      },
      async first() {
        assertArity(sql, stmt.args);
        log.push({ kind: 'first', sql, args: stmt.args, stmt });
        return /FROM collection_runs/.test(sql) ? run : null;
      },
      async run() {
        assertArity(sql, stmt.args);
        log.push({ kind: 'run', sql, args: stmt.args });
        return { meta: { changes: 1 } };
      },
    };
    return stmt;
  };
  return {
    log,
    stats,
    prepare: statement,
    async batch(stmts) {
      stats.batches += 1;
      return stmts.map(stmt => {
        assertArity(stmt.sql, stmt.args ?? []);
        log.push({ kind: 'batch', sql: stmt.sql, args: stmt.args });
        if (/^UPDATE collection_runs SET status=/.test(stmt.sql.trim())) { stats.updates += 1; return { meta: { changes: 1 } }; }
        if (/count\(\*\) AS n FROM raw_items WHERE org_id=\?$/.test(stmt.sql.trim())) return { results: [{ n: total }] };
        if (/count\(\*\) AS n FROM catalog_entries/.test(stmt.sql)) return { results: [{ n: catalog }] };
        if (/GROUP BY route/.test(stmt.sql)) return { results: routes };
        if (/SUM\(writes\)/.test(stmt.sql)) return { results: [{ writes: 0 }] };
        if (/SELECT writes FROM write_ledger/.test(stmt.sql)) return { results: [{ writes: 0 }] };
        return { results: [], meta: { changes: 0 } };
      });
    },
  };
}

console.log('PASS  lease y latido: un run colgado se recupera como truncated con su fase, y el embudo no pinta ceros de un run en curso');
