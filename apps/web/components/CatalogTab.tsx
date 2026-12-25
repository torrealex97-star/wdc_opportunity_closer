'use client';
import { date } from '../lib/fmt';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ExternalLink, FileDown, LoaderCircle, RefreshCcw } from 'lucide-react';
import { download, toCsv } from '../lib/csv';
import { isApprovedStatus, lifecycleLabel, OFFER_STATES, offerStateLabel } from '../lib/offerStates';

// Todo el catálogo recogido por el motor, borradores incluidos. Lo que ve una alumna está en PreviewTab.
type Item = { id: string; original_title: string | null; company: string | null; source_url: string | null; source: string; editorial_status: string; opportunity_status: string; created_at: string };

async function get<T>(url: string, init?: RequestInit): Promise<T> {
  const response = await fetch(url, { headers: { 'Content-Type': 'application/json' }, ...init });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(typeof (data as { detail?: string }).detail === 'string' ? (data as { detail: string }).detail : 'La consulta falló.');
  return data as T;
}

export default function CatalogTab({ onSessionLost }: { onSessionLost: () => void }) {
  const [status, setStatus] = useState('');
  const [source, setSource] = useState('');
  const [text, setText] = useState('');
  const [items, setItems] = useState<Item[]>([]);
  const [total, setTotal] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');
  const load = useCallback(() => {
    setBusy(true); setError('');
    get<{ items: Item[]; total: number }>(`/api/admin/opportunities?limit=200${status ? `&status=${status}` : ''}${source ? `&source=${encodeURIComponent(source)}` : ''}`).then(d => { setItems(d.items); setTotal(d.total); })
      .catch(err => { if ((err as Error).message.includes('Sesión')) onSessionLost(); setError((err as Error).message); }).finally(() => setBusy(false));
  }, [status, source, onSessionLost]);
  useEffect(load, [load]);
  const sources = useMemo(() => [...new Set(items.map(i => i.source))].sort(), [items]);
  const q = text.trim().toLowerCase();
  const shown = items.filter(i => !q || `${i.original_title} ${i.company}`.toLowerCase().includes(q));
  function exportCsv() {
    const day = new Date().toISOString().slice(0, 10);
    download(`catalogo-${day}.csv`, toCsv(shown, [{ header: 'Título', value: r => r.original_title }, { header: 'Empresa', value: r => r.company }, { header: 'Fuente', value: r => r.source }, { header: 'Estado', value: r => offerStateLabel(r.editorial_status) }, { header: 'Vigencia', value: r => lifecycleLabel(r.opportunity_status) }, { header: 'Recogida', value: r => r.created_at }, { header: 'Enlace', value: r => r.source_url }]));
  }
  return <section aria-label="Catálogo del motor">
    <div className="search-panel admin-toolbar">
      <label className="grow" htmlFor="catalog-q">Buscar<input id="catalog-q" placeholder="Título o empresa" value={text} onChange={e => setText(e.target.value)} /></label>
        <label htmlFor="catalog-status">Estado<select id="catalog-status" value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(OFFER_STATES).map(([v, s]) => <option key={v} value={v}>{s.label}</option>)}</select></label>
        <label htmlFor="catalog-source">Fuente<select id="catalog-source" value={source} onChange={e => setSource(e.target.value)}><option value="">Todas</option>{sources.map(s => <option key={s} value={s}>{s}</option>)}</select></label>
      <button disabled={busy} onClick={load}>{busy ? <LoaderCircle size={15} className="spin" /> : <RefreshCcw size={15} />} Actualizar</button>
      <button disabled={busy || !shown.length} onClick={exportCsv}><FileDown size={15} /> Exportar CSV</button>
    </div>
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    <p className="card-meta" style={{ marginTop: 0, marginBottom: 16 }}>{`Todo lo que recogió el motor, borradores incluidos. ${busy ? '' : `${shown.length} mostradas${!q && total > items.length ? ` de ${total}; filtra para ver el resto` : ''}.`}`}</p>
    {busy ? <p className="muted"><LoaderCircle size={14} className="spin" /> Cargando…</p>
      : !shown.length ? <div className="empty"><h3>Sin resultados con estos filtros.</h3></div> : <div className="table-wrap"><table className="data-table">
        <thead><tr><th>Oferta</th><th>Fuente</th><th>Estado</th><th>Vigencia</th><th>Recogida</th><th /></tr></thead>
        <tbody>{shown.map(i => <tr key={i.id}><td className="primary-cell"><strong>{i.original_title ?? 'Sin título'}</strong><span>{i.company ?? 'Empresa no indicada'}</span></td>
          <td>{i.source}</td><td><span className={isApprovedStatus(i.editorial_status) ? 'status ok' : 'status'}>{offerStateLabel(i.editorial_status)}</span></td>
          <td>{lifecycleLabel(i.opportunity_status)}</td><td>{date(i.created_at)}</td>
          <td style={{ textAlign: 'right' }}>{i.source_url && <a href={i.source_url} target="_blank" rel="noopener noreferrer" aria-label={`Abrir el anuncio original de ${i.original_title}`}><ExternalLink size={14} /></a>}</td></tr>)}</tbody></table></div>}
  </section>;
}
