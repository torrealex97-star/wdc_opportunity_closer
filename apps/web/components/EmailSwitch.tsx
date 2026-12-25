'use client';
import { useEffect, useState } from 'react';

/** Un permiso de email: se activa o se retira al momento. Lo que se enseña es siempre lo guardado. */
export default function EmailSwitch({ testId, title, label, path, method, field, children, onLost }: { testId: string; title: string; label: string; path: string; method: 'PUT' | 'POST'; field: 'opt_in' | 'enabled'; children: (data: { consent_text?: string[] }) => React.ReactNode; onLost: () => void }) {
  const [data, setData] = useState<{ opted_in: boolean | null; consent_text?: string[]; error?: string } | null>(null);
  const [busy, setBusy] = useState(false), [error, setError] = useState(''), [notice, setNotice] = useState('');
  useEffect(() => {
    const ctl = new AbortController();
    fetch(path, { cache: 'no-store', signal: ctl.signal }).then(async r => {
      if (r.status === 401 || r.status === 403) { onLost(); return; }
      const d = await r.json().catch(() => null);
      if (!r.ok || !d) throw new Error();
      setData(d);
    }).catch(() => { if (!ctl.signal.aborted) setError('No pudimos leer tu preferencia. Inténtalo de nuevo en unos minutos.'); });
    return () => ctl.abort();
  }, [path, onLost]);
  async function change(next: boolean) {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ [field]: next }) });
      const d = await r.json().catch(() => ({}));
      if (r.status === 401 || r.status === 403) { onLost(); return; }
      if (!r.ok || typeof d.opted_in !== 'boolean') throw new Error(d.detail ?? 'No pudimos guardar tu preferencia.');
      setData(old => ({ ...old, ...d })); setNotice(d.opted_in ? 'Activado.' : 'Desactivado: no recibirás más.');
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  const known = data && data.opted_in !== null;
  return <section className="sw" data-testid={testId}>
    <h3>{title}</h3>
    {known && <label className="sw-row"><input type="checkbox" role="switch" checked={data.opted_in === true} disabled={busy} onChange={e => void change(e.target.checked)} /><span>{label}</span></label>}
    {data && children(data)}
    {(error || (data && !known)) && <div className="alert error" role="alert"><span>{error || data?.error || 'No pudimos leer tu preferencia.'}</span></div>}
    {notice && <p className="sw-ok" role="status">{notice}</p>}
  </section>;
}
