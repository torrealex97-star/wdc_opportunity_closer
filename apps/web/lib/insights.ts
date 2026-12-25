import type { FunnelMarket } from './funnel';
import { SENT } from './applicationStages';
import { ROLE_LABELS, ROLE_EVAL_ORDER } from './vocabulary';

// Cálculos puros del Resumen y de Resultados por fuente. El servidor entrega filas mínimas (sin nombres ni correos)
// y aquí se filtran y se agrupan: cambiar un filtro no vuelve a consultar la base y las dos pantallas cuentan igual.
// Un hueco no es un cero: lo que no se pudo leer llega como `null` y se pinta «—».

export type DimKey = 'm' | 'r' | 'p' | 'w';
export type Dims = { m: FunnelMarket | null; r: string | null; p: string | null; w: string | null };
/** Oferta buena = aprobada o publicada. `a` = días de calendario (España) desde que se vio; 0 = hoy. */
export type GoodOffer = Dims & { s: string; a: number; live: boolean };
/** Candidatura ENVIADA. `u` es un número sin significado fuera de esta respuesta. `s` null = su oferta ya no está guardada. */
export type SentApp = Dims & { s: string | null; u: number; a: number; st: string };
export type StudentSteps = { total: number; entered: number; applied: number; interview: number; offer: number };
export type Insights = {
  generated_at: string;
  /** Días de historial de ofertas: sin historial completo del periodo anterior no se compara. */
  history_days: number | null;
  offers: GoodOffer[] | null;
  apps: SentApp[] | null;
  students: StudentSteps | null;
  truncated: boolean;
};
export type Filters = Partial<Record<DimKey, string>>;

export const NONE = 'nd';
const MARKET: Array<[string, string]> = [['ES', 'España'], ['LATAM', 'LatAm'], ['LATAM_DEFECTO', 'LatAm sin confirmar'], ['US_LATINO', 'EE. UU. latino'], ['SIN_MERCADO', 'No lo dice']];
export const DIMS: Record<DimKey, { name: string; options: Array<[string, string]> }> = {
  m: { name: 'Mercado', options: MARKET },
  r: { name: 'Puesto', options: [...ROLE_EVAL_ORDER.map(role => [role, ROLE_LABELS[role]] as [string, string]), [NONE, 'Sin clasificar']] },
  p: { name: 'Cobro', options: [['mixto', 'Fijo + comisión'], ['fijo', 'Solo fijo'], ['comision', 'Solo comisión'], [NONE, 'No lo dice']] },
  w: { name: 'Modalidad', options: [['si', 'Remoto'], ['no', 'Presencial o híbrido'], [NONE, 'No lo dice']] },
};
export const DELETED = 'borrada';
export const dimLabel = (key: DimKey, value: string): string =>
  value === DELETED ? 'Oferta ya borrada' : DIMS[key].options.find(option => option[0] === value)?.[1] ?? value;

/** Los campos de una oferta guardada, con «no lo dice» explícito en vez de un hueco mudo. */
export const payOf = (pay: string | null | undefined): string => pay === 'mixto' || pay === 'fijo' || pay === 'comision' ? pay : NONE;
export const workOf = (remote: boolean | null | undefined): string => remote === true ? 'si' : remote === false ? 'no' : NONE;

const dayFormat = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' });
const dayNumber = (at: Date) => Math.round(Date.parse(`${dayFormat.format(at)}T00:00:00Z`) / 864e5);
/** Días de calendario en España entre una fecha y ahora. Fecha ilegible = null; una del futuro cuenta como hoy. */
export function daysAgo(iso: string | null | undefined, now: Date): number | null {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? Math.max(0, dayNumber(now) - dayNumber(new Date(t))) : null;
}
/** El día de hace `ago` días, como fecha para `date()`. */
export const dayIso = (ago: number, now: Date): string => new Date((dayNumber(now) - ago) * 864e5 + 12 * 36e5).toISOString();

export const hasFilters = (filters: Filters) => Object.values(filters).some(Boolean);
export const matches = (row: Dims, filters: Filters) => (Object.keys(filters) as DimKey[]).every(key => !filters[key] || row[key] === filters[key]);
/** `back` = 0 el periodo elegido, 1 el inmediatamente anterior de la misma duración. */
export const inPeriod = (ago: number, days: number, back = 0) => ago >= back * days && ago < (back + 1) * days;

const RESPONDED = ['responded', 'interview', 'offer', 'rejected'];
const INTERVIEW = ['interview', 'offer'];
export type Outcome = { sent: number; responded: number; interviews: number; offers: number; rejected: number; silent: number; talking: number };
/** Entrevista incluye la oferta recibida: una oferta es una entrevista que salió bien. */
export function outcome(apps: Array<Pick<SentApp, 'st'>>): Outcome {
  const n = (list: readonly string[]) => apps.filter(app => list.includes(app.st)).length;
  const responded = n(RESPONDED);
  return { sent: apps.length, responded, interviews: n(INTERVIEW), offers: n(['offer']), rejected: n(['rejected']), silent: apps.length - responded, talking: n(['responded']) };
}
export const people = (apps: Array<Pick<SentApp, 'u'>>) => new Set(apps.map(app => app.u)).size;

export function countBy<T>(rows: T[], key: (row: T) => string): Array<[string, number]> {
  const out = new Map<string, number>();
  for (const row of rows) out.set(key(row), (out.get(key(row)) ?? 0) + 1);
  return [...out].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
}
/** Cuántas por día, de la más antigua a hoy. */
export const daily = (rows: Array<{ a: number }>, days: number): number[] => {
  const out = Array<number>(days).fill(0);
  for (const row of rows) if (row.a < days) out[days - 1 - row.a] += 1;
  return out;
};
/** Cuántas por semana (tramos de 7 días que terminan hoy), de la más antigua a esta. */
export const weekly = (rows: Array<{ a: number }>, weeks: number): number[] => {
  const out = Array<number>(weeks).fill(0);
  for (const row of rows) { const week = Math.floor(row.a / 7); if (week < weeks) out[weeks - 1 - week] += 1; }
  return out;
};

/** Vías que se pagan por búsqueda o resultado. Google Jobs también: se consulta a través de proveedores de pago. */
const PROVIDERS: Array<[RegExp, string]> = [[/^apify-/, 'Apify'], [/^brightdata-/, 'Bright Data'], [/^serpapi-/, 'SerpApi'], [/^rapidapi-/, 'RapidAPI'], [/^zenrows-/, 'ZenRows'], [/^scrapingbee-/, 'ScrapingBee']];
const NAMES: Record<string, string> = { 'google-jobs': 'Google Jobs', google: 'Google Jobs', infojobs: 'InfoJobs', linkedin: 'LinkedIn', jsearch: 'JSearch', 'ats-greenhouse': 'Greenhouse', company: 'Webs de empresas', tavily: 'Tavily' };
export function sourceInfo(source: string): { name: string; paid: boolean; via: string } {
  const provider = PROVIDERS.find(([test]) => test.test(source));
  const base = provider ? source.replace(provider[0], '') : source;
  const paid = Boolean(provider) || source === 'google-jobs' || source === 'tavily';
  return { name: NAMES[base] ?? base.charAt(0).toUpperCase() + base.slice(1).replace(/-/g, ' '), paid, via: paid ? `De pago${provider ? ` · ${provider[1]}` : ''}` : 'Gratis' };
}

export type CompareKey = 's' | DimKey;
export type Group = Outcome & { key: string; live: number };
/** Reparto por fuente o por campo: ofertas vivas ahora y qué pasó con las candidaturas del periodo. */
export function compare(by: CompareKey, offers: GoodOffer[], apps: SentApp[], extra: string[] = []): Group[] {
  const live = new Map(countBy(offers.filter(offer => offer.live), offer => String(offer[by] ?? DELETED)));
  const groups = new Map<string, SentApp[]>();
  for (const app of apps) { const key = String(app[by] ?? DELETED); groups.set(key, [...(groups.get(key) ?? []), app]); }
  const keys = new Set([...groups.keys(), ...live.keys(), ...extra]);
  return [...keys].map(key => ({ key, live: live.get(key) ?? 0, ...outcome(groups.get(key) ?? []) }))
    .sort((a, b) => (b.sent ? b.interviews / b.sent : -1) - (a.sent ? a.interviews / a.sent : -1) || b.sent - a.sent || b.live - a.live || a.key.localeCompare(b.key));
}

export const isSent = (status: string) => (SENT as readonly string[]).includes(status);
