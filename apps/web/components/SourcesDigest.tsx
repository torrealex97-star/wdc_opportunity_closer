'use client';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle, RefreshCcw } from 'lucide-react';
import CatalogStateDonut from './CatalogStateDonut';
import { int } from '../lib/fmt';
import { studentQuery } from '../lib/studentQuery';

// Estas cifras estaban en el Resumen, donde competían con la decisión del día. Aquí se leen con calma y con
// su periodo al lado: cuánto hay sin clasificar, cuánto espera aprobación en cualquier mercado y cuánto se ve
// en España contando los perfiles extra. Es el mismo dato, en el sitio donde se arreglan las fuentes.
type Overview = {
  engine: { catalog_active: number } | null;
  external?: { counts?: Record<string, number> | null; sources: Array<{ source: string; live: number; approved: number }> };
  pool?: { eligible: number | null; by_role: Record<string, number> };
};

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error((data as { detail?: string }).detail ?? 'La consulta falló.');
  return data as T;
}

export default function SourcesDigest({ onSessionLost }: { onSessionLost: () => void }) {
  const [counts, setCounts] = useState<Record<string, number> | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [allEs, setAllEs] = useState<number | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setBusy(true); setError('');
    const errors: string[] = [];
    const safe = <T,>(p: Promise<T>) => p.catch((err: Error) => { if (!err.message.includes('Sesión')) errors.push(err.message); return null; });
    Promise.all([
      safe(get<{ counts: Record<string, number> }>('/api/admin/opportunities?limit=1')),
      safe(get<Overview>('/api/admin/overview')),
      safe(get<{ items: Array<{ id: string }> }>('/api/backend/opportunities/search', {
        method: 'POST',
        // Con perfiles extra a propósito: la cifra lo dice en su etiqueta y es la que se compara con la del titular.
        body: JSON.stringify(studentQuery({ role: null, market: 'ES', include_extra_roles: true })),
      })),
    ]).then(([c, ov, a]) => {
      setCounts(c ? c.counts : null);
      setOverview(ov);
      setAllEs(a ? a.items.length : null);
      if (errors.some(m => m.includes('Sesión'))) onSessionLost();
      setError(errors[0] ?? '');
    }).finally(() => setBusy(false));
  }, [onSessionLost]);
  useEffect(load, [load]);

  const extCounts = overview?.external?.counts ?? null;
  const sum = (keys: string[]) => {
    const engine = counts ? keys.reduce((total, k) => total + (counts[k] ?? 0), 0) : null;
    const ext = extCounts ? keys.reduce((total, k) => total + (extCounts[k] ?? 0), 0) : null;
    return engine !== null && ext !== null ? engine + ext : null;
  };
  const show = (value: number | null) => busy ? '…' : value === null ? '—' : int(value);
  const queue = sum(['needs_review']);
  const drafts = sum(['draft']);
  const parts = [
    { key: 'ok', label: 'Aprobadas o publicadas', value: sum(['approved', 'published']), color: 'var(--sage)' },
    { key: 'human', label: 'Necesitan criterio humano', value: queue, color: 'var(--warning)' },
    { key: 'draft', label: 'Sin clasificar (automático)', value: drafts, color: 'var(--accent)' },
    { key: 'out', label: 'Retiradas', value: sum(['withdrawn']), color: 'var(--secondary)' },
  ];
  const poolClosers = overview?.pool?.by_role?.closer ?? null;
  const extSources = [...(overview?.external?.sources ?? [])].sort((a, b) => b.live - a.live).slice(0, 6);
  const known = overview !== null;

  return <>
    <h2 className="section-title">Catálogo y cola</h2>
    <div className="admin-toolbar" style={{ justifyContent: 'space-between' }}>
      <p className="card-meta" style={{ margin: 0 }}>Motor y fuentes externas. Si una de las dos colas no se pudo leer, la cifra es «—»: un total parcial no es un total.</p>
      <button disabled={busy} onClick={load}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />} Actualizar</button>
    </div>
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    <div className="dash-kpis">
      <article className="dash-kpi" data-testid="sources-drafts">
        <b>{show(drafts)}</b>
        <span className="kpi-label">sin clasificar (automático): reglas + IA, sin ti</span>
      </article>
      <article className="dash-kpi" data-testid="sources-pool">
        <b>{overview ? show(poolClosers) : '…'}</b>
        <span className="kpi-label">listas para aprobar (cualquier mercado): de perfil closer que ya cumplen las reglas</span>
      </article>
      <article className="dash-kpi" data-testid="sources-all">
        <b>{show(allEs)}</b>
        <span className="kpi-label">visibles en España con perfiles extra (AE, SDR, mando): no es lo que ve la alumna</span>
      </article>
    </div>
    <div className="dash-two">
      <div className="dash-col">
        <CatalogStateDonut parts={parts} note="Motor y fuentes externas sumados. Si una de las dos colas no se pudo leer, el anillo no se pinta: un total parcial no es un total." />
      </div>
      <aside className="dash-col">
        <article className="dash-card dash-detail" data-testid="digest-sources">
          <div className="card-head"><div><span className="eyebrow">FUENTES EXTERNAS</span><h3 style={{ fontSize: 18, marginTop: 4 }}>Las que más están trayendo</h3></div></div>
          {!known
            ? <p className="card-meta" style={{ marginTop: 12 }}>—: {busy ? 'leyendo…' : 'no se pudo leer el resumen'}.</p>
            : !extSources.length
              ? <p className="card-meta" style={{ marginTop: 12 }}>Ninguna fuente externa ha traído ofertas todavía. Las claves se guardan en Fuentes.</p>
              : <div className="table-wrap"><table className="data-table"><caption className="card-meta" style={{ textAlign: 'left' }}>Recuento por fuente tal como lo devuelve el Resumen: vivas y aprobadas.</caption>
                <thead><tr><th scope="col">Fuente</th><th scope="col" className="num">Vivas</th><th scope="col" className="num">Aprobadas</th></tr></thead>
                <tbody>{extSources.map(row => <tr key={row.source}><th scope="row" style={{ fontWeight: 400 }}>{row.source}</th><td className="num">{int(row.live)}</td><td className="num">{int(row.approved)}</td></tr>)}</tbody></table></div>}
        </article>
      </aside>
    </div>
  </>;
}
