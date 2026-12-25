import type { PracticeTurn } from './practiceSignals';

// Una llamada de voz de diez minutos tiene muchas más intervenciones, y más largas, que una práctica escrita. El feedback la lee entera:
// se unen las frases seguidas de la misma persona y, si aun así no cabe, se recorta por el principio (el final es donde se cierra).
export const DEBRIEF_LIMITS = { turns: 100, turnChars: 1600, totalChars: 24000 } as const;
/** Marcas de interpretación de la voz («[laughs]»): se oyen, no se leen. */
export const spokenText = (text: string) => text.replace(/\[[a-z][a-z ,'-]{1,28}\]/gi, ' ').replace(/\s+/g, ' ').trim();

export function fitTranscript(turns: PracticeTurn[], limits: { turns: number; turnChars: number; totalChars: number } = DEBRIEF_LIMITS): PracticeTurn[] {
  const joined: PracticeTurn[] = [];
  for (const turn of turns) {
    const content = turn.content.trim(), last = joined[joined.length - 1];
    if (!content) continue;
    if (last?.role === turn.role) joined[joined.length - 1] = { role: last.role, content: `${last.content} ${content}` };
    else joined.push({ role: turn.role, content });
  }
  const out: PracticeTurn[] = [];
  let total = 0;
  for (const turn of joined.reverse()) {
    const content = turn.content.slice(0, limits.turnChars);
    if (out.length >= limits.turns || total + content.length > limits.totalChars) break;
    total += content.length; out.push({ role: turn.role, content });
  }
  return out.reverse();
}
