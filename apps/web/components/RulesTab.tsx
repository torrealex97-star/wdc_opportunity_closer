'use client';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowLeft, Check, ExternalLink, LoaderCircle, RefreshCcw, Undo2 } from 'lucide-react';
import { int } from '../lib/fmt';
import { sourceInfo } from '../lib/insights';
import type { RuleBoard, RuleLoss } from '../lib/ruleBoard';
import AiAgreement from './AiAgreement';
import AiModeSwitch from './AiModeSwitch';
import { Fold, Kpi, Note, Rows, Segment } from './charts';
import ExternalTab from './ExternalTab';
import FunnelPanel from './FunnelPanel';
import MetricsPanel from './MetricsPanel';
import RuleAuditList from './RuleAuditList';
import SourceIdeas from './SourceIdeas';

// Recogida y reglas: ¿qué regla descarta demasiado? El recorrido de lo recogido, con lo que se pierde en cada regla y ejemplos.
// `publish`: lo descartado se puede publicar a mano y la alumna lo verá. Sin puesto, sin país o ya viejo no llegaría a verlo.
const RULE: Record<string, { does: string; next: string; publish?: true; place?: { label: string; tab: 'apify' } }> = {
  vende_formacion: { does: 'Quita academias que anuncian su curso de closer o setter como si fuera un empleo.', next: 'Nada que ajustar: no se aceptan nunca.' },
  no_es_oferta: { does: 'Quita lo que no es un anuncio de trabajo: páginas de resultados y artículos en venta.', next: 'Nada que ajustar mientras los ejemplos sean listados.' },
  enlace_cerrado: { does: 'Quita anuncios cuyo enlace ya está cerrado.', next: 'Nada que ajustar: ya no se puede aplicar.' },
  caducada: { does: 'Quita anuncios publicados hace 10 días o más.', next: 'Si muchas llegan ya viejas, pide a esa búsqueda solo anuncios recientes.', place: { label: 'Ajustar búsquedas', tab: 'apify' } },
  sin_perfil: { does: 'Quita anuncios cuyo título no es de closer, setter, llamadas en frío ni comercial.', next: 'Si la búsqueda trae otros trabajos, cambia sus palabras.', place: { label: 'Ajustar búsquedas', tab: 'apify' } },
  sin_mercado: { does: 'Quita anuncios sin un país o una moneda reconocibles.', next: 'Si los ejemplos sí son de España o LATAM, falta reconocer esa ubicación.' },
  comercial_sin_claridad: { does: 'Un comercial genérico solo pasa si dice sueldo y ubicación. A closers y setters no se les pide.', next: 'Publica a mano las que merezcan la pena.', publish: true },
  score_bajo: { does: 'Pide 55 puntos: puesto, país, sueldo, fecha y descripción.', next: 'Los ejemplos se quedaron a 10 puntos o menos. Publica las que sirvan.', publish: true },
  idioma_dudoso: { does: 'Quita anuncios que no están en español ni en inglés.', next: 'Nada que ajustar mientras los ejemplos sean de otro idioma.' },
  ingles_sin_espanol: { does: 'Un anuncio en inglés solo pasa si es de España o LATAM, o si pide español.', next: 'Publica a mano las que sirvan a alguien que habla inglés.', publish: true },
};
const DAYS: Array<[7 | 30, string]> = [[7, '7 días'], [30, '30 días']];
const pct = (n: number, total: number) => total ? `${Math.round(n / total * 100)} %` : '—';
const plural = (n: number, one: string, many: string) => `${int(n)} ${n === 1 ? one : many}`;

export default function RulesTab({ owner, onSessionLost, go }: { owner: boolean; onSessionLost: () => void; go: (tab: 'apify') => void }) {
  const [data, setData] = useState<RuleBoard | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [days, setDays] = useState<7 | 30>(30);
  const [source, setSource] = useState('');
  const [names, setNames] = useState<string[]>([]);
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [done, setDone] = useState<{ ids: string[]; text: string } | null>(null);

  const load = useCallback(() => {
    const stop = new AbortController();
    setBusy(true); setError('');
    fetch(`/api/admin/rules?days=${days}${source ? `&source=${encodeURIComponent(source)}` : ''}`, { cache: 'no-store', signal: stop.signal }).then(async response => {
      const body = await response.json().catch(() => ({})) as RuleBoard & { detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'No se pudo leer lo que han descartado las reglas.');
      setData(body); setNames(old => [...new Set([...old, ...body.sources])].sort((a, b) => sourceInfo(a).name.localeCompare(sourceInfo(b).name, 'es'))); setBusy(false);
    }).catch((e: Error) => { if (!stop.signal.aborted) { setData(null); setError(e.message); setBusy(false); } });
    return () => stop.abort();
  }, [days, source, onSessionLost]);
  useEffect(load, [load]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [open]);

  const steps = useMemo(() => {
    let left = data?.collected ?? 0;
    return (data?.rules ?? []).map(rule => { left -= rule.lost; return { rule, left }; });
  }, [data]);
  // Abre por la regla que más ofertas buenas retiene; si no hay ninguna, por la que más descarta.
  const worst = useMemo(() => [...(data?.rules ?? [])].sort((a, b) => (b.good ?? 0) - (a.good ?? 0) || b.lost - a.lost)[0], [data]);
  const rule = data?.rules.find(item => item.why === picked) ?? worst;
  const lost = steps.reduce((n, step) => n + step.rule.lost, 0), good = steps.reduce((n, step) => n + (step.rule.good ?? 0), 0);
  const unread = data?.rules.some(item => item.examples === null) ?? false;
  // Solo se leen las mejores de cada regla: si se llenó el cupo de lectura, la cifra es un mínimo.
  const capped = data?.rules.some(item => item.looked >= 60 && item.good) ?? false;
  const wait = busy && !data ? '…' : '—', info = rule ? RULE[rule.why] : undefined;
  const worth = rule?.examples?.filter(item => item.good) ?? [];

  async function setStatus(ids: string[], editorial_status: 'approved' | 'withdrawn') {
    setWorking(true); setError('');
    try {
      const response = await fetch('/api/admin/external', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, editorial_status }) });
      const body = await response.json().catch(() => ({})) as { changed?: number; detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok || !body.changed) throw new Error(body.detail ?? 'No se pudo guardar el cambio.');
      setDone(editorial_status === 'approved' ? { ids, text: `${plural(body.changed, 'oferta publicada', 'ofertas publicadas')}.` } : { ids: [], text: 'Deshecho: vuelven a estar descartadas.' });
      load();
    } catch (e) { setError((e as Error).message); } finally { setWorking(false); }
  }
  function publish(item: RuleLoss) {
    if (!window.confirm(`Publicar para las alumnas:\n\n${worth.map(offer => `· ${offer.title}`).join('\n')}\n\nPuedes deshacerlo después. ¿Seguir?`)) return;
    setPicked(item.why); void setStatus(worth.map(offer => offer.id), 'approved');
  }

  return <>
    <section aria-label="Recogida y reglas" className="pn sa ru" data-testid="rules">
      <div className="pn-bar"><h1>Recogida y reglas</h1>
        <Segment label="Periodo" options={DAYS} value={days} onChange={setDays} />
        <div className="pn-filters"><select aria-label="Fuente" className={source ? 'is-on' : undefined} value={source} onChange={e => setSource(e.target.value)}><option value="">Todas las fuentes</option>{names.map(name => <option key={name} value={name}>{sourceInfo(name).name}{sourceInfo(name).via ? ` · ${sourceInfo(name).via}` : ''}</option>)}</select></div>
        <button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar reglas" title="Actualizar reglas" onClick={() => load()}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
      {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={() => load()}>Reintentar</button></div>}
      {done && <p className="pn-hint is-ok" role="status">{done.text} {done.ids.length > 0 && <button type="button" className="link-button" disabled={working} onClick={() => void setStatus(done.ids, 'withdrawn')}><Undo2 size={14} aria-hidden="true" /> Deshacer</button>}</p>}
      {data?.truncated && <p className="pn-hint" role="status">Hay más ofertas de las que se pueden leer de una vez: las cifras se quedan cortas. Elige 7 días o una fuente.</p>}
      <div className="pn-detail-split">
        <div>
          <div className="pn-kpis is-four">
            <Kpi testId="rules-collected" label="Recogidas" value={data ? int(data.collected) : wait} sub={error ? 'No se pudo leer' : `en ${days} días`} />
            <Kpi testId="rules-approved" label="Publicadas" value={data ? int(data.approved) : wait} of={data ? pct(data.approved, data.collected) : undefined} sub="de lo recogido" />
            <Kpi testId="rules-lost" label="Descartadas por reglas" value={data ? int(lost) : wait} of={data ? pct(lost, data.collected) : undefined} sub="de lo recogido" />
            <Kpi testId="rules-good" label="Podrían valer" value={data && !unread ? int(good) : wait} sub={unread ? 'No se pudieron leer los ejemplos' : capped ? 'como mínimo; solo les frena una regla' : 'solo les frena una regla'} />
          </div>
          {data && !data.collected ? <Note>No se ha recogido ninguna oferta en este periodo.</Note> : <ol className="ru-path" data-testid="rules-path" aria-label="Recorrido de las ofertas recogidas, regla a regla">
            <li className="is-end"><span className="ru-name">Recogidas</span><span className="ru-bar" aria-hidden="true"><i style={{ width: '100%' }} /></span><b>{data ? int(data.collected) : wait}</b></li>
            {steps.map(({ rule: item, left }) => <li key={item.why}><button type="button" data-rule={item.why} aria-pressed={rule?.why === item.why} onClick={() => { setPicked(item.why); setOpen(true); }}>
              <span className="ru-name">{item.label}<small>{item.good ? <em>{plural(item.good, 'podría valer', 'podrían valer')}</em> : item.examples === null ? 'Sin leer ejemplos' : ''}</small></span>
              <span className="ru-bar" aria-hidden="true"><i style={{ width: `${left / (data?.collected || 1) * 100}%` }} /><u style={{ width: `${item.lost / (data?.collected || 1) * 100}%` }} /></span>
              <b>−{int(item.lost)}</b></button></li>)}
            <li className="is-end"><span className="ru-name">Publicadas</span><span className="ru-bar" aria-hidden="true"><i className="is-good" style={{ width: `${(data?.approved ?? 0) / (data?.collected || 1) * 100}%` }} /></span><b>{data ? int(data.approved) : wait}</b></li>
          </ol>}
          {data && data.human + data.pending + data.other > 0 && <p className="pn-sub ru-rest">El resto: {[data.human && `${plural(data.human, 'espera', 'esperan')} en tu Bandeja`, data.pending && `${plural(data.pending, 'está', 'están')} sin revisar`, data.other && `${plural(data.other, 'retirada', 'retiradas')} a mano o al cerrarse`].filter(Boolean).join(', ')}.</p>}
        </div>
        <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Detalle de la regla" data-testid="rules-detail">{rule && <>
          <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
            <h2>{rule.label}</h2><p className="so-text">{info?.does ?? 'Regla sin descripción.'}</p></div>
          <section><h3>{rule.good ? 'Podrían valer' : 'Ejemplos de lo que quita'}</h3>
            {rule.examples === null ? <Note>No se pudieron leer los ejemplos.</Note> : !rule.examples.length ? <p className="pn-sub">Ninguna sigue abierta para enseñarla.</p> : <ul className="ru-offers">{(worth.length ? worth : rule.examples).map(offer => <li key={offer.id}>
              <a href={offer.url} target="_blank" rel="noopener noreferrer">{offer.title}<ExternalLink size={13} aria-hidden="true" /></a><small>{offer.company ?? 'Empresa sin indicar'} · {offer.score} puntos</small></li>)}</ul>}
            {rule.good !== null && rule.looked > 0 && <p className="pn-sub">{rule.good ? int(rule.good) : 'Ninguna'} de las {int(rule.looked)} con más puntos que siguen abiertas {rule.good === 1 ? 'cumple' : 'cumplen'} todo lo demás.</p>}
          </section>
          <section><h3>De dónde vienen</h3><Rows rows={rule.sources.map(item => ({ key: item.source, label: sourceInfo(item.source).name, value: item.n }))} />
            {rule.why === 'caducada' && rule.late > 0 && <p className="pn-sub">{int(rule.late)} de {int(rule.lost)} ya tenían 10 días o más al recogerlas.</p>}</section>
          {info && <section><h3>Qué hacer</h3><p className="so-text">{info.next}</p></section>}
          {(info?.place || (info?.publish && worth.length > 0)) && <div className="pn-detail-foot sa-foot">
            {info.publish && worth.length > 0 && <button type="button" className="primary" disabled={working} onClick={() => publish(rule)}>{working ? <LoaderCircle size={14} className="spin" /> : <Check size={15} />} {worth.length === 1 ? 'Publicar esta oferta' : `Publicar estas ${worth.length}`}</button>}
            {info.place && <button type="button" className="primary" onClick={() => go(info.place!.tab)}>{info.place.label}</button>}</div>}
        </>}</aside>
      </div>
    </section>
    <div className="sf-extra" data-testid="rules-more">
      <Fold title="Todas las ofertas recogidas" sub="Buscar, verificar, publicar o retirar en bloque; pausar portales"><ExternalTab owner={owner} onSessionLost={onSessionLost} /></Fold>
      <Fold title="Revisión automática" sub="Ofertas buenas por día y modo del revisor IA"><MetricsPanel onSessionLost={onSessionLost} /><AiModeSwitch onSessionLost={onSessionLost} /><AiAgreement onSessionLost={onSessionLost} /></Fold>
      <Fold title="Publicadas que hoy no pasarían" sub="Listados de portal y enlaces cerrados que siguen a la vista"><RuleAuditList onSessionLost={onSessionLost} /></Fold>
      <Fold title="Embudo por fuente y mercado" sub="Tabla completa de los últimos 7 días"><FunnelPanel onSessionLost={onSessionLost} /></Fold>
      <Fold title="Ideas de fuentes" sub="Portales por probar"><SourceIdeas /></Fold>
    </div>
  </>;
}
