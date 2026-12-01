// Espejo del vocabulario del motor cloud (sites/engine/worker.js: ROLE_KEYWORDS, ES_HINTS, NON_ES_HINTS).
// Solo AYUDA al operador a priorizar borradores en la revisión rápida; la visibilidad para la alumna
// la decide siempre el motor con sus propias reglas. tests/admin-auth/parity.mjs comprueba que no se desvía.
export const ROLE_KEYWORDS: Record<string, string[]> = {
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
  // Mismo bloque que el motor (parity.mjs lo compara palabra por palabra): los puestos de mando
  // son un perfil propio, no «Ejecutivo comercial» con otro nombre.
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
    'sales account executive', 'senior sales executive',     'remote sales consultant', 'high-ticket sales consultant', 'high ticket sales consultant',
    // Paridad con el motor (parity.mjs): faltaban las variantes que el engine ya clasifica como
    // ejecutivo comercial (retail, seguros, desarrollo de negocio y el mercado portugués).
    'ejecutivo/a de ventas', 'dependiente', 'dependienta', 'dependiente/a',
    'agente de seguros', 'mediador de seguros', 'mediadora de seguros',
    'desarrollo de negocio', 'desarrollo de negocios', 'captacion de leads',
    'sales partner', 'field sales',
    'consultor de vendas', 'executivo de vendas', 'gerente de contas', 'kae',
  ],
  sdr: ['sdr', 'sales development', 'sales development representative'],
};
export const ES_HINTS = ['españa', 'spain', 'madrid', 'barcelona', 'valencia', 'sevilla', 'málaga', 'malaga', 'bilbao', 'zaragoza', 'remoto', 'europa'];
export const NON_ES_HINTS = ['florida', 'texas', 'california', 'new york', 'london', 'londres', 'oklahoma', 'mississippi', 'georgia', 'st. petersburg', 'atlanta', 'nashville', 'dallas', 'okc'];

export const ROLE_EVAL_ORDER = ['closer', 'setter', 'cold_caller', 'management', 'account_executive', 'sdr'] as const;
// Opciones de desplegable derivadas de las dos listas de arriba: una sola fuente para la alumna,
// el catálogo, la revisión y las clasificaciones, para que una etiqueta no se quede atrás en copias.
export type RoleFamily = (typeof ROLE_EVAL_ORDER)[number];
// ADR/BDR son setter desde 2026-11-13: la etiqueta lo dice y «SDR» deja de prometerlos.
export const ROLE_LABELS: Record<RoleFamily, string> = { closer: 'Closer', setter: 'Setter / ADR-BDR', cold_caller: 'Cold Caller', management: 'Mando comercial', account_executive: 'Ejecutivo comercial', sdr: 'SDR' };
export const ROLE_OPTIONS: ReadonlyArray<{ value: RoleFamily; label: string }> = ROLE_EVAL_ORDER.map(value => ({ value, label: ROLE_LABELS[value] }));

export const fold = (text: string | null | undefined) => (text ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

// Coincidencia por palabra completa, igual que `hasWord` del motor (sites/engine/worker.js):
// sin esto, «inventory closer to their customers» clasificaba una vacante de Java como closer.
// Admite el plural ('closers', 'setters', 'agendadores').
const isWordChar = (ch: string | undefined) => ch !== undefined && /[a-z0-9]/.test(ch);
export function hasWord(text: string, keyword: string): boolean {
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

// Misma prioridad que el motor para el título: closer primero («Setter y Closer» es closer).
// Solo el título: en el cuerpo, «closer» a secas suele ser el comparativo inglés (mismo criterio
// que BODY_AMBIGUOUS_KEYWORDS en sites/engine/worker.js).
export function roleFromTitle(title: string | null | undefined): RoleFamily | null {
  const t = fold(title);
  return ROLE_EVAL_ORDER.find(role => ROLE_KEYWORDS[role].some(k => hasWord(t, k))) ?? null;
}

// La señal de España vive en ./esPlaces: necesita el gazetteer de municipios y no
// debe viajar al bundle del navegador en cada importación de este módulo.
