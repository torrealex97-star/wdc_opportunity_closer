---
agent: buffy
status: validated
branch: fix/ubicacion-dubai-20261216
pr: 271
touches: apps/web/lib/usPlaces.ts, tests/admin-auth/market.mjs, docs/STATUS.md, docs/handoff/archive/2026-12.md
date: 2026-12-16
---
Las ofertas de Dubái/Emiratos en español son buenas ofertas: se quita Emiratos Árabes Unidos de las ubicaciones extranjeras descartadas. Andorra ya cuenta como España (PR #270). Pruebas unitarias actualizadas; sin escribir en Supabase.
