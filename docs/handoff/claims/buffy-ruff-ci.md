---
agent: buffy
status: validated
branch: ci/ruff-0.17.7-todo-20261220
pr: 285
touches: .github/workflows/quality.yml, requirements.txt, requirements-lock.txt, README.md, docs/STATUS.md
date: 2026-12-20
---
`verify` ejecuta `ruff check .` con la versión fijada en `requirements-lock.txt` (ruff 0.17.7) sobre todo el repo, en vez de solo `apps/api`, `scripts/openapi.py` y `tests/test_engine.py`. No se tocan despliegues, secretos, D1 ni Supabase.
