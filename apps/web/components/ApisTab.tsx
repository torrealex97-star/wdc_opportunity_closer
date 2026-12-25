'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, LoaderCircle, PlugZap, RefreshCcw, Trash2 } from 'lucide-react';
import { apiRows, GROUPS, pace, type ApiGroup, type ApiKey, type ApiRow, type Connection, type SpendPayload } from '../lib/apiBoard';
import { date, dateTime, int } from '../lib/fmt';
import { usd } from '../lib/money';
import { Fold, Kpi, Note, Segment } from './charts';
import PlatformHealth from './PlatformHealth';
import ProviderReturns from './ProviderReturns';
import SourceSample from './SourceSample';
import WaterfallPanel from './WaterfallPanel';

const PURPOSE: Record<string, string> = {
  apify: 'Buscadores para portales que no dejan entrar de otra forma', serpapi: 'Respaldo de Google Jobs', brightdata: 'Google Jobs y páginas de empresa', jsearch: 'Google Jobs, segunda vía', rapidapi: 'LinkedIn, Indeed y otros portales',
  tavily: 'Busca ofertas en la web con IA', zenrows: 'Abre páginas que bloquean robots', scrapingbee: 'Abre páginas que bloquean robots', infojobs: 'Ofertas de InfoJobs', adzuna: 'Ofertas de Adzuna', jooble: 'Ofertas de Jooble en España',
  groq: 'Clasifica y resume ofertas', openai: 'Analiza ofertas y da voz a la práctica', elevenlabs: 'Voz de la práctica', deepgram: 'Voz de la práctica', resend: 'Envía los correos',
};
const KEY: Record<ApiKey, string> = { sin_clave: 'Sin conectar', sin_probar: 'Clave sin probar', valida: 'Clave válida', falla: 'La clave falla' };
const ORIGIN = { tabla: 'El tope lo fijasteis vosotros', propietario: 'El tope lo fijasteis vosotros', entorno: 'El tope viene del servidor', defecto: 'El tope es el de fábrica, nadie lo ha cambiado' } as const;
type Show = 'todas' | ApiGroup;

async function call<T>(url: string, fallback: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { cache: 'no-store', headers: { 'Content-Type': 'application/json' }, ...init });
  const body = await response.json().catch(() => ({})) as T & { detail?: string };
  if (!response.ok) throw Object.assign(new Error(typeof body.detail === 'string' ? body.detail : fallback), { status: response.status });
  return body;
}

export default function ApisTab({ owner, onSessionLost, goApify }: { owner: boolean; onSessionLost: () => void; goApify: () => void }) {
  const [items, setItems] = useState<Connection[] | null>(null), [spend, setSpend] = useState<SpendPayload | null>(null);
  const [error, setError] = useState(''), [spendError, setSpendError] = useState(''), [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('load'), [show, setShow] = useState<Show>('todas');
  const [picked, setPicked] = useState(''), [open, setOpen] = useState(false), [secret, setSecret] = useState(''), [cap, setCap] = useState('');
  const turn = useRef(0);
  // Las claves y el gasto se leen por separado: si uno falla, el otro se sigue viendo.
  const load = useCallback(async () => {
    const mine = ++turn.current; setBusy('load');
    const [keys, money] = await Promise.allSettled([call<{ connections: Connection[] }>('/api/admin/connections', 'No se pudieron leer las claves.'), call<SpendPayload>('/api/admin/spend', 'No se pudo leer el gasto del mes.')]);
    if (mine !== turn.current) return;
    for (const result of [keys, money]) if (result.status === 'rejected' && [401, 403].includes((result.reason as { status?: number }).status ?? 0)) onSessionLost();
    setItems(keys.status === 'fulfilled' ? keys.value.connections : null); setError(keys.status === 'rejected' ? (keys.reason as Error).message : '');
    setSpend(money.status === 'fulfilled' ? money.value : null); setSpendError(money.status === 'rejected' ? (money.reason as Error).message : '');
    setBusy('');
  }, [onSessionLost]);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => { const key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key); }, []);

  const rows = useMemo(() => apiRows(items ?? [], spend), [items, spend]), list = rows.filter(r => show === 'todas' || r.group === show);
  const on = list.filter(r => r.configured), off = list.filter(r => !r.configured), row = list.find(r => r.provider === picked) ?? list[0];
  const all = spend ? pace(spend.global.spent_usd, spend.global.cap_usd) : null, broken = rows.filter(r => r.key === 'falla'), short = rows.filter(r => r.configured && (r.pace?.ends || r.pace?.empty));
  const wait = busy === 'load' ? '…' : '—', names = (some: ApiRow[]) => some.map(r => r.name).join(', ');

  async function run(what: string, action: () => Promise<string>) {
    setBusy(what); setError(''); setNotice('');
    try { const text = await action(); await load(); setNotice(text); } catch (e) { setError((e as Error).message); setBusy(''); }
  }
  const pick = (provider: string) => { setPicked(provider); setOpen(true); setSecret(''); setCap(''); };
  const line = (r: ApiRow) => <li key={r.provider}><button type="button" data-provider={r.provider} aria-pressed={row?.provider === r.provider} onClick={() => pick(r.provider)}>
    <span className="ap-row"><span className="bx-letter" aria-hidden="true">{r.name.slice(0, 1)}</span><span className="bx-name">{r.name}<small>{PURPOSE[r.provider]}</small></span>
      <span className={r.alert ? 'so-pill is-arreglar' : r.key === 'valida' ? 'so-pill is-mas' : 'so-pill'}>{r.alert ?? KEY[r.key]}</span></span>
    {r.configured && r.money && <span className="ap-use"><span className="pn-track" aria-hidden="true"><i className={r.pace?.empty || r.pace?.ends ? 'is-hot' : undefined} style={{ width: `${r.money.cap_usd > 0 ? Math.min(100, (r.money.spent_usd ?? 0) / r.money.cap_usd * 100) : 0}%` }} /></span>
      <span>{usd(r.money.spent_usd)}{r.money.partial ? '*' : ''} de {usd(r.money.cap_usd)}</span></span>}</button></li>;

  return <>
    <section aria-label="APIs y conexiones" className="pn sa ap" data-testid="apis">
      <div className="pn-bar"><h1>APIs</h1>
        <Segment<Show> label="Para qué sirven" options={[['todas', 'Todas'], ...Object.entries(GROUPS) as Array<[ApiGroup, string]>]} value={show} onChange={value => { setShow(value); setPicked(''); }} />
        <button type="button" className="pn-refresh" disabled={busy !== ''} aria-label="Actualizar APIs" title="Actualizar APIs" onClick={() => { setNotice(''); void load(); }}>{busy === 'load' ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
      {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={() => void load()}>Reintentar</button></div>}
      {spendError && <div className="alert error" role="alert"><span>{spendError}</span><button type="button" onClick={() => void load()}>Reintentar</button></div>}
      {notice && <p className="pn-hint is-ok" role="status">{notice}</p>}
      {spend && !spend.spent_readable && <p className="pn-hint" role="status">No se pudo leer lo gastado este mes. Mientras no se lea, la app no lanza búsquedas de pago.</p>}
      {spend && !spend.table_ok && <p className="pn-hint" role="status">No se pudieron leer los topes guardados: se usan los del servidor y ahora no se pueden cambiar.</p>}
      <div className="pn-kpis is-four">
        <Kpi testId="ap-spent" label="Gastado este mes" value={all ? usd(all.spent) : wait} of={all ? `de ${usd(all.cap)}` : undefined} sub={all ? all.spent === null ? 'Falta leer algún proveedor' : all.empty ? 'Tope alcanzado: no se gasta más' : `quedan ${usd(Math.max(0, all.cap - all.spent))} entre todos` : 'Sin leer'} />
        <Kpi testId="ap-forecast" label="Previsto a fin de mes" value={all ? usd(all.forecast === null ? null : Math.round(all.forecast * 100) / 100) : wait} sub={!all || all.forecast === null ? 'Sin leer' : all.empty ? 'ya no puede subir' : all.ends ? `llega al tope el ${date(all.ends)}` : 'no llega al tope'} />
        <Kpi testId="ap-broken" label="Claves que fallan" value={items ? int(broken.length) : wait} sub={!items ? 'Sin leer' : broken.length ? names(broken) : 'en la última prueba de cada una'} />
        <Kpi testId="ap-short" label="Se quedan sin tope" value={items && spend?.spent_readable ? int(short.length) : wait} sub={!items || !spend?.spent_readable ? 'Sin leer' : short.length ? names(short) : 'todas llegan a fin de mes'} />
      </div>
      <div className="ap-split">
        <div className="bx-list" data-testid="ap-list">
          {items && !list.length && <Note>No hay ninguna de este tipo.</Note>}
          <ul>{on.map(line)}</ul>
          {off.length > 0 && <><div className="bx-spent"><div><h2>Sin conectar</h2><p className="pn-sub">Pega su clave para empezar a usarlas.</p></div></div><ul className="is-spent">{off.map(line)}</ul></>}
          {rows.some(r => r.money?.partial) && <p className="pn-sub bx-say">* Como mínimo: alguna búsqueda no dijo cuánto costó.</p>}
        </div>
        <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Ficha de la API" data-testid="ap-detail">{row && <>
          <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
            <h2>{row.name}</h2><p className="so-text">{PURPOSE[row.provider]}</p>
            <span className={row.key === 'falla' ? 'so-pill is-arreglar' : row.key === 'valida' ? 'so-pill is-mas' : 'so-pill'}>{KEY[row.key]}</span>
            {row.last_test_at && <p className="pn-sub">Última prueba, {dateTime(row.last_test_at)}: {row.last_test_detail}</p>}</div>
          {row.money && row.pace && <section><h3>Este mes</h3>
            <p className="ap-big"><b>{usd(row.money.spent_usd)}{row.money.partial ? '*' : ''}</b> de {usd(row.money.cap_usd)}</p>
            {row.money.spent_usd !== null && row.money.cap_usd > 0 && <span className="pn-track ap-track" role="progressbar" aria-label={`Uso del tope de ${row.name}`} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.min(100, Math.round(row.money.spent_usd / row.money.cap_usd * 100))}><i className={row.pace.empty || row.pace.ends ? 'is-hot' : undefined} style={{ width: `${Math.min(100, row.money.spent_usd / row.money.cap_usd * 100)}%` }} /></span>}
            <p className="so-text">{row.money.cap_usd === 0 ? 'Con el tope a cero no gasta nada.' : row.pace.spent === null ? 'No se pudo leer lo gastado: no es cero.' : row.pace.empty ? 'Tope agotado: no busca más hasta el mes que viene.' : row.pace.ends ? `A este ritmo llega al tope el ${date(row.pace.ends)}.` : row.pace.spent === 0 ? 'Aún no ha gastado nada.' : 'A este ritmo llega a fin de mes.'}</p>
            <p className="pn-sub">{row.money.requests !== null && `${int(row.money.requests)} ${row.money.requests === 1 ? 'petición' : 'peticiones'}. `}{row.money.note.replace(/\.$/, '')}.</p>
            <p className="pn-sub">{ORIGIN[row.money.cap_source]}{row.money.cap_updated_at ? `, ${dateTime(row.money.cap_updated_at)}` : ''}.</p>
            {row.provider === 'apify' ? <button type="button" className="link-button" onClick={goApify}>Cambiar el tope y las cuentas en Apify</button>
              : owner && <form className="ap-form" onSubmit={e => { e.preventDefault(); void run('cap', async () => { const r = await call<{ message?: string }>('/api/admin/spend', 'No se pudo guardar el tope.', { method: 'POST', body: JSON.stringify({ provider: row.provider, monthly_usd: cap }) }); setCap(''); return r.message ?? 'Tope guardado.'; }); }}>
                <label htmlFor="ap-cap">Tope mensual (US$)<input id="ap-cap" type="number" min={0} max={5000} step="0.5" placeholder={String(row.money.cap_usd)} value={cap} onChange={e => setCap(e.target.value)} /></label>
                <button disabled={busy !== '' || !cap.trim() || !spend?.table_ok}>{busy === 'cap' ? 'Guardando…' : 'Guardar tope'}</button></form>}</section>}
          <section><h3>Clave</h3>
            <p className="so-text">{row.last4 ? `Termina en ${row.last4}` : row.configured ? 'Guardada en el servidor' : 'Todavía no hay clave'}{row.last4 && row.updated_at ? `, guardada el ${dateTime(row.updated_at)}` : ''}</p>
            {owner ? <form className="ap-form" onSubmit={e => { e.preventDefault(); void run('key', async () => { await call('/api/admin/connections', 'No se pudo guardar la clave.', { method: 'PUT', body: JSON.stringify({ provider: row.provider, secret }) }); setSecret(''); return `Clave de ${row.name} guardada.`; }); }}>
              <label htmlFor="ap-key">{row.last4 ? 'Cambiarla por otra' : 'Pegar la clave'}<input id="ap-key" type="password" autoComplete="off" aria-label={`Clave de ${row.name}`} value={secret} onChange={e => setSecret(e.target.value)} /></label>
              <button className="primary" disabled={busy !== '' || !secret.trim()}>{busy === 'key' ? 'Guardando…' : 'Guardar clave'}</button>
              {row.hint && /[:(]/.test(row.hint) && <p className="pn-sub" id="ap-hint">Formato: {row.hint}</p>}</form> : <p className="pn-sub">Solo el propietario puede guardar o borrar claves.</p>}
            {row.last4 && <div className="ap-acts"><button type="button" disabled={busy !== '' || (row.paid_probe && !owner)} onClick={() => void run('test', async () => { const r = await call<{ ok: boolean; detail: string }>('/api/admin/connections', 'No se pudo probar la clave.', { method: 'POST', body: JSON.stringify({ provider: row.provider }) }); return `${row.name}: ${r.detail}.`; })}>
              {busy === 'test' ? <LoaderCircle size={15} className="spin" /> : <PlugZap size={15} aria-hidden="true" />} Probar</button>
              {owner && <button type="button" disabled={busy !== ''} onClick={() => { if (window.confirm(`¿Borrar la clave de ${row.name}? Dejará de funcionar hasta que pegues otra.`)) void run('delete', async () => { await call(`/api/admin/connections?provider=${row.provider}`, 'No se pudo borrar la clave.', { method: 'DELETE' }); return `Clave de ${row.name} borrada.`; }); }}><Trash2 size={15} aria-hidden="true" /> Borrar</button>}
              {row.paid_probe && <p className="pn-sub">{owner ? 'Probar hace una búsqueda real y cuesta menos de un céntimo por petición.' : 'Probarla cuesta dinero: solo puede el propietario.'}</p>}</div>}</section>
        </>}</aside>
      </div>
    </section>
    <div className="sf-extra">
      <Fold title="Objetivo diario" sub="Cuántas ofertas buscas al día y en qué orden se gasta"><WaterfallPanel owner={owner} onSessionLost={onSessionLost} /></Fold>
      <Fold title="Qué rinde cada proveedor" sub="Gasto por candidatura enviada y por entrevista"><ProviderReturns items={rows} onSessionLost={onSessionLost} /></Fold>
      <Fold title="Ofertas reunidas por fuente" sub="Si ya hay bastantes para juzgarla"><SourceSample onSessionLost={onSessionLost} /></Fold>
      <Fold title="Salud del motor" sub="Última pasada, cuota y comprobaciones técnicas"><PlatformHealth onSessionLost={onSessionLost} /></Fold>
    </div>
  </>;
}
