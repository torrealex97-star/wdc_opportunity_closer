"""Toda llamada al panel lleva User-Agent propio: el de urllib por defecto es candidato al 403 de Cloudflare."""
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parent.parent / 'scripts'


@pytest.mark.parametrize('name', ['boards', 'workable', 'jobspy', 'scrapling'])
def test_panel_requests_identify_themselves(name):
    lines = (SCRIPTS / f'{name}_collect.py').read_text().splitlines()
    calls = [line for line in lines if "f'Bearer {token}'" in line]
    assert calls
    assert all(f"'User-Agent': 'WDC-{name}/1.0'" in line for line in calls)
