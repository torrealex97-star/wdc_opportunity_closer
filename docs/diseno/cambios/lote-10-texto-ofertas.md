# Lote 10 · Texto de las ofertas legible

**Petición del propietario (2026-12-28):** los títulos y textos de las ofertas no pueden salir en mayúsculas, en inglés ni con texto sin sentido; hay que normalizarlo todo para que esté bien escrito. La captura mostraba cuatro tarjetas de alumnas: un título y un salario en inglés, un título en mayúsculas y un «salario» que era un volcado de ubicación e idiomas.

## Qué cambia para la alumna
- **Títulos**: se quitan prefijos de anuncio («Buscamos…», «Se busca…»), las mayúsculas gritadas pasan a frase española conservando siglas (SDR, B2B, SaaS, H/M/X), se corrigen erratas evidentes («EXECUTIVO» → «ejecutivo») y se traducen expresiones conocidas de puesto y modalidad:
  - `German Speaking Business Developer (on-site)` → `Desarrollador de negocio con alemán (presencial)`
  - `Sales Closer` → `Closer de ventas`
  - `BUSCAMOS CLOSERS COMERCIALES – SECTOR FORMACIÓN` → `Closers comerciales – sector formación`
  - `CLOSER - EXECUTIVO(A) DE VENTAS Remote` → `Closer – ejecutivo(a) de ventas (remoto)`
  - `Closer High Ticket` → `Closer de high ticket`
- **Compensación**: se traduce y formatea la frase inglesa conocida (`Base Salary: Starting around $1,000 USD/month.` → `Salario base: desde unos 1.000 USD/mes.`), se dejan intactas las españolas (`Salario base de 600 USD + comisiones.`, `24.000 €`) y lo que no es un importe se dice con honestidad: «La empresa no publica importe». Eso incluye plantillas («Importe no publicado») y volcados como el de la captura («Location & Workplace: … Languages: … Pay & Bonus: …»).
- **Dónde**: tarjeta y ficha (`OfferCard`), radar, «Hoy», correos de ofertas, candidatura asistida (título guardado y mensaje), práctica de una candidatura, «Probar ofertas» (lista oculta y CSV). El mismo criterio en todo lo que ve la alumna.

## Qué NO cambia
- Los datos guardados (`original_title`, `compensation`, descripción) siguen siendo la evidencia literal del anuncio; los catálogos de administración que muestran la evidencia no se tocan.
- No se inventan cifras, ni puestos, ni traducciones de títulos que no estén en el glosario: esas palabras se conservan.
- El motor no se despliega en esta sesión; el arreglo de extracción viaja en el código y se aplica cuando el propietario publique el motor.

## Origen del volcado de la captura
`sites/engine/worker.js` (`payEvidence` → `payFromDescription`) devolvía los primeros 180 caracteres de la línea desde el principio si contenía una pista de pago y un importe en cualquier parte. Ahora empieza en la pista de pago más cercana anterior a un importe y, si la línea mezcla secciones sin una cláusula de pago, no devuelve nada. Se replica en `apps/api/career/opportunities.py` con `pay_excerpt`.

## Piezas
- `apps/web/lib/offerText.ts`: `displayTitle` y `payText` (puro, sin red ni BD).
- `apps/web/components/offerFacts.ts`: `hasPay` usa `payText`.
- `sites/engine/worker.js`: `payEvidence`; `tests/engine/paytext.mjs`.
- `apps/api/career/opportunities.py`: `pay_excerpt`; prueba en `tests/test_opportunities.py`.
- `tests/admin-auth/offertext.mjs` (en `run.sh`).

## Comprobado
- **Tested:** `offertext.mjs` 6/6 bloques, `tests/engine/paytext.mjs`, `preview.mjs` 6/6, `email-templates.mjs` 7/7, `alerts.mjs` 15/15, `application.mjs`, `practicecontext.mjs`, `surface.mjs` 11/11, `pytest tests/test_opportunities.py` 26, `npm run typecheck`, `npm run design`, `npm run build`, `node tests/orphan-refs.mjs`, `node tests/secrets.mjs` y `git diff --check`.
- **Revisión posterior (2026-12-28):** se quitó lógica muerta (`modeEs`, siglas que se mapeaban a sí mismas, una errata con estructura de lista para un solo caso), se acortó el glosario de pago (se quitaron `months/years/hours/weeks/days` sueltos, que daban «2 mes») y se corrigieron dos efectos secundarios: una cláusula de pago española larga (>160 caracteres) se ocultaba como volcado (ahora se rescata hasta 200) y `Closer High Ticket` se quedaba en inglés (ahora es `Closer de high ticket`, como `High-Ticket Sales Closer`).
- **Sin comprobar:** no se abrió la app en el navegador ni se ejecutaron las pruebas de navegador; no se desplegó el motor ni la web. La traducción de títulos es por glosario de expresiones conocidas: un título inglés fuera del glosario conserva esas palabras, y una compensación con inglés no reconocible se oculta como no publicada.
