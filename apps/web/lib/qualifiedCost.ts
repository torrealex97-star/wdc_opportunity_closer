import { ORG } from './external';
import { CORE_ROLES } from './spendPlan';
import { pagedRest } from './supabaseAuth';
import { computeQualifiedCost, type QualifiedCost, type QualifiedCostActor, type QualifiedCostNote, type QualifiedCostOffer, type QualifiedCostRun } from './commandCenter';

// Lectura para el coste por oferta cualificada del Centro de mando (ventana elegida y el mismo tramo anterior).
// Cualificada = definición del embudo; gasto = todo lo registrado: Apify por actor y notas con coste (todos los proveedores,
// incluido el formato antiguo de respaldo SerpApi). Solo lectura; nada se estima ni se escribe.
export async function loadQualifiedCost(days: number, now = new Date()): Promise<QualifiedCost | null> {
  const since = encodeURIComponent(new Date(now.getTime() - 2 * days * 864e5).toISOString());
  const [offers, actors, runs, notes] = await Promise.all([
    pagedRest<QualifiedCostOffer>(`external_offers?org_id=eq.${ORG}&reviewed_at=gte.${since}&editorial_status=in.(approved,published)&role=in.(${CORE_ROLES.join(',')})&select=source,role,market,market_basis,editorial_status,reviewed_at`, 'id.asc'),
    pagedRest<QualifiedCostActor>(`apify_actors?org_id=eq.${ORG}&select=id,source`, 'id.asc'),
    pagedRest<QualifiedCostRun>(`apify_runs?org_id=eq.${ORG}&started_at=gte.${since}&select=cost_usd,started_at,actor_id`, 'id.asc'),
    pagedRest<QualifiedCostNote>(`external_ingest_runs?org_id=eq.${ORG}&created_at=gte.${since}&or=${encodeURIComponent('(note.like.*coste_usd*,note.like.*respaldo SerpApi*)')}&select=source,note,via,created_at`, 'id.asc'),
  ]);
  if (!offers) return null;
  // Una lectura de gasto que falla o se trunca deja el gasto en `null` (no una suma parcial que parezca completa).
  const spend = actors && runs && notes && !actors.truncated && !runs.truncated && !notes.truncated
    ? { actors: actors.rows, runs: runs.rows, notes: notes.rows } : null;
  return computeQualifiedCost({
    offers: offers.rows,
    actors: spend?.actors ?? null, runs: spend?.runs ?? null, notes: spend?.notes ?? null,
    now, days,
    truncated: offers.truncated || Boolean(actors?.truncated || runs?.truncated || notes?.truncated),
  });
}
