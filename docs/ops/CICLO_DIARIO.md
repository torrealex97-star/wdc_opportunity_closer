# Registro del ciclo diario de operación y scraping

Un bloque por día, el más reciente arriba: auditoría con cifras reales, decisiones, hipótesis para mañana y pendientes. Lo pide el encargo del propietario del 2026-11-29 («documentar las decisiones en un registro»). Niveles de evidencia como en `docs/STATUS.md` (*inspected* / *tested* / *verified*). Este registro vive aparte porque `docs/STATUS.md` supera 1 MB y no se puede subir desde las sesiones en la nube; quien tenga push desde su equipo puede copiar el resumen allí.

## 2027-01-01 · ciclo diario automático (run-29ee94cd-502f-4dae-b4d8-0ace3e6bd255)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: — (26/30)** · N=30 activas · 29/30 medidas · `cumple: false` · ventana 7 días 28/30 = 93,3 %.
- **Pasada:** `run-29ee94cd-502f-4dae-b4d8-0ace3e6bd255` · 2027-01-01T15:56:21.231+00:00 · completa: no · recogida: lanzada (run-29ee94cd-502f-4dae-b4d8-0ace3e6bd255).
- **Gratuitas que antes no daban y ahora sí:** **2** (freelancer-closer 0→5, jobicy-marketing 0→10). Frente a la línea base `run-363d9b37` (27/30): **1** (freelancer-closer) recuperadas.
- **Fuentes a cero:** `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** `remotojob` (ningún término respondió (closer: The operation was aborted due to timeout) · segunda vuelta intentada).
- **Dictamen:** **NO cumple**.
- **FALLO:** cobertura: cobertura INCOMPLETA: sin medir 1 de 30 — remotojob (ningún término respondió (closer: The operation was aborted due to timeout) · segunda vuelta intentada). Sin cobertura completa NO se calcula la tasa: la acción es medir esas fuentes | umbral: sin tasa todavía: 26/30 gratuitas dando y 1 sin medir — la tasa exige el catálogo entero. Acción: job en rojo y diagnóstico de las fuentes a cero/sin medir en el siguiente ciclo; no se baja el listón ni se retiran fuentes del denominador.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 180 | 286 |
| freehire-latam-closer | 97 | 208 |
| freehire-latam | 78 | 98 |
| freehire-closer | 60 | 100 |
| jobtoday-asesor-de-ventas | 46 | 47 |
| jobtoday-comercial | 37 | 47 |
| jobtoday-ventas | 28 | 47 |
| jobtoday-presencial-ciudades | 26 | 42 |
| jobtoday-vendedor | 25 | 51 |
| jobtoday-inmediato-ventas | 24 | 29 |
| jobtoday-remoto | 21 | 31 |
| jobtoday-comercial-telefonico | 20 | 36 |
| jobtoday-ventas-presencial | 17 | 27 |
| jobtoday-agente-comercial | 16 | 31 |
| jobtoday | 14 | 19 |
| jobtoday-telemarketing | 13 | 27 |
| jobicy-marketing | 10 | 11 |
| smartrecruiters | 10 | 10 |
| getonbrd | 7 | 56 |
| freelancer-closer | 5 | 7 |
| himalayas-closer | 4 | 46 |
| jobgether | 4 | 184 |
| jobtoday-closer-ciudades | 4 | 9 |
| workable-es | 3 | 34 |
| ats-greenhouse-cabify | 2 | 6 |
| workable-latam | 1 | 57 |
| ats-ashby-pennylane | 0 | 23 |
| remoteok | 0 | 63 |
| weworkremotely | 0 | 56 |
| remotojob | — | — |

## 2026-12-31 · ciclo diario automático (run-60573a2e-7655-4c58-b463-6ea135793712)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 86,7 % (26/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 28/30 = 93,3 %.
- **Pasada:** `run-60573a2e-7655-4c58-b463-6ea135793712` · 2026-12-31T14:17:13.543+00:00 · completa: sí · recogida: no lanzada (pasada reciente (1.2 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→6, remotojob 0→2, jobicy-marketing 0→14). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `workable-latam`, `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `workable-latam`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 199 | 287 |
| freehire-latam-closer | 186 | 263 |
| jobtoday-asesor-de-ventas | 46 | 47 |
| jobtoday-comercial | 39 | 47 |
| jobtoday-ventas | 30 | 47 |
| jobtoday-remoto | 28 | 35 |
| jobtoday-presencial-ciudades | 26 | 42 |
| freehire-closer | 25 | 161 |
| jobtoday-inmediato-ventas | 24 | 29 |
| jobtoday-vendedor | 24 | 65 |
| jobtoday-comercial-telefonico | 22 | 36 |
| jobtoday-ventas-presencial | 19 | 27 |
| jobicy-marketing | 14 | 15 |
| jobtoday-agente-comercial | 14 | 29 |
| freehire-latam | 11 | 100 |
| jobtoday-telemarketing | 11 | 24 |
| smartrecruiters | 10 | 10 |
| getonbrd | 9 | 56 |
| jobtoday | 8 | 14 |
| freelancer-closer | 6 | 7 |
| himalayas-closer | 4 | 49 |
| jobgether | 4 | 182 |
| jobtoday-closer-ciudades | 3 | 7 |
| workable-es | 3 | 35 |
| ats-greenhouse-cabify | 2 | 6 |
| remotojob | 2 | 3 |
| ats-ashby-pennylane | 0 | 23 |
| remoteok | 0 | 62 |
| weworkremotely | 0 | 53 |
| workable-latam | 0 | 45 |

## 2026-12-30 · ciclo diario automático (run-6b63ed94-2545-403f-b4f0-66f20b3a748c)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: — (24/30)** · N=30 activas · 29/30 medidas · `cumple: false` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-6b63ed94-2545-403f-b4f0-66f20b3a748c` · 2026-12-30T14:52:25.900+00:00 · completa: no · recogida: no lanzada (pasada reciente (0.5 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **2** (freelancer-closer 0→6, jobicy-marketing 0→15). Frente a la línea base `run-363d9b37` (27/30): **1** (freelancer-closer) recuperadas.
- **Fuentes a cero:** `himalayas-closer`, `jobgether`, `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `himalayas-closer`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `jobgether`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** `remotojob` (ningún término respondió (ventas: The operation was aborted due to timeout) · segunda vuelta intentada).
- **Dictamen:** **NO cumple**.
- **FALLO:** cobertura: cobertura INCOMPLETA: sin medir 1 de 30 — remotojob (ningún término respondió (ventas: The operation was aborted due to timeout) · segunda vuelta intentada). Sin cobertura completa NO se calcula la tasa: la acción es medir esas fuentes | umbral: sin tasa todavía: 24/30 gratuitas dando y 1 sin medir — la tasa exige el catálogo entero. Acción: job en rojo y diagnóstico de las fuentes a cero/sin medir en el siguiente ciclo; no se baja el listón ni se retiran fuentes del denominador.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 234 | 290 |
| freehire-latam-closer | 174 | 300 |
| freehire-closer | 148 | 246 |
| jobtoday-asesor-de-ventas | 46 | 47 |
| jobtoday-comercial | 41 | 47 |
| jobtoday-ventas | 32 | 47 |
| jobtoday-remoto | 28 | 34 |
| jobtoday-presencial-ciudades | 27 | 41 |
| jobtoday-inmediato-ventas | 24 | 29 |
| jobtoday-vendedor | 24 | 58 |
| jobtoday-comercial-telefonico | 21 | 35 |
| jobtoday-ventas-presencial | 19 | 27 |
| jobtoday-agente-comercial | 17 | 32 |
| freehire-latam | 15 | 97 |
| jobicy-marketing | 15 | 17 |
| jobtoday-telemarketing | 14 | 31 |
| smartrecruiters | 10 | 10 |
| jobtoday | 9 | 16 |
| freelancer-closer | 6 | 8 |
| getonbrd | 6 | 53 |
| workable-latam | 4 | 26 |
| jobtoday-closer-ciudades | 3 | 10 |
| workable-es | 3 | 35 |
| ats-greenhouse-cabify | 2 | 6 |
| ats-ashby-pennylane | 0 | 23 |
| himalayas-closer | 0 | 51 |
| jobgether | 0 | 183 |
| remoteok | 0 | 63 |
| weworkremotely | 0 | 54 |
| remotojob | — | — |

## 2026-12-29 · ciclo diario automático (run-01e7a234-2e32-4263-96c2-9a475bf670aa)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 86,7 % (26/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-01e7a234-2e32-4263-96c2-9a475bf670aa` · 2026-12-29T14:53:12.667+00:00 · completa: sí · recogida: no lanzada (pasada reciente (1.0 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→6, remotojob 0→1, jobicy-marketing 0→15). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `workable-latam`, `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `workable-latam`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 220 | 294 |
| freehire-closer | 66 | 133 |
| freehire-latam-closer | 64 | 109 |
| jobtoday-asesor-de-ventas | 46 | 47 |
| freehire-latam | 44 | 99 |
| jobtoday-comercial | 41 | 47 |
| jobtoday-ventas | 32 | 47 |
| jobtoday-vendedor | 29 | 73 |
| jobtoday-inmediato-ventas | 28 | 33 |
| jobtoday-presencial-ciudades | 28 | 44 |
| jobtoday-remoto | 25 | 35 |
| jobtoday-agente-comercial | 24 | 39 |
| jobtoday-comercial-telefonico | 21 | 35 |
| jobtoday-ventas-presencial | 19 | 28 |
| jobicy-marketing | 15 | 17 |
| jobtoday-telemarketing | 10 | 23 |
| smartrecruiters | 10 | 10 |
| himalayas-closer | 7 | 60 |
| jobtoday | 7 | 16 |
| freelancer-closer | 6 | 12 |
| getonbrd | 6 | 55 |
| jobtoday-closer-ciudades | 4 | 9 |
| workable-es | 3 | 35 |
| ats-greenhouse-cabify | 2 | 6 |
| jobgether | 2 | 187 |
| remotojob | 1 | 3 |
| ats-ashby-pennylane | 0 | 23 |
| remoteok | 0 | 62 |
| weworkremotely | 0 | 55 |
| workable-latam | 0 | 42 |

## 2026-12-28 · ciclo diario automático (run-f84b7710-3f66-4c3c-b245-2c36fff6ae10)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 83,3 % (25/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-f84b7710-3f66-4c3c-b245-2c36fff6ae10` · 2026-12-28T15:48:13.301+00:00 · completa: sí · recogida: no lanzada (pasada reciente (2.2 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **2** (freelancer-closer 0→7, jobicy-marketing 0→13). Frente a la línea base `run-363d9b37` (27/30): **1** (freelancer-closer) recuperadas.
- **Fuentes a cero:** `workable-es`, `remotojob`, `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `workable-es`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remotojob`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 139 | 284 |
| freehire-closer | 101 | 200 |
| freehire-latam-closer | 67 | 169 |
| jobtoday-asesor-de-ventas | 46 | 47 |
| jobtoday-comercial | 40 | 46 |
| freehire-latam | 38 | 96 |
| jobtoday-ventas | 31 | 46 |
| jobtoday-inmediato-ventas | 27 | 32 |
| jobtoday-presencial-ciudades | 27 | 44 |
| jobtoday-vendedor | 26 | 73 |
| jobtoday-comercial-telefonico | 20 | 34 |
| jobtoday-remoto | 19 | 28 |
| jobtoday-ventas-presencial | 19 | 28 |
| jobtoday-agente-comercial | 16 | 31 |
| jobicy-marketing | 13 | 15 |
| jobtoday-telemarketing | 10 | 23 |
| smartrecruiters | 10 | 10 |
| freelancer-closer | 7 | 13 |
| getonbrd | 7 | 58 |
| jobtoday | 7 | 13 |
| jobgether | 5 | 187 |
| himalayas-closer | 4 | 71 |
| jobtoday-closer-ciudades | 3 | 9 |
| ats-greenhouse-cabify | 1 | 5 |
| workable-latam | 1 | 57 |
| ats-ashby-pennylane | 0 | 23 |
| remoteok | 0 | 61 |
| remotojob | 0 | 2 |
| weworkremotely | 0 | 59 |
| workable-es | 0 | 32 |

## 2026-12-27 · ciclo diario automático (run-1ed4a214-822f-4b37-b9b8-d19cc490855d)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 90,0 % (27/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-1ed4a214-822f-4b37-b9b8-d19cc490855d` · 2026-12-27T13:37:51.884+00:00 · completa: sí · recogida: no lanzada (pasada reciente (1.1 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→7, remotojob 0→3, jobicy-marketing 0→10). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 135 | 283 |
| freehire-latam-closer | 134 | 288 |
| freehire-closer | 79 | 174 |
| jobtoday-asesor-de-ventas | 45 | 47 |
| jobtoday-comercial | 42 | 46 |
| jobtoday-vendedor | 42 | 75 |
| jobtoday-ventas | 33 | 46 |
| jobtoday-presencial-ciudades | 28 | 44 |
| jobtoday-remoto | 28 | 38 |
| jobtoday-inmediato-ventas | 24 | 29 |
| freehire-latam | 23 | 99 |
| himalayas-closer | 17 | 85 |
| jobtoday-comercial-telefonico | 17 | 33 |
| jobtoday-agente-comercial | 15 | 30 |
| jobtoday-ventas-presencial | 15 | 26 |
| jobtoday-telemarketing | 14 | 22 |
| jobicy-marketing | 10 | 12 |
| smartrecruiters | 9 | 10 |
| freelancer-closer | 7 | 14 |
| getonbrd | 7 | 61 |
| jobtoday-closer-ciudades | 6 | 9 |
| jobgether | 5 | 187 |
| jobtoday | 4 | 9 |
| remotojob | 3 | 11 |
| ats-greenhouse-cabify | 2 | 5 |
| workable-es | 1 | 33 |
| workable-latam | 1 | 45 |
| ats-ashby-pennylane | 0 | 23 |
| remoteok | 0 | 62 |
| weworkremotely | 0 | 61 |

## 2026-12-26 · ciclo diario automático (run-a341b80c-7a97-41ae-93a9-24448d05a7c1)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 86,7 % (26/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-a341b80c-7a97-41ae-93a9-24448d05a7c1` · 2026-12-26T13:26:38.673+00:00 · completa: sí · recogida: no lanzada (pasada reciente (0.9 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→7, remotojob 0→5, jobicy-marketing 0→9). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `workable-es`, `weworkremotely`, `remoteok`, `ats-ashby-pennylane`.
  - `workable-es`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `weworkremotely`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire-latam-closer | 157 | 216 |
| freehire | 154 | 286 |
| freehire-latam | 49 | 100 |
| jobtoday-asesor-de-ventas | 45 | 47 |
| jobtoday-comercial | 44 | 46 |
| freehire-closer | 40 | 88 |
| jobtoday-ventas | 37 | 46 |
| jobtoday-remoto | 36 | 48 |
| jobtoday-vendedor | 36 | 72 |
| jobtoday-presencial-ciudades | 31 | 47 |
| jobtoday-inmediato-ventas | 24 | 29 |
| jobtoday-comercial-telefonico | 21 | 33 |
| jobtoday-ventas-presencial | 17 | 26 |
| jobtoday-agente-comercial | 15 | 30 |
| jobtoday-telemarketing | 12 | 22 |
| getonbrd | 9 | 62 |
| jobicy-marketing | 9 | 11 |
| smartrecruiters | 8 | 20 |
| freelancer-closer | 7 | 12 |
| jobgether | 5 | 188 |
| jobtoday-closer-ciudades | 5 | 8 |
| remotojob | 5 | 7 |
| jobtoday | 4 | 7 |
| ats-greenhouse-cabify | 2 | 5 |
| himalayas-closer | 2 | 34 |
| workable-latam | 2 | 36 |
| ats-ashby-pennylane | 0 | 23 |
| remoteok | 0 | 62 |
| weworkremotely | 0 | 61 |
| workable-es | 0 | 6 |

## 2026-12-25 · ciclo diario automático (run-9c97426f-3b2c-440f-9cd8-7fbe2e761156)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 90,0 % (27/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-9c97426f-3b2c-440f-9cd8-7fbe2e761156` · 2026-12-25T13:30:49.658+00:00 · completa: sí · recogida: no lanzada (pasada reciente (1.4 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→7, remotojob 0→6, jobicy-marketing 0→5). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `workable-latam`, `remoteok`, `ats-ashby-pennylane`.
  - `workable-latam`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 150 | 283 |
| freehire-latam-closer | 91 | 211 |
| jobtoday-asesor-de-ventas | 45 | 48 |
| jobtoday-comercial | 44 | 48 |
| freehire-closer | 40 | 165 |
| jobtoday-ventas | 38 | 48 |
| jobtoday-vendedor | 34 | 87 |
| jobtoday-remoto | 33 | 62 |
| jobtoday-presencial-ciudades | 31 | 81 |
| jobtoday-agente-comercial | 28 | 48 |
| jobtoday-inmediato-ventas | 25 | 48 |
| jobtoday-comercial-telefonico | 23 | 48 |
| freehire-latam | 19 | 100 |
| jobtoday-ventas-presencial | 18 | 48 |
| jobtoday-telemarketing | 17 | 38 |
| getonbrd | 14 | 77 |
| smartrecruiters | 8 | 20 |
| freelancer-closer | 7 | 12 |
| remotojob | 6 | 11 |
| jobgether | 5 | 188 |
| jobicy-marketing | 5 | 6 |
| himalayas-closer | 4 | 21 |
| jobtoday | 4 | 6 |
| jobtoday-closer-ciudades | 4 | 9 |
| ats-greenhouse-cabify | 2 | 24 |
| workable-es | 2 | 13 |
| weworkremotely | 1 | 100 |
| ats-ashby-pennylane | 0 | 200 |
| remoteok | 0 | 98 |
| workable-latam | 0 | 10 |

## 2026-12-24 · ciclo diario automático (run-2232b3cc-668e-4de9-a515-d268910cfd2e)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: — (26/30)** · N=30 activas · 29/30 medidas · `cumple: false` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-2232b3cc-668e-4de9-a515-d268910cfd2e` · 2026-12-24T13:40:14.721+00:00 · completa: no · recogida: no lanzada (pasada reciente (1.3 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→8, remotojob 0→5, jobicy-marketing 0→4). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `workable-es`, `remoteok`, `ats-ashby-pennylane`.
  - `workable-es`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
  - `ats-ashby-pennylane`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
- **Sin medir:** `weworkremotely` (HTTP 429 (Retry-After 48) · Cloudflare 1015 (bloqueo de IP/ASN) · segunda vuelta intentada).
- **Dictamen:** **NO cumple**.
- **FALLO:** cobertura: cobertura INCOMPLETA: sin medir 1 de 30 — weworkremotely (HTTP 429 (Retry-After 48) · Cloudflare 1015 (bloqueo de IP/ASN) · segunda vuelta intentada). Sin cobertura completa NO se calcula la tasa: la acción es medir esas fuentes | umbral: sin tasa todavía: 26/30 gratuitas dando y 1 sin medir — la tasa exige el catálogo entero. Acción: job en rojo y diagnóstico de las fuentes a cero/sin medir en el siguiente ciclo; no se baja el listón ni se retiran fuentes del denominador.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 188 | 280 |
| freehire-closer | 158 | 239 |
| freehire-latam-closer | 141 | 290 |
| jobtoday-asesor-de-ventas | 44 | 48 |
| jobtoday-comercial | 44 | 48 |
| jobtoday-ventas | 41 | 48 |
| jobtoday-remoto | 32 | 62 |
| jobtoday-presencial-ciudades | 30 | 80 |
| jobtoday-agente-comercial | 29 | 48 |
| jobtoday-inmediato-ventas | 28 | 48 |
| jobtoday-vendedor | 28 | 88 |
| jobtoday-comercial-telefonico | 23 | 48 |
| jobtoday-ventas-presencial | 18 | 48 |
| freehire-latam | 16 | 100 |
| jobtoday-telemarketing | 16 | 39 |
| getonbrd | 15 | 78 |
| freelancer-closer | 8 | 13 |
| jobgether | 6 | 182 |
| smartrecruiters | 6 | 12 |
| remotojob | 5 | 7 |
| jobicy-marketing | 4 | 5 |
| jobtoday | 4 | 8 |
| jobtoday-closer-ciudades | 4 | 7 |
| ats-greenhouse-cabify | 2 | 24 |
| workable-latam | 2 | 22 |
| himalayas-closer | 1 | 25 |
| ats-ashby-pennylane | 0 | 196 |
| remoteok | 0 | 98 |
| workable-es | 0 | 6 |
| weworkremotely | — | — |

## 2026-12-23 · ciclo diario automático (run-95f1e85c-6e79-4c57-a98c-ec8793a168da)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 93,3 % (28/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-95f1e85c-6e79-4c57-a98c-ec8793a168da` · 2026-12-23T14:01:42.906+00:00 · completa: sí · recogida: no lanzada (pasada reciente (1.0 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→7, remotojob 0→4, jobicy-marketing 0→4). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `workable-latam`, `remoteok`.
  - `workable-latam`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 202 | 283 |
| freehire-latam-closer | 135 | 160 |
| freehire-closer | 100 | 169 |
| jobtoday-comercial | 44 | 48 |
| jobtoday-asesor-de-ventas | 43 | 48 |
| freehire-latam | 41 | 99 |
| jobtoday-ventas | 40 | 48 |
| jobtoday-vendedor | 37 | 88 |
| jobtoday-agente-comercial | 32 | 48 |
| jobtoday-presencial-ciudades | 30 | 79 |
| jobtoday-inmediato-ventas | 27 | 48 |
| jobtoday-comercial-telefonico | 22 | 48 |
| jobtoday-ventas-presencial | 18 | 48 |
| getonbrd | 16 | 82 |
| jobtoday-remoto | 14 | 35 |
| jobtoday-telemarketing | 10 | 29 |
| jobgether | 8 | 176 |
| smartrecruiters | 8 | 20 |
| freelancer-closer | 7 | 10 |
| jobicy-marketing | 4 | 5 |
| remotojob | 4 | 9 |
| jobtoday-closer-ciudades | 2 | 5 |
| workable-es | 2 | 13 |
| ats-ashby-pennylane | 1 | 212 |
| ats-greenhouse-cabify | 1 | 24 |
| himalayas-closer | 1 | 50 |
| jobtoday | 1 | 5 |
| weworkremotely | 1 | 100 |
| remoteok | 0 | 98 |
| workable-latam | 0 | 5 |

## 2026-12-22 · ciclo diario automático (run-cdc43272-5022-4278-a0dd-d58b68d10aa4)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 90,0 % (27/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-cdc43272-5022-4278-a0dd-d58b68d10aa4` · 2026-12-22T14:21:15.352+00:00 · completa: sí · recogida: no lanzada (pasada reciente (0.8 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **2** (freelancer-closer 0→6, jobicy-marketing 0→4). Frente a la línea base `run-363d9b37` (27/30): **1** (freelancer-closer) recuperadas.
- **Fuentes a cero:** `jobtoday`, `remotojob`, `remoteok`.
  - `jobtoday`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remotojob`: Acción: diagnosticar en el siguiente ciclo (términos, filtros, extracción o acceso) y registrar antes/después; se mantiene medida en el denominador y no se retira.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 167 | 285 |
| freehire-latam-closer | 108 | 295 |
| freehire-closer | 105 | 215 |
| jobtoday-asesor-de-ventas | 45 | 48 |
| jobtoday-comercial | 44 | 48 |
| jobtoday-ventas | 39 | 48 |
| freehire-latam | 33 | 98 |
| jobtoday-agente-comercial | 32 | 48 |
| jobtoday-vendedor | 30 | 87 |
| jobtoday-inmediato-ventas | 29 | 48 |
| jobtoday-remoto | 29 | 62 |
| jobtoday-presencial-ciudades | 28 | 80 |
| jobtoday-comercial-telefonico | 22 | 48 |
| jobtoday-ventas-presencial | 21 | 48 |
| jobtoday-telemarketing | 13 | 35 |
| getonbrd | 11 | 80 |
| jobgether | 11 | 172 |
| smartrecruiters | 9 | 20 |
| freelancer-closer | 6 | 7 |
| himalayas-closer | 4 | 19 |
| jobicy-marketing | 4 | 8 |
| jobtoday-closer-ciudades | 3 | 7 |
| workable-latam | 2 | 33 |
| ats-ashby-pennylane | 1 | 208 |
| ats-greenhouse-cabify | 1 | 23 |
| weworkremotely | 1 | 100 |
| workable-es | 1 | 9 |
| jobtoday | 0 | 4 |
| remoteok | 0 | 98 |
| remotojob | 0 | 1 |

## 2026-12-21 · ciclo diario automático (run-aa77bb6e-ea39-44ee-b350-c8c5f1b08948)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 96,7 % (29/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-aa77bb6e-ea39-44ee-b350-c8c5f1b08948` · 2026-12-21T15:46:52.443+00:00 · completa: sí · recogida: no lanzada (pasada reciente (1.2 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→7, remotojob 0→10, jobicy-marketing 0→6). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `remoteok`.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 174 | 289 |
| freehire-latam-closer | 95 | 188 |
| freehire-closer | 80 | 186 |
| jobtoday-comercial | 44 | 48 |
| jobtoday-asesor-de-ventas | 43 | 48 |
| freehire-latam | 41 | 99 |
| jobtoday-ventas | 38 | 48 |
| jobtoday-vendedor | 33 | 86 |
| jobtoday-inmediato-ventas | 30 | 48 |
| jobtoday-presencial-ciudades | 29 | 82 |
| jobtoday-remoto | 28 | 63 |
| jobtoday-agente-comercial | 26 | 48 |
| jobtoday-comercial-telefonico | 21 | 48 |
| jobtoday-ventas-presencial | 18 | 48 |
| jobtoday-telemarketing | 13 | 39 |
| getonbrd | 11 | 79 |
| jobgether | 10 | 176 |
| remotojob | 10 | 15 |
| smartrecruiters | 9 | 10 |
| freelancer-closer | 7 | 7 |
| jobtoday | 7 | 12 |
| jobicy-marketing | 6 | 12 |
| himalayas-closer | 4 | 90 |
| jobtoday-closer-ciudades | 3 | 6 |
| workable-es | 3 | 36 |
| workable-latam | 2 | 42 |
| ats-ashby-pennylane | 1 | 210 |
| ats-greenhouse-cabify | 1 | 24 |
| weworkremotely | 1 | 100 |
| remoteok | 0 | 98 |

## 2026-12-20 · ciclo diario automático (run-9c1f4a55-343f-4bb0-983d-3d37577f1edc)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 96,7 % (29/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 29/30 = 96,7 %.
- **Pasada:** `run-9c1f4a55-343f-4bb0-983d-3d37577f1edc` · 2026-12-20T12:23:19.353+00:00 · completa: sí · recogida: no lanzada (pasada reciente (1.2 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→7, remotojob 0→7, jobicy-marketing 0→8). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `remoteok`.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 183 | 276 |
| freehire-closer | 65 | 121 |
| freehire-latam-closer | 61 | 110 |
| jobtoday-comercial | 45 | 48 |
| jobtoday-asesor-de-ventas | 44 | 48 |
| jobtoday-ventas | 42 | 48 |
| freehire-latam | 40 | 98 |
| jobtoday-remoto | 33 | 65 |
| jobtoday-vendedor | 33 | 90 |
| jobtoday-agente-comercial | 26 | 48 |
| jobtoday-inmediato-ventas | 25 | 48 |
| jobtoday-comercial-telefonico | 24 | 48 |
| jobtoday-presencial-ciudades | 21 | 79 |
| jobtoday-ventas-presencial | 18 | 48 |
| himalayas-closer | 13 | 59 |
| getonbrd | 11 | 78 |
| jobtoday-telemarketing | 11 | 36 |
| smartrecruiters | 9 | 10 |
| jobgether | 8 | 178 |
| jobicy-marketing | 8 | 14 |
| freelancer-closer | 7 | 7 |
| jobtoday | 7 | 10 |
| remotojob | 7 | 14 |
| jobtoday-closer-ciudades | 6 | 15 |
| ats-ashby-pennylane | 5 | 208 |
| workable-es | 3 | 35 |
| workable-latam | 3 | 56 |
| ats-greenhouse-cabify | 1 | 24 |
| weworkremotely | 1 | 100 |
| remoteok | 0 | 98 |

## 2026-12-19 · ciclo diario automático (run-0d203124-e781-4a83-bd2e-859eeca00752)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 96,7 % (29/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 30/30 = 100,0 %.
- **Pasada:** `run-0d203124-e781-4a83-bd2e-859eeca00752` · 2026-12-19T12:31:05.417+00:00 · completa: sí · recogida: no lanzada (pasada reciente (0.9 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→6, remotojob 0→10, jobicy-marketing 0→7). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `remoteok`.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 141 | 275 |
| freehire-latam-closer | 49 | 225 |
| freehire-closer | 47 | 192 |
| jobtoday-comercial | 45 | 48 |
| jobtoday-ventas | 45 | 48 |
| jobtoday-asesor-de-ventas | 44 | 48 |
| jobtoday-vendedor | 38 | 89 |
| jobtoday-remoto | 29 | 65 |
| jobtoday-agente-comercial | 26 | 48 |
| jobtoday-inmediato-ventas | 25 | 48 |
| jobtoday-presencial-ciudades | 25 | 84 |
| jobtoday-comercial-telefonico | 24 | 48 |
| jobtoday-ventas-presencial | 18 | 48 |
| freehire-latam | 17 | 100 |
| jobtoday-telemarketing | 17 | 53 |
| jobtoday | 12 | 13 |
| getonbrd | 11 | 80 |
| jobgether | 11 | 175 |
| remotojob | 10 | 14 |
| jobtoday-closer-ciudades | 9 | 19 |
| smartrecruiters | 9 | 10 |
| jobicy-marketing | 7 | 13 |
| freelancer-closer | 6 | 7 |
| ats-ashby-pennylane | 5 | 208 |
| himalayas-closer | 5 | 82 |
| workable-es | 3 | 35 |
| workable-latam | 2 | 45 |
| ats-greenhouse-cabify | 1 | 24 |
| weworkremotely | 1 | 100 |
| remoteok | 0 | 98 |

## 2026-12-18 · ciclo diario automático (run-b9eca724-dfcf-4de1-a241-9acb4a950f39)

- **Punto de entrada:** `npm run ciclo-diario` (workflow `.github/workflows/ciclo-diario.yml`; sin Claude).
- **% de fuentes gratuitas dando ofertas: 96,7 % (29/30)** · N=30 activas · 30/30 medidas · `cumple: true` · ventana 7 días 30/30 = 100,0 %.
- **Pasada:** `run-b9eca724-dfcf-4de1-a241-9acb4a950f39` · 2026-12-18T17:33:33.040+00:00 · completa: sí · recogida: no lanzada (pasada reciente (0.1 h ≤ 6 h)).
- **Gratuitas que antes no daban y ahora sí:** **3** (freelancer-closer 0→4, remotojob 0→9, jobicy-marketing 0→4). Frente a la línea base `run-363d9b37` (27/30): **2** (freelancer-closer, remotojob) recuperadas.
- **Fuentes a cero:** `remoteok`.
  - `remoteok`: Cero real verificado: `tags=sales` da 99 fichas y 0 cualificadas; probados `spanish`, `latam`, `spain`, `europe`, `bilingual`, `customer-support`, `support`, `marketing` sin resultado útil. Acción: se mantiene medida en el denominador y no se retira; no hay filtro útil que aplicar (NO_DEMAND documentado en REGISTRO_FUENTES.md).
- **Sin medir:** ninguna.
- **Dictamen:** cumple.

| Fuente | Cualificadas | Revisadas |
|---|---|---|
| freehire | 171 | 286 |
| freehire-latam-closer | 171 | 268 |
| freehire-closer | 120 | 206 |
| freehire-latam | 76 | 100 |
| jobtoday-comercial | 45 | 48 |
| jobtoday-ventas | 45 | 48 |
| jobtoday-asesor-de-ventas | 44 | 48 |
| jobtoday-vendedor | 38 | 89 |
| jobtoday-agente-comercial | 26 | 48 |
| jobtoday-presencial-ciudades | 25 | 80 |
| jobtoday-comercial-telefonico | 24 | 48 |
| jobtoday-inmediato-ventas | 23 | 48 |
| jobtoday-remoto | 23 | 65 |
| jobtoday-ventas-presencial | 19 | 48 |
| jobtoday-telemarketing | 16 | 42 |
| getonbrd | 11 | 79 |
| jobgether | 11 | 174 |
| remotojob | 9 | 14 |
| ats-ashby-pennylane | 5 | 211 |
| freelancer-closer | 4 | 4 |
| himalayas-closer | 4 | 52 |
| jobicy-marketing | 4 | 9 |
| smartrecruiters | 3 | 20 |
| jobtoday | 2 | 4 |
| jobtoday-closer-ciudades | 2 | 7 |
| ats-greenhouse-cabify | 1 | 24 |
| weworkremotely | 1 | 100 |
| workable-es | 1 | 11 |
| workable-latam | 1 | 34 |
| remoteok | 0 | 99 |

## 2026-12-17 · ciclo 11 (jueves; ejecutado por el disparador diario)

Real = *verified* (base `jzchuizybyubtkownhlw`, solo lectura) y Tavily. No hubo cambios de código ni tests: el ciclo fue de medida y diagnóstico. Supabase volvió a responder hoy tras 9 ciclos bloqueados (09-17 dic).

**1. KPIs.** Total 7.176 ofertas · última 17-dic 06:29 UTC · 41 nuevas en 24 h.

**5b. Embudo 7 días (nuevas → perfil → aprobadas · %).** Upwork 348→269→14 (5 %, `score_bajo` 177) · google-jobs 137→137→86 (63 %) · talent 241→106→45 (42 %) · infojobs 116→99→31 (31 %, `comercial_sin_claridad` 55) · jooble 85→61→20 (33 %) · jsearch 54→54→42 (78 %) · tavily 30→19→2 · computrabajo 247→14→1 (`caducada`) · infoempleo 145→10→4 · milanuncios 5→4→3 · laborum 3→3→0.
**Mayor pérdida: Upwork (255 perdidas).** Leídas 5 reales de `score_bajo`: anuncios en inglés, para setters de agencias de EE. UU./Reino Unido (3 «Appointment Setter/Cold Caller», 1 SDR UK, 1 seguimiento inmobiliario US). La regla acierta: no son ofertas en español. Falso positivo de mercado: «Poland» y «United Kingdom» etiquetados LATAM (pendiente, no cambia aprobadas). InfoJobs (2.ª pérdida): 5 leídas = «Asesor Inmobiliario Independiente» y asesor comercial presencial → la regla acierta. Sin cambios de regla.

**5c. Cobertura (perfil→aprobadas, 7 días).** Huecos (<5 aprobadas): LATAM setter 23→3, LATAM cold caller 2→0, LATAM SDR 7→0, LATAM AE 29→0, US_LATINO setter 80→**1**, US_LATINO cold caller 26→**0**, US_LATINO AE 24→0, US_LATINO SDR 6→0, sin mercado 8→0. Sanos: ES closer 128→78, LATAM closer 87→61, ES setter 53→24, ES cold caller 32→16. Mayor demanda del hueco: **US_LATINO setter (80→1)**, casi todo Upwork en inglés → es pérdida legítima salvo ofertas bilingües; B4 propuesto: medir cuántas de esas 80 piden español.

**B4.** No ejecutado (sin cruce término→aprobadas por plataforma hoy). Propuesta: guardar `query` en `apify_runs` ya existe; falta el cruce con aprobadas.
**5d. Fuente nueva gratuita (explorada, no integrada).** Tavily devuelve ofertas reales de closer/setter en **himalayas.app** (Sophiesociety, closer high ticket), **remoterocketship.com/us/jobs/closer** (71 closers, con «ghost score») y **jobgether.com** (Atomic HR setter LATAM; ya entra por google-jobs). Himalayas y Remote Rocketship: no están en `external_offers`. Sin medir login/CAPTCHA/condiciones ni volumen de 10 días → pasa a siguiente ciclo con prueba de lectura.
**5e. Candidata de pago:** no hecha (sin tiempo; sigue `valig/linkedin-jobs-scraper`). Gasto hoy: 0 USD.
**5f. Recall (jueves; parcial).** 6 ofertas reales útiles de Tavily (7 días): 1 en base (Atomic HR, `withdrawn`), 5 no (Sophiesociety/Himalayas, Seenai y otras 3 de grupos de Facebook y Remote Rocketship). **Recall ≈ 1/6**, no 10: faltan fuentes (Himalayas, Remote Rocketship, grupos de Facebook = sin login, no accesible). Las de Facebook quedan fuera por login.

**B1.** Incidencias vencidas: 15 abiertas con `review_on` ≤ 17-dic (apify-cron, torre, facebook, upwork, trabajos, elempleo, talent, indeed, infojobs, linkedin, infoempleo, laborum, closer-engine, jooble) siguen sin actualizar: **no se escribieron** hoy (el esquema usa `state`; se deja para el ciclo con revisión por fuente). Upwork: aprobadas 7 días 14 (14-dic: 17).

**No hecho hoy:** B4 (experimento de término), B5 (integración), B6 (candidata de pago), B8 (sin código), actualización de `source_incidents` y de `REGISTRO_FUENTES.md`, recall completo de 10.
**Te toca a ti:** (1) confirmar que Supabase queda con permiso de lectura para el ciclo diario; (2) decidir si priorizo Himalayas/Remote Rocketship como fuente nueva; (3) decidir qué hacemos con `apify-torre` y el secreto `ENGINE_URL` (del 14-dic).

## 2026-12-14 · ciclo 10 (lunes; ejecutado a mano desde el equipo del propietario)

Formato §19 + puntos 5b-5f del Anexo B. Real = *verified* (base `jzchuizybyubtkownhlw`, solo lectura) e *inspected* (registros de Actions y `/api/status`). El ciclo no ejecutó tests ni cambios de código; el arreglo del enriquecimiento se hizo después, en la rama `fix/enrichment-time` (PR #246).

**Fase 0.** Supabase y Tavily cargados; push disponible. El motor **no se pudo medir**: `GET /api/funnel` devuelve **HTTP 503** («lectura de D1 sobrecargada tras 2 intentos: D1 DB is overloaded»). Por eso el 80 % de gratuitas dando ofertas es **«—» con causa**, no un cero. `/api/status` sí responde: `raw_items` **47.939**, catálogo vigente **13.590**, escrituras del mes **138.816 / 2.550.000**, del día **8.395 / 72.250**.

**1. KPIs (24 h).** Nuevas **233** · de perfil **131** · **aprobadas de perfil 49** · borradores **0** · `needs_review` **14** · Apify **0,4188 USD** hoy.

**2. Ranking (7 días: nuevas → de perfil → aprobadas · % de perfil aprobado · pérdida dominante).**

| Fuente | Nuevas | Perfil | Aprobadas | % | Pérdida top |
|---|---|---|---|---|---|
| apify-upwork | 540 | 442 | 17 | 4 % | `score_bajo` 325 |
| apify-infoempleo | 264 | 14 | 6 | 43 % | `comercial_sin_claridad` 6 |
| apify-computrabajo | 218 | 21 | 1 | 5 % | `caducada` 13 |
| apify-talent | 202 | 91 | 51 | 56 % | `comercial_sin_claridad` 26 |
| google-jobs | 171 | 169 | 116 | 69 % | `sin_descripcion` 19 |
| apify-infojobs | 99 | 88 | 23 | 26 % | `comercial_sin_claridad` 52 |
| jooble | 72 | 46 | 12 | 26 % | `comercial_sin_claridad` 15 |
| rapidapi-jsearch | 66 | 65 | 49 | 75 % | `mercado_dudoso` 14 |
| apify-elempleo | 31 | 1 | 0 | 0 % | `no_es_oferta` 1 |
| tavily | 20 | 8 | 1 | 13 % | `score_bajo` 4 |
| apify-milanuncios | 4 | 4 | 3 | 75 % | `caducada` 1 |
| apify-laborum | 2 | 2 | 0 | 0 % | `no_es_oferta` 2 |
| company | 2 | 0 | 0 | — | — |

**B1. Cerrar lo de ayer.** No hay bloque de ciclo entre el 09 y el 13. Causa medida en Actions: `engine-review.yml` falló el 12-12 (dos veces) y el 13-12 con «**Falta el secreto ENGINE_URL**: la revisión diaria no puede medir»; `engine-collect.yml` falló el 12-12, el 13-12 04:40 y hoy 14:30 porque `/api/funnel` devolvió **500/503** (D1). La tarea diaria de SOFIA no es un workflow: no deja rastro en Actions, así que su ausencia no se puede verificar desde aquí.

- **Upwork con `compact:false` (medido, *verified*):** 08-dic 100 nuevas / 0 con descripción / 0 aprobadas · 09-dic 100/100/**4** · 10-dic 91/91/**4** · 12-dic 95/95/**3** · 13-dic 97/97/**1** · 14-dic 57/57/**5**. La descripción pasa de 0 % a 100 %: **KEEP**. La aprobación sigue en 1-5 por pasada: el cuello no era la descripción.
- **Enrichment con reintentos (12-07):** en 14 días solo **7** ofertas llevan `detail_checked_at`, **1** acabó con texto y **1** aprobada; hay **766** sin descripción. El proceso no está corriendo a escala: causa a investigar (no es falta de candidatas).
- **Apify:** tope mensual **15,00 USD**, gasto del mes **6,8489**, hoy **0,4188**, **3 ejecuciones en curso**. Una de ellas, `apify-torre` (`C9yinC3FaxDb1QnkR`), lleva **RUNNING desde el 24-nov**: coste e `items_new` «—» y hay que cerrarla con causa.
- **Incidencias vencidas (`source_incidents`, 13 abiertas):** `torre` (08-dic) y doce con fecha 09-10 dic (apify-facebook, apify-upwork, apify-trabajos, apify-elempleo, apify-talent, apify-cron, apify-laborum, closer-engine, apify-indeed, apify-infojobs, apify-linkedin, apify-infoempleo, jooble). No se actualizaron en la base en este ciclo: quedan listadas con la medida de hoy.

**Enriquecimiento: causa medida y arreglo (PR #246).** El paso entraba después de Apify y vigencia con la reserva de la revisión ya descontada: le quedaban menos de 4 s y no leía ninguna ficha. Medido: **13** ofertas en cola (12 Upwork, 1 Computrabajo), **0** intentos y `detail_attempts` nulo desde el 04-dic. Además, **82** ofertas vivas tienen descripción de 1-39 caracteres y la consulta solo pedía nulas o vacías.
- **Arreglo:** `DETAIL_RESERVE_MS = 8_000` reserva un reloj propio antes de leer; el cron registra `etapa=detail` con `checked`, `enriched`, `skipped` y si se cortó; `descriptionEnrich.ts` hace dos consultas (nulas o vacías, y 1-39 caracteres) y deduplica.
- **Rojo→verde (tested):** rojo `descriptionenrich.mjs` 8/9 (la corta no entraba, `0 !== 1`) y `cronbudget.mjs` en `plan.start` (`17000 !== NaN`); verde 9/9, `cronbudget.mjs` completo, `npm run typecheck` exit 0 y `git diff --check` limpio.
- **Límite:** `flow.mjs` no se ejecutó en local (necesita servidor); la consulta `imatch` no se probó contra el PostgREST real.

**5b. Embudo: la mayor pérdida es Upwork (442 de perfil → 17 aprobadas; 425 perdidas, 325 por `score_bajo`).** Leídas 5 reales: «Appointment Setter (DM/cold outreach) for AI search agency - UK local businesses» (Moldavia), «MCA Appointment Setter / Cold Caller» (EE. UU.), «Commission cold callers» (Canadá), «Dubai-Based B2B Field Lead Generation» (Suecia) y «Appointment Setter: book video calls…» (Alemania). Son inglés y mercados fuera de España/LatAm: **la regla acierta**; el fallo es el alcance de la búsqueda de Upwork, no el filtro.

**5c. Cobertura (7 días, perfil → aprobadas).** ES: closer 137→88 · setter 78→32 · cold caller 40→19 · AE 152→38. LATAM: closer 111→74 · setter 70→**5** · cold caller 11→**1** · AE 32→**0**. US_LATINO: closer 70→12 · setter 143→**1** · cold caller 38→**0** · AE 29→**0**. Sin mercado: 5 de perfil, 0 aprobadas. **Huecos (< 5 aprobadas):** setter US_LATINO, cold caller US_LATINO, cold caller LATAM, AE LATAM, setter LATAM (justo en 5).

**B4. Términos de Upwork (7 días: nuevas → perfil → aprobadas).** `setter` 157→148→**5** · `sales closer` 100→78→**4** · `cold calling` 97→63→**1** · `high ticket closer` 95→73→**3** · `appointment setter` 91→80→**4**. `cold calling` es el peor (1 de 63 de perfil); `setter` da más volumen y más aprobadas. Sin cambio hoy: la muestra es pequeña y el problema medido es el mercado, no el término.

**5d. Fuente nueva gratuita:** no hecha (tiempo del ciclo). Siguiente: `torre` y `remoterocketship`, con la guarda de URL ya permitida.
**5e. Candidata de pago:** no hecha. Siguiente: `valig/linkedin-jobs-scraper` con `titleInclude` (esquema y precio ya leídos el 05-dic).
**5f. Recall:** no hecho, y hoy tocaba (lunes). Causa: el ciclo se fue en la medida y el diagnóstico de B1.

**8. Incidencias de hoy.** (1) `engine-review` sin el secreto `ENGINE_URL`: 3 ejecuciones rojas seguidas. (2) `/api/funnel` con D1 sobrecargada: la medida del motor y el umbral del 80 % no se pueden leer. (3) `apify-torre` en RUNNING desde el 24-nov. (4) Enrichment parado: 7 marcas en 14 días para 766 ofertas sin descripción.

**9. Plan de mañana.** 1) Medir el motor en cuanto D1 responda y dejar la cifra del 80 % con su fecha. 2) Investigar por qué el enrichment solo marcó 7 ofertas (cola, tope por pasada o fallo del worker). 3) Cerrar `apify-torre` con coste y causa, y revisar las 13 incidencias vencidas.

**No hecho hoy:** B5 (fuente nueva), B6 (candidata de pago), B7 (recall del lunes), actualización de `source_incidents`, y la medida del motor (503).

**Te toca a ti:** (1) añadir el secreto `ENGINE_URL` en GitHub (Settings → Secrets → Actions); sin él la revisión diaria no mide. (2) Decidir si se cierra `apify-torre` como fallida. (3) Confirmar si el enrichment debe correr en el cron de la web o en el motor.

## 2026-12-08 · ajustes por orden del dueño (tras renovar la clave de Apify)

Real = *verified* (lectura en base). Apify vuelve a entregar desde el 12-08 02:31 UTC (Elempleo 0,495 USD, Upwork 0,101, Infoempleo 0,048; mes 4,59 de 15 USD; permiso diario ≈ 0,46 USD).
**Causa de «Apify a 0»:** no era una clave rota: la cuenta agotó los 5 USD del plan (HTTP 403 `platform-feature-disabled` el 05/06/07-dic). Los «intentos sin resultado» son una ventana móvil de 24 h: no hay nada que reiniciar.
**Cambios:** `PORTAL_PRIORITY` (InfoJobs primero, Elempleo último) en el reparto del gasto; Upwork con `compact: false` para traer descripción (medir 12-09; ≤ 0,50 USD por ejecución).
**Claves oficiales (verified en `integration_connections`):** InfoJobs y Adzuna **no tienen clave guardada** (nunca configuradas; 0 ejecuciones en 14 días; no están pausadas). Jooble sí (42 ejecuciones, 7.053 aceptadas).
**No hecho hoy:** ciclo B1–B8 completo, recall del lunes, medición del efecto del enrichment.

## 2026-12-07 · ciclo 9 (tarea programada, Anexo B; lunes)

Real = *verified* (base, solo lectura salvo `source_incidents`). El intérprete de comandos falló («sin veredicto del clasificador»): el cambio de código se editó sin poder ejecutar la suite en esta sesión; el test lo valida el CI.

**1. KPIs (24 h).** Nuevas 72 · de perfil 55 · **aprobadas de perfil 37** (ayer 20) · Apify **0,00 USD**.
**2. Embudo (nuevas → perfil → aprobadas):** Google Jobs 33 → 30 → 23 (10 sin descripción) · JSearch 22 → 22 → 12 · Jooble 17 → 3 → 2 · **Apify 0** (22 de 22 ejecuciones fallidas; el error pasó a «no se pudo leer el esquema de entrada»: la API de Apify no responde con la cuenta actual).
**3. B1/B4 medida del experimento de Jooble «agendador de citas»:** 78 nuevas, 6 de perfil (7,7 %), 2 aprobadas (criterio < 10 %) → **sale de `collectors.ts`** (vuelta atrás: volver a añadirlo). Referencia 7 días: «televenta» 18 de perfil sobre 44; «venta telefónica» 8 de 57 (0 aprobadas); «appointment setter» (ya fuera) 1 de 40.
**4. Pérdida principal (Google Jobs, 8 retiradas leídas):** `score_bajo` (5), `comercial_sin_claridad` (2), `caducada` (1): los filtros actúan como deben; sin fallo nuevo que corregir.

**5. Enrichment de descripciones (orden del dueño).** `descriptionEnrich.ts` ahora enriquece borradores, cola humana (`needs_review`) y publicadas sin descripción (antes solo borradores con score ≥ 40 y un único intento). Reintenta a las 24 h hasta 3 intentos (`detail_attempts`, `detail_reason` en `raw`); los enlaces de Google Jobs (sin ficha) se declaran `enlace_de_buscador` y no se piden; una `needs_review` por `sin_descripcion` que recibe texto vuelve a `draft` para que la revisión automática la juzgue; el PATCH lleva el estado en el filtro (reclamo atómico). Población medida (14 días, descripción < 40): 20 en cola humana, 94 publicadas vivas, 347 retiradas vivas (no se tocan). Pendiente: redirecciones de Talent (hosts agregadores fuera de la lista y sin seguir redirecciones). Vuelta atrás: revertir el commit.

**No hecho hoy:** fuente gratuita nueva, candidata de pago, huecos de mercado y recall de 10 ofertas del lunes (no se pudo ejecutar sin Bash a tiempo y Apify sigue sin cuota); las cuatro líneas de mejora de la app (salud de fuentes, descripciones con Scrapling, ScrapeGraphAI, funciones de alumnas).

## 2026-12-06 · ciclo 8d (orden: «usa todo lo que puedas de Scrapling, ScrapeGraphAI y Agent Reach»)

- **Scrapling aplicado:** `scripts/scrapling_collect.py` (listado → fichas → JSON-LD `JobPosting`, rol/fecha/caducidad/idioma, estado por sitio), workflow manual `scrapling-collect.yml` (sin cron hasta verificar) y 10 pruebas. Los sitios no están verificados contra las webs reales (proxy de la sesión): primera ejecución manual con `dry_run=1`.
- **ScrapeGraphAI:** no aplicado, necesita LLM o API de pago (decisión y secreto del dueño). **Agent Reach:** descartado (plataformas chinas y cuentas con sesión). Detalle en `docs/REFERENCIAS_SCRAPERS.md` §7.

## 2026-12-06 · ciclo 8c (orden: «soluciona todo lo que puedas y déjame el listado»)

- **Resuelto (test rojo→verde):** el enriquecimiento de descripciones sube de 6 a 12 anuncios por pasada (`MAX_PER_PASS`; Google Jobs llegaba con 28 % vacío); las notas de API saltada no se repiten en 24 h (`apistep.mjs`, 3/3).
- **No resoluble desde la sesión (listado en el informe al dueño):** plan/clave de Apify, claves de InfoJobs y Adzuna, token de Upwork, Bright Data Google Jobs (0 de 21), páginas de empresa paradas desde el 01-dic, hosts de las candidatas gratuitas.

## 2026-12-06 · ciclo 8b (orden del dueño: arreglar, no parar)

- **Integración:** `main` contiene todo; las ramas `claude/voz-consumo` y `docs/panel-fuentes-aplicado` están a 0 commits por delante. Quedan solo 9 PR de Dependabot (no son del ciclo).
- **APIs oficiales (test rojo→verde, `tests/admin-auth/apistep.mjs`):** el paso de APIs sube de 10 a 15 s (`API_STEP_MS`; Jooble salía «cortada por presupuesto de tiempo» cada día) y toda API que se salta (sin clave, pausada, fallida) deja su nota `etapa=api-<proveedor> · saltada · <motivo>` en el registro del cron; antes InfoJobs y Adzuna no dejaban rastro.
- **Code review (PR #231), corregido:** el total del cron sube de 40 a 45 s para pagar los 5 s extra de las APIs sin quitárselos a Apify ni a la revisión (motor 8 s + 45 s < 60 s); las notas se saneadas (sin URL, claves ni `coste_usd=`) y distinguen «saltada», «fallida» y «cortada»; `apistep.mjs` entra en `run.sh` (antes no corría en CI).
- **Diagnóstico sin tocar, pendiente de datos:** Bright Data Google Jobs devuelve 0 en 21 ejecuciones (es el primer eslabón de la cadena Bright Data → JSearch → SerpApi y la cadena sigue entregando por SerpApi, así que no se apaga: hace falta medir otra variante de URL con la sesión alcanzable). Apify sigue en 0 por el plan (decisión del dueño).

## 2026-12-06 · ciclo 8 (tarea programada, Anexo B)

Real = *verified* (base, solo lectura salvo `source_incidents`). Hoy es domingo. Hosts de Apify bloqueados por el proxy (no se eluden).

**Orden del dueño aplicada:** `DAILY_CAP` sube de 100 a **300** (orden expresa del 05-dic; el prompt decía «nunca bajar», y esto es subir). Test `autoreview.mjs` actualizado y en verde; `PROMPT_CICLO_DIARIO.md` y `LECCIONES_Y_METODO.md` §7.10 actualizados.

**1. KPIs (24 h).** Nuevas 54 · aprobadas de perfil **20** (ayer 71) · borradores 0 · `needs_review` 176 · Apify **0,00 USD**.

**2. Hallazgo principal (B2/B8): Apify produjo 0.** 23 de 23 ejecuciones rechazadas con HTTP 403 `platform-feature-disabled` («usados los 5,00 USD del plan gratuito»). Primer fallo masivo el 05-dic 06:43 UTC; ayer 6 correctas y 7 fallidas, hoy 0 y 23. Solo entregaron Jooble (24 nuevas, 0 de perfil), Google Jobs (23 → 16 aprobadas) y JSearch (7 → 4). La caída de 71 a 20 aprobadas es este límite, no un fallo de filtros. Todas las incidencias `apify-*` abiertas actualizadas con esta causa.

**3. B1 / B4 (medida parcial, 2 días):** Jooble «agendador de citas» 73 nuevas → 5 de perfil (7 %), frente a «televenta» 18 de 45 (40 %) y «venta telefónica» 8 de 57; el ruido es peluquería, administrativos y reservas de hotel. Medida definitiva y decisión de revertir: 07-dic (criterio: < 10 % de perfil → quitar de `collectors.ts`). «Asesor comercial telefónico» sigue retirado como `account_executive` (regla del dueño del 2026-11-28).

**4. B5 fuente gratuita nueva:** candidatas leídas por búsqueda (no medidas en vivo: sus hosts no son alcanzables desde esta sesión): `workremoto.com` (≈95 ofertas, español, LatAm, con «Encargado de ventas – Remoto»), RemotoList, WeRemoto y el RSS de ventas de `remotefirstjobs.com` (inglés, solo si pide español). Sin integrar hoy; `REGISTRO_FUENTES.md` lo recoge.

**5. B6 de pago:** sin prueba (cuota de Apify agotada; no se gasta fuera de presupuesto). **B7 recall:** hoy es domingo, no toca (lunes y jueves). **B3:** no medido hoy; con Apify en 0 el mercado de hoy no es representativo.

**Medir:** 07-dic Jooble «agendador de citas»; 08-dic Infoempleo y Laborum con descripción (necesita cuota de Apify); 09-dic motor gratuito.

## 2026-12-05 · ciclo 7b (respuesta del dueño a «Te toca a ti»)

Orden del dueño: (1) seguir añadiendo fuentes/actores con todo registrado y vuelta atrás si no mejora; (2) permitir `remoterocketship.com` y `tienequehaberalgomas.com`; (3) **no** reprocesar el mercado de lo ya guardado; (4) explicar `DAILY_CAP`; guardar aprendizajes; arreglar fuentes rotas y sin descripción.

- **Hecho (test rojo→verde):** los dos hosts entran en `ALLOWED_SITES` (`urlGuard.ts`); `memo23/bumeran-job-scraper` recibe `scrapeDetails: true`; `valig/linkedin-jobs-scraper` recibe `titleInclude`/`titleExclude` por `INPUT_EXTRAS` (sigue `pending_validation`: no se activa sin cuota de Apify). Aprendizajes en `docs/LECCIONES_Y_METODO.md` §7.
- **Diagnóstico de «rotos»:** la causa dominante es el límite del plan gratuito de Apify (5 USD/mes; gastado 3,94 USD en diciembre), no la configuración. No se gasta fuera del presupuesto: decisión del dueño.
- **Descripción vacía (7 días):** Upwork 100 % (pide token de sesión), Computrabajo 100 %, Elempleo 100 % (detalle solo de pago), Laborum 100 % (`scrapeDetails` era false → corregido, medir 06-dic), Talent 0 % desde el 04-dic, Google Jobs 28 % (tope de enriquecimiento 6 por pasada).
- **Medir:** 06-dic Laborum con descripción (≥ 80 %); cuando haya cuota, test ≤ 0,50 USD de `valig/linkedin` y comparar cualificadas/coste con `curious_coder`. Si no mejora → borrar su línea de `INPUT_EXTRAS`.

## 2026-12-05 · ciclo 7 (tarea programada, Anexo B)

Formato §19 de SOFIA v3 + puntos 5b-5f del Anexo B. Real = *verified* (base, solo lectura salvo `source_incidents`); hipótesis marcadas. Fase 0:
Supabase y Tavily cargados, repo con push; hosts de Apify y torre.ai bloqueados por el proxy (no se eluden). Hoy es sábado.

**1. KPIs (24 h).** Nuevas 874 · de perfil 207 · **aprobadas de perfil 71** (ayer 51) · publicables vivas 792 · cola de borradores 9 · `needs_review` 174 ·
Apify **0,721 USD** registrados (1 ejecución aún RUNNING).

**2. Ranking (24 h, nuevas → de perfil → aprobadas):** Infoempleo 198 → 88 → **5** (76 caducadas) · Trabajos 182 → 37 → 29 · InfoJobs 152 → 131 → **50** (62
`comercial_sin_claridad`) · Jooble 130 → 57 → 12 · Upwork 100 → 75 → 1 · Talent 87 → 55 → **21** · Google Jobs 23 → 23 → 21 · JSearch 2 → 2 → 1.

**B1. Ayer.** Talent con detalle sube a 21 aprobadas en 24 h (de 3): escala, KEEP. «agendador de citas» en Jooble y el arreglo de mercado de
ayer: se miden el 07-dic (hay que dar 3 pasadas). Incidencias vencidas: solo el motor gratuito (sin medir por el proxy) → 09-dic.

**5b. Embudo (mayor pérdida perfil → aprobada): Infoempleo (Apify).** 88 de perfil → 5; **76 `caducada`**. Leídas 8 reales: anuncios de agosto
(99 y 109 días), de 2025 (435) y de octubre; ninguna de menos de 10 días útil. Causa: el actor no recibía filtro de fecha (esquema leído con
Tavily: `publishedWithin` 1·7·15·any, `remoteMode`, `onlyNew`). Arreglo *tested* rojo → verde: `inputExtrasFor` añade `publishedWithin: '7'` y
`remoteMode: 'remote'`. Hipótesis: caducadas < 10 % y ≥ 10 aprobadas por pasada; medir el 08-dic. Segundo frente (InfoJobs, 62 `sin_claridad`
de AE): la regla acierta; el origen eran los términos genéricos de `apify.ts` (ver 4).

**5c. Cobertura (7 días, aprobadas / total de perfil):** setter US_LATINO **0 de 68** · setter LATAM 2 de 21 · cold caller LATAM 2 de 7 · cold caller
US_LATINO 0 de 4 · mercado desconocido 0 de 30 de perfil (antes del arreglo de ubicación). Cierre parcial: «agendador de citas» entra en las dos
listas de términos.

**4. Cambios de hoy (*tested*)**
- *Infoempleo:* `publishedWithin 7` + `remoteMode remote` (5b).
- *B4 · términos de la búsqueda de Apify* (`apify.ts` QUERIES, de la que sale la consulta OR de los actores sin rotación): fuera «asesor comercial»,
  «ejecutivo comercial» y «closer high ticket»; entran «cerrador de ventas», «agendador de citas», «venta telefónica». Motivo medido: de 847
  ofertas de 5 días sin término atribuido, **499 eran account_executive** y 131 de perfil; en las atribuidas, «closer ventas» dio 64 nuevas y 0 de perfil
  frente a «televenta» 186 → 97. Hipótesis: AE < 40 % en InfoJobs/Indeed/LinkedIn; medir el 08-dic. Resuelve el punto ciego 6.3 del 03-dic.

**5d. Fuente nueva gratuita: Remote Rocketship** (remoterocketship.com) y el tablero curado **tienequehaberalgomas.com**. Medidas con Tavily:
Remote Rocketship publica por país (`/country/mexico/jobs/sales-representative`) con «Posted: 2 days ago», salario, «Spanish Required», «Job not on
LinkedIn» y ghost score: SDR/closer remotos LATAM reales (GSD Staffing 1,4K USD/mes, chat sales LATAM 12-24K/año, Covisian Perú); el tablero curado
lista cada semana 10 ventas con fecha y banda salarial (Appointment Setter MX, Sales Closer MX 2-3,5K USD/mes). En la base: **0** ofertas de ambos
dominios en 30 días (solo jobijoba 45 y bebee 9). Sin conector aún: desde la sesión no se puede ver el HTML real, y el host no está en la lista de
la guarda de URL. Siguiente paso: añadir el dominio a la lista y leer una página real desde producción.

**5e. Candidata de pago: `valig/linkedin-jobs-scraper`** (esquema y precio leídos, *inspected*): desde 0,28 USD / 1.000 (anuncia 0,4); entrada
`keywords`, `location`, `datePosted` (`r604800` = semana, `r86400` = 24 h), `limit` (máx. 1000), **`titleInclude`/`titleExclude`** (solo ofertas
cuyo título contenga closer/setter/cold call…, lo que ataca de raíz los AE genéricos de LinkedIn), `urlParam`, `skipJobId`. Coste estimado de una
prueba de 100 ofertas: ~0,04 USD (< 0,50 USD). **No registrada**: sustituye a un actor en uso, requiere tu aprobación y la sesión no llega a Apify.

**5f. Recall:** no toca (lunes y jueves; hoy sábado).

**8. Incidencias:** nueva `apify-infoempleo` (DATE_VALIDATION_FAILURE → IMPROVED, revisión 08-dic); `apify-infojobs` con la causa de los términos;
motor gratuito → 09-dic.

**9. Plan de mañana (domingo, solo medir):** 1) Infoempleo: % caducadas; 2) AE por fuente tras los términos nuevos; 3) setters de «agendador de citas»
en Jooble (07-dic); 4) mercado desconocido tras el arreglo de ubicación.

**No hecho hoy:** recall (no toca); registro/prueba de la candidata de pago (necesita tu aprobación); conector de Remote Rocketship / tablero curado
(host fuera de la lista y HTML no visible desde la sesión); `agendadora de citas` y variantes (se mide primero el término); reproceso de las ofertas
antiguas con el mercado corregido (operación sobre la base, sin orden); coste final de la ejecución RUNNING; motor gratuito (proxy).

**Te toca a ti:** aprobar (o no) registrar `valig/linkedin-jobs-scraper` con `titleInclude` como sustituto del actor de LinkedIn (prueba ≤ 0,50 USD);
permitir `remoterocketship.com` y `tienequehaberalgomas.com` en la guarda de URL; decidir si se reprocesa el mercado de las ofertas ya guardadas;
`DAILY_CAP` sigue siendo decisión tuya.

## 2026-12-04 · ciclo 6 (tarea programada, Anexo B)

Formato §19 de SOFIA v3 + puntos 5b-5f del Anexo B. Real = *verified* (base, solo lectura salvo `source_incidents`); hipótesis marcadas. Fase 0:
Supabase y Tavily cargados, repo con push; hosts de Apify y torre.ai bloqueados por el proxy de la sesión (no se eluden).

**1. KPIs (24 h).** Nuevas 249 · de perfil 206 · **aprobadas de perfil 51** (ayer 176 con el lote acumulado) · cola de borradores **0** (ayer
520: la revisión ya va al día) · `needs_review` 198 (LinkedIn `score_bajo` 41, Google Jobs `idioma_dudoso` 25, Talent `sin_descripcion` 24 de antes
del arreglo, Workana `sin_perfil` 24) · Apify 0,314 USD registrados con 5 ejecuciones aún RUNNING (coste final «—»).

**2. Ranking (3 días, nuevas → de perfil → aprobadas · coste Apify):** LinkedIn 281 → 187 → 15 · 0,58 USD · Jooble 154 → 111 → 15 · 0 · Talent
130 → 90 → 10 · 0,082 · **Trabajos 87 → 57 → 32 · 0,208 (CPOV ~0,007)** · Indeed 23 → 20 → 10 · 0,498 · Milanuncios 35 → 14 → 1 · 0,061 ·
Elempleo 10 → 1 → 0 · 0,08 · InfoJobs y Upwork: 1 ejecución cada una sin terminar, 0 ofertas.

**B1. Experimento de ayer (Talent con detalle) — KEEP.** 15 de 15 con descripción (objetivo ≥ 80 % ✓); 7 aprobadas de 9 de perfil (78 %, antes 3
de 45). Objetivo ≥ 15 aprobadas por pasada ✗ por **volumen** (17 items con «setter» y `daysOld 10`), no por calidad. Siguiente: escalar volumen.
Incidencias vencidas (9) revisadas con la cifra de hoy y reprogramadas.

**5b. Embudo (mayor pérdida perfil → aprobada): LinkedIn (Apify).** 7 días: 335 de perfil → 18 aprobadas; 148 `comercial_sin_claridad`. Leídas 5
reales: AE genéricos sin salario ni ubicación clara — la regla del propietario (28-nov) acierta. Causa = alcance: la búsqueda pública de LinkedIn
es «AI-powered» e **ignora comillas y `f_WT=2`** (*inspected* con Tavily); la pasada «high ticket closer» trajo 96 AE y 2 closers. Sin cambio de
código: no hay término que lo arregle. 78 de 400 llegan caducadas (igual en Trabajos 124/219 y Milanuncios 33/36: actores sin filtro de fecha).

**5c. Cobertura (mercado × perfil, 7 días, < 5 aprobadas = hueco):** setter LATAM **3** de 25 · setter US_LATINO **0** de 53 (36 caducadas, 17
`score_bajo`) · cold caller LATAM **0** de 3. Arreglo de hoy que cierra parte: ubicaciones reales sin mercado (ver 4).

**4. Cambios de hoy (*tested* rojo → verde)**
- *Mercado* (`market.ts`): ofertas de «Sopetrán, Antioquia», «Xico, Ver.», «Zapopan, Jal.», «León, Gto.» o «La Coruña • a través de JobLeads» se
  quedaban sin mercado. Entran departamentos de Colombia y estados de México (con sus abreviaturas tras coma) y se quita el sufijo «• a través
  de / vía». Excluidos los ambiguos (Santander, Córdoba, Meta, Durango de Bizkaia…). `market.mjs` paso nuevo (10/10).
- *B4 · Jooble/Adzuna/InfoJobs API* (`collectors.ts`): «closer high ticket» sale (18 nuevas y 1 de perfil en 7 días) y entra **«agendador de
  citas»** (hueco setter). Mismo número de consultas. `api-shapes.mjs` rojo → verde. Hipótesis: ≥ 3 setters de perfil por pasada; medir el 07-dic.

**5d. Fuente nueva gratuita: Torre (torre.ai).** Explorada con Tavily: sus tableros públicos (`/sub/remote`, `/sub/remote-latam-saas`) tienen
ofertas reales de perfil LATAM — Cold Caller/Appointment Setter (FAVA, 5-10 USD/h), Appointment Setter SDR B2B para Amazon México (en español),
BDR/Sales Closer (1,5-1,8K USD/mes), B2B SaaS Sales Closer y ventas a comisión en español: **~7 de perfil** en 40 leídas. En la base hay **1**
oferta de Torre en total → hueco real. Su API documentada es de reclutador (clave); la búsqueda pública (`search.torre.co`) está bloqueada desde
la sesión, así que no se conecta a ciegas. Incidencia `torre` abierta (DISCOVERY_FAILURE) con revisión el 08-dic.

**5e. Candidata de pago: `valig/linkedin-jobs-scraper`** (~0,4 USD/1K frente a ~2 USD/1K del actual: ~5× más barata, *inspected*). No registrada:
falta leer el nombre exacto del campo de máximo de resultados y los hosts de Apify están bloqueados. Prueba ≤ 0,50 USD solo como **sustitución**
del actor actual y con aprobación del propietario.

**Corrección posterior (code review del mismo día).** El primer arreglo de `market.ts` clasificaba mal «Detroit, Mich.», «Denver, Col.»,
«Sonora, California» y «Durango, Colorado» (LATAM/ES en vez de EE. UU.). Rehecho: manda el estado/país del último tramo (nombre, abreviatura
postal o tradicional) sobre la ciudad; los códigos AR/CO/PA solo valen como estado si el resto no nombra un lugar de LatAm; alias de España en
inglés (Catalonia, Seville, Canary Islands…); y, por orden del propietario, una ubicación concreta que no encaja en España ni en EE. UU. se queda
en LatAm (`sin_senal`). «Remoto» a secas sigue sin mercado. Test de exactitud por lugar (60 casos).

**5f. Recall:** no toca (lunes y jueves; hoy viernes).

**8. Incidencias:** 9 vencidas actualizadas (Trabajos e Indeed → IMPROVED; Talent → IMPROVED; LinkedIn, Jooble, Elempleo, InfoJobs, Upwork,
cron de Apify con cifra y nueva fecha) + `torre` nueva.

**9. Plan de mañana:** 1) Jooble: setters de «agendador de citas»; 2) Talent: más volumen sin subir coste por válida; 3) InfoJobs/Upwork: por
qué la ejecución no termina; 4) Torre: forma de la búsqueda pública desde producción.

**No hecho hoy:** recall (no toca); prueba de la candidata de pago (sin aprobación y hosts de Apify bloqueados); conector de Torre (host
bloqueado: no se programa sin ver la respuesta real); coste final de 5 ejecuciones RUNNING; motor gratuito (proxy).

**Te toca a ti:** aprobar (o no) la prueba de `valig/linkedin-jobs-scraper` ≤ 0,50 USD como sustituto del actor de LinkedIn; decidir si se
permite `search.torre.co`/`torre.ai` para el conector gratuito; `DAILY_CAP` sigue siendo decisión tuya.
## 2026-12-04 · clasificación: por qué los números del panel no cuadraban

- **Medido** (solo lectura, motor de producción, 11:06 UTC): `raw_items` 35.231 (31.586 de recogida + 3.645 de verificación), `catalog_entries` vigentes **9.312**, embudo **revisadas 2.393 · catálogo 9.312 · elegible 27 · seleccionada 5**. El panel del operador mostraba **13.933 borrador · 1.021 a revisar · 2.555 publicada · 13.743 retirada**.
- **Causa 1 (de lectura):** el panel cuenta `COUNT(*) GROUP BY editorial_status` sobre `opportunities` sin mirar vigencia, cierre ni las puertas del embudo. Suma histórico: por eso «Publicada 2.555» no puede cuadrar con las ~450 que ve la alumna ni bajar al caducar anuncios.
- **Causa 2 (defecto corregido):** `close-expired` solo cerraba `draft` y `needs_review`; una oferta **publicada** cuyo anuncio caducaba se quedaba en «Publicada» para siempre. Ahora incluye `approved` y `published` (prueba en rojo contra `HEAD`, verde con el cambio).
- **Causa 3 (defecto corregido):** la activación barría siempre los 400 borradores **más recientes** (`first_seen_at DESC`), así que los antiguos no se juzgaban nunca y la cola no bajaba por muchas pasadas. Ahora la ventana reserva un tercio a los más antiguos —mismo reparto que `OLDEST_SHARE` en el backend— en **una sola consulta** (`UNION` de dos tramos), para no gastar un subrequest más por pasada.
- **Panel:** contador nuevo **«Con anuncio vigente»** (aprobadas o publicadas que además conservan entrada de catálogo) y una nota que dice que los estados son histórico y que la clasificación trabaja por lotes (400 por pasada y cuota de escrituras).
- **Verificación:** 26/26 pruebas de motor, `typecheck`, `npm run design`, `next build` y `handoff` en verde; la forma SQL de la ventana validada contra SQLite real (2 recientes + 1 antiguo, sin duplicados).
- **Criterios fijados por el propietario (2026-12-04) y qué se hizo con ellos:** (a) *perfiles*: AE y comercial genérico **sí** se publican solos cuando el anuncio trae **sueldo a la vista** — hecho en `handleAdminActivate` con prueba en rojo (0 publicadas) → verde; antes se saltaban en **cada** pasada, así que esos borradores no podían salir nunca del pozo. (b) *cola humana*: solo banderas rojas y mercado dudoso; el motor aún **no tiene** detector de banderas rojas — eso vive en el backend local (`offerRisk.ts`) y portarlo es el siguiente incremento; hoy el motor ya retira con motivo todo lo demás y solo manda a la cola la verificación no concluyente. (c) *inglés*: ya se publica en todos los mercados; falta decidir si la vista de alumna lo enseña por defecto (`include_bilingual`). (d) *caducidad*: 10 días, sin cambio. (e) *publicadas caducadas*: una pasada de `close-expired` tras desplegar, autorizada por el propietario.
- **Límites:** **no desplegado**: sin deploy el panel y el motor siguen como estaban. No se ha ejecutado `close-expired` ni una activación contra producción (no hay autorización). Y el hueco **27 elegibles frente a 2.555 publicadas** sigue sin explicar: falta medir las puertas del embudo una a una.

## 2026-12-04 · semilla: URLs muertas corregidas y ofertas contadas (directa vs Obscura)

- **Corregidas o retiradas en su origen** (`apps/api/career/data/company_targets.json`, semilla regenerada con `scripts/export_company_pages.py`; pasa de 14 a 13 páginas): `le-wagon` cambia `join.com/companies/lewagon2` (404) por `https://lewagon.teamtailor.com/jobs` (HTTP 200, 177 KB, «Opportunities at Le Wagon», comprobado el 2026-12-04); `ironhack` e `ironhack-espana` se retiran a `manual` con la causa escrita, porque `jobs.ironhack.com` es un Teamtailor sin board (404 en `/`, `/jobs` y `/jobs.rss`) y no se encontró página propia viva. La base del motor no se toca: el cambio entra cuando se vuelvan a sembrar los objetivos.
- **Ofertas extraídas con el extractor del cron** (`extractJobPostings` con enlaces), mismas 16 URLs: **7 con la lectura directa frente a 47 con el HTML de Obscura**. Todo el salto está en `tripleten` (Comeet), 0 → 40; `product-hackers` (3/3), `conquer-blocks-conquerx` (1/1) y `monest-capital` (3/3) no cambian. Ninguna página da menos ofertas con Obscura.
- **La 403 evitada aún no da ofertas:** Insparya se lee entera con Obscura (209.453 caracteres, 102 enlaces), pero solo 4 enlaces apuntan a la propia página y no hay `JobPosting`: **0 ofertas** con este extractor. Queda como pendiente de extractor propio, no como fuente resuelta.
- 12 de las 16 páginas no dieron ninguna oferta por ninguna vía (200 con página de marketing, o listado sin enlaces de oferta), y el board corregido de Le Wagon también estaba a 0 ese día.
- **Límites:** medido desde esta IP doméstica, no desde el egreso del Worker; una sola pasada por página.

## 2026-12-04 · medido: Obscura frente a la lectura directa en 16 páginas reales

- **Qué se midió y cómo:** binario real `obscura 0.2.8` (aarch64-macos-stealth, en `/tmp`, fuera del repo), `serve --port 9333 --host 127.0.0.1 --stealth` (CDP `ws://127.0.0.1:9333/devtools/browser`), y las 16 URLs que el cron lee: 14 de `companyPagesSeed` más `bastida-farina` y `monest-capital` de la watchlist. Paso 1 = `fetch` con el UA del cron (`WDC-jobs/1.0`, 8 s); paso 2 = `obscuraHtml` del repo (25 s, margen de pintado por defecto). Nada se escribió en la base ni en el repo.
- **Cifras:** Obscura leyó **16/16**. La lectura directa dio **13×200, 1×403 (Insparya), 2×404 (Ironhack, Le Wagon)**. **403 evitados: 1 de 1**; ningún 429 en la muestra. Tiempo medio **2.182 ms** con Obscura (máximo 5.622 ms, Insparya) frente a **419 ms** en directo.
- **El 403 era el caso real:** Insparya responde `Just a moment... Enable JavaScript and cookies to continue` (5.567 caracteres), el desafío de Cloudflare; con Obscura llega «Ofertas de trabajo | Insparya», **209.486 caracteres y 102 enlaces**, sin marcas de desafío. Es exactamente lo que el orden de la cascada pretendía resolver.
- **Efecto colateral medido:** `bastida-farina` pasa de 34.162 a 316.339 caracteres con el mismo título (el HTML directo es un esqueleto), pero **no se contó** cuántas ofertas da cada copia.
- **Hallazgo de fuentes, ajeno a Obscura:** `ironhack` (`jobs.ironhack.com`) y `le-wagon` (`join.com/companies/lewagon2`) devuelven 404 real en las dos vías (Teamtailor y JOIN): son URLs muertas de la semilla, gastan una lectura y no pueden dar ofertas.
- **Límites:** medido desde esta IP doméstica, no desde el egreso de Cloudflare del Worker, así que el 403/429 real del cron puede diferir; el token `Authorization: Bearer` sigue sin probarse y sin `OBSCURA_URL` en el Worker no cambia nada. Un solo caso bloqueado en 16 páginas no es una tasa.

## 2026-12-03 · navegador: Obscura delante de Chromium

- **Orden del propietario:** todo lo que sea navegador en la app debe usar un motor que no sea Chrome, porque Chrome headless se detecta fácil.
- **Elegido:** Obscura (`github.com/h4ckf0r0day/obscura`, Apache-2.0). Motor headless en Rust con V8 y Chrome DevTools Protocol; **no arranca un proceso Chromium** y su `--stealth` aleatoriza la huella por sesión (`navigator.webdriver=false`, UA/GPU/pantalla coherentes) y bloquea 3.520 dominios de rastreo.
- **Cambio (*tested*):** `apps/web/lib/providers/obscura.ts` con el cliente CDP mínimo (`Target.createTarget` → `attachToTarget` `flatten` → `Page.navigate` → esperar `readyState === 'complete'` → `Runtime.evaluate` de `document.documentElement.outerHTML` → cerrar pestaña); `renderHtml` pasa a **Obscura → Cloudflare Browser Rendering → Browserless**, y `browserConfigured`/`browserName` lo reflejan. `companypages.mjs` **16/16** (tres pasos nuevos: CDP, respaldo y servidor caído) y `tsc` limpio.
- **`verified` (parcial, 2026-12-03):** `obscura 0.2.8` real (macOS arm64, descargado en `/tmp`, fuera del repo), `serve --port 9333 --stealth`: la ruta real de `obscuraHtml` leyó `https://news.ycombinator.com/` en **1,8 s / 32.371 caracteres** con el título correcto; con el servidor caído la fila del cron queda con la causa y **no se paga** desbloqueador.
- **No medido / límites:** en el Worker hospedado no se ha probado (hace falta un servidor Obscura accesible por `wss://`; sin `OBSCURA_URL` todo sigue exactamente como antes, con Chromium de respaldo). El token por `Authorization: Bearer` va por el Upgrade de `fetch` y solo está *inspected*, no ejecutado contra el binario. Ninguna página de empresa real se ha leído todavía con Obscura, así que su efecto sobre bloqueos (403/429) sigue siendo una hipótesis.
- **Revisión con ojos frescos (2026-12-04, *tested*):** defecto real encontrado — `renderHtml` no declaraba `settleMs`, así que el margen de pintado que pidiera el llamador se descartaba y toda lectura esperaba el defecto de 250 ms; ahora se reenvía a `obscuraHtml` y hay un paso que lo mide (rojo, 15/16, antes; 16/16 después). En `obscura.ts`: un solo constructor de error (`providerError`), una sola lectura de `Runtime.evaluate` (`evaluate`) y el socket se cierra si no abre a tiempo o falla. Comentario del respaldo corregido para que diga lo que el código hace: si Obscura falla y el Chromium de respaldo responde, su causa **no** se anuncia; solo aparece cuando el respaldo también falla. `companypages.mjs` 16/16, `tsc` y `next build` limpios. Sigue sin probarse el token `Authorization: Bearer` contra el binario ni ninguna página de empresa real.

## 2026-12-03 · ciclo 6: el «sin motivo» de LinkedIn eran borradores, y el techo de InfoJobs es el salario

Plan del día según Anexo B. Cifras leídas en `external_offers`, `apify_runs`, `apify_actors`, `source_incidents` y `paid_budget` el 2026-12-03 ~12:10 UTC.

**B1 — Cerrar lo de ayer.**
- **Experimento del 02-dic (ventana de revisión desacoplada del cupo) → SCALE.** 24 h: 176 aprobadas de perfil y cola 1.191 → 520; las 300 por pasada se juzgan con la reserva de 6 s. La incidencia `auto-review` se cerró el 03-dic 11:27. El límite ya no es la revisión: es `DAILY_CAP` (decisión del propietario, no se toca).
- **«Plan de mañana» del último bloque:** el bloque más reciente de este registro es el del 29-nov, así que no hay plan de ayer que medir. Los ciclos 2-5 no dejaron bloque: es un hueco de memoria, no una caída del sistema.
- **Incidencias con `review_on <= hoy` actualizadas:** InfoJobs, Jooble, Upwork, Trabajos, LinkedIn (evidencia de hoy y siguiente fecha).
- **Ejecuciones RUNNING del ciclo anterior:** 5 sin estado final — `scrapers_lat/torre` desde el 24-nov (216 h) y cuatro del 03-dic 06:43 (5,5 h). Coste e `items_new` finales: **«—»**, causa: el token de Apify vive cifrado en `integration_connections` y esta sesión no tiene clave para descifrarlo. Cada RUNNING reserva 1 USD del tope (`monthSpent`), así que el gasto del mes aparece 5 USD por encima de lo cerrado (15 USD aprobados).

**B2 — Embudo por fuente (7 días).** 1.718 nuevas, 391 aprobadas; 24 h: 183 nuevas, 26 aprobadas, 22 en revisión.

| Fuente | Nuevas | Perfil | Aprob | % | Borradores | Pérdida top |
|---|---|---|---|---|---|---|
| apify-linkedin | 284 | 231 | 10 | 4 % | **130** | `comercial_sin_claridad` 51 · `score_bajo` 22 · `caducada` 18 |
| apify-infojobs | 199 | 191 | 65 | 34 % | 10 | `comercial_sin_claridad` 115 |
| jooble | 303 | 161 | 38 | 24 % | — | `comercial_sin_claridad` 42 · `score_bajo` 40 · `caducada` 38 |
| google-jobs | 142 | 139 | 97 | 70 % | — | `score_bajo` |
| apify-talent | 154 | 87 | 3 | 3 % | — | `sin_descripcion` |
| rapidapi-jsearch | 83 | 81 | 70 | 86 % | — | — |
| apify-indeed | 82 | 70 | 48 | 69 % | — | `comercial_sin_claridad` |
| brightdata-linkedin | 87 | 65 | 27 | 42 % | — | `comercial_sin_claridad` |
| apify-trabajos | 219 | 62 | 33 | 53 % | — | `caducada` |
| milanuncios 32/13/0 · facebook 13/6/0 · computrabajo 100/2/0 · skool 10/2/0 · elempleo 10/1/0 | | | | | | |

- **El «(sin motivo)» de LinkedIn (130) no era pérdida: eran borradores** sin `auto_review`, es decir, la cola que aún no había pasado por el cron. La pérdida decidida de LinkedIn es **91** (51 `comercial_sin_claridad`, 22 `score_bajo`, 18 `caducada`), y de 101 decididas se aprueban 10 (10 %). Medido: `editorial_status` = approved 10 · draft 130 · withdrawn 91.
- **InfoJobs: la regla acierta, el actor tiene techo.** Los 115 `comercial_sin_claridad` son 190 `account_executive` y **solo 25 de las 191 traen salario**. `raw->>'item_keys'` del actor `haketa/infojobs-scraper`: `id,url,title,company,companyUrl,companyLogo,city,province,contractType,workday,teleworking,isExecutive,publishedAt,description,scrapedAt` — **no hay campo de salario**, así que ese tramo no pasa la puerta nunca con este actor. Su esquema (`startUrls`, `keywords`, `onlyTeleworking`, `maxItems`, `proxy`) tampoco tiene opción de detalle. Y sus 199 nuevas vienen del término «comercial a distancia», **retirado el 01-dic**: es la cola de esa ejecución, no una pérdida viva. **No se toca `MIN_SCORE` ni `DAILY_CAP`.**
- **`comercial_sin_claridad` en LinkedIn y InfoJobs = `account_executive` sin salario publicado.** Es la regla del propietario funcionando (comercial genérico solo con salario y ubicación), no un falso negativo.

**B3 — Cobertura mercado × perfil (7 días).** Huecos (< 5 aprobadas): `LATAM` setter 20/1, cold_caller 3/0, sdr 25/0, account_executive 92/2 · `US_LATINO` setter 53/0, sdr 27/0, account_executive 17/0 (closer 21/14) · mercado «—» closer 18/0, setter 17/0. El hueco de más demanda: **setter LATAM** (20 de perfil, 1 aprobada); es donde apunta B5.

**B4 — Experimento de búsqueda.**
- **Faltaba el cruce término → aprobadas en Apify** (en los portales gratuitos sí estaba). Por eso el informe sale «—» para Apify y no se puede retirar un término con datos.
- **Cambio (*tested*, rojo → verde):** `harvestRun` copia el término de la ejecución a cada oferta (`raw.query`, ya admitido en `RAW_KEYS`); `apify-memory.mjs` gana dos pasos (con término y sin él, para no inventarlo). Desde el 04-dic el rendimiento por término de Apify se mide con la cifra pegada.
- **Hipótesis para el 04-dic:** en Jooble, «appointment setter» (40 nuevas → 1 de perfil) no encuentra setters en España; sustituirlo por **«setter de ventas remoto»** debe dar ≥ 3 de perfil por pasada. Métrica: perfil y aprobadas de ese término en 7 días (hoy el término no existe en la rotación). No se retira «closer high ticket» todavía: 16 nuevas, por debajo del umbral de 20 que exige el Anexo.

**B5 — Fuente nueva gratuita (probada, no solo nombrada).** Dos búsquedas de Tavily (ES y LATAM).
- **`es.trabajo.org`**: responde sin login ni CAPTCHA y lista ofertas reales de perfil del día — «Comercial B2B – Setter y Closer freelance 100 % remoto» (Genda Job, agencia de colocación autorizada por el SEPE), «Closer de ventas remoto high ticket fijo+variable» (Conquista Tu Maternidad), «Closer de ventas internacional remoto» (Bastida&Farina). Coste 0. **Decisión: candidata**, falta medir duplicidad contra `external_offers` antes de darla de alta (probable espejo de portales que ya tenemos).
- **`join.com`** (ATS, página de empresa): 200 pero las vacantes se pintan por JS; el texto no trae puestos. No apta como página simple.
- **`thenomadaz.com/trabajos` y `vacantes.com/empleos`**: 404 en las rutas probadas; se reintenta con la ruta real.
- **Grupo «Closer de Ventas & Trabajo Remoto — Vacantes Diarias»** (`facebook.com/groups/empleocloserdeventas`, 7.900 miembros) sale en las dos búsquedas con ofertas de setter/closer LATAM de esta semana: encaja con el hueco de B3, pero el actor de Facebook necesita direcciones que solo tiene el propietario.

**B6 — Candidata de pago (preparada, no lanzada).** `igolaizola/infojobs-scraper` (324 usuarios, 0,001 USD/oferta, esquema con `query`, `maxItems`, `sinceDate`, `teleworking`, `salaryMin`) sustituiría a `haketa` y sí trae descripción con salario. **No se lanza:** `haketa` da hoy 65 aprobadas por 0,46 USD ≈ **0,007 USD por aprobada**, el mejor CPOV del sistema; cambiarlo sin medir el tramo `account_executive` sería gastar para empeorar. Reservas con esquema y coste en `REGISTRO_FUENTES.md`.

**B7 — Recall.** No toca hoy (lunes y jueves).

**B8 — Higiene.** Sin `pkill` pendiente; build y suite se ejecutan sobre este cambio (recuentos abajo).

**5 — Informe (§19).**
- **KPIs 7 d:** 1.718 nuevas · 391 aprobadas · 24 h: 183 nuevas / 26 aprobadas / 22 en revisión · Apify hoy 0,0159 USD de coste cerrado · presupuesto 15 USD/mes · 5 RUNNING sin cerrar (≈ 5 USD reservados).
- **Fuentes:** 27 portales / 78 buscadores; hoy 9 ejecuciones de Apify (4 atascadas en RUNNING).
- **Recuperadas:** `auto-review` (cerrada el 03-dic). En curso: Talent con `includeDetails` (medir 04-dic), LinkedIn por país, InfoJobs (techo de salario), Jooble (términos).
- **Keywords ganadoras:** Jooble «closer de ventas» (54 → 7 aprobadas) y «cold caller» (31 → 7). Perdedoras: «appointment setter» (40 → 1 de perfil), «closer high ticket» (16 → 0).
- **Puntos ciegos:** (1) el panel cuenta borradores como pérdida si se lee `perfil − aprobadas` sin separar `draft`; (2) InfoJobs no puede aprobar `account_executive` con este actor y nadie lo había dicho con la cifra; (3) cinco RUNNING inflan el gasto del mes y esconden su coste real.
- **Experimento:** el de B4 (término por oferta) — implantado; su efecto se mide el 04-dic.
- **Incidencias:** RUNNING atascadas (sin clave para leer su estado), InfoJobs (techo de extracción), Jooble (término), Upwork (0 válidas en 30 d), Trabajos («closer high ticket» 79 → 0 de perfil).
- **Plan de mañana:** (1) medir por término en Apify ya con `raw.query` y sustituir «appointment setter» en Jooble; (2) medir Talent con `includeDetails` (% con descripción ≥ 40 y aprobadas); (3) medir duplicidad de `es.trabajo.org` y, si es baja, darla de alta.
- **Estado general:** el motor gratuito (Google Jobs 70 %, JSearch 86 %) sostiene la calidad; lo que limita son los actores sin descripción ni salario (Talent, InfoJobs, LinkedIn) y el reloj/estado de Apify, no el dinero (0,0159 USD hoy de 15).

**No hecho hoy:**
- **B7 (recall):** no toca (miércoles).
- **Estado final de las 5 ejecuciones RUNNING:** sin clave de Apify en esta sesión («—», causa arriba).
- **Alta de `es.trabajo.org`:** falta medir duplicidad; no se da de alta a ciegas.
- **Retirar Milanuncios, Skool y Upwork del programa diario:** son cambios de configuración permitidos, pero hoy no se ejecutan sin comprobar antes su coste cerrado del mes.
- **Direcciones de grupos de Facebook:** las tiene que dar el propietario.
- **Bloques de los ciclos 2-5:** no existen en este registro; no se inventan.

## 2026-12-03 · ciclo 5 (tarea programada)

Formato §19 de SOFIA v3. Real = *verified* (base, solo lectura salvo lo indicado); hipótesis marcadas. Fase 0: Supabase y Tavily cargados, repo con push.

**1. KPIs (24 h).** Nuevas 183 · **aprobadas de perfil 176** (ayer 41; incluye el lote de 100 de las 15:18 del 02-dic, que agotó `DAILY_CAP`) ·
publicables vivas 591 · cola **520 borradores** (ayer 1.191) · 54 en `needs_review` · retiradas por caducidad 274 (se pasaron de 10 días mientras la
revisión no corría: correcto por regla) · coste Apify registrado 0,02 USD con **4 ejecuciones aún RUNNING** (coste final «—» hasta que cierren).

**2. Ranking del día (nuevas → de perfil → aprobadas de perfil):** InfoJobs 0 → 0 → **42** (cola de ayer) · Indeed 6 → 5 → **40** · Trabajos 0 → 0 →
**32** · Google Jobs 22 → 19 → 25 · JSearch 8 → 8 → 15 · Jooble 56 → 38 → 11 · LinkedIn Apify 0 → 0 → 8 · **Talent 73 → 45 → 3** · Milanuncios 18 → 4 → 0.

**3. Fuentes recuperadas / mejoradas**
- *Revisión automática* — **RECOVERED.** Con la reserva de 6 s cada pasada juzga 300; la cola bajó de 1.191 a 520 en un día (objetivo era < 800 en
  dos). Experimento «reserva de la revisión»: **KEEP**. El límite ahora es `DAILY_CAP` (100/día), decisión del propietario: no se toca.
- *LinkedIn (Apify)* — 8 aprobadas de perfil del lote de ayer (28 de España). La segunda pasada sigue RUNNING a las 06:43; se mide el 04-dic.

**4. Fuentes optimizadas (cambios de hoy, *tested* rojo → verde)**
- *Talent (Apify)* — **causa encontrada.** 45 de perfil y solo 3 aprobadas: las **154 de 154** ofertas de Talent de 10 días llegaron sin descripción
  y la revisión las manda a humano por `sin_descripcion` (37 de las 54 en `needs_review`). El actor trae una referencia en vez del texto salvo que
  se active `includeDetails` (esquema público leído, *inspected*). Cobra por resultado (0,0015 USD/oferta), así que **leer el detalle no sube el
  coste**. Arreglo: `inputExtrasFor` añade `includeDetails: true` y `daysOld: 10` (no pagar ofertas caducadas) a la entrada del actor.
  `apify-queries.mjs` (paso nuevo, rojo → verde). Descartado: volver a leer esas 37 páginas desde el cron — son redirecciones de agregadores
  fuera de la lista de la guarda de URL o búsquedas de Google sin contenido (medido por host).

**5. Keywords:** «televenta» sigue ganando en Talent (73 nuevas → 45 de perfil); su cuello era la descripción, no el término.

**6. Puntos ciegos**
1. *Hecho:* una fuente puede traer mucho perfil y no aprobar nada por un campo vacío; el ranking por «nuevas de perfil» no lo enseña. Hay que mirar
   el motivo de `needs_review` por fuente cada ciclo.
2. *Hecho:* las 37 ofertas de Talent ya atascadas no se recuperan (sus enlaces no se pueden leer); caducan solas.
3. *Hipótesis (sigue):* `QUERIES` de `apify.ts` aún incluye «asesor comercial» y «ejecutivo comercial» para actores sin rotación.

**7. Experimento:** *Talent con detalle.* Hipótesis: con `includeDetails`, ≥ 80 % de las ofertas de Talent llegan con descripción ≥ 40 caracteres y
sus aprobadas de perfil pasan de 3 a ≥ 15 por pasada, al mismo coste por resultado. Medir el 04-dic en `external_offers` (source `apify-talent`).
Riesgo: el actor tarda más (lee cada anuncio); si pasa de 900 s, bajar `maxResults`.

**8. Incidencias:** `source_incidents`: auto-review → RECOVERED; Talent → INVESTIGATING con causa (descripción vacía) y revisión el 04-dic.

**9. Plan de mañana:** 1) Talent: % con descripción y aprobadas de perfil; 2) LinkedIn: segunda pasada (aprobadas por país y coste por válida);
3) coste final de las 4 ejecuciones RUNNING; 4) 14 `mercado_dudoso` de Indeed.

**10. Estado general.** Funciona: la revisión ya da salida a la cola (176 aprobadas de perfil en 24 h). Limita: `DAILY_CAP` y fuentes sin
descripción (Talent, arreglado hoy). Riesgo: pasadas extra de GitHub poco fiables. Mejora esperada: +10-20 aprobadas de perfil/día desde Talent.

**No medido:** motor gratuito (proxy); coste final de las ejecuciones en curso.

## 2026-12-02 · ciclo 4 (tarea programada, 07:24 UTC)

Formato §19 de SOFIA v3. Real = *verified* (base, solo lectura salvo lo indicado); hipótesis marcadas. Fase 0: Supabase y Tavily cargados, repo con push.

**1. KPIs (24 h).** Recibidas 778 · nuevas 478 · de perfil nuevas 108 · **válidas nuevas 19** · aprobadas de perfil **41** (ayer 33) · aprobadas
totales 64 · retiradas 166 · coste **≈ 1,31 USD** (Apify 1,01 · Google Jobs 0,20 · Bright Data 0,08 · JSearch 0,02) · **CPOV ≈ 0,069 USD** (ayer
0,037). Cola: **1.191 borradores** (ayer 944; 201 de perfil, 251 ≥ 55) · 11 en `needs_review`.

**2. Ranking del día (nuevas → de perfil → aprobadas de perfil):** Google Jobs 40 → 40 → **12** · JSearch 19 → 19 → **7** · Trabajos 87 → 20 → 0 (19 ≥ 55
en cola) · Talent 42 → 13 → 0 · Jooble 67 → 6 → 0 · Milanuncios 13 → 4 → 0 · **LinkedIn Apify 93 → 4 → 0 (28 de España)** · Computrabajo 100 → 2 → 0
(0,30 USD) · **Indeed 17 → 0 → 0 (0,50 USD)**. Las aprobadas de hoy salen de la pasada de las 16:33 de ayer: la de hoy no juzgó (punto 3).

**3. Fuentes recuperadas / mejoradas**
- *Revisión automática* — **causa encontrada.** La pasada de las 06:00 recibió 726 ofertas y la revisión **no juzgó ninguna** (última a las 16:33 del
  01-dic). Va al final del cron y Apify (reserva de 11 s), vigencia (5 s) y descripciones (8 s) agotaban los 40 s. El experimento de ayer (ventana
  300) no podía funcionar sin reloj: la cola subió de 944 a 1.191. **Arreglo:** reserva de 6 s solo para juzgar (`reservePlan`: al empezar
  Apify + revisión; en el turno de Apify solo la revisión; se libera justo antes de juzgar) y la etapa `auto_review` queda en el registro del cron
  (antes no había forma de ver que no corría). `cronbudget.mjs` (paso nuevo, rojo → verde).
- *LinkedIn (Apify)* — primera pasada con búsqueda por país (PR #221/#222): 98 resultados, 93 nuevos, **28 de España (antes 0 en 14 días)**, 4 de
  perfil con «closer digital» (3 ≥ 55, en cola). Coste 0,20 USD, el doble de lo estimado (~2 USD/1.000). IMPROVED; se mide el 03-dic.
- *Indeed* — de las 18 de perfil del 01-dic: 8 aprobadas y 10 siguen sin juzgar (mismo cuello).

**4. Fuentes optimizadas (cambios de hoy, *tested* rojo → verde)**
- *Indeed (Apify)* — «asesor comercial»: 83 ofertas, 17 nuevas y **0 de perfil por 0,50 USD = 49 % del gasto de Apify del día**. Mismo patrón que
  InfoJobs ayer. Sustituido por «cerrador de ventas»; el test exige que ningún portal de pago rote «asesor comercial». `apify-queries.mjs`.

**5. Keywords:** ganadoras «televenta» en Trabajos (87 nuevas → 20 de perfil) y Talent (42 → 13); «closer digital» en LinkedIn (93 → 4, 28 de España).
Ineficaces: «asesor comercial» en Indeed (sustituida), «appointment setter» en Computrabajo (100 → 2, 0,30 USD el 01-dic, LatAm).

**6. Puntos ciegos**
1. *Hecho:* el cron no dejaba rastro de la revisión; dos días de «la cola no baja» sin ver que la etapa no corría. Corregido (etapa en el registro).
2. *Hecho:* las pasadas extra de GitHub Actions no son fiables: la de las 12:37 corrió a las 16:33; las de 18:37 y 00:37 no corrieron.
3. *Hecho:* InfoJobs no corrió hoy con sus términos nuevos: Indeed se comió el ritmo diario de gasto a las 06:01 y a las 06:43 todo quedó aplazado.
4. *Hipótesis:* el término por defecto de los actores sin rotación (`QUERIES` de `apify.ts`) aún incluye «asesor comercial» y «ejecutivo comercial».

**7. Experimento:** *reserva de la revisión.* Hipótesis: con 6 s garantizados, cada pasada juzga ≥ 200 borradores; la cola baja de 1.191 a < 800 en 2
días y las aprobadas de perfil suben a ≥ 50/día, sin tocar `MIN_SCORE` ni `DAILY_CAP`. Medir con la etapa `auto_review` del registro el 03 y 04-dic.
Riesgo: las etapas gratuitas pierden 6 s; si sus nuevas de perfil caen > 20 %, se baja a 4 s.

**8. Incidencias:** actualizadas en `source_incidents`: auto-review (causa: sin reloj en el cron), Indeed (KEYWORD_FAILURE) y LinkedIn (1.ª medida).

**9. Plan de mañana:** 1) etapa `auto_review`: ¿cuántas juzga cada pasada y baja la cola?; 2) LinkedIn: aprobadas por país y coste por válida;
3) InfoJobs e Indeed con sus términos nuevos (si el ritmo de gasto los deja correr).

**10. Estado general.** Funciona: Google Jobs y JSearch (19 aprobadas de perfil hoy por ~0,22 USD), LinkedIn ya trae España. Limita: la revisión sin
reloj (arreglada hoy) y el gasto de Apify en términos genéricos. Riesgo: pasadas extra que no corren. Mejora esperada: +10-20 aprobadas de perfil/día.

**No medido:** motor gratuito (proxy).

## 2026-12-01 · ciclo 3 (tarea programada, 07:23 UTC)

Formato §19 de SOFIA v3. Real = *verified* (base, solo lectura salvo lo indicado); hipótesis marcadas. Fase 0: Supabase y Tavily cargados, repo con push.

**1. KPIs (24 h).** Detectadas 785 recibidas · nuevas 514 · **válidas nuevas 23** (closer/setter/cold caller vistas y aprobadas hoy) · aprobadas
hoy de perfil 33 (incluye cola) · A/B/C de esas 33 (aprox. SQL de `gradeOffer`): **6 · 26 · 1** · repetidas recibidas 35 % (ayer 59 %) ·
coste **≈ 0,86 USD** (Apify 0,62 · resto 0,23) · **CPOV ≈ 0,037 USD** (23 válidas nuevas). Cola: **944 borradores** (172 de perfil, 231 con
puntuación ≥ 55).

**2. Ranking del día (nuevas → de perfil → aprobadas de perfil):** JSearch 17 → 17 → **13** · Jooble 82 → 11 → 7 · Google Jobs 17 → 17 → 3 (resto en
cola) · Indeed 59 → 18 → 0 (16 ≥ 55, en cola) · LinkedIn Apify 100 → 25 → 0 · Talent 39 → 5 → 0 · **InfoJobs 199 → 0 → 0 (0,46 USD)** · Milanuncios 1 → 1.

**3. Fuentes recuperadas / mejoradas**
- *Cron de Apify* — **IMPROVED (cerrada).** Hipótesis de ayer comprobada: con el lanzamiento en paralelo arrancaron **6 de 13** portales a las
  06:01 (antes 1 de 15). Decisión del experimento: **KEEP**. El límite ahora es el ritmo diario de gasto (0,48 USD/día con 15 USD/mes).
- *Indeed* — arrancó con el presupuesto nuevo: 18 de perfil, 16 ≥ 55, pendientes de revisión. Sigue INVESTIGATING hasta ver las aprobadas (02-dic).

**4. Fuentes optimizadas (cambios de hoy, *tested* rojo → verde)**
- *Revisión automática* — juzgaba ≤ 120 borradores por pasada (cupo de aprobaciones + 20) con ~514 entradas al día: la cola llegó a 944 y lo
  flojo nunca se juzgaba. Ahora `REVIEW_WINDOW` = 300 por pasada, desacoplado del cupo (el tope de 100 aprobaciones diarias no cambia).
  `autoreview.mjs` (paso nuevo: 260 juzgadas con cupo 5; antes 25).
- *InfoJobs (Apify)* — «comercial a distancia»: 199 ofertas, 0 de perfil, **0,46 USD = 74 % del gasto de Apify**; agotó el ritmo diario y aplazó 5
  portales a las 06:43. Término fuera de InfoJobs e Infoempleo («cerrador de ventas» en su lugar) y tope de InfoJobs de 200 a 100 resultados
  (catálogo y fila `apify_actors.max_items`, cambio de datos reversible). `apify-queries.mjs` (paso nuevo).
- *Jooble* — «appointment setter» 40 → 1 de perfil (empareja cualquier «setter»): sustituido por «venta telefónica». `api-shapes.mjs`.

**5. Keywords (48 h, `raw.query` de Jooble):** ganadoras «televenta» (15 → 6 de perfil, 3 aprobadas), «closer de ventas» (16 → 3, 4 aprobadas),
«cold caller» (10 → 2, 2). Ineficaces: «appointment setter» (40 → 1, sustituida), «closer high ticket» (8 → 0, 2.º día), «cerrador de ventas» (5 → 0, poco volumen).

**6. Puntos ciegos**
1. *Hecho:* la revisión automática era el cuello oculto: más recogida (Apify en paralelo) sin más capacidad de juicio = más cola, no más ofertas.
2. *Hecho:* un solo término genérico en un portal caro puede agotar el presupuesto del día (InfoJobs). Falta una alarma «gasto sin perfil» por ejecución.
3. *Hipótesis:* LinkedIn por Apify trae perfiles reales (25 de perfil hoy) pero de EE. UU. sin español; con la regla del inglés no se aprobarán.
- *Oportunidades:* pasadas extra (pendientes de los secretos de GitHub); subir la prioridad de Indeed y JSearch en el reparto; anomalía por ejecución cara sin perfil.

**7. Experimento:** *ventana de revisión 300.* Hipótesis: la cola de borradores baja de 944 a < 500 en 2 días y las aprobadas de perfil suben a ≥ 40/día
(hay 231 ≥ 55 esperando), sin tocar `MIN_SCORE` ni `DAILY_CAP`. Medir el 02 y 03-dic. KEEP si baja; si el tope de 100 pasa a ser el límite, se
informa al propietario (decisión suya).

**8. Incidencias:** actualizadas en `source_incidents` (11 abiertas, 4 resueltas): cron de Apify cerrada (IMPROVED); nuevas InfoJobs (KEYWORD_FAILURE)
y auto-review (capacidad de juicio); Jooble e Indeed actualizadas. LinkedIn: Fantastic.jobs volvió a dar 0 (con «cold caller»); revisión 02-dic.

**9. Plan de mañana:** 1) cola de borradores y aprobadas de perfil tras la ventana nueva; 2) Indeed: ¿se aprueban sus 16?; 3) InfoJobs: coste y perfil con los términos nuevos.

**10. Estado general.** Funciona: JSearch (13 aprobadas hoy por céntimos), Jooble con términos de televenta, Apify en paralelo. Limita: la cola de
revisión y el ritmo de gasto diario mal aprovechado. Riesgo: más recogida sin juicio llena la cola. Mejora esperada: +15-20 aprobadas de perfil/día al vaciarla.

**No medido:** motor gratuito (proxy); pasadas extra (no corrieron: faltan `WEB_URL` y `CRON_SECRET` en GitHub).

## 2026-11-30 · ciclo 2 (3.ª parte): escalar lo barato — más pasadas, rotación por franja, JSearch en LatAm y Milanuncios a diario

**Diagnóstico (*verified*):** el objetivo diario es 150 cualificadas (`waterfall_settings`) y se consiguen ~30, así que las rutas de pago baratas
siempre tienen permiso para gastar. Lo que las frena es el **reloj**: una sola pasada de recogida al día (06:00 UTC, 40 s); JSearch hacía 1 de 3
búsquedas y se cortó por timeout en 3 de las últimas 6 pasadas; Google Jobs pasaba la mayoría de búsquedas a respaldo. Google Jobs y JSearch dan
~0,003 y ~0,001 USD por válida (las más baratas del sistema).

**Cambios (*tested*, rojo → verde):**
1. `.github/workflows/web-collect.yml`: tres pasadas extra (00:37, 12:37, 18:37 UTC) de la misma ruta del cron. No sube topes: cada proveedor
   respeta su presupuesto mensual, Apify no relanza un portal en 20 h y la revisión automática corre en cada pasada (menos borradores esperando).
   **Necesita los secretos `WEB_URL` y `CRON_SECRET` en GitHub** (sin ellos se salta y avisa).
2. Google Jobs (`dorkWindow`) y JSearch rotan por **franja de 6 h** (antes por día): pasadas seguidas piden búsquedas distintas.
   `googlejobs.mjs` 41/41 (paso nuevo; la «vuelta completa» se mide ahora por franjas), `rapidapi.mjs` 10/10 (paso nuevo).
3. JSearch busca también en México, Colombia y Argentina (6 búsquedas en rotación, antes 3 de España).
4. Milanuncios (Apify) pasa a programa diario (`schedule_daily=true`): 4 válidas de 10 (40 %, la mejor tasa de Apify) por 0,08 USD.

**Experimento:** hipótesis — con 4 pasadas al día y rotación por franja, Google Jobs + JSearch pasan de ~16/día a ≥ 30 válidas/día sin subir el
coste por válida por encima de 0,01 USD. Medición: válidas por fuente y `coste_usd` del 02-dic frente al 30-nov. Decisión: SCALE / KEEP / REVERT.

## 2026-11-30 · ciclo 2 (2.ª parte): SOFIA v3, auditoría del mes y tres ajustes de rendimiento

Formato §19 del prompt maestro SOFIA (v3). Real = *verified* en la base; hipótesis marcadas.

**1. KPIs (24 h · 30 d).** Detectadas 595 recibidas · nuevas 242 · **válidas nuevas 12** (+63 de perfil pendientes de revisión) ·
A/B/C: no implementado (ver incidencias) · duplicados recibidos 59 %, evitados en origen: no medible · coste ≈ 0,35 USD · **CPOV ≈ 0,03 USD**.
30 días: **~478 válidas**; 90 % de Google Jobs (280), Jooble (85) y JSearch (63).

**2. Ranking de fuentes:** tabla completa con estado, causa y siguiente paso en `docs/ops/REGISTRO_FUENTES.md` (memoria persistente, nueva).

**3. Fuentes recuperadas / en recuperación**
- *apify-indeed* — BLOCKED por presupuesto (9,35/10 USD) → tope a 15 USD por orden del propietario; verificar arranque el 01-dic.
- *apify-linkedin* — 0 de 241 en 30 d. Causa (SEARCH_SCOPE_FAILURE): la receta con filtro de español devuelve 0 y el respaldo sin esquema
  («Buscador A», `curious_coder`) traía EE. UU. en inglés. Solución: respaldo retirado (`status=inactive`, reversible). Estado INVESTIGATING
  hasta saber por qué Fantastic.jobs da 0.
- *apify-company / apify-jooble* — REPLACED por rutas gratuitas equivalentes (tableros ATS y API de Jooble); *apify-simplyhired* — NO_DEMAND
  (EE. UU. en inglés). Los tres fuera del programa diario (`schedule_daily=false`, reversible).

**4. Fuentes optimizadas**
- *Apify (todas)* — el cron lanzaba en serie y solo arrancaba 1 de 15 en los 11 s reservados; ahora **en paralelo** (5 a la vez, orden por
  aprobadas por dólar, mismo plan y topes de gasto). `apifyparallel.mjs` (rojo → verde). Antes: 1 de 15 / 1 de 13. Después: se mide el 01-dic.
- *Jooble* — «closer remoto» (16 → 0) → «appointment setter».
- *Panel «Misión»* — cuenta el inglés que pide español (8 de 10 aprobadas en inglés de la semana).

**5. Keywords** (`raw.query`, 1.er día, muestra pequeña): ganadora «closer de ventas» (3 → 1 closer); ineficaces «closer remoto» (16 → 0,
sustituida), «closer high ticket» (6 → 0, en vigilancia), «cerrador de ventas» (2 → 0, poco volumen: no se decide).

**6. Puntos ciegos**
1. *Hecho:* el motor gratuito (FreeHire, JobToday, Workable…) no se puede medir desde la nube (proxy). No sabemos cuántas válidas da hoy.
2. *Hecho:* los buscadores de Apify «sin esquema leído» se usan como respaldo y gastan a ciegas (caso LinkedIn A). Puede repetirse en otros
   portales con recetas sin esquema.
3. *Hipótesis:* Google Jobs y JSearch, las rutas más rentables, tienen pocas búsquedas al día (1-7 por pasada). Probablemente hay ofertas
   válidas que no pedimos.
- *Oportunidades:* escalar JSearch y Google Jobs dentro de sus topes; programar Milanuncios a diario (40 % de validez); claves de Jooble
  de dominios LatAm (hoy solo `es.jooble.org`).

**7. Experimento:** *Apify en paralelo.* Hipótesis: con el mismo gasto arrancan ≥ 5 portales por pasada (hoy 1). Coste: el mismo plan
diario. Resultado esperado: nota `etapa=apify · N de M arrancó` con N ≥ 5 el 01-dic. Decisión: KEEP si N ≥ 5 y sin superar el ritmo diario;
REVERT si sube el gasto por encima del plan.

**8. Incidencias:** (a) la tarea programada de la mañana no midió (sin conectores ni push) → movida a esta sesión; (b) A/B/C de §13 no
existe en la base (falta columna y regla) → requiere diseño + migración con orden del propietario; (c) el motor gratuito no medible.

**9. Plan de mañana:** 1) verificar Apify en paralelo e Indeed con el tope nuevo; 2) Google Jobs/JSearch: medir búsquedas por pasada y
proponer escalado con su coste; 3) Fantastic.jobs (LinkedIn): leer su salida para saber por qué devuelve 0.

**10. Estado general:** funciona lo barato (Google Jobs, JSearch, Jooble). Limita el reloj del cron y Apify caro e impreciso. Riesgo:
depender de tres rutas. Oportunidad: escalar las baratas antes de gastar más en scraping.

## 2026-11-30 · ciclo 2: la tarea programada no pudo medir; ciclo hecho a mano y panel «Misión» alineado con el inglés

**Fase 0 (*verified*):** la tarea programada de las 08:23 arrancó y terminó en 1,5 min **sin medir ni abrir PR**: su sesión tenía
Supabase y Tavily conectados en la cuenta pero no cargados (`enabledInChat: false`) y el repositorio no estaba entre sus fuentes con push.
Su informe salió con «—» (bien: no inventó). **Arreglo:** la tarea pasa a dispararse dentro de la sesión que ya tiene repo, push y
conectores (`WDC · ciclo diario (en esta sesión)`, 08:23 Madrid); la anterior queda desactivada. Este ciclo se hizo a las 21:40 UTC.

**Fase 1 — Auditoría 24 h (*verified*, base real, lectura):**
- **Válidas nuevas (aprobadas, closer/setter/cold caller): 12** (todas closer) + **63 borradores de esos perfiles esperando la pasada
  del cron** (53 de `apify-linkedin`). Media de los 6 días anteriores ≈ 30/día: hoy no es una caída sino retraso de revisión.
- **Coste ≈ 0,35 USD** (Apify 0,183 · SerpApi/Bright Data/RapidAPI anotado 0,171) → **CPOV ≈ 0,03 USD** (12 válidas).
- **Repetición:** 595 recibidas → 242 nuevas (**59 % repetidas**; ayer 86 %). Jooble 309 → 28 nuevas (91 %); el dedupe dentro de la
  pasada ya envía cada oferta una vez.
- **Hipótesis de ayer:** (1) `caducada` > 0 → **sí, 11** retiradas hoy por más de 10 días. (2) `ingles_sin_espanol` → 0 (preventiva,
  como se midió). (3) Término por oferta: **28 ofertas con `raw.query`** → ya se mide. (4) Apify > 2 de 15 → **no: 1 de 15 y 1 de 13**;
  además Indeed se paró por **presupuesto mensual de pago agotado (9,35 de 10 USD)**.
- **Jooble por término (1.er día, muestra pequeña):** «closer remoto» 16 → **0** de closer/setter/cold caller (abogados, seguros, viajes:
  Jooble empareja «remoto» con cualquier remoto); «closer high ticket» 6 → 0 (seguros); «cerrador de ventas» 2 → 0; «closer de ventas»
  3 → 1 closer. Regla del prompt: se aparca/sustituye tras 3 ciclos con la cifra; seguimiento mañana.
- **Apify Trabajos.com:** 79 nuevas hoy y 0 de perfil (14 días: 142 → 4 de perfil, 9 aprobadas). Coste ínfimo (0,0025 USD), valor casi nulo.

**Fase 2/4 — Cambio del día (*tested*, rojo → verde):** el panel «Misión» (`lib/missionMetrics.ts`) contaba como no válida cualquier
oferta en inglés. Ahora usa la regla del propietario (`englishAllowed`: pide español / bilingüe / público hispano, o ubicación en España o
LatAm), la misma que la puerta `ingles_sin_espanol` de `judgeOffer`. Medido: de 187 aprobadas de closer/comercial en 7 días, 10 en
inglés y 8 cumplen la regla de idioma. `mission.mjs` 15/15 (paso nuevo), `autoreview`, `market`, `sourcecontrol`, `score` `exit=0`; `tsc`.

**Informe ejecutivo**
1. **KPIs:** 12 válidas nuevas (+63 de perfil pendientes de revisión) | ≈ 0,35 USD | CPOV ≈ 0,03 USD | 59 % repetidas recibidas, evitadas
   en origen: no medible aún.
2. **Decisiones:** nada pausado ni escalado (muestra de 1 día en términos); tarea programada movida a esta sesión; medida del panel
   alineada con la regla del inglés; prompt v2.1 (Fase 0 exige herramientas cargadas, KPIs con borradores pendientes, aviso de tope mensual).
3. **Hipótesis para mañana:** con el presupuesto mensual renovado el 1-dic, Apify debería arrancar Indeed (su mejor fuente de pago: 47
   aprobadas/7 días el 29-nov) y las ≈ 63 de perfil pendientes deberían aprobarse en la pasada de las 06:00 → válidas del 1-dic ≥ 30.
   Segundo día de datos por término de Jooble: si «closer remoto» sigue en 0, se marca para sustituir al tercer día.

**Tope de pago (*verified*):** por orden del propietario (30-nov) `paid_budget.monthly_usd` pasa de **10 a 15 USD/mes** (UPDATE sobre
la fila de `cloud-wdc`, `updated_by` lo registra). Es el límite que usa Apify (`lib/apify.ts`). Los topes por proveedor no cambian.

**Te toca a ti:** nada bloqueante.

**No medido:** motor gratuito (`/api/funnel`, el proxy lo bloquea); «evitadas en origen».

## 2026-11-29 · ciclo 1 (2.ª parte): regla del inglés y prompt v2

- **Orden del propietario:** no cortar el inglés mientras la oferta sea bilingüe, pida español o sea de un país de habla hispana.
- **Medido antes de cambiar (*verified*, 14 días, aprobadas):** 67 en inglés (64 con ubicación en España, 2 en LatAm, 1 en euros);
  **0 se habrían cortado** con la regla nueva. Es preventiva: desde #201 un closer remoto de EE. UU. en inglés ya podía llegar a 55.
- **Cambio (*tested*, rojo → verde):** `asksForSpanish` (`lib/market.ts`) y puerta `ingles_sin_espanol` en `judgeOffer`: solo inglés
  entra con ubicación en España/LatAm o si pide español / bilingüe / público hispano; si no, se retira con su motivo (visible en
  embudo y Control de fuentes). Cobrar en euros no basta. `autoreview.mjs` (paso nuevo, 7 casos).
- **Prompt v2:** `docs/ops/PROMPT_CICLO_DIARIO.md`, fuente única de la tarea diaria (cambios frente a v1 en la PR). Pendiente para el panel «Misión» (#204, de otra sesión): su `isSpanishText` aún exige español; cuando se fusione, alinearlo
  con `asksForSpanish` para que el inglés bilingüe cuente como válido.

## 2026-11-29 · ciclo 1: frescura < 10 días, término que trajo cada oferta y Jooble hacia closer

**Encargo del propietario (2026-11-29):** ciclo diario en 5 fases (auditar → corregir → expandir → ejecutar → informe) para ser la academia con más y mejores ofertas de closer **remoto y en español**, al menor coste. Este es el primer ciclo; lo que no se pudo hacer queda abajo.

**Fase 1 — Auditoría (*verified*, `external_offers`, `external_ingest_runs` y `apify_runs` reales, lectura, 2026-11-29 ~12 UTC):**
- **24 h:** 746 recibidas → **102 nuevas** (86 % ya conocidas) → **20 aprobadas nuevas, las 20 de closer/setter/cold caller/SDR** (Google Jobs 17, Jooble 3); 75 borradores esperan la pasada del cron. Aprobadas hoy contando borradores antiguos: 66.
- **Coste 24 h ≈ 0,25 USD** (Apify 0,115 · SerpApi 0,100 · Bright Data 0,026 · RapidAPI 0,005) → **≈ 0,012 USD por aprobada nueva**. El coste de Apify de hoy (Trabajos.com, 53 borradores) aún no tiene aprobadas: su CPOV sale mañana.
- **Repetición por fuente (24 h):** **Jooble 630 recibidas → 16 nuevas (97,5 % repetidas)**, gratis en dinero pero gasta reloj del cron; JSearch 60 %; Google Jobs 45 %; Apify Trabajos 0 %.
- **Apify y la reserva de tiempo (#198):** los dos crons de hoy anotaron `[reserva 11 s] 2 de 15` y `2 de 13 arrancó`. **Mejora de 0 a 2, pero 11-13 portales siguen sin arrancar por reloj.**
- **Frescura:** de 1.276 ofertas vistas en 7 días, 196 llegaron ya con más de 10 días; **133 aprobadas vivas tienen `posted_at` de hace más de 10 días** (LinkedIn/Apify 43, Jooble 27, Google Jobs 26, InfoJobs 24). Causa (*inspected*): `external_upsert` renueva `expires_at` (visto + 10 días) cada vez que una fuente vuelve a ver el anuncio y `judgeOffer` no miraba la fecha de publicación. La vista de alumnas ya las ocultaba por `posted_at`, pero gastaban el tope diario de aprobación.
- **Motivos de retirada (7 días):** sin_perfil 273 · score_bajo 215 · comercial_sin_claridad 81 · no_es_oferta 23 · sin_mercado 17 · idioma_dudoso 2.
- **Jooble por perfil (7 días):** 180 → sin rol 74 (0 aprobadas) · comercial genérico 57 (11) · setter 21 (17) · cold caller 10 (10) · closer 9 (7).
- **Mercado «remoto y en español en cualquier país» (pendiente 1 del encargo):** las 49 ofertas de closer/setter/cold caller sin mercado de la semana son **en inglés** (Upwork, LinkedIn EE. UU.) o sin texto (Facebook/Skool). `marketFor` ya asigna LatAm a un anuncio con ≥ 3 palabras españolas sin ubicación, así que **no hay fuga que arreglar en la regla de mercado**; no se toca.
- **No medido:** el motor gratuito (`/api/funnel`): el proxy de esta sesión rechaza el host (403) y la copia cacheada que devuelve Tavily es del 2026-11-24. Las columnas `remote` y `language` de `external_offers` están vacías en las 1.276 filas: «remoto» no se puede medir desde la base.

**Fase 2/3 — Cambios (*tested*, rojo → verde):**
1. **Frescura en la revisión automática:** `judgeOffer` retira con motivo **`caducada`** lo publicado hace ≥ 10 días (`FRESH_DAYS`); sin fecha o con fecha ilegible no se supone vieja. Va después de «no es oferta / enlace cerrado» y no entra en la auditoría de aprobadas (`withdrawalReason`), así que **no retira nada ya aprobado**. Etiqueta y siguiente paso en `reviewReasons` y Control de fuentes. `autoreview.mjs` (paso nuevo).
2. **Término que trajo cada oferta (`raw.query`):** las APIs oficiales (Jooble, InfoJobs, Adzuna) guardan el término de búsqueda en `raw` (lista `RAW_KEYS`); la base no sobrescribe `raw` al volver a ver la oferta, así que queda el primero. Dentro de una pasada, una oferta repetida en varios términos se envía una vez (si la repetición trae la descripción que faltaba, se usa sin cambiar el término). Es la base para retirar términos tras 3 días sin cualificadas. `api-shapes.mjs` (paso nuevo), `infojobs.mjs` (ahora cuenta 3 únicas en vez de 21 envíos repetidos).
3. **Jooble hacia closer:** fuera «asesor comercial» y «ejecutivo comercial»; entran «closer remoto» y «cerrador de ventas». Mismo número de consultas (7): no gasta más reloj.

**Evidencia:** `autoreview`, `api-shapes`, `infojobs`, `sourcecontrol`, `funnel`, `ruleaudit`, `ingest`, `searchbank`, `score`, `market`, `freelance`, `parity`, `spendfloor`, `cronbudget`, `apifyerror`, `sourcehealth` `exit=0`; `tsc` limpio; `npm run design` y `npm run handoff` OK; build OK; `run.sh` en verde hasta `ui.mjs` (`flow` 64/64), que **no arrancó** aquí porque la versión de Playwright no encuentra su Chromium en este entorno: `ui.mjs` y los pasos posteriores **no se ejecutaron**; los corre el CI. Python no ejecutado.

**Fase 5 — Informe del día:**
- **KPIs:** 20 ofertas válidas nuevas · ≈ 0,25 USD · ≈ 0,012 USD/oferta válida · 86 % de lo recibido ya era conocido (la base no lo duplica, pero **se pidió**: no es «evitado» en origen).
- **Decisiones:** fuera 2 términos genéricos de Jooble; lo caducado deja de aprobarse; cada oferta registra su término. Nada pausado ni escalado en pago: el reparto por aprobadas por dólar (`spendPlan`) ya existe y hoy el cuello es el **reloj** del cron, no el dinero.
- **Hipótesis para mañana:** con `raw.query`, medir aprobadas por término en Jooble (≥ 1 día de datos) y retirar el que dé 0; esperado `by_reason.caducada` > 0 y menos comerciales genéricos de Jooble. Si Apify sigue en 2 de 15, lanzar los portales en paralelo dentro de su reserva.

**Pendiente (no hecho):** (a) retirada automática de términos tras 3 días sin cualificadas (falta la serie de `raw.query`; solo APIs oficiales, no Apify/SerpApi/RapidAPI/motor); (b) Jooble sin re-pedir lo ya visto: su doc oficial no documenta filtro de fecha (solo `keywords`, `location`, `radius`, `salary`, `page`, `ResultOnPage`, `SearchMode`, `companysearch`), así que no se inventa; (c) nuevas fuentes gratuitas; (d) **decisión del propietario:** el encargo dice «idioma: español», pero desde el 2026-11-18 el inglés se aprueba igual (la alumna lo filtra). No se ha cambiado.

