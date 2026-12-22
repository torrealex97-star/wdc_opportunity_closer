---
agent: buffy
status: validated
branch: perf/motor-funnel-d1-20261222
pr: 292
depends_on: buffy-motor-d1
touches: sites/engine/worker.js, tests/engine/funnelcost.mjs, tests/engine/funnelcaido.mjs, tests/engine/writeshape.mjs, tests/engine/writebudget.mjs, tests/admin-auth/run.sh, docs/STATUS.md, docs/handoff/claims/buffy-funnel-d1.md
date: 2026-12-22
---
Reduce el coste en D1 de las dos consultas caras de `/api/funnel` sobre la rama de PR #290 (`fix/motor-d1-20261222`): índice cubriente `catalog_recent` y orden por `c.first_seen_at DESC, c.job_id` para el pool de 800 (sin B-tree temporal), y columna desnormalizada `catalog_entries.source` + índice `catalog_source_expiry` para el GROUP BY por fuente (sin joins en la rama normal). La fuente se escribe en las dos ramas de `ingestBatch` y se rellena una vez con marcador `schema_version=2`. Añade `tests/engine/funnelcost.mjs` y actualiza `funnelcaido`, `writeshape`, `writebudget` y `run.sh`. Medido en local con 13.253 anuncios reales en SQLite (pool 126,4 → 11,0 ms; grupo 119,4 → 1,98 ms; respuesta equivalente salvo timestamps). No desplegado ni medido en D1 real (sin credenciales de Cloudflare); no se tocan D1, Supabase, secretos ni los hunks ajenos del árbol principal.
