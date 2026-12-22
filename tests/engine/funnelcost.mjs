// Coste en D1 de las dos consultas caras de `/api/funnel` (2026-12-22):
//   · el pool de 800 ordena por `c.first_seen_at DESC, c.job_id`, la clave de `catalog_recent`, y
//     deja de escanear todo el catálogo con un B-tree temporal (los 800 payloads siguen viajando
//     enteros: los gates leen el cuerpo y compactarlos ahorraba solo un 1,7 % de bytes);
//   · el GROUP BY por fuente lee `catalog_entries.source` con `catalog_source_expiry`, sin joins en
//     la rama normal (las filas sin fuente caen a una rama de rescate con el mismo índice);
//   · la columna se escribe en las dos ramas de `ingestBatch` y se rellena UNA vez con el marcador
//     `schema_version=2`.
// Sin red ni Cloudflare. Uso: node --experimental-strip-types tests/engine/funnelcost.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-funnelcost-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const workerModule = await import(pathToFileURL(stage).href);
const worker = workerModule.default;
const { ensureSchema, ingestBatch, CATALOG_SHAPE } = workerModule.__testShape;
const { studentSurface } = workerModule.__test;

// D1 mínimo que guarda cada consulta y devuelve lo que le pida la prueba.
function fakeDb({ results = () => [], first = () => null } = {}) {
  const log = [];
  const prepare = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { log.push({ kind: 'all', sql, args: stmt.args }); return { results: results(sql) }; },
      async first() { log.push({ kind: 'first', sql, args: stmt.args }); return first(sql); },
      async run() { log.push({ kind: 'run', sql, args: stmt.args }); return { meta: { rows_written: 1 } }; },
    };
    return stmt;
  };
  return {
    log, prepare,
    async batch(stmts) {
      for (const s of stmts) log.push({ kind: 'batch-stmt', sql: s.sql, args: s.args });
      return stmts.map(() => ({ meta: { rows_written: 1 } }));
    },
  };
}

// 1) El pool ordena por la clave de `catalog_recent` (misma frescura que j.id: c.job_id = j.id) y
//    conserva el payload completo para los gates.
{
  const db = fakeDb({ results: () => [] });
  await studentSurface({ DB: db }, {
    role: null, market: 'any', days: 10, includeBilingual: false,
    starredOnly: false, includeExtraRoles: true, editorialOnly: false,
  });
  const pool = db.log.find(entry => entry.kind === 'all' && /FROM catalog_entries c/.test(entry.sql));
  assert.ok(pool, 'el embudo lee el pool del catálogo');
  assert.match(pool.sql, /SELECT c\.job_id AS job_id, j\.starred AS starred, p\.payload AS payload, p\.source AS source, c\.expires_at/);
  assert.match(pool.sql, /FROM catalog_entries c/);
  assert.match(pool.sql, /ORDER BY c\.first_seen_at DESC, c\.job_id LIMIT 800/,
    'el orden lo resuelve catalog_recent (misma frescura; j.id es c.job_id)');
  assert.doesNotMatch(pool.sql, /ORDER BY c\.first_seen_at DESC, j\.id/);
  assert.doesNotMatch(pool.sql, /json_extract/, 'no se añade parseo extra en D1');

  // La consulta editorial (superficie publicada) usa el mismo orden por catálogo.
  const db2 = fakeDb({ results: () => [] });
  await studentSurface({ DB: db2 }, {
    role: null, market: 'any', days: 10, includeBilingual: false,
    starredOnly: false, includeExtraRoles: true, editorialOnly: true,
  });
  const editorial = db2.log.find(entry => entry.kind === 'all' && /FROM opportunities o/.test(entry.sql));
  assert.ok(editorial);
  assert.match(editorial.sql, /SELECT c\.job_id AS job_id, j\.starred AS starred, p\.payload AS payload/);
  assert.match(editorial.sql, /ORDER BY c\.first_seen_at DESC, c\.job_id LIMIT \?/);
  assert.doesNotMatch(editorial.sql, /ORDER BY c\.first_seen_at DESC, j\.id/);
}

// 2) El recuento por fuente lee `catalog_entries.source` sin joins en la rama normal; el resultado
//    de `/api/funnel` sigue siendo el mismo por fuente.
{
  globalThis.caches = undefined;
  const db = fakeDb({
    results: sql => /GROUP BY code/.test(sql) && /FROM catalog_entries/.test(sql)
      ? [{ code: 'jobtoday', n: 7 }, { code: 'freehire-closer', n: 3 }]
      : [],
  });
  const response = await worker.fetch(
    new Request('https://engine.test/api/funnel?cb=cost'),
    { DB: db, FUNNEL_RETRY_WAIT_MS: '1' },
    {},
  );
  assert.equal(response.status, 200);
  const body = await response.json();
  assert.equal(body.sources.find(s => s.code === 'jobtoday')?.catalogo, 7);
  assert.equal(body.sources.find(s => s.code === 'freehire-closer')?.catalogo, 3);
  const group = db.log.find(entry => entry.kind === 'all' && /GROUP BY code/.test(entry.sql));
  assert.ok(group, 'el embudo pide el recuento por fuente');
  assert.match(group.sql, /SELECT source AS code FROM catalog_entries\s+WHERE org_id=\? AND expires_at > \? AND source IS NOT NULL/);
  assert.match(group.sql, /FROM catalog_entries c\s+JOIN jobs j/,
    'la rama de rescate une jobs solo para las filas sin fuente');
  assert.match(group.sql, /c\.source IS NULL/);
  assert.equal(group.args.length, 4, 'dos pares (org_id, ahora) para la rama normal y la de rescate');
  assert.doesNotMatch(group.sql, /GROUP BY p\.source/, 'la consulta cara anterior ya no existe');
  const mainBranch = group.sql.split('UNION ALL')[0];
  assert.doesNotMatch(mainBranch, /JOIN jobs|JOIN job_postings/, 'la rama normal no une jobs ni job_postings');
}

// 3) Esquema: `source` se añade antes de sus índices y el relleno corre UNA vez con marcador.
{
  const schemaLog = [];
  const schemaDb = (marked, pending) => {
    const log = schemaLog;
    return {
      log,
      prepare(sql) {
        const stmt = {
          sql, args: [],
          bind(...args) { stmt.args = args; return stmt; },
          async all() { log.push({ kind: 'all', sql }); return { results: [] }; },
          async first() {
            log.push({ kind: 'first', sql });
            if (/FROM schema_version WHERE version=2/.test(sql)) return marked ? { done: 1 } : null;
            if (/source IS NULL LIMIT 1/.test(sql)) return pending ? { pending: 1 } : null;
            return null;
          },
          async run() { log.push({ kind: 'run', sql, args: stmt.args }); return { meta: { rows_written: 1 } }; },
        };
        return stmt;
      },
      async batch(stmts) {
        for (const s of stmts) log.push({ kind: 'batch-stmt', sql: s.sql });
        return stmts.map(() => ({ meta: { rows_written: 0 } }));
      },
    };
  };
  assert.ok(CATALOG_SHAPE.find(s => s.table === 'catalog_entries').names.includes('source'));

  const legacy = schemaDb(false, true);
  await ensureSchema(legacy);
  const alter = schemaLog.findIndex(e => /^ALTER TABLE catalog_entries ADD COLUMN source TEXT$/.test(e.sql));
  const sourceIndex = schemaLog.findIndex(e => /CREATE INDEX IF NOT EXISTS catalog_source_expiry/.test(e.sql || ''));
  const recentIndex = schemaLog.findIndex(e => /CREATE INDEX IF NOT EXISTS catalog_recent/.test(e.sql || ''));
  assert.ok(alter >= 0, 'la base existente recibe la columna source');
  assert.ok(recentIndex > alter && sourceIndex > alter, 'los índices se crean después del ALTER');
  const indexSql = schemaLog.map(e => e.sql || '').join('\n');
  assert.match(indexSql, /CREATE INDEX IF NOT EXISTS catalog_recent ON catalog_entries\(org_id, first_seen_at DESC, job_id, expires_at\)/);
  assert.match(indexSql, /CREATE INDEX IF NOT EXISTS catalog_source_expiry ON catalog_entries\(org_id, expires_at, source\)/);
  assert.equal((indexSql.match(/CREATE INDEX IF NOT EXISTS catalog_/g) || []).length, 2,
    'dos índices de lectura, no más');
  const update = schemaLog.find(e => /^UPDATE catalog_entries SET source =/.test(e.sql || ''));
  assert.ok(update, 'hay relleno único de las filas sin fuente');
  assert.match(update.sql, /SELECT p\.source FROM jobs j JOIN job_postings p/);
  assert.match(update.sql, /WHERE org_id=\? AND source IS NULL/);
  assert.equal(schemaLog.filter(e => /INSERT OR IGNORE INTO schema_version VALUES \(2\)/.test(e.sql || '')).length, 1);

  // Con el marcador puesto no se vuelve a rellenar aunque la consulta de pendientes diga que sí.
  schemaLog.length = 0;
  await ensureSchema(schemaDb(true, true));
  assert.equal(schemaLog.some(e => /^UPDATE catalog_entries SET source =/.test(e.sql || '')), false,
    'el marcador schema_version=2 evita repetir la pasada');
  // Sin filas pendientes no se ejecuta el UPDATE, pero sí se deja el marcador.
  schemaLog.length = 0;
  await ensureSchema(schemaDb(false, false));
  assert.equal(schemaLog.some(e => /^UPDATE catalog_entries SET source =/.test(e.sql || '')), false,
    'sin filas sin fuente no se escribe nada');
  assert.equal(schemaLog.filter(e => /INSERT OR IGNORE INTO schema_version VALUES \(2\)/.test(e.sql || '')).length, 1);
}

// 4) Las dos ramas de `ingestBatch` (nuevo y caducado) escriben `source` y la refrescan.
{
  const source = { code: 'freehire-closer' };
  const candidate = {
    external_id: 'ext-cost-1',
    payload: {
      title: 'Closer de ventas high-ticket', company: 'ACME', location: 'Madrid',
      url: 'https://example.com/oferta-cost-1', posted_at: '2026-12-20',
      raw: { description: 'Buscamos closer para cerrar ventas high ticket por videollamada.' },
    },
  };
  const fresh = fakeDb();
  await ingestBatch(fresh, source, [candidate], new Map());
  const catalog = fresh.log.find(e => /INSERT INTO catalog_entries/.test(e.sql));
  assert.ok(catalog, 'el alta escribe en catalog_entries');
  assert.match(catalog.sql, /\(org_id,job_id,first_seen_at,expires_at,source\)/);
  assert.match(catalog.sql, /source=excluded\.source/);
  assert.equal(catalog.args[4], source.code, 'la fuente viaja en la entrada del catálogo');
  const raw = fresh.log.find(e => /INSERT OR IGNORE INTO raw_items/.test(e.sql));
  const contentHash = raw.args[5];

  const expired = fakeDb();
  await ingestBatch(expired, source, [candidate], new Map([[`ext-cost-1|${contentHash}`, Date.now() - 3600000]]));
  assert.equal(expired.log.length, 1, 'caducado: solo se refresca la fila del catálogo');
  assert.match(expired.log[0].sql, /INSERT INTO catalog_entries \(org_id,job_id,first_seen_at,expires_at,source\)/);
  assert.match(expired.log[0].sql, /DO UPDATE SET expires_at=excluded\.expires_at, source=excluded\.source/);
  assert.equal(expired.log[0].args[4], source.code);
}

console.log('funnelcost: OK');
