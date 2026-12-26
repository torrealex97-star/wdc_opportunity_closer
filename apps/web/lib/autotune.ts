// Automejora de la búsqueda de pago (2026-12-26, orden del propietario): cada día mira qué trajo de verdad cada portal, término y buscador,
// mueve las búsquedas hacia lo que da más ofertas APROBADAS de closer/setter/cold caller por dólar, guarda siempre un hueco para probar
// cosas nuevas y, si un cambio da peores resultados, vuelve a lo anterior. Módulo puro: sin red ni base (la lectura vive en `autotuneStore.ts`).
//
//  A1 La medida es una sola: aprobadas de los roles que cuentan (`CORE_ROLES`) entre dólares gastados. Lo recogido sin aprobar no puntúa.
//  A2 Muestra pequeña ≠ buena ni mala: cada dato se acerca a la media general hasta que hay gasto suficiente (`PRIOR_USD`).
//  A3 Nada se apaga para siempre: lo que no rinde pasa a «explorar» (una prueba cada `EXPLORE_DAYS` días), nunca a cero.
//  A4 Una de cada cuatro búsquedas es de exploración: un término nuevo del banco o uno que rindió mal hace tiempo.
//  A5 Vuelta atrás: cada cambio guarda cómo iba antes. Con muestra suficiente, si rinde menos del 60 % de lo de antes, se recupera lo
//     anterior y se fija 14 días.
//  A6 No toca topes: solo ordena, reparte y espacia dentro de los límites que puso el propietario.

export type TuneRun = { source: string; actor: string; query: string | null; started_at: string; status: string; cost_usd: number | null; items_total: number | null; error?: string | null; /** Del barrido barato por países: tiene su propio reparto y no cuenta para el del portal. */ sweep?: boolean };
/** Oferta aprobada de un rol que cuenta. `query` = término de la ejecución que la trajo (`raw.query`). */
export type TuneOffer = { source: string; query: string | null; first_seen_at: string };
export type TunePortal = { id: string; source: string; terms: string[]; /** Términos del banco aún no declarados en el portal: candidatos a probar. */ extra?: string[]; actors: string[]; daily: boolean };

export type PortalState = 'impulsar' | 'normal' | 'explorar';
export type PortalPlan = {
  /** Rotación de términos: uno por día, en este orden (se repite el mejor). */
  terms: string[];
  /** Los que mandan en la rotación (para comparar con el plan anterior). */
  main: string[];
  /** Horas mínimas entre búsquedas de este portal. */
  every_h: number;
  state: PortalState;
  /** Aprobadas por dólar ajustadas por muestra; `null` sin ninguna ejecución. */
  per_usd: number | null;
  /** Buscador que mejor rinde medido, o el que toca probar esta semana. */
  actor?: string; trial?: string;
  /** Última búsqueda buena del portal (el historial corto de la recogida no llega a 14 días). */
  last?: string;
  why: string;
};
export type Change = { source: string; at: string; kind: 'terminos' | 'ritmo'; from: { main: string[]; every_h: number }; to: { main: string[]; every_h: number }; base: number; text: string };
export type Pin = { source: string; until: string; main: string[]; every_h: number };
export type TunePlan = { v: 1; at: string; weekly_at: string | null; mean: number; portals: Record<string, PortalPlan>; /** Cambios vivos, aún en observación. */ watching: Change[]; pins: Pin[]; /** Qué se hizo en esta pasada, en lenguaje llano. */ log: string[]; /** Buscadores ya reactivados una vez: si el propietario los vuelve a retirar, se respeta. */ revived?: string[] };

const DAY = 86_400_000;
export const WINDOW_DAYS = 30, PRIOR_USD = 0.1, EXPLORE_DAYS = 14, NORMAL_H = 20, BOOST_H = 10, EXPLORE_H = EXPLORE_DAYS * 24;
export const WATCH_MIN_RUNS = 4, WATCH_MIN_USD = 0.05, WORSE = 0.6, PIN_DAYS = 14, WATCH_DAYS = 21, PLAN_FRESH_DAYS = 4;
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const low = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

/** La cuenta de Apify sin saldo o sin permiso: no dice nada del buscador (el 06-07-dic retiró buscadores buenos por esto). */
export const isQuotaError = (error: string | null | undefined) => /platform-feature-disabled|monthly usage|maximum usage|HTTP 402|not-enough-usage/i.test(error ?? '');

export type Stat = { runs: number; ok: number; usd: number; core: number; last: number };
const empty = (): Stat => ({ runs: 0, ok: 0, usd: 0, core: 0, last: 0 });

/** Ejecución que trajo la oferta: la última de su fuente y término que arrancó antes de verla. Sin término en la oferta, la última de la fuente. */
export function attribute(runs: TuneRun[], offers: TuneOffer[]): Map<TuneRun, number> {
  const out = new Map<TuneRun, number>();
  const bySource = new Map<string, TuneRun[]>();
  for (const r of runs) { const list = bySource.get(r.source) ?? []; list.push(r); bySource.set(r.source, list); }
  for (const list of bySource.values()) list.sort((a, b) => Date.parse(b.started_at) - Date.parse(a.started_at));
  for (const o of offers) {
    const seen = Date.parse(o.first_seen_at);
    const run = (bySource.get(o.source) ?? []).find(r => Date.parse(r.started_at) <= seen && (o.query === null || low(r.query) === low(o.query)) && !isQuotaError(r.error));
    if (run) out.set(run, (out.get(run) ?? 0) + 1);
  }
  return out;
}

export function statsBy(runs: TuneRun[], credit: Map<TuneRun, number>, key: (r: TuneRun) => string | null): Map<string, Stat> {
  const out = new Map<string, Stat>();
  for (const r of runs) {
    if (isQuotaError(r.error)) continue;
    const k = key(r); if (k === null) continue;
    const s = out.get(k) ?? empty();
    s.runs++; if (r.status === 'SUCCEEDED') s.ok++;
    s.usd += Number(r.cost_usd) || 0; s.core += credit.get(r) ?? 0; s.last = Math.max(s.last, Date.parse(r.started_at));
    out.set(k, s);
  }
  return out;
}
/** Aprobadas por dólar acercadas a la media `mean` mientras haya poco gasto (A2). */
export const smoothed = (s: Stat | undefined, mean: number) => ((s?.core ?? 0) + mean * PRIOR_USD) / ((s?.usd ?? 0) + PRIOR_USD);

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().every((x, i) => x === [...b].sort()[i]);

/** Rotación de cuatro días: tres de lo que funciona (el mejor, dos veces si dobla al segundo) y uno de exploración (A4). */
export function rotation(terms: string[], extra: string[], stats: Map<string, Stat>, mean: number, now: number, main?: string[]): { terms: string[]; main: string[] } {
  const all = [...new Set([...terms, ...extra].map(t => t.trim()).filter(Boolean))];
  const of = (t: string) => stats.get(low(t));
  const good = all.filter(t => (of(t)?.core ?? 0) > 0).sort((a, b) => smoothed(of(b), mean) - smoothed(of(a), mean));
  const chosen = main?.length ? main.filter(t => all.some(a => low(a) === low(t))) : good.slice(0, 3);
  if (!chosen.length) return { terms: terms.length ? terms : all, main: [] }; // sin medida: la rotación de siempre
  // Primero lo nunca probado; después lo que rindió mal, solo si ya pasó su descanso.
  const explore = all.filter(t => !chosen.some(c => low(c) === low(t)))
    .filter(t => { const s = of(t); return !s || s.core > 0 || s.runs < 2 || now - s.last >= EXPLORE_DAYS * DAY; })
    .sort((a, b) => (of(a)?.last ?? 0) - (of(b)?.last ?? 0))[0];
  const [a, b, c] = chosen;
  const strong = b !== undefined && smoothed(of(a), mean) >= 2 * smoothed(of(b), mean);
  const cycle = b === undefined ? [a] : strong || c === undefined ? [a, b, a] : [a, b, c];
  return { terms: explore ? [...cycle, explore] : cycle, main: chosen };
}

export function stateOf(s: Stat | undefined, mean: number): PortalState {
  if (!s || s.runs < 3) return 'normal';
  const per = smoothed(s, mean);
  if ((s.usd >= 0.4 && per < 0.2 * mean) || (s.runs >= 8 && s.core === 0)) return 'explorar';
  return s.core >= 5 && per >= 1.5 * mean ? 'impulsar' : 'normal';
}
const EVERY: Record<PortalState, number> = { impulsar: BOOST_H, normal: NORMAL_H, explorar: EXPLORE_H };
const stateFor = (every: number): PortalState => every <= BOOST_H ? 'impulsar' : every >= EXPLORE_H ? 'explorar' : 'normal';
const RHYTHM: Record<PortalState, string> = { impulsar: 'dos búsquedas al día', normal: 'una búsqueda al día', explorar: `una prueba cada ${EXPLORE_DAYS} días` };
const list = (terms: string[]) => terms.map(t => `«${t}»`).join(', ');

export function buildPlan(args: { runs: TuneRun[]; offers: TuneOffer[]; portals: TunePortal[]; previous: TunePlan | null; now: number; names?: Record<string, string> }): TunePlan {
  const { previous, now } = args;
  const since = now - WINDOW_DAYS * DAY;
  const recent = args.runs.filter(r => Date.parse(r.started_at) >= since);
  // Se atribuye con TODO (para que lo que trajo el barrido no se le apunte al portal) y se decide solo con lo del portal.
  const credit = attribute(recent, args.offers), runs = recent.filter(r => !r.sweep);
  const sources = statsBy(runs, credit, r => r.source);
  const total = [...sources.values()].reduce((t, s) => ({ usd: t.usd + s.usd, core: t.core + s.core }), { usd: 0, core: 0 });
  const mean = total.usd > 0 ? round(total.core / total.usd) : 0;
  const nameOf = (source: string) => args.names?.[source] ?? source.replace(/^apify-/, '');
  const log: string[] = [], pins = (previous?.pins ?? []).filter(p => Date.parse(p.until) > now), watching: Change[] = [];

  // A5: primero se juzgan los cambios anteriores con lo que ha pasado desde que se hicieron.
  for (const change of previous?.watching ?? []) {
    const at = Date.parse(change.at);
    const after = statsBy(runs.filter(r => r.source === change.source && Date.parse(r.started_at) >= at), credit, r => r.source).get(change.source);
    // Bajar el ritmo de algo que ya rendía mal no se juzga: casi no gasta y no puede empeorar el resultado.
    if (change.kind === 'ritmo' && change.to.every_h > change.from.every_h) { if (now - at < WATCH_DAYS * DAY) watching.push(change); continue; }
    if (!after || after.runs < WATCH_MIN_RUNS || after.usd < WATCH_MIN_USD) { if (now - at < WATCH_DAYS * DAY) watching.push(change); continue; }
    const got = round(smoothed(after, mean));
    if (got < WORSE * change.base) {
      pins.push({ source: change.source, until: new Date(now + PIN_DAYS * DAY).toISOString(), main: change.from.main, every_h: change.from.every_h });
      log.push(`${nameOf(change.source)}: el cambio del ${change.at.slice(0, 10)} dio peor resultado (${got} buenas por dólar frente a ${change.base}). Se vuelve a lo anterior.`);
    } else log.push(`${nameOf(change.source)}: el cambio del ${change.at.slice(0, 10)} se queda (${got} buenas por dólar; antes ${change.base}).`);
  }

  const weekly = !previous?.weekly_at || now - Date.parse(previous.weekly_at) >= 6.5 * DAY;
  const portals: Record<string, PortalPlan> = {};
  const trialPool: Array<{ source: string; actor: string; per: number }> = [];
  for (const portal of args.portals) {
    const s = sources.get(portal.source), mine = runs.filter(r => r.source === portal.source);
    const pin = pins.find(p => p.source === portal.source);
    const terms = statsBy(mine, credit, r => r.query ? low(r.query) : null);
    const turn = rotation(portal.terms, portal.extra ?? [], terms, mean, now, pin?.main);
    const every = pin?.every_h ?? EVERY[stateOf(s, mean)], state = stateFor(every);
    const per = s ? round(smoothed(s, mean)) : null;
    const actors = statsBy(mine, credit, r => low(r.actor));
    const lastOk = mine.filter(r => r.status === 'SUCCEEDED').map(r => r.started_at).sort().at(-1);
    // Un buscador recién puesto el primero en el catálogo tiene derecho a dos búsquedas antes de que la medida lo compare.
    const measured = (actors.get(low(portal.actors[0]))?.runs ?? 0) >= 2;
    const best = !measured ? undefined : [...actors].filter(([a, x]) => x.ok >= 2 && x.core >= 3 && portal.actors.some(p => low(p) === a)).sort((a, b) => smoothed(b[1], mean) - smoothed(a[1], mean))[0]?.[0];
    const plan: PortalPlan = { ...turn, every_h: every, state, per_usd: per,
      why: !s ? 'Sin búsquedas en 30 días: rotación normal hasta tener datos.' : `${s.core} buenas por ${round(s.usd)} US$ en 30 días · ${RHYTHM[state]}${pin ? ' (fijado tras volver atrás)' : ''}.`,
      ...(lastOk ? { last: lastOk } : {}),
      ...(best ? { actor: portal.actors.find(p => low(p) === best)! } : {}) };
    // Una prueba en curso sigue hasta que el buscador haya corrido.
    const pending = previous?.portals[portal.source]?.trial;
    if (pending && !((actors.get(low(pending))?.last ?? 0) >= Date.parse(previous!.weekly_at ?? previous!.at))) plan.trial = pending;
    if (portal.daily && state !== 'explorar' && !plan.trial) {
      const untried = portal.actors.find(a => !(actors.get(low(a))?.runs));
      if (untried && (s?.runs ?? 0) >= 3) trialPool.push({ source: portal.source, actor: untried, per: per ?? 0 });
    }
    portals[portal.source] = plan;
    if (!previous || !portal.daily || pin) continue;
    const before = previous.portals[portal.source];
    if (!before) continue;
    const from = { main: before.main, every_h: before.every_h }, to = { main: plan.main, every_h: every };
    const base = round(per ?? mean), at = new Date(now).toISOString();
    if (watching.some(w => w.source === portal.source)) { // un cambio cada vez: si no, no se sabe cuál empeoró
      if (before.main.length) { const keep = rotation(portal.terms, portal.extra ?? [], terms, mean, now, before.main); plan.terms = keep.terms; plan.main = keep.main; }
      plan.every_h = before.every_h; plan.state = before.state;
      continue;
    }
    if (from.every_h !== to.every_h) {
      const text = `${nameOf(portal.source)}: pasa a ${RHYTHM[state]} (${s?.core ?? 0} buenas por ${round(s?.usd ?? 0)} US$ en 30 días).`;
      watching.push({ source: portal.source, at, kind: 'ritmo', from, to, base, text }); log.push(text);
    } else if (from.main.length && to.main.length && !same(from.main, to.main)) {
      const text = `${nameOf(portal.source)}: ahora manda ${list(to.main)} en lugar de ${list(from.main)}.`;
      watching.push({ source: portal.source, at, kind: 'terminos', from, to, base, text }); log.push(text);
    }
  }
  // Semanal: UN buscador nuevo a prueba, en el portal que peor rinde de los que siguen activos. Si trae más por dólar, `actor` lo elige solo.
  if (weekly && !Object.values(portals).some(p => p.trial)) {
    const pick = trialPool.sort((a, b) => a.per - b.per)[0];
    if (pick) { portals[pick.source].trial = pick.actor; log.push(`${nameOf(pick.source)}: esta semana se prueba otro buscador (${pick.actor}).`); }
  }
  return { v: 1, at: new Date(now).toISOString(), weekly_at: weekly ? new Date(now).toISOString() : previous!.weekly_at, mean, portals, watching, pins, log };
}

/** Plan utilizable: de esta versión y reciente. Uno viejo (la automejora dejó de correr) no manda: se vuelve al reparto de siempre. */
export function usablePlan(plan: TunePlan | null, now = Date.now()): TunePlan | null {
  return plan && plan.v === 1 && plan.portals && now - Date.parse(plan.at) < PLAN_FRESH_DAYS * DAY ? plan : null;
}

/** Retirado por fallos que eran de la cuenta (sin saldo): quitándolos, no llega a tres fallos propios. */
export const wronglyRetired = (runs: TuneRun[]) => runs.some(r => isQuotaError(r.error)) && runs.filter(r => !r.sweep && r.status !== 'SUCCEEDED' && r.status !== 'RUNNING' && !isQuotaError(r.error)).length < 3;

/** Rendimiento de cada búsqueda del barrido (fuente + «término · país»). */
export function sweepStats(runs: TuneRun[], offers: TuneOffer[]): Map<string, Stat> {
  return statsBy(runs.filter(r => r.sweep), attribute(runs, offers), r => r.query ? `${r.source}|${low(r.query)}` : null);
}
