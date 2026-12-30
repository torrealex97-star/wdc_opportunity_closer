// Normalización de PRESENTACIÓN de las ofertas. No toca los datos guardados (`original_title`,
// `compensation` siguen siendo la evidencia literal del anuncio): solo decide cómo se escriben en
// la tarjeta, el correo, la candidatura y la práctica.
// Reglas: quita mayúsculas gritadas, traduce al español las expresiones inglesas de puesto y de
// pago que conocemos, y trata como «no publicado» un texto que no es una compensación (volcado de
// descripción, plantilla vacía, inglés que no sabemos traducir). Nunca inventa cifras ni puestos.
import { cleanTitle } from './jobPortals';

const collapse = (text: string | null | undefined) => (text ?? '').replace(/\u00a0/g, ' ').replace(/\s+/g, ' ').trim();

const capFirstSentences = (text: string) => text.replace(/(^|[.!?]\s+)(\p{Ll})/gu, (_m, pre: string, ch: string) => pre + ch.toLocaleUpperCase('es'));

// ── Títulos ──────────────────────────────────────────────────────────────────────────────────────────
// Siglas que se quedan en mayúsculas al pasar un título a frase. «H/M/X» y «I+D» salen solas por
// la regla de una sola letra entre símbolos.
const ACRONYMS = new Set([
  'SDR', 'BDR', 'CEO', 'CTO', 'CMO', 'COO', 'CFO', 'CRO', 'CRM', 'SEO', 'RRHH', 'IA', 'IT', 'UX', 'UI',
  'API', 'KPI', 'OKR', 'OTE', 'SQL', 'QA', 'B2B', 'B2C', 'PYME', 'ONG', 'ROI', 'UE', 'USA', 'UK',
]);

// Prefijo de anuncio («Buscamos…», «Se busca…») que no es el nombre del puesto.
const HIRING_PREFIX = /^(?:buscamos\s+(?:incorporar\s+)?|se\s+busca(?:n)?\s+|necesitamos\s+|contratamos\s+|incorporamos\s+)(?:(?:un|una|unos|unas)\s+)?/i;

const MODES: Record<string, string> = { remote: 'remoto', 'on-site': 'presencial', onsite: 'presencial', hybrid: 'híbrido' };
const modeEs = (raw: string) => MODES[raw.toLowerCase().replace(/\s+/g, '-')] ?? 'presencial';

const LANGUAGES: Record<string, string> = {
  german: 'alemán', english: 'inglés', spanish: 'español', french: 'francés', italian: 'italiano',
  portuguese: 'portugués', dutch: 'neerlandés', polish: 'polaco', arabic: 'árabe', swedish: 'sueco',
  norwegian: 'noruego', danish: 'danés', finnish: 'finlandés', czech: 'checo', romanian: 'rumano',
  russian: 'ruso', mandarin: 'mandarín', catalan: 'catalán', basque: 'euskera',
};

// Expresiones inglesas de puesto y condiciones. Van de la frase más larga a la más corta para que
// «sales development representative» no se quede a medias. Los términos que ya usa la app en español
// (closer, setter, cold caller, high ticket, SDR, CRM, community manager…) no se tocan.
const TITLE_GLOSSARY: Array<[RegExp, string]> = [
  // «Business development» en este sector casi siempre es un puesto comercial de cierre en B2B:
  // se escribe como lo que de verdad buscan (closer comercial B2B) y no como «desarrollador de negocio».
  [/\b(?:head of business development|business development manager)\b/gi, 'responsable comercial B2B'],
  [/\bbusiness development director\b/gi, 'director comercial B2B'],
  [/\bbusiness development executive\b/gi, 'ejecutivo comercial B2B'],
  [/\bbusiness development specialist\b/gi, 'especialista comercial B2B'],
  [/\bbusiness development consultant\b/gi, 'consultor comercial B2B'],
  [/\b(?:business development(?:\s+(?:representative|rep))?|business developer)\b/gi, 'closer comercial B2B'],
  [/\bsales development(?:\s+(?:representative|rep))?\b/gi, 'SDR comercial'],
  [/\binside sales (?:representative|rep|agent)\b/gi, 'representante de ventas telefónicas'],
  [/\binside sales\b/gi, 'ventas telefónicas'],
  [/\bhigh[- ]ticket\s+(?:sales\s+)?closer\b/gi, 'closer de high ticket'],
  [/\bcloser\s+high[- ]ticket\b/gi, 'closer de high ticket'],
  [/\bhigh[- ]ticket\b/gi, 'high ticket'],
  [/\bsales closer\b/gi, 'closer de ventas'],
  [/\bappointment setter\b/gi, 'setter de citas'],
  [/\baccount executive\b/gi, 'ejecutivo comercial'],
  [/\bkey account manager\b/gi, 'gestor de cuentas clave'],
  [/\baccount manager\b/gi, 'gestor de cuentas'],
  [/\b(?:customer success manager|head of customer success)\b/gi, 'responsable de éxito del cliente'],
  [/\bcustomer success (?:specialist|agent|lead)\b/gi, 'especialista en éxito del cliente'],
  [/\bcustomer success\b/gi, 'éxito del cliente'],
  [/\bcustomer service (?:representative|rep|agent)\b/gi, 'agente de atención al cliente'],
  [/\bcustomer service\b/gi, 'atención al cliente'],
  [/\bcustomer support specialist\b/gi, 'especialista en soporte al cliente'],
  [/\bcustomer support (?:representative|rep|agent)\b/gi, 'agente de atención al cliente'],
  [/\bcustomer support\b/gi, 'soporte al cliente'],
  [/\btechnical support\b/gi, 'soporte técnico'],
  [/\bit support\b/gi, 'soporte informático'],
  [/\bsales (?:representative|rep)\b/gi, 'representante de ventas'],
  [/\bsales executive\b/gi, 'ejecutivo de ventas'],
  [/\bsales manager\b/gi, 'responsable de ventas'],
  [/\b(?:sales director|head of sales)\b/gi, 'director de ventas'],
  [/\bsales consultant\b/gi, 'consultor de ventas'],
  [/\bsales advisor\b/gi, 'asesor de ventas'],
  [/\bsales specialist\b/gi, 'especialista en ventas'],
  [/\bsales coordinator\b/gi, 'coordinador de ventas'],
  [/\bsales assistant\b/gi, 'asistente de ventas'],
  [/\bsales administrator\b/gi, 'administrativo de ventas'],
  [/\bsales engineer\b/gi, 'ingeniero de ventas'],
  [/\bsales agent\b/gi, 'agente de ventas'],
  [/\bsales associate\b/gi, 'vendedor'],
  [/\btelephone sales\b/gi, 'ventas telefónicas'],
  [/\btelesales\b/gi, 'televentas'],
  [/\btelemarketer\b/gi, 'teleoperador'],
  [/\breal estate agent\b/gi, 'agente inmobiliario'],
  [/\breal estate\b/gi, 'inmobiliario'],
  [/\binsurance agent\b/gi, 'agente de seguros'],
  [/\b(?:marketing manager|head of marketing)\b/gi, 'responsable de marketing'],
  [/\bmarketing specialist\b/gi, 'especialista en marketing'],
  [/\bdigital marketing\b/gi, 'marketing digital'],
  [/\bperformance marketing\b/gi, 'marketing de rendimiento'],
  [/\bsocial media manager\b/gi, 'responsable de redes sociales'],
  [/\bsocial media\b/gi, 'redes sociales'],
  [/\bcontent creator\b/gi, 'creador de contenido'],
  [/\bteam lead\b/gi, 'responsable de equipo'],
  [/\bproject manager\b/gi, 'responsable de proyecto'],
  [/\bproduct manager\b/gi, 'responsable de producto'],
  [/\b(?:operations manager|head of operations)\b/gi, 'responsable de operaciones'],
  [/\boffice manager\b/gi, 'responsable de oficina'],
  [/\bgeneral manager\b/gi, 'director general'],
  [/\bexecutive assistant\b/gi, 'asistente de dirección'],
  [/\badministrative assistant\b/gi, 'asistente administrativo'],
  [/\boffice administrator\b/gi, 'administrativo de oficina'],
  [/\bdata analyst\b/gi, 'analista de datos'],
  [/\bbusiness analyst\b/gi, 'analista de negocio'],
  [/\bfinancial analyst\b/gi, 'analista financiero'],
  [/\bfinancial advisor\b/gi, 'asesor financiero'],
  [/\bsoftware engineer\b/gi, 'ingeniero de software'],
  [/\bsoftware developer\b/gi, 'desarrollador de software'],
  [/\bfull[- ]stack developer\b/gi, 'desarrollador full stack'],
  [/\bback[- ]?end developer\b/gi, 'desarrollador backend'],
  [/\bfront[- ]?end developer\b/gi, 'desarrollador frontend'],
  [/\bweb developer\b/gi, 'desarrollador web'],
  [/\bgraphic designer\b/gi, 'diseñador gráfico'],
  [/\bux designer\b/gi, 'diseñador UX'],
  [/\bui designer\b/gi, 'diseñador UI'],
  [/\bhuman resources\b/gi, 'recursos humanos'],
  [/\btalent acquisition\b/gi, 'adquisición de talento'],
  [/\brecruitment consultant\b/gi, 'consultor de selección'],
  [/\brecruitment specialist\b/gi, 'especialista en selección'],
  [/\brecruiter\b/gi, 'reclutador'],
  [/\b(?:head of growth|growth manager)\b/gi, 'responsable de crecimiento'],
  [/\bgrowth hacker\b/gi, 'especialista en crecimiento'],
  [/\bbrand ambassador\b/gi, 'embajador de marca'],
  [/\bentry[- ]level\b/gi, 'nivel inicial'],
  [/\bwork from home\b/gi, 'teletrabajo'],
  [/\bfull[- ]time\b/gi, 'jornada completa'],
  [/\bpart[- ]time\b/gi, 'media jornada'],
  [/\bon[- ]?site\b/gi, 'presencial'],
  [/\bin[- ]office\b/gi, 'presencial'],
  [/\bhybrid\b/gi, 'híbrido'],
  [/\bremote\b/gi, 'remoto'],
  [/\band\b/gi, 'y'],
  [/\bwith\b/gi, 'con'],
];

const isShouty = (text: string) => {
  const letters = text.match(/\p{L}/gu) ?? [];
  if (letters.length < 4) return false;
  const upper = letters.filter(ch => ch === ch.toLocaleUpperCase('es')).length;
  return upper / letters.length >= 0.7;
};

// Convierte un título en mayúsculas a frase española: primera letra y después de punto, y
// acrónimos/siglas intactos (SDR, B2B, CRM, SaaS, H/M/X, I+D…). «Ejecutivo(a)» pasa a minúscula.
function sentenceCase(text: string) {
  return text.replace(/[\p{L}\p{N}]+/gu, (token, offset: number, full: string) => {
    if (/\d/.test(token)) return token;
    const upper = token.toLocaleUpperCase('es');
    if (upper === 'SAAS') return 'SaaS';
    if (ACRONYMS.has(upper)) return upper;
    const prev = full[offset - 1] ?? '', next = full[offset + token.length] ?? '';
    if ([...token].length === 1 && /[A-ZÁÉÍÓÚÜÑ]/.test(token) && (prev === '/' || prev === '+' || next === '/' || next === '+')) return token;
    return token.toLocaleLowerCase('es');
  });
}

function applyModes(text: string) {
  let out = text.trim();
  const only = out.match(/^(remote|on[-\s]?site|onsite|hybrid)$/i);
  if (only) return modeEs(only[1]);
  let leadingMode: string | null = null;
  const leading = out.match(/^(remote|on[-\s]?site|onsite|hybrid)\b\s*(?:[-–—|·:]\s*)?/i);
  if (leading && leading[0].trim().length < out.length) {
    leadingMode = modeEs(leading[1]);
    out = out.slice(leading[0].length).trim();
  }
  const trailing = out.match(/\s*(?:[-–—|·]\s*)?(?:\(\s*)?\b(remote|on[-\s]?site|onsite|hybrid)\b\s*\)?\s*$/i);
  if (trailing && trailing.index !== undefined && trailing.index > 0) {
    const rest = out.slice(0, trailing.index).trim();
    if (rest) return `${rest} (${modeEs(trailing[1])})`;
  }
  if (leadingMode) return `${out} (${leadingMode})`;
  return out;
}

const LANGUAGE_WORDS = Object.keys(LANGUAGES).join('|');
const SPEAKING = new RegExp(`\\b(${LANGUAGE_WORDS})\\s+speaking\\b\\s*|\\bwith\\s+(${LANGUAGE_WORDS})\\b\\s*`, 'i');

function speakingLanguage(text: string) {
  const match = text.match(SPEAKING);
  if (!match) return text;
  const word = (match[1] ?? match[2]).toLowerCase();
  const lang = LANGUAGES[word] ?? word;
  const rest = text.replace(match[0], ' ').replace(/\(\s*\)/g, '').replace(/\s+/g, ' ').replace(/[\s\-–—|·]+$/g, '').trim();
  if (!rest) return `con ${lang}`;
  const paren = rest.match(/^(.*?)(\s*\([^)]*\))\s*$/);
  return paren ? `${paren[1].trim()} con ${lang}${paren[2]}` : `${rest} con ${lang}`;
}

function translateTitle(text: string) {
  let out = text;
  for (const [pattern, es] of TITLE_GLOSSARY) out = out.replace(pattern, es);
  return out;
}

const tidy = (text: string) => text
  .replace(/\s+/g, ' ')
  .replace(/\s+([,.;:!?])/g, '$1')
  .replace(/\(\s+/g, '(').replace(/\s+\)/g, ')')
  .replace(/\(\s*\)/g, '')
  .replace(/\s+[-–—]\s+/g, ' – ')
  .replace(/^[\s\-–—|·:]+|[\s\-–—|·:]+$/g, '')
  .trim();

const unusableTitle = (text: string) => {
  const words = text.split(/\s+/).filter(Boolean);
  return !/\p{L}/u.test(text) || text.length > 140 || words.length > 22 || /https?:\/\/|www\.|@/i.test(text);
};

/** Título del puesto tal como se enseña. `fallback` se usa si no hay título utilizable. */
export function displayTitle(raw: string | null | undefined, fallback = ''): string {
  let text = collapse(cleanTitle((raw ?? '').replace(/^[\s\-–—|·•*]+/, '')));
  if (!text) return fallback;
  const wasShouty = isShouty(text);
  const prefix = text.match(HIRING_PREFIX);
  if (prefix && prefix[0].length < text.length && /\p{L}/u.test(text.slice(prefix[0].length))) text = text.slice(prefix[0].length).trim();
  text = applyModes(text);
  text = speakingLanguage(text);
  text = translateTitle(text);
  if (wasShouty) text = sentenceCase(text);
  // Errata que en mayúsculas pasa desapercibida (la captura del 2026-12-28 traía «EXECUTIVO»).
  text = text.replace(/\bexecutiv([oa]s?)\b/gi, 'ejecutiv$1');
  text = capFirstSentences(tidy(text));
  return unusableTitle(text) ? fallback : text;
}

// ── Compensación ─────────────────────────────────────────────────────────────────────────────────────
const PAY_PLACEHOLDER = /^(?:(?:importe|salario|sueldo|compensaci[oó]n|retribuci[oó]n)\s+)?(?:no\s+(?:se\s+(?:especifica|indica)|publicad[oa]s?|especificad[oa]s?|indicad[oa]s?|disponible)\b|n\/?a\b|none\b)/i;
// Etiquetas de secciones que no son el pago: si aparecen, el texto es un volcado de la descripción.
const NON_PAY_SECTION = /\b(?:location\s*(?:&|and)\s*workplace|workplace|location|languages?|requirements?|responsibilities|about\s+(?:us|the\s+(?:role|company|team))|what\s+you(?:'|’)ll\s+do|benefits|perks|schedule|ubicaci[oó]n|idiomas?|requisitos?|funciones|responsabilidades|sobre\s+(?:nosotros|la\s+empresa|el\s+puesto)|qu[eé]\s+har[aá]s)\s*:/i;
const PAY_LABEL = /\b(?:base\s+salary|gross\s+salary|net\s+salary|salary|compensation|pay(?:\s*(?:&|and)\s*bonus)?|salario(?:\s+base)?|sueldo(?:\s+base)?|compensaci[oó]n|remuneraci[oó]n|retribuci[oó]n)\b\s*:?/gi;

// De un volcado largo solo se rescata la cláusula de pago más concreta («Base salary: …» antes que
// «Pay & Bonus: …») si es corta; si no, no hay importe.
function payClauseFrom(text: string): string | null {
  let best: string | null = null;
  for (const match of text.matchAll(PAY_LABEL)) {
    const tail = text.slice(match.index ?? 0).trim();
    if (!tail || tail.length > 200) continue;
    if (!/\d|comisi|commission|fijo|base|convenir|negociable|competitiv/i.test(tail)) continue;
    if (NON_PAY_SECTION.test(tail)) continue;
    best = tail;
  }
  return best;
}

const PAY_GLOSSARY: Array<[RegExp, string]> = [
  [/\b(?:competitive\s+salary)\b/gi, 'salario competitivo'],
  [/\b(?:annual|yearly)\s+salary\b/gi, 'salario anual'],
  [/\bmonthly\s+salary\b/gi, 'salario mensual'],
  [/\bbase\s+salary\b/gi, 'salario base'],
  [/\bgross\s+salary\b/gi, 'salario bruto'],
  [/\bnet\s+salary\b/gi, 'salario neto'],
  [/\bsalary\s+range\b/gi, 'rango salarial'],
  [/\b(?:salary|compensation)\s+package\b/gi, 'paquete salarial'],
  [/\bhourly\s+rate\b/gi, 'tarifa por hora'],
  [/\buncapped\s+commissions?\b/gi, 'comisiones sin límite'],
  [/\bcommission[- ]only\b/gi, 'solo comisiones'],
  [/\bcommission[- ]based\b/gi, 'basado en comisiones'],
  [/\b(?:plus|and|\+)\s+commissions?\b/gi, '+ comisiones'],
  [/\bhealth\s+insurance\b/gi, 'seguro médico'],
  [/\bdental\s+insurance\b/gi, 'seguro dental'],
  [/\b(?:paid\s+time\s+off|paid\s+vacation)\b/gi, 'vacaciones pagadas'],
  [/\bunlimited\s+pto\b/gi, 'días libres ilimitados'],
  [/\bpto\b/gi, 'días libres'],
  [/\bstock\s+options\b/gi, 'opciones sobre acciones'],
  [/\bequity\b/gi, 'acciones'],
  [/\bbenefits?\b/gi, 'beneficios'],
  [/\bdepending\s+on\s+experience\b|\bdoe\b/gi, 'según experiencia'],
  [/\bstarting\s+around\b/gi, 'desde unos'],
  [/\bstarting\s+(?:at|from)\b/gi, 'desde'],
  [/\bper\s+month\b|\/\s*month\b|\/\s*mo\b|\ba\s+month\b/gi, '/mes'],
  [/\bper\s+year\b|\/\s*year\b|\ba\s+year\b|\bannually\b/gi, '/año'],
  [/\bper\s+hour\b|\/\s*hour\b|\ban\s+hour\b|\bhourly\b/gi, '/hora'],
  [/\bper\s+week\b|\/\s*week\b|\bweekly\b/gi, '/semana'],
  [/\bper\s+day\b|\/\s*day\b|\bdaily\b/gi, '/día'],
  [/\bfrom\b/gi, 'desde'],
  [/\bto\b(?=\s*[\d$€£])/gi, 'a'],
  [/\bsalary\b/gi, 'salario'],
  [/\bcompensation\b/gi, 'compensación'],
  [/\bpay\b/gi, 'pago'],
  [/\bcommissions?\b/gi, 'comisiones'],
  [/\bbonuses\b/gi, 'bonos'],
  [/\bbonus\b/gi, 'bono'],
  [/\bgross\b/gi, 'bruto'],
  [/\bnet\b/gi, 'neto'],
  [/\bfixed\b/gi, 'fijo'],
  [/\bnegotiable\b/gi, 'negociable'],
  [/\bcompetitive\b/gi, 'competitivo'],
  [/\bpaid\b/gi, 'pagado'],
  [/\bpackage\b/gi, 'paquete'],
  [/\brange\b/gi, 'rango'],
  [/\bper\b/gi, 'por'],
  [/\bplus\b/gi, 'más'],
  [/\band\b/gi, 'y'],
  [/\bwith\b/gi, 'con'],
  [/\bfor\b/gi, 'para'],
];

// Palabras que, si quedan en inglés, significan que no sabemos escribir el importe en español.
// Se oculta (sale «La empresa no publica importe») en vez de enseñar una frase a medias.
const ENGLISH_LEFT = /\b(?:the|we|you|your|our|will|with|and|for|from|per|plus|of|in|on|at|is|are|be|to|this|that|offer|offers|offering|more|depending|months?|years?|hours?|weeks?|days?|salaries|salary|compensation|commissions?|bonuses?|benefits?|health|dental|insurance|vacation|pto|equity|paid|starting|around|gross|net|fixed|package|range|negotiable|competitive|doe)\b/i;

const tidyPay = (text: string) => text
  .replace(/\s+/g, ' ')
  .replace(/\s+([,.;:!?])/g, '$1')
  .replace(/\s+\//g, '/')
  .replace(/\s+[-–—]\s+/g, ' – ')
  .replace(/^[\s\-–—|·•]+|[\s\-–—|·•]+$/g, '')
  .trim();

const translatePay = (text: string) => {
  let out = text
    .replace(/(\d),(\d{3})\.(\d{2})/g, '$1.$2,$3')
    .replace(/(\d),(\d{3})(?!\d)/g, '$1.$2')
    .replace(/\$\s*([\d.,]+)\s*(USD|EUR|usd|eur)\b/g, '$1 $2')
    .replace(/\$\s*([\d.,]+)/g, '$$$1');
  for (const [pattern, es] of PAY_GLOSSARY) out = out.replace(pattern, es);
  return out;
};

/** Compensación tal como se enseña, o `null` si el anuncio no publica un importe legible. */
export function payText(raw: string | null | undefined): string | null {
  let text = collapse(raw);
  if (!text) return null;
  if (PAY_PLACEHOLDER.test(text)) return null;
  const words = text.split(/\s+/).length;
  const dump = NON_PAY_SECTION.test(text) || text.length > 160 || words > 24;
  if (dump) {
    const clause = payClauseFrom(text);
    if (!clause) return null;
    text = clause;
  }
  const wasShouty = isShouty(text);
  text = translatePay(text);
  if (wasShouty) text = sentenceCase(text);
  text = capFirstSentences(tidyPay(text));
  if (!text || !/\p{L}|\d/u.test(text) || ENGLISH_LEFT.test(text)) return null;
  return text;
}
