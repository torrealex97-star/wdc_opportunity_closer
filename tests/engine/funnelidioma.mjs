// Contador de idioma en el panel de fuentes: por fuente y por RUN.
//
// Para qué: la regla «título ES + cuerpo EN» se despliega en el motor y no hay forma de ver si rescata
// algo sin leer `collection_runs` a mano. El panel de fuentes enseña, por fuente, cuántas filas rescató
// la última pasada y la serie de las cinco últimas, con «—» y su causa cuando el motor no lo publica
// (build anterior) o las pasadas no midieron. Un run que no midió no es un cero.
// Sin red ni Cloudflare: D1 es un stub que responde a las consultas de `/api/funnel`.
// Uso: node --experimental-strip-types tests/engine/funnelidioma.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-funnelidioma-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const worker = (await import(pathToFileURL(stage).href)).default;

const run = (id, created, sources) => ({ id, day: '2026-12-05', status: 'completed', created_at: created, heartbeat_at: created, phase: 'done', sources: JSON.stringify(sources) });

// Una fuente con contador en las dos últimas pasadas, otra que no lo tiene, y una tercera sin medir.
const recent = [
  run('run-3', '2026-12-05T08:00:00.000Z', [
    { code: 'jobtoday', status: 'completed', accepted: 5, idioma: { titulo_es_cuerpo_en: 2 } },
    { code: 'getonbrd', status: 'completed', accepted: 0 },
  ]),
  run('run-2', '2026-12-05T02:00:00.000Z', [
    { code: 'jobtoday', status: 'completed', accepted: 3, idioma: { titulo_es_cuerpo_en: 0 } },
    { code: 'getonbrd', status: 'failed' },
  ]),
  run('run-1', '2026-12-04T20:00:00.000Z', [{ code: 'jobtoday', status: 'completed', accepted: 1 }]),
];

function fakeDb() {
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        if (/FROM collection_runs/.test(sql)) return { results: recent };
        if (/FROM catalog_entries/.test(sql)) return { results: [] };
        return { results: [] };
      },
      async first() {
        if (/FROM collection_runs/.test(sql)) return recent[0];
        if (/count\(\*\)/.test(sql)) return { n: 0 };
        return null;
      },
      async run() { return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  return { prepare: statement, async batch(stmts) { return stmts.map(s => ({ results: /count\(\*\)/.test(s?.sql ?? '') ? [{ n: 0 }] : [], meta: { changes: 0 } })); } };
}

const response = await worker.fetch(new Request('https://engine.test/api/funnel'), { DB: fakeDb() }, {});
const body = await response.json();
assert.equal(response.status, 200);
const byCode = new Map(body.sources.map(s => [s.code, s]));

// 1) Por fuente: el contador de la última pasada.
{
  assert.deepEqual(byCode.get('jobtoday').idioma, 2, 'la última pasada rescató 2');
  assert.equal(byCode.get('getonbrd').idioma, null, 'una fuente que no lo midió publica null, no 0');
}

// 2) Por RUN: la serie de las cinco últimas, de la más reciente a la más vieja; un run que no midió es null.
{
  const series = byCode.get('jobtoday').idioma_runs;
  assert.deepEqual(series.map(r => r.titulo_es_cuerpo_en), [2, 0, null], 'última, anterior y la que no midió');
  assert.equal(series[0].id, 'run-3');
  assert.equal(series[2].status, 'completed', 'el run sin contador sigue estando: dice que no midió');
  // Solo las pasadas en las que la fuente participó (en run-1 no estaba), y todas sin medir.
  assert.deepEqual(byCode.get('getonbrd').idioma_runs.map(r => r.titulo_es_cuerpo_en), [null, null]);
}

// 3) El estado también lleva el contador por run (no solo la última pasada).
{
  const status = await (await worker.fetch(new Request('https://engine.test/api/status'), { DB: fakeDb() }, {})).json();
  const first = status.runs[0];
  assert.equal(first.idioma.jobtoday, 2, 'runs[] lleva el contador de cada pasada por fuente');
  assert.equal(first.idioma.getonbrd, undefined, 'y no inventa 0 para quien no midió');
}

console.log('PASS  idioma: el panel recibe el contador por fuente y por run, con «—» para lo no medido');
