---
agent: buffy
status: validated
pr: 266
branch: fix/telegram-dias-20261215
touches: apps/web/lib/apifyCatalog.ts, tests/admin-auth/apify-inputs.mjs, docs/STATUS.md
date: 2026-12-15
---
Cambiar `scrapeLastNDays` de Telegram a número `7` según el esquema del actor (`integer`) y actualizar la prueba de `apify-inputs.mjs`. No incluye ejecutar el actor real, tocar Supabase ni desplegar.
