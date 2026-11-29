// Campos que se DEDUCEN del texto del anuncio y deben quedar GUARDADOS en sus columnas (2026-11-29, orden del propietario: «si se deduce
// del texto debe completarse en los campos, y lo mismo con lo que saque la IA»). Antes `remote`, `language` y `pay_model` estaban siempre
// vacíos (medido: 0 de 2.075 ofertas de 30 días) y cada panel tenía que volver a deducirlos. Módulo puro y determinista; `null` = el
// anuncio no lo dice (nunca se inventa). Lo que propone la IA (`signals`) solo rellena un campo que sigue vacío; no pisa lo deducido.
import { fold } from './vocabulary';
import { englishWords, spanishWords } from './market';

const REMOTE = /\b(?:remot[oa]s?|remote|teletrabajo|teletrabajar|online|desde casa|home office|work from home|a distancia|100% digital|wfh)\b/;
const ONSITE = /\b(?:presencial(?:es)?|en (?:la )?oficina|on-?site|in[- ]office|hibrid[oa]|hybrid)\b/;

/** true = remoto/online; false = presencial o híbrido declarado; null = no se sabe (o el anuncio dice las dos cosas). */
export function remoteOf(c: { title?: string | null; location?: string | null; description?: string | null; raw?: Record<string, unknown> | null }): boolean | null {
  if (c.raw?.is_remote === true) return true;
  const text = fold(`${c.title ?? ''} ${c.location ?? ''} ${(c.description ?? '').slice(0, 1500)}`);
  const remote = REMOTE.test(text), onsite = ONSITE.test(text);
  return remote && !onsite ? true : onsite && !remote ? false : null;
}

/** 'es' o 'en' cuando el texto da señal suficiente (mismo criterio que la revisión y la vista de alumna); null si no. */
export function languageOf(text: string): 'es' | 'en' | null {
  const es = spanishWords(text), en = englishWords(text);
  if (es >= 3 && es >= en) return 'es';
  if (en >= 5 && en > es) return 'en';
  return es >= 3 ? 'es' : null;
}

export type PayModel = 'comision' | 'fijo' | 'mixto' | 'no_indicado';
const COMMISSION = /\b(?:comision(?:es)?|commissions?|variable|bonus|bono|incentivos?)\b/;
const FIXED = /\b(?:salario fijo|sueldo fijo|fijo|base salary|salario base|sueldo base|salario|sueldo|salary)\b/;
const AMOUNT = /\d[\d.,]*\s*(?:€|eur|euros?|usd|\$)/;
/** Cómo se paga, según lo que el anuncio dice (`no_indicado` = no lo dice; no es un desconocido, es un dato). */
export function payModelOf(c: { salary?: string | null; description?: string | null }): PayModel {
  const text = fold(c.description ?? '');
  const hasSalary = Boolean((c.salary ?? '').trim());
  const commission = COMMISSION.test(text) || COMMISSION.test(fold(c.salary ?? ''));
  const fixed = (hasSalary && !COMMISSION.test(fold(c.salary ?? ''))) || FIXED.test(text) || AMOUNT.test(text);
  return commission && fixed ? 'mixto' : commission ? 'comision' : fixed ? 'fijo' : 'no_indicado';
}
