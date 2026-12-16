import { spainSignal } from './esPlaces';
import { isCanadaLocation, isForeignLocation } from './usPlaces';
import { freelanceRole } from './freelanceRole';
import { marketFor, spanishWords, type Currency, type Market, type MarketBasis } from './market';
export { spanishWords };
import { fold, roleFromTitle } from './vocabulary';
import { languageOf, payModelOf, remoteOf, type PayModel } from './derivedFields';

// Puntuación 0-100 para ordenar miles de ofertas y quedarse con las mejores. Solo usa lo que la oferta dice:
// perfil por el título (closer > setter > …), España explícita, sueldo publicado, frescura y calidad del texto.
// Es una ayuda para priorizar; aprobar sigue siendo una decisión del operador.
export type Scorable = { title: string; company?: string | null; location?: string | null; salary?: string | null; description?: string | null; posted_at?: string | null; raw?: Record<string, unknown> };
export type Enrichment = { role: string | null; spain: boolean | null; score: number; fingerprint: string | null; market: Market | null; market_basis: MarketBasis; currency: Currency | null;
  /** Deducidos del texto (null = el anuncio no lo dice); se guardan en sus columnas. */ remote: boolean | null; language: 'es' | 'en' | null; pay_model: PayModel };


const ROLE_POINTS: Record<string, number> = { closer: 40, setter: 30, cold_caller: 25, management: 22, account_executive: 20, sdr: 18 };
const VERTICAL = /high.?ticket|alto ticket|infoproduct|coaching|mentor[ií]a|formaci[oó]n|academia|educaci[oó]n|bootcamp|programa de/i;

export function fingerprintOf(c: Scorable): string | null {
  const company = fold(c.company).replace(/[^a-z0-9]+/g, ' ').replace(/\b(sl|slu|sa|sociedad limitada|s l|s a)\b/g, '').trim();
  if (!company) return null;
  const title = fold(c.title).replace(/\((?:[^)]*[mhf]\/[mhf][^)]*|h\/m|m\/h)\)/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  const city = fold(c.location).split(',')[0].replace(/[^a-z0-9]+/g, ' ').trim();
  return `${company}|${title}|${city}`.slice(0, 240);
}

export function enrich(c: Scorable, now = Date.now()): Enrichment {
  // Un PROYECTO freelance (marcado `kind: freelance_project` al entrar) cuenta igual que un empleo si es de closer, setter o cold calling (decisión
  // del dueño, 2026-11-23). Se trabaja en remoto para clientes de cualquier país: el país del cliente NO es una señal de «fuera de España».
  const freelance = c.raw?.kind === 'freelance_project';
  const role = roleFromTitle(c.title) ?? (freelance ? freelanceRole(c.title) : null);
  const spain = isForeignLocation(c.location) || isCanadaLocation(c.location) ? false : spainSignal(c.title, c.location);
  const text = `${c.title} ${c.description ?? ''}`;
  let score = role ? ROLE_POINTS[role] : 0;
  if (VERTICAL.test(text.slice(0, 800))) score += 5;
  // Mercado antes que el castigo: una oferta de LatAm es mercado objetivo, no «fuera de España».
  // Sin esto un closer LatAm sumaba 33-45 y nunca llegaba al 55 del auto-aprobado (autoReview.ts).
  const found = marketFor(c);
  // Sin ubicación ni moneda reconocibles, un proyecto remoto en dólares/inglés se asigna al mercado en dólares con base `sin_senal` (se distingue de un dato real).
  const verdict = freelance && found.market === null ? { ...found, market: 'US_LATINO' as const } : found;
  // EE. UU./dólares (2026-11-29, orden del propietario): un closer en dólares NO se castiga como «fuera de España» si el anuncio está en español
  // o es remoto (medido: 59 closers de EE. UU. en 14 días, 6 aprobados, puntuación media 26-41). En inglés y presencial sigue castigado.
  const usOpen = verdict.market === 'US_LATINO' && (spanishWords(text) >= 3 || c.raw?.is_remote === true);
  score += freelance ? 15 : spain === true ? 20 : spain === null || verdict.market === 'LATAM' || usOpen ? 5 : -30;
  if (c.salary) score += 8;
  if (/comisi[oó]n|variable/i.test(c.description ?? '')) score += 4;
  if (c.raw?.is_remote === true) score += 4;
  if (c.posted_at) {
    const days = (now - Date.parse(c.posted_at)) / 86400000;
    score += days <= 2 ? 10 : days <= 5 ? 6 : days <= 10 ? 2 : 0;
  }
  const length = (c.description ?? '').length;
  score += length >= 1000 ? 6 : length >= 300 ? 4 : 0;
  if (spanishWords(text) >= 3) score += 5;
  // Mercado y moneda se guardan al entrar para poder filtrar por ellos sin recalcular miles de filas.
  return { role, spain, score: Math.max(0, Math.min(100, Math.round(score))), fingerprint: fingerprintOf(c), market: verdict.market, market_basis: verdict.basis, currency: verdict.currency,
    remote: remoteOf({ title: c.title, location: c.location, description: c.description, raw: c.raw }), language: languageOf(text), pay_model: payModelOf({ salary: c.salary, description: c.description }) };
}
