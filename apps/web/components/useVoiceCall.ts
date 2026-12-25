'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { spokenText } from '../lib/callTranscript';
import { startRing } from '../lib/ringTone';

// Llamada de voz continua con el personaje (ElevenLabs Agents): se habla sin pulsar nada y se puede interrumpir, como el modo voz de
// ChatGPT. El servidor decide si se puede (interruptor, consentimiento, topes, proveedor sano) y firma un boleto; el navegador solo
// abre el audio. Si algo falla, `fallback` dice que se siga con el dictado de siempre: nunca se deja a la alumna sin sala.
export type CallPhase = 'idle' | 'connecting' | 'live' | 'ending';
export type CallLine = { role: 'user' | 'coach'; content: string };
export type CallTarget = { scenarioId: string; applicationId?: string; includeProfile?: boolean; history?: CallLine[]; /** Repite un momento: `history` acaba en la frase del personaje. */ retry?: boolean };
/** Cómo acabó: `agent` = colgó el personaje; `cut` = se cortó y conviene poder retomarla. */
export type CallEnd = { seconds: number; by: 'student' | 'agent' | 'time' | 'cut' };
type SessionReply = { signed_url?: string; overrides?: Record<string, unknown>; max_seconds?: number; ticket?: string; detail?: string; fallback?: string; reason?: string };
type Live = { endSession: () => Promise<void>; setMicMuted: (muted: boolean) => void; getInputVolume: () => number; getOutputVolume: () => number };

const REASON: Record<string, string> = {
  daily_cap: 'Has agotado tus minutos de voz de hoy. Puedes seguir escribiendo o con el dictado.',
  global_cap: 'La voz ha llegado a su límite del mes. Sigue escribiendo o con el dictado.',
  no_consent: 'Falta tu consentimiento de voz.',
  switch_off: 'La voz continua no está activada todavía.',
};

export function useVoiceCall(handlers: { onLine: (line: CallLine) => void; onEnded: (info: CallEnd) => void }) {
  const [phase, setPhase] = useState<CallPhase>('idle');
  const [mode, setMode] = useState<'listening' | 'speaking'>('listening');
  const [muted, setMuted] = useState(false);
  const [seconds, setSeconds] = useState(0);
  const [maxSeconds, setMaxSeconds] = useState(0);
  const [level, setLevel] = useState(0);
  const [error, setError] = useState('');
  const [fallback, setFallback] = useState(false);
  const conversation = useRef<Live | null>(null);
  const ticket = useRef('');
  const ended = useRef(true);
  const on = useRef(handlers);
  on.current = handlers;

  const ring = useRef<() => void>(() => undefined);
  // Cada intento lleva su número: los avisos tardíos de una conexión ya descartada no cuelgan la buena.
  const attempt = useRef(0);

  const closeTicket = useCallback(async (failed: boolean) => {
    const signed = ticket.current; ticket.current = '';
    if (!signed) return 0;
    const response = await fetch('/api/student/voice/session/end', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket: signed, failed }) }).catch(() => null);
    const data = response?.ok ? await response.json().catch(() => ({})) as { recorded_seconds?: number } : {};
    return Number(data.recorded_seconds) || 0;
  }, []);

  const finish = useCallback(async (by: CallEnd['by'] = 'student') => {
    if (ended.current) return;
    ended.current = true; attempt.current++; ring.current();
    setPhase('ending');
    const live = conversation.current; conversation.current = null;
    try { await live?.endSession(); } catch { /* ya estaba cerrada */ }
    const recorded = await closeTicket(by === 'cut');
    setPhase('idle'); setMuted(false); setLevel(0); setMode('listening');
    on.current.onEnded({ seconds: recorded, by });
  }, [closeTicket]);

  const start = useCallback(async (target: CallTarget) => {
    if (!ended.current) return;
    setError(''); setFallback(false); setSeconds(0); setPhase('connecting'); ended.current = false;
    const fail = (message: string, toBrowser = true) => { ended.current = true; attempt.current++; ring.current(); void closeTicket(true); setPhase('idle'); setError(message); setFallback(toBrowser); };
    const NO_LINE = 'No se ha podido abrir la llamada de voz. Sigue con el dictado o escribiendo.';
    if (!navigator.mediaDevices?.getUserMedia) return fail('Tu navegador no deja usar el micrófono aquí. Sigue con el dictado o escribiendo.');
    // El permiso del micrófono se pide AQUÍ, con la alumna delante y antes de gastar una sesión: así el rechazo se explica en español.
    try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(track => track.stop()); }
    catch { return fail('No has dado permiso al micrófono. Actívalo en el navegador o sigue con el dictado.'); }
    if (ended.current) return;
    ring.current = startRing();

    // Dos intentos: con la voz del personaje y, si esa voz no llega a hablar, con otra de España. La alumna solo oye que tarda un poco más.
    const connect = async (stock: boolean): Promise<void> => {
      const mine = ++attempt.current, current = () => mine === attempt.current && !ended.current;
      let heard = false, retrying = false;
      const pickUp = () => { if (heard) return; heard = true; ring.current(); setPhase('live'); };
      const drop = (by: 'agent' | 'cut') => {
        if (!current() || retrying) return;
        if (heard) { if (by === 'cut') { setError('Se ha cortado la conexión de voz.'); setFallback(true); } return void finish(by); }
        if (stock) return fail(NO_LINE);
        retrying = true; conversation.current = null;
        void closeTicket(true).then(() => { if (current()) return connect(true); });
      };
      try {
        const response = await fetch('/api/student/voice/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ retry: target.retry === true, scenario_id: target.scenarioId, application_id: target.applicationId ?? null, include_profile: target.includeProfile === true, history: target.history ?? [], stock_voice: stock }) });
        const data = await response.json().catch(() => ({})) as SessionReply;
        if (!current()) { if (data.ticket && !ticket.current) { ticket.current = data.ticket; void closeTicket(true); } return; }
        if (!response.ok || !data.signed_url || !data.ticket) return fail((data.reason && REASON[data.reason]) || (data.reason === 'candidatura' && data.detail) || 'La llamada de voz no está disponible ahora. Sigue con el dictado o escribiendo.');
        ticket.current = data.ticket; setMaxSeconds(data.max_seconds ?? 0);
        const { Conversation } = await import('@elevenlabs/client');
        const live = await Conversation.startSession({
          signedUrl: data.signed_url,
          overrides: data.overrides as never,
          // «Descuelga» cuando se oye la voz, no cuando llega el texto: una voz que no existe manda texto y nunca suena.
          onModeChange: ({ mode: next }) => { if (!current()) return; if (next === 'speaking') pickUp(); setMode(next); },
          onMessage: ({ message, role }) => {
            if (!current()) return;
            const text = spokenText(String(message ?? ''));
            if (role === 'user') pickUp();
            if (text) on.current.onLine({ role: role === 'user' ? 'user' : 'coach', content: text });
          },
          onDisconnect: details => drop(details.reason === 'agent' ? 'agent' : 'cut'),
          onError: () => { /* la desconexión, si la hay, llega por onDisconnect: un aviso suelto no cuelga */ },
        });
        if (!current()) { void live.endSession().catch(() => undefined); return; }
        if (!retrying) conversation.current = live as unknown as Live;
      } catch { drop('cut'); }
    };
    await connect(false);
  }, [closeTicket, finish]);

  const toggleMute = useCallback(() => setMuted(current => { const next = !current; conversation.current?.setMicMuted(next); return next; }), []);

  // Reloj y volumen (para que el orbe respire con la voz); a la hora tope se cuelga solo.
  useEffect(() => {
    if (phase !== 'live') return;
    const clock = setInterval(() => setSeconds(value => value + 1), 1000);
    let frame = 0;
    const loop = () => {
      const live = conversation.current;
      if (live) { const next = Math.round(Math.min(1, Math.max(live.getInputVolume(), live.getOutputVolume())) * 10) / 10; setLevel(current => current === next ? current : next); }
      frame = window.setTimeout(loop, 150);
    };
    loop();
    return () => { clearInterval(clock); clearTimeout(frame); };
  }, [phase]);
  useEffect(() => { if (phase === 'live' && maxSeconds > 0 && seconds >= maxSeconds) void finish('time'); }, [phase, seconds, maxSeconds, finish]);
  useEffect(() => () => { if (!ended.current) void finish(); }, [finish]);
  // Cerrar la pestaña a mitad de llamada no debe dejar el consumo sin anotar: se avisa al servidor con sendBeacon (lleva las cookies).
  useEffect(() => {
    const bye = () => {
      if (ended.current || !ticket.current) return;
      navigator.sendBeacon?.('/api/student/voice/session/end', new Blob([JSON.stringify({ ticket: ticket.current })], { type: 'application/json' }));
      ended.current = true;
    };
    window.addEventListener('pagehide', bye);
    return () => window.removeEventListener('pagehide', bye);
  }, []);

  return { phase, mode, muted, seconds, remaining: Math.max(0, maxSeconds - seconds), level, error, fallback, start, end: () => finish('student'), toggleMute, active: phase !== 'idle' };
}
