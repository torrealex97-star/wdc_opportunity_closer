'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, Check, CircleCheck, CircleHelp, CircleX, ExternalLink, LoaderCircle, RefreshCcw, ShieldCheck, Undo2 } from 'lucide-react';
import { int } from '../lib/fmt';
import type { InboxBoard, InboxOffer } from '../lib/inbox';
import { sourceInfo } from '../lib/insights';
import { PAY_LABELS, type PayModel } from '../lib/offerTags';
import { Fold, Kpi, Note, Rows } from './charts';
import CloudAdminPanel from './CloudAdminPanel';
import ExternalTab from './ExternalTab';
import OfferBrief from './OfferBrief';
import QuickReview from './QuickReview';

// Bandeja: ¿apruebo esta oferta? Una lista ordenada por alumnas a las que sirve y una ficha para decidir con un toque.
// Los enlaces #review y #quick abren el apartado del motor que corresponde, plegado en el resto de casos.
export type InboxView = 'externas' | 'motor' | 'bloque';
const MARKET = { ES: 'España y Europa', LATAM: 'Latinoamérica', US_LATINO: 'En dólares' } as const;
const PAY: Record<PayModel, string> = { ...PAY_LABELS, no_indicado: 'No lo dice' };
const MODALITY: Record<string, string> = { 'Modalidad no indicada': 'No lo dice' };
const VERIFIED = { open: 'El anuncio sigue abierto.', closed: 'El anuncio ya está cerrado: descártala.', unknown: 'El portal no deja comprobarlo: ábrelo tú.' } as const;
const plural = (n: number, one: string, many: string) => `${int(n)} ${n === 1 ? one : many}`;
const days = (iso: string | null) => { const t = iso ? Date.parse(iso) : NaN; return Number.isFinite(t) ? Math.max(0, Math.floor((Date.now() - t) / 86_400_000)) : null; };
const ago = (iso: string | null) => { const n = days(iso); return n === null ? 'Sin fecha' : n === 0 ? 'Hoy' : n === 1 ? 'Ayer' : `Hace ${n} días`; };
const count = (offers: InboxOffer[], key: (offer: InboxOffer) => string, label: (offer: InboxOffer) => string) => {
  const out = new Map<string, { key: string; label: string; value: number }>();
  for (const offer of offers) { const id = key(offer), row = out.get(id) ?? { key: id, label: label(offer), value: 0 }; row.value++; out.set(id, row); }
  return [...out.values()].sort((a, b) => b.value - a.value || a.label.localeCompare(b.label, 'es'));
};
const ICON = { ok: CircleCheck, no: CircleX, unknown: CircleHelp };
const SAY = { ok: 'Sí', no: 'No', unknown: 'Sin confirmar' };

export default function InboxTab({ view, owner, onSessionLost }: { view: InboxView; owner: boolean; onSessionLost: () => void }) {
  const [data, setData] = useState<InboxBoard | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const [market, setMarket] = useState(''), [pay, setPay] = useState(''), [modality, setModality] = useState(''), [why, setWhy] = useState('');
  const [picked, setPicked] = useState('');
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState('');
  const [checked, setChecked] = useState<Record<string, keyof typeof VERIFIED>>({});
  const [done, setDone] = useState<{ ids: string[]; text: string } | null>(null);
  const request = useRef(0);

  const load = useCallback(async () => {
    const turn = ++request.current; setBusy(true);
    try {
      const response = await fetch('/api/admin/inbox', { cache: 'no-store' }), body = await response.json().catch(() => ({})) as InboxBoard & { detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok) throw new Error(typeof body.detail === 'string' ? body.detail : 'No se pudieron leer las ofertas que esperan decisión.');
      if (turn === request.current) { setData(body); setError(''); }
    } catch (e) { if (turn === request.current) { setData(null); setError((e as Error).message); } } finally { if (turn === request.current) setBusy(false); }
  }, [onSessionLost]);
  useEffect(() => { void load(); }, [load]);

  const narrowed = useMemo(() => (data?.offers ?? []).filter(o => (!market || o.market === market) && (!pay || o.pay === pay) && (!modality || o.modality === modality)), [data, market, pay, modality]);
  const list = useMemo(() => narrowed.filter(o => !why || o.why === why), [narrowed, why]);
  const useful = list.filter(o => !o.blocked), spent = list.filter(o => o.blocked);
  const offer = list.find(o => o.id === picked) ?? list[0];
  const filtered = market || pay || modality || why;
  const oldest = Math.max(...list.map(o => days(o.first_seen_at) ?? -1), -1);
  const wait = busy && !data ? '…' : '—', decided = data?.today ? data.today.approved + data.today.discarded : 0;

  const decide = useCallback(async (ids: string[], editorial_status: 'approved' | 'withdrawn' | 'needs_review', text: string) => {
    setWorking(editorial_status); setError('');
    try {
      const response = await fetch('/api/admin/external', { method: 'PATCH', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ids, editorial_status }) });
      const body = await response.json().catch(() => ({})) as { changed?: number; detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok || !body.changed) throw new Error(body.detail ?? 'No se pudo guardar tu decisión.');
      setDone({ ids: editorial_status === 'needs_review' ? [] : ids, text });
      // Pasa sola a la siguiente: la que ocupaba el puesto de detrás en la lista.
      const at = list.findIndex(o => ids.includes(o.id)), rest = list.filter(o => !ids.includes(o.id));
      setPicked(editorial_status === 'needs_review' ? ids[0] : rest[Math.min(Math.max(at, 0), rest.length - 1)]?.id ?? '');
      if (editorial_status !== 'needs_review') { setData(old => old && { ...old, offers: old.offers.filter(o => !ids.includes(o.id)) }); if (!rest.length) setOpen(false); }
      await load();
    } catch (e) { setError((e as Error).message); } finally { setWorking(''); }
  }, [list, load, onSessionLost]);
  const approve = useCallback(() => { if (offer && !offer.blocked) void decide([offer.id], 'approved', `Aprobada: ${offer.title}.`); }, [offer, decide]);
  const discard = useCallback(() => { if (offer) void decide([offer.id], 'withdrawn', `Descartada: ${offer.title}.`); }, [offer, decide]);
  function discardSpent() {
    if (!window.confirm(`Descartar ${plural(spent.length, 'oferta que ya no vería', 'ofertas que ya no vería')} ninguna alumna. Puedes deshacerlo después. ¿Seguir?`)) return;
    void decide(spent.map(o => o.id), 'withdrawn', `${plural(spent.length, 'oferta descartada', 'ofertas descartadas')}.`);
  }
  async function verify(target: InboxOffer) {
    setWorking('verify'); setError('');
    try {
      const response = await fetch('/api/admin/external', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ action: 'verify', ids: [target.id] }) });
      const body = await response.json().catch(() => ({})) as { results?: Array<{ id: string; result: keyof typeof VERIFIED }>; detail?: string };
      if (response.status === 401 || response.status === 403) onSessionLost();
      if (!response.ok || !body.results?.[0]) throw new Error(body.detail ?? 'No se pudo comprobar el anuncio.');
      const result = body.results[0].result; setChecked(old => ({ ...old, [target.id]: result }));
    } catch (e) { setError((e as Error).message); } finally { setWorking(''); }
  }

  useEffect(() => {
    const key = (event: KeyboardEvent) => {
      if (event.key === 'Escape') { setOpen(false); return; }
      // A y D solo deciden mirando la Bandeja: ni al escribir, ni en un apartado de abajo, ni con la tecla mantenida.
      const target = event.target as HTMLElement | null;
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey || working || busy || target?.closest('input,select,textarea,[contenteditable],dialog,.sf-extra')) return;
      if (event.key.toLowerCase() === 'a') approve(); else if (event.key.toLowerCase() === 'd') discard();
    };
    window.addEventListener('keydown', key); return () => window.removeEventListener('keydown', key);
  }, [approve, discard, working, busy]);
  const below = useRef<HTMLDivElement>(null), ready = data !== null || error !== '';
  useEffect(() => { if (view !== 'externas' && ready) below.current?.querySelector('details[open]')?.scrollIntoView({ block: 'start' }); }, [view, ready]);

  const row = (item: InboxOffer) => <li key={item.id}><button type="button" data-offer={item.id} aria-pressed={offer?.id === item.id} onClick={() => { setPicked(item.id); setOpen(true); }}>
    <OfferBrief title={item.title} company={item.company} location={item.location} modality={item.modality} pay={item.salary ?? (item.pay === 'no_indicado' ? null : PAY[item.pay])} when={ago(item.posted_at)} text={item.text} aside={!item.blocked && <b>{item.waiting ? 'Falta el texto' : item.fits === null ? '—' : item.fits ? plural(item.fits, 'alumna', 'alumnas') : 'Ninguna aún'}</b>}><span className="ob-why">{item.blocked ?? item.reason}</span></OfferBrief></button></li>;
  const select = (label: string, value: string, set: (value: string) => void, options: Array<{ key: string; label: string }>) => <select aria-label={label} className={value ? 'is-on' : undefined} value={value} onChange={e => set(e.target.value)}>
    <option value="">{label}</option>{options.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}</select>;
  const all = data?.offers ?? [];

  return <>
    <section aria-label="Bandeja" className="pn sa bx" data-testid="inbox">
      <div className="pn-bar"><h1>Bandeja</h1>
        <div className="pn-filters">
          {select('Mercado', market, setMarket, count(all.filter(o => o.market), o => o.market!, o => MARKET[o.market!]))}
          {select('Cobro', pay, setPay, count(all, o => o.pay, o => PAY[o.pay]))}
          {select('Modalidad', modality, setModality, count(all, o => o.modality, o => MODALITY[o.modality] ?? o.modality))}
        </div>
        {filtered && <button type="button" className="pn-clear" onClick={() => { setMarket(''); setPay(''); setModality(''); setWhy(''); }}>Quitar filtros</button>}
        <button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar Bandeja" title="Actualizar Bandeja" onClick={() => void load()}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
      {error && <div className="alert error" role="alert"><span>{error}</span><button type="button" onClick={() => void load()}>Reintentar</button></div>}
      {done && <p className="pn-hint is-ok" role="status">{done.text} {done.ids.length > 0 && <button type="button" className="link-button" disabled={working !== ''} onClick={() => void decide(done.ids, 'needs_review', 'Deshecho: vuelve a tu Bandeja.')}><Undo2 size={14} aria-hidden="true" /> Deshacer</button>}</p>}
      {data?.truncated && <p className="pn-hint" role="status">Hay más de {int(data.offers.length)} esperando: se enseñan las de más puntos.</p>}
      <div className="pn-kpis is-four">
        <Kpi testId="inbox-pending" label="Por decidir" value={data ? int(useful.length) : wait} sub={error ? 'No se pudo leer' : spent.length ? `y ${int(spent.length)} que ya no sirven` : 'ofertas con dudas'} />
        <Kpi testId="inbox-approved" label="Aprobadas hoy" value={data?.today ? int(data.today.approved) : wait} sub={!data?.today ? 'Sin leer' : decided ? `${Math.round(data.today.approved / decided * 100)} % de las decididas` : 'nadie ha decidido hoy'} />
        <Kpi testId="inbox-discarded" label="Descartadas hoy" value={data?.today ? int(data.today.discarded) : wait} sub={data?.today ? 'por ti o por el equipo' : 'Sin leer'} />
        <Kpi testId="inbox-oldest" label="La que más espera" value={oldest < 0 ? wait : oldest === 0 ? 'Hoy' : plural(oldest, 'día', 'días')} sub="desde que se recogió" />
      </div>
      {data && !all.length ? <Note>No queda nada por decidir. Lo claro se publica solo.</Note> : <div className="bx-split">
        <aside className="bx-side" aria-label="Resumen de dudas">
          <section><h2>Qué se duda</h2><Rows rows={count(narrowed, o => o.why, o => o.reason)} picked={why} onPick={key => setWhy(old => old === key ? '' : key)} /></section>
          <section className="is-pay"><h2>Cómo pagan</h2><Rows rows={count(list, o => o.pay, o => PAY[o.pay])} picked={pay} onPick={key => setPay(old => old === key ? '' : key)} /></section>
        </aside>
        <div className="bx-list" data-testid="inbox-list">
          {data && !list.length && <Note>Ninguna con estos filtros.</Note>}
          {data?.profiles === 0 && <p className="pn-sub bx-say">Ninguna alumna ha completado aún su perfil: no se puede decir con cuántas encaja cada oferta.</p>}
          <ul>{useful.map(row)}</ul>
          {spent.length > 0 && <><div className="bx-spent"><div><h2>Ya no sirven</h2><p className="pn-sub">Aunque las apruebes, ninguna alumna las vería.</p></div>
            <button type="button" disabled={working !== ''} onClick={discardSpent}>{spent.length === 1 ? 'Descartarla' : `Descartar las ${int(spent.length)}`}</button></div><ul className="is-spent">{spent.map(row)}</ul></>}
        </div>
        <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Ficha de la oferta" data-testid="inbox-detail">{offer && <>
          <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
            <h2>{offer.title}</h2><p className="so-text">{[offer.company ?? 'Empresa sin indicar', offer.location ?? 'Sin ubicación', MODALITY[offer.modality] ? null : offer.modality].filter(Boolean).join(' · ')}</p>
            <span className="so-pill is-arreglar" data-why={offer.why}>{offer.reason}</span>{offer.hint && <p className="so-text bx-hint">{offer.hint}</p>}</div>
          <div className="pn-detail-foot bx-foot">{offer.blocked && <p className="pn-sub">No se puede aprobar: {offer.blocked.charAt(0).toLowerCase()}{offer.blocked.slice(1)}</p>}
            <button type="button" disabled={working !== ''} aria-keyshortcuts="D" onClick={discard}>Descartar <kbd aria-hidden="true">D</kbd></button>
            <button type="button" className="primary" disabled={working !== '' || !!offer.blocked} aria-keyshortcuts="A" onClick={approve}>{working === 'approved' ? <LoaderCircle size={15} className="spin" /> : <Check size={15} aria-hidden="true" />} Aprobar <kbd aria-hidden="true">A</kbd></button></div>
          <dl className="bx-facts">
            <div><dt>Encaja con</dt><dd>{offer.fits === null || offer.waiting ? '—' : plural(offer.fits, 'alumna', 'alumnas')}</dd></div>
            <div><dt>Cómo paga</dt><dd>{PAY[offer.pay]}{offer.salary && <small>{offer.salary}</small>}</dd></div>
            <div><dt>Publicada</dt><dd>{ago(offer.posted_at)}</dd></div>
          </dl>
          <section><h3>Qué cumple</h3><ul className="bx-checks">{offer.checks.map(item => { const Icon = ICON[item.state]; return <li key={item.label} className={`is-${item.state}`}><Icon size={19} aria-hidden="true" /><span><span className="sr-only">{SAY[item.state]}: </span>{item.label}{item.note && <small> · {item.note}</small>}</span></li>; })}</ul></section>
          <section><h3>Lo que dice el anuncio</h3>{offer.text ? <p className="so-text bx-text">{offer.text}</p> : <p className="pn-sub">{offer.waiting ? 'Aún no trae texto. Puedes aprobarla, pero las alumnas no la verán hasta que llegue.' : 'El portal no entrega el texto. Ábrelo para leer las condiciones.'}</p>}
            {offer.ai && <p className="pn-sub bx-ai">Nota de la IA: {offer.ai}</p>}
            <div className="bx-links"><a className="button" href={offer.url} target="_blank" rel="noopener noreferrer"><ExternalLink size={15} aria-hidden="true" /> Ver anuncio</a>
              <button type="button" disabled={working !== ''} onClick={() => void verify(offer)}>{working === 'verify' ? <LoaderCircle size={15} className="spin" /> : <ShieldCheck size={15} aria-hidden="true" />} ¿Sigue abierto?</button></div>
            {checked[offer.id] && <p className="pn-sub" role="status">{VERIFIED[checked[offer.id]]}</p>}
            <p className="pn-sub">Viene de {sourceInfo(offer.source).name}.</p></section>
        </>}</aside>
      </div>}
    </section>
    <div className="sf-extra" data-testid="inbox-more" ref={below}>
      <Fold title="Todas las de fuentes externas" sub="Buscar y decidir en bloque; aprobadas solas en 24 h y retiradas"><ExternalTab embedded owner={owner} onSessionLost={onSessionLost} /></Fold>
      <Fold title="Ofertas del motor, una a una" sub="Editar lo que ve la alumna, publicar o retirar" open={view === 'motor'}><CloudAdminPanel onSessionLost={onSessionLost} /></Fold>
      <Fold title="Ofertas del motor, en bloque" sub="Comprobar y aprobar muchas a la vez" open={view === 'bloque'}><QuickReview onSessionLost={onSessionLost} /></Fold>
    </div>
  </>;
}
