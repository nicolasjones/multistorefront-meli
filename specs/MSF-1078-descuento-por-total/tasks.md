# Tasks: Descuento por total de la compra (MSF-1078)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |` (`T### [P] [Historia] descripción (RF/CA)`). Las marcas de cada historia las escribe el orquestador en su side-car `tasks/<HISTORIA>.md` (no se edita este archivo en los PR de historia); `pnpm tareas:consolidar` las vuelca al cerrar la spec y ninguna queda abierta (regla del repo). TDD: el test pgTAP o Vitest va antes que el código.
**Unidades de entrega**: **cada historia es un PR independiente** (F-PRE-22, F-PRE-23, F-PRE-24 y F-PRE-25), con `/clear` entre una y otra; cada fase termina en un Checkpoint.
**Validación por fase**: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm prototipo:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, `pnpm lint`, `pnpm build` y `pnpm test`. Esquema re-verificado (Principio VII).

## Matriz de trazabilidad

| Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|
| F-PRE-22 | US1 | RF-PRE-22-1…7, CA-PRE-22-1…7, RF-DT-2, CA-DT-2 | T001–T009 |
| F-PRE-23 | US2 | RF-PRE-23-1…6, CA-PRE-23-1…6, RF-DT-1, CA-DT-1 | T010–T019 |
| F-PRE-24 | US3 | RF-PRE-24-1…5, CA-PRE-24-1…7 | T020–T026 |
| F-PRE-25 | US4 | RF-PRE-25-1…5, CA-PRE-25-1…4 | T027–T033 |
| Cierre | — | docs, roadmap, seguridad, maqueta | T034–T036 |

## Fase 1: F-PRE-22 · Tramos por tienda, editables y activables (US1) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-PRE-22] Tests pgTAP primero `descuento_total_tramos.test.sql`: validaciones de D2 (0, 100, 3 decimales, repetido, 21 tramos, descuento que baja al subir), guardado y relectura ordenada, otra tienda sin ver, interruptor apagado por defecto, `40001` con versión vieja, idempotencia sin mover `updated_at`, `lectura` con `42501`, otra organización igual a un id inexistente, `anon` sin ejecución, exportación total (CA-PRE-22-1…6, CA-DT-2) | Pendiente |
| T002 | [F-PRE-22] Migración `…_descuento_total_tramos.sql`: las dos tablas, RLS, grants (incl. `service_role`), filas de `exportacion_total_columnas`, tipo de evento `descuento_total.guardado` declarado en el seed de `registro_inalterable.test.sql`, RPC `obtener_descuento_total` y `guardar_descuento_total` con `revoke … from public, anon` y `grant execute … to authenticated`; reversión en el encabezado; renumerar sobre `origin/dokploy` (RF-PRE-22-1…6, RF-DT-2) | Pendiente |
| T003 | [F-PRE-22] Vitest primero de `lib/ventas/descuentoTotal.ts`: validación espejo (D2), traducción de errores y mapeo de la RPC (RF-PRE-22-2, RF-PRE-22-3) | Pendiente |
| T004 | [F-PRE-22] Pestaña «Descuentos por monto» (`DescuentosMontoTab.tsx`) registrada en «Configuración de ventas»: tarjeta del interruptor, tarjeta «Tramos», tabla, «Quitar», «+ Agregar tramo», texto vacío, avisos de D14, autoguardado de D13 y solo lectura sin controles; `pnpm prototipo:inventario` y matriz (RF-PRE-22-7) | Pendiente |
| T005 | [P] [F-PRE-22] Vitest de la pestaña: alta, edición, quitar, interruptor, fila incompleta que no se guarda, errores, conflicto `40001` con recarga, solo `lectura` (CA-PRE-22-1…6) | Pendiente |
| T006 | [P] [F-PRE-22] Fila «Empresa activa»: test que cambia de empresa (selector de la pantalla y barra superior) con filas sin guardar y un aviso abierto: recarga tramos e interruptor, descarta lo sin guardar y no guarda datos de la tienda anterior (CA-PRE-22-7) | Pendiente |
| T007 | [F-PRE-22] E2E Playwright: cargar dos tramos, recargar y verlos; encender y apagar; ver la otra tienda vacía | Pendiente |
| T008 | [F-PRE-22] Documentación: ayuda de la pestaña, `manualPorDestino.ts`, `docs/precios.md`, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` | Pendiente |
| T009 | [F-PRE-22] Guardas de la fase (lista de «Validación por fase») — evidencia: salida | Pendiente |

**Checkpoint F-PRE-22**: historia entregada y verificada; no cambia ningún precio. Mergear su PR con `scripts/merge-con-revisiones.sh` antes de seguir.

## Fase 2: F-PRE-23 · Aplicar el descuento por total en la venta (US2) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T010 | [F-PRE-23] Inventario con `grep` sobre `origin/dokploy` de la **última versión vigente** de cada función del plan (`precio_linea_venta(_calculo)`, `guardar_lineas_comprobante`, `obtener_comprobante`, llamadores del motor) y de `private.descuento_con_tope`; anotarlo en el encabezado de la migración | Pendiente |
| T011 | [F-PRE-23] Tests pgTAP primero `descuento_total_motor.test.sql`: paridad bit a bit (tienda apagada, sin tramos, sin tramo alcanzado, total `null`), borde del tramo, IVA mixto y exentos, USD, precio propio, tope 3 % con rige 8 %, máximo 0 %, líneas con precio manual y `sin_stock` fuera del total, snapshot de línea y encabezado, mostrador y tienda intactos (CA-PRE-23-1…5, CA-DT-1) | Pendiente |
| T012 | [F-PRE-23] Migración `…_descuento_total_motor.sql`: columnas nuevas nulables con `check`, funciones `private` (`tramo_descuento_total`, `descuento_total_aplicable`, `total_referencia_comprobante`), motor con `p_total_referencia`, `guardar_lineas_comprobante` con total previo y snapshot, `obtener_comprobante` con las claves nuevas; reversión en el encabezado (RF-PRE-23-1…5) | Pendiente |
| T013 | [F-PRE-23] Test de catálogo: `anon` y `authenticated` sin `execute` sobre las funciones `private` nuevas, `search_path = ''`, y que `motor_presupuesto_tienda`, `cotizar_presupuesto_tienda` y `precios_cliente` no devuelven datos del descuento por total (RF-DT-1, CA-DT-1) | Pendiente |
| T014 | [F-PRE-23] Vitest primero: rótulo de línea «Por monto −N %» y «(tope del producto)», frase «Total de la compra con IVA: … → tramo del N %.» / «La compra no llega al primer tramo.», comprobante anterior sin frase, criterio de IVA del consumidor final (CA-PRE-23-6) | Pendiente |
| T015 | [F-PRE-23] `ventasLineas.ts` y `LineasComprobante`: rótulo y frase a partir de lo que devuelve el servidor (sin cálculo en el navegador); `pnpm prototipo:inventario` y matriz (RF-PRE-23-6) | Pendiente |
| T016 | [P] [F-PRE-23] Fila «Empresa activa» del comprobante: test que cambia la empresa activa con un comprobante abierto y no lo altera (CA-PRE-22-7, D17) | Pendiente |
| T017 | [F-PRE-23] E2E: cargar tramos, armar un presupuesto que llegue al tramo, ver la marca y la frase, bajar la cantidad y ver que cambia de tramo (CA-PRE-23-1, CA-PRE-24-5) | Pendiente |
| T018 | [F-PRE-23] Documentación: ayuda y manual del comprobante, `docs/precios.md`, `docs/proteccion-margen.md` (consumidor nuevo del tope), `pnpm docs:capturas` | Pendiente |
| T019 | [F-PRE-23] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-PRE-23**: historia entregada y verificada. Antes del merge: comprobar en un entorno con la tienda encendida que los precios coinciden con la tabla de la spec.

## Fase 3: F-PRE-24 · Combinar con los otros descuentos: rige el mayor (US3) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T020 | [F-PRE-24] Tests pgTAP primero `descuento_total_combinacion.test.sql`: matriz normal (con lista −20 %, con descuento personal) × escala × total × promoción, empates (escala gana al total), snapshot exclusivo del que rigió, tope que no encarece una promoción, guarda sin falsos positivos con total y `PT412` por cambio de tramo (`descuento_total`), ahorro (CA-PRE-24-1…7) | Pendiente |
| T021 | [F-PRE-24] Migración `…_descuento_total_combinacion.sql`: desempate y snapshot exclusivo en el motor, `lineas_con_promocion_desactualizada` con total y chequeo del tramo, `ahorro` en `obtener_comprobante`; partir de la última versión vigente; reversión en el encabezado (RF-PRE-24-1…5) | Pendiente |
| T022 | [F-PRE-24] Vitest primero: «Ahorro sobre el precio normal», la marca de lista y de promoción junto a la del tramo, aviso de precios cambiados con el detalle nuevo (CA-PRE-24-3, CA-PRE-24-6, CA-PRE-24-7) | Pendiente |
| T023 | [F-PRE-24] UI del comprobante: frase con el ahorro y aviso «Los precios cambiaron…» para el detalle `descuento_total` (RF-PRE-24-4, RF-PRE-24-5) | Pendiente |
| T024 | [F-PRE-24] E2E: cliente con lista −20 % y cliente sin lista ante el mismo total, y confirmación de un borrador cuyo tramo cambió (CA-PRE-24-1, CA-PRE-24-6) | Pendiente |
| T025 | [F-PRE-24] Documentación: tabla «qué descuento rige» en `docs/precios.md`, ayuda y manual, capturas | Pendiente |
| T026 | [F-PRE-24] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-PRE-24**: historia entregada y verificada.

## Fase 4: F-PRE-25 · Conservar el descuento al copiar, facturar y en notas de crédito (US4) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T027 | [F-PRE-25] Tests pgTAP primero `descuento_total_documentos.test.sql`: copiar recalcula con los tramos vigentes y guarda snapshot completo, facturar conserva sin recalcular aunque cambien los tramos, nota de crédito total y parcial al precio cobrado con la misma marca y sin re-elegir tramo, editar o apagar los tramos no altera lo guardado, `obtener_comprobante` con claves nuevas y nulos en comprobantes anteriores (CA-PRE-25-1…4) | Pendiente |
| T028 | [F-PRE-25] Migración `…_descuento_total_documentos.sql`: `copiar_presupuesto` con `total_referencia_comprobante` y snapshot, `facturar_presupuesto` y `emitir_nota_credito` copiando las columnas nuevas de la línea y el encabezado; cada una desde su última versión vigente; reversión en el encabezado (RF-PRE-25-1…5) | Pendiente |
| T029 | [F-PRE-25] Vitest primero: la nota de crédito muestra la misma marca y el precio cobrado; la copia muestra frase y marcas (CA-PRE-25-1, CA-PRE-25-3) | Pendiente |
| T030 | [F-PRE-25] UI: marca y frase en el presupuesto copiado, la factura y el diálogo «Nota de crédito» (solo las líneas; el diálogo no cambia); documento impreso donde ya muestra el rótulo de la escala (verificar con `grep`) | Pendiente |
| T031 | [F-PRE-25] E2E: cargar tramos, presupuesto con descuento, copiar, cambiar los tramos, facturar el original y emitir una nota de crédito parcial (CA-PRE-25-1…4) | Pendiente |
| T032 | [F-PRE-25] Documentación: flujo de conservación en `docs/precios.md`, ayuda y manual, capturas | Pendiente |
| T033 | [F-PRE-25] Guardas de la fase — evidencia: salida | Pendiente |

**Checkpoint F-PRE-25**: historia entregada y verificada.

## Fase 5: Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T034 | Revisión de seguridad de la épica completa sobre el SHA final (autorización por tienda y rol, ninguna RPC pública devuelve tramos, `search_path`, `anon`) — evidencia: comentario `REVISIÓN SEGURIDAD · APROBADO` | Pendiente |
| T035 | `pnpm tareas:consolidar`, `pnpm tareas:check`, fila de `docs/roadmap-template.md` a «Implementado» con el link a la spec y `pnpm docs:check` | Pendiente |
| T036 | Verificación en el entorno de desarrollo: tramos cargados, venta con tramo, copia, factura y nota de crédito — evidencia: capturas | Pendiente |
