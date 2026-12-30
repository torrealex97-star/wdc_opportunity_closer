import { ORG } from './external';
import { marketOf } from './commandCenter';
import { listStudents } from './students';
import { pagedRest, serviceRest } from './supabaseAuth';
import { daysAgo, isSent, NONE, outcome, payOf, people, workOf, type Dims, type Insights, type SentApp } from './insights';

// Lectura única para Resumen y Resultados por fuente. SOLO LECTURA. No sale ningún dato personal: de cada candidatura
// se devuelve un número de orden en vez de la alumna, y de las alumnas solo recuentos. Cada bloque falla por separado.
type OfferRow = { id?: string; source: string; role: string | null; market: string | null; market_basis: string | null; pay_model: string | null; remote: boolean | null; first_seen_at: string | null; expires_at: string | null };
type AppRow = { user_id: string; offer_ref: string; status: string; applied_at: string | null; offer_source?: string | null };
const SOURCE = /^[a-z0-9-]{2,40}$/;
const FIELDS = 'source,role,market,market_basis,pay_model,remote,first_seen_at,expires_at';
const REF = /^ext-([0-9a-f-]{36})$/;
const DAYS = 61;

const dimsOf = (row: OfferRow): Dims => ({ m: marketOf(row), r: row.role ?? NONE, p: payOf(row.pay_model), w: workOf(row.remote) });

async function offersOf(refs: string[]): Promise<Map<string, OfferRow> | null> {
  const ids = [...new Set(refs)].map(ref => REF.exec(ref)?.[1]).filter((id): id is string => Boolean(id));
  const found = new Map<string, OfferRow>();
  for (let i = 0; i < ids.length; i += 80) {
    const response = await serviceRest(`external_offers?org_id=eq.${ORG}&id=in.(${ids.slice(i, i + 80).join(',')})&select=id,${FIELDS}`);
    const rows = response.ok ? await response.json().catch(() => null) as OfferRow[] | null : null;
    if (!Array.isArray(rows)) return null;
    for (const row of rows) found.set(`ext-${row.id}`, row);
  }
  return found;
}

async function firstSeen(): Promise<string | null> {
  const response = await serviceRest(`external_offers?org_id=eq.${ORG}&select=first_seen_at&order=first_seen_at.asc&limit=1`);
  const rows = response.ok ? await response.json().catch(() => null) as Array<{ first_seen_at?: string }> | null : null;
  return Array.isArray(rows) ? rows[0]?.first_seen_at ?? null : null;
}

export async function loadInsights(now = new Date()): Promise<Insights | null> {
  const since = encodeURIComponent(new Date(now.getTime() - DAYS * 864e5).toISOString());
  const [offers, apps, studentPage, oldest] = await Promise.all([
    pagedRest<OfferRow>(`external_offers?org_id=eq.${ORG}&editorial_status=in.(approved,published)&or=(first_seen_at.gte.${since},expires_at.gt.${encodeURIComponent(now.toISOString())})&select=${FIELDS}`, 'id.asc').catch(() => null),
    pagedRest<AppRow>(`student_applications?org_id=eq.${ORG}&select=user_id,offer_ref,status,applied_at,offer_source`, 'id.asc').catch(() => null),
    listStudents().catch(() => null),
    firstSeen().catch(() => null),
  ]);
  if (!offers && !apps && !studentPage) return null;

  // Enviada = tiene fecha de envío, o su estado ya lo dice aunque falte la fecha (entonces no entra en ningún periodo).
  const sentRows = apps?.rows.filter(row => row.applied_at || isSent(row.status)) ?? null;
  const refs = sentRows ? await offersOf(sentRows.map(row => row.offer_ref)).catch(() => null) : null;
  const order = new Map<string, number>();
  const number = (user: string) => { if (!order.has(user)) order.set(user, order.size); return order.get(user) as number; };
  const sent: SentApp[] | null = sentRows && refs ? sentRows.flatMap(row => {
    const offer = refs.get(row.offer_ref), a = daysAgo(row.applied_at, now);
    if (a === null) return [];
    const dims: Dims = offer ? dimsOf(offer) : { m: null, r: null, p: null, w: null };
    // La fuente guardada al marcar cubre las ofertas del motor, que no están en external_offers.
    const stored = row.offer_source && SOURCE.test(row.offer_source) ? row.offer_source : null;
    return [{ ...dims, s: stored ?? offer?.source ?? null, u: number(row.user_id), a, st: row.status }];
  }) : null;

  // Recorrido de las alumnas con acceso vigente (las pausadas no cuentan). Sin candidaturas legibles no se inventa.
  let students: Insights['students'] = null;
  if (studentPage && sentRows) {
    const current = studentPage.rows.filter(row => row.status !== 'paused');
    const entered = new Set(current.filter(row => row.status === 'active' && row.user_id).map(row => row.user_id));
    const mine = sentRows.filter(row => entered.has(row.user_id)).map(row => ({ u: number(row.user_id), st: row.status }));
    students = {
      total: current.length, entered: entered.size, applied: people(mine),
      interview: people(mine.filter(row => outcome([row]).interviews)), offer: people(mine.filter(row => row.st === 'offer')),
    };
  }
  return {
    generated_at: now.toISOString(), history_days: daysAgo(oldest, now),
    offers: offers?.rows.flatMap(row => {
      const a = daysAgo(row.first_seen_at, now);
      return a === null ? [] : [{ ...dimsOf(row), s: row.source, a, live: Boolean(row.expires_at) && Date.parse(row.expires_at as string) > now.getTime() }];
    }) ?? null,
    apps: sent, students, truncated: Boolean(offers?.truncated || apps?.truncated || studentPage?.truncated),
  };
}
