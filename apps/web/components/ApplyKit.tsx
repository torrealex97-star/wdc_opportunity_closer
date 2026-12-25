'use client';
import { useEffect, useState } from 'react';
import { ArrowRight, Check, LoaderCircle } from 'lucide-react';
import { KIT, pendingKit } from '../lib/applyKit';

// Sus datos para aplicar, de uno en uno. Cada respuesta se guarda al momento y mejora los mensajes que aún no ha enviado.
type Loaded = { profile: Record<string, unknown> | null; base_consent: boolean; options: { work_authorization: Record<string, string> } };

export default function ApplyKit({ email, refreshKey, onSaved }: { email?: string; refreshKey: number; onSaved: () => void }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [later, setLater] = useState<string[]>([]);
  const [value, setValue] = useState(''); const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [cheer, setCheer] = useState('');
  useEffect(() => { let live = true; fetch('/api/student/application-profile', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).then(d => { if (live && d) setData(d as Loaded); }).catch(() => undefined); return () => { live = false; }; }, [refreshKey]);
  const pending = pendingKit(data?.profile ?? null), q = pending.find(item => !later.includes(item.key)) ?? pending[0], key = q?.key;
  useEffect(() => { setValue(key === 'contact_email' ? email ?? '' : ''); setError(''); }, [key, email]);
  if (!data?.base_consent) return null;
  const done = KIT.length - pending.length;
  if (!q) return cheer ? <section className="kit is-done" data-testid="apply-kit" role="status"><Check size={22} aria-hidden="true" /><div><h2>Tus datos están completos</h2><p>A partir de ahora, aplicar es copiar, pegar y enviar.</p></div></section> : null;

  async function save(answer: string) {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/student/application-profile', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, value: answer }) });
      const d = await r.json().catch(() => ({})) as { profile?: Record<string, unknown>; detail?: string; drafts_updated?: number };
      if (!r.ok || !d.profile) throw new Error(d.detail ?? 'No se pudo guardar. Inténtalo de nuevo.');
      setCheer(d.drafts_updated ? `Guardado. ${d.drafts_updated === 1 ? 'Tu candidatura preparada ya lo lleva.' : `Tus ${d.drafts_updated} candidaturas preparadas ya lo llevan.`}` : 'Guardado.');
      setData(old => old && { ...old, profile: d.profile! }); onSaved();
    } catch (e) { setError((e as Error).message); } finally { setBusy(false); }
  }
  const props = { id: 'kit-value', value, placeholder: q.placeholder, autoComplete: q.auto, disabled: busy, onChange: (e: { target: { value: string } }) => setValue(e.target.value) };
  return <section className="kit" data-testid="apply-kit" aria-label="Tus datos para aplicar">
    <div className="kit-top"><p>{pending.length === 1 ? 'Te falta 1 dato' : `Te faltan ${pending.length} datos`} para aplicar en dos minutos</p>
      <ol aria-label={`${done} de ${KIT.length} datos listos`}>{KIT.map((item, i) => <li key={item.key} className={i < done ? 'is-on' : i === done ? 'is-now' : undefined} />)}</ol></div>
    <form onSubmit={e => { e.preventDefault(); void save(value); }}>
      <label htmlFor={q.type === 'choice' ? undefined : 'kit-value'}><b>{q.question}</b><span>{q.help}</span></label>
      {q.type === 'choice' ? <div className="kit-choices" role="group" aria-label={q.question}>{Object.entries(data.options.work_authorization).map(([id, label]) => <button key={id} type="button" disabled={busy} onClick={() => void save(id)}>{label}</button>)}</div>
        : q.type === 'long' ? <textarea {...props} rows={3} maxLength={1200} />
        : <input {...props} type={q.type} min={q.type === 'number' ? 0 : undefined} max={q.type === 'number' ? 60 : undefined} />}
      {error ? <p className="alert error" role="alert">{error}</p> : cheer && <p className="kit-cheer" role="status"><Check size={15} aria-hidden="true" /> {cheer}</p>}
      <div className="kit-actions">{q.type !== 'choice' && <button type="submit" className="primary" disabled={busy || !value.trim()}>{busy ? <LoaderCircle size={16} className="spin" /> : null}Guardar y seguir<ArrowRight size={16} aria-hidden="true" /></button>}
        {pending.length > 1 && <button type="button" className="link-button" disabled={busy} onClick={() => setLater(old => { const next = [...old.filter(k => k !== q.key), q.key]; return next.length >= pending.length ? [q.key] : next; })}>Este, luego</button>}</div>
    </form>
  </section>;
}
