# Lote 3 · Empresas (2026-12-25)

Pregunta: **¿a qué empresa vigilo?** Capturas con datos inventados en `lote-3-empresas/`.

- **Todas las que contratan, no solo 16.** Antes la pantalla era una lista fija. Ahora salen las empresas con puestos aprobados, vengan del portal que vengan, y las vigiladas a mano van marcadas.
- **Se ordenan** por puestos buenos en 30 días, por lo reciente o por candidaturas, con filtros de puesto, mercado y nombre.
- **Responden:** candidaturas enviadas a cada empresa y cuántas tuvieron respuesta. Solo recuentos: no se lee quién las envió.
- **Al tocar una empresa:** puestos abiertos con enlace, dónde publica y, si se vigila, su última revisión.

## Reglas del cálculo
- El mismo puesto en varios portales cuenta una vez. «Norte», «Norte S.L.» y «norte.com» son la misma empresa.
- No salen anuncios sin empresa ni con empresa confidencial.
- Si no se pueden leer las candidaturas sale «—», no 0.

## Fallo corregido
- Las páginas propias mostraban como suyos todos los anuncios de la fuente común «company». Ahora solo tiene ese dato quien tiene fuente propia.

Cálculos en `lib/companyBoard.ts`, prueba en `tests/admin-auth/companyboard.mjs`.
