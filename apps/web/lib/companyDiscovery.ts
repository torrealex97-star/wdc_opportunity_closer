// Portales de empresa nuevos, gratis (2026-12-26). Una empresa que ya publicó una oferta aprobada suele tener su propio portal de empleo; leerlo
// directamente da la oferta antes, completa y sin intermediario. No hace falta guardar nada aparte: cada empresa se comprueba una vez por
// semana y, si su portal da una oferta, la propia oferta (con `raw.ats` y `raw.board`) hace que se lea todos los días.
import { serviceRest } from './supabaseAuth';
import { ORG } from './external';

export const WINDOW_DAYS = 60;
/** Tope por día: 160 empresas × 6 sistemas caben en la mitad del reloj del colector. */
export const MAX_PER_DAY = 160;
/** Intermediarios: su portal no es el de quien contrata, o el nombre es de un tablón. */
const NOT_EMPLOYER = /\b(confidencial|empresa l[ií]der|an[oó]nim|linkedin|indeed|infojobs|jooble|talent\.com|jobleads|trabajos?\.(com|org)|no indicad|importante empresa)/i;
const LEGAL = /\b(s\.?\s?l\.?\s?u?|s\.?\s?a\.?\s?u?|s\.?\s?r\.?\s?l|s\.?\s?a\.?\s?s|s\. de r\.l\. de c\.v|inc|ltd|llc|gmbh|group|grupo)\b\.?/gi;

/** Nombres cortos con los que una empresa suele registrar su portal: «Acme Ventas S.L.» → acmeventas, acme-ventas. Sin nombre útil, ninguno. */
export function slugsOf(company: string): string[] {
  if (NOT_EMPLOYER.test(company)) return [];
  const words = company.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[|(–—].*$/, '').replace(LEGAL, ' ').replace(/[^a-z0-9]+/g, ' ').trim().split(' ').filter(Boolean);
  if (!words.length || words.length > 5) return [];
  return [...new Set([words.join(''), words.join('-')])].filter(s => s.length >= 3 && s.length <= 40 && !/^\d+$/.test(s));
}
/** Reparto estable entre los siete días de la semana, sin recordar nada. */
export const dayOf = (slug: string): number => { let h = 7; for (const c of slug) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % 7; };

type Row = { company: string | null; source: string; editorial_status: string; raw: { ats?: unknown; board?: unknown } | null };
export type Probe = { empresas: Array<{ name: string; slugs: string[] }>; portales: Array<{ ats: string; slug: string; name: string }>; total: number };

export function pick(rows: Row[], now = Date.now()): Probe {
  const portals = new Map<string, Probe['portales'][number]>(), companies = new Map<string, Probe['empresas'][number]>(), today = Math.floor(now / 86_400_000) % 7;
  for (const row of rows) {
    const ats = row.raw?.ats, board = row.raw?.board, name = (row.company ?? '').trim();
    if (row.source.startsWith('ats-') && typeof ats === 'string' && typeof board === 'string' && /^[\w.-]{2,60}$/.test(board)) portals.set(`${ats}:${board}`, { ats, slug: board, name: name || board });
    if (!['approved', 'published'].includes(row.editorial_status)) continue;
    const slugs = slugsOf(name); if (slugs.length && !companies.has(slugs[0])) companies.set(slugs[0], { name, slugs });
  }
  return { empresas: [...companies].filter(([slug]) => dayOf(slug) === today).slice(0, MAX_PER_DAY).map(([, c]) => c), portales: [...portals.values()], total: companies.size };
}

export async function companiesToProbe(now = Date.now()): Promise<Probe | null> {
  const since = encodeURIComponent(new Date(now - WINDOW_DAYS * 86_400_000).toISOString()), rows: Row[] = [];
  for (let offset = 0; offset < 8000; offset += 1000) {
    const response = await serviceRest(`external_offers?org_id=eq.${ORG}&first_seen_at=gte.${since}&or=(editorial_status.in.(approved,published),source.like.ats-*)&select=company,source,editorial_status,raw&order=id.asc&limit=1000&offset=${offset}`);
    if (!response.ok) return null;
    const page = await response.json() as Row[]; rows.push(...page); if (page.length < 1000) break;
  }
  return pick(rows, now);
}
