---
agent: buffy
status: validated
branch: test/motor-sqlite-20261222
pr: 293
touches: tests/engine/writeshape.mjs, docs/STATUS.md, docs/handoff/claims/buffy-motor-d1.md, docs/handoff/claims/buffy-funnel-d1.md, docs/handoff/claims/buffy-writeshape-sqlite.md
date: 2026-12-22
---
Añade a `tests/engine/writeshape.mjs` un caso con SQLite real (`node:sqlite` en memoria y adaptador mínimo de D1) que ejecuta `ensureSchema` y `migrateWriteShape` sobre una tabla `catalog_entries` legacy con rowid: comprueba que `source` se rellena y sobrevive a la reconstrucción, y que se recrean `catalog_recent` y `catalog_source_expiry`, con sus planes reales. No toca `worker.js` ni `run.sh`. Limpia las fichas de las PR #290 y #292 ya fusionadas.
