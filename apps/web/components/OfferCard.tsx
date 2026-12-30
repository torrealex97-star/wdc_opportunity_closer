'use client';
import { ArrowUpRight, Bookmark, BriefcaseBusiness, Clock3, FileText, Inbox, Languages, Laptop, MapPin, PhoneOutgoing, ShieldAlert } from 'lucide-react';
import { date as shortDate } from '../lib/fmt';
import { ROLE_LABELS } from '../lib/vocabulary';
import { displayTitle, payText } from '../lib/offerText';
import type { components } from '../../../packages/contracts/api';

// `caution` no es contrato del motor: lo añade `externalSurface.toOpportunity` a las ofertas externas que las
// reglas aprobaron con avisos. Opcional a propósito para que las ofertas del motor sigan encajando.
type Caution = { title: string; flags: string[]; note: string };
// `source_code` es el código de fuente del catálogo (motor o externas). El contrato lo omite; el motor ya lo envía
// y las externas lo rellenan al montar su ficha, así que la alumna puede guardarlo al marcar la candidatura.
export type Offer = components['schemas']['Opportunity'] & { caution?: Caution | null; source_code?: string | null };

export const date = (value: string | null) => value ? shortDate(value) : 'Fecha no indicada';
// Frescura relativa: es lo primero que se mira en un portal de empleo. Sin fecha no se inventa
// («Fecha no indicada»), y a partir de 7 días se dice la fecha exacta para no dar aire de nueva.
const freshness = (value: string | null) => {
  if (!value) return 'Fecha no indicada';
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
  if (!Number.isFinite(days) || days < 0) return 'Fecha no indicada';
  if (days === 0) return 'Publicada hoy';
  if (days === 1) return 'Publicada ayer';
  if (days < 7) return `Hace ${days} días`;
  return `Publicada el ${date(value)}`;
};
// Un «no especificado» no es un dato: tres filas de «no especificado» ocupan media tarjeta y no
// dicen nada. Se enseña lo que el anuncio sí cuenta y, si no cuenta nada, se dice una vez.
const UNKNOWN_FACT = /no (especificad|indicad)[oa]s?\b/i;
function knownFacts(offer: Offer) {
  return [{ label: 'Idioma', value: offer.language }, { label: 'Jornada', value: offer.schedule },
    { label: 'Experiencia', value: offer.experience }, { label: 'Contrato', value: offer.contract }]
    .filter(f => f.value && !UNKNOWN_FACT.test(f.value));
}
// Insignia de modalidad: el motor ya la declara (Presencial/Remoto/Híbrido) y, si el anuncio no lo
// dice, se muestra «Sin indicar» en vez de suponer. Misma palabra que la verdad del dato.
const modalityBadge = (modality: string) => {
  if (modality === 'Remoto') return { text: 'Remoto', tone: 'is-remote' };
  if (modality === 'Presencial') return { text: 'Presencial', tone: 'is-onsite' };
  if (modality === 'Híbrido') return { text: 'Híbrido', tone: '' };
  return { text: 'Sin indicar', tone: '' };
};
const rank = (offer: Offer) => offer.is_selected && offer.excellence_rank && offer.excellence_rank <= 3 ? String(offer.excellence_rank) : '';
// Prospección: la palabra que se enseña es la del anuncio, no una clasificación nuestra.
export const motionText = (motion: Offer['sales_motion']) => motion === 'outbound' ? 'Prospección en frío' : motion === 'inbound' ? 'Leads entrantes' : '';
// El titular de la tarjeta es el PUESTO que anuncia la empresa, no la familia de rol:
// 'Teleoperador comercial (H/M/X)' dice qué buscan; 'Setter' solo dice cómo lo clasificamos.
export const jobTitle = (offer: Offer) => displayTitle(offer.original_title, 'Puesto no especificado en el anuncio');
const initials = (company: string) => company.slice(0, 2).toUpperCase();
// Dominio que se enseña junto al botón de aplicar: dice a dónde va antes de pulsar.
export const hostOf = (url: string) => { try { return new URL(url).hostname.replace(/^www\./, ''); } catch { return 'el anuncio'; } };
export const applyTo = (offer: Offer) => offer.apply_url || offer.source_url;
// El importe es el dato que más pesa al comparar: se enseña como cifra grande cuando la empresa lo
// publica y, cuando no, se dice con la misma claridad en vez de dejar un hueco.
export function PayBlock({ offer, note = true }: { offer: Offer; note?: boolean }) {
  const pay = payText(offer.compensation);
  return <div className={`opportunity-pay ${pay ? 'is-paid' : 'is-unpublished'}`}>
    <span className="pay-label">{pay ? 'Salario publicado' : 'Compensación'}</span>
    <p className="pay-value">{pay ?? 'La empresa no publica importe'}</p>
    {pay ? (note && offer.compensation_note && <p className="pay-note">{offer.compensation_note}</p>)
      : <p className="pay-note">Pregunta por el fijo y las comisiones antes de avanzar.</p>}
  </div>;
}

const freshTone = (value: string | null) => {
  if (!value) return '';
  const days = Math.floor((Date.now() - new Date(value).getTime()) / 86400000);
  return Number.isFinite(days) && days >= 0 && days <= 3 ? 'is-fresh' : '';
};
const factIcon = (label: string) => label === 'Idioma' ? <Languages size={13} aria-hidden="true" />
  : label === 'Jornada' ? <Clock3 size={13} aria-hidden="true" />
  : label === 'Experiencia' ? <BriefcaseBusiness size={13} aria-hidden="true" />
  : <FileText size={13} aria-hidden="true" />;

// Ficha de la alumna: empresa y puesto primero, condiciones después, y un único siguiente paso.
// `compact` es el bloque ampliado (mismo diseño, sin la lista de datos para no repetir la ficha).
// «Probar ofertas» usa esta misma tarjeta (sin guardar): quien administra ve lo que ve la alumna.
export function OfferCard({ offer, starred = false, applied = false, saving = false, onStar, onOpen, openLabel = 'Ver oportunidad', compact = false, children }: {
  offer: Offer; starred?: boolean; applied?: boolean; saving?: boolean; onStar?: () => void; onOpen: () => void; openLabel?: string; compact?: boolean; children?: React.ReactNode;
}) {
  const modality = modalityBadge(offer.modality);
  const facts = knownFacts(offer);
  // «Sin indicar» no es una condición: ocupaba una insignia en casi todas las tarjetas para decir
  // que no hay dato. Se omite, igual que los datos desconocidos de la ficha.
  const showModality = modality.text !== 'Sin indicar';
  // «Remoto» como ubicación y como modalidad es el mismo dato: no se dice dos veces.
  const showLocation = Boolean(offer.location) && (!showModality || offer.location.trim().toLowerCase() !== modality.text.toLowerCase());
  return <article className={`opportunity-card ${offer.is_selected ? 'is-pick' : ''}`}>
    <div className="opportunity-company">
      <div className="company-monogram" aria-hidden="true">{initials(offer.company)}</div>
      <div className="company-identity">
        <p className="company-name">{offer.company}</p>
        <div className="company-tags">
          <span className={`role-chip role-${offer.role}`}>{offer.role_label || ROLE_LABELS[offer.role as keyof typeof ROLE_LABELS]}</span>
          {applied && <em className="pick-badge">Aplicada</em>}
          {offer.is_selected && <em className="pick-badge">Selección del día{rank(offer) ? ` · Nº ${rank(offer)}` : ''}</em>}
        </div>
      </div>
      {onStar && <button className={`icon-button ${starred ? 'is-starred' : ''}`} disabled={saving}
        aria-label={`${starred ? 'Quitar de guardadas' : 'Guardar'} ${jobTitle(offer)} · ${offer.company}`} onClick={onStar}>
        <Bookmark size={19} fill={starred ? 'currentColor' : 'none'} />
      </button>}
    </div>
    <h3 className={`opportunity-title ${compact ? 'is-compact' : ''}`}>{jobTitle(offer)}</h3>
    <div className="opp-badges">
      {showLocation && <span className="opp-badge"><MapPin size={12} aria-hidden="true" />{offer.location}</span>}
      {showModality && <span className={`opp-badge ${modality.tone}`}><Laptop size={12} aria-hidden="true" />{modality.text}</span>}
      {offer.sales_motion && <span className="opp-badge">{offer.sales_motion === 'outbound' ? <PhoneOutgoing size={12} aria-hidden="true" /> : <Inbox size={12} aria-hidden="true" />}{motionText(offer.sales_motion)}</span>}
      <span className={`opp-freshness ${freshTone(offer.published_at)}`}><Clock3 size={12} aria-hidden="true" />{freshness(offer.published_at)}</span>
    </div>
    {offer.caution && <p className="offer-caution" role="note"><ShieldAlert size={13} /><span><strong>{offer.caution.title}.</strong> {offer.caution.flags[0]} <button type="button" className="link-button" onClick={onOpen}>Ver por qué</button></span></p>}
    <PayBlock offer={offer} note={compact} />
    {!compact && <dl className="opportunity-facts">
      {facts.map(f => <div key={f.label}><dt>{factIcon(f.label)}{f.label}</dt><dd>{f.value}</dd></div>)}
      {facts.length <= 1 && <div><dt>{factIcon('Contrato')}Detalles del puesto</dt><dd>El anuncio no detalla jornada, experiencia ni contrato.</dd></div>}
    </dl>}
    {children}
    <div className="opportunity-footer">
      <a className="opp-source" href={offer.source_url} target="_blank" rel="noopener noreferrer">Publicado en {offer.source_name}</a>
      <button className="primary" onClick={onOpen}>{openLabel}<ArrowUpRight size={16} /></button>
    </div>
  </article>;
}
