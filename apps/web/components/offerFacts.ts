import type { components } from '../../../packages/contracts/api';
import { payText } from '../lib/offerText';

type Offer = components['schemas']['Opportunity'];

// Solo hay importe publicado si la compensación se puede enseñar como tal: un volcado de la
// descripción o una plantilla («Importe no publicado», «No especificado») no es un salario.
export const hasPay = (offer: Offer) => payText(offer.compensation) !== null;
