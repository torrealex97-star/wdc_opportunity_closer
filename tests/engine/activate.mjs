// Cualificación del pool del motor: lo que la puerta determinista descarta se RETIRA
// con su motivo (no se queda pidiendo revisión humana) y se agrupa por motivo para
// gastar una escritura por grupo, no una por oferta.
// Uso: node --experimental-strip-types tests/engine/activate.mjs
// No necesita red ni Cloudflare: el worker se importa desde el repo y D1 es un stub que
// anota cada sentencia. Lo que se comprueba es la CONDUCTA de la ruta (qué escribe y qué
// deja intacto), no la sintaxis de D1. La de la ventana SÍ se validó aparte contra D1 real de
// workerd (2026-12-04, wrangler 4.149): 283 borradores → 283 filas, 510 → 400 (267 recientes +
// 133 antiguos, sin solape), filtros de fuente e ids correctos. Ahí se vio que D1 rechaza un
// `ORDER BY … LIMIT` suelto en la primera rama de un `UNION`, así que las dos ramas van envueltas
// y la prueba fija esa forma.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
// El worker no tiene imports y usa `export default`: con extensión .mjs Node lo carga como ESM.
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-engine-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const worker = (await import(pathToFileURL(stage).href)).default;

const now = () => new Date().toISOString();
const SPAIN_TEXT = 'Buscamos closer para nuestro equipo de ventas. Ofrecemos salario y comisiones. Experiencia en llamadas y clientes.';
// Sin ninguna palabra del vocabulario comercial: la oferta no tiene perfil, aunque esté en español.
const NEUTRAL_TEXT = 'Atención al público en recepción. Ofrecemos horario de lunes a viernes y salario. Nuestro equipo te forma.';
const ENGLISH_TEXT = 'We are looking for a closer for our team. Salary and commissions. Experience in calls.';

// D1 mínimo: devuelve lo sembrado y ANOTA cada sentencia con sus argumentos.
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
      async first() {
        log.push({ kind: 'first', sql, args: stmt.args });
        if (/SELECT max\(version\)/.test(sql)) return { v: 1 };
        if (/SELECT id FROM opportunity_versions/.test(sql)) return { id: 'ver-seed' };
        return null;
      },
      async run() {
        log.push({ kind: 'run', sql, args: stmt.args });
        // La retirada en bloque informa de cuántas filas tocó: ids = args tras (razón, ahora, org).
        const changes = /SET editorial_status='withdrawn'/.test(sql) ? stmt.args.length - 3 : 1;
        return { meta: { changes } };
      },
    };
    return stmt;
  };
  return {
    log,
    prepare: statement,
    async batch(stmts) { for (const s of stmts) await s.run(); return stmts.map(() => ({ meta: { changes: 1 } })); },
  };
}

const row = (id, payload) => ({
  opportunity_id: id, job_id: `job-${id}`, current_version_id: 'ver-seed', editorial_status: 'draft',
  opportunity_status: 'verifying', posting_id: `post-${id}`, source: 'jobtoday-closer',
  posting_payload: JSON.stringify(payload), expires_at: '2030-01-01T00:00:00.000Z', first_seen_at: '2026-10-20T00:00:00.000Z',
});
// `descriptionOf` lee el cuerpo del anuncio de `raw` (evidencia cruda), no del campo superior.
const offer = (title, location, description, extra = {}) => ({
  title, location, company: 'Acme', url: 'https://empleo.example.com/oferta',
  raw: { description }, posted_at: now(), ...extra,
});

async function activate(db, body) {
  db.log.length = 0;
  const response = await worker.fetch(
    new Request('https://engine.test/v1/admin/opportunities/activate', {
      method: 'POST',
      headers: { 'X-Admin-Token': 'token-de-prueba', 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    }),
    { DB: db, ADMIN_TOKEN: 'token-de-prueba' },
    {},
  );
  return { status: response.status, body: await response.json() };
}
// Las sentencias de esquema (`ensureSchema`) no cuentan como escrituras de negocio.
const writes = db => db.log.filter(entry => entry.kind === 'run' && /^(INSERT|UPDATE|DELETE)/.test(entry.sql)
  && !/schema_version|CREATE TABLE/.test(entry.sql));
const withdrawals = db => writes(db).filter(entry => /SET editorial_status='withdrawn'/.test(entry.sql));

// 1) Un panel que solo mira: `dry_run` no escribe NADA y ya dice qué retiraría.
{
  const pool = [
    row('opp-closer', offer('Closer de ventas', 'Madrid, España', SPAIN_TEXT)),
    row('opp-recepcion', offer('Recepcionista', 'Sevilla, España', NEUTRAL_TEXT)),
    row('opp-ingles', offer('Closer', 'Austin, Texas', ENGLISH_TEXT)),
    row('opp-vieja', offer('Closer', 'Madrid, España', SPAIN_TEXT, { posted_at: '2026-09-01T00:00:00.000Z' })),
  ];
  const db = fakeDb(pool);
  const { status, body } = await activate(db, {});
  assert.equal(status, 200);
  assert.equal(body.dry_run, true, 'el valor por defecto sigue siendo el plan');
  assert.equal(writes(db).length, 0, 'un plan no escribe: ni versiones, ni estados');
  assert.equal(body.counts.withdrawn, 0);
  assert.equal(body.counts.published, 0);
  assert.deepEqual(body.items.filter(i => i.action === 'withdraw').map(i => i.id).sort(),
    ['opp-ingles', 'opp-recepcion', 'opp-vieja'].sort());
  assert.equal(body.items.find(i => i.id === 'opp-vieja').reason, 'publicado hace más de 10 días');
  assert.equal(body.scan.truncated, false);
}

// 2) Ejecución real: publica lo que pasa la puerta y RETIRA lo descartado, agrupado por motivo.
{
  const pool = [
    row('opp-closer', offer('Closer de ventas', 'Madrid, España', SPAIN_TEXT)),
    row('opp-recepcion-1', offer('Recepcionista', 'Sevilla, España', NEUTRAL_TEXT)),
    row('opp-recepcion-2', offer('Recepcionista de hotel', 'Bilbao, España', NEUTRAL_TEXT)),
    row('opp-ingles', offer('Closer', 'Austin, Texas', ENGLISH_TEXT)),
    row('opp-vieja', offer('Closer', 'Madrid, España', SPAIN_TEXT, { posted_at: '2026-09-01T00:00:00.000Z' })),
  ];
  const db = fakeDb(pool);
  const { status, body } = await activate(db, { dry_run: false, verify: false, market: 'any' });
  assert.equal(status, 200);
  // El anuncio en inglés se publica desde la sesión 209 (decisión del propietario); antes se retiraba.
  assert.equal(body.counts.published, 2, 'el closer en español y el closer en inglés se publican solos');
  assert.equal(body.counts.withdrawn, 3, 'los tres descartes dejan de estar en el pool');
  assert.equal(body.counts.needs_review, 0);

  const retiradas = withdrawals(db);
  assert.equal(retiradas.length, 2, 'una escritura por motivo (2 motivos), no una por oferta (3 ofertas)');
  const sinPerfil = retiradas.find(entry => entry.args[0].includes('sin perfil comercial reconocible'));
  assert.ok(sinPerfil, 'el motivo viaja escrito en la fila');
  assert.deepEqual(sinPerfil.args.slice(3).sort(), ['opp-recepcion-1', 'opp-recepcion-2'].sort());
  for (const entry of retiradas) {
    assert.match(entry.args[0], /^clasificación automática: /, 'la razón dice que la puso la máquina');
    assert.match(entry.sql, /editorial_status='draft'/, 'nunca pisa una oferta que una persona ya movió');
  }
  // Lo retirado es reversible y no se borra: la sentencia es un UPDATE, no un DELETE.
  assert.equal(db.log.filter(entry => /^DELETE/.test(entry.sql ?? '')).length, 0);
  // El pool del escaneo también excluye lo que ya no es borrador.
  const scan = db.log.find(entry => /FROM opportunities o/.test(entry.sql));
  assert.match(scan.sql, /o\.editorial_status='draft'/);
}

// 3) Un motivo con más de 80 ofertas no hace 80 escrituras ni una lista de parámetros sin cota.
{
  const pool = Array.from({ length: 81 }, (_, i) => row(`opp-${i}`, offer('Recepcionista', 'Sevilla, España', NEUTRAL_TEXT)));
  const db = fakeDb(pool);
  const { body } = await activate(db, { dry_run: false, verify: false, market: 'any' });
  assert.equal(body.counts.withdrawn, 81);
  const retiradas = withdrawals(db);
  assert.equal(retiradas.length, 2, '81 ofertas se retiran en dos escrituras (80 + 1)');
  assert.equal(retiradas[0].args.length - 3, 80);
  assert.equal(retiradas[1].args.length - 3, 1);
}

// 4) Una oferta sin descripción (la fuente no trajo cuerpo) no se puede comprobar ni arreglar desde una
// cola humana: se retira con su motivo en vez de quedarse para siempre en el pool (sesión 209).
{
  const pool = [
    row('opp-sin-cuerpo', offer('Closer de ventas', 'Madrid, España', '')),
    row('opp-closer', offer('Closer de ventas', 'Madrid, España', SPAIN_TEXT)),
  ];
  const db = fakeDb(pool);
  const { status, body } = await activate(db, { dry_run: false, verify: false, market: 'any' });
  assert.equal(status, 200);
  assert.equal(body.counts.withdrawn, 1, 'sin cuerpo no hay evidencia de idioma y no se puede revisar');
  const retirada = withdrawals(db)[0];
  assert.match(retirada.args[0], /sin descripción/);
  assert.equal(body.counts.published, 1, 'la que sí tiene cuerpo en español se publica');
}

// 5) Reclamo atómico: si la fila ya no está en borrador cuando se publica (otra persona o ejecución la
// movió), no se pisa ni se cuenta como publicada. D1 lo informa con `changes: 0` en el UPDATE guardado.
{
  const pool = [row('opp-movida', offer('Closer de ventas', 'Madrid, España', SPAIN_TEXT))];
  const db = fakeDb(pool);
  db.batch = async stmts => {
    const out = [];
    for (const s of stmts) { await s.run(); out.push({ meta: { changes: /^UPDATE opportunities SET current_version_id/.test(s.sql) ? 0 : 1 } }); }
    return out;
  };
  const { status, body } = await activate(db, { dry_run: false, verify: false, market: 'any' });
  assert.equal(status, 200);
  assert.equal(body.counts.published, 0, 'una fila que no era suya no se cuenta como publicada');
  assert.equal(body.counts.skipped, 1);
  assert.match(body.items[0].reason, /ya no estaba en borrador/);
  const guardadas = db.log.filter(e => e.kind === 'run' && /UPDATE opportunities SET current_version_id/.test(e.sql));
  assert.equal(guardadas.length, 1);
  assert.match(guardadas[0].sql, /editorial_status=\?$/, 'el puntero solo se mueve si sigue en borrador');
  const versiones = db.log.filter(e => e.kind === 'run' && /^INSERT INTO opportunity_versions/.test(e.sql));
  assert.match(versiones[0].sql, /WHERE EXISTS \(SELECT 1 FROM opportunities WHERE org_id=\? AND id=\? AND editorial_status=\?\)/, 'la versión tampoco se inserta si ya no es borrador');
}

// El barrido reserva parte de la ventana a los borradores MÁS ANTIGUOS. Solo por `first_seen_at DESC`
// cada pasada volvía a mirar los mismos 400 más nuevos y el resto del pool no se juzgaba nunca: la
// cola no bajaba por mucho que se pulsara «Clasificar y publicar solas».
{
  const pool = [row('old-1', offer('Closer de ventas', 'Madrid, España', SPAIN_TEXT)), row('new-1', offer('Closer de ventas', 'Madrid, España', SPAIN_TEXT))];
  const db = fakeDb(pool);
  const { status, body } = await activate(db, { dry_run: true });
  assert.equal(status, 200);
  const sweeps = db.log.filter(entry => entry.kind === 'all' && /FROM opportunities o/.test(entry.sql));
  assert.equal(sweeps.length, 1, 'una sola lectura por pasada: la cuota del plan cuenta subrequests');
  assert.match(sweeps[0].sql, /ORDER BY c\.first_seen_at DESC/, 'la mayoría de la ventana son los recientes');
  assert.match(sweeps[0].sql, /ORDER BY c\.first_seen_at ASC/, 'un tercio de la ventana va a los más antiguos');
  assert.match(sweeps[0].sql, /UNION/, 'los dos tramos van en la misma consulta');
  // Forma que D1 acepta de verdad: cada tramo envuelto en su subconsulta. Suelta, la primera rama
  // con `ORDER BY … LIMIT` da «ORDER BY clause should come after UNION not before: SQLITE_ERROR».
  const tramos = sweeps[0].sql.split(/\sUNION\s/);
  assert.equal(tramos.length, 2, 'UNION (no UNION ALL): el borrador que cae en los dos tramos se juzga una vez');
  for (const [tramo, orden] of [[tramos[0], 'DESC'], [tramos[1], 'ASC']]) {
    assert.ok(tramo.trimStart().startsWith('SELECT * FROM ('), 'cada tramo va envuelto en su subconsulta');
    assert.match(tramo, new RegExp(`ORDER BY c\\.first_seen_at ${orden} LIMIT \\d+\\)`), `la rama ${orden} lleva su LIMIT dentro`);
  }
  assert.equal(body.considered, pool.length, 'un borrador presente en los dos tramos se juzga una vez');
}

// Perfil genérico (AE / comercial): el propietario decidió el 2026-12-04 publicarlo cuando el anuncio
// trae sueldo a la vista. Antes se saltaba SIEMPRE y se quedaba en borrador en cada pasada, así que
// engordaba la cola de miles sin que nadie pudiera sacarla de ahí.
{
  const pool = [
    row('ae-con-sueldo', offer('Account Executive', 'Madrid, España', SPAIN_TEXT, { salary: '40.000 € brutos/año' })),
    row('ae-sin-sueldo', offer('Account Executive', 'Madrid, España', SPAIN_TEXT)),
  ];
  const db = fakeDb(pool);
  const { status, body } = await activate(db, { dry_run: false, verify: false, market: 'any' });
  assert.equal(status, 200);
  assert.equal(body.counts.published, 1, 'el AE con sueldo a la vista se publica solo');
  assert.equal(body.counts.skipped, 1, 'el que no trae sueldo no gasta publicación');
  const skip = body.items.find(i => i.id === 'ae-sin-sueldo');
  assert.match(skip.reason, /sueldo/, 'el motivo dice qué falta, no «sin perfil»');
  const publicado = body.items.find(i => i.id === 'ae-con-sueldo');
  assert.ok(publicado, 'el que sí trae sueldo entra');
  assert.notEqual(publicado.action, 'skipped', 'y no se descarta por ser AE');
}

console.log('PASS  motor: retira lo descartado en bloque, con motivo, y solo toca borradores');
