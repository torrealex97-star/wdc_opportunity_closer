---
agent: buffy
status: validated
branch: fix/centro-coste-review-20261222
pr: 296
touches: apps/web/lib/commandCenter.ts, apps/web/lib/qualifiedCost.ts, apps/web/components/CommandCenter.tsx, tests/admin-auth/commandcenter.mjs, tests/admin-auth/flow.mjs, tests/admin-auth/ui.mjs, docs/STATUS.md, docs/DASHBOARD_METRICS.md, docs/handoff/claims/buffy-centro-coste-review.md
date: 2026-12-22
---
Code review del coste por oferta cualificada del Centro de mando (ya fusionado en `main` como `55758d1`): se corrige la atribución del gasto de Bright Data para Google Jobs (`brightdata-google` → `google-jobs` si no es asíncrono), el coste de mercados sin gasto atribuido (— en vez de 0), la tabla por fuente con 0 cualificadas, el aviso de truncado y se simplifica el cálculo. No se toca Supabase, no se despliega y no se modifica el árbol principal.

Rama subida y PR #296 abierta (`0f715f7`, con `origin/main` fusionado). CI `verify`, `web-admin` y CodeQL en rojo porque GitHub Actions no inicia los jobs por facturación (0 pasos, 6–8 s: «recent account payments have failed or your spending limit needs to be increased»). No se fusiona. Siguiente acción: regularizar la facturación de GitHub Actions y fusionar #296 con merge commit cuando `verify` y `web-admin` salgan verdes; después borrar la ficha y anotar la fusión en `docs/handoff/archive/2026-12.md`.
