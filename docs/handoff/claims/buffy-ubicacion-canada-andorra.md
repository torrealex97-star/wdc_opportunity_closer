---
agent: buffy
status: validated
branch: fix/ubicacion-canada-andorra-20261216
pr: 270
touches: apps/web/lib/usPlaces.ts, apps/web/lib/market.ts, apps/web/lib/offerScore.ts, tests/admin-auth/market.mjs, tests/admin-auth/freelance.mjs, tests/admin-auth/reprocess.mjs, tests/admin-auth/flow.mjs, docs/STATUS.md
date: 2026-12-16
---
Clasificación de ubicaciones pedida por el propietario: Canadá como US (`US_LATINO`), Andorra como España (`ES`) y Belice/Jamaica como `LATAM`. Pruebas unitarias actualizadas; sin escribir en Supabase ni aplicar reproceso.
