---
agent: buffy
status: validated
branch: fix/motor-d1-20261222
pr: 290
touches: sites/engine/worker.js, tests/engine/funnelcaido.mjs, tests/admin-auth/run.sh, docs/STATUS.md, docs/handoff/claims/buffy-motor-d1.md
date: 2026-12-22
---
Arregla el fallo intermitente del embudo por D1 sobrecargada sobre `origin/main` (que ya tiene la PR #280) y verifica la versión desplegada: el Worker en producción es anterior a la #280 («tras 2 intentos» en vez de 3) y su guardián de cuota sigue en topes del plan gratuito. Añade copia en memoria del aislado de la última medición buena (6 h), hace que un fallo de `cache.put` no descarte una medición nueva y añade 3 pruebas a `tests/engine/funnelcaido.mjs` (registrado en `run.sh`). No se despliega (sin credenciales de Cloudflare): el propietario debe ejecutar `cd sites/engine && npx wrangler deploy`; no se tocan D1, Supabase, secretos ni los hunks ajenos sin commitear del árbol principal.
