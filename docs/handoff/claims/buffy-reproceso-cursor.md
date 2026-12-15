---
agent: buffy
status: validated
pr: 267
branch: fix/reproceso-cursor-20261215
touches: apps/web/lib/reprocessOffers.ts, tests/admin-auth/reprocess.mjs, docs/STATUS.md
date: 2026-12-15
---
Hacer que el reproceso no avance `next_after` más allá de una escritura fallida (se corta en la fila fallida y la siguiente llamada la reintenta) y añadir pruebas en `tests/admin-auth/reprocess.mjs`. No incluye ejecutar contra Supabase real ni desplegar.
