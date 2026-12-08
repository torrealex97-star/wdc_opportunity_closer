'use client';

import { useCallback, useEffect, useRef, useState } from 'react';

// Llamada de voz continua con el personaje (ElevenLabs Agents): se habla sin pulsar nada y se puede interrumpir, como el modo voz de
// ChatGPT. El servidor decide si se puede (interruptor, consentimiento, topes, proveedor sano) y firma un boleto; el navegador solo
// abre el audio. Si algo falla, `fallback` dice que se siga con el dictado de siempre: nunca se deja a la alumna sin sala.
export type CallPhase = 'idle' | 'connecting' | 'live' | 'ending';
export type CallLine = { role: 'user' | 'coach'; content: string };
type SessionReply = { signed_url?: string; overrides?: Record<string, unknown>; max_seconds?: number; ticket?: string; detail?: string; fallback?: string; reason?: string };
type Live = { endSession: () => Promise<void>; setMicMuted: (muted: boolean) => void; getInputVolume: () => number; getOutputVolume: () => number };

const REASON: Record<string, string> = {
  daily_cap: 'Has agotado tus minutos de voz de hoy. Puedes seguir escribiendo o con el dictado.',
  global_cap: 'La voz ha llegado a su límite del mes. Sigue escribiendo o con el dictado.',
  no_consent: 'Falta tu consentimiento de voz.',
  switch_off: 'La voz continua no está activada todavía.',
};

export function useVoiceCall(handlers: { onLine: (line: CallLine) => void; onEnded: (info: { seconds: number }) => void }) {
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

  const finish = useCallback(async (failed = false) => {
    if (ended.current) return;
    ended.current = true;
    setPhase('ending');
    const live = conversation.current; conversation.current = null;
    try { await live?.endSession(); } catch { /* ya estaba cerrada */ }
    let recorded = 0;
    if (ticket.current) {
      const response = await fetch('/api/student/voice/session/end', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket: ticket.current, failed }) }).catch(() => null);
      const data = response?.ok ? await response.json().catch(() => ({})) as { recorded_seconds?: number } : {};
      recorded = Number(data.recorded_seconds) || 0;
    }
    ticket.current = '';
    setPhase('idle'); setMuted(false); setLevel(0); setMode('listening');
    on.current.onEnded({ seconds: recorded });
  }, []);

  const start = useCallback(async (scenarioId: string) => {
    if (!ended.current) return;
    setError(''); setFallback(false); setSeconds(0); setPhase('connecting'); ended.current = false;
    const fail = (message: string, toBrowser = true) => { ended.current = true; setPhase('idle'); setError(message); setFallback(toBrowser); };
    try {
      if (!navigator.mediaDevices?.getUserMedia) return fail('Tu navegador no deja usar el micrófono aquí. Sigue con el dictado o escribiendo.');
      const response = await fetch('/api/student/voice/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ scenario_id: scenarioId }) });
      const data = await response.json().catch(() => ({})) as SessionReply;
      if (!response.ok || !data.signed_url || !data.ticket) return fail((data.reason && REASON[data.reason]) || 'La llamada de voz no está disponible ahora. Sigue con el dictado o escribiendo.', true);
      ticket.current = data.ticket; setMaxSeconds(data.max_seconds ?? 0);
      // El permiso del micrófono se pide AQUÍ, con la alumna delante, y no dentro del SDK: así el rechazo se explica en español.
      try { (await navigator.mediaDevices.getUserMedia({ audio: true })).getTracks().forEach(track => track.stop()); }
      catch { ticket.current = ''; return fail('No has dado permiso al micrófono. Actívalo en el navegador o sigue con el dictado.'); }
      const { Conversation } = await import('@elevenlabs/client');
      const live = await Conversation.startSession({
        signedUrl: data.signed_url,
        overrides: data.overrides as never,
        onConnect: () => setPhase('live'),
        onModeChange: ({ mode: next }) => setMode(next),
        onMessage: ({ message, role }) => { const text = String(message ?? '').trim(); if (text) on.current.onLine({ role: role === 'user' ? 'user' : 'coach', content: text }); },
        onDisconnect: () => { void finish(); },
        onError: () => { setError('Se ha cortado la conexión de voz. Puedes seguir con el dictado.'); setFallback(true); void finish(true); },
      });
      conversation.current = live as unknown as Live;
      setPhase('live');
    } catch {
      conversation.current = null;
      if (ticket.current) { void finish(true); setError('No se ha podido abrir la llamada de voz. Sigue con el dictado o escribiendo.'); setFallback(true); }
      else fail('No se ha podido abrir la llamada de voz. Sigue con el dictado o escribiendo.');
    }
  }, [finish]);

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
  useEffect(() => { if (phase === 'live' && maxSeconds > 0 && seconds >= maxSeconds) void finish(); }, [phase, seconds, maxSeconds, finish]);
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

  return { phase, mode, muted, seconds, remaining: Math.max(0, maxSeconds - seconds), level, error, fallback, start, end: () => finish(), toggleMute, active: phase !== 'idle' };
}
