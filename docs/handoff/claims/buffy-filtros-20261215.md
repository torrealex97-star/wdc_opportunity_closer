---
agent: buffy
status: validated
branch: feat/filtros-fuentes-20261215
pr: 259
touches: apps/api/career/data/company_targets.json, apps/web/app/api/admin/external/route.ts, apps/web/lib/apifyCatalog.ts, apps/web/lib/companyPagesSeed.ts, apps/web/lib/market.ts, apps/web/lib/offerScore.ts, apps/web/lib/usPlaces.ts, apps/web/lib/reprocessOffers.ts, docs/LECCIONES_Y_METODO.md, docs/STATUS.md, tests/admin-auth/apify-inputs.mjs, tests/admin-auth/companypages.mjs, tests/admin-auth/freelance.mjs, tests/admin-auth/market.mjs, tests/admin-auth/reprocess.mjs, tests/admin-auth/run.sh, tests/engine/revision.mjs, tests/probe-company-pages.mjs, tests/test_company_pages_seed.py
date: 2026-12-15
---
Filtros de mercado y alcance: país extranjero explícito queda sin mercado (Canadá ya no cae en España ni en LatAm por defecto), Upwork filtra por España + LatAm hispana y términos en español, Telegram pide mensajes de 7 días, Adalab/Factoría F5/HACK A BOSS pasan a manual con nota medida y se añade reproceso en seco/aplicado de ofertas vivas sin tocar `editorial_status`.

No incluye: ejecución real de actores Apify, reproceso contra Supabase real, prueba de redes ni despliegue. La próxima pasada tras desplegar mide el efecto en aprobadas.
