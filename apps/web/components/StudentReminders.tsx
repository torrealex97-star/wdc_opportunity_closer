'use client';
import { useEffect, useState } from 'react';
import { BellRing, LoaderCircle, Save } from 'lucide-react';

// Recordatorios de práctica: la alumna decide si los quiere. Se puede desactivar aquí o desde el enlace
// firmado de cualquier recordatorio; el estado que se muestra es el guardado.
type State = { opted_in: boolean; at: string | null; detail?: string };
export default function StudentReminders({ onLost }: { onLost: () => void }) {
  const [data, setData] = useState<{ opted_in: boolean } | null>(null);
  const [on, setOn] = useState(false);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  useEffect(() => {
    fetch('/api/student/reminders', { cache: 'no-store' }).then(async r => {
      if (r.status === 401 || r.status === 403) { onLost(); return; }
      const d = await r.json().catch(() => null) as State | null;
      if (!r.ok || !d) throw new Error('No pudimos leer tus recordatorios.');
      setData({ opted_in: d.opted_in === true }); setOn(d.opted_in === true);
    }).catch(() => { setData(null); setError('No pudimos leer tus recordatorios. Inténtalo de nuevo en unos minutos.'); });
  }, [onLost]);
  async function save() {
    setBusy(true); setError(''); setNotice('');
    try {
      const r = await fetch('/api/student/reminders', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ enabled: on }) });
      const d = await r.json().catch(() => ({})) as State;
      if (r.status === 401 || r.status === 403) { onLost(); return; }
      if (!r.ok) throw new Error(d.detail ?? 'No pudimos guardar tu preferencia.');
      setData({ opted_in: d.opted_in === true }); setOn(d.opted_in === true);
      setNotice(d.opted_in ? 'Recordatorios activados.' : 'Recordatorios desactivados: no recibirás más recordatorios por email.');
    } catch (err) { setError((err as Error).message); } finally { setBusy(false); }
  }
  return <section className="auth-card" data-testid="student-reminders" aria-labelledby="reminders-title" style={{ boxShadow: 'none', padding: 0 }}>
    <h2 id="reminders-title"><BellRing size={18} aria-hidden="true" /> Recordatorios de práctica por email</h2>
    <p className="card-meta">Si lo activas, te enviaremos un recordatorio cuando lleves unos días sin entrar. Cada correo trae un enlace para darte de baja sin iniciar sesión, y puedes desactivarlo aquí cuando quieras.</p>
    {!data && !error && <p className="muted"><LoaderCircle className="spin" size={16} /> Cargando…</p>}
    {data && <>
      <p className="card-meta">Estado guardado: <strong>{data.opted_in ? 'activados' : 'desactivados'}</strong>.</p>
      <label className="check-label" style={{ flexDirection: 'row', alignItems: 'flex-start' }}><input type="checkbox" checked={on} onChange={e => setOn(e.target.checked)} /> <span>Quiero recibir recordatorios de práctica en mi email de acceso.</span></label>
      <button type="button" className="primary" onClick={() => void save()} disabled={busy || on === data.opted_in}>{busy ? <LoaderCircle size={16} className="spin" /> : <Save size={16} />} Guardar recordatorios</button>
    </>}
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <div className="auth-note" role="status">{notice}</div>}
  </section>;
}
