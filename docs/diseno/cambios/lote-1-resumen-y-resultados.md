# Lote 1 · Resumen y Resultados por fuente (2026-12-25)

Pendiente de aprobación del dueño: sin fusionar ni publicar. Capturas con datos inventados en `lote-1-resumen-y-resultados/`.

## Qué cambia
- **Resumen:** seis cifras con su cambio frente al periodo anterior, «Qué hacer ahora», y gráficos de ofertas buenas por día, meta de España, recorrido de alumnas, candidaturas por semana y ofertas vivas por mercado, cobro, puesto y modalidad.
- **Resultados por fuente:** candidaturas, respuestas, entrevistas, ofertas recibidas y coste por entrevista; comparación por fuente, mercado, puesto, cobro o modalidad; detalle lateral (pantalla completa en móvil).
- **Filtros** de periodo, mercado, puesto, cobro y modalidad en las dos; tocar una barra también filtra. Se recalcula en el navegador.
- **Cabecera:** las pantallas de cada módulo son pestañas arriba; en móvil, un selector con todas las secciones. Nombres y menú, iguales.
- **Piezas compartidas** en `components/charts.tsx` y estilos `pn-` en `globals.css`.

## Diferencias con el diseño aprobado
- «Contratadas» se llama «Ofertas recibidas»: la app guarda la oferta recibida, no la firma del contrato.
- Se añade «No lo dice» en cobro y modalidad; presencial e híbrido van juntos porque el dato no los distingue.
- «Ajustar esta fuente» es «Ver en Panel de fuentes»: los ajustes llegan con el lote 3.
- «Alumnas sin entrar» y no «sin acceso»: no consta si el correo se envió.
- Se conservan dinero del mes, objetivo del día y fuentes gratis.

## Fallos corregidos
- El motor parado se avisaba dos veces en el Resumen (`ui.mjs`, «se avisa UNA vez»).
- En móvil el menú era una franja que había que arrastrar (`ui.mjs`, selector con todas las secciones).

## Límites
- No se guarda la fecha de la entrevista ni el motivo del rechazo.
- El gasto se anota por fuente: con otros filtros es «—».
