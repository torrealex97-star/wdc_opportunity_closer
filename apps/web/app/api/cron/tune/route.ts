import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'node:crypto';
import { publicBaseUrl } from '../../../../lib/adminAuth';
import { startBatch } from '../../../../lib/apify';
import { isRetired } from '../../../../lib/apifyAuto';
import { loadEvidence, loadPlan, sweepRows, tune } from '../../../../lib/autotuneStore';
import { pausedSourcesStrict } from '../../../../lib/external';
import { loadMeter } from '../../../../lib/providerCaps';
import { collectRapidApi, rapidApiQuota } from '../../../../lib/rapidapiCollect';
import { pickSweep, sweepItems, sweptToday, SWEEP_DAILY_USD, SWEEP_ROUTES } from '../../../../lib/sweep';

export const dynamic = 'force-dynamic';
export const runtime = 'nodejs';
export const maxDuration = 60;
const BUDGET_MS = 52_000, TUNE_EVERY_MS = 18 * 3_600_000;

// Automejora (workflow «Automejora», dos veces al día): 1) una vez al día repasa 30 días y decide; 2) barrido barato por países; 3) JSearch,
// la fuente más barata por oferta buena, con reloj propio (en la recogida general solo le quedaban 8 s y caducaba). Cada parte va
// por su cuenta: si una falla, las demás siguen. Ninguna sube un tope.
export async function GET(request: NextRequest) {
  const expected = process.env.CRON_SECRET ?? '', given = (request.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
  const a = Buffer.from(given), b = Buffer.from(expected);
  if (expected.length < 16 || a.length !== b.length || !timingSafeEqual(a, b)) return Response.json({ detail: 'No autorizado.' }, { status: 401 });
  const now = Date.now(), end = now + BUDGET_MS, failed = (error: unknown) => ({ ok: false as const, error: error instanceof Error ? error.message : String(error) });

  const evidence = await loadEvidence(now).catch(() => null);
  const automejora = await (async () => {
    if (!evidence) return { ok: false as const, error: 'No se pudo leer todo el historial: hoy no se cambia nada.' };
    const previous = await loadPlan();
    if (previous && now - Date.parse(previous.at) < TUNE_EVERY_MS) return { ok: true as const, hecho_hoy: true };
    const { plan, saved } = await tune(evidence, previous, now);
    return { ok: saved, cambios: plan.log, en_observacion: plan.watching.length, media_por_dolar: plan.mean, ...(saved ? {} : { error: 'No se pudo guardar el plan.' }) };
  })().catch(failed);

  const meter = await loadMeter().catch(() => null);
  const barrido = await (async () => {
    if (!evidence || !meter) return { ok: false as const, error: 'Sin historial o gasto legible no se lanza nada.' };
    const paused = await pausedSourcesStrict(); if (!paused) return { ok: false as const, error: 'No se pudo comprobar qué fuentes están pausadas.' };
    // Solo portales que el propietario tiene encendidos, sin pausar y con el buscador sin retirar.
    const sources = SWEEP_ROUTES.filter(r => { const rows = evidence.actors.filter(x => x.source === r.source); return !paused.has(r.source) && rows.some(x => x.schedule_daily) && !rows.some(x => x.actor.toLowerCase() === r.actor && isRetired(x)); }).map(r => r.source as string);
    const roomUsd = SWEEP_DAILY_USD - sweptToday(evidence.runs, now);
    const combos = pickSweep(evidence.runs, evidence.offers, { now, roomUsd, sources });
    if (!combos.length) return { ok: true as const, lanzadas: 0 };
    const global = meter.global.check(combos.reduce((t, c) => t + c.capUsd, 0));
    if (!global.ok) return { ok: false as const, error: global.reason };
    const out = await startBatch(sweepItems(combos, await sweepRows(sources)), publicBaseUrl(request), { roomUsd, deadline: end - 18_000 });
    return { ok: out.started > 0 || !out.failed.length, lanzadas: out.started, sin_hueco: out.skipped, fallidas: out.failed.slice(0, 5), reservado_usd: out.reserved_usd, ...(out.error ? { error: out.error } : {}) };
  })().catch(failed);

  const jsearch = await (async () => {
    if (!meter) return { ok: false as const, error: 'No se pudo leer el gasto del mes.' };
    const quota = rapidApiQuota(meter.spent.rapidapi, now);
    return quota.today > 0 ? collectRapidApi('cron', end, meter, { now, maxRequests: quota.today, start: quota.used, timeoutMs: 20_000 }) : { ok: true as const, requests: 0, why: 'Cupo del mes repartido: hoy no toca más.' };
  })().catch(failed);

  return Response.json({ automejora, barrido, jsearch }, { status: automejora.ok ? 200 : 500, headers: { 'Cache-Control': 'no-store' } });
}
