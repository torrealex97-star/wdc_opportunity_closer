'use client';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';
import type { LogRow, SyncResult, SyncSettings } from '../lib/accessSync';
import type { Change } from '../lib/accessPlan';
import { dateTime, int } from '../lib/fmt';
import { api } from './AdminShell';
import { Kpi, Note, Panel } from './charts';

// Accesos según Scalix: quién gana, pierde o recupera el acceso, y por qué. En simulación solo se enseña.
type View = { ready: boolean; settings: SyncSettings | null; log: LogRow[] };
type Plan = Extract<SyncResult, { ok: true }>;
const DOES: Record<Change['action'], string> = { add: 'Entra', pause: 'Se pausa', resume: 'Vuelve' };
const DID: Record<Change['action'], string> = { add: 'Entró', pause: 'Pausada', resume: 'Volvió' };
const plural = (n: number, one: string, many: string) => `${int(n)} ${n === 1 ? one : many}`;

export default function AccessSync({ owner, onSessionLost, onChanged }: { owner: boolean; onSessionLost: () => void; onChanged: () => void }) {
  const [view, setView] = useState<View | null>(null);
  const [result, setResult] = useState<Plan | null>(null);
  const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState('load');
  const [url, setUrl] = useState(''); const [secret, setSecret] = useState(''); const [grace, setGrace] = useState('');

  const run = useCallback(async (name: string, work: () => Promise<void>) => {
    setBusy(name); setError(''); setNotice('');
    try { await work(); } catch (e) { const text = (e as Error).message; if (text.includes('Sesión')) onSessionLost(); setError(text); } finally { setBusy(''); }
  }, [onSessionLost]);
  const post = <T,>(body: object) => api<T>('student-access', { method: 'POST', body: JSON.stringify(body) });
  const read = useCallback(async () => { const next = await api<View>('student-access'); setView(next); setGrace(String(next.settings?.grace_days ?? 10)); return next; }, []);
  const load = useCallback(() => run('load', async () => {
    if (!(await read()).settings) { setResult(null); return; }
    try { setResult(await post<Plan>({ action: 'check' })); } catch (e) { setResult(null); throw e; } finally { await read(); }
  }), [run, read]);
  useEffect(() => { void load(); }, [load]);

  const connect = (event: React.FormEvent) => { event.preventDefault(); void run('save', async () => {
    await post({ action: 'save', url, secret }); setSecret(''); setUrl(''); await read(); setResult(await post<Plan>({ action: 'check' })); setNotice('Scalix conectado. Está en simulación: mira qué cambiaría antes de encenderla.');
  }); };
  const save = (body: object, text: string) => run('save', async () => { await post({ action: 'save', ...body }); await read(); setResult(await post<Plan>({ action: 'check' })); setNotice(text); });
  const apply = (confirm: boolean) => run('apply', async () => {
    const done = await post<Plan>({ action: 'apply', confirm }); await read(); setResult(await post<Plan>({ action: 'check' })); onChanged();
    setNotice([plural(done.applied, 'cambio hecho', 'cambios hechos'), done.failed && plural(done.failed, 'no se pudo hacer', 'no se pudieron hacer'), done.emailsFailed && plural(done.emailsFailed, 'correo no salió', 'correos no salieron')].filter(Boolean).join(' · ') + '.');
  });

  if (!view) return <div className="sb-page">{error ? <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={() => void load()}>Reintentar</button></div> : <Note>Cargando…</Note>}</div>;
  const { settings, log } = view, plan = result?.plan, of = (action: Change['action']) => plan?.changes.filter(change => change.action === action) ?? [];
  const live = settings?.live === true, spin = (name: string) => busy === name && <LoaderCircle size={15} className="spin" aria-hidden="true" />;
  const summary = plan && `${plural(of('add').length, 'alumna entra', 'alumnas entran')}, ${plural(of('pause').length, 'se pausa', 'se pausan')} y ${plural(of('resume').length, 'vuelve', 'vuelven')}`;

  return <div className="sb-page as" data-testid="access-sync">
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <p className="pn-hint is-ok" role="status">{notice}</p>}
    {!view.ready ? <Note>Esta parte todavía no está activada en la base de datos. Las alumnas se siguen añadiendo y pausando a mano.</Note>
      : !settings ? <Panel title="Conecta Scalix para dar y quitar accesos solo">
        <p className="as-lead">Quien compra entra, quien deja de pagar se pausa y quien pide la devolución pierde el acceso. Al conectar no cambia nada: primero verás a quién afectaría.</p>
        {owner ? <form className="as-form" onSubmit={connect}>
          <p>En Scalix, abre <strong>Configuración → Conectar otra app</strong>, pulsa «Conectar app» y copia aquí la dirección de API y la clave.</p>
          <label>Dirección de API<input type="url" required value={url} onChange={e => setUrl(e.target.value)} placeholder="https://…/api/conexiones/clientes" /></label>
          <label>Clave<input type="password" autoComplete="off" required value={secret} onChange={e => setSecret(e.target.value)} /></label>
          <button className="primary" disabled={busy === 'save'}>{spin('save')} Probar y conectar</button></form> : <Note>La conecta el propietario.</Note>}
      </Panel> : <>
        <section className={live ? 'as-state is-live' : 'as-state'}>
          <div><h2>{live ? 'Los accesos siguen a Scalix' : 'En simulación: no cambia ningún acceso'}</h2>
            <p>{summary ? live ? `Pendiente ahora: ${summary}.` : `Si la enciendes: ${summary}.` : 'No se ha podido comprobar qué cambiaría.'}{settings.last_run_at && ` Última comprobación: ${dateTime(settings.last_run_at, 'Europe/Madrid')}.`}</p></div>
          <div className="as-buttons">
            <button type="button" disabled={Boolean(busy)} onClick={() => void load()}>{spin('load')} Comprobar</button>
            {owner && live && !result?.needsConfirm && Boolean(plan?.changes.length) && <button type="button" className="primary" disabled={Boolean(busy)} onClick={() => void apply(false)}>{spin('apply')} Aplicar ahora</button>}
            {owner && !live && <button type="button" className="primary" disabled={Boolean(busy) || !plan} onClick={() => { if (window.confirm(`Al encender: ${summary}. Se hará solo cada mañana y quien entre recibirá su correo de acceso. ¿Encender?`)) void save({ live: true }, 'Encendida. Los cambios se harán mañana por la mañana, o ahora si pulsas «Aplicar ahora».'); }}>{spin('save')} Encender</button>}
          </div></section>
        {result?.needsConfirm && <div className="alert" role="status"><span>{result.held}</span>{owner && live && <button type="button" disabled={Boolean(busy)} onClick={() => { if (window.confirm(`${summary}. ¿Es correcto y se aplica ahora?`)) void apply(true); }}>Es correcto, aplicar</button>}</div>}
        <div className="pn-kpis is-four">
          <Kpi testId="as-add" label={live ? 'Entran' : 'Entrarían'} value={plan ? int(of('add').length) : '—'} sub="Han comprado y no tienen cuenta" />
          <Kpi testId="as-pause" label={live ? 'Se pausan' : 'Se pausarían'} value={plan ? int(of('pause').length) : '—'} sub={`Baja, devolución o más de ${plural(settings.grace_days, 'día', 'días')} sin pagar`} />
          <Kpi testId="as-resume" label={live ? 'Vuelven' : 'Volverían'} value={plan ? int(of('resume').length) : '—'} sub="Se pausaron por impago y ya pagaron" />
          <Kpi testId="as-same" label="Siguen igual" value={plan ? int(plan.same) : '—'} sub={plan ? `${int(plan.unlisted.length)} no están en Scalix` : ' '} /></div>
        {plan && <div className="as-cols">
          <Panel title={live ? 'Cambios pendientes' : 'Qué cambiaría'} testId="as-changes">{plan.changes.length ? <ul className="as-list">{plan.changes.map(change => <li key={change.email}><span title={change.email}>{change.email}</span><b className={`is-${change.action}`}>{DOES[change.action]}</b><small>{change.reason}</small></li>)}</ul> : <Note>Nada: todos los accesos coinciden con Scalix.</Note>}</Panel>
          <div className="as-side"><Panel title="Pagan tarde, aún con acceso" testId="as-late">{plan.late.length ? <ul className="as-list">{plan.late.map(row => <li key={row.email}><span title={row.email}>{row.email}</span><b>{plural(row.days, 'día', 'días')}</b><small>Se pausa al pasar de {settings.grace_days}</small></li>)}</ul> : <Note>Nadie va con retraso dentro del margen.</Note>}</Panel>
          <Panel title="No se tocan" testId="as-untouched">
            {plan.manual.length > 0 && <ul className="as-list">{plan.manual.map(row => <li key={row.id}><span title={row.email}>{row.email}</span>{owner && <button type="button" className="pn-link" disabled={Boolean(busy)} aria-label={`Que ${row.email} siga a Scalix`} onClick={() => void run('follow', async () => { await post({ action: 'follow', id: row.id }); setResult(await post<Plan>({ action: 'check' })); })}>Que siga a Scalix</button>}<small>Lo decidisteis a mano</small></li>)}</ul>}
            {plan.unlisted.length > 0 && <details><summary>{plural(plan.unlisted.length, 'cuenta no está', 'cuentas no están')} en Scalix</summary><ul className="as-list">{plan.unlisted.map(email => <li key={email}><span title={email}>{email}</span></li>)}</ul></details>}
            {plan.reserved > 0 && <p className="as-lead">{plural(plan.reserved, 'persona solo ha reservado: entra cuando empiece', 'personas solo han reservado: entran cuando empiecen')} a pagar.</p>}
            {!plan.manual.length && !plan.unlisted.length && !plan.reserved && <Note>Todas las cuentas siguen a Scalix.</Note>}</Panel>
          <Panel title="Últimos cambios" testId="as-log">{log.length ? <ul className="as-list">{log.map((row, i) => <li key={`${row.created_at}${i}`}><span title={row.email ?? ''}>{row.email ?? 'Alumna dada de baja'}</span><b className={`is-${row.action}`}>{DID[row.action]}</b><small>{row.reason} · {dateTime(row.created_at, 'Europe/Madrid')}</small></li>)}</ul> : <Note>Todavía no ha cambiado ningún acceso.</Note>}</Panel></div></div>}
        {owner && <section className="as-foot">
          <form onSubmit={e => { e.preventDefault(); void save({ grace_days: Number(grace) }, 'Margen guardado.'); }}><label>Días de margen antes de pausar<input type="number" min={0} max={90} required value={grace} onChange={e => setGrace(e.target.value)} /></label>{grace !== String(settings.grace_days) && <button disabled={Boolean(busy)}>Guardar</button>}</form>
          <div>{live && <button type="button" className="pn-link" disabled={Boolean(busy)} onClick={() => void save({ live: false }, 'Vuelve a estar en simulación: no se cambiará ningún acceso.')}>Volver a simulación</button>}
            <button type="button" className="pn-link" disabled={Boolean(busy)} onClick={() => { if (window.confirm('¿Desconectar Scalix? Los accesos se quedan como están y se vuelven a llevar a mano.')) void run('save', async () => { await api('student-access', { method: 'DELETE' }); setResult(null); await read(); }); }}>Desconectar Scalix</button></div></section>}
      </>}
  </div>;
}
