import type { NextRequest } from 'next/server';
import { authenticate, originBlocked, withCookies } from '../../../../lib/adminAuth';
import { getSecret } from '../../../../lib/integrations';
import { createAgent } from '../../../../lib/voiceElevenlabs';
import { recordVoiceEvent } from '../../../../lib/voiceEvents';
import { AGENT_OVERRIDES_BODY } from '../../../../lib/voiceSession';
import { writeVoiceSettings } from '../../../../lib/voiceSettings';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';

// «Crear el agente de voz»: crea en ElevenLabs, con la clave guardada en APIs, UN agente con los cambios por sesión activados (cada personaje
// se envía al abrir la llamada) y guarda su id en los ajustes. Así el propietario no tiene que tocar el panel de ElevenLabs.
export async function POST(request: NextRequest) {
  if (originBlocked(request)) return Response.json({ detail: 'Origen no permitido' }, { status: 403 });
  const auth = await authenticate(request);
  if (!auth.ok) return Response.json({ detail: auth.detail }, { status: auth.status });
  if (auth.admin.role !== 'owner') return Response.json({ detail: 'Solo el propietario crea el agente de voz.' }, { status: 403 });
  const key = await getSecret('elevenlabs');
  if (!key) return Response.json({ detail: 'Guarda antes la clave de ElevenLabs en APIs.' }, { status: 422 });
  const created = await createAgent(key, 'WDC · Sala de práctica', AGENT_OVERRIDES_BODY);
  if (!created.ok) {
    await recordVoiceEvent('elevenlabs_agents', created.kind, created.detail);
    return Response.json({ detail: `ElevenLabs no ha creado el agente: ${created.detail}`, reason: created.kind }, { status: 502 });
  }
  const saved = await writeVoiceSettings({ elevenlabs_agent_id: created.value }, auth.admin.email);
  if (!saved.ok) return Response.json({ detail: `Agente creado (${created.value}) pero no se pudo guardar: ${saved.error}` }, { status: 503 });
  return withCookies(Response.json({ ok: true, agent_id: created.value }, { headers: { 'Cache-Control': 'no-store' } }), auth.setCookies);
}
