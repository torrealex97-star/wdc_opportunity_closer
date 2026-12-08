import { NextRequest } from 'next/server';
import { authenticate, originBlocked, withCookies } from '../../../../lib/adminAuth';
import { effectiveVoiceSettings, parseVoiceSettingsInput, readVoiceSettings, writeVoiceSettings } from '../../../../lib/voiceSettings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// Ajustes de voz que el propietario cambia desde el panel: interruptor, tope diario por alumna, tope mensual y agente de ElevenLabs.
async function gate(request: NextRequest, ownerOnly: boolean) {
  if (originBlocked(request)) return { error: Response.json({ detail: 'Origen no permitido' }, { status: 403 }) };
  const auth = await authenticate(request);
  if (!auth.ok) return { error: Response.json({ detail: auth.detail }, { status: auth.status }) };
  if (ownerOnly && auth.admin.role !== 'owner') return { error: Response.json({ detail: 'Solo el propietario cambia los ajustes de voz.' }, { status: 403 }) };
  return { auth };
}
const reply = (auth: { setCookies: string[] }, body: unknown, status = 200) => withCookies(Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);

export async function GET(request: NextRequest) {
  const { auth, error } = await gate(request, false);
  if (error) return error;
  const row = await readVoiceSettings();
  const e = effectiveVoiceSettings(row);
  return reply(auth!, { enabled: e.enabled, monthly_usd: e.monthlyUsd, daily_minutes: e.dailySeconds / 60, elevenlabs_agent_id: e.elevenlabsAgentId, source: e.source });
}

export async function PUT(request: NextRequest) {
  const { auth, error } = await gate(request, true);
  if (error) return error;
  const parsed = parseVoiceSettingsInput(await request.json().catch(() => ({})));
  if (!parsed.ok) return Response.json({ detail: parsed.error }, { status: 422 });
  const saved = await writeVoiceSettings(parsed.value, auth!.admin.email);
  return saved.ok ? reply(auth!, { ok: true }) : Response.json({ detail: saved.error }, { status: 503 });
}
