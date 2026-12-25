'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History, LoaderCircle, Monitor, RefreshCcw, RotateCcw, Save, Send, ShieldAlert, Smartphone } from 'lucide-react';
import { date } from '../lib/fmt';
import { DEFAULT_BLOCKS, decodeBlocks, renderBlocksHtml, renderBlocksText, type EmailBlock } from '../lib/emailBlocks';
import EmailBlockEditor from './EmailBlockEditor';
import { EDITABLE_FLOW_KEYS, EMAIL_FLOW_META, EMAIL_KEYS, renderEmail, sampleDataFor, unsafeHtml, type EmailFlowKey, type EmailKey, type EmailMeta, type EmailTemplate } from '../lib/emailTemplates';
import EmailHealthPanel, { type Health } from './EmailHealthPanel';
import { api, type Me } from './AdminShell';

// Editor de los correos del portal en tres lugares: plantillas (visual o HTML), flujos y recordatorios,
// y salud/métricas. Cualquier operador ve; solo el propietario guarda, cambia flujos o bloquea direcciones.
type Template = EmailTemplate & { source: 'db' | 'default'; updated_by: string | null; updated_at: string | null };
type HistoryRow = { id: string; subject: string; preheader: string; html: string; text_body: string | null; saved_by: string | null; created_at: string };
type StoredFlow = {
  key: EmailFlowKey; name: string; description: string; template: EmailKey; internal: boolean;
  enabled: boolean; default_enabled: boolean; delay_days: number | null; updated_by: string | null; updated_at: string | null; source: 'db' | 'default';
};
type FlowsPayload = { available: boolean; problem: string | null; flows: StoredFlow[] };
type ReminderOverview = { opted_in: number | null; month: { sent: number; failed: number; skipped: number } | null };
type Payload = {
  available: boolean; problem: string | null; migration: string; templates: Template[]; meta: Record<EmailKey, EmailMeta>;
  resend: { key_saved: boolean | null; from: string; default_from: boolean };
  history: { available: boolean; problem: string | null; rows: HistoryRow[] } | null;
  flows: FlowsPayload; health: Health; reminder_overview: ReminderOverview;
};
type Draft = { subject: string; preheader: string; html: string; text_body: string };
type Field = keyof Draft;
type Section = 'templates' | 'flows' | 'health';

const FIELD_LABEL: Record<Field, string> = { subject: 'Asunto', preheader: 'Texto previo', html: 'Diseño HTML', text_body: 'Texto plano' };
const fromTemplate = (t: EmailTemplate): Draft => ({ subject: t.subject, preheader: t.preheader, html: t.html, text_body: t.text_body });
const pick = (list: Template[], key: EmailKey) => list.find(t => t.key === key);
const dash = (value: number | null | undefined, available = true) => available && typeof value === 'number' ? String(value) : '—';

export default function EmailsTab({ owner, onSessionLost, go, me }: { owner: boolean; onSessionLost: () => void; go: (tab: 'apis' | 'students') => void; me: Me }) {
  const [section, setSection] = useState<Section>('health');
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

  return <section aria-label="Correos del portal" data-testid="emails-tab" className="pn sa cr emails-tab">
    <div className="pn-bar"><h1>Correos</h1>
      <div className="pn-seg" role="tablist" aria-label="Secciones de Correos">
        {([['health', 'Salud y métricas'], ['templates', 'Plantillas'], ['flows', 'Flujos y recordatorios']] as Array<[Section, string]>).map(([id, label]) =>
          <button key={id} type="button" role="tab" aria-selected={section === id} aria-pressed={section === id} data-testid={`emails-section-${id}`} onClick={() => { setSection(id); setError(''); setNotice(''); }}>{label}</button>)}
      </div>
      <button type="button" className="pn-refresh" disabled={busy || dirty} aria-label="Actualizar correos" title={dirty ? 'Guarda o descarta antes la plantilla' : 'Actualizar correos'} onClick={() => load(selected)}>{busy ? <LoaderCircle size={18} className="spin" /> : <RefreshCcw size={18} />}</button></div>
    {error && <div className="alert error" role="alert"><span>{error}</span>{!data && <button type="button" onClick={() => load(selected)}>Reintentar</button>}</div>}
    {notice && <div className="auth-note" role="status">{notice}</div>}

    {busy && !data ? <p className="pn-note">Cargando correos…</p> : data && <>
      {section === 'flows' && <div className="cr-body"><FlowsPanel flows={data.flows} overview={data.reminder_overview} owner={owner} onSave={saveFlow} /></div>}
      {section === 'health' && <EmailHealthPanel health={data.health} owner={owner} onSuppress={changeSuppression} goStudents={() => go('students')} />}

      {section === 'templates' && meta && <div className="cr-body">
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
      </div>}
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
