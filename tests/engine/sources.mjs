// Fuentes del motor: la lista no se duplica, el 429 se reintenta sin comerse el presupuesto (FreeHire
// con `Retry-After`, 2 s entre búsquedas y dos reintentos) y los extractores leen lo que la API
// devuelve DE VERDAD (respuesta recortada, no inventada).
// Uso: node --experimental-strip-types tests/engine/sources.mjs
// Sin red: `fetch` se sustituye por los casos de abajo.
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const workerPath = fileURLToPath(new URL('../../sites/engine/worker.js', import.meta.url));
const stage = join(mkdtempSync(join(tmpdir(), 'wdc-engine-sources-')), 'worker.mjs');
copyFileSync(workerPath, stage);
const worker = await import(pathToFileURL(stage).href);
const { SOURCES, fetchCost, planRun, subrequestLimits, sourceFreehire, sourceFreelancer, sourceJobgether, sourceRemotive, sourceJobicy, sourceWorkingNomads, sourceJobspresso, parseRetryAfter, noteOf, resetSourceNotes, resetExtractFiltered, filteredOf } = worker.__test;

// Respuesta real de https://www.freelancer.com/api/projects/0.1/projects/active/ (2026-11-08),
// recortada a los campos que usa el extractor. El segundo proyecto es el ruido típico de la
// búsqueda por término: no es del perfil y tiene que quedar filtrado ANTES de escribir.
const FREELANCER_OK = {
  result: {
    projects: [
      {
        id: 40808935, title: 'Closer comercial remoto (España)', seo_url: 'sales/Closer-comercial-remoto',
        type: 'fixed', currency: { code: 'USD' }, budget: { minimum: 250, maximum: 750 },
        time_submitted: 1794168736, preview_description: 'Buscamos un closer para cerrar demos',
        jobs: [{ name: 'Sales' }], location: { country: { name: 'Spain' } },
      },
      {
        id: 40777001, title: 'WordPress website redesign', seo_url: 'websites/WordPress-website-redesign',
        type: 'fixed', currency: { code: 'USD' }, budget: { minimum: 100, maximum: 300 },
        time_submitted: 1794100000, jobs: [{ name: 'WordPress' }],
      },
    ],
  },
};

const realFetch = globalThis.fetch;
const respond = (status, body) => new Response(body === undefined ? '' : JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });

try {
  // 1) Lista sana: códigos únicos (un código repetido recorre el mismo board dos veces y gasta un
  //    subrequest en vano) y coste declarado por fuente, que es lo que reparte el presupuesto.
  {
    const codes = SOURCES.map(s => s.code);
    assert.equal(new Set(codes).size, codes.length, 'códigos de fuente únicos');
    for (const s of SOURCES) assert.ok(fetchCost(s) >= 1, `${s.code} declara al menos un fetch`);
    const limits = subrequestLimits({});
    // `planRun` recibe el TECHO efectivo (`max`) y calcula el presupuesto restando el colchón de D1.
    const plan = planRun(SOURCES, JSON.stringify([{ code: 'jobtoday', status: 'deferred' }]), '2026-11-08', limits.max, limits.ceiling);
    assert.equal(plan.budget, 16, 'sin variables, el presupuesto sigue siendo el del plan gratuito');
    assert.deepEqual(plan.resumed, ['jobtoday'], 'lo que no se midió se declara en `resumed`');
    assert.equal(plan.ordered.length, SOURCES.length, 'y la pasada conserva las 40 fuentes');
    const total = SOURCES.reduce((n, s) => n + fetchCost(s), 0);
    assert.ok(total > plan.budget, 'con el plan gratuito no caben todas: se aplazan, no se rompen');
    assert.ok(SOURCES.some(s => s.code === 'freelancer-closer'), 'el conector de encargos está en la lista');
  }

  // 2) Un 429 no es una fuente caída: se reintenta UNA vez y lo que venga después se ingiere.
  {
    resetExtractFiltered();
    // Se cuentan solo las BÚSQUEDAS: desde 2026-12-07 el conector paga además un detalle por las
    // candidatas con título español y cuerpo corto, y eso no es un reintento del 429.
    let calls = 0;
    globalThis.fetch = async url => {
      if (!String(url).includes('/projects/active/')) return respond(200, FREELANCER_OK);
      calls++;
      if (calls === 1) return respond(429, { detail: 'slow down' });
      return respond(200, FREELANCER_OK);
    };
    const got = await sourceFreelancer({ code: 'freelancer-closer', termsPerRun: 1 });
    assert.equal(calls, 2, 'un reintento tras el 429');
    assert.equal(got.length, 1, 'solo el proyecto del perfil');
    const [candidate] = got;
    assert.equal(candidate.payload.title, 'Closer comercial remoto (España)');
    assert.equal(candidate.payload.url, 'https://www.freelancer.com/projects/sales/Closer-comercial-remoto');
    assert.equal(candidate.payload.salary, null, 'un presupuesto de encargo no se disfraza de salario');
    assert.equal(candidate.payload.raw.engagement, 'freelance');
    assert.equal(candidate.payload.raw.budget.minimum, 250, 'el presupuesto queda en raw, sin perderlo');
    assert.equal(candidate.payload.posted_at, new Date(1794168736 * 1000).toISOString());
    assert.ok(filteredOf('freelancer-closer') >= 1, 'el ruido se cuenta, no se esconde');
  }

  // 3) Si el 429 persiste, la fuente se declara caída con su código —y con UN reintento, no una
  //    tormenta de peticiones que se come el presupuesto de las demás fuentes.
  {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return respond(429, { detail: 'slow down' }); };
    await assert.rejects(() => sourceFreelancer({ code: 'freelancer-closer', termsPerRun: 1 }), /HTTP 429/);
    assert.equal(calls, 2, 'dos intentos en total');
  }

  // 4) Un 404/410 NO se reintenta: no cambia solo y reintentarlo gasta un subrequest.
  {
    let calls = 0;
    globalThis.fetch = async () => { calls++; return respond(410, { detail: 'gone' }); };
    await assert.rejects(() => sourceFreelancer({ code: 'freelancer-closer', termsPerRun: 1 }), /HTTP 410/);
    assert.equal(calls, 1, 'un 410 se declara a la primera');
  }
} finally {
  globalThis.fetch = realFetch;
}

// 5) Fuentes nuevas de la lista del operador (2026-11-08): cada extractor lee SU formato, filtra el
//    ruido y no publica salario que no esté estructurado. Los cuerpos son respuestas reales
//    recortadas a los campos que usa el extractor.
{
  const run = async (extractor, body, code) => {
    globalThis.fetch = async () => respond(200, body);
    resetExtractFiltered();
    const got = await extractor({ code });
    return { got, filtered: filteredOf(code) };
  };

  const jobgether = await run(sourceJobgether, { jobs: [
    { id: 'g1', title: 'Closer comercial (remoto)', company: { name: 'Acme' }, url: 'https://jobgether.com/oferta/g1', location: 'España', remote: true, postedAt: '2026-11-07T10:00:00Z' },
    { id: 'g2', title: 'Backend engineer (Kubernetes)', company: 'Otra', url: 'https://jobgether.com/oferta/g2', postedAt: null },
  ] }, 'jobgether');
  assert.equal(jobgether.got.length, 1, 'Jobgether: solo el del perfil');
  assert.equal(jobgether.got[0].payload.company, 'Acme', 'la empresa llega como objeto y se aplana');
  assert.equal(jobgether.got[0].payload.salary, null);
  assert.equal(jobgether.got[0].payload.location, 'España · remoto');
  assert.ok(jobgether.filtered >= 1);

  const remotive = await run(sourceRemotive, { jobs: [
    { id: 1, title: 'Sales Closer (LATAM)', company_name: 'Acme', candidate_required_location: 'LATAM', url: 'https://remotive.com/job/1', publication_date: '2026-11-06T09:00:00Z', salary: '$40k-$60k' },
    { id: 2, title: 'Service Desk Engineer', company_name: 'Otra', url: 'https://remotive.com/job/2', publication_date: '2026-11-06T09:00:00Z' },
  ] }, 'remotive-sales');
  assert.equal(remotive.got.length, 1);
  assert.equal(remotive.got[0].payload.location, 'LATAM');
  assert.equal(remotive.got[0].payload.salary, null, 'el salario en texto libre no se publica como verificado');

  const jobicyUrls = [];
  globalThis.fetch = async url => { jobicyUrls.push(String(url)); return respond(200, { jobs: [
    { id: 10, jobTitle: 'Appointment Setter (Remote)', companyName: 'Acme', jobGeo: 'Spain', url: 'https://jobicy.com/jobs/10', pubDate: '2026-11-05T08:00:00Z', salaryMin: 20000, salaryMax: 30000, salaryCurrency: 'EUR' },
    { id: 11, jobTitle: 'Salesforce Administrator', companyName: 'Otra', jobGeo: 'USA', url: 'https://jobicy.com/jobs/11' },
  ] }); };
  resetExtractFiltered();
  const jobicyRows = await sourceJobicy({ code: 'jobicy-marketing' });
  const jobicy = { got: jobicyRows, filtered: filteredOf('jobicy-marketing') };
  assert.match(jobicyUrls[0], /tag=spanish/, 'Jobicy busca por la etiqueta `spanish`, no por marketing en inglés');
  assert.equal(jobicy.got.length, 1);
  assert.equal(jobicy.got[0].payload.salary, null, 'un rango de la API no se publica como salario verificado');

  const nomads = await run(sourceWorkingNomads, [
    { url: 'https://www.workingnomads.com/job/go/1/', title: 'Cold Caller (Remoto)', company_name: 'Acme', location: 'Remoto', pub_date: '2026-11-05T07:00:00Z' },
    { url: 'https://www.workingnomads.com/job/go/2/', title: 'Senior Magento Developer', company_name: 'Otra', location: 'Remoto' },
  ], 'workingnomads');
  assert.equal(nomads.got.length, 1);
  assert.equal(nomads.got[0].payload.company, 'Acme');

  globalThis.fetch = async () => new Response(`<?xml version="1.0"?><rss><channel>
    <item><title>Sales Closer (remote)</title><link>https://jobspresso.co/job/1/</link><pubDate>Wed, 05 Nov 2026 08:00:00 +0000</pubDate><description>cierre</description></item>
    <item><title>Fraud Protect Investigator</title><link>https://jobspresso.co/job/2/</link><description>x</description></item>
  </channel></rss>`, { status: 200 });
  resetExtractFiltered();
  const jobspresso = await sourceJobspresso({ code: 'jobspresso', slug: 'https://jobspresso.co/feed/?post_type=job_listing' });
  assert.equal(jobspresso.length, 1, 'Jobspresso: el feed trae empleos y el filtro deja solo el del perfil');
  assert.equal(jobspresso[0].payload.url, 'https://jobspresso.co/job/1/');
}

// 6) FreeHire: el 429 no es una ráfaga que se arregle con un intento y medio. Lee `Retry-After`,
//    espera 2 s entre búsquedas, reintenta DOS veces y gasta como mucho lo que declara, para que su
//    backoff no se lleve por delante el presupuesto de las fuentes que sí responden.
try {
  // 6a) `Retry-After`: segundos, fecha HTTP, basura y esperas absurdas (acotadas al tope).
  {
    assert.equal(parseRetryAfter('2'), 2000);
    assert.equal(parseRetryAfter('0'), 0);
    assert.equal(parseRetryAfter(undefined), null, 'sin cabecera no se inventa espera');
    assert.equal(parseRetryAfter('no-es-fecha'), null);
    assert.equal(parseRetryAfter('600'), 5000, 'diez minutos se acotan: no se cuelga la invocación');
    const dated = new Date(Date.now() + 3000).toUTCString();
    assert.ok(parseRetryAfter(dated, 5000) > 0, 'una fecha HTTP se traduce a espera');
  }

  // 6b) Dos reintentos: tres intentos antes de declarar caída (sin esperar de verdad: `Retry-After: 0`).
  {
    let attempts = 0;
    globalThis.fetch = async () => { attempts++; return new Response('{}', { status: 429, headers: { 'retry-after': '0' } }); };
    resetSourceNotes();
    // Los dos reintentos consumen exactamente el presupuesto declarado de la fuente (1 búsqueda + 2),
    // así que la caída llega con las dos causas a la vez: el 429 y el tope agotado. El mensaje las
    // dice las dos; lo que NO puede pasar es callarse el 429.
    await assert.rejects(
      () => sourceFreehire({ kind: 'freehire', code: 'freehire-closer', region: 'es', terms: true, termsPerRun: 1 }),
      /ninguna búsqueda respondió \(.*(HTTP 429|presupuesto)/);
    // 4 = 1 búsqueda + 2 reintentos (la API) + 1 página de datos (el plan B, que con 429 también falla
    // y no se insiste). Lo declarado (6) es el techo: 1 búsqueda + 2 reintentos + 3 páginas posibles.
    assert.equal(attempts, 4, 'tres intentos a la API y uno a la ruta de datos');
    assert.equal(fetchCost({ kind: 'freehire', region: 'es', terms: true, termsPerRun: 1 }), 6, 'lo declarado incluye las tres páginas del plan B');
  }

  // 6c) Un 429 persistente no se convierte en una tormenta de peticiones: el primer término se
  //     intenta con sus dos reintentos, la vía API se corta y se prueba UNA página del plan B.
  //     Lo declarado (14) es el techo; lo gastado (4) puede ser menos, nunca más.
  {
    let attempts = 0;
    globalThis.fetch = async () => { attempts++; return new Response('{}', { status: 429, headers: { 'retry-after': '0' } }); };
    resetSourceNotes();
    await assert.rejects(
      () => sourceFreehire({ kind: 'freehire', code: 'freehire-closer', region: 'es', terms: true, termsPerRun: 3 }),
      /429/);
    assert.equal(attempts, 4, '1 búsqueda con dos reintentos + 1 página del plan B: no se insiste término tras término');
    assert.ok(fetchCost({ kind: 'freehire', region: 'es', terms: true, termsPerRun: 3 }) >= attempts, 'nunca se gasta más de lo declarado');
    assert.match(noteOf('freehire-closer'), /429/, 'el corte se declara en el run');
  }

  // 6d) 2 s entre búsquedas a la misma API: la pasada hacía 11 seguidas y eso es lo que provoca el 429.
  {
    let calls = 0;
    // Una fila de verdad: `sourceFreehire` declara caída cuando no queda NINGÚN candidato, así que un
    // 200 vacío mediría la caída, no la espera. El candidato pasa el filtro de perfil (`Closer`).
    const closer = { public_slug: 'demo-closer', url: 'https://freehire.me/job/demo-closer', title: 'Closer Comercial', company: 'Acme', countries: ['ES'], posted_at: '2026-11-08T00:00:00Z', reality: { class: 'fresh' } };
    globalThis.fetch = async () => { calls++; return respond(200, { meta: { total: 1 }, data: [closer] }); };
    resetSourceNotes();
    const started = Date.now();
    await sourceFreehire({ kind: 'freehire', code: 'freehire-closer', region: 'es', terms: true, termsPerRun: 2 });
    const elapsed = Date.now() - started;
    assert.equal(calls, 2, 'una petición por término');
    assert.ok(elapsed >= 1900, `espera 2 s entre búsquedas (medido ${elapsed} ms)`);
    assert.equal(noteOf('freehire-closer'), null, 'sin corte no se declara ninguno');
  }

  // 6e) Plan B (2026-11-13): la API responde 429 a TODO (el límite es por IP y el Worker comparte la
  //     de egreso), pero `/jobs/__data.json` contesta 200 con el mismo contenido en formato `devalue`:
  //     un array de valores donde objetos y arrays guardan índices. La fuente no es una caída: entrega
  //     filas, con descripción, y lo dice en la nota.
  {
    const nodes = [
      { type: 'data', data: [{ user: 1 }, null, 'en'] },
      { type: 'data', data: [
        { initial: 1, pageNumber: 13 }, { items: 2, total: 13 }, [3],
        { public_slug: 4, url: 5, title: 6, company: 7, countries: 8, posted_at: 9, reality: 10, description: 11 },
        'demo-closer-2', 'https://freehire.me/job/demo-closer-2', 'Closer Comercial', 'Acme', ['es'],
        '2026-11-12T00:00:00Z', { class: 12 }, 'Cierre de ventas [con corchetes] y comillas', 'fresh', 1,
      ] },
    ];
    let apiCalls = 0; let dataCalls = 0; let dataUrl = '';
    globalThis.fetch = async url => {
      const u = String(url);
      if (u.includes('/api/v1/jobs/search')) { apiCalls++; return new Response('{}', { status: 429, headers: { 'retry-after': '0' } }); }
      if (u.includes('/jobs/__data.json')) { dataCalls++; dataUrl = u; return new Response(JSON.stringify({ type: 'data', nodes }), { status: 200, headers: { 'content-type': 'application/json' } }); }
      return new Response('', { status: 404 });
    };
    resetSourceNotes();
    const rows = await sourceFreehire({ kind: 'freehire', code: 'freehire-closer', region: 'es', terms: true, termsPerRun: 1 });
    assert.equal(apiCalls, 3, 'la API se intenta con sus dos reintentos antes de pasar al plan B');
    assert.equal(dataCalls, 1, 'una ruta de datos por término');
    assert.match(dataUrl, /countries=ES/, 'la ruta de datos lleva el mismo filtro de región que la API (sin él, 16 de 20 filas eran de Brasil)');
    assert.equal(rows.length, 1, 'el plan B entrega la fila, no una fuente caída');
    assert.equal(rows[0].payload.title, 'Closer Comercial', 'el título sale del JSON devalue resuelto');
    assert.equal(rows[0].payload.description, 'Cierre de ventas [con corchetes] y comillas', 'la descripción también');
    assert.equal(rows[0].payload.location, 'España', 'el país ISO se traduce, no se inventa');
    assert.match(noteOf('freehire-closer') ?? '', /429.*ruta de datos/s, 'el run declara de dónde vino');
  }
  // 6f) La fuente RESPONDE y aun así no queda nada: 200 con filas repintadas (`stale`). El run decía
  //     «(sin respuesta)», que es falso, y esconde la causa real (medido 2026-12-05: las cuatro fuentes
  //     de FreeHire en `failed` con `fetched: 0` mientras la API contestaba 200 con filas).
  {
    const stale = { public_slug: 'fh-stale-1', url: 'https://freehire.me/j/stale-1', title: 'Closer de ventas', company: 'Acme', countries: ['ES'], posted_at: null, reality: { class: 'stale' } };
    globalThis.fetch = async url => String(url).includes('/jobs/__data.json')
      ? respond(200, { type: 'data', nodes: [] })
      : respond(200, { meta: { total: 1 }, data: [stale] });
    resetSourceNotes();
    await assert.rejects(
      () => sourceFreehire({ kind: 'freehire', code: 'freehire-closer', region: 'es', terms: true, termsPerRun: 1 }),
      error => {
        assert.doesNotMatch(error.message, /sin respuesta/, 'la fuente respondió: «sin respuesta» es falso');
        assert.match(error.message, /respondió 1 fila/, 'la causa dice cuántas filas se leyeron');
        return true;
      });
  }

  // 6g) La ruta de datos no es un 429: si la API contesta 200 SIN filas y el plan B entrega, el run
  //     declara de dónde vino y no le atribuye la recuperación a un 429 que no hubo.
  {
    const nodes = [
      { type: 'data', data: [
        { initial: 1, pageNumber: 1 }, { items: 2, total: 2 }, [3],
        { public_slug: 4, url: 5, title: 6, company: 7, countries: 8, posted_at: 9, reality: 10 },
        'demo-empty', 'https://freehire.me/job/demo-empty', 'Closer Comercial', 'Acme', ['es'],
        '2026-12-05T00:00:00Z', { class: 11 }, 'fresh',
      ] },
    ];
    let apiCalls = 0;
    globalThis.fetch = async url => String(url).includes('/api/v1/jobs/search')
      ? (apiCalls++, respond(200, { meta: { total: 0 }, data: [] }))
      : new Response(JSON.stringify({ type: 'data', nodes }), { status: 200, headers: { 'content-type': 'application/json' } });
    resetSourceNotes();
    const rows = await sourceFreehire({ kind: 'freehire', code: 'freehire-closer', region: 'es', terms: true, termsPerRun: 1 });
    assert.equal(apiCalls, 1, 'una búsqueda a la API');
    assert.equal(rows.length, 1, 'el plan B entrega la fila');
    assert.doesNotMatch(noteOf('freehire-closer') ?? '', /429/, 'sin 429 no se declara 429');
    assert.match(noteOf('freehire-closer') ?? '', /ruta de datos/, 'pero sí de dónde vino');
  }
  // 6h) La fuente MOVIÓ el enlace: `url` viene vacío en casi todas las filas y el enlace público está en
  //     `apply_url` (medido 2026-12-05: 79 de 100 filas de la categoría y 98 de 100 de `q` sin `url`).
  //     Descartarlas en silencio dejaba las cuatro fuentes en 0 con `fetched: 0` y sin causa visible.
  {
    const moved = { public_slug: 'fh-moved', url: '', apply_url: 'https://freehire.me/api/v1/go/fh-moved?src=web', title: 'Closer de ventas', company: 'Acme', countries: ['ES'], posted_at: '2026-12-05T00:00:00Z', reality: { class: 'fresh' } };
    globalThis.fetch = async () => respond(200, { meta: { total: 1 }, data: [moved] });
    resetExtractFiltered();
    const rows = await sourceFreehire({ kind: 'freehire', code: 'freehire', region: 'es' });
    assert.equal(rows.length, 1, 'la fila que solo trae `apply_url` entra');
    assert.equal(rows[0].payload.url, moved.apply_url, 'el enlace público es `apply_url`');
    // Y si no hay ninguno de los dos, se cuenta como descarte: no se pierde en silencio.
    globalThis.fetch = async () => respond(200, { meta: { total: 1 }, data: [{ ...moved, apply_url: '' }] });
    resetExtractFiltered();
    await assert.rejects(() => sourceFreehire({ kind: 'freehire', code: 'freehire', region: 'es' }), /respondió 1 fila/);
    assert.equal(filteredOf('freehire'), 1, 'la fila sin enlace se cuenta como `sin_url`');
  }
} finally {
  globalThis.fetch = realFetch;
}

// Cold caller en España: `call-center` y `servicio-al-cliente` se probaron el 2026-11-16 y se
// retiraron el mismo día (pasada real completada, cero tarjetas nuevas). El test impide volver a
// encenderlas por inercia: si alguien las añade, tiene que traer la medición que lo justifique.
{
  const codes = SOURCES.map(s => s.code);
  assert.ok(!codes.includes('jobtoday-call-center'), 'jobtoday-call-center se retiró por cero tarjetas nuevas');
  assert.ok(!codes.includes('jobtoday-servicio-cliente'), 'jobtoday-servicio-cliente se retiró por cero tarjetas nuevas');
  assert.equal(new Set(codes).size, codes.length, 'códigos repetidos');
  const slugs = SOURCES.filter(s => s.kind === 'jobtoday').map(s => s.slug);
  assert.equal(new Set(slugs).size, slugs.length, 'dos fuentes pidiendo la misma página de JobToday');
}

// JobToday: los slugs muertos no vuelven por inercia. Medido el 2026-12-05 con peticiones reales:
// `closer-comercial` y `closer-remoto` responden **410 Gone** en todos los runs (2 subrequests que se
// gastan para nada, y dos fuentes en `failed` que ensucian el embudo). La cobertura que ocupaban va a
// páginas vivas verificadas ese mismo día (200, `__NEXT_DATA__` con `sections` e items).
{
  const slugs = SOURCES.filter(s => s.kind === 'jobtoday').map(s => s.slug);
  for (const dead of ['closer-comercial', 'closer-remoto', 'closers'])
    assert.ok(!slugs.includes(dead), `JobToday \`${dead}\` responde 410 Gone (medido 2026-12-05): fuera`);
  const codes = new Set(SOURCES.map(s => s.code));
  for (const code of ['jobtoday-comercial-telefonico', 'jobtoday-inmediato-ventas'])
    assert.ok(codes.has(code), `falta ${code}: es la cobertura que ocupaba un slug con 410`);
}

console.log('PASS  motor: fuentes sin duplicados, backoff de FreeHire (Retry-After, 2 s, dos reintentos) dentro de su presupuesto y extractores sin inventar salario');
