// Code review fase 4 del motor: cinco hallazgos con su regresión.
//   1. `/api/collect` no puede lanzar dos pasadas concurrentes: el lease se respeta también con
//      `force` y el INSERT del run es un claim atómico (`WHERE NOT EXISTS`), no un check-then-insert.
//   2. `fetchCost` declara los reintentos: Freelancer reintenta búsquedas y detalles, y las fuentes
//      de una petición con `{ retry: 1 }` (Jobicy, Remotive, WorkingNomads, Jobspresso) cuestan 2.
//   3. JobToday ciudades no devuelve un cero falso si todas las ciudades caen; si falla una parte,
//      conserva el resto y declara la nota con las que fallaron.
//   4. Los extractores sin filtro de rol descartan el ruido antes de escribir y lo cuentan por motivo.
//   5. Fechas inválidas: `safeIso` y los extractores devuelven `posted_at: null` en vez de lanzar.
// Sin red ni Cloudflare: D1 y `fetch` son stubs.
// Uso: node --experimental-strip-types tests/engine/reviewfase4.mjs
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-review-fase4-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const workerModule = await import(pathToFileURL(stage).href);
const worker = workerModule.default;
const t = workerModule.__test;
const realFetch = globalThis.fetch;

const json = (body, status = 200, headers = {}) => new Response(JSON.stringify(body), {
  status, headers: { 'content-type': 'application/json', ...headers },
});
const withFetch = async (impl, fn) => {
  globalThis.fetch = impl;
  try { return await fn(); } finally { globalThis.fetch = realFetch; }
};

// D1 mínimo para `POST /api/collect`: permite sembrar un run en curso y decidir qué devuelve el
// INSERT del claim. El resto de lecturas de cuota devuelve ceros, como el resto de pruebas.
function collectDb({ running = null, claimChanges = 1 } = {}) {
  const log = [];
  const statement = sql => {
    const stmt = {
      sql, args: [],
      bind(...args) { stmt.args = args; return stmt; },
      async all() {
        log.push({ kind: 'all', sql, args: stmt.args });
        return { results: [] };
      },
      async first() {
        log.push({ kind: 'first', sql, args: stmt.args });
        if (/FROM collection_runs/.test(sql) && /status='running'/.test(sql)) return running;
        return null;
      },
      async run() {
        log.push({ kind: 'run', sql, args: stmt.args });
        if (/^ALTER/i.test(sql)) throw new Error('duplicate column name');
        if (/INSERT INTO collection_runs/.test(sql)) return { meta: { changes: claimChanges } };
        if (/^(CREATE|ALTER|INSERT OR IGNORE INTO schema_version)/i.test(sql)) return { meta: { changes: 0 } };
        return { meta: { changes: 1 } };
      },
    };
    return stmt;
  };
  return {
    log,
    prepare: statement,
    async batch(stmts) {
      return stmts.map(s => {
        log.push({ kind: 'batch', sql: s.sql, args: s.args });
        if (/AS writes FROM write_ledger/.test(s.sql)) return { results: [{ writes: 0 }] };
        if (/SELECT writes FROM write_ledger/.test(s.sql)) return { results: [{ writes: 0 }] };
        if (/count\(\*\)/i.test(s.sql)) return { results: [{ n: 0 }] };
        return { results: [], meta: { changes: 1 } };
      });
    },
  };
}

const postCollect = async (db, limit = '1000') => {
  const response = await worker.fetch(
    new Request('https://engine.test/api/collect', { method: 'POST', headers: { 'X-Collect-Token': 'tok' } }),
    { DB: db, COLLECT_TOKEN: 'tok', SUBREQUEST_LIMIT: limit, MAX_SUBREQUESTS: limit },
    {},
  );
  return { status: response.status, body: await response.json() };
};

// 1) Doble pasada concurrente de `/api/collect`.
{
  // 1a) Ya hay un run con latido dentro del lease: `force` NO lo salta y no se pide ni una fuente.
  const nowIso = new Date().toISOString().replace('Z', '+00:00');
  const live = { id: 'run-vivo', day: '2026-12-20', status: 'running', created_at: nowIso, heartbeat_at: nowIso, sources: '[]' };
  const db = collectDb({ running: live });
  let fetches = 0;
  const { status, body } = await withFetch(async () => { fetches += 1; return json({}); }, () => postCollect(db));
  assert.equal(status, 200);
  assert.equal(body.skipped, true, '/api/collect con una pasada viva se omite');
  assert.equal(body.in_flight, 'run-vivo');
  assert.equal(fetches, 0, 'no se gasta ni una petición si otra pasada está en curso');
  assert.equal(db.log.filter(e => /INSERT INTO collection_runs/.test(e.sql)).length, 0, 'no se inserta un segundo run');

  // 1b) Carrera: la lectura previa no veía nadie, pero el INSERT atómico pierde el claim.
  const raceDb = collectDb({ running: null, claimChanges: 0 });
  let raceFetches = 0;
  const race = await withFetch(async () => { raceFetches += 1; return json({}); }, () => postCollect(raceDb));
  assert.equal(race.status, 200);
  assert.equal(race.body.skipped, true, 'si el claim atómico no inserta, la pasada no arranca');
  assert.equal(raceFetches, 0);
  const insert = raceDb.log.find(e => /INSERT INTO collection_runs/.test(e.sql));
  assert.ok(insert, 'el claim se intenta');
  assert.match(insert.sql, /WHERE NOT EXISTS/, 'el claim es atómico en el INSERT, no un check-then-insert');
  assert.equal(raceDb.log.filter(e => /^UPDATE collection_runs SET status=/.test(String(e.sql).trim())).length, 0,
    'una pasada que no ganó el claim no cierra el run de otra');

  // 1c) El INSERT entró pero su respuesta se perdió y el reintento no añade fila: la fila viva es la nuestra y la pasada sigue.
  const ownDb = collectDb({ running: null, claimChanges: 0 });
  const prepare = ownDb.prepare;
  ownDb.prepare = sql => {
    const stmt = prepare(sql);
    if (/^SELECT id FROM collection_runs/.test(sql)) stmt.first = async () => ({ id: ownDb.log.find(e => /INSERT INTO collection_runs/.test(e.sql)).args[0] });
    return stmt;
  };
  let ownFetches = 0;
  const own = await withFetch(async () => { ownFetches += 1; return new Response('gone', { status: 410 }); }, () => postCollect(ownDb, '6'));
  assert.notEqual(own.body.skipped, true, 'una pasada no se bloquea a sí misma');
  assert.ok(ownFetches > 0, 'y pide sus fuentes');
}

// 2) `fetchCost` cuenta los reintentos de verdad.
{
  assert.equal(t.fetchCost({ kind: 'freelancer', terms: true, termsPerRun: 2 }), 20,
    'Freelancer: 2 búsquedas × 2 intentos + 8 detalles × 2 intentos');
  assert.equal(t.fetchCost({ kind: 'freelancer', terms: true, termsPerRun: 1, detailBudget: 0 }), 2,
    'Freelancer con un término y sin detalles declara sus dos intentos');
  for (const kind of ['jobicy', 'remotive', 'workingnomads', 'jobspresso']) {
    assert.equal(t.fetchCost({ kind }), 2, `${kind}: una petición con reintento cuesta 2`);
  }
  assert.equal(t.fetchCost(t.SOURCES.find(s => s.code === 'jobicy-marketing')), 2, 'Jobicy activa declara su reintento');

  // 2a) Jobicy: un 429 consume el reintento; lo gastado (2) cabe en lo declarado (2).
  let jobicyCalls = 0;
  const jobicyRows = await withFetch(async () => {
    jobicyCalls += 1;
    return jobicyCalls === 1
      ? json({ detail: 'slow down' }, 429, { 'retry-after': '0' })
      : json({ jobs: [] });
  }, () => { t.resetExtractFiltered(); return t.sourceJobicy({ code: 'jobicy-prueba' }); });
  assert.equal(jobicyCalls, 2, 'el 429 se reintenta una vez');
  assert.equal(jobicyRows.length, 0);
  assert.ok(jobicyCalls <= t.fetchCost({ kind: 'jobicy' }), 'el coste declarado cubre el reintento');

  // 2b) Freelancer: el 429 de la búsqueda consume el segundo intento; lo gastado cabe en lo declarado.
  let freelancerCalls = 0;
  const freelancerSource = { kind: 'freelancer', code: 'freelancer-prueba', terms: true, termsPerRun: 1, termsList: ['closer'], detailBudget: 0 };
  const freelancerRows = await withFetch(async () => {
    freelancerCalls += 1;
    return freelancerCalls === 1
      ? json({ detail: 'slow down' }, 429, { 'retry-after': '0' })
      : json({ result: { projects: [] } });
  }, () => t.sourceFreelancer(freelancerSource));
  assert.equal(freelancerCalls, 2, 'la búsqueda de Freelancer se reintenta una vez');
  assert.equal(freelancerRows.length, 0);
  assert.equal(freelancerCalls, t.fetchCost(freelancerSource), 'lo declarado cubre los dos intentos');
}

// 3) JobToday ciudades: un fallo total se declara caído; uno parcial se conserva y se anota.
const jobTodayHtml = rows => `<html><script id="__NEXT_DATA__" type="application/json">${JSON.stringify({
  props: { pageProps: { feed: { sections: [{ items: rows.map(payload => ({ payload })) }] } } },
})}</script></html>`;
const jobTodayRow = (key, role, extra = {}) => ({
  key, role, companyName: 'Acme', address: 'Madrid', canonicalUrl: `/empleo/${key}`,
  description: 'Buscamos closer de ventas para cerrar demos en español.', createDate: 1765000000000, ...extra,
});
{
  // 3a) Todas las ciudades caen: error con la causa, no un [] que parezca «no había ofertas».
  let calls = 0;
  await withFetch(async () => { calls += 1; return new Response('gone', { status: 410 }); }, async () => {
    await assert.rejects(
      () => t.sourceJobTodayCities({ code: 'jobtoday-ciudades', paths: ['una', 'otra', 'tercera'] }),
      /ninguna ciudad respondió \(una: HTTP 410\)/,
    );
  });
  assert.equal(calls, 3, 'se intentan todas las ciudades antes de declarar la caída total');

  // 3b) Falla una ciudad, la otra responde: se queda lo bueno, se filtra el ruido y se declara la nota.
  const html = jobTodayHtml([
    jobTodayRow('ok-1', 'Closer de ventas'),
    jobTodayRow('ruido-1', 'Recepcionista'),
  ]);
  t.resetExtractFiltered();
  t.resetSourceNotes();
  const rows = await withFetch(async url => (
    String(url).includes('/trabajos-buena') ? new Response(html, { status: 200 }) : new Response('gone', { status: 410 })
  ), () => t.sourceJobTodayCities({ code: 'jobtoday-ciudades', paths: ['caida', 'buena'] }));
  assert.equal(rows.length, 1, 'la ciudad sana entrega su oferta');
  assert.equal(rows[0].external_id, 'ok-1');
  assert.equal(t.filteredByReasonOf('jobtoday-ciudades').sin_palabra_de_rol, 1, 'el ruido de rol se cuenta');
  assert.match(String(t.noteOf('jobtoday-ciudades')), /1 de 2 ciudades fallaron/, 'el fallo parcial no se calla');

  // 3c) Falla una ciudad y la que responde no trae ofertas: el hueco no se convierte en un cero.
  await withFetch(async url => (
    String(url).includes('/trabajos-vacia') ? new Response(jobTodayHtml([]), { status: 200 }) : new Response('gone', { status: 410 })
  ), async () => {
    await assert.rejects(
      () => t.sourceJobTodayCities({ code: 'jobtoday-ciudades', paths: ['caida', 'vacia'] }),
      /1 de 2 ciudades fallaron y las demás no dieron ofertas \(caida: HTTP 410\)/,
    );
  });

  // 3d) La sana responde y nada es del perfil: la fuente funciona, así que se anota el fallo y no se declara caída.
  t.resetSourceNotes();
  const noise = jobTodayHtml([jobTodayRow('ruido-2', 'Recepcionista')]);
  const none = await withFetch(async url => (
    String(url).includes('/trabajos-ruido') ? new Response(noise, { status: 200 }) : new Response('gone', { status: 410 })
  ), () => t.sourceJobTodayCities({ code: 'jobtoday-ciudades', paths: ['caida', 'ruido'] }));
  assert.deepEqual(none, []);
  assert.match(String(t.noteOf('jobtoday-ciudades')), /1 de 2 ciudades fallaron/);
}

// 4) Filtro de rol en los extractores que no lo tenían.
const ROLE_CHECK = [
  {
    code: 'jtd', name: 'JobToday', async run() {
      const rows = await t.sourceJobToday({ code: 'jtd', slug: 'ventas' });
      return { rows, filtered: { sin_palabra_de_rol: 1 } };
    },
    html: jobTodayHtml([jobTodayRow('jt-1', 'Closer de ventas'), jobTodayRow('jt-2', 'Recepcionista')]),
    body: null,
  },
  {
    code: 'gh', name: 'Greenhouse', async run() {
      const rows = await t.sourceGreenhouse({ code: 'gh', name: 'X · Greenhouse', slug: 'x' });
      return { rows, filtered: { no_comercial: 1 } };
    },
    body: { jobs: [
      { id: 1, title: 'Asesor comercial', location: { name: 'Madrid' }, absolute_url: 'https://x.test/gh1', updated_at: '2026-12-01T10:00:00Z' },
      { id: 2, title: 'Java Engineer', location: { name: 'Madrid' }, absolute_url: 'https://x.test/gh2', updated_at: '2026-12-01T10:00:00Z' },
    ] },
  },
  {
    code: 'ash', name: 'Ashby', async run() {
      const rows = await t.sourceAshby({ code: 'ash', name: 'X · Ashby', slug: 'x' });
      return { rows, filtered: { no_comercial: 1 } };
    },
    body: { jobs: [
      { id: 'a1', title: 'Closer de ventas', jobUrl: 'https://x.test/a1', location: 'Madrid', publishedAt: '2026-12-01T10:00:00Z' },
      { id: 'a2', title: 'Java Engineer', jobUrl: 'https://x.test/a2', location: 'Madrid', publishedAt: '2026-12-01T10:00:00Z' },
    ] },
  },
  {
    code: 'rec', name: 'Recruitee', async run() {
      const rows = await t.sourceRecruitee({ code: 'rec', name: 'X · Recruitee', slug: 'x' });
      return { rows, filtered: { sin_palabra_de_rol: 1 } };
    },
    body: { offers: [
      { id: 1, title: 'Closer de ventas', careers_url: 'https://x.test/r1', location: 'Madrid', published_at: '2026-12-01T10:00:00Z' },
      { id: 2, title: 'Recepcionista', careers_url: 'https://x.test/r2', location: 'Madrid', published_at: '2026-12-01T10:00:00Z' },
    ] },
  },
  {
    code: 'tt', name: 'Teamtailor RSS', async run() {
      const rows = await t.sourceTeamtailorRss({ code: 'tt', name: 'X · Teamtailor', slug: 'x' });
      return { rows, filtered: { no_comercial: 1 } };
    },
    xml: `<rss><channel>
      <item><title>Closer de ventas</title><link>https://x.test/tt1</link><pubDate>Wed, 05 Nov 2026 08:00:00 +0000</pubDate><description>cierre</description></item>
      <item><title>Java Engineer</title><link>https://x.test/tt2</link><pubDate>Wed, 05 Nov 2026 08:00:00 +0000</pubDate><description>backend</description></item>
    </channel></rss>`,
  },
  {
    code: 'rss', name: 'RSS', async run() {
      const rows = await t.sourceRss({ code: 'rss', slug: 'https://x.test/feed' });
      return { rows, filtered: { no_comercial: 1 } };
    },
    xml: `<rss><channel>
      <item><title>Closer de ventas</title><link>https://x.test/rss1</link><pubDate>Wed, 05 Nov 2026 08:00:00 +0000</pubDate><description>cierre</description></item>
      <item><title>Java Engineer</title><link>https://x.test/rss2</link><pubDate>Wed, 05 Nov 2026 08:00:00 +0000</pubDate><description>backend</description></item>
    </channel></rss>`,
  },
  {
    code: 'gob', name: 'Get on Board', async run() {
      const rows = await t.sourceGetOnBoard({ code: 'gob' });
      return { rows, filtered: { sin_palabra_de_rol: 1 } };
    },
    body: { data: [
      { id: 1, attributes: { title: 'Closer de ventas', published_at: 1765000000, countries: ['Spain'] }, links: { public_url: 'https://x.test/gob1' } },
      { id: 2, attributes: { title: 'Recepcionista', published_at: 1765000000, countries: ['Spain'] }, links: { public_url: 'https://x.test/gob2' } },
    ], meta: { total_pages: 1 } },
  },
  {
    code: 'rok', name: 'RemoteOK', async run() {
      const rows = await t.sourceRemoteOk({ code: 'rok' });
      return { rows, filtered: { no_comercial: 1 } };
    },
    body: [
      { legal: 'aviso' },
      { id: 'r1', position: 'Closer de ventas', url: 'https://x.test/rok1', date: '2026-12-01T10:00:00Z', company: 'Acme' },
      { id: 'r2', position: 'Java Engineer', url: 'https://x.test/rok2', date: '2026-12-01T10:00:00Z', company: 'Acme' },
    ],
  },
  {
    code: 'arb', name: 'Arbeitnow', async run() {
      const rows = await t.sourceArbeitnow({ code: 'arb' });
      return { rows, filtered: { sin_palabra_de_rol: 1 } };
    },
    body: { data: [
      { slug: 'ar1', title: 'Closer de ventas', url: 'https://x.test/ar1', created_at: 1765000000, company_name: 'Acme' },
      { slug: 'ar2', title: 'Recepcionista', url: 'https://x.test/ar2', created_at: 1765000000, company_name: 'Acme' },
    ] },
  },
];

for (const item of ROLE_CHECK) {
  t.resetExtractFiltered();
  t.resetSourceNotes();
  const impl = async () => item.html
    ? new Response(item.html, { status: 200 })
    : item.xml
      ? new Response(item.xml, { status: 200 })
      : json(item.body);
  const { rows, filtered } = await withFetch(impl, item.run);
  assert.equal(rows.length, 1, `${item.name}: entra solo la oferta del perfil`);
  assert.deepEqual(t.filteredByReasonOf(item.code), filtered, `${item.name}: el ruido queda contado por motivo`);
}

// 5) Fechas inválidas: nunca lanzan, el campo queda en null y el resto de la oferta se conserva.
{
  assert.equal(t.safeIso('2026-12-01T10:00:00Z'), '2026-12-01T10:00:00.000Z');
  assert.equal(t.safeIso(1765000000, { seconds: true }), new Date(1765000000 * 1000).toISOString());
  assert.equal(t.safeIso('no-es-fecha'), null);
  assert.equal(t.safeIso(''), null);
  assert.equal(t.safeIso(null), null);
  assert.equal(t.safeIso(NaN), null);
  assert.equal(t.safeIso(1e20), null, 'una fecha fuera de rango tampoco rompe');

  const validIso = '2026-12-01T10:00:00.000Z';
  const invalidCases = [
    {
      name: 'JobToday', async run() {
        const rows = await t.sourceJobToday({ code: 'jt-date', slug: 'ventas' });
        return rows;
      },
      respond: () => new Response(jobTodayHtml([jobTodayRow('d1', 'Closer de ventas', { createDate: 'no-es-fecha' })]), { status: 200 }),
    },
    {
      name: 'JobToday ciudades', async run() {
        const rows = await t.sourceJobTodayCities({ code: 'jtc-date', paths: ['x'] });
        return rows;
      },
      respond: () => new Response(jobTodayHtml([jobTodayRow('d2', 'Closer de ventas', { createDate: null, postedSecondsAgo: 'no-es-fecha' })]), { status: 200 }),
    },
    {
      name: 'Greenhouse', async run() {
        const rows = await t.sourceGreenhouse({ code: 'gh-date', name: 'X · Greenhouse', slug: 'x' });
        return rows;
      },
      respond: () => json({ jobs: [{ id: 1, title: 'Closer de ventas', location: { name: 'Madrid' }, absolute_url: 'https://x.test/g1', updated_at: 'no-es-fecha' }] }),
    },
    {
      name: 'Ashby', async run() {
        const rows = await t.sourceAshby({ code: 'ash-date', name: 'X · Ashby', slug: 'x' });
        return rows;
      },
      respond: () => json({ jobs: [{ id: 'a1', title: 'Closer de ventas', jobUrl: 'https://x.test/a1', location: 'Madrid', publishedAt: 'no-es-fecha' }] }),
    },
    {
      name: 'Recruitee', async run() {
        const rows = await t.sourceRecruitee({ code: 'rec-date', name: 'X · Recruitee', slug: 'x' });
        return rows;
      },
      respond: () => json({ offers: [{ id: 1, title: 'Closer de ventas', careers_url: 'https://x.test/r1', location: 'Madrid', published_at: 'no-es-fecha' }] }),
    },
    {
      name: 'Teamtailor RSS', async run() {
        const rows = await t.sourceTeamtailorRss({ code: 'tt-date', name: 'X · Teamtailor', slug: 'x' });
        return rows;
      },
      respond: () => new Response('<rss><channel><item><title>Closer de ventas</title><link>https://x.test/tt1</link><pubDate>no-es-fecha</pubDate><description>cierre</description></item></channel></rss>', { status: 200 }),
    },
    {
      name: 'RSS', async run() {
        const rows = await t.sourceRss({ code: 'rss-date', slug: 'https://x.test/feed' });
        return rows;
      },
      respond: () => new Response('<rss><channel><item><title>Closer de ventas</title><link>https://x.test/rss1</link><pubDate>no-es-fecha</pubDate><description>cierre</description></item></channel></rss>', { status: 200 }),
    },
    {
      name: 'Himalayas búsqueda', async run() {
        const rows = await t.sourceHimalayas({ code: 'him-date', termsPerRun: 1 });
        return rows;
      },
      respond: () => json({ jobs: [{ id: 'h1', title: 'Closer de ventas', applicationLink: 'https://x.test/h1', companyName: 'Acme', publishedDate: 'no-es-fecha' }] }),
    },
    {
      name: 'Get on Board', async run() {
        const rows = await t.sourceGetOnBoard({ code: 'gob-date' });
        return rows;
      },
      respond: () => json({ data: [{ id: 1, attributes: { title: 'Closer de ventas', published_at: 'no-es-fecha', countries: ['Spain'] }, links: { public_url: 'https://x.test/gob1' } }], meta: { total_pages: 1 } }),
    },
    {
      name: 'RemotoJOB', async run() {
        const rows = await t.sourceRemotojob({ code: 'rem-date', termsList: ['closer'], termsPerRun: 1 });
        return rows;
      },
      respond: () => new Response('<rss><channel><item><title>Closer de ventas</title><link>https://x.test/rem1</link><pubDate>no-es-fecha</pubDate><description>cierre</description></item></channel></rss>', { status: 200 }),
    },
    {
      name: 'Freelancer', async run() {
        const rows = await t.sourceFreelancer({ code: 'fl-date', terms: true, termsPerRun: 1, termsList: ['closer'], detailBudget: 0 });
        return rows;
      },
      respond: () => json({ result: { projects: [{ id: 9, title: 'Closer de ventas', seo_url: 'sales/x', preview_description: 'Buscamos closer de ventas en español.', time_submitted: 'no-es-fecha', location: { country: { name: 'Spain' } } }] } }),
    },
    {
      name: 'Jobgether', async run() {
        const rows = await t.sourceJobgether({ code: 'jg-date', termsList: ['closer'], termsPerRun: 1, detailBudget: 0 });
        return rows;
      },
      respond: () => json({ jobs: [{ id: 'jg1', title: 'Closer de ventas', url: 'https://x.test/jg1', postedAt: 'no-es-fecha', location: 'España' }], pagination: { hasMore: false } }),
    },
    {
      name: 'Remotive', async run() {
        const rows = await t.sourceRemotive({ code: 'rm-date' });
        return rows;
      },
      respond: () => json({ jobs: [{ id: 1, title: 'Closer de ventas', company_name: 'Acme', candidate_required_location: 'Spain', url: 'https://x.test/rm1', publication_date: 'no-es-fecha' }] }),
    },
    {
      name: 'Jobicy', async run() {
        const rows = await t.sourceJobicy({ code: 'jcy-date' });
        return rows;
      },
      respond: () => json({ jobs: [{ id: 10, jobTitle: 'Closer de ventas', companyName: 'Acme', jobGeo: 'Spain', url: 'https://x.test/jcy1', pubDate: 'no-es-fecha' }] }),
    },
    {
      name: 'WorkingNomads', async run() {
        const rows = await t.sourceWorkingNomads({ code: 'wn-date' });
        return rows;
      },
      respond: () => json([{ url: 'https://x.test/wn1', title: 'Closer de ventas', company_name: 'Acme', location: 'Remoto', pub_date: 'no-es-fecha' }]),
    },
    {
      name: 'RemoteOK', async run() {
        const rows = await t.sourceRemoteOk({ code: 'rok-date' });
        return rows;
      },
      respond: () => json([{ legal: 'aviso' }, { id: 'r1', position: 'Closer de ventas', url: 'https://x.test/rok1', date: 'no-es-fecha', company: 'Acme' }]),
    },
    {
      name: 'Arbeitnow', async run() {
        const rows = await t.sourceArbeitnow({ code: 'arb-date' });
        return rows;
      },
      respond: () => json({ data: [{ slug: 'ar1', title: 'Closer de ventas', url: 'https://x.test/ar1', created_at: 'no-es-fecha', company_name: 'Acme' }] }),
    },
    {
      name: 'Openradar', async run() {
        const rows = await t.sourceOpenradar({ code: 'or-date', termsPerRun: 1 });
        return rows;
      },
      respond: () => json([{ id: 'or1', title: 'Closer de ventas', url: 'https://x.test/or1', publishedAt: 'no-es-fecha', text: 'Buscamos closer de ventas en español.' }]),
    },
    {
      name: 'Workable', async run() {
        t.resetWorkableCooldown();
        const rows = await t.sourceWorkable({ code: 'wk-date', termsList: ['closer'], termsPerRun: 1, locations: ['Spain'] });
        return rows;
      },
      respond: () => json({ jobs: [{ id: 'w1', title: 'Closer de ventas', url: 'https://x.test/wk1', created: 'no-es-fecha', company: { title: 'Acme' }, location: { city: 'Madrid', countryName: 'Spain' } }] }),
    },
    {
      name: 'SmartRecruiters', async run() {
        const rows = await t.sourceSmartRecruiters({ code: 'sr-date', termsList: ['comercial'], termsPerRun: 1, detailBudget: 1 });
        return rows;
      },
      respond: url => String(url).includes('/sr-jobs/search')
        ? json({ content: [{ id: 's1', name: 'Closer de ventas', releasedDate: 'no-es-fecha', location: { city: 'Madrid', country: 'ES' }, actions: { details: 'https://x.test/sr1' }, applyUrl: 'https://x.test/sr1' }] })
        : json({ jobAd: { sections: { jobDescription: { text: 'Buscamos closer de ventas en español.' } } } }),
    },
    {
      name: 'Jobspresso', async run() {
        const rows = await t.sourceJobspresso({ code: 'jp-date', slug: 'https://x.test/feed' });
        return rows;
      },
      respond: () => new Response('<rss><channel><item><title>Closer de ventas</title><link>https://x.test/jp1</link><pubDate>no-es-fecha</pubDate><description>cierre</description></item></channel></rss>', { status: 200 }),
    },
  ];

  for (const item of invalidCases) {
    t.resetExtractFiltered();
    t.resetSourceNotes();
    const rows = await withFetch(async url => item.respond(url), item.run);
    assert.equal(rows.length, 1, `${item.name}: la oferta con fecha inválida no se pierde ni rompe la fuente`);
    assert.equal(rows[0].payload.posted_at, null, `${item.name}: fecha inválida queda en null`);
  }
  // Y una fecha válida sigue saliendo normalizada.
  const okRows = await withFetch(async () => json({ jobs: [{ id: 1, title: 'Asesor comercial', location: { name: 'Madrid' }, absolute_url: 'https://x.test/g1', updated_at: '2026-12-01T10:00:00Z' }] }),
    () => t.sourceGreenhouse({ code: 'gh-ok', name: 'X · Greenhouse', slug: 'x' }));
  assert.equal(okRows[0].payload.posted_at, validIso);

  // `createDate: 0` es un hueco, no el 1 de enero de 1970: se usa la antigüedad relativa.
  const zeroRows = await withFetch(
    async () => new Response(jobTodayHtml([jobTodayRow('d-zero', 'Closer de ventas', { createDate: 0, postedSecondsAgo: 60 })]), { status: 200 }),
    () => t.sourceJobToday({ code: 'jt-zero', slug: 'ventas' }),
  );
  assert.equal(zeroRows.length, 1);
  assert.ok(zeroRows[0].payload.posted_at);
  assert.notEqual(zeroRows[0].payload.posted_at, '1970-01-01T00:00:00.000Z', 'createDate 0 no se toma como fecha real');
}

console.log('PASS  review fase 4: claim atómico de /api/collect, coste con reintentos, JobToday ciudades honesto, filtro de rol y fechas seguras');
