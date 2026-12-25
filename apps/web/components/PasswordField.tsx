'use client';
import { useState } from 'react';

/** Contraseña que se puede ver mientras se escribe: en el móvil evita teclearla dos veces a ciegas. */
export default function PasswordField({ id, label, value, onChange, fresh = false, hint }: { id: string; label: string; value: string; onChange: (value: string) => void; fresh?: boolean; hint?: string }) {
  const [shown, setShown] = useState(false);
  return <div className="pw"><label htmlFor={id}>{label}</label>
    <div><input id={id} type={shown ? 'text' : 'password'} value={value} onChange={e => onChange(e.target.value)} minLength={fresh ? 10 : undefined} autoComplete={fresh ? 'new-password' : 'current-password'} autoCapitalize="none" spellCheck={false} autoFocus={fresh} aria-describedby={hint ? `${id}-hint` : undefined} required /><button type="button" aria-pressed={shown} onClick={() => setShown(!shown)}>{shown ? 'Ocultar' : 'Ver'}</button></div>
    {hint && <small id={`${id}-hint`}>{hint}</small>}</div>;
}
