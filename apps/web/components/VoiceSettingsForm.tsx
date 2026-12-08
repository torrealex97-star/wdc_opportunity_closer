'use client';
import { useEffect, useState } from 'react';
import { LoaderCircle } from 'lucide-react';

// Ajustes de voz desde la app: interruptor, minutos por alumna y día, tope mensual y agente de ElevenLabs (con botón para crearlo).
type Price = { id: string; label: string; low: number; high: number; custom: boolean };
type Scenario = { id: string; title: string; persona: string; kind: string };
type Settings = { enabled: boolean; monthly_usd: number; daily_minutes: number; elevenlabs_agent_id: string | null; source: string; prices: Price[]; default_voice_id: string | null; voice_ids: Record<string, string>; scenarios: Scenario[] };

export default function VoiceSettingsForm({ onSaved, onSessionLost }: { onSaved: () => void; onSessionLost: () => void }) {
  const [form, setForm] = useState<Settings | null>(null);
  const [busy, setBusy] = useState<'' | 'save' | 'agent'>('');
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  useEffect(() => { const ctl = new AbortController(); fetch('/api/admin/voice-settings', { cache: 'no-store', signal: ctl.signal }).then(r => { if (r.status === 401) onSessionLost(); return r.ok ? r.json() : null; }).then(setForm).catch(() => { if (!ctl.signal.aborted) setForm(null); }); return () => ctl.abort(); }, [onSessionLost]);
  if (!form) return <p className="muted" role="status"><LoaderCircle size={14} className="spin" /> Leyendo los ajustes de voz…</p>;

  async function call(url: string, init: RequestInit, kind: 'save' | 'agent', done: (d: Record<string, unknown>) => string) {
    setBusy(kind); setMessage(null);
    const r = await fetch(url, { ...init, headers: { 'Content-Type': 'application/json' } }).catch(() => null);
    const d = await r?.json().catch(() => ({})) as Record<string, unknown> ?? {};
    setBusy('');
    if (r?.status === 401) return onSessionLost();
    if (!r?.ok) return setMessage({ ok: false, text: String(d.detail ?? 'No se pudo completar.') });
    setMessage({ ok: true, text: done(d) }); onSaved();
  }
  const save = () => call('/api/admin/voice-settings', { method: 'PUT', body: JSON.stringify({ enabled: form.enabled, monthly_usd: form.monthly_usd, daily_minutes: form.daily_minutes, elevenlabs_agent_id: form.elevenlabs_agent_id ?? '', prices: Object.fromEntries(form.prices.map(p => [p.id, { low: p.low, high: p.high }])), default_voice_id: form.default_voice_id ?? '', voice_ids: Object.fromEntries(Object.entries(form.voice_ids).filter(([, v]) => v.trim())) }) }, 'save', () => 'Ajustes guardados. Mandan desde ya sobre las variables de entorno.');
  const create = () => call('/api/admin/voice-agent', { method: 'POST' }, 'agent', d => { setForm(f => f && { ...f, elevenlabs_agent_id: String(d.agent_id) }); return `Agente creado en ElevenLabs y guardado (${String(d.agent_id)}).`; });
  return <form className="card" data-testid="voice-settings" onSubmit={e => { e.preventDefault(); void save(); }} style={{ marginBottom: 16, maxWidth: 760 }}>
    <h2 className="section-title" style={{ marginTop: 0 }}>Ajustes de voz</h2>
    <label style={{ display: 'flex', gap: 8, alignItems: 'center' }}><input type="checkbox" checked={form.enabled} onChange={e => setForm({ ...form, enabled: e.target.checked })} /> Llamada de voz continua encendida (solo la ven alumnas con consentimiento)</label>
    <div style={{ display: 'flex', gap: 16, flexWrap: 'wrap', margin: '12px 0' }}>
      <label>Minutos por alumna y día (máx. 10)<br /><input type="number" min={1} max={10} step={1} value={form.daily_minutes} onChange={e => setForm({ ...form, daily_minutes: Number(e.target.value) })} /></label>
      <label>Tope mensual de voz (USD)<br /><input type="number" min={1} max={5000} step={1} value={form.monthly_usd} onChange={e => setForm({ ...form, monthly_usd: Number(e.target.value) })} /></label>
    </div>
    <label>Agente de ElevenLabs (agent_id)<br /><input type="text" value={form.elevenlabs_agent_id ?? ''} onChange={e => setForm({ ...form, elevenlabs_agent_id: e.target.value })} placeholder="agent_…" style={{ width: '100%', maxWidth: 420 }} /></label>
    <h3 className="section-title">Precios por proveedor (US$ por minuto)</h3>
    <p className="card-meta">Mandan sobre las estimaciones de serie: calculan el gasto, aplican el tope y ordenan la cascada (el más barato con clave y sano va primero).</p>
    <div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Proveedor</th><th scope="col">Mínimo</th><th scope="col">Máximo</th></tr></thead><tbody>
      {form.prices.map((p, i) => <tr key={p.id}><th scope="row">{p.label}{p.custom ? ' · editado' : ''}</th>
        {(['low', 'high'] as const).map(k => <td key={k}><input type="number" min={0.001} max={5} step={0.001} aria-label={`${p.label}, ${k === 'low' ? 'mínimo' : 'máximo'}`} value={p[k]} onChange={e => setForm({ ...form, prices: form.prices.map((q, j) => j === i ? { ...q, [k]: Number(e.target.value) } : q) })} /></td>)}</tr>)}
    </tbody></table></div>
    <h3 className="section-title">Voces de los personajes</h3>
    <p className="card-meta">Id de voz de ElevenLabs (de tu biblioteca de voces). Vacío = la voz por defecto del agente. Así cada cliente o entrevistador suena distinto.</p>
    <label>Voz por defecto<br /><input type="text" value={form.default_voice_id ?? ''} onChange={e => setForm({ ...form, default_voice_id: e.target.value })} placeholder="id de voz" style={{ width: '100%', maxWidth: 320 }} /></label>
    <details style={{ margin: '8px 0' }}><summary>Voz por situación ({Object.values(form.voice_ids).filter(v => v.trim()).length} de {form.scenarios.length})</summary>
      <div className="table-wrap"><table className="data-table"><thead><tr><th scope="col">Situación</th><th scope="col">Personaje</th><th scope="col">Id de voz</th></tr></thead><tbody>
        {form.scenarios.map(s => <tr key={s.id}><th scope="row">{s.title}</th><td>{s.persona}</td><td><input type="text" aria-label={`Voz de ${s.title}`} value={form.voice_ids[s.id] ?? ''} onChange={e => setForm({ ...form, voice_ids: { ...form.voice_ids, [s.id]: e.target.value } })} /></td></tr>)}
      </tbody></table></div></details>
    <p className="card-meta">¿No tienes agente? Se crea solo con la clave de ElevenLabs guardada en APIs: queda listo para recibir el guion de cada personaje.</p>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
      <button type="submit" className="primary" disabled={busy !== ''}>{busy === 'save' ? 'Guardando…' : 'Guardar ajustes'}</button>
      <button type="button" onClick={() => void create()} disabled={busy !== ''}>{busy === 'agent' ? 'Creando…' : 'Crear el agente de voz'}</button>
    </div>
    {message && <p className={message.ok ? 'card-meta' : 'alert error'} role={message.ok ? 'status' : 'alert'}>{message.text}</p>}
    <p className="card-meta">Origen de los valores: {form.source === 'propietario' ? 'guardados aquí' : 'variables de entorno o valores por defecto'}. Si la voz de ElevenLabs falla, la sala sigue con el dictado del navegador.</p>
  </form>;
}
