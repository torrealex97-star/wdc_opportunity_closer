"""El ensayo en seco de Apify no lanza nada: estas pruebas fijan que lee el catálogo real, adapta la entrada
con los mismos sinónimos que la app y calcula el coste con los eventos del actor. Sin red."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from scripts.apify_trial import adapt_input, events, launch_card, portals  # noqa: E402


def test_catalogo_real_se_lee_entero():
    # `portals(items)` volca el catálogo que ve el panel (`lib/apifyCatalog.ts` vía `tests/apify-portals.mjs`):
    # curados + generados + OVERRIDES, que es lo que de verdad se reparte. 27 portales y 83 recetas hoy;
    # si cambia el catálogo, se actualiza este recuento a mano (es la guarda del reparto).
    rows = portals(10)
    assert len(rows) == 27, f'el catálogo del panel trae {len(rows)} portales; si es a propósito, actualizar este recuento'
    assert sum(len(p['recipes']) for p in rows) == 83
    ids = [p['id'] for p in rows]
    assert len(ids) == len(set(ids)), 'un portal repetido rompería el reparto'
    assert all(str(r['actor']).count('/') == 1 for p in rows for r in p['recipes'])
    assert {p['testItems'] for p in rows} == {10}, 'la prueba de un portal es siempre de 10 ofertas'
    # Con `items`, cada receta llega con su entrada ya rellenada por `fillTemplate` (lo mismo que usa `startRun`):
    # el ensayo en seco no puede inventarse la plantilla.
    filled = [r for p in rows for r in p['recipes'] if isinstance(r.get('input'), dict) and r['input']]
    assert filled, 'las recetas traen su entrada rellena para el ensayo en seco'
    assert any(10 in (str(v), v) or v == 10 for r in filled for v in r['input'].values()), 'el tamaño de la prueba viaja en la entrada'


def test_entrada_con_los_mismos_sinonimos_que_la_app():
    schema = {'properties': {'keywords': {'type': 'string'}, 'location': {'type': 'string'},
                             'maxItems': {'type': 'integer'}, 'proxyConfiguration': {'type': 'object'}},
              'required': []}
    out = adapt_input(schema, 10)
    assert out['input']['maxItems'] == 10
    assert out['input']['location'] == 'España'
    assert out['input']['keywords'].count(' OR ') == 6, 'siete consultas unidas por OR'
    assert out['input']['proxyConfiguration'] == {'useApifyProxy': True}
    assert out['missing'] == []


def test_campo_obligatorio_que_la_app_no_sabe_rellenar_se_declara():
    schema = {'properties': {'market': {'type': 'string'}, 'maxItems': {'type': 'integer'}}, 'required': ['market']}
    out = adapt_input(schema, 10)
    assert out['missing'] == ['market'], 'sin esto el lanzamiento fallaría y hay que decirlo antes'


def test_coste_por_eventos_incluye_arranque_y_tramos():
    pricing = [{'pricingModel': 'PAY_PER_EVENT', 'pricingPerEvent': {'actorChargeEvents': {
        'apify-actor-start': {'eventPriceUsd': 0.005, 'isOneTimeEvent': True},
        'result': {'eventTieredPricingUsd': {'FREE': {'tieredEventPriceUsd': 0.0014}}, 'isPrimaryEvent': True}}}}]
    price = events(pricing)
    assert price == {'start': 0.005, 'item': 0.0014, 'model': 'PAY_PER_EVENT', 'usage_paid_by_user': None}
    assert round(price['start'] + price['item'] * 10, 4) == 0.019


def test_la_ficha_declara_el_tope_y_que_no_se_lanzo_nada():
    card = launch_card({'portal': 'infoempleo', 'name': 'Infoempleo', 'items': 10, 'cap_usd': 0.5,
                        'memory_mb': 1024, 'timeout_s': 900, 'expected_usd': 0.0225, 'recipes': [
                            {'actor': 'bibian/infoempleo-jobs-scraper', 'build': 'SUCCEEDED', 'deprecated': False,
                             'estimate_usd': 0.0225, 'input': {'keywords': '"closer de ventas"'}, 'query_aware': True,
                             'missing_required': [], 'pricing': {'start': 0.0025, 'item': 0.002,
                                                                'model': 'PAY_PER_EVENT', 'usage_paid_by_user': None}}]})
    assert 'maxTotalChargeUsd=0.5' in card
    assert 'Tope de gasto declarado' in card
    assert 'no se ha enviado ninguna petición de ejecución' in card
