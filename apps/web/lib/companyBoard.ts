import { daysAgo } from './insights';
import { isApprovedStatus } from './offerStates';
import type { AppStatus } from './applicationStages';
import type { CompanyWatch } from './companyWatchlist';

// Empresas: quién contrata closers y setters, venga de la fuente que venga. Cálculos puros; de las alumnas solo salen recuentos.
export const COMPANY_DAYS = 30;
export type CompanyOffer = { title: string; company: string | null; source: string; url: string; role: string | null; market: string | null; editorial_status: string; first_seen_at: string | null; expires_at: string | null };
export type CompanyApp = { offer_company: string | null; status: string; applied_at: string | null };
export type Watched = CompanyWatch & { live: number | null; approved: number | null; last_review: string | null; review_unknown?: boolean };
export type Hiring = {
  key: string; name: string;
  /** Puestos buenos distintos en 30 días: el mismo anuncio en tres portales cuenta una vez. */
  good: number; live: number; last: number | null; trend: number[]; roles: string[]; markets: string[];
  sources: Array<{ source: string; n: number }>; open: Array<{ title: string; url: string }>;
  /** `null` = no se pudieron leer las candidaturas. */
  sent: number | null; replied: number | null; watch: Watched | null;
};

const fold = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
const LEGAL = / (s l u|s l|s a u|s a|slu|sl|sau|sa|ltd|llc|inc|gmbh|com)$/;
/** «Salesland, S.L.», «Salesland» y «salesland.com» son la misma empresa. */
export function companyKey(name: string | null | undefined): string {
  let key = ` ${fold(name ?? '').replace(/[^a-z0-9]+/g, ' ').trim()}`;
  while (LEGAL.test(key)) key = key.replace(LEGAL, '');
  return key.trim();
}
const ANONYMOUS = /^(confidential|confidencial|empresa confidencial|confidential company|anonim[oa]|anonymous|no indicad[oa]|n a|unknown|empresa)$/;
const SENT = new Set<AppStatus>(['applied', 'responded', 'interview', 'offer', 'rejected']), REPLIED = new Set<AppStatus>(['responded', 'interview', 'offer', 'rejected']);

export function hiringCompanies(offers: CompanyOffer[], apps: CompanyApp[] | null, watched: Watched[], now: Date): Hiring[] {
  const byKey = new Map<string, { names: Map<string, number>; jobs: Map<string, CompanyOffer[]> }>();
  for (const offer of offers) {
    const key = companyKey(offer.company);
    if (!key || ANONYMOUS.test(key) || !isApprovedStatus(offer.editorial_status)) continue;
    const entry = byKey.get(key) ?? { names: new Map(), jobs: new Map() }; byKey.set(key, entry);
    const name = (offer.company as string).trim(), job = fold(offer.title).replace(/[^a-z0-9]+/g, ' ').trim();
    entry.names.set(name, (entry.names.get(name) ?? 0) + 1);
    const same = entry.jobs.get(job); if (same) same.push(offer); else entry.jobs.set(job, [offer]);
  }
  const answers = new Map<string, { sent: number; replied: number }>();
  for (const app of apps ?? []) {
    const key = companyKey(app.offer_company), status = app.status as AppStatus; if (!key || !SENT.has(status)) continue;
    const row = answers.get(key) ?? { sent: 0, replied: 0 }; row.sent += 1; if (REPLIED.has(status)) row.replied += 1; answers.set(key, row);
  }
  const alive = (offer: CompanyOffer) => Boolean(offer.expires_at) && Date.parse(offer.expires_at as string) > now.getTime();
  const rows: Hiring[] = [];
  for (const [key, { names, jobs }] of byKey) {
    const count = new Map<string, number>(), trend = Array.from({ length: COMPANY_DAYS }, () => 0), roles = new Set<string>(), markets = new Set<string>();
    let good = 0, live = 0, last: number | null = null; const open: Hiring['open'] = [];
    for (const copies of jobs.values()) {
      const days = copies.map(offer => daysAgo(offer.first_seen_at, now)).filter((n): n is number => n !== null), first = days.length ? Math.max(...days) : null, recent = days.length ? Math.min(...days) : null;
      if (recent !== null) last = last === null ? recent : Math.min(last, recent);
      if (recent !== null && recent < COMPANY_DAYS) { good += 1; const at = first !== null && first < COMPANY_DAYS ? first : recent; trend[COMPANY_DAYS - 1 - at] += 1; }
      const now_ = copies.find(alive); if (now_) { live += 1; open.push({ title: now_.title, url: now_.url }); }
      for (const source of new Set(copies.map(offer => offer.source))) count.set(source, (count.get(source) ?? 0) + 1);
      for (const offer of copies) { if (offer.role) roles.add(offer.role); if (offer.market) markets.add(offer.market); }
    }
    const reply = answers.get(key);
    rows.push({ key, name: [...names].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0], good, live, last, trend, roles: [...roles], markets: [...markets],
      sources: [...count].map(([source, n]) => ({ source, n })).sort((a, b) => b.n - a.n), open: open.slice(0, 6), sent: apps ? reply?.sent ?? 0 : null, replied: apps ? reply?.replied ?? 0 : null, watch: null });
  }
  // Las vigiladas se cruzan por nombre: sus ofertas suelen llegar por otros portales. Sin ofertas también salen, para que se vea el hueco.
  for (const watch of watched) {
    const keys = watch.name.split('·').map(companyKey), found = rows.find(row => keys.includes(row.key));
    if (found) found.watch = watch;
    else rows.push({ key: keys[0], name: watch.name, good: 0, live: 0, last: null, trend: [], roles: [], markets: [], sources: [], open: [], sent: apps ? answers.get(keys[0])?.sent ?? 0 : null, replied: apps ? answers.get(keys[0])?.replied ?? 0 : null, watch });
  }
  return rows;
}

export type CompanyView = 'abiertas' | 'repiten' | 'vigiladas' | '';
export type CompanySort = 'buenas' | 'reciente' | 'candidaturas';
export const inCompanyView = (row: Hiring, view: CompanyView) => view === '' || (view === 'abiertas' ? row.live > 0 : view === 'repiten' ? row.good > 1 : row.watch !== null);
export function sortCompanies(rows: Hiring[], sort: CompanySort): Hiring[] {
  const score = (row: Hiring) => sort === 'buenas' ? row.good : sort === 'reciente' ? -(row.last ?? 9999) : row.sent ?? -1;
  return [...rows].sort((a, b) => score(b) - score(a) || b.good - a.good || b.live - a.live || a.name.localeCompare(b.name, 'es'));
}
