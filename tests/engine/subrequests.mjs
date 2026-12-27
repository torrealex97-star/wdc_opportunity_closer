// Presupuesto de subrequests por pasada: el techo lo pone el PLAN del Worker (50 en el gratuito,
// 1.000 en Workers Paid) y hasta la sesión 129 estaba fijado en el código, así que el plan de pago
// no servía de nada aquí. Lo que fija esta prueba:
//   · sin variables, los defectos del plan gratuito quedan intactos (techo 50, presupuesto 16);
//   · con el techo de pago (1.000) caben las 22 fuentes en UNA pasada (coste medido 50) y la pasada
//     no aplaza ninguna; con el gratuito se aplazan las que no entran, declaradas, no fingidas;
//   · el motor nunca se da más de lo que admite el plan (MAX_SUBREQUESTS se recorta al techo);
//   · un valor inválido se descarta y se declara (`ignored`), no se convierte en «sin límite»;
//   · `/api/status` publica el presupuesto efectivo y qué fuentes aplazó el último run.
// Uso: node --experimental-strip-types tests/engine/subrequests.mjs
// No necesita red ni Cloudflare: el worker se importa del repo, D1 es un stub y los `fetch` de las
// fuentes devuelven vacío (lo que se mide es el PRESUPUESTO, no el contenido de cada portal).
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-subrequests-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const workerModule = await import(pathToFileURL(stage).href);
const worker = workerModule.default;
const t = workerModule.__test;
const FREE_BUDGET = t.PLATFORM_SUBREQUEST_LIMIT - t.D1_RESERVED_SUBREQUESTS; // 16
const PAID_BUDGET = t.MAX_SUBREQUEST_CEILING - t.D1_RESERVED_SUBREQUESTS; // 966

// D1 mínimo: el esquema no escribe filas, la lectura del registro de cuota devuelve ceros y
// `collection_runs` se puede devolver sembrado para el estado. Anota cada sentencia.
function fakeDb({ run = null } = {}) {
  const log = [];
  const DDL = /^(CREATE|ALTER|INSERT OR IGNORE INTO schema_version)/i;
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() { log.push({ kind: 'all', sql, args: stmt.args }); return { results: [] }; },
      async first() {
        log.push({ kind: 'first', sql, args: stmt.args });
        if (/FROM collection_runs/.test(sql)) return run;
        return null;
      },
      async run() {
        log.push({ kind: 'run', sql, args: stmt.args });
        if (/^ALTER/i.test(sql)) throw new Error('duplicate column name');
        return { meta: { changes: DDL.test(sql) ? 0 : 1 } };
      },
    };
    return stmt;
  };
  return {
    log,
    prepare: statement,
    async batch(stmts) {
      for (const s of stmts) log.push({ kind: 'batch-stmt', sql: s.sql, args: s.args });
      return stmts.map(s => {
        if (/AS writes FROM write_ledger/.test(s.sql)) return { results: [{ writes: 0 }] };
        if (/SELECT writes FROM write_ledger/.test(s.sql)) return { results: [{ writes: 0 }] };
        if (/count\(\*\)/i.test(s.sql)) return { results: [{ n: 0 }] };
        return { results: [], meta: { changes: DDL.test(s.sql) ? 0 : 1 } };
      });
    },
  };
}

const collect = async env => {
  const response = await worker.fetch(
    new Request('https://engine.test/api/collect', { method: 'POST', headers: { 'X-Collect-Token': 'collect-token' } }),
    { DB: fakeDb(), COLLECT_TOKEN: 'collect-token', ...env },
    {},
  );
  return { status: response.status, body: await response.json() };
};
const status = async env => {
  const run = { id: 'run-x', day: '2026-10-29', status: 'completed', created_at: '2026-10-29T00:00:00Z', completed_at: '2026-10-29T00:01:00Z', sources: JSON.stringify([{ code: 'himalayas-closer', status: 'deferred' }, { code: 'jobtoday', status: 'completed' }]) };
  const response = await worker.fetch(new Request('https://engine.test/api/status'), { DB: fakeDb({ run }), ...env }, {});
  return { status: response.status, body: await response.json() };
};

// 0) La medida base del catálogo actual: 22 fuentes que, juntas, cuestan 50 subrequests de fetch.
//    Si se añade o se quita una fuente, este número se actualiza aquí (es la cifra que se publica).
//    2026-11-08: +1 (`freelancer-closer`, 2 fetches) → 37, y +5 fuentes de 1 fetch (jobgether,
//    remotive-sales, jobicy-marketing, workingnomads, jobspresso) → 42.
//    2026-11-11: FreeHire declara también sus dos reintentos (15 → 23) → 50. No es un adorno: sin
//    contarlos, sus 429 se llevaban 12 de 16 peticiones y las fuentes sanas quedaban aplazadas.
const fetchCost = s => t.fetchCost(s);
const TOTAL_COST = t.SOURCES.reduce((n, s) => n + fetchCost(s), 0);
//    2026-11-12: +4 fuentes gratuitas de 1 fetch cada una (Fever · Greenhouse, Qonto · Ashby,
//    Holded · Recruitee y RemotoJOB) → 26 fuentes y 54. Todas verificadas en vivo ese día.
//    2026-11-12 (tarde): +6 fuentes de 1 fetch que el catálogo ya listaba y el panel daba por
//    «fuera del cloud» (Stripe · Greenhouse, Pennylane · Ashby —su board volvió— y los cuatro slugs
//    de JobToday retirados en octubre) → 32 fuentes y 60.
//    2026-11-12 (cierre): +4 gratuitas del catálogo (We Work Remotely, RemoteOK, Arbeitnow,
//    Virtual Vocations) → 36 fuentes y 64.
//    2026-11-13: +3 tableros gratuitos que seguían respondiendo fuera del motor (Typeform y Wallapop
//    por Greenhouse, Livestorm por Recruitee) → 39 fuentes; +2 el mismo día (Cabify y ProductHackers) → 41;
//    −5 retiradas por cero elegibles (Holded, Monest Capital, Typeform, Wallapop, Livestorm) → 36.
//    2026-11-16: +2 slugs de JobToday para cold caller (call-center y servicio-al-cliente) → 38, y
//    retirados el mismo día al medir cero tarjetas nuevas en la pasada real → 36.
//    2026-11-18: +1 `openradar` (3 términos rotando por día) → 37 fuentes y 112 de coste declarado.
//    2026-11-20: +2 `workable-es` y `workable-latam` (2 términos cada uno, país por país) → 39 fuentes y
//    116 de coste declarado. Verificadas en vivo ese día: España 4 ofertas de «closer», LATAM 16/11/11.
//    El mismo día, +1 `smartrecruiters`. Revisados después con los reintentos declarados (cada búsqueda
//    con `retry: 1` cuenta dos veces; los detalles no reintentan) → 40 fuentes y 126 de coste.
//    2026-12-07: −9 retiradas por cero señal del producto (0 títulos en español en 200 filas y 0
//    cualificadas en 7 días medidas con los gates reales): feverup, qonto, stripe, virtualvocations,
//    jobgether, remotive-sales, workingnomads, jobspresso y workable-latam. Quedan 31, y el objetivo
//    del propietario (≥80 % dando ofertas) se mide en `/api/funnel` con `fuentes_dando`/`cumple_80`.
assert.equal(t.SOURCES.length, 30, 'el catálogo del motor tiene 30 fuentes: si cambia, actualizar la medida');
//    2026-11-13: el plan B de FreeHire (`/jobs/__data.json`) pasa a 3 páginas por término, que es lo
//    que de verdad trae las ofertas mientras la API esté en 429 → 109 de coste declarado (+3 de openradar).
//    2026-12-05: openradar declara el reintento del timeout (3 términos × 2) → +3 de coste.
//    2026-12-06: Himalayas reintenta cada término (el 07:49Z cayeron los 4 con HTTP 429 desde la IP del
//    Worker) → 4 términos × 2 = 8, +4 de coste declarado.
//    2026-12-06 (misma pasada): Workable pacea el dominio y reintenta dos veces por término → 2 términos
//    × 3 en cada una de sus dos fuentes, +4 de coste declarado.
//    2026-12-07 (misma sesión): smartrecruiters sube a 2 términos y 10 detalles para tener cuerpo con el
//    que el gate de idioma pueda aprobar → 129 de coste declarado.
// 2026-12-07: vuelve `workable-latam` con el vocabulario español (2 términos × 3 = 6) → 137 + 6 = 143; y ese
// mismo día se retiran `arbeitnow` y `ats-teamtailor-producthackers` (1 fetch cada una, a cero medido) → 141.
// 2026-12-08: himalayas pasa de 2 a 3 peticiones por término (429 en ráfaga: ahora pacea 2,5 s y reintenta
// dos veces) y openradar de 2 a 3 (timeouts de dos pasadas seguidas) → 141 + 4 + 3 = 148.
// Mismo día, Jobgether vuelve con búsqueda por término español: 3 términos × 2 páginas + 8 detalles (su
// API no publica descripción y sin cuerpo el gate de idioma no puede verificar nada) → 162; y ese mismo
// día se retira openradar con causa medida (3 términos × 3 = 9) → 153.
// 2026-12-08 (segunda medición): Jobgether pasa a buscar los SEIS términos del propietario en cada pasada
// —con 3 huecos rotando por día, dos pasadas del mismo día repetían los mismos tres— → 153 + 3×2 = 159.
// 2026-12-08: Workable sube a 4 intentos por término (3 reintentos) por el 429 del límite por IP:
// 2 conectores × 2 términos → +2 cada uno, 159 + 4 = 163.
// 2026-12-10: himalayas declara +2 (su feed público es la ruta de rescate con el API en cuarentena por
// cuota; medido desde el Worker: 429 con Retry-After 41.908 s y el feed en 200).
// 2026-12-10 (tarde): himalayas suma el listado completo (`/jobs/api`, 30 páginas; medido en 200 desde el
// Worker mientras el buscador seguía en 429) porque es la ruta que trae fichas con `description` y da
// ofertas cualificadas sin la clave del propietario: 13 → 44; el barrido declarado pasa de 164 a 195.
// 2026-12-17: Workable pasa de 4 intentos a 1 API + 1 página pública de rescate por término (429
// persistente desde la IP del Worker): 2 conectores × 2 términos → −8, 195 − 8 = 187.
// 2026-12-17 (tarde): Jobgether suma +1 por el reintento del 403 intermitente de Cloudflare: 187 + 1 = 188.
// 2026-12-18: RemotoJOB pasa de 1 fetch (feed general, inglés) a 3 términos de búsqueda en su feed
// (`?s=ventas|comercial|closer`): 188 + 2 = 190.
// 2026-12-19: Workable LATAM suma 2 términos (4 × 2 = 8, +4) y SmartRecruiters declara sus 2 términos
// con reintento (2 × 2 + 10 = 14, +2) para que el coste cuadre con lo que de verdad pide: 190 + 6 = 196.
// Jobicy y Freelancer cambian términos/`count` sin más peticiones.
// 2026-12-20: Freelancer cuenta los dos intentos de sus búsquedas y de sus detalles (10 → 20, +10) y
// Jobicy declara su reintento (1 → 2, +1): 196 + 11 = 207.
assert.equal(TOTAL_COST, 207, 'coste medido del barrido completo: 207 subrequests de fetch');

// 8) Coste declarado POR RESULTADO de los dos conectores que declaran capacidad (Jobgether y Get on
//    Board, categoría sales). Se calcula, no se escribe a mano: si mañana cambia un término o una página,
//    el número se mueve solo y esta prueba lo obliga a decirlo.
//      Jobgether: 6 términos × 2 páginas × 25 + 8 detalles = 308 huecos · 21 peticiones → 0,068
//      Get on Board: 2 páginas × 50 = 100 huecos · 2 peticiones → 0,020
const jobCost = t.declaredCost(t.SOURCES.find(s => s.code === 'jobgether'));
assert.deepEqual(jobCost, { peticiones: 21, ofertas_max: 308, subrequests_por_oferta: 0.068 }, 'Jobgether: 21 peticiones para 308 huecos (seis términos + 1 reintento del 403)');
const gobCost = t.declaredCost(t.SOURCES.find(s => s.code === 'getonbrd'));
assert.deepEqual(gobCost, { peticiones: 2, ofertas_max: 100, subrequests_por_oferta: 0.02 }, 'Get on Board: 2 peticiones para 100 huecos de la categoría sales');
assert.equal(t.declaredCost({ kind: 'rss' }).subrequests_por_oferta, null, 'sin capacidad declarada no se inventa un coste por oferta');
for (const source of t.SOURCES) {
  // Tope 48: el plan B de FreeHire (~32) y el listado público de Himalayas (30 páginas + buscador y feed)
  // declaran sus rutas de rescate porque se pagan cuando el API responde 429 por la IP del Worker.
  assert.ok(fetchCost(source) >= 1 && fetchCost(source) <= 48, `${source.code}: coste fuera de rango (${fetchCost(source)})`);
}

// 1) Sin variables, la conducta del plan gratuito NO cambia: techo 50 y 16 de presupuesto.
{
  const limits = t.subrequestLimits();
  assert.deepEqual(limits, { ceiling: 50, max: 50, reserve: 34, budget: FREE_BUDGET });
  assert.equal(limits.ignored, undefined, 'sin entorno no hay nada que declarar');
  const plan = t.planRun(t.SOURCES, null, '2026-10-29');
  assert.equal(plan.budget, FREE_BUDGET, 'el presupuesto por defecto sigue siendo el medido');
  // Con 16 peticiones no caben las 16 fuentes: unas cuantas se aplazan (hoy, 7).
  let spent = 0;
  let fits = 0;
  for (const source of plan.ordered) {
    if (spent + fetchCost(source) > plan.budget) continue;
    spent += fetchCost(source);
    fits += 1;
  }
  assert.ok(fits < t.SOURCES.length, 'con el plan gratuito el barrido completo no cabe en una pasada');
  assert.ok(spent <= plan.budget);
}

// 2) Con el techo de pago (1.000) cabe TODO en una pasada y no se aplaza ninguna.
{
  const limits = t.subrequestLimits({ SUBREQUEST_LIMIT: '1000' });
  assert.deepEqual(limits, { ceiling: 1000, max: 1000, reserve: 34, budget: PAID_BUDGET });
  const plan = t.planRun(t.SOURCES, null, '2026-10-29', limits.max, limits.ceiling);
  assert.equal(plan.budget, PAID_BUDGET);
  assert.ok(plan.budget >= TOTAL_COST, 'el presupuesto de pago cubre el barrido completo');
}

// 3) El motor nunca se da más de lo que admite el plan (MAX_SUBREQUESTS se recorta al techo).
{
  const clamped = t.subrequestLimits({ SUBREQUEST_LIMIT: '200', MAX_SUBREQUESTS: '1000' });
  assert.equal(clamped.ceiling, 200);
  assert.equal(clamped.max, 200, 'pedir 1.000 con techo 200 se recorta a 200');
  assert.equal(clamped.budget, 200 - t.D1_RESERVED_SUBREQUESTS);
  const lower = t.subrequestLimits({ SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '100' });
  assert.equal(lower.max, 100, 'un presupuesto menor que el techo se respeta');
  assert.equal(lower.budget, 100 - t.D1_RESERVED_SUBREQUESTS);
}

// 4) Valores inválidos: se descartan, se declaran y se usa el defecto (nunca «sin límite»).
{
  for (const bad of ['muchas', '0', '-10', '99999', '']) {
    const limits = t.subrequestLimits({ SUBREQUEST_LIMIT: bad });
    assert.equal(limits.ceiling, 50, `SUBREQUEST_LIMIT=${JSON.stringify(bad)} no se aplica`);
    if (bad) assert.ok(limits.ignored?.includes('SUBREQUEST_LIMIT'), `SUBREQUEST_LIMIT=${JSON.stringify(bad)} se declara`);
  }
  const mixed = t.subrequestLimits({ SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: 'ochocientas' });
  assert.equal(mixed.ceiling, 1000);
  assert.equal(mixed.max, 1000, 'un MAX_SUBREQUESTS ilegible no deja al motor sin presupuesto');
  assert.deepEqual(mixed.ignored, ['MAX_SUBREQUESTS']);
  const zero = t.subrequestLimits({ SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '0' });
  assert.equal(zero.max, 1000, '0 no es un presupuesto válido: se usa el del plan');
  assert.deepEqual(zero.ignored, ['MAX_SUBREQUESTS']);
}

// 5) Una pasada REAL con el presupuesto gratuito aplaza fuentes y lo declara en la respuesta.
//    (`fetch` simulado: las fuentes devuelven vacío; lo que se mide es el reparto del presupuesto.)
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('', { status: 200 });
  try {
    const { status: code, body } = await collect({});
    assert.equal(code, 200);
    assert.equal(body.budget, FREE_BUDGET);
    assert.equal(body.subrequests.ceiling, 50);
    assert.ok(body.subrequests.deferred.length > 0, 'con el plan gratuito hay fuentes aplazadas');
    assert.ok(body.subrequests.spent <= body.budget, 'no se gasta más de lo presupuestado');
    const aplazadas = body.sources.filter(s => s.status === 'deferred');
    assert.equal(aplazadas.length, body.subrequests.deferred.length, 'lo declarado cuadra con el estado por fuente');
    assert.match(aplazadas[0].warning, /no cabe en el presupuesto de 16 peticiones/);
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 6) La misma pasada con el techo de pago: caben las 40, ninguna se aplaza y se gasta el coste real.
{
  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('', { status: 200 });
  try {
    const { body } = await collect({ SUBREQUEST_LIMIT: '1000', MAX_SUBREQUESTS: '1000' });
    assert.equal(body.budget, PAID_BUDGET);
    assert.equal(body.subrequests.ceiling, 1000);
    assert.deepEqual(body.subrequests.deferred, [], 'con el plan de pago no se aplaza ninguna fuente');
    assert.equal(body.subrequests.spent, TOTAL_COST, 'se gasta el coste real del barrido, no el techo');
    // Cada fuente llega a EJECUTARSE (completed o failed). Los `failed` de esta prueba son del stub
    // —el cuerpo vacío no es el HTML/JSON de cada portal—, no del presupuesto: lo que se afirma aquí
    // es que ninguna se queda sin turno por falta de peticiones.
    const executed = body.sources.filter(s => s.status === 'completed' || s.status === 'failed');
    assert.equal(executed.length, t.SOURCES.length, 'las 40 fuentes se intentan en la misma pasada');
  } finally {
    globalThis.fetch = realFetch;
  }
}

// 7) El estado publica el presupuesto efectivo y las fuentes que aplazó el último run.
{
  const free = await status({});
  assert.equal(free.status, 200);
  assert.equal(free.body.subrequests.ceiling, 50);
  assert.equal(free.body.subrequests.budget, FREE_BUDGET);
  assert.equal(free.body.subrequests.sources, 30, 'las 30 fuentes del catálogo gratuito');
  assert.equal(free.body.subrequests.free_sources, 30, 'y las 30 se declaran gratuitas: ninguna lleva `paid: true`');
  assert.equal(free.body.subrequests.paid_sources, 0, 'el motor no ejecuta fuentes de pago');
  assert.equal(free.body.subrequests.fetch_cost, TOTAL_COST);
  assert.deepEqual(free.body.subrequests.deferred, ['himalayas-closer']);
  const paid = await status({ SUBREQUEST_LIMIT: '1000' });
  assert.equal(paid.body.subrequests.ceiling, 1000);
  assert.equal(paid.body.subrequests.budget, PAID_BUDGET);
  assert.equal(paid.body.subrequests.day_max, undefined, 'el presupuesto de subrequests no inventa campos de cuota');
}

console.log('PASS  motor: presupuesto de subrequests por plan (16 → 966) y barrido completo en una pasada');

// 8) Presupuesto de TIEMPO de la pasada de fondo (2026-12-06): la que lanza una lectura con
//    `ctx.waitUntil` muere 30 s después de responder, así que va acotada por reloj y lo que no cabe
//    se APLAZA con su causa. Cinco runs de producción (15:20–15:43Z) murieron a los 18–22 s con las
//    40 fuentes en `queued` y el embudo en «—»: la fila se quedaba `running` y nadie sabía dónde.
{
  const realFetch = globalThis.fetch;
  const realNow = Date.now;
  let pedidas = 0;
  // Reloj que avanza 100 ms en cada lectura: el presupuesto de 50 ms se agota en la primera vuelta y
  // la prueba no depende de que el bucle tarde más de un milisegundo en arrancar.
  let reloj = realNow();
  Date.now = () => (reloj += 100);
  globalThis.fetch = async () => { pedidas += 1; throw new Error('ninguna fuente debe pedirse con el reloj agotado'); };
  try {
    const db = fakeDb();
    const result = await t.runCollection({ DB: db, MAX_SUBREQUESTS: '1000' }, true, { timeBudgetMs: 50 });
    const aplazadas = result.sources.filter(s => s.status === 'deferred');
    assert.equal(aplazadas.length, t.SOURCES.length, 'lo que no se pudo empezar queda aplazado, no en queued');
    assert.match(aplazadas[0].warning, /pasada de fondo/, 'cada aplazada dice por qué');
    assert.equal(pedidas, 0, 'sin tiempo no se pide ni una fuente');
    assert.equal(result.subrequests.spent, 0, 'ni una petición gastada');
    const final = db.log.filter(e => e.kind === 'run' && /UPDATE collection_runs SET status=\?/.test(e.sql));
    assert.equal(final.length, 1, 'el run se cierra: no deja la fila en `running` para siempre');
    assert.equal(final[0].args[0], 'completed', 'cierra como completed, con lo aplazado declarado en el estado');
  } finally { globalThis.fetch = realFetch; Date.now = realNow; }
}

// 9) Lo aplazado NO espera las 6 h del intervalo: la siguiente lectura lo retoma (va primero en
//    `planRun`). Solo una pasada sin cola deja la ventana cerrada.
{
  const nowIso = new Date().toISOString();
  const run = sources => ({ id: 'run-x', day: '2026-12-06', status: 'completed', created_at: nowIso, completed_at: nowIso, sources: JSON.stringify(sources) });
  // Solo `deferred` es cola: un run `completed` deja cada fuente en completed/failed/deferred, así que
  // `truncated` y `queued` eran casos que no podían darse (se quitaron el 2026-12-06).
  assert.equal(t.hasPendingSources(JSON.stringify([{ code: 'a', status: 'deferred' }])), true);
  assert.equal(t.hasPendingSources(JSON.stringify([{ code: 'a', status: 'completed' }, { code: 'b', status: 'failed' }])), false);
  assert.equal(t.hasPendingSources(JSON.stringify([{ code: 'a', status: 'truncated' }])), false, 'truncated no llega aquí: el run no está completed');
  assert.equal(t.hasPendingSources('no es json'), false, 'un estado ilegible no bloquea la recogida');

  const realFetch = globalThis.fetch;
  globalThis.fetch = async () => new Response('', { status: 200 });
  try {
    const limpio = await t.runCollection({ DB: fakeDb({ run: run([{ code: 'a', status: 'completed' }]) }) }, false);
    assert.equal(limpio.skipped, true, 'sin cola, la recogida reciente manda y no se repite');
    const conCola = await t.runCollection({ DB: fakeDb({ run: run([{ code: 'a', status: 'deferred' }]) }), MAX_SUBREQUESTS: '1000' }, false);
    assert.notEqual(conCola.skipped, true, 'con fuentes aplazadas la pasada nueva sí corre');
    // Con reloj (pasada de fondo) hay un suelo de 10 min: cada pasada deja cola a propósito, así que
    // sin él cada lectura abriría una y pagaría sus escrituras.
    const fondo = { timeBudgetMs: 12000, maxSources: 2 };
    const pegada = await t.runCollection({ DB: fakeDb({ run: run([{ code: 'a', status: 'deferred' }]) }), MAX_SUBREQUESTS: '1000' }, false, fondo);
    assert.equal(pegada.skipped, true, 'una pasada de fondo recién hecha no se repite');
    assert.equal(pegada.reason, 'background_gap');
    const viejo = { id: 'run-viejo', day: '2026-12-06', status: 'completed', created_at: new Date(Date.now() - 11 * 60_000).toISOString(), completed_at: new Date(Date.now() - 11 * 60_000).toISOString(), sources: JSON.stringify([{ code: 'a', status: 'deferred' }]) };
    const pasada = await t.runCollection({ DB: fakeDb({ run: viejo }), MAX_SUBREQUESTS: '1000' }, false, fondo);
    assert.notEqual(pasada.skipped, true, 'pasados los 10 minutos, la cola vuelve a moverse');
  } finally { globalThis.fetch = realFetch; }
}

console.log('PASS  presupuesto: subrequests por pasada, aplazadas declaradas, y tope de tiempo de la pasada de fondo');
