---
agent: buffy
status: validated
branch: fix/motor-status-d1-20261217
pr: 274
touches: sites/engine/worker.js, tests/engine/status.mjs, tests/engine/funnelcaido.mjs, tests/engine/panelcounts.mjs, apps/web/app/api/admin/overview/route.ts, docs/STATUS.md
date: 2026-12-17
---
El motor devolvió 503 `D1 DB is overloaded` en `/api/status` y `/api/audit` sin reintento al cruzar la ventana de 10 s de D1; el panel lo leyó como «El motor no responde» y disparó el aviso. Se extiende el reintento de una lectura sobrecargada (1,2 s) a status, audit, listado admin y búsqueda de alumna, y se ordena la carga del resumen (status antes que el embudo). No se toca el catálogo ni Supabase.
