'use client';
import { useCallback, useEffect, useState } from 'react';
import { Check, CircleHelp, LoaderCircle, RefreshCcw, X } from 'lucide-react';
import { pace } from '../lib/apiBoard';
import { date, dateTime, dec, int } from '../lib/fmt';
import { usd } from '../lib/money';
import type { NeedId, VoiceBoard } from '../lib/voiceBoard';
import { Bars, Fold, Kpi, Note } from './charts';
import VoiceSettingsForm from './VoiceSettingsForm';

type Provider = { id: string; label: string; usdPerMinute: { low: number; high: number }; note: string; source: string; state: string; reason: string; until: string | null };
type Payload = { board: VoiceBoard; monthly_cap_usd: number | null; minutes_today: number | null; providers: Provider[]; events: Array<{ provider: string; kind: string; created_at: string; detail?: string | null }> | null };
const TITLE: Record<VoiceBoard['status'], [string, string]> = {
  funciona: ['La voz funciona', 'Las alumnas pueden practicar hablando.'], por_probar: ['Lista, pero sin estrenar', 'Está todo puesto y aún no hay ninguna conversación completa. Haz tú la primera llamada.'],
  parada: ['La voz no funciona', 'Está encendida, pero las alumnas no pueden llamar: siguen practicando por escrito o con el dictado del navegador.'],
  apagada: ['La voz está apagada', 'No se ofrece a nadie y no gasta.'], sin_leer: ['No se sabe si funciona', 'Falta leer algún dato. Vuelve a intentarlo.'],
};
const KIND: Record<string, string> = { error: 'Error del proveedor', payment: 'Pago rechazado', auth: 'Clave rechazada' };
const STATE: Record<string, string> = { activo: 'Con clave', sin_clave: 'Sin clave', pausado_pago: 'En pausa por pago', pausado_clave: 'En pausa por la clave', pausado_error: 'En pausa por errores', sin_leer: 'Sin leer' };

export default function VoicePanel({ owner, onSessionLost, goApis }: { owner: boolean; onSessionLost: () => void; goApis: () => void }) {
  const [data, setData] = useState<Payload | null>(null), [error, setError] = useState(''), [busy, setBusy] = useState(true), [version, setVersion] = useState(0);
  const load = useCallback(async () => {
    setBusy(true); setError('');
    try {
      const r = await fetch('/api/admin/voice-limits', { cache: 'no-store' }), d = await r.json().catch(() => ({})) as Payload & { detail?: string };
      if (r.status === 401) onSessionLost();
      if (!r.ok) throw new Error(d.detail ?? 'No se pudo leer la sección de voz.');
      setData(d);
    } catch (e) { setData(null); setError((e as Error).message); }
    setBusy(false);
  }, [onSessionLost]);
  useEffect(() => { void load(); }, [load]);
  const b = data?.board, month = data ? pace(b!.month?.cost_usd ?? null, data.monthly_cap_usd ?? 0) : null, wait = busy ? '…' : '—';
  // Cada falta lleva a donde se arregla: la clave está en APIs; lo demás, en los ajustes de al lado.
  const fix = (id: NeedId) => id === 'plan' ? void window.open('https://elevenlabs.io/app/subscription', '_blank', 'noopener') : id === 'key' ? goApis() : document.getElementById(id === 'switch' ? 'vz-on' : id === 'agent' ? 'vz-agent' : 'vz-cap')?.focus();

  return <><section className="pn sa vz" aria-label="Voz" data-testid="voice-limits">
    <div className="pn-bar"><h1>Voz</h1><button type="button" className="pn-refresh" disabled={busy} aria-label="Actualizar voz" title="Actualizar voz" onClick={() => { setVersion(v => v + 1); void load(); }}>{busy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {error && <div className="alert error" role="alert" data-testid="voice-limits-error"><span>{error}</span><button type="button" onClick={() => void load()}>Reintentar</button></div>}
    <div className="vz-now" data-testid="voice-status" data-status={b?.status}>
      <div><h2>{b ? TITLE[b.status][0] : busy ? 'Leyendo…' : 'Sin leer'}</h2><p className="so-text">{b && TITLE[b.status][1]}</p></div>
      {b && <ul>{b.needs.map(n => <li key={n.id} className={n.ok === false ? 'is-off' : undefined}>{n.ok ? <Check size={18} aria-label="Bien" /> : n.ok === null ? <CircleHelp size={18} aria-label="Sin leer" /> : <X size={18} aria-label="Falta" />}
        <span><b>{n.label}</b> {n.text}</span>{n.ok === false && owner && <button type="button" className="link-button" onClick={() => fix(n.id)}>{n.id === 'plan' ? 'Ver planes' : n.id === 'key' ? 'Ir a APIs' : 'Arreglar'}</button>}</li>)}</ul>}
    </div>
    <div className="pn-kpis is-four">
      <Kpi testId="vz-spent" label="Gastado este mes" value={month ? usd(month.spent === null ? null : Math.round(month.spent * 100) / 100) : wait} of={data?.monthly_cap_usd ? `de ${usd(data.monthly_cap_usd)}` : undefined} sub={!month || month.spent === null ? 'Sin leer' : !data?.monthly_cap_usd ? 'tope sin leer' : month.empty ? 'Tope agotado' : month.ends ? `a este ritmo se agota el ${date(month.ends)}` : month.spent ? 'llega a fin de mes' : 'aún no ha gastado'} />
      <Kpi testId="vz-minutes" label="Minutos hablados este mes" value={b?.month ? dec(b.month.minutes, 0) : wait} sub={data ? data.minutes_today === null ? 'hoy: sin leer' : `${dec(data.minutes_today, 0)} hoy` : 'Sin leer'} />
      <Kpi testId="vz-students" label="Alumnas que la usan" value={b && b.students !== null ? int(b.students) : wait} of={b && b.consents !== null ? `de ${int(b.consents)} con permiso` : undefined} sub="últimos 30 días" />
      <Kpi testId="vz-calls" label="Llamadas" value={b && b.calls !== null ? int(b.calls) : wait} sub={!b || b.short_calls === null ? 'Sin leer' : !b.calls ? 'ninguna en 30 días' : `${int(b.short_calls)} de menos de 20 s${b.cost_per_call === null ? '' : ` · ${usd(Math.round(b.cost_per_call * 100) / 100)} cada una`}`} />
    </div>
    <div className="vz-split">
      <div>
        <section className="pn-panel" data-testid="vz-days"><header><h2>Minutos por día</h2></header>
          {b?.days ? <Bars label="Minutos hablados por día" empty="Nadie ha hablado en los últimos 30 días" rows={b.days.map(d => ({ short: date(`${d.day}T12:00:00Z`), tip: `${date(`${d.day}T12:00:00Z`)}: ${dec(d.minutes, 1)} min en ${int(d.calls)} ${d.calls === 1 ? 'llamada' : 'llamadas'}`, values: [d.minutes] }))} /> : !busy && <Note>No se pudieron leer las llamadas.</Note>}</section>
        <section className="pn-panel" data-testid="vz-events"><header><h2>Lo que ha fallado</h2></header>
          {data && (data.events === null ? <Note>No se pudieron leer los fallos.</Note> : !data.events.length ? <Note>Ningún fallo anotado.</Note>
            : <ul className="vz-events">{data.events.map((e, i) => <li key={i}><b>{KIND[e.kind] ?? e.kind}</b><span>{dateTime(e.created_at)}</span><p>{data.providers.find(p => p.id === e.provider)?.label ?? e.provider}{e.detail ? `: ${e.detail}` : ''}</p></li>)}</ul>)}</section>
      </div>
      <aside aria-label="Ajustes de voz"><VoiceSettingsForm key={version} owner={owner} onSaved={() => void load()} onSessionLost={onSessionLost} /></aside>
    </div>
  </section>
  <div className="sf-extra"><Fold title="Otros proveedores de voz" sub="Comparados por precio; hoy las llamadas solo van por ElevenLabs">
    <ul className="vz-others" data-testid="voice-cascade">{data?.providers.map(p => <li key={p.id} data-provider={p.id}><b>{p.label}</b><span className="so-pill">{STATE[p.state] ?? p.state}</span>
      <p>{dec(p.usdPerMinute.low, 2)} a {dec(p.usdPerMinute.high, 2)} US$ por minuto. {p.note} <a href={p.source} target="_blank" rel="noreferrer">Ver tarifa</a></p></li>)}</ul>
    <p className="pn-sub">Precios estimados de tarifas públicas, no factura.</p></Fold></div></>;
}
