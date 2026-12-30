'use client';
import { useEffect, useRef, useState } from 'react';
import { ExternalLink, LoaderCircle } from 'lucide-react';
import Celebration, { useCelebration } from './Celebration';
import CopyChips, { type CopyField } from './CopyChips';
import { useReturned } from './useReturned';
import { WEEK_GOAL } from '../lib/studentBoardView';
import { SENT, type AppStatus } from '../lib/applicationStages';
import { madridWeek } from '../lib/madridWeek';

// «Aplicar» desde Oportunidades: si es alumna con sesión, la candidatura se anota sola al abrir el anuncio y, al volver, se le pregunta
// si la envió. Sin sesión no pasa nada: el enlace funciona igual. La app nunca envía por ella.
type App = { id: string; offer_ref: string; offer_title: string; offer_company: string | null; offer_url: string; status: AppStatus; cover_message: string | null; applied_at: string | null };
const send = async (method: string, body?: object) => {
  const r = await fetch('/api/student/applications', { method, headers: { 'Content-Type': 'application/json' }, cache: 'no-store', body: body && JSON.stringify(body), keepalive: method !== 'GET' });
  return r.ok ? await r.json() as { application?: App; applications?: App[]; copy?: CopyField[] } : null;
};

export function useApplyFollow() {
  const [app, setApp] = useState<App | null>(null); const [open, setOpen] = useState(false); const last = useRef(0);
  useReturned(app !== null && !open, () => setOpen(true));
  const track = (offerId: string, offer?: { title?: string; company?: string | null; url?: string; source?: string | null }) => {
    const mine = ++last.current; setApp(null); setOpen(false);
    void send('POST', { offer_id: offerId, ...(offer ?? {}) }).then(async made => {
      const found = made?.application;
      if (!found || (found.status !== 'draft' && found.status !== 'opened')) return;
      if (found.status === 'draft') await send('PATCH', { id: found.id, status: 'opened' });
      if (mine === last.current) setApp(found);
    }).catch(() => undefined);
  };
  return { track, app: open ? app : null, close: () => { setApp(null); setOpen(false); } };
}

export default function ApplyFollow({ app, onClose, onApplied }: { app: App | null; onClose: () => void; onApplied?: (app: { id: string; offer_ref: string; status: AppStatus; applied_at?: string | null }) => void }) {
  const box = useRef<HTMLDialogElement>(null); const [mine, setMine] = useState<{ apps: App[]; copy: CopyField[] } | null>(null);
  const [busy, setBusy] = useState(false); const [error, setError] = useState(''); const [sentId, setSentId] = useState('');
  const { celebration, celebrate, close } = useCelebration();
  useEffect(() => { if (!app) { box.current?.close(); return; } setError(''); setMine(null); if (box.current && !box.current.open) box.current.showModal(); void send('GET').then(d => { if (d) setMine({ apps: d.applications ?? [], copy: d.copy ?? [] }); }).catch(() => undefined); }, [app]);
  async function answer(status: AppStatus) {
    if (!app) return; setBusy(true); setError('');
    const saved = await send('PATCH', { id: app.id, status }).catch(() => null); setBusy(false);
    if (!saved) return setError('No se pudo anotar. Inténtalo de nuevo.');
    if (status === 'applied') {
      const updated = saved.application;
      if (updated) onApplied?.({ id: updated.id, offer_ref: updated.offer_ref, status: updated.status, applied_at: updated.applied_at });
      // Los contadores salen de sus candidaturas; si no se han podido leer, no se inventan: se cierra sin cifra.
      const { day, monday } = madridWeek(), before = mine?.apps.filter(item => item.id !== app.id);
      if (before) { setSentId(app.id); celebrate({ total: before.filter(item => (SENT as readonly string[]).includes(item.status)).length + 1, week: before.filter(item => item.applied_at && day(item.applied_at) >= monday).length + 1, target: WEEK_GOAL }); }
    }
    onClose();
  }
  const message = app?.cover_message ? [{ key: 'message', label: 'Tu mensaje', value: app.cover_message }] : [];
  return <><dialog ref={box} className="follow" data-testid="apply-follow" aria-labelledby="follow-title" onCancel={onClose} onClick={e => { if (e.target === box.current) onClose(); }}>{app && <div>
    <h2 id="follow-title">¿La has enviado?</h2><p>{app.offer_title}{app.offer_company ? `, ${app.offer_company}` : ''}</p>
    <button type="button" className="primary" disabled={busy} onClick={() => void answer('applied')}>{busy && <LoaderCircle size={16} className="spin" />}Sí, enviada</button>
    <a href={app.offer_url} target="_blank" rel="noopener noreferrer">Todavía no: volver al anuncio <ExternalLink size={14} aria-hidden="true" /></a>
    <CopyChips fields={[...message, ...(mine?.copy ?? [])]} />
    {error && <p className="alert error" role="alert">{error}</p>}
    <div className="follow-more"><button type="button" className="link-button" disabled={busy} onClick={onClose}>La termino luego</button><button type="button" className="link-button" disabled={busy} onClick={() => void answer('discarded')}>No me interesa o ya está cerrada</button></div>
  </div>}</dialog>{celebration && <Celebration {...celebration} applicationId={sentId} onClose={close} />}</>;
}
