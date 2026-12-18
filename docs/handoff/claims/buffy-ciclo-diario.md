---
agent: buffy
status: in_progress
branch: feat/ciclo-diario-autonomo-20261218
touches: scripts/ciclo-diario.mjs, tests/engine/ciclo_diario.mjs, .github/workflows/ciclo-diario.yml, package.json, docs/ops/CICLO_DIARIO.md, docs/ops/REGISTRO_FUENTES.md, docs/ops/PROMPT_CICLO_DIARIO.md, docs/STATUS.md
date: 2026-12-18
---
Ciclo diario SOFIA no interactivo (`npm run ciclo-diario`) invocado por un workflow diario: mide las fuentes gratuitas del motor, aplica el umbral estricto >80 %, actualiza `CICLO_DIARIO.md` y `REGISTRO_FUENTES.md`, y sale en rojo si no cumple o si faltan credenciales. No toca Supabase ni Tavily ni envía mensajes.
