// Páginas de empleo que dependen de un ATS y no se leen con los enlaces genéricos de `jobPosting.ts`.
//
// **Factorial** (MIOTI, Insparya): el portal sirve la lista en el HTML, sin clave. Cada oferta es un
// `li.job-offer-item` con su URL en `data-job-postings-url`; la sede es el `h3` que agrupa esa lista. La ficha
// `/job_posting/<slug>` también llega servida: título en `h1`, contrato/jornada/modalidad (y el salario, si lo publica)
// en su bloque de metadatos, y la descripción en `.styledText`. Medido el 2026-12-04: `mioti.factorial.es` publica **2**
// ofertas (una de prácticas, con «700 € Mensual») e `insparya.factorial.com` **0**: el portal dice «¿No hay posiciones
// disponibles?» y su única tarjeta es una candidatura espontánea, sin URL de oferta. Esa tarjeta no es un puesto.
//
// **Airtable** (la vista compartida de HACK A BOSS): la página devuelve solo configuración (`window.initData` con
// baseUrl/browserId/csrfToken y **ni una fila**) y `readSharedViewData` responde **401 «No cookie presented»**, también
// con las cookies de la página y su `csrf-token`. Sin sesión ni clave no hay filas ni columnas que mapear, así que el
// cron detecta el enlace y declara la causa sin pedir la vista: una petición que no podría devolver nada.
//
// Lo que no se inventa: sin fecha en la lista ni en la ficha, `posted_at` queda `null`; sin salario impreso, `salary`
// queda `null`; la empresa la pone el llamador (la de la lista verificada), nunca el ATS.

import { decodeEntities, stripHtml, type DetectedJob } from './jobPosting';

/** Portal Factorial por su host (`mioti.factorial.es`, `insparya.factorial.com`…). */
export const isFactorialHost = (url: string): boolean => {
  try { return /(^|\.)factorial\.(es|com)$/i.test(new URL(url).hostname); } catch { return false; }
};

const attr = (tag: string, name: string): string | null => {
  const match = new RegExp(`\\b${name}\\s*=\\s*(?:"([^"]*)"|'([^']*)')`, 'i').exec(tag);
  return match ? decodeEntities((match[1] ?? match[2] ?? '').trim()) : null;
};

/** Sede de la oferta: el `h3` que agrupa su lista. Si no hay, `null` (la ciudad no se adivina por la URL). */
function officeOf(html: string, at: number): string | null {
  const matches = [...html.slice(0, at).matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/gi)];
  const last = matches[matches.length - 1];
  if (!last) return null;
  const text = stripHtml(last[1]).trim().replace(/\s+/g, ' ');
  return text && text.length <= 80 && /\p{L}{3}/u.test(text) ? text : null;
}

/**
 * Ofertas de un portal Factorial. Solo cuentan los `li.job-offer-item` que declaran `data-job-postings-url`: la tarjeta
 * de «Candidatura espontánea» no la declara y se queda fuera. El título es el texto de la tarjeta; la descripción y la
 * jornada se leen de la ficha (`factorialJobDetails`).
 */
export function extractFactorialJobs(html: string, baseUrl: string): DetectedJob[] {
  const jobs: DetectedJob[] = [];
  const seen = new Set<string>();
  const re = /<li\b[^>]*class\s*=\s*["'][^"']*\bjob-offer-item\b[^"']*["'][^>]*>/gi;
  for (let match = re.exec(html); match; match = re.exec(html)) {
    const tag = match[0];
    const href = attr(tag, 'data-job-postings-url');
    if (!href) continue;
    let url: URL;
    try { url = new URL(href, baseUrl); } catch { continue; }
    if (url.protocol !== 'https:') continue;
    const end = html.indexOf('</li>', match.index);
    const block = html.slice(match.index, end > 0 ? end : html.length);
    const title = stripHtml(/font-bold[^>]*>([\s\S]*?)<\/div>/i.exec(block)?.[1] ?? '').replace(/\s+/g, ' ').trim();
    if (title.length < 3 || title.length > 200) continue;
    const link = url.toString();
    if (seen.has(link)) continue;
    seen.add(link);
    const slug = (url.pathname.replace(/\/+$/, '').split('/').pop() ?? link).slice(0, 200);
    // El id del ATS va al final del slug (`…-specialist-333359`) y no cambia si retocan el título; si no hay número,
    // se usa el slug entero, que sigue siendo la ruta publicada.
    const posted = /(\d+)$/.exec(slug)?.[1];
    jobs.push({
      external_id: `factorial-${posted ?? slug}`,
      title,
      company: null,
      location: officeOf(html, match.index),
      url: link,
      salary: null,
      description: null,
      posted_at: null,
      raw: {
        provider: 'ats', ats: 'factorial', site: url.hostname.replace(/^www\./, ''), via: 'factorial',
        contract_type: attr(tag, 'data-contract-type'), is_remote: attr(tag, 'data-is-remote') === 'true',
        note: 'Oferta del portal Factorial: URL y sede, de la lista; descripción y jornada, de su ficha.',
      },
      apply_url: link,
      via: 'factorial',
    });
  }
  return jobs;
}

/**
 * Ficha de una oferta Factorial servida en HTML: `h1` (título), los «términos» del bloque de metadatos (contrato,
 * jornada, salario publicado, modalidad con el lugar entre paréntesis) y la descripción en `.styledText`.
 *
 * El bloque de metadatos usa `inline-block align-middle mr-2 ml-2`; el menú del portal usa `mr-0 sm:mr-16`, así que
 * exigir ese par de clases deja fuera «Valores», «Equipo» y compañía. La ficha repite el bloque (cabecera y cuerpo):
 * los términos se deduplican. Un campo que no esté queda `null`; no se rellena con lo que diga la URL.
 */
export function factorialJobDetails(html: string): { title: string | null; location: string | null; salary: string | null; description: string | null; terms: string[] } {
  const title = stripHtml(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i.exec(html)?.[1] ?? '').replace(/\s+/g, ' ').trim();
  const terms = [...new Set([...html.matchAll(/<span\b[^>]*class\s*=\s*["'][^"']*\binline-block\b[^"']*\bmr-2\s+ml-2\b[^"']*["'][^>]*>([\s\S]*?)<\/span>/gi)]
    .map(m => stripHtml(m[1]).replace(/\s+/g, ' ').trim())
    .filter(Boolean))];
  // El lugar va entre paréntesis en el término de modalidad («Híbrido (Madrid, Madrid, España)») o suelto cuando el
  // portal no imprime modalidad («Madrid, Madrid, España», medido en las prácticas de MIOTI).
  const place = terms.map(term => /\(([^)]+)\)/.exec(term)?.[1]).find(Boolean)
    ?? terms.find(term => (term.match(/,/g) ?? []).length >= 2 && !/[€$\d]/.test(term))
    ?? null;
  // Solo el importe que el portal imprime; si no lo imprime, `null` (no se estima).
  const salary = terms.find(term => /[€$]|\b(?:EUR|USD)\b/i.test(term) && /\d/.test(term)) ?? null;
  const description = /<div\b[^>]*class\s*=\s*["'][^"']*\bstyledText\b[^"']*["'][^>]*>([\s\S]*?)<\/div>/i.exec(html)?.[1];
  const text = description ? stripHtml(description).trim() : '';
  return {
    title: title ? title.slice(0, 200) : null,
    location: place ? place.slice(0, 120) : null,
    salary: salary ? salary.slice(0, 80) : null,
    description: text ? text.slice(0, 6_000) : null,
    terms,
  };
}

/** Enlace a una vista compartida de Airtable (`airtable.com/app…/shr…`) dentro de una página de empresa. */
export function airtableShareUrl(html: string): string | null {
  const match = /https:\/\/airtable\.com\/app[A-Za-z0-9]{10,}\/shr[A-Za-z0-9]{10,}(?:\/[A-Za-z0-9]{3,})?/i.exec(html);
  return match ? match[0] : null;
}

/**
 * Causa que se declara cuando la página de empresa enlaza una vista compartida de Airtable. Medida el 2026-12-04:
 * `window.initData` solo trae configuración y `readSharedViewData` responde 401 «No cookie presented». Con una clave de
 * API o una exportación del propietario habría filas que mapear; sin ellas, un 0 sería una mentira.
 */
export const AIRTABLE_UNREADABLE = 'La vista compartida de Airtable no entrega sus filas sin sesión ni clave de API (medido el 2026-12-04: la página solo trae configuración y «readSharedViewData» responde 401 «No cookie presented»). Se declara sin ofertas; no se inventan filas.';
