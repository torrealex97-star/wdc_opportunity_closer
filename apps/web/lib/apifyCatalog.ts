// Catálogo de «portales» y sus buscadores de repuesto. Quien administra la app elige PORTALES («Indeed», «InfoJobs»…);
// los nombres técnicos de los buscadores (actores de Apify) son un detalle interno: si uno falla, la app prueba el siguiente.
//
// Dos capas:
//  1. CURADOS: portales con texto escrito para el operador y, si hace falta, plantilla de entrada.
//  2. GENERADOS (`apifyPortals.ts`, escrito por `scripts/export_apify_portals.py`): una entrada por fuente del
//     catálogo que solo se puede conectar por pago y TIENE actores auditados en la tienda de Apify. No se
//     inventa ningún actor; lo que no está auditado no aparece y el panel lo declara «sin proveedor verificado».
//     Ya vienen en la forma de `Portal` (nombre, frase para el operador, campos que exige cada buscador): aquí
//     solo se suman a los curados y se les pone el aviso de las redes.
//
// IMPORTANTE (honestidad): los buscadores son CANDIDATOS con metadatos revisados; metadatos no es una extracción
// validada. Por eso la app no se fía de ninguno: valida la ficha y el esquema al lanzar, vigila el resultado de
// cada ejecución y pasa al siguiente si falla o devuelve 0 ofertas.
// Es un módulo TypeScript normal, sin atributo de importación: Next lo empaqueta y las pruebas también lo
// ejecutan en Node (`tests/apify-portals.mjs`), así que lo que se prueba es lo que ve el panel.
import { GENERATED_PORTALS } from './apifyPortals';
import { rotationTermsForSource } from './searchBank';

export type Recipe = {
  actor: string; name: string; needs?: string[];
  // Plantilla propia del buscador. Manda sobre la del portal: los repuestos de un mismo portal no
  // siempre comparten contrato (Workana: `query` + `locale` en uno, `searchQuery` en otro, `keyword`
  // + `language` en el tercero). Sin ella se usa la del portal.
  inputTemplate?: Record<string, unknown>;
};
export type Portal = {
  id: string; source: string; name: string; plain: string; caution?: string;
  maxItems: number; testItems: number; query?: string; sites?: string[]; recipes: Recipe[];
  // Términos por los que rota la búsqueda, uno por día UTC: una ejecución sigue siendo UNA búsqueda,
  // así que cubrir varios sinónimos no multiplica el gasto. `query` es el primero de la lista.
  queries?: string[];
  // Países (ISO) por los que rota la búsqueda, uno por día: los portales de varios países (Computrabajo, Bumeran, Jooble) se buscan
  // país a país. Sin lista, se usa el país por defecto de la app. Los buscadores con lista cerrada de países reciben el valor en la forma que admiten.
  countries?: string[];
  // Plantilla de entrada para los actores cuyo contrato no encaja con los sinónimos genéricos
  // (p. ej. Workana espera `country` como código ISO de 2 letras, no «España»). Se guarda en la
  // fila del actor y solo se rellenan los huecos {{query}}, {{max_items}}, etc.
  inputTemplate?: Record<string, unknown>;
};

// Países admitidos por los buscadores de Upwork: España + LatAm hispana (esquemas públicos leídos el 2026-12-15).
const UPWORK_LOCATIONS = [
  'Spain', 'Mexico', 'Colombia', 'Argentina', 'Chile', 'Peru', 'Ecuador', 'Venezuela', 'Uruguay', 'Paraguay',
  'Bolivia', 'Guatemala', 'Costa Rica', 'Panama', 'Dominican Republic', 'Puerto Rico', 'Honduras', 'El Salvador', 'Nicaragua', 'Cuba',
] as const;

const CURATED: Portal[] = [
  {
    // Indeed: las tres recetas están auditadas (`apps/api/career/source_audit.json`) y su esquema se leyó en la página pública de
    // entrada de cada actor (2026-11-23). Las anteriores (boncross, chuckling_hemp, ayeeyee) no estaban auditadas y fallaban con
    // «No se pudo leer el esquema». Cada una lleva su plantilla: los campos y el formato del país NO coinciden entre ellas.
    // 2026-12-02: «asesor comercial» → «cerrador de ventas» (83 ofertas, 0 de perfil, 0,50 USD en una pasada).
    id: 'indeed', source: 'apify-indeed', name: 'Indeed (España)', maxItems: 200, testItems: 10, query: 'closer de ventas',
    queries: ['closer de ventas', 'setter de ventas', 'cold caller', 'televenta', 'closer high ticket', 'cerrador de ventas'],
    plain: 'Uno de los portales con más ofertas comerciales en España.',
    recipes: [
      // 26-dic: pasa de último a primero. Probado en vivo con 5 búsquedas de céntimos: cobra 0,00009 US$ por oferta (misceres, 0,005: 55 veces más),
      // filtra por fecha en origen, trae fecha, empresa y descripción, y cubre los países hispanos. Sin `location`: con «España» fijo no
      // valía para otro país. Es también el buscador del barrido diario por países (`sweep.ts`).
      { actor: 'valig/indeed-jobs-scraper', name: 'Buscador de Indeed D',
        inputTemplate: { title: '{{query}}', country: '{{country_lc}}', limit: '{{max_items}}', datePosted: '7' } },
      { actor: 'misceres/indeed-scraper', name: 'Buscador de Indeed A',
        inputTemplate: { position: '{{query}}', country: 'ES', location: 'España', maxItemsPerSearch: '{{max_items}}' } },
      { actor: 'kaix/indeed-scraper', name: 'Buscador de Indeed B',
        inputTemplate: { keyword: '{{query}}', country: 'ES', location: 'España', maxItems: '{{max_items}}' } },
      { actor: 'borderline/indeed-scraper', name: 'Buscador de Indeed C',
        inputTemplate: { query: '{{query}}', country: 'es', location: 'España', maxRows: '{{max_items}}' } },
      // Repuesto añadido el 2026-12-03 (*inspected* en la API pública: ficha, build `SUCCEEDED`, sin deprecar y esquema leído).
      // Va AL FINAL: solo se usa si los tres de arriba fallan o vuelven sin ofertas. Cobra 0,0001 USD por oferta y hoy lo usan 44.884
      // personas. Su campo de búsqueda es `title` (no «query»), su `country` es una lista cerrada en minúsculas —`{{country_lc}}` da «es»,
      // el valor que acepta; si no encajara, buscaría en EE. UU.— y `datePosted: '7'` es su enum de última semana, dentro de la regla de
      // frescura de 10 días. Descartado `curious_coder/indeed-scraper`: cobra 20 USD AL MES (renta), no por oferta; una renta no entra en
      // `apify_runs.cost_usd`, así que el tope mensual no la vería, y 20 USD se comen el tope entero (15).
    ],
  },
  {
    // El esquema de `haketa/infojobs-scraper` no se pudo leer entero en su página pública (2026-11-23): se mantiene la
    // entrada genérica de la app y se rota el término (una búsqueda al día) para cubrir closer, setter y televenta.
    // 2026-12-01: «comercial a distancia» trajo 199 ofertas y 0 de perfil por 0,46 USD (74 % del gasto de Apify del día): sale y entra «cerrador
    // de ventas». El tope baja de 200 a 100 resultados: la mitad de coste por ejecución con el mismo término.
    id: 'infojobs', source: 'apify-infojobs', name: 'InfoJobs', maxItems: 100, testItems: 10, query: 'closer ventas',
    queries: ['closer ventas', 'setter ventas', 'televenta', 'cerrador de ventas', 'cold calling'],
    plain: 'El portal de empleo más usado en España. Si ya tienes la clave oficial de InfoJobs en la pestaña APIs, esa vía es gratuita y preferible.',
    recipes: [
      { actor: 'haketa/infojobs-scraper', name: 'Buscador de InfoJobs' },
      // Repuesto añadido el 2026-12-03 (*inspected*: build `SUCCEEDED`, sin deprecar, esquema leído; 324 usuarios, pago por evento sin
    // precio unitario publicado = «—»). Va AL FINAL: `haketa` da 65 aprobadas por 0,46 USD (0,007 por aprobada) y hoy es el mejor
    // CPOV del sistema. Pide `query` y `maxItems` (obligatorios) y acepta `sinceDate` con enum: `last-7-days` cabe en la regla de frescura.
      { actor: 'igolaizola/infojobs-scraper', name: 'Buscador de InfoJobs de repuesto',
        inputTemplate: { query: '{{query}}', maxItems: '{{max_items}}', sortBy: 'relevance', sinceDate: 'last-7-days' } },
    ],
  },
  {
    // LinkedIn: un término al día, rotando por el vocabulario canónico del motor (español e inglés).
    // La muestra de 104 ofertas con 1 aprobada no basta para concluir nada (decisión del dueño,
    // 2026-11-22): no se recorta la fuente, se busca mejor. `crawlworks/linkedin-job-scraper`
    // devolvía 404 en la API pública el 2026-11-22 y se sustituye por el candidato auditado
    // `cheap_scraper/linkedin-job-scraper` (campo `keyword` y `maxItems`, que la app sabe rellenar).
    // 2026-12-05, medido con SQL de solo lectura (7 días): 400 filas nuevas → 18 aprobadas → 0,0581 USD
    // por aprobada, la ruta más cara con salida (talent 0,0033 · infojobs 0,0084 · trabajos 0,0097 ·
    // indeed 0,0188). Causa: 319 de 400 llegaron en inglés porque la rotación tenía tres términos
    // ingleses y un cuarto del tope iba al geo de EE. UU. (103644278). Se ajusta al mercado español —
    // términos en español y mercados hispanohablantes — antes de pagar otra pasada; si tras medir no
    // baja de ~0,02 USD por aprobada, se pausa con esta causa escrita (no se deja corriendo por inercia).
    id: 'linkedin', source: 'apify-linkedin', name: 'LinkedIn', maxItems: 100, testItems: 10, query: 'closer de ventas',
    queries: ['closer de ventas', 'closer high ticket', 'setter de ventas', 'cerrador de ventas', 'cierre de ventas', 'closer digital', 'cierre comercial'],
    plain: 'Ofertas públicas de LinkedIn (sin cuentas personales ni datos de contacto).',
    caution: 'LinkedIn limita el uso automático en sus condiciones. Se busca poco volumen y es una decisión tuya (ADR-011). Viene apagado.',
    // Sin EE. UU.: ese geo devuelve anuncios en inglés (la mitad del volumen medido). El mercado de EE. UU.
    // en español se sigue cubriendo con las fuentes que sí filtran por idioma.
    countries: ['ES', 'MX', 'CO', 'AR', 'CL', 'PE'],
    recipes: [
      // 26-dic: primero. Probado en vivo («closer», España, 7 días): 6 ofertas, las 6 de closer y de esa semana, por 0,003 US$. Filtra por título
      // en origen (`INPUT_EXTRAS`), así que no se paga lo que no es. El buscador A cobra 0,001 por oferta y ~1 de cada 20 servía.
      { actor: 'valig/linkedin-jobs-scraper', name: 'Buscador de LinkedIn E',
        inputTemplate: { keywords: '{{query}}', location: '{{country_name}}', datePosted: '{{linkedin_window}}', limit: '{{max_items}}' } },
      // Base de datos de ofertas de LinkedIn ya indexadas (sin raspar la web en vivo): desde 1,50 US$ por 1.000, `limit` mínimo 10.
      // Esquema leído el 2026-11-24: `titleSearch[]`, `locationSearch[]` (nombre de país en inglés), `timeRange` 7d, `removeAgency`,
      // `aiLanguageFilter[]` («Spanish»: así EE. UU. solo trae ofertas en español).
      { actor: 'fantastic-jobs/advanced-linkedin-job-search-api', name: 'Base LinkedIn (Fantastic.jobs)',
        inputTemplate: { titleSearch: ['{{query}}'], locationSearch: ['{{country_name}}'], timeRange: '7d', limit: '{{max_items}}', removeAgency: true, descriptionType: 'text', aiLanguageFilter: ['Spanish'] } },
      // A: esquema leído el 2026-12-01 (`urls[]` de búsqueda de LinkedIn + `limitPerSource`). Sin plantilla LinkedIn le devolvía
      // EE. UU. en inglés (14 d: 320 ofertas, 0 de España). Ahora busca como el propietario: `geoId` 105646813 = España,
      // `f_WT=2` remoto y `f_TPR` la ventana de la pasada (semana o 24 h). 01-dic: el propietario encontró ofertas válidas también
      // en México (103323778), Colombia (100876405) y EE. UU. (103644278): una URL por país y el tope repartido
      // (`{{max_items_per_geo}}` = max_items / 4), así la pasada pide los mismos resultados que antes (~1 US$ por 1.000).
      { actor: 'curious_coder/linkedin-jobs-scraper', name: 'Buscador de LinkedIn A',
        inputTemplate: { urls: ['105646813', '103323778', '100876405'].map(geo => `https://www.linkedin.com/jobs/search/?keywords={{query_url}}&geoId=${geo}&f_WT=2&f_TPR={{linkedin_window}}`), limitPerSource: '{{max_items_per_geo}}' } },
      // Esquemas leídos en la página pública de entrada (2026-11-23). B: `keyword` y `locations` son listas (una búsqueda por
      // término y ubicación: España, LatAm y EE. UU., los tres mercados del producto, para que no mande solo EE. UU.);
      // `publishedAt` r604800 = última semana; sin agencias de reclutamiento ni prácticas/recepción/conductor; únicos para no pagar duplicados. C: `keywords` obligatorio y `location` por defecto
      // «United States» (por eso se fija). A y D: su esquema no se pudo leer; usan la entrada genérica de la app.
      { actor: 'cheap_scraper/linkedin-job-scraper', name: 'Buscador de LinkedIn B',
        inputTemplate: { keyword: ['{{query}}'], locations: ['España', 'México', 'Colombia', 'Argentina', 'Chile'], publishedAt: '{{linkedin_window}}', excludeRecruitingAgencies: true,
          jobTitleExclude: ['intern', 'internship', 'becario', 'prácticas', 'receptionist', 'recepcionista', 'driver', 'conductor'], saveOnlyUniqueItems: true, maxItems: '{{max_items}}' } },
      { actor: 'gopalakrishnan/linkedin-jobs', name: 'Buscador de LinkedIn C',
        inputTemplate: { keywords: '{{query}}', location: 'España', maxResults: '{{max_items}}' } },
      { actor: 'harvestapi/linkedin-job-search', name: 'Buscador de LinkedIn D' },
      // Repuesto añadido el 2026-12-03 (*inspected*: ficha, build `SUCCEEDED`, sin deprecar y esquema leído; 48.216 usuarios, 0,0004 USD
      // por oferta). Al final de la cascada y con su campo real: `keywords` (cadena) y `limit`; su `datePosted` es el enum `r…` de
      // LinkedIn, así que usa `{{linkedin_window}}` igual que el buscador B (una semana por defecto; 24 h cuando la regla lo pide).
      // `{{country_name}}` respeta el país del día (España, LatAm o EE. UU.), no fija España como C. Descartado `bebity/linkedin-jobs-scraper`:
      // renta de 15 USD al mes, fuera de `cost_usd` (el tope mensual no la vería) y por el importe del tope entero.
    ],
  },
  {
    // Workana: mercado de proyectos freelance de ventas en España y LatAm (P04B). «ventas» a secas
    // traía proyectos de cualquier cosa: se busca por términos de cierre, uno al día, con la categoría
    // de ventas del actor principal. NO se le pasa `country` (espera un código ISO de dos letras) ni se
    // infiere sueldo del presupuesto: un presupuesto por proyecto no es un salario.
    // Los esquemas leídos el 2026-11-22 no coinciden entre buscadores: A usa `query`/`locale`/`maxPages`,
    // B exige `searchQuery`/`maxRequestsPerCrawl` y C usa `keyword`/`language`. Por eso cada uno lleva
    // su plantilla; con la común, B no arrancaba (le faltaba su campo obligatorio) y C buscaba sin filtro.
    id: 'workana', source: 'apify-workana', name: 'Workana', maxItems: 100, testItems: 10, query: 'closer de ventas',
    queries: ['closer de ventas', 'setter de ventas', 'cold caller', 'cierre de ventas', 'closer high ticket', 'cerrador de ventas'],
    plain: 'Proyectos freelance de ventas en España y LatAm. El presupuesto es por proyecto, no un sueldo.',
    inputTemplate: { query: '{{query}}', category: 'sales-marketing', locale: 'es', maxItems: '{{max_items}}', maxPages: 5 },
    recipes: [
      { actor: 'automation-lab/workana-freelance-projects-scraper', name: 'Buscador de Workana A' },
      { actor: 'getdataforme/workana-job-scraper', name: 'Buscador de Workana B',
        inputTemplate: { searchQuery: '{{query}}', maxRequestsPerCrawl: 5 } },
      { actor: 'gio21/workana-scraper', name: 'Buscador de Workana C',
        inputTemplate: { keyword: '{{query}}', language: 'es', maxItems: '{{max_items}}' } },
    ],
  },
  {
    // Upwork: proyectos freelance de closer/setter/cold calling (cuentan igual que un empleo, decisión del dueño 2026-11-23). Una
    // ejecución = un término, rotando por día. `cookies` y `sessionToken` se dejan VACÍOS (ADR-011: nunca credenciales de cuentas).
    // El presupuesto de un proyecto no es un sueldo (P04B). Esquemas leídos en la página pública de entrada (2026-11-23).
    // 2026-12-15: la descripción ya llega al 100 % y las aprobadas seguían en 1-5 por pasada; la causa medida era el alcance (inglés, fuera de
    // España y LatAm). Se buscan términos en español e inglés y las dos recetas filtran por país (España + LatAm hispana):
    // `location` es una lista de países en ambos esquemas, así que da igual cuál arranque primero en la cascada.
    id: 'upwork', source: 'apify-upwork', name: 'Upwork', maxItems: 50, testItems: 10, query: 'sales closer',
    queries: ['sales closer', 'closer de ventas', 'appointment setter', 'setter de ventas', 'cold caller'],
    plain: 'Proyectos freelance de closer, setter y cold calling en Upwork. El presupuesto es por proyecto, no un sueldo.',
    caution: 'Upwork limita el uso automático en sus condiciones. Se busca poco volumen y nunca con cuentas ni cookies (ADR-011).',
    recipes: [
      { actor: 'neatrat/upwork-job-scraper', name: 'Buscador de Upwork A',
        inputTemplate: { query: '{{query}}', location: [...UPWORK_LOCATIONS], pagesToScrape: 1, perPage: 20, maxJobAge: 7 } },
      { actor: 'blackfalcondata/upwork-scraper', name: 'Buscador de Upwork B',
        inputTemplate: { query: '{{query}}', location: [...UPWORK_LOCATIONS], maxResults: '{{max_items}}', compact: false, skipReposts: true } }, // 2026-12-08: `compact: false` para que llegue la descripción; 2026-12-15: `location` acota a España + LatAm hispana
    ],
  },
  {
    id: 'infoempleo', source: 'apify-infoempleo', name: 'Infoempleo', maxItems: 100, testItems: 10, query: 'closer de ventas',
    queries: ['closer de ventas', 'setter de ventas', 'televenta', 'cerrador de ventas'],
    plain: 'Portal de empleo en España: ofertas comerciales y de televenta.',
    recipes: [
      { actor: 'bibian/infoempleo-jobs-scraper', name: 'Buscador de Infoempleo',
        inputTemplate: { keywords: '{{query}}', location: 'España', maxItems: '{{max_items}}' } },
      // Repuesto añadido el 2026-12-03 (*inspected*: build `SUCCEEDED`, sin deprecar, esquema leído; 2 usuarios, pago por evento sin
      // precio publicado). Cubre Infoempleo, Empléate, Trabajos.com y Ticjob: `sources` elige el portal (`trabajos` en el de Trabajos.com)
      // y `publishedWithinDays` es su filtro de fecha. Sin `location`: no se le inventa una provincia que el actor no pide.
      { actor: 'bibian/spain-jobs-scraper', name: 'Buscador de Infoempleo de repuesto',
        inputTemplate: { keywords: '{{query}}', sources: ['infoempleo'], maxItems: '{{max_items}}', publishedWithinDays: 7, includeDescriptions: true } },
    ],
  },
  {
    id: 'simplyhired', source: 'apify-simplyhired', name: 'SimplyHired', maxItems: 100, testItems: 10, query: 'sales closer',
    queries: ['sales closer', 'appointment setter', 'cold caller', 'high ticket closer'],
    plain: 'Agregador de ofertas (sobre todo EE. UU., con trabajo remoto). Búsqueda de closer, setter y cold calling.',
    recipes: [
      { actor: 'memo23/simplyhired-jobs-scraper', name: 'Buscador de SimplyHired A',
        inputTemplate: { keyword: '{{query}}', location: 'Remote', maxItems: '{{max_items}}' } },
      { actor: 'shahidirfan/Simplyhired-Job-Scraper', name: 'Buscador de SimplyHired B',
        inputTemplate: { keyword: '{{query}}', location: 'Remote', results_wanted: '{{max_items}}', max_pages: 2 } },
    ],
  },
  {
    id: 'jooble', source: 'apify-jooble', name: 'Jooble', maxItems: 100, testItems: 10, query: 'closer de ventas',
    queries: ['closer de ventas', 'setter de ventas', 'televenta', 'cold caller'],
    countries: ['ES', 'MX', 'CO', 'AR', 'CL', 'PE'],
    plain: 'Agregador con cobertura en España y LatAm. Si tienes la clave oficial de Jooble, esa vía es gratuita y preferible.',
    recipes: [
      { actor: 'agentx/jooble-jobs-scraper', name: 'Buscador de Jooble A',
        inputTemplate: { keyword: '{{query}}', country: '{{country_name}}', max_results: '{{max_items}}' } },
      { actor: 'ahmed_jasarevic/jooble-scraper', name: 'Buscador de Jooble B',
        inputTemplate: { searchQueries: ['{{query}}'], country: 'es', maxItems: '{{max_items}}' } },
    ],
  },
  {
    id: 'multi', source: 'apify-jobspy', name: 'Varios portales a la vez', maxItems: 650, testItems: 10,
    plain: 'Un solo buscador que mira Indeed, LinkedIn, Glassdoor y Google Jobs en una pasada.',
    // Repuesto añadido el 2026-12-03 (*inspected*: ficha, build `SUCCEEDED`, sin deprecar y esquema leído; 7.817 usuarios). Mira varios
    // portales en una pasada, como JobSpy, que no declara esquema: si JobSpy falla, el portal se queda sin buscador. Cobra POR EVENTO y
    // la tienda no publica el precio unitario: el coste por oferta es «—» (no 0), y por eso va ÚLTIMO y sin `maxResults` —manda su
    // defecto (20 por portal) y el tope de la ejecución (`maxItems`) recorta el total; pedirlo por portal multiplicaría el gasto por cuatro.
    // `searchTerms` y `sites` son listas; `countryIndeed` es un código en minúsculas («spain»), así que usa `{{country_slug}}` (con
    // `{{country_name}}` devolvería «Spain» y caería al defecto, EE. UU.). `{{hours_old}}` es la ventana de la app (240 h), no una inventada.
    recipes: [
      { actor: 'aakash19/jobspy', name: 'Buscador multi-portal' },
      { actor: 'openclawai/job-board-scraper', name: 'Buscador multi-portal de repuesto',
        inputTemplate: { searchTerms: ['{{query}}'], location: '{{location}}', sites: '{{sites}}', countryIndeed: '{{country_slug}}', hoursOld: '{{hours_old}}' } },
      // Segundo repuesto (2026-12-03, *inspected*: build `SUCCEEDED`, sin deprecar, esquema leído; 491 usuarios, pago por evento sin precio
      // publicado = «—»). Pide listas (`queries`, `locations`) y `platforms`; `country` va en ISO (`{{country_iso}}` → «ES», su defecto es
      // «US») y `hoursOld` es la ventana de la app. `maxResults` sí se fija aquí: es su tope por plataforma, no por pasada.
      { actor: 'khadinakbar/jobs-scraper', name: 'Buscador multi-portal de repuesto 2',
        inputTemplate: { queries: ['{{query}}'], locations: ['{{location}}'], platforms: '{{sites}}', country: '{{country_iso}}', isRemote: true, hoursOld: '{{hours_old}}', maxResults: '{{max_items}}' } },
    ],
  },
];

// Redes y comunidades: sus condiciones limitan el uso automático (ADR-011). La advertencia viaja en la tarjeta
// para que la decisión de activarlas sea explícita, igual que en LinkedIn.
const SOCIAL = new Set(['facebook', 'telegram', 'reddit', 'skool', 'linkedin-posts']);
const SOCIAL_CAUTION = 'Es una red o comunidad: sus condiciones limitan el uso automático. Se busca poco volumen y es una decisión tuya (ADR-011). Viene apagado.';
const CURATED_CODES = new Set(CURATED.map(p => p.id));

// Un portal curado manda: si el generador algún día repitiera uno, se queda el de arriba (su texto y su plantilla).
const GENERATED: Portal[] = GENERATED_PORTALS
  .filter(p => !CURATED_CODES.has(p.id))
  .map(p => (SOCIAL.has(p.id) ? { ...p, caution: SOCIAL_CAUTION } : p));

// Plantillas propias de buscadores generados, leídas de su página pública de entrada (2026-11-24; *inspected*). Antes recibían la
// entrada genérica con «Spain» y «España» y fallaban con HTTP 400 (país fuera de su lista cerrada) o devolvían 0 (provincia «España»
// en un portal argentino). Los buscadores sin plantilla aquí siguen con la entrada adaptada a su esquema, que ahora respeta sus listas.
const OVERRIDES: Record<string, { countries?: string[]; add?: Recipe[]; last?: Recipe[]; first?: string[]; recipes?: Record<string, Record<string, unknown>> }> = {
  computrabajo: { countries: ['MX', 'CO', 'AR', 'CL', 'PE'],
    // Buscadores añadidos delante tras la propuesta del propietario (2026-11-24); contrato leído de su página pública de entrada.
    // abotapi: `mode` obligatorio, `searchQueries[]`, `countries[]` en minúsculas; las opiniones de empresas (`fetchReviews`) se apagan: cuestan y no son ofertas.
    // reventadata: `country` (minúsculas, una sola) y `searchQueries[]`.
    add: [
      { actor: 'abotapi/computrabajo-jobs-scraper', name: 'Computrabajo · varios países', inputTemplate: { mode: 'search', searchQueries: ['{{query}}'], countries: ['{{country_lc}}'], fetchReviews: false, maxReviews: 0, maxItems: '{{max_items}}' } },
      { actor: 'reventadata/computrabajo-scraper', name: 'Computrabajo · reventadata', inputTemplate: { country: '{{country_lc}}', searchQueries: ['{{query}}'], maxItems: '{{max_items}}' } },
    ], recipes: {
    'shahidirfan/computrabajo-jobs-scraper': { keyword: '{{query}}', countryCode: '{{country_lc}}', maxJobs: '{{max_items}}' },
  } },
  laborum: { countries: ['AR', 'MX', 'PE', 'CL'],
    // bibian: los 7 países de la red Bumeran (Bumeran, Zonajobs, Laborum, Multitrabajos, Konzerta); `countries[]` con el nombre en minúsculas y `keywords` en texto.
    add: [{ actor: 'bibian/latam-jobs-bumeran-scraper', name: 'Red Bumeran · 7 países', inputTemplate: { countries: ['{{country_slug}}'], keywords: '{{query}}' } }],
    recipes: {
    'blackfalcondata/bumeran-scraper': { query: '{{query}}', country: '{{country_iso}}', postedWithin: '7days', maxResults: '{{max_items}}' },
    'memo23/bumeran-job-scraper': { searchQueries: ['{{query}}'] },
    'shahidirfan/bumeran-jobs-scraper': { keyword: '{{query}}' },
  } },
  'occ-mundial': { countries: ['MX'],
    // unfenced-group: `keyword` y `maxResults` (nombres que la entrada adaptada ya reconoce); desde 0,79 US$ por 1.000 ofertas.
    add: [{ actor: 'unfenced-group/occ-com-mx-scraper', name: 'OCC Mundial · unfenced' }], recipes: {} },
  // Empresas: el actor de Fantastic.jobs busca por título (`titleSearch[]`) y devuelve la descripción en texto; los otros tres listan
  // tableros enteros de UNA empresa (90 «Personal Trainer» sin descripción el 2026-11-24). Esquema leído (*inspected*): `limit` mínimo 200 (1,20 US$/1.000).
  company: { first: ['fantastic-jobs/greenhouse-jobs-api'], recipes: {
    'fantastic-jobs/greenhouse-jobs-api': { titleSearch: ['{{query}}'], locationSearch: ['{{country_name}}'], descriptionType: 'text', limit: 200 },
  } },
  // Elempleo: el primer actor (logiover) no devuelve descripción por diseño y todo se descartaba por `sin_descripcion`. `scrapers_lat` la trae con
  // `withDetails` (esquema leído, *inspected* 2026-11-24: `keywords[]`, `maxJobs`, `withDetails`, `sort`). Sin probar contra el actor real: «Probar ruta».
  elempleo: { first: ['scrapers_lat/elempleo-scraper'], recipes: {
    'scrapers_lat/elempleo-scraper': { keywords: ['{{query}}'], maxJobs: '{{max_items}}', withDetails: true, sort: 'date' },
  } },
  eures: { recipes: { 'dadhalfdev/eures-jobs-scraper': { keywords: '{{query}}', country: 'es' } } },
  // Repuestos añadidos AL FINAL de portales generados (2026-12-03, *inspected*: build `SUCCEEDED`, sin deprecar y esquema leído en la API
  // pública). No salen de `source_audit.json` —ese barrido solo lista candidatos de la tienda— y por eso van en `last`, con su plantilla.
  // Trabajos.com usa el mismo actor que Infoempleo con `sources: ['trabajos']`; Torre busca por `roles[]` (inventario «software engineer»:
  // nuestro término es el que pide); Milanuncios por `keywords`; Skool EXIGE `startUrls`, que son las direcciones de Fuentes (sin ninguna,
  // la ejecución se corta con aviso en vez de salir a ciegas) y recibe textos, no objetos.
  trabajos: { last: [{ actor: 'bibian/spain-jobs-scraper', name: 'Buscador de Trabajos.com de repuesto',
    inputTemplate: { keywords: '{{query}}', sources: ['trabajos'], maxItems: '{{max_items}}', publishedWithinDays: 7, includeDescriptions: true } }], recipes: {} },
  torre: { last: [{ actor: 'oswaldocarabano/torre-jobs-recruiters-scraper', name: 'Buscador de Torre de repuesto',
    inputTemplate: { roles: ['{{query}}'], remoteOnly: true, status: 'open', scrapeDetails: true, maxItems: '{{max_items}}' } }], recipes: {} },
  milanuncios: { last: [{ actor: 'rastriq/milanuncios-scraper', name: 'Buscador de Milanuncios de repuesto',
    inputTemplate: { keywords: '{{query}}', fetchDetails: true, maxItems: '{{max_items}}' } }], recipes: {} },
  // Skool: `maxPosts` va en 10 A PROPÓSITO, no con `{{max_items}}` (100): cobra ~0,035 USD por publicación, así que 100 serían
  // 3,5 USD por pasada y solo el tope de 2 USD por ejecución lo cortaría a mitad. 10 publicaciones ≈ 0,35 USD.
  skool: { last: [{ actor: 'crustapi/skool-content-scraper', name: 'Buscador de Skool de repuesto',
    inputTemplate: { startUrls: '{{start_urls_text}}', scrapePosts: true, scrapeMembers: false, scrapeComments: false, scrapeClassroom: false, maxPosts: 10 } }], recipes: {} },
  // Telegram: sin `collectMessages` ni `scrapeLastNDays` el actor devolvía fichas de perfil (username/fullName/bio) sin título ni enlace;
  // ahora se le piden mensajes de los últimos 7 días de los canales de «Direcciones a vigilar». El esquema del actor declara
  // `scrapeLastNDays` como integer (15-dic verificado en `https://apify.com/tri_angle/telegram-scraper/input-schema`), no texto.
  telegram: { recipes: { 'tri_angle/telegram-scraper': { profiles: '{{target_names}}', collectMessages: true, scrapeLastNDays: 7 } } },
};
const withOverrides = (p: Portal): Portal => {
  const o = OVERRIDES[p.id]; if (!o) return p;
  // `add` entra DELANTE (propuesta del propietario) y `last` AL FINAL (repuesto: solo si los de siempre fallan); ninguno duplica un actor
  // que el portal ya tiene.
  const fresh = (list: Recipe[]) => list.filter(a => !p.recipes.some(r => r.actor.toLowerCase() === a.actor.toLowerCase()));
  return { ...p, ...(o.countries ? { countries: o.countries } : {}), recipes: [...fresh(o.add ?? []), ...p.recipes, ...fresh(o.last ?? [])]
    .map(r => { const t = o.recipes?.[r.actor.toLowerCase()]; return t ? { ...r, inputTemplate: t } : r; })
    .sort((a, b) => { const i = (r: Recipe) => { const k = (o.first ?? []).indexOf(r.actor.toLowerCase()); return k < 0 ? 99 : k; }; return i(a) - i(b); }) };
};

export const PORTALS: Portal[] = [...CURATED, ...GENERATED.map(withOverrides)];

export const portalBySource = (source: string) => PORTALS.find(p => p.source === source);
export const portalById = (id: string) => PORTALS.find(p => p.id === id);

/** Día UTC desde la época: la rotación no depende de la hora ni del arranque del proceso. */
export const dayIndex = (now = Date.now()): number => Math.floor(now / 86_400_000);

/**
 * Búsqueda de hoy para el portal: rota por su lista de términos un día cada uno. Devuelve `undefined`
 * solo si el portal no declara ninguna búsqueda. Una ejecución = un término, así que el coste diario
 * no cambia y el resto de sinónimos se cubren a lo largo de la semana.
 */
/** Lista de términos del portal (la suya o el banco de su idioma y canal); base de la rotación y de las reglas de búsqueda. */
export function queriesFor(portal: Pick<Portal, 'query' | 'queries'> & { source?: string }): string[] {
  // Un portal sin lista propia rota por el banco de términos de su idioma y canal: nunca la búsqueda combinada de TODOS los
  // términos con OR, que algunos actores rechazan (Trabajos.com: máximo 100 caracteres) y que mezcla perfiles en una sola búsqueda.
  return portal.queries?.length ? portal.queries : portal.query ? [portal.query] : portal.source ? rotationTermsForSource(portal.source) : [];
}

export function queryForDay(portal: Pick<Portal, 'query' | 'queries'> & { source?: string }, now = Date.now()): string | undefined {
  const list = queriesFor(portal);
  return list.length ? list[dayIndex(now) % list.length] : undefined;
}

/** País (ISO) de la búsqueda de hoy en un portal de varios países; `undefined` si el portal no rota por países. */
export function countryForDay(portal: Pick<Portal, 'countries'>, now = Date.now()): string | undefined {
  return portal.countries?.length ? portal.countries[dayIndex(now) % portal.countries.length] : undefined;
}
