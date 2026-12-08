'use client';
import { Mic, MicOff, PhoneOff, LoaderCircle } from 'lucide-react';
import JarvisOrb, { type OrbState } from './JarvisOrb';
import type { CallPhase } from './useVoiceCall';

// Pantalla de la llamada: orbe grande que respira con la voz, quién tiene la palabra, la última frase como subtítulo, silenciar y colgar.
// Los colores y animaciones viven en globals.css (tokens); con «reducir movimiento» el orbe queda quieto y solo cambia el texto.
const clock = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

export default function VoiceCallPanel({ name, phase, mode, muted, level, remaining, caption, onMute, onHangup }: {
  name: string; phase: CallPhase; mode: 'listening' | 'speaking'; muted: boolean; level: number; remaining: number; caption: string; onMute: () => void; onHangup: () => void;
}) {
  const state: OrbState = phase !== 'live' ? 'thinking' : mode === 'speaking' ? 'speaking' : muted ? 'idle' : 'listening';
  const label = phase === 'connecting' ? 'Conectando…' : phase === 'ending' ? 'Cerrando la llamada…' : mode === 'speaking' ? `${name} está hablando` : muted ? 'Micrófono silenciado' : 'Te escucho: habla cuando quieras';
  return <div className="voice-call" data-testid="voice-call" data-state={state} style={{ ['--voice-level' as string]: level.toFixed(2) }}>
    <div className="voice-call-orb"><JarvisOrb state={state} size={132} label={label} /></div>
    <p className="voice-call-status" role="status" aria-live="polite">{phase === 'connecting' ? <LoaderCircle size={15} className="spin" /> : null}{label}</p>
    <p className="voice-call-caption" aria-live="off">{caption || (phase === 'live' ? 'Puedes interrumpir en cualquier momento.' : '')}</p>
    <div className="voice-call-bar">
      <button type="button" className="voice-call-btn" aria-pressed={muted} onClick={onMute} disabled={phase !== 'live'} aria-label={muted ? 'Activar el micrófono' : 'Silenciar el micrófono'}>{muted ? <MicOff size={20} /> : <Mic size={20} />}</button>
      <span className="voice-call-time" role="timer" aria-label={`Te quedan ${clock(remaining)} de voz hoy`}>{phase === 'live' ? `${clock(remaining)} restantes` : ''}</span>
      <button type="button" className="voice-call-btn is-hangup" onClick={onHangup} disabled={phase === 'ending'} aria-label="Colgar la llamada"><PhoneOff size={20} /></button>
    </div>
  </div>;
}
