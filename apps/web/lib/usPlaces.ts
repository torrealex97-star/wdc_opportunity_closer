import { fold } from './vocabulary';

// Estados y ciudades de EE. UU. (y alias de España en inglés / islas que el gazetteer no trae) para decidir el mercado por la ubicación.
// 04-dic (code review): las abreviaturas de estado mexicano («Mich.», «Col.») y los nombres «Sonora»/«Durango» se comían lugares de EE. UU.;
// la regla es que el ÚLTIMO tramo de la ubicación (estado o país) manda sobre los nombres de ciudad.

export const US_STATE_NAMES = [
  'alabama', 'alaska', 'arizona', 'arkansas', 'california', 'colorado', 'connecticut', 'delaware', 'florida', 'georgia', 'hawaii', 'idaho',
  'illinois', 'indiana', 'iowa', 'kansas', 'kentucky', 'louisiana', 'maine', 'maryland', 'massachusetts', 'michigan', 'minnesota',
  'mississippi', 'missouri', 'montana', 'nebraska', 'nevada', 'new hampshire', 'new jersey', 'new mexico', 'new york', 'north carolina',
  'north dakota', 'ohio', 'oklahoma', 'oregon', 'pennsylvania', 'rhode island', 'south carolina', 'south dakota', 'tennessee', 'texas',
  'utah', 'vermont', 'virginia', 'washington', 'west virginia', 'wisconsin', 'wyoming', 'district of columbia', 'washington dc', 'washington d c',
  // En español, como los publican Google Jobs y LinkedIn en español
  'nueva york', 'nueva jersey', 'nuevo mexico', 'carolina del norte', 'carolina del sur', 'dakota del norte', 'dakota del sur', 'virginia occidental',
  'florida eeuu', 'tejas', 'misuri', 'nueva hampshire',
  // Abreviaturas tradicionales con punto («Detroit, Mich.», «Tampa, Fla.»)
  'mich', 'calif', 'fla', 'tex', 'penn', 'mass', 'wash', 'ill', 'colo', 'conn', 'ariz', 'ore', 'wis', 'minn', 'tenn', 'okla', 'kan', 'neb', 'nev', 'ala', 'miss', 'wyo',
] as const;

// Abreviaturas postales (se leen con la mayúscula original: «OR» es Oregón, «or» es una conjunción).
const US_ABBR = new Set([
  'AL', 'AK', 'AZ', 'AR', 'CA', 'CO', 'CT', 'DE', 'FL', 'GA', 'HI', 'ID', 'IL', 'IN', 'IA', 'KS', 'KY', 'LA', 'ME', 'MD', 'MA', 'MI', 'MN', 'MS',
  'MO', 'MT', 'NE', 'NV', 'NH', 'NJ', 'NM', 'NY', 'NC', 'ND', 'OH', 'OK', 'OR', 'PA', 'RI', 'SC', 'SD', 'TN', 'TX', 'UT', 'VT', 'VA', 'WA', 'WV',
  'WI', 'WY', 'DC',
]);
// Códigos que también son el ISO de un país de LatAm (Argentina, Colombia, Panamá): «Bogotá, CO» no es Colorado. Solo cuentan como EE. UU. si el
// resto de la ubicación no nombra un lugar de LatAm. («CA» o «DE» no chocan: Canadá y Alemania no son LatAm.)
export const US_ABBR_ISO_CLASH = new Set(['AR', 'CO', 'PA']);

export const US_CITIES = [
  'miami', 'new york', 'nyc', 'brooklyn', 'manhattan', 'austin', 'los angeles', 'san francisco', 'chicago', 'boston', 'seattle', 'denver', 'atlanta',
  'dallas', 'houston', 'phoenix', 'las vegas', 'san diego', 'philadelphia', 'san antonio', 'san jose california', 'fort worth', 'columbus',
  'charlotte', 'indianapolis', 'detroit', 'el paso', 'memphis', 'nashville', 'baltimore', 'oklahoma city', 'louisville', 'portland', 'milwaukee',
  'albuquerque', 'tucson', 'fresno', 'sacramento', 'kansas city', 'omaha', 'colorado springs', 'raleigh', 'long beach', 'virginia beach',
  'oakland', 'minneapolis', 'tulsa', 'tampa', 'new orleans', 'wichita', 'cleveland', 'bakersfield', 'anaheim', 'honolulu',
  'santa ana', 'riverside', 'corpus christi', 'stockton', 'saint paul', 'st paul', 'cincinnati', 'pittsburgh', 'greensboro',
  'anchorage', 'orlando', 'irvine', 'newark', 'chula vista', 'toledo', 'fort wayne', 'st petersburg', 'laredo', 'jersey city',
  'lubbock', 'scottsdale', 'reno', 'buffalo', 'winston salem', 'chesapeake', 'norfolk',
  'hialeah', 'boise', 'spokane', 'baton rouge', 'tacoma', 'san bernardino', 'modesto', 'fontana', 'des moines',
  'moreno valley', 'santa clarita', 'oxnard', 'port st lucie', 'grand rapids', 'huntsville', 'salt lake city',
  'frisco', 'yonkers', 'amarillo', 'huntington beach', 'mckinney', 'akron', 'little rock', 'columbus ohio',
  'overland park', 'grand prairie', 'tallahassee', 'cape coral', 'knoxville', 'shreveport', 'worcester', 'vancouver washington',
  'sioux falls', 'chattanooga', 'brownsville', 'fort lauderdale', 'providence', 'newport news', 'rancho cucamonga', 'santa rosa', 'oceanside',
  'elk grove', 'pembroke pines', 'eugene', 'garden grove', 'fort collins', 'hayward',
  'clarksville', 'palmdale', 'sunnyvale', 'pomona', 'palo alto',
  'mountain view', 'menlo park', 'redwood city', 'san mateo', 'santa monica', 'silicon valley', 'bay area', 'research triangle', 'tri state', 'doral',
  'coral gables', 'boca raton', 'west palm beach', 'miami beach', 'kissimmee', 'sarasota', 'clearwater', 'brickell', 'wynwood',
] as const;

export const US_COUNTRY = ['united states', 'united states of america', 'estados unidos', 'eeuu', 'ee uu', 'ee. uu', 'usa', 'u.s.', 'u.s.a', 'us remote', 'remote us', 'remote usa', 'norteamerica', 'north america'] as const;

export const norm = (s: string) => fold(s).replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
export const STATE_SET = new Set<string>(US_STATE_NAMES.map(norm));

/** Tramos de la ubicación, en orden, conservando la mayúscula original (necesaria para las abreviaturas postales). */
export const rawSegments = (location: string) => location.split(/[,;|()[\]{}·\n]+|\s[-–—]\s|\s\/\s/).map(s => s.replace(/\s+/g, ' ').trim()).filter(Boolean);

/** ¿El tramo es un estado de EE. UU. por su nombre completo o por su abreviatura postal (en mayúsculas, con o sin puntos)? */
export function usStateSegment(seg: string): { kind: 'name' | 'abbr'; abbr?: string } | null {
  const s = seg.trim();
  const letters = s.replace(/[.\s]/g, '');
  if (/^[A-Z]{2}$/.test(letters) && US_ABBR.has(letters) && /^[A-Z](?:\.\s?[A-Z]\.?|[A-Z]\.?)$/.test(s.replace(/\s/g, ''))) return { kind: 'abbr', abbr: letters };
  const n = norm(s).replace(/^(?:estado de|state of)\s+/, '');
  return STATE_SET.has(n) ? { kind: 'name' } : null;
}

// Aliases de España en inglés y islas que el gazetteer de municipios no trae como están en las ofertas en inglés.
const ES_EXTRA = new Set([
  'spain', 'catalonia', 'andalusia', 'andalucia', 'basque country', 'balearic islands', 'canary islands', 'islas canarias', 'canarias', 'islas baleares',
  'illes balears', 'galicia', 'asturias', 'castile and leon', 'castile la mancha', 'valencian community', 'region of murcia', 'community of madrid',
  'seville', 'saragossa', 'majorca', 'mallorca', 'minorca', 'ibiza', 'tenerife', 'gran canaria', 'las palmas de gran canaria', 'las palmas', 'la coruna', 'a coruna',
  'corunna', 'san sebastian', 'donostia', 'pamplona', 'iruna', 'vitoria gasteiz', 'gasteiz', 'cordova spain', 'cadiz', 'malaga', 'marbella', 'costa del sol',
  'costa blanca', 'costa brava', 'sevilla', 'valencia spain', 'alicante', 'benidorm', 'torremolinos', 'fuengirola', 'barcelona', 'madrid', 'bilbao',
  // Andorra (orden del propietario, 2026-12-16): cuenta como España.
  'andorra', 'andorra la vella', 'encamp', 'canillo', 'ordino', 'la massana', 'escaldes-engordany', 'sant julia de loria',
].map(norm));
export const spainAlias = (location: string) => rawSegments(location).some(p => ES_EXTRA.has(norm(p)));
export const US_COUNTRY_SET = new Set<string>([...US_COUNTRY, 'us', 'u s', 'u s a'].map(norm));
// Países de LatAm como tramo completo de la ubicación: con ellos delante, un código de dos letras no es un estado de EE. UU.
export const LATAM_COUNTRY_SET = new Set<string>(['mexico', 'colombia', 'argentina', 'chile', 'peru', 'ecuador', 'uruguay', 'venezuela', 'guatemala', 'costa rica', 'panama',
  'bolivia', 'paraguay', 'republica dominicana', 'dominican republic', 'el salvador', 'honduras', 'nicaragua', 'puerto rico', 'cuba', 'brasil', 'brazil', 'belize', 'belice', 'belize city', 'jamaica', 'latam',
  'latinoamerica', 'latin america', 'america latina', 'centroamerica', 'sudamerica', 'suramerica', 'cdmx', 'ciudad de mexico', 'mexico city'].map(norm));

// Normaliza sin perder la tilde de la ñ: «Cañada» (Alicante) no es «Canada», pero «Canadá» sí.
const foldForeign = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, ch => (ch === '\u0303' ? ch : '')).normalize('NFC').toLowerCase();
const normForeign = (s: string) => foldForeign(s).replace(/[.]/g, ' ').replace(/\s+/g, ' ').trim();
// Canadá es mercado en dólares (orden del propietario, 2026-12-16), no país extranjero descartado. Se compara con `normForeign` para que
// «Cañada, Alicante» siga siendo España. Las provincias y ciudades se incluyen porque su abreviatura (`CA`, `ON`) o nombre choca con EE. UU.
const CANADA_PLACES = [
  'canada', 'canadá', 'ontario', 'quebec', 'british columbia', 'alberta', 'manitoba', 'saskatchewan', 'nova scotia', 'new brunswick', 'newfoundland',
  'newfoundland and labrador', 'prince edward island', 'northwest territories', 'yukon', 'nunavut', 'toronto', 'montreal', 'ottawa', 'calgary', 'edmonton', 'winnipeg', 'quebec city',
] as const;
const CANADA_PLACE_SET = new Set<string>(CANADA_PLACES.map(normForeign));
const CANADA_ABBR = new Set(['ON', 'QC', 'BC', 'AB', 'MB', 'SK', 'NS', 'NB', 'NL', 'YT', 'NT', 'NU']);

// Países, provincias y ciudades que NO son mercado objetivo (ni España, ni LatAm, ni EE. UU. ni Canadá). Sin esto, `Canada` se colaba como España
// porque el gazetteer municipal pliega «Cañada» a `canada`, y cualquier país extranjero caía a LatAm por el defecto de ubicación desconocida.
// Ciudades como Tbilisi se incluyen porque su estado (`Georgia`) choca con un estado de EE. UU.; los países de LatAm y EE. UU. se comprueban
// aparte en `marketFor`/`offerScore`.
const FOREIGN_PLACES = [
  'united kingdom', 'uk', 'reino unido', 'great britain', 'gran bretana', 'england', 'inglaterra', 'scotland', 'escocia', 'wales', 'gales', 'northern ireland', 'irlanda del norte',
  'ireland', 'irlanda', 'france', 'francia', 'germany', 'alemania', 'netherlands', 'paises bajos', 'belgium', 'belgica', 'luxembourg', 'luxemburgo',
  'switzerland', 'suiza', 'austria', 'italy', 'italia', 'portugal', 'greece', 'grecia', 'malta', 'cyprus', 'chipre', 'iceland', 'islandia',
  'denmark', 'dinamarca', 'sweden', 'suecia', 'norway', 'noruega', 'finland', 'finlandia', 'poland', 'polonia', 'czech republic', 'czechia', 'republica checa',
  'slovakia', 'eslovaquia', 'slovenia', 'eslovenia', 'hungary', 'hungria', 'romania', 'rumania', 'bulgaria', 'croatia', 'croacia', 'serbia', 'bosnia', 'macedonia',
  'montenegro', 'albania', 'moldova', 'ukraine', 'ucrania', 'belarus', 'bielorrusia', 'russia', 'rusia', 'lithuania', 'lituania', 'latvia', 'letonia', 'estonia',
  'australia', 'new zealand', 'nueva zelanda', 'tbilisi', 'india', 'pakistan', 'bangladesh', 'sri lanka', 'nepal', 'philippines', 'filipinas', 'indonesia', 'malaysia', 'malasia',
  'vietnam', 'thailand', 'tailandia', 'cambodia', 'myanmar', 'singapore', 'singapur', 'china', 'hong kong', 'macau', 'taiwan', 'japan', 'japon', 'south korea', 'corea del sur',
  'mongolia', 'kazakhstan', 'uzbekistan', 'armenia', 'azerbaijan', 'turkey', 'turquia', 'israel', 'qatar', 'kuwait', 'bahrain', 'oman', 'jordan', 'lebanon', 'iraq', 'iran',
  // Emiratos Árabes Unidos (Dubái) no se descarta por ubicación: una oferta en español allí es buena oferta (orden del propietario, 2026-12-16).
  'saudi arabia', 'arabia saudi', 'egypt', 'egipto', 'morocco', 'marruecos', 'algeria', 'argelia', 'tunisia',
  'south africa', 'sudafrica', 'nigeria', 'kenya', 'ghana', 'ethiopia', 'uganda', 'tanzania', 'zimbabwe', 'zambia', 'cameroon', 'senegal', 'mozambique', 'angola', 'botswana', 'namibia',
] as const;
export const FOREIGN_PLACE_SET = new Set<string>(FOREIGN_PLACES.map(normForeign));
// Códigos ISO de países extranjeros que no chocan con estados de EE. UU. ni países objetivo. Se leen con mayúscula; fuera «PE» (Perú),
// «CO»/«AR»/«PA» (LatAm), «CA» (California), «IE» de Dublín y los códigos que coinciden con estados de EE. UU.
const FOREIGN_ABBR = new Set(['IE', 'GE']);

/** ¿La ubicación nombra Canadá? `false` si está vacía o no se reconoce. */
export function isCanadaLocation(location: string | null | undefined): boolean {
  if (!location) return false;
  return rawSegments(location).some(seg => CANADA_PLACE_SET.has(normForeign(seg)) || CANADA_ABBR.has(seg.replace(/[.\s]/g, '').toUpperCase()));
}

/** ¿La ubicación nombra un país, provincia o ciudad que no es mercado objetivo? `false` si está vacía, es Canadá o no se reconoce. */
export function isForeignLocation(location: string | null | undefined): boolean {
  if (!location) return false;
  return rawSegments(location).some(seg => FOREIGN_PLACE_SET.has(normForeign(seg)) || FOREIGN_ABBR.has(seg.replace(/[.\s]/g, '').toUpperCase()));
}
