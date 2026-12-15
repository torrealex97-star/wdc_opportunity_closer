'use client';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { History, LoaderCircle, Mail, Monitor, RotateCcw, Save, Send, Smartphone } from 'lucide-react';
import { date } from '../lib/fmt';
import { EMAIL_KEYS, renderEmail, sampleDataFor, unsafeHtml, type EmailKey, type EmailMeta, type EmailTemplate } from '../lib/emailTemplates';
import { api, type Me } from './AdminShell';

// Editor de los correos del portal. Cualquier operador ve plantillas, vista previa, estado de Resend y registro;
// solo el propietario guarda, restaura o manda pruebas. El envío real usa la plantilla guardada en Supabase.
type Template = EmailTemplate & { source: 'db' | 'default'; updated_by: string | null; updated_at: string | null };
type HistoryRow = { id: string; subject: string; preheader: string; html: string; text_body: string | null; saved_by: string | null; created_at: string };
type LogRow = { id: string; template_key: string; recipient: string; subject: string; kind: string; status: string; detail: string | null; created_at: string };
type Payload = {
  available: boolean; problem: string | null; migration: string; templates: Template[]; meta: Record<EmailKey, EmailMeta>;
  resend: { key_saved: boolean | null; from: string; default_from: boolean };
  log: { available: boolean; problem: string | null; rows: LogRow[] };
  history: { available: boolean; problem: string | null; rows: HistoryRow[] } | null;
};
type Draft = { subject: string; preheader: string; html: string; text_body: string };
type Field = keyof Draft;

const FIELD_LABEL: Record<Field, string> = { subject: 'Asunto', preheader: 'Texto previo', html: 'Diseño HTML', text_body: 'Texto plano' };
const LOG_STATUS: Record<string, string> = { sent: 'Enviado', failed: 'Falló', skipped: 'Omitido' };
const fromTemplate = (t: EmailTemplate): Draft => ({ subject: t.subject, preheader: t.preheader, html: t.html, text_body: t.text_body });
const pick = (list: Template[], key: EmailKey) => list.find(t => t.key === key);

export default function EmailsTab({ owner, onSessionLost, go, me }: { owner: boolean; onSessionLost: () => void; go: (tab: 'apis') => void; me: Me }) {
  const [selected, setSelected] = useState<EmailKey>('access');
  const [data, setData] = useState<Payload | null>(null);
  const [draft, setDraft] = useState<Draft>({ subject: '', preheader: '', html: '', text_body: '' });
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(true);
  const [acting, setActing] = useState('');
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [device, setDevice] = useState<'desktop' | 'mobile'>('desktop');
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

  const canSave = owner && !!data?.available && dirty && acting === '';
  const canTest = owner && acting === '' && data?.resend.key_saved === true && !unsafe && !!draft.subject.trim() && !!draft.html.trim();
  const resend = data?.resend;

  return <section aria-label="Correos del portal" data-testid="emails-tab">
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <div className="auth-note" role="status" style={{ marginBottom: 20 }}>{notice}</div>}

    <div className="practice-rooms email-tabs" role="tablist" aria-label="Tipo de correo">
      {EMAIL_KEYS.map(key => <button key={key} type="button" role="tab" aria-selected={selected === key} className={`practice-room-tab ${selected === key ? 'is-active' : ''}`} onClick={() => selectTemplate(key)}>{data?.meta?.[key]?.name ?? key}</button>)}
    </div>

    {busy && !data ? <p className="muted"><LoaderCircle size={14} className="spin" /> Cargando plantillas…</p> : data && meta && <>
      {data.problem && <div className="alert error" role="alert"><span>{data.problem} Mientras tanto se usan las plantillas por defecto del código; no se pueden guardar cambios hasta aplicarla.</span></div>}
      {resend?.key_saved === false && <div className="alert" role="status"><span>No hay clave de Resend guardada: las pruebas no salen y los correos de acceso caen al envío propio de Supabase. <button type="button" className="link-button" onClick={() => go('apis')}>Ir a APIs</button></span></div>}
      {resend?.key_saved === null && <p className="card-meta">No se pudo comprobar ahora mismo si hay clave de Resend. Se puede editar y previsualizar igual.</p>}
      {!owner && <div className="alert" role="status"><span>Solo el propietario puede guardar, restaurar o enviar pruebas. Puedes ver y previsualizar las plantillas.</span></div>}

      <form className="search-panel email-editor" onSubmit={save}>
        <div className="email-head">
          <span className="eyebrow">SE DISPARA: {meta.trigger.toUpperCase()}</span>
          <h2>{meta.name}</h2>
          <p className="card-meta">{meta.description} · Va dirigido a: {meta.audience}.</p>
          <p className="card-meta">
            {template?.source === 'db' ? `Guardada en el panel${template.updated_by ? ` por ${template.updated_by}` : ''}${template.updated_at ? ` el ${date(template.updated_at, 'Europe/Madrid')}` : ''}.` : 'Usando la plantilla por defecto del código.'}
            {resend ? ` · Sale desde ${resend.from}${resend.default_from ? ' (remitente de pruebas; define RESEND_FROM para la marca)' : ''}.` : ''}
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
            <label htmlFor="email-html">Diseño HTML
              <textarea id="email-html" ref={htmlRef} rows={16} spellCheck={false} value={draft.html} readOnly={!owner} onChange={e => edit('html', e.target.value)} onFocus={() => setActiveField('html')} />
            </label>
            <label htmlFor="email-text">Texto plano (alternativa sin diseño; si lo dejas vacío se genera del HTML)
              <textarea id="email-text" ref={textRef} rows={6} value={draft.text_body} readOnly={!owner} onChange={e => edit('text_body', e.target.value)} onFocus={() => setActiveField('text_body')} />
            </label>

            <div>
              <span className="eyebrow">VARIABLES</span>
              <div className="email-vars" role="group" aria-label="Variables disponibles">
                {meta.variables.map(v => <button key={v.name} type="button" disabled={!owner} title={v.label} onClick={() => insertVar(v.name)}>{`{{${v.name}}}`}</button>)}
              </div>
              <p className="card-meta">Pulsa una variable para insertarla en «{FIELD_LABEL[activeField]}». Se rellena sola al enviar: {meta.variables.find(v => v.name === activeField)?.sample ?? meta.variables.find(v => v.name === 'action_url')?.sample ?? meta.variables[0]?.sample}.</p>
              <p className="card-meta">Sintaxis: <code>{'{{variable}}'}</code> se escapa sola en el HTML, <code>{'{{{variable}}}'}</code> mete HTML tal cual, <code>{'{{#each lista}}…{{/each}}'}</code> repite y <code>{'{{#if variable}}…{{else}}…{{/if}}'}</code> condiciona. En el asunto y en el texto plano las variables van sin HTML.</p>
            </div>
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

      <details className="email-log search-panel">
        <summary><Mail size={15} /> Últimos envíos registrados</summary>
        {!data.log.available ? <p className="card-meta">{data.log.problem ?? 'El registro de envíos no está disponible.'}</p> : !data.log.rows.length ? <p className="card-meta">Todavía no hay envíos registrados.</p>
          : <div className="table-wrap"><table className="data-table">
            <thead><tr><th>Fecha</th><th>Correo</th><th>Destinatario</th><th>Asunto</th><th>Estado</th><th>Detalle</th></tr></thead>
            <tbody>{data.log.rows.map(row => <tr key={row.id}>
              <td>{date(row.created_at, 'Europe/Madrid')}</td>
              <td>{data.meta[row.template_key as EmailKey]?.name ?? row.template_key}{row.kind === 'test' ? ' · prueba' : ''}</td>
              <td>{row.recipient}</td><td>{row.subject}</td>
              <td><span className={row.status === 'sent' ? 'status ok' : row.status === 'failed' ? 'status bad' : 'status'}>{LOG_STATUS[row.status] ?? row.status}</span></td>
              <td>{row.detail ?? '—'}</td>
            </tr>)}</tbody></table></div>}
      </details>
    </>}
  </section>;
}
