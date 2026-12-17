// Los números del panel de clasificación: tres cifras que cambian una decisión (pendiente de
// clasificar, servible a la alumna, descartado), no los cinco estados históricos ni una SQL
// parecida a la superficie.
// Uso: node --experimental-strip-types tests/engine/panelcounts.mjs
// No necesita red ni Cloudflare: el worker se importa del repo y D1 es un stub que responde a las
// consultas del listado. Lo que se comprueba es que «servible» sale de la MISMA función que la
// vista de alumna (sus puertas incluidas), no de un COUNT(*) que las ignora.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-panel-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const worker = (await import(pathToFileURL(stage).href)).default;

const nowIso = new Date().toISOString();
const payload = (title, extra = {}) => JSON.stringify({
  title, location: 'Madrid, España', company: 'Acme', url: 'https://empleo.example.com/oferta',
  posted_at: nowIso,
  raw: { description: 'Buscamos closer para nuestro equipo de ventas. Ofrecemos salario y comisiones. Experiencia en llamadas.' },
  ...extra,
});

// El stub responde a lo que el panel pregunta. Incluye a propósito la consulta ANTIGUA
// (`COUNT(*) … editorial_status IN ('approved','published')`) devolviendo 2: si alguien vuelve a
// calcular «servible» con ella, la prueba sale roja porque la vista de alumna solo sirve 1.
function fakeDb() {
  const log = [];
  const closed = { results: [] };
  const prepare = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        log.push({ sql, args: stmt.args });
        if (/GROUP BY editorial_status/.test(sql)) {
          return { results: [
            { editorial_status: 'draft', n: 5 }, { editorial_status: 'needs_review', n: 3 },
            { editorial_status: 'approved', n: 2 }, { editorial_status: 'published', n: 40 },
            { editorial_status: 'withdrawn', n: 9 },
          ] };
        }
        // Superficie de alumna (studentSurface): aprueba/publica y sin caducar.
        if (/o\.editorial_status IN \('approved','published'\)/.test(sql)) {
          return { results: [
            { job_id: 'job-closer', starred: 0, source: 'prueba', expires_at: '2030-01-01T00:00:00.000Z', payload: payload('Closer de ventas') },
            // AE: trabajo comercial real, pero la vista por defecto no lo sirve (includeExtraRoles false).
            { job_id: 'job-ae', starred: 0, source: 'prueba', expires_at: '2030-01-01T00:00:00.000Z', payload: payload('Account Executive', { salary: '40.000 €' }) },
          ] };
        }
        if (/COUNT\(\*\) AS n FROM opportunities o/.test(sql)) return { results: [{ n: 2 }] };
        if (/FROM opportunities o/.test(sql)) {
          return { results: [{
            opportunity_id: 'opp-1', org_id: 'cloud-wdc', editorial_status: 'draft', opportunity_status: 'verifying',
            connection_type: 'external_application', created_at: nowIso, updated_at: nowIso,
            job_id: 'job-closer', source: 'prueba', payload: payload('Closer de ventas'),
          }] };
        }
        return closed;
      },
      async first() { log.push({ sql, args: stmt.args }); return null; },
      async run() { log.push({ sql, args: stmt.args }); return { meta: { changes: 1 } }; },
    };
    return stmt;
  };
  return { log, prepare, async batch(stmts) { return stmts.map(() => ({ meta: { changes: 1 } })); } };
}

const db = fakeDb();
const response = await worker.fetch(
  new Request('https://engine.test/v1/admin/opportunities?limit=50&status=needs_review', {
    headers: { 'X-Admin-Token': 'token-de-prueba' },
  }),
  { DB: db, ADMIN_TOKEN: 'token-de-prueba' },
  {},
);
assert.equal(response.status, 200, 'el listado responde');
const body = await response.json();

// 1) «Servible» es lo que la alumna recibe de verdad: pasa por sus puertas (aquí, el AE queda fuera).
assert.equal(body.servable, 1, 'servible cuenta lo que sirve la vista de alumna, no todas las aprobadas');
assert.notEqual(body.servable, 2, 'no es el COUNT(*) de aprobadas/publicadas, que ignora las puertas');
assert.ok(db.log.some(e => /o\.editorial_status IN \('approved','published'\)/.test(e.sql)),
  'se calculó con la consulta de la superficie de alumna');
assert.equal(body.servable_source, 'student-surface', 'la marca de origen deja que el panel distinga un engine viejo');

// 2) El panel deriva de los recuentos los otros dos números: pendiente (borrador + cola humana) y descartado.
assert.deepEqual(body.counts, { draft: 5, needs_review: 3, approved: 2, published: 40, withdrawn: 9 });
assert.equal(body.counts.draft + body.counts.needs_review, 8, 'pendiente de clasificar');
assert.equal(body.counts.withdrawn, 9, 'descartado');

// 3) Nunca 0 por un hueco: si la superficie no se pudiera calcular, la cifra no se inventa.
assert.equal(typeof body.servable, 'number');

// 4) Un pico de D1 en el listado del panel se reintenta una vez y la cifra sale (no un 503 que el
//    resumen pinta como «motor sin medir»).
{
  const base = fakeDb();
  let remaining = 1;
  let searches = 0;
  const db = {
    ...base,
    prepare(sql) {
      const stmt = base.prepare(sql);
      if (!/o\.editorial_status IN \('approved','published'\)/.test(sql)) return stmt;
      const wrapper = {
        ...stmt,
        bind(...args) { stmt.bind(...args); return wrapper; },
        async all() {
          searches += 1;
          if (remaining > 0) {
            remaining -= 1;
            throw new Error('D1_ERROR: D1 DB is overloaded. Too many resources consumed within a 10 second window.');
          }
          return stmt.all();
        },
      };
      return wrapper;
    },
  };
  const retry = await worker.fetch(
    new Request('https://engine.test/v1/admin/opportunities?limit=50', { headers: { 'X-Admin-Token': 'token-de-prueba' } }),
    { DB: db, ADMIN_TOKEN: 'token-de-prueba' },
    {},
  );
  assert.equal(retry.status, 200, 'el listado se recupera del pico');
  assert.equal((await retry.json()).servable, 1, 'y conserva la cifra de la vista de alumna');
  assert.equal(searches, 2, 'la lectura sobrecargada se intentó dos veces');
}

console.log('PASS  panel: servible sale de la vista de alumna y los otros dos números se derivan de los recuentos');
