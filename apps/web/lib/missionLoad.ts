import { ORG } from './external';
import { pagedRest } from './supabaseAuth';
import { computeMission, MISSION_ROLES, type Mission, type MOffer, type MNew, type MRun, type MActor, type MIngest } from './missionMetrics';

// Lectura (SOLO LECTURA) de lo que `computeMission` necesita: 14 días de ofertas, ejecuciones, buscadores e ingestas. Cada lectura que
// falla llega como `null` y la métrica correspondiente sale «—» con su causa; nunca se rellena con ceros.
export async function loadMission(now = new Date()): Promise<Mission> {
  const since = encodeURIComponent(new Date(now.getTime() - 14 * 864e5).toISOString());
  const roles = MISSION_ROLES.join(',');
  const RUN_FIELDS = 'actor_id,cost_usd,started_at,status,harvested';
  const [offers, news, runsNew, actors, ingests] = await Promise.all([
    pagedRest<MOffer>(`external_offers?org_id=eq.${ORG}&role=in.(${roles})&editorial_status=in.(approved,published)&first_seen_at=gte.${since}&select=source,role,editorial_status,first_seen_at,posted_at,title,location,description,remote,language`, 'id.asc'),
    pagedRest<MNew>(`external_offers?org_id=eq.${ORG}&first_seen_at=gte.${since}&select=source,first_seen_at`, 'id.asc'),
    // Con las columnas de memoria (migración 20261129); si aún no existieran, se lee sin ellas y los términos quedan vacíos.
    pagedRest<MRun>(`apify_runs?org_id=eq.${ORG}&started_at=gte.${since}&select=${RUN_FIELDS},query,window_hours,items_new`, 'id.asc'),
    pagedRest<MActor>(`apify_actors?org_id=eq.${ORG}&select=id,source`, 'id.asc'),
    pagedRest<MIngest>(`external_ingest_runs?org_id=eq.${ORG}&created_at=gte.${since}&select=source,received,created_at,note`, 'id.asc'),
  ]);
  const runs = runsNew ?? await pagedRest<MRun>(`apify_runs?org_id=eq.${ORG}&started_at=gte.${since}&select=${RUN_FIELDS}`, 'id.asc');
  return computeMission({ now, offers: offers?.rows ?? null, news: news?.rows ?? null, runs: runs?.rows ?? null, actors: actors?.rows ?? null, ingests: ingests?.rows ?? null });
}
