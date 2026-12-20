'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History, LoaderCircle, Mail, Monitor, RotateCcw, Save, Send, ShieldAlert, Smartphone } from 'lucide-react';
import { date } from '../lib/fmt';
import { DEFAULT_BLOCKS, decodeBlocks, renderBlocksHtml, renderBlocksText, type EmailBlock } from '../lib/emailBlocks';
import EmailBlockEditor from './EmailBlockEditor';
import { EDITABLE_FLOW_KEYS, EMAIL_FLOW_META, EMAIL_KEYS, renderEmail, sampleDataFor, unsafeHtml, type EmailFlowKey, type EmailKey, type EmailMeta, type EmailTemplate } from '../lib/emailTemplates';
import { api, type Me } from './AdminShell';

// Editor de los correos del portal en tres lugares: plantillas (visual o HTML), flujos y recordatorios,
// y salud/métricas. Cualquier operador ve; solo el propietario guarda, cambia flujos o bloquea direcciones.
type Template = EmailTemplate & { source: 'db' | 'default'; updated_by: string | null; updated_at: string | null };
type HistoryRow = { id: string; subject: string; preheader: string; html: string; text_body: string | null; saved_by: string | null; created_at: string };
type LogRow = { id: string; template_key: string; recipient: string; subject: string; kind: string; status: string; detail: string | null; created_at: string };
type StoredFlow = {
  key: EmailFlowKey; name: string; description: string; template: EmailKey; internal: boolean;
  enabled: boolean; default_enabled: boolean; delay_days: number | null; updated_by: string | null; updated_at: string | null; source: 'db' | 'default';
};
type FlowsPayload = { available: boolean; problem: string | null; flows: StoredFlow[] };
type Health = {
  days: number; since: string; webhook_configured: boolean;
  log_available: boolean; log_problem: string | null;
  events_available: boolean; events_problem: string | null;
  suppressions_available: boolean; suppressions_problem: string | null;
  totals: { sent: number; failed: number; skipped: number; tests: number };
  by_template: Array<{ key: string; name: string; sent: number; failed: number; skipped: number }>;
  events: { delivered: number; bounced: number; hard_bounced: number; complained: number } | null;
  bounce_rate: number | null; complaint_rate: number | null;
  suppressions: Array<{ email: string; reason: string; detail: string | null; created_at: string }>;
  status: 'ok' | 'watch' | 'unknown'; alerts: string[]; recent_log: LogRow[];
};
type ReminderOverview = { opted_in: number | null; month: { sent: number; failed: number; skipped: number } | null };
type Payload = {
  available: boolean; problem: string | null; migration: string; templates: Template[]; meta: Record<EmailKey, EmailMeta>;
  resend: { key_saved: boolean | null; from: string; default_from: boolean };
  log: { available: boolean; problem: string | null; rows: LogRow[] };
  history: { available: boolean; problem: string | null; rows: HistoryRow[] } | null;
  flows: FlowsPayload; health: Health; reminder_overview: ReminderOverview;
};
type Draft = { subject: string; preheader: string; html: string; text_body: string };
type Field = keyof Draft;
type Section = 'templates' | 'flows' | 'health';

const FIELD_LABEL: Record<Field, string> = { subject: 'Asunto', preheader: 'Texto previo', html: 'Diseño HTML', text_body: 'Texto plano' };
const LOG_STATUS: Record<string, string> = { sent: 'Enviado', failed: 'Falló', skipped: 'Omitido' };
const REASON_LABEL: Record<string, string> = { bounce: 'Rebote', complaint: 'Queja', manual: 'Bloqueo manual' };
const fromTemplate = (t: EmailTemplate): Draft => ({ subject: t.subject, preheader: t.preheader, html: t.html, text_body: t.text_body });
const pick = (list: Template[], key: EmailKey) => list.find(t => t.key === key);
const dash = (value: number | null | undefined, available = true) => available && typeof value === 'number' ? String(value) : '—';
const pct = (value: number | null | undefined, available = true) => available && typeof value === 'number' ? `${value} %` : '—';

export default function EmailsTab({ owner, onSessionLost, go, me }: { owner: boolean; onSessionLost: () => void; go: (tab: 'apis') => void; me: Me }) {
  const [section, setSection] = useState<Section>('templates');
  const [selected, setSelected] = useState<EmailKey>('access');
  const [data, setData] = useState<Payload | null>(null);
  const [draft, setDraft] = useState<Draft>({ subject: '', preheader: '', html: '', text_body: '' });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(true);
  const [acting, setActing] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
  const [editorMode, setEditorMode] = useState<'visual' | 'code'>('visual');
  const [testTo, setTestTo] = useState('');
  const [activeField, setActiveField] = useState<Field>('html');
  const subjectRef = useRef<HTMLInputElement>(null);
  const preheaderRef = useRef<HTMLInputElement>(null);
  const htmlRef = useRef<HTMLTextAreaElement>(null);
  const textRef = useRef<HTMLTextAreaElement>(null);
  const fieldEl = (field: Field) => field === 'subject' ? subjectRef.current : field === 'preheader' ? preheaderRef.current : field === 'html' ? htmlRef.current : textRef.current;

  const fail = useCallback((err: Error) => { if (err.message.includes('Sesión')) onSessionLost(); setError(err.message); }, [onSessionLost]);

  const applyPayload = useCallback((payload: Payload, key: EmailKey) => {
    setData(payload);
    const template = pick(payload.templates, key);
    if (template) { setDraft(fromTemplate(template)); setDirty(false); }
  }, []);

  const load = useCallback((key: EmailKey, quiet = false) => {
    if (!quiet) setBusy(true);
    api<Payload>(`emails?key=${key}`).then(payload => { applyPayload(payload, key); setError(''); })
      .catch(err => fail(err as Error)).finally(() => { if (!quiet) setBusy(false); });
  }, [applyPayload, fail]);
  useEffect(() => { load(selected); }, [load, selected]);

  function selectTemplate(key: EmailKey) {
    if (key === selected) return;
    if (dirty && !window.confirm('Hay cambios sin guardar en esta plantilla. ¿Descartarlos y cambiar de correo?')) return;
    setError(''); setNotice(''); setDirty(false); setSelected(key);
  }
  const edit = (field: Field, value: string) => { setDraft(old => ({ ...old, [field]: value })); setDirty(true); };
  const meta = data?.meta?.[selected];
  const template = data ? pick(data.templates, selected) : undefined;

  const rendered = useMemo(() => {
    try { return renderEmail({ key: selected, ...draft }, sampleDataFor(selected)); } catch { return null; }
  }, [selected, draft]);
  const unsafe = useMemo(() => unsafeHtml(draft.html), [draft.html]);
  const decodedBlocks = useMemo(() => decodeBlocks(draft.html), [draft.html]);
  const visualBlocks = decodedBlocks ?? (template?.source === 'default' ? DEFAULT_BLOCKS[selected] : null);

  function applyBlocks(next: EmailBlock[]) {
    setDraft(old => ({ ...old, html: renderBlocksHtml(next), text_body: renderBlocksText(next) }));
    setDirty(true);
  }
  function convertToBlocks() {
    if (!owner) return;
    const hasCustomHtml = Boolean(draft.html.trim()) && !decodedBlocks && template?.source !== 'default';
    if (hasCustomHtml && !window.confirm('¿Sustituir el HTML actual por bloques editables? El cambio no se guarda hasta que pulses «Guardar plantilla».')) return;
    applyBlocks(DEFAULT_BLOCKS[selected]);
    setEditorMode('visual');
    setNotice('Ya puedes editar este correo por bloques. Guarda la plantilla para fijar el cambio.');
  }

  function insertVar(name: string) {
    if (!owner) return;
    const token = `{{${name}}}`;
    const el = fieldEl(activeField);
    const value = draft[activeField];
    if (!el) { edit(activeField, value + token); return; }
    const start = el.selectionStart ?? value.length;
    const end = el.selectionEnd ?? start;
    const next = value.slice(0, start) + token + value.slice(end);
    edit(activeField, next);
    requestAnimationFrame(() => { el.focus(); el.setSelectionRange(start + token.length, start + token.length); });
  }

  const summarizeHistory = (history: Payload['history']) => history;

  async function save(e: React.FormEvent) {
    e.preventDefault(); if (!owner) return;
    setActing('save'); setError(''); setNotice('');
    try {
      const r = await api<{ template: Template; version_recorded: boolean; history: Payload['history'] }>('emails', { method: 'PUT', body: JSON.stringify({ key: selected, ...draft }) });
      setData(old => old ? { ...old, available: true, problem: null, templates: old.templates.map(t => t.key === selected ? r.template : t), history: summarizeHistory(r.history) } : old);
      setDraft(fromTemplate(r.template)); setDirty(false);
      setNotice(r.version_recorded ? 'Plantilla guardada. Se ha anotado en el historial.' : 'Plantilla guardada. No se pudo anotar la versión en el historial.');
    } catch (err) { fail(err as Error); } finally { setActing(''); }
  }

  async function testSend() {
    if (!owner) return;
    setActing('test'); setError(''); setNotice('');
    try {
      const r = await api<{ email_sent: boolean; detail: string; subject: string }>('emails', { method: 'POST', body: JSON.stringify({ action: 'test', key: selected, to: testTo.trim() || undefined, template: { key: selected, ...draft } }) });
      setNotice(r.email_sent ? `Prueba enviada a ${testTo.trim() || me.email}: «${r.subject}».` : 'No se pudo enviar la prueba.');
      load(selected, true);
    } catch (err) { fail(err as Error); } finally { setActing(''); }
  }

  async function resetDefault() {
    if (!owner || !window.confirm('¿Restaurar esta plantilla a la de por defecto? Se borra la versión guardada en el panel (el historial se conserva).')) return;
    setActing('reset'); setError(''); setNotice('');
    try {
      const r = await api<{ template: Template }>(`emails?key=${selected}`, { method: 'DELETE' });
      setData(old => old ? { ...old, templates: old.templates.map(t => t.key === selected ? r.template : t) } : old);
      setDraft(fromTemplate(r.template)); setDirty(false); setNotice('Plantilla restaurada a la de por defecto.');
    } catch (err) { fail(err as Error); } finally { setActing(''); }
  }

  async function restoreVersion(row: HistoryRow) {
    if (!owner || !window.confirm(`¿Restaurar la versión del ${date(row.created_at, 'Europe/Madrid')}? Se guarda como una versión nueva.`)) return;
    setActing(`restore-${row.id}`); setError(''); setNotice('');
    try {
      const r = await api<{ template: Template; version_recorded: boolean; history: Payload['history'] }>('emails', { method: 'POST', body: JSON.stringify({ action: 'restore', key: selected, version_id: row.id }) });
      setData(old => old ? { ...old, templates: old.templates.map(t => t.key === selected ? r.template : t), history: summarizeHistory(r.history) } : old);
      setDraft(fromTemplate(r.template)); setDirty(false);
      setNotice(r.version_recorded ? 'Versión restaurada y anotada en el historial.' : 'Versión restaurada. No se pudo anotar en el historial.');
    } catch (err) { fail(err as Error); } finally { setActing(''); }
  }

  async function saveFlow(key: EmailFlowKey, input: { enabled: boolean; delay_days?: number }): Promise<boolean> {
    if (!owner) return false;
    setError(''); setNotice('');
    try {
      const r = await api<{ flow: StoredFlow; flows: FlowsPayload }>('emails', { method: 'POST', body: JSON.stringify({ action: 'save_flow', flow_key: key, ...input }) });
      setData(old => old ? { ...old, flows: r.flows } : old);
      setNotice(`Flujo «${r.flow.name}» guardado: ${r.flow.enabled ? 'activo' : 'apagado'}.`);
      return true;
    } catch (err) { fail(err as Error); return false; }
  }

  async function changeSuppression(action: 'suppress' | 'unsuppress', email: string): Promise<boolean> {
    if (!owner) return false;
    setError(''); setNotice('');
    try {
      const r = await api<{ ok: boolean; health: Health }>('emails', { method: 'POST', body: JSON.stringify({ action, email }) });
      setData(old => old ? { ...old, health: r.health } : old);
      setNotice(action === 'suppress' ? `${email} bloqueado: no recibirá correos hasta que lo desbloquees.` : `${email} desbloqueado: podrá volver a recibir correos.`);
      return true;
    } catch (err) { fail(err as Error); return false; }
  }

  const canSave = owner && !!data?.available && dirty && acting === '';
  const canTest = owner && acting === '' && data?.resend.key_saved === true && !unsafe && !!draft.subject.trim() && !!draft.html.trim();
  const resend = data?.resend;

  return <section aria-label="Correos del portal" data-testid="emails-tab" className="emails-tab">
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <div className="auth-note" role="status" style={{ marginBottom: 20 }}>{notice}</div>}

    <div className="practice-rooms email-subtabs" role="tablist" aria-label="Secciones de Correos">
      {([['templates', 'Plantillas'], ['flows', 'Flujos y recordatorios'], ['health', 'Salud y métricas']] as Array<[Section, string]>).map(([id, label]) =>
        <button key={id} type="button" role="tab" aria-selected={section === id} data-testid={`emails-section-${id}`} className={`practice-room-tab ${section === id ? 'is-active' : ''}`} onClick={() => { setSection(id); setError(''); setNotice(''); }}>{label}</button>)}
    </div>

    {busy && !data ? <p className="muted"><LoaderCircle size={14} className="spin" /> Cargando correos…</p> : data && <>
      {section === 'flows' && <FlowsPanel flows={data.flows} overview={data.reminder_overview} owner={owner} onSave={saveFlow} />}
      {section === 'health' && <HealthPanel health={data.health} owner={owner} onSuppress={changeSuppression} />}

      {section === 'templates' && meta && <>
        <div className="practice-rooms email-tabs" role="tablist" aria-label="Tipo de correo">
          {EMAIL_KEYS.map(key => <button key={key} type="button" role="tab" aria-selected={selected === key} className={`practice-room-tab ${selected === key ? 'is-active' : ''}`} onClick={() => selectTemplate(key)}>{data.meta?.[key]?.name ?? key}</button>)}
        </div>

        {data.problem && <div className="alert error" role="alert"><span>{data.problem} Mientras tanto se usan las plantillas del código; no se pueden guardar cambios hasta aplicarla.</span></div>}
        {resend?.key_saved === false && <div className="alert" role="status"><span>No hay clave de Resend: las pruebas no salen y los correos de acceso salen por Supabase. <button type="button" className="link-button" onClick={() => go('apis')}>Ir a APIs</button></span></div>}
        {resend?.key_saved === null && <p className="card-meta">No se pudo comprobar la clave de Resend; puedes editar y previsualizar igual.</p>}
        {!owner && <div className="alert" role="status"><span>Solo el propietario guarda, restaura o envía pruebas. Puedes ver y previsualizar.</span></div>}

        <form className="search-panel email-editor" onSubmit={save}>
          <div className="email-head">
            <span className="eyebrow">SE DISPARA: {meta.trigger.toUpperCase()}</span>
            <h2>{meta.name}</h2>
            <p className="card-meta">{meta.description} · Para: {meta.audience}.</p>
            {meta.internal && <p className="email-internal-note"><ShieldAlert size={15} aria-hidden="true" /> <strong>Correo interno:</strong> solo se envía al propietario; la prueba a otra dirección se rechaza.</p>}
            <p className="card-meta">
              {template?.source === 'db' ? `Guardada en el panel${template.updated_by ? ` por ${template.updated_by}` : ''}${template.updated_at ? ` el ${date(template.updated_at, 'Europe/Madrid')}` : ''}.` : 'Usando la plantilla por defecto del código.'}
              {resend ? ` · Sale desde ${resend.from}${resend.default_from ? ' (por defecto; define RESEND_FROM para cambiarlo)' : ''}.` : ''}
              {dirty ? ' · Hay cambios sin guardar.' : ''}
            </p>
          </div>

          <div className="email-grid">
            <div className="email-fields">
              <label htmlFor="email-subject">Asunto
                <input id="email-subject" ref={subjectRef} maxLength={300} value={draft.subject} disabled={!owner} onChange={e => edit('subject', e.target.value)} onFocus={() => setActiveField('subject')} />
              </label>
              <label htmlFor="email-preheader">Texto previo (lo que se ve junto al asunto en la bandeja)
                <input id="email-preheader" ref={preheaderRef} maxLength={300} value={draft.preheader} disabled={!owner} onChange={e => edit('preheader', e.target.value)} onFocus={() => setActiveField('preheader')} />
              </label>

              <div className="email-mode-bar">
                <span className="eyebrow">DISEÑO DEL CORREO</span>
                <span role="group" aria-label="Modo de edición">
                  <button type="button" aria-pressed={editorMode === 'visual'} onClick={() => setEditorMode('visual')}>Editor visual</button>{' '}
                  <button type="button" aria-pressed={editorMode === 'code'} onClick={() => setEditorMode('code')}>HTML avanzado</button>
                </span>
              </div>

              {editorMode === 'visual' && <>
                {visualBlocks ? <EmailBlockEditor emailKey={selected} blocks={visualBlocks} variables={meta.variables} disabled={!owner} onChange={applyBlocks} />
                  : <div className="email-custom-html">
                    <p className="card-meta">Esta plantilla es HTML personalizado sin bloques. Usa «HTML avanzado» o conviértela a bloques editables.</p>
                    {owner && <button type="button" onClick={convertToBlocks}>Convertir a bloques editables</button>}
                  </div>}
              </>}

              {editorMode === 'code' && <>
                <label htmlFor="email-html">Diseño HTML
                  <textarea id="email-html" ref={htmlRef} rows={16} spellCheck={false} value={draft.html} readOnly={!owner} onChange={e => edit('html', e.target.value)} onFocus={() => setActiveField('html')} />
                </label>
                <label htmlFor="email-text">Texto plano (si lo dejas vacío se genera del HTML)
                  <textarea id="email-text" ref={textRef} rows={6} value={draft.text_body} readOnly={!owner} onChange={e => edit('text_body', e.target.value)} onFocus={() => setActiveField('text_body')} />
                </label>
                <div>
                  <span className="eyebrow">VARIABLES</span>
                  <div className="email-vars" role="group" aria-label="Variables disponibles">
                    {meta.variables.map(v => <button key={v.name} type="button" disabled={!owner} title={v.label} onClick={() => insertVar(v.name)}>{`{{${v.name}}}`}</button>)}
                  </div>
                  <p className="card-meta">Pulsa una variable para insertarla en «{FIELD_LABEL[activeField]}». Se rellena sola al enviar: {meta.variables.find(v => v.name === activeField)?.sample ?? meta.variables.find(v => v.name === 'action_url')?.sample ?? meta.variables[0]?.sample}.</p>
                  <p className="card-meta">Sintaxis: <code>{'{{variable}}'}</code> se escapa en HTML; <code>{'{{{variable}}}'}</code> inserta HTML; <code>{'{{#each lista}}…{{/each}}'}</code> repite; <code>{'{{#if variable}}…{{else}}…{{/if}}'}</code> condiciona. En asunto y texto plano, variables sin HTML.</p>
                </div>
              </>}

              {editorMode === 'visual' && visualBlocks && <details className="email-log">
                <summary>Texto plano generado (para quien no ve el diseño)</summary>
                <label htmlFor="email-text">Texto plano
                  <textarea id="email-text" ref={textRef} rows={6} value={draft.text_body} readOnly={!owner} onChange={e => edit('text_body', e.target.value)} onFocus={() => setActiveField('text_body')} />
                </label>
              </details>}
              {unsafe && <div className="alert error" role="alert"><span>El diseño no puede incluir {unsafe}. Corrígelo antes de guardar o probar.</span></div>}
            </div>

            <div className="email-preview">
              <div className="email-preview-bar">
                <span className="eyebrow">VISTA PREVIA CON DATOS DE EJEMPLO</span>
                <span role="group" aria-label="Tamaño de la vista previa">
                  <button type="button" aria-pressed={device === 'desktop'} onClick={() => setDevice('desktop')}><Monitor size={14} /> Escritorio</button>{' '}
                  <button type="button" aria-pressed={device === 'mobile'} onClick={() => setDevice('mobile')}><Smartphone size={14} /> Móvil</button>
                </span>
              </div>
              <div className={`email-preview-frame ${device === 'mobile' ? 'is-mobile' : ''}`}>
                <iframe title="Vista previa del correo" sandbox="" srcDoc={rendered?.html ?? '<!doctype html><html lang="es"><body><p>Sin vista previa.</p></body></html>'} />
              </div>
              <p className="card-meta"><strong>Asunto:</strong> {rendered?.subject || '—'}{rendered?.preheader ? ` · ${rendered.preheader}` : ''}</p>
              <details>
                <summary>Ver texto plano generado</summary>
                <pre>{rendered?.text || '—'}</pre>
              </details>
            </div>
          </div>

          <div className="email-actions">
            <div className="email-primary">
              {owner && <button type="submit" className="primary" disabled={!canSave}>{acting === 'save' ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />} Guardar plantilla</button>}
              {owner && <button type="button" disabled={acting !== '' || !data.available || (template?.source === 'default' && !dirty)} onClick={() => void resetDefault()}>{acting === 'reset' ? <LoaderCircle size={15} className="spin" /> : <RotateCcw size={15} />} Restaurar por defecto</button>}
            </div>
            {owner && <div className="email-primary">
              <label htmlFor="email-test-to">Enviar prueba a<input id="email-test-to" type="email" placeholder={me.email} value={testTo} onChange={e => setTestTo(e.target.value)} /></label>
              <button type="button" disabled={!canTest} onClick={() => void testSend()} title={resend?.key_saved === true ? 'Envía la plantilla que ves ahora, aunque no esté guardada, con datos de ejemplo' : 'Guarda la clave de Resend en APIs para enviar pruebas'}>{acting === 'test' ? <LoaderCircle size={15} className="spin" /> : <Send size={15} />} Enviar prueba</button>
            </div>}
          </div>
        </form>

        <details className="email-log search-panel" open={false}>
          <summary><History size={15} /> Historial de versiones de «{meta.name}»</summary>
          {!data.history ? <p className="card-meta">Sin historial cargado.</p> : !data.history.available ? <p className="card-meta">{data.history.problem ?? 'El historial no está disponible.'}</p> : !data.history.rows.length ? <p className="card-meta">Aún no hay versiones guardadas de esta plantilla.</p>
            : <div className="table-wrap"><table className="data-table">
              <thead><tr><th>Guardada</th><th>Por</th><th>Asunto</th><th /></tr></thead>
              <tbody>{data.history.rows.map(row => <tr key={row.id}>
                <td>{date(row.created_at, 'Europe/Madrid')}</td><td>{row.saved_by ?? '—'}</td><td className="primary-cell"><strong>{row.subject}</strong></td>
                <td style={{ textAlign: 'right' }}>{owner && <button type="button" disabled={acting !== ''} onClick={() => void restoreVersion(row)}>{acting === `restore-${row.id}` ? <LoaderCircle size={14} className="spin" /> : <RotateCcw size={14} />} Restaurar</button>}</td>
              </tr>)}</tbody></table></div>}
        </details>
      </>}
    </>}
  </section>;
}

// ── Flujos y recordatorios ──────────────────────────────────────────────────────────────────────────────
function FlowsPanel({ flows, overview, owner, onSave }: {
  flows: FlowsPayload; overview: ReminderOverview; owner: boolean; onSave: (key: EmailFlowKey, input: { enabled: boolean; delay_days?: number }) => Promise<boolean>;
}) {
  const [edits, setEdits] = useState<Record<string, { enabled: boolean; delay_days: number }>>({});
  const [busyKey, setBusyKey] = useState('');
  useEffect(() => {
    const next: Record<string, { enabled: boolean; delay_days: number }> = {};
    for (const flow of flows.flows) next[flow.key] = { enabled: flow.enabled, delay_days: flow.delay_days ?? 7 };
    setEdits(next);
  }, [flows]);
  const dirty = flows.flows.some(flow => {
    const draft = edits[flow.key];
    return draft && (draft.enabled !== flow.enabled || (flow.key === 'reminders' && draft.delay_days !== (flow.delay_days ?? 7)));
  });
  async function save(key: EmailFlowKey) {
    const draft = edits[key];
    if (!draft) return;
    setBusyKey(key);
    await onSave(key, { enabled: draft.enabled, delay_days: key === 'reminders' ? draft.delay_days : undefined });
    setBusyKey('');
  }
  const editableFlows = flows.flows.filter(flow => EDITABLE_FLOW_KEYS.some(key => key === flow.key));
  const activeEditable = editableFlows.filter(flow => flow.enabled).length;
  const pausedEditable = editableFlows.length - activeEditable;
  return <div className="email-flows" data-testid="emails-flows">
    <div className="stat-strip email-flow-stats" aria-label="Resumen de flujos">
      <span><strong>{flows.available ? editableFlows.length : '—'}</strong>flujos editables</span>
      <span><strong>{flows.available ? activeEditable : '—'}</strong>activos</span>
      <span><strong>{flows.available ? pausedEditable : '—'}</strong>apagados</span>
      <span><strong>{dash(overview.month?.sent, overview.month !== null)}</strong>recordatorios enviados · 30 días</span>
    </div>
    {!flows.available && <div className="alert error" role="alert"><span>{flows.problem ?? 'Falta aplicar la migración de flujos.'} Mientras tanto se usan los valores por defecto y no se pueden guardar cambios.</span></div>}
    {!owner && <div className="alert" role="status"><span>Solo el propietario puede activar, apagar o cambiar el retardo de los flujos.</span></div>}

    <div className="email-flow-grid">
      {(['access', 'recovery'] as const).map(key => {
        const meta = EMAIL_FLOW_META[key];
        return <article key={key} className="search-panel email-flow-card">
          <div className="email-flow-head"><strong>{meta.name}</strong><span className="status ok">Siempre activo</span></div>
          <p className="card-meta">{meta.description} Es transaccional: apagarlo dejaría fuera a las alumnas.</p>
        </article>;
      })}
      {EDITABLE_FLOW_KEYS.map(key => {
        const flow = flows.flows.find(item => item.key === key);
        if (!flow) return null;
        const meta = EMAIL_FLOW_META[key];
        const item = edits[key] ?? { enabled: flow.enabled, delay_days: flow.delay_days ?? 7 };
        const changed = item.enabled !== flow.enabled || (key === 'reminders' && item.delay_days !== (flow.delay_days ?? 7));
        return <article key={key} className="search-panel email-flow-card" data-testid={`flow-${key}`}>
          <div className="email-flow-head">
            <strong>{flow.name}</strong>
            <span className={`status ${item.enabled ? 'ok' : ''}`}>{item.enabled ? 'Activo' : 'Apagado'}</span>
          </div>
          <p className="card-meta">{flow.description}</p>
          <label className="check-label email-flow-toggle" style={{ flexDirection: 'row', alignItems: 'flex-start' }}>
            <input type="checkbox" checked={item.enabled} disabled={!owner || !flows.available} onChange={e => setEdits(old => ({ ...old, [key]: { ...item, enabled: e.target.checked } }))} />
            <span>{key === 'engine_alerts' ? 'Enviar aviso del motor solo al propietario' : `Activar flujo de ${meta.name.toLowerCase()}`}</span>
          </label>
          {key === 'reminders' && <label htmlFor="flow-reminders-delay">Días sin entrar antes de recordar
            <input id="flow-reminders-delay" type="number" min={1} max={30} step={1} value={item.delay_days} disabled={!owner || !flows.available}
              onChange={e => setEdits(old => ({ ...old, [key]: { ...item, delay_days: Math.max(1, Math.min(30, Number(e.target.value) || 1)) } }))} />
          </label>}
          {key === 'reminders' && <p className="card-meta">Cada recordatorio lleva baja firmada sin iniciar sesión; también se desactiva desde su perfil. Enviados (30 días): <strong>{dash(overview.month?.sent, overview.month !== null)}</strong>. Alumnas con recordatorio activo: <strong>{dash(overview.opted_in, overview.opted_in !== null)}</strong>.</p>}
          {key === 'engine_alerts' && <p className="card-meta">Solo se envía a propietarios de la lista; nunca a alumnas.</p>}
          {key === 'offers_alerts' && <p className="card-meta">Requiere avisos activos de la alumna y el cron autorizado.</p>}
          <div className="email-flow-actions">
            <span className="card-meta">{flow.source === 'db' ? `Guardado${flow.updated_by ? ` por ${flow.updated_by}` : ''}${flow.updated_at ? ` el ${date(flow.updated_at, 'Europe/Madrid')}` : ''}.` : 'Valor por defecto del código.'}</span>
            {owner && <button type="button" className="primary" disabled={busyKey !== '' || !changed || !flows.available} onClick={() => void save(key)}>{busyKey === key ? <LoaderCircle size={15} className="spin" /> : <Save size={15} />} Guardar flujo</button>}
          </div>
        </article>;
      })}
    </div>
    {dirty && <p className="card-meta">Hay cambios sin guardar en algún flujo.</p>}
  </div>;
}

// ── Salud y métricas ─────────────────────────────────────────────────────────────────────────────────────
function HealthPanel({ health, owner, onSuppress }: {
  health: Health; owner: boolean; onSuppress: (action: 'suppress' | 'unsuppress', email: string) => Promise<boolean>;
}) {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState('');
  const [logStatus, setLogStatus] = useState<'all' | 'sent' | 'failed' | 'skipped'>('all');
  const [logQuery, setLogQuery] = useState('');
  const logsOk = health.log_available, eventsOk = health.events_available, suppOk = health.suppressions_available;
  const statusText = health.status === 'ok' ? 'Cuenta sana' : health.status === 'watch' ? 'Revisar' : 'Sin datos completos';
  const statusClass = health.status === 'ok' ? 'status ok' : health.status === 'watch' ? 'status bad' : 'status';
  const logCounts = { all: health.recent_log.length, sent: health.recent_log.filter(row => row.status === 'sent').length, failed: health.recent_log.filter(row => row.status === 'failed').length, skipped: health.recent_log.filter(row => row.status === 'skipped').length };
  const logQueryNorm = logQuery.trim().toLowerCase();
  const filteredLog = health.recent_log.filter(row => (logStatus === 'all' || row.status === logStatus) && (!logQueryNorm || `${row.recipient} ${row.subject} ${row.template_key}`.toLowerCase().includes(logQueryNorm)));
  const chartRows = health.by_template.slice().sort((a, b) => b.sent - a.sent || a.name.localeCompare(b.name));
  const maxSent = Math.max(1, ...health.by_template.map(row => row.sent));
  async function act(action: 'suppress' | 'unsuppress', target: string) {
    const clean = target.trim();
    if (!clean) return;
    if (action === 'unsuppress' && !window.confirm(`¿Quitar el bloqueo de ${clean}? Volverá a recibir correos.`)) return;
    setBusy(action + clean);
    const ok = await onSuppress(action, clean);
    if (ok && action === 'suppress') setEmail('');
    setBusy('');
  }
  return <div className="email-health" data-testid="emails-health">
    <div className="email-health-head">
      <div>
        <span className="eyebrow">SALUD DE LOS ENVÍOS · ÚLTIMOS {health.days} DÍAS</span>
        <h2>Métricas de correo</h2>
        <p className="card-meta">Rebotes y quejas: webhook de Resend. Envíos y fallos: registro del portal. Dato ilegible = «—», nunca 0.</p>
      </div>
      <span className={statusClass}>{statusText}</span>
    </div>

    {!!health.alerts.length && <ul className="email-health-alerts">
      {health.alerts.map(text => <li key={text}><div className="alert" role="status"><span>{text}</span></div></li>)}
    </ul>}

    <div className="dash-kpis email-health-kpis">
      <article className="dash-kpi" data-testid="health-sent"><span className="eyebrow">ENVIADOS</span><strong>{dash(health.totals.sent, logsOk)}</strong><p>Reales, sin pruebas.</p></article>
      <article className="dash-kpi" data-testid="health-failed"><span className="eyebrow">FALLIDOS</span><strong>{dash(health.totals.failed, logsOk)}</strong><p>Resend rechazó o no respondió.</p></article>
      <article className="dash-kpi" data-testid="health-bounces"><span className="eyebrow">REBOTES</span><strong>{dash(health.events?.bounced, eventsOk)}</strong><p>Tasa: {pct(health.bounce_rate, eventsOk)} · {eventsOk ? `${health.events?.hard_bounced ?? 0} duro(s)` : 'sin medir'}</p></article>
      <article className="dash-kpi" data-testid="health-complaints"><span className="eyebrow">QUEJAS</span><strong>{dash(health.events?.complained, eventsOk)}</strong><p>Tasa: {pct(health.complaint_rate, eventsOk)} · bloqueo automático.</p></article>
      <article className="dash-kpi" data-testid="health-suppressed"><span className="eyebrow">BLOQUEADOS</span><strong>{suppOk ? health.suppressions.length : '—'}</strong><p>Rebotes duros, quejas o bloqueo manual.</p></article>
      <article className="dash-kpi" data-testid="health-delivered"><span className="eyebrow">ENTREGADOS (WEBHOOK)</span><strong>{dash(health.events?.delivered, eventsOk)}</strong><p>Confirmados por Resend.</p></article>
    </div>

    <div className="email-health-meta">
      <span className={health.webhook_configured ? 'status ok' : 'status bad'}>{health.webhook_configured ? 'Webhook de Resend configurado' : 'Webhook de Resend sin configurar'}</span>
      <span className={eventsOk ? 'status ok' : 'status bad'}>{eventsOk ? 'Tabla de eventos disponible' : 'Tabla de eventos pendiente'}</span>
      <span className={logsOk ? 'status ok' : 'status bad'}>{logsOk ? 'Registro de envíos disponible' : 'Registro de envíos no disponible'}</span>
      {!eventsOk && health.events_problem && <span className="card-meta">{health.events_problem}</span>}
      {!logsOk && health.log_problem && <span className="card-meta">{health.log_problem}</span>}
    </div>
    {(!eventsOk || !health.webhook_configured) && <div className="alert" role="status"><span>Para medir rebotes y quejas: aplica la migración y configura RESEND_WEBHOOK_SECRET en Resend y Vercel. Mientras tanto, abajo puedes bloquear direcciones a mano.</span></div>}

    <section className="email-health-chart" data-testid="emails-health-chart">
      <div><span className="eyebrow">ENVÍOS POR PLANTILLA</span><h3>Dónde se concentran los envíos</h3></div>
      {!logsOk ? <p className="card-meta">— {health.log_problem ?? 'Registro de envíos no disponible.'}</p>
        : !chartRows.some(row => row.sent + row.failed + row.skipped > 0) ? <p className="card-meta">Todavía no hay envíos registrados en el periodo.</p>
          : <ul className="email-chart-bars" aria-label="Envíos por plantilla en el periodo">
            {chartRows.map(row => <li key={row.key} className="email-chart-row">
              <span>{row.name}</span>
              <b>{row.sent} enviados{row.failed ? ` · ${row.failed} fallidos` : ''}{row.skipped ? ` · ${row.skipped} omitidos` : ''}</b>
              <span className="email-chart-track" aria-hidden="true"><span style={{ width: row.sent ? `${Math.max(2, Math.round(row.sent / maxSent * 100))}%` : '0%' }} /></span>
            </li>)}
          </ul>}
      <p className="card-meta">Mismo registro que la tabla «Por plantilla».</p>
    </section>

    <section className="search-panel email-health-block">
      <h3>Direcciones bloqueadas</h3>
      <p className="card-meta">Un rebote duro o una queja bloquean la dirección; no se envía nada hasta quitar el bloqueo.</p>
      {owner && <div className="email-suppress-form">
        <label htmlFor="email-suppress">Bloquear un email a mano<input id="email-suppress" type="email" placeholder="alumna@ejemplo.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
        <button type="button" disabled={busy !== '' || !email.trim()} onClick={() => void act('suppress', email)}>{busy === 'suppress' + email.trim() ? <LoaderCircle size={15} className="spin" /> : <ShieldAlert size={15} />} Bloquear email</button>
      </div>}
      {!suppOk ? <p className="card-meta">{health.suppressions_problem ?? 'La lista de bloqueos no está disponible.'}</p>
        : !health.suppressions.length ? <p className="card-meta">No hay direcciones bloqueadas.</p>
          : <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Email</th><th>Motivo</th><th>Detalle</th><th>Fecha</th><th /></tr></thead>
            <tbody>{health.suppressions.map(row => <tr key={row.email}>
              <td>{row.email}</td><td>{REASON_LABEL[row.reason] ?? row.reason}</td><td>{row.detail ?? '—'}</td><td>{date(row.created_at, 'Europe/Madrid')}</td>
              <td style={{ textAlign: 'right' }}>{owner && <button type="button" disabled={busy !== ''} onClick={() => void act('unsuppress', row.email)}>{busy === 'unsuppress' + row.email ? <LoaderCircle size={14} className="spin" /> : <RotateCcw size={14} />} Quitar bloqueo</button>}</td>
            </tr>)}</tbody></table></div>}
    </section>

    <section className="search-panel email-health-block">
      <h3>Por plantilla</h3>
      {!logsOk ? <p className="card-meta">{health.log_problem ?? 'No se pudo leer el registro de envíos.'}</p>
        : <div className="table-wrap"><table className="data-table">
          <thead><tr><th>Correo</th><th className="num">Enviados</th><th className="num">Fallidos</th><th className="num">Omitidos</th></tr></thead>
          <tbody>{health.by_template.map(row => <tr key={row.key}><td>{row.name}</td><td className="num">{row.sent}</td><td className="num">{row.failed}</td><td className="num">{row.skipped}</td></tr>)}</tbody>
        </table></div>}
    </section>

    <details className="email-log search-panel" open>
      <summary><Mail size={15} /> Últimos envíos registrados</summary>
      {logsOk && <div className="dash-filter-bar" data-testid="email-log-filter">
        <span className="filter-chips" role="group" aria-label="Filtrar envíos por estado">
          {([['all', 'Todos'], ['sent', 'Enviados'], ['failed', 'Fallidos'], ['skipped', 'Omitidos']] as const).map(([id, label]) => <button key={id} type="button" aria-pressed={logStatus === id} onClick={() => setLogStatus(id)}>{label} <span className="filter-chip-count">{logCounts[id]}</span></button>)}
        </span>
        <label htmlFor="email-log-search">Buscar destinatario o asunto<input id="email-log-search" type="search" value={logQuery} onChange={e => setLogQuery(e.target.value)} placeholder="email o asunto" /></label>
        <span className="filter-count">{filteredLog.length} de {health.recent_log.length}</span>
      </div>}
      {!logsOk ? <p className="card-meta">{health.log_problem ?? 'El registro de envíos no está disponible.'}</p>
        : !health.recent_log.length ? <p className="card-meta">Todavía no hay envíos registrados en el periodo.</p>
        : !filteredLog.length ? <p className="card-meta">Ningún envío coincide con el filtro.</p>
          : <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Fecha</th><th>Correo</th><th>Destinatario</th><th>Asunto</th><th>Estado</th><th>Detalle</th></tr></thead>
            <tbody>{filteredLog.map(row => <tr key={row.id}>
              <td>{date(row.created_at, 'Europe/Madrid')}</td>
              <td>{row.template_key === 'engine_alert' ? 'Aviso del motor' : row.template_key === 'reminder' ? 'Recordatorio' : row.template_key}{row.kind === 'test' ? ' · prueba' : ''}</td>
              <td>{row.recipient}</td><td>{row.subject}</td>
              <td><span className={row.status === 'sent' ? 'status ok' : row.status === 'failed' ? 'status bad' : 'status'}>{LOG_STATUS[row.status] ?? row.status}</span></td>
              <td>{row.detail ?? '—'}</td>
            </tr>)}</tbody></table></div>}
    </details>
  </div>;
}
