"""El catálogo que ve el panel hospedado (sourceCatalog.json) debe coincidir con el del backend."""
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))

from export_source_catalog import ENGINE_CODE_OF_PANEL, OUT, build  # noqa: E402


def _engine_codes():
    """Códigos que el motor ejecuta de verdad: `const SOURCES = [...]` del worker."""
    src = (ROOT / 'sites/engine/worker.js').read_text(encoding='utf-8')
    start = src.index('const SOURCES = [')
    end = src.index('\n];', start)
    return set(re.findall(r"code: '([a-z0-9-]+)'", src[start:end]))


def test_panel_never_announces_a_collection_the_engine_does_not_run():
    """«Conector operativo» es una promesa comprobable, no una etiqueta.

    El 2026-12-08 se cruzó el catálogo del panel con el catálogo real del motor: además de Jobgether (que
    ese día sí estaba fuera), había seis fichas más anunciando una recogida inexistente — cuatro retiradas
    por el motor el 2026-12-07 y dos que nunca tuvieron conector. Esta prueba lo bloquea en las dos
    direcciones: ni una fila operativa sin conector, ni una fuente que el motor ejecuta pintada de retirada.
    """
    engine = _engine_codes()
    rows = json.loads(OUT.read_text(encoding='utf-8'))
    mienten = sorted(
        r['code'] for r in rows
        if r['validation_status'] == 'Conector operativo'
        and ENGINE_CODE_OF_PANEL.get(r['code'], r['code']) not in engine
    )
    assert not mienten, f'anuncian una recogida que el motor no hace: {mienten}'
    retiradas = {r['code'] for r in rows if (r['validation_status'] or '').startswith('Retirada del motor')}
    assert not (retiradas & engine), f'retiradas que el motor sí ejecuta: {sorted(retiradas & engine)}'


def test_hosted_source_catalog_matches_backend():
    assert json.loads(OUT.read_text(encoding='utf-8')) == build(), 'Regenera: PYTHONPATH=apps/api python scripts/export_source_catalog.py'


def test_panel_catalog_follows_cloud_engine_reality():
    """El panel describe lo que recoge el motor cloud (sites/engine), no lo que arranca el backend local.

    La diferencia se declara en scripts/export_source_catalog.py (CLOUD_OPERATIONAL / CLOUD_RETIRED);
    sin ella, el export volvía a etiquetar como «pendiente» fuentes que ya traen ofertas.
    """
    rows = {r['code']: r for r in json.loads(OUT.read_text(encoding='utf-8'))}
    # Tableros retirados del cloud por cero elegibles en dos mediciones (sesión 176): no vuelven al panel.
    for code in ('ats-greenhouse-typeform', 'ats-greenhouse-wallapop', 'ats-recruitee-livestorm', 'ats-teamtailor-monestcapital'):
        assert code not in rows, f'{code} está retirado en el motor cloud'
    # Fuentes que el cloud recoge hoy: operativas y sin pedir configuración.
    # `getonbrd-public` es el código que el panel cruza con el conector `getonbrd` del motor
    # (ALIAS de apps/web/lib/sourceFamilies.ts): una sola fila para el portal.
    # Retiradas el 2026-12-07 (0 títulos en español, 0 cualificadas en 7 días): la ficha sigue, con su causa.
    for code in ('ats-greenhouse-stripe', 'ats-greenhouse-feverup', 'ats-ashby-qonto'):
        assert rows[code]['validation_status'].startswith('Retirada del motor'), code
    for code in ('workable', 'smartrecruiters', 'getonbrd-public', 'freehire', 'freelancer', 'jobgether'):
        assert rows[code]['validation_status'] == 'Conector operativo', code
        assert rows[code]['requires'] == 'none', code
    # openradar se retiró el 2026-12-08 con causa medida (54 fichas y 0 cualificadas en 4 pasadas
    # seguidas): la ficha se queda, pero deja de anunciarse como conector operativo.
    assert rows['openradar']['validation_status'].startswith('Retirada del motor'), 'openradar'
    # Tableros ATS que el motor retiró el 2026-12-07 (0 títulos en español en sus 200 últimas ofertas): la
    # ficha se queda con la causa y pide configuración, para no anunciar una recogida que ya no existe.
    for code in ('ats-greenhouse-stripe', 'ats-greenhouse-feverup', 'ats-ashby-qonto'):
        assert rows[code]['requires'] == 'input', code


def test_catalog_has_all_sources_and_unique_codes():
    rows = json.loads(OUT.read_text(encoding='utf-8'))
    codes = [r['code'] for r in rows]
    assert len(codes) == len(set(codes)) and len(codes) >= 60
