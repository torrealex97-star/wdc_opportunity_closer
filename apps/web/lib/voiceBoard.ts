// Voz: ¿funciona y cabe en el tope? Las llamadas de las alumnas van SOLO por ElevenLabs (ver `student/voice/session`), así que «funciona» se
// decide con ese proveedor y no con el más barato de la cascada. Función pura: aquí no se lee nada. Un dato sin leer es `null`, nunca 0.
import { DEFAULT_VOICES_END } from './voiceCast';
import type { VoicePlan } from './voiceElevenlabs';
export const CALL_PROVIDER = 'elevenlabs_agents';
export type UsageRow = { day: string; student_id: string; provider: string; seconds: number; cost_usd: number };
export type SessionRow = { opened_at: string; closed_at: string | null; seconds: number | null; max_seconds: number };
export type NeedId = 'switch' | 'key' | 'plan' | 'agent' | 'budget';
export type Need = { id: NeedId; ok: boolean | null; label: string; text: string };
export type VoiceBoard = {
  status: 'funciona' | 'por_probar' | 'parada' | 'apagada' | 'sin_leer'; needs: Need[];
  days: Array<{ day: string; minutes: number; calls: number }> | null;
  month: { minutes: number; cost_usd: number } | null;
  students: number | null; consents: number | null;
  /** Llamadas de los últimos 30 días y las que duraron menos de 20 s: casi siempre, algo no se oyó. */
  calls: number | null; short_calls: number | null; cost_per_call: number | null;
};
export const SHORT_SECONDS = 20, WINDOW_DAYS = 30;
const DAY = 864e5, iso = (t: number) => new Date(t).toISOString().slice(0, 10);

export function voiceBoard(input: {
  settings: { enabled: boolean; monthlyUsd: number; agent: boolean } | null;
  provider: { state: string; reason: string; tested: boolean | null } | null;
  /** Sin pasar = no se ha mirado; `null` = no se pudo leer. */
  plan?: VoicePlan | null;
  usage: UsageRow[] | null; sessions: SessionRow[] | null; consents: number | null; now?: Date;
}): VoiceBoard {
  const { settings, provider, usage, sessions } = input, now = (input.now ?? new Date()).getTime(), month = iso(now).slice(0, 7), first = iso(now - (WINDOW_DAYS - 1) * DAY);
  const inMonth = usage?.filter(u => u.day.startsWith(month)) ?? null, recent = usage?.filter(u => u.day >= first) ?? null;
  const spent = inMonth ? inMonth.reduce((a, u) => a + Number(u.cost_usd), 0) : null;
  const key = !provider || provider.state === 'sin_leer' ? null : provider.state === 'activo' && provider.tested !== false;
  const needs: Need[] = [
    { id: 'switch', ok: settings ? settings.enabled : null, label: 'Encendida', text: !settings ? 'No se pudieron leer los ajustes.' : settings.enabled ? 'Se ofrece a quien dio su permiso.' : 'Apagada: no se ofrece ni gasta.' },
    { id: 'key', ok: key, label: 'Clave de ElevenLabs', text: key === null ? 'No se pudo leer.' : provider!.state !== 'activo' ? provider!.reason : provider!.tested === false ? 'La última prueba falló. Vuelve a probarla o pega otra.' : provider!.tested === null ? 'Guardada, sin probar.' : 'Guardada y probada.' },
    ...(input.plan === 'gratis' ? [{ id: 'plan' as const, ok: false, label: 'Plan de ElevenLabs', text: now < DEFAULT_VOICES_END ? 'La cuenta es gratuita: suena una voz con acento de fuera, y ElevenLabs la retira el 31 de diciembre. Las voces de España piden un plan de pago.' : 'La cuenta es gratuita y ElevenLabs ya no le da ninguna voz. Hace falta un plan de pago.' }]
      : input.plan === 'pago' ? [{ id: 'plan' as const, ok: true, label: 'Plan de ElevenLabs', text: 'De pago: suenan las voces de España.' }] : []),
    { id: 'agent', ok: settings ? settings.agent : null, label: 'Agente de voz', text: !settings ? 'No se pudieron leer los ajustes.' : settings.agent ? 'Creado.' : 'Falta crearlo: es quien habla con la alumna.' },
    { id: 'budget', ok: settings && spent !== null ? spent < settings.monthlyUsd : null, label: 'Dentro del tope', text: !settings || spent === null ? 'No se pudo leer el gasto: no se abren llamadas.' : spent < settings.monthlyUsd ? 'Queda margen este mes.' : 'Tope agotado hasta el mes que viene.' },
  ];
  const calls = sessions?.filter(s => s.opened_at.slice(0, 10) >= first) ?? null, done = calls?.filter(s => s.closed_at !== null) ?? null;
  const cost = recent ? recent.reduce((a, u) => a + Number(u.cost_usd), 0) : null;
  return {
    status: !settings ? 'sin_leer' : !settings.enabled ? 'apagada' : needs.some(n => n.ok === false && (n.id !== 'plan' || now >= DEFAULT_VOICES_END)) ? 'parada' : needs.some(n => n.ok === null) ? 'sin_leer' : done?.some(s => (s.seconds ?? 0) >= SHORT_SECONDS) ? 'funciona' : 'por_probar',
    needs,
    days: recent ? Array.from({ length: WINDOW_DAYS }, (_, i) => { const day = iso(now - (WINDOW_DAYS - 1 - i) * DAY), of = recent.filter(u => u.day === day); return { day, minutes: Math.round(of.reduce((a, u) => a + Number(u.seconds), 0) / 6) / 10, calls: of.length }; }) : null,
    month: inMonth ? { minutes: Math.round(inMonth.reduce((a, u) => a + Number(u.seconds), 0) / 6) / 10, cost_usd: Math.round(spent! * 1e4) / 1e4 } : null,
    students: recent ? new Set(recent.map(u => u.student_id)).size : null, consents: input.consents,
    calls: calls ? calls.length : null, short_calls: done ? done.filter(s => (s.seconds ?? 0) < SHORT_SECONDS).length : null,
    cost_per_call: cost !== null && recent!.length ? cost / recent!.length : null,
  };
}
