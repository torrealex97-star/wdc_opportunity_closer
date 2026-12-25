'use client';
import { date, dateYear, dec, int } from '../lib/fmt';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, KeyRound, LineChart, LoaderCircle, Mail, Pause, Play, RefreshCcw, Trash2, UserPlus, X } from 'lucide-react';
import { Bars, Kpi, Note, Panel, Rows, Segment } from './charts';
import { boardTotals, byNeed, lastText, SEEN, seenOf, STAGE_LABELS, WEEK_GOAL, WEEKS, WHY, type BoardRow, type Seen, type StudentBoard, type Why } from '../lib/studentBoardView';
import { madridWeek } from '../lib/madridWeek';
import { api } from './AdminShell';
import { REVIEW_REFS } from './trainingRefs';
import StudentActivityDashboard from './StudentActivityDashboard';
import StudentProgress from './StudentProgress';
import StudentChallenges from './StudentChallenges';

// Alumnas: a quién ayudar hoy. Tablero por pasos, gráficos, formación y avisos; invitar, pausar (reversible) y dar de baja
// (solo propietario, irreversible). Sin datos de perfil aquí: solo si está terminado. Nada se envía sin pulsarlo.
type Row = { id: string; email: string; status: 'invited' | 'active' | 'paused'; invited_by: string | null; created_at: string };
type Summary = { sessions: number; last_seen: string | null; practice: { count: number; avg: number | null }; training: { modules: string[]; examBest: number | null; examPassed: boolean }; apps?: { sent: number; responded: number } | null; streak: { current: number } };
type Overview = { students: Row[]; students_truncated?: boolean; days: number; activity_available: boolean; applications_available?: boolean; applications_truncated?: boolean | null; activity: { student: { id: string }; summary: Summary }[]; totals: { entered7: number; active: number; practices: number; exams_passed: number } | null; truncated: boolean };
const PERIODS = [7, 30, 90] as const;
const when = (iso: string) => date(iso, 'Europe/Madrid');
const VIEWS = [['board', 'Tablero'], ['charts', 'Gráficos'], ['training', 'Formación'], ['alerts', 'Avisos'], ['access', 'Accesos']] as Array<[View, string]>;
type View = 'board' | 'charts' | 'training' | 'alerts' | 'access';
const COLUMN_LIMIT = 8;
const STAGES = Object.keys(STAGE_LABELS) as Array<keyof typeof STAGE_LABELS>;
const initials = (email: string) => email.slice(0, 2).toUpperCase();
const LABEL = { invited: 'Invitada', active: 'Activa', paused: 'Pausada' } as const;

import AlertsPanel from './AlertsPanel';
import AccessSync from './AccessSync';
export default function StudentsTab({ owner, onSessionLost }: { owner: boolean; onSessionLost: () => void }) {
  const [rows, setRows] = useState<Row[]>([]); const [email, setEmail] = useState('');
  const [days, setDays] = useState<(typeof PERIODS)[number]>(30); const [overview, setOverview] = useState<Overview | null>(null); const seq = useRef(0);
  const [busy, setBusy] = useState(true); const [error, setError] = useState(''); const [notice, setNotice] = useState('');
  const [bulk, setBulk] = useState(''); const [bulkBusy, setBulkBusy] = useState(false);
  const [sendBusy, setSendBusy] = useState('');
  const [view, setView] = useState<View>('board');
  const [board, setBoard] = useState<StudentBoard | null>(null); const [boardError, setBoardError] = useState(''); const [boardBusy, setBoardBusy] = useState(true);
  const [search, setSearch] = useState(''); const [seen, setSeen] = useState<Seen | ''>(''); const [why, setWhy] = useState<Why | ''>('');
  const [picked, setPicked] = useState(''); const [open, setOpen] = useState(false); const [full, setFull] = useState<string[]>([]);
  const addDialog = useRef<HTMLDialogElement>(null);
  // Ficha de una alumna concreta: se abre en un diálogo con SU progreso, no con el agregado del panel.
  const [progressOf, setProgressOf] = useState<Row | null>(null);
  const progressDialog = useRef<HTMLDialogElement>(null);
  useEffect(() => { if (progressOf && progressDialog.current && !progressDialog.current.open) progressDialog.current.showModal(); }, [progressOf]);
  useEffect(() => {
    if (!open) return;
    const close = (event: KeyboardEvent) => { if (event.key === 'Escape' && !document.querySelector('dialog[open]')) setOpen(false); };
    window.addEventListener('keydown', close); return () => window.removeEventListener('keydown', close);
  }, [open]);
  const fail = useCallback((err: Error) => { if (err.message.includes('Sesión')) onSessionLost(); setError(err.message); }, [onSessionLost]);
  const loadBoard = useCallback(() => {
    setBoardBusy(true);
    api<StudentBoard>('students/board').then(d => { setBoard(d); setBoardError(''); }).catch(err => { if ((err as Error).message.includes('Sesión')) onSessionLost(); setBoardError((err as Error).message); }).finally(() => setBoardBusy(false));
  }, [onSessionLost]);
  useEffect(loadBoard, [loadBoard]);
  const loadOverview = useCallback(() => {
    const mine = ++seq.current; setBusy(true);
    api<Overview>(`students?days=${days}`).then(d => { if (mine !== seq.current) return; setRows(d.students); setOverview(d); setError(''); }).catch(err => { if (mine === seq.current) fail(err as Error); }).finally(() => { if (mine === seq.current) setBusy(false); });
  }, [fail, days]);
  useEffect(loadOverview, [loadOverview]);
  const load = () => { loadOverview(); loadBoard(); };
  const summaries = useMemo(() => new Map((overview?.activity ?? []).map(a => [a.student.id, a.summary])), [overview]);
  const live = overview?.activity_available === true;
  async function invite(e: React.FormEvent) {
    e.preventDefault(); setError(''); setNotice('');
    try { const r = await api<{ email_sent: boolean }>('students', { method: 'POST', body: JSON.stringify({ email }) }); setNotice(r.email_sent ? `Invitación enviada a ${email}.` : `${email} añadida, pero el correo no salió: pídele que use «¿Has olvidado tu contraseña?».`); setEmail(''); addDialog.current?.close(); load(); } catch (err) { setError((err as Error).message); }
  }
  // Alta por lotes: pega una lista de emails y crea los accesos sin enviar correos. Las que ya estaban se omiten.
  async function addBulk(e: React.FormEvent) {
    e.preventDefault(); setError(''); setNotice('');
    const emails = bulk.split(/[\s,;]+/).map(s => s.trim()).filter(Boolean);
    if (!emails.length) { setError('Pega al menos un email.'); return; }
    setBulkBusy(true);
    try {
      const r = await api<{ added: string[]; duplicates: string[]; invalid: string[] }>('students', { method: 'POST', body: JSON.stringify({ emails }) });
      const parts = [`${r.added.length} ${r.added.length === 1 ? 'acceso añadido' : 'accesos añadidos'}`];
      if (r.duplicates.length) parts.push(`${r.duplicates.length} ya estaban`);
      if (r.invalid.length) parts.push(`${r.invalid.length} sin email válido`);
      setNotice(`Lista procesada: ${parts.join(' · ')}. No se ha enviado ningún correo: cada alumna puede usar «¿Has olvidado tu contraseña?» o pulsa «Enviar acceso».`);
      setBulk(''); addDialog.current?.close(); load();
    } catch (err) { fail(err as Error); } finally { setBulkBusy(false); }
  }
  async function sendAccess(r: Row) {
    setError(''); setNotice(''); setSendBusy(r.id);
    try {
      await api('students', { method: 'POST', body: JSON.stringify({ action: 'send_access', id: r.id }) });
      setNotice(`Acceso enviado a ${r.email}.`);
    } catch (err) { fail(err as Error); } finally { setSendBusy(''); }
  }
  async function toggle(r: Row) {
    setError(''); setNotice('');
    try { await api('students', { method: 'PATCH', body: JSON.stringify({ id: r.id, status: r.status === 'paused' ? 'active' : 'paused' }) }); load(); } catch (err) { fail(err as Error); }
  }
  async function remove(r: Row) {
    if (!window.confirm(`¿Dar de baja a ${r.email}? Se borra su cuenta y su perfil. No se puede deshacer. Para quitarle solo el acceso, púlsale «Pausar»: si los accesos siguen a Scalix y allí consta al día, una baja volvería a entrar.`)) return;
    setError(''); setNotice('');
    try { await api(`students?id=${r.id}`, { method: 'DELETE' }); setNotice(`Baja de ${r.email}.`); load(); } catch (err) { fail(err as Error); }
  }
  const shown = useMemo(() => (board?.students ?? []).filter(row => (!search || row.email.toLowerCase().includes(search.trim().toLowerCase())) && (!seen || row.stage !== 'paused' && seenOf(row) === seen) && (!why || row.why === why)), [board, search, seen, why]);
  const totals = useMemo(() => boardTotals(shown), [shown]);
  const paused = shown.filter(row => row.stage === 'paused').sort(byNeed);
  const inStage = (stage: BoardRow['stage']) => shown.filter(row => row.stage === stage).sort(byNeed);
  const current = shown.find(row => row.id === picked) ?? inStage('entered')[0] ?? inStage('applying')[0] ?? shown[0] ?? null;
  const row = current && (rows.find(item => item.id === current.id) ?? { id: current.id, email: current.email, status: current.status, invited_by: null, created_at: '' } satisfies Row);
  const pick = (id: string) => { setPicked(id); setOpen(true); };
  const { monday } = madridWeek(board ? new Date(board.generated_at) : undefined);
  const weekStart = (i: number) => date(new Date(Date.parse(monday) - (WEEKS - 1 - i) * 7 * 86_400_000).toISOString(), 'UTC');
  const weekly = (values: number[], noun: string) => values.map((n, i) => ({ short: weekStart(i), tip: `${i === WEEKS - 1 ? 'Esta semana' : `Semana del ${weekStart(i)}`}: ${n} ${noun}`, values: [n] }));
  const show = (value: string) => board ? value : boardBusy ? '…' : '—';
  const count = <K extends string>(names: Record<K, string>, of: (row: BoardRow) => string) => (Object.keys(names) as K[]).map(key => ({ key, label: names[key], value: shown.filter(item => item.stage !== 'paused' && of(item) === key).length })).filter(item => item.value);
  const card = (item: BoardRow) => <button type="button" key={item.id} className={current?.id === item.id ? 'sb-card is-on' : 'sb-card'} aria-pressed={current?.id === item.id} onClick={() => pick(item.id)}>
    <span className="sb-who"><i aria-hidden="true">{initials(item.email)}</i><strong title={item.email}>{item.email.split('@')[0]}</strong></span>
    {item.stage !== 'new' && <><span>{WHY[item.why]}</span><small>{!board?.activity ? 'Última actividad: —' : item.last === null ? 'Más de 90 días sin entrar' : lastText(item, true)}</small></>}
    {item.stage === 'applying' && <span className="sb-dots"><span aria-hidden="true">{Array.from({ length: WEEK_GOAL }, (_, i) => <i key={i} className={i < item.weeks[WEEKS - 1] ? 'is-on' : undefined} />)}</span>{item.weeks[WEEKS - 1]} de {WEEK_GOAL}</span>}</button>;
  const column = (stage: BoardRow['stage'], label: string, items: BoardRow[]) => <section key={stage} className={`sb-col is-${stage}`} aria-label={label} data-testid={`board-${stage}`}>
    <h2><b>{int(items.length)}</b> {label}</h2>
    {(full.includes(stage) ? items : items.slice(0, COLUMN_LIMIT)).map(card)}
    {!items.length && <p className="pn-sub">Ninguna</p>}
    {items.length > COLUMN_LIMIT && !full.includes(stage) && <button type="button" className="pn-link" onClick={() => setFull(old => [...old, stage])}>Ver las {int(items.length)}</button>}</section>;

  return <section aria-label="Alumnas" className="pn" data-testid="students">
    <div className="pn-bar"><h1>Alumnas</h1>
      <Segment label="Vista" options={VIEWS} value={view} onChange={setView} />
      {(view === 'board' || view === 'charts') && <div className="pn-filters">
        <select aria-label="Última actividad" className={seen ? 'is-on' : undefined} value={seen} onChange={e => setSeen(e.target.value as Seen | '')}><option value="">Actividad</option>{Object.entries(SEEN).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <select aria-label="Qué le pasa" className={why ? 'is-on' : undefined} value={why} onChange={e => setWhy(e.target.value as Why | '')}><option value="">Qué le pasa</option>{Object.entries(WHY).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select>
        <input type="search" aria-label="Buscar alumna" placeholder="Buscar alumna" value={search} onChange={e => setSearch(e.target.value)} />
        {(seen || why || search) && <button type="button" className="pn-clear" onClick={() => { setSeen(''); setWhy(''); setSearch(''); }}>Quitar filtros</button>}</div>}
      <button type="button" className="sb-add" onClick={() => addDialog.current?.showModal()}><UserPlus size={16} aria-hidden="true" /> Añadir</button>
      <button type="button" className="pn-refresh" disabled={boardBusy} aria-label="Actualizar" title="Actualizar" onClick={load}>{boardBusy ? <LoaderCircle size={17} className="spin" /> : <RefreshCcw size={17} />}</button></div>
    {error && <div className="alert error" role="alert"><span>{error}</span></div>}
    {notice && <p className="pn-hint is-ok" role="status">{notice}</p>}
    {(view === 'board' || view === 'charts') && <>
      {boardError && <div className="alert error" role="alert"><span>{boardError}</span><button type="button" onClick={loadBoard}>Reintentar</button></div>}
      {board?.truncated && <p className="pn-hint" role="status">Hay más datos de los que se pueden leer de una vez: las cifras son un mínimo.</p>}
      {board && !board.activity && <p className="pn-hint" role="status">No se pudo leer la actividad: la última actividad y las prácticas salen como «—».</p>}
      <div className="pn-kpis is-five">
        <Kpi testId="sb-entered" label="Han entrado" value={show(int(totals.entered))} of={board ? `de ${int(totals.total)}` : undefined} sub={board ? `${int(totals.total - totals.entered)} sin entrar` : ' '} />
        <Kpi label="Aplican esta semana" value={show(int(totals.now.people))} sub={board ? `La semana pasada: ${int(totals.before.people)}` : ' '} />
        <Kpi testId="sb-sent" label="Candidaturas esta semana" value={show(int(totals.now.sent))} sub={board ? `La semana pasada: ${int(totals.before.sent)}` : ' '} series={board ? totals.trend.map(week => week.sent) : null} />
        <Kpi label="Por alumna que aplica" value={show(dec(totals.average))} sub={`Meta: ${WEEK_GOAL} a la semana`} />
        <Kpi testId="sb-stalled" label="Paradas" value={show(int(totals.stalled))} sub="Entraron y no aplican" />
      </div>
      {board && !board.students.length ? <Note>Aún no hay alumnas. Pulsa «Añadir» para dar de alta a la primera.</Note> : board && !shown.length ? <Note>Ninguna alumna con estos filtros.</Note> : board && <div className="pn-detail-split">
        {view === 'board' ? <div className="sb-board">{STAGES.map(stage => column(stage, STAGE_LABELS[stage], inStage(stage)))}{paused.length > 0 && column('paused', 'Con el acceso pausado', paused)}</div>
          : <div className="pn-charts is-half">
            <Panel title="Candidaturas por semana"><Bars rows={weekly(totals.trend.map(week => week.sent), 'candidaturas')} label="Candidaturas por semana" empty="Aún no se ha enviado ninguna candidatura" /></Panel>
            <Panel title="Alumnas que aplican por semana"><Bars rows={weekly(totals.trend.map(week => week.people), 'alumnas')} label="Alumnas que aplican por semana" empty="Aún no ha aplicado ninguna alumna" /></Panel>
            <Panel title="Qué le pasa a cada una"><Rows rows={count(WHY, item => item.why)} picked={why} onPick={id => setWhy(old => old === id ? '' : id as Why)} /></Panel>
            <Panel title="Última actividad">{board.activity ? <Rows rows={count(SEEN, seenOf)} picked={seen} onPick={id => setSeen(old => old === id ? '' : id as Seen)} /> : <Note>No se pudo leer</Note>}</Panel>
            <Panel title={`Meta de ${WEEK_GOAL} a la semana`}><Bars rows={totals.goal.map((n, i) => ({ short: i === WEEK_GOAL ? `${i} o más` : String(i), tip: `${n} alumnas con ${i === WEEK_GOAL ? `${i} o más` : i} candidaturas esta semana`, values: [n] }))} label="Alumnas según sus candidaturas de esta semana" empty="Aún no ha entrado ninguna alumna" /><p className="pn-sub pn-center">Candidaturas enviadas esta semana</p></Panel>
            <Panel title="De alta a oferta"><Rows rows={totals.path} /></Panel></div>}
        <aside className={open ? 'pn-detail is-open' : 'pn-detail'} aria-label="Ficha de la alumna" data-testid="student-detail">{current && row && <>
          <div className="pn-detail-head"><button type="button" className="pn-back" onClick={() => setOpen(false)}><ArrowLeft size={18} aria-hidden="true" /> Volver</button>
            <h2 className="sb-name">{current.email}</h2><p className="pn-sub">{current.stage === 'paused' ? 'Con el acceso pausado' : STAGE_LABELS[current.stage].replace('Entraron', 'Entró')}{row.created_at && ` · alta el ${dateYear(row.created_at, 'Europe/Madrid')}`}</p></div>
          <section><h3>Qué le pasa</h3><p>{WHY[current.why]}</p></section>
          {current.stage !== 'new' && <section><h3>Candidaturas por semana</h3><Bars rows={weekly(current.weeks, 'candidaturas')} label="Sus candidaturas por semana" height={84} ticks={3} empty={current.sent ? 'Ninguna en las últimas 12 semanas' : 'Todavía no ha enviado ninguna'} /></section>}
          <section><h3>Actividad</h3><dl className="sb-facts"><div><dt>Esta semana</dt><dd>{current.weeks[WEEKS - 1]} de {WEEK_GOAL}</dd></div><div><dt>Enviadas en total</dt><dd>{int(current.sent)}</dd></div><div><dt>Con respuesta</dt><dd>{int(current.responded)}</dd></div>
            <div><dt>Preparadas sin enviar</dt><dd>{int(current.drafts)}</dd></div><div><dt>Prácticas en 30 días</dt><dd>{int(current.practices)}</dd></div><div><dt>Última actividad</dt><dd>{lastText(current, board.activity)}</dd></div></dl></section>
          <section className="sb-actions">
            {current.stage !== 'new' && <button type="button" onClick={() => setProgressOf(row)} aria-label={`Ver progreso de ${row.email}`}><LineChart size={15} aria-hidden="true" /> Ver su progreso</button>}
            {current.stage !== 'new' && <button type="button" onClick={() => void sendAccess(row)} disabled={sendBusy === row.id || row.status === 'paused'} aria-label={`Enviar acceso a ${row.email}`} title={row.status === 'paused' ? 'Reactívala antes de enviarle acceso' : undefined}><KeyRound size={15} aria-hidden="true" /> Enviar acceso</button>}
            <button type="button" onClick={() => void toggle(row)} aria-label={`${row.status === 'paused' ? 'Reactivar' : 'Pausar'} a ${row.email}`}>{row.status === 'paused' ? <><Play size={15} aria-hidden="true" /> Reactivar</> : <><Pause size={15} aria-hidden="true" /> Pausar</>}</button>
            {owner && <button type="button" onClick={() => void remove(row)} aria-label={`Dar de baja a ${row.email}`}><Trash2 size={15} aria-hidden="true" /> Dar de baja</button>}</section>
          <div className="pn-detail-foot">{current.stage === 'new'
            ? <button type="button" className="primary" onClick={() => void sendAccess(row)} disabled={sendBusy === row.id} aria-label={`Enviar acceso a ${row.email}`}>{sendBusy === row.id ? <LoaderCircle size={16} className="spin" /> : <KeyRound size={16} aria-hidden="true" />} {sendBusy === row.id ? 'Enviando…' : 'Enviar acceso'}</button>
            : <a className="primary" href={`mailto:${row.email}`}><Mail size={16} aria-hidden="true" /> Escribirle</a>}</div>
        </>}</aside></div>}
    </>}
    {view === 'training' && <div className="sb-page">
    <div className="training-chips" role="group" aria-label="Periodo de actividad">{PERIODS.map(p => <button key={p} aria-pressed={days === p} onClick={() => setDays(p)}>Últimos {p} días</button>)}</div>
    {overview && !live && <div className="alert" role="status"><span>La actividad de las alumnas no se pudo leer ahora mismo (la tabla puede no estar creada todavía). Se muestra «—» en vez de ceros; la lista de acceso funciona igual.</span></div>}
    {overview && live && overview.totals && <div className="stat-strip" aria-label={`Actividad de los últimos ${overview.days} días`}><span><strong>{overview.totals.entered7}</strong>entraron en 7 días</span><span><strong>{overview.totals.active}</strong>con actividad en {overview.days} días</span><span><strong>{overview.totals.practices}</strong>prácticas</span><span><strong>{overview.totals.exams_passed}</strong>con examen superado</span></div>}
    {overview && live && <StudentActivityDashboard students={rows} summaries={summaries} days={overview.days} appsAvailable={overview.applications_available !== false} />}
    {overview?.students_truncated && <p className="card-meta" role="status">Hay más alumnas de las que caben en una lectura: esta lista es parcial.</p>}
    {overview?.truncated && <p className="card-meta" role="status">Hay más de 5.000 movimientos en el periodo: los totales pueden quedarse cortos.</p>}
    {overview?.applications_truncated && <p className="card-meta" role="status">Hay más de 10.000 candidaturas registradas: los recuentos de candidaturas por alumna son parciales.</p>}
    {busy ? <p className="muted"><LoaderCircle size={14} className="spin" /> Cargando…</p> : !rows.length ? <div className="empty"><h3>Aún no hay alumnas invitadas.</h3></div> : <div className="table-wrap"><table className="data-table">
      <thead><tr><th>Alumna</th><th>Estado</th><th>Alta</th><th>Última actividad</th><th className="num">Prácticas</th><th className="num">Formación</th><th>Examen</th></tr></thead>
      <tbody>{rows.map(r => <tr key={r.id}>
        <td className="primary-cell"><strong>{r.email}</strong>{r.invited_by && <span>invitada por {r.invited_by}</span>}</td>
        <td><span className={r.status === 'active' ? 'status ok' : r.status === 'paused' ? 'status bad' : 'status'}>{LABEL[r.status]}</span></td>
        <td>{dateYear(r.created_at, 'Europe/Madrid')}</td>
        {(() => { const a = summaries.get(r.id); return <>
          <td>{!live ? '—' : a?.last_seen ? when(a.last_seen) : 'Sin actividad'}</td>
          <td className="num">{!live ? '—' : a ? `${a.practice.count}${a.practice.avg !== null ? ` · media ${a.practice.avg}` : ''}` : 0}</td>
          <td className="num">{!live ? '—' : `${a?.training.modules.length ?? 0}/${REVIEW_REFS.length}`}</td>
          <td>{!live ? '—' : a?.training.examBest == null ? 'Sin intentar' : `${a.training.examBest}/100 · ${a.training.examPassed ? 'superado' : 'no superado'}`}</td></>; })()}</tr>)}</tbody></table></div>}
    </div>}
    {view === 'alerts' && <div className="sb-page"><AlertsPanel onSessionLost={onSessionLost} /></div>}
    {view === 'access' && <AccessSync owner={owner} onSessionLost={onSessionLost} onChanged={load} />}
    <dialog ref={addDialog} className="sb-dialog" aria-label="Añadir alumnas" onClick={e => { if (e.target === addDialog.current) addDialog.current.close(); }}><div>
      <div className="detail-top"><h2>Añadir alumnas</h2><button type="button" className="icon-button" aria-label="Cerrar" onClick={() => addDialog.current?.close()}><X size={20} /></button></div>
    <form className="search-panel admin-toolbar" onSubmit={invite}>
      <label className="grow" htmlFor="student-invite">Invitar a una alumna<input id="student-invite" type="email" required placeholder="nombre@correo.com" value={email} onChange={e => setEmail(e.target.value)} /></label>
      <button className="primary" disabled={!email}><UserPlus size={16} /> Enviar invitación</button></form>
    <details className="search-panel" style={{ marginBottom: 24 }}>
      <summary>Añadir varias alumnas a la vez (pegar lista de emails)</summary>
      <form onSubmit={addBulk} style={{ marginTop: 16, display: 'grid', gap: 12 }}>
        <label htmlFor="student-bulk">Emails (uno por línea, separados también por comas o punto y coma)
          <textarea id="student-bulk" rows={4} placeholder="ana@ejemplo.com&#10;lucia@ejemplo.com" value={bulk} onChange={e => setBulk(e.target.value)} />
        </label>
        <div className="admin-toolbar" style={{ margin: 0 }}>
          <button className="primary" disabled={bulkBusy || !bulk.trim()}>{bulkBusy ? <LoaderCircle size={16} className="spin" /> : <UserPlus size={16} />} Añadir accesos</button>
          <span className="card-meta" style={{ margin: 0 }}>Solo crea los accesos: no manda correos. Si un email ya está en la lista, no se duplica.</span>
        </div>
      </form>
    </details>
      <p className="card-meta">Entran en <strong>/alumna</strong>. Los vídeos son enlaces a su propio Drive.</p></div></dialog>
    {/* La ficha reutiliza StudentProgress: mismo componente, otro endpoint (el de esta alumna). */}
    <dialog ref={progressDialog} className="admin-progress" aria-label={progressOf ? `Progreso de ${progressOf.email}` : 'Progreso de la alumna'} onClose={() => setProgressOf(null)} onClick={e => { if (e.target === progressDialog.current) progressDialog.current.close(); }}>
      {progressOf && <div className="detail">
        <div className="detail-top"><span className="eyebrow">FICHA DE LA ALUMNA · {LABEL[progressOf.status]}</span><button className="icon-button" aria-label="Cerrar el progreso" onClick={() => progressDialog.current?.close()}><X size={20} /></button></div>
        <StudentProgress endpoint={`/api/admin/students/${progressOf.id}/progress`} audience="coach"
          heading={{ eyebrow: 'SU ACTIVIDAD EN EL PORTAL', title: progressOf.email, lead: 'La misma ficha que ve en «Mi progreso», con sus datos y sin comparar.' }} />
        <StudentChallenges studentId={progressOf.id} />
      </div>}
    </dialog>
  </section>;
}
