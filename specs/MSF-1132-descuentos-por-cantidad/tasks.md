# Tasks: Descuentos por cantidad (MSF-1132)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md) · Formato: tabla `| Tarea | Descripción | Estado |`; al iniciar la implementación (`desarrollar-epica`) las filas pasan al formato de casillas `- [ ]` de cada historia. TDD: el test pgTAP o Vitest va antes que el código. **Al cerrar cada fase ninguna tarea queda `[ ]`**: se hace con evidencia o se cierra con `[x]` + `Desvío: <motivo>` y seguimiento trazado.

## Matriz de trazabilidad

| Tracker | Historia | US | RF / CA dueños | Tareas |
|---|---|---|---|---|
| MSF-1133 | F-PRE-26 | US1 | RF-PRE-26-1…4, CA-PRE-26-1…3 | T001–T006 |
| MSF-1134 | F-PRE-27 | US2 | RF-PRE-27-1…6, RF-DQ-1…9, CA-PRE-27-1…5, CA-DQ-1…6 | T007–T016 |
| MSF-1135 | F-PRE-28 | US3 | RF-PRE-28-1…4, CA-PRE-28-1…4 | T017–T020 |
| MSF-1136 | F-PRE-29 | US4 | RF-PRE-29-1…5, RF-DQ-10, CA-PRE-29-1…3 | T021–T026 |
| Cierre | — | — | docs, roadmap, seguridad | T027–T030 |

## Phase 1: F-PRE-26 · Catálogo de conceptos de escala (US1)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-PRE-26][US1] Tests pgTAP primero: `conceptos_escala.test.sql` (alta, edición, nombre repetido normalizado, unidades 1 y % 100 rechazados, eliminar en uso y sin uso, `lectura` sin escritura) — evidencia: rojo antes del código | Pendiente |
| T002 | [F-PRE-26][US1] Migración `…_conceptos_escala.sql`: tabla, `check`, único normalizado, RLS, grants (incl. `service_role`), RPC `guardar_concepto_escala`, `eliminar_concepto_escala`, `listar_conceptos_escala`, evento de Actividad y su seed en `registro_inalterable.test.sql` — evidencia: pgTAP verde, `rls_en_toda_tabla` y `privilegios_anon_endurecidos` | Pendiente |
| T003 | [P] [F-PRE-26][US1] Migración `…_conceptos_escala_exportacion_total.sql` partiendo de la versión vigente en `origin/dokploy` — evidencia: `exportacion_total.test.sql` y `verificar-trampas-conocidas.mjs` (T4/T6) | Pendiente |
| T004 | [F-PRE-26][US1] Diálogo «Conceptos…» (lista, alta, edición, eliminar deshabilitado si está en uso, «Listo») con Vitest primero — evidencia: Vitest | Pendiente |
| T005 | [P] [F-PRE-26][US1] Fila «Empresa activa: no aplica»: test que cambia de empresa con el diálogo abierto y no se cierra ni pierde datos — evidencia: Vitest | Pendiente |
| T006 | [F-PRE-26][US1] Guards de la fase: `verificar-migraciones --estricto`, `pnpm der:check`, `pnpm matriz:check`, `pnpm ui:empresas:check`, `pnpm estilos:check`, `pnpm tareas:check`, `pnpm docs:check`, lint, build y `pnpm test` — evidencia: salida | Pendiente |

**Checkpoint F-PRE-26**: historia entregada y verificada.

## Phase 2: F-PRE-27 · Escalas por cantidad en cada producto (US2)

| Tarea | Descripción | Estado |
|---|---|---|
| T007 | [F-PRE-27][US2] Tests pgTAP primero: `producto_escalas.test.sql` (valores propios y generales, vuelta al general, unicidad de unidades efectivas incluido el choque por cambio de general, concepto repetido, tope de 50 escalas, conflicto por `updated_at`) y `escalas_motor_precio.test.sql` (paridad sin escalas, cantidad, escala de mayores unidades, lista del cliente, promoción, snapshot, nota de crédito) — evidencia: rojo antes del código | Pendiente |
| T008 | [F-PRE-27][US2] pgTAP `escalas_conversion.test.sql`: precio antes = después al centavo con decimales, USD y precios en el límite; no convertibles (precio ≥ lista o sin lista) informados y sin tocar — evidencia: rojo antes de la migración | Pendiente |
| T009 | [F-PRE-27][US2] Migración `…_producto_escalas.sql`: tabla con FK compuestas y `on delete restrict`, disparador de unicidad efectiva, `guardar_escalas_producto`, columnas de snapshot con `check` en `comprobantes_venta_lineas`, exportación total (partiendo de la versión vigente) — evidencia: pgTAP verde | Pendiente |
| T010 | [F-PRE-27][US2] Migración `…_escalas_motor_precio.sql`: `descuento_escala_aplicable`, `escala_para_linea` por cantidad, extensión de `precio_para_calculo` y `precio_linea_venta`, snapshot en `guardar_lineas_comprobante` y notas de crédito, `precio_final_publico_escala` por cantidad; si MSF-1088 ya está en `dokploy`, conectar el tope en `descuento_escala_aplicable` (si no, nota de desvío) — evidencia: pgTAP de motor y de paridad | Pendiente |
| T011 | [F-PRE-27][US2] Verificación previa por entorno (cuántos x5/x10/x50 cargados y cuántos no convertibles) y migración `…_escalas_conversion.sql` con `guardar_precios_escala` convertidor — evidencia: salida de la verificación y pgTAP de conversión; si hay no convertibles, `sdlc pendiente` con el listado para el dueño | Pendiente |
| T012 | [F-PRE-27][US2] Tarjeta de escalas de la ficha (concepto elegido de la lista, propio/general, precio c/u, «Guardar escalas», errores del prototipo) reemplazando `EscalasPrecio`; `ProductoAlta` y `ProductosCarga` sin precios fijos — evidencia: Vitest | Pendiente |
| T013 | [P] [F-PRE-27][US2] Adaptar tienda (`tiendaPedido`, `tiendaPreciosCliente`, `LineaLista`), líneas de venta y nota de crédito (texto «Caja −10 %»), importación de productos y API/webhook solo si cambian de significado — evidencia: Vitest y los tests de workers/edge existentes en verde | Pendiente |
| T014 | [P] [F-PRE-27][US2] pgTAP `escalas_seguridad.test.sql` (dos organizaciones, concepto de otra organización, `anon`, `lectura`, `search_path`, mismo error que «no existe») — evidencia: verde | Pendiente |
| T015 | [F-PRE-27][US2] E2E `descuentos-por-cantidad.e2e.ts` (primera parte: escala en un producto y venta que la alcanza) — evidencia: corrida verde | Pendiente |
| T016 | [F-PRE-27][US2] Guards de la fase (los de F-PRE-26 más la revisión de `docs/precios.md`) — evidencia: salida | Pendiente |

**Checkpoint F-PRE-27**: historia entregada y verificada.

## Phase 3: F-PRE-28 · Aviso al cambiar un valor general (US3)

| Tarea | Descripción | Estado |
|---|---|---|
| T017 | [F-PRE-28][US3] Tests pgTAP primero: `concepto_cambio_general.test.sql` (conteos, dejar, pasar todos, uno por uno con dos ids, cancelar no escribe, tope de 200 ids, id ajeno, choque de unidades) — evidencia: rojo antes del código | Pendiente |
| T018 | [F-PRE-28][US3] Migración `…_concepto_cambio_general.sql`: `contar_impacto_concepto`, `listar_impacto_concepto` (con buscador y cursor), `aplicar_cambio_concepto` transaccional y evento de Actividad con conteos — evidencia: pgTAP verde | Pendiente |
| T019 | [F-PRE-28][US3] Aviso por concepto cambiado (tres opciones, primera marcada, lista «uno por uno» con buscador, «Tildar todos», «Destildar todos», cancelar) con Vitest primero — evidencia: Vitest | Pendiente |
| T020 | [F-PRE-28][US3] Guards de la fase — evidencia: salida | Pendiente |

**Checkpoint F-PRE-28**: historia entregada y verificada.

## Phase 4: F-PRE-29 · Ver y editar las escalas de todos los productos (US4)

| Tarea | Descripción | Estado |
|---|---|---|
| T021 | [F-PRE-29][US4] Tests pgTAP primero: `escalas_listado.test.sql` (una fila por producto, columna por concepto, propio vs general, filtro, búsqueda, cursor, tope de `p_limite`) — evidencia: rojo antes del código | Pendiente |
| T022 | [F-PRE-29][US4] Migración `…_escalas_listado.sql`: `listar_escalas_productos`, `contar_escalas_productos` e índices — evidencia: pgTAP verde y `EXPLAIN` con unos 50.000 productos | Pendiente |
| T023 | [F-PRE-29][US4] Vista «Descuentos por cantidad» (acceso desde el listado de Productos, tabla con `MiniaturaProducto`, buscador, filtro, ventana de edición, carga infinita y estados compartidos) — evidencia: Vitest | Pendiente |
| T024 | [P] [F-PRE-29][US4] Fila «Empresa activa: no aplica»: cambio de empresa con la vista y la ventana abiertas — evidencia: Vitest | Pendiente |
| T025 | [F-PRE-29][US4] E2E completo del recorrido (concepto → escala → cambio general con aviso → vista → venta) — evidencia: corrida verde | Pendiente |
| T026 | [F-PRE-29][US4] Guards de la fase — evidencia: salida | Pendiente |

**Checkpoint F-PRE-29**: historia entregada y verificada.

## Phase 5: Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T027 | [CIERRE] Documentación: `docs/precios.md`, `docs/tecnico/descuentos-por-cantidad.md`, manual de producto con capturas (`pnpm docs:capturas`), `permisos-por-rol.md`, `actividad.md`, `mkdocs.yml` — evidencia: `pnpm docs:check` | Pendiente |
| T028 | [CIERRE] Revisión de seguridad integral (RLS, `anon`, `security definer`, grants, conversión, motor) anotada en `docs/` — evidencia: nota | Pendiente |
| T029 | [CIERRE] `docs/roadmap-template.md`: fila de Descuentos por cantidad — evidencia: diff | Pendiente |
| T030 | [CIERRE] Seguimientos trazados de lo confirmable por el dueño (S1–S7) y de MSF-1088/MSF-1081 si quedaron enganches pendientes — evidencia: tareas `seguimiento` en el tracker | Pendiente |
