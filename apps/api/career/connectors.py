import asyncio
import hashlib
import html
import json
import re
import time
from collections.abc import AsyncIterator
from dataclasses import dataclass
from typing import ClassVar

import httpx
from defusedxml import ElementTree

from .db import connect
from .models import SearchQuery

USER_AGENT = "CareerPlatform/0.1 (local opportunity research; attributed results)"


class ProviderError(Exception):
    pass


SENSITIVE_PARAM_KEYS = {"api_key", "apikey", "key", "token", "access_token"}


def cache_key(url: str, params: dict | None) -> str:
    """Clave de caché sin secretos: la clave de API no se resume ni se guarda."""
    safe = {k: ("***" if str(k).lower() in SENSITIVE_PARAM_KEYS else v) for k, v in (params or {}).items()}
    return hashlib.blake2b((url + json.dumps(safe, sort_keys=True)).encode(), digest_size=32).hexdigest()


async def fetch(url: str, params: dict | None = None, ttl: int = 900, user_agent: str | None = None) -> str:
    key = cache_key(url, params)
    with connect() as db:
        cached = db.execute("SELECT payload FROM provider_cache WHERE key=? AND expires_at>?", (key, time.time())).fetchone()
    if cached:
        return cached["payload"]
    headers = {"User-Agent": user_agent or USER_AGENT}
    # Redirects (301/308...) seguidos manualmente: el destino resuelto queda cacheado bajo la URL
    # original, así que los consumidores no cambian; las fuentes que renombran rutas (p. ej. JobToday
    # renombró trabajos-closer-venta → trabajos-closer-de-ventas) dejan de romper la recogida.
    async with httpx.AsyncClient(timeout=18, follow_redirects=False, headers=headers) as client:
        current = url
        for redirect in range(4):
            for attempt in range(2):
                try:
                    async with client.stream("GET", current, params=params if redirect == 0 else None) as response:
                        if response.status_code in {301, 302, 303, 307, 308}:
                            location = response.headers.get("location", "").strip()
                            if not location:
                                raise ProviderError("La fuente devolvió un redirect sin destino")
                            current = str(httpx.URL(current).join(location))
                            break
                        if (response.status_code == 429
                                or response.status_code >= 500) and attempt == 0:
                            await asyncio.sleep(1)
                            continue
                        response.raise_for_status()
                        chunks = bytearray()
                        async for chunk in response.aiter_bytes():
                            chunks.extend(chunk)
                            if len(chunks) > 12_000_000:
                                raise ProviderError("Respuesta demasiado grande")
                        payload = chunks.decode("utf-8")
                    with connect() as db:
                        db.execute("INSERT OR REPLACE INTO provider_cache VALUES(?,?,?)", (key, payload, time.time() + ttl))
                    return payload
                except (httpx.HTTPError, UnicodeError) as error:
                    if attempt == 1:
                        raise ProviderError("La fuente no responde o ha limitado las consultas. Reintenta más tarde.") from error
                    await asyncio.sleep(1)
            else:
                raise ProviderError("Fuente no disponible")
    raise ProviderError("Demasiados redirects de la fuente")


@dataclass(frozen=True)
class Candidate:
    external_id: str
    payload: dict


class Himalayas:
    code = "himalayas"
    name = "Himalayas"
    provider = "official_json_v1"

    async def batches(self, query: SearchQuery) -> AsyncIterator[list[Candidate]]:
        # Términos alineados con el vocabulario canónico (vocabulary.py); el descarte
        # es local y gratis, así que se consulta ancho y el embudo mide el yield real.
        terms = {
            "digital_sales": ["closer", "setter", "cold caller", "comercial", "cerrador", "venta de alto valor",
                              "closers", "televentas", "televendedor", "captacion de alumnos", "experto en ventas"],
            "cold_caller": ["cold caller", "cold calling", "llamadas en frio", "televentas", "televendedor"],
            "closer": ["closer", "cerrador", "venta de alto valor", "closers", "closer de ventas"],
            "setter": ["appointment setter", "appointment setting"],
            "sdr": ["sales development", "business development representative"],
            "management": ["sales manager", "head of sales", "jefe de ventas", "director comercial"],
            "account_executive": ["account executive", "ejecutivo comercial"],
            "sales": ["closer", "setter", "comercial digital", "ventas"],
            "custom": [query.keywords],
        }[query.role]
        seen = set()
        # Country-targeted queries run before the global pool so busy global
        # results cannot exhaust Spain's coverage. Shared dedupe is not pagination.
        markets = ['ES', None] if query.market == 'any' else [query.market if query.market in {'ES', 'US'} else None]
        for country in markets:
            for term in terms:
                # Escrapeo amplio (A2): hasta 10 páginas por término y mercado, parando
                # en la primera página vacía (el API real termina mucho antes en casi
                # todos los términos; el techo solo limita los más poblados).
                for page in range(1, 11):
                    params = {"q": term, "sort": "recent", "page": page}
                    if country:
                        params["country"] = country
                    data = json.loads(await fetch("https://himalayas.app/jobs/api/search", params))
                    if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
                        raise ProviderError("El formato de Himalayas ha cambiado")
                    batch = []
                    for row in data["jobs"]:
                        if not isinstance(row, dict) or not row.get("guid"):
                            continue
                        external_id = str(row["guid"])
                        if external_id not in seen:
                            seen.add(external_id)
                            batch.append(Candidate(external_id, row))
                    if batch:
                        yield batch
                    if not data["jobs"]:
                        break


class RssJobs:
    """Category feed of a remote-job board. No upstream filters exist to invent."""
    provider = "official_rss_v1"

    def __init__(self, code, name, url):
        self.code, self.name, self.url = code, name, url

    async def batches(self, query) -> AsyncIterator[list[Candidate]]:
        text = await fetch(self.url)
        root = ElementTree.fromstring(text)
        if root.tag != "rss":
            raise ProviderError("El formato RSS ha cambiado")
        rows = []
        for item in root.findall("./channel/item")[:300]:
            row = {child.tag.split("}")[-1]: child.text or "" for child in item}
            if row.get("link"):
                rows.append(Candidate(row.get("guid") or row["link"], row))
        for i in range(0, len(rows), 50):
            yield rows[i:i + 50]


class WeWorkRemotely(RssJobs):
    def __init__(self):
        super().__init__("weworkremotely", "We Work Remotely", "https://weworkremotely.com/categories/remote-sales-and-marketing-jobs.rss")


class JobToday:
    """Listados públicos de jobtoday.com/es. El HTML Next.js embebe un JSON completo
    (__NEXT_DATA__ -> props.pageProps.feed.sections[].items[].payload) verificado 2026-09-23.
    Solo se lee esa estructura embebida; sin endpoints privados ni scraping de detalle."""
    provider = "embedded_next_json_v1"
    BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36"

    def __init__(self, code, name, slug):
        self.code, self.name, self.slug = code, name, slug
        self.url = f"https://jobtoday.com/es/trabajos-{slug}"

    async def batches(self, query):
        # El endpoint solo responde estable a User-Agent de navegador (verificado: CareerPlatform UA recibe anti-bot).
        cached = await fetch(self.url, ttl=3600, user_agent=self.BROWSER_UA)
        match = re.search(r'<script id="__NEXT_DATA__"[^>]*>(.*?)</script>', cached, re.DOTALL)
        if not match:
            raise ProviderError("JobToday no incluye su listado embebido; formato cambiado")
        try:
            data = json.loads(match.group(1))
            sections = data["props"]["pageProps"]["feed"]["sections"]
        except (ValueError, KeyError, TypeError):
            raise ProviderError("La estructura embebida de JobToday ha cambiado") from None
        rows = [it["payload"] for section in sections for it in (section.get("items") or [])
                if isinstance(it, dict) and isinstance(it.get("payload"), dict)]
        batch = []
        for row in rows[:300]:
            external_id = row.get("key") or row.get("canonicalUrl")
            if not external_id:
                continue
            batch.append(Candidate(str(external_id), row))
        if batch:
            yield batch


def html_text(value: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", " ", str(value or ""))).strip()


class WeRemoto:
    """Bolsa remota hispana (weremoto.com, LATAM) sobre su HTML público. No hay API.

    Medido el 2026-11-20: la portada sirve **30 tarjetas** renderizadas por el servidor y **no admite búsqueda
    ni paginación por parámetros** (`?search=`, `?query=` y `?page=` devuelven exactamente las mismas 30), así
    que el descarte por perfil de venta es local, como en Jobicy. La tarjeta solo trae título, empresa, la
    modalidad y el día; la descripción y la fecha vienen de la ficha, que publica su `JobPosting` en JSON-LD.
    Se lee únicamente lo que la página declara: si la ficha no publica países, la oferta viaja sin ellos y el
    pipeline la marca «por confirmar» en vez de suponer LATAM.
    """
    code = "weremoto"
    name = "WeRemoto"
    provider = "public_html_next_v1"
    # Ficha del panel: lo medido, sin prometer cobertura.
    note = ("Bolsa remota hispana: portada con 30 tarjetas y sin búsqueda por parámetros (medido 2026-11-20). "
            "Se leen las de venta y su ficha publica el JobPosting con descripción y fecha; sin países en la ficha, "
            "la oferta se marca «por confirmar» en vez de suponer LATAM.")
    # El listado responde a cualquier UA, pero el navegador es lo que ve un visitante: menos riesgo de cambios.
    BROWSER_UA = "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/125 Safari/537.36"
    CARD = re.compile(r'<h3[^>]*><a[^>]*href="(/job-posts/id-[^"]+)"[^>]*>(.*?)</a></h3><p[^>]*>(.*?)</p>', re.DOTALL)
    # Perfiles de venta de la academia; el resto de la lista ni se pide.
    SALES = re.compile(r'\b(sales|selling|vendedor|vendedora|ventas|comercial|closer|setter|account executive|sdr|business development|televenta|telemarketing)\b', re.IGNORECASE)
    # Tope de fichas por pasada: las de venta de un día caben de sobra y el motor tiene presupuesto de peticiones.
    MAX_DETAILS = 8

    def __init__(self):
        self.url = "https://www.weremoto.com"

    async def batches(self, query):
        html = await fetch(self.url, ttl=3600, user_agent=self.BROWSER_UA)
        cards = [{"path": path, "title": html_text(title), "company": html_text(company)}
                 for path, title, company in self.CARD.findall(html)]
        if not cards:
            raise ProviderError("WeRemoto no incluye sus tarjetas de empleo; el formato ha cambiado")
        rows = []
        for card in cards:
            if not self.SALES.search(card["title"]):
                continue
            row = {"id": card["path"], "title": card["title"], "company": card["company"],
                   "url": self.url + card["path"]}
            row.update(await self.detail(card["path"]))
            rows.append(Candidate(row["url"], row))
            if len(rows) >= self.MAX_DETAILS:
                break
        if rows:
            yield rows

    async def detail(self, path):
        """Ficha: descripción, fecha exacta, empresa y países del `JobPosting` publicado por el portal."""
        html = await fetch(self.url + path, ttl=3600, user_agent=self.BROWSER_UA)
        for block in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.DOTALL):
            try:
                data = json.loads(block)
            except ValueError:
                continue
            if not isinstance(data, dict) or data.get("@type") != "JobPosting":
                continue
            organization = data.get("hiringOrganization") if isinstance(data.get("hiringOrganization"), dict) else {}
            places = data.get("applicantLocationRequirements") or []
            if isinstance(places, dict):
                places = [places]
            return {"description": html_text(data.get("description")),
                    "posted_at": data.get("datePosted"),
                    "company": html_text(organization.get("name")) or None,
                    "locations": [html_text(p.get("name")) for p in places if isinstance(p, dict) and p.get("name")]}
        return {}


class Jobicy:
    code = "jobicy"
    name = "Jobicy"
    provider = "official_json_v2"
    INDUSTRY_SLUG = "seller"

    async def batches(self, query: SearchQuery) -> AsyncIterator[list[Candidate]]:
        # 'seller' es el slug de la industria Sales en su endpoint /get=industries.
        data = json.loads(await fetch("https://jobicy.com/api/v2/remote-jobs", params={"count": "50", "industry": self.INDUSTRY_SLUG}, ttl=3600))
        if not isinstance(data, dict) or not isinstance(data.get("jobs"), list):
            raise ProviderError("El formato de Jobicy ha cambiado")
        batch = []
        for row in data["jobs"][:300]:
            if isinstance(row, dict) and row.get("id") and row.get("url"):
                batch.append(Candidate(str(row["id"]), row))
        if batch:
            yield batch


class AtsCompany:
    """Public ATS endpoint of one company. Ingests only its explicit feeds; never guesses slugs.

    The provider records the verified job board so a wrong URL pattern can never become
    a fabricated application link.
    """
    provider = "official_ats_v1"
    URLS: ClassVar[dict[str, str]] = {
        "greenhouse": "https://boards-api.greenhouse.io/v1/boards/{slug}/jobs",
        "ashby": "https://api.ashbyhq.com/posting-api/job-board/{slug}",
        "recruitee": "https://{slug}.recruitee.com/api/offers/",
        "lever": "https://api.lever.co/v0/postings/{slug}?mode=json",
        "smartrecruiters": "https://api.smartrecruiters.com/v1/companies/{slug}/postings",
        "teamtailor": "https://{slug}.teamtailor.com/jobs.rss",
    }
    # Dominios propios de Teamtailor verificados (careers.empresa.com/jobs.rss). Nunca se adivinan:
    # solo hosts comprobados con feed 200 y payload RSS válido.
    CUSTOM_HOSTS: ClassVar[dict[str, str]] = {
        "monestcapital": "https://careers.monestcapital.com/jobs.rss",  # Monest Capital / Inversor PRO, verificado 2026-09-23.
    }
    KEY: ClassVar[dict[str, str | None]] = {"greenhouse": "jobs", "ashby": "jobs", "recruitee": "offers", "lever": None, "smartrecruiters": "content", "teamtailor": None}

    def __init__(self, ats, slug, code=None, company_name=""):
        self.ats, self.slug = ats, slug
        self.code = code or f"ats-{ats}-{slug}"
        self.name = f"{slug.capitalize()} · {ats.capitalize()}"
        self.company_name = company_name
        self.url = self.CUSTOM_HOSTS.get(slug) or self.URLS[ats].format(slug=slug)
        self.key = self.KEY[ats]
        if ats not in self.URLS:
            raise ValueError("ATS no soportado")

    async def batches(self, query):
        text = await fetch(self.url, ttl=3600)
        if self.ats == "personio":
            root = ElementTree.fromstring(text)
            rows = [{child.tag: child.text or "" for child in pos} for pos in root.findall(".//position")]
        elif self.ats == "teamtailor":
            # Feed RSS público de Teamtailor (formato verificado con producthackers 2026-09-23).
            root = ElementTree.fromstring(text)
            rows = []
            for item in root.findall("./channel/item")[:500]:
                row = {}
                for child in item:
                    tag = child.tag.split("}")[-1]
                    row[tag] = child.text or ""
                # Ubicaciones en el namespace tt (tt:location/tt:name).
                locations = [el.text for el in item.iter() if el.tag.split("}")[-1] == "name" and el.text]
                row["locations"] = locations
                rows.append(row)
        else:
            data = json.loads(text)
            rows = data.get(self.key) if self.key and isinstance(data, dict) else data
        if not isinstance(rows, list):
            raise ProviderError("El ATS ha cambiado su formato")
        batch = []
        for row in rows[:500]:
            if not isinstance(row, dict):
                continue
            if self.company_name:
                row["company_name"] = self.company_name
            external_id = row.get("id") or row.get("slug") or row.get("guid") or row.get("jobUrl")
            if external_id:
                batch.append(Candidate(str(external_id), row))
        if batch:
            yield batch


def watchlist_connectors(organization=None):
    """AtsCompany per enabled watchlist target. One connector per company.
    Unknown hosts stay unknown: no fabricated board URLs. Defaults are pre-verified slugs."""
    import re
    connectors = {}
    targets = []
    try:
        from .db import connect
        from .db import org as current_org
        with connect() as db:
            rows = db.execute("""SELECT t.ats,t.slug,t.company_name FROM company_watchlist w
                JOIN watchlist_targets t ON t.watchlist_id=w.id WHERE w.enabled=1 AND w.org_id=?""",
                              (organization or current_org(),)).fetchall()
            targets = [(r["ats"], r["slug"], r["company_name"]) for r in rows]
    except Exception:  # noqa: BLE001 - sin tabla de vigilancia se usan los valores por defecto
        targets = []
    if not targets:
        # Migración 5 siembra estos mismos; es el fallback para bases sin la tabla.
        targets = [("greenhouse", "stripe", ""), ("greenhouse", "typeform", ""), ("greenhouse", "wallapop", ""),
                   ("ashby", "pennylane", ""), ("recruitee", "livestorm", ""), ("greenhouse", "cabify", "")]
    for ats, slug, company_name in targets:
        if ats not in AtsCompany.URLS or not re.fullmatch(r"[a-z0-9-]+", slug):
            continue
        conn = AtsCompany(ats, slug, company_name=company_name)
        connectors[conn.code] = conn
    return connectors


REGISTRY = {c.code: c for c in [Himalayas(), WeWorkRemotely(), Jobicy()]}


class PublicJSON:
    provider = "official_json_v1"

    def __init__(self, code, name, url, key=None, ttl=3600, id_field=None):
        self.code, self.name, self.url, self.key, self.ttl = code, name, url, key, ttl
        self.id_field = id_field

    async def batches(self, query):
        data = json.loads(await fetch(self.url, params={"category": "sales"} if self.code == "remotive" else None, ttl=self.ttl))
        rows = data.get(self.key) if self.key and isinstance(data, dict) else data
        if not isinstance(rows, list):
            raise ProviderError("El proveedor ha cambiado su formato JSON")
        batch = []
        for row in rows[:1500]:
            if not isinstance(row, dict):
                continue
            external_id = row.get("id") or row.get("slug") or (row.get(self.id_field) if self.id_field else None)
            if external_id:
                batch.append(Candidate(str(external_id), row))
            if len(batch) == 50:
                yield batch
                batch = []
        if batch:
            yield batch


for connector in [
    PublicJSON("remotive", "Remotive", "https://remotive.com/api/remote-jobs", "jobs", 21600),
    PublicJSON("remoteok", "Remote OK", "https://remoteok.com/api"),
    PublicJSON("arbeitnow", "Arbeitnow", "https://www.arbeitnow.com/api/job-board-api", "data"),
    # Boards requested by WDC with a public feed verified on 2026-09-23.
    # Remote Work Hub is excluded on purpose: its /rss only publishes blog posts.
    PublicJSON("workingnomads", "Working Nomads", "https://www.workingnomads.com/api/exposed_jobs/", ttl=3600, id_field="url"),
    RssJobs("virtualvocations", "Virtual Vocations", "https://www.virtualvocations.com/rss"),
    RssJobs("remotejobs", "Remote.jobs", "https://remote.jobs/feed/"),
    # Sales industry feed ('seller' slug) verified 2026-09-23. Attribution required by source.
    RssJobs("remotefirstjobs", "Remote First Jobs", "https://remotefirstjobs.com/rss/jobs/sales.rss"),
    RssJobs("jobspresso", "Jobspresso", "https://www.jobspresso.co/?feed=job_feed"),
    # Bolsa remota hispana: anuncios redactados en español, verificado 2026-09-23.
    RssJobs("remotojob", "RemotoJOB", "https://remotojob.com/feed/"),
    JobToday("jobtoday", "JobToday España", "closer-de-ventas"),
    # 'setter' responde 410 Gone (verificado 2026-09-23); 'telemarketing' cubre televenta España.
    JobToday("jobtoday-telemarketing", "JobToday Telemarketing", "telemarketing"),
    JobToday("jobtoday-remoto", "JobToday Comercial remoto", "ventas-remoto"),
    # Cobertura completa (A2): slugs verificados contra el sitio real. Re-verificados
    # 2026-10-09: 'ventas' y 'comercial' responden 200 con __NEXT_DATA__; el slug
    # 'como-comercial' ahora redirige 308 a 'comercial' (se usa el canónico) y
    # 'closer-venta' redirige 308 a 'closer-de-ventas'.
    JobToday("jobtoday-ventas", "JobToday Ventas", "ventas"),
    JobToday("jobtoday-comercial", "JobToday Comercial", "comercial"),
]:
    REGISTRY[connector.code] = connector


class GoogleSerpApi:
    """SerpApi motor google_jobs: un dork del vocabulario WDC por búsqueda.
    SerpApi cobra por búsqueda (API de pago), así que cada llamada es deliberada:
    un preset por petición, sin paginación que multiplique el gasto."""
    provider = "serpapi_google_jobs_v1"

    def batches(self, query) -> AsyncIterator[list[Candidate]]:
        raise ProviderError("GoogleSerpApi es una fuente parametrizada; usa google_serpapi_connector()")


def google_serpapi_connector(dork: str, gl: str = "es", hl: str = "es"):
    """Connector for one WDC preset dork. Token resolved at call time so tests
    can monkeypatch fetch without credentials on disk."""

    class _One(GoogleSerpApi):
        code = "google"
        name = "Google Jobs (SerpApi)"

        async def batches(self, query):
            token = read_serpapi_token()
            if not token:
                raise ProviderError("Guarda tu clave de SerpApi en Integraciones antes de ejecutar los dorks")
            params = {"engine": "google_jobs", "q": dork, "gl": gl, "hl": hl, "api_key": token}
            data = json.loads(await fetch("https://serpapi.com/search.json", params, ttl=0))
            if not isinstance(data, dict):
                raise ProviderError("SerpApi ha cambiado su formato de respuesta")
            error = data.get("error") or ""
            if error:
                # "Google hasn't returned any results" es un dork sin ofertas hoy, no un
                # fallo del proveedor: termina este dork sin ocultar los demás resultados.
                if "returned any results" in error.lower():
                    return
                raise ProviderError(f"SerpApi: {error}")
            rows = data.get("jobs_results")
            if rows is None:
                return
            if not isinstance(rows, list):
                raise ProviderError("SerpApi no devolvió jobs_results")
            batch = []
            for row in rows[:50]:
                if not isinstance(row, dict):
                    continue
                job_id = row.get("job_id") or row.get("link")
                if job_id:
                    batch.append(Candidate(str(job_id), row))
            yield batch

    return _One()


def read_serpapi_token():
    from .db import org as current_org
    from .sources import read_token
    return read_token(current_org(), "account-serpapi")


class GoogleCompaniesSerpApi:
    """Una búsqueda google_jobs por empresa objetivo que solo publica en LinkedIn.
    Dork: "<empresa>" (closer OR setter OR "asesor comercial") España — el usuario pidió
    el patrón "empresa" closer España; las variantes de rol amplían la cobertura con
    términos del vocabulario canónico. code y company difieren de la fuente google
    genérica para que la atribución por empresa no se pierda ni se duplique.
    Rate limit duro: 2 s entre búsquedas de pago, cada una bajo presupuesto reservado."""
    code = "google-companies"
    name = "Empresas objetivo · SerpApi"
    provider = "serpapi_google_jobs_v1"

    def __init__(self, companies, company_name=""):
        self.companies = companies  # [(search_name, display_name)] en orden fijo.
        self.company_name = company_name

    async def batches(self, query):
        from .sources import google_company_dorks
        token = read_serpapi_token()
        if not token:
            raise ProviderError("Guarda tu clave de SerpApi en Integraciones antes de vigilar empresas")
        pairs = google_company_dorks(self.companies)
        for index, (search_name, display, dork) in enumerate(pairs):
            if index:
                await asyncio.sleep(2)  # Máx 30 búsquedas/min en SerpApi; no invadir.
            params = {"engine": "google_jobs", "q": dork, "gl": "es", "hl": "es", "api_key": token}
            data = json.loads(await fetch("https://serpapi.com/search.json", params, ttl=0))
            if not isinstance(data, dict):
                raise ProviderError("SerpApi ha cambiado su formato de respuesta")
            error = data.get("error") or ""
            if error:
                # "Google hasn't returned any results" no es un fallo del proveedor: la
                # empresa objetivo no tiene ofertas visibles hoy. Una fuente sin ofertas
                # no debe ocultar los resultados exitosos de las demás empresas.
                if "returned any results" in error.lower():
                    continue
                raise ProviderError(f"SerpApi: {error}")
            rows = data.get("jobs_results")
            if rows is None:
                continue  # Sin resultados: misma situación, siguiente empresa.
            if not isinstance(rows, list):
                raise ProviderError("SerpApi no devolvió jobs_results")
            batch = []
            for row in rows[:50]:
                if not isinstance(row, dict):
                    continue
                row = dict(row)
                # Atribución: la búsqueda identifica a la empresa objetivo; via puede variar.
                row["company_name"] = display
                row["_search_company"] = search_name
                job_id = row.get("job_id") or row.get("link")
                if job_id:
                    batch.append(Candidate(str(job_id), row))
            if batch:
                yield batch


class FreeHire:
    """API pública keyless de freehire.me: agregador MIT que rastrea 92 ATS (Workday,
    Greenhouse, Lever, Ashby…) y publica ofertas directas de la empresa. Verificado
    2026-09-29: GET /api/v1/jobs/search responde sin credencial con category=sales,
    work_mode, regions/countries, posted_within_days, sort y limit máximo 100 por página
    (offset+limit <= 10000). Capa FREE de ADR-009: no consume presupuesto de scraping,
    sin claves ni cuentas personales, y el enlace es el original de la empresa."""
    provider = "official_json_v1"
    BASE = "https://freehire.me/api/v1"
    # Realidad de la publicación según freehire: solo 'fresh' y sin señal cuentan;
    # 'stale' y 'likely-evergreen' se excluyen para no presentar como nueva una ficha
    # que su origen repinta en cada rastreo.
    KEEP_REALITY: ClassVar[set[str | None]] = {"fresh", None}

    def __init__(self, code="freehire", name="FreeHire"):
        self.code, self.name = code, name

    async def batches(self, query: SearchQuery) -> AsyncIterator[list[Candidate]]:
        # España y LATAM son grupos OR de geografía en freehire; 'EU' mapea a region=eu
        # y 'US'/'any' a la búsqueda global: un puesto de EE. UU. no es elegible
        # España/LATAM por sí solo y el resto del pipeline ya filtra idioma y modalidad.
        params: dict = {"category": "sales", "limit": "100", "sort": "posted_at", "order": "desc"}
        if query.market == "ES":
            params["countries"] = "ES"
        elif query.market == "EU":
            params["regions"] = "eu"
        elif query.market == "LATAM":
            params["regions"] = "latam"
        offset, pages = 0, 0
        # Escrapeo amplio (A2): el corte real lo da meta.total / última página corta;
        # el techo de 15 páginas (1.500 ofertas) solo limita pools mucho mayores
        # que los observados (~300 por mercado).
        while pages < 15:
            data = json.loads(await fetch(self.BASE + "/jobs/search",
                                          {**params, "offset": str(offset)}, ttl=1800))
            if not isinstance(data, dict) or not isinstance(data.get("data"), list):
                raise ProviderError("El formato de FreeHire ha cambiado")
            batch = []
            for row in data["data"]:
                if not isinstance(row, dict) or not row.get("public_slug") or not row.get("url"):
                    continue
                reality = row.get("reality") if isinstance(row.get("reality"), dict) else {}
                if reality.get("class") not in self.KEEP_REALITY:
                    continue
                batch.append(Candidate(row["public_slug"], row))
            if batch:
                yield batch
            pages += 1
            meta = data.get("meta") or {}
            total = meta.get("total") if isinstance(meta.get("total"), int) else 0
            if offset + 100 >= total or len(data["data"]) < 100:
                break
            offset += 100


class GetOnBoard:
    code = "getonbrd-public"
    name = "Get on Board"
    provider = "official_json_v0"
    url = "https://www.getonbrd.com"

    async def batches(self, query):
        # Escrapeo amplio (A2): el corte real lo da meta.total_pages; el techo solo
        # protege frente a un API que ignore la paginación.
        for page in range(1, 11):
            data = json.loads(await fetch("https://www.getonbrd.com/api/v0/categories/sales/jobs", {"per_page": 100, "page": page}, ttl=3600))
            if not isinstance(data, dict) or not isinstance(data.get("data"), list):
                raise ProviderError("Get on Board ha cambiado su formato")
            yield [Candidate(str(row["id"]), row) for row in data["data"] if isinstance(row, dict) and row.get("id")]
            if page >= data.get("meta", {}).get("total_pages", 1):
                break


REGISTRY[GetOnBoard.code] = GetOnBoard()
REGISTRY[FreeHire().code] = FreeHire()
REGISTRY[WeRemoto.code] = WeRemoto()
