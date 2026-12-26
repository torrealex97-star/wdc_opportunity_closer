import { NextRequest } from 'next/server';
import { authenticate, originBlocked, withCookies } from '../../../../lib/adminAuth';
import { listActors } from '../../../../lib/apify';
import { PORTALS } from '../../../../lib/apifyCatalog';
import { tuneView } from '../../../../lib/autotuneView';
import { ORG, TUNE_LOG_SOURCE } from '../../../../lib/external';
import { serviceRest } from '../../../../lib/supabaseAuth';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Solo lectura: qué se ha ajustado sola la búsqueda en los últimos 14 repasos.
export async function GET(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  const [response, actors] = await Promise.all([serviceRest(`external_ingest_runs?org_id=eq.${ORG}&source=eq.${TUNE_LOG_SOURCE}&select=note,created_at&order=created_at.desc&limit=14`).catch(() => null), listActors()]);
  const rows = response?.ok ? await response.json().catch(() => null) : null;
  if (!Array.isArray(rows) || !actors) return Response.json({ detail: 'No se pudo leer qué ha cambiado la app.' }, { status: 503 });
  const active = PORTALS.filter(p => actors.some(a => a.source === p.source && a.schedule_daily)).map(p => ({ source: p.source, name: p.name }));
  return withCookies(Response.json(tuneView(rows, active), { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
