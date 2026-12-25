'use client';
import { useState } from 'react';
import { EMAIL_META, isEmailKey } from '../lib/emailTemplates';
import type { EmailBoard, ProblemKind } from '../lib/emailBoard';
import { date, dateTime, int } from '../lib/fmt';
import { Bars, Fold, Kpi, Legend, Note, Rows } from './charts';

// «¿A quién no le llegó?» La respuesta, primero; luego las personas; los envíos sueltos, plegados.
type LogRow = { id: string; template_key: string; recipient: string; subject: string; kind: string; status: string; detail: string | null; created_at: string };
export type Health = {
  days: number; webhook_configured: boolean; board: EmailBoard;
  log_available: boolean; log_problem: string | null; events_available: boolean; events_problem: string | null;
  suppressions_available: boolean; suppressions_problem: string | null;
  totals: { sent: number; failed: number; skipped: number };
  by_template: Array<{ key: string; name: string; sent: number; failed: number; skipped: number }>;
  suppressions: Array<{ email: string; reason: string; detail: string | null; created_at: string }>; recent_log: LogRow[];
};
const STATUS: Record<string, string> = { sent: 'Enviado', failed: 'Falló', skipped: 'No salió' };
const KIND: Record<ProblemKind, [string, string]> = {
  bloqueado: ['Bloqueado', 'No se le envía nada hasta quitar el bloqueo.'], rebote: ['Rebotó', 'Su buzón lo devolvió: comprueba la dirección con esa persona.'],
  fallo: ['No salió', 'El envío falló antes de salir.'], sin_confirmar: ['Sin confirmar', 'Salió, pero no consta que llegara. Pídele que mire en spam.'],
};
const REASON: Record<string, string> = { bounce: 'su buzón devolvió un correo', complaint: 'lo marcó como spam', manual: 'bloqueado a mano' };
const name = (key: string) => isEmailKey(key) ? EMAIL_META[key].name : key;
const people = (n: number) => n === 1 ? '1 persona' : `${int(n)} personas`;

function headline(b: EmailBoard): [string, string] {
  const bad = b.problems?.length ?? 0, waiting = b.no_access?.count ?? 0;
  if (b.status === 'sin_leer') return ['No se sabe si llegan', 'Falta leer algún dato: abajo está lo que sí se pudo leer.'];
  if (bad) return [`A ${people(bad)} no le${bad === 1 ? '' : 's'} llega`, waiting ? `Y ${int(waiting)} invitadas no tienen ningún correo de acceso enviado.` : 'Están abajo, con lo que pasó y qué hacer.'];
  if (waiting) return ['Lo que se envía, llega', `Pero ${waiting === 1 ? '1 invitada no tiene' : `${int(waiting)} invitadas no tienen`} ningún correo de acceso enviado: puede que no sepan que tienen cuenta.`];
  return b.status === 'sin_envios' ? ['Aún no se ha enviado nada', 'No hay correos en los últimos 30 días.'] : ['Todos los correos llegan', 'Nadie se ha quedado sin el suyo en los últimos 30 días.'];
}

export default function EmailHealthPanel({ health, owner, onSuppress, goStudents }: {
  health: Health; owner: boolean; onSuppress: (action: 'suppress' | 'unsuppress', email: string) => Promise<boolean>; goStudents: () => void;
}) {
  const [email, setEmail] = useState(''), [busy, setBusy] = useState(''), [status, setStatus] = useState(''), [query, setQuery] = useState('');
  const b = health.board, [title, text] = headline(b), clean = query.trim().toLowerCase();
  const log = health.recent_log.filter(row => (!status || row.status === status) && (!clean || `${row.recipient} ${row.subject}`.toLowerCase().includes(clean)));
  async function act(action: 'suppress' | 'unsuppress', raw: string) {
    const target = raw.trim();
    if (!target || (action === 'unsuppress' && !window.confirm(`¿Quitar el bloqueo de ${target}? Volverá a recibir correos.`))) return;
    setBusy(target);
    if (await onSuppress(action, target) && action === 'suppress') setEmail('');
    setBusy('');
  }
  const gaps = [!health.log_available && (health.log_problem ?? 'No se pudo leer el registro de envíos.'), !health.events_available && (health.events_problem ?? 'No se pudieron leer las confirmaciones.'),
    !health.suppressions_available && (health.suppressions_problem ?? 'No se pudieron leer los bloqueos.'), !health.webhook_configured && 'Resend no está avisando de las entregas: no se puede saber si un correo llegó.'].filter(Boolean) as string[];

  return <div data-testid="emails-health">
    <div className="vz-now" data-testid="emails-status" data-status={b.status}>
      <div><h2>{title}</h2><p className="so-text">{text}</p></div>
      {!!b.no_access?.count && <div className="cr-access"><b>{int(b.no_access.count)}</b><span>de {int(b.no_access.of)} invitadas, sin correo de acceso{b.no_access.since && <>. La primera, desde el {date(b.no_access.since)}</>}</span><button type="button" className="primary" onClick={goStudents}>Ver alumnas</button></div>}
    </div>
    {gaps.map(gap => <p className="pn-hint" key={gap}>{gap}</p>)}
    <div className="pn-kpis is-four">
      <Kpi testId="health-reached" label="Les ha llegado" value={b.reached === null || !health.webhook_configured ? '—' : int(b.reached)} of={b.people === null ? undefined : `de ${people(b.people)}`} sub="último correo, 30 días" />
      <Kpi testId="health-problems" label="No les llega" value={b.problems ? int(b.problems.length) : '—'} sub={b.problems ? `${int(b.problems.filter(p => p.student).length)} son alumnas` : 'Sin leer'} />
      <Kpi testId="health-sent" label="Correos enviados" value={health.log_available ? int(health.totals.sent) : '—'} sub={health.log_available ? `${int(health.totals.failed + health.totals.skipped)} no salieron` : 'Sin leer'} />
      <Kpi testId="health-suppressed" label="Bloqueados" value={health.suppressions_available ? int(health.suppressions.length) : '—'} sub="no se les envía nada" />
    </div>
    <div className="vz-split">
      <div>
        <section className="pn-panel" data-testid="emails-problems"><header><h2>A quién no le llega</h2></header>
          {!b.problems ? <Note>No se puede saber hasta leer los envíos y las confirmaciones.</Note> : !b.problems.length ? <Note>{b.people ? 'A nadie: todo lo enviado ha llegado o está en camino.' : 'Aún no se ha enviado nada.'}</Note>
            : <ul className="cr-people">{b.problems.map(p => <li key={`${p.kind}-${p.email}`} data-kind={p.kind}><b>{p.email}</b><span className="so-pill">{KIND[p.kind][0]}</span>
              <p>{KIND[p.kind][1]} {p.template_key ? `«${name(p.template_key)}», ` : ''}{dateTime(p.at)}{p.detail ? `. Motivo: ${REASON[p.detail] ?? p.detail}` : ''}</p>
              {p.kind === 'bloqueado' && owner && <button type="button" className="link-button" disabled={busy !== ''} onClick={() => void act('unsuppress', p.email)}>Quitar bloqueo</button>}</li>)}</ul>}</section>
      </div>
      <aside aria-label="Envíos">
        <section className="pn-panel" data-testid="emails-days"><header><h2>Correos por día</h2>{!!health.totals.failed && <Legend items={['Enviados', 'No salieron']} />}</header>
          {b.days ? <Bars label="Correos por día" empty="Ninguno en 30 días" rows={b.days.map(d => ({ short: date(`${d.day}T12:00:00Z`), tip: `${date(`${d.day}T12:00:00Z`)}: ${int(d.sent)} enviados${d.failed ? `, ${int(d.failed)} no salieron` : ''}`, values: [d.sent, d.failed] }))} /> : <Note>Sin leer</Note>}</section>
        <section className="pn-panel" data-testid="emails-kinds"><header><h2>Qué se envía</h2></header>
          {health.log_available ? <Rows empty="Nada en 30 días" rows={health.by_template.filter(row => row.sent).sort((x, y) => y.sent - x.sent).map(row => ({ key: row.key, label: row.name, value: row.sent }))} /> : <Note>Sin leer</Note>}</section>
      </aside>
    </div>
    <div className="sf-extra">
      <Fold title="Envío por envío" sub={health.log_available ? `Los últimos ${int(health.recent_log.length)}, pruebas incluidas` : 'Sin leer'}>
        <div className="pn-filters"><input type="search" aria-label="Buscar por persona o asunto" placeholder="Persona o asunto" value={query} onChange={e => setQuery(e.target.value)} />
          <select aria-label="Estado del envío" value={status} onChange={e => setStatus(e.target.value)}><option value="">Todos</option>{Object.entries(STATUS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></div>
        {!log.length ? <Note>Ningún envío con estos filtros.</Note> : <ul className="cr-people" data-testid="emails-log">{log.map(row => <li key={row.id}><b>{row.recipient}</b><span className="so-pill">{STATUS[row.status] ?? row.status}</span>
          <p>{name(row.template_key)}{row.kind === 'test' ? ' (prueba)' : ''}, {dateTime(row.created_at)}{row.status !== 'sent' && row.detail ? `. ${row.detail}` : ''}</p></li>)}</ul>}</Fold>
      {owner && health.suppressions_available && <Fold title="Bloquear una dirección" sub="Para quien no debe recibir nada más">
        <form className="email-suppress-form" onSubmit={e => { e.preventDefault(); void act('suppress', email); }}><label htmlFor="email-suppress">Email<input id="email-suppress" type="email" required placeholder="persona@ejemplo.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
          <button type="submit" disabled={busy !== '' || !email.trim()}>Bloquear</button></form></Fold>}
    </div>
  </div>;
}
