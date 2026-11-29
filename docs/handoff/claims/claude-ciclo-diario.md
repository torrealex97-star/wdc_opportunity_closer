---
agent: claude-cloud
status: validated
branch: claude/sweet-heisenberg-vb3mx2
pr: none
touches: apps/web/lib/autoReview.ts, apps/web/lib/collectors.ts, apps/web/lib/external.ts, apps/web/lib/reviewReasons.ts, apps/web/lib/sourceControl.ts, tests/admin-auth/autoreview.mjs, tests/admin-auth/api-shapes.mjs, tests/admin-auth/infojobs.mjs, docs/ops/CICLO_DIARIO.md, docs/ops/PROMPT_CICLO_DIARIO.md, apps/web/lib/market.ts
date: 2026-11-29
---
Primer ciclo diario de operación: frescura < 10 días en la revisión automática (`caducada`), término de búsqueda guardado en
`raw.query` para las APIs oficiales y Jooble sin términos de comercial genérico. Detalle, medidas y pendientes en `docs/ops/CICLO_DIARIO.md`.
Falta abrir la PR (a la espera de la orden del propietario) y medir el efecto en el cron de mañana.
