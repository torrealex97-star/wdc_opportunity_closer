import { NextRequest } from 'next/server';
import { authenticate, originBlocked, withCookies } from '../../../../lib/adminAuth';
import { providersWith } from '../../../../lib/voiceProvider';
import { VOICE_CONSENT_VERSION } from '../../../../lib/voice';
import { effectiveVoiceSettings, readVoiceSettingsState } from '../../../../lib/voiceSettings';
import { monthSummary } from '../../../../lib/voiceUsage';
import { currentCascade } from '../../../../lib/voiceEvents';
import { getSecret, listConnections } from '../../../../lib/integrations';
import { ORG } from '../../../../lib/external';
import { serviceRest } from '../../../../lib/supabaseAuth';
import { CALL_PROVIDER, WINDOW_DAYS, voiceBoard, type SessionRow, type UsageRow } from '../../../../lib/voiceBoard';
import { voicePlan } from '../../../../lib/voiceElevenlabs';
import { workerConfigured } from '../../../../lib/voiceWorker';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Sección «Voz» del panel (solo lectura): topes, cascada de proveedores (el más barato con clave y sano), gasto por proveedor, incidencias y
// el estado del servicio de voz. Los datos sin leer salen `null` (nunca un 0 inventado). Las claves se guardan en APIs; aquí no se muestran.
async function rows<T>(path: string): Promise<T[] | null> {
  const response = await serviceRest(path).catch(() => null), data = response?.ok ? await response.json().catch(() => null) : null;
  return Array.isArray(data) ? data as T[] : null;
}
export async function GET(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  // 31 días cubren el mes en curso y la ventana de 30.
  const since = new Date(Date.now() - (WINDOW_DAYS + 1) * 864e5).toISOString().slice(0, 10);
  const [month, cascade, stored, usage, sessions, consents, keys, plan] = await Promise.all([
    monthSummary(), currentCascade(), readVoiceSettingsState(),
    rows<UsageRow>(`voice_usage?org_id=eq.${ORG}&day=gte.${since}&select=day,student_id,provider,seconds,cost_usd&limit=10000`),
    rows<SessionRow>(`voice_sessions?org_id=eq.${ORG}&opened_at=gte.${since}&select=opened_at,closed_at,seconds,max_seconds&limit=10000`),
    rows<unknown>(`student_voice_consent?org_id=eq.${ORG}&revoked_at=is.null&version=eq.${encodeURIComponent(VOICE_CONSENT_VERSION)}&select=student_id&limit=10000`),
    listConnections().catch(() => null),
    getSecret('elevenlabs').then(key => key ? voicePlan(key) : null).catch(() => null),
  ]);
  const settings = effectiveVoiceSettings(stored.row);
  const eleven = cascade.order.find(e => e.id === CALL_PROVIDER);
  const board = voiceBoard({
    settings: stored.readable ? { enabled: settings.enabled, monthlyUsd: settings.monthlyUsd, agent: Boolean(settings.elevenlabsAgentId ?? process.env.ELEVENLABS_AGENT_ID) } : null,
    provider: eleven ? { state: eleven.state, reason: eleven.reason, tested: keys?.find(k => k.provider === 'elevenlabs')?.last_test_ok ?? null } : null,
    plan, usage, sessions, consents: consents?.length ?? null,
  });
  const use = new Map((month?.byProvider ?? []).map(u => [u.provider, u]));
  return withCookies(Response.json({
    board, switch_on: settings.enabled, worker_configured: workerConfigured(),
    daily_minutes_per_student: stored.readable ? settings.dailySeconds / 60 : null, monthly_cap_usd: stored.readable ? settings.monthlyUsd : null,
    spent_usd_month: month?.spentUsd ?? null, minutes_today: month?.minutesToday ?? null,
    usage_note: month ? 'Gasto y minutos leídos de las sesiones anotadas; el gasto es una estimación en el peor caso del proveedor, no una factura.' : 'No se pudo leer el consumo (¿falta aplicar la migración 20261124_voice_usage.sql?). Se muestra «—», no 0.',
    cascade_readable: cascade.readable, chosen: cascade.chosen,
    providers: cascade.order.map(e => {
      const info = providersWith(settings.prices).find(p => p.id === e.id)!;
      return { ...info, state: e.state, reason: e.reason, until: e.until, key: e.key, spent_usd: month ? use.get(e.id)?.costUsd ?? 0 : null, minutes: month ? Math.round((use.get(e.id)?.seconds ?? 0) / 6) / 10 : null };
    }),
    // Solo lo que falló: un «correcto» no es una incidencia. `null` = no se pudieron leer.
    events: cascade.readable ? cascade.events.filter(e => e.kind !== 'ok').slice(0, 10) : null,
  }, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
