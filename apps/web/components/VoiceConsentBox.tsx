'use client';
import { useEffect, useState } from 'react';
import { VOICE_CONSENT_TEXT } from '../lib/legal';

// Casilla PROPIA del consentimiento de voz (separada de la del perfil): se ve al acceder y en la sala, se acepta y se retira al momento.
// Texto provisional hasta la revisión legal (como el resto de consentimientos).
export default function VoiceConsentBox({ onChange }: { onChange?: (accepted: boolean) => void }) {
  const [accepted, setAccepted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const ctl = new AbortController(); fetch('/api/student/voice/consent', { cache: 'no-store', signal: ctl.signal }).then(r => r.ok ? r.json() : null).then(d => { setAccepted(d ? Boolean(d.accepted) : null); onChange?.(Boolean(d?.accepted)); }).catch(() => { if (!ctl.signal.aborted) setAccepted(null); }); return () => ctl.abort(); }, [onChange]);
  if (accepted === null) return null;
  async function toggle(next: boolean) {
    setBusy(true); setError('');
    const r = await fetch('/api/student/voice/consent', { method: next ? 'POST' : 'DELETE' }).catch(() => null);
    setBusy(false);
    if (!r?.ok) return setError('No se pudo guardar. Inténtalo de nuevo.');
    setAccepted(next); onChange?.(next);
  }
  return <fieldset className="voice-consent" data-testid="voice-consent">
    <legend>Llamada de voz con inteligencia artificial (opcional)</legend>
    <ul>{VOICE_CONSENT_TEXT.map(line => <li key={line}>{line}</li>)}</ul>
    <label className="check-label" style={{ flexDirection: 'row', alignItems: 'flex-start' }}><input type="checkbox" checked={accepted} disabled={busy} onChange={e => void toggle(e.target.checked)} /> <span>Acepto la práctica por voz en los términos de arriba y en la <a href="/terminos" target="_blank" rel="noopener noreferrer">sección 5 de los términos</a>. Puedo retirarlo cuando quiera. <em>(Texto provisional, pendiente de revisión legal.)</em></span></label>
    {error && <p className="alert error" role="alert">{error}</p>}
  </fieldset>;
}
