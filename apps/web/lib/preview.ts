import { engineFetch } from './engineTransport';
import { pausedSourcesStrict, type ExternalOffer } from './external';
import { approvedOffers, declaredModality, mergeStudentSearch, studentVerdict, type toOpportunity, visibleToStudent, type HiddenReason } from './externalSurface';
import { scoreOpportunity, type Opp } from './matching';
import { ROLE_LABELS, roleFromTitle, type RoleFamily } from './vocabulary';
import { displayTitle, payText } from './offerText';

// Probar ofertas: ¿qué ve una alumna con este perfil, y por qué no ve el resto? Usa la misma puerta que su app (`studentVerdict`). Solo lectura.
export type PreviewProfile = { roles: RoleFamily[]; english: boolean; city: string; market: 'any' | 'ES' | 'LATAM' | 'US'; modality: 'any' | 'remote' | 'hybrid' | 'onsite'; days: number };
export type PreviewReason = HiddenReason | 'pausada' | 'repetida';
/** La ficha tal cual la recibe la app de alumnas, con el anuncio recortado y por qué encaja. */
export type PreviewCard = ReturnType<typeof toOpportunity> & { score: number; reasons: string[] };
export type PreviewBrief = { id: string; title: string; company: string | null; url: string; location: string | null; modality: string | null; pay: string | null; published_at: string | null; text: string };
export type PreviewHidden = { reason: PreviewReason; label: string; total: number; sample: PreviewBrief[] };
export type PreviewBoard = { seen: PreviewCard[]; hidden: PreviewHidden[]; total: number; engine: boolean };

export const HIDDEN_SAMPLE = 50;
export const PREVIEW_DAYS = [1, 3, 7, 10] as const;
export const HIDDEN_LABEL: Record<PreviewReason, string> = {
  otro_puesto: 'Es de otro puesto', otro_mercado: 'Es de otro mercado', vieja: 'Publicada hace demasiado', solo_ingles: 'Solo en inglés', idioma: 'En otro idioma o sin confirmar',
  modalidad: 'Otra modalidad', prospeccion: 'Otra forma de vender', sin_puesto: 'El título no es de ventas', pausada: 'Su portal está en pausa', repetida: 'Repetida en otro portal',
};

type EngineItem = Opp & { source_name?: string; caution?: unknown };
type Card = EngineItem & { caution?: unknown };

const cut = (text: string, max: number) => { const clean = text.trim(); return clean.length > max ? `${clean.slice(0, max).trimEnd()}…` : clean; };
const brief = (o: ExternalOffer): PreviewBrief => ({ id: o.id!, title: displayTitle(o.title, 'Puesto no indicado'), company: o.company ?? null, url: o.url, location: o.location ?? null, modality: declaredModality(o), pay: payText(o.salary), published_at: o.posted_at ?? null, text: o.description ?? '' });

export function readProfile(params: URLSearchParams): PreviewProfile {
  const one = <T extends string>(key: string, options: readonly T[], fallback: T) => options.find(o => o === params.get(key)) ?? fallback;
  return {
    roles: [...new Set((params.get('roles') ?? '').split(','))].filter((role): role is RoleFamily => Object.hasOwn(ROLE_LABELS, role)),
    english: params.get('english') === '1', city: (params.get('city') ?? '').trim().slice(0, 80),
    market: one('market', ['any', 'ES', 'LATAM', 'US'] as const, 'any'), modality: one('modality', ['any', 'remote', 'hybrid', 'onsite'] as const, 'any'),
    days: PREVIEW_DAYS.find(d => String(d) === params.get('days')) ?? 10,
  };
}
export const previewQuery = (p: PreviewProfile) => ({ role: null, market: p.market, days: p.days, include_bilingual: p.english, starred_only: false, modality: p.modality, sales_motion: 'any' as const });

export function previewBoard(rows: ExternalOffer[], paused: ReadonlySet<string>, engine: EngineItem[] | null, p: PreviewProfile, now = Date.now()): PreviewBoard {
  const query = previewQuery(p), wants = (role: string | null) => !p.roles.length || p.roles.includes(role as RoleFamily);
  const out = new Map<PreviewReason, PreviewHidden>();
  const hide = (o: PreviewBrief, reason: PreviewReason) => {
    const row = out.get(reason) ?? { reason, label: HIDDEN_LABEL[reason], total: 0, sample: [] }; row.total += 1;
    if (row.sample.length < HIDDEN_SAMPLE) row.sample.push({ ...o, text: cut(o.text, 220) });
    out.set(reason, row);
  };
  const passed: ExternalOffer[] = [];
  for (const o of rows) {
    const role = roleFromTitle(o.title), verdict = paused.has(o.source) ? 'pausada' : role && !wants(role) ? 'otro_puesto' : studentVerdict(o, query, now);
    if (typeof verdict === 'string') hide(brief(o), verdict); else passed.push(o);
  }
  const cards = visibleToStudent(passed, query, now) as unknown as Array<{ o: ExternalOffer; card: Card }>, kept = new Set(cards.map(row => row.o));
  for (const o of passed) if (!kept.has(o)) hide(brief(o), 'repetida');
  for (const item of engine ?? []) if (!wants(item.role)) hide({ id: item.id, title: displayTitle(item.original_title, 'Puesto no indicado'), company: item.company, url: item.source_url, location: item.location, modality: item.modality, pay: payText(item.compensation), published_at: item.published_at, text: item.description ?? '' }, 'otro_puesto');
  const mine = (engine ?? []).filter(item => wants(item.role)), merged = new Set(mergeStudentSearch(mine, cards.map(row => row.card)));
  for (const { o, card } of cards) if (!merged.has(card)) hide(brief(o), 'repetida');
  const profile = { city: p.city || null, target_roles: p.roles, languages: p.english ? ['es', 'en'] : ['es'] };
  const seen = [...merged].flatMap(card => {
    const match = scoreOpportunity(profile, card, now);
    return match ? [{ ...(card as unknown as PreviewCard), description: cut(card.description ?? '', 700), score: match.score, reasons: match.reasons }] : [];
  }).sort((a, b) => b.score - a.score || (Date.parse(b.published_at ?? '') || 0) - (Date.parse(a.published_at ?? '') || 0) || a.original_title.localeCompare(b.original_title, 'es'));
  const hidden = [...out.values()].sort((a, b) => b.total - a.total);
  return { seen, hidden, total: seen.length + hidden.reduce((n, row) => n + row.total, 0), engine: engine !== null };
}

// Cambiar el perfil no vuelve a leer el catálogo entero: se guarda un minuto en memoria. «Actualizar» lo salta.
let memo: { at: number; rows: ExternalOffer[]; paused: ReadonlySet<string> } | null = null;
const MEMO_MS = 60_000;

async function engineVisible(p: PreviewProfile): Promise<EngineItem[] | null> {
  const engine = process.env.CAREER_ENGINE_URL;
  if (!engine) return null;
  try {
    const response = await engineFetch(`${engine}/v1/opportunities/search`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...previewQuery(p), include_extra_roles: true }), cache: 'no-store', signal: AbortSignal.timeout(15_000) });
    if (!response.ok) return null;
    const body = await response.json() as { items?: EngineItem[] };
    return Array.isArray(body.items) ? body.items : null;
  } catch { return null; }
}

/** `null` = no se pudo leer el catálogo: no se enseña una lista parcial como si fuera entera. */
export async function loadPreview(p: PreviewProfile, fresh = false, now = Date.now()): Promise<PreviewBoard | null> {
  const catalog = async () => {
    if (!fresh && memo && now - memo.at < MEMO_MS) return memo;
    const [rows, paused] = await Promise.all([approvedOffers().catch(() => null), pausedSourcesStrict().catch(() => null)]);
    return rows && paused ? memo = { at: now, rows, paused } : null;
  };
  const [data, engine] = await Promise.all([catalog(), engineVisible(p)]);
  return data && previewBoard(data.rows, data.paused, engine, p, now);
}
