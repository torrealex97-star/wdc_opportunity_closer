'use client';
import { useEffect, useState } from 'react';
import { KeyRound, LoaderCircle } from 'lucide-react';
import PasswordField from './PasswordField';

// Destino del enlace del correo de Supabase: el token llega en el # de la URL (nunca en una
// petición al servidor hasta que se envía la contraseña nueva).
export default function AdminReset({ scope = 'admin' }: { scope?: 'admin' | 'student' }) {
  const student = scope === 'student', again = student ? '/alumna?acceso=nuevo' : '/admin';
  const home = student ? '/alumna' : '/admin', who = scope === 'student' ? 'al portal' : 'al panel';
  const [token, setToken] = useState<string | null>(null);
  const [problem, setProblem] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  useEffect(() => {
    const params = new URLSearchParams(window.location.hash.replace(/^#/, ''));
    const at = params.get('access_token');
    if (at) setToken(at);
    else setProblem(params.get('error_description')?.includes('expired') || params.get('error_code') === 'otp_expired'
      ? 'El enlace ha caducado.' : 'Este enlace no es válido.');
    history.replaceState(null, '', window.location.pathname); // el token no se queda en la barra de direcciones
  }, []);
  async function submit(e: React.FormEvent) {
    e.preventDefault(); setError('');
    if (!student && password !== confirm) { setError('Las contraseñas no coinciden.'); return; }
    setBusy(true);
    try {
      const r = await fetch(`/api/${scope}/auth/reset`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ access_token: token, password }) });
      const d = await r.json().catch(() => ({}));
      // Caducado o ya usado: la salida es pedir otro, no un aviso rojo en un formulario que ya no sirve.
      if (r.status === 401) { setProblem('El enlace ha caducado o ya se usó.'); return; }
      if (!r.ok) throw new Error(d.detail ?? 'No se pudo guardar la contraseña.');
      if (student && d.email) {
        const entry = await fetch('/api/student/session', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: d.email, password }) }).catch(() => null);
        if (entry?.ok) { window.location.assign('/alumna'); return; }
      }
      setDone(true);
    } catch (err) { setError((err as Error).message); }
    finally { setBusy(false); }
  }
  return <div className="auth-wrap"><div className="auth-card">
    <a className="brand" href={home} aria-label="Women Digital Closer · Panel"><img className="brand-logo" src="/brand/wdc-logo.png" alt="" width={367} height={158} /></a>
    {done ? <><div><span className="eyebrow">LISTO</span><h1>Contraseña guardada</h1><p>Ya puedes entrar {who} con tu email y la contraseña nueva.</p></div><a className="primary" href={home}>Ir {who}</a></>
      : problem ? <><div><span className="eyebrow">ENLACE NO VÁLIDO</span><h1>Pide un enlace nuevo</h1><p>{problem}</p></div><a className="primary" href={again}>{student ? 'Enviarme otro enlace' : 'Volver al acceso'}</a></>
      : !token ? <p className="muted"><LoaderCircle className="spin" size={18} /> Comprobando enlace…</p>
      : <><div><span className="eyebrow">CREAR CONTRASEÑA</span><h1>Elige tu contraseña</h1><p>{student ? 'Es lo único que falta para entrar.' : 'Mínimo 10 caracteres.'}</p></div>
        <form onSubmit={submit}>
          {student ? <PasswordField id="new-password" label="Contraseña nueva" value={password} onChange={setPassword} fresh hint={password.length < 10 ? `10 caracteres o más. Llevas ${password.length}.` : 'Perfecta de largo.'} /> : <>
          <label htmlFor="new-password">Contraseña nueva<input id="new-password" type="password" minLength={10} required value={password} onChange={e => setPassword(e.target.value)} autoFocus autoComplete="new-password" /></label>
          <label htmlFor="confirm-password">Repite la contraseña<input id="confirm-password" type="password" minLength={10} required value={confirm} onChange={e => setConfirm(e.target.value)} autoComplete="new-password" /></label></>}
          {error && <div className="alert error" role="alert"><span>{error}</span></div>}
          <button className="primary" disabled={busy || !password}>{busy ? <LoaderCircle size={16} className="spin" /> : <KeyRound size={16} />} {student ? 'Guardar y entrar' : 'Guardar contraseña'}</button>
        </form></>}
  </div></div>;
}
