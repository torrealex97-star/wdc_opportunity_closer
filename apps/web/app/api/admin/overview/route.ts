import type { NextRequest } from 'next/server';
import { authenticate, withCookies } from '../../../../lib/adminAuth';
import { authHealthy, listAdmins } from '../../../../lib/supabaseAuth';
import { listConnections, PROVIDERS } from '../../../../lib/integrations';
import { countsByStatus, pausedSources, statsBySource } from '../../../../lib/external';
import { ENGINE_STATUS_TEXT, engineBase, engineGet, type EngineStatus } from '../../../../lib/engineHealth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Panel «Fuentes y conexiones»: estado real de cada fuente del motor y de cada conexión. Solo lectura.
// Nunca devuelve valores de variables de entorno, solo si existen.
type Check = { id: string; name: string; status: 'ok' | 'error' | 'not_configured'; detail: string; ms?: number };

async function timed(fn: () => Promise<{ ok: boolean; detail: string }>): Promise<{ ok: boolean; detail: string; ms: number }> {
  const t0 = Date.now();
  try { return { ...(await fn()), ms: Date.now() - t0 }; } catch { return { ok: false, detail: 'Sin respuesta', ms: Date.now() - t0 }; }
}

// Un motor PUBLICADO y en pausa por cuota de plataforma no es lo mismo que un motor caído: el primero
// responde 429 con texto plano («This site has reached its hosting allowance») y se reactiva solo cuando la
// cuota del mes se reinicia; el segundo es un fallo que hay que mirar. El operador tiene que poder
// distinguirlos desde el panel, sin abrir registros. La clasificación y los textos viven en
// `lib/engineHealth.ts`, que es también la sonda del aviso automático: aquí no hay una segunda copia.
type StatusPayload = { catalog_active?: number; raw_items?: number; raw_items_by_route?: { collection?: number; verification?: number } | null; latest_run?: { day: string; status: string; completed_at: string | null } | null; write_allowance?: unknown; subrequests?: unknown };
type FunnelPayload = { totales?: { elegible?: number | null; fuentes_gratis?: unknown }; sources?: Array<Record<string, unknown>> };
type AuditPayload = { day?: string; slugs?: Array<Record<string, unknown>> };

// Se reenvía solo lo que el panel pinta (sin secretos ni textos internos de más); cada número se valida aquí
// para que un payload parcial sea `null` y no un cero inventado en el navegador.
const numOrNull = (value: unknown): number | null => typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
function allowancePayload(raw: unknown) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!o) return null;
  const cfg = o.config && typeof o.config === 'object' && !Array.isArray(o.config) ? o.config as Record<string, unknown> : null;
  return {
    available: typeof o.available === 'boolean' ? o.available : null,
    ok: typeof o.ok === 'boolean' ? o.ok : null,
    reason: typeof o.reason === 'string' ? o.reason : null,
    month_writes: numOrNull(o.month_writes), day_writes: numOrNull(o.day_writes), day_max: numOrNull(o.day_max), max: numOrNull(o.max),
    note: typeof o.note === 'string' ? o.note : null,
    config: cfg ? { month: numOrNull(cfg.month), ratio: numOrNull(cfg.ratio) } : null,
  };
}
function subrequestsPayload(raw: unknown) {
  const o = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw as Record<string, unknown> : null;
  if (!o) return null;
  return {
    reserve: numOrNull(o.reserve), budget: numOrNull(o.budget), fetch_cost: numOrNull(o.fetch_cost),
    deferred: Array.isArray(o.deferred) ? o.deferred.filter((x): x is string => typeof x === 'string') : null,
  };
}

export async function GET(request: NextRequest) {
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const engine = engineBase();
  const env = (name: string) => Boolean(process.env[name]);

  // La sonda de estado va primero: `/api/funnel` lee el catálogo entero y, si se piden los tres a la vez
  // sobre la misma ventana de 10 s de D1, la lectura del estado puede recibir `overloaded` y el panel
  // decir «El motor no responde» aunque el motor esté bien. Después, embudo y audit sí van juntos.
  const probeStatus = engine ? await engineGet<StatusPayload>(`${engine}/api/status`) : null;
  const [probeFunnel, probeAudit, authOk, admins, saved, extStats, extCounts, extPaused] = await Promise.all([
    engine ? engineGet<FunnelPayload>(`${engine}/api/funnel`) : null,
    engine ? engineGet<AuditPayload>(`${engine}/api/audit`) : null,
    timed(async () => ({ ok: await authHealthy(), detail: 'Supabase Auth (login y recuperación)' })),
    listAdmins(),
    listConnections(),
    statsBySource(),
    countsByStatus(),
    pausedSources(),
  ]);
  const status = probeStatus?.ok ? probeStatus.data : null;
  const funnel = probeFunnel?.ok ? probeFunnel.data : null;
  const audit = probeAudit?.ok ? probeAudit.data : null;
  // La causa que se declara es la primera llamada que falló; una pausa (429) no se cuenta como caída.
  const firstBad = [probeStatus, probeFunnel, probeAudit].find(result => result && !result.ok) ?? null;
  const engineReason: EngineStatus | null = engine ? (firstBad?.reason ?? null) : null;

  const connections: Check[] = [
    engine
      ? { id: 'engine', name: 'Motor cloud (Worker + D1)', status: status ? 'ok' : 'error', detail: status ? `${status.catalog_active} ofertas activas · ${status.raw_items_by_route?.collection ?? '—'} anuncios recogidos · ${status.raw_items_by_route?.verification ?? '—'} evidencias de verificación` : ENGINE_STATUS_TEXT[firstBad?.reason ?? 'down'] }
      : { id: 'engine', name: 'Motor cloud (Worker + D1)', status: 'not_configured', detail: 'Falta CAREER_ENGINE_URL' },
    { id: 'supabase-auth', name: 'Supabase Auth', status: authOk.ok ? 'ok' : 'error', detail: authOk.ok ? authOk.detail : 'No responde', ms: authOk.ms },
    { id: 'supabase-db', name: 'Supabase · lista de operadores', status: admins ? 'ok' : 'error', detail: admins ? `${admins.length} usuario(s) con acceso` : 'No se pudo leer (¿service role?)' },
    { id: 'admin-token', name: 'Token admin del motor', status: env('CAREER_ADMIN_TOKEN') ? 'ok' : 'not_configured', detail: env('CAREER_ADMIN_TOKEN') ? 'Presente en el servidor' : 'Falta CAREER_ADMIN_TOKEN' },
  ];
  // Proveedores externos: estado de la clave guardada y de su última prueba. Las claves las leen las recolecciones
  // de la web (colectores, Google Jobs, IA y avisos); el motor cloud no lee estas claves. «Guardada» no implica
  // que se esté consumiendo crédito: el gasto empieza cuando corre una recolección, y eso se ve en el marcador.
  const paid: Check[] = Object.entries(PROVIDERS).map(([id, spec]) => {
    const row = saved?.find(r => r.provider === id);
    if (!row) return { id, name: spec.name, status: 'not_configured', detail: 'Sin clave guardada (pestaña APIs)' };
    return { id, name: spec.name, status: row.last_test_ok === false ? 'error' : 'ok',
      detail: `Clave …${row.last4} guardada · ${row.last_test_ok == null ? 'sin probar' : row.last_test_detail ?? ''} · la usan las recolecciones de la web` };
  });

  const sources = Array.isArray(funnel?.sources) ? funnel.sources : [];
  return withCookies(Response.json({
    generated_at: new Date().toISOString(),
    engine_reason: engineReason,
    engine_http_status: engine ? (firstBad?.http_status ?? null) : null,
    engine: status ? {
      catalog_active: status.catalog_active, raw_items: status.raw_items,
      // Los anuncios recogidos y la evidencia de verificación viven en `raw_items` y no son lo mismo:
      // se pasan separados. `null` = el motor todavía no publica el desglose (build anterior), que no es
      // lo mismo que un cero medido.
      raw_items_by_route: status.raw_items_by_route
        ? { collection: typeof status.raw_items_by_route.collection === 'number' ? status.raw_items_by_route.collection : null,
            verification: typeof status.raw_items_by_route.verification === 'number' ? status.raw_items_by_route.verification : null }
        : null,
      last_run: status.latest_run ? { day: status.latest_run.day, status: status.latest_run.status, completed_at: status.latest_run.completed_at } : null,
      write_allowance: allowancePayload(status.write_allowance),
      subrequests: subrequestsPayload(status.subrequests),
    } : null,
    // Objetivo del propietario: más del 80 % de las gratuitas dando ofertas. El motor ya lo calcula con la
    // cobertura completa; el panel lo pinta tal cual y declara el hueco cuando falta (nunca 0).
    free_sources: funnel?.totales?.fuentes_gratis ?? null,
    sources: sources.map((s: Record<string, unknown>) => ({ code: s.code, name: s.name, run_status: s.run_status ?? null, fetched: s.revisadas ?? null, catalog: s.catalogo ?? 0, eligible: s.elegible ?? 0, selected: s.seleccionada ?? 0, roles: s.roles ?? {}, warning: s.fuente ?? null,
      // Rescate de idioma (título ES + cuerpo EN) de la última pasada y su serie por run. `null` =
      // el motor no lo publica (build anterior) o esa pasada no midió: el panel pinta «—» con la causa.
      idioma: typeof s.idioma === 'number' && Number.isFinite(s.idioma) && s.idioma >= 0 ? s.idioma : null,
      idioma_runs: Array.isArray(s.idioma_runs) ? s.idioma_runs : null })),
    pool: { eligible: funnel?.totales?.elegible ?? null, by_role: sources.reduce((acc: Record<string, number>, s: { roles?: Record<string, number> }) => { for (const [k, n] of Object.entries(s.roles ?? {})) acc[k] = (acc[k] ?? 0) + Number(n); return acc; }, {}) },
    // Recuentos exactos por estado (count=exact, solo ofertas vivas): antes se leían 500 filas y su longitud se
    // presentaba como total, así que por encima de 500 el panel decía «500 pendientes» aunque hubiera miles.
    external: { sources: extStats ?? [], counts: extCounts ?? null, pending: extCounts?.draft ?? 0, exceptions: extCounts?.needs_review ?? 0, paused: [...extPaused] },
    audit: audit && Array.isArray(audit.slugs) ? { day: audit.day, slugs: audit.slugs.map((s: Record<string, unknown>) => ({ source: s.source, slug: s.slug, status: s.status, http_status: s.http_status, canonical_url: s.canonical_url ?? null })) } : null,
    connections, paid,
  }, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
