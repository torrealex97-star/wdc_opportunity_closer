// Búsquedas de Apify por término: LinkedIn y Workana rotan un sinónimo canónico al día (una sola
// ejecución diaria, mismo coste) y cada repuesto recibe la plantilla de SU esquema, no la de otro.
// Sin red ni Apify: lo que se prueba es el input que la app construiría.
// Uso: node --experimental-strip-types --import ./tests/admin-auth/ts-resolve.mjs tests/admin-auth/apify-queries.mjs
import assert from 'node:assert/strict';
import { PORTALS, portalById, queryForDay, dayIndex } from '../../apps/web/lib/apifyCatalog.ts';
import { adaptInput, fillTemplate, windowsFor, varsFor, inputExtrasFor, QUERIES as APIFY_QUERIES } from '../../apps/web/lib/apify.ts';
import { readFileSync } from 'node:fs';
import { pickSearch } from '../../apps/web/lib/searchRules.ts';
import { queriesFor } from '../../apps/web/lib/apifyCatalog.ts';
import { ROLE_KEYWORDS, roleFromTitle } from '../../apps/web/lib/vocabulary.ts';

const results = [];
const step = (name, fn) => { try { fn(); results.push(['PASS', name]); } catch (e) { results.push(['FAIL', name, e.message.split('\n')[0]]); } };

const linkedin = portalById('linkedin');
const workana = portalById('workana');
const canonical = new Set(Object.values(ROLE_KEYWORDS).flat());
const DAY = 86_400_000;
const at = iso => Date.parse(iso);

step('LinkedIn y Workana rotan por términos canónicos del motor', () => {
  for (const portal of [linkedin, workana]) {
    assert.ok(portal.queries?.length >= 6, `${portal.id}: menos de 6 términos`);
    assert.equal(new Set(portal.queries).size, portal.queries.length, `${portal.id}: término repetido`);
    assert.equal(portal.queries[0], portal.query, `${portal.id}: el primero debe ser el de siempre`);
    for (const term of portal.queries) {
      assert.ok(canonical.has(term), `${portal.id}: «${term}» no está en el vocabulario canónico`);
    }
  }
  // 2026-12-01: «closer digital» dio ofertas válidas en LinkedIn (búsqueda del propietario); «closer remoto» sobra con el filtro
  // de remoto en la URL (y en Jooble trajo 0 de perfil).
  assert.ok(linkedin.queries.includes('closer digital') && !linkedin.queries.includes('closer remoto'), 'LinkedIn: «closer digital» sustituye a «closer remoto»');
  // 2026-12-05: LinkedIn rotaba tres términos ingleses y mandaba un cuarto de su tope a EE. UU. El 80 %
  // de las 400 filas de la semana llegó en inglés (81 en español, 70 con perfil y en español) y salió a
  // 0,0581 USD por aprobada: 6-18× más caro que talent (0,0033), infojobs (0,0084), trabajos (0,0097)
  // e indeed (0,0188). Ahora busca como el mercado al que sirve, en español.
  for (const term of ['high ticket closer', 'sales closer', 'appointment setter', 'cold caller']) {
    assert.ok(!linkedin.queries.includes(term), `LinkedIn no rota el término inglés «${term}»`);
  }
  assert.ok(linkedin.queries.includes('closer high ticket'), 'y cubre la variante con el término español');
  assert.ok(!linkedin.countries.includes('US'), 'LinkedIn ya no pide EE. UU.: devuelve anuncios en inglés');
  assert.ok(workana.queries.includes('cierre de ventas'), 'Workana cubre el cierre como servicio');
  assert.ok(!workana.queries.includes('ventas'), '«ventas» a secas era el término que traía ruido');
});

step('la rotación es determinista por día UTC y vuelve a empezar', () => {
  const day = at('2026-11-22T00:00:00Z');
  assert.equal(dayIndex(day), day / DAY);
  const pick = offset => linkedin.queries[(dayIndex(day) + offset) % linkedin.queries.length];
  assert.equal(queryForDay(linkedin, day), pick(0), 'cada día tiene un término fijo, no aleatorio');
  assert.equal(queryForDay(linkedin, day + 3600_000), pick(0), 'la hora no cambia el término');
  assert.equal(queryForDay(linkedin, day + DAY), pick(1), 'al día siguiente, el siguiente');
  const full = linkedin.queries.length * DAY;
  assert.equal(queryForDay(linkedin, day + full), pick(0), 'la lista se recorre entera y vuelve');
  // Un portal sin lista sigue usando su única búsqueda; uno sin ninguna no inventa término.
  assert.equal(queryForDay({ query: 'closer' }, day), 'closer');
  assert.equal(queryForDay({}, day), undefined);
});

step('LinkedIn A busca solo en los mercados en español y reparte el tope entre ellos', () => {
  const a = linkedin.recipes.find(r => r.actor === 'curious_coder/linkedin-jobs-scraper');
  assert.ok(a, 'el buscador A sigue en la cascada');
  const input = fillTemplate(a.inputTemplate, varsFor({ max_items: 100 }, { query: 'closer de ventas', hours_old: 168 }));
  assert.equal(input.urls.length, 3, 'tres países: España, México y Colombia');
  assert.ok(!input.urls.some(url => url.includes('103644278')), 'sin EE. UU. en la URL (mercado en inglés)');
  for (const url of input.urls) {
    assert.ok(/geoId=\d+/.test(url), `cada URL lleva su geo: ${url}`);
    assert.ok(url.includes('f_TPR=r604800'), 'y conserva la ventana de la pasada');
    assert.ok(url.includes('keywords=closer%20de%20ventas'), 'y el término codificado');
  }
  assert.equal(input.limitPerSource, 34, 'el tope se reparte entre tres países, no entre cuatro');
});

step('LinkedIn ya no ofrece el buscador que devolvía 404 y conserva seis (el barato con filtro de título va delante)', () => {
  const actors = linkedin.recipes.map(r => r.actor);
  assert.equal(actors.length, 6, 'cinco de siempre y el repuesto del 2026-12-03');
  // 2026-12-26: probado en vivo (6 de 6 de closer, 0,00036 US$ por oferta, filtro de título en origen): pasa de último a primero.
  assert.deepEqual(actors.slice(0, 2), ['valig/linkedin-jobs-scraper', 'fantastic-jobs/advanced-linkedin-job-search-api']);
  assert.ok(!actors.includes('crawlworks/linkedin-job-scraper'), 'crawlworks daba 404 en la API pública (2026-11-22)');
  assert.ok(actors.includes('cheap_scraper/linkedin-job-scraper'), 'entra el candidato auditado');
});

step('cada buscador de LinkedIn recibe su campo real de búsqueda', () => {
  const vars = { query: 'high ticket closer', location: 'España', country: 'Spain', max_items: 10, hours_old: 240, sites: [] };
  // Esquemas leídos de la API pública de Apify el 2026-11-22.
  const schemas = {
    // 2026-12-01: su ejemplo oficial de API usa `urls` (búsquedas de LinkedIn) y `limitPerSource`.
    'curious_coder/linkedin-jobs-scraper': { properties: { urls: { type: 'array' }, limitPerSource: { type: 'integer' } }, required: [] },
    'cheap_scraper/linkedin-job-scraper': { properties: { keyword: { type: 'array' }, locations: { type: 'array' }, maxItems: { type: 'integer' } }, required: [] },
    'gopalakrishnan/linkedin-jobs': { properties: { keywords: { type: 'string' }, location: { type: 'string' }, maxResults: { type: 'integer' } }, required: ['keywords'] },
    'harvestapi/linkedin-job-search': { properties: { jobTitles: { type: 'array' }, locations: { type: 'array' }, maxItems: { type: 'integer' } }, required: [] },
    // Esquema leído el 2026-11-24 (página pública de entrada): `limit` mínimo 10, sin campos obligatorios.
    'fantastic-jobs/advanced-linkedin-job-search-api': { properties: { titleSearch: { type: 'array' }, locationSearch: { type: 'array' }, limit: { type: 'integer' } }, required: [] },
    // Esquema leído el 2026-12-03 (API pública de Apify) del repuesto nuevo.
    'valig/linkedin-jobs-scraper': { properties: { keywords: { type: 'string' }, location: { type: 'string' }, datePosted: { type: 'string' }, limit: { type: 'integer' } }, required: [] },
  };
  for (const recipe of linkedin.recipes) {
    const schema = schemas[recipe.actor];
    assert.ok(schema, `sin esquema leído para ${recipe.actor}`);
    const { input, missing } = recipe.inputTemplate ? { input: fillTemplate(recipe.inputTemplate, vars), missing: [] } : adaptInput(schema, vars);
    assert.deepEqual(missing, [], `${recipe.actor}: la app no puede rellenar ${missing.join(', ')}`);
    const sent = decodeURIComponent(JSON.stringify(input)); // A lo lleva codificado dentro de su URL de búsqueda
    assert.ok(sent.includes('high ticket closer'), `${recipe.actor}: no recibe la búsqueda del día`);
  }
});

step('Workana usa la plantilla de cada buscador, no una común', () => {
  const vars = { query: 'setter de ventas', location: 'España', country: 'Spain', max_items: 100, hours_old: 240, sites: [] };
  const inputs = Object.fromEntries(workana.recipes.map(r => [r.actor, fillTemplate(r.inputTemplate ?? workana.inputTemplate, vars)]));
  const a = inputs['automation-lab/workana-freelance-projects-scraper'];
  assert.deepEqual(a, { query: 'setter de ventas', category: 'sales-marketing', locale: 'es', maxItems: 100, maxPages: 5 });
  assert.equal('country' in a, false, 'Workana espera un ISO de dos letras: no se le manda «Spain»');
  const b = inputs['getdataforme/workana-job-scraper'];
  assert.deepEqual(b, { searchQuery: 'setter de ventas', maxRequestsPerCrawl: 5 }, 'B exige `searchQuery`');
  const c = inputs['gio21/workana-scraper'];
  assert.deepEqual(c, { keyword: 'setter de ventas', language: 'es', maxItems: 100 }, 'C busca por `keyword`');
});

step('todos los portales con lista siguen siendo una sola búsqueda al día', () => {
  for (const portal of PORTALS) {
    if (!portal.queries) continue;
    const day = dayIndex(at('2026-11-22T00:00:00Z'));
    assert.equal(queryForDay(portal, at('2026-11-22T10:00:00Z')), portal.queries[day % portal.queries.length], `${portal.id}: no rota dentro del día`);
  }
});

step('«cerrajero» no entra por la puerta de atrás: el clasificador determinista no lo da por ventas', () => {
  assert.equal(roleFromTitle('Cerrajero autónomo'), null);
  assert.equal(roleFromTitle('Closer de ventas high ticket'), 'closer');
});

step('LinkedIn B/C e InfoJobs: la plantilla de cada actor se rellena con su campo, país España y sin credenciales', () => {
  const vars = { max_items: 10, query: 'appointment setter' };
  const [, , , b, c] = linkedin.recipes; // delante van valig, la base de Fantastic.jobs y curious_coder
  const inB = fillTemplate(b.inputTemplate, vars);
  assert.deepEqual(inB.keyword, ['appointment setter'], 'B espera `keyword` como lista');
  // 2026-12-05: fuera EE. UU. también aquí (el mismo motivo que en A: devuelve anuncios en inglés).
  assert.deepEqual(inB.locations, ['España', 'México', 'Colombia', 'Argentina', 'Chile'], 'España y LatAm: los mercados en español');
  assert.equal(inB.excludeRecruitingAgencies, true); assert.ok(inB.jobTitleExclude.includes('intern') && inB.jobTitleExclude.includes('receptionist'));
  assert.equal(inB.maxItems, 10);
  assert.equal(inB.publishedAt, 'r604800');
  const inC = fillTemplate(c.inputTemplate, vars);
  assert.equal(inC.keywords, 'appointment setter', 'C exige `keywords` (cadena)');
  assert.equal(inC.location, 'España', 'C por defecto busca en United States: se fija');
  assert.equal(inC.maxResults, 10);
  for (const recipe of linkedin.recipes) assert.ok(!/cookie|session|password|token/i.test(JSON.stringify(recipe.inputTemplate ?? {})), 'sin credenciales (ADR-011)');
  const infojobs = portalById('infojobs');
  assert.ok(infojobs.queries.length >= 5 && infojobs.queries[0] === infojobs.query, 'InfoJobs rota términos');
  for (const term of infojobs.queries) assert.ok(typeof term === 'string' && term.length > 3);
  // 2026-12-01 (ciclo SOFIA, medido): «comercial a distancia» trajo 199 ofertas en InfoJobs y 0 de closer/setter/cold caller por 0,46 USD
  // (el 74 % del gasto de Apify del día). Fuera de los portales de pago y tope de resultados de InfoJobs en 100.
  for (const id of ['infojobs', 'infoempleo']) assert.ok(!portalById(id).queries.includes('comercial a distancia'), `${id} sin «comercial a distancia»`);
  assert.ok(infojobs.maxItems <= 100, `InfoJobs pide como mucho 100 resultados (pide ${infojobs.maxItems})`);
  // 2026-12-02 (ciclo SOFIA, medido): «asesor comercial» en Indeed trajo 83 ofertas, 17 nuevas y 0 de closer/setter/cold caller por 0,50 USD
  // (el 49 % del gasto de Apify del día). Mismo patrón que InfoJobs: fuera el comercial genérico de los portales de pago.
  for (const portal of PORTALS.filter(p => p.queries)) assert.ok(!portal.queries.includes('asesor comercial'), `${portal.id} sin «asesor comercial»`);
  assert.ok(portalById('indeed').queries.includes('cerrador de ventas'), 'Indeed busca «cerrador de ventas» en su lugar');
});

// Ventana de fechas variable (2026-11-29): solo donde la plantilla declara el hueco; el resto de actores no cambia.
const linkedinB = linkedin.recipes.find(r => r.name === 'Buscador de LinkedIn B');
step('LinkedIn B declara su ventana y por defecto sigue pidiendo r604800 (una semana), como antes', () => {
  assert.deepEqual(windowsFor(linkedinB.inputTemplate), [168, 24]);
  const input = fillTemplate(linkedinB.inputTemplate, varsFor({ max_items: 50 }, { query: 'closer online' }));
  assert.equal(input.publishedAt, 'r604800', 'el valor por defecto no cambia');
  assert.deepEqual(input.keyword, ['closer online']);
});
step('con la ventana de 24 h LinkedIn B pide r86400; con 72 h (sin formato verificado) vuelve a la semana, nunca inventa', () => {
  assert.equal(fillTemplate(linkedinB.inputTemplate, varsFor({ max_items: 50 }, { hours_old: 24 })).publishedAt, 'r86400');
  assert.equal(fillTemplate(linkedinB.inputTemplate, varsFor({ max_items: 50 }, { hours_old: 72 })).publishedAt, 'r604800');
});
step('los actores sin hueco de fecha no declaran ventanas (no se inventan)', () => {
  // Solo declaran ventana los que llevan el hueco en su plantilla; el resto no la admite y no se le supone.
  const declares = PORTALS.flatMap(p => p.recipes).filter(r => windowsFor(r.inputTemplate).length);
  assert.deepEqual(declares.map(r => r.actor).sort(), [
    // `curious_coder/linkedin-jobs-scraper` es el Buscador A de LinkedIn: declara `{{linkedin_window}}` por país desde el 01-dic.
    'cheap_scraper/linkedin-job-scraper', 'curious_coder/linkedin-jobs-scraper', 'khadinakbar/jobs-scraper',
    'openclawai/job-board-scraper', 'valig/linkedin-jobs-scraper',
  ], 'los cinco con hueco de fecha, y ninguno más');
  for (const r of PORTALS.flatMap(p => p.recipes).filter(r => !declares.includes(r))) assert.deepEqual(windowsFor(r.inputTemplate), [], r.name);
  assert.deepEqual(windowsFor(null), []);
  assert.ok([...declares.map(r => r.inputTemplate), { x: '{{hours_old}}' }].every(t => windowsFor(t).every(h => h < 240)), 'ninguna ventana llega a 10 días');
});

step('la búsqueda por defecto de Apify ya no mete términos de comercial genérico (05-dic: 499 de 847 ofertas sin término eran account_executive)', () => {
  for (const t of ['asesor comercial', 'ejecutivo comercial', 'closer high ticket']) assert.ok(!APIFY_QUERIES.includes(t), `fuera «${t}»`);
  for (const t of ['cerrador de ventas', 'agendador de citas', 'venta telefónica']) assert.ok(APIFY_QUERIES.includes(t), `entra «${t}»`);
  assert.ok(APIFY_QUERIES.length <= 7, 'la búsqueda OR no crece');
  assert.match(varsFor({ max_items: 10 }).query, /"agendador de citas"/);
});

step('Infoempleo pide solo ofertas de los últimos 7 días y en remoto (05-dic: 76 de 88 de perfil llegaban caducadas, algunas de 2025)', () => {
  const extras = inputExtrasFor('bibian/infoempleo-jobs-scraper');
  assert.equal(extras.publishedWithin, '7', 'el filtro de fecha del actor (valores 1, 7, 15 o any) va como texto');
  assert.equal(extras.remoteMode, 'remote', 'filtro de teletrabajo del propio portal');
  assert.deepEqual(inputExtrasFor('Bibian/Infoempleo-Jobs-Scraper'), extras, 'el nombre del actor no distingue mayúsculas');
});

step('Talent pide la descripción completa (`includeDetails`) y solo ofertas de ≤ 10 días; cobra por resultado, así que no sube el coste', () => {
  // Sin `includeDetails` el actor devuelve una referencia en vez de la descripción: 154 de 154 ofertas de Talent llegaron vacías (2026-12-03).
  const extras = inputExtrasFor('blackfalcondata/talent-com-jobs-scraper');
  assert.equal(extras.includeDetails, true); assert.equal(extras.daysOld, 10);
  assert.deepEqual(inputExtrasFor('BlackFalconData/Talent-Com-Jobs-Scraper'), extras, 'el nombre del actor no distingue mayúsculas');
  assert.deepEqual(inputExtrasFor('misceres/indeed-scraper'), {}, 'otros actores no cambian');
  const src = readFileSync(new URL('../../apps/web/lib/apify.ts', import.meta.url), 'utf8');
  assert.match(src, /input = \{ \.\.\.input, \.\.\.inputExtrasFor\(actor\.actor\) \}/, 'startRun añade los extras a la entrada, con plantilla o adaptada');
});

step('Bumeran (memo23) pide la ficha de cada oferta (`scrapeDetails`): sin ella 100 % de Laborum llegaba sin descripción (05-dic)', () => {
  assert.deepEqual(inputExtrasFor('memo23/bumeran-job-scraper'), { scrapeDetails: true });
  assert.deepEqual(inputExtrasFor('MEMO23/Bumeran-Job-Scraper'), { scrapeDetails: true }, 'el nombre del actor no distingue mayúsculas');
});

step('Milanuncios (rastriq) busca solo en empleo: «setter» también es una raza de perro (26-dic: 100 anuncios pagados, casi ninguno trabajo)', () => {
  assert.deepEqual(inputExtrasFor('rastriq/milanuncios-scraper'), { categorySlug: 'ofertas-de-empleo' });
});

step('LinkedIn valig: solo títulos de venta remota (`titleInclude`/`titleExclude`); si no mejora, basta borrar la línea de INPUT_EXTRAS y se vuelve a curious_coder', () => {
  const e = inputExtrasFor('valig/linkedin-jobs-scraper');
  assert.ok(Array.isArray(e.titleInclude) && e.titleInclude.includes('closer') && e.titleInclude.includes('setter') && e.titleInclude.includes('cold call'));
  assert.ok(Array.isArray(e.titleExclude) && e.titleExclude.includes('account executive') && e.titleExclude.includes('software'));
  assert.deepEqual(inputExtrasFor('curious_coder/linkedin-jobs-scraper'), {}, 'el actor de siempre no cambia (vuelta atrás)');
});

step('repuestos añadidos el 2026-12-03: reciben el campo que pide su esquema', () => {
  const vars = varsFor({ max_items: 10 }, { query: 'closer de ventas' });
  const input = (id, actor) => fillTemplate(portalById(id).recipes.find(r => r.actor === actor).inputTemplate, vars);
  assert.equal(portalById('indeed').recipes[0].actor, 'valig/indeed-jobs-scraper', '2026-12-26: primero, 55 veces más barato y con fecha y país en origen');
  assert.deepEqual(input('indeed', 'valig/indeed-jobs-scraper'), { title: 'closer de ventas', country: 'es', limit: 10, datePosted: '7' }, 'busca por `title` y su país va en minúsculas');
  assert.deepEqual(input('linkedin', 'valig/linkedin-jobs-scraper'), { keywords: 'closer de ventas', location: 'Spain', datePosted: 'r604800', limit: 10 });
  assert.equal(portalById('multi').recipes[0].actor, 'aakash19/jobspy', 'JobSpy sigue primero');
  assert.deepEqual(input('multi', 'openclawai/job-board-scraper'), { searchTerms: ['closer de ventas'], location: 'España', sites: ['indeed', 'linkedin', 'glassdoor', 'google'], countryIndeed: 'spain', hoursOld: 240 }, '`countryIndeed` en minúsculas; sin `maxResults`: manda su defecto (20 por portal) y el tope de la ejecución recorta');
  for (const actor of ['valig/indeed-jobs-scraper', 'valig/linkedin-jobs-scraper', 'openclawai/job-board-scraper']) {
    assert.ok(!/cookie|session|password|token/i.test(JSON.stringify(PORTALS.flatMap(p => p.recipes).find(r => r.actor === actor).inputTemplate)), `${actor}: sin credenciales (ADR-011)`);
  }
});

step('repuestos del 2026-12-03 (2): cada portal recibe el campo de su esquema y su repuesto va al final', () => {
  const vars = varsFor({ max_items: 10 }, { query: 'closer de ventas' });
  const last = (id, actor) => { const r = portalById(id).recipes; assert.equal(r.at(-1).actor, actor, `${id}: el repuesto no va al final`); return fillTemplate(r.at(-1).inputTemplate, vars); };
  assert.deepEqual(last('infojobs', 'igolaizola/infojobs-scraper'), { query: 'closer de ventas', maxItems: 10, sortBy: 'relevance', sinceDate: 'last-7-days' }, 'pide `query` y `maxItems` (obligatorios) y fecha por enum');
  assert.deepEqual(last('infoempleo', 'bibian/spain-jobs-scraper'), { keywords: 'closer de ventas', sources: ['infoempleo'], maxItems: 10, publishedWithinDays: 7, includeDescriptions: true });
  assert.deepEqual(last('trabajos', 'bibian/spain-jobs-scraper'), { keywords: 'closer de ventas', sources: ['trabajos'], maxItems: 10, publishedWithinDays: 7, includeDescriptions: true }, 'el mismo actor, con `sources` del portal de este portal');
  assert.deepEqual(last('torre', 'oswaldocarabano/torre-jobs-recruiters-scraper'), { roles: ['closer de ventas'], remoteOnly: true, status: 'open', scrapeDetails: true, maxItems: 10 }, 'Torre busca por `roles[]`, no por «query»');
  assert.deepEqual(last('milanuncios', 'rastriq/milanuncios-scraper'), { keywords: 'closer de ventas', fetchDetails: true, maxItems: 10 });
  assert.deepEqual(last('skool', 'crustapi/skool-content-scraper'), { startUrls: [], scrapePosts: true, scrapeMembers: false, scrapeComments: false, scrapeClassroom: false, maxPosts: 10 }, 'Skool exige `startUrls` en TEXTOS (direcciones de Fuentes) y `maxPosts` FIJO en 10: cobra por publicación y el tope del portal (100) costaría 3,5 USD');
  assert.deepEqual(last('multi', 'khadinakbar/jobs-scraper'), { queries: ['closer de ventas'], locations: ['España'], platforms: ['indeed', 'linkedin', 'glassdoor', 'google'], country: 'ES', isRemote: true, hoursOld: 240, maxResults: 10 }, '`country` en ISO y listas donde el esquema pide listas');
});
// 2026-12-01 (ciclo SOFIA, medido 14 d): apify-linkedin 341 ofertas, 0 de España. «A» corría SIN plantilla y LinkedIn le devolvía
// EE. UU. en inglés; Fantastic.jobs con filtro de español daba 0. El propietario mandó una búsqueda de LinkedIn España
// (`keywords=Closer de Ventas&geoId=105646813`): A acepta justo eso (`urls` + `limitPerSource`, esquema leído el 01-dic).
const linkedinA = linkedin.recipes.find(r => r.name === 'Buscador de LinkedIn A');
step('LinkedIn A busca con una URL de LinkedIn España (geoId 105646813), remoto, última semana, término codificado', () => {
  assert.ok(linkedinA.inputTemplate, 'A ya no corre sin plantilla (sin ella LinkedIn devolvía EE. UU.)');
  const input = fillTemplate(linkedinA.inputTemplate, varsFor({ max_items: 50 }, { query: 'closer de ventas' }));
  // 2026-12-01: el propietario encontró ofertas válidas de «closer de ventas» también en México, Colombia y EE. UU. Una URL por
  // país, y el tope total se reparte entre ellas: la pasada sigue pidiendo como mucho `max_items` resultados (mismo coste).
  // 2026-12-05: fuera EE. UU. (mercado en inglés: 319 de 400 filas de la semana) y el tope se reparte entre tres.
  assert.ok(Array.isArray(input.urls) && input.urls.length === 3, 'España, México y Colombia');
  const geos = input.urls.map(u => new URL(u).searchParams.get('geoId'));
  assert.deepEqual(geos, ['105646813', '103323778', '100876405'], 'los geoId del mercado hispanohablante');
  assert.ok(input.limitPerSource * input.urls.length <= 52, `el total no pasa de max_items (+redondeo): ${input.limitPerSource}×${input.urls.length}`);
  assert.equal(fillTemplate(linkedinA.inputTemplate, varsFor({ max_items: 100 }, { query: 'x' })).limitPerSource, 34, '100 → 34 por país');
  assert.equal(fillTemplate(linkedinA.inputTemplate, varsFor({ max_items: 10 }, { query: 'x' })).limitPerSource, 4, 'prueba de 10 → 4 por país, nunca 0');
  for (const u of input.urls) assert.equal(new URL(u).searchParams.get('keywords'), 'closer de ventas', 'mismo término en todos los países');
  const url = new URL(input.urls[0]);
  assert.equal(url.origin + url.pathname, 'https://www.linkedin.com/jobs/search/');
  assert.equal(url.searchParams.get('keywords'), 'closer de ventas', 'el término viaja codificado y se lee igual');
  assert.ok(!input.urls[0].includes(' '), 'sin espacios crudos en la URL');
  assert.equal(url.searchParams.get('geoId'), '105646813', 'España: el mismo geoId de la búsqueda del propietario');
  assert.equal(url.searchParams.get('f_WT'), '2', 'solo remoto: el producto es closer en remoto');
  assert.equal(url.searchParams.get('f_TPR'), 'r604800', 'última semana por defecto');
  const day = fillTemplate(linkedinA.inputTemplate, varsFor({ max_items: 50 }, { query: 'high ticket closer', hours_old: 24 }));
  assert.equal(new URL(day.urls[0]).searchParams.get('f_TPR'), 'r86400', 'la ventana de 24 h también llega a la URL');
  assert.equal(new URL(day.urls[0]).searchParams.get('keywords'), 'high ticket closer');
  assert.deepEqual(windowsFor(linkedinA.inputTemplate), [168, 24]);
});
step('un término con caracteres especiales no rompe la URL de LinkedIn A', () => {
  const input = fillTemplate(linkedinA.inputTemplate, varsFor({ max_items: 10 }, { query: 'venta telefónica & cierre' }));
  assert.equal(new URL(input.urls[0]).searchParams.get('keywords'), 'venta telefónica & cierre');
  assert.equal(new URL(input.urls[0]).searchParams.get('geoId'), '105646813', 'el «&» del término no se come el resto de filtros');
});
step('la regla elige sobre la lista real de LinkedIn: término del día, y si está vacío en esa fecha, otra fecha del mismo término', () => {
  const terms = queriesFor(linkedin), now = Date.parse('2026-11-29T12:00:00Z');
  const first = pickSearch(terms, [], { now, windows: [168, 24], startIndex: dayIndex(now) });
  assert.equal(first.query, terms[dayIndex(now) % terms.length]); assert.equal(first.window_hours, 168);
  const empty = { query: first.query, window_hours: 168, started_at: new Date(now - 30 * 3_600_000).toISOString(), status: 'SUCCEEDED', items_new: 0 };
  const next = pickSearch(terms, [empty], { now, windows: [168, 24], startIndex: dayIndex(now) });
  assert.deepEqual([next.query, next.window_hours, next.rule], [first.query, 24, 'otra_fecha']);
});

for (const [status, name, message] of results) console.log(`${status}  ${name}${message ? '\n      ' + message : ''}`);
const failed = results.filter(r => r[0] === 'FAIL').length;
console.log(`\n${results.length - failed}/${results.length} pasos OK`);
process.exit(failed ? 1 : 0);
