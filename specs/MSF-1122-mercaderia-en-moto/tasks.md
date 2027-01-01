# Tasks: Mercadería en moto (MSF-1122)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md). Una historia = un PR, en orden. Formato de tabla `| Tarea | Descripción | Estado |`: al iniciar la implementación (`desarrollar-epica`) las filas pasan al formato de casillas `- [ ]` y se cierran con evidencia o con `Desvío:` y seguimiento trazado.

| Tracker | Historia | Tareas |
|---|---|---|
| MSF-1123 | F-VTA-48 envíos por cambio o devolución | T001–T012 (incl. T005b y T009b) |
| MSF-1124 | F-VTA-49 descuento de stock | T013–T019 |
| MSF-1125 | F-VTA-50 cierre por producto | T020–T026 |
| MSF-1126 | F-VTA-51 resumen por mensajero | T027–T031 |
| Cierre | documentación y roadmap | T032–T034 |

## Fase 1 · F-VTA-48 (MSF-1123, US1)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | Correr `pnpm prototipo:inventario` sobre `VentasTransportes` y commitear el inventario al día; revisar la matriz de la spec contra él. | Pendiente |
| T002 | pgTAP primero `ventas_motos_mercaderia.test.sql`: motivos válidos, copia de los renglones de una Venta (FR-009), etiqueta mínima «A retirar» / «Cerrado» de `listar_envios_moto`, Cambio rechazado hasta F-VTA-49 (FR-008), rechazos de FR-002, `check` de la tabla, RLS por empresa, `42501`, `anon`, sin `delete`. | Pendiente |
| T003 | Migración `…_envios_moto_motivo.sql` (plan 2) con su reversión en el encabezado. | Pendiente |
| T004 | Migración `…_envios_moto_items.sql` (plan 3) con RLS, grants (incluido `service_role`) y exportación total partiendo de la versión vigente. | Pendiente |
| T005 | Migración `…_registrar_envio_moto_motivo.sql`: reemplaza `registrar_envio_moto` y `listar_envios_moto` (FR-002, FR-004; la etiqueta mínima «A retirar» / «Cerrado»), agrega `listar_items_envio_moto`, rechaza el motivo Cambio hasta F-VTA-49 (FR-008); evento `envio_moto.registrado` ampliado (FR-006); seed en `registro_inalterable.test.sql`. | Pendiente |
| T005b | Migración `…_envios_moto_sin_comprobante.sql`: reemplaza `actualizar_envio_moto`, `rendir_envios_moto` y `resumen_motos_sin_rendir` desde su última definición en `origin/dokploy` (FR-007, D19); pgTAP primero: rendir, editar y contar un Cambio y una Devolución, y que la nota de crédito no los toque. | Pendiente |
| T006 | Los `ventas_motos_*` vigentes siguen verdes con las firmas nuevas (ajustar llamadas y listar llamadores en el PR). | Pendiente |
| T007 | Vitest primero `EnvioMotoDialog.test.tsx`: botones de motivo, Cliente, Cambio deshabilitado hasta F-VTA-49 (FR-008), Cambio y Devolución deshabilitados con «Todas las tiendas», validaciones, errores del servidor. | Pendiente |
| T008 | `EnvioMotoDialog` y `lib/ventas/enviosMoto.ts`: motivo, cliente, productos (FR-003, FR-005). | Pendiente |
| T009 | Vitest primero y luego `TransportesMotos`: columnas reorganizadas, etiquetas de motivo, Mercadería, filtro Tienda, solo lectura (FR-004). | Pendiente |
| T009b | Vitest primero y luego `MercaderiaEnvioMotoDialog` **de solo lectura** (subtítulo «<mensajero> · <cliente> · <motivo>», cada producto «× cantidad» con su etiqueta de resultado, filas «Trajo del cliente», «Listo»); la etiqueta de la columna Mercadería lo abre (FR-004, FR-008, FR-022 sin botones de cierre). | Pendiente |
| T010 | Test «cambio de empresa activa» (lista, tarjeta, selector, diálogo cerrado con aviso, selección descartada) y `pnpm ui:empresas:check`. **Incluye el diálogo de mercadería de solo lectura (T009b) abierto al cambiar de empresa:** se cierra con aviso y no muestra renglones de la empresa anterior. | Pendiente |
| T011 | E2E: registrar una Devolución y una Venta desde la pestaña y verlas en la tabla; el Cambio aparece deshabilitado. | Pendiente |
| T012 | Guards de la fase: `pnpm prepush`, `der:check`, `matriz:check`, `prototipo:check`, `estilos:check`, `tareas:check`, `docs:check`; capturas del manual. | Pendiente |

**Checkpoint F-VTA-48.**

## Fase 2 · F-VTA-49 (MSF-1124, US2)

| Tarea | Descripción | Estado |
|---|---|---|
| T013 | pgTAP primero `ventas_motos_stock.test.sql`: Operador sin `stock` registra un Cambio y el descuento ocurre (S8), tope de 20 renglones y 999 unidades, descuento exacto con motivo «Envío en moto», atomicidad con dos productos, sin stock (`23514`), Venta y Devolución sin movimientos, edición sin tocar stock. | Pendiente |
| T014 | Migración `…_envios_moto_stock.sql`: alteración de `movimientos_stock` y `private.mover_stock_envio_moto` con motivos de sistema (plan 5, D6), rechazo de productos con variantes o lotes; habilita el motivo Cambio. | Pendiente |
| T015 | `registrar_envio_moto` descuenta cada renglón de un Cambio, todo o nada (FR-010). | Pendiente |
| T016 | Vitest y UI: buscador de productos del Cambio («Productos que lleva») y alta de Cambio (US1.1), aviso «Envío registrado · descontado del stock», productos de solo lectura al editar (FR-011, FR-012). | Pendiente |
| T017 | Prueba de concurrencia: dos Cambios sobre el mismo producto con stock para uno solo. | Pendiente |
| T018 | E2E: el stock baja al registrar el Cambio. | Pendiente |
| T019 | Guards de la fase. | Pendiente |

**Checkpoint F-VTA-49.**

## Fase 3 · F-VTA-50 (MSF-1125, US3)

| Tarea | Descripción | Estado |
|---|---|---|
| T020 | pgTAP primero `ventas_motos_cierre.test.sql`: cada resultado por motivo, entrada solo donde corresponde, idempotencia, `55000`, `42501`, item ajeno, **Operador sin `stock` no suma stock con `buen_estado`**, doble cierre concurrente, sin cliente en los eventos, etiqueta de Mercadería (FR-020, FR-021, FR-023, FR-024). | Pendiente |
| T021 | Migración `…_envios_moto_cierre.sql`: `cerrar_item_envio_moto`, `agregar_item_trae_envio_moto`, contadores en `listar_envios_moto`. | Pendiente |
| T022 | Vitest primero (sobre el diálogo de solo lectura de T009b) `MercaderiaEnvioMotoDialog.test.tsx`: botones, etiquetas, avisos, «+ Trajo un producto», solo lectura (FR-022). | Pendiente |
| T023 | Botones de cierre de `MercaderiaEnvioMotoDialog` (se construyó de solo lectura en T009b) y la etiqueta de la columna Mercadería. | Pendiente |
| T024 | Test de cambio de empresa con el diálogo de mercadería abierto **y con botones de cierre** (extiende el de T010). | Pendiente |
| T025 | E2E: Cambio → «Volvió» → el stock vuelve; «Trajo» en buen estado y fallado. | Pendiente |
| T026 | Guards de la fase. | Pendiente |

**Checkpoint F-VTA-50.**

## Fase 4 · F-VTA-51 (MSF-1126, US4)

| Tarea | Descripción | Estado |
|---|---|---|
| T027 | pgTAP primero `ventas_motos_resumen.test.sql`: agrupado sin mayúsculas ni espacios, filtro por empresa, recálculo al cerrar. | Pendiente |
| T028 | Migración `…_resumen_mercaderia_motos.sql`. | Pendiente |
| T029 | Vitest y `ResumenMercaderiaMotos` + texto «N unidades en la calle» de la barra. | Pendiente |
| T030 | E2E del resumen. | Pendiente |
| T031 | Guards de la fase. | Pendiente |

**Checkpoint F-VTA-51.**

## Cierre

| Tarea | Descripción | Estado |
|---|---|---|
| T032 | Documentación: `docs/ventas-motos.md`, `docs/producto/ventas-motos.md`, ayuda de la pantalla y `docs:capturas`; `docs/manifest.json` regenerado. | Pendiente |
| T033 | Fila de MSF-1122 en `docs/roadmap-template.md` al mergear. | Pendiente |
| T034 | Dejar en el resumen final, para el dueño, que resolver después un «No apareció» (S2) queda fuera de esta épica. Verificar `rls_en_toda_tabla`, `verificar-trampas-conocidas`, `pnpm test` completo y la lista de supuestos S1–S8 en el resumen final para el dueño. | Pendiente |
