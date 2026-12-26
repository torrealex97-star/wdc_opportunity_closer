'use client';
import { dateTime as fmt, dec, int, usd } from '../lib/fmt';
import { useCallback, useEffect, useState } from 'react';
import { inView, perGood, sortPortals, type PortalStats, type SearchSort, type SearchView } from '../lib/searchBoard';
import { Kpi, Note, Segment, Spark } from './charts';
import SourceTargets from './SourceTargets';
import ApifyAccounts from './ApifyAccounts';
import AutoTune from './AutoTune';
import PortalActors from './PortalActors';
import { ArrowLeft, CloudDownload, LoaderCircle, Pencil, Play, Plus, RefreshCcw, Search, Trash2 } from 'lucide-react';

// Apify: el scraping se ejecuta en la infraestructura de Apify (con sus proxies), no en la nuestra. De pago por uso:
// nada se lanza solo salvo los actores marcados como diarios, con tope mensual y límites por ejecución.
type Actor = { id: string; label: string; actor: string; source: string; input_template: Record<string, unknown> | null; max_items: number; memory_mb: number; timeout_s: number; schedule_daily: boolean };
type Run = { id: string; actor_id: string; run_id: string; status: string; started_at: string; finished_at: string | null; items_total: number | null; harvested: number; cost_usd: number | null; error: string | null };
type PortalView = { id: string; name: string; plain: string; caution?: string; daily: boolean; maxItems: number; state: 'off' | 'new' | 'running' | 'ok' | 'trying' | 'down'; headline: string; detail: string; recipes: Array<{ name: string; actor: string; id: string | null; state: string; detail: string; added: boolean }>; retired: Array<{ id: string; name: string; actor: string }>; needs_more: boolean;
  priority: { approved: number | null; usd: number; per_usd: number | null; rank: number | null; note: string }; stats: PortalStats };
const RUN_CAP = 2, TEST_CAP = 0.5; // topes duros que la app pide a Apify (mismos valores que lib/apify.ts)
// Estado con palabras; el color solo acompaña.
const STATE: Record<PortalView['state'], [string, string]> = { ok: ['Funciona', 'is-mas'], running: ['Buscando ahora…', 'is-mantener'], trying: ['Esperando', ''], down: ['No funciona', 'is-arreglar'], new: ['Sin estrenar', ''], off: ['Apagado', ''] };
const RESULT = { running: 'Buscando…', ok: 'Terminó bien', empty: 'No encontró nada', failed: 'Falló' } as const;
const VIEWS: Array<[SearchView, string]> = [['', 'Todos'], ['diaria', 'Cada día'], ['fallos', 'Con fallos'], ['apagada', 'Apagados']];
const when = (next: PortalStats['next']) => next.kind === 'off' ? 'No busca sola' : next.kind === 'running' ? 'Ahora' : next.kind === 'soon' ? 'Próxima pasada' : `Desde ${fmt(next.at, 'Europe/Madrid')}`;
type Data = { portals?: PortalView[]; actors: Actor[]; runs: Run[]; presets: Array<{ label: string; actor: string; source: string }>; budget: { spent: number | null; limit: number; source?: 'propietario' | 'entorno' | 'defecto'; updated_by?: string | null; updated_at?: string | null; error?: string | null }; has_key: boolean };
type Form = { id?: string; label: string; actor: string; source: string; input_template: string; max_items: number; memory_mb: number; timeout_s: number; schedule_daily: boolean };
const blank: Form = { label: '', actor: '', source: '', input_template: '', max_items: 500, memory_mb: 1024, timeout_s: 900, schedule_daily: false };
const RUN: Record<string, string> = { RUNNING: 'Buscando…', SUCCEEDED: 'Terminada', FAILED: 'Falló', 'TIMED-OUT': 'Tardó demasiado', ABORTED: 'Cancelada' };

async function call<T>(init?: RequestInit): Promise<T> {
  const response = await fetch('/api/admin/apify', { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof (data as { detail?: string }).detail === 'string' ? (data as { detail: string }).detail : 'La operación falló.');
  return data as T;
}

export default function ApifyTab({ owner, onSessionLost, goApis }: { owner: boolean; onSessionLost: () => void; goApis: () => void }) {
  const [data, setData] = useState<Data | null>(null);
  const [form, setForm] = useState<Form | null>(null);
  const [fields, setFields] = useState<Array<{ name: string; type: string; required: boolean }> | null>(null);
  const [busy, setBusy] = useState(true);
  const [working, setWorking] = useState('');
  const [chosen, setView] = useState<SearchView | null>(null);
  const [sort, setSort] = useState<SearchSort>('buenas');
  const [text, setText] = useState('');
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const lost = useCallback((err: Error) => { if (err.message.includes('Sesión')) onSessionLost(); setError(err.message); }, [onSessionLost]);
  const load = useCallback(() => { setBusy(true); call<Data>().then(d => { setData(d); /* al abrir, los que buscan solos: los apagados estorban */ setView(v => v ?? (d.portals?.some(p => p.daily) ? 'diaria' : '')); setError(''); }).catch(lost).finally(() => setBusy(false)); }, [lost]);
  useEffect(load, [load]);
  // Mientras haya una búsqueda en curso, se recogen y refrescan los resultados solos cada 30 s (y, si una falla, entra el repuesto).
  const anyRunning = Boolean(data?.portals?.some(p => p.state === 'running'));
  useEffect(() => { if (!anyRunning) return; const t = setInterval(() => { call<Record<string, unknown>>({ method: 'POST', body: JSON.stringify({ action: 'harvest' }) }).catch(() => undefined).finally(load); }, 30000); return () => clearInterval(t); }, [anyRunning, load]);

  async function run(kind: string, action: () => Promise<string>) {
    setWorking(kind); setError(''); setNotice('');
    try { setNotice(await action()); load(); } catch (err) { lost(err as Error); } finally { setWorking(''); }
  }
  const post = (body: Record<string, unknown>) => call<Record<string, unknown>>({ method: 'POST', body: JSON.stringify(body) });
  const edit = (a: Actor) => { setFields(null); setForm({ id: a.id, label: a.label, actor: a.actor, source: a.source, input_template: a.input_template ? JSON.stringify(a.input_template, null, 2) : '', max_items: a.max_items, memory_mb: a.memory_mb, timeout_s: a.timeout_s, schedule_daily: a.schedule_daily }); };
  const actorName = (id: string) => data?.actors.find(a => a.id === id)?.label ?? '—';
  const portals = data?.portals ?? [], view = chosen ?? '', wait = busy && !data ? '…' : '—';
  const total = (pick: (p: PortalView) => number) => portals.reduce((n, p) => n + pick(p), 0);
  const counted = portals.length > 0 && portals.every(p => p.priority.approved !== null), good = total(p => p.priority.approved ?? 0), spent = total(p => p.priority.usd);
  const runs = total(p => p.stats.runs), failed = total(p => p.stats.failed), empty = total(p => p.stats.empty), quota = total(p => p.stats.quota), daily = portals.filter(p => p.daily).length;
  const shown = sortPortals(portals.filter(p => inView(p, view) && p.name.toLowerCase().includes(text.trim().toLowerCase())), sort);
  const current = shown.find(p => p.id === picked) ?? shown[0];
  const pick = (id: string) => { setPicked(id); setOpen(true); };
  const setDaily = (p: PortalView, on: boolean) => void run(`daily-${p.id}`, async () => { await post({ action: 'portal_daily', portal: p.id, on }); return on ? `Búsqueda diaria activada en ${p.name}.` : `Búsqueda diaria desactivada en ${p.name}.`; });

  return <section aria-label="Búsqueda automática" className="pn sa" data-testid="search-board">
    <div className="pn-bar"><h1>Búsqueda automática</h1>
      <div className="pn-filters">
        <select aria-label="Ordenar por" value={sort} onChange={e => setSort(e.target.value as SearchSort)}><option value="buenas">Más buenas</option><option value="coste">Más baratos</option><option value="fallos">Más fallos</option></select>
        <label className="so-find"><Search size={16} aria-hidden="true" /><input type="search" aria-label="Buscar portal" placeholder="Buscar portal" value={text} onChange={e => setText(e.target.value)} /></label></div>
      <button type="button" className="pn-refresh" disabled={working !== '' || busy} aria-label="Actualizar resultados" title="Actualizar resultados" onClick={() => void run('refresh', async () => { await post({ action: 'harvest' }); return 'Resultados actualizados.'; })}>{working === 'refresh' || busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <p className="pn-hint is-ok" role="status">{notice}</p>}
    {data && !data.has_key && <p className="pn-hint sa-key" role="alert"><span>Antes de buscar falta conectar tu cuenta de Apify: copia tu «Personal API token» en <a href="https://console.apify.com/account/integrations" target="_blank" rel="noopener noreferrer">Apify</a> y pégalo en APIs.</span><button type="button" onClick={goApis}>Ir a pegar la clave</button></p>}
    <div className="pn-detail-split">
      <div>
        <div className="pn-kpis is-four">
          <Kpi testId="search-good" label="Ofertas buenas" value={counted ? int(good) : wait} sub={data ? `de ${int(total(p => p.stats.found))} encontradas en 30 días` : busy ? 'Leyendo…' : 'No se pudo leer'} />
          <Kpi testId="search-cost" label="Coste por buena" value={counted && good && spent ? dec(spent / good, 2) : wait} of={counted && good && spent ? 'US$' : undefined} sub={data ? `Este mes: ${usd(data.budget.spent)} de ${usd(data.budget.limit)}` : ''} />
          <Kpi testId="search-fails" label="Búsquedas sin resultado" value={data ? int(failed + empty) : wait} of={data ? `de ${int(runs)}` : undefined} sub={!data ? '' : quota ? `${int(quota)} por falta de saldo` : failed || empty ? `${int(failed)} fallaron, ${int(empty)} vacías` : 'Todas trajeron ofertas'} />
          <Kpi testId="search-daily" label="Buscan solos" value={data ? int(daily) : wait} of={data ? `de ${int(portals.length)}` : undefined} sub="portales cada día" />
        </div>
        <div className="pn-compare"><Segment label="Ver" options={VIEWS.map(([id, label]) => [id, `${label} ${portals.filter(p => inView(p, id)).length}`] as [SearchView, string])} value={view} onChange={next => { setView(next); setPicked(''); }} /></div>
        <div className="pn-table"><table data-testid="search-table">
          <caption className="sr-only">Portales con sus ofertas buenas, coste, fallos y próxima búsqueda</caption>
          <thead><tr><th scope="col">Portal</th><th scope="col" className="is-left">Buenas de encontradas</th><th scope="col" className="is-left is-extra">14 días</th><th scope="col" className="is-extra">US$ por buena</th><th scope="col" className="is-extra">Sin resultado</th><th scope="col" className="is-left is-extra">Próxima</th><th scope="col">Cada día</th></tr></thead>
          <tbody>{shown.map(p => { const each = perGood(p); return <tr key={p.id} data-portal={p.id} className={current?.id === p.id ? 'is-on' : undefined} onClick={() => pick(p.id)}>
            <th scope="row"><button type="button" aria-pressed={current?.id === p.id}>{p.name}</button><small>{STATE[p.state][0]}</small></th>
            <td className="is-left">{p.stats.runs ? <span className="so-hit"><span className="pn-track" aria-hidden="true"><i style={{ width: `${p.stats.found && p.priority.approved ? Math.min(100, p.priority.approved / p.stats.found * 100) : 0}%` }} /></span><span><b>{int(p.priority.approved)}</b> <span className="pn-sub">de {int(p.stats.found)}</span></span></span> : <span className="pn-sub">Sin búsquedas</span>}</td>
            <td className="is-left is-extra">{p.stats.trend.some(Boolean) ? <Spark values={p.stats.trend} /> : '—'}</td>
            <td className="is-extra">{each === null ? '—' : dec(each, 2)}</td>
            <td className="is-extra">{p.stats.runs ? <>{int(p.stats.failed + p.stats.empty)} <span className="pn-sub">de {int(p.stats.runs)}</span></> : '—'}</td>
            <td className="is-left is-extra sa-next">{when(p.stats.next)}</td>
            <td>{owner ? <label className="sa-switch" onClick={e => e.stopPropagation()}><input type="checkbox" role="switch" aria-label={`Buscar cada día en ${p.name}`} checked={p.daily} disabled={working !== ''} onChange={e => setDaily(p, e.target.checked)} /></label> : p.daily ? 'Sí' : 'No'}</td></tr>; })}
            {!shown.length && <tr className="is-label"><td colSpan={7}><Note>{busy ? 'Leyendo…' : error ? 'No se pudo leer' : 'Ningún portal con estos filtros'}</Note></td></tr>}</tbody></table></div>
        <p className="pn-sub so-rule">Si un buscador falla, la app prueba otro sola. Lo encontrado entra como borrador: nada se publica sin tu aprobación. «Próxima» es orientativa: si el saldo del día no llega, pasan primero los portales con más buenas por dólar.</p>
      </div>
      <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Detalle del portal" data-testid={current ? `portal-${current.id}` : undefined}>{current && data && <>
        <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
          <h2>{current.name}</h2><span className={`so-pill ${STATE[current.state][1]}`}>{STATE[current.state][0]}</span>
          <p>{current.state !== 'ok' && current.state !== 'running' ? `${current.headline}. ` : ''}{current.detail}</p>{current.caution && <p className="pn-sub">{current.caution}</p>}</div>
        <section><h3>Qué rinde</h3><p className="so-text" data-testid={`portal-priority-${current.id}`}>{current.priority.note}</p>{current.stats.fresh !== null && <p className="pn-sub">{int(current.stats.fresh)} ofertas eran nuevas; el resto ya se conocía.</p>}</section>
        <section><h3>Últimas búsquedas</h3>{current.stats.recent.length ? <ul className="sa-recent">{current.stats.recent.map(r => <li key={r.at}><span>{fmt(r.at, 'Europe/Madrid')}<small>{RESULT[r.result]}</small></span><span>{r.result === 'ok' ? `${int(r.found)} ofertas` : ''}<small>{r.usd === null ? r.result === 'running' ? '' : 'Coste sin saber' : usd(r.usd)}</small></span></li>)}</ul> : <Note>Ninguna en 30 días</Note>}</section>
        <section className="sa-actors"><PortalActors key={current.id} portal={current} owner={owner} busy={working !== ''} post={post} run={run} /></section>
        {owner ? <div className="pn-detail-foot sa-foot">
          <button type="button" className="primary" disabled={working !== '' || !data.has_key} onClick={() => { if (window.confirm(`Buscar ofertas en ${current.name}. Tope de ${usd(RUN_CAP)} por búsqueda (hasta ${current.maxItems} ofertas). ¿Seguir?`)) void run(`go-${current.id}`, async () => (await post({ action: 'search_now', portal: current.id }) as { message: string }).message); }}>{working === `go-${current.id}` ? <LoaderCircle size={14} className="spin" /> : <CloudDownload size={14} />} Buscar ahora</button>
          <button type="button" disabled={working !== '' || !data.has_key} onClick={() => { if (window.confirm(`Prueba pequeña en ${current.name}: máximo 10 ofertas y un tope de ${usd(TEST_CAP)}. ¿Lanzarla?`)) void run(`test-${current.id}`, async () => (await post({ action: 'search_now', portal: current.id, test: true }) as { message: string }).message); }}>{working === `test-${current.id}` ? <LoaderCircle size={14} className="spin" /> : <Play size={14} />} Probar con 10 ofertas</button></div>
          : <p className="pn-sub sa-only">Solo el propietario puede lanzar búsquedas.</p>}
      </>}</aside>
    </div>
    <div className="sa-below">
    <AutoTune onSessionLost={onSessionLost} />
    <ApifyAccounts owner={owner} onSessionLost={onSessionLost} onCap={load} />
    <SourceTargets owner={owner} onSessionLost={onSessionLost} />
    <details className="search-panel" style={{ marginBottom: 24 }} data-testid="apify-advanced"><summary><strong>Opciones avanzadas</strong>&nbsp;<span className="card-meta" style={{ margin: 0 }}>(solo si sabes lo que haces: añadir un buscador a mano)</span></summary>
    <div style={{ marginTop: 16 }}>
    <div className="admin-toolbar" style={{ justifyContent: 'space-between' }}>
      <h2 className="section-title" style={{ margin: 0 }}>Actores</h2>
      <div className="admin-toolbar" style={{ margin: 0 }}>
        <button disabled={busy} onClick={load}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />} Actualizar</button>
        <button disabled={working !== ''} onClick={() => void run('harvest', async () => { const r = await post({ action: 'harvest' }) as { results: Array<{ done: boolean; harvested: number }> }; return r.results.length ? `Recogidas ${r.results.length} ejecución(es): ${r.results.map(x => `${x.harvested} elementos${x.done ? '' : ' (continúa)'}`).join(', ')}.` : 'No hay ejecuciones pendientes de recoger.'; })}>{working === 'harvest' ? <LoaderCircle size={15} className="spin" /> : <CloudDownload size={15} />} Recoger resultados</button>
        {owner && <button className="primary" onClick={() => { setFields(null); setForm({ ...blank }); }}><Plus size={15} /> Añadir actor</button>}
      </div>
    </div>
    {owner && !data?.actors.length && data?.presets.map(p => <div className="search-panel admin-toolbar" key={p.actor} style={{ alignItems: 'center' }}>
      <span style={{ flex: '1 1 300px' }}><strong>{p.label}</strong><span className="card-meta" style={{ display: 'block', margin: 0 }}>{p.actor} · envoltorio de JobSpy mantenido por un autor de la comunidad (poco usado): comprueba su ficha antes de fiarte.</span></span>
      <button onClick={() => { setFields(null); setForm({ ...blank, label: p.label, actor: p.actor, source: p.source }); }}><Plus size={14} /> Usar este actor</button></div>)}
    {!busy && !data?.actors.length ? <div className="empty"><h3>Aún no hay actores configurados.</h3><p className="card-meta">Añade uno (por ejemplo JobSpy) con «Añadir actor».</p></div> : data && <div className="table-wrap" style={{ marginBottom: 24 }}><table className="data-table">
      <thead><tr><th>Actor</th><th>Fuente</th><th className="num">Máx. elementos</th><th>Límites</th><th>Diario</th><th /></tr></thead>
      <tbody>{data.actors.map(a => <tr key={a.id}>
        <td className="primary-cell"><strong>{a.label}</strong><span>{a.actor}</span></td><td>{a.source}</td><td className="num">{a.max_items}</td><td>{a.memory_mb} MB · {Math.round(a.timeout_s / 60)} min</td>
        <td><span className={a.schedule_daily ? 'status ok' : 'status'}>{a.schedule_daily ? 'Sí' : 'No'}</span></td>
        <td style={{ textAlign: 'right', whiteSpace: 'nowrap' }}>{owner && <>
          <button disabled={working !== ''} onClick={() => { if (window.confirm(`¿Lanzar «${a.label}» ahora? Gasta crédito de Apify (hasta ${a.max_items} elementos).`)) void run(`start-${a.id}`, async () => { await post({ action: 'start', id: a.id }); return 'Ejecución lanzada en Apify. Los resultados entran solos al terminar (o con «Recoger resultados»).'; }); }}>{working === `start-${a.id}` ? <LoaderCircle size={14} className="spin" /> : <Play size={14} />} Lanzar ahora</button>{' '}
          <button onClick={() => edit(a)} aria-label={`Editar ${a.label}`}><Pencil size={14} /></button>{' '}
          <button disabled={working !== ''} onClick={() => { if (window.confirm(`¿Borrar «${a.label}»? Se borra también su historial de ejecuciones.`)) void run('del', async () => { await post({ action: 'delete', id: a.id }); return 'Actor borrado.'; }); }} aria-label={`Borrar ${a.label}`}><Trash2 size={14} /></button></>}</td></tr>)}</tbody></table></div>}
    {form && owner && <form className="search-panel" style={{ marginBottom: 24, display: 'grid', gap: 14 }} onSubmit={e => { e.preventDefault(); void run('save', async () => { await post({ action: 'save', ...form }); setForm(null); return 'Actor guardado.'; }); }}>
      <h3 style={{ fontSize: 15 }}>{form.id ? 'Editar actor' : 'Añadir actor'}</h3>
      <div className="review-grid"><label htmlFor="ap-label">Nombre<input id="ap-label" required maxLength={80} value={form.label} onChange={e => setForm({ ...form, label: e.target.value })} /></label>
        <label htmlFor="ap-actor">Actor de Apify<input id="ap-actor" required placeholder="propietario/nombre" value={form.actor} onChange={e => setForm({ ...form, actor: e.target.value })} /></label></div>
      <div className="review-grid"><label htmlFor="ap-source">Código de la fuente<input id="ap-source" required placeholder="apify-jobspy" value={form.source} onChange={e => setForm({ ...form, source: e.target.value.toLowerCase() })} /></label>
        <label htmlFor="ap-max">Máximo de elementos por ejecución<input id="ap-max" type="number" min={10} max={5000} value={form.max_items} onChange={e => setForm({ ...form, max_items: Number(e.target.value) })} /></label></div>
      <div className="review-grid"><label htmlFor="ap-mem">Memoria (MB)<input id="ap-mem" type="number" min={256} max={4096} step={256} value={form.memory_mb} onChange={e => setForm({ ...form, memory_mb: Number(e.target.value) })} /></label>
        <label htmlFor="ap-time">Tiempo máximo (segundos)<input id="ap-time" type="number" min={60} max={3600} value={form.timeout_s} onChange={e => setForm({ ...form, timeout_s: Number(e.target.value) })} /></label></div>
      <label htmlFor="ap-tpl">Plantilla de entrada (opcional)<textarea id="ap-tpl" rows={6} placeholder='Vacío = se adapta al esquema del actor. Ejemplo: {"search_term": "{{query}}", "location": "{{location}}", "results_wanted": "{{max_items}}"}' value={form.input_template} onChange={e => setForm({ ...form, input_template: e.target.value })} /></label>
      <p className="card-meta" style={{ margin: 0 }}>Marcadores: {'{{query}}'}, {'{{location}}'}, {'{{country}}'}, {'{{max_items}}'}, {'{{hours_old}}'}, {'{{sites}}'}. {fields && <>Campos del actor: {fields.map(f => `${f.name} (${f.type}${f.required ? ', obligatorio' : ''})`).join(' · ')}.</>}</p>
      <label className="check-label" style={{ flexDirection: 'row', alignItems: 'center' }}><input type="checkbox" checked={form.schedule_daily} onChange={e => setForm({ ...form, schedule_daily: e.target.checked })} /> Lanzar cada día automáticamente (gasta crédito a diario, dentro del tope mensual)</label>
      <div className="admin-toolbar" style={{ margin: 0 }}>
        <button className="primary" disabled={working !== ''}>{working === 'save' ? <LoaderCircle size={15} className="spin" /> : null} Guardar</button>
        <button type="button" disabled={!form.actor || working !== ''} onClick={() => void run('schema', async () => { const r = await post({ action: 'schema', actor: form.actor }) as { fields: Array<{ name: string; type: string; required: boolean }> }; setFields(r.fields); return `El actor tiene ${r.fields.length} campos de entrada.`; })}>Ver campos del actor</button>
        <button type="button" onClick={() => setForm(null)}>Cancelar</button></div>
    </form>}
    <h3>Historial técnico</h3>
    {!data?.runs.length ? <p className="muted">Aún no se ha lanzado ninguna.</p> : <div className="table-wrap"><table className="data-table">
      <thead><tr><th>Inicio</th><th>Actor</th><th>Estado</th><th className="num">Recogidos</th><th className="num">Coste (USD)</th><th>Detalle</th></tr></thead>
      <tbody>{data.runs.map(r => <tr key={r.id}><td>{fmt(r.started_at)}</td><td>{actorName(r.actor_id)}</td>
        <td><span className={r.status === 'SUCCEEDED' && r.finished_at ? 'status ok' : r.status === 'RUNNING' || r.status === 'SUCCEEDED' ? 'status' : 'status bad'}>{r.status === 'SUCCEEDED' && !r.finished_at ? 'Recogiendo' : RUN[r.status] ?? r.status}</span></td>
        <td className="num">{r.harvested}</td><td className="num">{r.cost_usd == null ? '—' : usd(Number(r.cost_usd), 3)}</td><td>{r.error ?? (r.finished_at ? `Terminó ${fmt(r.finished_at)}` : '')}</td></tr>)}</tbody></table></div>}
    </div></details>
    </div>
  </section>;
}
