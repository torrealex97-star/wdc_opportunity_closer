"""Recolector Scrapling sin red: enlaces de ficha, JSON-LD JobPosting, filtros de rol/fecha/caducidad/idioma y estado por sitio."""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path

import pytest

pytest.importorskip('scrapling.parser')
sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'scripts'))

import scrapling_collect as sc  # noqa: E402

NOW = datetime(2026, 12, 6, tzinfo=timezone.utc)
SITE = {'list': 'https://workremoto.com/', 'host': 'workremoto.com', 'detail': r'/empleo/[^/?#]+'}


def ld(**over):
    post = {'@type': 'JobPosting', 'title': 'Closer de ventas remoto', 'hiringOrganization': {'name': 'Acme'},
            'description': '<p>Buscamos closer para llamadas de venta. Contacto ana@acme.com o +34 600 111 222</p>',
            'datePosted': (NOW - timedelta(days=2)).isoformat(), 'jobLocationType': 'TELECOMMUTE',
            'jobLocation': {'address': {'addressCountry': 'ES'}}}
    post.update(over)
    return f'<html><script type="application/ld+json">{json.dumps(post)}</script></html>'


def listing(*hrefs):
    return '<html>' + ''.join(f'<a href="{h}">x</a>' for h in hrefs) + '</html>'


def test_detail_links_same_host_https_pattern_dedup():
    page = listing('/empleo/a', '/empleo/a?utm=1', 'https://www.workremoto.com/empleo/b', 'https://evil.com/empleo/c', 'http://workremoto.com/empleo/d', '/blog/x')
    assert sc.detail_links(page, SITE['list'], SITE) == ['https://workremoto.com/empleo/a', 'https://www.workremoto.com/empleo/b']


def test_candidate_from_jsonld_scrubs_contact_and_marks_remote():
    cand, why = sc.candidate_from(sc.job_posting(ld()), 'https://workremoto.com/empleo/a', NOW)
    assert why is None and cand['company'] == 'Acme' and cand['raw']['is_remote'] is True and cand['location'].startswith('Remoto')
    assert '@' not in cand['description'] and '600' not in cand['description']


@pytest.mark.parametrize('over,reason', [
    ({'title': 'Desarrollador Java'}, 'no es closer'),
    ({'validThrough': (NOW - timedelta(days=1)).isoformat()}, 'caducada'),
    ({'datePosted': (NOW - timedelta(days=30)).isoformat()}, 'más de 10 días'),
    ({'description': ''}, 'sin descripción'),
    ({'description': 'We need a closer to join our team and sell software to enterprise clients worldwide.', 'title': 'Closer'}, 'no está en español'),
])
def test_filters_discard_with_reason(over, reason):
    cand, why = sc.candidate_from(sc.job_posting(ld(**over)), 'https://workremoto.com/empleo/a', NOW)
    assert cand is None and reason in why


def test_job_posting_found_in_graph_and_missing():
    graph = '<script type="application/ld+json">' + json.dumps({'@graph': [{'@type': 'WebSite'}, {'@type': ['JobPosting'], 'title': 'Setter'}]}) + '</script>'
    assert sc.job_posting(graph)['title'] == 'Setter'
    assert sc.job_posting('<html></html>') is None


def test_run_site_reports_state_and_survives_failures():
    pages = {'https://workremoto.com/': listing('/empleo/a', '/empleo/b', '/empleo/c'), 'https://workremoto.com/empleo/a': ld(),
             'https://workremoto.com/empleo/b': '<html>sin datos</html>'}

    def fetch(url):
        if url not in pages:
            raise RuntimeError('HTTP 403')
        return pages[url]
    out, rep = sc.run_site('workremoto', SITE, fetch, sleep=lambda s: None, now=NOW)
    assert [c['url'] for c in out] == ['https://workremoto.com/empleo/a']
    assert rep['links'] == 3 and rep['details'] == 2 and rep['kept'] == 1 and rep['reasons']['sin JSON-LD JobPosting'] == 1 and rep['reasons']['RuntimeError'] == 1


def test_blocked_listing_is_declared_not_hidden():
    def fetch(url):
        raise RuntimeError('HTTP 403')
    out, rep = sc.run_site('x', SITE, fetch, sleep=lambda s: None)
    assert out == [] and rep['list_ok'] is False and 'HTTP 403' in rep['error']
