import { spainSignal } from './esPlaces';
import { fold } from './vocabulary';
import { US_CITIES, US_COUNTRY, US_COUNTRY_SET, LATAM_COUNTRY_SET, US_ABBR_ISO_CLASH, usStateSegment, rawSegments, spainAlias, norm, isCanadaLocation, isForeignLocation } from './usPlaces';

// Criterio de «está en español»: el mismo que usan la puntuación, la revisión automática y la vista de alumna.
const SPANISH = /\b(?:de|la|el|los|las|para|con|en|y|que|una|un|experiencia|ventas|empresa|buscamos|incorporar|comercial|trabajo|oferta|requisitos|funciones|salario|jornada)\b/g;
export const spanishWords = (text: string) => (fold(text).match(SPANISH) ?? []).length;
// Mismo criterio que `englishBodyGate` del motor (sites/engine/worker.js): 5+ lexemas corrientes
// del inglés. Una palabra suelta («team», «sales») también aparece en anuncios en español.
const ENGLISH = /\b(?:the|and|with|for|you|your|our|we|are|will|have|has|this|that|from|who|what|their|they|can|sales|team|customers?|clients?|experience|company|position|role|responsibilities|requirements|salary|remote|business|opportunity|work|apply|years)\b/g;
export const englishWords = (text: string) => (fold(text).match(ENGLISH) ?? []).length;
export const isSpanishOrEnglish = (text: string) => spanishWords(text) >= 3 || englishWords(text) >= 5;
// Un anuncio en inglés que pide español o va a público hispano (orden del propietario, 2026-11-29: el inglés no se corta mientras sea
// bilingüe, pida «Spanish closer» o sea de un país de habla hispana). Sobre el texto plegado (sin tildes ni mayúsculas).
const ASKS_SPANISH = /\b(?:spanish|espanol|castellano|bilingual|bilingue|hispanic|hispano|hispana|latino|latina|latinx|latam|latin america|spanish[- ]speaking)\b/;
export const asksForSpanish = (text: string) => ASKS_SPANISH.test(fold(text));

// Mercado de una oferta externa. Dos señales, en este orden:
// 1) la ubicación que publica el anuncio manda;
// 2) si la ubicación no dice nada, el importe: euros ⇒ España/Europa, dólares ⇒ LatAm/EE. UU.
// Nunca se inventa: sin ubicación útil y sin importe, el mercado queda desconocido (`null`) y la
// oferta sigue visible en «todos los mercados», pero no se cuela en un filtro de país.
// Las tres etiquetas son las que permite el CHECK de `external_offers.market` (ES, LATAM, US_LATINO).
// `US_LATINO` significa «mercado en dólares»: vale tanto para EE. UU. como para LatAm, que es como
// lo piden las alumnas (un closer de LatAm aplica a ofertas pagadas en USD publicadas desde Miami).
export type Market = 'ES' | 'LATAM' | 'US_LATINO';
export type Currency = 'EUR' | 'USD';
export type MarketBasis = 'ubicacion_espana' | 'ubicacion_latam' | 'ubicacion_estados_unidos' | 'moneda_eur' | 'moneda_usd' | 'sin_senal';
export type MarketVerdict = { market: Market | null; basis: MarketBasis; currency: Currency | null };

// Ciudades y países que no se confunden con España (Córdoba, Santiago, San José o La Paz existen en
// ambos lados, así que solo cuentan con el país al lado o con una forma inequívoca).
const LATAM = [
  'latam', 'latinoamerica', 'latinoamericano', 'hispanoamerica', 'centroamerica', 'cono sur', 'remote latam', 'latin america', 'latino americano', 'america latina', 'suramerica', 'sudamerica',
  'mexico', 'cdmx', 'ciudad de mexico', 'guadalajara', 'monterrey', 'queretaro', 'puebla', 'tijuana',
  'colombia', 'bogota', 'medellin', 'cali', 'barranquilla', 'cartagena de indias',
  'argentina', 'buenos aires', 'rosario', 'mendoza', 'cordoba argentina',
  'chile', 'santiago de chile', 'valparaiso', 'concepcion chile',
  'peru', 'lima peru', 'arequipa', 'trujillo peru',
  'ecuador', 'quito', 'guayaquil', 'cuenca ecuador',
  'uruguay', 'montevideo', 'venezuela', 'caracas', 'maracaibo',
  'guatemala', 'costa rica', 'san jose costa rica', 'panama city', 'ciudad de panama',
  'bolivia', 'la paz bolivia', 'santa cruz de la sierra', 'paraguay', 'asuncion',
  'republica dominicana', 'santo domingo', 'el salvador', 'san salvador', 'honduras', 'tegucigalpa',
  'nicaragua', 'managua', 'puerto rico', 'san juan de puerto rico',
  'brasil', 'brazil', 'sao paulo', 'rio de janeiro', 'belo horizonte', 'porto alegre', 'curitiba',
  // Belice y Jamaica son LatAm (orden del propietario, 2026-12-16). El resto de países extranjeros sigue sin mercado.
  'belize', 'belice', 'belize city', 'jamaica',
  'jalisco', 'nuevo leon', 'cuba', 'la habana', 'havana', 'santiago de cuba', 'panama', 'david panama', 'san pedro sula', 'ciudad de guatemala',
  'heredia', 'alajuela', 'cusco', 'piura', 'santiago de los caballeros', 'punta cana',
  'ciudad del este', 'montevideo', 'punta del este', 'la plata', 'mar del plata', 'tucuman', 'neuquen',
  'cochabamba', 'sucre', 'maracay', 'valencia venezuela', 'barquisimeto', 'bucaramanga', 'pereira', 'manizales',
  'santa marta', 'cucuta', 'leon nicaragua', 'merida yucatan', 'cancun', 'leon guanajuato', 'toluca', 'san luis potosi',
  // Departamentos de Colombia y estados de México tal como los publican Computrabajo, Google Jobs y LinkedIn (04-dic: «Sopetrán,
  // Antioquia» o «Boca del Río, Veracruz» quedaban sin mercado). Fuera a propósito los que también son España o palabra corriente:
  // Santander, Caldas, Córdoba, Bolívar, Meta, Atlántico, Guerrero, Hidalgo, Morelos.
  'antioquia', 'cundinamarca', 'valle del cauca', 'risaralda', 'boyaca', 'tolima', 'huila', 'narino', 'quindio', 'casanare',
  'veracruz', 'chihuahua', 'sonora', 'sinaloa', 'coahuila', 'tamaulipas', 'yucatan', 'quintana roo', 'oaxaca', 'chiapas', 'michoacan',
  'aguascalientes', 'zacatecas', 'durango', 'nayarit', 'tabasco', 'campeche', 'tlaxcala', 'baja california', 'guanajuato', 'colima',
  'estado de mexico', 'edomex',
] as const;

// Nombres de ciudad que TAMBIÉN existen en España (Guadalajara, Medellín en Badajoz, «La Puebla de…», El Rosario en
// Tenerife, Mendoza en Álava, Santa Marta de Tormes…) o son palabras corrientes («la plata», «cali»). Solo cuentan
// como LatAm si el texto no da señal de España: «Guadalajara, España» o «Medellín, Badajoz» son España.
const LATAM_AMBIGUOUS = new Set([
  'guadalajara', 'puebla', 'rosario', 'medellin', 'monterrey', 'mendoza', 'cali', 'santo domingo', 'san salvador', 'asuncion',
  'la plata', 'heredia', 'santa marta', 'sucre', 'pereira', 'toluca', 'santiago de los caballeros', 'cancun', 'merida yucatan',
  'durango', // Durango (Bizkaia)
]);
// Abreviatura de estado mexicano al final de la ubicación, como la escribe Google Jobs: «Xico, Ver.», «Zapopan, Jal.», «Monterrey, N.L.».
// Solo las formas inequívocas, tras una coma y al final. Fuera «Mich.», «Col.», «Sin», «Son», «Tab», «Mex», «Gro»…: son estados de EE. UU. o palabras.
const MX_STATE_ABBR = /,\s*(?:ver|jal|n\.\s?l|gto|qro|chih|coah|tamps|yuc|q\.\s?roo?|oax|chis|ags|zac|dgo|b\.\s?c\.(?:\s?s\.?)?|edo\.?\s?mex|cdmx)\.?\s*$/;
// Coletilla del agregador que Google Jobs y JSearch pegan a la ubicación («La Coruña, A Coruña • a través de JobLeads»): no es un lugar.
const VIA_SUFFIX = /\s*[•·|]\s*(?:a trav[eé]s de|v[ií]a|through)\b.*$/i;
const LATAM_STRONG = (LATAM as readonly string[]).filter(w => !LATAM_AMBIGUOUS.has(w));
const LATAM_WEAK = (LATAM as readonly string[]).filter(w => LATAM_AMBIGUOUS.has(w));

const US = [...US_COUNTRY, ...US_CITIES] as const;

const EUR = /\u20ac|\b(?:eur|euros?|eura?)\b/i;
const USD = /\$|\b(?:usd|us\$|dollars?|dolares?)\b/i;

// Palabra completa, no subcadena: `cali` casaba con «california» y «calidad», `peru` con «perugia».
const wordRe = new Map<string, RegExp>();
const hasWord = (hay: string, w: string) => {
  let re = wordRe.get(w);
  if (!re) { re = new RegExp(`(?<![a-z0-9])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?![a-z0-9])`); wordRe.set(w, re); }
  return re.test(hay);
};
const hit = (hay: string, words: readonly string[]) => words.some(w => hasWord(hay, w));

/** Importe en euros o dólares, tal como lo publica el anuncio. `null` si no publica cifra. */
export function currencyOf(...texts: Array<string | null | undefined>): Currency | null {
  const hay = fold(texts.filter(Boolean).join(' '));
  if (!hay) return null;
  // Un anuncio español con «30.000 € (≈ 32.000 $)» es en euros: el euro gana cuando aparecen ambos.
  if (EUR.test(hay)) return 'EUR';
  if (USD.test(hay)) return 'USD';
  return null;
}

/**
 * Mercado de una oferta. `location` manda; la moneda solo decide cuando la ubicación no dice nada
 * (o dice «remoto» a secas, que no es un país). `basis` explica la decisión en el panel: una
 * suposición por moneda se ve distinta de un dato de ubicación.
 */
// «Remoto», «teletrabajo» o «a distancia» no son un país. Sin quitarlos, la señal de España del motor
// (`ES_HINTS` incluye «remoto») convertiría en española cualquier oferta remota de LatAm pagada en dólares.
const REMOTE_WORDS = /\b(?:100%|remoto|remota|remote|teletrabajo|a distancia|home office|desde casa|anywhere|worldwide|global)\b/g;
// Sin plegar acentos: la señal de España del motor busca literalmente «españa».
// Conserva las comas: `placeInSpain` separa por comas y compara cada tramo con el gazetteer.
const placeOnly = (text?: string | null) => (text ?? '').toLowerCase().replace(REMOTE_WORDS, ' ').replace(/[^\p{L}\p{N},.\-]+/gu, ' ').replace(/\s+/g, ' ').replace(/^[\s,.\-]+|[\s,.\-]+$/g, '') || null;

// Un tramo de la ubicación que es estado de EE. UU. (nombre o abreviatura) o EE. UU. a secas decide antes que cualquier nombre de ciudad:
// «Sonora, California» o «Durango, Colorado» son de EE. UU. aunque Sonora y Durango existan en México y España. Los códigos que también son ISO
// de un país de LatAm («Bogotá, CO», «Buenos Aires, AR», «Ciudad de Panamá, PA») solo valen como estado si el resto no nombra un lugar de LatAm.
function usByLocation(location: string, restLatam: boolean): boolean {
  const segs = rawSegments(location);
  if (!segs.length) return false;
  if (segs.some(sg => US_COUNTRY_SET.has(norm(sg)))) return !segs.some(sg => LATAM_COUNTRY_SET.has(norm(sg)));
  if (segs.some(sg => LATAM_COUNTRY_SET.has(norm(sg)))) return false;
  return segs.some((sg, i) => {
    const st = usStateSegment(sg);
    if (!st) return false;
    if (st.kind === 'name') return true;
    if (segs.length < 2 || i !== segs.length - 1) return false;
    return !(US_ABBR_ISO_CLASH.has(st.abbr!) && restLatam);
  });
}

export function marketFor(input: { title?: string | null; location?: string | null; salary?: string | null; description?: string | null }): MarketVerdict {
  const location = (input.location ?? '').replace(VIA_SUFFIX, '');
  const hay = fold(`${input.title ?? ''} ${location}`).replace(/\b(?:new|nuevo) mexico\b/g, 'newmexico');
  const locHay = fold(location).replace(/\b(?:new|nuevo) mexico\b/g, 'newmexico');
  const currency = currencyOf(input.salary, input.description);
  const latamRest = hit(locHay, LATAM_STRONG) || hit(locHay, LATAM_WEAK);
  // Canadá es mercado en dólares (orden del propietario, 2026-12-16): va antes que el extranjero para que «Toronto, CA» o «Toronto, ON»
  // no caigan en California ni queden sin mercado. La abreviatura mexicana («N.L.») se sigue comprobando antes.
  const mxAbbr = MX_STATE_ABBR.test(fold(location).trim());
  if (isCanadaLocation(location) && !mxAbbr) return { market: 'US_LATINO', basis: 'ubicacion_estados_unidos', currency };
  // País, provincia o ciudad extranjera explícita (Reino Unido, Francia, India…): ni España por el gazetteer ni LatAm por defecto,
  // y tampoco EE. UU. por una abreviatura o estado ambiguo («Tbilisi, Georgia»). Queda sin mercado.
  const foreign = isForeignLocation(location) && !mxAbbr;
  if (foreign) return { market: null, basis: 'sin_senal', currency };
  if (usByLocation(location, latamRest)) return { market: 'US_LATINO', basis: 'ubicacion_estados_unidos', currency };
  if (hit(hay, LATAM_STRONG) || MX_STATE_ABBR.test(fold(location).trim())) return { market: 'LATAM', basis: 'ubicacion_latam', currency };
  const spain = spainSignal(placeOnly(input.title), placeOnly(location));
  if (spain === true || (location && spainAlias(location))) return { market: 'ES', basis: 'ubicacion_espana', currency };
  if (hit(hay, LATAM_WEAK)) return { market: 'LATAM', basis: 'ubicacion_latam', currency };
  if (hit(hay, US_COUNTRY as unknown as string[]) || hit(locHay, US_CITIES as unknown as string[])) return { market: 'US_LATINO', basis: 'ubicacion_estados_unidos', currency };
  if (currency === 'USD') return { market: 'US_LATINO', basis: 'moneda_usd', currency };
  if (currency === 'EUR') return { market: 'ES', basis: 'moneda_eur', currency };
  // Ubicación concreta que no encaja en España ni en EE. UU. (ciudad pequeña, región sin listar): se queda en LatAm (orden del propietario,
  // 2026-12-04). La base es `sin_senal` para distinguirla de un dato de ubicación reconocido. «Remoto» a secas no cuenta como lugar.
  if (placeOnly(location)) return { market: 'LATAM', basis: 'sin_senal', currency };
  // Sin ubicación útil ni importe: si el anuncio está en español se asigna LATAM por defecto (decisión del
  // propietario). Sin español suficiente NO se inventa nada: queda desconocido.
  if (spanishWords(`${input.title ?? ''} ${input.description ?? ''}`) >= 3) return { market: 'LATAM', basis: 'sin_senal', currency };
  return { market: null, basis: 'sin_senal', currency };
}

export const MARKET_BASIS_LABEL: Record<MarketBasis, string> = {
  ubicacion_espana: 'Ubicación: España',
  ubicacion_latam: 'Ubicación: LatAm',
  ubicacion_estados_unidos: 'Ubicación: EE. UU. o Canadá',
  moneda_eur: 'Importe en euros (sin ubicación)',
  moneda_usd: 'Importe en dólares (sin ubicación)',
  sin_senal: 'Sin ubicación ni importe',
};

export const MARKET_LABEL: Record<Market, string> = { ES: 'España · Europa', LATAM: 'LatAm', US_LATINO: 'Dólares · LatAm y EE. UU.' };
