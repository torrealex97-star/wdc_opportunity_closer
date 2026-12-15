---
agent: buffy
status: validated
pr: 262
branch: feat/reproceso-fuentes-20261215
touches: apps/web/components/AdminShell.tsx, apps/web/components/ReprocessSources.tsx, apps/web/lib/reprocessRun.ts, tests/admin-auth/flow.mjs, tests/admin-auth/mock-services.mjs, tests/admin-auth/reprocess-run.mjs, tests/admin-auth/run.sh, tests/admin-auth/ui.mjs, docs/STATUS.md
date: 2026-12-15
---
Añadir en Fuentes un botón visible solo para el propietario que lanza el reproceso en seco y, tras confirmar, aplica por lotes con el cursor, sin tocar el estado editorial. No incluye ejecutar contra Supabase real ni desplegar.
