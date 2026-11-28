// Claridad mínima del «ejecutivo comercial» genérico (2026-11-28, orden del propietario: más closers y menos comercial,
// sobre todo el comercial sin sueldo ni ubicación claros). Un puesto genérico solo se ofrece a una alumna si el anuncio
// dice CUÁNTO pagan y DÓNDE se trabaja; con eso puede compararlo. No se infiere nada: lo que el anuncio no dice es un hueco.
// Closer, setter y cold caller NO pasan por aquí: son el perfil de la academia y entran con los datos que haya.

export type ClarityInput = { salary?: string | null; location?: string | null; description?: string | null };
export type ClarityGap = 'sueldo' | 'ubicacion';

// Mismos criterios que `payFromDescription` del motor (sites/engine/worker.js): una cifra con unidad dentro de una línea que
// habla de compensación. «Comisiones» a secas, sin importe, no es un sueldo publicado.
const PAY_AMOUNT = /(?:\d[\d.,]*\s*(?:€|eur\b|euros?\b|k\b|mil\b|\$|usd\b|brutos?\b|netos?\b|líquidos?\b))|(?:(?:€|\$)\s*\d)|(?:\d[\d.,]*\s*(?:al mes|\/\s*mes|mensual(?:es)?|por mes|hora|\/\s*h(?:ora)?\b|a la semana|semanales?|anual(?:es)?|al año))/i;
const PAY_CONTEXT = /\b(?:salario|sueldo|compensacion|compensación|remuneracion|remuneración|pago|retribucion|retribución|comisiones?|fijo|base|ote|variable|salary|compensation)\b/i;
// Texto que ocupa el sitio de una ubicación sin serlo.
const PLACEHOLDER_LOCATION = /^(?:ubicaci[oó]n por confirmar|no especificad[oa]|no indicad[oa]|sin especificar|n\/a|na|-+|\?+)$/i;

export function hasPublishedPay(input: ClarityInput): boolean {
  if ((input.salary ?? '').trim()) return true;
  const text = input.description ?? '';
  return text.split(/\n+|(?<=[.!?])\s+/).some(line => PAY_CONTEXT.test(line) && PAY_AMOUNT.test(line));
}

export function hasClearLocation(input: ClarityInput): boolean {
  const location = (input.location ?? '').trim();
  return location.length > 0 && !PLACEHOLDER_LOCATION.test(location);
}

/** Lo que falta para que un comercial genérico sea valorable; vacío = claro. */
export function clarityGaps(input: ClarityInput): ClarityGap[] {
  const gaps: ClarityGap[] = [];
  if (!hasPublishedPay(input)) gaps.push('sueldo');
  if (!hasClearLocation(input)) gaps.push('ubicacion');
  return gaps;
}
