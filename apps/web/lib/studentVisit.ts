import { studentByEmail } from './students';
import { madridDay, readActivity, recordActivity } from './studentActivity';

// Entrada diaria de la alumna. Antes solo se anotaba al escribir la contraseña: quien volvía con la sesión abierta
// salía «parada». Ahora cuenta una por día de Madrid. La memoria evita releer la base en cada carga; la base evita repetirla.
const seen = new Map<string, string>();

export async function recordVisit(email: string, now = new Date()): Promise<boolean> {
  const today = madridDay(now);
  if (seen.get(email) === today) return false;
  if (seen.size > 5000) seen.clear();
  seen.set(email, today);
  try {
    const row = await studentByEmail(email);
    const read = row && await readActivity({ studentId: row.id, sinceIso: new Date(now.getTime() - 26 * 3_600_000).toISOString() });
    if (!row || !read) throw new Error('sin lectura');
    if (read.rows.some(item => item.kind === 'session' && madridDay(item.created_at) === today)) return false;
    if (!await recordActivity(row.id, { kind: 'session', ref: null, score: null, detail: {} })) throw new Error('sin guardar');
    return true;
  } catch { seen.delete(email); return false; } // Se reintenta en la próxima carga; nunca impide entrar.
}
