import { Banknote, Clock3, Laptop, MapPin } from 'lucide-react';

// Tarjeta breve de una oferta en las listas de administración: el título solo no basta para saber qué tal es. Lo que el anuncio no dice no ocupa sitio,
// salvo el cobro, que siempre se dice. Va dentro de un botón o un enlace, así que solo usa elementos de línea.
type Node = React.ReactNode;
export default function OfferBrief({ title, company, location, modality, pay, when, text, aside, children }: {
  title: string; company: string | null; location?: string | null; modality?: string | null; pay: string | null; when?: string; text?: string | null; aside?: Node; children?: Node;
}) {
  const known = (value?: string | null) => value && !/no indicada|sin indicar/i.test(value) ? value : null, place = known(location), mode = known(modality);
  return <span className="ob">
    <span className="ob-top"><span className="bx-letter" aria-hidden="true">{(company ?? title).trim().slice(0, 1).toUpperCase()}</span>
      <span className="bx-name">{title}<small>{company ?? 'Empresa sin indicar'}</small></span>{aside}</span>
    <span className="ob-tags">
      <span className={pay ? 'is-pay' : undefined}><Banknote size={14} aria-hidden="true" />{pay ?? 'No dice cuánto paga'}</span>
      {place && <span><MapPin size={14} aria-hidden="true" />{place}</span>}
      {mode && mode.toLowerCase() !== place?.toLowerCase() && <span><Laptop size={14} aria-hidden="true" />{mode}</span>}
      {when && <span><Clock3 size={14} aria-hidden="true" />{when}</span>}</span>
    {text && <span className="ob-text">{text}</span>}
    {children}
  </span>;
}
