---
agent: buffy
status: validated
branch: fix/ruff-0.17.7-resto-20261219
pr: 284
touches: scripts/apify_trial.py, scripts/audit_sources.py, scripts/boards_collect.py, scripts/export_company_pages.py, scripts/export_training_courses.py, scripts/jobspy_collect.py, scripts/scrapling_collect.py, scripts/workable_collect.py, tests/test_apify_portals.py, tests/test_apify_trial.py, tests/test_boards_collect.py, tests/test_classification.py, tests/test_collection.py, tests/test_company_pages_seed.py, tests/test_excellence_selection.py, tests/test_freehire.py, tests/test_funnel.py, tests/test_integrations.py, tests/test_jobspy_collect.py, tests/test_orchestrator.py, tests/test_scrapling_collect.py, tests/test_source_catalog_export.py, tests/test_source_strategy.py, tests/test_verification.py, tests/test_weremoto.py, tests/test_workable_collect.py, docs/STATUS.md
date: 2026-12-19
---
Corrige los avisos de `ruff 0.17.7` que quedaban fuera de las rutas de `verify` (en `scripts/` y `tests/`) para que `ruff check .` pase en todo el repo. Sin cambios de comportamiento ni deploy; no toca D1, Supabase, secretos ni el árbol principal sucio.
