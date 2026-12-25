import { isHumanReviewer, listOffers, ORG, pausedSourcesStrict, type ExternalOffer } from './external';
import { declaredModality, studentOffer } from './externalSurface';
import { madridDay } from './madridWeek';
import { englishWords, marketFor, type Market } from './market';
import { scoreOpportunity, type Opp } from './matching';
import { assessOffer } from './offerRisk';
import { spanishWords } from './offerScore';
import { isApprovedStatus } from './offerStates';
import { offerTags, type PayModel } from './offerTags';
import { REVIEW_HINT, whyText } from './reviewReasons';
import { pagedRest } from './supabaseAuth';

// Bandeja: ¿apruebo esta oferta? Cada duda con su motivo, lo que cumple y con cuántas alumnas encaja. Solo lectura.
export type InboxCheck = { label: string; state: 'ok' | 'no' | 'unknown'; note?: string };
export type InboxOffer = {
  id: string; title: string; company: string | null; location: string | null; url: string; source: string; score: number;
  why: string; reason: string; hint: string | null; market: Market | null; pay: PayModel; salary: string | null; modality: string;
  posted_at: string | null; first_seen_at: string | null; text: string; ai: string | null;
  /** Alumnas con perfil que la verían y la tienen entre sus puestos. `null` = no se pudieron leer los perfiles. */
  fits: number | null;
  /** Por qué ninguna alumna llegaría a verla aunque se apruebe; `null` = la vería. */
  blocked: string | null;
  /** Sin texto no se enseña todavía, pero la pasada diaria lo vuelve a pedir: no está perdida. */
  waiting: boolean;
  checks: InboxCheck[];
};
export type InboxBoard = { offers: InboxOffer[]; truncated: boolean; profiles: number | null; today: { approved: number; discarded: number } | null };
export type InboxProfile = { consent_at: string | null; city: string | null; target_roles: string[] | null; languages: string[] | null };
export type InboxDecision = { editorial_status: string; reviewed_by: string | null; reviewed_at: string };

export const INBOX_LIMIT = 200;
const STALE_DAYS = 10;
const view = (bilingual: boolean) => ({ role: null, market: 'any', days: STALE_DAYS, include_bilingual: bilingual, starred_only: false });

export function inboxOffer(o: ExternalOffer, profiles: readonly InboxProfile[] | null, paused: ReadonlySet<string>, now = Date.now()): InboxOffer {
  const text = (o.description ?? '').trim(), words = `${o.title} ${text}`;
  const why = typeof o.auto_review?.why === 'string' ? o.auto_review.why : '';
  const posted = o.posted_at ? Date.parse(o.posted_at) : NaN, stale = Number.isFinite(posted) && now - posted >= STALE_DAYS * 86_400_000;
  const market = (o.market as Market | null | undefined) ?? marketFor(o).market, pay = offerTags(o).pay, risk = assessOffer(o);
  const spanish = studentOffer(o, view(false), now), any = spanish ?? studentOffer(o, view(true), now);
  const waiting = !text && !any && !!o.role && !stale;
  const blocked = paused.has(o.source) ? 'Su portal está en pausa.' : stale ? `Se publicó hace ${STALE_DAYS} días o más.` : !o.role ? 'El título no es de un puesto de ventas.' : !any && !waiting ? 'No está claro que sea para quien vende en español.' : null;
  const fits = profiles && profiles.filter(p => {
    const languages = p.languages ?? [], card = languages.includes('en') ? any : languages.includes('es') ? spanish : null;
    return p.consent_at && p.target_roles?.length && card && scoreOpportunity({ city: p.city ?? null, target_roles: p.target_roles, languages }, card as unknown as Opp, now);
  }).length;
  const es = spanishWords(words), en = englishWords(words);
  const checks: InboxCheck[] = [
    { label: 'Es un puesto de ventas', state: o.role ? 'ok' : 'no' },
    // Con solo el título no se juzga el idioma del anuncio.
    !text ? { label: 'Está en español', state: 'unknown', note: 'no trae texto' } : es >= 3 ? { label: 'Está en español', state: 'ok' } : { label: 'Está en español', state: 'no', note: en >= 5 ? 'está en inglés' : undefined },
    { label: 'Es para España o Latinoamérica', state: why === 'mercado_dudoso' || !market ? 'unknown' : 'ok', note: why === 'mercado_dudoso' || !market ? 'sin confirmar' : undefined },
    { label: 'Explica cómo se cobra', state: pay === 'no_indicado' ? 'unknown' : 'ok', note: pay === 'no_indicado' ? 'no lo dice' : undefined },
    { label: `Publicada hace menos de ${STALE_DAYS} días`, state: !Number.isFinite(posted) ? 'unknown' : stale ? 'no' : 'ok', note: Number.isFinite(posted) ? undefined : 'sin fecha' },
    !text ? { label: 'Sin señales de riesgo', state: 'unknown', note: 'no trae texto' } : risk.risk_level === 'SAFE' ? { label: 'Sin señales de riesgo', state: 'ok' } : { label: 'Sin señales de riesgo', state: 'no', note: risk.detected_flags.map(flag => flag.description).join(' · ') },
  ];
  const ai = (o.ai_review as { reasons?: unknown } | null | undefined)?.reasons;
  return {
    id: o.id!, title: o.title, company: o.company ?? null, location: o.location ?? null, url: o.url, source: o.source, score: o.score ?? 0,
    why, reason: whyText(why) ?? 'Sin motivo guardado', hint: REVIEW_HINT[why] ?? null, market, pay, salary: o.salary ?? null, modality: declaredModality(o),
    posted_at: o.posted_at ?? null, first_seen_at: o.first_seen_at ?? null, text: text.length > 1200 ? `${text.slice(0, 1200).trimEnd()}…` : text,
    ai: Array.isArray(ai) && typeof ai[0] === 'string' ? ai[0] : null, fits: blocked && fits !== null ? 0 : fits, blocked, waiting: waiting && !blocked, checks,
  };
}

/** Primero las que alguien verá, por alumnas con las que encajan; después las que esperan texto y al final las que ya no llegarían a nadie. */
export const inboxOrder = (a: InboxOffer, b: InboxOffer) => Number(!!a.blocked) - Number(!!b.blocked) || Number(a.waiting) - Number(b.waiting) || (b.fits ?? 0) - (a.fits ?? 0) || b.score - a.score || a.id.localeCompare(b.id);

/** Lo que han decidido personas hoy (hora de Madrid). Lo que cierran las reglas o la IA no cuenta. */
export function decidedToday(rows: readonly InboxDecision[], now = new Date()): { approved: number; discarded: number } {
  const today = rows.filter(row => isHumanReviewer(row.reviewed_by) && madridDay(row.reviewed_at) === madridDay(now));
  return { approved: today.filter(row => isApprovedStatus(row.editorial_status)).length, discarded: today.filter(row => row.editorial_status === 'withdrawn').length };
}

export async function loadInbox(now = new Date()): Promise<InboxBoard | null> {
  const since = encodeURIComponent(new Date(now.getTime() - 26 * 3_600_000).toISOString());
  const [rows, paused, profiles, decided] = await Promise.all([
    listOffers({ statuses: ['needs_review'], onlyLive: true, byScore: true, limit: INBOX_LIMIT + 1 }).catch(() => null), pausedSourcesStrict().catch(() => null),
    pagedRest<InboxProfile>(`student_profiles?org_id=eq.${ORG}&select=user_id,consent_at,city,target_roles,languages`, 'user_id.asc').catch(() => null),
    pagedRest<InboxDecision>(`external_offers?org_id=eq.${ORG}&reviewed_at=gte.${since}&editorial_status=in.(approved,published,withdrawn)&select=editorial_status,reviewed_by,reviewed_at`, 'id.asc').catch(() => null),
  ]);
  if (!rows || !paused) return null;
  const people = profiles && !profiles.truncated ? profiles.rows : null;
  return {
    offers: rows.slice(0, INBOX_LIMIT).map(row => inboxOffer(row, people, paused, now.getTime())).sort(inboxOrder), truncated: rows.length > INBOX_LIMIT,
    profiles: people && people.filter(p => p.consent_at && p.target_roles?.length).length, today: decided && !decided.truncated ? decidedToday(decided.rows, now) : null,
  };
}
