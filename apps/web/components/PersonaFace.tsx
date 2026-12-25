import type { PracticePersona } from './practiceScenarios';

// «Carita» del personaje con las iniciales, en un solo sitio para la tarjeta, la llamada y la sala.
export function PersonaFace({ persona, size = 'md' }: { persona: PracticePersona; size?: 'sm' | 'md' | 'lg' | 'xl' }) {
  return <span className={`persona-face is-${persona.tone} size-${size}`} aria-hidden="true">{persona.initials}</span>;
}
