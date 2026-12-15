---
agent: buffy
status: validated
pr: 265
branch: fix/ubicaciones-extranjeras-20261215
touches: apps/web/lib/usPlaces.ts, apps/web/lib/market.ts, tests/admin-auth/market.mjs, docs/STATUS.md
date: 2026-12-15
---
Corregir la clasificación de ubicaciones extranjeras ambiguas (Toronto, CA; Tbilisi, Georgia; Belize; Jamaica; Dublín, IE) sin romper Cañada, Alicante, y añadir esas pruebas en `market.mjs`. No incluye ejecutar actores, tocar Supabase real ni desplegar.
