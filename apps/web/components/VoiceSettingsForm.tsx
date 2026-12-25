'use client';
import { useCallback, useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

// Ajustes de voz: interruptor, minutos por alumna, tope del mes, agente de ElevenLabs, voces de los personajes y precios.
type Price = { id: string; label: string; low: number; high: number; custom: boolean };
type Settings = { enabled: boolean; monthly_usd: number; daily_minutes: number; elevenlabs_agent_id: string | null; prices: Price[]; default_voice_id: string | null; voice_ids: Record<string, string>; scenarios: Array<{ id: string; title: string; persona: string; voice: string | null }> };

export default function VoiceSettingsForm({ owner, onSaved, onSessionLost }: { owner: boolean; onSaved: () => void; onSessionLost: () => void }) {
  const [form, setForm] = useState<Settings | null>(null), [failed, setFailed] = useState('');
  const [busy, setBusy] = useState<'' | 'save' | 'agent'>(''), [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const load = useCallback((signal?: AbortSignal) => {
    setFailed('');
    fetch('/api/admin/voice-settings', { cache: 'no-store', signal }).then(async r => {
      const d = await r.json().catch(() => ({})) as Settings & { detail?: string };
      if (r.status === 401) onSessionLost();
      if (!r.ok) throw new Error(d.detail ?? 'No se pudieron leer los ajustes de voz.');
      setForm(d);
    }).catch((e: Error) => { if (!signal?.aborted) setFailed(e.message); });
  }, [onSessionLost]);
  useEffect(() => { const ctl = new AbortController(); load(ctl.signal); return () => ctl.abort(); }, [load]);
  // Sin leer los ajustes no se enseña el formulario: guardar valores de fábrica encima de los buenos sería peor que no dejar guardar.
  if (failed) return <div className="vz-form"><p className="alert error" role="alert"><span>{failed}</span><button type="button" onClick={() => load()}>Reintentar</button></p></div>;
  if (!form) return <p className="muted vz-form" role="status"><LoaderCircle size={14} className="spin" /> Leyendo los ajustes de voz…</p>;

  async function call(url: string, init: RequestInit, kind: 'save' | 'agent', done: (d: Record<string, unknown>) => string) {
    setBusy(kind); setMessage(null);
    const r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } }).catch(() => null);
    const d = await r?.json().catch(() => ({})) as Record<string, unknown> ?? {};
    setBusy('');
    if (r?.status === 401) return onSessionLost();
    if (!r?.ok) return setMessage({ ok: false, text: String(d.detail ?? 'No se pudo completar.') });
    setMessage({ ok: true, text: done(d) }); onSaved();
  }
  // Solo viajan los precios tocados: si fueran todos, quedarían fijados para siempre y no recibirían las tarifas nuevas.
  const save = () => call('/api/admin/voice-settings', { method: 'PUT', body: JSON.stringify({ enabled: form.enabled, monthly_usd: form.monthly_usd, daily_minutes: form.daily_minutes, elevenlabs_agent_id: form.elevenlabs_agent_id ?? '', prices: Object.fromEntries(form.prices.filter(p => p.custom).map(p => [p.id, { low: p.low, high: p.high }])), default_voice_id: form.default_voice_id ?? '', voice_ids: Object.fromEntries(Object.entries(form.voice_ids).filter(([, v]) => v.trim())) }) }, 'save', () => 'Ajustes guardados.');
  const create = () => void call('/api/admin/voice-agent', { method: 'POST' }, 'agent', d => { setForm(f => f && { ...f, elevenlabs_agent_id: String(d.agent_id) }); return d.updated ? 'Agente al día: voz natural y sin grabar.' : 'Agente creado y guardado.'; });
  const voices = Object.values(form.voice_ids).filter(v => v.trim()).length;
  return <form className="vz-form" data-testid="voice-settings" onSubmit={e => { e.preventDefault(); void save(); }}><fieldset disabled={!owner || busy !== ''}>
    <h2>Ajustes</h2>
    <label className="vz-on"><input id="vz-on" type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} /><span><b>Ofrecer la voz a las alumnas</b><small>Solo la ve quien dio su permiso</small></span></label>
    <div className="vz-two">
      <label>Minutos por alumna y día<input type="number" min={1} max={10} step={1} value={form.daily_minutes} onChange={e => setForm({ ...form, daily_minutes: Number(e.target.value) })} /></label>
      <label>Tope del mes (US$)<input id="vz-cap" type="number" min={1} max={5000} step={1} value={form.monthly_usd} onChange={e => setForm({ ...form, monthly_usd: Number(e.target.value) })} /></label>
    </div>
    <div className="vz-agent"><p><b>Agente de voz</b><small>{form.elevenlabs_agent_id ? 'Habla con la alumna y no graba. Se pone al día solo al llamar.' : 'Se crea solo con la clave de ElevenLabs.'}</small></p><button id="vz-agent" type="button" onClick={create}>{busy === 'agent' ? 'Un momento…' : form.elevenlabs_agent_id ? 'Poner al día ahora' : 'Crear el agente de voz'}</button></div>
    <details><summary>Voces de los personajes <small>{voices ? `${voices} de ${form.scenarios.length} cambiadas por ti` : 'cada personaje tiene la suya'}</small></summary>
      <label>Una sola voz para todos<input type="text" value={form.default_voice_id ?? ''} onChange={e => setForm({ ...form, default_voice_id: e.target.value })} placeholder="Vacío: cada personaje, la suya" /></label>
      {form.scenarios.map(s => <label key={s.id}>{s.title}, {s.persona}<input type="text" aria-label={`Voz de ${s.title}`} placeholder={s.voice ? `${s.voice}, de España` : 'La de por defecto'} value={form.voice_ids[s.id] ?? ''} onChange={e => setForm({ ...form, voice_ids: { ...form.voice_ids, [s.id]: e.target.value } })} /></label>)}</details>
    <details><summary>Precios y agente propio <small>con esto se calcula el gasto</small></summary>
      <label>Identificador del agente<input type="text" value={form.elevenlabs_agent_id ?? ''} onChange={e => setForm({ ...form, elevenlabs_agent_id: e.target.value })} placeholder="agent_…" /></label>
      {form.prices.map((p, i) => <div className="vz-price" key={p.id}><p>{p.label}<small>US$ por minuto, de menos a más{p.custom ? ' · cambiado por ti' : ''}</small></p>
        {(['low', 'high'] as const).map(k => <input key={k} type="number" min={0.001} max={5} step={0.001} aria-label={`${p.label}, ${k === 'low' ? 'mínimo' : 'máximo'}`} value={p[k]} onChange={e => setForm({ ...form, prices: form.prices.map((q, j) => j === i ? { ...q, custom: true, [k]: Number(e.target.value) } : q) })} />)}</div>)}</details>
    {owner ? <button type="submit" className="primary">{busy === 'save' ? 'Guardando…' : 'Guardar ajustes'}</button> : <p className="pn-sub">Solo el propietario puede cambiar estos ajustes.</p>}
    {message && <p className={message.ok ? 'pn-hint is-ok' : 'alert error'} role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
  </fieldset></form>;
}
