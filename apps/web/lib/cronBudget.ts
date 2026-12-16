// Presupuesto de tiempo de una invocación serverless (el cron de Vercel Hobby tiene 60 s). Un solo reloj para todos los pasos:
// cada paso recibe un `deadline` absoluto (epoch ms) acotado por el fin global y comprueba el reloj ANTES de cada llamada
// externa. Quedarse sin tiempo no es un fallo: el paso se corta, se declara (`truncated`) y el trabajo es idempotente, así que
// la siguiente ejecución continúa. El total interno debe quedar MUY por debajo de `maxDuration` (arranque en frío, middleware).
// 46 s (antes 45): se suma el tiempo propio del enriquecimiento (`DETAIL_RESERVE_MS`) para no quitárselo a la cascada, Apify ni la revisión. Con los 8 s del motor, 54 s de 60.
export const DEFAULT_TOTAL_MS = 46_000;
export const MIN_STEP_MS = 3_000;
// Techo del paso de APIs oficiales (InfoJobs, Adzuna, Jooble). Con 10 s Jooble salía «cortada por presupuesto de tiempo» cada día (3.288 recibidas en 7 días, sin recorrer todas las búsquedas).
export const API_STEP_MS = 15_000;
// Tiempo del cron que se guarda para Apify cuando va a poder lanzar: sus 9 s de techo más margen. Sin esto las etapas anteriores (techos que suman más que el
// total) se lo comían y Apify anotaba «0 de N arrancó · sin tiempo en el presupuesto» cada día (2026-11-27 y 2026-11-28).
export const APIFY_RESERVE_MS = 11_000;
// Tiempo guardado para la revisión automática, la etapa que convierte lo recogido en publicado. Va al final y el 2026-12-02 no llegó a correr
// (726 recibidas a las 06:00, 0 juzgadas; cola de 944 a 1.191). Juzgar es rápido (2 lecturas y escrituras por lotes): 6 s bastan para cientos.
export const REVIEW_RESERVE_MS = 6_000;
// Tiempo propio del enriquecimiento de descripciones (2026-12-14, medido): iba después de Apify y vigencia con la reserva de la revisión
// descontada, así que entraba con menos de 4 s y no leía ninguna ficha (13 en cola, 0 intentos desde el 04-dic). Se reserva su techo y se
// libera justo antes de él; la revisión conserva su parte.
export const DETAIL_RESERVE_MS = 8_000;
/** Reserva escalonada: al empezar se guardan Apify (si va a lanzar), la revisión y el enriquecimiento; en el turno de Apify siguen las dos últimas; antes del enriquecimiento solo la revisión; antes de juzgar, nada. */
export const reservePlan = (apify: boolean) => ({ start: (apify ? APIFY_RESERVE_MS : 0) + REVIEW_RESERVE_MS + DETAIL_RESERVE_MS, atApify: REVIEW_RESERVE_MS + DETAIL_RESERVE_MS, atDetail: REVIEW_RESERVE_MS });

export type Budget = {
  end: number; remaining(): number; expired(): boolean;
  /** Fin absoluto del paso: a lo sumo `maxMs` desde ahora y nunca más allá del fin global. */
  deadline(maxMs: number): number;
  /** Anota que un paso se cortó o se saltó. */
  cut(step: string): void; readonly truncated: string[];
  spent(): number;
  /** Reserva `ms` del final para un paso posterior (Apify): mientras dure, `remaining`/`deadline`/`expired` de los pasos previos la descuentan. */
  reserve(ms: number): void; release(): void; reserved(): number;
};

export function createBudget(totalMs: number = DEFAULT_TOTAL_MS, now: () => number = Date.now): Budget {
  const start = now(), total = Math.max(0, totalMs), end = start + total, truncated: string[] = [];
  // Las etapas de pago anteriores a Apify tienen techos que suman más que el total y se comían el reloj: Apify no llegaba a arrancar nada
  // («0 de 15 arrancó · sin tiempo en el presupuesto del cron», 2026-11-27 y 2026-11-28). La reserva se descuenta solo a quien la mira antes.
  let held = 0;
  const limit = () => end - held;
  return {
    end, truncated, spent: () => now() - start,
    remaining: () => Math.max(0, limit() - now()), expired: () => now() >= limit(),
    deadline: maxMs => Math.min(limit(), now() + Math.max(0, maxMs)),
    cut: step => { if (!truncated.includes(step)) truncated.push(step); },
    reserve: ms => { held = Math.min(total, Math.max(0, Number.isFinite(ms) ? ms : 0)); },
    release: () => { held = 0; }, reserved: () => held,
  };
}

export const timeLeft = (deadline: number | undefined, now: () => number = Date.now) => deadline === undefined ? Infinity : deadline - now();
/** Timeout de una llamada: el habitual, recortado a lo que queda. */
export const callTimeout = (usual: number, deadline: number | undefined, now: () => number = Date.now) => Math.max(1, Math.floor(Math.min(usual, timeLeft(deadline, now)))); // entero: AbortSignal.timeout lo exige
export const totalFromEnv = (env: NodeJS.ProcessEnv = process.env) => { const n = Number(env.CRON_BUDGET_MS); return Number.isFinite(n) && n >= 5_000 && n <= 50_000 ? n : DEFAULT_TOTAL_MS; };
