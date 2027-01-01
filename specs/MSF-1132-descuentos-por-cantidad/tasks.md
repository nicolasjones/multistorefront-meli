# Tasks: Descuentos por cantidad (MSF-1132)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md) · Formato: tabla `| Tarea | Descripción | Estado |`; al iniciar la implementación (`desarrollar-epica`) las filas pasan al formato de casillas `- [ ]` de cada historia. TDD: el test pgTAP o Vitest va antes que el código. **Al cerrar cada fase ninguna tarea queda `[ ]`**: se hace con evidencia o se cierra con `[x]` + `Desvío: <motivo>` y seguimiento trazado.

## Matriz de trazabilidad

| Tracker | Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|---|
| MSF-1133 | F-PRE-26 | US1 | RF-PRE-26-1…4, CA-PRE-26-1…3, CA-DQ-5 | T001–T006 |
| MSF-1134 | F-PRE-27 | US2 | RF-PRE-27-1…6, RF-DQ-1…9, 11, CA-PRE-27-1…6, CA-DQ-1…10 | T007–T017 |
| MSF-1135 | F-PRE-28 | US3 | RF-PRE-28-1…4, CA-PRE-28-1…5 | T018–T021 |
| MSF-1136 | F-PRE-29 | US4 | RF-PRE-29-1…5, RF-DQ-10, CA-PRE-29-1…4 | T022–T027 |
| Cierre | — | — | docs, roadmap, seguridad, maqueta | T028–T032 |

## Phase 1: F-PRE-26 · Catálogo de conceptos de escala (US1)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-PRE-26][US1] Tests pgTAP primero: `conceptos_escala.test.sql` (alta, edición, nombre repetido normalizado, unidades 1 y % 100 rechazados, eliminar en uso y sin uso con la FK, cambio de unidades/% solo si el concepto no está en uso (D19), `lectura` sin escritura, evento de Actividad con conteos) — evidencia: rojo antes del código | [x] hecha (marca en `tasks/<historia>.md`) |
| T002 | [F-PRE-26][US1] Migración `…_conceptos_escala.sql`: las dos tablas (`conceptos_escala` y `producto_escalas`) con FK compuestas y `on delete restrict`, `check`, único normalizado, disparador de unicidad efectiva, RLS, grants (incl. `service_role`), RPC `guardar_concepto_escala`, `eliminar_concepto_escala`, `listar_conceptos_escala` (con conteo de uso), eventos de Actividad y su seed en `registro_inalterable.test.sql` — evidencia: pgTAP verde, `rls_en_toda_tabla` y `privilegios_anon_endurecidos` | [x] hecha (marca en `tasks/<historia>.md`) |
| T003 | [P] [F-PRE-26][US1] Migración `…_conceptos_escala_exportacion_total.sql` con las dos tablas, partiendo de la versión vigente en `origin/dokploy` — evidencia: `exportacion_total.test.sql` y `verificar-trampas-conocidas.mjs` (T4/T6) | [x] hecha (marca en `tasks/<historia>.md`) |
| T004 | [F-PRE-26][US1] Diálogo «Conceptos…» (lista, alta, edición, eliminar deshabilitado si está en uso, «Listo») con Vitest primero, incluido solo `lectura` sin botones (CA-DQ-5) — evidencia: Vitest | [x] hecha (marca en `tasks/<historia>.md`) |
| T005 | [P] [F-PRE-26][US1] Fila «Empresa activa: no aplica»: test que cambia de empresa con el diálogo abierto y no se cierra ni pierde datos — evidencia: Vitest | [x] hecha (marca en `tasks/<historia>.md`) |
| T006 | Guards de la fase: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` — evidencia: salida | [x] hecha (marca en `tasks/<historia>.md`) |

**Checkpoint F-PRE-26**: historia entregada y verificada.

## Phase 2: F-PRE-27 · Escalas por cantidad en cada producto (US2)

| Tarea | Descripción | Estado |
|---|---|---|
| T007 | [F-PRE-27][US2] Inventario del motor: `grep` de la última versión vigente de cada función y llamador de la tabla del plan (incluidas copia de presupuesto, nota de crédito, tienda y validación de ítems) — evidencia: lista con migración y línea de cada una en el PR | [x] hecha (marca en `tasks/<historia>.md`) |
| T008 | [F-PRE-27][US2] Tests pgTAP primero: `producto_escalas.test.sql` (valores propios y generales, vuelta al general, concepto repetido, unicidad efectiva incluido el choque en `guardar_escalas_producto` y en el disparador (el choque por cambio de general en `guardar_concepto_escala` y `aplicar_cambio_concepto` se prueba en la fase 3), tope de 50, versión y `40001` por edición concurrente que agrega o borra, reintento con la versión ya usada (responde `40001` sin cambios; guardar el mismo contenido con la versión vigente es éxito sin cambios ni historial, D21),  `listar_escalas_producto`) y `escalas_motor_precio.test.sql` (paridad sin escalas, cantidad, escala de mayores unidades, lista del cliente, precio propio, promoción, piso de $ 0,01, consumidor sin tipo en mostrador, presupuesto y tienda, snapshot, copia y nota de crédito, guarda de precios desactualizados con escala, `facturar_presupuesto`) — evidencia: rojo antes del código | [x] hecha (marca en `tasks/<historia>.md`) |
| T009 | [F-PRE-27][US2] pgTAP `escalas_conversion.test.sql`: conceptos ya existentes con 5/10/50 unidades o con el nombre tomado, neto de la escala nueva (cadena D6) = neto anterior de `precio_para_calculo` con el precio fijo, por tienda (no el precio final de la línea, que D7 puede bajar) (regla y redondeo, precio propio, USD, lista del cliente), no convertibles, debajo del costo y resumen en Actividad — evidencia: rojo antes de la migración | [x] hecha (marca en `tasks/<historia>.md`) |
| T010 | [F-PRE-27][US2] Migración `…_producto_escalas_rpc.sql`: `guardar_escalas_producto`, `listar_escalas_producto`, columnas de snapshot con `check` en `comprobantes_venta_lineas`, eventos `producto_escalas.guardado` y `producto_escalas.conversion_resumen` y su seed en `registro_inalterable.test.sql` — evidencia: pgTAP verde | [x] hecha (marca en `tasks/<historia>.md`) |
| T011 | [F-PRE-27][US2] Migración `…_escalas_motor_precio.sql` según el inventario (T007), con `drop` y recreación donde cambia un `returns table`; si MSF-1087 ya está implementada en `dokploy`, conectar `private.descuento_con_tope` en `descuento_escala_aplicable` y construir la marca «Frenado por el máximo (N %)» de la tarjeta (CA-DQ-11); si no, `[x]` con `Desvío:` y seguimiento trazado — evidencia: pgTAP de motor y de paridad | [x] hecha (marca en `tasks/<historia>.md`) |
| T012 | [F-PRE-27][US2] Eventos de conversión en el seed de `registro_inalterable.test.sql`; verificación previa por entorno (cuántos x5/x10/x50 cargados, cuántos no se convierten, en cuáles queda por debajo del costo) y migración `…_escalas_conversion.sql` con `guardar_precios_escala` convertidor, reutilizando un concepto existente con esas unidades y, si el nombre Pack/Caja/Bulto está tomado con otras unidades, no convertir e informar (D9) — evidencia: salida de la verificación y pgTAP; con no convertibles o precios bajo el costo, `sdlc pendiente` con el listado para el dueño | [x] hecha (marca en `tasks/<historia>.md`) |
| T013 | [F-PRE-27][US2] Tarjeta de escalas de la ficha (concepto de la lista, propio/general, precio c/u sobre el precio de lista sin empresa, nota de costo solo a quien ya ve costos, errores del prototipo, dos ediciones concurrentes) reemplazando `EscalasPrecio`; `ProductoAlta` y `ProductosCarga` sin precios fijos — evidencia: Vitest, incluido solo `lectura` y cambio de empresa con la ficha abierta | [x] hecha (marca en `tasks/<historia>.md`) |
| T014 | [P] [F-PRE-27][US2] Adaptar tienda (`tiendaPedido`, `tiendaPreciosCliente`, `LineaLista`, tabla de tramos de `precios_cliente` —solo para quien la ve hoy, sin concepto ni %, con pgTAP de que un cliente sin tipo no recibe tramos— y `precio_referencia_pedido`), líneas de venta y nota de crédito (texto «Caja −10 %»), importación de productos y API/webhook solo si cambian de significado — evidencia: Vitest, pgTAP de `precios_cliente` (cliente sin tipo o sin cuenta sin tramos; mayorista con unidades y precio, sin concepto ni %) y los tests de workers/edge existentes en verde | [x] hecha (marca en `tasks/<historia>.md`) |
| T015 | [P] [F-PRE-27][US2] pgTAP `escalas_seguridad.test.sql` (dos organizaciones, concepto de otra organización, `anon`, `lectura`, `search_path`, mismo error que «no existe», costo y margen ausentes de los listados, RPC públicas sin concepto ni %, Actividad con conteos sin nombres) — evidencia: verde | [x] hecha (marca en `tasks/<historia>.md`) |
| T016 | [F-PRE-27][US2] E2E `descuentos-por-cantidad.e2e.ts` (escala en un producto y venta que la alcanza) — evidencia: corrida verde | [x] hecha (marca en `tasks/<historia>.md`) |
| T017 | Guards de la fase: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` — evidencia: salida y revisión de `docs/precios.md` | [x] hecha (marca en `tasks/<historia>.md`) |

**Checkpoint F-PRE-27**: historia entregada y verificada.

## Phase 3: F-PRE-28 · Aviso al cambiar un valor general (US3)

| Tarea | Descripción | Estado |
|---|---|---|
| T018 | [F-PRE-28][US3] Tests pgTAP primero: `concepto_cambio_general.test.sql` (conteos, dejar, pasar todos, uno por uno con dos ids, cancelar no escribe, tope de 200 ids, id ajeno, choque de unidades que rechaza todo, conflicto por `updated_at` del concepto y reintento con el `updated_at` ya usado (`40001` sin cambios), choque por cambio de general en `guardar_concepto_escala` y en los tres modos, `lectura` contra `listar_impacto_concepto` y `contar_impacto_concepto` (`42501`)) — evidencia: rojo antes del código | [x] hecha (marca en `tasks/<historia>.md`) |
| T019 | [F-PRE-28][US3] Migración `…_concepto_cambio_general.sql`: `contar_impacto_concepto`, `listar_impacto_concepto` (buscador y cursor), `aplicar_cambio_concepto` transaccional, habilita el cambio de un concepto en uso solo por ese camino y evento de Actividad con conteos (y su seed en `registro_inalterable.test.sql`) — evidencia: pgTAP verde | [x] hecha (marca en `tasks/<historia>.md`) |
| T020 | [F-PRE-28][US3] Aviso por concepto cambiado (tres opciones, primera marcada, lista «uno por uno» con buscador, «Tildar todos», «Destildar todos», cancelar) con Vitest primero — evidencia: Vitest | [x] hecha (marca en `tasks/<historia>.md`) |
| T021 | Guards de la fase: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` — evidencia: salida | [x] hecha (marca en `tasks/<historia>.md`) |

**Checkpoint F-PRE-28**: historia entregada y verificada.

## Phase 4: F-PRE-29 · Ver y editar las escalas de todos los productos (US4)

| Tarea | Descripción | Estado |
|---|---|---|
| T022 | [F-PRE-29][US4] Tests pgTAP primero: `escalas_listado.test.sql` (una fila por producto, columna por concepto, propio vs general, filtro, búsqueda combinada con el filtro, cursor, tope de `p_limite`, sin costo ni margen) — evidencia: rojo antes del código | [x] hecha (marca en `tasks/<historia>.md`) |
| T023 | [F-PRE-29][US4] Migración `…_escalas_listado.sql`: `listar_escalas_productos`, `contar_escalas_productos` e índices — evidencia: pgTAP verde y `EXPLAIN` con unos 50.000 productos | [x] hecha (marca en `tasks/<historia>.md`) |
| T024 | [F-PRE-29][US4] Vista «Descuentos por cantidad» (acceso desde el listado de Productos, tabla con `MiniaturaProducto`, buscador, filtro, ventana de edición, carga infinita y estados compartidos) — evidencia: Vitest, incluido solo `lectura` | [x] hecha (marca en `tasks/<historia>.md`) |
| T025 | [P] [F-PRE-29][US4] Fila «Empresa activa: no aplica»: cambio de empresa con la vista y la ventana abiertas — evidencia: Vitest | [x] hecha (marca en `tasks/<historia>.md`) |
| T026 | [F-PRE-29][US4] E2E completo del recorrido (concepto → escala → cambio general con aviso → vista → venta) — evidencia: corrida verde | [x] hecha (marca en `tasks/<historia>.md`) |
| T027 | Guards de la fase: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` — evidencia: salida | [x] hecha (marca en `tasks/<historia>.md`) |

**Checkpoint F-PRE-29**: historia entregada y verificada.

## Phase 5: Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T028 | [CIERRE] Documentación: `docs/precios.md`, `docs/tecnico/descuentos-por-cantidad.md`, manual de producto con capturas (`pnpm docs:capturas`), `permisos-por-rol.md`, `actividad.md`, `mkdocs.yml` — evidencia: `pnpm docs:check` | [x] Desvío: las capturas del manual (`pnpm docs:capturas`) no se rehacen: el nodo no tiene Docker ni dataset demo; seguimiento: «📌 Pendiente» de MSF-1132 en el tracker. Texto y `mkdocs.yml` hechos |
| T029 | [CIERRE] Revisión de seguridad integral (RLS, `anon`, `security definer`, grants, conversión, motor) anotada en `docs/` — evidencia: nota | [x] hecha: nota en `docs/tecnico/descuentos-por-cantidad.md` |
| T030 | [CIERRE] `docs/roadmap-template.md`: fila de Descuentos por cantidad; corregir o anotar la maqueta `DescuentosPorCantidad.dc.html` (selección de escala por cantidad, D5) y regenerar su inventario con `pnpm prototipo:inventario` — evidencia: diff | [x] hecha: fila en el roadmap; maqueta anotada, no editada (D5), ver la nota técnica |
| T031 | [CIERRE] Seguimientos trazados de lo confirmable por el dueño (S1–S7) y de MSF-1087 (tope y marca) y MSF-1081 si quedaron enganches pendientes — evidencia: tareas `seguimiento` en el tracker | [x] hecha: seguimientos anotados con `sdlc pendiente` en la épica |
| T032 | [CIERRE] Retirar `private.escala_para_linea` y las funciones sin llamadores solo si ya no tienen usos (si no, seguimiento: migración posterior) — evidencia: `grep` | [x] Desvío: no se retira (aún la usan pgTAP y migraciones); seguimiento: «📌 Pendiente» de MSF-1132 en el tracker, ver la nota técnica |
