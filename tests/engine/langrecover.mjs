// Una sola regla de idioma, también en el camino de recuperación de retiradas, y una etiqueta que no
// mienta sobre una fila rescatada.
//
// El problema (2026-12-05): el gate de idioma aprendió a leer «título ES + cuerpo EN» como español en
// el embudo (`exclusionReason` le pasa el título), pero quedaron dos caminos llamándolo SIN título:
//   · `POST /v1/admin/opportunities/reclassify` (recuperación de retiradas): una oferta con el puesto
//     en español y la descripción copiada en inglés se quedaba fuera como «no está en español»;
//   · la activación, que además la etiquetaba «Anuncio en inglés» en `language_requirements`.
// Y la tarjeta de la alumna también decía «Anuncio original en inglés» de una oferta que entra por
// defecto (sin pedir bilingüe) porque el título es español. El panel no puede decir inglés de algo
// que la alumna recibe como español.
//
// Lo que fija esta prueba:
//   · la recuperación ACEPTA título ES + cuerpo EN (rojo: 0 recuperadas, «no está en español»);
//   · la etiqueta de la tarjeta y la de `language_requirements` salen de UNA sola función;
//   · una fila rescatada se etiqueta «español» y declara la descripción en inglés en el mismo texto;
//   · lo que ya era español y lo que es solo inglés conservan su etiqueta de siempre.
// Sin red ni Cloudflare: D1 es un stub.
// Uso: node --experimental-strip-types tests/engine/langrecover.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-langrecover-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const mod = await import(pathToFileURL(stage).href);
const worker = mod.default;
const t = mod.__test;

const TITLE_ES = 'Comercial de ventas';
const BODY_EN = 'We are looking for a sales closer to join our team. You will work with clients, close deals and earn commissions.';
const BODY_ES = 'Buscamos comercial para nuestro equipo de ventas. Ofrecemos salario y comisiones por cierre.';

// 1) Etiquetas: una sola función, y la fila rescatada se declara española con la descripción en inglés.
{
  const gate = spanish => t.spanishBodyGate(spanish.body, false, spanish.title);
  const rescatada = gate({ title: TITLE_ES, body: BODY_EN });
  assert.equal(rescatada.tituloEsCuerpoEn, true, 'el caso existe: título ES + cuerpo EN');
  assert.equal(t.languageCardLabel(rescatada), 'Anuncio en español · descripción en inglés',
    'la tarjeta no dice «inglés» de algo que la alumna recibe como español');
  assert.deepEqual(t.languageRequirementsOf(rescatada), ['Español', 'Descripción en inglés'],
    'la versión activada declara las dos cosas, español primero');
  // Lo de siempre no cambia.
  const espanol = gate({ title: TITLE_ES, body: BODY_ES });
  assert.equal(t.languageCardLabel(espanol), 'Anuncio en español');
  assert.deepEqual(t.languageRequirementsOf(espanol), ['Español']);
  const ingles = gate({ title: 'Sales development representative', body: BODY_EN });
  assert.equal(t.languageCardLabel(ingles), 'Anuncio original en inglés');
  assert.deepEqual(t.languageRequirementsOf(ingles), ['Anuncio en inglés']);
}

// 2) Camino de recuperación: la misma oferta que el embudo ya acepta, ahora también se recupera.
{
  const payload = {
    title: TITLE_ES, company: 'Acme', url: 'https://empleo.example.com/oferta',
    location: 'Madrid, España', posted_at: new Date().toISOString(),
    raw: { description: BODY_EN },
  };
  const db = fakeDb([{ opportunity_id: 'opp-1', job_id: 'job-1', posting_payload: JSON.stringify(payload) }]);
  const response = await worker.fetch(
    new Request('https://engine.test/v1/admin/opportunities/reclassify', {
      method: 'POST',
      headers: { 'X-Admin-Token': 'token-de-prueba', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dry_run: true }),
    }),
    { DB: db, ADMIN_TOKEN: 'token-de-prueba' },
    {},
  );
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.equal(body.recovered, 1, 'la recuperación recibe el título: antes la tiraba por «no está en español»');
  assert.equal(body.reasons['no está en español'], undefined, 'y ya no cuenta ese motivo');
  // El control: cuerpo inglés con título inglés sigue fuera (la regla no se ha abierto de más).
  const db2 = fakeDb([{
    opportunity_id: 'opp-2', job_id: 'job-2',
    posting_payload: JSON.stringify({ ...payload, title: 'Sales development representative' }),
  }]);
  const response2 = await worker.fetch(
    new Request('https://engine.test/v1/admin/opportunities/reclassify', {
      method: 'POST',
      headers: { 'X-Admin-Token': 'token-de-prueba', 'Content-Type': 'application/json' },
      body: JSON.stringify({ dry_run: true }),
    }),
    { DB: db2, ADMIN_TOKEN: 'token-de-prueba' },
    {},
  );
  const body2 = await response2.json();
  assert.equal(body2.recovered, 0);
  assert.equal(body2.reasons['no está en español'], 1);
}

// D1 mínimo: la consulta de retiradas devuelve lo sembrado y el esquema no molesta.
function fakeDb(pool) {
  const log = [];
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        log.push({ kind: 'all', sql, args: stmt.args });
        if (/FROM opportunities o/.test(sql)) return { results: pool };
        return { results: [] };
      },
      async first() { log.push({ kind: 'first', sql, args: stmt.args }); return null; },
      async run() { log.push({ kind: 'run', sql, args: stmt.args }); return { meta: { changes: 0 } }; },
    };
    return stmt;
  };
  return {
    log,
    prepare: statement,
    async batch(stmts) { for (const s of stmts) { try { await s.run(); } catch { /* stub */ } } return stmts.map(() => ({ meta: { changes: 0 } })); },
  };
}

console.log('PASS  idioma: la recuperación recibe el título como el embudo, y una fila rescatada se etiqueta española con la descripción en inglés');
