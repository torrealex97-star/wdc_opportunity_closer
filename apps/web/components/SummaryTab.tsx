'use client';
import { useCallback, useEffect, useState } from 'react';
import { AlertTriangle, ArrowRight, LoaderCircle, RefreshCcw, ServerCrash, Sparkles, Target, Wallet } from 'lucide-react';
import CommandCenter from './CommandCenter';
import CatalogStateDonut from './CatalogStateDonut';
import SourceControl from './SourceControl';
import MissionPanel from './MissionPanel';
import { studentQuery, type StudentQuery } from '../lib/studentQuery';

// Resumen: cuánto falta para el objetivo (ofertas de closer en España visibles para las alumnas) y qué hacer ahora.
export const TARGET_CLOSERS_ES = 20;
type Overview = { external?: { pending: number; exceptions?: number; counts?: Record<string, number> | null; sources: Array<{ source: string; live: number; approved: number }> }; engine: { catalog_active: number; last_run: { day: string; status: string } | null } | null; engine_reason?: 'allowance' | 'timeout' | 'down' | null; engine_http_status?: number | null; sources: Array<{ code: string; name: string; run_status: string | null }>; pool: { eligible: number | null; by_role: Record<string, number> } };
type Student = { items: Array<{ id: string }>; total: number };
type Go = (tab: 'inbox' | 'quick' | 'external' | 'apify' | 'review' | 'catalog' | 'sources' | 'apis' | 'engine') => void;

// Por qué el motor no da datos. Una pausa de cuota de plataforma NO es una caída: se levanta sola cuando la
// cuota del mes se reinicia, y decir «no responde» a secas obligaba a adivinar qué hacer.
const ENGINE_CAUSE: Record<string, string> = {
  allowance: 'está en pausa por cuota de hosting (la plataforma responde 429)',
  timeout: 'no responde a tiempo (más de 20 s)',
  down: 'no responde',
};
const ENGINE_SHORT: Record<string, string> = { allowance: 'pausa de cuota', timeout: 'no responde', down: 'no responde' };

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    const fail = data as { detail?: string; engine_down?: boolean };
    const error = new Error(typeof fail.detail === 'string' ? fail.detail : 'La consulta falló.');
    // Un fallo del motor se cuenta UNA vez: en el aviso con su causa. Repetirlo como error suelto hacía que el
    // resumen pareciera roto por dos sitios y escondía si había además un problema real de otra sección.
    (error as Error & { engine?: boolean }).engine = fail.engine_down === true;
    throw error;
  }
  return data as T;
}
// El titular cuenta con la MISMA definición que la vista de alumna (`lib/studentQuery`): sin perfiles extra
// (AE, SDR, mando) y con las bilingües incluidas. Antes pedía perfiles extra y excluía las bilingües, así que
// sumaba ofertas que ella no verá y restaba otras que sí ve. `extra` solo lo usa la tarjeta que lo dice en su
// nombre («todos los perfiles»).
const search = (role: StudentQuery['role'], extra = false) => get<Student>('/api/backend/opportunities/search', { method: 'POST', body: JSON.stringify(studentQuery({ role, market: 'ES', days: 10, include_extra_roles: extra })) });

// Objetivo del día y dinero del mes: lo que decide si hay que tocar algo en APIs. Dos lecturas independientes; si una
// falla, esa cifra es «—» con su causa, nunca 0 (y el resto del resumen sigue igual).
type Money = { qualified: number | null; target: number | null; gap: number | null; spent: number | null; cap: number | null; why: string };
async function readMoney(): Promise<Money> {
  const [wf, sp] = await Promise.all([
    get<{ state: { qualified_today: number | null; gap: number | null; target: { target: number } } }>('/api/admin/waterfall').catch((e: Error) => e),
    get<{ spent_readable: boolean; providers: Array<{ spent_usd: number | null; cap_usd: number }>; apify: { spent_usd: number | null; cap_usd: number } }>('/api/admin/spend').catch((e: Error) => e),
  ]);
  const why: string[] = [];
  let qualified: number | null = null, target: number | null = null, gap: number | null = null, spent: number | null = null, cap: number | null = null;
  if (wf instanceof Error) why.push(`objetivo: ${wf.message}`);
  else { qualified = wf.state.qualified_today; target = wf.state.target.target; gap = wf.state.gap; }
  if (sp instanceof Error) why.push(`gasto: ${sp.message}`);
  else {
    const all = [...sp.providers, sp.apify];
    cap = all.reduce((sum, row) => sum + row.cap_usd, 0);
    spent = all.every(row => row.spent_usd !== null) ? all.reduce((sum, row) => sum + (row.spent_usd ?? 0), 0) : null;
    if (spent === null) why.push('gasto: algún proveedor no se pudo leer, no se suma un total parcial');
  }
  return { qualified, target, gap, spent, cap, why: why.join(' · ') };
}
import { int, usd } from '../lib/fmt';

export default function SummaryTab({ go, onSessionLost }: { go: Go; onSessionLost: () => void }) {
  const [closers, setClosers] = useState<number | null>(null);
  const [allEs, setAllEs] = useState<number | null>(null);
  // null = no se pudo leer (se muestra «—», nunca 0): la cola del motor y la de fuentes externas son distintas.
  const [engineCounts, setEngineCounts] = useState<Record<string, number> | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const [money, setMoney] = useState<Money | null>(null);
  const load = useCallback(() => {
    setBusy(true); setError(''); setMoney(null);
    void readMoney().then(setMoney);
    // Cada consulta es independiente: si una falla, el resto del resumen se muestra igual.
    const errors: string[] = [];
    const safe = <T,>(p: Promise<T>) => p.catch((err: Error & { engine?: boolean }) => { if (!err.engine) errors.push(err.message); return null; });
    Promise.all([safe(search('closer')), safe(search(null, true)), safe(get<{ counts: Record<string, number> }>('/api/admin/opportunities?limit=1')), safe(get<Overview>('/api/admin/overview'))])
      .then(([c, a, o, ov]) => {
        // Una lectura fallida deja el hueco en «—», no el número de la carga anterior: con el motor en pausa,
        // conservar las cifras viejas hacía que el Resumen pareciera al día y escondía la pausa.
        setClosers(c ? c.items.length : null);
        setAllEs(a ? a.items.length : null);
        setEngineCounts(o ? o.counts : null);
        setOverview(ov);
        if (errors.some(m => m.includes('Sesión'))) onSessionLost();
        setError(errors[0] ?? '');
      }).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);

  // Un motor que no responde no son «0 ofertas»: el hueco va con «—» y su causa, y las cifras que sí se pueden
  // leer (fuentes externas, claves, alumnas) se siguen enseñando.
  const engineKnown = !!overview && overview.engine !== null;
  const engineCause = overview && !overview.engine ? ENGINE_CAUSE[overview.engine_reason ?? 'down'] : '';
  const engineShort = overview && !overview.engine ? ENGINE_SHORT[overview.engine_reason ?? 'down'] ?? 'sin datos' : '';
  const closersKnown = closers !== null;
  const visible = closers ?? 0;
  const pct = Math.min(100, Math.round((visible / TARGET_CLOSERS_ES) * 100));
  // Las excepciones humanas viven en DOS sitios: el catálogo del motor y las fuentes externas. Contar solo
  // el motor escondía la cola real (102 externas invisibles mientras la tarjeta decía 63).
  const extCounts = overview?.external?.counts ?? null;
  const engineExceptions = engineCounts ? engineCounts.needs_review ?? 0 : null;
  const extExceptions = extCounts ? extCounts.needs_review ?? 0 : null;
  const engineDrafts = engineCounts ? engineCounts.draft ?? 0 : null;
  const extDrafts = extCounts ? extCounts.draft ?? 0 : null;
  // Una suma con un sumando desconocido no es un total: si falta una cola, el número es «—» y se dice cuál falta.
  const exceptions = engineExceptions !== null && extExceptions !== null ? engineExceptions + extExceptions : null;
  const drafts = engineDrafts !== null && extDrafts !== null ? engineDrafts + extDrafts : null;
  const extPending = overview?.external?.pending ?? 0;
  const missing = [engineCounts === null ? `motor${engineShort ? ` (${engineShort})` : ''}` : '', extCounts === null ? 'fuentes externas' : ''].filter(Boolean);
  const gap = !busy && missing.length ? `sin datos: ${missing.join(' y ')}` : '';
  const show = (v: number | null) => busy ? '…' : v === null ? '—' : v;
  const failed = overview?.sources.filter(s => s.run_status === 'failed') ?? [];
  const poolClosers = overview?.pool.by_role.closer ?? 0;
  const reached = visible >= TARGET_CLOSERS_ES;
  const steps: Array<{ text: string; action: string; tab: Parameters<Go>[0] }> = [];
  // Cada aviso lleva a la cola que de verdad tiene trabajo; antes siempre abría la del motor.
  if (engineCause) steps.push({ text: `El motor ${engineCause}: sus ofertas y su catálogo no se pueden leer ahora. Todo lo demás (fuentes externas, claves, alumnas) sigue funcionando; mira el estado de la conexión en Fuentes.`, action: 'Ver fuentes', tab: 'sources' });
  if (extExceptions) steps.push({ text: `Hay ${extExceptions} oferta(s) de fuentes externas que la clasificación automática no pudo cerrar. Revisa solo esas.`, action: 'Ver excepciones externas', tab: 'external' });
  if (engineExceptions) steps.push({ text: `Hay ${engineExceptions} oferta(s) del motor que esperan criterio humano.`, action: 'Ver excepciones del motor', tab: 'review' });
  if (extPending > 0) steps.push({ text: `Hay ${extPending} borrador(es) de fuentes externas esperando la pasada automática (reglas + IA). No hace falta que las revises a mano.`, action: 'Clasificar ahora', tab: 'external' });
  if (failed.length) steps.push({ text: `${failed.length} fuente(s) fallan en la última recogida: ${failed.slice(0, 3).map(f => f.name).join(', ')}${failed.length > 3 ? '…' : ''}.`, action: 'Ver fuentes', tab: 'sources' });
  // «No quedan ofertas por revisar» solo se puede afirmar con las DOS colas leídas y en cero: con el motor
  // caído el total es «—», y decir que no queda nada sería justo lo contrario de lo que pasa.
  if (!reached && exceptions === 0 && extPending === 0 && !!overview) steps.push({ text: 'No quedan ofertas por revisar. Para llegar al objetivo hacen falta más: lanza un actor de Apify (scraping a escala sin proxies propios) o guarda las claves de InfoJobs, Adzuna y Jooble.', action: 'Abrir Apify', tab: 'apify' });
  if (reached && !steps.length) steps.push({ text: 'Objetivo cumplido. Prueba la vista de alumna para comprobar cómo se ve.', action: 'Probar ofertas', tab: 'catalog' });

  // Reparto del catálogo para el anillo: motor y fuentes externas sumados; si falta una cola, el valor es «—».
  const stateSum = (keys: string[]) => {
    const engine = engineCounts ? keys.reduce((sum, k) => sum + (engineCounts[k] ?? 0), 0) : null;
    const ext = extCounts ? keys.reduce((sum, k) => sum + (extCounts[k] ?? 0), 0) : null;
    return engine !== null && ext !== null ? engine + ext : null;
  };
  const donutParts = [
    { key: 'ok', label: 'Aprobadas o publicadas', value: stateSum(['approved', 'published']), color: 'var(--sage)' },
    { key: 'human', label: 'Necesitan criterio humano', value: exceptions, color: 'var(--warning)' },
    { key: 'draft', label: 'Sin clasificar (automático)', value: drafts, color: 'var(--accent)' },
    { key: 'out', label: 'Retiradas', value: stateSum(['withdrawn']), color: 'var(--secondary)' },
  ];
  const extSources = [...(overview?.external?.sources ?? [])].sort((a, b) => b.live - a.live).slice(0, 6);

  return <section aria-label="Resumen" className="dash">
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {!busy && engineCause && <div className="alert" role="status"><span>El motor {engineCause}. Las ofertas y el catálogo del motor van con «—»; el resto de secciones se lee con normalidad.</span></div>}
    <div className="admin-toolbar" style={{ justifyContent: 'flex-end' }}><button disabled={busy} onClick={load}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />} Actualizar</button></div>
    <article className="dash-hero">
      <div>
        <span className="eyebrow">OBJETIVO</span>
        <h2>Ofertas de closer en España visibles para las alumnas</h2>
        <p className="card-meta">Cuenta lo que una alumna ve hoy con perfil Closer, mercado España y publicadas en los últimos 10 días: la misma regla que su vista por defecto —sin perfiles extra (AE, SDR, mando) y con las bilingües incluidas—, solo ofertas aprobadas o publicadas que además cumplen las reglas del motor.</p>
        {closersKnown
          ? <div role="progressbar" aria-valuemin={0} aria-valuemax={TARGET_CLOSERS_ES} aria-valuenow={visible} aria-label="Progreso hacia el objetivo" className="hero-bar" style={{ marginTop: 16 }}>
            <div className={reached ? 'is-reached' : undefined} style={{ width: `${pct}%` }} /></div>
          : <p className="card-meta" style={{ marginTop: 16 }}>{busy ? 'Leyendo el catálogo…' : 'Sin datos del motor: el progreso no se puede medir ahora mismo.'}</p>}
      </div>
      <div className="hero-figure"><strong>{closers ?? (busy ? '…' : '—')}</strong><span>de {TARGET_CLOSERS_ES}</span></div>
      <span className={reached ? 'status ok' : 'status'} style={{ gridColumn: '1/-1', justifySelf: 'start' }}>{!closersKnown ? (busy ? '…' : 'Sin datos') : reached ? 'Cumplido' : `Faltan ${Math.max(0, TARGET_CLOSERS_ES - visible)}`}</span>
    </article>
    <div className="dash-kpis">
      <article className="dash-kpi" data-testid="kpi-visible">
        <span className="kpi-badge is-ok" aria-hidden="true"><Target size={18} /></span>
        <b>{allEs ?? '…'}</b>
        <span className="kpi-label">ofertas visibles en España (todos los perfiles)</span>
        <button type="button" onClick={() => go('catalog')}>Ver catálogo</button>
      </article>
      <article className="dash-kpi" data-testid="kpi-exceptions">
        <span className="kpi-badge is-alert" aria-hidden="true"><AlertTriangle size={18} /></span>
        <b>{show(exceptions)}</b>
        <span className="kpi-label">excepciones para ti: necesitan criterio humano</span>
        <p className="card-meta">{busy ? 'Leyendo las dos colas…' : `${engineExceptions ?? '—'} del motor · ${extExceptions ?? '—'} de fuentes externas${gap ? ` · ${gap}` : ''}`}</p>
        <button type="button" onClick={() => go('external')}>Revisar excepciones</button>
      </article>
      <article className="dash-kpi" data-testid="kpi-drafts">
        <span className="kpi-badge" aria-hidden="true"><Sparkles size={18} /></span>
        <b>{show(drafts)}</b>
        <span className="kpi-label">sin clasificar (automático): reglas + IA, sin ti</span>
        <p className="card-meta">{busy ? 'Leyendo las dos colas…' : `${engineDrafts ?? '—'} del motor · ${extDrafts ?? '—'} de fuentes externas${gap ? ` · ${gap}` : ''}`}</p>
        <button type="button" onClick={() => go('external')}>Ver la cola automática</button>
      </article>
      <article className="dash-kpi">
        <span className="kpi-badge is-ok" aria-hidden="true"><Target size={18} /></span>
        <b>{overview ? (engineKnown ? poolClosers : '—') : '…'}</b>
        <span className="kpi-label">listas para aprobar (cualquier mercado): de perfil closer que ya cumplen las reglas</span>
        <button type="button" onClick={() => go('review')}>Aprobar</button>
      </article>
      <article className="dash-kpi" data-testid="summary-money">
        <span className="kpi-badge" aria-hidden="true"><Wallet size={18} /></span>
        <b>{money === null ? '…' : money.qualified === null ? '—' : money.qualified}</b>
        <span className="kpi-label">{money?.target != null ? `cualificadas hoy (24 h) de ${money.target}` : 'cualificadas hoy (24 h)'}</span>
        <p className="card-meta">{money === null ? 'Leyendo el objetivo y el gasto…' : money.gap === null ? 'Hueco desconocido: las vías de pago no se lanzan.' : money.gap > 0 ? `Faltan ${money.gap}: el cron seguirá con las vías de pago.` : 'Objetivo cubierto: no se gasta más hoy.'}</p>
        <p className="card-meta">Gasto del mes: {money === null ? '…' : money.spent === null ? '—' : `${usd(money.spent)}${money.cap !== null ? ` de ${usd(money.cap)} de topes` : ''}`}{money?.why ? ` · ${money.why}` : ''}</p>
        <button type="button" onClick={() => go('apis')}>Ver APIs y topes</button>
      </article>
      <article className="dash-kpi" data-testid="kpi-failed">
        <span className="kpi-badge is-alert" aria-hidden="true"><ServerCrash size={18} /></span>
        <b>{overview ? (engineKnown ? failed.length : '—') : '…'}</b>
        <span className="kpi-label">fuentes con fallo {!overview || engineKnown ? `de ${overview?.sources.length ?? '…'} en el motor cloud` : 'sin datos del motor cloud'}</span>
        <button type="button" onClick={() => go('sources')}>Estado de fuentes</button>
      </article>
    </div>
    <div className="dash-two">
      <div className="dash-col"><CommandCenter onResolve={() => go('inbox')} onSessionLost={onSessionLost} /></div>
      <aside className="dash-col">
        <CatalogStateDonut parts={donutParts} note="Motor y fuentes externas sumados. Si una de las dos colas no se pudo leer, el anillo no se pinta: un total parcial no es un total." />
        <article className="dash-card dash-detail" data-testid="dash-sources">
          <div className="card-head"><div><span className="eyebrow">FUENTES EXTERNAS</span><h3 style={{ fontSize: 18, marginTop: 4 }}>Las que más están trayendo</h3></div></div>
          {!overview
            ? <p className="card-meta" style={{ marginTop: 12 }}>—: {busy ? 'leyendo…' : gap || 'no se pudo leer el resumen'}.</p>
            : !extSources.length
              ? <p className="card-meta" style={{ marginTop: 12 }}>Ninguna fuente externa ha traído ofertas todavía. Las claves se guardan en Fuentes.</p>
              : <div className="table-wrap"><table className="data-table"><caption className="card-meta" style={{ textAlign: 'left' }}>Recuento por fuente tal como lo devuelve el Resumen: vivas y aprobadas.</caption>
                <thead><tr><th scope="col">Fuente</th><th scope="col" className="num">Vivas</th><th scope="col" className="num">Aprobadas</th></tr></thead>
                <tbody>{extSources.map(row => <tr key={row.source}><th scope="row" style={{ fontWeight: 400 }}>{row.source}</th><td className="num">{int(row.live)}</td><td className="num">{int(row.approved)}</td></tr>)}</tbody></table></div>}
          <button type="button" style={{ marginTop: 12 }} onClick={() => go('sources')}>Abrir fuentes <ArrowRight size={14} /></button>
        </article>
      </aside>
    </div>
    <h2 className="section-title">Qué hacer ahora</h2>
    <MissionPanel onSessionLost={onSessionLost} go={tab => go(tab)} />
    <SourceControl onSessionLost={onSessionLost} goEngine={() => go('engine')} />
    <div className="card-grid" style={{ gridTemplateColumns: '1fr' }}>{steps.map((s, i) => <article className="source-card" key={`${s.tab}-${i}`}><div className="card-head"><p style={{ fontSize: 14 }}>{s.text}</p><button className="primary" style={{ flexShrink: 0, whiteSpace: 'nowrap' }} onClick={() => go(s.tab)}>{s.action} <ArrowRight size={14} /></button></div></article>)}</div>
  </section>;
}
