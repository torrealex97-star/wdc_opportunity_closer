# ADN visual actual de Women Digital Closer (Fase 0)

Fuente: `apps/web/app/globals.css` (`:root`), `docs/DESIGN.md` y capturas en `docs/diseno/capturas/antes/`.
Estado: *inspeccionado* (leído y visto en capturas con datos inventados). Nada se ha cambiado.

## Lo que se mantiene (es la marca)

| Pieza | Valor actual |
|---|---|
| Papel (fondo) | `--paper` crema seda; `--sheet` hoja casi blanca cálida; degradado suave de arriba abajo |
| Capa | `--inset` arena nude (campos, chips, barras vacías) |
| Acento suave | `--accent-soft` rosa empolvado (ítem activo, bloques de énfasis) |
| Acento y tinta | `--accent` burdeos terciopelo; `--ink` burdeos casi negro (texto) |
| Filete decorativo | `--gold` taupé/champán, solo líneas y el aro del icono, nunca texto |
| Estados | `--sage` verde oliva (bien), `--warning` ámbar profundo (revisar) y sus fondos suaves |
| Tipografía | Titulares en Cormorant Garamond (serif, peso 400, a veces cursiva); interfaz en DM Sans |
| Escala de texto | 10 / 12 / 14 / 18 / 22 px; titular de página 46 px |
| Forma | Radios pequeños (4–6 px botones y tarjetas, 14 px diálogos); casi sin sombras |
| Marca | Logo WDC en rojo arriba a la izquierda; frase cursiva y línea de puntos en la barra lateral |
| Tono de texto | Cercano, en segunda persona, frases cortas («Resuelve solo las dudas.», «Cómo vamos.») |
| Navegación | Barra lateral de 224 px; migas arriba; pestañas con filete burdeos |

Los valores hex exactos están en `globals.css`; no se copian aquí para no duplicar la fuente de verdad.

## Ruido (lo que falla, sin tocar la marca)

1. **Un solo aviso repetido en todas las pantallas.** Con el motor caído, cada pestaña abre con el mismo bloque de tres líneas y dos botones, y debajo salen otros 1–3 avisos «No se pudo…». El problema real queda enterrado.
2. **Todo pesa igual.** Tres botones burdeos idénticos seguidos (Resumen), tarjetas con borde fino por todas partes, tablas con la misma jerarquía que los titulares.
3. **La respuesta va escondida.** En el Resumen la pregunta es grande («¿Llegamos a 20?») pero la respuesta («Faltan 6») está en una píldora gris pequeña.
4. **Botón huérfano.** «Actualizar» flota solo, a la derecha, entre el aviso y la tarjeta principal.
5. **Gráficos con poca personalidad.** Barras planas de 4 px y cifras sueltas; no hay un gráfico propio de la marca.
6. **Paneles técnicos en lenguaje técnico.** Textos como «Falta STUDENT_ALERTS_ENABLED=1» o «ALERTS_SECRET» en pantalla de la propietaria.
7. **Móvil del panel.** Cabecera de tres filas antes del contenido y menú que se corta («M…»).
8. **Alumna, inicio.** La frase del día empuja el título hacia abajo y lo pega a su caja; los selectores de arena son anchos y pesados.
9. **Aviso de entorno local** («Inicia la aplicación con npm run dev») visible dos veces en la home local.

## Qué no se toca
Menú, nombres de secciones, logo, paleta, tipografías y la regla de DESIGN.md: desconocido ≠ cero, color nunca como único código.

## Limitación de las capturas
El contenedor no llega a `fonts.googleapis.com`; las capturas usan la serif y sans de reserva del sistema, no Cormorant ni DM Sans. Proporciones y color son fieles; la letra no.
