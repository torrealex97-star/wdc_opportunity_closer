---
agent: buffy
status: in_progress
branch: fix/centro-coste-review-20261222
touches: apps/web/lib/commandCenter.ts, apps/web/lib/qualifiedCost.ts, apps/web/components/CommandCenter.tsx, tests/admin-auth/commandcenter.mjs, tests/admin-auth/flow.mjs, tests/admin-auth/ui.mjs, docs/STATUS.md, docs/DASHBOARD_METRICS.md, docs/handoff/claims/buffy-centro-coste-review.md
date: 2026-12-22
---
Code review del coste por oferta cualificada del Centro de mando (ya fusionado en `main` como `55758d1`): se corrige la atribución del gasto de Bright Data para Google Jobs (`brightdata-google` → `google-jobs` si no es asíncrono), el coste de mercados sin gasto atribuido (— en vez de 0), la tabla por fuente con 0 cualificadas, el aviso de truncado y se simplifica el cálculo. No se toca Supabase, no se despliega y no se modifica el árbol principal.
