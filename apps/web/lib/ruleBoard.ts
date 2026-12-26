import { MIN_SCORE, judgeOffer } from './autoReview';
import { ORG } from './external';
import { isApprovedStatus } from './offerStates';
import { WHY_LABEL } from './reviewReasons';
import { pagedRest, serviceRest } from './supabaseAuth';

// «Recogida y reglas»: qué regla descarta demasiado. Sigue a las ofertas recogidas en el periodo por el orden en que las juzga
// `judgeOffer` y, de lo que descarta cada regla, vuelve a juzgar las mejores como si esa regla no existiera. Solo lectura.
type Row = { source: string; editorial_status: string; reviewed_by: string | null; auto_review: { why?: unknown } | null; first_seen_at: string; posted_at: string | null };
type Sampled = Parameters<typeof judgeOffer>[0] & { id: string; source: string; posted_at: string | null };
export type RuleExample = { id: string; title: string; company: string | null; source: string; score: number; url: string; good: boolean };
export type RuleLoss = {
  why: string; label: string; lost: number;
  /** De `looked` ofertas vivas con más puntuación, cuántas entrarían sin esta regla. `null` = esta regla no se puede poner a prueba así o no se pudo leer. */
  good: number | null; looked: number;
  /** Solo en «caducada»: ya tenían 10 días o más cuando se recogieron. */
  late: number; sources: Array<{ source: string; n: number }>; examples: RuleExample[] | null;
};
export type RuleBoard = { days: number; truncated: boolean; collected: number; approved: number; human: number; pending: number; other: number; sources: string[]; rules: RuleLoss[] };

/** Orden en que juzga `judgeOffer`: cada regla solo ve lo que dejaron pasar las anteriores. */
export const RULE_ORDER = ['no_es_oferta', 'vende_formacion', 'enlace_cerrado', 'caducada', 'sin_perfil', 'sin_mercado', 'comercial_sin_claridad', 'score_bajo', 'idioma_dudoso', 'ingles_sin_espanol'] as const;
export const SAMPLE = 60;
const SALES = /\b(closers?|setters?|high.?ticket|appointment.?sett\w*|ventas|vendedor\w*|sales|comercial(?:es)?|televenta)\b/i;

/** ¿Entraría sin esta regla? Se quita solo el dato que la dispara; las demás siguen mandando. */
export function passesWithout(why: string, row: Sampled): boolean | null {
  const approves = (change: Partial<Sampled>) => judgeOffer({ ...row, ...change }).decision === 'approve';
  if (why === 'caducada') return approves({ posted_at: null });
  if (why === 'sin_mercado') return approves({ market: 'LATAM', market_basis: 'ubicacion_latam' });
  // Quitar el mínimo de puntos lo aprobaría casi todo: cuenta solo lo que se quedó a 10 puntos o menos.
  if (why === 'score_bajo') return (row.score ?? 0) >= MIN_SCORE - 10 && approves({ score: 100 });
  if (why === 'comercial_sin_claridad') return approves({ role: 'closer' });
  if (why === 'ingles_sin_espanol') return approves({ market_basis: 'ubicacion_latam' });
  // Sin puesto reconocido no hay nada que volver a juzgar: la duda es si el título habla de ventas.
  if (why === 'sin_perfil') return SALES.test(row.title);
  return null; // un listado, un enlace cerrado o un anuncio en otro idioma no se salvan
}

export function computeRules(rows: readonly Row[], days: number, truncated = false): RuleBoard {
  const board: RuleBoard = { days, truncated, collected: rows.length, approved: 0, human: 0, pending: 0, other: 0, sources: [...new Set(rows.map(row => row.source))], rules: [] };
  const losses = new Map<string, { n: number; late: number; sources: Map<string, number> }>();
  for (const row of rows) {
    const why = typeof row.auto_review?.why === 'string' ? row.auto_review.why : null;
    if (isApprovedStatus(row.editorial_status)) board.approved++;
    else if (row.editorial_status === 'needs_review') board.human++;
    else if (row.editorial_status !== 'withdrawn') board.pending++;
    // Retirada a mano o que cumplía y se cerró después: no la perdió ninguna regla.
    else if (row.reviewed_by !== 'auto-retira' || !why || why.startsWith('cumple_')) board.other++;
    else {
      const loss = losses.get(why) ?? { n: 0, late: 0, sources: new Map<string, number>() };
      loss.n++; loss.sources.set(row.source, (loss.sources.get(row.source) ?? 0) + 1);
      if (why === 'caducada' && row.posted_at && Date.parse(row.first_seen_at) - Date.parse(row.posted_at) >= 10 * 86_400_000) loss.late++;
      losses.set(why, loss);
    }
  }
  const at = (why: string) => { const i = (RULE_ORDER as readonly string[]).indexOf(why); return i < 0 ? RULE_ORDER.length : i; };
  board.rules = [...losses].sort((a, b) => at(a[0]) - at(b[0]) || b[1].n - a[1].n).map(([why, loss]) => ({
    why, label: WHY_LABEL[why] ?? why, lost: loss.n, good: null, looked: 0, late: loss.late, examples: null,
    sources: [...loss.sources].map(([source, n]) => ({ source, n })).sort((a, b) => b.n - a.n || a.source.localeCompare(b.source)).slice(0, 5),
  }));
  return board;
}

export function withSample(rule: RuleLoss, rows: readonly Sampled[] | null): RuleLoss {
  if (!rows) return rule;
  const judged = rows.map(row => ({ row, good: passesWithout(rule.why, row) }));
  const testable = !judged.length || judged.some(item => item.good !== null);
  return {
    ...rule, looked: rows.length, good: testable ? judged.filter(item => item.good).length : null,
    examples: judged.sort((a, b) => Number(b.good) - Number(a.good)).slice(0, 6).map(({ row, good }) => ({ id: row.id, title: row.title, company: row.company ?? null, source: row.source, score: row.score ?? 0, url: row.url, good: good === true })),
  };
}

export async function loadRuleBoard(days: number, source = '', now = new Date()): Promise<RuleBoard | null> {
  const since = encodeURIComponent(new Date(now.getTime() - days * 86_400_000).toISOString());
  const from = `external_offers?org_id=eq.${ORG}&first_seen_at=gte.${since}${source ? `&source=eq.${encodeURIComponent(source)}` : ''}`;
  const page = await pagedRest<Row>(`${from}&select=source,editorial_status,reviewed_by,auto_review,first_seen_at,posted_at`, 'id.asc', 20_000);
  if (!page) return null;
  const board = computeRules(page.rows, days, page.truncated);
  // Los textos pesan: solo se leen las mejores vivas de cada regla, y una lectura caída deja esa regla sin ejemplos, no en cero.
  board.rules = await Promise.all(board.rules.map(async rule => {
    const response = await serviceRest(`${from}&editorial_status=eq.withdrawn&reviewed_by=eq.auto-retira&auto_review->>why=eq.${encodeURIComponent(rule.why)}&expires_at=gt.${encodeURIComponent(now.toISOString())}&select=id,source,title,company,description,location,salary,role,score,spain,verified_result,market,market_basis,red_flags,url,posted_at&order=score.desc,id.asc&limit=${SAMPLE}`).catch(() => null);
    const rows = response?.ok ? await response.json().catch(() => null) : null;
    return withSample(rule, Array.isArray(rows) ? rows as Sampled[] : null);
  }));
  return board;
}
