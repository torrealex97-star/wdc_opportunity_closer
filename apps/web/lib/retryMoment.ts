import type { PracticeTurn } from './practiceSignals';
// Repetir solo un momento: la conversación hasta la frase del personaje a la que ella contestó con lo que se puede decir mejor.
const plain = (text: string) => text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();

/** `null` si no se encuentra la frase o si nadie le había hablado antes: entonces se repite la práctica entera. */
export function retryPoint(turns: PracticeTurn[], said: string | undefined): PracticeTurn[] | null {
  const needle = plain(said ?? '');
  if (!needle) return null;
  // En una llamada, una misma respuesta puede llegar en varios trozos: se busca en el bloque entero y se corta en su primer trozo.
  for (let i = 0; i < turns.length; i++) {
    if (turns[i].role !== 'user' || turns[i - 1]?.role === 'user') continue;
    let end = i; while (turns[end + 1]?.role === 'user') end++;
    if (plain(turns.slice(i, end + 1).map(turn => turn.content).join(' ')).includes(needle)) return i > 0 ? turns.slice(0, i) : null;
  }
  return null;
}
