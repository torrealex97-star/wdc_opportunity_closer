---
agent: buffy
status: validated
pr: 264
branch: fix/upwork-filtro-cascada-20261215
touches: apps/web/lib/apifyCatalog.ts, tests/admin-auth/apify-upwork-cascade.mjs, tests/admin-auth/run.sh, docs/STATUS.md
date: 2026-12-15
---
Corregir el filtro geográfico de Upwork para que la receta que realmente se lanza incluya España y LatAm, y añadir una prueba de la cascada. No incluye ejecutar actores de Apify, tocar Supabase real ni desplegar.
