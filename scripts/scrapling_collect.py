"""Recolector genérico con Scrapling -> /api/ingest del panel (borradores).

Para webs de empleo SIN API ni actor de Apify (o con Cloudflare) que la nube del panel no puede leer. Se ejecuta en GitHub Actions
(.github/workflows/scrapling-collect.yml), donde los portales sí responden. Scrapling (BSD-3, `scrapling[fetchers]==0.5.3`) aporta el
cliente HTTP con huella TLS de navegador (`Fetcher`) y, solo si se pide (`--stealth`), el navegador sigiloso (`StealthyFetcher`) para
Cloudflare.

Método (no depende de selectores CSS de cada web, que cambian): 1) se descarga la página de listado de cada sitio de `SITES`;
2) se siguen los enlaces que casan con `detail` (regex); 3) cada ficha se lee por su JSON-LD `JobPosting` (schema.org: título, empresa,
descripción, lugar, fecha, caducidad) que Google Empleos exige a las webs de empleo. Sin JSON-LD la ficha se descarta con su motivo.
Se conserva solo el rol closer/setter/cold caller (vocabulario canónico), remoto o de mercado ES/LatAm, publicado hace ≤ 10 días y no
caducado. No guarda correos ni teléfonos. Cada sitio informa su estado (listado leído, enlaces, fichas, conservadas, motivo): nada se oculta.

`SITES` NO está verificado contra las webs reales (estas están bloqueadas desde el entorno de desarrollo): la primera ejecución manual
con `dry_run=1` dice qué sitios dan ofertas y cuáles hay que ajustar. Uso:
  INGEST_URL=... INGEST_TOKEN=... python scripts/scrapling_collect.py [--dry-run] [--stealth] [--only nombre]
"""
import argparse
import html
import json
import os
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import datetime, timedelta, timezone
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'apps' / 'api'))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from career.vocabulary import fold  # noqa: E402
from workable_collect import ROLE, SPANISH_HINT, scrub  # noqa: E402  (mismo vocabulario y mismo saneado de contacto)

SOURCE = 'scrapling-web'
FRESH_DAYS = 10
MAX_DETAILS = 25
BATCH = 100
PAUSE_SECONDS = 1.5
# nombre -> listado y patrón del enlace de ficha. SIN VERIFICAR (ver docstring). `host` es el único dominio que se sigue.
SITES = {
    'workremoto': {'list': 'https://workremoto.com/', 'host': 'workremoto.com', 'detail': r'/(?:empleo|empleos|trabajo|trabajos|job|jobs)/[^/?#]+'},
    'remoterocketship': {'list': 'https://www.remoterocketship.com/jobs/sales', 'host': 'remoterocketship.com', 'detail': r'/company/[^/]+/jobs/[^/?#]+'},
    'tienequehaberalgomas': {'list': 'https://tienequehaberalgomas.com/', 'host': 'tienequehaberalgomas.com', 'detail': r'/(?:empleo|oferta|trabajo)s?/[^/?#]+'},
    'estrabajo': {'list': 'https://es.trabajo.org/oferta-empleo/closer', 'host': 'es.trabajo.org', 'detail': r'/oferta[^?#]*'},
}
EMAIL_HOST = re.compile(r'^https://')


def scrapling_fetch(url, stealth=False):
    """Texto HTML de la URL con Scrapling. Import tardío: las pruebas no necesitan la librería."""
    if stealth:
        from scrapling.fetchers import StealthyFetcher
        page = StealthyFetcher.fetch(url, headless=True, network_idle=True, timeout=45000)
    else:
        from scrapling.fetchers import Fetcher
        page = Fetcher.get(url, impersonate='chrome', timeout=25, stealthy_headers=True)
    if getattr(page, 'status', 200) >= 400:
        raise RuntimeError(f'HTTP {page.status}')
    return str(page.html_content)


def detail_links(page_html, base_url, site):
    """Enlaces de ficha del listado: https, del mismo dominio, que casan con el patrón; sin repetir y en orden."""
    from scrapling.parser import Selector
    pattern, seen, out = re.compile(site['detail']), set(), []
    for a in Selector(page_html).css('a'):
        href = urllib.parse.urljoin(base_url, (a.attrib.get('href') or '').strip())
        parts = urllib.parse.urlparse(href)
        host = parts.netloc.lower().removeprefix('www.')
        if parts.scheme != 'https' or not (host == site['host'] or host.endswith('.' + site['host'])) or not pattern.search(parts.path):
            continue
        clean = urllib.parse.urlunparse((parts.scheme, parts.netloc, parts.path, '', '', ''))
        if clean not in seen:
            seen.add(clean)
            out.append(clean)
    return out


def _walk(node):
    if isinstance(node, list):
        for item in node:
            yield from _walk(item)
    elif isinstance(node, dict):
        yield node
        for key in ('@graph', 'mainEntity', 'itemListElement', 'item'):
            if key in node:
                yield from _walk(node[key])


def job_posting(page_html):
    """Primer JSON-LD `JobPosting` de la página, o None."""
    from scrapling.parser import Selector
    for script in Selector(page_html).css('script[type="application/ld+json"]'):
        try:
            data = json.loads(html.unescape(script.text or ''))
        except ValueError:
            continue
        for node in _walk(data):
            kinds = node.get('@type')
            if kinds == 'JobPosting' or (isinstance(kinds, list) and 'JobPosting' in kinds):
                return node
    return None


def _text(value):
    if isinstance(value, dict):
        value = value.get('name') or value.get('addressLocality') or ''
    return str(value or '').strip()


def parse_date(value):
    try:
        dt = datetime.fromisoformat(str(value).replace('Z', '+00:00'))
    except (TypeError, ValueError):
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


def location_of(post):
    places = post.get('jobLocation')
    places = places if isinstance(places, list) else [places] if places else []
    names = []
    for p in places:
        addr = p.get('address', {}) if isinstance(p, dict) else {}
        addr = addr if isinstance(addr, dict) else {}
        name = ', '.join(x for x in (_text(addr.get('addressLocality')), _text(addr.get('addressRegion')), _text(addr.get('addressCountry'))) if x)
        if name and name not in names:
            names.append(name)
    remote = str(post.get('jobLocationType', '')).upper() == 'TELECOMMUTE'
    return ('Remoto, ' if remote else '') + '; '.join(names[:3]) or ('Remoto' if remote else None), remote


def candidate_from(post, url, now=None):
    """(candidato, motivo). Nunca inventa: sin título, empresa, rol, fecha vigente o texto en español -> (None, motivo)."""
    now = now or datetime.now(timezone.utc)
    title, company = _text(post.get('title')), _text(post.get('hiringOrganization'))
    if not title or not company:
        return None, 'sin título o empresa'
    if not ROLE.search(fold(title)):
        return None, 'no es closer/setter/cold caller'
    posted, valid = parse_date(post.get('datePosted')), parse_date(post.get('validThrough'))
    if valid and valid < now:
        return None, 'caducada'
    if posted and posted < now - timedelta(days=FRESH_DAYS):
        return None, f'publicada hace más de {FRESH_DAYS} días'
    description = scrub(str(post.get('description') or ''))
    if not description:
        return None, 'sin descripción'
    place, remote = location_of(post)
    if not (SPANISH_HINT.search(fold(title + ' ' + description[:400])) or re.search(r'\b(de|para|en|con|y)\b', fold(description[:200]))):
        return None, 'no está en español'
    return {'external_id': url, 'title': title, 'company': company, 'location': place, 'url': url, 'salary': None,
            'posted_at': posted.isoformat().replace('+00:00', 'Z') if posted else None, 'description': description,
            'raw': {'site': 'scrapling', 'is_remote': remote, 'provider': 'scrapling'}}, None


def run_site(name, site, fetch, sleep=time.sleep, pause=PAUSE_SECONDS, limit=MAX_DETAILS, now=None):
    """Recorre un sitio y devuelve (candidatos, informe de estado). Un fallo del listado se declara; uno de ficha se cuenta."""
    report = {'site': name, 'list_ok': False, 'links': 0, 'details': 0, 'kept': 0, 'reasons': {}}
    try:
        listing = fetch(site['list'])
    except Exception as error:  # noqa: BLE001 - bloqueo, 403, red: se declara
        report['error'] = f'listado: {type(error).__name__}: {error}'[:200]
        return [], report
    report['list_ok'] = True
    links = detail_links(listing, site['list'], site)
    report['links'] = len(links)
    out = []
    for link in links[:limit]:
        try:
            post = job_posting(fetch(link))
        except Exception as error:  # noqa: BLE001
            report['reasons'][type(error).__name__] = report['reasons'].get(type(error).__name__, 0) + 1
            sleep(pause)
            continue
        report['details'] += 1
        cand, why = candidate_from(post, link, now) if post else (None, 'sin JSON-LD JobPosting')
        if cand:
            out.append(cand)
        else:
            report['reasons'][why] = report['reasons'].get(why, 0) + 1
        sleep(pause)
    report['kept'] = len(out)
    return out, report


def post_ingest(url, token, candidates, note):
    body = json.dumps({'source': SOURCE, 'via': 'scrapling', 'candidates': candidates, 'note': note}).encode()
    request = urllib.request.Request(url, data=body, method='POST', headers={'Content-Type': 'application/json', 'Authorization': f'Bearer {token}'})
    with urllib.request.urlopen(request, timeout=60) as response:  # noqa: S310 - URL fijada por el operador
        return json.loads(response.read())


def main(argv=None):
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument('--dry-run', action='store_true')
    parser.add_argument('--stealth', action='store_true', help='navegador sigiloso de Scrapling (Cloudflare); requiere `scrapling install`')
    parser.add_argument('--only', help='un solo sitio de SITES')
    args = parser.parse_args(argv)
    url, token = os.environ.get('INGEST_URL'), os.environ.get('INGEST_TOKEN')
    if not args.dry_run and not (url and token):
        sys.exit('Faltan INGEST_URL e INGEST_TOKEN (secretos del repositorio).')
    reports, total = [], 0
    for name, site in SITES.items():
        if args.only and args.only != name:
            continue
        cands, report = run_site(name, site, lambda u: scrapling_fetch(u, args.stealth))
        reports.append(report)
        total += len(cands)
        if cands and not args.dry_run:
            for i in range(0, len(cands), BATCH):
                print(' ->', name, post_ingest(url, token, cands[i:i + BATCH], f'Scrapling · {name}: {report["kept"]} de {report["details"]} fichas'), flush=True)
    print(json.dumps({'total': total, 'sites': reports}, ensure_ascii=False), flush=True)
    return 0 if any(r['list_ok'] for r in reports) else 1


if __name__ == '__main__':
    sys.exit(main())
