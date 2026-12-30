# Fuente guardada en los paneles de resultados

**Decisión de la pantalla:** ¿de dónde salieron las candidaturas que estoy mirando?

## Qué cambia para quien mira el panel
- «Resultados por fuente» explica bajo la tabla que cada candidatura cuenta por la fuente guardada al marcarla, también en ofertas del motor; si falta, se busca en la oferta externa.
- Si una fuente tiene candidaturas guardadas y ninguna oferta viva en el catálogo externo, su detalle lo dice en vez de dejar el «0» de Vivas sin explicación.
- «Resumen» y «Qué rinde cada proveedor» repiten la misma regla en una línea.

## Datos
- `student_applications.offer_source` guarda el código de fuente al marcar la candidatura (migración `20261230_student_application_source.sql`, aplicada el 2026-12-30).
- El marcador y el Resumen leen primero `offer_source`; si es null, cruzan `external_offers` como antes.
- «Vivas» sigue siendo solo anuncios vivos del catálogo externo: las ofertas del motor viven en D1 y no entran en esa columna.

## Comprobado
- `tests/browser/student.spec.ts`: la oferta del motor envía su `source_code` al marcar.
- `tests/admin-auth/ui.mjs`: fila de Himalayas con una candidatura del motor, aviso del detalle, nota del Resumen y `/api/admin/insights`.
- `tests/admin-auth/flow.mjs`: marcar por API una oferta del motor y verla en Resumen y marcador.
