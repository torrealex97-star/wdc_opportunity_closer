'use client';
import { useCallback, useEffect, useState } from 'react';
import { dateTime, int } from '../lib/fmt';
import type { TuneView } from '../lib/autotuneView';
import { Note } from './charts';

// Qué se ajusta sola la búsqueda. Responde a una pregunta: «¿dónde está poniendo el esfuerzo la app y qué ha cambiado?». Solo informa: no hay nada que pulsar.
const GROUPS = [['impulsar', 'Busca más', 'dos veces al día'], ['normal', 'Como siempre', 'una vez al día'], ['explorar', 'Solo de prueba', 'cada 14 días']] as const;

export default function AutoTune({ onSessionLost }: { onSessionLost: () => void }) {
  const [data, setData] = useState<TuneView | null>(null), [error, setError] = useState('');
  const load = useCallback((signal?: AbortSignal) => { setError(''); fetch('/api/admin/autotune', { signal }).then(async r => {
    if (r.status === 401) return onSessionLost();
    const body = await r.json().catch(() => null); if (!r.ok || !body) throw new Error(); setData(body as TuneView);
  }).catch(() => { if (!signal?.aborted) setError('No se pudo leer qué ha cambiado la app.'); }); }, [onSessionLost]);
  useEffect(() => { const c = new AbortController(); load(c.signal); return () => c.abort(); }, [load]);
  return <section className="at" aria-labelledby="at-title" data-testid="autotune">
    <header><h2 id="at-title">Lo que la app mejora sola</h2><p className="pn-sub">{!data ? '' : data.at === null ? 'Aún no ha hecho su primer repaso' : `Último repaso: ${dateTime(data.at, 'Europe/Madrid')}`}</p></header>
    {error ? <p role="alert" className="at-error">{error} <button type="button" className="secondary" onClick={() => load()}>Reintentar</button></p> : !data ? <Note>Leyendo…</Note> : data.at === null ? <Note>Repasa cada tarde qué portales y qué palabras traen más ofertas buenas por su coste. Aquí verás cada cambio.</Note> : <>
      {data.stale && <p className="pn-hint" role="status">El último repaso es antiguo: hasta que haya uno nuevo, cada portal busca una vez al día.</p>}
      <div className="at-split">
        <div className="at-groups">{GROUPS.map(([state, title, pace]) => { const mine = data.portals.filter(p => p.state === state); return <div key={state} data-state={state}><b>{int(mine.length)}</b><div><strong>{title}</strong> <span className="pn-sub">{pace}</span><p>{mine.map(p => p.name).join(' · ') || 'Ningún portal'}</p></div></div>; })}
          {(data.watching > 0 || data.pinned > 0) && <p className="pn-sub at-watch">{[data.watching && `${int(data.watching)} ${data.watching === 1 ? 'cambio en observación' : 'cambios en observación'}: si empeora, vuelve atrás`, data.pinned && `${int(data.pinned)} ya ${data.pinned === 1 ? 'volvió' : 'volvieron'} a lo anterior`].filter(Boolean).join('. ')}.</p>}</div>
        <div><h3>Últimos cambios</h3>{data.changes.length ? <ul>{data.changes.map((c, i) => <li key={`${c.at}-${i}`}><time dateTime={c.at}>{dateTime(c.at, 'Europe/Madrid')}</time><span>{c.good !== null && <strong>{c.good ? 'Bien. ' : 'Marcha atrás. '}</strong>}{c.text}</span></li>)}</ul> : <Note>Ningún cambio todavía: lo que hay es lo que mejor funciona.</Note>}</div>
      </div></>}
  </section>;
}
