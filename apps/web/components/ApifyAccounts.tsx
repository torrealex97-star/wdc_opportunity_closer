'use client';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, Plus, X } from 'lucide-react';
import { usd } from '../lib/fmt';

// Cuentas de Apify: cada una con su clave y su tope, y cada portal en la cuenta que elija el propietario.
type Main = { connected: boolean; last4: string | null; monthly_usd: number; spent_usd: number | null };
type Account = { id: string; name: string; last4: string; monthly_usd: number; enabled: boolean; sources: string[]; spent_usd: number | null };
type Data = { ready: boolean; main: Main; accounts: Account[]; portals: Array<{ id: string; name: string; account: string | null }> };
type Form = { id: string | null; name: string; secret: string; monthly_usd: string };
const EMPTY: Form = { id: null, name: '', secret: '', monthly_usd: '5' };

async function call<T>(url = '/api/admin/apify-accounts', init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init });
  const body = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw Object.assign(new Error(body.detail ?? 'No se pudo completar.'), { status: response.status });
  return body;
}

function Spent({ name, spent, cap }: { name: string; spent: number | null; cap: number }) {
  const share = spent === null ? 0 : Math.min(100, spent / cap * 100);
  return <div className="aa-spent"><span><b>{usd(spent)}</b> de {usd(cap)} este mes</span>
    <span className="pn-track" role="img" aria-label={`${name}: ${spent === null ? 'no se pudo leer el gasto' : `${Math.round(share)} % del tope gastado`}`}><i style={{ width: `${share}%` }} /></span></div>;
}

export default function ApifyAccounts({ owner, onSessionLost, onCap }: { owner: boolean; onSessionLost: () => void; onCap?: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);
  const [cap, setCap] = useState<string | null>(null);
  const failed = useCallback((e: Error & { status?: number }) => { if (e.status === 401) onSessionLost(); setError(e.message); }, [onSessionLost]);
  const load = useCallback(() => call<Data>().then(setData).catch(failed), [failed]);
  useEffect(() => { void load(); }, [load]);

  async function run(action: () => Promise<unknown>, done: string) {
    setBusy(true); setError(''); setNotice('');
    try { await action(); await load(); setNotice(done); return true; } catch (e) { failed(e as Error); return false; } finally { setBusy(false); }
  }
  const post = (body: Record<string, unknown>) => call(undefined, { method: 'POST', body: JSON.stringify(body) });
  const assign = (portal: { id: string; name: string }, account: Account | null) => void run(() => post({ action: 'assign', portal: portal.id, account: account?.id ?? null }), `${portal.name} usa ahora la cuenta ${account ? `«${account.name}»` : 'principal'}.`);
  const save = async () => {
    if (!form) return;
    const body = { ...(form.id ? { id: form.id } : {}), name: form.name, monthly_usd: Number(form.monthly_usd), ...(form.secret ? { secret: form.secret } : {}) };
    if (await run(() => post(body), form.id ? 'Cuenta actualizada.' : 'Cuenta añadida. Elige qué portales la usan.')) setForm(null);
  };

  return <section aria-label="Cuentas de Apify" className="aa" data-testid="apify-accounts">
    <div className="aa-head"><h2>Cuentas de Apify</h2>
      {owner && data?.ready && !form && <button type="button" onClick={() => { setError(''); setNotice(''); setForm(EMPTY); }}><Plus size={15} aria-hidden="true" /> Añadir cuenta</button>}</div>
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <p className="auth-note" role="status">{notice}</p>}
    {!data ? !error && <p className="pn-sub"><LoaderCircle size={15} className="spin" aria-hidden="true" /> Leyendo…</p> : <>
      <ul className="aa-list">
        <li><div><strong>Principal</strong><span className="pn-sub">{data.main.connected ? `Clave ····${data.main.last4}` : 'Sin clave: se pega en APIs'}</span></div><Spent name="Principal" spent={data.main.spent_usd} cap={data.main.monthly_usd} />
          {owner && cap === null && <div className="aa-actions"><button type="button" disabled={busy} onClick={() => setCap(String(data.main.monthly_usd))}>Cambiar tope</button></div>}
          {owner && cap !== null && <form className="aa-cap" onSubmit={e => { e.preventDefault(); void run(() => call('/api/admin/apify', { method: 'POST', body: JSON.stringify({ action: 'budget', monthly_usd: Number(cap) }) }), 'Tope de la cuenta principal guardado.').then(saved => { if (saved) { setCap(null); onCap?.(); } }); }}>
            <label>Límite de gasto del mes (US$)<input type="number" required min={1} max={5000} step="0.5" value={cap} onChange={e => setCap(e.target.value)} /></label>
            <div className="aa-actions"><button className="primary" disabled={busy}>Guardar límite</button><button type="button" onClick={() => setCap(null)}>Cancelar</button></div></form>}</li>
        {data.accounts.map(account => <li key={account.id} data-account={account.name}>
          <div><strong>{account.name}</strong><span className="pn-sub">Clave ····{account.last4}{account.enabled ? '' : ' · En pausa'}</span></div>
          <Spent name={account.name} spent={account.spent_usd} cap={account.monthly_usd} />
          {owner && <div className="aa-actions">
            <button type="button" disabled={busy} onClick={() => { setError(''); setNotice(''); setForm({ id: account.id, name: account.name, secret: '', monthly_usd: String(account.monthly_usd) }); }}>Editar</button>
            <button type="button" disabled={busy} onClick={() => void run(() => post({ id: account.id, enabled: !account.enabled }), account.enabled ? 'Cuenta en pausa: sus portales esperan.' : 'Cuenta activada.')}>{account.enabled ? 'Pausar' : 'Activar'}</button>
            <button type="button" disabled={busy} onClick={() => { if (window.confirm(`¿Borrar «${account.name}»? Sus portales pasarán a gastar de la cuenta principal.`)) void run(() => call(`/api/admin/apify-accounts?id=${account.id}`, { method: 'DELETE' }), 'Cuenta borrada.'); }}>Borrar</button></div>}
          <div className="aa-uses">{data.portals.filter(portal => portal.account === account.id).map(portal => <span key={portal.id}>{portal.name}{owner && <button type="button" disabled={busy} aria-label={`Devolver ${portal.name} a la principal`} onClick={() => assign(portal, null)}><X size={14} aria-hidden="true" /></button>}</span>)}
            {owner ? <select aria-label={`Añadir portal a ${account.name}`} disabled={busy} value="" onChange={e => { const portal = data.portals.find(item => item.id === e.target.value); if (portal) assign(portal, account); }}><option value="">Añadir portal</option>{data.portals.filter(portal => portal.account !== account.id).map(portal => <option key={portal.id} value={portal.id}>{portal.name}</option>)}</select>
              : !data.portals.some(portal => portal.account === account.id) && <span>Ningún portal la usa</span>}</div></li>)}
      </ul>
      {!data.ready && <p className="pn-sub">Para añadir más cuentas falta activar esta función en la base de datos.</p>}
      {form && <form className="aa-form" onSubmit={e => { e.preventDefault(); void save(); }}>
        <label>Nombre<input required minLength={2} maxLength={60} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
        <label>Clave de Apify<input type="password" autoComplete="off" required={!form.id} placeholder={form.id ? 'Déjala vacía para no cambiarla' : 'apify_api_…'} value={form.secret} onChange={e => setForm({ ...form, secret: e.target.value })} /></label>
        <label>Tope al mes (US$)<input type="number" required min={1} max={5000} step="0.5" value={form.monthly_usd} onChange={e => setForm({ ...form, monthly_usd: e.target.value })} /></label>
        <p className="pn-sub">La clave está en Apify, en <a href="https://console.apify.com/account/integrations" target="_blank" rel="noopener noreferrer">API e integraciones</a>. Ojo: Apify no permite que una persona use varias cuentas personales, ni con otro correo, sin su autorización (<a href="https://docs.apify.com/legal/general-terms-and-conditions" target="_blank" rel="noopener noreferrer">condiciones, punto 4.3</a>).</p>
        <div className="aa-actions"><button className="primary" disabled={busy}>{busy ? 'Comprobando…' : 'Guardar'}</button><button type="button" onClick={() => setForm(null)}>Cancelar</button></div></form>}
      {data.accounts.length > 0 && <p className="pn-sub">Los portales sin asignar usan la principal. Al llegar al tope de una cuenta, sus portales esperan al mes siguiente: no pasan solos a otra.</p>}
    </>}
  </section>;
}
