// closer-ia-ops — motor de recogida en la nube (Cloudflare Worker + D1).
// Principios del repo: evidencia raw inmutable (append-only), separada del procesado;
// org-scoped; nunca inventar fuentes (solo canales verificados); fallo de una fuente
// no oculta las demás; exposición honesta de lo desconocido (application_type: unknown).

const ORG = 'cloud-wdc';
const UA = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36';
const COLLECTION_INTERVAL_MS = 6 * 60 * 60 * 1000; // refresco si la última recogida > 6 h
// Tope de TIEMPO de la pasada que se lanza desde una lectura con `ctx.waitUntil`. La plataforma corta
// esas tareas 30 s después de responder: una pasada completa (40 fuentes, ~110 s en el POST) moría a
// mitad y dejaba el run en `running` para siempre, con el embudo en «—». Medido el 2026-12-06: cinco
// runs (15:20–15:43Z) muertos a los 18–22 s, los cinco en `fuente:freehire-latam-closer`. El tope deja
// margen a la fuente más lenta (15 s de `timeout`): 12 + 15 = 27 s < 30 s.
const WAIT_UNTIL_BUDGET_MS = 12000;
// Y un tope de FUENTES por pasada de fondo: 2. El reloj solo no basta —una fuente puede tardar 15 s
// ella sola y comerse el presupuesto—, y sin tope la pasada se quedaba en la primera fuente lenta
// pasada tras pasada. Con 2 fuentes, 40 fuentes se cubren en 20 lecturas y el cron hace el barrido
// completo cada 6 h.
const WAIT_UNTIL_MAX_SOURCES = 2;
// Suelo entre pasadas de fondo. Como cada una aplaza a propósito (mide 2 de 40), `hasPendingSources`
// sería siempre verdadero y el intervalo de 6 h no frenaría nada: cada lectura abriría una pasada y
// pagaría sus escrituras. Con 10 minutos, una sesión de panel no dispara una pasada por clic.
const BACKGROUND_MIN_GAP_MS = 10 * 60 * 1000;
// Objetivo del propietario (2026-12-07): MÁS del 80 % de las fuentes gratis dando ofertas cualificadas.
// Vive aquí arriba porque la superficie de pruebas lo exporta y un `const` posterior quedaría en TDZ.
const FUENTES_OBJETIVO_PCT = 80;
// La regla del repo: una fuente «da» si dio al menos una oferta cualificada en los últimos 7 días. El
// umbral del propietario se mide sobre ESA ventana, no sobre la última pasada (que puede ser de hace una
// hora o de ayer y no dice nada del «siempre»).
const FREE_WINDOW_DAYS = 7;
// Cobertura mínima para que una pasada publique TASA de ofertas. Las pasadas de fondo miden 2 fuentes y
// aplazan el resto a propósito (`WAIT_UNTIL_MAX_SOURCES`), así que con 2 de 31 el «100 %» no dice
// nada: medido en producción el 2026-12-07T22:37Z, el embudo publicó 2/2 = 100 % y ocultó que 29
// fuentes no se habían medido.
//
// **100 % desde el 2026-12-08** (decisión del propietario): la tasa de ofertas solo se publica si se
// midió el catálogo ENTERO. Con 27 de 30 medidas, el 96,3 % se calculaba sobre 27 y se publicaba como
// si fuera el del catálogo; ahora la pasada queda declarada incompleta (`pct: null`, `cumple: null`) con
// las fuentes que faltaron y su causa. El 80 % sigue siendo el OBJETIVO de la cifra, no la cobertura.
const FUENTES_COBERTURA_MIN_PCT = 100;
const MAX_ITEMS_PER_SOURCE = 300;
// Vigencia del catálogo: ventana de 10 días; el refresco (escrita D1) solo se
// paga cuando la ventana queda a punto de vencer (< REFRESH_AHEAD_MS de vida).
// Con tick cada 6 h, una oferta conocida pasa de ~40 escritas de vigencia en su
// vida útil a ~1-2: el componente que aún escalaba con el catálogo cae ~10×.
const CATALOG_WINDOW_MS = 10 * 86400000;
const REFRESH_AHEAD_MS = 2 * 86400000;
// Vocabulario de búsqueda de closer: sólo términos que en la medición real (2026-10-26) devolvieron
// ofertas en español y remotas. Un término = una petición pública; se rotan por día para que el
// presupuesto de subrequests del Worker no deje fuera ninguna fuente.
const CLOSER_TERMS = [
  'closer', 'closer remoto', 'remote closer', 'closer de ventas', 'sales closer',
  'cierre comercial', 'cierre de ventas', 'cierre de negocios', 'cerrador de ventas',
  'high ticket', 'inside sales', 'setter', 'agendador', 'comercial remoto',
  'asesor comercial remoto', 'agente comercial remoto', 'ejecutivo comercial remoto',
  'ventas remotas', 'closing sales', 'televentas remoto',
  // Formas online/remoto/digital que se publican (2026-11-29, orden del propietario). Máximo 30 términos en total
  // (tests/engine/terms.mjs: el vocabulario se recorre en ≤ 5 días); más variantes viven en el banco de las demás fuentes.
  'closer online', 'closer digital', 'cerrador online', 'cerrador remoto',
];
// Términos de búsqueda de SDR y de cold caller. No estaban en el banco y por eso FreeHire España
// devolvía 1.506 account executive y 3 sdr en España (sesión 190): lo que no se pide no se recoge.
// Son términos de BÚSQUEDA, no de clasificación: el vocabulario del motor no cambia.
const SDR_TERMS = ['sdr', 'bdr', 'prospeccion'];
const COLD_TERMS = ['teleoperador', 'cold caller', 'call center'];
const SEARCH_BANKS = { closer: CLOSER_TERMS, sdr: SDR_TERMS, cold_caller: COLD_TERMS };
// Vocabulario propio de los DOS conectores de Workable (2026-12-07): el plan compartido les daba un
// término de `sdr` y otro de `cold caller`, y eso devuelve SDR en inglés (Teleperformance) en cualquier
// país. Medido con la API real el 2026-12-07: `sdr` da 20 filas en México y todas son «Sales Development
// Representative» en inglés; con los términos españoles hay inventario de verdad —`comercial` 16 filas
// en España (14 cualificadas), 20 en México/Colombia/Argentina; `ventas` 1 en España pero 20 en México y
// 6 en Colombia («Ejecutivo de ventas»); `setter` 20/20/20; `closer` 6/17/11—. Los cuatro términos son
// los que pidió el propietario; un `fetch` por término, el coste no cambia por añadir `ventas`.
// 2026-12-18 (tarde): barrido real por término en las dos fuentes de Workable; se separan los
// vocabularios y se miden las cualificadas con los gates reales. España: `comercial` 2, `account
// executive` +1 (Enterprise Account Executive - EMEA); `ventas`, `closer`, `setter`, `sdr` no suman.
// LATAM: `comercial` + `ventas` + `setter` + `account executive` → 7 cualificadas en México, Colombia,
// Argentina y Chile; `closer` no suma. El coste declarado sube +4 por el cuarto término de LATAM.
const WORKABLE_TERMS_ES = ['comercial', 'account executive'];
const WORKABLE_TERMS_LATAM = ['comercial', 'ventas', 'setter', 'account executive'];
// Vocabulario propio de SmartRecruiters (2026-12-19): medido con el conector real y presupuesto
// compartido de 10 detalles, `vendedor` → 9 cualificadas únicas y `comercial` → 2; con el plan
// anterior (`comercial`, `closer de ventas`, `asesor comercial`, `agente comercial`, `ventas`) la
// fuente daba 2-3. Se conservan 2 términos × 2 intentos + 10 detalles = 14 de coste declarado.
const SR_TERMS = ['vendedor', 'comercial'];
// Jobgether: su feed SIN filtro es genérico y en inglés (por eso se retiró el 2026-12-07: el conector
// pedía `/api/v1/jobs?limit=100`, sin `keyword`, y de ahí no salía una sola ficha en español). Medido en
// vivo el 2026-12-08 con estos términos: 241 ofertas únicas en 6 búsquedas × 2 páginas, **237 con título
// en español** («Closer de Ventas», «Setter B2B», «Ejecutivo de ventas», «Teleoperadores» en Perú,
// Colombia, España). Seis términos rotan de tres en tres por día.
// El abanico que pidió el propietario: ventas, comercial, closer, setter, asesor, teleoperador. `asesor`
// cubre «asesor comercial» (es subcadena) y mide lo mismo: el 2026-12-08, `asesor` → 50 únicas / 50 con
// título en español, `asesor comercial` → 50 / 50. Se queda el corto, que además alcanza «Asesor de ventas».
const JOBGETHER_TERMS_ES = ['ventas', 'comercial', 'closer', 'setter', 'asesor', 'teleoperador'];
// RemotoJOB (2026-12-18): el feed general `/feed/` trae las 20 últimas fichas y es técnico en inglés
// (0 cualificadas medidas). Su WordPress acepta búsqueda por término en el mismo feed (`/feed/?s=…`),
// y con estos tres términos devuelve ofertas comerciales en español con cuerpo: medido hoy con los
// gates reales, `ventas` 6 cualificadas, `comercial` +1 nueva y `closer` +2 nuevas = 9 únicas.
// `setter`, `asesor` y `teleoperador` solo trajeron fichas viejas (>24 días) o sin idioma: no entran.
const REMOTOJOB_TERMS_ES = ['ventas', 'comercial', 'closer'];
// Freelancer.com (2026-12-18): con el plan compartido (`sdr`, `teleoperador`) solo traía encargos
// en inglés (0 cualificadas). Sus encargos comerciales en español están bajo `comercial` y `ventas`:
// medido en vivo, `comercial` 11 proyectos / 3 con perfil / 1 cualificada solo con el resumen y `ventas`
// 18 / 3 / 1 (el detalle de las de título español puede aprobar más). Se conserva el coste 2 + 8.
const FREELANCER_TERMS_ES = ['cierre de ventas', 'comercial remoto'];
// Ofertas por petición de cada uno de los dos conectores: es la capacidad con la que se declara su coste
// por resultado (`declaredCost`), y la que se pide en la URL.
const JOBGETHER_PAGE_SIZE = 25;
const GETONBRD_PAGE_SIZE = 50;
// Su API **no publica descripción** (verificado el 2026-12-08: `/api/v1/jobs/<id>` 404, y el listado solo
// trae id/title/company/url/location/remote/contractType/experience/jobFunctions/postedAt). Sin cuerpo, el
// gate de idioma no puede verificar nada: la primera pasada con la fuente conectada dio 116 fichas
// aceptadas y **0** `idioma_ok`. El cuerpo sí está en la página de la oferta, así que se pide el detalle de
// las que tienen título en español (las únicas que pueden cambiar de veredicto), con presupuesto acotado
// —mismo criterio que Freelancer—. 8 detalles por pasada.
const JOBGETHER_DETAIL_BUDGET = 8;
// El cuerpo viene escapado dentro del HTML de la página (la ficha la pinta el cliente): se busca el bloque
// de texto más largo entre comillas con saltos `\n`, que es la descripción real, no el chrome de la web.
function jobgetherDescription(html) {
  let best = '';
  for (const m of String(html || '').matchAll(/"((?:[^"\\]|\\.){600,})"/g)) {
    const raw = m[1];
    if (!raw.includes('\\n')) continue;
    const text = raw.replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/<[^>]*>/g, ' ').replace(/&[a-z]+;/g, ' ').replace(/\s+/g, ' ').trim();
    if (text.length > best.length && /ventas|comercial|cliente|equipo|experiencia/i.test(text)) best = text;
  }
  return best.slice(0, 20000);
}
// Freelancer: la lista devuelve `preview_description` vacío en la mayoría del inventario, pero el
// detalle público sí trae el encargo completo. Solo se paga por las que pueden cambiar de veredicto
// (título español): medido el 2026-12-07, los 2 títulos en español de las 85 fichas vivas devuelven
// 1.876 y 1.365 caracteres y **aprueban** el gate de idioma, mientras los 83 títulos ingleses no.
const FREELANCER_DETAIL_BUDGET = 8;
// Stem sin cierre de palabra a propósito: «prospecc» tiene que casar con «prospección» y «telef» con
// «telefónica»; con `\b` final no casaban y el detalle no se pedía nunca (medido en la prueba).
const SPANISH_TITLE = /\b(comercial|ventas|closer|cierre|prospecc|telef|telemark|asesor|agente|ejecutiv|vendedor|setter|remot|espan|espana|latam)/;
function freelancerDetailBudget(source = {}) {
  const n = Number(source.detailBudget);
  return Number.isFinite(n) && n >= 0 ? Math.min(n, 10) : FREELANCER_DETAIL_BUDGET;
}
// Cupo por familia: cada pasada con 2+ huecos reserva uno de sdr y uno de cold caller; el resto, cierre.
// Con un solo hueco la familia rota por día, para que ninguna se quede sin turno.
const TERM_QUOTA = { closer: 2, sdr: 1, cold_caller: 1 };
const QUOTA_ORDER = ['closer', 'sdr', 'cold_caller'];

// Reparto determinista por día (comprobable y sin estado guardado): devuelve [{ term, family }].
// Las familias se intercalan para que, si el presupuesto de subrequests corta a media fuente, no se
// quede siempre fuera la misma. Dentro de cada familia la ventana avanza `cupo` posiciones al día.
function termPlan(perRun, when = new Date()) {
  const day = Math.floor(Date.parse(`${when.toISOString().slice(0, 10)}T00:00:00Z`) / 86400000);
  const total = QUOTA_ORDER.reduce((n, family) => n + SEARCH_BANKS[family].length, 0);
  const size = Math.max(1, Math.min(perRun || 3, total));
  const quota = { closer: 0, sdr: 0, cold_caller: 0 };
  if (size === 1) quota[QUOTA_ORDER[day % QUOTA_ORDER.length]] = 1;
  else {
    quota.sdr = 1;
    quota.cold_caller = 1;
    quota.closer = size - 2;
    // Un banco vacío no se inventa: su hueco va a cierre.
    for (const family of ['sdr', 'cold_caller']) if (!SEARCH_BANKS[family].length) { quota.closer += quota[family]; quota[family] = 0; }
  }
  const picked = { closer: 0, sdr: 0, cold_caller: 0 };
  const slots = [];
  while (slots.length < size) {
    for (const family of QUOTA_ORDER) {
      if (slots.length >= size || picked[family] >= quota[family]) continue;
      const bank = SEARCH_BANKS[family];
      const index = (day * Math.max(1, quota[family]) + picked[family]) % bank.length;
      slots.push({ term: bank[index], family });
      picked[family] += 1;
    }
  }
  return slots;
}

// Lo que piden los extractores: solo los términos, en el orden del plan.
function pickTerms(perRun, when = new Date()) {
  return termPlan(perRun, when).map(slot => slot.term);
}

// Rotación declarada en el run: qué términos y cuántos por familia se pidieron, para poder medir su
// rendimiento en la pasada siguiente sin adivinar. `null` para fuentes que no buscan por término.
function declaredTerms(source, when = new Date()) {
  if (!source?.terms) return null;
  // Una fuente con vocabulario propio declara ESE vocabulario: si el plan compartido dijera «sdr» y la
  // petición fuera «comercial», el run mentiría sobre lo que pidió.
  if (Array.isArray(source.termsList) && source.termsList.length) {
    const terms = fixedTerms(source.termsList, source.termsPerRun || 3, when);
    const by_family = terms.reduce((acc, term) => {
      const family = Object.keys(SEARCH_BANKS).find(f => SEARCH_BANKS[f].includes(term)) ?? 'propio';
      acc[family] = (acc[family] ?? 0) + 1; return acc;
    }, {});
    return { terms, by_family };
  }
  const slots = termPlan(source.termsPerRun || 3, when);
  return {
    terms: slots.map(slot => slot.term),
    by_family: slots.reduce((acc, slot) => { acc[slot.family] = (acc[slot.family] ?? 0) + 1; return acc; }, {}),
  };
}
// Peticiones que costará una fuente: el Worker tiene un tope de subrequests POR INVOCACIÓN y,
// cuando se agota, las últimas fuentes fallaban con «Too many subrequests». Se cuenta antes
// para aplazar (declarado) en vez de romper, y el orden rota por día para que ninguna se
// quede siempre al final.
// FreeHire pide aire (429) y se le da: espera lo que diga `Retry-After`, 2 s entre búsquedas y dos
// reintentos. Eso cuesta peticiones, así que se DECLARAN aquí: el coste de FreeHire es su peor caso
// (búsquedas + reintentos) y la pasada reparte el presupuesto con esa cifra. Antes los reintentos no
// se contaban y sus 429 se llevaban 12 de 16 peticiones dejando fuera a las fuentes que sí responden.
const FREEHIRE_RETRIES = 2;
const FREEHIRE_SPACING_MS = 2000;
const FREEHIRE_RETRY_WAIT_MAX_MS = 5000;
const FREEHIRE_TIME_BUDGET_MS = 15000;
// Ritmo GLOBAL del dominio: las cuatro fuentes de FreeHire corren seguidas en la misma pasada y cada
// una pedía su ráfaga (3 páginas la de categoría). Con el barrido completo (36 fuentes desde el 2026-11-13)
// las cuatro acabaron en 429: el espaciado por búsqueda no cubría el salto entre fuentes ni entre
// páginas. Esta puerta pone aire a TODO lo que va a freehire.me, sin importar qué fuente lo pida.
const FREEHIRE_GLOBAL_SPACING_MS = 1200;
// Plan B (2026-11-13): páginas de 20 que se piden a `/jobs/__data.json` cuando la API responde 429.
// El coste declarado en `fetchCost` multiplica por esto: es la mayor fuente de filas y no puede
// quedarse fuera del presupuesto por un cálculo optimista.
const FREEHIRE_DATA_PAGES = 3;
// Ritmo GLOBAL de Workable: `workable-es` y `workable-latam` corren seguidas y la segunda pedía en el
// mismo instante que la primera. El 2026-12-06 las dos cayeron con HTTP **429** en su primer término
// (`sdr@Spain` y `sdr@Mexico`) mientras la misma API respondía 200 desde otra IP: es límite por IP.
const WORKABLE_GLOBAL_SPACING_MS = 4000;
// Y un hueco EXTRA entre los TÉRMINOS del mismo conector (2026-12-08). La puerta del dominio separa
// peticiones entre fuentes, pero los dos términos iban casi seguidos y el límite por IP seguía abriendo
// con 429 en la primera búsqueda del siguiente conector. 2,5 s más por término: dos términos suman ~5 s
// a la pasada y dan margen para que el límite se cierre.
const WORKABLE_TERM_GAP_MS = 2500;
// Y un cerrojo COMPARTIDO para el 429: si uno de los dos conectores lo recibe, el otro no arranca hasta
// que pase el enfriamiento. Con el hueco por dominio solamente, la segunda fuente empezaba a pedir en
// cuanto tocaba su turno aunque el límite por IP siguiera abierto (medido el 2026-12-08, 12:33Z: las dos
// cayeron en su primer término con «HTTP 429»).
const WORKABLE_COOLDOWN_MS = 15000;
let workableCooldownUntil = 0;
// El enfriamiento de 15 s cubre la ventana observada sin comerse la pasada; subirlo a 30 s se probó el
// 2026-12-08 y la pasada del cron se fue a **+13 min**. La espera larga vive en la segunda vuelta.
// Plan B de Workable (2026-12-17): desde la IP de egreso del Worker la API (`/api/v1/jobs`) contestaba
// **HTTP 429** en las dos vueltas de la pasada (aunque la misma URL responde 200 desde otra IP). La
// página pública de búsqueda (`/search?query=&location=`) del mismo host no lleva ese límite y pinta el
// MISMO JSON de la API dentro de `window.jobBoard` (`initialState["api/v1/jobs"].data`). Se lee de ahí.
function workableBoardFromHtml(html) {
  const h = String(html ?? '');
  const key = h.indexOf('"api/v1/jobs":');
  if (key < 0) return null;
  const start = h.indexOf('{', key + '"api/v1/jobs":'.length);
  if (start < 0) return null;
  let depth = 0; let inStr = false; let esc = false;
  for (let i = start; i < h.length; i += 1) {
    const ch = h[i];
    if (inStr) {
      if (esc) esc = false;
      else if (ch === '\\') esc = true;
      else if (ch === '"') inStr = false;
      continue;
    }
    if (ch === '"') { inStr = true; continue; }
    if (ch === '{') depth += 1;
    else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          const block = JSON.parse(h.slice(start, i + 1));
          return block?.status === 200 && block?.data ? block.data : null;
        } catch { return null; }
      }
    }
  }
  return null;
}

// Puerta de ritmo por DOMINIO. Las fuentes de un mismo proveedor van seguidas en la misma pasada y una
// ráfaga se come su límite por IP (FreeHire y Workable, las dos con 429 medidos); el reloj vive en el
// cierre, así que el hueco vale entre fuentes y entre términos. Una sola implementación para los dos.
function domainGate(spacingMs) {
  let gatedAt = 0;
  return async () => {
    const now = Date.now();
    if (now < gatedAt) await sleep(gatedAt - now);
    gatedAt = Date.now() + spacingMs;
  };
}
const freehireGate = domainGate(FREEHIRE_GLOBAL_SPACING_MS);
const workableSpacing = domainGate(WORKABLE_GLOBAL_SPACING_MS);
// La puerta de Workable = hueco por dominio + enfriamiento compartido. Un solo sitio para las dos fuentes.
async function workableGate() {
  await workableSpacing();
  const wait = workableCooldownUntil - Date.now();
  if (wait > 0) await sleep(wait);
}
function workableCool(error) {
  if (/\b429\b|rate.?limit/i.test(String(error?.message ?? error))) workableCooldownUntil = Date.now() + WORKABLE_COOLDOWN_MS;
}
const workableCooldownLeft = () => Math.max(0, workableCooldownUntil - Date.now());
const resetWorkableCooldown = () => { workableCooldownUntil = 0; };

// Presupuesto de detalles de SmartRecruiters (`detailBudget`): una sola definición para el extractor y
// para `fetchCost`. Si divergen, el planificador reserva peticiones que no existen o se queda corto y la
// invocación muere con «Too many subrequests».
function srDetailBudget(source) { return Math.max(0, Math.min(Number(source?.detailBudget ?? 4), 10)); }

const RETRY_ONCE_KINDS = new Set(['jobicy', 'remotive', 'workingnomads', 'jobspresso']);
function fetchCost(source) {
  if (source.kind === 'jobtoday-cities') return (source.paths || []).length;
  if (source.kind === 'getonbrd') return 2;
  // Reintentos declarados: `fetchText(…, { retry: 1 })` puede pedir DOS veces la misma URL (429/503).
  // Workable reintenta cada búsqueda; SmartRecruiters reintenta la búsqueda y NO los detalles (un detalle
  // caído se cuenta y la oferta se omite: reintentarlo costaría más que perderla en esta pasada, y el
  // planificador ya reanuda la fuente en la siguiente).
  // Workable pacea el dominio (4 s por petición + 2,5 s entre términos). Desde el 2026-12-17: 1 petición
  // a la API y, si contesta 429, 1 a la página pública de búsqueda (mismo JSON embebido) → 2 por término.
  if (source.kind === 'workable') return (source.termsPerRun || 2) * 2;
  if (source.kind === 'smartrecruiters') return (source.termsPerRun || 2) * 2 + srDetailBudget(source);
  // Freelancer reintenta cada búsqueda y cada detalle (`{ retry: 1 }`): el peor caso son dos
  // intentos por término y dos por detalle pedido.
  if (source.kind === 'freelancer') return (source.termsPerRun || 2) * 2 + freelancerDetailBudget(source) * 2;
  // Jobgether: término propio en español × 2 páginas (dedupe por `id`) + 1 reintento declarado por el
  // 403 intermitente de Cloudflare (2026-12-17: una pasada sí y dos no).
  if (source.kind === 'jobgether') return (source.termsPerRun || 3) * 2 + (source.detailBudget ?? JOBGETHER_DETAIL_BUDGET) + 1;

  // openradar (RETIRADA del catálogo el 2026-12-08, ver el comentario de `sourceOpenradar`): su coste se
  // queda calculado porque el extractor sigue probado por `tests/engine/openradar.mjs`, pero no se gasta.
  // openradar reintenta DOS veces un fallo transitorio (2026-12-05 y 2026-12-08: los tres términos del
  // día murieron con «The operation was aborted due to timeout», y al rato una petición suelta respondía
  // en menos de un segundo): tres peticiones por término.
  if (source.kind === 'openradar') return (source.termsPerRun || 3) * 3;
  // Himalayas reintenta DOS veces por término y pacea (429 documentado el 2026-12-06, 2026-12-08 y
  // 2026-12-10: los 4 términos en ráfaga se comen el límite por IP de egreso): tres por término. El
  // coste NO sube al alargar la espera: la pausa es de reloj, no de peticiones (ver HIMALAYAS_TERM_GAP_MS).
  // +2: el feed público (`/jobs/rss`, con su reintento) y el listado completo (`/jobs/api`, 30 páginas)
  // son las rutas de rescate cuando el API contesta por cuota; el listado va primero porque es el que
  // trae fichas del perfil. Se declara en el peor caso porque `fetchCost` es lo que se aparta antes de
  // medir (2026-12-10). El presupuesto del plan (966) da de sobra: el barrido declarado pasa de 164 a 195.
  if (source.kind === 'himalayas') return (source.termsPerRun || 4) * 3 + 2 + HIMALAYAS_SCAN_PAGES;
  if (source.kind === 'freehire') {
    const searches = source.terms ? (source.termsPerRun || 3) : (source.region === 'latam' ? 1 : 3);
    // +FREEHIRE_DATA_PAGES por término: las páginas de datos que se piden si la API responde 429 (el
    // límite es por IP compartida, así que el plan B es el camino normal mientras dure el bloqueo).
    return searches + FREEHIRE_RETRIES + searches * FREEHIRE_DATA_PAGES;
  }
  // Fuentes de una sola petición con reintento declarado (`fetchText(…, { retry: 1 })`): un 429/503
  // puede duplicar la petición, así que cuestan 2 y no 1.
  if (RETRY_ONCE_KINDS.has(source.kind)) return 2;
  if (source.terms) return source.termsPerRun || 3;
  return 1;
}

// Capacidad declarada de una pasada (cuántos huecos de oferta puede traer) para las fuentes que sí la
// tienen escrita: páginas × tamaño de página, más un hueco por detalle pedido (cada detalle es UNA oferta).
const SOURCE_CAPACITY = {
  jobgether: s => (s.termsPerRun || 3) * 2 * JOBGETHER_PAGE_SIZE + (s.detailBudget ?? JOBGETHER_DETAIL_BUDGET),
  getonbrd: () => 2 * GETONBRD_PAGE_SIZE,
};
// Coste declarado POR RESULTADO: subrequests de una pasada ÷ huecos de oferta que puede traer. Se calcula
// de `fetchCost` y de lo que la fuente pide de verdad, no se escribe a mano: un número fijo se queda viejo
// el día que cambia un término, y entonces el coste que el panel enseña es mentira.
function declaredCost(source) {
  const ofertasMax = SOURCE_CAPACITY[source?.kind]?.(source) ?? null;
  const peticiones = fetchCost(source);
  return {
    peticiones,
    ofertas_max: ofertasMax,
    subrequests_por_oferta: ofertasMax ? Math.round((1000 * peticiones) / ofertasMax) / 1000 : null,
  };
}

// Presupuesto de subrequests POR INVOCACIÓN. El techo es del Worker y lo COMPARTEN los `fetch` de
// las fuentes y el gasto D1 del propio run (una consulta por fuente más los lotes de ingesta), así
// que contar solo los `fetch` dejaba la invocación corta por la cola. Medido en producción el
// 2026-10-26: con el presupuesto a 40 «peticiones», la pasada murió tras 25 fetch y las dos
// búsquedas de closer de LATAM/Himalayas y el ATS quedaron caídas con «Too many subrequests»: ni un
// closer entró por ahí. El presupuesto reserva un colchón fijo para D1.
//
// Lo que no cabe se APLAZA (declarado en el estado del run, no se disfraza de vacío) y la pasada
// siguiente ABRE por lo aplazado o caído: la recogida es reanudable y ninguna fuente se queda
// siempre al final. El resto rota por día.
//
// El techo lo pone el PLAN del Worker, no el producto: **50 por invocación en el gratuito y 1.000
// en Workers Paid**. Hasta la sesión 129 estaba fijado en el código, así que el plan de pago no
// servía de nada en esta parte; ahora el techo se lee del entorno (`SUBREQUEST_LIMIT`, 6–1.000) y
// `MAX_SUBREQUESTS` sigue siendo el presupuesto que el motor se da a sí mismo dentro de ese techo.
// Sin variables, los defectos son los del plan gratuito y la conducta no cambia.
const PLATFORM_SUBREQUEST_LIMIT = 50;
const MAX_SUBREQUEST_CEILING = 1000;
const D1_RESERVED_SUBREQUESTS = 34;

// Límites efectivos (puro, no escribe): techo del plan, presupuesto del motor y colchón de D1.
// Un valor inválido no se convierte en «sin límite» —eso cortaría la invocación a medias con
// «Too many subrequests»—: se descarta, se declara en `ignored` y se usa el defecto.
function subrequestLimits(env = {}) {
  const ignored = [];
  const ceilingEnv = envInteger(env?.SUBREQUEST_LIMIT, { min: 6, max: MAX_SUBREQUEST_CEILING });
  if (ceilingEnv === null && env?.SUBREQUEST_LIMIT) ignored.push('SUBREQUEST_LIMIT');
  const ceiling = ceilingEnv ?? PLATFORM_SUBREQUEST_LIMIT;
  const wantedEnv = envInteger(env?.MAX_SUBREQUESTS, { min: 6, max: MAX_SUBREQUEST_CEILING });
  if (wantedEnv === null && env?.MAX_SUBREQUESTS) ignored.push('MAX_SUBREQUESTS');
  // El motor no puede darse más de lo que admite el plan.
  const max = Math.min(wantedEnv ?? ceiling, ceiling);
  return {
    ceiling, max, reserve: D1_RESERVED_SUBREQUESTS,
    budget: Math.max(6, max - D1_RESERVED_SUBREQUESTS),
    ...(ignored.length ? { ignored } : {}),
  };
}

// SEGUNDA VUELTA de una pasada completa (2026-12-08). La pasada de las 13:57Z midió **27 de las 30**
// gratuitas declaradas: `himalayas-closer` y las dos de Workable cayeron con **HTTP 429** en su primer
// término y el porcentaje se publicó sobre 27, no sobre el catálogo. Un 429 (o un timeout) es «ahora
// no», no «esta fuente no da ofertas»: se reintenta UNA vez al final del run, cuando los demás
// conectores ya han pasado y el límite por IP ha tenido aire. Estos dos valores son la regla:
//   · solo se reintenta un fallo TRANSITORIO —un 404/410 o un JSON roto no cambia solo y reintentarlo
//     solo gasta presupuesto—;
//   · solo si la fuente no escribió nada en el primer intento (reintentar lo ya ingerido contaría dos
//     veces las mismas filas en el desglose de la pasada).
// El reintento va con **un término** (no los 2–6 del plan): lo que se mide es que la fuente responde y
// qué da, y un solo término cuesta ~60 s en el peor caso (3 intentos × 20 s) frente a 240 s de
// Himalayas con cuatro. Así las tres caídas caben en el presupuesto de la segunda vuelta, que es lo
// que impide que el reintento alargue la pasada más de lo que el cliente espera (780 s). El término
// pedido se declara en el estado de la fuente, como el de la primera vuelta.
const RETRY_PASS_PAUSE_MS = 60000;
// Reloj de la segunda vuelta (después de la pausa): lo que no quepa se queda declarado, no se alarga.
const RETRY_PASS_BUDGET_MS = 180000;
const TRANSIENT_FAILURE = /\b(?:429|5\d\d)\b|rate.?limit|timeout|timed out|abort|network|fetch failed|ECONN|EAI_AGAIN|presupuesto de peticiones|overloaded|too many resources consumed|SQLITE_BUSY|database is locked/i;
const isTransientFailure = warning => TRANSIENT_FAILURE.test(String(warning ?? ''));

function planRun(sources, lastSources, day, envBudget, ceiling = PLATFORM_SUBREQUEST_LIMIT, { pass = 0, step = 1 } = {}) {
  // `envBudget` es lo que el motor se permite gastar en fetch; `ceiling`, lo que admite el plan.
  // No se supera ninguno de los dos y lo que no cabe se aplaza declarándolo en el estado del run.
  const cap = Math.min(
    Number(envBudget) || Number(ceiling) || PLATFORM_SUBREQUEST_LIMIT,
    Number(ceiling) || PLATFORM_SUBREQUEST_LIMIT,
  );
  const budget = Math.max(6, cap - D1_RESERVED_SUBREQUESTS);
  // La cabecera avanza lo que MIDE la pasada (`step` = 2 en las de fondo, 1 en el cron), no una vez
  // por día. Con la cabecera fija, una pasada corta volvía a empezar siempre por las mismas: medido el
  // 2026-12-06, se turnaban dos grupos de 3 fuentes y 34 no llegaban a medirse nunca — y priorizar lo
  // que la pasada anterior dejó en `deferred` no lo arreglaba, porque una fuente medida hace dos
  // pasadas también figura como `deferred` en la última. Con el cursor avanzando lo medido, 40 fuentes
  // se cubren en 20 lecturas sin estado extra.
  const dayIndex = Math.floor(Date.parse(`${day}T00:00:00Z`) / 86400000);
  const stride = Math.max(1, Number(step) || 1);
  const rotate = (dayIndex + (Number(pass) || 0) * stride) % sources.length;
  const rotated = [...sources.slice(rotate), ...sources.slice(0, rotate)];
  // `resumed` es el REPORTE de lo que la pasada anterior no llegó a medir. Ya no manda en el orden: el
  // cursor lo cubre solo, y así una caída en la cabeza no puede quedarse ahí pasada tras pasada.
  const unfinished = new Set();
  try {
    for (const state of JSON.parse(lastSources || '[]')) if (state?.code && state.status === 'deferred') unfinished.add(state.code);
  } catch { /* estado ilegible: se sigue con la rotación del día */ }
  return { budget, resumed: [...unfinished], ordered: rotated };
}

// Filtro de ROL en el origen (2026-10-26). Las búsquedas por término de las fuentes gratuitas
// devuelven mucho ruido (dependientes de tienda, «Data Engineer», becarios, «Sales Assistant 30 h»).
// Cada candidato ingerido cuesta 6 escrituras de D1 (raw, posting, job, catálogo, oportunidad y
// versión) y el ruido NUNCA puede salir a la alumna, así que se descarta ANTES de escribir.
//
// Qué se queda: las familias del perfil (closer, setter, cold caller, management, account_executive,
// sdr). La familia `account_executive` no necesitaba el barrido por categoría de
// FreeHire (medido 2026-10-26: 278 candidatos por pasada, 851 en catálogo, 19 elegibles y
// **0 closers**) y duplicarla gastaría la cuota mensual de escrituras de D1 sin aportar closers.
//
// No es una lista paralela: la familia sale del MISMO `classifyRole` del motor (prioridad
// closer → setter → cold_caller → account_executive → sdr), así que clasificador y filtro no
// pueden divergir. Lo descartado se cuenta y se publica en el estado del run (`filtered`), para
// que «leídas» no se lea como «no había nada».
// `account_executive` entra desde 2026-11-18 (decisión del propietario): es la familia de «Ejecutivo
// comercial», «Sales Executive», «Vendedor/a» y «Comercial» a secas, y suponía 5.402 candidatas
// descartadas en la medición de ese día. Incluye retail y temporales por decisión expresa; el panel
// sigue pudiendo separarlas con el filtro de perfil y la alumna con su selector.
const PROFILE_FAMILIES = new Set(['closer', 'setter', 'cold_caller', 'management', 'account_executive', 'sdr']);
// Motivos del descarte (2026-11-16). Antes era un solo contador —«sin perfil comercial
// reconocible»— y no decía DÓNDE se cae el embudo. Esto solo DIAGNOSTICA: qué entra lo sigue
// decidiendo la familia de `classifyRole`, exactamente igual que antes.
const extractFiltered = new Map(); // code → Map(motivo → n)
const resetExtractFiltered = () => extractFiltered.clear();
// Reinicio SOLO de una fuente: el segundo intento de una pasada (ver la segunda vuelta de
// `runCollection`) mide su propia tanda, y sumar los descartes del primer intento contaría dos veces
// lo mismo en `filtered` y en `filtered_by_reason`.
const resetExtractFilteredFor = code => { extractFiltered.delete(code); };
const reasonsOf = code => extractFiltered.get(code) || new Map();
const filteredOf = code => [...reasonsOf(code).values()].reduce((total, n) => total + n, 0);
const filteredByReasonOf = code => Object.fromEntries([...reasonsOf(code)].sort((a, b) => b[1] - a[1]));
function countFiltered(code, reason = 'sin_palabra_de_rol') {
  if (!extractFiltered.has(code)) extractFiltered.set(code, new Map());
  const map = extractFiltered.get(code);
  map.set(reason, (map.get(reason) || 0) + 1);
}
// Aviso propio de la fuente para el run (p. ej. «cortada por tiempo» o «presupuesto agotado»). Va
// aparte de `filtered` porque no es «lo descarté» sino «no llegué a mirarlo»: se declara en el
// estado de la fuente, no se convierte en un vacío que parezca que no había nada.
const sourceNotes = new Map();
const resetSourceNotes = () => sourceNotes.clear();
const noteOf = code => sourceNotes.get(code) || null;
const setNote = (code, text) => sourceNotes.set(code, text);
// Una sola definición de familia (título y cuerpo, ver `roleMatch`): antes `familyOf` leía solo
// `raw.description` y 800 caracteres, y `discardReason` heredaba esa ceguera (995 «sin rol» medidos
// el 2026-12-05, 302 de 401 en `apify-trabajos`).
const familyOf = payload => roleMatch(payload).family;
// `roleMatch` solo devuelve familia cuando `classifyRole` la reconoció, y `classifyRole` solo conoce
// `PROFILE_FAMILIES` (es su orden de evaluación): tener familia ya es ser candidato del perfil.
const isProfileCandidate = payload => familyOf(payload) !== null;
// Mando: dirige personas. Se mira en el TÍTULO y solo cuando no hay familia, así que no cambia
// ninguna clasificación; el informe cuenta aparte lo que ya está dentro con pinta de mando.
const LEADERSHIP_WORDS = /\b(manager|management|head of|director|directora|jefe|jefa|supervisor|supervisora|team lead|lead|responsable|gerente|coordinador|coordinadora)\b/;
// Ruido que no es venta: lo que el catálogo no debe ingerir aunque el anuncio mencione «comercial».
const NON_SALES_WORDS = /\b(engineer|engineering|ingenier|developer|desarrollador|desarrolladora|analyst|analista|support|soporte|designer|diseñador|diseñadora|architect|arquitect|recruiter|reclutador|profesor|teacher|enfermer|nurse|driver|conductor|warehouse|camarero|cocinero|operario)\b/;

const leadershipTitle = payload => LEADERSHIP_WORDS.test(fold(payload?.title ?? ''));

// Por qué NO entra un candidato. `null` = entra. Los motivos siguen el orden real del embudo:
// url → rol (familia) → y después idioma y mercado, que viven en la superficie (exclusionReason).
// El rol ya no se decide aquí: se pregunta a `roleMatch`, que es la única regla y dice DÓNDE se
// reconoció. Así el descarte y el contador no pueden divergir.
const discardReason = payload => roleMatch(payload).reason;

// Fuentes públicas de España verificadas (JobToday slugs canónicos verificados 2026-10-09;
// ATS de la watchlist WDC; sin claves ni scraping autenticado).
const SOURCES = [
  { code: 'jobtoday', name: 'JobToday España', kind: 'jobtoday', slug: 'closer-de-ventas' },
  // Retirados 2026-10-22 (telemarketing, ventas-remoto, ventas, comercial): 0 elegibles
  // en la ventana y 4 subrequests que necesitaba el barrido por ciudad. La cobertura
  // nacional que sí rinde se queda (agente-comercial, vendedor, asesor-de-ventas,
  // ventas-presencial): entre los cuatro aportan los únicos elegibles de JobToday.
  // Slugs verificados hoy 2026-10-13 (200 + __NEXT_DATA__, 48–68 ofertas cada uno):
  // cobertura comercial amplia en español. Bajado a 7 slugs (2026-10-14): el budget
  // de subrequests por invocación se agotaba y FreeHire LATAM quedaba fuera; los
  // anuncios de JobToday se replican entre slugs y el dedup por URL los colapsa,
  // así que conservar los slugs de mayor rendimiento (vendedor 15, agente
  // comercial/comercial 2-2, closer/núcleo) mantiene casi toda la cobertura única.
  { code: 'jobtoday-agente-comercial', name: 'JobToday Agente comercial', kind: 'jobtoday', slug: 'agente-comercial' },
  { code: 'jobtoday-vendedor', name: 'JobToday Vendedor', kind: 'jobtoday', slug: 'vendedor' },
  // Añadido tras medir ROI 2026-10-14 (sesión 16): 48 ítems, 48 URLs únicas,
  // 23 NUEVAS vs catálogo real — la mejor ampliación por subrequest medida.
  { code: 'jobtoday-asesor-de-ventas', name: 'JobToday Asesor de ventas', kind: 'jobtoday', slug: 'asesor-de-ventas' },
  // Familia closer (re-medida 2026-10-20 contra el sitio real): el slug 'closers'
  // responde **410 Gone** en TODOS los runs (fallaba un subrequest cada recogida y
  // aportaba 0), así que se retira. El inventario real de closer en JobToday está
  // agotado: 'closer-de-ventas' devuelve 11 anuncios con hasNext=false (una sola
  // página, sin paginación) y 'closer-remoto' 3; entre los 10 slugs sólo hay UN
  // anuncio de closer único con URL que pase los gates. Los slugs con inventario
  // vivo que añaden algo son 'closer-comercial' (2 ítems: 1 closer) y
  // 'ventas-presencial' (48 ítems: 1 closer + 2 setter elegibles). Ojo: 'high-ticket',
  // 'setter', 'appointment-setter', 'cerrador', 'cerrador-de-ventas',
  // 'closer-high-ticket' y 'comercial-closer' (medido: mismo inventario que
  // 'closer-comercial', se descarta por coste) no aportan fuentes nuevas.
  // 2026-12-05: `closer-comercial` y `closer-remoto` responden **410 Gone** en todos los runs (medido con
  // peticiones reales ese día: 410 y 410, mientras `closer-de-ventas` y `agente-comercial` seguían en 200).
  // Se sustituyen por las dos páginas vivas de mayor inventario comercial verificadas el mismo día
  // (200 + `__NEXT_DATA__` con `sections` e items): `comercial-telefonico` (48 items, 33 con perfil
  // comercial: asesor telefónico, comercial inmobiliario) e `inmediato-ventas` (48 items, 28: agente
  // comercial, promotor de stand). Mismo coste que antes: 1 fetch cada una.
  { code: 'jobtoday-comercial-telefonico', name: 'JobToday Comercial telefónico', kind: 'jobtoday', slug: 'comercial-telefonico' },
  { code: 'jobtoday-inmediato-ventas', name: 'JobToday Ventas inmediatas', kind: 'jobtoday', slug: 'inmediato-ventas' },
  { code: 'jobtoday-ventas-presencial', name: 'JobToday Ventas presencial', kind: 'jobtoday', slug: 'ventas-presencial' },
  // Barrido por ciudad (medido 2026-10-22 contra el sitio real): las páginas de
  // ciudad de JobToday NO son la nacional filtrada — devuelven inventario distinto.
  // 'closer-de-ventas' nacional: 8 anuncios; Barcelona 6, Sevilla 1 y Málaga 1 que la
  // nacional no trae. El dedupe por URL colapsa los repetidos; una ciudad que responde
  // 410 (Valencia, Bilbao, Zaragoza, Murcia, Alicante para los términos closer) se
  // omite sin ocultar al resto. Presupuesto: 3 fetches medidos, no 8.
  // Madrid probado y retirado el 2026-10-23: la nacional ya devuelve el inventario de
  // Madrid (Velian, Accenture, Talent Class) y la página de ciudad no añadió ni una
  // oferta nueva al catálogo en la recogida real (17 candidatos leídos, 0 nuevas), así
  // que gastar un fetch ahí no compra nada. El cuello no es la plaza: es el inventario.
  { code: 'jobtoday-closer-ciudades', name: 'JobToday Closer · ciudades', kind: 'jobtoday-cities',
    paths: ['closer-de-ventas/barcelona', 'closer-de-ventas/sevilla', 'closer-de-ventas/malaga'] },
  // 'ventas-presencial' por ciudad sí tiene inventario en todas (48/25/17 filas frente
  // a las 48 de la nacional): aporta sobre todo AE/setter. 3 fetches, no 8: con 8 el
  // run agotó el presupuesto de subrequests y FreeHire/GetOnBoard/ATS quedaron fuera.
  { code: 'jobtoday-presencial-ciudades', name: 'JobToday Ventas · ciudades', kind: 'jobtoday-cities',
    paths: ['ventas-presencial/barcelona', 'ventas-presencial/valencia', 'ventas-presencial/alicante'] },
  // Himalayas y We Work Remotely se retiran (2026-10-22): 0 elegibles en la ventana,
  // 104 revisadas y todo en inglés; gastaban 2 fetches del presupuesto de subrequests
  // que ahora financia el barrido por ciudad (el rol remoto lo cubren GetOnBoard y
  // FreeHire con inventario español).
  // Añadidas 2026-10-13 con posibilidad de verificación real hoy:
  // GetOnBoard API pública (verificada 2026-10-13: 200, categorías ventas LATAM, 21 páginas);
  // FreeHire ES (200, 2941 totales, reality.class filtrable) y FreeHire LATAM.
  // RemotoJOB RSS 404 hoy — se queda fuera (fallo visible y tradicional en otros modos).
  { code: 'getonbrd', name: 'Get on Board · ventas', kind: 'getonbrd' },
  { code: 'freehire', name: 'FreeHire España', kind: 'freehire', region: 'es' },
  { code: 'freehire-latam', name: 'FreeHire LATAM', kind: 'freehire', region: 'latam' },
  // Búsquedas de CLOSER por término (2026-10-26, medido contra la API real): la consulta
  // por categoría traía comerciales genéricos (58 elegibles, sólo 2 closers); con `q` y
  // términos en español, la misma fuente devuelve 58 ofertas únicas de closer en español
  // y remotas (ES/LATAM). Mismo conector, 1 petición por término; los términos ROTAN por
  // día para que el presupuesto de subrequests cubra todo el vocabulario en una semana.
  // Ventana ampliada (2026-10-26, tras medir rendimiento por término): 6 términos por pasada en
  // ES y 5 en LATAM cubren los 20 del vocabulario en ~4 días y no dejan sin presupuesto al resto
  // de fuentes. Es 1 petición por término: más términos, no más límite de ofertas.
  { code: 'freehire-closer', name: 'FreeHire España · closer', kind: 'freehire', region: 'es', terms: true, termsPerRun: 6 },
  { code: 'freehire-latam-closer', name: 'FreeHire LATAM · closer', kind: 'freehire', region: 'latam', terms: true, termsPerRun: 5 },
  // Himalayas: retirada el 2026-10-22 por inglés (0 elegibles con `q=closer`). Medición de
  // hoy 2026-10-26 con el vocabulario español: 19 closers únicos en español y remotos
  // (Colombia, México, Perú, Guatemala y remoto en USD), así que vuelve solo con términos.
  { code: 'himalayas-closer', name: 'Himalayas · closer (ES/remoto)', kind: 'himalayas', terms: true, termsPerRun: 4 },
  // Freelancer.com (2026-11-08): la categoría «trabajos freelance» que pidió el operador. **Workana
  // no se puede conectar**: responde 403 de Cloudflare a cualquier lectura y no publica API ni feed
  // (su página de «RSS» es un filtro de habilidades, no un RSS). Freelancer.com sí tiene API pública
  // SIN CLAVE: verificado hoy, 200 y proyectos reales (`result.projects`), con presupuesto por rango.
  // Son ENCARGOS, no empleos con nómina: se ingieren con `salary: null` (el presupuesto va en `raw`,
  // nunca disfrazado de salario) y `raw.engagement: 'freelance'`. Los términos rotan por día.
  // 2026-12-08: 8 encargos aceptados y 0 cualificadas con los términos del plan compartido (`sdr`,
  // `teleoperador`), que devuelven proyectos en inglés. 2026-12-18: con vocabulario propio en español
  // (`comercial`, `ventas`) su API devuelve encargos comerciales reales: medido en vivo, 1 cualificada
  // ya con el resumen (`Vendedor/a Telefónico para PYME`) y el detalle de las de título español puede
  // aprobar más. Se conserva el conector y el coste 2 + 8.
  { code: 'freelancer-closer', name: 'Freelancer.com · closer (encargos)', kind: 'freelancer', terms: true, termsPerRun: 2, termsList: FREELANCER_TERMS_ES },
  // Añadidas 2026-11-08 tras sondear los 108 portales del operador (triage completo en STATUS 133).
  // Todas: 1 fetch, JSON/RSS legible y filtro de rol delante. Jobicy (2026-12-18): `industry=marketing`
  // solo traía fichas en inglés y parpadeaba entre 0 y 1 cualificada; su API sí acepta `tag=spanish`
  // (50 fichas, 18 idioma_ok, 4 cualificadas medidas con los gates reales). Se conserva el código
  // `jobicy-marketing` para el cruce con el catálogo del panel, pero la consulta es por etiqueta.
  { code: 'jobicy-marketing', name: 'Jobicy · español', kind: 'jobicy', tag: 'spanish' },
  // openradar.fun (2026-11-18): sin clave, OpenAPI 3.1, vacantes y encargos de boards/RSS/Telegram con
  // el texto completo. 3 términos por pasada (rotan por día): es búsqueda por texto, 1 petición por término.
  // Workable (2026-11-20): la bolsa pública de su ATS, con búsqueda global por término y país y **sin
  // clave**. Medición en vivo de ese día: «closer» 4 ofertas en España (entre ellas «Account Executive
  // - High Ticket Closer» de Huzzle), «comercial» 14 (Teleperformance Spain, EALDE Business School);
  // México 16, Colombia 11, Argentina 11, Chile 1 y Portugal 4. Dos términos por pasada y conector, cada
  // uno con un reintento posible (429/503): 4 fetches declarados por conector y 8 en total. El
  // planificador aplaza lo que no cabe, declarándolo.
  { code: 'workable-es', name: 'Workable · España', kind: 'workable', locations: ['Spain'], terms: true, termsPerRun: 2, termsList: WORKABLE_TERMS_ES },
  // Segundo conector de Workable, el de LATAM: se retiró el 2026-12-07 porque buscaba con los términos
  // del plan (`sdr`, `cold caller`) y solo traía SDR en inglés. Con el vocabulario español la misma API
  // devuelve castellano: México «Ejecutivo de ventas» (Life Academy), «Setter Comercial / Calificador de
  // Leads» (Workana); Colombia `closer` 11 filas; Argentina `setter` 19. Cuatro países por nombre
  // («Latin America» no filtra: devolvía 12 de 20 de EE. UU.). Coste declarado: 2 términos × 3 = 6.
  { code: 'workable-latam', name: 'Workable · LATAM', kind: 'workable', locations: ['Mexico', 'Colombia', 'Argentina', 'Chile'], terms: true, termsPerRun: 4, termsList: WORKABLE_TERMS_LATAM },
  // SmartRecruiters (2026-11-20): búsqueda global de su bolsa pública, **sin clave** y con volumen de
  // verdad en español: «comercial» da 221 resultados y 34 de las 100 primeras son de España (METRO/MAKRO,
  // Bosch Group), más Colombia, México, Chile y Brasil. `location`/`country` no filtran, así que el
  // mercado lo decide la ubicación de cada oferta. El listado no trae descripción: se pide el detalle
  // público de hasta 4 ofertas del perfil por pasada (coste declarado 6: búsqueda con un reintento +
  // 4 detalles sin reintento).
  // 2026-12-07: 1 término y 4 detalles por pasada dejaban la fuente con 4 filas (y 0 cualificadas) entre
  // cientos de resultados: «comercial» da 221, y las primeras de España/LATAM son «Asesor(a) Comercial» en
  // español. Sube a 2 términos y 10 detalles (+7 subrequests declarados): el detalle es el único camino
  // para tener cuerpo, y sin cuerpo el gate de idioma no puede aprobar nada.
  { code: 'smartrecruiters', name: 'SmartRecruiters · búsqueda global', kind: 'smartrecruiters', terms: true, termsPerRun: 2, termsList: SR_TERMS, detailBudget: 10 },
  // ATS al final: el budget de subrequests por invocación (~20 fetches medidos
  // 2026-10-15) se agotaba antes de terminar. Recorte por ROI 2026-10-14 (sesión
  // 16): fuera greenhouse ×3 y recruitee. Hoy 2026-10-15: fuera también
  // ashby-pennylane — 401 del proveedor TODOS los días (evidencia en funnels 14→15)
  // = 1 subrequest garantido en 0; si WDC reabre su board, se re-añade con el
  // hallazgo ya documentado aquí.
  // Ampliación de ATS gratuitos (2026-11-12), cada uno verificado en vivo ese día y elegido por
  // publicar ventas EN ESPAÑA, no por tamaño. Los agregadores tipo SimplyHired, Adzuna, Jooble,
  // Computrabajo, InfoJobs y Bumeran responden 403/404/405 desde el Worker: no son una opción.
  //   · Fever (Greenhouse): 564 ofertas, 278 en España, con Account Executive y Account
  //     Development en Madrid, varias «Spanish Speaker».
  //   · Qonto (Ashby): 61 ofertas, 10 en Barcelona/Madrid (ventas y crecimiento).
  //   · RemotoJOB: único board español con RSS abierto (200, 36 KB); los demás lo cierran.
  // Retiradas el 2026-12-07 tras medir el objetivo del propietario (≥80 % de las gratis dando
  // ofertas cualificadas). Las nueve de abajo traían cientos de filas cada pasada y **cero** ofertas
  // que pasaran los gates de la vista, sin una sola señal del producto: en las 200 ofertas más
  // recientes de cada una, **0 títulos en español** y 0-3 cuerpos en español, y 0 cualificadas en
  // los 7 días de `collection_runs` (medido con los gates reales del motor, no a ojo). Son bolsas en
  // inglés (o de ingeniería) que este producto no puede servir: gastan subrequests y escrituras de
  // cuota y solo inflan el denominador. Mismo criterio que el retiro del 2026-10-22 y el 2026-11-13
  // (cero elegibles en dos mediciones). No se vuelven a encender sin una medición que enseñe fichas:
  // `ats-greenhouse-feverup`, `ats-ashby-qonto`, `ats-greenhouse-stripe`, `virtualvocations`,
  // `jobgether`, `remotive-sales`, `workingnomads`, `jobspresso`, `workable-latam`.
  // RemotoJOB con búsqueda por término (2026-12-18): el feed general es inglés/técnico, pero
  // `/feed/?s=ventas|comercial|closer` devuelve ofertas comerciales en español (9 cualificadas únicas
  // medidas con los gates reales). 3 términos = 3 peticiones por pasada; el feed de búsqueda trae 10
  // fichas por término y se deduplica por enlace.
  { code: 'remotojob', name: 'RemotoJOB', kind: 'remotojob', terms: true, termsPerRun: 3, termsList: REMOTOJOB_TERMS_ES },
  // Jobgether VUELVE el 2026-12-08 con búsqueda por término español. Estuvo retirada desde el 2026-12-07
  // porque el conector pedía el feed genérico (`?limit=100`, sin `keyword`), que es inglés; con `keyword`
  // hay inventario comercial en español (medido: 237 de 241 títulos en español).
  // Los SEIS términos del propietario en cada pasada (2026-12-08): con 3 huecos, `fixedTerms` rota por
  // día, así que dos pasadas del mismo día buscan los mismos tres y los otros tres no se buscan nunca
  // ese día. 6 términos × 2 páginas = 12 peticiones + 8 de detalle = 20 subrequests (antes 14).
  // `hashBody`: su API no trae descripción, así que la huella de contenido incluye si la ficha LLEVA cuerpo.
  // Sin eso, las 116 fichas que entraron sin cuerpo en la primera pasada (2026-12-08, 11:30Z) cuentan como
  // «duplicado» y nunca se vuelven a evaluar con el cuerpo que sí se extrae de la página de la oferta.
  { code: 'jobgether', name: 'Jobgether · ventas', kind: 'jobgether', terms: true, termsPerRun: 6, termsList: JOBGETHER_TERMS_ES, hashBody: true },
  // Dos gratuitas del catálogo que el panel daba por «fuera del cloud» y sí responden (2026-11-12):
  // We Work Remotely (RSS de ventas, 200) y RemoteOK (API por tags, 200). Son en inglés: aportan volumen
  // y algún rol comercial, pero pasan por el mismo gate de idioma.
  { code: 'weworkremotely', name: 'We Work Remotely · ventas', kind: 'rss', slug: 'https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss' },
  { code: 'remoteok', name: 'RemoteOK · ventas', kind: 'remoteok' },
  // AQUÍ ESTABA `arbeitnow` — retirada el 2026-12-07: era la única fuente que llevaba días con 300 fichas
  // por pasada y **cero** cualificadas, y la causa está medida contra su API real ese día: **ignora
  // `search`** (con `?search=comercial`, `ventas`, `closer` y `setter` devuelve exactamente las mismas 300
  // filas alemanas/inglesas que sin parámetro) y en sus 300 fichas más recientes hay **1** con título o
  // cuerpo en español. No hay input que la arregle: es una bolsa de Alemania en inglés. 1 fetch libre por
  // pasada que ahora financia el resto del catálogo.
  // El catálogo de la app ya listaba estas tres y el panel las enseñaba «fuera del cloud» porque el
  // motor no las tenía. Verificadas el 2026-11-12: Stripe 784 ofertas, Pennylane 201 (su board volvió:
  // daba 401 hasta hoy) — ambas 1 fetch.
  { code: 'ats-ashby-pennylane', name: 'Pennylane · Ashby', kind: 'ashby', slug: 'pennylane' },
  // Dos tableros gratuitos del catálogo que respondían y seguían fuera (2026-11-13: 50 y 4 ofertas).
  // Retirados por cero elegibles en dos mediciones: Holded, Monest Capital, Typeform, Wallapop y
  // Livestorm (23 ofertas entre los cinco, ninguna publicable nunca; ver STATUS sesión 176).
  { code: 'ats-greenhouse-cabify', name: 'Cabify · Greenhouse', kind: 'greenhouse', slug: 'cabify' },
  // AQUÍ ESTABA `ats-teamtailor-producthackers` — retirada el 2026-12-07: su tablero tiene **3 vacantes** hoy
  // («Growth Analytics Engineer», «AI & Growth Specialist», «Growth Experimentation Specialist"), las tres
  // técnicas o de growth y **ninguna comercial**; las tres pasan el gate de idioma y ninguna el de rol, así que
  // la fuente no puede dar una ficha de este producto. Es el mismo caso que los tableros de empresa retirados
  // el 2026-11-13 (Holded, Monest, Typeform, Wallapop, Livestorm) y las nueve del 2026-12-07: no se vuelve a
  // encender sin una medición que enseñe fichas comerciales.
  // JobToday recupera los cuatro slugs retirados el 2026-10-22 por «0 elegibles». La razón de entonces
  // ya no se sostiene: el vocabulario de rol ahora reconoce «comercial» a secas y «teleoperador», que
  // son justo los títulos de estas páginas. Los cinco slugs responden 200 hoy (356–724 KB).
  // Cold caller en España: `call-center` y `servicio-al-cliente` volvieron a estar encendidas unas
  // horas el 2026-11-16 (sesión 192) y se RETIRAN en la misma sesión: la pasada real, completada,
  // trajo 64 y 48 anuncios (112 filas nuevas en raw_items) y **cero tarjetas nuevas** — el catálogo de
  // cada fuente no se movió (16 y 49 fichas antes y después) y la vista de alumna siguió con 0 y 5
  // elegibles (2 cold). El inventario existe, pero no pasa los gates de mercado, idioma y rol, así
  // que la fuente solo gasta peticiones. No se vuelven a encender sin una medición que enseñe fichas.
  { code: 'jobtoday-telemarketing', name: 'JobToday Telemarketing', kind: 'jobtoday', slug: 'telemarketing' },
  { code: 'jobtoday-remoto', name: 'JobToday Comercial remoto', kind: 'jobtoday', slug: 'ventas-remoto' },
  { code: 'jobtoday-ventas', name: 'JobToday Ventas', kind: 'jobtoday', slug: 'ventas' },
  { code: 'jobtoday-comercial', name: 'JobToday Comercial', kind: 'jobtoday', slug: 'comercial' },
  // La entrada estaba DUPLICADA (2026-10-20): el run recorría el mismo board dos veces,
  // la segunda instancia quedaba 'queued' para siempre en /api/status y gastaba un
  // subrequest que necesita la cola ATS.
];

// ------ candidatas «por verificar»: sondeadas de verdad el 2026-12-08 y NINGUNA entra al catálogo ------
// El triaje de los 108 portales (2026-11-08) dejó catorce endpoints en «por verificar» y nadie volvió a mirarlos.
// El 2026-12-08 se sondearon uno a uno con curl real (código HTTP, redirecciones, tamaño y UNA fila de oferta
// sacada del cuerpo). Ninguna de las catorce estuvo jamás en `SOURCES`, así que el denominador del 80 % nunca
// las contó; este bloque está para que nadie las encienda como «gratis en producción» sin una medición nueva
// que enseñe fichas del perfil. Lo medido, y por qué quedan fuera:
//   · Vivías pero sin valor para el producto (3): `landing.jobs` — API pública 200, 50 filas, la primera «Senior
//     Java Software Developer», tech EU en inglés; `freelancermap` — HTML 200 con proyectos reales («Senior
//     Datenbankadministrator / DBA … PostgreSQL, MS SQL»), alemán, `/rss.xml` 404 y `/api/v1/projects` 401;
//     `chumi-it.com` (ex chumijobs.com, 301 al dominio nuevo) — 200, `<html lang="es">`, 26 ofertas reales en
//     `/empleos/javascript`, pero **cada tarjeta enlaza a `linkedin.com/jobs/view`**: leerlo sería scraping de
//     LinkedIn, que sus términos prohíben.
//   · El feed no son ofertas o no las sirve en el HTML (5): `tecnoempleo` (200, pero el listado se pinta por JS
//     —«Comercial (21)» es un filtro— y sus tres rutas RSS dan 404), `marketinghire` (`/feed/` = 12 artículos de
//     blog y `?post_type=job_listing` devuelve los MISMOS 12; su tablero real es `jobs.marketinghire.com`, sin
//     feed —`/rss` = 403 de «Momentive Careers»— y sus seis fichas del sitemap son direcciones de marketing en
//     Downey (CA), Charlotte (NC) y Lemont (IL): inglés y EE. UU., cero señal en español), `skipthedrive`
//     (blog; `/jobs/` 404), `remoteworkhub` (`/rss/` = guías),
//     `remoters` (`/feed/` = blog).
//   · Cerradas al motor por Cloudflare (5) —403 «Just a moment…» en todas sus rutas—: `onlymarketingjobs`,
//     `jobrack`, `themuse`, `workana`, `jobleads`. `pangian` ni eso: `/feed/` devuelve un lander de 114 B.
// Tabla completa con HTTP y fila real en docs/SOURCES.md § «Sonda de las candidatas «por verificar»».

// ------ fuentes gratuitas: la regla canónica ------
// «Gratuita» no es una impresión ni un comentario: es una fuente que **no declara `paid: true`**. Hoy las
// 30 lo son (JobToday, RSS, ATS públicos, FreeHire, GetOnBoard, openradar, Freelancer, Workable,
// SmartRecruiters) porque el motor no ejecuta actores de Apify —eso vive en la app, con su tope de gasto—.
// Si algún día entra una de pago, se marca `paid: true` y queda FUERA de este subconjunto y del 80 %: el
// objetivo del propietario es de las gratuitas, y contarlas con las de pago lo maquillaría.
const isFreeSource = source => source.paid !== true;
const FREE_SOURCES = SOURCES.filter(isFreeSource);
const PAID_SOURCES = SOURCES.filter(source => !isFreeSource(source));
// `?scope=free` ejecuta SOLO las gratuitas; sin scope, el catálogo entero (el cron no cambia).
const sourcesForScope = scope => (scope === 'free' ? FREE_SOURCES : SOURCES);

// ------ utilidades ------
const now = () => new Date().toISOString().replace('Z', '+00:00');
const dayKey = () => new Date().toISOString().slice(0, 10);

async function sha256(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}

// Huella de contenido de una ficha, ANTES de hashear: la forma depende de la fuente.
//   · normal: título + empresa + enlace.
//   · `hashBody` (Jobgether): además si la ficha LLEVA cuerpo. Sin eso, una oferta que entra sin cuerpo
//     (su API no publica descripción) y vuelve con cuerpo daba la misma huella y `ingestStep` la veía
//     `duplicado`: el cuerpo recién pedido no se re-evaluaba nunca y la fuente se quedaba en 0 cualificadas.
// Es una función pura y exportada para poder probarla sin D1 ni red (`tests/engine/jobgether.mjs`).
function contentHashPayload(source, payload) {
  return source?.hashBody
    ? { t: payload.title, c: payload.company, u: payload.url, d: payload.raw?.description ? 1 : 0 }
    : { t: payload.title, c: payload.company, u: payload.url };
}

function stableId(prefix, text) {
  // id determinista: la misma oferta externa mapea siempre al mismo job (sin reescribir evidencia)
  return `${prefix}-` + text.split('').reduce((a, c) => (Math.imul(31, a) + c.charCodeAt(0)) | 0, 7).toString(36).replace('-', '0');
}

const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));

// Petición de texto con reintento CORTO y solo para los códigos que significan «ahora no»:
// 429 (la fuente frena una ráfaga) y 503. Un 404/410/401 NO se reintenta: no cambia solo y
// reintentarlo gasta subrequests del presupuesto por invocación.
// Medido el 2026-11-08: la pasada hace 11 búsquedas seguidas a freehire.me y las dos de LATAM
// acabaron en 429 con «ninguna búsqueda respondió», mientras una petición suelta responde 200.
// Un 429 aislado no es una fuente caída: es una fuente que pide aire.
// `Retry-After` viene en segundos («2») o como fecha HTTP («Wed, 21 Oct 2015 07:28:00 GMT»). Se
// acota: una fuente que pida esperar diez minutos no puede dejar la invocación colgada, así que por
// encima del tope se espera el tope y, si el 429 sigue, se declara caída. `null` = no lo mandó o no
// se entiende, y manda la espera por defecto.
function parseRetryAfter(value, maxMs = 5000) {
  if (value === null || value === undefined || value === '') return null;
  const raw = String(value).trim();
  let ms = null;
  if (/^\d+$/.test(raw)) ms = Number(raw) * 1000;
  else {
    const at = Date.parse(raw);
    if (Number.isFinite(at)) ms = at - Date.now();
  }
  if (ms === null || !Number.isFinite(ms)) return null;
  return Math.max(0, Math.min(ms, maxMs));
}

// `budget` ({ left }) es el tope de peticiones que ESTA fuente puede gastar en la invocación,
// reintentos incluidos: cada intento lo descuenta y, agotado, no se pide más. Así un 429 repetido
// gasta la parte de su fuente y no la que necesitan las demás. Sin `budget`, como antes.
async function fetchText(url, timeoutMs = 15000, { retry = 0, backoffMs = 1200, retryAfterMaxMs = 5000, budget = null } = {}) {
  for (let attempt = 0; ; attempt++) {
    if (budget && budget.left <= 0) throw new Error('presupuesto de peticiones de la fuente agotado');
    if (budget) budget.left -= 1;
    let response = null; let failure = null;
    try {
      response = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': '*/*' }, signal: AbortSignal.timeout(timeoutMs) });
    } catch (error) { failure = error; }
    if (response?.ok) return response.text();
    // Un 429/503 y un timeout son la MISMA clase de fallo transitorio: el primero pide espera y el
    // segundo puede ser la red. `retry` declara cuántos reintentos cuesta la fuente (lo cuenta `fetchCost`).
    const transitorio = failure || response.status === 429 || response.status === 503;
    if (attempt < retry && transitorio) {
      const told = response ? parseRetryAfter(response.headers?.get?.('retry-after'), retryAfterMaxMs) : null;
      await sleep(told ?? backoffMs * (attempt + 1));
      continue;
    }
    if (failure) throw failure;
    // Un 429 se declara con su `Retry-After` y la pista del cuerpo (Cloudflare 1015 es un bloqueo de
    // IP/ASN, no un límite corto): es lo que permite distinguir «espera un poco» de «estoy bloqueado».
    if (response.status === 429) {
      const after = response.headers?.get?.('retry-after');
      const body = await response.text().catch(() => '');
      const marca = /1015/.test(body) ? ' · Cloudflare 1015 (bloqueo de IP/ASN)' : '';
      throw new Error(`HTTP 429${after ? ` (Retry-After ${after})` : ''}${marca}`);
    }
    throw new Error(`HTTP ${response.status}`);
  }
}

const pick = (obj, ...keys) => { for (const k of keys) { const v = obj?.[k]; if (v !== undefined && v !== null && v !== '') return v; } return null; };

// Convierte fechas de cualquier fuente a ISO sin tumbar el extractor: si el valor no es una fecha
// válida devuelve null y la oferta se conserva (el resto de gates decidirá).
function safeIso(value, { seconds = false } = {}) {
  if (value === null || value === undefined || value === '') return null;
  const text = typeof value === 'string' ? value.trim() : value;
  if (text === '') return null;
  const numeric = typeof text === 'number' || /^-?\d+(?:\.\d+)?$/.test(String(text));
  const ms = numeric ? Number(text) * (seconds ? 1000 : 1) : Date.parse(String(text));
  if (!Number.isFinite(ms)) return null;
  const date = new Date(ms);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
}

// ------ extractores por tipo de fuente → candidatos { external_id, payload } ------
// Modelo real de JobToday (verificado contra payloads 2026-10-14):
// título del puesto en row.role, entidad contratante en companyName,
// dirección legible en row.address, cuerpo completo en row.description,
// fecha como createDate (epoch ms) o postedSecondsAgo (edad). Si el
// extractor usa claves que no existen (title, workplaceAddress) el
// ingestBatch descarta silenciosamente cada candidato: no hay ofertas.
// La URL de JobToday: absoluta http(s) o ruta relativa del sitio. Un esquema inventado (`httpx:`)
// no es una URL y no debe pasar como si lo fuera.
function jobTodayUrl(canonicalUrl) {
  if (!canonicalUrl) return null;
  const text = String(canonicalUrl);
  if (/^https?:\/\//i.test(text)) return text;
  if (text.startsWith('/')) return `https://jobtoday.com${text}`;
  return null;
}

function jobTodayCandidate(row) {
  const external = String(row.key || row.canonicalUrl || '');
  if (!external) return null;
  const postedAt = (row.createDate ? safeIso(row.createDate) : null)
    ?? (row.postedSecondsAgo != null ? safeIso(Date.now() - Number(row.postedSecondsAgo) * 1000) : null);
  return { external_id: external, payload: {
    title: pick(row, 'title', 'positionName', 'role', 'companyName'),
    company: row.companyName ?? row.company?.name ?? null,
    location: pick(row, 'address', 'workplaceAddress', 'location', 'city'),
    url: jobTodayUrl(row.canonicalUrl),
    salary: pick(row, 'salary'),
    posted_at: postedAt, raw: row,
  } };
}

function jobTodayRows(html) {
  const match = html.match(/<script id="__NEXT_DATA__"[^>]*>(.*?)<\/script>/s);
  if (!match) throw new Error('JobToday no incluye su listado embebido; formato cambiado');
  let data;
  try { data = JSON.parse(match[1]); } catch { throw new Error('NEXT_DATA no parseable'); }
  const sections = data?.props?.pageProps?.feed?.sections;
  if (!Array.isArray(sections)) throw new Error('La estructura embebida de JobToday ha cambiado');
  return sections.flatMap(s => (s.items || [])).filter(it => it && typeof it.payload === 'object').map(it => it.payload);
}

async function sourceJobToday(source) {
  const rows = jobTodayRows(await fetchText(`https://jobtoday.com/es/trabajos-${source.slug}`));
  const out = [];
  for (const row of rows.slice(0, MAX_ITEMS_PER_SOURCE)) {
    const candidate = jobTodayCandidate(row);
    if (!candidate) continue;
    const discard = discardReason(candidate.payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push(candidate);
  }
  return out;
}

// Barrido por ciudad: una ruta caída (410/404/red) no invalida las demás, y el
// resultado se dedupe por external_id dentro de la propia fuente. La nacional no
// se repite aquí: las ciudades que devuelven lo mismo las colapsa el dedupe por URL.
// Si TODAS caen, la fuente se declara caída con la causa (un cero no es «no había ofertas»).
async function sourceJobTodayCities(source) {
  const out = [];
  const seen = new Set();
  const errors = [];
  let listed = 0; // anuncios leídos, antes del filtro de rol
  const paths = source.paths ?? [];
  for (const path of paths) {
    try {
      const rows = jobTodayRows(await fetchText(`https://jobtoday.com/es/trabajos-${path}`));
      listed += rows.length;
      for (const row of rows) {
        const candidate = jobTodayCandidate(row);
        if (!candidate || seen.has(candidate.external_id)) continue;
        seen.add(candidate.external_id);
        const discard = discardReason(candidate.payload);
        if (discard) { countFiltered(source.code, discard); continue; }
        out.push(candidate);
      }
    } catch (error) {
      errors.push(`${path}: ${String(error?.message || error).slice(0, 80)}`);
    }
  }
  if (paths.length && errors.length === paths.length) throw new Error(`ninguna ciudad respondió (${errors[0]})`);
  // Si las sanas trajeron anuncios y ninguno era del perfil, la fuente funciona: se anota, no se declara caída.
  if (errors.length && !listed) throw new Error(`${errors.length} de ${paths.length} ciudades fallaron y las demás no dieron ofertas (${errors[0]})`);
  if (errors.length) setNote(source.code, `${errors.length} de ${paths.length} ciudades fallaron (${errors[0]})`);
  return out.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceGreenhouse(source) {
  // `content=true` (2026-12-07): sin él el listado trae el título y la ubicación, pero **no el cuerpo**,
  // y el gate de idioma no tiene qué leer. Medido en Cabify: 43 ofertas, 36 sin rol comercial y las 7
  // con perfil caían por `idioma` con el cuerpo vacío. Misma petición, cuerpo incluido (`j.content`, que
  // `descriptionOf` ya lee): el coste declarado no cambia.
  const data = JSON.parse(await fetchText(`https://boards-api.greenhouse.io/v1/boards/${source.slug}/jobs?content=true`));
  const out = [];
  for (const j of (data.jobs || []).slice(0, MAX_ITEMS_PER_SOURCE)) {
    const payload = {
      title: j.title, company: source.name.split(' · ')[0], location: pick(j.location, 'name'),
      url: j.absolute_url, posted_at: safeIso(j.updated_at), raw: j,
    };
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.id), payload });
  }
  return out;
}

async function sourceAshby(source) {
  const data = JSON.parse(await fetchText(`https://api.ashbyhq.com/posting-api/job-board/${source.slug}`));
  const out = [];
  for (const j of (data.jobs || []).slice(0, MAX_ITEMS_PER_SOURCE)) {
    const payload = {
      title: j.title, company: source.name.split(' · ')[0], location: pick(j, 'location', 'secondaryAddressesText'),
      url: j.jobUrl, posted_at: safeIso(j.publishedAt), raw: j,
    };
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.id || j.jobUrl), payload });
  }
  return out;
}

async function sourceRecruitee(source) {
  const data = JSON.parse(await fetchText(`https://${source.slug}.recruitee.com/api/offers/`));
  const out = [];
  for (const j of (data.offers || []).slice(0, MAX_ITEMS_PER_SOURCE)) {
    const payload = {
      title: j.title, company: j.company_name || source.name.split(' · ')[0], location: j.location,
      url: j.careers_url || j.careers_apply_url, posted_at: safeIso(j.published_at), raw: j,
    };
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.id), payload });
  }
  return out;
}

async function sourceTeamtailorRss(source) {
  const xml = await fetchText(`https://${source.host ?? `careers.${source.slug}.com`}/jobs.rss`);
  const out = [];
  for (const m of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, MAX_ITEMS_PER_SOURCE)) {
    const item = m[1];
    const field = tag => (item.match(RSS_FIELD[tag]) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() || '';
    const title = field('title').replace(/<!\[CDATA\[|\]\]>/g, '');
    const link = field('link');
    const payload = {
      title, company: source.name.split(' · ')[0], location: field('location') || null,
      url: link, posted_at: safeIso(field('pubDate')), raw: { title, link, description: field('description').slice(0, 4000) },
    };
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: link || stableId('tt', title), payload });
  }
  return out;
}

// Ritmo de Himalayas (2026-12-10). La pasada de las 03:20Z volvió a caer entera con HTTP 429 en los
// cuatro términos —y la segunda vuelta, con uno solo, también— con la pausa de 2,5 s de diciembre.
// Medido desde una IP propia el mismo día: 16 peticiones seguidas (10 sin pausa y 6 cada 1 s) responden
// **200 todas** y la respuesta viene cacheada en el borde (`cf-cache-status: HIT`, `s-maxage=14400`), así
// que el límite no es del endpoint: es de la **IP de egreso compartida** del Worker. Como no se puede
// cambiar la IP, se alarga el aire: 7 s entre términos y un `Retry-After` que se puede respetar hasta
// 30 s (antes 20 s). Sube el reloj de la pasada, no su coste: sigue siendo una petición por intento y
// 3 por término, que es lo que declara `fetchCost`.
const HIMALAYAS_TERM_GAP_MS = 7000;
const HIMALAYAS_RETRY_AFTER_MAX_MS = 30000;
// CUOTA, no ritmo (medido el 2026-12-10 desde el egreso del Worker con `/api/probe/himalayas`): el API
// contestó **429 en la PRIMERA petición** de las cinco rutas probadas —directa, `www`, `cacheEverything`,
// sin User-Agent y con el feed— con `Retry-After: 41.908` (~11,6 h) y este cuerpo: «Rate limit reached.
// Get a free API key for higher limits at https://himalayas.app/signup/developer». El feed público
// (`/jobs/rss`) sí respondió 200 desde el mismo Worker. Conclusión: no hay paceo que abra una cuota
// agotada, así que (1) un `Retry-After` de más de 5 min no se reintenta —gastaría peticiones contra una
// puerta cerrada—, (2) si existe `HIMALAYAS_API_KEY` se manda en `Authorization` y (3) con el API en
// cuarentena se mide con el feed, declarando la ruta en la nota de la pasada.
const HIMALAYAS_QUARANTINE_MS = 5 * 60 * 1000;
// Ruta de rescate 2 — el LISTADO COMPLETO (`/jobs/api`). Medido desde el egreso del Worker el
// 2026-12-10 con la sonda (ruta `all`): **200 con `cf-cache-status: HIT`** mientras el buscador
// (`/jobs/api/search`) seguía en 429 con el mismo `Retry-After`. Es el mismo API público, 20 fichas por
// página, ordenadas por fecha y con `description` completa, `locationRestrictions` y `parentCategories`.
// Con eso la fuente SÍ puede dar ofertas cualificadas sin clave: el 2026-12-10, 800 fichas recientes
// (40 páginas) pasadas por las mismas puertas dieron 81 aceptadas y **5 cualificadas** en español
// (México, Perú, Argentina). Se leen 30 páginas (600 fichas, ~0,3 días de publicaciones) con tope de
// reloj: lo que falte se retoma en la pasada siguiente, sin alargar el run.
const HIMALAYAS_SCAN_PAGES = 30;
const HIMALAYAS_SCAN_CLOCK_MS = 25000;
const HIMALAYAS_SCAN_URL = 'https://himalayas.app/jobs/api';
// La clave la fija `runCollection` desde el secreto del Worker: los extractores no reciben `env`.
let himalayasApiKey = null;

// Lee el listado público y se queda con lo que pasa las MISMAS puertas de perfil que el resto de rutas.
// Los términos del conector NO se usan como filtro duro: medido el 2026-12-10, las fichas que de verdad
// cualifican («Ejecutivo comercial», «Asesor de ventas») no contienen los términos ingleses del
// vocabulario, así que filtrar por ellos borraría justo lo bueno. El perfil lo juzga `discardReason`.
async function himalayasListScan({ seen, collect, source, pages = HIMALAYAS_SCAN_PAGES, clockMs = HIMALAYAS_SCAN_CLOCK_MS }) {
  const started = Date.now();
  let read = 0; let used = 0;
  // Se pagina por `offset`, no por `cursor`: medido el 2026-12-10 en la pasada real `run-f673e53d`, la
  // página con `?offset=0` volvió SIN `nextCursor` y el barrido se quedó en 20 fichas. El offset no
  // depende de que el proveedor lo mande y avanza siempre; los repetidos los corta `seen`.
  for (let page = 0; page < pages; page++) {
    if (Date.now() - started > clockMs) break;
    const url = `${HIMALAYAS_SCAN_URL}?offset=${page * 20}`;
    let data;
    try {
      const response = await fetch(url, { headers: { 'User-Agent': UA, Accept: 'application/json' }, signal: AbortSignal.timeout(15000) });
      if (!response.ok) { if (!used) throw new Error(`HTTP ${response.status}`); break; }
      data = await response.json();
    } catch (error) {
      if (!used) throw error instanceof Error ? error : new Error(String(error));
      break;
    }
    used += 1;
    const jobs = Array.isArray(data?.jobs) ? data.jobs : [];
    read += jobs.length;
    for (const j of jobs) {
      const external = String(pick(j, 'guid', 'id', 'slug') || j.applicationLink || j.title || '');
      if (!external || seen.has(external)) continue;
      seen.add(external);
      const unix = Number(j.pubDate);
      const payload = {
        title: pick(j, 'title', 'jobTitle'), company: pick(j, 'companyName', 'company'),
        location: Array.isArray(j.locationRestrictions) ? j.locationRestrictions.join(', ') : pick(j, 'locationRestrictions', 'location'),
        url: pick(j, 'applicationLink', 'jobUrl', 'guid'),
        posted_at: (Number.isFinite(unix) && unix > 0 ? safeIso(unix, { seconds: true }) : null) ?? safeIso(pick(j, 'publishedDate', 'pubDate')),
        raw: { ...j, description: j.description ?? j.excerpt ?? '', ruta: 'listado' },
      };
      const discard = discardReason(payload);
      if (discard) { countFiltered(source.code, discard); continue; }
      collect.push({ external_id: external, payload });
    }
    // Sin fichas no hay más que leer (fin del catálogo o página vacía).
    if (!jobs.length) break;
  }
  return { pages: used, read };
}

async function sourceHimalayas(source = {}) {
  // Términos del vocabulario (rotan por día). Cada término es una búsqueda pública: si una
  // falla, las demás siguen y lo traído se ingiere; sólo si fallan TODAS la fuente se declara
  // caída (un fallo no puede esconder los resultados buenos de los otros términos).
  // 2026-12-06: la pasada de las 07:49Z se cayó con `ningún término respondió (…: HTTP 429)`. La
  // fuente limita por IP y el Worker comparte la de egreso, así que los 4 términos en ráfaga se
  // comieron el límite. Se le da el mismo aire que a FreeHire —pausa entre términos y un reintento
  // que respeta `Retry-After`— y el coste se declara en `fetchCost` (3 por término).
  const seen = new Set(); const all = []; const errors = [];
  const terms = pickTerms(source.termsPerRun || 4);
  const headers = { 'User-Agent': UA, Accept: '*/*', ...(himalayasApiKey ? { Authorization: `Bearer ${himalayasApiKey}` } : {}) };
  // `cuarentena` = el proveedor pide esperar más de lo que dura una pasada (cuota agotada). Se sale del
  // bucle de términos al momento: insistir solo gasta peticiones y alarga la espera que él mismo pide.
  let cuarentena = null;
  for (const [index, term] of terms.entries()) {
    if (index > 0) await sleep(HIMALAYAS_TERM_GAP_MS);
    // Reintentos propios (no `fetchText`): solo aquí hace falta leer `Retry-After` para distinguir ritmo
    // (segundos) de cuota agotada (horas).
    for (let attempt = 0; attempt <= 2 && !cuarentena; attempt++) {
      try {
        const response = await fetch(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(term)}&sort=recent&page=1`,
          { headers, signal: AbortSignal.timeout(15000) });
        if (!response.ok) {
          const waitMs = parseRetryAfter(response.headers?.get?.('retry-after'), HIMALAYAS_RETRY_AFTER_MAX_MS);
          const toldSec = Number(String(response.headers?.get?.('retry-after') ?? '').trim()) || null;
          if (response.status === 429 && waitMs !== null && toldSec !== null && toldSec * 1000 > HIMALAYAS_QUARANTINE_MS) {
            cuarentena = { term, status: response.status, retry_after_s: toldSec };
            errors.push(`${term}: HTTP 429 · cuota agotada (Retry-After ${toldSec} s)`);
            break;
          }
          if ((response.status === 429 || response.status >= 500) && attempt < 2) {
            await sleep(waitMs ?? 6000 * (attempt + 1));
            continue;
          }
          throw new Error(`HTTP ${response.status}`);
        }
        const data = JSON.parse(await response.text());
        for (const j of (data.jobs || data || []).slice(0, 100)) {
          const external = String(pick(j, 'id', 'jobId', 'slug') || j.title || '');
          if (!external || seen.has(external)) continue;
          seen.add(external);
          const payload = {
            title: pick(j, 'title', 'jobTitle'), company: pick(j, 'companyName', 'company'),
            location: pick(j, 'locationRestrictions', 'location'), url: pick(j, 'applicationLink', 'jobUrl', 'guid'),
            posted_at: safeIso(pick(j, 'publishedDate', 'pubDate')), raw: { ...j, search_term: term },
          };
          const discard = discardReason(payload);
          if (discard) { countFiltered(source.code, discard); continue; }
          all.push({ external_id: external, payload });
        }
        break;
      } catch (error) { errors.push(`${term}: ${String(error.message || error).slice(0, 80)}`); break; }
    }
    if (cuarentena) break;
  }
  // Ruta de rescate: el FEED público. No es la búsqueda por término —es la lista de novedades del portal—,
  // así que se declara en la nota de la pasada y se filtra por los mismos términos y puertas: lo que no sea
  // del perfil se descarta igual. Sin esta ruta, una cuota agotada deja la fuente sin medir y el porcentaje
  // del propietario se cae por una fuente que sí publica.
  // 2026-12-10 (segunda vez): el rescate también entra cuando el API no trajo NADA por ritmo —429 cortos
  // repetidos en los términos—, no solo por cuota de horas. Antes esa pasada acababa con la fuente sin
  // medir (29/30) aunque el feed respondiera; medido desde el Worker, el feed sigue en 200 con `HIT`.
  const sinMedida = cuarentena || (errors.some(e => /HTTP 429/.test(e)) && !all.length);
  if (sinMedida) {
    // 1) El listado público (`/jobs/api`): contestó 200 desde el egreso del Worker mientras el buscador
    // estaba en 429, y es lo que trae hoy las fichas que cualifican. Se declara la ruta en la nota.
    try {
      const scan = await himalayasListScan({ seen, collect: all, source });
      const porque = cuarentena
        ? `API en cuarentena (${cuarentena.term}: HTTP ${cuarentena.status}, Retry-After ${cuarentena.retry_after_s} s)`
        : `API sin respuesta por ritmo (${errors[0]})`;
      setNote(source.code, `vía: listado público /jobs/api (${scan.pages} páginas, ${scan.read} fichas) · ${porque}`);
    } catch (error) {
      errors.push(`listado: ${String(error.message || error).slice(0, 80)}`);
    }
  }
  // 2) El FEED público, solo si el listado no trajo nada: la lista de novedades del portal es más corta
  // que el listado, pero también responde cuando el API está cerrado.
  if (sinMedida && !all.length) {
    try {
      const xml = await fetchText('https://himalayas.app/jobs/rss', 20000, { retry: 1, backoffMs: 4000 });
      for (const m of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 200)) {
        const item = m[1];
        const field = tag => (item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() || '';
        const title = field('title'); const link = field('link'); const body = field('description');
        // El feed no se busca por término: se pasa por las MISMAS puertas de perfil (`discardReason`), que es
        // lo que decide si la oferta vale. Filtrar además por el texto del término dejaba fuera fichas del
        // perfil con otro nombre («Appointment Setter» no contiene «closer»), y el perfil ya lo juzga el rol.
        if (!title || !link) continue;
        const external = link;
        if (seen.has(external)) continue;
        seen.add(external);
        const payload = { title, company: null, location: null, url: link,
          posted_at: safeIso(field('pubDate')),
          raw: { title, link, description: body.slice(0, 4000), ruta: 'rss' } };
        const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
        all.push({ external_id: external, payload });
      }
      setNote(source.code, cuarentena
        ? `vía: feed público · API en cuarentena (${cuarentena.term}: HTTP ${cuarentena.status}, Retry-After ${cuarentena.retry_after_s} s)`
        : `vía: feed público · API sin respuesta por ritmo (${errors[0]})`);
    } catch (error) {
      errors.push(`feed: ${String(error.message || error).slice(0, 80)}`);
    }
  }
  if (errors.length && !all.length) throw new Error(`ningún término respondió (${errors[0]})`);
  return all.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceRss(source) {
  const xml = await fetchText(source.slug);
  const out = [];
  for (const m of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 100)) {
    const item = m[1];
    const field = tag => (item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() || '';
    const title = field('title'); const link = field('link');
    // `content:encoded` trae la oferta entera; `description` solo un resumen de dos líneas. El gate
    // de idioma y la modalidad leen este texto, así que se prefiere el cuerpo completo.
    const body = field('content:encoded') || field('description');
    const payload = {
      title, company: null, location: null, url: link,
      posted_at: safeIso(field('pubDate')), raw: { title, link, description: body.slice(0, 4000) },
    };
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: link || stableId('rss', title), payload });
  }
  return out;
}

// RemotoJOB: mismo RSS de WordPress que `sourceRss`, pero buscando por término (`?s=`) y filtrando
// por rol antes de escribir. El feed general no se usa: su inventario reciente es técnico en inglés.
async function sourceRemotojob(source = {}) {
  const terms = Array.isArray(source.termsList) && source.termsList.length
    ? fixedTerms(source.termsList, source.termsPerRun || 3)
    : pickTerms(source.termsPerRun || 3);
  const seen = new Set(); const out = []; const errors = [];
  for (const term of terms) {
    try {
      const xml = await fetchText(`https://remotojob.com/feed/?s=${encodeURIComponent(term)}`, 20000);
      for (const m of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 100)) {
        const item = m[1];
        const field = tag => (item.match(new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`)) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() || '';
        const title = field('title'); const link = field('link');
        if (!title || !link || seen.has(link)) continue;
        seen.add(link);
        const body = field('content:encoded') || field('description');
        const payload = { title, company: null, location: null, url: link, salary: null,
          posted_at: safeIso(field('pubDate')),
          raw: { title, link, description: body.slice(0, 4000), search_term: term } };
        const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
        out.push({ external_id: link, payload });
      }
    } catch (error) { errors.push(`${term}: ${String(error.message || error).slice(0, 80)}`); }
  }
  if (errors.length && !out.length) throw new Error(`ningún término respondió (${errors[0]})`);
  return out.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceGetOnBoard(source = {}) {
  // API pública v0 de getonbrd.com, categoría 'sales' (verificada 2026-10-13, 21 páginas).
  // Tope 2 páginas: en Cloudflare los fetch del Worker cuentan subrequests (límites del plan);
  // 13 fuentes × varias páginas en la misma invocación agotó la cuota el primer run real.
  const all = [];
  for (let page = 1; page <= 2; page++) {
    const data = JSON.parse(await fetchText(`https://www.getonbrd.com/api/v0/categories/sales/jobs?per_page=${GETONBRD_PAGE_SIZE}&page=${page}`));
    const rows = data.data || [];
    for (const row of rows) {
      const a = row.attributes ?? {};
      const external = String(row.id ?? '');
      if (!external || !a.title) continue;
      // La empresa y la modalidad llegan como relación {data:{id}}; sin incluir el nombre
      // viene en el listado publico: queda 'Empresa no indicada' honesto a nivel de lista.
      const payload = {
        title: a.title, company: typeof a.company === 'string' ? a.company : null, location: Array.isArray(a.countries) ? a.countries.join(', ') : a.countries,
        url: (row.links && row.links.public_url) || null,
        posted_at: safeIso(a.published_at, { seconds: Number(a.published_at) < 2e10 }), raw: row,
      };
      const discard = discardReason(payload);
      if (discard) { countFiltered(source.code, discard); continue; }
      all.push({ external_id: external, payload });
    }
    const totalPages = data.meta?.total_pages;
    if (!totalPages || page >= totalPages) break;
  }
  return all.slice(0, MAX_ITEMS_PER_SOURCE);
}

// Una fila de FreeHire (API o HTML) → candidato, con las mismas reglas en las dos vías.
function addFreehireRow(row, term, source, seen, all) {
  const reality = row.reality && typeof row.reality === 'object' ? row.reality : {};
  if (reality.class && !['fresh', null, undefined].includes(reality.class)) return;
  const external = String(row.public_slug || row.url || row.apply_url || '');
  // 2026-12-05: la fuente dejó de rellenar `url` (79 de 100 filas de la categoría y 98 de 100 de una
  // búsqueda `q` venían con `url: ""`) y el enlace público pasó a `apply_url`, una redirección 302 de
  // freehire.me al anuncio real (comprobado: `.../api/v1/go/<slug>?src=web` → 302 → LinkedIn). Exigir
  // `row.url` descartaba el 79-98% de cada página EN SILENCIO: las cuatro fuentes entregaban 0 con
  // `fetched: 0` y sin causa visible en el run.
  const link = row.url || row.apply_url || '';
  if (!external || !link) { countFiltered(source.code, 'sin_url'); return; }
  if (seen.has(external.slice(-120))) return;
  seen.add(external.slice(-120));
  const payload = {
    title: row.title, company: row.company ?? row.company_name ?? null,
    location: Array.isArray(row.countries) && row.countries.length ? row.countries.map(isoCountryName).join(', ') : (row.location || null),
    url: link, posted_at: safeIso(row.posted_at),
    description: row.description ?? null,
    raw: term ? { ...row, search_term: term } : row,
  };
  // Solo las búsquedas por término filtran por rol: el barrido por categoría conserva su
  // comportamiento amplio (es el que descubre roles fuera del vocabulario de closer).
  if (term) {
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); return; }
  }
  all.push({ external_id: external.slice(-120), payload });
}

// Plan B de FreeHire cuando la API responde 429: la ruta de datos de SvelteKit
// (`/jobs/__data.json?q=…`) entrega el MISMO JSON que la API (public_slug, url, título, empresa, país,
// modalidad, descripción y `reality`) y no pasa por el limitador de la API. El HTML NO sirve: al Worker
// le llega la cáscara de la SPA (251 KB, cero ofertas) con cualquier `Accept`. El JSON viene en formato
// `devalue`: un array de valores donde los objetos y arrays guardan ÍNDICES (números) a ese mismo array.
// Se resuelve recursivamente con tope de profundidad; un número que apunta a otro número es un literal.
function freehireItemsFromData(body) {
  let doc; try { doc = JSON.parse(body); } catch { return []; }
  const node = (doc.nodes || []).find(n => Array.isArray(n?.data) && n.data[0] && typeof n.data[0] === 'object' && 'initial' in n.data[0]);
  if (!node) return [];
  const arr = node.data;
  const fromNode = (v, depth = 0) => {
    if (depth > 12) return null;
    if (v === null || typeof v === 'string' || typeof v === 'boolean' || typeof v === 'number') return v;
    if (Array.isArray(v)) return v.map(x => ref(x, depth + 1));
    const out = {};
    for (const k of Object.keys(v)) out[k] = ref(v[k], depth + 1);
    return out;
  };
  const ref = (v, depth = 0) => typeof v === 'number'
    ? (depth > 12 || v < 0 || v >= arr.length ? null : fromNode(arr[v], depth + 1))
    : fromNode(v, depth);
  const root = ref(0);
  const items = root?.initial?.items;
  return Array.isArray(items) ? items.filter(Boolean) : [];
}

// Prueba de red desde el PROPIO Worker: distingue «el proveedor nos bloquea» de «la fuente está
// caída», que no se puede ver desde la máquina del operador (otra IP). Tres destinos fijos, sin URL
// libre, bajo ADMIN_TOKEN: la API que usamos, la ruta de datos que la sustituye y el servidor MCP
// que el proveedor anuncia para agentes.
async function handleNetProbe() {
  const mcpBody = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'search', arguments: { query: 'closer' } } });
  const targets = [
    { name: 'api', url: 'https://freehire.me/api/v1/jobs/search?q=closer&limit=1' },
    { name: 'data', url: 'https://freehire.me/jobs/__data.json?q=closer', accept: 'application/json' },
    { name: 'mcp', url: 'https://freehire.me/api/v1/mcp', accept: 'application/json, text/event-stream', method: 'POST', body: mcpBody },
  ];
  const out = [];
  for (const target of targets) {
    const started = Date.now();
    try {
      const response = await fetch(target.url, {
        method: target.method ?? 'GET',
        headers: { 'User-Agent': UA, Accept: target.accept ?? '*/*', ...(target.body ? { 'Content-Type': 'application/json' } : {}) },
        ...(target.body ? { body: target.body } : {}),
        signal: AbortSignal.timeout(15000),
      });
      const body = await response.text();
      const pickHeaders = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset', 'retry-after', 'cf-cache-status', 'cf-ray', 'server'];
      const headers = {};
      for (const h of pickHeaders) { const v = response.headers.get(h); if (v) headers[h] = v; }
      out.push({ target: target.name, status: response.status, ms: Date.now() - started, bytes: body.length, headers,
        ...(target.name === 'data' ? { items: freehireItemsFromData(body).length } : {}),
        ...(target.name === 'mcp' ? { items: mcpRowCount(body) } : {}) });
    } catch (error) {
      out.push({ target: target.name, status: 'error', ms: Date.now() - started, error: String(error.message || error).slice(0, 120) });
    }
  }
  return Response.json({ probed_at: new Date().toISOString(), targets: out });
}

// Sonda de RITMO de Himalayas desde la IP del propio Worker (2026-12-10). El 429 de esta fuente no se
// pudo reproducir desde una IP doméstica (16 peticiones seguidas, todas 200 con `cf-cache-status: HIT`),
// así que lo que hay que medir es el egreso compartido del Worker. Esta ruta hace la misma secuencia que
// el conector —los términos del día, un GET por término— y devuelve, por petición, el estado HTTP y los
// milisegundos desde la anterior: cuántas y con qué hueco tolera ESTA IP antes del primer 429. Solo
// lectura: no escribe en D1, no ingiere y no toca el catálogo.
async function handleHimalayasProbe(url) {
  const n = Math.min(Math.max(Number(url.searchParams.get('n')) || 8, 1), 10);
  const gap = Math.min(Math.max(Number(url.searchParams.get('gap')) || 1000, 0), 4000);
  const terms = pickTerms(4);
  const attempts = [];
  let first429 = null;
  // Matriz de RUTAS antes de la ráfaga: si el egreso está en cuarentena, no hay paceo que lo abra y lo
  // que hay que buscar es OTRA ruta. Una petición por ruta (no se insiste: insistir alarga la espera
  // que pide el proveedor, aquí 41.989 s medidos).
  const probeUrl = `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(terms[0])}&sort=recent&page=1`;
  const variants = [
    { id: 'direct', url: probeUrl },
    { id: 'www', url: probeUrl.replace('https://himalayas.app', 'https://www.himalayas.app') },
    // `cacheEverything` deja que el borde sirva la copia que ya tiene (el origen publica `s-maxage=14400`).
    { id: 'edge-cache', url: probeUrl, cf: { cacheEverything: true, cacheTtl: 14400 } },
    // Sin UA propio: separa «nos bloquea por UA» de «nos bloquea por IP».
    { id: 'sin-ua', url: probeUrl, noUa: true },
    // El feed público: si el API está en cuarentena y el feed no, hay una ruta honesta que leer.
    { id: 'rss', url: 'https://himalayas.app/jobs/rss' },
    // El listado completo (`/jobs/api`, cursor, 20 por página) también es API pública y NO busca: se
    // mide si comparte la cuota del buscador o si es una segunda puerta cuando el buscador está cerrado.
    { id: 'all', url: 'https://himalayas.app/jobs/api' },
    // El buscador con el MISMO parámetro que usa el conector, para separar «cuota del buscador» de «cuota del host».
    { id: 'search-other-term', url: `https://himalayas.app/jobs/api/search?q=${encodeURIComponent(terms[1] ?? terms[0])}&sort=recent&page=1` },
  ];
  const routes = [];
  for (const variant of variants) {
    const started = Date.now();
    let status = 'error'; let retryAfter = null; let bytes = 0; let cache = null; let failure = null; let snippet = null; let rateLimit = null;
    try {
      const headers = variant.noUa ? { Accept: '*/*' } : { 'User-Agent': UA, Accept: '*/*' };
      const response = await fetch(variant.url, { headers,
        signal: AbortSignal.timeout(15000), ...(variant.cf ? { cf: variant.cf } : {}) });
      status = response.status; retryAfter = response.headers.get('retry-after');
      cache = response.headers.get('cf-cache-status');
      rateLimit = ['x-ratelimit-limit', 'x-ratelimit-remaining', 'x-ratelimit-reset'].map(h => response.headers.get(h)).filter(Boolean).join(' | ') || null;
      const body = await response.text();
      bytes = body.length;
      // La causa viaja en el cuerpo: sin esto, «429» no dice si es límite de ritmo o bloqueo de bot.
      if (status !== 200) snippet = body.slice(0, 160);
    } catch (error) { failure = String(error.message || error).slice(0, 120); }
    routes.push({ id: variant.id, status, cf_cache_status: cache, retry_after: retryAfter, rate_limit: rateLimit, ms: Date.now() - started, bytes, ...(snippet ? { snippet } : {}), ...(failure ? { error: failure } : {}) });
  }
  for (let i = 0; i < n; i++) {
    const term = terms[i % terms.length];
    const started = Date.now();
    const sincePrev = attempts.length ? started - attempts[attempts.length - 1].at_ms : null;
    let status = 'error'; let bytes = 0; let retryAfter = null; let failure = null;
    try {
      const response = await fetch(`https://himalayas.app/jobs/api/search?q=${encodeURIComponent(term)}&sort=recent&page=1`, {
        headers: { 'User-Agent': UA, Accept: '*/*' }, signal: AbortSignal.timeout(15000),
      });
      status = response.status;
      retryAfter = response.headers.get('retry-after');
      bytes = (await response.text()).length;
    } catch (error) { failure = String(error.message || error).slice(0, 120); }
    attempts.push({ i: i + 1, term, at: new Date(started).toISOString(), at_ms: started, since_prev_ms: sincePrev,
      status, ms: Date.now() - started, retry_after: retryAfter, bytes, ...(failure ? { error: failure } : {}) });
    if (status === 429) { first429 = i + 1; break; }
    if (i < n - 1) await sleep(gap);
  }
  return Response.json({
    probed_at: new Date().toISOString(), target: 'himalayas', n, gap_ms: gap, routes,
    first_429_index: first429, tolerated: first429 ? first429 - 1 : attempts.length, attempts,
  }, { headers: { 'Cache-Control': 'no-store' } });
}

// El MCP contesta por SSE (`event: message` + `data: {...}`). Solo se cuenta lo que trae el `search`
// de la sonda; si el cuerpo no es SSE o el proveedor devuelve un error JSON-RPC, cuenta 0.
function mcpRowCount(body) {
  try {
    const line = body.split('\n').find(l => l.startsWith('data: '));
    const payload = JSON.parse(line ? line.slice(6) : body);
    const result = payload.result;
    if (!result) return 0;
    const text = result.content?.[0]?.text ?? '';
    return (JSON.parse(text).results || []).length;
  } catch { return 0; }
}

async function sourceFreehire(source) {
  // API pública v1 de freehire.me (agregador de 92 ATS, verificada 2026-10-13:
  // 2941 ofertas); igual que el conector local, solo 'fresh'/sin señal cuentan:
  // 'stale' y 'likely-evergreen' son fichas repintadas, no novedades.
  // Dos modos: por CATEGORÍA (barrido amplio) y por TÉRMINO `q` (lo que trae closers: medido
  // 2026-10-26, la categoría daba 58 elegibles y sólo 2 closers; los términos en español, 58
  // closers únicos en español y remotos). Los términos rotan por día.
  const terms = source.terms ? pickTerms(source.termsPerRun || 3) : [null];
  const maxPages = source.terms ? 1 : source.region === 'latam' ? 1 : 3;
  const all = []; const seen = new Set(); const errors = [];
  // Filas LEÍDAS (antes de filtrar). Distingue «la fuente no contestó» de «contestó y ninguna fila pasó
  // el filtro», que es lo que de verdad pasó el 2026-12-05 en las cuatro fuentes (fetched: 0).
  let read = 0;
  // Tope de peticiones de ESTA fuente, reintentos incluidos (lo declara `fetchCost`): un 429 que se
  // repite gasta su parte del presupuesto, no la de las fuentes que sí responden.
  const requests = { left: fetchCost(source) };
  // Y tope de TIEMPO: 2 s entre búsquedas no puede estirar la invocación sin límite. Si se corta, se
  // declara en el run (`note`) y los términos no buscados vuelven por la rotación de días.
  const deadline = Date.now() + FREEHIRE_TIME_BUDGET_MS;
  let cut = null;
  for (const [index, term] of terms.entries()) {
    if (requests.left <= 0) { cut = 'presupuesto de la fuente agotado (429 repetido)'; break; }
    // Pausa entre búsquedas a la MISMA API: la ráfaga (11 seguidas) es lo que provoca el 429.
    if (index > 0) await sleep(FREEHIRE_SPACING_MS);
    if (Date.now() >= deadline) { cut = `cortada por tiempo tras ${index} búsqueda(s)`; break; }
    const params = new URLSearchParams({ limit: '100', sort: 'posted_at', order: 'desc' });
    if (term) params.set('q', term); else params.set('category', 'sales');
    if (source.region === 'es') params.set('countries', 'ES');
    if (source.region === 'latam') params.set('regions', 'latam');
    try {
      for (let page = 0; page < maxPages; page++) {
        const offset = page * 100;
        // Dos reintentos con espera declarada: `Retry-After` si la fuente lo manda (acotado) y, si no,
        // 2 s, 4 s. Se pagan del tope de ESTA fuente, así que no se comen el de las demás.
        await freehireGate();
        const data = JSON.parse(await fetchText(`https://freehire.me/api/v1/jobs/search?${params}&offset=${offset}`, 15000, {
          retry: FREEHIRE_RETRIES, backoffMs: FREEHIRE_SPACING_MS,
          retryAfterMaxMs: FREEHIRE_RETRY_WAIT_MAX_MS, budget: requests,
        }));
        const rows = data.data || [];
        read += rows.length;
        for (const row of rows) addFreehireRow(row, term, source, seen, all);
        const total = data.meta?.total; const pageLen = rows.length;
        if (!Number.isFinite(total) || offset + 100 >= total || pageLen < 100) break;
      }
    } catch (error) {
      const message = String(error.message || error);
      if (/presupuesto/.test(message)) cut = cut ?? 'presupuesto de la fuente agotado (429 repetido)';
      errors.push(`${term ?? 'categoría'}: ${message.slice(0, 80)}`);
      // Si el PRIMER término ya vuelve 429, los demás van a volver igual: insistir solo quema reloj y
      // presupuesto que necesita el plan B. Se corta la vía API y se pasa a las páginas de búsqueda.
      if (index === 0 && /429/.test(message)) { cut = cut ?? 'API con 429'; break; }
    }
  }
  // Plan B cuando la API no dio NADA (no un 429 suelto): el limitador es por IP y el Worker comparte
  // la de egreso, así que puede durar horas. La ruta de datos del mismo dominio no lleva
  // `x-ratelimit-*` y entrega el JSON completo (el HTML no: llega la cáscara de la SPA).
  if (!all.length) {
    let dataRows = 0;
    // Reloj propio: los reintentos de la API pueden haber agotado el de arriba. Si la ruta de datos
    // tampoco responde, el error se declara con su causa (no se disuelve en «ninguna búsqueda respondió»).
    const dataDeadline = Date.now() + 12000;
    let dataDown = false;
    for (const term of terms) {
      if (dataDown) break;
      // Si el plan B ni se intenta, se declara POR QUÉ: callarlo convertía un presupuesto agotado en
      // «(sin respuesta)», que parece una fuente muda cuando el problema es nuestro propio gasto.
      if (requests.left <= 0) { cut = cut ?? 'plan B no se intentó: presupuesto de la fuente agotado'; break; }
      if (Date.now() >= dataDeadline) { cut = cut ?? 'plan B no se intentó: se agotó el tiempo de la fuente'; break; }
      // Tres páginas de 20 por término: una sola daba 87 filas por pasada y esta es la mayor
      // pérdida de volumen del catálogo. Una página corta se declara: si trae menos de 20, no hay más.
      for (let page = 1; page <= FREEHIRE_DATA_PAGES; page++) {
        if (requests.left <= 0 || Date.now() >= dataDeadline) break;
        const qs = new URLSearchParams();
        if (term) qs.set('q', term); else qs.set('category', 'sales');
        // Los mismos filtros de región que la vía API: sin ellos `q=closer` devuelve el catálogo
        // global (medido 2026-11-13: 16 de 20 filas brasileñas) y la página se gastaba en ofertas que
        // el mercado iba a rechazar después. Con `countries=ES`, la misma página es 20/20 española.
        if (source.region === 'es') qs.set('countries', 'ES');
        if (source.region === 'latam') qs.set('regions', 'latam');
        qs.set('page', String(page));
        try {
          await freehireGate();
          requests.left -= 1;
          const response = await fetch(`https://freehire.me/jobs/__data.json?${qs}`, {
            headers: { 'User-Agent': UA, Accept: 'application/json' },
            signal: AbortSignal.timeout(15000),
          });
          if (!response.ok) throw new Error(`HTTP ${response.status}`);
          const body = await response.text();
          const items = freehireItemsFromData(body);
          read += items.length;
          if (!items.length) { errors.push(`datos ${term ?? 'categoría'} p${page}: 200 sin filas`); break; }
          for (const row of items) addFreehireRow(row, term, source, seen, all);
          dataRows += items.length;
          if (items.length < 20) break;
        } catch (error) {
          const message = String(error.message || error).slice(0, 60);
          errors.push(`datos ${term ?? 'categoría'} p${page}: ${message}`);
          if (/429/.test(message)) dataDown = true; /* plan B caído: no se insiste término tras término */
          break;
        }
      }
    }
    if (dataRows) setNote(source.code, `${cut && /429/.test(cut) ? 'API con 429 · ' : ''}recuperadas ${all.length} filas por la ruta de datos`);
  }
  if (cut && !all.length) setNote(source.code, cut);
  // La causa del corte Y los errores de las dos vías: si el plan B también falla, el run lo dice (si
  // no, «API con 429» tapaba que las páginas de búsqueda tampoco respondían).
  if (!all.length) {
    const why = [cut, ...errors].filter(Boolean).slice(0, 3).join('; ');
    // «Sin respuesta» solo si no llegó una sola fila. Si la fuente devolvió filas y ninguna pasó el filtro
    // (repintadas, ruido de rol, sin URL), eso es lo que se declara: no es una fuente muda.
    if (read > 0) throw new Error(`respondió ${read} fila(s) y no quedó ningún candidato${why ? ` (${why})` : ''}`);
    throw new Error(`ninguna búsqueda respondió (${why || 'sin respuesta'})`);
  }
  return all.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceFreelancer(source = {}) {
  // API pública de Freelancer.com (sin clave; verificada en vivo el 2026-11-08: 200 y
  // `result.projects` con proyectos reales). Sustituye la intención de conectar Workana, que no se
  // puede: responde 403 de Cloudflare y no publica API ni feed.
  // Ojo con lo que ES esto: encargos freelance, no empleos. Por eso `salary` va a null (el
  // presupuesto es un rango del encargo y vive en `raw.budget`, nunca como salario), la fecha sale
  // de `time_submitted` y el tipo de encargo queda en `raw.engagement`.
  const terms = Array.isArray(source.termsList) && source.termsList.length
    ? fixedTerms(source.termsList, source.termsPerRun || 2)
    : pickTerms(source.termsPerRun || 2);
  const seen = new Set(); const all = []; const errors = [];
  for (const term of terms) {
    try {
      const data = JSON.parse(await fetchText(
        `https://www.freelancer.com/api/projects/0.1/projects/active/?query=${encodeURIComponent(term)}&limit=100&job_details=true`,
        15000, { retry: 1 }));
      for (const p of (data.result?.projects || [])) {
        const external = String(p?.id || '');
        if (!external || !p?.title) continue;
        if (seen.has(external)) continue;
        seen.add(external);
        const payload = {
          title: p.title, company: null,
          location: p.location?.country?.name ?? null,
          url: p.seo_url ? `https://www.freelancer.com/projects/${p.seo_url}` : null,
          salary: null,
          posted_at: safeIso(p.time_submitted, { seconds: true }),
          // `preview_description` es el cuerpo que devuelve la API de Freelancer y NO se estaba mapeando:
          // todas sus ofertas llegaban con el cuerpo vacío y caían por idioma (83 de 83 el 2026-12-07),
          // aunque el título estuviera en español («Closer Remoto para Academia de DJs»).
          raw: { ...p, description: p.preview_description ?? null, search_term: term, engagement: 'freelance' },
        };
        if (!payload.url) { countFiltered(source.code, 'sin_url'); continue; }
        const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
        all.push({ external_id: external, payload });
      }
    } catch (error) { errors.push(`${term}: ${String(error.message || error).slice(0, 80)}`); }
  }
  if (errors.length && !all.length) throw new Error(`ningún término respondió (${errors[0]})`);
  // El encargo completo, solo donde puede cambiar el veredicto: cuerpo vacío y título español. El
  // presupuesto es por pasada y cada intento cuenta (un detalle caído no se reintenta: la oferta
  // entra sin cuerpo, se declara y se recupera en la pasada siguiente).
  const budget = freelancerDetailBudget(source);
  let spent = 0;
  for (const candidate of all) {
    const p = candidate.payload;
    if ((descriptionOf(p) || '').trim().length > 200) continue;
    if (!SPANISH_TITLE.test(fold(p.title ?? ''))) continue;
    if (spent >= budget) { countFiltered(source.code, 'detalle_fuera_de_presupuesto'); continue; }
    spent += 1;
    try {
      const d = JSON.parse(await fetchText(
        `https://www.freelancer.com/api/projects/0.1/projects/${candidate.external_id}/?full_description=true`,
        12000, { retry: 1 }));
      const full = d?.result?.projects?.[0] ?? d?.result ?? null;
      const body = full?.description ?? null;
      if (body && String(body).trim()) p.raw = { ...p.raw, description: body };
      else countFiltered(source.code, 'detalle_sin_cuerpo');
    } catch { countFiltered(source.code, 'detalle_caido'); }
  }
  // Con cuerpo nuevo cambia la clasificación posible: se vuelve a pasar el filtro de descarte.
  const kept = all.filter(candidate => {
    const discard = discardReason(candidate.payload);
    if (discard) { countFiltered(source.code, discard); return false; }
    return true;
  });
  return kept.slice(0, MAX_ITEMS_PER_SOURCE);
}

// Etiquetas que usa cualquier feed RSS 2.0 del motor. Regex literales a propósito (ver
// `sourceJobspresso`): construirlas con `new RegExp` y una plantilla admite un escape de más que
// deja la expresión casando «\\s» — y el feed se lee vacío sin lanzar error.
const RSS_FIELD = {
  title: /<title[^>]*>([\s\S]*?)<\/title>/,
  link: /<link[^>]*>([\s\S]*?)<\/link>/,
  pubDate: /<pubDate[^>]*>([\s\S]*?)<\/pubDate>/,
  description: /<description[^>]*>([\s\S]*?)<\/description>/,
};

// ------ fuentes añadidas 2026-11-08 desde la lista de portales del operador ------
// Cada una se comprobó en vivo antes de entrar: 200, JSON/RSS legible y campos reales. Las que
// quedaron fuera y por qué están en docs/STATUS.md (sesión 133): dominios muertos, 403 antibot,
// API con token o feeds que devuelven artículos de blog en vez de ofertas (SkipTheDrive).
// Todas pasan por el mismo filtro de rol (`isProfileCandidate`): lo descartado se cuenta.
// Listado de Jobgether. Desde el 2026-12-17 `/api/v1/jobs` responde **HTTP 403** con el reto de Cloudflare
// («Just a moment...») desde el Worker y desde fuera, mientras `/astroapi/ai/jobs.json` —el mismo
// manejador según su llms.txt («the same handler, neither path deprecated») y permitido en robots.txt—
// responde 200 con la misma forma (`jobs[]`, `pagination`). Se pide el alias.
const JOBGETHER_LIST_URL = 'https://jobgether.com/astroapi/ai/jobs.json';

async function sourceJobgether(source = {}) {
  // JSON compacto con paginación (`jobs`, `pagination{page,limit,hasMore}`). Verificado 2026-11-08 y
  // el 2026-12-08: `keyword` filtra de verdad (el feed sin `keyword` es genérico y en inglés), y sin él
  // esta fuente no tiene sentido para el producto. Se piden los términos propios en español, dos páginas
  // por término (25 por página) y se deduplica por `id`, que es el mismo en todas las búsquedas.
  const terms = Array.isArray(source.termsList) && source.termsList.length
    ? fixedTerms(source.termsList, source.termsPerRun || 3)
    : pickTerms(source.termsPerRun || 3);
  const seen = new Set(); const out = []; const errors = [];
  // Cuerpo ya guardado en `raw_items` por ficha (id → texto), lo pone `measureSource`. El listado no trae
  // descripción, así que sin esto una ficha conocida vuelve sin cuerpo, el gate no la puede aprobar y la
  // fuente se queda a 0 cualificadas aunque su texto esté en la base (medido el 2026-12-10).
  const cuerposGuardados = source.knownBodyText instanceof Map ? source.knownBodyText : null;
  // El reto de Cloudflare de Jobgether contesta 403 a ratos (medido 2026-12-17: una pasada sí y dos no).
  // Se repite UNA vez por pasada tras 2 s (el +1 de `fetchCost`); si sigue el 403, los términos caen con
  // su causa y la fuente se declara caída, nunca como un cero.
  let reintento403Usado = false;
  for (const term of terms) {
    for (let page = 1; page <= 2; page++) {
      try {
        const url = `${JOBGETHER_LIST_URL}?keyword=${encodeURIComponent(term)}&limit=${JOBGETHER_PAGE_SIZE}&page=${page}`;
        let data;
        try {
          data = JSON.parse(await fetchText(url, 15000));
        } catch (error) {
          if (reintento403Usado || !/HTTP 403/.test(String(error?.message ?? error))) throw error;
          reintento403Usado = true;
          await sleep(2000);
          data = JSON.parse(await fetchText(url, 15000));
        }
        for (const j of (data.jobs || [])) {
          if (!j?.title) continue;
          const external = String(j.id ?? j.url ?? '');
          if (!external || seen.has(external)) continue;
          const company = typeof j.company === 'string' ? j.company : (j.company?.name ?? null);
          const payload = {
            title: j.title, company,
            location: [j.location, j.remote ? 'remoto' : null].filter(Boolean).join(' · ') || null,
            url: j.url ?? null, salary: null,
            posted_at: safeIso(j.postedAt),
            raw: { ...j, search_term: term },
          };
          if (!payload.url) { countFiltered(source.code, 'sin_url'); continue; }
          const conocido = cuerposGuardados?.get(external);
          if (conocido && !payload.raw?.description) payload.raw = { ...payload.raw, description: conocido };
          const discard = discardReason(payload);
          if (discard) { countFiltered(source.code, discard); continue; }
          seen.add(external);
          out.push({ external_id: external, payload });
        }
        if (!data.pagination?.hasMore) break;
      } catch (error) {
        // Un término caído no esconde los demás; si caen TODOS, la fuente se declara caída con la causa.
        errors.push(`${term}#${page}: ${String(error?.message || error).slice(0, 80)}`);
        break;
      }
    }
  }
  if (errors.length && !out.length) throw new Error(`ningún término respondió (${errors[0]})`);
  // El cuerpo se pide solo a las fichas con título en español: son las únicas que pueden pasar el gate y
  // se paga un presupuesto fijo por pasada (`detailBudget`), no una petición por ficha.
  const budget = source.detailBudget ?? JOBGETHER_DETAIL_BUDGET;
  // Se pide el cuerpo a las MÁS RECIENTES con título en español: la superficie descarta a los 10 días, así
  // que el presupuesto de detalle se gasta donde puede servir (medido el 2026-12-08: con las 8 primeras del
  // orden del feed, 6 pasaron el idioma y 0 la frescura; el orden del feed no es el de fecha).
  // `knownBodies` lo pone `measureSource` con las fichas que ya tienen cuerpo en `raw_items`: sin él, el
  // filtro de abajo es siempre cierto (el listado no trae descripción) y el presupuesto se repite.
  const yaConCuerpo = source.knownBodies instanceof Set ? source.knownBodies : null;
  const pool = out
    .filter(o => spanishTitleGate(o.payload.title) && !o.payload.raw?.description
      && !(yaConCuerpo && yaConCuerpo.has(String(o.external_id))))
    .sort((a, b) => (Date.parse(b.payload.posted_at ?? 0) || 0) - (Date.parse(a.payload.posted_at ?? 0) || 0));
  const conTituloEs = pool.slice(0, budget);
  let pedidos = 0; let conCuerpo = 0; let fallo = null;
  for (const candidate of conTituloEs) {
    pedidos += 1;
    try {
      const html = await fetchText(candidate.payload.url, 20000);
      const body = jobgetherDescription(html);
      // El cuerpo va SOLO a `raw.description`, que es de donde lo lee `descriptionOf` (y de donde sale la
      // huella de contenido). Una segunda copia en `payload.description` fue justo lo que hizo que el gate
      // viera «sin cuerpo» teniéndolo: una sola fuente de verdad.
      if (body) { candidate.payload.raw = { ...candidate.payload.raw, description: body }; conCuerpo += 1; }
      else if (!fallo) fallo = `sin cuerpo extraíble (${html.length} B)`;
    } catch (error) {
      if (!fallo) fallo = String(error?.message ?? error).slice(0, 120);
    }
  }
  // La nota solo aparece cuando el detalle NO cumplió: en una pasada normal no ensucia la fila del panel,
  // y el día que falle el dato sigue estando («8 pedidas, 3 con cuerpo; primer fallo: …»).
  if (pedidos && conCuerpo < pedidos) setNote('jobgether', `Detalle del cuerpo: ${pedidos} pedidas, ${conCuerpo} con cuerpo${fallo ? `; primer fallo: ${fallo}` : ''}`);
  return out.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceRemotive(source = {}) {
  // API pública por categoría (2026-11-08: 200, `jobs[]` con `candidate_required_location`).
  const category = source.category || 'sales';
  const data = JSON.parse(await fetchText(`https://remotive.com/api/remote-jobs?category=${encodeURIComponent(category)}&limit=100`, 20000, { retry: 1 }));
  const out = [];
  for (const j of (data.jobs || [])) {
    if (!j?.title || !j.url) continue;
    const payload = {
      title: j.title, company: j.company_name ?? null,
      location: j.candidate_required_location ?? null,
      url: j.url,
      // Remotive trae `salary` como TEXTO libre («$40k-$60k»): no es un dato estructurado y no se
      // publica como salario verificado; queda en `raw`.
      salary: null,
      posted_at: safeIso(j.publication_date),
      raw: j,
    };
    if (!payload.url) { countFiltered(source.code, 'sin_url'); continue; }
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.id ?? j.url), payload });
  }
  return out.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceJobicy(source = {}) {
  // API pública por etiqueta (2026-12-18): `industry=marketing` solo traía inventario en inglés y la
  // fuente caía a 0 con frecuencia. `tag=spanish` devuelve puestos que piden español o son de mercado
  // hispano; con `count=100` el mismo endpoint trae 72 fichas (el tope real) y 6 cualificadas con los
  // gates reales frente a 4 con count=50. Sigue siendo 1 petición por pasada.
  const tag = source.tag || 'spanish';
  const data = JSON.parse(await fetchText(`https://jobicy.com/api/v2/remote-jobs?count=100&tag=${encodeURIComponent(tag)}`, 20000, { retry: 1 }));
  const out = [];
  for (const j of (data.jobs || [])) {
    if (!j?.jobTitle || !j.url) continue;
    // El cuerpo SÍ viene en la API (`jobDescription`, verificado 2026-12-08: 6.587 caracteres) y el
    // extractor lo tiraba: `raw: j` no dejaba `raw.description`, que es lo único que lee `descriptionOf`.
    // Por eso el gate de idioma solo podía aprobar por título y la fuente daba 0 con 10 fichas medidas
    // (10 fichas, 0 con cuerpo, 0 `idioma_ok` en la pasada del 2026-12-08T17:19Z).
    const body = j.jobDescription || j.jobExcerpt || null;
    const payload = {
      title: j.jobTitle, company: j.companyName ?? null,
      location: j.jobGeo ?? null, url: j.url, salary: null,
      posted_at: safeIso(j.pubDate),
      raw: body ? { ...j, description: body } : j,
    };
    if (!payload.url) { countFiltered(source.code, 'sin_url'); continue; }
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.id ?? j.url), payload });
  }
  return out.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceWorkingNomads(source = {}) {
  // Lista JSON plana (2026-11-08: 200, 17 ofertas en el expuesto; sin filtros por query).
  const rows = JSON.parse(await fetchText('https://www.workingnomads.com/api/exposed_jobs/', 20000, { retry: 1 }));
  const out = [];
  for (const j of (Array.isArray(rows) ? rows : [])) {
    if (!j?.title || !j.url) continue;
    const payload = {
      title: j.title, company: j.company_name ?? null, location: j.location ?? null,
      url: j.url, salary: null,
      posted_at: safeIso(j.pub_date),
      raw: j,
    };
    const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.url).slice(-120), payload });
  }
  return out.slice(0, MAX_ITEMS_PER_SOURCE);
}

// RemoteOK devuelve un array JSON con un primer elemento que es un aviso legal, no una oferta:
// se filtra por la presencia de `position`. 655 KB por pasada (una petición, no varias).
async function sourceRemoteOk(source = {}) {
  const data = JSON.parse(await fetchText('https://remoteok.com/api?tags=sales'));
  const out = [];
  for (const j of (Array.isArray(data) ? data : []).filter(j => j && typeof j === 'object' && j.position && j.url).slice(0, MAX_ITEMS_PER_SOURCE)) {
    const payload = {
      title: j.position, company: j.company ?? null, location: j.location || null, url: j.url,
      posted_at: safeIso(j.date), raw: j,
    };
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.id ?? j.slug ?? j.url), payload });
  }
  return out;
}
// Arbeitnow: JSON con { data: [...] }, sin clave. Trae created_at en epoch y un slug propio.
async function sourceArbeitnow(source = {}) {
  const data = JSON.parse(await fetchText('https://www.arbeitnow.com/api/job-board-api'));
  const out = [];
  for (const j of (data.data || []).slice(0, MAX_ITEMS_PER_SOURCE)) {
    const payload = {
      title: j.title, company: j.company_name ?? null, location: j.location || (j.remote ? 'Remote' : null), url: j.url,
      posted_at: safeIso(j.created_at, { seconds: true }), raw: j,
    };
    const discard = discardReason(payload);
    if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: String(j.slug ?? j.url), payload });
  }
  return out;
}

// openradar.fun — RETIRADA del catálogo el 2026-12-08 con causa medida en D1, no por corazonada.
// El dato que decide (regla del propietario: ≥1.000 fichas y <1 % cualificadas ⇒ retirar): **2.586 fichas
// aceptadas en 288 pasadas desde el 2026-11-18 (19 días), 21 cualificadas = 0,81 %**, por debajo del 1 %.
// Y la cola es a cero: las ocho pasadas del 2026-12-08 (11:04Z–11:50Z) dieron 0 de 54–55 cada una.
// Por qué no es cuestión de términos (la otra opción que había): en la última pasada, con `setter`,
// `prospeccion` y `call center`, entraron 5 fichas al pipeline y **`idioma_ok: 0`** — `titulo_es_cuerpo_en: 0`:
// el radar indexa sobre todo vacantes remotas en inglés, así que el gate de idioma mata lo que el de rol deja
// pasar. Del lado del extractor el descarte dominante es `no_comercial` (23 de 45; `mando` 11,
// `sin_palabra_de_rol` 11): es un radar de vacantes generales, no una bolsa de perfiles comerciales.
// El extractor se queda —y sigue probado— para el día que el radar publique otra cosa; encenderla otra vez
// exige una medición nueva que mueva ese 0,81 %.
// openradar.fun (2026-11-18): API pública sin clave (OpenAPI 3.1 en /openapi.json) que mezcla vacantes
// y encargos de boards, RSS y Telegram. `q` busca en título Y texto; `limit` llega a 500. Medido ese día
// con 10 términos del vocabulario: 317 leads únicos, 75 con perfil comercial y, entre ellos, closers y
// setters EN ESPAÑOL (SDR telefónico para pymes españolas, setter telefónico, closer B2C de admisiones).
// Se piden `termsPerRun` términos (rotan por día) y se aplica el mismo descarte de rol que al resto.
// Un timeout es transitorio: el 2026-12-05 los tres términos del día cayeron con «The operation was
// aborted due to timeout» y la fuente entera quedó fuera con 0 filas, mientras una petición suelta
// respondía en menos de un segundo. Se reintenta UNA vez con la misma URL; un 4xx/5xx no cambia solo y
// se declara tal cual (no gasta un segundo intento).
async function openradarPage(term) {
  for (let attempt = 0; ; attempt++) {
    try {
      return JSON.parse(await fetchText(`https://openradar.fun/api/leads?q=${encodeURIComponent(term)}&limit=50`, 20000));
    } catch (error) {
      // Dos reintentos para un fallo transitorio (timeout, 429 o 5xx): medido el 2026-12-08, dos pasadas
      // seguidas cayeron con timeouts y la tercera respondió en 777 ms. Un 400 no se reintenta.
      const message = String(error?.message || error);
      if (attempt >= 2 || !/timeout|abort|HTTP (429|5\d\d)/i.test(message)) throw error;
      await sleep(1500 * (attempt + 1));
    }
  }
}

async function sourceOpenradar(source = {}) {
  const seen = new Set(); const all = []; const errors = [];
  for (const [index, term] of pickTerms(source.termsPerRun || 3).entries()) {
    if (index > 0) await sleep(700);
    try {
      const data = await openradarPage(term);
      for (const j of (Array.isArray(data) ? data : [])) {
        const external = String(j?.id ?? j?.url ?? '');
        if (!external || !j?.title || seen.has(external)) continue;
        const link = j.url || j.canonicalUrl;
        if (!link) { countFiltered(source.code, 'sin_url'); continue; }
        seen.add(external);
        // `city` a veces viene en cirílico («Онлайн») para un remoto de LATAM: no es una ubicación
        // publicable; el mercado se decide con el texto, que sí dice «Location: Colombia».
        const city = typeof j.city === 'string' && !/[\u0400-\u04FF]/.test(j.city) && !/^online$/i.test(j.city.trim()) ? j.city.trim() : null;
        const isGig = j.type === 'gig';
        const text = typeof j.text === 'string' ? j.text.slice(0, 20000) : '';
        const payload = {
          title: j.title, company: j.author ?? null, location: city, url: link,
          // Un encargo no lleva salario: el importe es el presupuesto del proyecto y va en `raw`,
          // nunca disfrazado de nómina (mismo criterio que Freelancer.com).
          salary: !isGig && typeof j.rawSalary === 'string' && j.rawSalary.trim() ? j.rawSalary.trim() : null,
          posted_at: safeIso(j.publishedAt),
          raw: { ...j, text: undefined, description: text, search_term: term, ...(isGig ? { engagement: 'freelance' } : {}) },
        };
        const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
        all.push({ external_id: external, payload });
      }
    } catch (error) { errors.push(`${term}: ${String(error.message || error).slice(0, 80)}`); }
  }
  // Todos los términos que fallaron, no solo el primero: con tres términos y un 500 en uno, `errors[0]`
  // tapaba que los otros dos también habían vuelto vacíos.
  if (errors.length && !all.length) throw new Error(`ningún término respondió (${errors.slice(0, 3).join('; ')})`);
  return all.slice(0, MAX_ITEMS_PER_SOURCE);
}

// Workable (2026-11-20): la bolsa pública de su ATS, con búsqueda GLOBAL y sin clave ni cuenta.
// `query` busca en título y texto; `location` acota por país (verificado en vivo el 2026-11-20:
// «closer» devuelve 4 ofertas y las 4 son de España; México 16/16, Colombia 11/11, Argentina 11/11).
// «Latin America» NO se aplica como filtro —devolvía 12 de 20 de EE. UU.—, así que este conector pide
// PAÍSES por su nombre y empareja cada término con uno, con desfase por día para que el mismo término
// no caiga siempre en el mismo país. La búsqueda no devuelve salario estructurado: `salary` va a null
// y lo que diga el texto se lee del cuerpo, nunca se inventa.
async function sourceWorkable(source = {}) {
  // `locations` es configuración obligatoria: «Latin America» NO filtra (medido), así que cada país va
  // por su nombre. El desfase por día evita que, con 2 términos y 3 países, uno no se pida nunca.
  const locations = source.locations ?? [];
  if (!locations.length) throw new Error('workable sin países configurados');
  const terms = workableTerms(source);
  const shift = Math.floor(Date.now() / 86400000) % locations.length;
  const seen = new Set(); const all = []; const errors = [];
  for (let i = 0; i < terms.length; i++) {
    const term = terms[i];
    const country = locations[(i + shift) % locations.length];
    try {
      await workableGate();
      const query = `query=${encodeURIComponent(term)}&location=${encodeURIComponent(country)}`;
      let data;
      try {
        data = JSON.parse(await fetchText(`https://jobs.workable.com/api/v1/jobs?${query}`, 20000));
      } catch (error) {
        // Solo el 429 tiene plan B: la página pública de búsqueda del mismo host, con el JSON de la API
        // incrustado. Un 5xx o un JSON roto no se tapan con otra ruta. Si el plan B también falla, la causa
        // de las dos rutas viaja en el aviso.
        if (!/\b429\b/.test(String(error?.message ?? error))) throw error;
        try {
          await workableGate();
          const html = await fetchText(`https://jobs.workable.com/search?${query}`, 20000);
          const board = workableBoardFromHtml(html);
          if (!board || !Array.isArray(board.jobs)) throw new Error('la página de búsqueda no trae el tablero');
          data = board;
        } catch (fallbackError) {
          throw new Error(`${error.message} · plan B: ${String(fallbackError?.message ?? fallbackError).slice(0, 80)}`);
        }
      }
      for (const j of (data.jobs || [])) {
        if (!j?.title) continue;
        if (!j.url) { countFiltered(source.code, 'sin_url'); continue; }
        const external = String(j.id ?? j.url);
        if (seen.has(external)) continue;
        seen.add(external);
        const loc = j.location ?? {};
        const payload = {
          title: j.title,
          company: j.company?.title ?? null,
          // `workplace` es un campo estructurado de la fuente («remote»/«hybrid»/«onsite»): se declara
          // como texto para que la modalidad se lea de la fuente en vez de suponerse.
          location: [[loc.city, loc.countryName].filter(Boolean).join(', ') || null,
            j.workplace === 'remote' ? 'remoto' : null].filter(Boolean).join(' · ') || null,
          url: j.url,
          salary: null,
          posted_at: safeIso(j.created),
          // El cuerpo viaja en `description` y el extractor no lo toca: `descriptionOf` ya lo lee de raw.
          raw: { ...j, search_term: term, search_location: country },
        };
        const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
        all.push({ external_id: external, payload });
      }
    } catch (error) {
      // Un 429 aquí no es solo de este término: cierra el dominio para la SIGUIENTE fuente también.
      workableCool(error);
      errors.push(`${term}@${country}: ${String(error.message || error).slice(0, 80)}`);
    }
    // Hueco explícito entre términos (no solo entre fuentes): el ritmo del dominio no bastaba.
    if (i < terms.length - 1) await sleep(WORKABLE_TERM_GAP_MS);
  }
  if (errors.length && !all.length) throw new Error(`ningún término respondió (${errors[0]})`);
  return all.slice(0, MAX_ITEMS_PER_SOURCE);
}

// SmartRecruiters (2026-11-20): búsqueda GLOBAL de su bolsa pública, sin clave ni cuenta.
// `keyword` sí filtra (un término inexistente devuelve 0) pero `location`/`country` NO: `comercial` da
// 221 resultados con y sin `location=es`, con 34 de España, 13 de Colombia, 12 de México, 11 de Brasil,
// 7 de Portugal y 4 de Chile entre las 100 primeras. El mercado se decide después con la ubicación de
// cada oferta; los términos en español traen solos España y LATAM.
// El listado NO trae descripción y el gate de idioma la necesita, así que se enriquece con el detalle
// público de la oferta (`api.smartrecruiters.com/v1/companies/<empresa>/postings/<id>`, también sin
// clave), con presupuesto acotado (`detailBudget`): lo que no cabe se cuenta como
// `detalle_fuera_de_presupuesto` en vez de ingerirse sin cuerpo y morir luego en la superficie.
// Vocabulario PROPIO de SmartRecruiters (2026-12-07). Su búsqueda es global y por palabra: con los
// términos del plan (con 2 huecos toca 1 de `sdr` y 1 de `cold caller`) devolvía «BDR Intern» de Boston,
// «Cold Caller» de Dubai y «Sales Development Representative» de Barcelona — todas en inglés y la
// mayoría de hace años. Medido con el conector real: 16 candidatos, 0 cualificadas. Con términos en
// español el mismo endpoint devuelve «Asesor(a) Comercial Técnico» (Bogotá, 2 días, cuerpo en español).
// Rotación determinista sobre un vocabulario FIJO de la fuente (misma idea que termPlan, sin familias):
// `cupo` posiciones avanzan al día para que ningún término se quede sin turno.
function fixedTerms(list, size = 2, when = new Date()) {
  const day = Math.floor(Date.parse(`${when.toISOString().slice(0, 10)}T00:00:00Z`) / 86400000);
  const n = Math.max(1, Math.min(size || 2, list.length));
  return Array.from({ length: n }, (_, i) => list[(day * n + i) % list.length]);
}
function srTerms(source = {}, when = new Date()) {
  const list = Array.isArray(source.termsList) && source.termsList.length ? source.termsList : SR_TERMS;
  return fixedTerms(list, source.termsPerRun || 2, when);
}
// Workable España tenía el mismo defecto que SmartRecruiters: con 2 huecos el plan comparte un término
// de `sdr` y uno de `cold caller`, y en España eso trae 14 filas de SDR en inglés y 0 cualificadas.
// Medido contra la API real el 2026-12-07 con `location=Spain`: `comercial` 16 filas / 14 cualificadas,
// `setter` 20 / 2, `closer` 6 / 1, `ventas` 1 / 0. Los tres primeros entran en su vocabulario; `ventas`
// no (no devuelve nada). El coste no cambia: sigue siendo un `fetch` por término.
// (`WORKABLE_TERMS_ES` se declara arriba, junto al vocabulario: `SOURCES` lo usa y corre antes.)
function workableTerms(source = {}, when = new Date()) {
  const list = Array.isArray(source.termsList) && source.termsList.length ? source.termsList : null;
  return list ? fixedTerms(list, source.termsPerRun || 2, when) : pickTerms(source.termsPerRun || 2, when);
}

async function sourceSmartRecruiters(source = {}) {
  const detailBudget = srDetailBudget(source);
  const terms = srTerms(source);
  const seen = new Set(); const all = []; const errors = [];
  // Presupuesto de detalles COMPARTIDO por la pasada (2026-12-19): antes se reiniciaba en cada
  // término y podía gastar 20 detalles con un `fetchCost` declarado de 12; el planificador no lo veía.
  let spent = 0;
  for (const term of terms) {
    try {
      const data = JSON.parse(await fetchText(
        `https://jobs.smartrecruiters.com/sr-jobs/search?keyword=${encodeURIComponent(term)}&limit=100`,
        20000, { retry: 1 }));
      const rows = Array.isArray(data.content) ? data.content : [];
      // El detalle se paga: primero los mercados que el motor YA reconoce (España y `LATAM_COUNTRIES`) y
      // después el resto, que aún puede entrar por la vía bilingüe. Sin una lista paralela de países.
      const inMarket = row => {
        const name = ISO_COUNTRIES[String(row?.location?.country ?? '').toUpperCase()];
        return name === 'España' || LATAM_COUNTRIES.has(name);
      };
      // 2026-12-07: los detalles se gastaban en filas arbitrarias del mercado y el run se quedaba con 16
      // ofertas viejas (0 cualificadas) mientras el listado tenía «Asesor(a) Comercial» de hace 2 días.
      // Dentro de cada grupo se ordena por fecha descendente: el detalle (que es lo que da cuerpo y por
      // tanto lo que permite aprobar el gate de idioma) va primero a lo más reciente.
      const byDate = (a, b) => (Date.parse(b?.releasedDate ?? 0) || 0) - (Date.parse(a?.releasedDate ?? 0) || 0);
      const ordered = [...rows.filter(inMarket).sort(byDate), ...rows.filter(r => !inMarket(r)).sort(byDate)];
      for (const row of ordered) {
        const external = String(row?.id ?? '');
        const detailUrl = row?.actions?.details;
        // Sin id, título o enlace de detalle no hay nada que enriquecer: se declara y se sigue.
        if (!external || !row?.name) continue;
        if (!detailUrl) { countFiltered(source.code, 'sin_detalle'); continue; }
        if (seen.has(external)) continue;
        seen.add(external);
        const loc = row.location ?? {};
        const payload = {
          title: row.name, company: row.company?.name ?? null,
          location: [[loc.city, loc.country].filter(Boolean).join(', ') || row.shortLocation || null,
            loc.remote ? 'remoto' : null, loc.hybrid ? 'híbrido' : null].filter(Boolean).join(' · ') || null,
          url: row.applyUrl ?? null,
          salary: null,
          posted_at: safeIso(row.releasedDate),
          raw: { ...row, search_term: term },
        };
        const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
        if (!payload.url) { countFiltered(source.code, 'sin_url'); continue; }
        if (spent >= detailBudget) { countFiltered(source.code, 'detalle_fuera_de_presupuesto'); continue; }
        spent += 1;
        try {
          // Sin reintento: si el detalle falla, la oferta se cuenta como `sin_detalle` y se omite.
          const detail = JSON.parse(await fetchText(detailUrl, 20000));
          const sections = detail?.jobAd?.sections ?? {};
          const description = ['companyDescription', 'jobDescription', 'qualifications', 'additionalInformation']
            .map(key => sections[key]?.text ?? '').filter(Boolean).join('\n');
          // Sin cuerpo no hay oferta publicable: se cuenta y no se ingiere.
          if (!description) { countFiltered(source.code, 'sin_detalle'); continue; }
          payload.raw.description = description;
        } catch { countFiltered(source.code, 'sin_detalle'); continue; }
        all.push({ external_id: external, payload });
      }
    } catch (error) { errors.push(`${term}: ${String(error.message || error).slice(0, 80)}`); }
  }
  if (errors.length && !all.length) throw new Error(`ningún término respondió (${errors[0]})`);
  return all.slice(0, MAX_ITEMS_PER_SOURCE);
}

async function sourceJobspresso(source) {
  // RSS de WordPress con `post_type=job_listing` (2026-11-08: 200, 20 ítems de empleo). Usa el
  // mismo parseo que `sourceRss` pero SÍ filtra por rol: el feed es heterogéneo.
  const xml = await fetchText(source.slug, 20000, { retry: 1 });
  const out = [];
  for (const m of [...xml.matchAll(/<item>([\s\S]*?)<\/item>/g)].slice(0, 100)) {
    const item = m[1];
    const field = tag => (item.match(RSS_FIELD[tag]) || [])[1]?.replace(/<!\[CDATA\[|\]\]>/g, '').trim() || '';
    const title = field('title'); const link = field('link');
    if (!title || !link) continue;
    const payload = {
      title, company: null, location: null, url: link, salary: null,
      posted_at: safeIso(field('pubDate')),
      raw: { title, link, description: field('description').slice(0, 2000) },
    };
    const discard = discardReason(payload);
        if (discard) { countFiltered(source.code, discard); continue; }
    out.push({ external_id: link, payload });
  }
  return out.slice(0, MAX_ITEMS_PER_SOURCE);
}

// Superficie de pruebas (Node importa este módulo y comprueba vocabulario, rotación y extractores
// sin red ni D1). Los Workers ignoran exportaciones extra; `sites/engine/deploy-manifest.json`
// solo declara el módulo y el entrypoint.
export const __test = { payFromDescription, payEvidence, setHimalayasKey: key => { himalayasApiKey = key || null; }, HIMALAYAS_QUARANTINE_MS, handleHimalayasProbe, isBackgroundRun, pickFullPass, parseRetryAfter, noteOf, resetSourceNotes, wantsFreshFunnel, workableCool, workableCooldownLeft, resetWorkableCooldown, CLOSER_TERMS, SDR_TERMS, COLD_TERMS, SEARCH_BANKS, TERM_QUOTA, termPlan, declaredTerms, pickTerms, fetchCost, declaredCost, JOBGETHER_TERMS_ES, JOBGETHER_PAGE_SIZE, jobgetherDescription, contentHashPayload, GETONBRD_PAGE_SIZE, planRun, subrequestLimits, PLATFORM_SUBREQUEST_LIMIT, MAX_SUBREQUEST_CEILING, D1_RESERVED_SUBREQUESTS, sourceFreehire, sourceHimalayas, sourceFreelancer, sourceJobToday, sourceJobTodayCities, sourceGreenhouse, sourceAshby, sourceRecruitee, sourceTeamtailorRss, sourceRss, sourceJobgether, sourceRemotive, sourceJobicy, sourceWorkingNomads, sourceJobspresso, sourceOpenradar, sourceFreelancer, safeIso, freelancerDetailBudget, FREELANCER_DETAIL_BUDGET, FREELANCER_TERMS_ES, sourceRemotojob, REMOTOJOB_TERMS_ES,
  sourceWorkable, workableTerms, workableBoardFromHtml, WORKABLE_TERMS_ES, WORKABLE_TERMS_LATAM, sourceGetOnBoard, sourceRemoteOk, sourceArbeitnow, sourceSmartRecruiters, srTerms, SR_TERMS, SOURCES, isProfileCandidate, familyOf, PROFILE_FAMILIES, filteredOf, filteredByReasonOf, resetExtractFiltered, discardReason, exclusionReason, leadershipTitle, marketRejects, studentSurface, surfaceLimits, serveSurfaceRanked, compareStudentRank, classifyRole, hasWord, spanishBodyGate, spanishTitleGate, countTitleEsBodyEn, languageCardLabel, languageRequirementsOf, roleMatch, countRoleMatches, runLeaseState, markStaleSources, sweepStaleRuns, funnelSourceRow, runLeaseMs, runCollection, hasPendingSources, countQualified, countLanguageOk, sourcesThreshold, freeSourcesTally, freeWindowTally, FREE_WINDOW_DAYS, runCoverage, isFreeSource, FREE_SOURCES, PAID_SOURCES, sourcesForScope, FUENTES_OBJETIVO_PCT, FUENTES_COBERTURA_MIN_PCT, descriptionOf, writeAllowance, rowsWritten, isoCountryName, hintInText, get MARKET_HINTS() { return MARKET_HINTS; }, activationBudget, checkTarget, explicitSpain, foreignCountry, marketHinted, locationLabel, countryOfLocation, modalityOf, salesMotionOf, jobTodayUrl };

const EXTRACTORS = {
  jobtoday: sourceJobToday, 'jobtoday-cities': sourceJobTodayCities, greenhouse: sourceGreenhouse, ashby: sourceAshby,
  recruitee: sourceRecruitee, teamtailor: sourceTeamtailorRss, himalayas: sourceHimalayas, rss: sourceRss, remotojob: sourceRemotojob,
  getonbrd: sourceGetOnBoard, freehire: sourceFreehire, freelancer: sourceFreelancer,
  jobgether: sourceJobgether, remotive: sourceRemotive, jobicy: sourceJobicy,
  workingnomads: sourceWorkingNomads, jobspresso: sourceJobspresso, openradar: sourceOpenradar,
  remoteok: sourceRemoteOk, arbeitnow: sourceArbeitnow, workable: sourceWorkable, smartrecruiters: sourceSmartRecruiters,
};

// ------ forma de escritura del catálogo (esto es cuota, no estilo) ------
//
// D1 factura cada ENTRADA DE ÍNDICE como una fila escrita, no solo la fila de la tabla («two rows
// written: one to the table, one to the index»). Medido en D1 real de workerd (2026-10-28): un
// candidato nuevo costaba 18 filas escritas —6 tablas × (1 fila + 2 índices)— de las que solo 6 eran
// datos. Con el plan gratuito (100.000 filas al mes) eso daba ~5.500 candidatos nuevos al mes: más de
// un tercio de la cuota se iba en índices.
//
// La pieza que se quita SIN coste de lectura es el índice implícito de la clave primaria de texto:
//   · `WITHOUT ROWID`: la clave ES la tabla y no crea índice aparte (medido: 1 fila escrita por fila,
//     frente a 2 con rowid). Con la forma final, un candidato nuevo cuesta 11 filas (medido).
//   · sin `idx_catalog_expiry`: se filtra por organización, que ya es la clave. Un alta de catálogo
//     pasaba de 3 filas escritas a 1, y el refresco de vigencia de 2 a 1 (medido).
//   · desde 2026-12-22 hay DOS índices de lectura del embudo (`catalog_recent` y
//     `catalog_source_expiry`): un alta de catálogo cuesta 3 filas (tabla + 2 índices) y el refresco
//     de vigencia 3 (antes 1). Se paga con el plan de pago (topes por entorno) a cambio de que
//     `/api/funnel` deje de leer 35k filas y 2,9 MB de payload por petición.
//
// Lo que NO se quita son los cinco UNIQUE de abajo: no son redundantes, son el camino de LECTURA de
// la ingesta y del panel. La consulta que construye `known` filtra por (org_id, source) y une por
// (org_id, source, external_id); los joins de la alumna van por opportunities(org_id, job_id) y las
// versiones por (org_id, opportunity_id). Sin esos índices cada pasada y cada página harían escaneos
// completos; con ellos los planes son SEARCH (comprobado con EXPLAIN QUERY PLAN en workerd). Quitarlos
// ahorraba 1 fila por escritura y costaba lecturas que hoy son el 22% de su cuota.
//
// Coste medido por candidato nuevo: 18 (forma actual) → 11 (base nueva) → 16 mientras la base
// existente conserve el rowid en las cinco tablas con UNIQUE (ver `migrateWriteShape`).
// Las tablas de bajo volumen (collection_runs, slug_audit, verification_events, write_ledger) se
// quedan como están: no cuestan por candidato y moverlas solo añadiría migración que pagar.
const CATALOG_SHAPE = [
  {
    table: 'raw_items',
    names: ['id', 'org_id', 'source', 'provider', 'external_id', 'content_hash', 'payload', 'captured_at'],
    columns: `id TEXT PRIMARY KEY, org_id TEXT NOT NULL, source TEXT NOT NULL, provider TEXT NOT NULL,
      external_id TEXT NOT NULL, content_hash TEXT NOT NULL, payload TEXT NOT NULL, captured_at TEXT NOT NULL,
      UNIQUE(org_id, source, external_id, content_hash)`,
    // Reconstruirla cuesta 2 filas por fila existente (copia + índice del UNIQUE, medido): se deja
    // para cuando haya hueco de sobra o plan de pago, no para la ventana de noviembre.
    migrate: false,
  },
  {
    table: 'job_postings',
    names: ['id', 'org_id', 'raw_id', 'source', 'external_id', 'payload'],
    columns: `id TEXT PRIMARY KEY, org_id TEXT NOT NULL, raw_id TEXT NOT NULL, source TEXT NOT NULL,
      external_id TEXT NOT NULL, payload TEXT NOT NULL, UNIQUE(org_id, source, external_id)`,
    migrate: false,
  },
  {
    table: 'jobs',
    names: ['id', 'org_id', 'posting_id', 'starred'],
    columns: `id TEXT PRIMARY KEY, org_id TEXT NOT NULL, posting_id TEXT NOT NULL, starred INTEGER NOT NULL DEFAULT 0,
      UNIQUE(org_id, posting_id)`,
    migrate: false,
  },
  {
    table: 'catalog_entries',
    // `source` (2026-12-22): desnormalizada desde job_postings para que el recuento por fuente del
    // embudo sea UNA lectura de índice y no dos joins por fila (35k filas leídas → 11,7k).
    names: ['org_id', 'job_id', 'first_seen_at', 'expires_at', 'source'],
    columns: `org_id TEXT NOT NULL, job_id TEXT NOT NULL, first_seen_at TEXT NOT NULL, expires_at TEXT NOT NULL, source TEXT,
      PRIMARY KEY(org_id, job_id)`,
    // La única que se migra ahora: no tiene UNIQUE aparte, así que la reconstrucción cuesta 1 fila por
    // fila existente; con los dos índices del embudo (2026-12-22), alta y refresco cuestan 3 filas.
    migrate: true,
  },
  {
    table: 'opportunities',
    names: ['id', 'org_id', 'job_id', 'current_version_id', 'editorial_status', 'opportunity_status', 'connection_type', 'created_at', 'updated_at', 'last_verified_at', 'verified_until', 'status_reason'],
    columns: `id TEXT PRIMARY KEY, org_id TEXT NOT NULL, job_id TEXT NOT NULL, current_version_id TEXT,
      editorial_status TEXT NOT NULL DEFAULT 'draft', opportunity_status TEXT NOT NULL DEFAULT 'verifying',
      connection_type TEXT NOT NULL DEFAULT 'external_application',
      created_at TEXT NOT NULL, updated_at TEXT NOT NULL,
      last_verified_at TEXT, verified_until TEXT, status_reason TEXT,
      UNIQUE(org_id, job_id)`,
    migrate: false,
  },
  {
    table: 'opportunity_versions',
    names: ['id', 'org_id', 'opportunity_id', 'version', 'locale', 'payload', 'created_by', 'created_at', 'reviewed_by', 'reviewed_at', 'invoked_by'],
    columns: `id TEXT PRIMARY KEY, org_id TEXT NOT NULL, opportunity_id TEXT NOT NULL, version INTEGER NOT NULL,
      locale TEXT NOT NULL DEFAULT 'es', payload TEXT NOT NULL, created_by TEXT NOT NULL, created_at TEXT NOT NULL,
      reviewed_by TEXT, reviewed_at TEXT, invoked_by TEXT, UNIQUE(org_id, opportunity_id, version)`,
    migrate: false,
  },
];

// Índices de lectura del embudo (2026-12-22). Se crean tras el ALTER de `source` y también se
// recrean si `migrateWriteShape` reconstruye `catalog_entries` (DROP TABLE se los lleva con ella).
const CATALOG_READ_INDEXES = [
  'CREATE INDEX IF NOT EXISTS catalog_recent ON catalog_entries(org_id, first_seen_at DESC, job_id, expires_at)',
  'CREATE INDEX IF NOT EXISTS catalog_source_expiry ON catalog_entries(org_id, expires_at, source)',
];
async function ensureCatalogReadIndexes(db) {
  for (const sql of CATALOG_READ_INDEXES) await db.prepare(sql).run();
}

// Qué tablas siguen con la forma cara. Se lee el esquema REAL en vez de suponerlo por versión: una
// base nueva ya nace barata y una migrada deja de estar pendiente. `pending` = reconstruibles ya;
// `legacy` = siguen con rowid pero NO se reconstruyen en esta ventana (cuestan 2 filas por fila).
// Si el esquema no se puede leer devuelve `null` y NO se toca nada: un fallo de lectura no justifica
// escribir (misma regla que el registro de cuota).
async function writeShapeState(db, stats = null) {
  const names = CATALOG_SHAPE.map(shape => shape.table);
  try {
    const rows = await d1Read(() => db.prepare(`SELECT name, sql FROM sqlite_master WHERE type='table' AND name IN (${names.map(() => '?').join(',')})`)
      .bind(...names).all(), stats);
    const seen = new Map((rows?.results ?? []).map(row => [row.name, String(row.sql ?? '')]));
    // Una tabla que no está en el mapa no existe todavía: la crea `ensureSchema` con la forma nueva.
    const stale = CATALOG_SHAPE.filter(shape => {
      const sql = seen.get(shape.table);
      return sql !== undefined && !/WITHOUT ROWID/i.test(sql);
    });
    return {
      pending: stale.filter(shape => shape.migrate).map(shape => shape.table),
      legacy: stale.filter(shape => !shape.migrate).map(shape => shape.table),
    };
  } catch (error) {
    console.error(JSON.stringify({ event: 'write_shape_unreadable', error: String(error?.message || error) }));
    return null;
  }
}

// Reconstrucción de UNA tabla en un solo `batch`: atómica (o queda entera o no cambia nada), así que
// no puede dejar una tabla a medias. Coste medido en D1 real de workerd: 1 fila escrita por fila
// copiada cuando la tabla no tiene UNIQUE aparte (catalog_entries) y 2 cuando lo conserva.
async function rebuildWriteShape(db, shape) {
  const next = `${shape.table}__new`;
  const columns = shape.names.join(', ');
  const results = await db.batch([
    db.prepare(`DROP TABLE IF EXISTS ${next}`),
    db.prepare(`CREATE TABLE ${next} (${shape.columns}) WITHOUT ROWID`),
    db.prepare(`INSERT INTO ${next} (${columns}) SELECT ${columns} FROM ${shape.table}`),
    db.prepare(`DROP TABLE ${shape.table}`),
    db.prepare(`ALTER TABLE ${next} RENAME TO ${shape.table}`),
  ]);
  return (Array.isArray(results) ? results : [results]).reduce((total, result) => total + rowsWritten(result), 0);
}

// La migración, con la cuota delante: solo tablas `migrate`, con un tope de escrituras por pasada
// (el tope DIARIO de la plataforma es 10.000 y pausa el sitio entero, así que jamás se cruza) y solo
// si queda hueco de sobra tras reservar la recogida. Lo que no quepa se declara pendiente y sigue en
// la siguiente pasada; un fallo se declara y se continúa.
const MIGRATION_TABLES_PER_PASS = 2;
const MIGRATION_MAX_WRITES = 6000; // techo por pasada: con el margen, la recogida del día conserva cuota
const MIGRATION_MARGIN = 1500; // escrituras que se reservan para la propia pasada de recogida
const MIGRATION_ROWS_PER_WRITE = 1; // catalog_entries no tiene UNIQUE aparte: copiar = 1 fila por fila
async function migrateWriteShape(db, allowance, limits = writeLimits()) {
  const state = await writeShapeState(db);
  if (state === null) return { pending: null, legacy: null, rebuilt: [], writes: 0, reason: 'esquema no legible' };
  // Quitar el índice de caducidad NO exige reconstruir la tabla y es el ahorro que se paga en cada
  // pasada (refresco de vigencia 2 → 1): se aplica ya, aunque el catálogo conserve el rowid. Es
  // idempotente —cuando ya no está, `IF EXISTS` no escribe nada— y un fallo se declara, no se calla.
  await db.prepare('DROP INDEX IF EXISTS idx_catalog_expiry').run()
    .catch(error => console.error(JSON.stringify({ event: 'write_shape_index_drop_failed', error: String(error?.message || error) })));
  if (!state.pending.length) return { pending: [], legacy: state.legacy, rebuilt: [], writes: 0, reason: null };
  const monthLeft = Math.floor(limits.month * limits.ratio) - (Number(allowance?.month_writes) || 0);
  // Sin freno diario (`day: 0`) el techo de la pasada es solo el mensual y el tope del lote.
  const dayLeft = limits.day > 0
    ? Math.floor(limits.day * limits.ratio) - (Number(allowance?.day_writes) || 0)
    : Number.POSITIVE_INFINITY;
  const headroom = Math.min(monthLeft, dayLeft, MIGRATION_MAX_WRITES);
  const rebuilt = [];
  let writes = 0;
  for (const name of state.pending.slice(0, MIGRATION_TABLES_PER_PASS)) {
    const shape = CATALOG_SHAPE.find(item => item.table === name);
    const counted = await db.prepare(`SELECT count(*) AS n FROM ${name}`).all().catch(() => null);
    const estimate = (Number(counted?.results?.[0]?.n) || 0) * MIGRATION_ROWS_PER_WRITE;
    if (headroom - writes < estimate + MIGRATION_MARGIN) {
      console.error(JSON.stringify({ event: 'write_shape_deferred', table: name, estimate, headroom: headroom - writes }));
      break;
    }
    try {
      writes += await rebuildWriteShape(db, shape);
      rebuilt.push(name);
    } catch (error) {
      console.error(JSON.stringify({ event: 'write_shape_rebuild_failed', table: name, error: String(error?.message || error) }));
      break;
    }
  }
  if (rebuilt.includes('catalog_entries')) {
    await ensureCatalogReadIndexes(db).catch(error => console.error(JSON.stringify({
      event: 'write_shape_index_failed', error: String(error?.message || error).slice(0, 200),
    })));
  }
  const after = await writeShapeState(db);
  return { pending: after?.pending ?? null, legacy: after?.legacy ?? null, rebuilt, writes, reason: null };
}


// ------ esquema D1 (additiva, versionada; equivalente del núcleo local) ------
// Una vez por conexión y aislado: el esquema solo crece al desplegar, y repetirlo en CADA petición costaba ~6 idas y
// vueltas a D1 seriadas (13 DDL + 5 ALTER que fallan) incluso en la lectura de la alumna. Si falla, se reintenta.
const schemaReady = new WeakMap();
function ensureSchema(db) {
  let ready = schemaReady.get(db);
  if (!ready) {
    ready = ensureSchemaOnce(db).catch(error => { schemaReady.delete(db); throw error; });
    schemaReady.set(db, ready);
  }
  return ready;
}
async function ensureSchemaOnce(db) {
  await db.batch([
    db.prepare('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY)'),
    db.prepare('INSERT OR IGNORE INTO schema_version VALUES (1)'),
    // Las seis tablas del camino de un candidato, con la forma barata (ver CATALOG_SHAPE): la misma
    // información y un tercio de las filas escritas.
    ...CATALOG_SHAPE.map(shape => db.prepare(`CREATE TABLE IF NOT EXISTS ${shape.table} (${shape.columns}) WITHOUT ROWID`)),
    db.prepare(`CREATE TABLE IF NOT EXISTS collection_runs (
      id TEXT PRIMARY KEY, org_id TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL,
      sources TEXT NOT NULL, created_at TEXT NOT NULL, completed_at TEXT)`),
    // Evidencia de verificación de vigencia (port fase 3, espejo migrate v12 local):
    // append-only, una fila por comprobación con su TTL y razón; apunta al raw.
    db.prepare(`CREATE TABLE IF NOT EXISTS verification_events (
      id TEXT PRIMARY KEY, org_id TEXT NOT NULL, job_id TEXT NOT NULL,
      posting_id TEXT, checked_at TEXT NOT NULL, result TEXT NOT NULL,
      method TEXT NOT NULL, evidence_raw_id TEXT, valid_until TEXT,
      reason_code TEXT, verifier_version TEXT NOT NULL DEFAULT '1', invoked_by TEXT)`),
    db.prepare('CREATE INDEX IF NOT EXISTS verification_job ON verification_events(org_id, job_id, checked_at)'),
    // A propósito SIN índice de caducidad: la forma barata lo quita (ver CATALOG_SHAPE).
    db.prepare('CREATE INDEX IF NOT EXISTS idx_runs_created ON collection_runs(org_id, created_at)'),
    // Evidencia del audit periódico de slugs JobToday (append-only, como raw_items):
    // una fila por (slug, día) con el destino real; nunca reescribe el slug de la fuente.
    db.prepare(`CREATE TABLE IF NOT EXISTS slug_audit (
      id TEXT PRIMARY KEY, org_id TEXT NOT NULL, source TEXT NOT NULL, slug TEXT NOT NULL,
      checked_at TEXT NOT NULL, day TEXT NOT NULL, status TEXT NOT NULL,
      http_status INTEGER, requested_url TEXT NOT NULL, canonical_url TEXT, renamed_from TEXT,
      UNIQUE(org_id, source, day))`),
    db.prepare('CREATE INDEX IF NOT EXISTS idx_slug_audit_day ON slug_audit(org_id, day)'),
    // Registro propio de filas escritas en D1 (cuota de la plataforma: 100.000/mes y 10.000/día).
    // Una fila por día y organización; lo escribe solo el servidor. Ver el guardián más abajo.
    db.prepare(`CREATE TABLE IF NOT EXISTS write_ledger (
      org_id TEXT NOT NULL, day TEXT NOT NULL, writes INTEGER NOT NULL DEFAULT 0, updated_at TEXT NOT NULL,
      PRIMARY KEY(org_id, day))`),
    // Línea base del contador REAL de la plataforma (Sites no se lo cuenta al Worker: solo al panel).
    // Una fila por organización; `month_writes`/`day_writes` son la parte ANTERIOR al libro —
    // plataforma menos libro en el momento de sembrar —, no el total: el total es libro + esto, así
    // que re-sembrar RECALCULA en vez de sumar dos veces. Ver `handleWriteLedgerSeed`.
    db.prepare(`CREATE TABLE IF NOT EXISTS write_baseline (
      org_id TEXT PRIMARY KEY, day TEXT NOT NULL, month TEXT NOT NULL,
      month_writes INTEGER NOT NULL DEFAULT 0, day_writes INTEGER NOT NULL DEFAULT 0,
      source TEXT, created_at TEXT NOT NULL)`),
  ]);
  // Columnas de vigencia derivadas de verify (port fase 3): ALTER tolerante — en una
  // base ya existente la columna está y D1 lo reclama, que es el estado correcto.
  for (const col of ['last_verified_at', 'verified_until', 'status_reason']) {
    try { await db.prepare(`ALTER TABLE opportunities ADD COLUMN ${col} TEXT`).run(); } catch { /* ya existe */ }
  }
  // Procedencia del revisor (espejo de opportunity_versions del núcleo local, sesión 38):
  // el contrato aceptaba `reviewed_by` y lo descartaba, así que la identidad del
  // operador que aprobó/públicó no quedaba registrada en el cloud. ALTER tolerante.
  for (const col of ['reviewed_by', 'reviewed_at']) {
    try { await db.prepare(`ALTER TABLE opportunity_versions ADD COLUMN ${col} TEXT`).run(); } catch { /* ya existe */ }
  }
  // Procedencia del INVOCADOR: quién lanzó la escritura —`cron` o `operator`—. Sin esta columna, una
  // verificación de las 06:43 o una activación en lote solo se distinguen por la hora, y adivinar no
  // es evidencia. Nula en las filas anteriores a esta migración; se rellena al escribir, no se reescribe.
  // ALTER tolerante (migración de una base ya existente); una base nueva ya la trae en el CREATE.
  try { await db.prepare('ALTER TABLE opportunity_versions ADD COLUMN invoked_by TEXT').run(); } catch { /* ya existe */ }
  try { await db.prepare('ALTER TABLE verification_events ADD COLUMN invoked_by TEXT').run(); } catch { /* ya existe */ }
  // Lease y latido del run (2026-12-05): sin `heartbeat_at`, una pasada colgada no se distingue de una
  // que trabaja, y sin `phase` no se puede decir dónde se quedó. ALTER tolerante, como los anteriores.
  try { await db.prepare('ALTER TABLE collection_runs ADD COLUMN heartbeat_at TEXT').run(); } catch { /* ya existe */ }
  try { await db.prepare('ALTER TABLE collection_runs ADD COLUMN phase TEXT').run(); } catch { /* ya existe */ }
  // La fuente en la entrada del catálogo (2026-12-22): una base nueva la trae del CREATE; una
  // existente la recibe aquí y se rellena UNA vez desde jobs→job_postings (marcador schema_version=2).
  try { await db.prepare('ALTER TABLE catalog_entries ADD COLUMN source TEXT').run(); } catch { /* ya existe */ }
  // Índices de lectura del embudo (después del ALTER: en una base existente `source` aún no existía
  // cuando se creó la tabla). El pool de 800 ya no ordena todo el catálogo en un B-tree temporal y
  // el recuento por fuente no necesita jobs ni job_postings. Coste: +2 índices por alta/refresco del
  // catálogo. `ensureSchema` limpia la caché si esto o el relleno fallan, para reintentar después.
  await ensureCatalogReadIndexes(db);
  const marked = await db.prepare('SELECT 1 AS done FROM schema_version WHERE version=2').first();
  if (!marked) {
    const pending = await db.prepare('SELECT 1 AS pending FROM catalog_entries WHERE org_id=? AND source IS NULL LIMIT 1').bind(ORG).first();
    if (pending) {
      const result = await db.prepare(`UPDATE catalog_entries SET source = (
        SELECT p.source FROM jobs j JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
        WHERE j.org_id=catalog_entries.org_id AND j.id=catalog_entries.job_id)
        WHERE org_id=? AND source IS NULL`).bind(ORG).run();
      console.log(JSON.stringify({ event: 'catalog_source_backfill', at: now(), rows: rowsWritten(result) }));
    }
    await db.prepare('INSERT OR IGNORE INTO schema_version VALUES (2)').run();
  }
}

// ------ audit periódico de slugs JobToday ------
// Equivalente en la nube de audit_jobtoday_slugs de scripts/audit_sources.py:
// comprueba el destino real de cada ruta (200 aquí, 301/302/303/307/308 renombrado,
// 410 gone) ANTES de que falle la recogida; registra evidencia en D1 sin tocar slugs.
const REDIRECT_HINT = new Set([301, 302, 303, 307, 308]);

function jobTodaySources() {
  return SOURCES.filter(s => s.kind === 'jobtoday');
}

async function auditSlug(source) {
  const url = `https://jobtoday.com/es/trabajos-${source.slug}`;
  const record = { checked_at: now(), url, status: 'ok', canonical_url: url, http_status: null };
  try {
    const response = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': '*/*' },
      redirect: 'manual', signal: AbortSignal.timeout(15000) });
    record.http_status = response.status;
    if (REDIRECT_HINT.has(response.status)) {
      const location = response.headers.get('location')?.trim() || '';
      record.status = 'renamed';
      record.renamed_from = url;
      if (location) record.canonical_url = new URL(location, url).toString();
    } else if (response.status === 410) {
      record.status = 'gone';
    } else if (response.status !== 200) {
      record.status = 'unavailable';
    }
  } catch (error) {
    record.status = 'unreachable';
    record.warning = String(error.message || error).slice(0, 200);
  }
  return record;
}

async function runSlugAudit(env) {
  const db = env.DB;
  const day = dayKey();
  const results = await Promise.all(jobTodaySources().map(async source => {
    const record = await auditSlug(source);
    record.slug = source.slug; record.source = source.code; record.day = day;
    return record;
  }));
  const statements = results.map(record => db.prepare(`INSERT INTO slug_audit
    (id,org_id,source,slug,checked_at,day,status,http_status,requested_url,canonical_url,renamed_from)
    VALUES (?,?,?,?,?,?,?,?,?,?,?)
    ON CONFLICT(org_id, source, day) DO NOTHING`)
    .bind('slug-' + stableId('a', `${ORG}|${record.source}|${record.day}`), ORG, record.source,
      record.slug, record.checked_at, record.day, record.status, record.http_status,
      record.url, record.canonical_url, record.renamed_from ?? null));
  await db.batch(statements);
  return { day, slugs: results.map(({ source, slug, status, http_status, canonical_url, renamed_from }) =>
    ({ source, slug, status, http_status: http_status ?? null, canonical_url, renamed_from: renamed_from ?? null })) };
}

// El audit diario vive aquí y lo consume el principio de runCollection: corre UNA
// vez por día (sus filas en slug_audit hacen de cache con ON CONFLICT DO NOTHING)
// y siempre ANTES del ingest, con el presupuesto de ~50 subrequests de producción
// fresco (la versión de cola agotaba el presupuesto: 8/8 unreachable instantáneo,
// evidencia 2026-10-15 con el mismo checked_at al ms y sin http_status).
async function ensureDaySlugAudit(env) {
  const db = env.DB;
  const day = dayKey();
  const existing = await db.prepare('SELECT status,http_status FROM slug_audit WHERE org_id=? AND day=?')
    .bind(ORG, day).all();
  if (existing.results.length >= jobTodaySources().length) return { day, cached: true, slugs: existing.results };
  return runSlugAudit(env);
}

async function handleAudit(request, env) {
  const db = env.DB;
  const stats = { reintentos: 0 };
  await d1Read(() => ensureSchema(db), stats);
  const day = dayKey();
  // ?force=1: rerun en vivo del audit (8 fetches HTTP en su propia petición, con
  // el presupuesto de subrequests entero). Útil cuando el audit diario se escribió
  // desde un run con el presupuesto ya tapado; la fila del día mane igual (DO NOTHING).
  // Audit run-1 finding 3: force quema subrequests/escrituras de SU cuota → solo
  // con credencial admin. La lectura cacheada del día sigue pública (solo lectura).
  const force = new URL(request.url).searchParams.get('force') === '1';
  if (force) {
    const adminCheck = requireAdmin(request, env);
    if (adminCheck) return adminCheck;
  }
  if (!force) {
    const existing = await d1Read(() => db.prepare(
      'SELECT source,slug,status,http_status,canonical_url,renamed_from,checked_at FROM slug_audit WHERE org_id=? AND day=? ORDER BY source')
      .bind(ORG, day).all(), stats);
    if (existing.results.length >= jobTodaySources().length) {
      return Response.json({ day, cached: true, slugs: existing.results, d1_reintentos: stats.reintentos }, { headers: corsHeaders(request) });
    }
  }
  const result = await runSlugAudit(env);
  return Response.json({ ...result, cached: false, forced: force, d1_reintentos: stats.reintentos }, { headers: corsHeaders(request) });
}

// ------ admin (lector del panel cloud, sesión 27) ------
// El panel admin de la app vive por turnos en el Mac (FastAPI/SQLite). Este port a
// internet va por fases; fase 1 = lectura del catálogo cloud. GATE: la cabecera
// X-Admin-Token debe coincidir con el secreto ADMIN_TOKEN; si no existe, 401
// (seguro por defecto: sin token desplegado, la superficie admin está cerrada).
// Comparación en tiempo constante: un `!==` sobre el token filtra su longitud y
// prefijo por temporización. WORKERS no expone timingSafeEqual, así que se recorre
// la cadena completa sin cortocircuito.
function tokenMatches(received, expected) {
  const a = String(received ?? '');
  const b = String(expected ?? '');
  let diff = a.length ^ b.length;
  for (let i = 0; i < Math.max(a.length, b.length); i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
function requireAdmin(request, env) {
  if (!env.ADMIN_TOKEN) return Response.json({ detail: 'Admin no configurado en el engine' }, { status: 403 });
  if (!tokenMatches(request.headers.get('X-Admin-Token'), env.ADMIN_TOKEN)) return Response.json({ detail: 'No autorizado' }, { status: 401 });
  return null;
}

// ------ admin (port fase 2: revisión editorial, sesión 28) ------
// MISMO CONTRATO que POST /opportunities/{id}/review del núcleo local (domain.py):
// la revisión crea una versión NUEVA e inmutable y mueve el puntero; el raw y las
// versiones previas no cambian. El payload es reemplazo completo con extra=forbid
// (un campo desconocido del formulario se NOMBRA en el 422; no se descarta en silencio).
// Reglas de publicación espejadas: sin modalidad determinada no se publica;
// no se publica cerrada; el siguiente paso solo con vigencia activa verificada;
// con vigencia activa el CTA se habilita solo (aquí la vigencia es catalog_entries).
const EDITORIAL_STATUSES = ['draft', 'needs_review', 'approved', 'published', 'withdrawn'];
const APPLICATION_TYPES = ['company_ats', 'external_platform', 'marketplace', 'wdc_referral', 'email', 'contact_form', 'community_contact', 'unknown'];
const LIST_FIELDS = ['what_they_are_looking_for', 'what_you_would_do', 'language_requirements', 'why_it_may_be_interesting'];
const STR_FIELDS = ['headline', 'role', 'short_summary', 'compensation_summary', 'location_summary', 'experience_summary'];
const NEXT_STEP_FIELDS = ['action', 'label', 'destination_label', 'destination_domain', 'requires_account', 'enabled', 'disabled_reason'];

function versionPayloadError(payload) {
  if (typeof payload !== 'object' || payload === null || Array.isArray(payload)) return 'version_payload debe ser un objeto';
  const unknown = Object.keys(payload).filter(k => !STR_FIELDS.includes(k) && !LIST_FIELDS.includes(k)
    && !['application_type', 'application_url', 'next_step'].includes(k));
  if (unknown.length) return 'Campos no permitidos en version_payload: ' + unknown.sort().join(', ');
  for (const f of ['headline', 'role']) {
    if (typeof payload[f] !== 'string' || !payload[f].trim()) return `${f}: Field required (cadena no vacía)`;
  }
  for (const f of STR_FIELDS) {
    if (payload[f] !== undefined && typeof payload[f] !== 'string') return `${f}: debe ser cadena`;
  }
  for (const f of LIST_FIELDS) {
    if (payload[f] !== undefined && (!Array.isArray(payload[f]) || payload[f].some(x => typeof x !== 'string')))
      return `${f}: debe ser lista de cadenas`;
  }
  if (payload.application_type !== undefined && !APPLICATION_TYPES.includes(payload.application_type))
    return 'application_type: valor fuera del vocabulario canónico';
  if (payload.application_url !== undefined && payload.application_url !== null
      && !/^https:\/\//.test(payload.application_url))
    return 'application_url: debe ser https pública (no se permiten direcciones locales)';
  if (payload.next_step !== undefined) {
    const ns = payload.next_step;
    if (typeof ns !== 'object' || ns === null || Array.isArray(ns)) return 'next_step: debe ser objeto';
    const extra = Object.keys(ns).filter(k => !NEXT_STEP_FIELDS.includes(k));
    if (extra.length) return 'Campos no permitidos en next_step: ' + extra.sort().join(', ');
    if ('enabled' in ns && typeof ns.enabled !== 'boolean') return 'next_step.enabled: debe ser booleano';
    if ('action' in ns && typeof ns.action !== 'string') return 'next_step.action: debe ser cadena';
    if ('label' in ns && typeof ns.label !== 'string') return 'next_step.label: debe ser cadena';
  }
  return null;
}

async function handleAdminDetail(request, env, opportunityId) {
  // Detalle para la UI del panel web (port fase 4): snapshot del anuncio original
  // (raw, inmutado), payload real de la versión actual (sea raw-shape del collector
  // o presentación de una revisión) y vigencia. La UI mapea ambas formas de payload;
  // nunca inventa campos que el payload no trae.
  const db = env.DB;
  await ensureSchema(db);
  const row = await db.prepare(
    `SELECT o.id AS opportunity_id, o.current_version_id, o.editorial_status, o.opportunity_status, o.connection_type, o.created_at, o.updated_at,
            o.last_verified_at, o.verified_until, o.status_reason,
            j.id AS job_id, p.source, p.payload AS posting_payload, p.external_id
       FROM opportunities o
       JOIN jobs j ON j.org_id=o.org_id AND j.id=o.job_id
       JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
      WHERE o.org_id=? AND o.id=?`).bind(ORG, opportunityId).first();
  if (!row) return Response.json({ detail: 'Oportunidad no encontrada' }, { status: 404 });
  // OJO: el alias del id es opportunity_id (row.id no existe en este SELECT):
  // bindear una columna inexistente llegó a D1 como undefined (500 en workerd).
  const version = row.current_version_id
    ? await db.prepare('SELECT version, locale, payload FROM opportunity_versions WHERE org_id=? AND opportunity_id=? AND id=?').bind(ORG, row.opportunity_id, row.current_version_id).first()
    : await db.prepare('SELECT version, locale, payload FROM opportunity_versions WHERE org_id=? AND opportunity_id=? ORDER BY version DESC LIMIT 1').bind(ORG, row.opportunity_id).first();
  const vig = await db.prepare('SELECT expires_at FROM catalog_entries WHERE org_id=? AND job_id=?').bind(ORG, row.job_id).first();
  const expiresMs = vig?.expires_at ? Date.parse(vig.expires_at) : NaN;
  const posting = JSON.parse(row.posting_payload);
  return Response.json({
    id: row.opportunity_id, job_id: row.job_id, source: row.source, external_id: row.external_id,
    editorial_status: row.editorial_status, opportunity_status: row.opportunity_status,
    connection_type: row.connection_type, created_at: row.created_at, updated_at: row.updated_at,
    version: version?.version ?? null, version_locale: version?.locale ?? null,
    version_payload: version ? JSON.parse(version.payload) : null,
    job_snapshot: { title: posting.title ?? null, company: posting.company ?? null, location: posting.location ?? null,
      salary: posting.salary ?? null, posted_at: posting.posted_at ?? null, source_url: posting.url ?? null, source: row.source },
    vigencia: { expires_at: vig?.expires_at ?? null, activa: Number.isFinite(expiresMs) && Date.now() < expiresMs },
    verificacion: { last_verified_at: row.last_verified_at ?? null, verified_until: row.verified_until ?? null, status_reason: row.status_reason ?? null },
  }, { headers: corsHeaders(request) });
}

// ------ admin (port fase 3: verificación de vigencia, sesión 32) ------
// MISMO CONTRATO que POST /opportunities/{id}/verify del núcleo local (domain.py):
// un GET acotado (1 petición, timeout 10 s, sin reintentos, redirect manual = una
// redirección NO verifica) clasificado por CONTENIDO: HTTP 200 solo nunca basta,
// el cuerpo debe mencionar el título (≥5 chars plegado) o la empresa del anuncio.
// Escribe evidencia raw inmutable (source 'verification') + verification_events con
// TTL por tipo de fuente y actualiza la vigencia derivada de opportunities.
// El CTA de la versión vigente se deriva de la vigencia: enabled solo con active.
const TTL_HOURS_BY_KIND = { ats: 72, serpapi: 24, aggregator: 48 };
const DEFAULT_TTL_HOURS = 24;
const AGGREGATOR_SOURCES = new Set(['himalayas', 'weworkremotely', 'jobicy', 'remotive', 'remoteok', 'arbeitnow',
  'workingnomads', 'virtualvocations', 'remotejobs', 'remotefirstjobs',
  'jobspresso', 'remotojob', 'getonbrd-public', 'freehire']);
function ttlHoursForSource(source) {
  const kind = source.startsWith('ats-') ? 'ats' : source.startsWith('google') ? 'serpapi'
    : (AGGREGATOR_SOURCES.has(source) || source.startsWith('jobtoday')) ? 'aggregator' : 'unknown';
  return TTL_HOURS_BY_KIND[kind] ?? DEFAULT_TTL_HOURS;
}
function classifyVerification(status, titleFound, companyFound) {
  if (status === 404 || status === 410) return ['closed', 'job_not_found'];
  if (status === 200) {
    if (titleFound || companyFound) return ['open', 'content_matches'];
    return ['unknown', 'content_not_corroborated'];
  }
  if (status === 403 || status === 429) return ['unknown', 'source_blocked'];
  return ['unknown', 'http_' + String(status)];
}
async function sha256Hex(text) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
// FreeHire entrega países como ISO-2 ('MX, CO'); el filtro de mercado busca nombres. Sin esto
// ninguna oferta de FreeHire LATAM casaba con el filtro LATAM. Código desconocido: se deja tal cual.
const ISO_COUNTRIES = { MX: 'México', CO: 'Colombia', AR: 'Argentina', CL: 'Chile', PE: 'Perú', EC: 'Ecuador',
  UY: 'Uruguay', VE: 'Venezuela', BO: 'Bolivia', PY: 'Paraguay', GT: 'Guatemala', HN: 'Honduras', SV: 'El Salvador',
  NI: 'Nicaragua', PA: 'Panamá', CR: 'Costa Rica', DO: 'República Dominicana', PR: 'Puerto Rico', CU: 'Cuba',
  ES: 'España', US: 'Estados Unidos', BR: 'Brasil', PT: 'Portugal' };
function isoCountryName(code) { return ISO_COUNTRIES[String(code ?? '').trim().toUpperCase()] ?? String(code ?? '').trim(); }
// ── Ubicación legible y mercado ────────────────────────────────────────────────
// Las fuentes entregan la ubicación de cuatro maneras distintas: código ISO suelto ('es', 'es, us'),
// cadena de Google con barrio y comunidad ('Salamanca, Madrid, Comunidad de Madrid, España'), array
// serializado ('["United States"]') y texto libre ('Remote'). La alumna tiene que leer un LUGAR:
// «Ubicación por confirmar» o «es» no le dicen nada, y «Madrid, Comunidad de Madrid, España» le hace
// leer tres veces la misma ciudad.
const COUNTRY_ALIASES = { 'united states': 'Estados Unidos', 'united states of america': 'Estados Unidos',
  usa: 'Estados Unidos', 'u.s.a.': 'Estados Unidos', 'u.s.': 'Estados Unidos', spain: 'España',
  mexico: 'México', 'mexico city': 'México', peru: 'Perú', panama: 'Panamá', brazil: 'Brasil',
  'dominican republic': 'República Dominicana', portugal: 'Portugal', colombia: 'Colombia',
  argentina: 'Argentina', chile: 'Chile', ecuador: 'Ecuador', uruguay: 'Uruguay', venezuela: 'Venezuela',
  bolivia: 'Bolivia', paraguay: 'Paraguay', guatemala: 'Guatemala', honduras: 'Honduras',
  'el salvador': 'El Salvador', nicaragua: 'Nicaragua', 'costa rica': 'Costa Rica', cuba: 'Cuba',
  'puerto rico': 'Puerto Rico', brasil: 'Brasil' };
// Ciudades que identifican un país por sí solas. Solo para MOSTRAR el país en la ficha: la
// clasificación de mercado sigue exigiendo país explícito cuando la ciudad es ambigua (Córdoba
// está en España y en Argentina; Guadalajara en España y en México).
const CITY_COUNTRY = { madrid: 'España', barcelona: 'España', valencia: 'España', sevilla: 'España',
  malaga: 'España', bilbao: 'España', zaragoza: 'España', murcia: 'España', alicante: 'España',
  granada: 'España', valladolid: 'España', vigo: 'España', gijon: 'España', 'a coruna': 'España',
  tenerife: 'España', mallorca: 'España', 'las palmas': 'España',
  'new york': 'Estados Unidos', 'nueva york': 'Estados Unidos', 'san francisco': 'Estados Unidos',
  'los angeles': 'Estados Unidos', miami: 'Estados Unidos', chicago: 'Estados Unidos',
  austin: 'Estados Unidos', boston: 'Estados Unidos', seattle: 'Estados Unidos', denver: 'Estados Unidos',
  atlanta: 'Estados Unidos', dallas: 'Estados Unidos', houston: 'Estados Unidos',
  philadelphia: 'Estados Unidos', phoenix: 'Estados Unidos', 'san diego': 'Estados Unidos',
  bogota: 'Colombia', medellin: 'Colombia', cali: 'Colombia', barranquilla: 'Colombia',
  cdmx: 'México', 'ciudad de mexico': 'México', guadalajara: 'México', monterrey: 'México',
  puebla: 'México', queretaro: 'México', tijuana: 'México', cancun: 'México',
  'buenos aires': 'Argentina', rosario: 'Argentina', mendoza: 'Argentina',
  'santiago de chile': 'Chile', 'vina del mar': 'Chile', lima: 'Perú', quito: 'Ecuador',
  guayaquil: 'Ecuador', montevideo: 'Uruguay', caracas: 'Venezuela',
  'santo domingo': 'República Dominicana', 'san jose': 'Costa Rica', 'ciudad de panama': 'Panamá',
  'san salvador': 'El Salvador', tegucigalpa: 'Honduras', managua: 'Nicaragua', asuncion: 'Paraguay',
  'la paz': 'Bolivia', 'la habana': 'Cuba', 'sao paulo': 'Brasil', 'rio de janeiro': 'Brasil',
  brasilia: 'Brasil', lisboa: 'Portugal', porto: 'Portugal' };
const LATAM_COUNTRIES = new Set(['México', 'Colombia', 'Argentina', 'Chile', 'Perú', 'Ecuador', 'Uruguay',
  'Venezuela', 'Bolivia', 'Paraguay', 'Guatemala', 'Honduras', 'El Salvador', 'Nicaragua', 'Panamá',
  'Costa Rica', 'República Dominicana', 'Puerto Rico', 'Cuba', 'Brasil']);
const REMOTE_LOCATION = /^(remote|remoto|remota|teletrabajo|en remoto|anywhere|worldwide|fully remote|remoto o hibrido)\b/;
const REMOTE_WORDS = /\b(?:remote|remot[oa]s?|teletrabajo|home[ -]?office|work from home|en remoto|100[ %]*remoto)\b/;
const HYBRID_WORDS = /\b(?:hybrid|hibrid[oa]s?|semi[ -]?presencial|mixt[oa])\b/;
const ONSITE_WORDS = /\b(?:presencial(?:es)?|on[ -]?site|in[ -]?office|en oficina|acude a la oficina)\b/;

// Texto de ubicación sin corchetes ni comillas de un array serializado, y sin espacios de más.
function locationText(value) {
  let text = asText(value);
  if (!text) return null;
  if (/^\s*[[{]/.test(text)) {
    try { const again = asText(JSON.parse(text)); if (again) text = again; }
    catch { text = text.replace(/[[\]{}"]/g, ' '); }
  }
  return text.replace(/\s+/g, ' ').replace(/^[\s,;|]+|[\s,;|]+$/g, '').trim() || null;
}
// País SOLO si la ubicación lo dice (código ISO, nombre o alias). `conCiudades` añade el mapa de
// ciudades, que sirve para mostrar pero no para clasificar cuando la ciudad es ambigua.
function countryOfLocation(value, { conCiudades = true } = {}) {
  const text = locationText(value);
  if (!text) return null;
  const folded = fold(text);
  const segments = folded.split(/[,;|/]/).map(s => s.trim()).filter(Boolean);
  for (const seg of segments) {
    if (/^[a-z]{2}$/.test(seg) && ISO_COUNTRIES[seg.toUpperCase()]) return ISO_COUNTRIES[seg.toUpperCase()];
  }
  // Nombres de país por TRAMO y en el orden en que vienen: '["Colombia","Mexico"]' es Colombia,
  // no el primero que encuentre el diccionario.
  for (const seg of segments) {
    if (seg === 'espana' || seg === 'spain') return 'España';
    if (COUNTRY_ALIASES[seg]) return COUNTRY_ALIASES[seg];
    const byName = Object.values(ISO_COUNTRIES).find(n => fold(n) === seg);
    if (byName) return byName;
  }
  // Sin tramos (texto corrido): se busca la mención del país en cualquier posición.
  for (const [code, name] of Object.entries(ISO_COUNTRIES)) {
    if (code === 'ES' ? hintInText(folded, 'espana') || hintInText(folded, 'spain') : hintInText(folded, fold(name))) return name;
  }
  for (const [alias, name] of Object.entries(COUNTRY_ALIASES)) if (hintInText(folded, alias)) return name;
  if (conCiudades) {
    for (const [city, country] of Object.entries(CITY_COUNTRY)) if (hintInText(folded, city)) return country;
    if (placeInSpain(text)) return 'España';
  }
  return null;
}
// Lo que se enseña en la ficha: «Ciudad, País» cuando se puede, el país cuando la fuente solo da
// código ISO, y el texto original cuando no se reconoce nada (nunca se inventa un país).
function locationLabel(value) {
  const text = locationText(value);
  if (!text) return 'Ubicación por confirmar';
  const folded = fold(text);
  if (REMOTE_LOCATION.test(folded)) return 'Remoto';
  const country = countryOfLocation(text);
  const segments = text.split(/[,;|]/).map(s => s.trim()).filter(Boolean);
  const regionAt = f => /^(comunidad|provincia|region|state|county|area|zona|distrito)\b/.test(f);
  // Google entrega «barrio, ciudad, comunidad, país»: si el tercer tramo es una comunidad o provincia,
  // la ciudad es el SEGUNDO (Salamanca y Retiro son barrios de Madrid, no ciudades).
  if (segments.length >= 3 && regionAt(fold(segments[2]))) {
    const city = segments[1];
    return country && fold(city) !== fold(country) ? `${city}, ${country}` : (country ?? text);
  }
  const city = segments.find(seg => {
    const f = fold(seg);
    if (!f || f.length < 2) return false;
    if (/^[a-z]{2}$/.test(f)) return false;
    // Un tramo que es el país (en español o en inglés) nunca es la ciudad.
    if (Object.keys(COUNTRY_ALIASES).includes(f) || Object.values(ISO_COUNTRIES).some(n => fold(n) === f)) return false;
    if (country && (f === fold(country) || fold(country).includes(f))) return false;
    if (/^(comunidad|provincia|region|state|county|area|zona|distrito)\b/.test(f)) return false;
    return true;
  });
  if (city && country) return `${city}, ${country}`;
  if (country) return country;
  return text;
}
// Modalidad declarada. Antes, cualquier anuncio sin «remoto» ni «híbrido» se publicaba como
// «Presencial u híbrido»: una suposición, y encima de dos cosas incompatibles para la alumna.
// Ahora se dice lo que el anuncio dice, y si no lo dice se declara así.
function modalityOf(text, location) {
  const hay = fold(`${text ?? ''} ${locationText(location) ?? ''}`);
  if (HYBRID_WORDS.test(hay)) return 'Híbrido';
  if (REMOTE_WORDS.test(hay) || REMOTE_LOCATION.test(fold(locationText(location) ?? ''))) return 'Remoto';
  if (ONSITE_WORDS.test(hay)) return 'Presencial';
  return 'Modalidad no indicada';
}
// Lo que el filtro llama `remote|hybrid|onsite` → lo que la ficha declara. «Modalidad no indicada»
// no entra en ninguna: pedir presencial no puede traer una oferta que no dice dónde se trabaja.
const MODALITY_FILTER_KEYS = { Remoto: 'remote', 'Híbrido': 'hybrid', Presencial: 'onsite' };
// Prospección: ninguna fuente publica un campo «outbound». Se declara solo cuando el anuncio lo
// dice, y la negación cuenta al contrario («sin llamadas en frío» no es prospección en frío).
const OUTBOUND_WORDS = /\b(?:outbound|cold ?call(?:s|ing)?|llamada fria|llamadas frias|prospeccion en frio|prospeccion telefonica|puerta fria)\b/g;
const INBOUND_WORDS = /\b(?:inbound|leads? entrantes?|incoming leads|leads? inbound|leads? proporcionados)\b/g;
// La negación vale dentro de la misma cláusula: en «sin llamadas en frío, leads entrantes» el
// «sin» no niega lo entrante (por eso la coma corta), y «no hay llamadas en frío» sí lo niega.
const NEGATED_BEFORE = /\b(?:sin|no|nunca|ni|without|not)\b[^,.;:\n]{0,25}$/;
function mentionsUnnegated(text, pattern) {
  for (const match of text.matchAll(pattern)) {
    const before = text.slice(Math.max(0, match.index - 40), match.index);
    if (!NEGATED_BEFORE.test(before)) return true;
  }
  return false;
}
function salesMotionOf(text) {
  const hay = fold(text ?? '');
  if (mentionsUnnegated(hay, OUTBOUND_WORDS)) return 'outbound';
  if (mentionsUnnegated(hay, INBOUND_WORDS)) return 'inbound';
  return null;
}
async function checkTarget(url, title, company) {
  let status = null, body = null;
  try {
    const response = await fetch(url, { headers: { 'User-Agent': UA, 'Accept': '*/*' },
      redirect: 'manual', signal: AbortSignal.timeout(10000) });
    status = response.status;
    // Una redirección se sigue UNA vez (https, mismo tratamiento que la primera petición): la
    // evidencia sigue siendo el cuerpo de la página final, nunca la redirección en sí.
    if ([301, 302, 303, 307, 308].includes(status)) {
      const next = (() => { try { const u = new URL(response.headers.get('location') || '', url); return u.protocol === 'https:' ? u.toString() : null; } catch { return null; } })();
      if (next) {
        const hop = await fetch(next, { headers: { 'User-Agent': UA, 'Accept': '*/*' }, redirect: 'manual', signal: AbortSignal.timeout(10000) });
        status = hop.status;
        body = status === 200 ? (await hop.text()).slice(0, 200_000) : '';
      }
    } else {
      body = response.status === 200 ? (await response.text()).slice(0, 200_000) : '';
    }
  } catch { return ['unknown', 'network_unreachable', { http_status: null }]; }
  if ([301, 302, 303, 307, 308].includes(status))
    return ['unknown', 'redirect_without_verification', { http_status: status }];
  const titleFolded = fold(title || '');
  const bodyFolded = fold(body || '');
  const titleFound = Boolean(titleFolded) && titleFolded.length >= 5 && bodyFolded.includes(titleFolded);
  const companyFound = Boolean(company) && bodyFolded.includes(fold(company));
  const [result, reasonCode] = classifyVerification(status, titleFound, companyFound);
  return [result, reasonCode, { http_status: status, title_found: titleFound, company_found: companyFound, checked_chars: (body || '').length }];
}
// Núcleo de la verificación de vigencia (port fase 3): UNA sola ruta de escritura,
// compartida por el POST /verify de una oferta y por la activación en lote. Devuelve
// `{ error }` cuando no hay URL verificable (el llamante decide el 409).
async function runVerification(db, row, posting, requestedUrl, invokedBy = null) {
  // OJO: el id va en el SELECT — bindearlo después sin traerlo dio 500 undefined-unsupported (misma clase de bug de la sesión 28).
  const current = row.current_version_id
    ? await db.prepare('SELECT id, payload FROM opportunity_versions WHERE org_id=? AND opportunity_id=? AND id=?').bind(ORG, row.id, row.current_version_id).first()
    : await db.prepare('SELECT id, payload FROM opportunity_versions WHERE org_id=? AND opportunity_id=? ORDER BY version DESC LIMIT 1').bind(ORG, row.id).first();
  const reviewPayload = current ? JSON.parse(current.payload) : {};
  const postingPayload = JSON.parse(posting.payload);
  const url = requestedUrl || reviewPayload.application_url || postingPayload.url || null;
  if (!url || !/^https?:\/\//.test(url))
    return { error: 'Sin URL verificable: guarda un enlace de candidatura en la revisión' };
  const title = reviewPayload.headline ?? reviewPayload.title ?? postingPayload.title ?? '';
  const company = postingPayload.company ?? '';
  const method = 'http_status_content_v1';
  const [result, reasonCode, detail] = await checkTarget(url, title, company);
  // Evidencia raw inmutable (INSERT OR IGNORE con hash del contenido): repetir la
  // misma comprobación no duplica la evidencia, como en el núcleo local.
  const evidencePayload = JSON.stringify({ url, method, detail });
  const contentHash = await sha256Hex(evidencePayload);
  const evidenceId = `raw-${contentHash.slice(0, 32)}`;
  await db.prepare('INSERT OR IGNORE INTO raw_items (id,org_id,source,provider,external_id,content_hash,payload,captured_at) VALUES (?,?,?,?,?,?,?,?)')
    .bind(evidenceId, ORG, 'verification', method, row.job_id, contentHash, evidencePayload, now()).run();
  const checkedAt = now();
  const validUntil = result === 'open'
    ? new Date(Date.now() + ttlHoursForSource(row.source || posting.source) * 3_600_000).toISOString()
    : null;
  const statusDerived = { open: 'active', closed: 'closed', unknown: 'verifying' }[result];
  const statusReason = { open: `Verificado activa (${method}); vigente hasta ${validUntil}`,
    closed: `Cerrada según el origen (${reasonCode})`,
    unknown: `No verificable (${reasonCode}); sigue verificando` }[result];
  await db.batch([
    db.prepare('INSERT INTO verification_events (id,org_id,job_id,posting_id,checked_at,result,method,evidence_raw_id,valid_until,reason_code,verifier_version,invoked_by) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)')
      .bind(crypto.randomUUID(), ORG, row.job_id, row.posting_id ?? row.job_id, checkedAt, result, method, evidenceId, validUntil, reasonCode, '1', invokedBy),
    db.prepare('UPDATE opportunities SET opportunity_status=?, last_verified_at=?, verified_until=?, status_reason=?, updated_at=? WHERE org_id=? AND id=?')
      .bind(statusDerived, checkedAt, validUntil, statusReason, checkedAt, ORG, row.id),
  ]);
  // CTA derivado en la VERSIÓN VIGENTE (append de carcasa next_step, igual que local):
  // enabled solo con active; disabled_reason narrado con la razón de la vigencia.
  let nextStepEnabled = Boolean(reviewPayload.next_step?.enabled);
  if (current && reviewPayload.next_step?.enabled !== (statusDerived === 'active')) {
    const payloadNext = { ...(reviewPayload.next_step || {}) };
    payloadNext.enabled = statusDerived === 'active';
    if (payloadNext.enabled) delete payloadNext.disabled_reason;
    else payloadNext.disabled_reason = statusReason;
    await db.prepare('UPDATE opportunity_versions SET payload=? WHERE org_id=? AND id=?')
      .bind(JSON.stringify({ ...reviewPayload, next_step: payloadNext }), ORG, current.id).run();
    nextStepEnabled = payloadNext.enabled;
  }
  return {
    result, method, checked_at: checkedAt, valid_until: validUntil,
    reason_code: reasonCode, evidence_raw_id: evidenceId,
    opportunity_status: statusDerived, next_step_enabled: nextStepEnabled,
    status_reason: statusReason, invoked_by: invokedBy, detail,
  };
}

async function handleAdminVerify(request, env, opportunityId) {
  const db = env.DB;
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM opportunities WHERE org_id=? AND id=?').bind(ORG, opportunityId).first();
  if (!row) return Response.json({ detail: 'Oportunidad no encontrada' }, { status: 404 });
  // Snapshot del anuncio original vía jobs→posting_id (job_id NUNCA es un posting_id):
  // el JOIN correcto es el mismo que el resto de la superficie admin.
  const posting = await db.prepare(`SELECT p.payload AS payload, p.source AS source, p.id AS posting_id
    FROM jobs j JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
    WHERE j.org_id=? AND j.id=?`).bind(ORG, row.job_id).first();
  if (!posting) return Response.json({ detail: 'La oportunidad no tiene oferta original que verificar' }, { status: 409 });
  // URL a comprobar: explícita del operador (cuerpo), si no la de candidatura de la
  // revisión, si no la del anuncio original. Nunca se inventa una tercera fuente.
  let body = {};
  try { const parsed = await request.json(); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed; }
  catch { body = {}; } // cuerpo vacío = verificar la URL por defecto
  // Esta ruta la llama una persona (panel o script con el token): la procedencia se dice, no se supone.
  const outcome = await runVerification(db, row, posting, body.url || null, 'operator');
  if (outcome.error) return Response.json({ detail: outcome.error }, { status: 409 });
  return Response.json(outcome, { headers: corsHeaders(request) });
}

async function handleAdminReview(request, env, opportunityId) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ detail: 'Cuerpo JSON inválido' }, { status: 400 }); }
  if (typeof body !== 'object' || body === null) return Response.json({ detail: 'Cuerpo JSON inválido' }, { status: 400 });
  const { editorial_status, version_payload, locale, reviewed_by } = body;
  const finalLocale = locale === undefined ? 'es' : locale;
  if (!EDITORIAL_STATUSES.includes(editorial_status))
    return Response.json({ detail: 'editorial_status: valor fuera del vocabulario canónico (draft|needs_review|approved|published|withdrawn)' }, { status: 422 });
  if (!['es', 'en'].includes(finalLocale)) return Response.json({ detail: 'locale: debe ser es o en' }, { status: 422 });
  if (reviewed_by !== undefined && reviewed_by !== null && typeof reviewed_by !== 'string')
    return Response.json({ detail: 'reviewed_by: debe ser cadena o null' }, { status: 422 });
  const validation = versionPayloadError(version_payload);
  if (validation) return Response.json({ detail: validation }, { status: 422 });

  const db = env.DB;
  await ensureSchema(db);
  const row = await db.prepare('SELECT * FROM opportunities WHERE org_id=? AND id=?').bind(ORG, opportunityId).first();
  if (!row) return Response.json({ detail: 'Oportunidad no encontrada' }, { status: 404 });
  // Puntero con fallback: los items recogidos antes de setear current_version_id
  // en el ingest (sesión 28) siguen revisables si su versión inicial existe.
  let previousVersionId = row.current_version_id;
  if (!previousVersionId) {
    const prev = await db.prepare('SELECT id FROM opportunity_versions WHERE org_id=? AND opportunity_id=? ORDER BY version DESC LIMIT 1').bind(ORG, row.id).first();
    previousVersionId = prev?.id ?? null;
  }
  if (!previousVersionId) return Response.json({ detail: 'La oportunidad no tiene versión que revisar' }, { status: 409 });

  // Reglas de publicación (domain.py) con la vigencia real del catálogo cloud:
  // duration activa = catalog_entries.expires_at en el futuro.
  const payload = JSON.parse(JSON.stringify(version_payload));
  if (payload.next_step === undefined) payload.next_step = { enabled: false };
  const vig = await db.prepare('SELECT expires_at FROM catalog_entries WHERE org_id=? AND job_id=?').bind(ORG, row.job_id).first();
  const expiresMs = vig?.expires_at ? Date.parse(vig.expires_at) : NaN;
  const vigenciaActiva = Number.isFinite(expiresMs) && Date.now() < expiresMs;
  // En el cloud la fila está 'verifying' hasta que exista verificación dedicada:
  // vigencia vencida del catálogo = cerrada para la regla de publicación
  // (verificado en workerd 2026-10-15: sin esto, una vencida se publicaba).
  const cerrada = row.opportunity_status === 'closed' || (Number.isFinite(expiresMs) && !vigenciaActiva);
  if (editorial_status === 'published') {
    if ((payload.application_type ?? 'unknown') === 'unknown')
      return Response.json({ detail: 'No se publica sin modalidad de candidatura determinada; usa needs_review' }, { status: 422 });
    if (cerrada) return Response.json({ detail: 'No se publica una oportunidad cerrada' }, { status: 409 });
    if (payload.next_step.enabled && !vigenciaActiva)
      return Response.json({ detail: 'El siguiente paso solo se habilita con vigencia activa verificada' }, { status: 409 });
  }
  // Con vigencia activa el CTA se habilita solo: su disponibilidad deriva de la
  // verificación, no de que el operador recuerde un flag oculto.
  if (vigenciaActiva && payload.application_url && !payload.next_step.enabled) {
    payload.next_step.enabled = true;
    delete payload.next_step.disabled_reason;
  }
  const applied = await applyReview(db, row, payload, editorial_status, finalLocale, reviewed_by, 'operator');
  return Response.json({
    id: row.id, job_id: row.job_id, current_version_id: applied.newId,
    version: applied.version, editorial_status, opportunity_status: row.opportunity_status,
    connection_type: row.connection_type, locale: finalLocale, updated_at: applied.created,
    reviewed_by: applied.reviewed_by,
    vigencia_activa: vigenciaActiva, cta_auto_enabled: vigenciaActiva && Boolean(payload.application_url),
  }, { headers: corsHeaders(request) });
}

// ------ admin (port fase 5: activación en lote, sesión 38) ------
// Escritura de una revisión editorial (versión NUEVA inmutable + puntero + estado):
// UNA sola ruta para el PATCH del panel y la activación en lote, con la procedencia
// del revisor registrada (espejo de opportunity_versions del núcleo local; el cloud
// aceptaba `reviewed_by` y lo descartaba).
// `expect` (estado editorial que la fila debe tener TODAVÍA) convierte la escritura en un reclamo
// atómico: la versión solo se inserta si la fila sigue en ese estado y el puntero solo se mueve si
// sigue en él. Si otra persona o ejecución la movió entretanto, no se escribe nada y devuelve `null`:
// quien llama no puede contarla como hecha. Sin `expect` (PATCH de una persona) la revisión manda.
async function applyReview(db, row, payload, editorialStatus, locale, reviewedBy, invokedBy = null, { expect = null } = {}) {
  const maxVersion = await db.prepare('SELECT max(version) AS v FROM opportunity_versions WHERE org_id=? AND opportunity_id=?').bind(ORG, row.id).first();
  const created = now();
  const newId = 'ver-' + crypto.randomUUID();
  const reviewer = reviewedBy || null;
  const reviewedAt = ['approved', 'published', 'withdrawn'].includes(editorialStatus) ? created : null;
  const json = JSON.stringify(payload);
  const version = (maxVersion?.v ?? 0) + 1;
  const insert = expect
    // El número de versión se calcula DENTRO de la sentencia: dos escrituras a la vez no repiten número.
    ? db.prepare(`INSERT INTO opportunity_versions (id,org_id,opportunity_id,version,locale,payload,created_by,created_at,reviewed_by,reviewed_at,invoked_by)
        SELECT ?,?,?,(SELECT COALESCE(MAX(version),0)+1 FROM opportunity_versions WHERE org_id=? AND opportunity_id=?),?,?,?,?,?,?,?
        WHERE EXISTS (SELECT 1 FROM opportunities WHERE org_id=? AND id=? AND editorial_status=?)`)
      .bind(newId, ORG, row.id, ORG, row.id, locale, json, reviewer ?? 'admin', created, reviewer, reviewedAt, invokedBy, ORG, row.id, expect)
    : db.prepare(`INSERT INTO opportunity_versions (id,org_id,opportunity_id,version,locale,payload,created_by,created_at,reviewed_by,reviewed_at,invoked_by) VALUES (?,?,?,?,?,?,?,?,?,?,?)`)
      .bind(newId, ORG, row.id, version, locale, json, reviewer ?? 'admin', created, reviewer, reviewedAt, invokedBy);
  const update = expect
    ? db.prepare('UPDATE opportunities SET current_version_id=?, editorial_status=?, updated_at=? WHERE org_id=? AND id=? AND editorial_status=?')
      .bind(newId, editorialStatus, created, ORG, row.id, expect)
    : db.prepare('UPDATE opportunities SET current_version_id=?, editorial_status=?, updated_at=? WHERE org_id=? AND id=?')
      .bind(newId, editorialStatus, created, ORG, row.id);
  const results = await db.batch([insert, update]);
  if (expect && !Number(results?.[1]?.meta?.changes ?? 0)) return null;
  return { newId, version, created, reviewed_by: reviewer, reviewed_at: reviewedAt, invoked_by: invokedBy };
}

// Cota de escaneo del pool de drafts (no del lote): el catálogo tiene miles y una
// invocación no puede recorrerlos; la respuesta declara si cortó.
const SCAN_LIMIT = 400;
// Cota de ESCRITURA por invocación. Cada oferta escribe versión + puntero y, si se
// verifica, gasta además 1 fetch y las escrituras de evidencia; un lote grande
// agotaba el límite de subrequests a mitad y devolvía 500 con escrituras parciales.
// Los gates no escriben, así que el barrido puede seguir siendo 400.
const WRITE_BUDGET = 25;
const WRITE_BUDGET_PAID_MAX = 150;
// Re-clasificación de retiradas (2026-11-12). El vocabulario de rol creció —«comercial» a secas
// y «teleoperador» fuera de setter— y las 1.540 retiradas por «sin perfil comercial reconocible»
// se evaluaron con el vocabulario viejo. Esta ruta las vuelve a mirar SIN tocar la evidencia: solo
// cambia el estado editorial y escribe el motivo. A diferencia de la activación NO publica nada:
// lo recuperado queda en `needs_review`, que es donde el operador decide. `dry_run` por defecto.
async function handleAdminReclassify(request, env) {
  const db = env.DB;
  await ensureSchema(db);
  let body = {};
  try { const parsed = await request.json(); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed; }
  catch { body = {}; }
  const dryRun = body.dry_run !== false;
  // Cota de escaneo EXPLÍCITA en la respuesta: un plan parcial que se lee como completo es la
  // forma más fácil de creer recuperado lo que nunca se miró.
  const limit = Math.min(Math.max(Number(body.limit) || 500, 1), 2000);
  const days = 10; // misma ventana de frescura que la superficie de alumna
  const rows = await db.prepare(`
    SELECT o.id AS opportunity_id, o.job_id, p.payload AS posting_payload
      FROM opportunities o
      JOIN jobs j ON j.org_id=o.org_id AND j.id=o.job_id
      JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
      JOIN catalog_entries c ON c.org_id=o.org_id AND c.job_id=o.job_id
     WHERE o.org_id=? AND o.editorial_status='withdrawn'
       AND o.status_reason LIKE 'clasificación automática: sin perfil%'
       AND o.opportunity_status <> 'closed' AND c.expires_at > ?
     ORDER BY c.first_seen_at DESC LIMIT ${limit}`).bind(ORG, now()).all();
  const out = { dry_run: dryRun, scanned: rows.results.length, limit, recovered: 0, skipped: 0,
    by_role: {}, reasons: {} };
  const byRole = new Map();
  for (const row of rows.results) {
    const p = JSON.parse(row.posting_payload);
    const description = descriptionOf(p);
    const role = classifyRole(p, fold(`${p.title ?? ''} ${p.location ?? ''} ${description}`));
    const skip = why => { out.skipped += 1; out.reasons[why] = (out.reasons[why] ?? 0) + 1; };
    if (!role) { skip('sigue sin perfil'); continue; }
    if (!description.trim()) { skip('sin descripción: no se puede comprobar el idioma'); continue; }
    // Misma llamada que el embudo: el título ES cuenta. Sin él, una oferta con el puesto en español
    // y la descripción copiada en inglés se quedaba retirada para siempre (una sola regla, 2026-12-05).
    if (!spanishBodyGate(description, false, p.title).ok) { skip('no está en español'); continue; }
    const ages = p.posted_at ? (Date.now() - Date.parse(p.posted_at)) / 86400000 : null;
    if (ages !== null && Number.isFinite(ages) && ages > days) { skip(`publicado hace más de ${days} días`); continue; }
    if (nonSpain(p) || !spainSignal(p)) { skip('sin señal de mercado España'); continue; }
    out.recovered += 1;
    out.by_role[role] = (out.by_role[role] ?? 0) + 1;
    const group = byRole.get(role) ?? [];
    group.push(row.opportunity_id);
    byRole.set(role, group);
  }
  let edited = 0;
  if (!dryRun && out.recovered) {
    // La escritura es del operador, pero la cuota se respeta igual: si el registro no cubre el día
    // o el mes está cerca del techo, se devuelve el plan en vez de escribir a ciegas.
    const allowance = await readWriteAllowance(db, writeLimits(env));
    if (!allowance.ok) return Response.json({ ...out, edited: 0, skipped_write: true, write_allowance: allowance }, { status: 409 });
    for (const [role, ids] of byRole) {
      for (let i = 0; i < ids.length; i += 80) {
        const chunk = ids.slice(i, i + 80);
        const applied = await db.prepare(`UPDATE opportunities SET editorial_status='needs_review', status_reason=?, updated_at=?
          WHERE org_id=? AND editorial_status='withdrawn' AND id IN (${chunk.map(() => '?').join(',')})`)
          .bind(`reclasificada (vocabulario 2026-11-12): perfil ${role}`, now(), ORG, ...chunk).run();
        edited += Number(applied?.meta?.changes ?? 0);
      }
    }
    await chargeWrites(db, edited);
  }
  return Response.json({ ...out, edited });
}

function activationBudget(env) {
  const { ceiling } = subrequestLimits(env);
  if (ceiling <= PLATFORM_SUBREQUEST_LIMIT) return WRITE_BUDGET;
  return Math.max(WRITE_BUDGET, Math.min(WRITE_BUDGET_PAID_MAX, Math.floor((ceiling - D1_RESERVED_SUBREQUESTS) / 4)));
}

// El cuello de botella real del producto: el catálogo recoge >1300 ofertas y la
// superficie de alumna solo sirve lo revisado por humanos (spec 15), pero publicar
// exigía redactar a mano el payload de cada oferta (sin modalidad de candidatura
// determinada no se publica). Esta ruta deriva el payload de forma DETERMINISTA
// desde la evidencia raw ya almacenada —nada inventado: título y datos literales,
// desconocidos explícitos como 'No especificado'—, verifica la vigencia y PUBLICA
// solo las verificadas `open`; el resto queda `needs_review` con la razón escrita.
// `dry_run` (por defecto) no escribe nada: devuelve el plan para que el operador decida.
// Cerrar lo caducado (petición del propietario, 2026-11-18): un borrador, una oferta de la cola
// humana o una YA PUBLICADA cuyo anuncio ya no está en el catálogo no puede salir a la alumna por
// mucha revisión que reciba. Se retira con su motivo para que el panel no cuente lo que nunca se
// servirá. Reversible (UPDATE, no DELETE), idempotente (repetir devuelve 0) y declara el corte.
const EXPIRED_REASON = 'caducada en el catálogo: la vista de alumna no la puede servir';
async function handleAdminCloseExpired(request, env) {
  const db = env.DB;
  await ensureSchema(db);
  let body = {};
  try {
    const parsed = await request.json();
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed;
  } catch { body = {}; }
  const dryRun = body.dry_run !== false;
  const limit = Math.min(Math.max(Number(body.limit) || 2000, 1), 5000);
  // Publicadas y aprobadas incluidas (2026-12-04): antes solo se cerraban borradores y cola humana,
  // así que «Publicada» seguía contando para siempre anuncios que la vista de alumna ya no podía
  // servir. El panel decía 2.555 publicadas mientras el embudo solo servía decenas, y la cifra no
  // bajaba nunca.
  const counts = { draft: 0, needs_review: 0, approved: 0, published: 0, total: 0, withdrawn: 0 };
  const truncated = { draft: false, needs_review: false, approved: false, published: false };
  for (const status of ['draft', 'needs_review', 'approved', 'published']) {
    const rows = await db.prepare(`
      SELECT o.id AS id FROM opportunities o
      JOIN catalog_entries c ON c.org_id=o.org_id AND c.job_id=o.job_id
      WHERE o.org_id=? AND o.editorial_status=? AND c.expires_at <= ?
      ORDER BY c.expires_at LIMIT ?`).bind(ORG, status, now(), limit + 1).all();
    const ids = rows.results.map(r => r.id);
    truncated[status] = ids.length > limit;
    const use = truncated[status] ? ids.slice(0, limit) : ids;
    counts[status] = use.length;
    counts.total += use.length;
    if (dryRun) continue;
    for (let i = 0; i < use.length; i += 80) {
      const chunk = use.slice(i, i + 80);
      // La guarda `editorial_status=?` es la misma que la retirada de la activación: si alguien ya
      // movió la oferta, no se pisa. Una fila que no cambie no se cuenta.
      const applied = await db.prepare(`UPDATE opportunities SET editorial_status='withdrawn', status_reason=?, updated_at=?
        WHERE org_id=? AND editorial_status=? AND id IN (${chunk.map(() => '?').join(',')})`)
        .bind(EXPIRED_REASON, now(), ORG, status, ...chunk).run();
      counts.withdrawn += Number(applied?.meta?.changes ?? 0);
    }
  }
  return Response.json({
    dry_run: dryRun, counts, truncated,
    note: dryRun ? 'Plan: no se ha escrito nada.' : `${counts.withdrawn} ofertas cerradas como caducadas.`,
  });
}

async function handleAdminActivate(request, env) {
  const db = env.DB;
  await ensureSchema(db);
  let body = {};
  try { const parsed = await request.json(); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed; }
  catch { body = {}; }
  const dryRun = body.dry_run !== false;
  const verify = body.verify !== false;
  // `auto: true` es la pasada del cron (`activateEngine`); sin él, una persona con el token. La fila
  // lo guarda para que dentro de un mes se sepa quién movió el catálogo sin reconstruirlo por la hora.
  const invokedBy = body.auto === true ? 'cron' : 'operator';
  // `auto: true` = la lanza el cron, no una persona. Una persona aprobando nunca se bloquea por cuota, pero la
  // activación automática escribe ~6 filas por oferta y, si seguía tras parar la recogida, empujaba el mes hacia el
  // 429 de la plataforma (que tumbó también las lecturas de las alumnas el 2026-10-27).
  if (body.auto === true && !dryRun) {
    const allowance = await readWriteAllowance(db, writeLimits(env));
    if (!allowance.ok) {
      return Response.json({ dry_run: false, skipped: true, reason: 'write_allowance', write_allowance: allowance,
        counts: { published: 0, needs_review: 0, skipped: 0, withdrawn: 0, deferred: 0 }, scan: { limit: SCAN_LIMIT, write_budget: 0, truncated: false },
        note: 'Activación automática detenida por la cuota de escrituras del motor; se reanuda al reiniciarse la cuota.' });
    }
  }
  const market = body.market === undefined ? 'ES' : body.market;
  if (!['ES', 'any'].includes(market)) return Response.json({ detail: 'market: debe ser ES o any' }, { status: 422 });
  const role = body.role === undefined || body.role === null ? null : body.role;
  if (role && !ROLE_KEYWORDS[role]) return Response.json({ detail: 'role: perfil fuera del vocabulario canónico' }, { status: 422 });
  const reviewedBy = typeof body.reviewed_by === 'string' ? body.reviewed_by.trim().slice(0, 80) || null : null;
  // Mismo override operador que /verify (la URL del anuncio puede redirigir a una
  // canónica): la comprobación apunta donde el operador indica, nunca a un tercero nuevo.
  const verifyUrl = typeof body.verify_url === 'string' && /^https?:\/\//.test(body.verify_url) ? body.verify_url : null;
  const requested = Array.isArray(body.ids) ? body.ids.filter(v => typeof v === 'string' && /^[A-Za-z0-9-]{1,64}$/.test(v)) : null;
  // Un `IN ()` no es SQL válido: una lista vacía devolvía 500 en vez de decir que
  // no había nada que activar. Omitir el campo es lo que significa «escanea el pool».
  if (requested && !requested.length) return Response.json({ detail: 'ids: la lista está vacía; omite el campo para escanear el pool' }, { status: 422 });
  const ids = requested ? new Set(requested) : null;
  // Un override de URL solo tiene sentido para UNA oferta: aplicarlo a un lote
  // verificaría todas contra la misma página y las marcaría `open` sin evidencia propia.
  if (verifyUrl && (!ids || ids.size !== 1)) return Response.json({ detail: 'verify_url: requiere exactamente un id; en un lote se verifica la URL de cada anuncio' }, { status: 422 });
  const source = typeof body.source === 'string' && /^[a-z0-9-]{1,40}$/.test(body.source) ? body.source : null;
  // Sin `limit` que recorte la cola en silencio: el operador acota con `ids`/`source`.
  // El SELECT sí lleva una cota de escaneo (SCAN_LIMIT) y la respuesta DICE si cortó:
  // un plan parcial que se lee como completo es la forma más fácil de creer activado
  // lo que nunca se consideró.
  const days = 10; // la misma ventana de frescura de la superficie de alumna

  // Ventana del barrido: los más recientes Y una parte reservada a los más antiguos, en UNA sola
  // consulta (una lectura por pasada: el plan cuenta subrequests). Solo por `first_seen_at DESC` se
  // re-verificaban los mismos 400 más nuevos en cada pasada y el resto del pool (miles) no se
  // juzgaba nunca: la cola de borradores no bajaba por mucho que se pulsara el botón. Es el mismo
  // reparto que ya usa la clasificación del backend (`OLDEST_SHARE`).
  const scanNewest = SCAN_LIMIT - Math.floor(SCAN_LIMIT / 3);
  const scanOldest = Math.floor(SCAN_LIMIT / 3);
  const poolSelect = `
    SELECT o.id AS opportunity_id, o.job_id, o.current_version_id, o.editorial_status, o.opportunity_status,
           p.id AS posting_id, p.source, p.payload AS posting_payload, c.expires_at, c.first_seen_at
      FROM opportunities o
      JOIN jobs j ON j.org_id=o.org_id AND j.id=o.job_id
      JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
      JOIN catalog_entries c ON c.org_id=o.org_id AND c.job_id=o.job_id
     WHERE o.org_id=? AND o.editorial_status='draft' AND o.opportunity_status <> 'closed' AND c.expires_at > ?
       ${source ? 'AND p.source=?' : ''} ${ids ? `AND o.id IN (${[...ids].map(() => '?').join(',')})` : ''}`;
  const poolArgs = [ORG, now(), ...(source ? [source] : []), ...(ids ? [...ids] : [])];
  // `UNION` (no `UNION ALL`) descarta el borrador que cae en los dos tramos: se juzga una vez.
  const rows = await db.prepare(`
    SELECT * FROM (${poolSelect} ORDER BY c.first_seen_at DESC LIMIT ${scanNewest})
    UNION
    SELECT * FROM (${poolSelect} ORDER BY c.first_seen_at ASC LIMIT ${scanOldest})`)
    .bind(...poolArgs, ...poolArgs).all();

  const items = [];
  const counters = { published: 0, needs_review: 0, skipped: 0, withdrawn: 0, deferred: 0 };
  // 25 por invocación con el techo gratuito (50 subrequests). Con Workers de pago el techo sube
  // (SUBREQUEST_LIMIT) y el lote crece en proporción: cada oferta cuesta ~2 subrequests (D1 + 1 fetch).
  const writeBudget = dryRun ? 0 : activationBudget(env);
  let written = 0;
  // Lo que la puerta determinista descarta NO se queda en el pool de borradores: se retira con su
  // razón y deja de pedir revisión humana. Se agrupa por razón para retirarlo en pocas escrituras
  // (una por motivo) en vez de una por oferta. Es reversible: la fila se conserva y un PATCH puede
  // devolverla a revisión.
  const rejects = new Map();
  const reject = (id, reason) => {
    counters.skipped += 1;
    const group = rejects.get(reason) ?? [];
    group.push(id);
    rejects.set(reason, group);
    items.push({ id, action: 'withdraw', reason });
  };
  // Prioridad de la pasada (decisión del propietario, 2026-11-18): con miles de borradores y un
  // presupuesto de escritura pequeño, el orden decide qué se publica. Primero closer, después el
  // resto de familias comerciales; dentro de cada perfil, España antes que cualquier mercado y lo
  // más antiguo antes que lo nuevo, para que el atraso no se quede al final de la cola para siempre.
  const ROLE_RANK = { closer: 0, setter: 1, cold_caller: 2, management: 3, account_executive: 4, sdr: 5 };
  const prepared = rows.results.map(row => {
    let p = null;
    try { p = JSON.parse(row.posting_payload); } catch { p = null; }
    const description = p ? descriptionOf(p) : '';
    const derivedRole = p ? classifyRole(p, fold(`${p.title ?? ''} ${p.location ?? ''} ${description}`)) : null;
    const spain = p ? spainSignal(p) : false;
    return { row, p, description, derivedRole, spain };
  }).sort((a, b) =>
    (ROLE_RANK[a.derivedRole] ?? 9) - (ROLE_RANK[b.derivedRole] ?? 9) ||
    Number(b.spain === true) - Number(a.spain === true) ||
    String(a.row.first_seen_at).localeCompare(String(b.row.first_seen_at)));

  for (const { row, p, description, derivedRole } of prepared) {
    // Identidad de la oportunidad con los MISMOS nombres de campo que espera el PATCH
    // (row.id/row.job_id): las dos rutas de escritura, applyReview y runVerification,
    // reciben este objeto. El SELECT de aquí usa o.id AS opportunity_id, y bindear un
    // undefined dio 500 en la primera ejecución real (workerd 2026-10-16).
    const opp = { id: row.opportunity_id, job_id: row.job_id, posting_id: row.posting_id,
      current_version_id: row.current_version_id, source: row.source };
    const skip = reason => { counters.skipped += 1; items.push({ id: row.opportunity_id, job_id: row.job_id, action: 'skipped', reason }); };
    // Un payload que no se puede leer no se arregla desde una cola humana: se retira y se declara.
    if (!p) { reject(row.opportunity_id, 'payload ilegible'); continue; }
    if (!derivedRole) { reject(row.opportunity_id, 'sin perfil comercial reconocible'); continue; }
    // Perfil genérico (AE / comercial): decisión del propietario del 2026-12-04 — se publica solo si
    // el anuncio trae **sueldo a la vista**; sin sueldo se salta con su motivo y no gasta
    // publicación. Antes se saltaba siempre y cada pasada lo devolvía al borrador.
    const salary = typeof p.salary === 'string' ? p.salary.trim() : '';
    if (derivedRole === 'account_executive' && body.publish_account_executive !== true && !salary) {
      skip('ejecutivo comercial sin sueldo a la vista: no gasta publicación (opción publish_account_executive)');
      continue;
    }
    if (role && derivedRole !== role) { skip(`perfil ${derivedRole} distinto del pedido (${role})`); continue; }
    if (market === 'ES' && marketRejects(p, 'ES')) { reject(row.opportunity_id, 'sin señal de mercado España'); continue; }
    // Sin texto no se puede comprobar el idioma y una persona no puede arreglarlo: se retira en vez
    // de quedarse para siempre en el pool de borradores (decisión del propietario, 2026-11-18).
    if (!description.trim()) { reject(row.opportunity_id, 'sin descripción: no se puede comprobar el idioma'); continue; }
    const lang = spanishBodyGate(description, false, p.title);
    // Decisión del propietario (2026-11-18): se aceptan anuncios en inglés en todos los mercados,
    // con la condición de que la alumna pueda separarlos por idioma. El filtro ya existe
    // (`include_bilingual`); lo que faltaba era dejar de retirar el 59 % del pool por no ser castellano.
    if (!lang.ok && !englishBodyGate(description).ok) { reject(row.opportunity_id, 'el anuncio no está en español ni en inglés'); continue; }
    const ages = p.posted_at ? (Date.now() - Date.parse(p.posted_at)) / 86400000 : null;
    if (ages !== null && Number.isFinite(ages) && ages > days) { reject(row.opportunity_id, `publicado hace más de ${days} días`); continue; }
    const url = typeof p.url === 'string' && /^https:\/\//.test(p.url) ? p.url : null;
    const applicationType = row.source.startsWith('ats-') ? 'company_ats' : (url ? 'external_platform' : 'unknown');
    let domain = null;
    try { domain = url ? new URL(url).host : null; } catch { domain = null; }
    const payload = {
      headline: String(p.title ?? '').slice(0, 180),
      role: ROLE_LABELS[derivedRole],
      short_summary: '',
      what_they_are_looking_for: [],
      what_you_would_do: [],
      why_it_may_be_interesting: [],
      compensation_summary: salary ? salary.slice(0, 300) : 'No especificado',
      location_summary: asText(p.location) ?? 'No especificado',
      language_requirements: languageRequirementsOf(lang),
      experience_summary: 'No especificado',
      application_type: applicationType,
      application_url: url,
      next_step: { action: 'view_process', label: 'Ver proceso de candidatura', destination_label: 'Publicación original',
        destination_domain: domain, requires_account: null, enabled: false,
        disabled_reason: 'Verificación de vigencia pendiente' },
    };
    if (dryRun) {
      items.push({ id: row.opportunity_id, job_id: row.job_id, action: url ? 'publish_si_open' : 'needs_review', role: derivedRole,
        headline: payload.headline, company: p.company ?? null, source: row.source, application_type: applicationType,
        application_url: url, reason: url ? null : 'sin URL https del anuncio: no se publica una tarjeta sin destino' });
      continue;
    }
    if (written >= writeBudget) { counters.deferred += 1; continue; }
    if (!row.current_version_id && !(await db.prepare('SELECT id FROM opportunity_versions WHERE org_id=? AND opportunity_id=? LIMIT 1').bind(ORG, row.opportunity_id).first())) {
      skip('sin versión que revisar'); continue;
    }
    written += 1;
    let verification = null;
    const target = verifyUrl || url;
    if (verify && target) {
      verification = await runVerification(db, opp,
        { payload: row.posting_payload, source: row.source, posting_id: row.posting_id }, target, invokedBy);
      if (verification.error) verification = { result: 'unknown', reason_code: 'no_verificable', status_reason: verification.error };
    }
    // El CTA de la versión nueva se deriva de la verificación recién hecha (la MISMA
    // regla que runVerification aplica sobre la versión vigente): sin esto la publicada
    // nacía con `enabled:false` y una razón ya obsoleta, y el panel mostraba un CTA
    // apagado sobre una oferta verificada abierta.
    if (verification?.result === 'open') {
      payload.next_step.enabled = true;
      delete payload.next_step.disabled_reason;
    } else if (verification?.result) {
      payload.next_step.enabled = false;
      payload.next_step.disabled_reason = verification.status_reason;
    }
    // Sin URL no se publica: una tarjeta sin destino no se puede abrir y su CTA
    // nacería apagado. `application_type` conocido no sustituye al enlace.
    const publisher = Boolean(url) && applicationType !== 'unknown' && (!verify || verification?.result === 'open');
    // Lo que no se puede publicar NI arreglar una persona se retira con su motivo (decisión del
    // propietario, 2026-11-18): antes llenaba la cola de excepciones con tarjetas sin destino.
    // La verificación `unknown` (el portal bloquea o no responde) SÍ va a la cola: alguien puede
    // comprobar el enlace a mano; un 404 o un listado cerrado, no.
    const hopeless = !url || applicationType === 'unknown' || verification?.result === 'closed';
    if (hopeless) {
      reject(row.opportunity_id, !url ? 'sin URL del anuncio: no se publica una tarjeta sin destino'
        : applicationType === 'unknown' ? 'modalidad de candidatura indeterminada'
        : 'enlace cerrado');
      continue;
    }
    const status = publisher ? 'published' : 'needs_review';
    // Reclamo atómico: solo se publica lo que SIGUE en borrador. Si una persona o el cron lo movió
    // durante la verificación, no se pisa ni se cuenta como publicado.
    const applied = await applyReview(db, opp, payload, status, 'es', reviewedBy ?? 'admin-activate', invokedBy, { expect: 'draft' });
    if (!applied) { skip('ya no estaba en borrador: otra persona o ejecución la movió'); continue; }
    counters[status] += 1;
    items.push({ id: row.opportunity_id, job_id: row.job_id, action: status, role: derivedRole, version: applied.version,
      application_type: applicationType, application_url: url,
      verification: verification ? { result: verification.result, reason_code: verification.reason_code, valid_until: verification.valid_until ?? null } : null,
      reason: publisher ? null : verification?.status_reason ?? 'sin verificación' });
  }
  // Retirada en bloque de lo descartado (solo en ejecución real). Una escritura por motivo;
  // guarda `editorial_status='draft'` para no pisar lo que una persona movió entretanto.
  if (!dryRun) {
    for (const [reason, group] of rejects) {
      for (let i = 0; i < group.length; i += 80) {
        const chunk = group.slice(i, i + 80);
        const applied = await db.prepare(`UPDATE opportunities SET editorial_status='withdrawn', status_reason=?, updated_at=?
          WHERE org_id=? AND editorial_status='draft' AND id IN (${chunk.map(() => '?').join(',')})`)
          .bind(`clasificación automática: ${reason}`, now(), ORG, ...chunk).run();
        counters.withdrawn += Number(applied?.meta?.changes ?? 0);
      }
    }
  }
  // Cuota del mes: esta pasada también escribe (una versión y un puntero por oferta, una fila de
  // evidencia por verificación y una fila por oferta retirada). Se anota APROXIMADO y declarado,
  // porque el registro solo sirve para parar la RECOGIDA automática: una persona aprobando ofertas
  // no se bloquea nunca por cuota.
  const charged = dryRun ? 0 : await chargeWrites(env.DB, counters.withdrawn + written * (verify ? 6 : 3));
  return Response.json({
    dry_run: dryRun, verify, invoked_by: invokedBy, market, role, source, considered: rows.results.length,
    // `truncated` cubre las dos cotas: el barrido y las escrituras. `deferred` dice
    // cuántas se quedaron fuera del presupuesto para la siguiente pasada.
    scan: { limit: SCAN_LIMIT, write_budget: dryRun ? null : writeBudget, truncated: rows.results.length >= SCAN_LIMIT || counters.deferred > 0 },
    counts: counters, items, write_allowance: dryRun ? null : { charged },
  }, { headers: corsHeaders(request) });
}

// ------ cuota de escritura de la plataforma (guardián propio) ------
// El techo que pausa el sitio es del PLAN DE HOSTING y se mide en FILAS ESCRITAS en D1 por mes
// natural: 100.000 al mes y 10.000 al día. Medido en producción el 2026-10-27: `d1Writes`
// 100.604 de 100.000 y el sitio `suspended` hasta el reinicio del 1 de noviembre, mientras
// `requests` iba por 2.251 de 100.000: no fue el tráfico, fueron las escrituras. Agotarla no
// degrada nada, PAUSA el sitio ENTERO —todas las rutas responden HTTP 429, también las lecturas
// de la alumna—, así que el motor lleva su propio registro y se para antes de que lo pare la
// plataforma: prefiere dejar de RECOGER, declarándolo, a dejar de SERVIR.
//
// El registro es una ESTIMACIÓN honesta (cuenta las filas que escribe el motor leyendo el `meta`
// de cada lote; no puede leer el contador de la plataforma desde dentro), por eso el guardián se
// queda un 15% por debajo del techo. Solo lo escribe el servidor, una fila por día y organización,
// y no guarda nada de las ofertas ni de las alumnas.
//
// Coste por candidato nuevo, MEDIDO en D1 real de workerd (2026-10-27): 18 filas escritas con la
// forma vieja (6 tablas × tabla + 2 índices cada una) y 6 con la forma de CATALOG_SHAPE. Eso es lo
// que separa ~5.500 candidatos al mes de ~16.600 sin cambiar de plan; ver `migrateWriteShape`.
// Los valores de arriba son los del PLAN GRATUITO del hosting gestionado (100.000/mes, 10.000/día).
// Se pueden cambiar sin tocar código desde el entorno del Worker, que es lo que permite pasar a un
// plan de pago (50 M/mes) o a una cuenta propia sin recompilar el motor:
//   WRITE_ALLOWANCE_MONTH  filas escritas al mes que el motor acepta (entero > 0)
//   WRITE_ALLOWANCE_DAY    freno diario; 0 = sin freno diario (el plan de pago no tiene techo diario)
//   WRITE_GUARD_RATIO      fracción del techo que se puede usar (0.1–1); por defecto 0.85
// Un valor inválido NO se convierte en cero —eso apagaría la recogida para siempre—: se descarta, se
// declara en el log y en `/api/status` (`config.ignored`) y se usa el defecto.
const WRITE_ALLOWANCE = { month: 100000, day: 10000 };
const WRITE_GUARD_RATIO = 0.85;

// Lee un entero del entorno con límites. Devuelve `null` si el valor no sirve (vacío, texto, fuera
// de rango), y quien llama decide: el defecto se aplica y el descarte se declara.
function envInteger(value, { min, max }) {
  if (value === undefined || value === null || value === '') return null;
  const text = String(value).trim();
  if (!/^\d+$/.test(text)) return null;
  const number = Number(text);
  return Number.isSafeInteger(number) && number >= min && number <= max ? number : null;
}

// Límites efectivos del guardián: defectos + entorno validado. Puro (no escribe ni lanza), así que
// se puede probar y llamar en cada petición sin coste de cuota.
function writeLimits(env = {}) {
  const ignored = [];
  const monthEnv = envInteger(env?.WRITE_ALLOWANCE_MONTH, { min: 1, max: 1_000_000_000 });
  if (monthEnv === null && env?.WRITE_ALLOWANCE_MONTH) ignored.push('WRITE_ALLOWANCE_MONTH');
  const month = monthEnv ?? WRITE_ALLOWANCE.month;
  // `0` es un valor válido y explícito: apaga el freno diario (plan de pago). Ausente = defecto.
  const dayEnv = envInteger(env?.WRITE_ALLOWANCE_DAY, { min: 0, max: 1_000_000_000 });
  if (dayEnv === null && env?.WRITE_ALLOWANCE_DAY) ignored.push('WRITE_ALLOWANCE_DAY');
  // Un freno diario mayor que el mensual no tiene sentido: se recorta y se declara.
  const dayRaw = dayEnv ?? WRITE_ALLOWANCE.day;
  const day = dayRaw > 0 ? Math.min(dayRaw, month) : 0;
  if (dayRaw > month && dayEnv !== null) ignored.push('WRITE_ALLOWANCE_DAY');
  // WRITE_GUARD_RATIO se escribe como decimal (0.85); se acepta también «85» y «0,85».
  const ratio = (() => {
    const raw = env?.WRITE_GUARD_RATIO;
    if (raw === undefined || raw === null || raw === '') return WRITE_GUARD_RATIO;
    const text = String(raw).trim().replace(',', '.');
    const number = Number(text);
    if (!Number.isFinite(number) || number <= 0) { ignored.push('WRITE_GUARD_RATIO'); return WRITE_GUARD_RATIO; }
    const fraction = number > 1 ? number / 100 : number;
    if (fraction < 0.1 || fraction > 1) { ignored.push('WRITE_GUARD_RATIO'); return WRITE_GUARD_RATIO; }
    return fraction;
  })();
  return { month, day, ratio, ignored };
}

// Superficie de prueba de la forma de escritura (como `__test`, pero declarada DESPUÉS de estas
// constantes: un `const` exportado antes de su declaración es una ReferenceError al importar el
// módulo). La forma, la migración y la ingesta son donde está el coste de cuota del motor.
// Ver tests/engine/writeshape.mjs y tests/engine/writebudget.mjs.
export const __testShape = { CATALOG_SHAPE, ensureSchema, writeShapeState, rebuildWriteShape, migrateWriteShape, ingestBatch, ingestStep, rejectReason, ingestTally, countIngest, closeIngest, stableId, WRITE_ALLOWANCE, WRITE_GUARD_RATIO, writeLimits, MIGRATION_TABLES_PER_PASS, MIGRATION_MAX_WRITES, MIGRATION_MARGIN };

// Filas escritas según D1: `rows_written` es la métrica que cuenta la plataforma; `changes` (filas
// afectadas) es el respaldo para las versiones que no la devuelven.
function rowsWritten(result) {
  const meta = result?.meta ?? {};
  const rows = Number(meta.rows_written ?? meta.changes ?? 0);
  return Number.isFinite(rows) && rows > 0 ? rows : 0;
}

// La puerta, pura y comprobable: ¿queda cuota del mes (y del día) para seguir recogiendo?
// `limits` son los efectivos (`writeLimits(env)`); sin argumento, los defectos del plan gratuito.
// `trusted: false` = el libro no cubre el día entero (arrancó a media jornada), así que la cifra del
// día no se da por buena aunque parezca baja: se declara `day_unseeded` y se cierra hasta que cambie
// el día o el operador siembre el contador real de la plataforma.
function writeAllowance({ month = 0, day = 0, trusted = true } = {}, limits = writeLimits()) {
  const monthMax = Math.floor(limits.month * limits.ratio);
  const dayMax = limits.day > 0 ? Math.floor(limits.day * limits.ratio) : null;
  const used = Math.max(0, Number(month) || 0);
  const today = Math.max(0, Number(day) || 0);
  if (used >= monthMax) return { ok: false, reason: 'month', used, max: monthMax, left: 0, day_max: dayMax, day_trusted: trusted };
  if (!trusted) return { ok: false, reason: 'day_unseeded', used: today, max: monthMax, left: monthMax - used, day_max: dayMax, day_trusted: false };
  if (dayMax !== null && today >= dayMax) return { ok: false, reason: 'day', used: today, max: dayMax, left: Math.max(0, dayMax - today), day_max: dayMax, day_trusted: true };
  return { ok: true, reason: null, used, max: monthMax, left: monthMax - used, day_max: dayMax, day_trusted: true };
}

// Lectura del registro (mes y día). Si no se puede leer NO se inventa un cero: se declara el hueco
// y se sigue recogiendo, porque el presupuesto por pasada sigue en pie y dejar de traer ofertas por
// un fallo de lectura sería culpar a la cuota de un problema que no es suyo.
async function readWriteAllowance(db, limits = writeLimits(), stats = null) {
  const month = dayKey().slice(0, 7);
  const todayKey = dayKey();
  // Los límites efectivos viajan con la lectura: el panel y el operador ven contra qué techo se mide
  // sin tener que adivinar el entorno del Worker.
  const config = { month: limits.month, day: limits.day, ratio: limits.ratio, ...(limits.ignored?.length ? { ignored: limits.ignored } : {}) };
  try {
    const [sum, today, first, seeded] = await d1Read(() => db.batch([
      db.prepare('SELECT COALESCE(SUM(writes),0) AS writes FROM write_ledger WHERE org_id=? AND day LIKE ?').bind(ORG, `${month}-%`),
      db.prepare('SELECT writes FROM write_ledger WHERE org_id=? AND day=?').bind(ORG, todayKey),
      db.prepare('SELECT MIN(day) AS day FROM write_ledger WHERE org_id=?').bind(ORG),
      db.prepare('SELECT day, month, month_writes, day_writes, source, created_at FROM write_baseline WHERE org_id=?').bind(ORG),
    ]), stats);
    const ledgerMonth = Number(sum?.results?.[0]?.writes ?? 0) || 0;
    const ledgerDay = Number(today?.results?.[0]?.writes ?? 0) || 0;
    const firstDay = first?.results?.[0]?.day ?? null;
    const baseline = seeded?.results?.[0] || null;
    // La línea base suma solo lo de SU mes y SU día: sembrada el 8, el 9 vuelve a contar el libro solo.
    const seededToday = Boolean(baseline && baseline.day === todayKey);
    const baseMonth = baseline && baseline.month === month ? Number(baseline.month_writes) || 0 : 0;
    const baseDay = seededToday ? Number(baseline.day_writes) || 0 : 0;
    const monthWrites = ledgerMonth + baseMonth;
    const dayWrites = ledgerDay + baseDay;
    // El libro cubre el día entero si tiene historia de ANTES de hoy. Si su fila más antigua es de hoy
    // (o está vacío y ya hay línea base), arrancó a media jornada: lo escrito antes no está contado y
    // se declara en vez de dar por bueno un día incompleto.
    const dayTrusted = seededToday || !firstDay || String(firstDay) < todayKey;
    const note = dayTrusted ? null
      : `El registro de escrituras empezó el ${firstDay || todayKey} a media jornada: este día no está contado entero. No se recoge hasta las 00:00 UTC o hasta sembrar el contador real de la plataforma (POST /v1/admin/write-ledger/seed).`;
    return {
      available: true, month, month_writes: monthWrites, day_writes: dayWrites,
      ledger: { month_writes: ledgerMonth, day_writes: ledgerDay, first_day: firstDay },
      baseline: baseline ? { day: baseline.day, month: baseline.month, month_writes: Number(baseline.month_writes) || 0, day_writes: Number(baseline.day_writes) || 0, source: baseline.source ?? null, created_at: baseline.created_at } : null,
      ...writeAllowance({ month: monthWrites, day: dayWrites, trusted: dayTrusted }, limits),
      ...(note ? { note } : {}), config,
    };
  } catch (error) {
    console.error(JSON.stringify({ event: 'write_allowance_unreadable', error: String(error?.message || error) }));
    return { available: false, month, month_writes: null, day_writes: null, ok: true, reason: null, used: null, max: null, left: null, day_max: limits.day > 0 ? Math.floor(limits.day * limits.ratio) : null, config };
  }
}

// Anota lo que escribió una pasada. Nunca lanza: un fallo al anotar no puede tumbar la recogida, y
// el margen del guardián absorbe el hueco.
async function chargeWrites(db, writes) {
  const rows = Math.round(Number(writes) || 0);
  if (rows <= 0) return 0;
  try {
    await db.prepare(`INSERT INTO write_ledger (org_id,day,writes,updated_at) VALUES (?,?,?,?)
      ON CONFLICT(org_id, day) DO UPDATE SET writes=writes+excluded.writes, updated_at=excluded.updated_at`)
      .bind(ORG, dayKey(), rows, now()).run();
    return rows;
  } catch (error) {
    console.error(JSON.stringify({ event: 'write_ledger_failed', error: String(error?.message || error) }));
    return 0;
  }
}

// Siembra del libro con el contador REAL de la plataforma. Sites no le da ese número al Worker (solo
// al panel), así que el operador lo declara y el motor guarda la parte anterior al libro; desde ahí
// el guardián cuenta lo que la plataforma ya contaba en vez de arrancar de cero.
//   POST /v1/admin/write-ledger/seed  {"month_writes": 16148, "day_writes": 9582, "source": "..."}
// Solo con ADMIN_TOKEN. Recalcular es idempotente: (plataforma − libro AHORA), nunca dos veces.
async function handleWriteLedgerSeed(request, env) {
  const db = env.DB;
  await ensureSchema(db);
  let body = {};
  try { const parsed = await request.json(); if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) body = parsed; }
  catch { body = {}; }
  const monthWrites = envInteger(body.month_writes, { min: 0, max: 1_000_000_000 });
  const dayWrites = envInteger(body.day_writes, { min: 0, max: 1_000_000_000 });
  // Un valor raro no se convierte en cero: se rechaza. Un cero silencioso aquí es el guardián ciego
  // otra vez, con la diferencia de que ya no lo parecería.
  if (monthWrites === null || dayWrites === null) return Response.json({ detail: 'month_writes y day_writes: enteros ≥ 0 (el contador de la plataforma, no un cero inventado)' }, { status: 422 });
  if (dayWrites > monthWrites) return Response.json({ detail: 'day_writes no puede superar month_writes' }, { status: 422 });
  const source = typeof body.source === 'string' ? body.source.trim().slice(0, 200) || null : null;
  const month = dayKey().slice(0, 7);
  const todayKey = dayKey();
  const [sum, dayRow] = await db.batch([
    db.prepare('SELECT COALESCE(SUM(writes),0) AS writes FROM write_ledger WHERE org_id=? AND day LIKE ?').bind(ORG, `${month}-%`),
    db.prepare('SELECT writes FROM write_ledger WHERE org_id=? AND day=?').bind(ORG, todayKey),
  ]);
  const ledgerMonth = Number(sum?.results?.[0]?.writes ?? 0) || 0;
  const ledgerDay = Number(dayRow?.results?.[0]?.writes ?? 0) || 0;
  // Lo que la plataforma cuenta y el libro NO: eso es lo que se guarda como línea base.
  const baseMonth = Math.max(0, monthWrites - ledgerMonth);
  const baseDay = Math.max(0, dayWrites - ledgerDay);
  await db.prepare(`INSERT INTO write_baseline (org_id,day,month,month_writes,day_writes,source,created_at) VALUES (?,?,?,?,?,?,?)
    ON CONFLICT(org_id) DO UPDATE SET day=excluded.day, month=excluded.month, month_writes=excluded.month_writes,
      day_writes=excluded.day_writes, source=excluded.source, created_at=excluded.created_at`)
    .bind(ORG, todayKey, month, baseMonth, baseDay, source, now()).run();
  console.log(JSON.stringify({ event: 'write_ledger_seeded', month_writes: monthWrites, day_writes: dayWrites, ledger_month: ledgerMonth, ledger_day: ledgerDay }));
  return Response.json({
    seeded: true, month,
    platform: { month_writes: monthWrites, day_writes: dayWrites },
    ledger: { month_writes: ledgerMonth, day_writes: ledgerDay },
    baseline: { month_writes: baseMonth, day_writes: baseDay },
    write_allowance: await readWriteAllowance(db, writeLimits(env)),
  });
}

// ------ recogida ------
const logFail = event => error => console.error(JSON.stringify({ event, error: String(error?.message || error) }));
// ------ lease y latido del run ------
// Un run escribe su fila al empezar (todas las fuentes en `queued`, `accepted: 0`) y no la vuelve a
// tocar hasta el final. Si la invocación se cuelga o la cortan, esa fila se queda `running` para
// siempre y su 0 se lee como «no había nada». El latido dice «sigo vivo»; el lease, cuándo dejar de
// creerlo; la fase, dónde se quedó. El caso real: `run-011af7c4-…`, 40 min en `running` con las 40
// fuentes a cero (2026-12-05).
const RUN_LEASE_MS = 10 * 60 * 1000;
// Cuántos runs colgados cierra UNA pasada y en cuántos viajes a D1. El sweep es el único que los
// cierra y corre al empezar cada recogida, así que una cola que no se vacía no se vacía nunca: con el
// defecto anterior (5 por pasada) las **231** filas colgadas del 2026-12-07 tardaban 47 pasadas, o
// sea días. Ahora una pasada cierra TODO lo colgado —techo de seguridad 500, un 5 % del techo diario
// de escrituras— en lotes de 50: 231 filas son 5 viajes a D1, no 231. Pasada la primera limpieza la
// cola normal son 0-2 filas.
const RUN_SWEEP_LIMIT = 500;
const RUN_SWEEP_BATCH = 50;
// Ajustable por entorno sin tocar la regla: una fuente lenta puede pedir más margen que 10 minutos.
function runLeaseMs(env = {}) {
  const n = Number(env.RUN_LEASE_MINUTES);
  return Number.isFinite(n) && n >= 1 && n <= 120 ? n * 60_000 : RUN_LEASE_MS;
}

// Cómo se presenta un run AHORA: `running` solo mientras el latido esté dentro del lease. Pasado ese
// rato es `truncated` — no `failed`, porque no sabemos si falló o la cortaron — y conserva su fase.
// Una fila anterior a esta migración no tiene latido: se usa `created_at`, así que tampoco se queda
// `running` para siempre.
function runLeaseState(run, nowMs = Date.now(), leaseMs = RUN_LEASE_MS) {
  if (!run) return null;
  const heartbeat_at = run.heartbeat_at ?? run.created_at ?? null;
  const beatMs = heartbeat_at ? Date.parse(heartbeat_at) : NaN;
  const expired = run.status === 'running' && Number.isFinite(beatMs) && nowMs - beatMs > leaseMs;
  return { status: expired ? 'truncated' : run.status, expired, phase: run.phase ?? null, heartbeat_at };
}

// Al recuperar un run, lo que no llegó a terminar no se queda en `queued` (que se leería como «0
// medido»): pasa a `truncated` con la causa y la fase alcanzada. Lo completado no se toca: es lo
// único que sí se midió.
function markStaleSources(states, phase) {
  const where = phase ? String(phase) : '—';
  return (states ?? []).map(state => (state && (state.status === 'queued' || state.status === 'running'))
    ? { ...state, status: 'truncated', warning: `Run interrumpido sin latido; se quedó en ${where} (esta fuente no llegó a medirse)` }
    : state);
}

// ¿La última pasada dejó fuentes sin medir? Solo se llama con un run `completed`, y un run completado
// deja cada fuente en `completed`, `failed` o `deferred`: la única cola posible es `deferred`. Sirve
// para no esperar las 6 h del intervalo cuando todavía queda cola (la pasada de fondo acotada aplaza, y
// la siguiente lectura retoma por lo aplazado, que va primero en `planRun`).
function hasPendingSources(sourcesJson) {
  try {
    return (JSON.parse(sourcesJson || '[]') || []).some(state => state?.status === 'deferred');
  } catch { return false; }
}

// Cierra los runs colgados. El UPDATE lleva `AND status='running'` para no pisar una pasada que se
// reanudó entre la lectura y la escritura: si ya no está en `running`, no se toca nada.
// Los cierres van en lotes (`db.batch`): cada lote es atómico y una sola pasada vacía la cola. Antes
// iba fila a fila y, con 231 colgados, eran 231 viajes dentro del presupuesto de 12 s de la pasada.
async function sweepStaleRuns(db, { nowMs = Date.now(), leaseMs = RUN_LEASE_MS, limit = RUN_SWEEP_LIMIT } = {}) {
  const stale = await d1RunRetry(() => db.prepare(
    `SELECT id,day,status,created_at,heartbeat_at,phase,sources FROM collection_runs
      WHERE org_id=? AND status='running' AND coalesce(heartbeat_at, created_at) < ?
      ORDER BY created_at ASC LIMIT ${limit}`)
    .bind(ORG, new Date(nowMs - leaseMs).toISOString()).all());
  const recovered = [];
  const statements = [];
  const completedAt = new Date(nowMs).toISOString();
  for (const row of stale?.results ?? []) {
    const lease = runLeaseState(row, nowMs, leaseMs);
    if (!lease?.expired) continue;
    let parsed = [];
    try { parsed = JSON.parse(row.sources) || []; } catch { parsed = []; }
    const sources = markStaleSources(parsed, lease.phase);
    // CUATRO huecos y CUATRO valores: el `AND status='running'` es literal en el SQL, no un quinto
    // parámetro. Atar un quinto (`'running'`) hacía que D1 rechazara el statement por aridad —«Wrong
    // number of parameter bindings»— y el sweep NO cerraba ninguna fila: se descubrió el 2026-12-07
    // con **0 filas `truncated` en 383 runs** y 233 colgadas. El fallo se lo tragaba el `catch` de
    // `runCollection` como un `run_lease_sweep_failed`; ahora la prueba comprueba la aridad.
    statements.push(db.prepare(
      "UPDATE collection_runs SET status=?, sources=?, completed_at=? WHERE id=? AND status='running'")
      .bind('truncated', JSON.stringify(sources), completedAt, row.id));
    recovered.push({ id: row.id, day: row.day ?? null, phase: lease.phase, sources, changed: null });
  }
  for (let i = 0; i < statements.length; i += RUN_SWEEP_BATCH) {
    const chunk = statements.slice(i, i + RUN_SWEEP_BATCH);
    try {
      const results = await d1RunRetry(() => db.batch(chunk));
      chunk.forEach((_, k) => { recovered[i + k].changed = results?.[k]?.meta?.changes ?? null; });
    } catch (error) {
      // Un lote que falla se declara y corta: lo ya cerrado queda cerrado (el UPDATE es idempotente) y
      // lo que falta se reintenta en la pasada siguiente. Nunca se traga en silencio como el bind roto.
      console.error(JSON.stringify({ event: 'run_sweep_batch_failed', closed: i, pending: statements.length - i, error: String(error?.message || error).slice(0, 200) }));
      break;
    }
  }
  return recovered;
}

// Fila del embudo por fuente. Un run en curso (o truncado) NO publica el 0 del estado inicial como si
// fuera una medición: publica «—» con la causa. Solo un run terminado publica su cifra, ceros incluidos.
function funnelSourceRow(row, post, lease) {
  if (!post) return { ...row, revisadas: null, run_status: null, fuente: undefined };
  if (post.status === 'completed') return { ...row, revisadas: post.accepted, run_status: 'completed', fuente: undefined };
  if (post.status === 'failed' || post.status === 'deferred') {
    return { ...row, revisadas: null, run_status: post.status, fuente: post.warning || undefined };
  }
  const expired = Boolean(lease?.expired) || lease?.status === 'truncated';
  return {
    ...row, revisadas: null,
    run_status: expired ? 'truncated' : 'running',
    fuente: expired
      ? `Run interrumpido sin latido; se quedó en ${lease?.phase ?? '—'} (esta fuente no llegó a medirse)`
      : 'Run en curso: esta fuente todavía no se ha medido',
  };
}

async function runCollection(env, force = false, opts = {}) {
  // La clave de Himalayas (opcional) viaja a su extractor por esta variable: los extractores no reciben
  // `env` y la cuota del API depende de ella (medido el 2026-12-10: sin clave, 429 en la primera petición
  // desde el egreso del Worker, con Retry-After de ~11,6 h).
  himalayasApiKey = String(env?.HIMALAYAS_API_KEY ?? '').trim() || null;
  const db = env.DB;
  // Presupuesto de tiempo de ESTA pasada (0 = sin tope, como el `POST /api/collect`, que sí puede
  // durar los ~110 s que necesita el barrido completo).
  const requestedMs = Number(opts.timeBudgetMs);
  const timeBudgetMs = Number.isFinite(requestedMs) && requestedMs > 0 ? requestedMs : 0;
  const runDeadline = timeBudgetMs ? Date.now() + timeBudgetMs : 0;
  // Tope de fuentes de esta pasada (0 = sin tope, como el POST completo del cron).
  const maxSources = Number(opts.maxSources) > 0 ? Math.floor(Number(opts.maxSources)) : 0;
  await d1RunRetry(() => ensureSchema(db));
  const leaseMs = runLeaseMs(env);
  // Antes de decidir nada: cerrar lo colgado. Si no, su fila se queda `running` para siempre y el
  // guardián de «recogida en curso» deja de verla, así que nadie la cierra nunca.
  const recovered = await sweepStaleRuns(db, { leaseMs }).catch(error => {
    console.error(JSON.stringify({ event: 'run_lease_sweep_failed', error: String(error?.message || error).slice(0, 200) }));
    return [];
  });
  // Límites efectivos del guardián: los defectos del plan gratuito o los que traiga el entorno
  // (`WRITE_ALLOWANCE_MONTH`, `WRITE_ALLOWANCE_DAY`, `WRITE_GUARD_RATIO`). Ver `writeLimits`.
  const limits = writeLimits(env);
  // Guardián de cuota: con el mes (o el día) cerca del techo NO se recoge. `force` NO salta esta
  // puerta: las dos pasadas forzadas del 2026-10-26 son justo lo que cruzó el techo (94.177 →
  // 100.604) y dejó el sitio en pausa. Lo que no se recoge hoy se recoge en la siguiente pasada si
  // queda cuota; lo que no vuelve es el sitio servido a la alumna. La recogida es reanudable.
  const allowance = await readWriteAllowance(db, limits);
  if (!allowance.ok) {
    console.error(JSON.stringify({ event: 'collection_skipped_write_allowance', reason: allowance.reason, used: allowance.used, max: allowance.max }));
    // La causa se dice: «cuota del mes», «techo del día» y «día sin contabilizar» no son lo mismo y
    // se reanudan en momentos distintos (día 1, 00:00 UTC, o al sembrar el contador real).
    const note = allowance.reason === 'month'
      ? 'Recogida detenida por la cuota de escrituras del motor; se reanuda al reiniciarse la cuota (día 1 del mes). El catálogo ya recogido se sigue sirviendo.'
      : allowance.reason === 'day'
        ? 'Recogida detenida por el techo diario de escrituras; se reanuda a las 00:00 UTC. El catálogo ya recogido se sigue sirviendo.'
        : allowance.note || 'Recogida detenida: el registro de escrituras no cubre el día entero. Se reanuda a las 00:00 UTC o al sembrar el contador real de la plataforma.';
    return { skipped: true, reason: 'write_allowance', write_allowance: allowance, note };
  }
  // Forma de escritura: se migra a la forma barata ANTES de recoger, porque es lo que abarata todo lo
  // demás, y se cobra al mismo registro de cuota. Una o dos tablas por pasada; lo que no quepa, sigue.
  const migration = await migrateWriteShape(db, allowance, limits);
  const last = await d1RunRetry(() => db.prepare(
    "SELECT id,status,completed_at,sources FROM collection_runs WHERE org_id=? AND status='completed' ORDER BY created_at DESC LIMIT 1"
  ).bind(ORG).first());
  if (!force && last?.completed_at) {
    const age = Date.now() - Date.parse(last.completed_at);
    // Una pasada que se aplazó a sí misma no cuenta como «recogida hecha»: si se esperara el
    // intervalo de 6 h, lo aplazado aguantaría medio día. Sin nada pendiente, sí se espera.
    if (Number.isFinite(age) && age < COLLECTION_INTERVAL_MS && !hasPendingSources(last?.sources)) return { skipped: true, last_run: last };
    // Y una pasada de fondo no se repite dentro de su suelo: siempre deja cola, así que sin esto cada
    // lectura abriría una pasada y pagaría sus escrituras.
    if (timeBudgetMs && Number.isFinite(age) && age < BACKGROUND_MIN_GAP_MS) return { skipped: true, last_run: last, reason: 'background_gap' };
  }
  // Una recogida en curso (lecturas simultáneas) no se duplica, tampoco con `force` (`POST /api/collect`):
  // el criterio es el LEASE, no la edad. Un run que late sigue bloqueando aunque lleve una hora, y uno
  // que dejó de latir ya se cerró arriba.
  const inFlight = await d1RunRetry(() => db.prepare("SELECT id,created_at,heartbeat_at FROM collection_runs WHERE org_id=? AND status='running' ORDER BY created_at DESC LIMIT 1")
    .bind(ORG).first());
  if (inFlight && runLeaseState(inFlight, Date.now(), leaseMs)?.status === 'running') return { skipped: true, in_flight: inFlight.id };
  const runId = 'run-' + crypto.randomUUID();
  const day = dayKey();
  // INYECCIÓN DE FALLOS, SOLO PARA PRUEBAS (`INJECT_429_SOURCES`, `INJECT_429_ATTEMPTS`,
  // `INJECT_FAIL_SOURCES`). No existe en producción: sin esas variables el motor se comporta igual que
  // siempre. Vive AQUÍ, dentro del camino real, para que la prueba de extremo a extremo contra el motor
  // despachado ejercite el mismo código que el cron: las fuentes inyectadas caen como un portal que
  // responde 429 y el resto del run (segunda vuelta, cobertura, estado) no sabe que es una prueba.
  const injectList = value => String(value ?? '').split(',').map(s => s.trim()).filter(Boolean);
  const injectFail = new Set(injectList(env.INJECT_FAIL_SOURCES));
  const inject429 = new Map(injectList(env.INJECT_429_SOURCES).map(code => [code, Math.max(1, Number(env.INJECT_429_ATTEMPTS) || 1)]));
  const injectedTries = new Map();
  // El audit de slugs NO corre dentro de la recogida: con 17 fuentes, audit (10 fetches)
  // + ingest supera el presupuesto de subrequests por invocación y las fuentes de la
  // cola quedan cortadas (2026-10-15: 9/17 completadas y 8 con 'Too many subrequests').
  // Vive en /api/audit (invocación propia, budget entero; ?force=1 rerun) y, cuando
  // se deploye el cron, tendrá su propio trigger; ensureDaySlugAudit queda para ese uso.
  const slugAudit = null;
  // `cualificadas: null` y no 0: una fuente que no llega a correr no ha medido «ninguna oferta buena»,
  // simplemente no lo sabemos. La pasada la rellena al terminar la fuente.
  // Catálogo de ESTA pasada: `?scope=free` ejecuta solo las gratuitas (mismo planificador, mismo
  // presupuesto); sin scope, todas. El estado del run se siembra con las que de verdad se van a intentar.
  const catalog = sourcesForScope(opts.scope);
  const states = catalog.map(s => ({ code: s.code, name: s.name, status: 'queued', fetched: 0, accepted: 0, cualificadas: null }));
  resetExtractFiltered();
  resetSourceNotes();
  // Claim atómico de la pasada: si otra invocación ganó la carrera entre la lectura de `inFlight` y
  // esta escritura, el INSERT no añade fila y esta pasada se declara omitida en vez de duplicar el
  // barrido. El WHERE solo considera en curso un run con latido dentro del lease.
  const leaseCutoff = new Date(Date.now() - leaseMs).toISOString().replace('Z', '+00:00');
  const claim = await d1RunRetry(() => db.prepare(
    "INSERT INTO collection_runs (id,org_id,day,status,sources,created_at,heartbeat_at,phase) SELECT ?,?,?,?,?,?,?,? WHERE NOT EXISTS (SELECT 1 FROM collection_runs WHERE org_id=? AND status='running' AND COALESCE(heartbeat_at,created_at)>=?)"
  ).bind(runId, ORG, day, 'running', JSON.stringify(states), now(), now(), 'plan', ORG, leaseCutoff).run());
  if (!rowsWritten(claim)) {
    const current = await d1RunRetry(() => db.prepare("SELECT id FROM collection_runs WHERE org_id=? AND status='running' ORDER BY created_at DESC LIMIT 1")
      .bind(ORG).first()).catch(() => null);
    // Si la fila en curso es la nuestra, el INSERT sí entró y solo se perdió su respuesta: se sigue.
    if (current?.id !== runId) return { skipped: true, in_flight: current?.id ?? null };
  }
  const setState = (code, patch) => { const s = states.find(x => x.code === code); if (s) Object.assign(s, patch); };
  // Latido: dos columnas de la propia fila del run, una escritura por fase. No puede tumbar la
  // recogida (si falla, se anota y se sigue: el lease solo caduca si de verdad no hay latido).
  let beats = 0;
  const beat = async phase => {
    beats += 1;
    await db.prepare('UPDATE collection_runs SET heartbeat_at=?, phase=? WHERE id=? AND status=?')
      .bind(now(), phase, runId, 'running').run()
      .catch(error => console.error(JSON.stringify({ event: 'run_heartbeat_failed', phase, error: String(error?.message || error).slice(0, 160) })));
  };

  // El tope de subrequests por invocación es del Worker, no una decisión de producto: no se recorta
  // cuántas ofertas se traen, se reparte el presupuesto y lo que NO cabe se APLAZA declarándolo en el
  // estado del run (antes esas fuentes fallaban con «Too many subrequests»). El punto de partida es
  // lo aplazado en la pasada anterior (lo que no se llegó a medir) y, tras eso, la rotación del día.
  // Presupuesto de subrequests de esta pasada: el techo sale del plan (`SUBREQUEST_LIMIT`) y el
  // presupuesto del motor (`MAX_SUBREQUESTS`) nunca lo supera. Con Workers Paid caben las 16 fuentes
  // en una pasada; con el plan gratuito se aplazan las que no entran y la siguiente abre por ellas.
  const subLimits = subrequestLimits(env);
  // Pasadas ya cerradas hoy: es lo que hace avanzar la cabecera del plan (ver `planRun`).
  const closed = await d1RunRetry(() => db.prepare("SELECT count(*) AS n FROM collection_runs WHERE org_id=? AND day=? AND status='completed'")
    .bind(ORG, day).first());
  const { budget, ordered, resumed } = planRun(catalog, last?.sources, day, subLimits.max, subLimits.ceiling, { pass: closed?.n ?? 0, step: maxSources || 1 });
  // Día de la pasada fijado una vez: la rotación de términos que se declara abajo es la MISMA que
  // piden los extractores, aunque la invocación cruce la medianoche.
  const termDay = new Date(`${day}T00:00:00Z`);
  let spent = 0;
  // Filas escritas por esta pasada para el registro de cuota: los lotes de ingesta y, si tocó,
  // la reconstrucción de tablas de la forma barata.
  let wrote = migration.writes;
  let started = 0;
  // Una sola definición de «medir una fuente»: la primera vuelta y la segunda (el reintento de lo que
  // cayó por un fallo transitorio) tienen que hacer EXACTAMENTE lo mismo. Con dos copias, la cobertura
  // dependería del camino por el que se midió y el reintento dejaría de ser una medición comparable.
  const measureSource = async source => {
    // Rotación declarada ANTES de ejecutar: se ve qué términos se pidieron (y cuántos por familia)
    // aunque la fuente acabe caída, que es lo que permite medir su rendimiento en la pasada siguiente.
    const declared = declaredTerms(source, termDay);
    if (declared) setState(source.code, { terms: declared });
    try {
      setState(source.code, { status: 'running' });
      // La fase es lo que permite decir «se quedó en esta fuente» si la invocación muere aquí.
      await beat(`fuente:${source.code}`);
      // Fallo inyectado (solo pruebas): mismo mensaje que un 429 de verdad, así que `isTransientFailure`
      // lo trata igual y la segunda vuelta lo recoge como recogería al portal real.
      const tries = (injectedTries.get(source.code) ?? 0) + 1;
      injectedTries.set(source.code, tries);
      if (injectFail.has(source.code)) throw new Error(`HTTP 429 (inyectado: fallo persistente en ${source.code})`);
      if (inject429.has(source.code) && tries <= inject429.get(source.code)) throw new Error(`HTTP 429 (inyectado: intento ${tries} de ${inject429.get(source.code)} en ${source.code})`);
      // Ingest diferenciada (optimización D1 2026-10-14 + refresco condicional):
      // los external_ids con el mismo content_hash del run anterior no reescriben
      // evidencia ni duplicados; y de cada uno traemos la vigencia vigente del
      // catálogo para decidir en el camino barato si toca refrescar o seguir 0-coste.
      const known = new Map(); // `${external_id}|${content_hash}` → expires_at (ms)
      // Las lecturas y el lote de ingesta van con `d1SourceRetry`: la ventana de recursos de D1 es de 10 s
      // y el 2026-12-17 seis fuentes cayeron con «D1 DB is overloaded» sin esperar a la ventana siguiente.
      const conocidas = await d1SourceRetry(() => db.prepare(
        `SELECT r.external_id AS external_id, r.content_hash AS content_hash, c.expires_at AS expires_at
           FROM raw_items r
           JOIN job_postings p ON p.org_id=r.org_id AND p.source=r.source AND p.external_id=r.external_id
           JOIN jobs j ON j.org_id=p.org_id AND j.posting_id=p.id
           LEFT JOIN catalog_entries c ON c.org_id=j.org_id AND c.job_id=j.id
          WHERE r.org_id=? AND r.source=?`)
        .bind(ORG, source.code).all());
      for (const row of (conocidas?.results ?? [])) {
        known.set(`${row.external_id}|${row.content_hash}`, row.expires_at ? Date.parse(row.expires_at) : NaN);
      }
      // Qué fichas YA tienen cuerpo guardado. Solo lo necesitan las fuentes con `hashBody` (Jobgether):
      // su listado nunca trae descripción, así que el filtro `!raw.description` del extractor es siempre
      // cierto y el presupuesto de detalle (`detailBudget`) se gastaba pasada tras pasada en las mismas
      // fichas más recientes. Medido el 2026-12-08: 445 fichas guardadas y solo 19 con cuerpo, 8
      // cualificadas por pasada. Con esta lista, los 8 detalles van a fichas nuevas.
      let knownBodies = null;
      // El mismo consulta trae el TEXTO del cuerpo: `knownBodies` evita volver a pedir el detalle y
      // `knownBodyText` se lo devuelve a la ficha de esta pasada, para que el gate de idioma pueda
      // aprobarla con el cuerpo que ya está en la base (2026-12-10: 180 fichas aceptadas, 0 cualificadas).
      let knownBodyText = null;
      if (source.hashBody) {
        const conCuerpo = await d1SourceRetry(() => db.prepare(
          "SELECT external_id, json_extract(payload,'$.raw.description') AS body FROM raw_items WHERE org_id=? AND source=? AND json_extract(payload,'$.raw.description') IS NOT NULL")
          .bind(ORG, source.code).all());
        const filas = conCuerpo?.results ?? [];
        knownBodies = new Set(filas.map(row => row.external_id));
        knownBodyText = new Map(filas.filter(row => row.body).map(row => [row.external_id, row.body]));
      }
      const candidates = await EXTRACTORS[source.kind]({ ...source, knownBodies, knownBodyText });
      // Filas que la regla nueva rescata en esta fuente y en esta pasada (título ES + cuerpo EN).
      const idioma = { titulo_es_cuerpo_en: countTitleEsBodyEn(candidates) };
      // Y dónde se reconoció el perfil en cada fila: título, cuerpo o ninguno.
      const rol = countRoleMatches(candidates);
      // Y cuántas de esas filas sirven de verdad para la alumna (gates de la superficie, medidos aquí
      // y no en la lectura: así el panel puede decir qué fuente DA ofertas sin escanear el catálogo).
      const cualificadas = countQualified(candidates);
      // Cuántas fichas de la tanda pasan SOLO el gate de idioma. Sin este contador, `cualificadas`
      // mezcla idioma, rol, mercado y frescura y no se puede responder «cuántas caen por el idioma».
      const idioma_ok = countLanguageOk(candidates);
      let accepted = 0;
      // Desglose del paso crudo → catálogo de ESTA fuente en ESTA pasada: va en el estado del run y
      // `/api/status` lo publica por fuente. Una fuente que no corre no tiene desglose (null), no ceros.
      const ingest = ingestTally();
      for (let i = 0; i < candidates.length; i += 50) {
        wrote += await ingestBatch(db, source, candidates.slice(i, i + 50), known, ingest);
        accepted += Math.min(50, candidates.length - i);
        setState(source.code, { fetched: accepted, accepted });
      }
      // `note` es lo que la fuente declara que NO llegó a mirar (corte por tiempo o por su propio
      // tope de peticiones): va en el estado del run para que una cifra baja no se lea como «no había».
      setState(source.code, { status: 'completed', fetched: candidates.length, accepted: candidates.length, cualificadas, filtered: filteredOf(source.code), filtered_by_reason: filteredByReasonOf(source.code), ingest: closeIngest(ingest), idioma, idioma_ok, rol, ...(noteOf(source.code) ? { note: noteOf(source.code) } : {}) });
      return true;
    } catch (error) {
      setState(source.code, { status: 'failed', warning: String(error.message || error).slice(0, 300) });
      return false;
    }
  };
  for (const source of ordered) {
    // Corte por tiempo o por número de fuentes ANTES de empezar: lo que no se empezó se aplaza CON su
    // causa. Dejar que la plataforma mate la invocación deja el run `running` y la fuente sin medir ni
    // declarar; y sin tope de fuentes, la primera lenta se comía la pasada entera.
    if (maxSources && started >= maxSources) {
      setState(source.code, { status: 'deferred', warning: `Aplazada: esta pasada de fondo mide ${maxSources} fuente(s) por lectura (la retoma la siguiente)` });
      continue;
    }
    if (runDeadline && Date.now() >= runDeadline) {
      setState(source.code, { status: 'deferred', warning: `Aplazada: no cabe en los ${Math.round(timeBudgetMs / 1000)} s de una pasada de fondo (la retoma la siguiente lectura)` });
      continue;
    }
    started += 1;
    const cost = fetchCost(source);
    if (spent + cost > budget) {
      setState(source.code, { status: 'deferred', warning: `Aplazada: no cabe en el presupuesto de ${budget} peticiones de esta ejecución (abre la siguiente pasada)` });
      continue;
    }
    spent += cost;
    await measureSource(source);
  }
  // SEGUNDA VUELTA: lo que cayó por un fallo transitorio se vuelve a medir UNA vez, aquí, con la pasada
  // ya avanzada. Solo en las pasadas completas: la de fondo (`timeBudgetMs`) mide 2 fuentes a propósito
  // y aplaza el resto, así que no tiene margen para reintentos.
  const retried = [];
  const sinTiempo = [];
  const failedTransient = ordered.filter(source => {
    const state = states.find(x => x.code === source.code);
    return state?.status === 'failed' && !Number(state.accepted) && isTransientFailure(state.warning);
  });
  if (failedTransient.length && !timeBudgetMs) {
    await sleep(RETRY_PASS_PAUSE_MS);
    const retryStart = Date.now();
    for (const source of failedTransient) {
      const state = states.find(x => x.code === source.code);
      const cost = fetchCost(source);
      // Presupuesto de la segunda vuelta: ni se pasa del reloj ni del de peticiones. Lo que no entra se
      // queda `failed` con su causa, que es el estado honesto (no se convierte en cero ni en medido).
      if (Date.now() - retryStart >= RETRY_PASS_BUDGET_MS) {
        sinTiempo.push(source.code);
        setState(source.code, { warning: `${state.warning} · sin segunda vuelta: no cabe en los ${Math.round(RETRY_PASS_BUDGET_MS / 1000)} s del reintento` });
        continue;
      }
      if (spent + cost > budget) {
        sinTiempo.push(source.code);
        setState(source.code, { warning: `${state.warning} · sin segunda vuelta: no cabe en el presupuesto de ${budget} peticiones` });
        continue;
      }
      spent += cost;
      // Los contadores del descarte y el aviso son del INTENTO: se limpian antes de repetir para no
      // sumar dos veces la misma tanda. Lo escrito no se toca: por eso solo se reintenta `accepted = 0`.
      resetExtractFilteredFor(source.code);
      sourceNotes.delete(source.code);
      setNote(source.code, `Segunda vuelta: 1 término (la primera cayó con: ${String(state.warning ?? '').slice(0, 120)})`);
      setState(source.code, { status: 'queued', warning: undefined, fetched: 0, accepted: 0, cualificadas: null,
        filtered: undefined, filtered_by_reason: undefined, ingest: undefined, idioma: undefined, idioma_ok: undefined, rol: undefined, note: undefined });
      const recuperada = await measureSource({ ...source, termsPerRun: 1 });
      // La fila del run tiene que poder contar que el reintento se hizo y no bastó: sin esta marca, un
      // 429 de las dos vueltas se lee igual que un fallo que nunca se reintentó.
      if (!recuperada) {
        const caida = states.find(x => x.code === source.code);
        if (caida?.warning) setState(source.code, { warning: `${caida.warning} · segunda vuelta intentada` });
      }
      retried.push({ code: source.code, ok: recuperada });
    }
  }
  // La fase final dice QUÉ clase de pasada fue: una de fondo mide 2 fuentes a propósito y no puede
  // sostener la tasa del catálogo (ver `isBackgroundRun`). Antes las dos cerraban en `done` y el embudo
  // no podía distinguirlas sin adivinar por los aplazamientos.
  await d1RunRetry(() => db.prepare('UPDATE collection_runs SET status=?, sources=?, completed_at=?, phase=? WHERE id=?')
    .bind('completed', JSON.stringify(states), now(), timeBudgetMs ? 'done:background' : 'done', runId).run());
  // Se anota la cuota del mes con lo que escribió esta pasada: los lotes de ingesta, su fila de run
  // y la fila final, más la propia fila del registro (que también es una fila escrita).
  const charged = await chargeWrites(env.DB, wrote + 3 + beats);
  // El resultado del audit diario (corrido al principio de este run) viaja en la respuesta:
  // si un slug cambió, el operador lo ve renamed/gone antes de que el extractor falle.
  // `resumed` deja en la respuesta qué fuentes abrieron esta pasada, para que el recurso se vea sin
  // leer la tabla. `budget` es el presupuesto real de subrequests que quedó para fetch.
  // El umbral se comprueba en CADA pasada, no en la lectura: si una regresión deja el porcentaje en el
  // 80 % o por debajo, queda en el log con nombre de evento y viaja en la respuesta del run.
  const fuentes = sourcesThreshold(states);
  if (fuentes.warning) console.error(JSON.stringify({ event: 'fuentes_bajo_umbral', ...fuentes }));
  // Cobertura de la pasada: lo que quedó sin medir se declara en el log con nombre y motivo. Es la
  // cifra que el propietario pide al 100 % (2026-12-08: 27 de 30 y el porcentaje publicado sobre 27)
  // y la que el cron tiene que dejar en cero con la segunda vuelta.
  const sinMedir = states.filter(s => s.status !== 'completed').map(s => s.code);
  if (!timeBudgetMs && sinMedir.length) console.error(JSON.stringify({ event: 'pasada_sin_cobertura_completa', run_id: runId, sin_medir: sinMedir }));
  const discards = states.reduce((totals, state) => {
    for (const [reason, n] of Object.entries(state.filtered_by_reason ?? {})) totals[reason] = (totals[reason] ?? 0) + n;
    return totals;
  }, {});
  return { run_id: runId, budget, resumed, sources: states, writes: charged, discards, fuentes,
    // Qué fuentes se reintentaron al final y cuántas se recuperaron: sin esto, «se midió todo» no dice
    // si fue a la primera o a la segunda, que es lo que mide si un portal está limitando por IP.
    segunda_vuelta: {
      pausa_ms: failedTransient.length && !timeBudgetMs ? RETRY_PASS_PAUSE_MS : 0,
      presupuesto_ms: RETRY_PASS_BUDGET_MS,
      intentadas: retried.map(r => r.code),
      recuperadas: retried.filter(r => r.ok).map(r => r.code),
      sin_tiempo: sinTiempo,
    },
    // Presupuesto de subrequests con el que corrió la pasada y qué fuentes no entraron (declarado,
    // no convertido en un vacío): es lo que se compara entre plan gratuito y de pago.
    subrequests: { ...subLimits, spent, deferred: states.filter(s => s.status === 'deferred').map(s => s.code) },
    // Estado de la forma de escritura: qué tablas se reconstruyeron en esta pasada y cuáles siguen
    // pendientes (con `null` = esquema no legible, que no es lo mismo que «todo migrado»).
    write_shape: { rebuilt: migration.rebuilt, pending: migration.pending, legacy: migration.legacy, writes: migration.writes },
    write_allowance: { ...allowance, charged }, ...(slugAudit ? { slug_audit: slugAudit } : {}) };
}

// ------ paso de una fila por la ingesta: crudo → catálogo, con su motivo ------
// Cada fila que entrega un conector toma EXACTAMENTE un camino, y el camino se cuenta. Sin esto,
// `/api/status` publica cuántas trajo cada fuente y cuántas pasaron el filtro de rol, pero el resto
// desaparece: medido el 2026-12-05, 36.053 filas crudas frente a 8.476 en el catálogo (76 % sin
// motivo escrito). Los cuatro motivos son excluyentes por construcción:
//   · rechazado — sin título o sin enlace: no hay oferta verificable;
//   · nuevo     — desconocida para esta fuente: alta en el catálogo (nace en `draft`);
//   · duplicado — conocida y con vigencia fresca: camino barato, 0 escrituras;
//   · caducado  — conocida pero vencida (o con vigencia ilegible): se refresca la vigencia.
// `pendiente` es el RESTO (ingerido − los cuatro): si un `continue` nuevo no cuenta su fila, deja de
// ser 0 y el panel lo enseña, en vez de perderla en silencio.
function ingestTally() {
  return { ingerido: 0, duplicado: 0, caducado: 0, rechazado: 0, nuevo: 0, pendiente: 0, rechazado_por: {} };
}
// El rechazo lleva MOTIVO: «sin título» se arregla en el extractor y «sin enlace» en el conector (o en
// la fuente, como el `url: ""` de FreeHire). Un rechazo sin causa no se queda en el aire: va a
// `sin_motivo`, que si aparece es un camino que hay que arreglar.
function rejectReason(payload) {
  if (!payload?.title) return 'sin_titulo';
  if (!payload?.url) return 'sin_enlace';
  return null;
}
function countIngest(tally, step, reason = null) {
  tally.ingerido += 1;
  if (step in tally) tally[step] += 1;
  if (step === 'rechazado') {
    const key = reason ?? 'sin_motivo';
    tally.rechazado_por[key] = (tally.rechazado_por[key] ?? 0) + 1;
  }
  return tally;
}
function closeIngest(tally) {
  // Resta, no acumulador: cerrar dos veces da el mismo resto.
  return { ...tally, rechazado_por: { ...tally.rechazado_por },
    pendiente: tally.ingerido - (tally.duplicado + tally.caducado + tally.rechazado + tally.nuevo) };
}
function ingestStep(payload, externalId, contentHash, known, captured) {
  if (rejectReason(payload)) return 'rechazado';
  const key = `${externalId}|${contentHash}`;
  if (!known.has(key)) return 'nuevo';
  const expiry = known.get(key);
  // Fresca de verdad (por delante del margen de refresco) = camino barato; vencida o ilegible, refresco.
  return Number.isFinite(expiry) && expiry > Date.parse(captured) + REFRESH_AHEAD_MS ? 'duplicado' : 'caducado';
}

// `tally` (opcional) acumula el paso de cada fila; devolver el número de filas escritas se mantiene
// porque es lo que cobra el guardián de cuota.
async function ingestBatch(db, source, candidates, known, tally = null) {
  // Camino barato vs camino completo: la hash de contenido es de {titulo, empresa, url}.
  // Ya conocida (visto en raw_items de esta fuente): la evidencia raw es inmutable y
  // no se reinserta; los lotes D1 son transaccionales, así que existe todo lo demás
  // del run original. La vigencia del catálogo solo se refresca cuando la ventana
  // (10 días) queda por vencer (< REFRESH_AHEAD_MS): mientras esté fresca, 0 escritas.
  // Una edición real del anuncio cambia el hash y vuelve al camino completo
  // (raw nuevo + payload + tickets).
  const captured = now();
  const statements = [];
  for (const candidate of candidates) {
    const p = candidate.payload;
    // Sin título o enlace no hay oferta verificable y no se escribe nada; aun así se cuenta (rechazado),
    // que es justo el descarte que antes ocurría en silencio.
    // `hashBody` (solo fuentes cuyo API no publica descripción): la huella distingue «sin cuerpo» de «con
    // cuerpo», para que una ficha que ahora sí trae texto se re-evalúe en vez de quedarse de duplicada.
    const contentHash = p?.title && p?.url ? await sha256(JSON.stringify(contentHashPayload(source, p))) : null;
    const step = ingestStep(p, candidate.external_id, contentHash, known, captured);
    if (tally) countIngest(tally, step, step === 'rechazado' ? rejectReason(p) : null);
    if (step === 'rechazado' || step === 'duplicado') continue;
    const jobId = stableId('job', `${source.code}|${candidate.external_id}`);
    // Ya conocida pero vencida (o sin vigencia): solo se refresca la fila del catálogo (tabla + 2 índices).
    if (step === 'caducado') {
      statements.push(
        db.prepare(`INSERT INTO catalog_entries (org_id,job_id,first_seen_at,expires_at,source) VALUES (?,?,?,?,?)
          ON CONFLICT(org_id, job_id) DO UPDATE SET expires_at=excluded.expires_at, source=excluded.source`)
          .bind(ORG, jobId, captured, new Date(Date.parse(captured) + CATALOG_WINDOW_MS).toISOString().replace('Z', '+00:00'), source.code),
      );
      continue;
    }
    // Id determinista, como el del job: misma fuente + mismo anuncio + mismo contenido = misma fila,
    // así un reintento no duplica evidencia (la clave es lo que deduplica; el id solo la nombra).
    const rawId = stableId('raw', `${source.code}|${candidate.external_id}|${contentHash}`);
    const postingId = stableId('post', `${source.code}|${candidate.external_id}`);
    statements.push(
      db.prepare('INSERT OR IGNORE INTO raw_items (id,org_id,source,provider,external_id,content_hash,payload,captured_at) VALUES (?,?,?,?,?,?,?,?)')
        .bind(rawId, ORG, source.code, 'cloud-fetch-v1', candidate.external_id, contentHash, JSON.stringify(p), captured),
      // Conflicto por la clave primaria: el id ya deriva de fuente + id externo, así que no depende
      // del UNIQUE (que se conserva porque es el camino de lectura de la consulta de `known`).
      db.prepare(`INSERT INTO job_postings (id,org_id,raw_id,source,external_id,payload) VALUES (?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET raw_id=excluded.raw_id, payload=excluded.payload`)
        .bind(postingId, ORG, rawId, source.code, candidate.external_id, JSON.stringify(p)),
      db.prepare('INSERT OR IGNORE INTO jobs (id,org_id,posting_id) VALUES (?,?,?)').bind(jobId, ORG, postingId),
      db.prepare(`INSERT INTO catalog_entries (org_id,job_id,first_seen_at,expires_at,source) VALUES (?,?,?,?,?)
        ON CONFLICT(org_id, job_id) DO UPDATE SET expires_at=excluded.expires_at, source=excluded.source`)
        .bind(ORG, jobId, captured, new Date(Date.parse(captured) + CATALOG_WINDOW_MS).toISOString().replace('Z', '+00:00'), source.code),
      // El puntero nace seteado: sin esto el PATCH de revisión editorial no
      // encuentra la versión inicial (verificado en producción 2026-10-15, sesión 28).
      db.prepare('INSERT OR IGNORE INTO opportunities (id,org_id,job_id,current_version_id,editorial_status,opportunity_status,connection_type,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
        .bind('opp-' + jobId.slice(4), ORG, jobId, 'ver-' + jobId.slice(4) + '-1', 'draft', 'verifying', 'external_application', captured, captured),
      db.prepare(`INSERT OR IGNORE INTO opportunity_versions (id,org_id,opportunity_id,version,payload,created_by,created_at)
        VALUES (?,?,?,?,?,?,?)`)
        .bind('ver-' + jobId.slice(4) + '-1', ORG, 'opp-' + jobId.slice(4), 1,
          JSON.stringify({ title: p.title, company: p.company, location: p.location, url: p.url,
            salary: p.salary ?? null, posted_at: p.posted_at, application_type: 'unknown', next_step: { enabled: false } }),
          'cloud-collector-v1', captured),
    );
  }
  if (!statements.length) return 0;
  // El lote es idempotente (ids deterministas + INSERT OR IGNORE/ON CONFLICT): si D1 está sobrecargada
  // se repite con la misma firma de error; un error de SQL no se reintenta.
  const results = await d1SourceRetry(() => db.batch(statements));
  // Filas escritas de verdad (un `INSERT OR IGNORE` que no inserta escribe 0): es lo que se anota
  // en el registro de cuota del mes.
  return (Array.isArray(results) ? results : [results]).reduce((total, result) => total + rowsWritten(result), 0);
}

// ------ API de lectura ------
// Vocabulario canónico de clasificación: ESTA lista es la fuente de verdad desde que el motor cloud
// clasifica. `apps/web/lib/vocabulary.ts` la copia palabra por palabra (lo comprueba
// tests/admin-auth/parity.mjs) y `apps/api/career/vocabulary.py` es el backend Python anterior, con
// su propia taxonomía: no se mantiene sincronizado y no se usa aquí. Términos ya plegados (sin
// acentos) porque `hasWord` compara sobre texto plegado.
const ROLE_KEYWORDS = {
  closer: [
    'closer', 'closer de ventas', 'closer comercial', 'closer high ticket',
    'high ticket closer', 'high-ticket closer', 'closer high-ticket', 'closer de alto ticket', 'closer senior', 'closer b2c',
    'closer b2b', 'closer remoto', 'closer digital', 'closser', 'clouser', 'sales closer',
    'especialista en cierre', 'experto en cierre de ventas', 'cerrador de ventas',
    'cerrador comercial', 'cerrador high ticket', 'cerrador de ventas inmobiliarias',
    'cerradora de ventas', 'cerrador online', 'cerrador remoto', 'cerrador digital', 'cerradora online', 'cerradora remota', 'cerradora digital', 'comercial closer', 'vendedor consultivo',
    'asesor de ventas consultivas', 'venta consultiva', 'ventas consultivas',
    'consultative sales', 'solution selling', 'ventas complejas',
    'full-cycle sales', 'full cycle sales', 'end-to-end sales',
    'closing specialist', 'closing consultant', 'conversion specialist',
    'enrollment advisor', 'enrollment counselor', 'enrollment specialist',
    'enrollment consultant', 'admissions advisor', 'admissions associate',
    'admissions counselor', 'admissions officer', 'admissions consultant',
    'asesor de admisiones', 'asesora de admisiones', 'asesor/a de admisiones',
    'agente de admisiones', 'especialista de admisiones', 'ejecutivo de admisiones',
    'admisiones', 'asesor educativo', 'asesora educativa', 'consultor educativo',
    'orientador academico', 'orientadora academica', 'orientador educativo',
    'asesor de formacion', 'asesor comercial educativo', 'asesor de matricula',
    'ejecutivo de matricula', 'asesor de bootcamp', 'venta de formacion',
    'venta de cursos', 'venta de masters', 'venta de bootcamps',
    'student advisor', 'student enrollment advisor', 'student recruitment advisor',
    'programme advisor', 'program advisor', 'education advisor',
    'academic advisor', 'course advisor', 'bootcamp advisor',
    'patient advisor', 'patient coordinator', 'treatment coordinator',
    'treatment consultant', 'healthcare sales', 'medical sales advisor',
    'asesor de pacientes', 'cierre de matriculas', 'cierre de inscripciones',
    // Variantes con evidencia real (pasada de Workana 2026-10-26): un proyecto de
    // «Seguimiento y Cierre de Ventas por WhatsApp» quedaba sin perfil.
    'cierre de ventas', 'cierre comercial', 'cierre de negocios',
    // «Business Developer» es un puesto de cierre en el mercado de formación y SaaS (mismo trabajo
    // que un closer: llamada, propuesta, firma). Se escribe distinto de «Business Development
    // Manager» a propósito: hasWord exige palabra completa, así que el mando NO cae aquí.
    'business developer',
  ],
  setter: [
    'setter', 'appointment setter', 'sales setter', 'high-ticket setter',
    'high ticket setter', 'setter de ventas', 'setter comercial', 'setter digital',
    'setter b2b', 'setter b2c', 'setter closer', 'setter/closer', 'setter + closer',
    'appointment booker', 'appointment coordinator', 'agendador de citas',
    'agendadora de citas', 'generador de citas', 'concertador de citas',
    'concertador comercial', 'captador de citas', 'captador de leads',
    'cualificador de leads', 'calificador de leads', 'lead qualifier',
    'lead qualification specialist', 'sales appointment setter',
    'business appointment setter', 'teleconcertador',
    'lead generation specialist', 'lead generation',
    'especialista en generacion de leads', 'especialista en prospeccion',
    // ADR/BDR: abren y cualifican la reunión, no cierran. 'bdr' estaba solo en la familia sdr, que
    // se evaluaba DESPUÉS: el título acababa en un cajón donde el perfil se lee mal. Aquí manda el
    // orden (setter va antes que sdr) y la sigla suelta no se traga nada: hasWord exige frontera,
    // así que «Madrid» no es un ADR.
    // Las dos formas largas van por separado a propósito: un «development representative» a secas
    // se tragaría «Sales Development Representative», que es su propia familia (sdr).
    'adr', 'bdr', 'account development representative', 'business development representative',
  ],
  cold_caller: [
    // «Teleoperador» es su propia familia, no un setter: llama para vender, no para agendar citas.
    // Estaba solo como 'teleoperador comercial' dentro de setter, donde la mitad del vocabulario
    // del puesto no caía (64 anuncios con «teleoperador» quedaron sin perfil).
    'teleoperador', 'teleoperadora', 'teleoperador/a', 'teleoperadora/o',
    'teleoperador comercial', 'teleoperadora comercial', 'teleoperador/a comercial',
    'televenta', 'televentas', 'operador telefonico', 'operadora telefonica',
    'cold caller', 'cold calling', 'llamadas en frio',
    'prospector telefonico', 'prospectora telefonica', 'prospeccion telefonica',
  ],
  // Puestos de mando (decisión del propietario, 2026-11-18): dirigen un equipo comercial, así que
  // son un perfil PROPIO. No se etiquetan como «Ejecutivo comercial» aunque el anuncio diga
  // «sales»: la alumna que busca mando ve mando, y la que busca venta no lo recibe mezclado.
  // Se evalúa antes que account_executive: «Jefe de equipo comercial» contiene «comercial».
  management: [
    'sales manager', 'manager of sales', 'sales team manager', 'sales team lead', 'team lead sales',
    'head of sales', 'head of business development', 'head of revenue',
    'sales director', 'director of sales', 'director of business development',
    'vp of sales', 'vp sales', 'vice president of sales', 'chief revenue officer', 'chief sales officer',
    'jefe de ventas', 'jefa de ventas', 'jefe comercial', 'jefa comercial',
    'jefe de equipo comercial', 'jefa de equipo comercial',
    'responsable de ventas', 'responsable comercial', 'responsable de equipo comercial',
    'responsable de equipos comerciales', 'responsable de desarrollo de negocio',
    'director de ventas', 'directora de ventas', 'director comercial', 'directora comercial',
    'director de desarrollo de negocio', 'directora de desarrollo de negocio',
    'director de business development', 'directora de business development',
    'gerente de ventas', 'gerente comercial', 'gerente regional de ventas',
    'supervisor de ventas', 'supervisora de ventas', 'supervisor comercial', 'supervisora comercial',
    'lider de ventas', 'lider comercial', 'lider de equipo comercial',
    'vicepresidente de ventas', 'vicepresidenta de ventas',
  ],
  account_executive: [
    'account executive', 'ejecutivo de cuentas', 'ejecutiva de cuentas',
    'account manager', 'sales executive', 'sales consultant', 'sales advisor',
    'sales specialist', 'sales representative', 'commercial advisor',
    'commercial executive', 'business development executive',
    'ejecutivo comercial', 'ejecutiva comercial', 'ejecutivo de ventas',
    // «Ejecutivo(a) Comercial» (Workana 2026-10-26): la forma con (a) no estaba y se perdía.
    'ejecutivo(a) comercial', 'ejecutiva(o) comercial',
    'ejecutiva de ventas', 'asesor comercial', 'asesora comercial',
    'asesor/a comercial', 'asesor comercial senior', 'representante comercial',
    'representante de ventas', 'representante de ventas senior', 'agente comercial',
    'agente de ventas', 'gestor comercial', 'gestora comercial', 'gestor de ventas',
    'especialista comercial', 'profesional de ventas', 'tecnico comercial',
    'tecnica comercial', 'televendedor', 'televendedora', 'televentas',
    'telemarketing', 'ventas telefonicas', 'ventas por videollamada',
    'consultor comercial', 'consultora comercial', 'consultor de ventas',
    'asesor de ventas', 'asesora de ventas',
    // Variantes con barra del mercado español, plegadas con evidencia del slug
    // asesor-de-ventas (sesión 22): 17/48 anuncios comerciales reales quedaban
    // sin familia porque las variantes no existían (('Asesor/a de Ventas',
    // 'Asesor/a Inmobiliario/a', 'AGENTE INMOBILIARIO/A', 'Vendedor/a').
    // La familia closer NO se pliega: 'asesor de ventas consultivas' sigue
    // ganando por orden de evaluación, y plegar el AE liso diluiría el cierre puro.
    'asesor/a de ventas',
    'asesor inmobiliario', 'asesor/a inmobiliario', 'asesor/a inmobiliario/a',
    'asesores inmobiliarios', 'agente inmobiliario', 'agentes inmobiliarios',
    'agente inmobiliario/a', 'vendedor', 'vendedora', 'vendedor/a',
    'asesor de programas', 'asesor de cursos', 'asesor de masters',
    // «Comercial» a secas es el título más repetido del mercado español («Comercial Junior»,
    // «Comercial telefónico») y no estaba: 633 anuncios retirados por «sin perfil comercial»
    // lo mencionan. Va en el ejecutivo comercial, que es la familia genérica de venta.
    'comercial', 'comercial telefonico', 'comercial telefonica', 'comercial presencial',
    'comercial digital', 'comercial online', 'inside sales',
    'inside sales representative', 'inside sales specialist',
    'inbound sales representative', 'outbound sales representative',
    'business development manager',
    'sales account executive', 'senior sales executive', 'remote sales consultant',
    'high-ticket sales consultant', 'high ticket sales consultant',
    // Rescates medidos (2026-11-18): títulos de venta real que se quedaban sin familia al exigir
    // señal comercial en el título, por la forma con barra o por faltar la variante.
    'ejecutivo/a de ventas', 'dependiente', 'dependienta', 'dependiente/a',
    'agente de seguros', 'mediador de seguros', 'mediadora de seguros',
    'desarrollo de negocio', 'desarrollo de negocios', 'captacion de leads',
    'sales partner', 'field sales', 'consultor de vendas',
    'executivo de vendas', 'gerente de contas', 'kae',
  ],
  sdr: ['sdr', 'sales development', 'sales development representative'],
};
// Señal fuerte de mercado España: la palabra España/país/ciudad explícita o 'remoto' en español.
// No se usa 'es' ni 'europe' como hints sueltos (subcadenas triviales y demasiados falsos positivos);
// una oferta sin señal ES explícita NO se presenta como España (exposición honesta del mercado).
const ES_HINTS = ['españa', 'spain', 'madrid', 'barcelona', 'valencia', 'sevilla', 'málaga', 'malaga', 'bilbao', 'zaragoza', 'remoto', 'europa'];
const NON_ES_HINTS = ['florida', 'texas', 'california', 'new york', 'london', 'londres', 'oklahoma', 'mississippi', 'georgia', 'st. petersburg', 'atlanta', 'nashville', 'dallas', 'okc'];
// Municipios (8.132), provincias y comunidades de España (INE, vía Code for Spain).
// Se compara por SEGMENTO exacto de la ubicación y nunca por subcadena: «Uña» se
// pliega a «una» y esa subcadena está en cualquier frase en español.
const ES_PLACES = `a arnoia
a bana
a bola
a caniza
a capela
a coruna
a estrada
a fonsagrada
a guarda
a gudina
a illa de arousa
a lama
a laracha
a merca
a mezquita
a pastoriza
a peroxa
a pobra de trives
a pobra do brollon
a pobra do caraminal
a pontenova
a rua
a teixeira
a veiga
ababuj
abades
abadia
abadin
abadino
abaigar
abajas
abalos
abaltzisketa
abanades
abanilla
abanto
abanto y ciervana-abanto zierbena
abaran
abarca de campos
abartzuza
abarzuza
abaurrea alta
abaurrea baja
abaurregaina
abaurrepea
abegondo
abejar
abejuela
abella de la conca
abengibre
abenojar
aberin
abertura
abezames
abia de la obispalia
abia de las torres
abiego
abizanda
abla
ablanque
ablitas
abrera
abrucena
abusejo
acebeda, la
acebedo
acebo
acebron, el
acedera
acehuche
aceituna
acered
aceuchal
adahuesca
adalia
adamuz
adanero
adeje
ademuz
adios
adobes
ador
adra
adrada de haza
adrada de piron
adrada, la
adradas
adrados
aduna
agaete
agallas
ager
agoitz
agolada
agon
agoncillo
agost
agramunt
agreda
agres
agron
aguadulce
aguaron
aguas candidas
aguasal
aguaton
aguaviva
agudo
aguero
aguilafuente
aguilar de bureba
aguilar de campoo
aguilar de campos
aguilar de codes
aguilar de la frontera
aguilar de segarra
aguilar del alfambra
aguilar del rio alhama
aguilas
aguilon
aguimes
agullana
agullent
agulo
agurain
ahigal
ahigal de los aceiteros
ahigal de villarino
ahillones
aia
aiara
aibar
aiegi
aielo de malferit
aielo de rugat
aiguafreda
aiguamurcia
aiguaviva
aigues
ain
ainsa-sobrarbe
ainzon
aisa
aitona
aizarnazabal
ajalvir
ajamil de cameros
ajangiz
ajofrin
alacant
alacon
aladren
alaejos
alagon
alagon del rio
alaior
alajar
alajero
alameda
alameda de gardon, la
alameda de la sagra
alameda del valle
alamedilla
alamedilla, la
alamillo
alaminos
alamo, el
alamus, els
alange
alanis
alaquas
alar del rey
alaraz
alarba
alarcon
alarilla
alaro
alas i cerc
alatoz
alava
alba
alba de cerrato
alba de tormes
alba de yeltes
albacete
albages, l'
albaida
albaida del aljarafe
albal
albala
albaladejo
albaladejo del cuende
albalat de la ribera
albalat dels sorells
albalat dels tarongers
albalate de cinca
albalate de las nogueras
albalate de zorita
albalate del arzobispo
albalatillo
albanchez
albanchez de magina
albanya
albares
albarracin
albarreal de tajo
albatana
albatarrec
albatera
albelda
albelda de iregua
albendea
albendiego
albentosa
alberca de zancara, la
alberca, la
albergueria de arganan, la
alberic
alberite
alberite de san juan
albero alto
albero bajo
alberuela de tubo
albesa
albeta
albi, l'
albillos
albinyana
albiol, l'
albiztur
albocasser
alboloduy
albolote
albondon
albons
alborache
alboraia
alboraya
alborea
alborge
albornos
albox
albudeite
albuera, la
albuixech
albunan
albunol
albunuelas
alburquerque
alcabon
alcadozo
alcaine
alcala de ebro
alcala de guadaira
alcala de gurrea
alcala de henares
alcala de la selva
alcala de la vega
alcala de los gazules
alcala de moncayo
alcala de xivert
alcala del jucar
alcala del obispo
alcala del rio
alcala del valle
alcala la real
alcalali
alcampell
alcanadre
alcanar
alcanices
alcaniz
alcanizo
alcano
alcantara
alcantarilla
alcantera de xuquer
alcantud
alcaracejos
alcaraz
alcarras
alcasser
alcaucin
alcaudete
alcaudete de la jara
alcazar de san juan
alcazar del rey
alcazaren
alcazares, los
alcoba
alcobendas
alcocer
alcocero de mola
alcohujate
alcoi
alcolea
alcolea de calatrava
alcolea de cinca
alcolea de las penas
alcolea de tajo
alcolea del pinar
alcolea del rio
alcoleja
alcoletge
alcollarin
alconaba
alconada
alconada de maderuelo
alconchel
alconchel de ariza
alconchel de la estrella
alconera
alcontar
alcora, l'
alcorcon
alcorisa
alcoroches
alcosser
alcover
alcoy
alcubierre
alcubilla de avellaneda
alcubilla de las penas
alcubilla de nogales
alcubillas
alcublas
alcudia
alcudia de crespins, l'
alcudia de monteagud
alcudia de veo
alcudia, l'
alcuescar
aldaia
aldea de san miguel
aldea de san nicolas, la
aldea del cano
aldea del fresno
aldea del obispo
aldea del obispo, la
aldea del rey
aldea en cabo
aldea real
aldea, l'
aldeacentenera
aldeacipreste
aldeadavila de la ribera
aldealafuente
aldealcorvo
aldealengua
aldealengua de pedraza
aldealengua de santa maria
aldealices
aldealpozo
aldealsenor
aldeamayor de san martin
aldeanueva de barbarroya
aldeanueva de ebro
aldeanueva de figueroa
aldeanueva de guadalajara
aldeanueva de la serrezuela
aldeanueva de la sierra
aldeanueva de la vera
aldeanueva de san bartolome
aldeanueva de santa cruz
aldeanueva del camino
aldeanueva del codonal
aldeaquemada
aldearrodrigo
aldearrubia
aldeaseca
aldeaseca de alba
aldeaseca de la frontera
aldeasona
aldeatejada
aldeavieja de tormes
aldehorno
aldehuela de la boveda
aldehuela de liestos
aldehuela de perianez
aldehuela de yeltes
aldehuela del codonal
aldehuela del jerte
aldehuela, la
aldehuelas, las
aldeire
aldeonte
aldover
aledo
alegia
alegria-dulantzi
aleixar, l'
alella
alentisque
alerre
alesanco
aleson
alfacar
alfafar
alfafara
alfajarin
alfambra
alfamen
alfantega
alfara de carles
alfara de la baronia
alfara del patriarca
alfaraz de sayago
alfarb
alfarnate
alfarnatejo
alfaro
alfarras
alfarrasi
alfas del pi, l'
alfauir
alfes
alfondeguilla
alforja
alforque
alfoz
alfoz de bricia
alfoz de lloredo
alfoz de quintanaduenas
alfoz de santa gadea
algaba, la
algadefe
algaida
algamitas
algar
algar de mesa
algar de palancia
algarinejo
algarra
algarrobo
algatocin
algeciras
algemesi
algerri
algete
algimia d'alfara
algimia de almonacid
alginet
algodonales
algodre
algora
algorfa
alguaire
alguazas
alguena
alhabia
alhama de almeria
alhama de aragon
alhama de granada
alhama de murcia
alhambra
alhaurin de la torre
alhaurin el grande
alhendin
alhondiga
alia
aliaga
aliaguilla
alicante
alicun
alicun de ortega
alija del infantado
alins
alio
alique
aliseda
aliud
aljaraque
aljucen
alkiza
allande
allariz
allepuz
aller
allin
allo
alloza
allueva
almacelles
almachar
almaden
almaden de la plata
almadenejos
almadrones
almagro
almajano
almaluez
almansa
almanza
almaraz
almaraz de duero
almarcha, la
almargen
almarza
almarza de cameros
almassera
almassora
almatret
almazan
almazul
almedijar
almedina
almedinilla
almegijar
almeida de sayago
almenar
almenar de soria
almenara
almenara de adaja
almenara de tormes
almendra
almendral
almendral de la canada
almendralejo
almendro, el
almendros
almensilla
almeria
almisera
almochuel
almocita
almodovar del campo
almodovar del pinar
almodovar del rio
almogia
almoguera
almohaja
almoharin
almoines
almolda, la
almonacid de la cuba
almonacid de la sierra
almonacid de toledo
almonacid de zorita
almonacid del marquesado
almonaster la real
almonte
almoradi
almorox
almoster
almudaina
almudevar
almunecar
almunia de dona godina, la
almunia de san juan
almuniente
almuradiel
almussafes
alobras
alocen
alonsotegi
alora
alos de balaguer
alosno
alovera
alozaina
alp
alpandeire
alpanseque
alpartir
alpedrete
alpenes
alpens
alpera
alpicat
alpuente
alpujarra de la sierra
alqueria d'asnar, l'
alqueria de la comtessa, l'
alquerias del nino perdido
alqueries, les
alquezar
alquife
alsasua
alsodux
alt aneu
altable
altafulla
altarejos
altea
altorricon
altos, los
altsasu
altura
altzaga
altzo
alustante
alzira
amavida
amayuelas de arriba
ambel
ambite
amer
ames
amescoa baja
ametlla de mar, l'
ametlla del valles, l'
ameyugo
amezketa
amieva
amoeiro
amorebieta-etxano
amoroto
ampolla, l'
amposta
ampudia
ampuero
amurrio
amusco
amusquillo
anadon
anana
anaya
anaya de alba
anchuelo
anchuras
ancin
andalucia
andavias
andilla
andoain
andorra
andosilla
andratx
andujar
ane
anento
angles
anglesola
angon
anguciana
angues
anguiano
anguita
anguix
anievas
aninon
anna
anoeta
anon de moncayo
anora
anorbe
anover de tajo
anover de tormes
anquela del ducado
anquela del pedregal
anso
ansoain
antas
antas de ulla
antella
antequera
antigua
antigua, la
antiguedad
antillon
antsoain
antzin
antzuola
anue
aoiz
araba
arabayona de mogica
aracena
arafo
aragon
aragues del puerto
arahal
arahuetes
araitz
arakaldo
arakil
arama
aramaio
aranarache
aranaratxe
arancon
aranda de duero
aranda de moncayo
arandiga
arandilla
arandilla del arroyo
aranga
aranguren
aranjuez
arano
arantza
arantzazu
aranuel
aranzueque
arapiles
aras
aras de los olmos
arauzo de miel
arauzo de salce
arauzo de torre
arbancon
arbeca
arbeteta
arbizu
arbo
arboc, l'
arboleas
arboli
arbucies
arcas
arce
arcediano
arcenillas
archena
archez
archidona
arcicollar
arco, el
arconada
arcones
arcos
arcos de jalon
arcos de la frontera
arcos de la polvorosa
arcos de la sierra
arcos de las salinas
arcos, los
ardales
ardisa
ardon
areatza
arellano
aren
arenal, el
arenales de san gregorio
arenas
arenas de iguna
arenas de san juan
arenas de san pedro
arenas del rey
arenillas
arenillas de riopisuerga
arens de lledo
arenys de mar
arenys de munt
arenzana de abajo
arenzana de arriba
ares
ares del maestrat
areso
aretxabaleta
arevalillo
arevalillo de cega
arevalo
arevalo de la sierra
argamasilla de alba
argamasilla de calatrava
arganda del rey
arganin
arganza
argavieso
argecilla
argelaguer
argelita
argencola
argente
argentera, l'
argentona
arges
argonos
arguedas
arguis
arguisuelas
argujillo
aria
ariany
aribe
arico
arija
arino
ariza
arjona
arjonilla
arlanzon
armallones
armananzas
armentera, l'
armenteros
armilla
arminon
armuna
armuna de almanzora
armuna de tajuna
arnedillo
arnedo
arnes
arnoia, a
arnuero
aroche
arona
arquillinos
arquillos
arrabalde
arraia-maeztu
arrancacepas
arrankudiaga-zollo
arrasate
arratzu
arratzua-ubarrundia
arraya de oca
arrecife
arredondo
arres
arriate
arrieta
arrigorriaga
arroba de los montes
arroniz
arroyo de la encomienda
arroyo de la luz
arroyo de las fraguas
arroyo de san servan
arroyo del ojanco
arroyomolinos
arroyomolinos de la vera
arroyomolinos de leon
arruazu
arrubal
arseguel
arta
artajona
artana
artazu
artea
arteixo
artenara
artes
artesa de lleida
artesa de segre
artieda
artzentales
artzi
artziniega
arucas
arzua
as neves
as nogais
as pontes de garcia rodriguez
as somozas
asco
asin
aspa
aspariegos
asparrena
aspe
asteasu
astigarraga
astillero, el
astorga
astudillo
asturianos
asturias
atajate
atalaya
atalaya del canavate
atalaya, la
atanzon
atapuerca
ataquines
atarfe
atarrabia
ataun
atazar, el
atea
ateca
atetz
atienza
atxondo
atzeneta d'albaida
atzeneta del maestrat
atzubia, l'
aulesti
aunon
auritz
ausejo
ausejo de la sierra
ausines, los
autilla del pino
autillo de campos
autol
aveinte
avellaneda
avellanes i santa linya, les
avellanosa de muno
avia
avila
aviles
avinyo
avinyonet de puigventos
avinyonet del penedes
avion
ayala
ayamonte
ayegui
ayerbe
ayllon
ayna
ayodar
ayoo de vidriales
ayora
ayuela
azagra
azaila
azanuy-alins
azara
azkoien
azkoitia
azlor
aznalcazar
aznalcollar
azofra
azpeitia
azuaga
azuara
azuebar
azuelo
azuqueca de henares
azutan
babilafuente
bacares
badajoz
badalona
badaran
badenas
badia del valles
badolatosa
badules
baells
baena
baeza
baga
baguena
bagues
bahabon
bahabon de esgueva
baides
bailen
bailo
baiona
baix pallars
bakaiku
bakio
balaguer
balanegra
balazote
balbases, los
balboa
balconchan
baldellou
baleares
balears, illes
baleira
balenya
baliarrain
ballestero, el
ballesteros de calatrava
ballobar
balmaseda
balones
balsa de ves
balsareny
baltanas
baltar
bana, a
banares
banastas
bande
baneza, la
banobarez
banon
banos de ebro
banos de la encina
banos de molgas
banos de montemayor
banos de rio tobia
banos de rioja
banos de tajo
banos de valdearados
banuelos
banuelos de bureba
banyalbufar
banyeres de mariola
banyeres del penedes
banyoles
baquerin de campos
barajas de melo
barakaldo
baralla
baranain
baraona
barasoain
barbadas
barbadillo
barbadillo de herreros
barbadillo del mercado
barbadillo del pez
barbalos
barbarin
barbastro
barbate
barbens
barbera de la conca
barbera del valles
barboles
barbolla
barbues
barbunales
barca
barcabo
barcarrota
barcelona
barcena de campos
barcena de cicero
barcena de pie de concha
barceo
barchin del hoyo
barcial de la loma
barcial del barco
barcience
barco de avila, el
barco de valdeorras, o
barcones
bardallur
bareyo
bargas
bargota
barillas
barjas
barlovento
baronia de rialb, la
barracas
barrachina
barraco, el
barrado
barrax
barreiros
barrika
barrio de muno
barriopedro
barrios de bureba, los
barrios de colina
barrios de luna, los
barrios, los
barro
barroman
barruecopardo
barruelo de santullan
barruelo del valle
barrundia
barx
barxeta
basaburua
basardilla
basauri
bascara
basconcillos del tozo
bascones de ojeda
bascunana
bascunana de san pedro
bassella
bastida
bastida, la
batea
baterno
batres
bausen
bayarcal
bayarque
bayubas de abajo
bayubas de arriba
baza
baztan
bea
beade
beamud
beariz
beas
beas de granada
beas de guadix
beas de segura
beasain
becedas
becedillas
beceite
becerrea
becerril de campos
becerril de la sierra
becilla de valderaduey
bedar
bedia
bedmar y garciez
begijar
begonte
begues
begur
beintza-labaien
beire
beires
beizama
bejar
bejis
belalcazar
belascoain
belauntza
belbimbre
belchite
belena
belgida
belianes
belinchon
bell-lloc d'urgell
bellaguarda
bellcaire d'emporda
bellcaire d'urgell
bellmunt d'urgell
bellmunt del priorat
bello
bellprat
bellpuig
bellreguard
bellus
bellvei
bellver de cerdanya
bellvis
belmez
belmez de la moraleda
belmonte
belmonte de campos
belmonte de gracian
belmonte de miranda
belmonte de san jose
belmonte de tajo
belmontejo
belorado
belver de cinca
belver de los montes
belvis de la jara
belvis de monroy
bembibre
benabarre
benacazon
benadalid
benafarces
benafer
benafigos
benageber
benaguasil
benahadux
benahavis
benalauria
benalmadena
benalua
benalua de las villas
benalup-casas viejas
benamargosa
benamaurel
benameji
benamocarra
benaocaz
benaojan
benarraba
benasau
benasque
benassal
benatae
benavent de segria
benavente
benavides
benavites
benegiles
beneixama
beneixida
benejuzar
benetusser
benferri
beniarbeig
beniarda
beniarjo
beniarres
beniatjar
benicarlo
benicasim
benicassim
benicolet
benicull de xuquer
benidoleig
benidorm
beniel
benifaio
benifairo de la valldigna
benifairo de les valls
benifallet
benifallim
benifato
benifla
beniganim
benigembla
benijofar
benilloba
benillup
benimantell
benimarfull
benimassot
benimeli
benimodo
benimuslem
beniparrell
benirredra
benissa
benissanet
benissano
benissoda
benissuera
benitachell
benitagla
benizalon
benlloc
benquerencia
benquerencia de la serena
bentarique
benuza
bera
berango
berantevilla
beranuy
berastegi
beraton
berbegal
berberana
berbinzana
berceo
bercero
berceruelo
berchules
bercial
bercial de zapardiel
bercianos del paramo
bercianos del real camino
bercimuel
berdejo
berga
bergara
bergasa
bergasillas bajera
berge
bergondo
beriain
berja
berlanas, las
berlanga
berlanga de duero
berlanga del bierzo
berlangas de roa
bermellar
bermeo
bermillo de sayago
bernardos
bernedo
berninches
bernuy de porreros
bernuy-zapardiel
berriatua
berriobeiti
berrioplano
berriozar
berriz
berrobi
berrocal
berrocal de huebra
berrocal de salvatierra
berrocalejo
berrocalejo de aragona
berrueces
berrueco
berrueco, el
bertizarana
berzocana
berzosa de bureba
berzosa del lozoya
berzosilla
besalu
bescano
betancuria
betanzos
betelu
betera
beteta
betxi
beuda
bezares
bezas
biar
bicorp
bidania-goiatz
bidankoze
bidaurreta
biel
bielsa
bienservida
bienvenida
bierge
biescas
bigastro
bigues i riells del fai
bijuesca
bilar
bilbao
bimenes
binaced
binefar
binissalem
biosca
biota
bisaurri
bisbal d'emporda, la
bisbal de montsant, la
bisbal del penedes, la
biscarrues
bisimbre
biure
biurrun-olcoz
bizkaia
blacos
blanca
blancafort
blancas
blancos, os
blanes
blascomillan
blasconuno de matacabras
blascosancho
blazquez, los
blecua y torres
blesa
bliecos
boada
boada de campos
boadella i les escaules
boadilla de rioseco
boadilla del camino
boadilla del monte
boal
boalo, el
bobadilla
bobadilla del campo
boboras
boca de huergano
bocairent
boceguillas
bocigas
bocos de duero
bodera, la
bodon, el
bodonal de la sierra
boecillo
bogajo
bogarra
bohodon, el
bohonal de ibor
bohoyo
boimorto
boiro
bola, a
bolanos de calatrava
bolanos de campos
bolbaite
bollullos de la mitacion
bollullos par del condado
bolo, o
boltana
bolulla
bolvir
bonansa
bonar
bonares
bonastre
bonete
boniches
bonilla de la sierra
bonillo, el
bonrepos i mirambell
boqueixon
boquineni
borau
bordalba
bordes, es
bordils
bordon
borge, el
borges blanques, les
borges del camp, les
borja
borjabad
bormujos
bornos
borobia
borox
borrassa
borreda
borrenes
borriana
borriol
bosque, el
bossost
bot
botarell
botija
botorrita
bouza, la
boveda
boveda de toro, la
boveda del rio almar
bovera
bozoo
brabos
brafim
brahojos de medina
branosera
braojos
brazacorta
brazatortas
brazuelo
brea de aragon
brea de tajo
breda
brena alta
brena baja
brenes
breto
bretocino
brieva
brieva de cameros
brihuega
brime de sog
brime de urz
brinas
brincones
brion
briones
briviesca
bronchales
broto
brozas
bruc, el
brull, el
brunete
brunyola i sant marti sapresa
buberos
bubierca
bubion
buciegas
budia
buena
buenache de alarcon
buenache de la sierra
buenamadre
buenaventura
buenavista
buenavista de valdavia
buenavista del norte
buendia
bueu
bufali
bugarra
bugedo
buger
buitrago
buitrago del lozoya
bujalance
bujalaro
bujaraloz
bularros
bulbuente
bullas
buniel
bunol
bunuel
bunyola
burbaguena
burela
bureta
burganes de valverde
burgelu
burgi
burgo de ebro, el
burgo de osma-ciudad de osma
burgo ranero, el
burgo, el
burgohondo
burgos
burguete
burgui
burguillos
burguillos de toledo
burguillos del cerro
burjassot
burlada
burlata
buron
burriana
burujon
busot
busquistar
bustares
bustarviejo
buste, el
bustillo de chaves
bustillo de la vega
bustillo del oro
bustillo del paramo
bustillo del paramo de carrion
busto de bureba
busto, el
busturia
cabaces
cabaco, el
caballar
cabana de bergantinos
cabanabona
cabanas
cabanas de ebro
cabanas de la sagra
cabanas de polendos
cabanas de sayago
cabanas de yepes
cabanas del castillo
cabanas raras
cabanelles
cabanes
cabanes de esgueva
cabanillas
cabanillas de la sierra
cabanillas del campo
cabanyes, les
cabeza de bejar, la
cabeza del buey
cabeza del caballo
cabeza la vaca
cabezabellosa
cabezabellosa de la calzada
cabezamesada
cabezarados
cabezarrubias del puerto
cabezas de alambre
cabezas de san juan, las
cabezas del pozo
cabezas del villar
cabezas rubias
cabezon de cameros
cabezon de la sal
cabezon de la sierra
cabezon de liebana
cabezon de pisuerga
cabezon de valderaduey
cabezuela
cabezuela del valle
cabizuela
cabo
cabolafuente
cabra
cabra de mora
cabra del camp
cabra del santo cristo
cabrales
cabranes
cabredo
cabrejas del campo
cabrejas del pinar
cabrera d'anoia
cabrera de mar
cabrera, la
cabrerizos
cabrero
cabreros del monte
cabreros del rio
cabrillanes
cabrillas
cabrils
cabuerniga
cacabelos
caceres
cachorrilla
cacin
cadalso
cadalso de los vidrios
cadaques
cadiar
cadiz
cadreita
cadrete
cajar
cala
calabazas de fuentiduena
calaceite
calaf
calafell
calahorra
calahorra de boedo
calahorra, la
calamocha
calamonte
calanas
calanda
calasparra
calatanazor
calatayud
calatorao
calcena
caldas de reis
caldearenas
calders
caldes d'estrac
caldes de malavella
caldes de montbui
calella
calera de leon
calera y chozas
caleruega
caleruela
calicasas
calig
calldetenes
calles
callosa d'en sarria
callosa de segura
callus
calmarza
calomarde
calonge de segarra
calonge i sant antoni
calp
caltojar
calvarrasa de abajo
calvarrasa de arriba
calvia
calvos de randin
calzada de bejar, la
calzada de calatrava
calzada de don diego
calzada de los molinos
calzada de oropesa
calzada de valdunciel
calzada del coto
calzadilla
calzadilla de los barros
calzadilla de tera
camaleno
camanas
camarasa
camarena
camarena de la sierra
camarenilla
camargo
camarillas
camarinas
camarles
camarma de esteruelas
camarzana de tera
camas
cambados
cambil
cambre
cambrils
caminomorisco
caminreal
camos
camp de mirra, el
campana, la
campanario
campanet
campaspero
campazas
campdevanol
campelles
campello, el
campezo
campillo de altobuey
campillo de aragon
campillo de aranda
campillo de arenas
campillo de azaba
campillo de deleitosa
campillo de duenas
campillo de la jara, el
campillo de llerena
campillo de ranas
campillo, el
campillos
campillos-paravientos
campillos-sierra
campins
campisabalos
campllong
campo
campo de criptana
campo de mirra
campo de penaranda, el
campo de san pedro
campo de villavidel
campo lameiro
campo lugar
campo real
campofrio
campolara
camponaraya
campoo de enmedio
campoo de yuso
camporredondo
camporrells
camporrobles
campos
campos del paraiso
campos del rio
campotejar
camprodon
camprovin
camunas
canada
canada de benatanduz
canada de calatrava
canada de verich, la
canada del hoyo
canada juncosa
canada rosal
canada vellida
canal de berdun
canalejas de penafiel
canalejas del arroyo
canales
canales de la sierra
canals
canamaque
canamares
canamero
canar
canarias
canas
canavate, el
canaveral
canaveral de leon
canaveras
canaveruelas
candamo
candasnos
candelaria
candelario
candeleda
candilichera
canejan
canena
canencia
canet d'adri
canet d'en berenguer
canet de mar
canet lo roig
canete
canete de las torres
canete la real
canfranc
cangas
cangas de onis
cangas del narcea
canicosa de la sierra
caniles
canillas de abajo
canillas de aceituno
canillas de albaida
canillas de esgueva
canillas de rio tuerto
caniza, a
canizal
canizar
canizar del olivar
canizares
canizo
canjayar
canonja, la
canovelles
canoves i samalus
canredondo
cantabrana
cantabria
cantagallo
cantalapiedra
cantalejo
cantallops
cantalojas
cantalpino
cantaracillo
cantavieja
cantillana
cantimpalos
cantiveros
cantoria
canyelles
capafonts
caparroso
capcanes
capdepera
capdesaso
capela, a
capella
capellades
capileira
capilla
capillas
capmany
capolat
carabana
carabantes
carabias
caracena
caracuel de calatrava
carataunas
caravaca de la cruz
caravia
carazo
carbajales de alba
carbajo
carbajosa de la sagrada
carballeda de avia
carballeda de valdeorras
carballedo
carballino, o
carballo
carbellino
carboneras
carboneras de guadazaon
carbonero el mayor
carboneros
carcaboso
carcabuey
carcaixent
carcar
carcastillo
carcedo de bureba
carcedo de burgos
carcelen
carcer
carcheles
cardedeu
cardena
cardenadijo
cardenajimeno
cardenas
cardenete
cardenosa
cardenosa de volpejera
cardenuela riopico
cardiel de los montes
cardona
cardoso de la sierra, el
carenas
carinena
carino
carlet
carlota, la
carme
carmena
carmenes
carmona
carmonita
carnota
carolina, la
carpio
carpio de azaba
carpio de tajo, el
carpio, el
carracedelo
carral
carranque
carrascal de barregas
carrascal del obispo
carrascal del rio
carrascalejo
carrascalejo, el
carrascosa
carrascosa de abajo
carrascosa de haro
carrascosa de la sierra
carratraca
carreno
carrera, la
carrias
carriches
carricola
carrion de calatrava
carrion de los cespedes
carrion de los condes
carrizo
carrizosa
carrocera
cartagena
cartajima
cartama
cartaya
cartelle
cartes
carucedo
casa de uceda
casabermeja
casafranca
casalarreina
casar de caceres
casar de escalona, el
casar de palomero
casar, el
casarabonela
casarejos
casares
casares de las hurdes
casariche
casarrubios del monte
casarrubuelos
casas altas
casas bajas
casas de benitez
casas de don antonio
casas de don gomez
casas de don pedro
casas de fernando alonso
casas de garcimolina
casas de guijarro
casas de haro
casas de juan nunez
casas de lazaro
casas de los pinos
casas de millan
casas de miravete
casas de reina
casas de san galindo
casas de ves
casas del castanar
casas del conde, las
casas del monte
casas del puerto
casas-ibanez
casasbuenas
casaseca de campean
casaseca de las chanas
casasimarro
casasola
casasola de arion
casatejada
casavieja
casbas de huesca
cascajares de bureba
cascajares de la sierra
cascante
cascante del rio
caseda
caseres
casillas
casillas de coria
casillas de flores
casinos
casla
caso
caspe
caspuenas
cassa de la selva
casserres
castalla
castanar de ibor
castanares de rioja
castaneda
castano del robledo
castaras
castejon
castejon de alarba
castejon de henares
castejon de las armas
castejon de monegros
castejon de sos
castejon de tornos
castejon de valdejasa
castejon del puente
castel de cabra
castelflorite
castell d'aro, platja d'aro i s'agaro
castell de cabres
castell de castells
castell de guadalest, el
castell de l'areny
castell de mur
castell, es
castellanos de castro
castellanos de moriscos
castellanos de villiquera
castellanos de zapardiel
castellar
castellar de la frontera
castellar de la muela
castellar de la ribera
castellar de n'hug
castellar de santiago
castellar del riu
castellar del valles
castellar, el
castellbell i el vilar
castellbisbal
castellcir
castelldans
castelldefels
castellet i la gornal
castellfollit de la roca
castellfollit de riubregos
castellfollit del boix
castellfort
castellgali
castellnou de bages
castellnou de seana
castellnovo
castello
castello d'empuries
castello de farfanya
castello de la plana
castello de rugat
castelloli
castellon
castellon de la plana
castellonet de la conquesta
castellote
castellsera
castelltercol
castellvell del camp
castellvi de la marca
castellvi de rosanes
castelnou
castelseras
castielfabib
castiello de jaca
castigaleu
castil de peones
castil de vela
castilblanco
castilblanco de los arroyos
castildelgado
castilfale
castilforte
castilfrio de la sierra
castiliscar
castilla la mancha
castilla y leon
castilla-la mancha
castillazuelo
castilleja de guzman
castilleja de la cuesta
castilleja del campo
castillejar
castillejo de iniesta
castillejo de martin viejo
castillejo de mesleon
castillejo de robledo
castillejo-sierra
castillo de bayuela
castillo de garcimunoz
castillo de las guardas, el
castillo de locubin
castillo de villamalefa
castillo-albaranez
castillonroy
castillonuevo
castilnuevo
castilruiz
castraz
castrejon de la pena
castrejon de trabancos
castrelo de mino
castrelo do val
castril
castrillo de cabrera
castrillo de don juan
castrillo de duero
castrillo de la guarena
castrillo de la reina
castrillo de la valduerna
castrillo de la vega
castrillo de onielo
castrillo de riopisuerga
castrillo de villavega
castrillo del val
castrillo mota de judios
castrillo-tejeriego
castrillon
castro caldelas
castro de filabres
castro de fuentiduena
castro de rei
castro del rio
castro-urdiales
castrobol
castrocalbon
castrocontrigo
castrodeza
castrogonzalo
castrojeriz
castrojimeno
castromembibre
castromocho
castromonte
castronuevo
castronuevo de esgueva
castronuno
castropodame
castropol
castroponce
castroserna de abajo
castroserracin
castrotierra de valmadrigal
castroverde
castroverde de campos
castroverde de cerrato
castroviejo
castuera
catadau
cataluna
catalunya
catarroja
cati
catllar, el
catoira
catral
caudete
caudete de las fuentes
caudiel
cava
cavia
cayuela
cazalegas
cazalilla
cazalla de la sierra
cazorla
cazurra
cea
cebanico
cebolla
cebrecos
cebreros
cebrones del rio
ceclavin
cedeira
cedillo
cedillo de la torre
cedillo del condado
cedrillas
cee
cehegin
ceinos de campos
celada del camino
celadas
celanova
cella
cellera de ter, la
cellorigo
celra
cendea de olza
cendejas de enmedio
cendejas de la torre
cenes de la vega
cenicero
cenicientos
cenizate
cenlle
centelles
centenera
centenera de andaluz
cepeda
cepeda la mora
cerbon
cerceda
cercedilla
cercs
cerda
cerdanyola del valles
cerdedo-cotobade
cerdido
cereceda de la sierra
cerecinos de campos
cerecinos del carrizal
cerezal de penahorcada
cerezo
cerezo de abajo
cerezo de arriba
cerezo de rio tiron
cernadilla
cerollera, la
cerralbo
cerralbos, los
cerraton de juarros
cerro de andevalo, el
cerro, el
cervantes
cervatos de la cueza
cervello
cervera
cervera de buitrago
cervera de la canada
cervera de los montes
cervera de pisuerga
cervera del llano
cervera del maestre
cervera del rio alhama
cerveruela
cervia de les garrigues
cervia de ter
cervillego de la cruz
cervo
cespedosa de tormes
cetina
ceuta
ceuti
cevico de la torre
cevico navero
chagarcia medianero
chalamera
chamartin
chandrexa de queixa
chane
chantada
chapineria
chauchina
checa
cheles
chella
chelva
chequilla
chera
chercos
cheste
chia
chiclana de la frontera
chiclana de segura
chilches
chillaron de cuenca
chillaron del rey
chillon
chilluevar
chiloeches
chimeneas
chimillas
chinchilla de monte-aragon
chinchon
chipiona
chiprana
chirivel
chiva
chodes
chodos
chovar
chozas de abajo
chozas de canales
chucena
chueca
chulilla
chumillas
churriana de la vega
ciadoncha
cidamon
cidones
ciempozuelos
cierva, la
cieza
cifuentes
cigales
cigudosa
cigunuela
cihuela
cihuri
cijuela
cillan
cillaperlata
cilleros
cilleros de la bastida
cilleruelo de abajo
cilleruelo de arriba
cilleruelo de san mames
cillorigo de liebana
cimanes de la vega
cimanes del tejar
cimballa
cinco olivas
cincovillas
cinctorres
cintruenigo
ciperez
cirat
cirauqui
ciria
ciriza
ciruelas
ciruelos
ciruelos de cervera
ciruelos del pinar
ciruena
cirujales del rio
cisla
cisneros
cistella
cisterniga
cistierna
ciudad real
ciudad rodrigo
ciutadella de menorca
ciutadilla
cizur
clares de ribota
clariana de cardener
clavijo
coana
cobdar
cobeja
cobena
cobeta
cobisa
cobos de cerrato
cobos de fuentiduena
cobreros
coca
coca de alba
cocentaina
codo
codonera, la
codorniz
codos
codosera, la
cofrentes
cogeces de iscar
cogeces del monte
cogollor
cogollos
cogollos de guadix
cogollos de la vega
cogolludo
cogul, el
coin
coiros
colera
coles
colilla, la
colindres
coll de nargo
collado de contreras
collado de la vera
collado del miron
collado hermoso
collado mediano
collado villalba
collazos de boedo
collbato
colldejou
collsuspina
colmenar
colmenar de montemayor
colmenar de oreja
colmenar del arroyo
colmenar viejo
colmenarejo
colomera
colomers
colunga
colungo
coma i la pedra, la
comares
comillas
competa
comunidad de madrid
comunidad foral de navarra
comunidad valenciana
conca de dalt
condado de castilnovo
condado de trevino
condemios de abajo
condemios de arriba
conesa
confrides
congosto
congosto de valdavia
congostrina
conil de la frontera
conquista
conquista de la sierra
consell
constanti
constantina
constanzana
consuegra
contamina
contreras
coomonte
copernal
copons
corbalan
corbera
corbera d'ebre
corbera de llobregat
corbillos de los oteros
corbins
corca
corcos
corcubion
cordoba
cordobilla de lacara
cordovilla
cordovilla la real
cordovin
corduente
corella
corera
coreses
corgo, o
coria
coria del rio
coripe
coristanco
cornago
cornella de llobregat
cornella del terri
cornudella de montsant
coronada, la
coronil, el
corpa
corporales
corral de almaguer
corral de ayllon
corral de calatrava
corral-rubio
corrales de buelna, los
corrales de duero
corrales del vino
corrales, los
corte de peleas
corteconcepcion
cortegada
cortegana
cortelazor
cortes
cortes de aragon
cortes de arenoso
cortes de baza
cortes de la frontera
cortes de pallas
cortes y graena
cortijos, los
corua±a, a
corullon
coruna del conde
coruna, a
corvera de asturias
corvera de toranzo
cosa
coscurita
coslada
cospeito
costitx
costur
cosuenda
cotanes del monte
cotes
cotillas
covaleda
covarrubias
covelo
coves de vinroma, les
cox
cozar
cozuelos de fuentiduena
crecente
creixell
cremenes
crespia
crespos
cretas
crevillent
cristina
cristobal
crivillen
cruilles, monells i sant sadurni de l'heura
cuacos de yuste
cuadros
cualedro
cuarte de huerva
cuba, la
cubas de la sagra
cubel
cubelles
cubells
cubilla
cubillas de cerrato
cubillas de los oteros
cubillas de rueda
cubillas de santa marta
cubillo
cubillo de uceda, el
cubillo del campo
cubillos
cubillos del sil
cubla
cubo de benavente
cubo de bureba
cubo de don sancho, el
cubo de la solana
cubo de tierra del vino, el
cucalon
cudillero
cuelgamures
cuellar
cuenca
cuenca de campos
cuerlas, las
cuerva
cuervo de sevilla, el
cuervo, el
cueva de agreda
cueva de roa, la
cueva del hierro
cuevas bajas
cuevas de almuden
cuevas de provanco
cuevas de san clemente
cuevas de san marcos
cuevas del almanzora
cuevas del becerro
cuevas del campo
cuevas del valle
cuevas labradas
culla
cullar
cullar vega
cullera
culleredo
cumbre, la
cumbres de enmedio
cumbres de san bartolome
cumbres mayores
cunit
cuntis
curiel de duero
curtis
cutar
cuzcurrita de rio tiron
daganzo de arriba
daimiel
daimus
dalias
darnius
daroca
daroca de rioja
darro
das
daya nueva
daya vieja
deba
degana
dehesa de montejo
dehesa de romanos
dehesas de guadix
dehesas viejas
deia
deierri
deifontes
deleitosa
deltebre
denia
derio
descargamaria
desojo
destriana
devanos
deza
dicastillo
diego del carpio
diezma
dilar
dima
dios le guarde
dodro
dolar
dolores
domeno
domingo garcia
domingo perez
domingo perez de granada
don alvaro
don benito
dona mencia
donamaria
donemiliaga
doneztebe
donhierro
doninos de ledesma
doninos de salamanca
donjimeno
donostia
donvidas
dos aguas
dos hermanas
dos torres
dosbarrios
dosrius
dozon
driebes
dudar
duenas
duesaigues
dumbria
durango
durcal
duron
duruelo
duruelo de la sierra
ea
echarri
ecija
eguesibar
eibar
eivissa
ejea de los caballeros
ejeme
ejido, el
ejulve
el acebron
el alamo
el almendro
el arco
el arenal
el astillero
el atazar
el ballestero
el barco de avila
el barraco
el berrueco
el boalo
el bodon
el bohodon
el bonillo
el borge
el bosque
el bruc
el brull
el burgo
el burgo de ebro
el burgo ranero
el buste
el busto
el cabaco
el camp de mirra
el campello
el campillo
el campillo de la jara
el campo de penaranda
el canavate
el cardoso de la sierra
el carpio
el carpio de tajo
el carrascalejo
el casar
el casar de escalona
el castell de guadalest
el castellar
el castillo de las guardas
el catllar
el cerro
el cerro de andevalo
el cogul
el coronil
el cubillo de uceda
el cubo de don sancho
el cubo de tierra del vino
el cuervo
el cuervo de sevilla
el ejido
el escorial
el espinar
el far d'emporda
el fondo de les neus
el frago
el franco
el frasno
el fresno
el garrobo
el gastor
el genoves
el gordo
el grado
el granado
el guijo
el herrumblar
el hito
el hornillo
el hoyo de pinares
el lloar
el losar del barco
el maderal
el madrono
el maillo
el manzano
el masnou
el masroig
el mila
el milano
el miron
el molar
el montmell
el morell
el olivar
el ordial
el oso
el palau d'anglesola
el palmar de troya
el palomar
el papiol
el parral
el paso
el payo
el pedernoso
el pedregal
el pedroso
el pedroso de la armuna
el pego
el peral
el perdigon
el perello
el picazo
el pinar
el pinar de el hierro
el pinell de brai
el pinero
el pino de tormes
el pinos
el pla de santa maria
el pla del penedes
el poal
el poble nou de benitatxell
el pobo
el pobo de duenas
el pont d'armentera
el pont de bar
el pont de suert
el pont de vilomara i rocafort
el port de la selva
el pozuelo
el prat de llobregat
el provencio
el puente del arzobispo
el puerto de santa maria
el pueyo de araguas
el puig de santa maria
el rafol d'almunia
el rasillo de cameros
el real de gandia
el real de la jara
el real de san vicente
el recuenco
el redal
el robledo
el romeral
el ronquillo
el rosario
el rourell
el royo
el rubio
el sahugo
el saucejo
el sauzal
el soleras
el sotillo
el tanque
el tejado
el tiemblo
el toboso
el tornadizo
el torno
el toro
el valle
el valle de altomira
el vallecillo
el vellon
el vendrell
el verger
el villar de arnedo
el vilosell
el viso
el viso de san juan
el viso del alcor
elantxobe
elburgo
elche
elche de la sierra
elciego
elda
elduain
elgeta
elgoibar
elgorriaga
eliana, l'
eljas
elo
elorrio
elortzibar
elvillar
elx
embid
embid de ariza
emperador
encina de san silvestre
encina, la
encinacorba
encinas
encinas de abajo
encinas de arriba
encinas de esgueva
encinas reales
encinasola
encinasola de los comendadores
encinedo
encinillas
encio
enciso
endrinal
eneritz
eneriz
enguera
enguidanos
enix
enova, l'
entrala
entrambasaguas
entrena
entrimo
entrin bajo
epila
erandio
eratsun
ercina, la
ereno
ergoiena
erla
ermua
errenteria
errezil
erriberabeitia
erriberagoitia
erriberri
errigoiti
erro
erromantzatua
erronkari
erustes
escacena del campo
escala, l'
escalante
escalona
escalona del prado
escalonilla
escamilla
escanuela
escarabajosa de cabezas
escariche
escatron
escobar de campos
escobar de polendos
escobosa de almazan
escopete
escorca
escorial, el
escorihuela
escucha
escurial
escurial de la sierra
escuzar
esgos
esguevillas de esgueva
eskoriatza
eskuernaga
eslava
eslida
espadana
espadanedo
espadilla
esparragalejo
esparragosa de la serena
esparragosa de lares
esparreguera
espartinas
espartza zaraitzu
esparza de salazar
espeja
espeja de san marcelino
espejo
espejon
espeluy
espera
espiel
espinar, el
espinelves
espino de la orbada
espinosa de cerrato
espinosa de cervera
espinosa de henares
espinosa de los caballeros
espinosa de los monteros
espinosa de villagonzalo
espinosa del camino
espinoso del rey
espirdo
esplegares
espluga calba, l'
espluga de francoli, l'
esplugues de llobregat
esplus
espolla
esponella
esporles
espot
espronceda
espunyola, l'
esquirol, l'
esquivias
estables
estada
estadilla
estamariu
estany, l'
estaras
estella-lizarra
estellencs
estepa
estepa de san juan
estepar
estepona
estercuel
esteribar
esterri d'aneu
esterri de cardos
estivella
estollo
estopinan del castillo
estrada, a
estrella, la
estremera
estriegana
estubeny
etayo
etxalar
etxarri
etxarri aranatz
etxauri
etxebarri
etxebarria
eulate
euskadi
extremadura
ezcabarte
ezcaray
ezcaroz
ezkaroze
ezkio-itsaso
ezkurra
ezprogui
fabara
fabero
fageca
fago
falces
falset
famorca
fanlo
fanzara
far d'emporda, el
farajan
faramontanos de tabara
fariza
farlete
farrera
fasnia
fatarella, la
faura
favara
fayon
fayos, los
febro, la
felanitx
felix
fene
ferez
feria
fermoselle
fernan caballero
fernan-nunez
ferreira
ferreras de abajo
ferreras de arriba
ferreries
ferreruela
ferreruela de huerva
ferrol
figaro-montmany
figols
figols i alinya
figuera, la
figueres
figuerola del camp
figueroles
figueruela de arriba
figueruelas
finana
fines
finestrat
firgas
fiscal
fisterra
fitero
flaca
flix
flores de avila
floresta, la
florida de liebana
fogars de la selva
fogars de montclus
foios
foixa
folgoso de la ribera
folgoso do courel
folgueroles
fombellida
fombuena
fompedraza
foncea
fondarella
fondo de les neus, el
fondon
fonelas
fonfria
fonollosa
fonsagrada, a
font d'en carros, la
font de la figuera, la
font-rubi
fontanals de cerdanya
fontanar
fontanarejo
fontanars dels alforins
fontanilles
fontcoberta
fontellas
fontihoyuelo
fontioso
fontiveros
fonz
fonzaleche
foradada
foradada del toscar
forallac
forcall
forcarei
fores
forfoleda
formentera
formentera del segura
formiche alto
fornalutx
fornells de la selva
fornelos de montes
fornes
fornoles
fortaleny
fortanete
fortia
fortuna
forua
foz
foz-calanda
frades
frades de la sierra
fraga
frago, el
frailes
franco, el
frandovinez
franqueses del valles, les
frasno, el
frechilla
frechilla de almazan
fregenal de la sierra
fregeneda, la
freginals
freila
frescano
fresneda de altarejos
fresneda de cuellar
fresneda de la sierra
fresneda de la sierra tiron
fresneda, la
fresnedilla
fresnedillas de la oliva
fresnedoso
fresnedoso de ibor
fresnena
fresnillo de las duenas
fresno alhandiga
fresno de cantespino
fresno de caracena
fresno de la fuente
fresno de la polvorosa
fresno de la ribera
fresno de la vega
fresno de rio tiron
fresno de rodilla
fresno de sayago
fresno de torote
fresno del rio
fresno el viejo
fresno, el
frias
frias de albarracin
friera de valverde
frigiliana
friol
fromista
frontera
frontera, la
fruiz
frumales
fuembellida
fuencaliente
fuencaliente de la palma
fuencemillan
fuendejalon
fuendetodos
fuenferrada
fuengirola
fuenlabrada
fuenlabrada de los montes
fuenllana
fuenmayor
fuensaldana
fuensalida
fuensanta
fuensanta de martos
fuente alamo de murcia
fuente carreteros
fuente de cantos
fuente de pedro naharro
fuente de piedra
fuente de san esteban, la
fuente de santa cruz
fuente del arco
fuente del maestre
fuente el fresno
fuente el olmo de fuentiduena
fuente el olmo de iscar
fuente el sauz
fuente el saz de jarama
fuente el sol
fuente encalada
fuente la lancha
fuente la reina
fuente obejuna
fuente palmera
fuente vaqueros
fuente-alamo
fuente-olmedo
fuente-tojar
fuentealbilla
fuentearmegil
fuentebureba
fuentecambron
fuentecantos
fuentecen
fuenteguinaldo
fuenteheridos
fuentelahiguera de albatages
fuentelapena
fuentelcesped
fuentelencina
fuentelespino de haro
fuentelespino de moya
fuenteliante
fuentelisendo
fuentelmonge
fuentelsaz
fuentelsaz de soria
fuentelviejo
fuentemolinos
fuentenava de jabaga
fuentenebro
fuentenovilla
fuentepelayo
fuentepinel
fuentepinilla
fuenterrebollo
fuenterroble de salvatierra
fuenterrobles
fuentes
fuentes calientes
fuentes claras
fuentes de andalucia
fuentes de ano
fuentes de ayodar
fuentes de bejar
fuentes de carbajal
fuentes de ebro
fuentes de jiloca
fuentes de leon
fuentes de magana
fuentes de nava
fuentes de onoro
fuentes de ropel
fuentes de rubielos
fuentes de valdepero
fuentesauco
fuentesauco de fuentiduena
fuentesecas
fuentesoto
fuentespalda
fuentespina
fuentespreadas
fuentestrun
fuentiduena
fuentiduena de tajo
fuerte del rey
fuertescusa
fueva, la
fuliola, la
fulleda
funes
fustinana
gabaldon
gabias, las
gabiria
gador
gaia
gaianes
gaibiel
gaintza
gajanejos
gajates
galapagar
galapagos
galar
galaroza
galbarros
galbarruli
galdakao
galdames
galdar
galende
galera
galera, la
galicia
galilea
galindo y perahuy
galinduste
galipentzu
galisancho
galisteo
gallardos, los
gallega, la
gallegos
gallegos de altamiros
gallegos de arganan
gallegos de hornija
gallegos de sobrinos
gallegos de solmiron
gallegos del pan
gallegos del rio
gallifa
gallinero de cameros
gallipienzo
gallocanta
gallues
gallur
galoze
galve
galve de sorbe
galvez
gamiz-fika
gamones
gandesa
gandia
garaballa
garachico
garafia
garai
garaioa
garbayuela
garcia
garciaz
garcibuey
garcihernandez
garcillan
garciotum
garcirrey
garde
gares
gargallo
garganta de los montes
garganta del villar
garganta la olla
garganta, la
gargantilla
gargantilla del lozoya y pinilla de buitrago
garguera
garidells, els
garinoain
garlitos
garrafe de torio
garralda
garray
garriga, la
garrigas
garrigoles
garriguella
garrobo, el
garrovilla, la
garrovillas de alconetar
garrucha
garvin
gascones
gascuena
gascuena de bornova
gastor, el
gata
gata de gorgos
gatika
gaton de campos
gatova
gaubea
gaucin
gautegiz arteaga
gava
gavarda
gavet de la conca
gavilanes
gaztelu
gazteluberri
gea de albarracin
gejuelo del barro
geldo
gelida
gelsa
gelves
gema
gemuno
genalguacil
genave
genevilla
genoves, el
ger
gerena
gergal
geria
gerindote
gernika-lumo
gesalatz
gestalgar
getafe
getaria
getxo
gibraleon
gijon
gil garcia
gilbuena
gilena
gilet
gimenells i el pla de la font
gimialcon
gimileo
ginebrosa, la
gines
ginestar
gineta, la
gipuzkoa
girona
gironella
gisclareny
gistain
gizaburuaga
gobernador
godall
godella
godelleta
godojos
goizueta
gojar
golmayo
golmes
golosalvo
golpejas
gomara
gombren
gomecello
gomesende
gomezserracin
gondomar
gonerri
gor
gorafe
gordaliza del pino
gordexola
gordo, el
gordoncillo
gorga
gorliz
gormaz
gorza
gosol
gotarrendura
gotor
gozon
gradefes
grado
grado, el
graja de campalbo
graja de iniesta
grajal de campos
grajera
granada
granada de rio-tinto, la
granada, la
granadella, la
granadilla de abona
granado, el
granatula de calatrava
grandas de salime
grandes y san martin
granen
granera
granja d'escarp, la
granja de la costera, la
granja de moreruela
granja de rocamora
granja de torrehermosa
granja, la
granjuela, la
granollers
granon
granucillo
granyanella
granyena de les garrigues
granyena de segarra
gratallops
graus
gravalos
grazalema
griegos
grijalba
grijota
grinon
grisalena
grisel
grisen
grove, o
guadahortuna
guadalajara
guadalaviar
guadalcanal
guadalcazar
guadalix de la sierra
guadalmez
guadalupe
guadamur
guadarrama
guadassequies
guadassuar
guadiana
guadix
guadramiro
guajares, los
gualba
gualchos
gualta
guancha, la
guarda, a
guardamar de la safor
guardamar del segura
guardia de jaen, la
guardia, la
guardiola de bergueda
guardo
guarena
guaro
guarrate
guarroman
guaza de campos
gudar
gudina, a
guejar sierra
guenes
guesa
guesalaz
guevejar
guia de isora
guiamets, els
guijarrosa, la
guijo de avila
guijo de coria
guijo de galisteo
guijo de granadilla
guijo de santa barbara
guijo, el
guijuelo
guillena
guils de cerdanya
guimar
guimera
guingueta d'aneu, la
guirguillano
guisando
guissona
guitiriz
guixers
gumiel de izan
gumiel de mercado
guntin
gurb
guriezo
gurrea de gallego
gusendos de los oteros
gutierre-munoz
haba, la
hacinas
harana
haria
haro
haza
hazas de cesto
helechosa de los montes
hellin
henarejos
henche
heras de ayuso
herbers
herce
herencia
herencias, las
herguijuela
herguijuela de ciudad rodrigo
herguijuela de la sierra
herguijuela del campo
hermandad de campoo de suso
hermedes de cerrato
hermigua
hermisende
hernan-perez
hernani
hernansancho
hernialde
herradon de pinares
herramelluri
herrera
herrera de alcantara
herrera de los navarros
herrera de pisuerga
herrera de soria
herrera de valdecanas
herrera del duque
herrera, la
herreria
herrerias
herreros de suso
herreruela
herreruela de oropesa
herrin de campos
herrumblar, el
hervas
hervias
hiendelaencina
higuera de albalat
higuera de calatrava
higuera de la serena
higuera de la sierra
higuera de las duenas
higuera de llerena
higuera de vargas
higuera la real
higueras
higueruela
higueruelas
hija de dios, la
hijar
hijes
hiniesta, la
hinojal
hinojales
hinojares
hinojos
hinojosa de duero
hinojosa de jarque
hinojosa de san vicente
hinojosa del campo
hinojosa del duque
hinojosa del valle
hinojosa, la
hinojosas de calatrava
hinojosos, los
hiriberri
hiruela, la
hita
hito, el
holguera
hombrados
hondarribia
hondon de las nieves
hondon de los frailes
honrubia
honrubia de la cuesta
hontalbilla
hontanar
hontanares de eresma
hontanas
hontanaya
hontangas
hontecillas
hontoba
hontoria de cerrato
hontoria de la cantera
hontoria de valdearados
hontoria del pinar
horcajada, la
horcajo de la sierra-aoslos
horcajo de las torres
horcajo de los montes
horcajo de montemayor
horcajo de santiago
horcajo medianero
horcajuelo de la sierra
horche
hormazas, las
hormigos
hormilla
hormilleja
hornachos
hornachuelos
hornillo, el
hornillos de cameros
hornillos de cerrato
hornillos de eresma
hornillos del camino
hornos
hornos de moncalvillo
horra, la
horta de sant joan
hortezuela de ocen
hortiguela
hospital de orbigo
hospitalet de llobregat, l'
hostalets de pierola, els
hostalric
hoya, la
hoya-gonzalo
hoyales de roa
hoyo de manzanares
hoyo de pinares, el
hoyocasero
hoyorredondo
hoyos
hoyos de miguel munoz
hoyos del collado
hoyos del espino
hoz de jaca
hoz de la vieja, la
hoz y costean
huarte
huecas
huecija
huelaga
huelago
huelamo
huelma
huelva
huelves
hueneja
huercal de almeria
huercal-overa
huercanos
huerce, la
huerguina
huermeces
huermeces del cerro
huerta
huerta de arriba
huerta de la obispalia
huerta de rey
huerta de valdecarabanos
huerta del marquesado
huertahernando
huerto
huertos, los
huesa
huesa del comun
huesca
huescar
huete
huetor de santillan
huetor tajar
huetor vega
hueva
huevar del aljarafe
humada
humanes
humanes de madrid
humilladero
hurones
hurtumpascual
husillos
ibahernando
ibargoiti
ibarra
ibarrangelu
ibdes
ibeas de juarros
ibi
ibias
ibieca
ibrillos
ibros
icod de los vinos
idiazabal
iekora
igantzi
igea
iglesiarrubia
iglesias
iglesuela del cid, la
iglesuela del tietar, la
igorre
igries
igualada
igualeja
iguena
iguzquiza
ikaztegieta
ilche
illa de arousa, a
illan de vacas
illana
illano
illar
illas
illes balears
illescas
illora
illueca
imotz
inca
incio, o
ingenio
iniesta
iniestola
instincion
inviernas, las
iraneta
irixo, o
irixoa
iruela, la
iruelos
irueste
irun
iruna
iruna de oca
iruna oka
irura
iruraiz-gauna
irurtzun
isaba
isabena
isar
iscar
isla cristina
isla mayor
islas baleares
isona i conca della
isovol
ispaster
istan
isuerre
itero de la vega
itero del castillo
itrabo
itsasondo
ituero de azaba
ituero y lama
ituren
iturmendi
itza
itzaltzu
iurreta
ivars d'urgell
ivars de noguera
ivorra
iza
izaba
izagaondoa
izagre
izalzu
iznajar
iznalloz
iznate
iznatoraf
izurtza
jabaloyas
jabalquinto
jabugo
jaca
jacarilla
jadraque
jaen
jafre
jaitz
jalance
jalon de cameros
jambrina
jamilena
jana, la
jaraba
jarafuel
jaraicejo
jaraiz de la vera
jaramillo de la fuente
jaramillo quemado
jarandilla de la vera
jarilla
jarque de la val
jarque de moncayo
jasa
jatar
jatiel
jaulin
jaurrieta
javea
javier
jayena
jerez de la frontera
jerez de los caballeros
jerez del marquesado
jerica
jerte
jete
jijona
jimena
jimena de la frontera
jimera de libar
jirueque
joarilla de las matas
jodar
jonquera, la
jorba
jorcas
jorquera
josa
josa i tuixen
joyosa, la
juarros de riomoros
juarros de voltoya
jubrique
juia
jumilla
jun
junciana
juncosa
juneda
junta de traslaloma
junta de villalba de losa
jurisdiccion de lara
jurisdiccion de san zadornil
juslapena
justel
juviles
juzbado
juzcar
kanpezu
karrantza harana
kortezubi
kripan
kuartango
la acebeda
la adrada
la alameda de gardon
la alamedilla
la alberca
la alberca de zancara
la albergueria de arganan
la albuera
la aldea de san nicolas
la aldea del obispo
la aldehuela
la algaba
la almarcha
la almolda
la almunia de dona godina
la antigua
la atalaya
la baneza
la baronia de rialb
la bastida
la bisbal d'emporda
la bisbal de montsant
la bisbal del penedes
la bodera
la bouza
la boveda de toro
la cabeza de bejar
la cabrera
la calahorra
la calzada de bejar
la campana
la canada de verich
la canonja
la carlota
la carolina
la carrera
la cellera de ter
la cerollera
la cierva
la codonera
la codosera
la colilla
la coma i la pedra
la coronada
la cuba
la cueva de roa
la cumbre
la encina
la ercina
la estrella
la fatarella
la febro
la figuera
la floresta
la font d'en carros
la font de la figuera
la fregeneda
la fresneda
la frontera
la fuente de san esteban
la fueva
la fuliola
la galera
la gallega
la garganta
la garriga
la garrovilla
la ginebrosa
la gineta
la granada
la granada de rio-tinto
la granadella
la granja
la granja d'escarp
la granja de la costera
la granjuela
la guancha
la guardia
la guardia de jaen
la guijarrosa
la guingueta d'aneu
la haba
la herrera
la hija de dios
la hiniesta
la hinojosa
la hiruela
la horcajada
la horra
la hoya
la hoz de la vieja
la huerce
la iglesuela del cid
la iglesuela del tietar
la iruela
la jana
la jonquera
la joyosa
la lapa
la lastrilla
la linea de la concepcion
la llacuna
la llagosta
la llosa
la llosa de ranes
la losa
la losilla
la luisiana
la malaha
la maso
la mata
la mata de ledesma
la mata de los olmos
la mata de morella
la matanza de acentejo
la matilla
la maya
la mierla
la minosa
la mojonera
la molsosa
la morera
la morera de montsant
la mudarra
la muela
la nava
la nava de ricomalillo
la nava de santiago
la nou de bergueda
la nou de gaia
la nucia
la oliva
la olmeda de jadraque
la orbada
la orotava
la palma d'ebre
la palma de cervello
la palma del condado
la parra
la parra de las vegas
la parrilla
la pedraja de portillo
la pena
la pera
la peraleja
la pernia
la pesga
la pesquera
la peza
la pobla de benifassa
la pobla de cervoles
la pobla de claramunt
la pobla de farnals
la pobla de lillet
la pobla de mafumet
la pobla de massaluca
la pobla de montornes
la pobla de segur
la pobla de vallbona
la pobla del duc
la pobla llarga
la pobla tornesa
la pola de gordon
la portella
la portellada
la poveda de soria
la puebla de alfinden
la puebla de almoradiel
la puebla de arganzon
la puebla de castro
la puebla de cazalla
la puebla de hijar
la puebla de los infantes
la puebla de montalban
la puebla de valdavia
la puebla de valverde
la puebla del rio
la pueblanueva
la puerta de segura
la quar
la rambla
la rapita
la recueja
la redonda
la revilla y ahedo
la riba
la riba de escalote
la riera de gaia
la rinconada
la rinconada de la sierra
la rioja
la robla
la roca de la sierra
la roca del valles
la roda
la roda de andalucia
la romana
la sagrada
la salzadella
la seca
la secuita
la selva de mar
la selva del camp
la senia
la sentiu de sio
la sequera de haza
la serna
la serna del monte
la serrada
la serratella
la seu d'urgell
la sierpe
la solana
la sotonera
la taha
la tala
la tallada d'emporda
la toba
la torre
la torre d'en besora
la torre d'en domenec
la torre de cabdella
la torre de claramunt
la torre de esteban hambran
la torre de fontaubella
la torre de l'espanyol
la torre de les macanes
la torre del valle
la union
la union de campos
la vajol
la vall d'alcala
la vall d'ebo
la vall d'en bas
la vall d'uixo
la vall de bianya
la vall de boi
la vall de gallinera
la vall de laguar
la vansa i fornols
la vecilla
la velles
la victoria
la victoria de acentejo
la vid de bureba
la vid de ojeda
la vid y barrios
la vidola
la vila joiosa
la vilavella
la vilella alta
la vilella baixa
la villa de don fadrique
la viluena
la yesa
la yunta
la zaida
la zarza
la zarza de pumareda
la zarza-perrunal
la zoma
la zubia
labajos
labastida
labores, las
labuerda
lachar
ladrillar
lagartera
lagartos
lagata
lagran
laguardia
lagueruela
laguna dalga
laguna de cameros
laguna de contreras
laguna de duero
laguna de negrillos
laguna del marquesado
lagunaseca
lagunilla
lagunilla del jubera
lahiguera
lakuntza
lalin
laluenga
lalueza
lama, a
lamason
lana
lanaja
lancara
lanciego
landete
lanestosa
langa
langa de duero
langa del castillo
langayo
langreo
languilla
lanjaron
lantadilla
lantaron
lanteira
lantejuela
lantz
lantziego
lanzahita
lanzuela
lapa, la
laperdiguera
lapoblacion
lapuebla de labarca
laracha, a
lardero
laredo
larouco
laroya
larrabetzu
larraga
larraona
larraul
larraun
larrodrigo
larva
lasarte-oria
lascellas-ponzano
lascuarre
laspaules
laspuna
lastras de cuellar
lastras del pozo
lastrilla, la
laudio
laujar de andarax
laukiz
laviana
laxe
layana
layos
laza
lazagurria
lazkao
leaburu
leache
leatxe
lebrija
lecera
lechon
lecinena
lecrin
ledana
ledanca
ledesma
ledesma de la cogolla
ledigos
ledrada
leganes
leganiel
legarda
legaria
legazpi
legorreta
legutio
leintz-gatzaga
leioa
leiro
leitza
leiva
lekeitio
lekunberri
lemoa
lemoiz
lena
lentegi
leon
leotz
leoz
lepe
lerga
lerin
lerma
les
les alqueries
les avellanes i santa linya
les borges blanques
les borges del camp
les cabanyes
les coves de vinroma
les franqueses del valles
les llosses
les masies de roda
les masies de voltrega
les oluges
les piles
les planes d'hostoles
les preses
les useres
les valls d'aguilar
les valls de valira
lesaka
letur
letux
leza
leza de rio leza
lezama
lezaun
lezo
lezuza
librilla
libros
liceras
lidon
liedena
liendo
lierganes
lietor
lijar
lillo
limpias
linares
linares de la sierra
linares de mora
linares de riofrio
linea de la concepcion, la
linyola
litago
lituenigo
lizartza
lizoain-arriasgoiti
lizoainibar-arriasgoiti
llacuna, la
llado
lladorre
lladurs
llagosta, la
llagostera
llamas de la ribera
llambilles
llanars
llanca
llanera
llanera de ranes
llanes
llano de bureba
llano de olmedo
llanos de aridane, los
llanos de tormes, los
llanos del caudillo
llardecans
llauri
llavorsi
lledo
lleida
llera
llerena
llers
lles de cerdanya
lliber
llica d'amunt
llica de vall
llimiana
llinars del valles
lliria
llivia
lloar, el
llobera
llocnou d'en fenollet
llocnou de la corona
llocnou de sant jeroni
llodio
llombai
llorac
llorenc del penedes
lloret de mar
lloret de vistalegre
llosa de ranes, la
llosa, la
lloseta
llosses, les
llubi
lluca
llucena
llucmajor
llutxent
loarre
lobeira
lobera de onsella
lobios
lobon
lobras
lodosa
loeches
logrono
logrosan
loiu
loja
loma de ucieza
lomas
lominchar
lomoviejo
longares
longas
longida
longuida
lopera
loporzano
lora de estepa
lora del rio
loranca de tajuna
lorca
lorcha
loriguilla
lorqui
los alcazares
los altos
los arcos
los ausines
los balbases
los barrios
los barrios de bureba
los barrios de luna
los blazquez
los cerralbos
los corrales
los corrales de buelna
los cortijos
los fayos
los gallardos
los guajares
los hinojosos
los huertos
los llanos de aridane
los llanos de tormes
los marines
los molares
los molinos
los montesinos
los navalmorales
los navalucillos
los olmos
los palacios y villafranca
los pintanos
los pozuelos de calatrava
los rabanos
los realejos
los santos
los santos de la humosa
los santos de maimona
los silos
los tojos
los valdecolmenas
los villares
los villares de soria
los yebenes
losa del obispo
losa, la
losacino
losacio
losar de la vera
losar del barco, el
loscorrales
loscos
losilla, la
lourenza
lousame
lozoya
lozoyuela-navas-sieteiglesias
lubian
lubrin
lucainena de las torres
lucar
lucena
lucena de jalon
lucena del cid
lucena del puerto
luceni
luciana
lucillo
lucillos
ludiente
luelmo
luena
luesia
luesma
lugo
lugros
luisiana, la
lujar
lumbier
lumbrales
lumbreras de cameros
lumpiaque
luna
lupiana
lupinen-ortilla
lupion
luque
luquin
luyego
luzaga
luzaide
luzon
macael
macanet de cabrenys
macanet de la selva
macastre
maceda
machacon
macharaviaya
macotera
madarcos
maderal, el
maderuelo
madremanya
madrid
madridanos
madridejos
madrigal de la vera
madrigal de las altas torres
madrigal del monte
madrigalejo
madrigalejo del monte
madrigueras
madronal
madronera
madrono, el
maella
maello
magacela
magallon
magan
magana
magaz de cepeda
magaz de pisuerga
maguilla
mahamud
mahide
mahora
maia de montcal
maials
maicas
maillo, el
mainar
maire de castroponce
mairena del alcor
mairena del aljarafe
majadahonda
majadas
majadas, las
majaelrayo
majan
malaga
malaga del fresno
malagon
malaguilla
malaha, la
malanquilla
malcocinado
malda
malejan
malgrat de mar
malla
mallabia
mallen
malon
malpartida
malpartida de caceres
malpartida de corneja
malpartida de la serena
malpartida de plasencia
malpica de bergantinos
malpica de tajo
maluenda
malva
mamblas
mambrilla de castrejon
mambrillas de lara
mamolar
manacor
manaria
mancera de abajo
mancera de arriba
mancha real
manchita
manchones
manciles
mancor de la vall
mandayona
maneru
manganeses de la lampreana
manganeses de la polvorosa
manilva
manises
manjabalago y ortigosa de rioalmar
manjarres
manlleu
manon
manquillos
manresa
mansilla de la sierra
mansilla de las mulas
mansilla mayor
mantiel
mantinos
manuel
manueta
manzanal de arriba
manzanal de los infantes
manzanal del barco
manzanares
manzanares de rioja
manzanares el real
manzaneda
manzaneque
manzanera
manzanilla
manzanillo
manzano, el
mao
maqueda
mara
maracena
marana
maranchon
maranon
marazoleja
marazuela
marbella
marca
marchagaz
marchal
marchamalo
marchena
marcilla
marcilla de campos
margalef
marganell
maria
maria de huerva
maria de la salut
mariana
marin
marina de cudeyo
marinaleda
marines
marines, los
marjaliza
markina-xemein
marlin
marmolejo
marracos
marratxi
marrupe
martiago
martiherrero
martin de la jara
martin de yeltes
martin del rio
martin miguel
martin munoz de la dehesa
martin munoz de las posadas
martinamor
martinez
martorell
martorelles
martos
marugan
maruri-jatabe
marzales
mas de barberans
mas de las matas
masarac i vilarnadal
mascaraque
masdenverge
masegosa
masegoso
masegoso de tajuna
maside
masies de roda, les
masies de voltrega, les
masllorenc
masnou, el
maso, la
maspujols
masquefa
masroig, el
massalaves
massalcoreig
massalfassar
massamagrell
massanassa
massanes
massoteres
masueco
mata de alcantara
mata de cuellar
mata de ledesma, la
mata de los olmos, la
mata de morella, la
mata, la
matabuena
matadeon de los oteros
matadepera
matalebreras
matallana de torio
matamala de almazan
matanza
matanza de acentejo, la
matapozuelos
mataro
matarrubia
matet
matilla de arzon
matilla de los canos
matilla de los canos del rio
matilla la seca
matilla, la
matillas
matute
maya, la
mayalde
mayorga
mazaleon
mazarambroz
mazarete
mazaricos
mazariegos
mazarron
mazcuerras
mazuecos
mazuecos de valdeginate
mazuela
meano
mecerreyes
meco
medellin
mediana de aragon
mediana de voltoya
medina de las torres
medina de pomar
medina de rioseco
medina del campo
medina sidonia
medinaceli
medinilla
medio cudeyo
mediona
medranda
medrano
megeces
megina
meira
meis
mejorada
mejorada del campo
melgar de abajo
melgar de arriba
melgar de fernamental
melgar de tera
melgar de yuso
meliana
melida
melide
melilla
melon
melque de cercos
membibre de la hoz
membribe de la sierra
membrilla
membrillera
membrio
menaka
menarguens
menasalbas
mendaro
mendata
mendavia
mendaza
mendexa
mendigorria
meneses de campos
mengabril
mengamunoz
mengibar
mentrida
mequinenza
meranges
merca, a
mercadal, es
merida
merindad de cuesta-urria
merindad de montija
merindad de rio ubierna
merindad de sotoscueva
merindad de valdeporres
merindad de valdivielso
meruelo
mesas de ibor
mesas, las
mesegar de corneja
mesegar de tajo
mesia
mesones de isuela
mestanza
metauten
mezalocha
mezquita de jarque
mezquita, a
miajadas
mianos
micereces de tera
micieces de ojeda
miedes de aragon
miedes de atienza
miengo
miera
mieres
mierla, la
mieza
migjorn gran, es
miguel esteban
miguelanez
miguelturra
mijares
mijas
mila, el
milagro
milagros
milano, el
millana
millanes
millares
millena
milles de la polvorosa
milmarcos
minas de riotinto
minaya
minglanilla
mingorria
mino
mino de medinaceli
mino de san esteban
minosa, la
mira
mirabel
mirabueno
miraflores de la sierra
mirafuentes
miralcamp
miralrio
miramar
mirambel
miranda de arga
miranda de azan
miranda de ebro
miranda del castanar
mirandilla
miraveche
miravet
miravete de la sierra
miron, el
mironcillo
miruena de los infanzones
mislata
moana
mocejon
mochales
moclin
moclinejo
modubar de la emparedada
moeche
mogan
mogarraz
mogente
moguer
mohedas de granadilla
mohedas de la jara
mohernando
moia
moixent
mojacar
mojados
mojonera, la
molacillos
molar, el
molares, los
molezuelas de la carballeda
molina de aragon
molina de segura
molinaseca
molinicos
molinillo
molinos
molinos de duero
molinos, los
molins de rei
molledo
mollerussa
mollet de peralada
mollet del valles
mollina
mollo
molsosa, la
molvizar
mombeltran
momblona
mombuey
monachil
monasterio
monasterio de la sierra
monasterio de rodilla
monasterio de vega
moncada
moncalvillo
moncofa
monda
mondariz
mondariz-balneario
mondejar
mondonedo
mondragon
monegrillo
monesma y cajigar
monesterio
moneva
monfarracinos
monfero
monflorite-lascasas
monforte de la sierra
monforte de lemos
monforte de moyuela
monforte del cid
monistrol de calders
monistrol de montserrat
monleon
monleras
monovar
monover
monreal
monreal de ariza
monreal del campo
monreal del llano
monroy
monroyo
monsagro
monsalupe
mont-ral
mont-ras
mont-roig del camp
montagut i oix
montalban
montalban de cordoba
montalbanejo
montalbo
montalvos
montamarta
montan
montanchez
montanejos
montanuy
montarron
montaverner
montblanc
montbrio del camp
montcada
montcada i reixac
montclar
monteagudo
monteagudo de las salinas
monteagudo de las vicarias
monteagudo del castillo
montealegre de campos
montealegre del castillo
montearagon
montecorto
montederramo
montefrio
montehermoso
montejaque
montejicar
montejo
montejo de arevalo
montejo de la sierra
montejo de la vega de la serrezuela
montejo de tiermes
montella i martinet
montellano
montemayor
montemayor de pililla
montemayor del rio
montemolin
montenegro de cameros
monterde
monterde de albarracin
monterrei
monterroso
monterrubio
monterrubio de armuna
monterrubio de la demanda
monterrubio de la serena
monterrubio de la sierra
montesa
montesclaros
montesinos, los
montesquiu
montferrer i castellbo
montferri
montgai
montgat
montichelvo
montiel
montijo
montilla
montillana
montitxelvo
montizon
montmajor
montmaneu
montmell, el
montmelo
montoliu de lleida
montoliu de segarra
monton
montorio
montornes de segarra
montornes del valles
montoro
montroi
montroy
montseny
montserrat
montuiri
monturque
monzon
monzon de campos
mora
mora d'ebre
mora de rubielos
mora la nova
moradillo de roa
moral de calatrava
moral de hornuez
moral de la reina
moral de sayago
moraleda de zafayona
moraleja
moraleja de enmedio
moraleja de las panaderas
moraleja de matacabras
moraleja de sayago
moraleja del vino
morales de campos
morales de rey
morales de toro
morales de valverde
morales del vino
moralina
moralzarzal
morana
morasverdes
morata de jalon
morata de jiloca
morata de tajuna
moratalla
moratilla de los meleros
moratinos
morcillo
morcin
moreda araba
moreda de alava
morelabor
morell, el
morella
morenilla
morentin
morera de montsant, la
morera, la
moreruela de los infanzones
moreruela de tabara
mores
morga
moriles
morille
morinigo
moriscos
moron de almazan
moron de la frontera
moronta
moros
mos
moscardon
mosqueruela
mostoles
mota de altarejos
mota del cuervo
mota del marques
motilla del palancar
motilleja
motril
moya
moyuela
mozarbez
mozoncillo
mozota
mucientes
muda
mudarra, la
muduex
muel
muela, la
muelas de los caballeros
muelas del pan
mues
muga de sayago
mugardos
muinos
mula
munana
mundaka
munebrega
munera
mungia
munico
muniesa
munilla
munitibar-arbatzegi gerrikaitz
munogalindo
munogrande
munomer del peco
munopedro
munopepe
munosancho
munotello
munoveros
muntanyola
mura
muras
murchante
murcia
murero
murias de paredes
muriel
muriel de la fuente
muriel viejo
murieta
murillo de gallego
murillo de rio leza
murillo el cuende
murillo el fruto
murla
muro
muro de aguas
muro de alcoy
muro en cameros
muros
muros de nalon
murtas
murueta
muruzabal
museros
muskiz
mutiloa
mutriku
mutxamel
muxia
muxika
nabarniz
nabaskoze
nacimiento
nafria de ucero
najera
nalda
nalec
nambroca
naquera
narboneta
naron
narrillos del alamo
narrillos del rebollar
narros
narros de matalayegua
narros de salduena
narros del castillo
narros del puerto
naut aran
nava
nava de arevalo
nava de bejar
nava de francia
nava de la asuncion
nava de ricomalillo, la
nava de roa
nava de santiago, la
nava de sotrobal
nava del barco
nava del rey
nava, la
navacarros
navacepedilla de corneja
navacerrada
navaconcejo
navadijos
navaescurial
navafria
navahermosa
navahondilla
navajas
navajun
naval
navalacruz
navalafuente
navalagamella
navalcan
navalcarnero
navaleno
navales
navalilla
navalmanzano
navalmoral
navalmoral de bejar
navalmoral de la mata
navalmoralejo
navalmorales, los
navalonguilla
navalosa
navalperal de pinares
navalperal de tormes
navalpino
navalucillos, los
navaluenga
navalvillar de ibor
navalvillar de pela
navamorales
navamorcuende
navaquesera
navarcles
navardun
navares de ayuso
navares de enmedio
navares de las cuevas
navaridas
navarra
navarredonda de gredos
navarredonda de la rinconada
navarredonda y san mames
navarredondilla
navarres
navarrete
navarrevisca
navas
navas de bureba
navas de estena
navas de jadraque, las
navas de jorquera
navas de la concepcion, las
navas de oro
navas de riofrio
navas de san antonio
navas de san juan
navas del madrono
navas del marques, las
navas del rey
navascues
navasfrias
navata
navatalgordo
navatejares
naves
navezuelas
navia
navia de suarna
navianos de valverde
nazar
nebreda
neda
negredo
negreira
negrilla de palencia
negueira de muniz
neila
neila de san miguel
nepas
nerja
nerpio
nerva
nestares
nevada
neves, as
niebla
nieva
nieva de cameros
nigran
niguelas
niguella
niharra
nijar
nivar
noalejo
noblejas
noceda del bierzo
noez
nogais, as
nogal de las huertas
nogales
nogueira de ramuin
noguera de albarracin
nogueras
nogueruelas
noia
noja
nolay
nombela
nombrevilla
nonaspe
norena
nou de bergueda, la
nou de gaia, la
novales
novallas
novelda
noves
novetle
noviercas
novillas
nucia, la
nueno
nueva carteya
nueva villa de las torres
nuevalos
nuevo baztan
nuez de ebro
nules
nulles
numancia de la sagra
nuno gomez
nunomoral
o barco de valdeorras
o bolo
o carballino
o corgo
o grove
o incio
o irixo
o paramo
o pereiro de aguiar
o pino
o porrino
o rosal
o savinao
o valadouro
o vicedo
obanos
obejo
obon
ocana
ocentejo
ochagavia
ochanduri
oco
ocon
oden
odena
odieta
odon
oencia
ogassa
ogijares
ohanes
oia
oiartzun
oibar
oimbra
oiz
ojacastro
ojen
ojos
ojos negros
ojos-albos
okondo
olaberria
olaibar
olazagutia
olazti
olba
olea de boedo
oleiros
olejua
olerdola
olesa de bonesvalls
olesa de montserrat
oliana
olias del rey
oliete
oliola
olite
olius
oliva
oliva de la frontera
oliva de merida
oliva de plasencia
oliva, la
olivar, el
olivares
olivares de duero
olivares de jucar
olivella
olivenza
ollaran
ollauri
olleria, l'
olmeda de cobeta
olmeda de jadraque, la
olmeda de la cuesta
olmeda de las fuentes
olmeda del rey
olmedilla de alarcon
olmedilla de eliz
olmedillo de roa
olmedo
olmedo de camaces
olmillos de castro
olmillos de muno
olmos de esgueva
olmos de ojeda
olmos de penafiel
olmos, los
olocau
olocau del rey
olombrada
oloritz
oloriz
olost
olot
oltza zendea
oluges, les
olula de castro
olula del rio
olvan
olvega
olvena
olvera
olves
omanas, las
omellons, els
omells de na gaia, els
ona
onati
oncala
onda
ondara
ondarroa
onil
onis
ontigola
ontinena
ontinyent
ontur
onzonilla
oquillas
orba
orbada, la
orbaizeta
orbaneja riopico
orbara
orbita
orcajo
orce
orcera
ordes
ordial, el
ordis
ordizia
orduna
orea
orejana
orellana de la sierra
orellana la vieja
orendain
orera
ores
orexa
organya
orgaz
orgiva
oria
orihuela
orihuela del tremedal
orio
oris
orisoain
orista
orkoien
ormaiztegi
orontze
oronz
oropesa
oropesa del mar
oroso
orotava, la
orotz-betelu
oroz-betelu
orozko
orpesa
orpi
orreaga
orrios
orrius
ortigosa de cameros
ortigosa de pestano
ortigosa del monte
ortigueira
ortuella
orusco de tajuna
orxa, l'
orxeta
os blancos
os de balaguer
osa de la vega
oseja
oseja de sajambre
osera de ebro
oso, el
osor
osornillo
osorno la mayor
ossa de montiel
osso de cinca
osso de sio
osuna
oteiza
otero
otero de bodas
otero de herreros
otivar
otos
otsagabia
otxandio
ourense
ourol
outeiro de rei
outes
oviedo
oyon-oion
oza-cesuras
pacs del penedes
paderne
paderne de allariz
padiernos
padilla de abajo
padilla de arriba
padrenda
padron
padrones de bureba
padul
padules
paiporta
pais vasco
pajara
pajarejos
pajares de adaja
pajares de la laguna
pajares de la lampreana
pajares de los oteros
pajaron
pajaroncillo
palacios de goda
palacios de la sierra
palacios de la valduerna
palacios de riopisuerga
palacios de sanabria
palacios del arzobispo
palacios del pan
palacios del sil
palacios y villafranca, los
palaciosrubios
palafolls
palafrugell
palamos
palanques
palas de rei
palau d'anglesola, el
palau de santa eulalia
palau-sator
palau-saverdera
palau-solita i plegamans
palazuelo de vedija
palazuelos de eresma
palazuelos de la sierra
palazuelos de muno
palencia
palencia de negrilla
palenciana
palenzuela
pallaresos, els
palleja
palma
palma d'ebre, la
palma de cervello, la
palma de gandia
palma del condado, la
palma del rio
palmaces de jadraque
palmar de troya, el
palmas de gran canaria, las
palmas, las
palmera
palo
palol de revardit
palomar de arroyos
palomar, el
palomares del campo
palomares del rio
palomas
palomeque
palomera
palomero
palos de la frontera
pals
pampaneira
pampliega
pamplona
pancorbo
pancrudo
paniza
panticosa
pantoja
panton
papatrigo
papiol, el
paracuellos
paracuellos de jarama
paracuellos de jiloca
paracuellos de la ribera
parada de arriba
parada de rubiales
parada de sil
paradas
paradela
paradinas de san juan
paramo de boedo
paramo del sil
paramo, o
parauta
parcent
pardilla
pardines
pardos
paredes
paredes de escalona
paredes de nava
paredes de siguenza
pareja
parets del valles
parla
parlava
parra de las vegas, la
parra, la
parral, el
parras de castellote, las
parres
parrilla, la
parrillas
partaloa
partido de la sierra en tobalina
pasaia
pasaron de la vera
pascualcobo
paso, el
passanant i belltall
pastores
pastoriza, a
pastrana
pastriz
paterna
paterna de rivera
paterna del campo
paterna del madera
paterna del rio
patones
pau
pauls
pavias
paymogo
payo de ojeda
payo, el
pazos de borben
pazuengos
peal de becerro
pechina
pedernoso, el
pedrafita do cebreiro
pedraja de portillo, la
pedrajas de san esteban
pedralba
pedralba de la praderia
pedraza
pedraza de alba
pedraza de campos
pedregal, el
pedreguer
pedrera
pedret i marza
pedrezuela
pedro abad
pedro bernardo
pedro martinez
pedro munoz
pedro-rodriguez
pedroche
pedrola
pedroneras, las
pedrosa de duero
pedrosa de la vega
pedrosa de rio urbel
pedrosa del paramo
pedrosa del principe
pedrosa del rey
pedrosas, las
pedrosillo de alba
pedrosillo de los aires
pedrosillo el ralo
pedroso
pedroso de acim
pedroso de la armuna, el
pedroso, el
pegalajar
pego
pego, el
peguerinos
pelabravo
pelahustan
pelarrodriguez
pelayos
pelayos de la presa
pelayos del arroyo
peleagonzalo
peleas de abajo
peligros
pena, la
penacaballera
penacerrada-urizaharra
penafiel
penaflor
penaflor de hornija
penagos
penaguila
penalba
penalba de avila
penalen
penalsordo
penalver
penamellera alta
penamellera baja
penaparda
penaranda de bracamonte
penaranda de duero
penarandilla
penarroya de tastavins
penarroya-pueblonuevo
penarrubia
penas de riglos, las
penas de san pedro
penascosa
penausende
penelles
peniscola
pepino
peque
pera, la
peracense
perafita
perafort
peral de arlanza
peral, el
peralada
peraleda de la mata
peraleda de san roman
peraleda del zaucejo
peraleja, la
peralejos
peralejos de abajo
peralejos de arriba
peralejos de las truchas
perales
perales de tajuna
perales del alfambra
perales del puerto
peralta
peralta de alcofea
peralta de calasanz
peraltilla
peralveche
peramola
peranzanes
perarrua
perdigon, el
perdiguera
pereiro de aguiar, o
perello, el
perena de la ribera
pereruela
periana
perilla de castro
pernia, la
peromingo
perosillo
peroxa, a
pertusa
pesaguero
pescueza
pesga, la
pesoz
pesquera
pesquera de duero
pesquera, la
petilla de aragon
petin
petra
petrer
petres
petrola
peza, la
pezuela de las torres
pias
picanya
picassent
picazo, el
picon
piedrabuena
piedrahita
piedrahita de castro
piedralaves
piedramillera
piedras albas
piedratajada
pielagos
piera
piernigas
pilar de la horadada
pilas
piles
piles, les
pilona
pina de campos
pina de ebro
pina de esgueva
pina de montalgrao
pinar
pinar de el hierro, el
pinar, el
pinarejo
pinarejos
pinarnegrillo
pineda de giguela
pineda de la sierra
pineda de mar
pineda trasmonte
pinedas
pinel de abajo
pinel de arriba
pinell de brai, el
pinell de solsones
pinero, el
pinet
pinilla de jadraque
pinilla de los barruecos
pinilla de los moros
pinilla de molina
pinilla de toro
pinilla del campo
pinilla del valle
pinilla trasmonte
pinillos
pino de tormes, el
pino del oro
pino del rio
pino, o
pinofranqueado
pinor
pinos
pinos genil
pinos puente
pinos, el
pinoso
pinseque
pintanos, los
pinto
pinuecar-gandullas
piornal
pioz
piqueras
piqueras del castillo
pira
piraces
pitarque
pitiegua
pitillas
pizarra
pizarral
pla de santa maria, el
pla del penedes, el
plan
planes
planes d'hostoles, les
planoles
plans de sio, els
plasencia
plasencia de jalon
plasenzuela
pleitas
plenas
plentzia
pliego
plou
poal, el
pobla de benifassa, la
pobla de cervoles, la
pobla de claramunt, la
pobla de farnals, la
pobla de lillet, la
pobla de mafumet, la
pobla de massaluca, la
pobla de montornes, la
pobla de segur, la
pobla de vallbona, la
pobla del duc, la
pobla llarga, la
pobla tornesa, la
pobla, sa
poblacion de arroyo
poblacion de campos
poblacion de cerrato
pobladura de pelayo garcia
pobladura de valderaduey
pobladura del valle
poble nou de benitatxell, el
poblete
poblets, els
pobo de duenas, el
pobo, el
poboleda
pobra de trives, a
pobra do brollon, a
pobra do caraminal, a
poio
pol
pola de gordon, la
polaciones
polan
polanco
polenino
polentinos
policar
polinya
polinya de xuquer
pollenca
pollos
polop
polopos
pomar de valdivia
pomer
ponferrada
ponga
pont d'armentera, el
pont de bar, el
pont de molins
pont de suert, el
pont de vilomara i rocafort, el
ponte caldelas
ponteareas
ponteceso
pontecesures
pontedeume
pontedeva
pontenova, a
pontes de garcia rodriguez, as
pontevedra
pontils
pontons
pontos
ponts
porcuna
porqueira
porqueres
porrera
porreres
porrino, o
port de la selva, el
portaje
portalrubio de guadamejud
portas
portbou
portell de morella
portella, la
portellada, la
portezuelo
portilla
portillo
portillo de soria
portillo de toledo
porto
porto do son
portomarin
portugalete
portugos
porzuna
posada de valdeon
posadas
potes
potries
poveda
poveda de la sierra
poveda de las cintas
poveda de soria, la
povedilla
poyales del hoyo
poyatos
poza de la sal
poza de la vega
pozal de gallinas
pozaldez
pozalmuro
pozan de vero
pozanco
pozo alcon
pozo canada
pozo de almoguera
pozo de guadalajara
pozo de urama
pozo-lorente
pozoamargo
pozoantiguo
pozoblanco
pozohondo
pozondon
pozorrubielos de la mancha
pozorrubio de santiago
pozos de hinojo
pozuel de ariza
pozuel del campo
pozuelo
pozuelo de alarcon
pozuelo de aragon
pozuelo de calatrava
pozuelo de la orden
pozuelo de tabara
pozuelo de zarzon
pozuelo del paramo
pozuelo del rey
pozuelo, el
pozuelos de calatrava, los
pradanos de bureba
pradanos de ojeda
pradejon
pradell de la teixeta
pradena
pradena de atienza
pradena del rincon
prades
pradilla de ebro
pradillo
prado
prado de la guzpena
prado del rey
pradoluengo
prados redondos
pradosegar
prat de comte
prat de llobregat, el
pratdip
prats de llucanes
prats de rei, els
prats i sansor
pravia
preixana
preixens
prejano
premia de dalt
premia de mar
presencio
preses, les
priaranza del bierzo
priego
priego de cordoba
principado de asturias
prioro
proaza
provencio, el
prullans
pruna
pucol
puebla de alborton
puebla de alcocer
puebla de alfinden, la
puebla de almenara
puebla de almoradiel, la
puebla de arenoso
puebla de arganzon, la
puebla de azaba
puebla de belena
puebla de castro, la
puebla de cazalla, la
puebla de don fadrique
puebla de don rodrigo
puebla de guzman
puebla de hijar, la
puebla de la calzada
puebla de la reina
puebla de la sierra
puebla de lillo
puebla de los infantes, la
puebla de montalban, la
puebla de obando
puebla de pedraza
puebla de san medel
puebla de san miguel
puebla de sanabria
puebla de sancho perez
puebla de valdavia, la
puebla de valles
puebla de valverde, la
puebla de yeltes
puebla del maestre
puebla del principe
puebla del prior
puebla del rio, la
puebla del salvador
pueblanueva, la
pueblica de valverde
pueblonuevo de miramontes
pueblonuevo del guadiana
puendeluna
puente de domingo florez
puente de genave
puente de montanana
puente del arzobispo, el
puente del congosto
puente genil
puente la reina
puente la reina de jaca
puente viesgo
puentedura
puentes viejas
puerta de segura, la
puertas
puerto castilla
puerto de bejar
puerto de la cruz
puerto de san vicente
puerto de santa cruz
puerto de santa maria, el
puerto del rosario
puerto lapice
puerto lumbreras
puerto moral
puerto real
puerto seguro
puerto serrano
puertolas
puertollano
puertomingalvo
pueyo
pueyo de araguas, el
pueyo de santa cruz
puig de santa maria, el
puig-reig
puigcerda
puigdalber
puiggros
puigpelat
puigpunyent
puigverd d'agramunt
puigverd de lleida
puiu
pujalt
pujerra
pulgar
pulianas
pulpi
punta umbria
puntagorda
puntallana
punxin
puras
purchena
purujosa
purullena
quar, la
quart
quart de les valls
quart de poblet
quartell
quatretonda
quatretondeta
quel
quemada
quentar
quer
queralbs
quero
querol
quesa
quesada
quicena
quijorna
quinoneria
quintana de la serena
quintana del castillo
quintana del marco
quintana del pidio
quintana del puente
quintana redonda
quintana y congosto
quintanabureba
quintanaelez
quintanaortuno
quintanapalla
quintanar de la orden
quintanar de la sierra
quintanar del rey
quintanas de gormaz
quintanavides
quintanilla de arriba
quintanilla de la mata
quintanilla de onesimo
quintanilla de onsona
quintanilla de trigueros
quintanilla de urz
quintanilla del agua y tordueles
quintanilla del coco
quintanilla del molar
quintanilla del monte
quintanilla del olmo
quintanilla san garcia
quintanilla vivar
quintanillas, las
quintela de leirado
quinto
quiroga
quiros
quiruelas de vidriales
quismondo
rabade
rabanales
rabanera
rabanera del pinar
rabano
rabano de aliste
rabanos
rabanos, los
rabe de las calzadas
rabos
rada de haro
rafal
rafales
rafelbunyol
rafelcofer
rafelguaraf
rafol d'almunia, el
rafol de salem
ragama
ragol
rairiz de veiga
rajadell
ramales de la victoria
rambla, la
ramiras
ramiro
rapariegos
rapita, la
rascafria
rasillo de cameros, el
rasines
rasquera
rasueros
real
real de gandia, el
real de la jara, el
real de san vicente, el
real sitio de san ildefonso
realejos, los
rebollar
rebolledo de la torre
rebollo
rebollosa de jadraque
recas
recueja, la
recuenco, el
recuerda
redal, el
redecilla del camino
redecilla del campo
redonda, la
redondela
redovan
reduena
regencos
region de murcia
regueras de arriba
regueras, las
regumiel de la sierra
reillo
reina
reinosa
reinoso
reinoso de cerrato
relleu
rellinars
rello
remolinos
remondo
rena
renau
renedo de esgueva
renedo de la vega
renera
renieblas
reocin
requejo
requena
requena de campos
respenda de la pena
retamal de llerena
retamoso de la jara
retascon
retiendas
retortillo
retortillo de soria
retuerta
retuerta del bullaque
reus
revellinos
revenga de campos
revilla de collazos
revilla del campo
revilla vallejera
revilla y ahedo, la
revillarruz
reyero
rezmondo
reznos
riaguas de san bartolome
rialp
riano
rianxo
riaza
riba de escalote, la
riba de saelices
riba, la
riba-roja d'ebre
riba-roja de turia
ribadavia
ribadedeva
ribadeo
ribadesella
ribadumia
ribaforada
ribafrecha
ribamontan al mar
ribamontan al monte
ribas de campos
ribas de sil
ribatejada
ribeira
ribeira de piquin
ribera alta
ribera baja
ribera d'ondara
ribera d'urgellet
ribera de arriba
ribera del fresno
riberos de la cueza
ribes de freser
ribesalbes
ribota
ricla
ricote
riego de la vega
riello
riells i viabrea
rielves
riera de gaia, la
rillo
rillo de gallo
rincon de la victoria
rincon de soto
rinconada de la sierra, la
rinconada, la
riner
riocabado
riocavado de la sierra
riodeva
riofrio
riofrio de aliste
riofrio de riaza
riofrio del llano
riogordo
rioja
rioja, la
riola
riolobos
rionansa
rionegro del puente
riopar
rios
riosa
rioseco de soria
rioseco de tapia
riotorto
riotuerto
ripoll
ripollet
risco
riu de cerdanya
riudarenes
riudaura
riudecanyes
riudecols
riudellots de la selva
riudoms
riumors
rivas-vaciamadrid
rivilla de barajas
roa
roales
roales de campos
robla, la
robladillo
robleda
robleda-cervantes
robledillo de gata
robledillo de la jara
robledillo de la vera
robledillo de mohernando
robledillo de trujillo
robledo
robledo de chavela
robledo de corpes
robledo del mazo
robledo, el
robledollano
robliza de cojos
robregordo
robres
robres del castillo
roca de la sierra, la
roca del valles, la
rocafort
rocafort de queralt
rociana del condado
roda de andalucia, la
roda de bera
roda de eresma
roda de ter
roda, la
rodeiro
rodenas
rodezno
rodonya
roelos de sayago
rois
rojales
rojas
rollamienta
rollan
romana, la
romangordo
romanillos de atienza
romanones
romanos
romanzado
romeral, el
roncal
roncesvalles
ronda
ronquillo, el
roperuelos del paramo
roquetas de mar
roquetes
rosal de la frontera
rosal, o
rosalejo
rosario, el
roses
rosinos de la requejada
rossell
rossello
rota
rotgla i corbera
rotova
roturas
rourell, el
royo, el
royuela
royuela de rio franco
rozalen del monte
rozas de madrid, las
rozas de puerto real
rozas de valdearroyo, las
rua, a
ruanes
rubena
rubi
rubi de bracamonte
rubia
rubiales
rubielos de la cerida
rubielos de mora
rubio
rubio, el
rubite
rublacedo de abajo
rucandio
rueda
rueda de jalon
rueda de la sierra
ruente
ruesca
ruesga
rugat
ruidera
ruiloba
rupia
rupit i pruit
rus
rute
sabadell
sabero
sabinan
sabinanigo
sabiote
sacanet
sacecorbo
saceda-trasierra
sacedon
saceruela
sacramenia
sada
sadaba
saelices
saelices de la sal
saelices de mayorga
saelices el chico
sagas
sagra
sagrada, la
sagunt
sagunto
sahagun
sahugo, el
sahun
sajazarra
salamanca
salar
salares
salas
salas altas
salas bajas
salas de bureba
salas de los infantes
salas de pallars
salce
salceda de caselas
salcedillo
saldana
saldana de burgos
saldeana
saldes
saldias
saldon
salduero
salem
sales de llierca
salillas
salillas de jalon
salinas
salinas de oro
salinas de pisuerga
salinas del manzano
salines, ses
salinillas de bureba
sallent
sallent de gallego
salmeron
salmeroncillos
salmoral
salobral
salobre
salobrena
salomo
salorino
salou
salt
salteras
salvacanete
salvadios
salvador de zapardiel
salvaleon
salvaterra de mino
salvatierra
salvatierra de esca
salvatierra de los barros
salvatierra de santiago
salvatierra de tormes
salzadella, la
samaniego
samboal
samir de los canos
samos
samper de calanda
samper del salz
san adrian
san adrian de juarros
san adrian del valle
san agustin
san agustin del guadalix
san agustin del pozo
san amaro
san andres del congosto
san andres del rabanedo
san andres del rey
san andres y sauces
san antonio de benageber
san asensio
san bartolome
san bartolome de bejar
san bartolome de corneja
san bartolome de la torre
san bartolome de las abiertas
san bartolome de pinares
san bartolome de tirajana
san carlos del valle
san cebrian de campos
san cebrian de castro
san cebrian de mazote
san cebrian de muda
san cibrao das vinas
san clemente
san cristobal de boedo
san cristobal de cuellar
san cristobal de entrevinas
san cristobal de la cuesta
san cristobal de la laguna
san cristobal de la polantera
san cristobal de la vega
san cristobal de segovia
san cristovo de cea
san emiliano
san esteban de gormaz
san esteban de la sierra
san esteban de litera
san esteban de los patos
san esteban de nogales
san esteban de zapardiel
san esteban del molar
san esteban del valle
san felices
san felices de buelna
san felices de los gallegos
san fernando
san fernando de henares
san fulgencio
san garcia de ingelmos
san isidro
san javier
san jorge
san jose del valle
san juan de aznalfarache
san juan de gredos
san juan de la encinilla
san juan de la nava
san juan de la rambla
san juan de plan
san juan del molinillo
san juan del monte
san juan del olmo
san juan del puerto
san justo
san justo de la vega
san leonardo de yague
san llorente
san lorenzo de calatrava
san lorenzo de el escorial
san lorenzo de la parrilla
san lorenzo de tormes
san mames de burgos
san mames de campos
san martin de boniches
san martin de la vega
san martin de la vega del alberche
san martin de la virgen de moncayo
san martin de montalban
san martin de oscos
san martin de pusa
san martin de rubiales
san martin de trevejo
san martin de unx
san martin de valdeiglesias
san martin de valderaduey
san martin de valveni
san martin del castanar
san martin del pimpollar
san martin del rey aurelio
san martin del rio
san martin del tesorillo
san martin y mudrian
san mateo de gallego
san miguel de abona
san miguel de aguayo
san miguel de bernuy
san miguel de corneja
san miguel de la ribera
san miguel de salinas
san miguel de serrezuela
san miguel de valero
san miguel del arroyo
san miguel del cinca
san miguel del pino
san miguel del robledo
san miguel del valle
san millan
san millan de la cogolla
san millan de lara
san millan de los caballeros
san millan de yecora
san morales
san munoz
san nicolas del puerto
san pablo de la moraleja
san pablo de los montes
san pascual
san pedro
san pedro bercianos
san pedro de ceque
san pedro de gaillos
san pedro de la nave-almendra
san pedro de latarce
san pedro de merida
san pedro de rozados
san pedro del arroyo
san pedro del pinatar
san pedro del romeral
san pedro del valle
san pedro manrique
san pedro palmiches
san pelayo
san pelayo de guarena
san rafael del rio
san roman de cameros
san roman de hornija
san roman de la cuba
san roman de los montes
san roque
san roque de riomiera
san sadurnino
san salvador
san sebastian
san sebastian de la gomera
san sebastian de los ballesteros
san sebastian de los reyes
san silvestre de guzman
san tirso de abres
san torcuato
san vicente de alcantara
san vicente de arevalo
san vicente de la barquera
san vicente de la cabeza
san vicente de la sonsierra
san vicente del palacio
san vicente del raspeig
san vicente del valle
san vitero
san xoan de rio
sanauja
sancedo
sanchidrian
sanchon de la ribera
sanchon de la sagrada
sanchonuno
sanchorreja
sanchotello
sancti-spiritus
sandias
sando
sanet y negrals
sangarcia
sangarren
sanguesa
sanlucar de barrameda
sanlucar de guadiana
sanlucar la mayor
sansol
sant adria de besos
sant agusti de llucanes
sant andreu de la barca
sant andreu de llavaneres
sant andreu salou
sant aniol de finestres
sant antoni de portmany
sant antoni de vilamajor
sant bartomeu del grau
sant boi de llobregat
sant boi de llucanes
sant cebria de vallalta
sant celoni
sant climent de llobregat
sant climent sescebes
sant cugat del valles
sant cugat sesgarrigues
sant esteve de la sarga
sant esteve de palautordera
sant esteve sesrovires
sant feliu de buixalleu
sant feliu de codines
sant feliu de guixols
sant feliu de llobregat
sant feliu de pallerols
sant feliu sasserra
sant ferriol
sant fost de campsentelles
sant fruitos de bages
sant gregori
sant guim de freixenet
sant guim de la plana
sant hilari sacalm
sant hipolit de voltrega
sant iscle de vallalta
sant jaume d'enveja
sant jaume de frontanya
sant jaume de llierca
sant jaume dels domenys
sant joan
sant joan d'alacant
sant joan de labritja
sant joan de les abadesses
sant joan de mollet
sant joan de moro
sant joan de vilatorrada
sant joan despi
sant joan les fonts
sant joanet
sant jordi
sant jordi desvalls
sant josep de sa talaia
sant julia de cerdanyola
sant julia de ramis
sant julia de vilatorta
sant julia del llor i bonmati
sant just desvern
sant llorenc d'hortons
sant llorenc de la muga
sant llorenc de morunys
sant llorenc des cardassar
sant llorenc savall
sant lluis
sant marti d'albars
sant marti de centelles
sant marti de llemena
sant marti de riucorb
sant marti de tous
sant marti sarroca
sant marti sesgueioles
sant marti vell
sant mateu
sant mateu de bages
sant miquel de campmajor
sant miquel de fluvia
sant mori
sant pau de seguries
sant pere de ribes
sant pere de riudebitlles
sant pere de torello
sant pere de vilamajor
sant pere pescador
sant pere sallavinera
sant pol de mar
sant quinti de mediona
sant quirze de besora
sant quirze del valles
sant quirze safaja
sant ramon
sant sadurni d'anoia
sant sadurni d'osormort
sant salvador de guardiola
sant vicenc de castellet
sant vicenc de montalt
sant vicenc de torello
sant vicenc dels horts
sant vicent del raspeig
santa amalia
santa ana
santa ana de pusa
santa ana la real
santa barbara
santa barbara de casa
santa brigida
santa cecilia
santa cecilia de voltrega
santa cecilia del alcor
santa cilia
santa clara de avedillo
santa coloma
santa coloma de cervello
santa coloma de farners
santa coloma de gramenet
santa coloma de queralt
santa colomba de curueno
santa colomba de las monjas
santa colomba de somoza
santa comba
santa cristina d'aro
santa cristina de la polvorosa
santa cristina de valmadrigal
santa croya de tera
santa cruz de bezana
santa cruz de boedo
santa cruz de grio
santa cruz de la palma
santa cruz de la salceda
santa cruz de la seros
santa cruz de la sierra
santa cruz de la zarza
santa cruz de los canamos
santa cruz de marchena
santa cruz de moncayo
santa cruz de moya
santa cruz de mudela
santa cruz de nogueras
santa cruz de paniagua
santa cruz de pinares
santa cruz de tenerife
santa cruz de yanguas
santa cruz del comercio
santa cruz del retamar
santa cruz del valle
santa cruz del valle urbion
santa elena
santa elena de jamuz
santa engracia del jubera
santa eufemia
santa eufemia del arroyo
santa eufemia del barco
santa eugenia
santa eugenia de berga
santa eulalia
santa eulalia bajera
santa eulalia de gallego
santa eulalia de oscos
santa eulalia de riuprimer
santa eulalia de roncana
santa eularia des riu
santa fe
santa fe de mondujar
santa fe del penedes
santa gadea del cid
santa ines
santa llogaia d'alguema
santa lucia de tirajana
santa magdalena de pulpis
santa margalida
santa margarida de montbui
santa margarida i els monjos
santa maria d'olo
santa maria de besora
santa maria de cayon
santa maria de dulcis
santa maria de guia de gran canaria
santa maria de huerta
santa maria de la alameda
santa maria de la isla
santa maria de la vega
santa maria de las hoyas
santa maria de los caballeros
santa maria de los llanos
santa maria de martorelles
santa maria de merles
santa maria de miralles
santa maria de ordas
santa maria de palautordera
santa maria de sando
santa maria de valverde
santa maria del arroyo
santa maria del berrocal
santa maria del cami
santa maria del campo
santa maria del campo rus
santa maria del cubillo
santa maria del invierno
santa maria del mercadillo
santa maria del monte de cea
santa maria del paramo
santa maria del tietar
santa maria del val
santa maria la real de nieva
santa maria ribarredonda
santa marina del rey
santa marta
santa marta de magasca
santa marta de tormes
santa marta del cerro
santa olalla
santa olalla de bureba
santa olalla del cala
santa oliva
santa pau
santa perpetua de mogoda
santa pola
santa susanna
santa ursula
santacara
santaella
santaliestra y san quilez
santander
santanyi
santas martas
santed
santervas de campos
santervas de la vega
santesteban
santiago de alcantara
santiago de calatrava
santiago de compostela
santiago de la puebla
santiago del campo
santiago del collado
santiago del teide
santiago del tormes
santiago millas
santiago-pontones
santibanez de bejar
santibanez de ecla
santibanez de esgueva
santibanez de la pena
santibanez de la sierra
santibanez de tera
santibanez de valcorba
santibanez de vidriales
santibanez del val
santibanez el alto
santibanez el bajo
santillana del mar
santiponce
santiso
santisteban del puerto
santiurde de reinosa
santiurde de toranzo
santiuste
santiuste de pedraza
santiuste de san juan bautista
santiz
santo adriano
santo domingo de la calzada
santo domingo de las posadas
santo domingo de piron
santo domingo de silos
santo domingo-caudilla
santo tome
santo tome de zabarcos
santo tome del puerto
santomera
santona
santorcaz
santos de la humosa, los
santos de maimona, los
santos, los
santovenia
santovenia de la valdoncina
santovenia de pisuerga
santoyo
santpedor
santurde de rioja
santurdejo
santurtzi
sanxenxo
sanzoles
sardon de duero
sardon de los frailes
sargentes de la lora
sariego
sariegos
sarinena
saro
sarracin
sarral
sarreaus
sarria
sarria de ter
sarries
sarrion
sarroca de bellera
sarroca de lleida
sartaguda
sartajada
sartze
sasamon
sastago
sauca
saucedilla
saucejo, el
saucelle
sauquillo de cabezas
saus, camallera i llampaies
sauzal, el
savalla del comtat
savinao, o
sax
sayalonga
sayaton
sebulcor
seca, la
secastilla
secuita, la
sedavi
sedella
sediles
segart
segorbe
segovia
segura
segura de la sierra
segura de leon
segura de los banos
segura de toro
segurilla
seira
selas
selaya
sella
sellent
selva
selva de mar, la
selva del camp, la
semillas
sempere
sena
sena de luna
senan
sencelles
senes
senes de alcubierre
senia, la
senija
seno
senterada
sentiu de sio, la
sentmenat
senyera
sepulcro-hilario
sepulveda
sequera de fresno
sequera de haza, la
sequeros
serinya
serna del monte, la
serna, la
seron
seron de nagima
seros
serra
serra de daro
serrada
serrada, la
serradilla
serradilla del arroyo
serradilla del llano
serranillos
serranillos del valle
serratella, la
serrato
serrejon
sesa
sesena
sesma
sestao
sestrica
sesue
setcases
setenil de las bodegas
setiles
seu d'urgell, la
seva
sevilla
sevilla la nueva
sevilleja de la jara
sidamon
sienes
siero
sierpe, la
sierra de fuentes
sierra de luna
sierra de yeguas
sierra engarceran
sierro
sietamo
siete aguas
siete iglesias de trabancos
sieteiglesias de tormes
sigeres
siguenza
sigues
siles
silla
silleda
silos, los
sils
simancas
simat de la valldigna
sinarcas
sineu
singra
sinlabajos
siruela
sisamon
sisante
sitges
siurana
soba
sober
sobradiel
sobradillo
sobrado
sobremunt
sobrescobio
socovos
socuellamos
sojuela
solana de avila
solana de los barros
solana de rioalmar
solana del pino
solana, la
solanillos del extremo
solarana
solera de gabaldon
soleras, el
soliedra
solivella
sollana
soller
solorzano
solosancho
solsona
somiedo
somolinos
somontin
somosierra
somozas, as
son servera
sondika
soneja
sonseca
sopeira
sopela
soportujar
sopuerta
sora
soraluze-placencia de las armas
sorbas
sordillos
soria
soriguera
sorihuela
sorihuela del guadalimar
sorlada
sort
sorvilan
sorzano
sos del rey catolico
soses
sot de chera
sot de ferrer
sotalbo
sotes
sotillo
sotillo de la adrada
sotillo de la ribera
sotillo de las palomas
sotillo del rincon
sotillo, el
soto de cerrato
soto de la vega
soto del barco
soto del real
soto en cameros
soto y amio
sotobanado y priorato
sotodosos
sotonera, la
sotorribas
sotosalbos
sotoserrano
sotragero
sotresgudo
soutomaior
suances
subirats
sudanell
sueca
suellacabras
suera
sueras
sufli
sukarrieta
sumacarcer
sunbilla
sunyer
suria
susinos del paramo
susqueda
tabanera de cerrato
tabanera de valdavia
tabanera la luenga
tabara
tabera de abajo
tabernas
taberno
taboada
taboadela
tabuenca
tacoronte
tafalla
tagamanent
taha, la
tahal
tajahuerce
tajueco
tala, la
talamanca
talamanca de jarama
talamantes
talarn
talarrubias
talavan
talavera
talavera de la reina
talavera la real
talaveruela de la vera
talayuela
talayuelas
tales
taliga
tallada d'emporda, la
talveila
tamajon
tamames
tamara de campos
tamarite de litera
tamariz de campos
tamaron
tamurejo
tanque, el
tapia de casariego
tapioles
taradell
taragudo
taramundi
tarancon
taravilla
tarazona
tarazona de guarena
tarazona de la mancha
tarbena
tardaguila
tardajos
tardelcuende
tardienta
tariego de cerrato
tarifa
taroda
tarragona
tarrega
tarres
tarroja de segarra
tartanedo
tauste
tavernes blanques
tavernes de la valldigna
tavernoles
tavertet
tazacorte
teba
tebar
tegueste
teguise
teia
teixeira, a
tejada
tejadillos
tejado
tejado, el
tejeda
tejeda de tietar
tejeda y segoyuela
telde
tella-sin
tembleque
tendilla
tenebron
teo
teresa
teresa de cofrentes
termens
teror
terque
terrades
terradillos
terradillos de esgueva
terrassa
terrateig
terrer
terriente
terrinches
terroba
teruel
terzaga
teulada
teverga
tiana
tias
tibi
tiebas-muruarte de reta
tiedra
tielmes
tiemblo, el
tierga
tierz
tierzo
tietar
tijarafe
tijola
tinajas
tinajo
tineo
tinieblas de la sierra
tinosillos
tirapu
tirgo
tirig
tirvia
titaguas
titulcia
tiurana
tivenys
tivissa
toba, la
tobar
tobarra
tobed
tobia
toboso, el
tocina
todolella
toen
toga
tojos, los
tolbanos
toledo
tollos
tolocirio
tolosa
tolox
tolva
tomares
tomelloso
tomino
tona
topas
toques
tora
toral de los guzmanes
toral de los vados
toras
tordehumos
tordellego
tordelrabano
tordera
tordesillas
tordesilos
tordillos
tordoia
tordomar
torello
toreno
torija
toril
toril y masegoso
torla-ordesa
torlengua
tormantos
tormellas
tormon
tormos
torms, els
tornabous
tornadizo, el
tornadizos de avila
tornavacas
torno, el
tornos
toro
toro, el
torquemada
torralba
torralba de aragon
torralba de calatrava
torralba de los frailes
torralba de los sisones
torralba de oropesa
torralba de ribota
torralba del pinar
torralba del rio
torralbilla
torre alhaquime
torre d'en besora, la
torre d'en domenec, la
torre de arcas
torre de cabdella, la
torre de claramunt, la
torre de don miguel
torre de esgueva
torre de esteban hambran, la
torre de fontaubella, la
torre de juan abad
torre de l'espanyol, la
torre de las arcas
torre de les macanes, la
torre de miguel sesmero
torre de penafiel
torre de santa maria
torre del bierzo
torre del burgo
torre del compte
torre del valle, la
torre en cameros
torre la ribera
torre los negros
torre val de san pedro
torre, la
torre-cardela
torre-pacheco
torre-serona
torreadrada
torrebaja
torrebesses
torreblacos
torreblanca
torreblascopedro
torrecaballeros
torrecampo
torrechiva
torrecilla de alcaniz
torrecilla de la abadesa
torrecilla de la jara
torrecilla de la orden
torrecilla de la torre
torrecilla de los angeles
torrecilla del monte
torrecilla del pinar
torrecilla del rebollar
torrecilla en cameros
torrecilla sobre alesanco
torrecillas de la tiesa
torrecuadrada de molina
torrecuadradilla
torredelcampo
torredembarra
torredonjimeno
torrefarrera
torrefeta i florejacs
torregalindo
torregamones
torregrossa
torrehermosa
torreiglesias
torrejon de ardoz
torrejon de la calzada
torrejon de velasco
torrejon del rey
torrejon el rubio
torrejoncillo
torrejoncillo del rey
torrelacarcel
torrelaguna
torrelameu
torrelapaja
torrelara
torrelavega
torrelavit
torrella
torrellas
torrelles de foix
torrelles de llobregat
torrelobaton
torrelodones
torremanzanas
torremayor
torremejia
torremenga
torremocha
torremocha de jadraque
torremocha de jarama
torremocha de jiloca
torremocha del campo
torremocha del pinar
torremochuela
torremolinos
torremontalbo
torremormojon
torrent
torrente de cinca
torrenueva
torrenueva costa
torreorgaz
torrepadre
torreperogil
torrequemada
torres
torres de albanchez
torres de albarracin
torres de alcanadre
torres de barbues
torres de berrellen
torres de cotillas, las
torres de la alameda
torres de segre
torres del carrizal
torres del rio
torres torres
torresandino
torrescarcela
torresmenudas
torrevelilla
torrevieja
torrico
torrijas
torrijo de la canada
torrijo del campo
torrijos
torroella de fluvia
torroella de montgri
torroja del priorat
torrox
torrubia
torrubia de soria
torrubia del campo
torrubia del castillo
tortella
tortola de henares
tortoles
tortoles de esgueva
tortosa
tortuera
tortuero
torvizcon
tosantos
toses
tosos
tossa de mar
totalan
totana
totanes
touro
tous
trabada
trabadelo
trabanca
trabazos
tragacete
traid
traiguera
tramacastiel
tramacastilla
tramaced
trasierra
trasmiras
trasmoz
trasobares
traspinedo
trazo
trebujena
trefacio
tremedal de tormes
tremp
tres cantos
tres villas, las
trescasas
tresjuncos
trespaderne
tresviso
trevago
trevelez
treviana
triacastela
tribaldos
tricio
trigueros
trigueros del valle
trijueque
trillo
triollo
tronchon
truchas
trucios-turtzioz
trujillanos
trujillo
tubilla del agua
tubilla del lago
tudanca
tudela
tudela de duero
tudelilla
tuejar
tui
tuineje
tulebras
turcia
turegano
turis
turleque
turon
turre
turrillas
txulapain
ubeda
ubide
ubrique
ucar
uceda
ucero
ucles
udias
ugao-miraballes
ugena
ugijar
uharte
uharte arakil
ujados
ujue
ulea
uleila del campo
ulla
ullastrell
ullastret
ulldecona
ulldemolins
ultramort
ultzama
umbrete
umbrias
una
una de quintana
uncastillo
unciti
undues de lerda
union de campos, la
union, la
untzue
unzue
urbel del castillo
urda
urdax
urdazubi
urdiain
urdiales del paramo
urduliz
urduna
urkabustaiz
urnieta
urones de castroponce
urracal
urraul alto
urraul bajo
urrea de gaen
urrea de jalon
urretxu
urries
urroz
urroz-villa
uruena
uruenas
urunuela
urus
urzainki
urzainqui
usagre
usansolo
used
useras
useres, les
usurbil
utande
utebo
uterga
utiel
utrera
utrillas
uxue
uztarroz
uztarroze
vacarisses
vadillo
vadillo de la guarena
vadillo de la sierra
vadocondes
vajol, la
val de goni
val de san lorenzo
val de san martin
val de san vicente
val do dubra
valacloche
valadouro, o
valbona
valbuena de duero
valbuena de pisuerga
valcabado
valcarlos
valdaliga
valdaracete
valdarachas
valdastillas
valde-ucieza
valdealgorfa
valdeande
valdearcos de la vega
valdearenas
valdeavellano
valdeavellano de tera
valdeavero
valdeaveruelo
valdecaballeros
valdecanas de tajo
valdecarros
valdecasa
valdecolmenas, los
valdeconcha
valdecuenca
valdefinjas
valdefresno
valdefuentes
valdefuentes de sangusin
valdefuentes del paramo
valdeganga
valdegena
valdegovia
valdegrudas
valdehijaderos
valdehorna
valdehuncar
valdelacalzada
valdelacasa
valdelacasa de tajo
valdelageve
valdelagua del cerro
valdelaguna
valdelarco
valdelcubo
valdelinares
valdelosa
valdeltormo
valdelugueros
valdemadera
valdemaluque
valdemanco
valdemanco del esteras
valdemaqueda
valdemeca
valdemierque
valdemora
valdemorales
valdemorillo
valdemorillo de la sierra
valdemoro
valdemoro-sierra
valdenebro
valdenebro de los valles
valdenuno fernandez
valdeobispo
valdeolea
valdeolivas
valdeolmillos
valdeolmos-alalpardo
valdepenas
valdepenas de jaen
valdepenas de la sierra
valdepielago
valdepielagos
valdepolo
valdeprado
valdeprado del rio
valdeprados
valderas
valderrabano
valderrebollo
valderredible
valderrey
valderrobres
valderrodilla
valderrodrigo
valderrubio
valderrueda
valdes
valdesamario
valdescorriel
valdesotos
valdestillas
valdetorres
valdetorres de jarama
valdetortola
valdevacas de montejo
valdevacas y guijar
valdeverdeja
valdevimbre
valdezate
valdilecha
valdorros
valdovino
valdunciel
valdunquillo
valencia
valencia de alcantara
valencia de don juan
valencia de las torres
valencia del mombuey
valencia del ventoso
valencina de la concepcion
valenzuela
valenzuela de calatrava
valeras, las
valero
valfarta
valfermoso de tajuna
valga
valganon
valhermoso
valhermoso de la fuente
valjunquera
vall d'alba
vall d'alcala, la
vall d'ebo, la
vall d'en bas, la
vall d'uixo, la
vall de almonacid
vall de bianya, la
vall de boi, la
vall de cardos
vall de gallinera, la
vall de laguar, la
vall-llobrega
vallada
valladolid
vallanca
vallarta de bureba
vallat
vallbona d'anoia
vallbona de les monges
vallcebre
vallclara
valldemossa
valle de abdalajis
valle de altomira, el
valle de ancares
valle de arana
valle de bardaji
valle de carranza
valle de cerrato
valle de egues
valle de elorz
valle de hecho
valle de la serena
valle de las navas
valle de lierp
valle de losa
valle de manzanedo
valle de matamoros
valle de mena
valle de oca
valle de ollo
valle de santa ana
valle de santibanez
valle de sedano
valle de tabladillo
valle de tobalina
valle de trapaga-trapagaran
valle de valdebezana
valle de valdelaguna
valle de valdelucio
valle de villaverde
valle de yerri
valle de zamanzas
valle del retortillo
valle del zalabi
valle gran rey
valle, el
vallecillo
vallecillo, el
vallehermoso
vallejera
vallejera de riofrio
vallelado
valleruela de pedraza
valleruela de sepulveda
valles
valles de palenzuela
vallesa de la guarena
valleseco
vallfogona de balaguer
vallfogona de ripolles
vallfogona de riucorb
vallgorguina
vallibona
vallirana
vallmoll
vallromanes
valls
valls d'aguilar, les
valls de valira, les
valluercanes
valmadrid
valmala
valmojado
valor
valoria la buena
valpalmas
valsalabroso
valsalobre
valseca
valsequillo
valsequillo de gran canaria
valtablado del rio
valtajeros
valtiendas
valtierra
valtorres
valverde
valverde de alcala
valverde de burguillos
valverde de campos
valverde de jucar
valverde de la vera
valverde de la virgen
valverde de leganes
valverde de llerena
valverde de los arroyos
valverde de merida
valverde de valdelacasa
valverde del camino
valverde del fresno
valverde del majano
valverde-enrique
valverdejo
valverdon
vandellos i l'hospitalet de l'infant
vansa i fornols, la
vara de rey
veciana
vecilla, la
vecinos
vedra
vega de espinareda
vega de infanzones
vega de liebana
vega de pas
vega de ruiponce
vega de san mateo
vega de santa maria
vega de tera
vega de tirados
vega de valcarce
vega de valdetronco
vega de villalobos
vega del codorno
vegacervera
vegadeo
vegalatrave
veganzones
vegaquemada
vegas de matute
vegas del condado
vegas del genil
vegaviana
veguillas de la sierra
veguillas, las
veiga, a
vejer de la frontera
velada
velamazan
velascalvaro
velayos
velefique
velez de benaudalla
velez-blanco
velez-malaga
velez-rubio
velilla
velilla de cinca
velilla de ebro
velilla de jiloca
velilla de la sierra
velilla de los ajos
velilla de san antonio
velilla del rio carrion
velles, la
vellisca
velliza
vellon, el
vencillon
vendrell, el
venialbo
venta de banos
venta del moro
ventallo
ventas con pena aguilera, las
ventas de huelma
ventas de retamosa, las
ventas de san julian, las
ventosa
ventosa de la cuesta
ventosa del rio almar
ventosilla y tejadilla
ventrosa
venturada
vera
vera de moncayo
verdu
verea
verger, el
verges
verin
vertavillo
vespella de gaia
vezdemarban
viacamp y litera
viana
viana de cega
viana de duero
viana de jadraque
viana do bolo
viandar de la vera
vianos
viator
vic
vicar
vicedo, o
vicien
victoria de acentejo, la
victoria, la
vid de bureba, la
vid de ojeda, la
vid y barrios, la
vidangoz
vidayanes
videmala
vidola, la
vidra
vidreres
vielha e mijaran
vierlas
vigo
viguera
vila de cruces
vila joiosa, la
vila-real
vila-rodona
vila-sacra
vila-sana
vila-seca
vilabella
vilabertran
vilablareix
vilaboa
vilada
viladamat
viladasens
viladecans
viladecavalls
vilademuls
viladrau
vilafames
vilafant
vilaflor de chasna
vilafranca
vilafranca de bonany
vilafranca del penedes
vilagarcia de arousa
vilagrassa
vilajuiga
vilalba
vilalba dels arcs
vilalba sasserra
vilaller
vilallonga
vilallonga de ter
vilallonga del camp
vilamacolum
vilamalla
vilamaniscle
vilamarin
vilamartin de valdeorras
vilamarxant
vilamos
vilanant
vilanova d'alcolea
vilanova d'escornalbou
vilanova de arousa
vilanova de bellpuig
vilanova de l'aguda
vilanova de la barca
vilanova de meia
vilanova de prades
vilanova de sau
vilanova de segria
vilanova del cami
vilanova del valles
vilanova i la geltru
vilaplana
vilar de barrio
vilar de canes
vilar de santos
vilardevos
vilarino de conso
vilarmaior
vilasantar
vilassar de dalt
vilassar de mar
vilaur
vilavella, la
vilaverd
vilches
vilella alta, la
vilella baixa, la
vilena
villa de don fadrique, la
villa de mazo
villa de otura
villa de ves
villa del campo
villa del prado
villa del rey
villa del rio
villabanez
villabaruz de campos
villabasta de valdavia
villablanca
villablino
villabona
villabragima
villabraz
villabrazaro
villabuena de alava
villabuena del puente
villacanas
villacarralon
villacarriedo
villacarrillo
villacastin
villacid de campos
villacidaler
villaciervos
villaco
villaconancio
villaconejos
villaconejos de trabaque
villada
villadangos del paramo
villademor de la vega
villadepera
villadiego
villadoz
villaeles de valdavia
villaescusa
villaescusa de haro
villaescusa de roa
villaescusa la sombria
villaespasa
villafafila
villafeliche
villaferruena
villaflor
villaflores
villafrades de campos
villafranca
villafranca de cordoba
villafranca de duero
villafranca de ebro
villafranca de la sierra
villafranca de los barros
villafranca de los caballeros
villafranca del bierzo
villafranca del campo
villafranca del cid
villafranca montes de oca
villafrechos
villafruela
villafuerte
villafufre
villagalijo
villagarcia de campos
villagarcia de la torre
villagarcia del llano
villagaton
villageriz
villagomez la nueva
villagonzalo
villagonzalo de tormes
villagonzalo pedernales
villahan
villaharta
villahermosa
villahermosa del campo
villahermosa del rio
villaherreros
villahoz
villajoyosa
villalaco
villalan de campos
villalar de los comuneros
villalazan
villalba de duero
villalba de guardo
villalba de la lampreana
villalba de la loma
villalba de la sierra
villalba de los alcores
villalba de los barros
villalba de los llanos
villalba de perejil
villalba de rioja
villalba del alcor
villalba del rey
villalbarba
villalbilla
villalbilla de burgos
villalbilla de gumiel
villalcampo
villalcazar de sirga
villalcon
villaldemiro
villalengua
villalgordo del jucar
villalgordo del marquesado
villalmanzo
villalobar de rioja
villalobon
villalobos
villalon de campos
villalonga
villalonso
villalpando
villalpardo
villalube
villaluenga de la sagra
villaluenga de la vega
villaluenga del rosario
villamalea
villamalur
villamanan
villamandos
villamanin
villamanrique
villamanrique de la condesa
villamanrique de tajo
villamanta
villamantilla
villamartin
villamartin de campos
villamartin de don sancho
villamayor
villamayor de calatrava
villamayor de campos
villamayor de gallego
villamayor de los montes
villamayor de monjardin
villamayor de santiago
villamayor de trevino
villambistia
villamediana
villamediana de iregua
villamedianilla
villamejil
villamena
villameriel
villamesias
villamiel
villamiel de la sierra
villamiel de toledo
villaminaya
villamol
villamontan de la valduerna
villamor de los escuderos
villamoratiel de las matas
villamoronta
villamuelas
villamuera de la cueza
villamuriel de campos
villamuriel de cerrato
villan de tordesillas
villanazar
villangomez
villanova
villanua
villanubla
villanueva de aezkoa
villanueva de alcardete
villanueva de alcoron
villanueva de algaidas
villanueva de argano
villanueva de argecilla
villanueva de avila
villanueva de azoague
villanueva de bogas
villanueva de cameros
villanueva de campean
villanueva de carazo
villanueva de cordoba
villanueva de duero
villanueva de gallego
villanueva de gomez
villanueva de gormaz
villanueva de guadamejud
villanueva de gumiel
villanueva de huerva
villanueva de jiloca
villanueva de la canada
villanueva de la concepcion
villanueva de la condesa
villanueva de la fuente
villanueva de la jara
villanueva de la reina
villanueva de la serena
villanueva de la sierra
villanueva de la torre
villanueva de la vera
villanueva de las cruces
villanueva de las manzanas
villanueva de las peras
villanueva de las torres
villanueva de los caballeros
villanueva de los castillejos
villanueva de los infantes
villanueva de oscos
villanueva de perales
villanueva de san carlos
villanueva de san juan
villanueva de san mancio
villanueva de sigena
villanueva de tapia
villanueva de teba
villanueva de viver
villanueva del aceral
villanueva del ariscal
villanueva del arzobispo
villanueva del campillo
villanueva del campo
villanueva del conde
villanueva del duque
villanueva del fresno
villanueva del pardillo
villanueva del rebollar
villanueva del rebollar de la sierra
villanueva del rey
villanueva del rio segura
villanueva del rio y minas
villanueva del rosario
villanueva del trabuco
villanueva mesia
villanuno de valdavia
villaobispo de otero
villaornate y castro
villapalacios
villaprovedo
villaquejida
villaquilambre
villaquiran de la puebla
villaquiran de los infantes
villar de arganan
villar de arnedo, el
villar de canas
villar de ciervo
villar de corneja
villar de domingo garcia
villar de fallaves
villar de gallimazo
villar de la encina
villar de la yegua
villar de los navarros
villar de olalla
villar de peralonso
villar de plasencia
villar de rena
villar de samaniego
villar de torre
villar del ala
villar del arzobispo
villar del buey
villar del campo
villar del cobo
villar del humo
villar del infantado
villar del olmo
villar del pedroso
villar del pozo
villar del rey
villar del rio
villar del salz
villar y velasco
villaralbo
villaralto
villarcayo de merindad de castilla la vieja
villardeciervos
villardefrades
villardiegua de la ribera
villardiga
villardompardo
villardondiego
villarejo
villarejo de fuentes
villarejo de la penuela
villarejo de montalban
villarejo de orbigo
villarejo de salvanes
villarejo del valle
villarejo-periesteban
villares de jadraque
villares de la reina
villares de orbigo
villares de soria, los
villares de yeltes
villares del saz
villares, los
villargordo del cabriel
villariezo
villarino de los aires
villarluengo
villarmayor
villarmentero de campos
villarmentero de esgueva
villarmuerto
villarquemado
villarrabe
villarramiel
villarrasa
villarreal de huerva
villarrin de campos
villarrobledo
villarrodrigo
villarroya
villarroya de la sierra
villarroya de los pinares
villarroya del campo
villarrubia de los ojos
villarrubia de santiago
villarrubio
villarta
villarta de los montes
villarta de san juan
villarta-quintana
villas de la ventosa
villasabariego
villasandino
villasarracino
villasayas
villasbuenas
villasbuenas de gata
villasdardo
villaseca de arciel
villaseca de henares
villaseca de la sagra
villaseca de uceda
villaseco de los gamitos
villaseco de los reyes
villaseco del pan
villaselan
villasequilla
villasexmir
villasila de valdavia
villasrubias
villastar
villasur de herreros
villatobas
villatoro
villatorres
villatoya
villatuelda
villatuerta
villaturde
villaturiel
villaumbrales
villava
villavaliente
villavaquerin
villavelayo
villavellid
villavendimio
villaverde de guadalimar
villaverde de guarena
villaverde de iscar
villaverde de medina
villaverde de montejo
villaverde de rioja
villaverde del monte
villaverde del rio
villaverde y pasaconsol
villaverde-mogina
villaveza de valverde
villaveza del agua
villavicencio de los caballeros
villaviciosa
villaviciosa de cordoba
villaviciosa de odon
villavieja de yeltes
villavieja del lozoya
villaviudas
villayerno morquillas
villayon
villazala
villazanzo de valderaduey
villazopeque
villegas
villeguillo
villel
villel de mesa
villena
villerias de campos
villodre
villodrigo
villoldo
villora
villores
villoria
villoruebo
villoruela
villoslada de cameros
villota del paramo
villovieco
vilobi d'onyar
vilobi del penedes
vilopriu
viloria
viloria de rioja
vilosell, el
viluena, la
vilvestre
vilviestre del pinar
vimbodi i poblet
vimianzo
vinaceite
vinaixa
vinalesa
vinaros
vinas
vindel
vinebre
vinegra de morana
viniegra de abajo
viniegra de arriba
vinuela
vinuelas
vinuesa
vinyols i els arcs
visiedo
viso de san juan, el
viso del alcor, el
viso del marques
viso, el
vistabella
vistabella del maestrat
vita
vitigudino
vitoria-gasteiz
viveiro
vivel del rio martin
viver
viver i serrateix
viveros
vizcainos
vizmanos
viznar
voto
vozmediano
wamba
xabia
xalo
xativa
xeraco
xeresa
xermade
xert
xerta
xilxes
xinzo de limia
xirivella
xixona
xodos
xove
xunqueira de ambia
xunqueira de espadanedo
yaiza
yanguas
yanguas de eresma
yatova
yebenes, los
yebes
yebra
yebra de basa
yecla
yecla de yeltes
yecora
yelamos de abajo
yelamos de arriba
yeles
yelo
yemeda
yepes
yernes y tameza
yesa
yesa, la
yesero
yeste
yuncler
yunclillos
yuncos
yunquera
yunquera de henares
yunta, la
zabaltza
zabalza
zael
zafarraya
zafra
zafra de zancara
zafrilla
zagra
zahara
zahinos
zaida, la
zaidin
zalamea de la serena
zalamea la real
zaldibar
zaldibia
zalduondo
zalla
zamarra
zamayon
zambrana
zamora
zamudio
zangoza
zaorejas
zapardiel de la canada
zapardiel de la ribera
zaragoza
zarapicos
zaratamo
zaratan
zarautz
zarra
zarraton
zarza de granadilla
zarza de montanchez
zarza de pumareda, la
zarza de tajo
zarza la mayor
zarza, la
zarza-capilla
zarza-perrunal, la
zarzalejo
zarzosa
zarzosa de rio pisuerga
zarzuela
zarzuela de jadraque
zarzuela del monte
zarzuela del pinar
zas
zazuar
zeanuri
zeberio
zegama
zerain
zestoa
zierbena
zigoitia
ziordia
ziortza-bolibar
zirauki
ziritza
zizur mayor
zizur nagusia
zizurkil
zoma, la
zorita
zorita de la frontera
zorita de los canes
zorita del maestrazgo
zorraquin
zotes del paramo
zubia, la
zubieta
zucaina
zuera
zufre
zugarramurdi
zuheros
zuia
zujar
zumaia
zumarraga
zuneda
zuniga
zurgena`.split('\n');
const ES_PLACE_SET = new Set(ES_PLACES);
const placeSegments = text => fold(String(text ?? '')).split(/[,;|()[\]{}·\n]+|\s[-–—]\s|\s\/\s/).map(p => p.replace(/\s+/g, ' ').trim()).filter(Boolean);
const placeInSpain = location => Boolean(location) && placeSegments(location).some(p => ES_PLACE_SET.has(p));

function matchesQuery(payload, query) {
  const haystack = `${payload.title ?? ''} ${payload.location ?? ''}`.toLowerCase();
  if (query.role && !ROLE_KEYWORDS[query.role].some(k => haystack.includes(k))) return false;
  if (query.market === 'ES') {
    if (NON_ES_HINTS.some(k => haystack.includes(k))) return false;
    if (!ES_HINTS.some(k => haystack.includes(k)) && !placeInSpain(payload.location)) return false;
  }
  if (query.days && payload.posted_at) {
    const ageDays = (Date.now() - Date.parse(payload.posted_at)) / 86400000;
    if (Number.isFinite(ageDays) && ageDays > query.days) return false;
  }
  return true;
}

async function handleOffers(request, env, url) {
  await ensureSchema(env.DB);
  const query = {
    role: url.searchParams.get('role') || null,
    market: url.searchParams.get('market') || 'any',
    days: [1, 3, 7, 10].includes(Number(url.searchParams.get('days'))) ? Number(url.searchParams.get('days')) : null,
  };
  // 500 `payload` completos: la misma lectura cara que el embudo, con la recogida escribiendo al lado.
  const rows = await d1BusyRetry(() => env.DB.prepare(`
    SELECT j.id AS job_id, p.payload AS payload, c.first_seen_at
    FROM catalog_entries c
    JOIN jobs j ON j.org_id=c.org_id AND j.id=c.job_id
    JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
    JOIN opportunities o ON o.org_id=c.org_id AND o.job_id=c.job_id
      AND o.editorial_status IN ('approved','published')
    WHERE c.org_id=? AND c.expires_at > ?
    ORDER BY c.first_seen_at DESC LIMIT 500`).bind(ORG, now()).all());
  const offers = rows.results
    .map(r => { const p = JSON.parse(r.payload); return {
      job_id: r.job_id, title: p.title, company: p.company, location: p.location, url: p.url,
      salary: p.salary ?? null, posted_at: p.posted_at ?? null, application_type: 'unknown',
      source_first_seen_at: r.first_seen_at,
    }; })
    .filter(o => matchesQuery(o, query))
    .slice(0, 200);
  return Response.json({ total: offers.length, offers }, { headers: corsHeaders(request) });
}

// ------ superficie de la vista de alumna (contrato Opportunity del proxy /api/backend) ------
// Espejo en JS de apps/api/career/opportunities.py: mismos filtros (rol por vocabulario en el
// título, mercado España por señales fuertes, frescura), ranking España-primero y selección
// de excelencia (top 20, máx. 2 por empresa, AE/SDR fuera del top). Lo que la fuente no declara
// se muestra como 'No indicado'/sin datos; nunca se infiere application_type (unknown).
// La etiqueta dice dónde vive cada título: desde 2026-11-13 ADR/BDR son setter, no sdr, así que
// «SDR / BDR» prometía una búsqueda que ya no los devuelve. Mismo texto que apps/web/lib/vocabulary.ts.
const ROLE_LABELS = { closer: 'Closer', setter: 'Setter / ADR-BDR', cold_caller: 'Cold Caller',
  management: 'Mando comercial', account_executive: 'Ejecutivo comercial', sdr: 'SDR' };
const ROLE_PRIORITY = { closer: 0, setter: 1, cold_caller: 2, management: 8, account_executive: 9, sdr: 10 };
// Mando comparte con AE/SDR la regla de «no protagoniza la lista general»: aparece al elegir su
// perfil en el selector o con include_extra_roles, nunca disfrazado dentro de otra familia.
const EXTRA_ROLES = new Set(['account_executive', 'management', 'sdr']);
const TOP_TARGET = 20;
// Orden de la vista de alumna: España primero y, dentro de eso, puntuación, frescura y
// prioridad de perfil, criterio a criterio con `||`. Devolver un array y leer su `[0]`
// dejaba el orden en manos del catálogo (solo España/no España) e ignoraba los otros tres.
function compareStudentRank(a, b, quality) {
  const qa = quality[a.id] ?? {};
  const qb = quality[b.id] ?? {};
  return ((qa.es ?? 1) - (qb.es ?? 1))
    || ((qb.score ?? 0) - (qa.score ?? 0))
    || ((qb.published_ts ?? 0) - (qa.published_ts ?? 0))
    || ((ROLE_PRIORITY[qa.role] ?? 9) - (ROLE_PRIORITY[qb.role] ?? 9));
}
// Nombres de ciudad que TAMBIÉN existen en España o son palabras corrientes: solo cuentan como LatAm sin señal de España.
const LATAM_AMBIGUOUS = new Set(['guadalajara', 'puebla', 'rosario', 'medellin', 'monterrey', 'mendoza', 'cali', 'santo domingo',
  'san salvador', 'asuncion', 'la plata', 'heredia', 'santa marta', 'sucre', 'pereira', 'toluca', 'cancun']);
const MARKET_HINTS = {
  EU: ['europa', 'europe', 'european union', 'reino unido', 'portugal', 'francia', 'alemania', 'irlanda', 'paises bajos'],
  LATAM: ['mexico', 'argentina', 'colombia', 'chile', 'peru', 'ecuador', 'uruguay', 'venezuela',
    'guatemala', 'honduras', 'el salvador', 'nicaragua', 'panama', 'costa rica', 'latin america', 'latam',
    'latinoamerica', 'america latina', 'sudamerica', 'suramerica', 'hispanoamerica', 'centroamerica', 'cono sur',
    'bolivia', 'paraguay', 'republica dominicana', 'puerto rico', 'cdmx', 'ciudad de mexico', 'bogota',
    'medellin', 'buenos aires', 'montevideo', 'quito', 'guayaquil', 'monterrey', 'guadalajara', 'jalisco', 'nuevo leon',
    'cuba', 'la habana', 'cali', 'santiago de chile', 'san jose costa rica', 'tegucigalpa', 'managua', 'asuncion',
    'santo domingo', 'san salvador', 'ciudad de panama', 'caracas', 'cancun', 'cordoba argentina', 'rosario'],
  US: NON_ES_HINTS,
};

// Palabra completa, no subcadena (`peru` no casa con «perugia»).
const hintRe = new Map();
function hintInText(hay, term) {
  let re = hintRe.get(term);
  if (!re) { re = new RegExp(`(?<![a-z0-9])${term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`); hintRe.set(term, re); }
  return re.test(hay);
}

const fold = text => (text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// La fuente puede devolver la ubicación como lista o el momento de publicación como epoch;
// el contrato de la vista (Opportunity) es location: string y published_at: ISO string | null.
const asText = v => {
  if (v == null || v === '') return null;
  if (Array.isArray(v)) return v.map(x => (Array.isArray(x) ? asText(x) : String(x ?? '').trim())).filter(Boolean).join(', ') || null;
  if (typeof v === 'object') return null; // estructura inesperada: mejor 'ubícacion por confirmar' que volcar JSON
  return String(v).trim() || null;
};
const isoWhen = v => {
  const t = asText(v);
  if (t == null) return null;
  return safeIso(t, { seconds: /^\d+$/.test(t) && Number(t) < 2e10 });
};

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', '#39': "'", nbsp: ' ', apos: "'", ndash: '–', mdash: '—', hellip: '…', raquo: '»', laquo: '«', middot: '·' };
function decodeEntities(text) {
  return text.replace(/&(#x?[0-9a-f]+|[a-z]+);/gi, (m, entity) => {
    if (ENTITIES[entity]) return ENTITIES[entity];
    if (entity.startsWith('#x')) return String.fromCodePoint(parseInt(entity.slice(2), 16));
    if (entity.startsWith('#')) return String.fromCodePoint(parseInt(entity.slice(1), 10));
    return m;
  });
}
// HTML doblemente escapado (Teamtailor RSS entrega `&lt;p&gt;`): si se decodifican las
// entidades DESPUÉS de quitar etiquetas, el cuerpo vuelve a tener `<strong>` y la tarjeta
// lo enseña como si fuera salario. Por eso: decodificar → quitar etiquetas → decodificar
// otra vez → quitar solo etiquetas con forma real (no cualquier `<...>` del texto).
function stripTags(text) {
  return text.replace(/<\/?(?:a|b|strong|em|i|u|s|span|p|div|br|li|ul|ol|h[1-6]|small|big|mark|blockquote|table|tbody|thead|tr|td|th|img|iframe|figure|figcaption|section|article|header|footer|font|sub|sup|hr|dl|dt|dd)\b[^>]*>/gi, (tag) => /^<\/?(?:p|div|li|br|h[1-6]|ul|ol|tr|blockquote)\b/i.test(tag) ? '\n' : '');
}
function plain(value) {
  let text = String(value ?? '');
  text = text.replace(/<(script|style)\b[^>]*>[\s\S]*?<\/\1>/gi, '');
  text = stripTags(decodeEntities(text));
  text = stripTags(decodeEntities(text));
  return text.replace(/\u200b/g, '').replace(/[ \t]+/g, ' ').replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n').trim().slice(0, 20000);
}

// La descripción vive en el raw de la fuente (ya almacenado en qué apuntaba p.raw);
// ningún campo se inventa: si la fuente no trae cuerpo, la ficha queda honestamente vacía.
function descriptionOf(p) {
  const raw = p.raw ?? {};
  // GetOnBoard (JSON:API) anida el cuerpo en attributes.description: con solo el
  // listado raíz el gate no ve español y la fuente entera caía a 0 elegibles.
  return plain(raw.description || raw.attributes?.description || raw.descriptionDeMarkdown || raw.content || raw.jobDescription
    || raw.excerpt || raw.descriptionPlain || '');
}

function excerpt(details, pattern, fallback) {
  for (const line of details.split(/\n+|(?<=[.!?])\s+/)) {
    if (pattern.test(fold(line))) return line.replace(/\s+/g, ' ').trim().slice(0, 230);
  }
  return fallback;
}

// Una línea que menciona 'salario' o 'comisiones' NO es una cifra: sin importe
// verificable (€, EUR, USD, /mes, /hora, brutos, fijo, base) la oferta dice
// 'Importe no publicado'. Antes se publicaba como compensación cualquier párrafo
// que mencionara 'comisión' y contuviera un dígito (p. ej. '…desde 0').
const PAY_AMOUNT = /(?:\d[\d.,]*\s*(?:€|eur\b|euros?\b|k\b|mil\b|\$|usd\b|brutos?\b|netos?\b|líquidos?\b))|(?:(?:€|\$)\s*\d)|(?:\d[\d.,]*\s*(?:al mes|\/\s*mes|mensual(?:es)?|por mes|hora|\/\s*h(?:ora)?\b|a la semana|semanales?|anual(?:es)?|al año))/i;
const PAY_CONTEXT = /\b(?:salario|sueldo|compensacion|remuneracion|pago|retribucion|comisiones?|fijo|base|ote|variable|salary|compensation|pay|bonus)\b/;
// Etiquetas de secciones que no son el pago: una línea con ellas no se publica entera como salario.
const NON_PAY_SECTION = /\b(?:location|workplace|languages?|requirements?|responsibilities|about\s+(?:us|the\s+(?:role|company|team))|benefits|perks|ubicaci[oó]n|idiomas?|requisitos?|funciones|responsabilidades|sobre\s+(?:nosotros|la\s+empresa|el\s+puesto))\s*:/i;
const PAY_START = /\b(?:salario\s+base|sueldo\s+base|base\s+salary|gross\s+salary|net\s+salary|salary\s+range|pay\s*(?:&|and)\s*bonus|pay\s+rate|pay\s+range|salary|compensation|pay|salario|sueldo|compensaci[oó]n|remuneraci[oó]n|retribuci[oó]n|pago|comisiones?|fijo|base|ote|variable)\b/gi;
const PAY_AMOUNT_ALL = new RegExp(PAY_AMOUNT.source, 'gi');
function payFromDescription(details) {
  for (const line of details.split(/\n+|(?<=[.!?])\s+/)) {
    if (!COMP_WORDS.test(fold(line))) continue;
    const evidence = payEvidence(line);
    if (evidence) return evidence;
  }
  return null;
}
function payEvidence(line) {
  if (!line) return null;
  const folded = fold(line);
  if (!PAY_CONTEXT.test(folded) || !PAY_AMOUNT.test(line)) return null;
  const clean = line.replace(/\s+/g, ' ').replace(/^[-–·•\s]+/, '').trim();
  // El trozo empieza en la pista de pago más cercana anterior a un importe, no al principio de la
  // línea: «Location & Workplace: … Languages: … Pay & Bonus: Base salary: …» ya no se cuela
  // entero como compensación. Si no hay pista cerca de ningún importe, la línea no es un salario.
  const clues = [...clean.matchAll(PAY_START)].map(match => match.index ?? 0);
  let start = -1;
  for (const amount of clean.matchAll(PAY_AMOUNT_ALL)) {
    const at = amount.index ?? 0;
    const before = clues.filter(i => i <= at && at - i <= 140);
    if (before.length) { start = before[before.length - 1]; break; }
  }
  if (start < 0) {
    // Línea corta sin etiqueta de sección: el importe solo es la evidencia («1.200 € al mes + comisiones»).
    if (clean.length > 120 || NON_PAY_SECTION.test(clean)) return null;
    return clean;
  }
  const piece = clean.slice(start);
  // Corte en palabra completa: 'Y en nuestra vertical de <strong>Inversor Pro…' ya no
  // puede acabar en mitad de una etiqueta ni de una palabra.
  if (piece.length <= 180) return piece;
  const cut = piece.slice(0, 180);
  return `${cut.slice(0, Math.max(cut.lastIndexOf(' '), 120)).trim()}…`;
}

const COMP_WORDS = /\b(?:salario|sueldo|compensacion|remuneracion|pago|comisiones|salary|compensation|pay|bonus|pay rate)\b/;
const VARIABLE_WORDS = /\b(?:comision|commission|ote|promedio|potencial|hasta)\b/;

// El idioma: 3+ lexemas distintivos del español; sin inferir nada. Vocabulario ampliado
// 2026-10-13 con el lenguaje real de las ofertas de JobToday/LATAM del sector comercial
// (experiencia, cliente, campaña, capacitación, postúlate): presencia fuerte de español,
// no solo fórmulas formales tipo 'buscamos/ofrecemos'.
const LANG_ES = /\b(?:buscamos|ofrecemos|equipo|ventas|puesto|funciones|formacion|trabajar|nuestro|nuestra|tienes|seras|salario|horario|comisiones|necesitamos|incorporacion|llamadas|remuneracion|contratamos|tareas|experiencia|clientes?|telefono|sms|mail|lider|liderar|exito|crecimiento|capacitacion|entrenamiento|campana|incentivos|candidat[oa]s?|requisitos?|responsabilidades|interesad[oa]s|postul[ae]tes?|carrera|lunes|viernes|sabado|disciplina|proactiv[oa]|objetivos?|empresas?|persona|oferta|semana|mensual|seguimiento|proceso|convocatoria|entrevista)\b/g;
// «Inglés requerido» = una palabra de exigencia JUNTO a inglés (≤40 caracteres). Antes bastaba con que el
// anuncio dijera «inglés» y, en cualquier parte, «clientes», «atención» o «requiere»: se retiraban
// anuncios en español perfectamente válidos («atención a clientes… se valora inglés»).
const EN_WORDS = 'english|ingles';
const REQ_WORDS = 'bilingual|bilingue|fluent|fluency|fluido|required|must|proficient|requiere|requerido|requisito|excluyente|dominio|nivel|nativo|hablantes|idioma|avanzado';
const LANG_EN_REQ = new RegExp(`\\b(?:${REQ_WORDS})\\b.{0,40}\\b(?:${EN_WORDS})\\b|\\b(?:${EN_WORDS})\\b.{0,40}\\b(?:${REQ_WORDS})\\b|\\b(?:bilingual|bilingue)\\b`);
const LANG_EN = /\b(?:english|ingles)\b/;

// Gate de cuerpo en español: UNA sola regla para la superficie de alumna y para la
// activación del operador (sin copias que diverjan). Portugués ≠ español: los lexemas
// legales compuestos se confunden al plegar ('vendas', 'comissoes', 'voce'); un anuncio
// portugués nunca es oferta en español, ni siquiera con el opt-in bilingüe.
const PORTUGUESE_TEXT = /\b(?:vendas|voce|comissoes|portugues|brasil)\b/;
// ANUNCIO EN INGLÉS QUE EXIGE ESPAÑOL (decisión del dueño, 2026-11-12): se acepta si el anuncio pide
// español de forma explícita («Spanish speaker», «Spanish speaking», «Spanish required», «bilingual
// Spanish», «español requerido», «fluent in Spanish»). No basta con que aparezca «Spanish» suelto: se
// exige junto a una palabra de exigencia a ≤30 caracteres, en cualquiera de los dos órdenes. Se
// excluye el anuncio en español (ya entra por la vía normal) y el portugués (nunca es español).
const ES_WORDS = 'spanish|espanol|castellano';
const ES_DEMAND_WORDS = 'speaker|speaking|required|require|mandatory|fluent|fluency|native|proficient|needed|must|bilingual|requiere|requerido|exigido|exige|imprescindible';
const LANG_ES_DEMANDED = new RegExp(`\\b(?:${ES_WORDS})\\b.{0,30}\\b(?:${ES_DEMAND_WORDS})\\b|\\b(?:${ES_DEMAND_WORDS})\\b.{0,30}\\b(?:${ES_WORDS})\\b`);
// Título en español: la palabra que NOMBRA el puesto. Es la señal que faltaba — el 2026-12-05 el
// idioma era el primer descartador (1.051 de 2.642 filas nuevas, 319 de 400 en `apify-linkedin`)
// porque el gate solo leía el cuerpo: una oferta con el puesto en español y la descripción copiada en
// inglés desde un ATS global se tiraba como «idioma». Se compara plegado y por palabra completa, y no
// incluye términos que existen igual en inglés («closer» es el comparativo, «sales»/«remote» son
// ingleses): solo palabras que en un título solo pueden ser españolas.
// Género y número se pliegan en una sola alternativa (`vendedor(?:a)?` en vez de `vendedor|vendedora`):
// mismo conjunto de palabras, la mitad de ramas. `ejecutiv[oa]|ejecutivos` no se puede plegar sin
// añadir «ejecutivas», que hoy no está: cambiarlo sería otra conducta, no una limpieza.
const TITLE_ES = /\b(?:comercial(?:es)?|ventas|vendedor(?:a)?|asesor(?:a)?|agente|ejecutiv[oa]|ejecutivos|teleoperador(?:a)?|cerrador(?:a)?|gestor(?:a)?|responsable|coordinador(?:a)?|consultor(?:a)?|preventa|postventa|inmobiliari[oa]|telefonic[oa]|jornada|turno|practicas|becari[oa]|administrativ[oa]|recepcionista|dependient[ea]|cajer[oa]|repartidor(?:a)?|camarer[oa]|cociner[oa]|limpieza|conductor(?:a)?|operari[oa]|moz[oa]|azafat[oa])\b/;
// Booleano: el único uso era `.ok`, y un objeto de un campo invita a leer como señal algo que no lo es.
function spanishTitleGate(title) {
  return TITLE_ES.test(fold(String(title ?? '')));
}
function spanishBodyGate(description, includeBilingual = false, title = '') {
  const hayES = fold(description);
  const portuguese = PORTUGUESE_TEXT.test(hayES);
  const langES = (hayES.match(LANG_ES) || []).length >= 3;
  const enRequired = Boolean(hayES.match(LANG_EN)) && Boolean(hayES.match(LANG_EN_REQ));
  const enRequiresSpanish = !langES && !portuguese && LANG_ES_DEMANDED.test(hayES);
  const titleES = spanishTitleGate(title);
  // Cuerpo inglés se evalúa UNA vez y solo cuando puede decidir algo (opt-in bilingüe o título ES).
  const bodyEnglish = (includeBilingual || titleES) && englishBodyGate(description).ok;
  // El opt-in bilingüe significa español O inglés, no «cualquier idioma»: un anuncio alemán o
  // francés no entra por el filtro de la alumna (decisión del propietario, 2026-11-18).
  const english = includeBilingual && bodyEnglish;
  // Título ES + cuerpo EN (2026-12-05): el puesto se publica en español y el ATS copia la descripción
  // global. El título es lo que nombra el trabajo, así que cuenta como anuncio español; no se finge que
  // el cuerpo lo sea (`langES` sigue siendo false y se declara aparte). Se exige: título español, cuerpo
  // inglés de verdad, nada de portugués y ninguna exigencia de inglés (si el anuncio EXIGE inglés, el
  // título no la tapa).
  const tituloEsCuerpoEn = titleES && !langES && !portuguese && !enRequired && bodyEnglish;
  // «¿Entraría SIN mirar el título?» se calcula aquí, una vez, porque lo necesitan dos cosas: el
  // `ok` y el contador (que no debe contar como rescate lo que el cuerpo ya aceptaba). Antes el
  // contador llamaba al gate dos veces para deducirlo.
  const bodyOnlyOk = !portuguese && ((langES && !enRequired) || enRequiresSpanish || english);
  return { ok: bodyOnlyOk || tituloEsCuerpoEn, bodyOnlyOk, portuguese, langES, enRequired, enRequiresSpanish, titleES, tituloEsCuerpoEn };
}

// Etiqueta del idioma en UNA sola función: la tarjeta de la alumna y la versión activada no pueden
// decir cosas distintas del MISMO anuncio. «Título ES + cuerpo EN» entra por defecto (no hace falta
// pedir bilingüe), así que se etiqueta como español y se declara la descripción en inglés en el mismo
// texto: el panel no puede decir «inglés» de algo que la alumna recibe como español.
function languageCardLabel(lang = {}) {
  if (lang.langES) return 'Anuncio en español';
  if (lang.tituloEsCuerpoEn) return 'Anuncio en español · descripción en inglés';
  if (lang.enRequiresSpanish) return 'Anuncio en inglés · exige español';
  return 'Anuncio original en inglés';
}
// Misma decisión para `language_requirements` (versión activada / panel de revisión). Español primero:
// la fila entra como española, y la descripción en inglés se declara al lado en vez de esconderse.
function languageRequirementsOf(lang = {}) {
  if (lang.langES) return ['Español'];
  if (lang.tituloEsCuerpoEn) return ['Español', 'Descripción en inglés'];
  if (lang.enRequiresSpanish) return ['Anuncio en inglés', 'Español exigido'];
  return ['Anuncio en inglés'];
}

// Cuántas filas de una tanda RESCATA la regla nueva: las que el gate de cuerpo solo rechazaría y la
// pareja «título ES + cuerpo EN» acepta. Es la cifra que dice si la regla sirve, y la que hay que
// vigilar por si mete ruido: se cuenta en el run, por fuente, y se publica en `/api/status`.
function countTitleEsBodyEn(candidates = []) {
  let n = 0;
  for (const candidate of candidates) {
    const p = candidate?.payload ?? {};
    const description = descriptionOf(p);
    // Sin cuerpo no se juzga el idioma (eso es `sin_texto`, no un rescate).
    if (String(description ?? '').trim().length < MIN_BODY_CHARS) continue;
    // Una sola llamada al gate: `bodyOnlyOk` dice si ya entraba sin el título, y eso es exactamente
    // lo que había que restar para no contar dos veces la misma decisión.
    const gate = spanishBodyGate(description, false, p.title);
    if (gate.tituloEsCuerpoEn && !gate.bodyOnlyOk) n += 1;
  }
  return n;
}

// Un contador medido es un entero ≥ 0; cualquier otra cosa (ausente, null, negativo, texto) es un
// hueco y se publica `null`. Un solo normalizador para que ninguna ruta pueda colar un 0 inventado.
const counterOf = value => (typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null);

// Anuncio en inglés (decisión del propietario, 2026-11-18: se acepta en todos los mercados y la
// alumna lo separa con `include_bilingual`). Se exigen 5+ lexemas corrientes del inglés y nada de
// portugués: una palabra suelta («team», «sales») también aparece en anuncios en español y no basta.
const ENGLISH_WORDS = /\b(?:the|and|with|for|you|your|our|we|are|will|have|has|this|that|from|who|what|their|they|can|sales|team|customers?|clients?|experience|company|position|role|responsibilities|requirements|salary|remote|business|opportunity|work|apply|years)\b/g;
function englishBodyGate(description) {
  const hay = fold(description);
  const portuguese = PORTUGUESE_TEXT.test(hay);
  const words = (hay.match(ENGLISH_WORDS) || []).length;
  return { ok: !portuguese && words >= 5, words, portuguese };
}

// España EXPLÍCITA (ciudad o país), sin contar «remoto»/«europa», que no son un lugar.
const ES_EXPLICIT = ES_HINTS.filter(k => k !== 'remoto' && k !== 'europa');
// ¿El anuncio trae pista del mercado pedido? En LATAM los nombres ambiguos (Guadalajara, Medellín, La Puebla…) solo
// cuentan si el anuncio no da señal de España; el resto de pistas (países, regiones, capitales únicas) cuentan siempre.
function marketHinted(market, p, hay) {
  const hints = MARKET_HINTS[market];
  if (market !== 'LATAM') return hints.some(k => hintInText(hay, k));
  return hints.some(k => !LATAM_AMBIGUOUS.has(k) && hintInText(hay, k))
    || (!explicitSpain(p) && hints.some(k => LATAM_AMBIGUOUS.has(k) && hintInText(hay, k)));
}
function explicitSpain(p) {
  const hay = fold(`${p.title ?? ''} ${p.location ?? ''}`);
  return ES_EXPLICIT.some(k => hintInText(hay, fold(k))) || placeInSpain(p.location) || nonSpain(p);
}
// País explícito distinto de España. El filtro de mercado España se decidía con ES_HINTS sobre
// TODO el anuncio y una lista de países ajenos que no incluía Colombia ni Brasil: FreeHire LATAM
// publica «REMOTO · COLOMBIA» y el cuerpo dice «remoto», así que la vacante salía en «closer en
// España». Aquí manda la ubicación: si dice un país, ese país es el mercado.
function foreignCountry(p) {
  const country = countryOfLocation(p.location);
  return country && country !== 'España' ? country : null;
}
function spainSignal(p) { return ES_HINTS.some(k => `${p.title ?? ''} ${p.location ?? ''} ${p.description ?? ''}`.toLowerCase().includes(k)) || placeInSpain(p.location); }
function nonSpain(p) { return NON_ES_HINTS.some(k => `${p.title ?? ''} ${p.location ?? ''}`.toLowerCase().includes(k)); }

// Una sola lista de familias: el orden de evaluación ES el de `PROFILE_FAMILIES` (un Set conserva la
// inserción). Antes eran dos listas idénticas y `roleMatch` comprobaba la pertenencia; si divergieran,
// la ingesta y el clasificador contarían distinto.
const ROLE_EVAL_ORDER = [...PROFILE_FAMILIES];
// Coincidencia por PALABRA completa (2026-10-26). `includes` metía «…bring online stores'
// inventory closer to their customers» (una vacante de Java) en la familia closer: el 30 % de los
// closers de una medición eran ofertas de ingeniería. Se exige frontera a ambos lados y se admite
// el plural ('closers', 'setters', 'agendadores'). Mismo criterio que roleFromTitle en
// apps/web/lib/vocabulary.ts para que el embudo y el panel no discrepen.
const isWordChar = ch => ch !== undefined && /[a-z0-9]/.test(ch);
function hasWord(text, keyword) {
  if (!text || !keyword) return false;
  for (let from = 0; ;) {
    const at = text.indexOf(keyword, from);
    if (at < 0) return false;
    let end = at + keyword.length;
    if (text[end] === 's') end += 1;
    else if (text[end] === 'e' && text[end + 1] === 's') end += 2;
    if (!isWordChar(at === 0 ? undefined : text[at - 1]) && !isWordChar(text[end])) return true;
    from = at + 1;
  }
}
// `closer` a secas en el CUERPO no es evidencia de rol: en inglés es el comparativo («bring
// inventory closer to their customers», «teams closer together»). Medido 2026-10-26: vacantes de
// Java y de SRE/DevOps entraban como closer y quedaban elegibles para la alumna. En el título sí
// cuenta (es donde vive el nombre del puesto) y en el cuerpo siguen contando las fórmulas
// inequívocas: «closer de ventas», «sales closer», «high ticket closer», «closer remoto»…
const BODY_AMBIGUOUS_KEYWORDS = new Set(['closer']);
// «Admisiones» a secas es el VERTICAL, no el puesto: describe a qué se dedica la empresa. Se evalúa
// solo cuando el título no nombra ninguna familia. Sin esto, «Sales Setter B2C – Admisiones &
// Desarrollo Comercial» salía closer (la familia se evalúa primero) y «Asesor Admisiones –
// Ejecutivo Comercial» también, que es justo lo que la alumna ve como «esto no es un closer».
const WEAK_TITLE_KEYWORDS = new Set(['admisiones']);
// Afinar la familia `account_executive` (medido 2026-11-18 sobre las 1.534 AE publicadas):
// 1) un título de OTRO oficio no pertenece a ninguna familia comercial, aunque su cuerpo mencione
//    «sales» o «comercial» — arquitectos, analistas, administrativos, atención al cliente,
//    recepción, ingenieros, desarrolladores. Bloquea el título entero, no solo AE: «Recepcionista
//    Comercial» entraba como closer por el cuerpo.
// 2) la familia genérica AE no puede nacer SOLO del cuerpo: exige una señal comercial en el título
//    (`sales`, `ventas`, `comercial`, `account`, `business development`). Sin esto, cualquier
//    anuncio que mencionara «clientes» o «ventas» acababa en AE.
const AE_TITLE_SIGNAL = /\b(?:sales|ventas?|comercial|commercial|account|business development)\b/;
const AE_TITLE_EXCLUDES = /\b(?:architect|arquitect[oa]|analyst|analista|product owner|engineer|ingenier[oa]|software developer|desarrollador de software|desarrollador web|administrativ[oa]|administracion|administrative|atencion al cliente|atencion al publico|servicio al cliente|recepcionista|recepcion|customer service|customer support|accounts receivable)\b/;
function nonSalesTitle(title) { return AE_TITLE_EXCLUDES.test(title); }

function classifyRole(p, text) {
  // Determinista y con la misma prioridad que presentation.py: primero el título de toda
  // la vida, después la evidencia en el texto de la oferta; nunca se inventa familia.
  // 'closer' va primero (2026-10-14): su keyword es la menos ambigua y los títulos
  // combinados 'Setter y Closer de Ventas' (núcleo exacto del perfil WDC) no deben
  // clasificarse como setter solo por el orden de evaluación.
  const title = fold(p.title ?? '');
  const body = String(text ?? '');
  // Un título que nombra otro oficio no tiene perfil comercial, diga lo que diga el cuerpo.
  if (nonSalesTitle(title)) return null;
  // Primero las palabras de rol; el vertical solo decide si el título no dice nada más.
  for (const role of ROLE_EVAL_ORDER) {
    if (ROLE_KEYWORDS[role].some(k => !WEAK_TITLE_KEYWORDS.has(k) && hasWord(title, k))) return role;
  }
  for (const role of ROLE_EVAL_ORDER) {
    if (ROLE_KEYWORDS[role].some(k => hasWord(title, k))) return role;
  }
  for (const role of ROLE_EVAL_ORDER) {
    if (role === 'account_executive' && !AE_TITLE_SIGNAL.test(title)) continue;
    if (ROLE_KEYWORDS[role].some(k => !BODY_AMBIGUOUS_KEYWORDS.has(k) && hasWord(body, k))) return role;
  }
  return null;
}

// Núcleo de la vista alumna, compartido por /v1/opportunities/search y /api/funnel:
// mismo gate de rol/idioma/dedupe y mismo ranking, sin duplicar la lógica.
// opts: { role, market, days, includeBilingual, starredOnly, includeExtraRoles,
// editorialOnly }.
// editorialOnly (default true): la superficie pública solo sirve ofertas con
// revisión editorial humana (evolución del fix del audit run-1 finding 1: los
// drafts recién recogidos NO salen a la alumna; spec 15 — revisión antes de
// exposición). approved y published son ambos estados revisados por el operador.
// handleFunnel la pide en false: es el diagnóstico HUNT del operador (recuento
// del embudo que guía ampliar/retirar fuentes); expone agregados, no contenido.
// Criterio de mercado en un solo sitio: si el diagnóstico del embudo lo copiara, los números del
// panel y la búsqueda podrían divergir sin que nadie lo notara.
// Menos de esto no es «texto que podamos leer»: 40 caracteres es un titular, no un anuncio.
const MIN_BODY_CHARS = 40;
// Cuánto cuerpo se lee para reconocer el perfil. Antes 800 caracteres y solo `raw.description`, así
// que un anuncio largo o el cuerpo de un ATS con otra clave (`attributes.description`) no contaba.
const ROLE_BODY_CHARS = 4000;

// DÓNDE se reconoce el perfil comercial: en el TÍTULO (nombra el puesto) o en el CUERPO (cuenta a qué
// se dedica). Se separa porque son dos arreglos distintos y porque el embudo necesita saber cuál de
// los dos lo encontró. Solo se descarta cuando NINGUNO lo menciona.
//   · un título de otro oficio manda (`no_comercial`): el anuncio puede nombrar al equipo comercial al
//     que apoya, y rescatarlo por el cuerpo sería meter ruido en el catálogo;
//   · el cuerpo se lee con el extractor común (`descriptionOf`: attributes.description de JSON:API,
//     content, jobDescription...) y hasta ROLE_BODY_CHARS, no los 800 de `raw.description`.
function roleMatch(payload = {}) {
  const title = fold(payload.title ?? '');
  // `classifyRole` no conoce familias fuera de `PROFILE_FAMILIES` (`ROLE_EVAL_ORDER` sale de ahí), así
  // que una familia en el título ya es perfil en el título: no hace falta una segunda comprobación
  // (la había, con su motivo «familia_extra», y era inalcanzable).
  const titleFamily = classifyRole({ title: payload.title ?? '' }, '');
  if (titleFamily) return { family: titleFamily, where: 'titulo', reason: null };
  // Un título de otro oficio NO se rescata por el cuerpo (el anuncio puede nombrar al equipo
  // comercial al que apoya). El motivo que se declara sigue siendo el de siempre —`mando`,
  // `no_comercial` o `sin_palabra_de_rol`—: no se cambia la serie de motivos por bloquear el rescate.
  if (!nonSalesTitle(title)) {
    const description = fold(descriptionOf(payload)).slice(0, ROLE_BODY_CHARS);
    if (description.trim().length >= MIN_BODY_CHARS) {
      const bodyFamily = classifyRole({ title: '' }, description);
      if (bodyFamily) return { family: bodyFamily, where: 'cuerpo', reason: null };
    }
  }
  if (LEADERSHIP_WORDS.test(title)) return { family: null, where: null, reason: 'mando' };
  if (NON_SALES_WORDS.test(title)) return { family: null, where: null, reason: 'no_comercial' };
  return { family: null, where: null, reason: 'sin_palabra_de_rol' };
}

// Cuántas filas de una tanda reconocen el perfil y DÓNDE, por fuente y en la pasada. Es la cifra que
// dice si el rescate por cuerpo sirve y la que hay que vigilar por si mete ruido: se publica en
// `/api/status` junto al paso crudo → catálogo.
function countRoleMatches(candidates = []) {
  const out = { match_titulo: 0, match_cuerpo: 0, sin_rol: 0, otros_descartes: 0 };
  for (const candidate of candidates) {
    const match = roleMatch(candidate?.payload ?? {});
    if (match.where === 'titulo') out.match_titulo += 1;
    else if (match.where === 'cuerpo') out.match_cuerpo += 1;
    else if (match.reason === 'sin_palabra_de_rol') out.sin_rol += 1;
    else out.otros_descartes += 1;
  }
  return out;
}

// Cuántas ofertas de la tanda pasan los gates de la vista de alumna: rol clasificable, perfil que la
// lista general admite, mercado, idioma del anuncio y frescura. `accepted` dice cuántas filas llegaron;
// esto dice cuántas SIRVEN — la diferencia es la que deja una fuente «conectada y recogiendo» sin dar
// una sola oferta (2026-12-07: 15 de 40 fuentes gratis traían cientos de filas y ninguna cualificada).
// `includeExtraRoles` va a true por defecto porque el panel cuenta AE/SDR/mando como oferta comercial
// real; la vista de la alumna los esconde, y esa cuenta se pide con false.
// Umbral del propietario (2026-12-07): **más** del 80 % de las fuentes gratis dando ofertas cualificadas.
// Una sola función para que el run y el embudo no puedan discrepar, y con el borde en «80,0 % NO cumple»
// (el requisito es superarlo, no alcanzarlo). Se mide sobre las fuentes que TERMINARON: una caída no es
// un cero, y una fuente aplazada no debe mover el porcentaje.
function sourcesThreshold(sources = [], objetivo = FUENTES_OBJETIVO_PCT, coberturaMin = FUENTES_COBERTURA_MIN_PCT) {
  const total = sources.length;
  const medidas = sources.filter(s => (s?.status ?? s?.run_status) === 'completed');
  const dando = medidas.filter(s => Number(s?.cualificadas) > 0);
  const cobertura = total ? Math.round((1000 * medidas.length) / total) / 10 : null;
  // Lo que no se midió, CON SU CAUSA: es lo que la pasada tiene que declarar cuando la cobertura no
  // llega al 100 % (`warning` en el estado, `medicion.sin_medir` en el embudo, `failed` en el guardián).
  const sinMedir = sources
    .filter(s => (s?.status ?? s?.run_status) !== 'completed')
    .map(s => ({ code: s?.code ?? null, causa: s?.causa ?? s?.warning ?? s?.fuente ?? null }));
  // Con cobertura corta NO hay tasa: ni `pct` ni veredicto. Publicar 96,3 % sobre 27 de 30 es lo que el
  // propietario prohibió (2026-12-08), porque se lee como si fuera la tasa del catálogo.
  const corto = total > 0 && medidas.length < total;
  const pct = corto || !medidas.length ? null : Math.round((1000 * dando.length) / medidas.length) / 10;
  const cumple = pct === null || corto ? null : pct > objetivo;
  // El aviso lleva las seis primeras con su causa y el resto contado: el array `sin_medir` va completo,
  // pero un texto con 28 fuentes y sus causas no se lee (y así lo publica `/api/status` y el log).
  const listado = sinMedir.slice(0, 6).map(e => `${e.code ?? '—'}${e.causa ? ` (${String(e.causa).slice(0, 120)})` : ''}`).join('; ')
    + (sinMedir.length > 6 ? `; y ${sinMedir.length - 6} más` : '');
  const warning = corto
    ? `Cobertura insuficiente: ${medidas.length} de ${total} fuentes medidas (${cobertura} %); sin tasa de ofertas ni veredicto del ${objetivo} % hasta medirlas todas${sinMedir.length ? ` — sin medir: ${listado}` : ''}`
    : cumple === false
      ? `Umbral de fuentes: ${dando.length}/${medidas.length} (${pct} %) no supera el ${objetivo} %`
      : null;
  return {
    medidas: medidas.length, dando: dando.length, pct, objetivo, cumple, total, cobertura,
    completa: total > 0 && medidas.length === total, sin_medir: sinMedir, cobertura_min: coberturaMin, warning,
  };
}

// El 80 % del propietario, medido SOLO sobre las gratuitas y con el **catálogo declarado** como
// denominador: una pasada de fondo que midió 2 fuentes no puede publicar «100 %» (mismo error que el
// guardián general ya corrige en 2026-12-07). `ceros` nombra las que terminaron sin una sola ficha
// cualificada —son las que hay que diagnosticar una a una, nunca las caídas ni las no medidas—.
//
// La versión de 7 DÍAS (`freeWindowTally`): recorre las pasadas dentro de la ventana y pregunta, por cada
// fuente declarada, si alguna vez dio. Una fuente sin dato en la ventana **no se omite**: pesa como no
// cumplida y se nombra en `sin_dato`, porque el propietario pidió que el denominador sean todas las
// declaradas. `dando` solo cuenta fuentes con una pasada `completed` y `cualificadas > 0`.
function freeWindowTally(rows = [], { days = FREE_WINDOW_DAYS, objetivo = FUENTES_OBJETIVO_PCT, ahora = Date.now() } = {}) {
  const desde = ahora - days * 86400000;
  // Dos conjuntos y nada más: quién apareció en la ventana y quién dio. Lo demás (corridas, último,
  // mejor) se calculaba y no se publicaba.
  const vistas = new Set(); const dieron = new Set();
  for (const row of rows || []) {
    const t = Date.parse(row?.created_at ?? '');
    if (!Number.isFinite(t) || t < desde) continue;
    let parsed = [];
    try { parsed = JSON.parse(row.sources) || []; } catch { parsed = []; }
    for (const item of parsed) {
      if (!item?.code) continue;
      vistas.add(item.code);
      if (item.status === 'completed' && Number(item.cualificadas) > 0) dieron.add(item.code);
    }
  }
  // El porcentaje, el borde estricto y el redondeo salen de `sourcesThreshold`: la regla del 80 % vive en
  // un solo sitio. Aquí cada declarada entra con veredicto (dio o no dio), así que la ventana siempre
  // tiene cobertura completa: no hay «sin datos» que pueda maquillar el número.
  const base = sourcesThreshold(FREE_SOURCES.map(s => ({ code: s.code, status: 'completed', cualificadas: dieron.has(s.code) ? 1 : 0 })), objetivo);
  return {
    ventana_dias: days, desde: new Date(desde).toISOString(),
    ...base,
    sin_dato: FREE_SOURCES.filter(s => !vistas.has(s.code)).map(s => s.code),
    ceros: FREE_SOURCES.filter(s => vistas.has(s.code) && !dieron.has(s.code)).map(s => s.code),
    // La ventana se nombra a sí misma: «Umbral de fuentes» sin más se leería como la última pasada.
    warning: base.cumple === false
      ? `Ventana de ${days} días: ${base.dando}/${base.total} gratuitas dando ofertas (${base.pct} %) no supera el ${objetivo} %`
      : null,
  };
}
function freeSourcesTally(rows = [], objetivo = FUENTES_OBJETIVO_PCT, coberturaMin = FUENTES_COBERTURA_MIN_PCT) {
  const byCode = new Map((rows || []).filter(r => r?.code).map(r => [r.code, r]));
  const declared = FREE_SOURCES.map(s => byCode.get(s.code)
    // Una gratuita declarada que ni siquiera aparece en la pasada también es «sin medir», con su causa.
    ?? { code: s.code, status: 'missing', cualificadas: null, causa: 'sin dato en esta pasada' });
  const base = sourcesThreshold(declared, objetivo, coberturaMin);
  const ceros = declared.filter(r => r.status === 'completed' && !(Number(r.cualificadas) > 0)).map(r => r.code);
  return { ...base, ceros };
}

// Cobertura de una pasada guardada: cuántas de sus fuentes terminaron. `total` es el de la pasada
// (31), no el de las que se midieron: si el resto se aplazó, la pasada no vale como medición.
function runCoverage(sources = []) {
  const total = sources.length;
  const medidas = sources.filter(s => s?.status === 'completed').length;
  return { total, medidas, cobertura: total ? Math.round((1000 * medidas) / total) / 10 : null };
}

// ¿La fila es una pasada de fondo? Se marca al cerrarla (`phase = 'done:background'`) porque su forma
// es la misma que la de una pasada completa —30 estados sembrados— y sin la marca no se podrían
// distinguir: la de fondo aplaza 28 a propósito y no puede sostener la tasa del catálogo.
function isBackgroundRun(row) {
  return /background/i.test(String(row?.phase ?? ''));
}
// La última pasada COMPLETA (la que intentó el catálogo entero), termine como termine. Es la que el
// embudo declara cuando no hay ninguna con cobertura del 100 %: si la última completa midió 27 de 30,
// lo que se publica es esa pasada con sus fuentes sin medir y su causa — nunca un porcentaje sobre 27.
function pickFullPass(rows = [], { nowMs = Date.now(), leaseMs = runLeaseMs({}) } = {}) {
  for (const row of rows) {
    if (isBackgroundRun(row)) continue;
    // Una pasada EN CURSO no es una medición: sus 30 estados están sembrados y 0 medidos. Si el embudo la
    // publicara mientras corre, el panel y el guardián verían «incompleta» durante los ~90 s de cada pasada
    // (pasó en CI el 2026-12-08: el guardián leyó una pasada de 12 s de vida, 0 de 30, y se puso rojo).
    // Mientras corre se sigue publicando la última pasada CERRADA; al cerrar, toma el relevo.
    if (String(row?.status ?? '').toLowerCase() === 'running' && !runLeaseState(row, nowMs, leaseMs)?.expired) continue;
    let parsed = [];
    try { parsed = JSON.parse(row?.sources) || []; } catch { parsed = []; }
    if (parsed.length) return row;
  }
  return null;
}

// Fichas que pasan el gate de idioma: el cuerpo está en español (o el título lo está y el cuerpo no se
// opone). Es la primera pregunta del propietario (2026-12-07): «¿cuántas fichas pasan el gate de
// idioma?». Se cuenta sobre lo que la fuente trajo, antes de rol, mercado y frescura.
function countLanguageOk(candidates = []) {
  let n = 0;
  for (const candidate of candidates) {
    const p = candidate?.payload ?? {};
    if (spanishBodyGate(descriptionOf(p), false, p.title).ok) n += 1;
  }
  return n;
}

function countQualified(candidates = [], { days = 10, includeExtraRoles = true } = {}) {
  let n = 0;
  const seen = new Set();
  for (const candidate of candidates) {
    const p = candidate?.payload ?? {};
    const description = descriptionOf(p);
    const role = classifyRole(p, fold(`${p.title ?? ''} ${p.location ?? ''} ${description}`));
    if (!role) continue;
    if (!includeExtraRoles && EXTRA_ROLES.has(role)) continue;
    if (marketRejects(p, 'any')) continue;
    if (!spanishBodyGate(description, false, p.title).ok) continue;
    const key = p.url;
    if (key) { if (seen.has(key)) continue; seen.add(key); }
    const postedTs = p.posted_at ? Date.parse(p.posted_at) : NaN;
    const ages = Number.isFinite(postedTs) ? (Date.now() - postedTs) / 86400000 : null;
    if (ages !== null && Number.isFinite(ages) && ages > days) continue;
    n += 1;
  }
  return n;
}

// Límites de la superficie de alumna, ajustables por entorno (sin variables, estos valores).
// `scan` es cuántas filas publicadas vigentes se recorren para puntuar y filtrar; `perSource`
// y `serve` recortan lo que se DEVUELVE, no lo que se puede encontrar: el tope por fuente evita
// que una sola fuente de teleoperadores ocupe la lista.
function surfaceLimits(env = {}) {
  const int = (value, fallback, min, max) => {
    const n = Number(value);
    return Number.isInteger(n) && n >= min && n <= max ? n : fallback;
  };
  return {
    scan: int(env.SURFACE_SCAN_LIMIT, 3000, 800, 10000),
    perSource: int(env.SURFACE_SOURCE_CAP, 40, 1, 5000),
    // Mismo tope por empresa que la selección del día: sin él, siete vacantes casi idénticas del
    // mismo empleador copan la lista por delante de ofertas distintas que merecen más la pena.
    perCompany: int(env.SURFACE_COMPANY_CAP, 2, 1, 100),
    serve: int(env.SURFACE_MAX_ITEMS, 400, 10, 10000),
  };
}

// Recorte de lo servido: conserva el orden del ranking y declara el corte (`truncated`),
// como cualquier otro límite del motor. Un ítem sin código de fuente no se descarta.
function serveSurfaceRanked(ranked, { perSource, perCompany = 2, serve }) {
  const used = new Map();
  const companies = new Map();
  const items = [];
  for (const offer of ranked) {
    const code = offer.source_code ?? 'sin_fuente';
    const seen = used.get(code) ?? 0;
    if (seen >= perSource) continue;
    const company = String(offer.company ?? '').trim().toLowerCase();
    const repeated = companies.get(company) ?? 0;
    if (company && repeated >= perCompany) continue;
    used.set(code, seen + 1);
    if (company) companies.set(company, repeated + 1);
    items.push(offer);
    if (items.length >= serve) break;
  }
  return { items, truncated: items.length < ranked.length };
}

// Remoto accesible desde España (decisión del propietario, 2026-11-18): una remota de una empresa
// que contrata en Europa/EMEA/global no se descarta por no escribir «España». Se sigue rechazando
// cuando la ubicación nombra otro país o cuando el anuncio limita el remoto a otro mercado.
const REMOTE_ACCESS = /\b(?:remoto|remota|remote|teletrabajo|home ?office|a distancia|emea|europa|europe|worldwide|anywhere|global)\b/;
const REMOTE_ONLY_ELSEWHERE = /\b(?:remote (?:us|usa|uk|canada|latam|india)|us only|uk only|only us|only in (?:the )?(?:us|usa|uk|canada|latam)|solo (?:en )?(?:ee\.? ?uu\.?|usa|uk|latam|mexico|colombia|argentina|brasil|brazil))\b/;
function remoteAccessibleFromSpain(p) {
  const hay = fold(`${p.title ?? ''} ${p.location ?? ''}`);
  if (!REMOTE_ACCESS.test(hay) || REMOTE_ONLY_ELSEWHERE.test(hay)) return false;
  return !foreignCountry(p) && !nonSpain(p);
}

function marketRejects(p, market) {
  if (market === 'ES') return Boolean(foreignCountry(p) || nonSpain(p) || (!spainSignal(p) && !remoteAccessibleFromSpain(p)));
  if (market === 'any') return false;
  // La ubicación manda sobre las pistas del cuerpo: «Cgm · España» no es una oferta de LATAM aunque
  // su descripción nombre México. Sin este corte, una pista de país latinoamericano en el texto metía
  // vacantes españolas en el filtro Latinoamérica (medido 2026-11-18: puesto 3 de 48).
  const located = countryOfLocation(p.location);
  if (market === 'LATAM' && located && !LATAM_COUNTRIES.has(located)) return true;
  // Mercados sin cobertura propia del motor: se exponen solo los que traen país explícito.
  const hay = fold(`${p.title ?? ''} ${p.location ?? ''} ${p.description ?? ''}`);
  const hinted = marketHinted(market, p, hay);
  return !hinted && !(market === 'LATAM' && !explicitSpain(p));
}

// Dónde se cae una oferta del embudo, en el orden real del pipeline: rol (ingesta) → idioma →
// mercado. Devuelve `null` si pasaría. Reutiliza los MISMOS predicados que la vista.
function exclusionReason(payload, { market = 'ES', includeBilingual = false } = {}) {
  if (!payload?.url) return 'sin_url';
  const role = discardReason(payload);
  if (role) return role;
  const description = descriptionOf(payload);
  // Sin texto no se puede juzgar el idioma: decirlo «idioma» sería culpabilizar al vocabulario de
  // un problema de extracción, así que se cuenta aparte.
  if (String(description ?? '').trim().length < MIN_BODY_CHARS) return 'sin_texto';
  if (!spanishBodyGate(description, includeBilingual, payload.title).ok) return 'idioma';
  if (marketRejects(payload, market)) return 'mercado';
  return null;
}

async function studentSurface(env, { role, market, days, includeBilingual, starredOnly, includeExtraRoles, editorialOnly = true, modalityFilter = 'any', motionFilter = 'any' }) {
  const db = env.DB;

  // La ventana de la vista de alumna ya no es «las 800 entradas de catálogo más recientes»:
  // eso dejaba fuera las publicadas con `first_seen_at` antiguo (1.852 de 2.061). Ahora se
  // recorre exactamente lo que puede servirse —aprobadas y publicadas, sin caducar—, así que
  // ninguna publicada queda fuera por antigüedad en el catálogo, y se dejan de leer las
  // retiradas y los borradores (9.823 filas → ~1.753). El diagnóstico del embudo (editorialOnly
  // false) conserva su consulta de catálogo: mide el pool, no la superficie.
  // El pool de 800 ordena por `c.first_seen_at DESC, c.job_id`: esa pareja es la clave de
  // `catalog_recent`, que además cubre `expires_at`, así que el optimizador lee 800 filas por índice
  // y ya no escanea 13k con `USE TEMP B-TREE FOR ORDER BY` (medido 2026-12-22: 126 ms → 14 ms local).
  // El payload sigue viajando entero porque los gates leen el cuerpo (~2,9 MB): compactarlo con
  // `json_extract` ahorraba solo un 1,7 % de bytes y no compensaba el parseo extra en D1.
  const rows = editorialOnly
    ? await db.prepare(`
    SELECT c.job_id AS job_id, j.starred AS starred, p.payload AS payload, p.source AS source, c.expires_at
    FROM opportunities o
    JOIN jobs j ON j.org_id=o.org_id AND j.id=o.job_id
    JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
    JOIN catalog_entries c ON c.org_id=o.org_id AND c.job_id=o.job_id
    WHERE o.org_id=? AND o.editorial_status IN ('approved','published') AND c.expires_at > ?
    ORDER BY c.first_seen_at DESC, c.job_id LIMIT ?`).bind(ORG, now(), surfaceLimits(env).scan).all()
    : await db.prepare(`
    SELECT c.job_id AS job_id, j.starred AS starred, p.payload AS payload, p.source AS source, c.expires_at
    FROM catalog_entries c
    JOIN jobs j ON j.org_id=c.org_id AND j.id=c.job_id
    JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
    WHERE c.org_id=? AND c.expires_at > ?
    ORDER BY c.first_seen_at DESC, c.job_id LIMIT 800`).bind(ORG, now()).all();

  const items = [];
  const evidence = new Set();
  // El mismo anuncio se publica por ciudad con URL distinta (Velian: Madrid, Sevilla y
  // Málaga con el mismo título). El dedupe por URL no los ve iguales; empresa+título
  // normalizados sí, y eso evita tres tarjetas idénticas en la vista de la alumna.
  const roleKeys = new Set();
  const quality = {};
  for (const row of rows.results) {
    if (starredOnly && !row.starred) continue;
    const p = JSON.parse(row.payload);
    // El cuerpo vive en el raw de la fuente (attributes.description en JSON:API,
    // raw.description en RSS): es la misma evidencia que usa el gate de idioma,
    // plegada para matchear los lexemas canónicos sin acento.
    const description = descriptionOf(p);
    const text = `${p.title ?? ''} ${p.location ?? ''} ${description}`;
    const derivedRole = classifyRole(p, fold(text));
    if (!derivedRole) continue; // sin clasificación determinista no pasa como superficie alumna
    if (role && derivedRole !== role) continue;
    // AE/SDR son trabajo comercial real, pero no protagonizan la vista: se ocultan de la
    // lista general salvo opt-in explícito (include_extra_roles, o elegir el perfil en el
    // desplegable), la MISMA regla que el núcleo local (opportunities.py). El flag estaba
    // en el contrato y se ignoraba: con el catálogo cloud sin AE publicados no se notaba,
    // y la primera activación de 109 AE los habría servido en la vista por defecto.
    if (EXTRA_ROLES.has(derivedRole) && !includeExtraRoles && role !== derivedRole) continue;
    if (marketRejects(p, market)) continue;
    // El regex de lexemas va sin acentos: se evalúa sobre el texto plegado (fold),
    // nunca sobre el original — 'formación' sin plegar no matchea 'formacion'.
    const language = spanishBodyGate(description, includeBilingual, p.title);
    if (!language.ok) continue;
    const langES = language.langES;
    // Solo se deduplica lo que TIENE URL: añadir `undefined` al set colapsaba
    // todas las ofertas sin enlace en la primera que se veía.
    if (p.url) {
      if (evidence.has(p.url)) continue;
      evidence.add(p.url);
    }
    // La dedupe por empresa+título exige AMBOS: con uno vacío, un `|` común
    // colapsaría ofertas distintas que solo comparten empresa o título.
    const companyKey = fold(p.company ?? '').trim();
    const titleKey = fold(p.title ?? '').trim();
    if (companyKey && titleKey) {
      const roleKey = `${companyKey}|${titleKey}`;
      if (roleKeys.has(roleKey)) continue;
      roleKeys.add(roleKey);
    }
    const titleHit = ROLE_KEYWORDS[derivedRole].some(k => fold(p.title ?? '').includes(k));
    // Compensación: salario estructurado; si no, la cita literal del anuncio; nunca se inventa.
    let pay = 'Importe no publicado';
    let note = 'Pregunta por el fijo y las comisiones antes de avanzar.';
    const salary = p.salary ?? null;
    if (typeof salary === 'string' && salary.trim()) {
      pay = salary.trim();
      note = VARIABLE_WORDS.test(fold(pay)) ? 'La parte variable no es un ingreso garantizado.' : 'Importe anunciado; confirma periodicidad y condiciones.';
    } else if (salary && typeof salary === 'object') {
      // JobToday expresa paga no estructurada como texto libre (extraOptions:
      // 'Comisiones', 'Salario + comisiones'): se expone tal cual, con su nota.
      const extra = typeof salary.extraOptions === 'string' && salary.extraOptions.trim() ? salary.extraOptions.trim() : null;
      const low = salary.from ?? salary.min; const high = salary.to ?? salary.max;
      const amount = v => Number(v) ? String(Math.round(Number(v))).replace(/\B(?=(\d{3})+(?!\d))/g, '.') : null;
      // Un rango de mínimo igual a máximo no es un rango: «1.150 – 1.150 EUR» se lee como error.
      if (low && high) pay = Number(low) === Number(high) ? `${amount(low)} ${salary.currencyCode ?? ''}`.trim()
        : `${amount(low)} – ${amount(high)} ${salary.currencyCode ?? ''}`.trim();
      else if (low || high) pay = `${low ? 'Desde' : 'Hasta'} ${amount(low ?? high)} ${salary.currencyCode ?? ''}`.trim();
      else if (extra) pay = extra;
      if (pay !== 'Importe no publicado') {
        note = VARIABLE_WORDS.test(fold(pay)) ? 'La parte variable no es un ingreso garantizado.' : 'Importe anunciado; confirma periodicidad y condiciones.';
      }
    } else {
      const evidenceLine = payFromDescription(description);
      if (evidenceLine) pay = evidenceLine;
    }
    const workText = fold(`${p.title ?? ''} ${p.location ?? ''} ${description.slice(0, 4000)}`);
    const modality = modalityOf(workText, p.location);
    // Filtros separados del idioma: modalidad declarada y prospección declarada. Se aplican antes
    // del ranking para que la selección del día y su recuento midan la misma lista que se sirve.
    if (modalityFilter !== 'any' && MODALITY_FILTER_KEYS[modality] !== modalityFilter) continue;
    const motion = salesMotionOf(fold(`${p.title ?? ''} ${description}`));
    if (motionFilter !== 'any' && motion !== motionFilter) continue;
    // La frescura se mide desde la FECHA del anuncio, no desde el reloj del bucle: con
    // `Date.now() - ages * día` dos ofertas del mismo anuncio diferían por milisegundos según
    // el orden en que se parseaban, y ese salto adelantaba a un teleoperador sobre un closer
    // con score, fecha y perfil idénticos. `published_ts` es ahora el instante publicado.
    const postedTs = p.posted_at ? Date.parse(p.posted_at) : NaN;
    const ages = Number.isFinite(postedTs) ? (Date.now() - postedTs) / 86400000 : null;
    if (ages !== null && Number.isFinite(ages) && ages > days) continue;
    items.push({
      id: row.job_id,
      role: derivedRole,
      role_label: ROLE_LABELS[derivedRole],
      original_title: p.title ?? '',
      company: p.company ?? 'Empresa no indicada',
      compensation: pay,
      compensation_note: note,
      modality,
      sales_motion: motion,
      location: locationLabel(p.location),
      // Etiqueta explícita y en UNA sola función: quien lee la tarjeta sabe en qué idioma está el
      // anuncio (y si pide español); la versión activada dice lo mismo con `languageRequirementsOf`.
      language: languageCardLabel(language),
      experience: /\bexperiencia\b/.test(fold(description)) ? excerpt(description, /\bexperiencia\b/, 'Experiencia no especificada') : 'Experiencia no especificada',
      schedule: excerpt(description, /\b(?:jornada|horario|disponibilidad|\d+\s*horas?\s*(?:semanal|a la semana))\b/, 'Horario no especificado'),
      contract: excerpt(description, /\b(?:contrato|contractor|freelance|autonom[oa])\b/, 'Contrato no especificado'),
      description,
      published_at: isoWhen(p.posted_at) ?? null,
      expires_at: row.expires_at,
      source_code: row.source,
      source_name: SOURCES.find(s => s.code === row.source)?.name ?? row.source,
      source_url: p.url,
      starred: Boolean(row.starred),
      excellence_rank: null,
      is_selected: false,
    });
    // Puntuación de calidad para el orden ("las mejores arriba"): lo que la alumna compara de
    // verdad. Pesa más el salario publicado que cualquier otra señal; la frescura va por tramos
    // (1 día, 3, 7) en vez de dos cajas; un anuncio con detalle y una empresa identificada suman.
    const descChars = description.length;
    const companyName = fold(p.company ?? '').trim();
    const companyNamed = Boolean(companyName) && companyName !== 'empresa no indicada';
    // El perfil de la alumna pesa: una closer por delante de un cold caller, con el mismo salario
    // y la misma frescura. La prioridad de perfil sigue siendo el desempate final del comparador.
    // El perfil de la alumna manda sobre el salario publicado de otro perfil: una closer sin importe
    // va por delante de un cold caller con importe, porque es la búsqueda que ella hace.
    const ROLE_WEIGHT = { closer: 15, setter: 8, cold_caller: 0, management: 0, account_executive: 0, sdr: 0 };
    quality[row.job_id] = {
      es: spainSignal(p) ? 0 : 1,
      score: (titleHit ? 50 : 25)
        + (ROLE_WEIGHT[derivedRole] ?? 0)
        + (pay !== 'Importe no publicado' ? 12 : 0)
        + (ages === null ? 0 : ages <= 1 ? 20 : ages <= 3 ? 12 : ages <= 7 ? 6 : 0)
        + (descChars >= 800 ? 8 : descChars >= 250 ? 4 : 0)
        + (companyNamed ? 2 : 0),
      published_ts: Number.isFinite(postedTs) ? postedTs : 0,
      role: derivedRole,
    };
  }

  // Ranking España-primero (sin interpretar remoto como worldwide) y selección top-20:
  // el mismo comportamiento que la vista local, para que el dominio no Romance estilos distintos.
  const ranked = [...items].sort((a, b) => compareStudentRank(a, b, quality));
  const selected = [];
  const counts = {};
  for (const offer of ranked) {
    if (selected.length >= TOP_TARGET) break;
    if (EXTRA_ROLES.has(offer.role)) continue;
    const company = offer.company.trim().toLowerCase();
    if ((counts[company] ?? 0) >= 2) continue;
    counts[company] = (counts[company] ?? 0) + 1;
    selected.push(offer);
  }
  const selectedIds = new Set(selected.map(o => o.id));
  ranked.forEach((offer, index) => {
    offer.excellence_rank = selectedIds.has(offer.id) ? index + 1 : null;
    offer.is_selected = selectedIds.has(offer.id);
  });
  return { ranked, total: ranked.length, selectionTotal: selected.length };
}

async function handleStudentSearch(request, env) {
  let body;
  try { body = await request.json(); } catch { return Response.json({ detail: 'Cuerpo no válido' }, { status: 422 }); }
  const role = body?.role ?? null;
  if (role && !ROLE_KEYWORDS[role]) return Response.json({ detail: 'Perfil no válido' }, { status: 422 });
  const market = ['any', 'ES', 'EU', 'LATAM', 'US'].includes(body?.market) ? body.market : 'any';
  const days = Number.isInteger(body?.days) && body.days >= 1 && body.days <= 10 ? body.days : 10;
  const includeBilingual = body?.include_bilingual === true;
  const starredOnly = body?.starred_only === true;
  // El default del contrato es false (OpportunityQuery.include_extra_roles): sin la
  // clave, el comportamiento es el de la alumna, no el del operador.
  const includeExtraRoles = body?.include_extra_roles === true;
  // Un valor fuera de la lista cae al defecto (regla de presupuesto del motor): no se convierte
  // en «sin resultados» ni en un filtro inventado.
  const modalityFilter = ['remote', 'hybrid', 'onsite'].includes(body?.modality) ? body.modality : 'any';
  const motionFilter = ['outbound', 'inbound'].includes(body?.sales_motion) ? body.sales_motion : 'any';
  // La lectura de la alumna comparte la ventana de recursos de D1 con la recogida que ella misma
  // dispara: si su consulta llega en el pico de escrituras, se reintenta antes de rendirse.
  const { ranked, total, selectionTotal } = await d1Read(async () => {
    await ensureSchema(env.DB);
    return studentSurface(env, { role, market, days, includeBilingual, starredOnly, includeExtraRoles, modalityFilter, motionFilter });
  });
  // Se sirve el mejor tramo con tope por fuente; `total` declara cuántas pasaron las puertas
  // (no cuántas se devuelven) y `truncated` que la lista va recortada.
  const { items, truncated } = serveSurfaceRanked(ranked, surfaceLimits(env));
  return Response.json({ items, total, selection_total: selectionTotal, truncated }, { headers: corsHeaders(request) });
}

async function handleStar(request, env, jobId) {
  // Audit run-1 finding 2: PATCH star es MUTACIÓN de estado compartido (el marcador
  // usa starred_only de la superficie); exige credencial admin como el resto de
  // escrituras. Local no cambia (backend FastAPI propio); en modo hospedado la
  // vista alumna guarda en su navegador (localStorage) sin tocar este endpoint.
  const adminCheck = requireAdmin(request, env);
  if (adminCheck) return adminCheck;
  if (!/^[A-Za-z0-9-]+$/.test(jobId)) return Response.json({ detail: 'Id no válido' }, { status: 400 });
  let body;
  try { body = await request.json(); } catch { return Response.json({ detail: 'Cuerpo no válido' }, { status: 422 }); }
  if (typeof body?.starred !== 'boolean') return Response.json({ detail: 'Cuerpo no válido' }, { status: 422 });
  await ensureSchema(env.DB);
  const result = await env.DB.prepare('UPDATE jobs SET starred=? WHERE id=? AND org_id=?')
    .bind(body.starred ? 1 : 0, jobId, ORG).run();
  if (!result.meta.changes) return Response.json({ detail: 'Oferta no encontrada' }, { status: 404 });
  return Response.json({ ok: true }, { headers: corsHeaders(request) });
}

// Embudo por fuente (solo lectura): revisadas del último run (estado por fuente,
// la misma contabilidad honesta de aceptadas que deja el run), catálogo vivo por
// fuente y elegibles/seleccionadas del catálogo con la vista alumna por defecto
// (ES por gate, bilingüe opt-in off, frescura 10 días). Los elegibles son del
// catálogo actual, no delta del run: el mismo cuerpo alimenta varias recogidas.
// `/api/funnel` toca D1 con dos consultas caras (el pool de 800 y el catálogo agrupado por fuente).
// Con dos peticiones seguidas D1 contestaba `D1_ERROR: D1 DB is overloaded` y esa excepción salía
// sin capturar: el Worker devolvía **1101** (error 1101 en producción, 2026-12-06) en vez de una
// respuesta. Un diagnóstico de una ventana de 10 días no cambia de un segundo a otro, así que la
// respuesta se guarda 60 s en el borde.
// POR QUÉ VUELVE A APARECER (medido 2026-12-07 sobre la base real): `D1 DB is overloaded. Too many
// resources consumed within a 10 second window` no es «la recogida rompe el embudo», es la ventana
// de recursos de D1 (su doc: CPU y memoria excesivas en 10 s, con «table scans» y «respuestas muy
// grandes» como causas) agotada entre los dos: el pool devuelve 800 `payload` completos y eso cuesta
// **2.949 ms de SQL y 61.109 filas leídas** por medición (los mismos 61.109 sin `payload`, solo 204 ms:
// el coste es la serialización de los 800 cuerpos), y el `GROUP BY` por fuente otros **35.367 filas /
// 1.333 ms**. La recogida que arranca al leer solo aporta la escritura que remata una ventana que la
// consulta ya casi llenaba. Por eso el arreglo es de la LECTURA: reintento acotado de esa firma, una
// sola medición por pico de peticiones y la última medición buena cuando D1 sigue sin dejar medir.
const FUNNEL_CACHE_SECONDS = 120;
// Última medición BUENA, para servirla cuando D1 no deja ni empezar: es lo que impide que un pico de
// la recogida deje el panel sin cifra. Se etiqueta (`stale`) y se sirve sin caché: nunca se disfraza
// de medición de ahora.
const FUNNEL_LAST_GOOD_SECONDS = 6 * 60 * 60;
const FUNNEL_KEY_URL = 'https://closer-engine.internal/api/funnel';
const FUNNEL_LAST_GOOD_KEY_URL = 'https://closer-engine.internal/api/funnel/last-good';

// D1 ejecuta todos los caminos del motor sobre UNA ventana de recursos de 10 s: la recogida escribe
// mientras la lectura mide, y la consulta que llega en el pico recibe `overloaded` aunque no sea la
// que la llenó. Reintentar SOLO esa firma, con una espera corta y creciente, separa «la base está
// ocupada un instante» de «la lectura se cayó». Un error de SQL no se reintenta: no mejora esperando
// y tiene que llegar con su causa a la primera.
const D1_BUSY = /overloaded|too many resources consumed|too many requests queued|requests queued for too long|database is locked|SQLITE_BUSY/i;
// Reintento de las operaciones D1 de la RECOGIDA (2026-12-17: 6 fuentes sin medir por «D1 DB is
// overloaded»). La ventana de recursos de D1 es de 10 s: esperar 3, 6 y 9 s deja caer el reintento en la
// ventana siguiente, cosa que los reintentos de 200–800 ms no hacían. El lote de ingesta es idempotente
// (ids deterministas + INSERT OR IGNORE), así que repetirlo no duplica; una lectura se repite igual.
const d1SourceRetry = read => d1BusyRetry(read, { attempts: 4, waitMs: 3000 });
// Operaciones del ciclo de vida del run (abrir, cerrar, leer el último o el que está en curso):
// si D1 está sobrecargada al arrancar o al cerrar, la pasada no se pierde; tres intentos con espera
// creciente cruzan la ventana de 10 s de D1 igual que en las fuentes.
const d1RunRetry = read => d1BusyRetry(read, { attempts: 3, waitMs: 3000 });
async function d1BusyRetry(read, { attempts = 3, waitMs = 200 } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await read();
    } catch (error) {
      const message = String(error?.message ?? error);
      if (attempt >= attempts || !D1_BUSY.test(message)) throw error;
      await new Promise(resolve => setTimeout(resolve, waitMs * attempt));
    }
  }
}

// Reintento de UNA lectura sobrecargada de D1 (2026-12-10, a pedido del propietario tras un 503 real en el
// check en vivo de `verify`; extendido el 2026-12-17 a `/api/status`, `/api/audit`, listado admin y
// búsqueda de alumna tras otro 503 que el panel leyó como «El motor no responde»): se repite solo la
// consulta que recibió `overloaded`, una vez, y con una espera de 1,2 s para caer en la SIGUIENTE
// ventana de 10 s de D1. Antes el reintento era de la medición entera cada 200–800 ms: las tres caían
// en la misma ventana y el embudo salía 503 igual. Cada reintento cuenta en `d1_reintentos` (la
// respuesta lo declara); si insiste, el error dice cuántos intentos hubo y la causa del proveedor viaja
// en el 503 o en `stale_cause`.
const FUNNEL_READ_WAIT_MS = 1200;
async function d1Read(run, stats = null, { attempts = 2, waitMs = FUNNEL_READ_WAIT_MS } = {}) {
  for (let attempt = 1; ; attempt += 1) {
    try {
      return await run();
    } catch (error) {
      const message = String(error?.message ?? error);
      if (!D1_BUSY.test(message)) throw error;
      if (attempt >= attempts) throw new Error(`lectura de D1 sobrecargada tras ${attempt} intentos: ${message.slice(0, 160)}`);
      if (stats) stats.reintentos += 1;
      await new Promise(resolve => setTimeout(resolve, waitMs));
    }
  }
}
// El embudo mide dos consultas caras (pool de 800 payloads y catálogo agrupado). Repetir la medición
// entera ante un `overloaded` volvía a pagar ambas consultas dentro de la misma ventana de 10 s y
// agravaba la sobrecarga. Ahora cada lectura reintenta por separado (3 intentos) con una espera de
// 5 s (dos esperas = 10 s, la ventana siguiente de D1). `FUNNEL_RETRY_WAIT_MS` solo existe para que las
// pruebas no esperen de verdad. Un error que no es de D1 no se reintenta.
const FUNNEL_MEASURE_WAIT_MS = 5000;
function funnelRetryWaitMs(env) {
  const override = Number(env?.FUNNEL_RETRY_WAIT_MS);
  return Number.isFinite(override) && override >= 0 ? override : FUNNEL_MEASURE_WAIT_MS;
}
const funnelReadOpts = env => ({ attempts: 3, waitMs: funnelRetryWaitMs(env) });

// Una medición en vuelo por aislado: seis peticiones simultáneas comparten la misma consulta en vez
// de multiplicarla (medido el 2026-12-06: una ráfaga de 6 dio 1 x 200 y 5 x `overloaded`).
let funnelInFlight = null;
// La última medición BUENA vive también en la memoria del aislado (6 h, como la del borde). La caché
// de Workers es por colo y puede desalojarse o no existir tras un despliegue: si el pico de D1 cae en
// un colo sin esa copia, el embudo daba 503 aunque el motor hubiera medido bien minutos antes. La
// respuesta desde memoria se etiqueta `stale` exactamente igual que la del borde.
let funnelLastGood = null;

// Bypass deliberado de la caché de borde: `?cb=` (lo que usa el chequeo de CI justo después de un
// deploy), `?fresh` o `Cache-Control: no-cache`. Sin esto, el chequeo podía leer la medición de hace un
// minuto —la de antes del deploy— y el `cb` no servía de nada porque la clave de caché no lleva query.
function wantsFreshFunnel(request) {
  if (!request) return false;
  try {
    const url = new URL(request.url);
    return url.searchParams.has('cb') || url.searchParams.has('fresh')
      || /no-cache|no-store/i.test(request.headers.get('cache-control') ?? '');
  } catch { return false; }
}

async function handleFunnel(env, request) {
  // Caché de borde de 2 min: sin ella, tres peticiones seguidas agotaban el presupuesto de D1 de la
  // ventana de 10 s (medido el 2026-12-06: 3 x 200 y 5 x `D1 DB is overloaded`). Se guarda la
  // medición y **no** el fallo, para que el reintento pueda medir. Las revisiones y el umbral usan
  // `?cb=` y miden siempre de nuevo.
  const fresh = wantsFreshFunnel(request);
  const cache = typeof caches !== 'undefined' ? (caches.default ?? null) : null;
  if (!fresh && cache) {
    const hit = await cache.match(new Request(FUNNEL_KEY_URL));
    if (hit) return hit;
  }
  if (!funnelInFlight) funnelInFlight = measureFunnel(env, cache).finally(() => { funnelInFlight = null; });
  const response = (await funnelInFlight).clone();
  if (!fresh) return response;
  // La medición nueva SÍ se guarda (arriba, `measureFunnel`), para que los demás no se queden con la vieja;
  // lo que no se hace es servirla a quien pidió `cb`. Sale `no-store` también para el borde.
  return new Response(response.body, { status: response.status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

// ¿La copia de la última medición buena sigue dentro de su ventana (6 h)? Se aplica igual a la del
// borde y a la de memoria: una cifra de ayer no puede pasar por «última buena» tras horas sin medir.
function funnelLastGoodFresh(body) {
  const measuredAt = Date.parse(body?.generated_at ?? '');
  return Number.isFinite(measuredAt) && Date.now() - measuredAt <= FUNNEL_LAST_GOOD_SECONDS * 1000;
}

async function measureFunnel(env, cache) {
  try {
    // El reintento vive en cada lectura de `funnelPayload` (ver `funnelReadOpts`): así una lectura
    // sobrecargada no repite las dos consultas caras ya resueltas. O hay medida nueva o se sirve la
    // última buena etiquetada (`stale`); nunca se disfraza de medición de ahora.
    const body = await funnelPayload(env);
    funnelLastGood = body;
    const response = Response.json(body, { headers: { 'Cache-Control': `public, max-age=${FUNNEL_CACHE_SECONDS}` } });
    if (cache) {
      try {
        await cache.put(new Request(FUNNEL_KEY_URL), response.clone());
        // La última buena vive aparte y 6 h, para poder servirla cuando D1 no deje medir.
        await cache.put(new Request(FUNNEL_LAST_GOOD_KEY_URL), new Response(JSON.stringify(body), {
          headers: { 'Content-Type': 'application/json', 'Cache-Control': `public, max-age=${FUNNEL_LAST_GOOD_SECONDS}` },
        }));
      } catch (cacheError) {
        // Un fallo del borde al guardar no tira una medición buena: se declara y la medición sale
        // igual (y queda en memoria). Antes, un `put` que lanzaba caía en el `catch` de abajo.
        console.error(JSON.stringify({ event: 'funnel_cache_put_failed', error: String(cacheError?.message || cacheError) }));
      }
    }
    return response;
  } catch (err) {
    const cause = `motor sin medir ahora: ${String(err?.message ?? err).slice(0, 200)}`;
    const last = cache ? await cache.match(new Request(FUNNEL_LAST_GOOD_KEY_URL)).catch(() => null) : null;
    let body = last ? await last.json().catch(() => null) : null;
    // Sin copia en el borde (otro colo, caché desalojada o vacía tras un despliegue) se usa la que
    // guarda el propio aislado; si tampoco está (o caducó), la causa viaja en el 503.
    if (!body && funnelLastGood) body = funnelLastGood;
    if (!body || !funnelLastGoodFresh(body)) return failureResponse(err);
    const measuredAt = Date.parse(body.generated_at);
    const age = Math.max(0, Math.round((Date.now() - measuredAt) / 1000));
    return Response.json({ ...body, stale: true, stale_age_seconds: age, stale_cause: cause },
      { headers: { 'Cache-Control': 'no-store' } });
  }
}

// Superficie de prueba: las pruebas del embudo comparten el módulo y tienen que poder olvidar la
// copia en memoria entre bloques para simular un aislado nuevo.
export const __testFunnel = { forgetLastGood: () => { funnelLastGood = null; }, FUNNEL_LAST_GOOD_SECONDS };

async function funnelPayload(env) {
  const db = env.DB;
  // Contador de reintentos de ESTA medición: viaja en la respuesta (`d1_reintentos`), para que el panel
  // y el check en vivo sepan que la cifra salió al segundo intento y no de una base sana.
  const stats = { reintentos: 0 };
  const funnelRead = run => d1Read(run, stats, funnelReadOpts(env));
  await funnelRead(() => ensureSchema(db));
  const { ranked, selectionTotal } = await funnelRead(() => studentSurface(env, {
    role: null, market: 'any', days: 10, includeBilingual: false,
    starredOnly: false, includeExtraRoles: true, editorialOnly: false,
  }), stats);
  const bySource = new Map(SOURCES.map(s => [s.code, {
    code: s.code, name: s.name, elegible: 0, seleccionada: 0, roles: {},
  }]));
  for (const offer of ranked) {
    const row = bySource.get(offer.source_code);
    if (!row) continue;
    row.elegible += 1;
    if (offer.is_selected) row.seleccionada += 1;
    row.roles[offer.role] = (row.roles[offer.role] ?? 0) + 1;
  }
  // Recuento por fuente del catálogo vivo: `catalog_entries.source` (desnormalizada al ingerir) lo
  // convierte en una lectura de índice cubriente (11,7k filas) en vez de dos joins por fila (35,4k).
  // Las filas que aún no tienen fuente (ingesta de un build viejo durante el despliegue) van por la
  // rama de rescate: el índice cubriente de `source` las filtra antes de unir jobs y job_postings.
  const cat = await funnelRead(() => db.prepare(`
    SELECT code, count(*) AS n FROM (
      SELECT source AS code FROM catalog_entries
       WHERE org_id=? AND expires_at > ? AND source IS NOT NULL
      UNION ALL
      SELECT p.source AS code FROM catalog_entries c
       JOIN jobs j ON j.org_id=c.org_id AND j.id=c.job_id
       JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
       WHERE c.org_id=? AND c.expires_at > ? AND c.source IS NULL
    ) GROUP BY code`).bind(ORG, now(), ORG, now()).all(), stats);
  for (const row of cat.results) {
    const entry = bySource.get(row.code);
    if (entry) entry.catalogo = row.n;
  }
  const run = await funnelRead(() => db.prepare('SELECT id,day,status,sources,created_at,heartbeat_at,phase FROM collection_runs WHERE org_id=? ORDER BY created_at DESC LIMIT 1').bind(ORG).first());
  // El run se presenta según su lease: uno colgado es `truncated` aunque la fila diga `running`.
  const lease = runLeaseState(run, Date.now(), runLeaseMs(env));
  // La medición vigente no es siempre la última pasada: las de fondo miden 2 fuentes y aplazan el
  // resto. Se toma la última que cubrió el mínimo y se publica cuál es en `medicion`.
  // `phase` viaja en la consulta porque es lo que distingue una pasada completa de una de fondo.
  const measureRows = await funnelRead(() => db.prepare('SELECT id,day,status,created_at,heartbeat_at,phase,sources FROM collection_runs WHERE org_id=? ORDER BY created_at DESC LIMIT 12').bind(ORG).all());
  // Se publica la ÚLTIMA pasada completa, termine como termine. Antes se elegía la última que hubiera
  // cubierto el mínimo y el 2026-12-08 eso escondió una pasada real de 27/30 detrás de una de 30/30 de
  // 20 minutos antes: el embudo daba verde y el guardián también. Una pasada corta no puede quedar
  // tapada por la anterior; lo que no hay es TASA hasta que vuelva a medirse el catálogo entero.
  const postRun = pickFullPass(measureRows?.results ?? [], { nowMs: Date.now(), leaseMs: runLeaseMs(env) }) ?? run;
  const postFor = new Map(((postRun && JSON.parse(postRun.sources)) || []).map(s => [s.code, s]));
  // Cobertura de la pasada que se publica, contada en sus PROPIOS estados (no en las filas que el panel
  // filtra): es la cifra que decide si hay tasa o declaración de incompleta.
  const postStates = [...postFor.values()];
  const postCov = runCoverage(postStates);
  const sinMedirPost = postStates.filter(s => s?.code && s.status !== 'completed')
    .map(s => ({ code: s.code, causa: s.warning ?? s.status }));
  // Ninguna fuente de un run en curso pinta su 0 inicial como `revisadas`: va «—» con la causa.
  // El contador del rescate de idioma (`idioma.titulo_es_cuerpo_en`), por fuente y por RUN: la última
  // pasada y la serie de las cinco últimas, para ver si la regla rescata algo en cuanto se despliegue.
  // Un run que no lo midió (build anterior) publica `null`, no 0: el panel pinta «—» con su causa.
  const recent = await funnelRead(() => db.prepare('SELECT id,day,status,created_at,sources FROM collection_runs WHERE org_id=? ORDER BY created_at DESC LIMIT 5').bind(ORG).all());
  const idiomaByCode = new Map();
  for (const row of recent?.results ?? []) {
    let parsed = [];
    try { parsed = JSON.parse(row.sources) || []; } catch { parsed = []; }
    for (const item of parsed) {
      if (!item?.code) continue;
      // Solo el número de cada pasada, de la más reciente a la más vieja: la identidad de cada run
      // (id, día, estado) ya la publica `/api/status`, y el panel solo dibuja la serie de conteos.
      const list = idiomaByCode.get(item.code) ?? [];
      list.push(counterOf(item.idioma?.titulo_es_cuerpo_en));
      idiomaByCode.set(item.code, list);
    }
  }
  const sources = [...bySource.values()].filter(r => r.catalogo || postFor.has(r.code)).map(r => {
    const post = postFor.get(r.code);
    return { ...funnelSourceRow(r, post, lease),
      // Cuántas de las filas de esta fuente en la pasada pasan los gates: `null` si el run no lo midió
      // (build anterior) o si la fuente no terminó — «—», nunca 0.
      cualificadas: counterOf(post?.cualificadas),
      idioma: counterOf(post?.idioma?.titulo_es_cuerpo_en),
      idioma_runs: idiomaByCode.get(r.code) ?? [] };
  });
  // El objetivo del propietario (2026-12-07): más del 80 % de las fuentes dando ofertas, siempre.
  // Se mide sobre las fuentes que TERMINARON en la última pasada: una caída no es un cero.
  const umbral = sourcesThreshold(sources.map(s => ({ code: s.code, status: s.run_status, cualificadas: s.cualificadas, causa: s.fuente ?? null })));
  // Y el mismo cálculo sobre las GRATUITAS, con el catálogo declarado como denominador: es la cifra del
  // objetivo («más de un 80 % de las gratuitas dando»). `ceros` son las que terminaron sin una sola ficha
  // cualificada: esas se diagnostican una a una, y una caída no aparece aquí.
  const gratis = freeSourcesTally(sources.map(s => ({ code: s.code, status: s.run_status, cualificadas: s.cualificadas, causa: s.fuente ?? null })));
  // La cifra del «siempre»: ventana de 7 días sobre el catálogo declarado. Se lee de `collection_runs`
  // (una consulta barata, con el corte por fecha en SQL) y se calcula con la misma regla que el test.
  const windowRows = await funnelRead(() => db.prepare('SELECT id, created_at, sources FROM collection_runs WHERE org_id=? AND created_at >= ? ORDER BY created_at DESC LIMIT 150')
    .bind(ORG, new Date(Date.now() - FREE_WINDOW_DAYS * 86400000).toISOString()).all());
  const ventana = freeWindowTally(windowRows?.results ?? []);
  return {
    engine: 'closer-ia-ops-engine', org: ORG,
    generated_at: now(),
    // Reintentos de lectura D1 de ESTA medición (0 = la base respondió a la primera).
    d1_reintentos: stats.reintentos,
    last_run: run ? { id: run.id, day: run.day, status: lease?.status ?? run.status, phase: lease?.phase ?? null, heartbeat_at: lease?.heartbeat_at ?? null, lease_expired: Boolean(lease?.expired) } : null,
    totales: {
      revisadas: sources.reduce((n, s) => n + (s.revisadas ?? 0), 0),
      catalogo: sources.reduce((n, s) => n + (s.catalogo ?? 0), 0),
      elegible: ranked.length,
      seleccionada: selectionTotal,
      // Fuentes que dan al menos una oferta cualificada, sobre las que terminaron la pasada.
      fuentes_dando: umbral.dando,
      fuentes_medidas: umbral.medidas,
      fuentes_pct: umbral.pct,
      objetivo_pct: umbral.objetivo,
      cumple_80: umbral.cumple,
      fuentes_alerta: umbral.warning,
      // Objetivo medido SOLO sobre las gratuitas (las que no declaran `paid: true`) y sobre el catálogo
      // gratuito declarado: así una pasada de fondo o la entrada de una fuente de pago no lo maquillan.
      fuentes_gratis: {
        total: gratis.total, medidas: gratis.medidas, dando: gratis.dando, ceros: gratis.ceros,
        pct: gratis.pct, cumple_80: gratis.cumple, cobertura_pct: gratis.cobertura, alerta: gratis.warning,
        // Con cobertura corta, `pct` y `cumple_80` van en `null` y esto dice QUÉ faltó y POR QUÉ: la
        // pasada no puede publicar una tasa sobre menos del catálogo entero.
        completa: gratis.completa, sin_medir: gratis.sin_medir,
        // El «siempre» del propietario: mismas declaradas como denominador, pero sobre 7 días.
        ventana_7d: ventana,
      },
      // Qué pasada sostiene la cifra: sin esto, «96,8 %» no dice de cuándo es ni sobre cuántas. Si la
      // última pasada completa no llegó a las 30, `completa: false` y `sin_medir` con la causa de cada
      // una: el embudo no publica tasa y el guardián de CI lo señala.
      medicion: postRun ? {
        run_id: postRun.id, created_at: postRun.created_at ?? null, fase: postRun.phase ?? null,
        medidas: postCov.medidas, total: postCov.total, cobertura_pct: postCov.cobertura,
        completa: postCov.total > 0 && postCov.medidas === postCov.total,
        sin_medir: sinMedirPost,
      } : null,
    },
    sources,
  };
}

async function handleStatus(env) {
  const db = env.DB;
  const stats = { reintentos: 0 };
  await d1Read(() => ensureSchema(db), stats);
  const limits = writeLimits(env);
  const subLimits = subrequestLimits(env);
  const run = await d1Read(() => db.prepare('SELECT * FROM collection_runs WHERE org_id=? ORDER BY created_at DESC LIMIT 1').bind(ORG).first(), stats);
  // Estado del último run: si su JSON no se puede leer, se declara vacío en vez de tumbar el estado.
  const runSources = (() => { try { return JSON.parse(run?.sources) || []; } catch { return []; } })();
  // Un run colgado no se sirve como `running` para siempre: pasado el lease es `truncated`, con su fase.
  const lease = runLeaseState(run, Date.now(), runLeaseMs(env));
  const counts = await d1Read(() => db.batch([
    db.prepare('SELECT count(*) AS n FROM raw_items WHERE org_id=?').bind(ORG),
    db.prepare('SELECT count(*) AS n FROM catalog_entries WHERE org_id=? AND expires_at > ?').bind(ORG, now()),
    // La evidencia de vigencia se guarda en la MISMA tabla que los anuncios (`source='verification'`),
    // así que el total las sumaba y el panel las presentaba como «registros recogidos». Se cuentan por
    // RUTA DE ESCRITURA para no confundir una comprobación de enlace con una oferta encontrada.
    db.prepare(`SELECT CASE WHEN source='verification' THEN 'verification' ELSE 'collection' END AS route,
      count(*) AS n FROM raw_items WHERE org_id=? GROUP BY route`).bind(ORG),
  ]), stats);
  const routes = {};
  for (const row of counts[2].results ?? []) if (row?.route) routes[row.route] = row.n;
  // El desglose por RUN: vive en `collection_runs.sources`, así que se publican las últimas cinco
  // pasadas para comparar una contra otra (una mejora o una regresión se ve sin abrir la base). Solo
  // lo MEDIDO: un run anterior a esta medida devuelve `sources: {}` y `measured: 0`, no ceros.
  const recent = await d1Read(() => db.prepare('SELECT id,day,status,completed_at,sources,created_at,heartbeat_at,phase FROM collection_runs WHERE org_id=? ORDER BY created_at DESC LIMIT 5').bind(ORG).all(), stats);
  const runs = (recent?.results ?? []).map(row => {
    let parsed = [];
    try { parsed = JSON.parse(row.sources) || []; } catch { parsed = []; }
    const measured = {};
    for (const s of parsed) if (s?.ingest) measured[s.code] = s.ingest;
    // Contador del rescate de idioma de ESTA pasada, por fuente (sin 0 inventado para quien no midió).
    const idioma = {};
    for (const s of parsed) {
      const n = counterOf(s?.idioma?.titulo_es_cuerpo_en);
      if (n !== null && s?.code) idioma[s.code] = n;
    }
    // Mismo criterio que `latest_run`: la lista tampoco repite `running` de un run que dejó de latir.
    const rowLease = runLeaseState(row, Date.now(), runLeaseMs(env));
    return { id: row.id, day: row.day, status: rowLease?.status ?? row.status, phase: rowLease?.phase ?? null,
      completed_at: row.completed_at, measured: Object.keys(measured).length, sources: measured, idioma };
  });
  return Response.json({
    engine: 'closer-ia-ops-engine', org: ORG,
    // Reintentos de lectura D1 de ESTA respuesta (0 = la base respondió a la primera).
    d1_reintentos: stats.reintentos,
    // Qué código corre de verdad en el despliegue: los valores salen de constantes del MISMO fichero
    // que las usa, así que verlos aquí prueba que la segunda vuelta y el mínimo de cobertura del 100 %
    // están en la versión que atiende el cron (2026-12-08). No es una promesa de release: es el valor
    // compilado que responde.
    features: {
      segunda_vuelta: true,
      segunda_vuelta_pausa_ms: RETRY_PASS_PAUSE_MS,
      segunda_vuelta_presupuesto_ms: RETRY_PASS_BUDGET_MS,
      cobertura_min_pct: FUENTES_COBERTURA_MIN_PCT,
    },
    raw_items: counts[0].results[0].n, catalog_active: counts[1].results[0].n,
    // `collection` = anuncios traídos por una recogida; `verification` = evidencia de una comprobación
    // de vigencia. Los dos son conteos de la misma tabla, así que un 0 es un cero medido, no un hueco.
    raw_items_by_route: { collection: routes.collection ?? 0, verification: routes.verification ?? 0 },
    // Cuota de escritura del mes: es el techo que pausa el sitio, y el panel lo enseña para que se
    // vea venir en vez de descubrirlo cuando ya no se recoge nada.
    write_allowance: await readWriteAllowance(db, limits, stats),
    // Forma de escritura del catálogo: `pending: []` significa migrado; `legacy` son las tablas que
    // siguen con rowid y NO se reconstruyen en esta ventana; `null`, que no se pudo leer el esquema
    // (se declara en vez de fingir que está hecho).
    write_shape: await writeShapeState(db, stats),
    // Subrequests por pasada: techo del plan, presupuesto del motor, coste de las 16 fuentes y las
    // que quedaron fuera del último run. Es lo que permite comparar planes desde fuera, sin leer el
    // código: con el gratuito el coste (35) no cabe en el presupuesto (16) y unas se aplazan.
    subrequests: {
      ...subLimits,
      sources: SOURCES.length,
      // Lo gratuito, declarado: el 80 % del propietario se mide sobre `free` (ver `/api/funnel`).
      free_sources: FREE_SOURCES.length,
      paid_sources: PAID_SOURCES.length,
      fetch_cost: SOURCES.reduce((n, s) => n + fetchCost(s), 0),
      // Y por fuente, cuando la fuente declara capacidad: peticiones de la pasada ÷ huecos de oferta. Es
      // el «coste por resultado» con el que se comparan conectores sin contar ofertas cosechadas.
      coste_por_oferta: Object.fromEntries(SOURCES.filter(s => SOURCE_CAPACITY[s.kind]).map(s => [s.code, declaredCost(s)])),
      deferred: runSources.filter(s => s?.status === 'deferred').map(s => s.code),
    },
    // Cada fuente publica su paso crudo → catálogo. Una fuente que no corrió (aplazada, caída) o un
    // run anterior a esta medida no tienen desglose: `ingest: null` con su `warning` al lado — un «—»
    // con causa, nunca cinco ceros que parezcan medidos.
    latest_run: run ? { id: run.id, day: run.day, status: lease?.status ?? run.status, phase: lease?.phase ?? null, heartbeat_at: lease?.heartbeat_at ?? null, lease_expired: Boolean(lease?.expired), created_at: run.created_at, completed_at: run.completed_at, sources: runSources.map(s => ({ ...s, ingest: s?.ingest ?? null })) } : null,
    // Y el mismo desglose por RUN (últimas cinco pasadas), no solo el último: es lo que permite decir
    // «esta fuente pasó de X a Y» sin leer `collection_runs` a mano.
    runs,
  });
}

// ------ exportación de la base (mover el motor a otra cuenta) ------
// Mover el motor a una cuenta propia de Cloudflare exige sacar el catálogo de la base actual, y la
// cuenta donde vive hoy es gestionada: no hay `wrangler d1 export` que se pueda usar desde fuera.
// Esta ruta lee el PROPIO D1 y devuelve SQL listo para `wrangler d1 execute --file`, por páginas y
// con la clave como cursor, así que no hace falta cargar una tabla entera en memoria.
//   · Solo con `ADMIN_TOKEN`: devuelve los payloads de las ofertas, no es superficie pública.
//   · Lista blanca de tablas. `write_ledger` queda FUERA a propósito: mide la cuota de ESTA cuenta,
//     y heredarlo contaría como gastado lo que la cuenta nueva todavía no ha escrito.
//   · Solo SELECT y PRAGMA: exportar no gasta una sola fila escrita.
const EXPORT_TABLES = {
  raw_items: 'id', job_postings: 'id', jobs: 'id', catalog_entries: 'job_id',
  opportunities: 'id', opportunity_versions: 'id', collection_runs: 'id',
  verification_events: 'id', slug_audit: 'id',
};

// Literal SQL seguro: comillas dobladas y sin bytes nulos. Un título con comillas no puede romper el
// archivo de importación ni convertirse en una sentencia extra.
function sqlLiteral(value) {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : 'NULL';
  return `'${String(value).replace(/\u0000/g, '').replace(/'/g, "''")}'`;
}

async function handleExport(request, env) {
  const adminCheck = requireAdmin(request, env);
  if (adminCheck) return adminCheck;
  const db = env.DB;
  const url = new URL(request.url);
  const table = url.searchParams.get('table') || '';
  const key = EXPORT_TABLES[table];
  if (!key) return Response.json({ detail: 'Tabla no exportable', tables: Object.keys(EXPORT_TABLES) }, { status: 400 });
  const after = url.searchParams.get('after') || '';
  const limit = Math.min(Math.max(Number(url.searchParams.get('limit')) || 200, 1), 500);
  await ensureSchema(db);
  // Las columnas se leen del esquema real (no de una lista que se desincronice al añadir una columna).
  const info = await db.prepare(`PRAGMA table_info(${table})`).all();
  const columns = (info?.results ?? []).map(row => row.name).filter(name => /^[a-z_]+$/.test(name));
  if (!columns.length) return Response.json({ detail: `Tabla sin columnas legibles: ${table}` }, { status: 500 });
  const page = await db.prepare(`SELECT * FROM ${table} WHERE ${key} > ? ORDER BY ${key} LIMIT ?`).bind(after, limit).all();
  const rows = page?.results ?? [];
  const next = rows.length === limit ? String(rows[rows.length - 1][key]) : null;
  const sql = rows.map(row => `INSERT OR REPLACE INTO ${table} (${columns.join(', ')}) VALUES (${columns.map(column => sqlLiteral(row[column])).join(', ')});`).join('\n');
  // Sin cabeceras CORS: es una ruta de operador (token de administración) que solo se usa desde un script, nunca desde un navegador.
  return Response.json({ table, key, columns, rows: rows.length, next, sql });
}

// Superficie de prueba de la exportación (declarada aquí porque usa constantes de este bloque).
export const __testExport = { EXPORT_TABLES, sqlLiteral, handleExport };

const corsHeaders = request => ({
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type, X-Collect-Token',
  'Access-Control-Allow-Methods': 'GET, POST, OPTIONS, PATCH',
});

// Una excepción sin capturar no es una respuesta: la plataforma contesta «error code: 1101» con un
// cuerpo de 17 bytes y el panel se queda sin causa que enseñar. Este es el ÚNICO sitio que convierte
// un fallo en respuesta, y lo usan el embudo y la entrada del Worker: 503 si es transitorio (D1
// sobrecargada, red, tope de subrequests) con `Retry-After`, 500 si es un fallo del propio código.
// Nunca se cachea: un fallo no es una medición.
function failureResponse(err) {
  const cause = String(err?.message ?? err).slice(0, 300);
  const transient = /D1_ERROR|overloaded|too many subrequests|network|timed out|timeout|ECONN|fetch failed/i.test(cause);
  return Response.json({ detail: `motor sin medir: ${cause}` }, {
    status: transient ? 503 : 500,
    headers: { 'Cache-Control': 'no-store', ...(transient ? { 'Retry-After': '10' } : {}) },
  });
}

// ------ entrada ------
export default {
  async scheduled(controller, env, ctx) {
    // Cada tick deja su línea (`scheduled_tick`) y el resultado de la recogida (`scheduled_collection`,
    // con `skipped` si la última pasada tiene menos de 6 h). Sin esto, un tick que se salta por intervalo
    // es invisible y no se puede demostrar que el cron de Cloudflare dispara (2026-12-10).
    console.log(JSON.stringify({ event: 'scheduled_tick', cron: controller?.cron ?? null, at: now() }));
    ctx.waitUntil(runCollection(env)
      .then(result => console.log(JSON.stringify({ event: 'scheduled_collection', at: now(),
        ...(result?.skipped ? { skipped: true, reason: result.reason ?? 'ultima_pasada_reciente', last_run: result.last_run?.id ?? null } : { run_id: result?.run_id ?? null }) })))
      .catch(logFail('collection_failed')));
    // Audit de slugs en cada tick programado: cubre también días sin lecturas.
    ctx.waitUntil(runSlugAudit(env).catch(logFail('slug_audit_failed')));
  },
  // Ninguna ruta puede morir con un 1101: lo que lance cualquier manejador se responde con su causa.
  async fetch(request, env, ctx) {
    try { return await route(request, env, ctx); } catch (err) { return failureResponse(err); }
  },
};

async function route(request, env, ctx) {
    const url = new URL(request.url);
    if (request.method === 'OPTIONS') return new Response(null, { headers: corsHeaders(request) });
    // Siembra del guardián con el contador real de la plataforma (ver handleWriteLedgerSeed). Antes de
    // las rutas admin por id, porque «write-ledger» no es una oportunidad; mismo ADMIN_TOKEN.
    // Diagnóstico de red del PROPIO Worker (no de la máquina del operador): sirve para separar «el
    // proveedor nos bloquea a nosotros» de «la fuente está caída». Solo tres URLs fijas, lectura.
    if (url.pathname === '/v1/admin/net-probe') {
      const probeCheck = requireAdmin(request, env);
      if (probeCheck) return probeCheck;
      return handleNetProbe();
    }
    if (url.pathname === '/v1/admin/write-ledger/seed') {
      if (request.method !== 'POST') return Response.json({ detail: 'Solo POST' }, { status: 405 });
      const seedCheck = requireAdmin(request, env);
      if (seedCheck) return seedCheck;
      return handleWriteLedgerSeed(request, env);
    }
    const adminMatch = url.pathname.match(/^\/v1\/admin\/opportunities(?:\/([a-zA-Z0-9-]{1,64})(\/verify)?)?$/);
    if (adminMatch) {
      // Superficie admin del catálogo cloud (port del panel por fases): fase 1 =
      // LECTURA con filtros; fase 2 = PATCH de revisión editorial con versiones
      // inmutables. Ambas bajo ADMIN_TOKEN (secreto de producción); sin cabecera
      // válida 401. Los gastos (Apify/AI/SerpApi) NO viven aquí.
      const adminCheck = requireAdmin(request, env);
      if (adminCheck) return adminCheck;
      // Port fase 5 (sesión 38): POST /activate = activación en lote del pool elegible
      // (dry_run por defecto). Va ANTES de las rutas por id: 'activate' no es un id.
      if (request.method === 'POST' && adminMatch[1] === 'activate' && !adminMatch[2]) return handleAdminActivate(request, env);
      if (request.method === 'POST' && adminMatch[1] === 'reclassify' && !adminMatch[2]) return handleAdminReclassify(request, env);
      if (request.method === 'POST' && adminMatch[1] === 'close-expired' && !adminMatch[2]) return handleAdminCloseExpired(request, env);
      // Port fase 3 (sesión 32): POST {id}/verify = verificación de vigencia.
      if (request.method === 'POST' && adminMatch[1] && adminMatch[2] === '/verify') return handleAdminVerify(request, env, adminMatch[1]);
      if (request.method === 'PATCH' && adminMatch[1]) return handleAdminReview(request, env, adminMatch[1]);
      if (request.method === 'GET' && adminMatch[1]) return handleAdminDetail(request, env, adminMatch[1]);
      if (request.method === 'POST' && adminMatch[1]) return Response.json({ detail: 'POST solo con /verify: POST /v1/admin/opportunities/{id}/verify' }, { status: 405 });
      if (!adminMatch[1] && request.method === 'PATCH') return Response.json({ detail: 'PATCH requiere el id de la oportunidad: /v1/admin/opportunities/{id}' }, { status: 404 });
      const p = url.searchParams;
      const status = ['draft', 'needs_review', 'approved', 'published', 'withdrawn'].includes(p.get('status') || '') ? p.get('status') : null;
      const source = /^[a-z0-9-]{1,40}$/.test(p.get('source') || '') ? p.get('source') : null;
      const limit = Math.min(Math.max(Number(p.get('limit')) || 50, 1), 200);
      const rows = await d1Read(() => env.DB.prepare(`
        SELECT o.id AS opportunity_id, o.org_id, o.editorial_status, o.opportunity_status, o.connection_type, o.created_at, o.updated_at,
               j.id AS job_id, p.source, p.payload
          FROM opportunities o
          JOIN jobs j ON j.org_id=o.org_id AND j.id=o.job_id
          JOIN job_postings p ON p.org_id=j.org_id AND p.id=j.posting_id
         WHERE o.org_id=? ${status ? 'AND o.editorial_status=?' : ''} ${source ? 'AND p.source=?' : ''}
         ORDER BY o.created_at DESC LIMIT ?`).bind(ORG, ...(status ? [status] : []), ...(source ? [source] : []), limit).all());
      const counter = await d1Read(() => env.DB.prepare(`
        SELECT editorial_status, COUNT(*) AS n FROM opportunities WHERE org_id=? GROUP BY editorial_status`).bind(ORG).all());
      // El recuento por estado suma HISTÓRICO: no baja cuando un anuncio caduca y por eso no cuadra
      // con lo que ve la alumna. «Servible» se calcula con `studentSurface` —la MISMA función que
      // alimenta su vista, con los filtros por defecto— y no con una SQL parecida: contar
      // aprobadas/publicadas con anuncio vigente se saltaba las puertas de rol, idioma y mercado y
      // daba un número que no cuadraba con lo que ella recibe (el embudo, 27 elegibles).
      const surface = await d1Read(() => studentSurface(env, { role: null, market: 'any', days: 10,
        includeBilingual: false, starredOnly: false, includeExtraRoles: false }));
      const items = rows.results.map(r => {
        const payload = JSON.parse(r.payload);
        return { id: r.opportunity_id, job_id: r.job_id, original_title: payload.title ?? null, company: payload.company ?? null, source_url: payload.url ?? null,
          source: r.source, editorial_status: r.editorial_status, opportunity_status: r.opportunity_status,
          connection_type: r.connection_type, created_at: r.created_at, updated_at: r.updated_at };
      });
      return Response.json({
        items, total: rows.results.length,
        counts: Object.fromEntries(counter.results.map(c => [c.editorial_status, c.n])),
        servable: surface.ranked.length,
        // Marca de ORIGEN: el panel solo pinta la cifra si viene de la superficie de alumna. Un engine
        // anterior devuelve el COUNT(*) histórico sin esta marca y el panel muestra «—» con su causa,
        // en vez de un número con etiqueta nueva y significado viejo.
        servable_source: 'student-surface',
      }, { headers: corsHeaders(request) });
    }
    if (url.pathname === '/api/offers') {
      // Refresco perezoso: si la última recogida es vieja, lanza una en segundo plano sin bloquear la lectura.
      // Acotada por tiempo: `waitUntil` muere 30 s después de responder y una pasada completa no cabe.
      ctx.waitUntil(runCollection(env, false, { timeBudgetMs: WAIT_UNTIL_BUDGET_MS, maxSources: WAIT_UNTIL_MAX_SOURCES }).catch(logFail('collection_failed')));
      return handleOffers(request, env, url);
    }
    if (url.pathname === '/v1/opportunities/search') {
      // Refresco perezoso en la superficie de la alumna (elección del operador 2026-10-15,
      // mientras el schema de Sites deploy no acepte `crons`): una lectura con la última
      // recogida >6 h lanza la recogida en 2º plano. El umbral anti-duplicados interno de
      // runCollection (6 h) evita que dos lecturas juntas paguen dos veces, y el tope de tiempo
      // (`WAIT_UNTIL_BUDGET_MS`) impide que la plataforma la mate a los 30 s.
      ctx.waitUntil(runCollection(env, false, { timeBudgetMs: WAIT_UNTIL_BUDGET_MS, maxSources: WAIT_UNTIL_MAX_SOURCES }).catch(logFail('collection_failed')));
    }
    if (url.pathname === '/api/status') return handleStatus(env);
    // Exportación para mover la base a otra cuenta (solo ADMIN_TOKEN, solo lectura).
    if (url.pathname === '/api/export') return handleExport(request, env);
    if (url.pathname === '/api/funnel') return handleFunnel(env, request);
    // Sonda de ritmo desde la IP del Worker (mismo token que la recogida). Solo lectura.
    if (url.pathname === '/api/probe/himalayas') {
      if (!env.COLLECT_TOKEN || !tokenMatches(request.headers.get('X-Collect-Token'), env.COLLECT_TOKEN)) {
        return Response.json({ detail: 'No autorizado' }, { status: 401 });
      }
      return handleHimalayasProbe(url);
    }
    if (url.pathname === '/api/audit') return handleAudit(request, env);
    if (url.pathname === '/api/collect' && request.method === 'POST') {
      if (!env.COLLECT_TOKEN || !tokenMatches(request.headers.get('X-Collect-Token'), env.COLLECT_TOKEN)) {
        return Response.json({ detail: 'No autorizado' }, { status: 401 });
      }
      // `?scope=free` mide solo las gratuitas (el objetivo del 80 %). Sin scope, el barrido entero: así lo
      // sigue lanzando el cron y nada cambia para él.
      const scope = url.searchParams.get('scope') === 'free' ? 'free' : undefined;
      const result = await runCollection(env, true, { scope });
      return Response.json(scope ? { ...result, scope } : result);
    }
    // Superficie de la vista de alumna (consumida por el proxy /api/backend de Next en el dominio):
    const starMatch = url.pathname.match(/^\/v1\/jobs\/([^/]+)\/star$/);
    if (url.pathname === '/v1/opportunities/search' && request.method === 'POST') return handleStudentSearch(request, env);
    if (starMatch && request.method === 'PATCH') return handleStar(request, env, starMatch[1]);
    if (url.pathname.startsWith('/v1/')) {
      // El modo hospedado solo expone la vista de alumna; el admin con fichas de edición sigue
      // siendo el modo local del operador. Explícito para no servir HTML de assets por accidente.
      return Response.json({ detail: 'Ruta no disponible en modo hospedado' }, { status: 404 });
    }
    if (env.ASSETS) return env.ASSETS.fetch(request);
    return Response.json({ engine: 'closer-ia-ops-engine', hint: 'Lecturas: /api/offers · /api/status · /api/audit' });
}
