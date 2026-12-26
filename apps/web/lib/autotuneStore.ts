import { listActors, SWEEP_BY, type ActorRow } from './apify';
import { ensureRows, recipesOf, isRetired } from './apifyAuto';
import { PORTALS, queriesFor } from './apifyCatalog';
import { normalizeActor } from './apifyStore';
import { buildPlan, usablePlan, wronglyRetired, WINDOW_DAYS, type TuneOffer, type TunePlan, type TuneRun } from './autotune';
import { ORG, TUNE_LOG_SOURCE } from './external';
import { rotationTermsForSource } from './searchBank';
import { CORE_ROLE_FILTER } from './spendPlan';
import { pagedRest, serviceRest } from './supabaseAuth';

// Lectura y guardado de la automejora. El plan se guarda como UNA fila nueva por pasada en `external_ingest_runs` (fuente «autotune»): queda
// el historial completo de cambios y no hace falta ninguna tabla nueva.
type RawRun = { actor_id: string; query: string | null; started_at: string; status: string; cost_usd: number | null; items_total: number | null; error: string | null; started_by: string | null };

export async function loadPlan(): Promise<TunePlan | null> {
  const r = await serviceRest(`external_ingest_runs?org_id=eq.${ORG}&source=eq.${TUNE_LOG_SOURCE}&select=note&order=created_at.desc&limit=1`).catch(() => null);
  const rows = r?.ok ? await r.json().catch(() => null) : null;
  try { const plan = Array.isArray(rows) && typeof rows[0]?.note === 'string' ? JSON.parse(rows[0].note) : null; return plan?.v === 1 ? plan as TunePlan : null; } catch { return null; }
}
/** El que manda en la búsqueda: el último, si es reciente. Un fallo de lectura es «sin plan» (reparto de siempre), nunca un error. */
export const activePlan = async (now = Date.now()) => usablePlan(await loadPlan().catch(() => null), now);

export async function savePlan(plan: TunePlan): Promise<boolean> {
  const r = await serviceRest('external_ingest_runs', { method: 'POST', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ org_id: ORG, source: TUNE_LOG_SOURCE, via: 'cron', received: 0, accepted: 0, rejected: 0, note: JSON.stringify(plan) }) }).catch(() => null);
  return Boolean(r?.ok);
}

/** Ejecuciones y ofertas aprobadas de los roles que cuentan, de 30 días. `null` si algo no se pudo leer entero: con datos a medias no se decide. */
export async function loadEvidence(now = Date.now()): Promise<{ runs: TuneRun[]; offers: TuneOffer[]; actors: ActorRow[] } | null> {
  const since = encodeURIComponent(new Date(now - WINDOW_DAYS * 86_400_000).toISOString());
  const [actors, runs, offers] = await Promise.all([
    listActors(),
    pagedRest<RawRun>(`apify_runs?org_id=eq.${ORG}&started_at=gte.${since}&select=actor_id,query,started_at,status,cost_usd,items_total,error,started_by`, 'id.asc'),
    pagedRest<TuneOffer>(`external_offers?org_id=eq.${ORG}&source=like.apify-*&editorial_status=in.(approved,published)&${CORE_ROLE_FILTER}&first_seen_at=gte.${since}&select=source,first_seen_at,query:raw->>query`, 'id.asc'),
  ]);
  if (!actors || !runs || !offers || runs.truncated || offers.truncated) return null;
  const byId = new Map(actors.map(a => [a.id, a]));
  return { actors, offers: offers.rows.map(o => ({ ...o, query: o.query ?? null })), runs: runs.rows.flatMap(r => {
    const a = byId.get(r.actor_id);
    return a ? [{ source: a.source, actor: a.actor, query: r.query, started_at: r.started_at, status: r.status, cost_usd: r.cost_usd, items_total: r.items_total, error: r.error, sweep: r.started_by === SWEEP_BY }] : [];
  }) };
}

/** Repasa los datos, reactiva lo retirado por error, decide y guarda. */
export async function tune(evidence: NonNullable<Awaited<ReturnType<typeof loadEvidence>>>, previous: TunePlan | null, now = Date.now()): Promise<{ plan: TunePlan; saved: boolean }> {
  const { actors, runs, offers } = evidence;
  const names = Object.fromEntries(PORTALS.map(p => [p.source, p.name]));
  const revived: string[] = [], log: string[] = [];
  for (const row of actors.filter(isRetired)) {
    const id = `${row.source}|${normalizeActor(row.actor)}`;
    if (previous?.revived?.includes(id) || !wronglyRetired(runs.filter(r => r.source === row.source && normalizeActor(r.actor) === normalizeActor(row.actor)))) continue;
    const r = await serviceRest(`apify_actors?org_id=eq.${ORG}&id=eq.${row.id}`, { method: 'PATCH', headers: { Prefer: 'return=minimal' }, body: JSON.stringify({ status: 'pending_validation' }) }).catch(() => null);
    if (!r?.ok) continue;
    row.status = 'pending_validation'; revived.push(id);
    log.push(`${names[row.source] ?? row.source}: vuelve a estar disponible ${row.actor}. Se había retirado porque la cuenta se quedó sin saldo, no por fallar.`);
  }
  const portals = PORTALS.map(p => ({ p, rows: actors.filter(a => a.source === p.source) })).filter(x => x.rows.length).map(({ p, rows }) => {
    const terms = queriesFor(p);
    // Sin término propio (Facebook, Skool…) no hay nada que rotar: se busca por direcciones.
    return { id: p.id, source: p.source, terms, extra: terms.length ? rotationTermsForSource(p.source) : [], actors: recipesOf(p, rows).map(r => r.actor), daily: rows.some(a => a.schedule_daily) };
  });
  const plan = buildPlan({ runs, offers, portals, previous, now, names });
  plan.revived = [...(previous?.revived ?? []), ...revived]; plan.log.unshift(...log);
  return { plan, saved: await savePlan(plan) };
}

/** Las filas de los buscadores del barrido, creándolas si faltan. */
export async function sweepRows(sources: string[]): Promise<ActorRow[]> {
  const out: ActorRow[] = [];
  for (const source of sources) { const p = PORTALS.find(x => x.source === source); if (p) out.push(...await ensureRows(p, 'cron')); }
  return out;
}
