---
agent: buffy
status: validated
branch: fix/review-fase4-20261220
pr: 289
touches: sites/engine/worker.js, tests/engine/reviewfase4.mjs, tests/engine/freelancer_detalle.mjs, tests/engine/subrequests.mjs, tests/admin-auth/run.sh, docs/STATUS.md, docs/handoff/claims/buffy-review-fase4.md
depends_on: buffy-review-fase3, buffy-motor-status-d1
date: 2026-12-20
---
Corrige con pruebas los cinco hallazgos de la fase 4 del code review del motor: claim atómico y lease en `/api/collect` (sin doble pasada concurrente), `fetchCost` con reintentos, JobToday ciudades con fallo total y parcial declarados, filtro de rol en los extractores que faltaban y fechas inválidas con `safeIso`. No incluye ni modifica los hunks ajenos de `sites/engine/worker.js` ni de los tests compartidos del motor, que siguen sin commitear en el árbol; no toca red, D1/Supabase real, secretos, deploy ni merge.
