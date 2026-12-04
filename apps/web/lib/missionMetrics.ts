// Métricas de la MISIÓN del panel de administración (2026-11-29): «la academia que más y mejores ofertas de closer de ventas
// —remoto, en español, de cualquier país, de menos de 10 días— da a sus alumnas, con el menor coste de extracción».
// Módulo puro: sin red ni base. Calcula, a partir de lo ya guardado, los KPIs del día, la tendencia, el rendimiento por fuente
// y por término, las ANOMALÍAS y los PRÓXIMOS AJUSTES. Reglas de `dashboard-design`: un hueco no es un cero (`null` + causa),
// nada inventado (cada anomalía y cada ajuste cita la cifra que lo dispara) y lo estimado se dice estimado.
//
// «Oferta válida» (los 5 criterios de la misión, medidos con lo que la oferta dice):
//   1. Rol: closer o comercial (`account_executive`); el comercial se cuenta aparte para ver su peso.
//   2. Modalidad: señal de remoto/teletrabajo/online en título, ubicación o inicio de la descripción.
//   3. Idioma: español (≥ 3 palabras de español en título + descripción).
//   4. Frescura: publicada hace menos de 10 días. Sin fecha de publicación NO se da por válida: se cuenta como «sin fecha».
//   5. Cualificación: aprobada o publicada (ya pasó reglas, riesgo y revisión).
import { languageOf, remoteOf } from './derivedFields';
import { asksForSpanish, marketFor } from './market';
import { parseSerpapiCost } from './sourceCost';
import { summarizeIncidents, type Incident, type IncidentSummary } from './sourceIncidents';
import { isApprovedStatus } from './offerStates';
import { usd } from './fmt';

export const FRESH_DAYS = 10;
export const MISSION_ROLES = ['closer', 'account_executive'] as const;
const DAY = 86_400_000;

export type MOffer = { source: string; role: string | null; editorial_status: string; first_seen_at: string; posted_at: string | null; title: string | null; location: string | null; description: string | null;
  /** Columnas guardadas al entrar (derivedFields); null/ausente = se deduce del texto, que sigue siendo el respaldo. */ remote?: boolean | null; language?: string | null;
  /** Remuneración publicada (texto literal); vacío o ausente = no publicada. */ salary?: string | null };
export type MNew = { source: string; first_seen_at: string };
export type MRun = { actor_id: string; cost_usd: number | string | null; started_at: string; status?: string | null; query?: string | null; window_hours?: number | null; items_new?: number | null; harvested?: number | null };
export type MActor = { id: string; source: string };
export type MIngest = { source: string; received: number | null; created_at: string; note?: string | null };
export type MissionInput = {
  now: Date;
  /** Aprobadas/publicadas de closer y comercial de los últimos 14 días; null = no se pudo leer. */
  offers: MOffer[] | null;
  /** TODAS las ofertas nuevas (cualquier rol/estado) de los últimos 14 días, solo fuente y fecha; null = no se pudo leer. */
  news: MNew[] | null;
  runs: MRun[] | null; actors: MActor[] | null; ingests: MIngest[] | null;
  /** Registro de incidencias (`source_incidents`); null = no se pudo leer o la tabla aún no existe. */
  incidents?: Incident[] | null;
};

// El campo guardado manda; si no está (filas anteriores a 2026-11-29), se deduce del texto con la MISMA función que lo guarda.
export const isRemoteText = (o: Pick<MOffer, 'title' | 'location' | 'description'> & { remote?: boolean | null }): boolean =>
  o.remote !== undefined && o.remote !== null ? o.remote : remoteOf(o) === true;
export const isSpanishText = (o: Pick<MOffer, 'title' | 'description'> & { language?: string | null }): boolean =>
  o.language ? o.language === 'es' : languageOf(`${o.title ?? ''} ${o.description ?? ''}`) === 'es';

// Inglés que vale (orden del propietario, 2026-11-29; misma regla que la puerta `ingles_sin_espanol` de `judgeOffer`): pide español, es
// bilingüe o va a público hispano, o su UBICACIÓN es de España o LatAm. Cobrar en euros o en dólares no basta.
export const englishAllowed = (o: Pick<MOffer, 'title' | 'location' | 'description'>): boolean => {
  if (asksForSpanish(`${o.title ?? ''} ${o.description ?? ''} ${o.location ?? ''}`)) return true;
  const basis = marketFor({ title: o.title, location: o.location }).basis;
  return basis === 'ubicacion_espana' || basis === 'ubicacion_latam';
};

// Clasificación A/B/C de SOFIA (§13), sobre la MISMA definición de válida (`validity`): A = válida con remuneración publicada;
// B = válida sin remuneración publicada (condiciones menos claras); C = cumple todo salvo la fecha, que no se puede verificar (pendiente;
// no entra en el listado verificado). Cualquier otro fallo = sin nota (no es una oferta válida ni pendiente).
export type Grade = 'A' | 'B' | 'C';
export function gradeOffer(o: MOffer, now: Date): Grade | null {
  const v = validity(o, now);
  if (v.valid) return (o.salary ?? '').trim() ? 'A' : 'B';
  return v.fails.length === 1 && v.fails[0] === 'sin_fecha' ? 'C' : null;
}

export type Verdict = { valid: boolean; fails: Array<'rol' | 'remoto' | 'espanol' | 'fecha' | 'sin_fecha' | 'estado'> };
export function validity(o: MOffer, now: Date): Verdict {
  const fails: Verdict['fails'] = [];
  if (!MISSION_ROLES.includes(o.role as typeof MISSION_ROLES[number])) fails.push('rol');
  if (!isApprovedStatus(o.editorial_status)) fails.push('estado');
  if (!isRemoteText(o)) fails.push('remoto');
  if (!isSpanishText(o) && !englishAllowed(o)) fails.push('espanol');
  if (!o.posted_at) fails.push('sin_fecha');
  else if (now.getTime() - Date.parse(o.posted_at) >= FRESH_DAYS * DAY) fails.push('fecha');
  return { valid: fails.length === 0, fails };
}

const dayKey = (iso: string) => iso.slice(0, 10);
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;
const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);
const amount = (v: number | string | null | undefined): number | null => { if (v === null || v === undefined || v === '') return null; const n = Number(v); return Number.isFinite(n) ? n : null; };

export type Series = { days: string[]; valid: number[]; closer: number[]; comercial: number[]; cost: Array<number | null>; dupPct: Array<number | null> };
export type Kpi = { valid: number | null; cost: number | null; cpov: number | null; dupPct: number | null };
export type SourceRow = { source: string; valid7: number | null; valid7prev: number | null; cost7: number | null; cpov7: number | null; new7: number | null; runs7: number; costPartial: boolean };
export type TermRow = { query: string; runs: number; items_new: number | null; cost: number | null; costPerNew: number | null; windows: number[]; stale: boolean };
export type Tab = 'external' | 'apify' | 'sources' | 'apis' | 'engine';
/** `fix` = qué hacer; `tab` = a qué sección del panel lleva el botón «Abrir». */
export type Anomaly = { id: string; severity: 'alta' | 'media' | 'info'; title: string; evidence: string; fix: string; tab: Tab };
export type Status = 'sin_datos' | 'atencion' | 'vigilar' | 'en_marcha';
export type Adjustment = { id: string; action: string; why: string };
export type Mission = {
  generated_at: string;
  /** Veredicto de una línea para el titular del panel. */
  status: Status; headline: string;
  today: Kpi; yesterday: Kpi; last7: Kpi; prev7: Kpi;
  series: Series;
  /** Por qué las ofertas aprobadas de los últimos 7 días NO cuentan como válidas (una oferta puede fallar en varios criterios). */
  funnel7: { approved: number; valid: number; fails: Record<string, number>; closer: number; comercial: number } | null;
  sources: SourceRow[];
  terms: TermRow[];
  anomalies: Anomaly[];
  adjustments: Adjustment[];
  /** Ofertas A/B/C (SOFIA §13) vistas en los últimos 7 días; null = no se pudieron leer. */
  grades7: Record<Grade, number> | null;
  /** Incidencias de fuentes ordenadas por urgencia; null = no se pudo leer el registro. */
  incidents: IncidentSummary | null;
  /** Lecturas que fallaron o datos que faltan: cada cifra «—» apunta aquí. */
  gaps: string[];
};

export function computeMission(input: MissionInput): Mission {
  const { now, offers, news, runs, actors, ingests } = input;
  const incidentRows = input.incidents === undefined ? null : input.incidents;
  const gaps: string[] = [];
  if (offers === null) gaps.push('No se pudieron leer las ofertas aprobadas: no se cuentan válidas.');
  if (news === null) gaps.push('No se pudieron leer las ofertas nuevas: no se calcula el % de duplicados.');
  if (runs === null || actors === null) gaps.push('No se pudo leer el historial de ejecuciones de Apify: el coste sale «—».');
  if (incidentRows === null) gaps.push('No se pudo leer el registro de incidencias de fuentes (o aún no existe la tabla): la sección sale vacía con su causa.');
  if (ingests === null) gaps.push('No se pudo leer el historial de ingestas: no se calcula el % de duplicados ni el coste de SerpApi.');

  const days = Array.from({ length: 14 }, (_, i) => dayKey(new Date(now.getTime() - (13 - i) * DAY).toISOString()));
  const idx = new Map(days.map((d, i) => [d, i]));
  const sourceOf = new Map((actors ?? []).map(a => [a.id, a.source]));

  // ── válidas por día y por fuente
  const valid = Array(14).fill(0), closer = Array(14).fill(0), comercial = Array(14).fill(0);
  const validBySource = new Map<string, { cur: number; prev: number }>();
  let approved7 = 0, valid7 = 0, closer7 = 0, comercial7 = 0; const fails7: Record<string, number> = {};
  let noDate = 0, approvedAll = 0;
  const since7 = now.getTime() - 7 * DAY;
  for (const o of offers ?? []) {
    const i = idx.get(dayKey(o.first_seen_at)); if (i === undefined) continue;
    approvedAll++; if (!o.posted_at) noDate++;
    const v = validity(o, now);
    const t = Date.parse(o.first_seen_at), isCur = t >= since7;
    if (isCur) { approved7++; for (const f of v.fails) fails7[f] = (fails7[f] ?? 0) + 1; }
    if (!v.valid) continue;
    valid[i]++; (o.role === 'closer' ? closer : comercial)[i]++;
    const s = validBySource.get(o.source) ?? { cur: 0, prev: 0 }; if (isCur) s.cur++; else s.prev++; validBySource.set(o.source, s);
    if (isCur) { valid7++; if (o.role === 'closer') closer7++; else comercial7++; }
  }

  // ── coste por día y por fuente (Apify real + SerpApi anotado; sin importe = parcial, nunca 0)
  const cost: Array<number | null> = runs === null || actors === null ? Array(14).fill(null) : Array(14).fill(0);
  const costBySource = new Map<string, { cur: number; prev: number; partial: boolean }>();
  const runs7 = new Map<string, number>();
  const bump = (source: string, i: number, usd: number | null) => {
    const c = costBySource.get(source) ?? { cur: 0, prev: 0, partial: false };
    if (usd === null) c.partial = true; else (i >= 7 ? c.cur += usd : c.prev += usd);
    costBySource.set(source, c);
  };
  if (runs !== null && actors !== null) for (const r of runs) {
    const i = idx.get(dayKey(r.started_at)); if (i === undefined) continue;
    const src = sourceOf.get(r.actor_id) ?? 'desconocida'; const usd = amount(r.cost_usd);
    const running = /RUNNING/i.test(r.status ?? '');
    if (usd !== null) { if (cost[i] !== null) cost[i] = (cost[i] ?? 0) + usd; }
    else if (!running) cost[i] = null; // ejecución terminada sin importe: el coste de ese día es desconocido, no 0
    bump(src, i, usd === null && !running ? null : usd ?? 0);
    if (i >= 7) runs7.set(src, (runs7.get(src) ?? 0) + 1);
  }
  if (ingests !== null) for (const g of ingests) {
    const usd = parseSerpapiCost(g.note); if (usd === null) continue;
    const i = idx.get(dayKey(g.created_at)); if (i === undefined) continue;
    if (cost[i] !== null) cost[i] = (cost[i] ?? 0) + usd;
    bump(g.source, i, usd);
  }

  // ── duplicados evitados (estimado): 1 − nuevas / recibidas
  const received = Array(14).fill(0), newPerDay = Array(14).fill(0); const hasReceived = Array(14).fill(false);
  if (ingests !== null) for (const g of ingests) { const i = idx.get(dayKey(g.created_at)); if (i === undefined || g.received === null) continue; received[i] += g.received; hasReceived[i] = true; }
  if (news !== null) for (const n of news) { const i = idx.get(dayKey(n.first_seen_at)); if (i !== undefined) newPerDay[i]++; }
  const dupPct: Array<number | null> = days.map((_, i) => ingests === null || news === null || !hasReceived[i] || received[i] === 0 ? null : round(Math.max(0, 1 - newPerDay[i] / received[i]) * 100, 0));

  const kpi = (from: number, to: number): Kpi => {
    const ok = offers !== null;
    const v = ok ? sum(valid.slice(from, to)) : null;
    const costs = cost.slice(from, to); const c = costs.some(x => x === null) ? null : round(sum(costs as number[]), 3);
    const rec = sum(received.slice(from, to)), nw = sum(newPerDay.slice(from, to)); const anyRec = hasReceived.slice(from, to).some(Boolean);
    return { valid: v, cost: c, cpov: v && c !== null ? round(c / v, 3) : null, dupPct: ingests === null || news === null || !anyRec || rec === 0 ? null : round(Math.max(0, 1 - nw / rec) * 100, 0) };
  };
  const today = kpi(13, 14), yesterday = kpi(12, 13), last7 = kpi(7, 14), prev7 = kpi(0, 7);

  // ── por fuente
  const sourceNames = new Set<string>([...validBySource.keys(), ...costBySource.keys(), ...runs7.keys()]);
  const new7By = new Map<string, number>();
  if (news !== null) for (const n of news) if (Date.parse(n.first_seen_at) >= since7) new7By.set(n.source, (new7By.get(n.source) ?? 0) + 1);
  const sources: SourceRow[] = [...sourceNames].map(source => {
    const v = validBySource.get(source) ?? { cur: 0, prev: 0 }, c = costBySource.get(source);
    const costKnown = runs !== null && actors !== null && !(c?.partial);
    const cost7 = c === undefined ? (runs === null || actors === null ? null : 0) : costKnown ? round(c.cur, 3) : null;
    return { source, valid7: offers === null ? null : v.cur, valid7prev: offers === null ? null : v.prev, cost7, cpov7: cost7 !== null && v.cur > 0 ? round(cost7 / v.cur, 3) : null, new7: news === null ? null : new7By.get(source) ?? 0, runs7: runs7.get(source) ?? 0, costPartial: Boolean(c?.partial) };
  }).sort((a, b) => (b.valid7 ?? -1) - (a.valid7 ?? -1) || a.source.localeCompare(b.source));

  // ── por término (solo ejecuciones con `query`, migración 20261129)
  const byTerm = new Map<string, MRun[]>();
  if (runs !== null) for (const r of runs) { if (!r.query || Date.parse(r.started_at) < since7) continue; byTerm.set(r.query, [...(byTerm.get(r.query) ?? []), r]); }
  const terms: TermRow[] = [...byTerm.entries()].map(([query, rs]) => {
    const known = rs.filter(r => r.items_new !== null && r.items_new !== undefined);
    const itemsNew = known.length === rs.length ? sum(known.map(r => r.items_new as number)) : null;
    const costs = rs.map(r => amount(r.cost_usd)); const c = costs.some(x => x === null) ? null : round(sum(costs as number[]), 3);
    return { query, runs: rs.length, items_new: itemsNew, cost: c, costPerNew: c !== null && itemsNew ? round(c / itemsNew, 3) : null,
      windows: [...new Set(rs.map(r => r.window_hours).filter((w): w is number => typeof w === 'number'))].sort((a, b) => b - a),
      stale: rs.length >= 3 && known.length === rs.length && itemsNew === 0 };
  }).sort((a, b) => (b.items_new ?? -1) - (a.items_new ?? -1) || a.query.localeCompare(b.query));

  // ── anomalías (cada una cita su cifra)
  const anomalies: Anomaly[] = [];
  const avg7 = last7.valid !== null ? last7.valid / 7 : null;
  if (avg7 !== null && avg7 >= 2 && today.valid !== null && today.valid < avg7 * 0.5)
    anomalies.push({ id: 'valid_caen', severity: 'alta', title: 'Hoy entran menos ofertas válidas de lo normal', evidence: `Hoy ${today.valid} frente a una media de ${round(avg7, 1)} al día en los últimos 7 días.`, fix: 'Mirar qué fuentes dejaron de traer (tabla «Por fuente») y lanzar una recogida si hace falta.', tab: 'external' });
  for (const s of sources) {
    if ((s.cost7 ?? 0) > 0 && s.valid7 === 0 && s.valid7prev === 0)
      anomalies.push({ id: `gasta_${s.source}`, severity: 'alta', title: `${s.source} gasta sin dar ofertas válidas`, evidence: `${usd(s.cost7)} en 7 días y 0 válidas (también 0 en los 7 anteriores).`, fix: `Pausar ${s.source} o cambiar sus términos y su ventana de fechas.`, tab: 'apify' });
    else if (s.valid7 !== null && s.valid7prev !== null && s.valid7prev >= 5 && s.valid7 <= s.valid7prev * 0.4)
      anomalies.push({ id: `cae_${s.source}`, severity: 'media', title: `${s.source} ha caído`, evidence: `${s.valid7} válidas en 7 días frente a ${s.valid7prev} en los 7 anteriores.`, fix: `Probar la ruta de ${s.source} y revisar sus términos.`, tab: 'apify' });
  }
  if (last7.cpov !== null && prev7.cpov !== null && prev7.cpov > 0 && last7.cpov > prev7.cpov * 2)
    anomalies.push({ id: 'cpov_sube', severity: 'alta', title: 'El coste por oferta válida se ha más que duplicado', evidence: `${usd(last7.cpov)} frente a ${usd(prev7.cpov)} en los 7 días anteriores.`, fix: 'Mover gasto a las fuentes con menor coste por válida (ver «Próximos ajustes»).', tab: 'apis' });
  const dup3 = dupPct.slice(11).filter((x): x is number => x !== null);
  if (dup3.length >= 2 && dup3.every(x => x >= 80))
    anomalies.push({ id: 'duplicados', severity: 'media', title: 'Casi todo lo que se recoge ya estaba', evidence: `Duplicados estimados ≥ 80 % los últimos ${dup3.length} días con datos (${dup3.join(' %, ')} %).`, fix: 'Cambiar términos o ventana de fechas: se está volviendo a traer lo ya recogido.', tab: 'apify' });
  for (const t of terms.filter(t => t.stale)) anomalies.push({ id: `termino_${t.query}`, severity: 'info', title: `«${t.query}» no trae ofertas nuevas`, evidence: `${t.runs} ejecuciones en 7 días y 0 ofertas nuevas; la regla lo prueba en otra fecha y lo aparta 3 días.`, fix: 'Nada que hacer: la regla ya lo prueba en otra fecha y vuelve a él pasados 3 días.', tab: 'apify' });
  if (approvedAll >= 20 && noDate / approvedAll > 0.25)
    anomalies.push({ id: 'sin_fecha', severity: 'media', title: 'La frescura no se puede verificar en muchas ofertas', evidence: `${noDate} de ${approvedAll} aprobadas (${Math.round(noDate / approvedAll * 100)} %) no traen fecha de publicación: no cuentan como válidas.`, fix: 'Priorizar fuentes que publican la fecha o leer la ficha de detalle de cada oferta.', tab: 'sources' });

  const incidents = incidentRows === null ? null : summarizeIncidents(incidentRows, now);
  if (incidents && incidents.overdue.length)
    anomalies.push({ id: 'incidencias_vencidas', severity: 'media', title: `${incidents.overdue.length} incidencia${incidents.overdue.length === 1 ? '' : 's'} de fuentes con la revisión vencida`, evidence: incidents.overdue.map(i => `${i.source} (revisión ${i.review_on})`).join(', ') + '.', fix: 'Hacer el siguiente paso anotado en cada incidencia y actualizar su estado (tabla «Incidencias de fuentes»).', tab: 'sources' });
  const since7g = now.getTime() - 7 * DAY;
  const grades7: Record<Grade, number> | null = offers === null ? null : { A: 0, B: 0, C: 0 };
  if (grades7) for (const o of offers ?? []) { if (Date.parse(o.first_seen_at) < since7g) continue; const g = gradeOffer(o, now); if (g) grades7[g]++; }

  // ── próximos ajustes (derivados, no inventados)
  const adjustments: Adjustment[] = [];
  const withCpov = sources.filter(s => s.cpov7 !== null && (s.valid7 ?? 0) >= 3).sort((a, b) => (a.cpov7 as number) - (b.cpov7 as number));
  if (withCpov.length >= 2) { const best = withCpov[0], worst = withCpov[withCpov.length - 1];
    if ((worst.cpov7 as number) > (best.cpov7 as number) * 1.5) adjustments.push({ id: 'reasignar', action: `Mover gasto de ${worst.source} a ${best.source}`, why: `Coste por oferta válida de ${usd(worst.cpov7)} frente a ${usd(best.cpov7)} (7 días, con ≥ 3 válidas cada una).` }); }
  for (const s of sources.filter(s => (s.cost7 ?? 0) > 0 && s.valid7 === 0)) adjustments.push({ id: `pausar_${s.source}`, action: `Pausar o revisar los términos de ${s.source}`, why: `${usd(s.cost7)} en 7 días sin ninguna válida.` });
  for (const t of terms.filter(t => t.stale)) adjustments.push({ id: `fecha_${t.query}`, action: `Probar «${t.query}» con otra ventana de fechas o dejarlo en espera 3 días`, why: `${t.runs} ejecuciones sin ofertas nuevas.` });
  const idle = (actors ?? []).map(a => a.source).filter((s, i, all) => all.indexOf(s) === i && !runs7.has(s) && !(validBySource.get(s)?.cur));
  if (actors !== null && runs !== null && idle.length) adjustments.push({ id: 'explorar', action: `Explorar fuentes sin ejecuciones en 7 días: ${idle.slice(0, 4).join(', ')}${idle.length > 4 ? ` y ${idle.length - 4} más` : ''}`, why: 'Tienen buscador configurado y no se han lanzado: es presupuesto sin explorar.' });
  if (offers !== null && approved7 >= 10 && valid7 / approved7 < 0.4) {
    const top = Object.entries(fails7).sort((a, b) => b[1] - a[1])[0];
    if (top) adjustments.push({ id: 'criterio', action: `Ajustar búsqueda para cumplir el criterio «${FAIL_LABEL[top[0]] ?? top[0]}»`, why: `Solo ${valid7} de ${approved7} aprobadas de los últimos 7 días cumplen los 5 criterios; el que más falla es ese (${top[1]}).` });
  }

  const RANK = { alta: 0, media: 1, info: 2 } as const;
  anomalies.sort((a, b) => RANK[a.severity] - RANK[b.severity]);
  const high = anomalies.filter(a => a.severity === 'alta').length, mid = anomalies.filter(a => a.severity === 'media').length;
  const status: Status = today.valid === null && last7.valid === null ? 'sin_datos' : high ? 'atencion' : mid ? 'vigilar' : 'en_marcha';
  const headline = status === 'sin_datos' ? 'Sin datos: no se pudieron leer las ofertas.'
    : status === 'atencion' ? `${high} cosa${high === 1 ? '' : 's'} urgente${high === 1 ? '' : 's'} que atender${mid ? ` y ${mid} por vigilar` : ''}.`
    : status === 'vigilar' ? `Marcha normal, con ${mid} cosa${mid === 1 ? '' : 's'} por vigilar.`
    : 'En marcha: sin anomalías con las reglas actuales.';
  return {
    generated_at: now.toISOString(), status, headline, today, yesterday, last7, prev7,
    series: { days, valid, closer, comercial, cost, dupPct },
    funnel7: offers === null ? null : { approved: approved7, valid: valid7, fails: fails7, closer: closer7, comercial: comercial7 },
    sources, terms, anomalies, adjustments, grades7, incidents, gaps,
  };
}

export const FAIL_LABEL: Record<string, string> = { rol: 'rol', estado: 'aprobada', remoto: 'remoto', espanol: 'español', fecha: 'menos de 10 días', sin_fecha: 'fecha de publicación conocida' };
