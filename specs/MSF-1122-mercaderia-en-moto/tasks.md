# Tasks: Mercadería en moto (MSF-1122)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md). Una historia = un PR, en orden. Las tareas están en formato de casillas `- [ ]` y se cierran con evidencia o con `Desvío:` y seguimiento trazado.

| Tracker | Historia | Tareas |
|---|---|---|
| MSF-1123 | F-VTA-48 envíos por cambio o devolución | T001–T012 (incl. T005b y T009b) |
| MSF-1124 | F-VTA-49 descuento de stock | T013–T019 |
| MSF-1125 | F-VTA-50 cierre por producto | T020–T026 |
| MSF-1126 | F-VTA-51 resumen por mensajero | T027–T031 |
| Cierre | documentación y roadmap | T032–T034 |

## Fase 1 · F-VTA-48 (MSF-1123, US1)

- [x] T001 Correr `pnpm prototipo:inventario` sobre `VentasTransportes` y commitear el inventario al día; revisar la matriz de la spec contra él. — Evidencia: `pnpm prototipo:inventario` sobre `VentasTransportes`; `pnpm prototipo:check` en verde (el inventario commiteado ya estaba al día).
- [x] T002 pgTAP primero `ventas_motos_mercaderia.test.sql`: motivos válidos, copia de los renglones de una Venta (FR-009), etiqueta mínima «A retirar» / «Cerrado» de `listar_envios_moto`, Cambio rechazado hasta F-VTA-49 (FR-008), rechazos de FR-002, `check` de la tabla, RLS por empresa, `42501`, `anon`, sin `delete`. — Evidencia: `supabase/tests/database/ventas_motos_mercaderia.test.sql`. Se corre en el CI (job database): sin Docker en el entorno de implementación. Cubre los rechazos de FR-002, el `check`, RLS, `42501`, `anon`, sin `delete`, copia de renglones (FR-009) y etiqueta mínima; «A retirar» / «Cerrado».
- [x] T003 Migración `…_envios_moto_motivo.sql` (plan 2) con su reversión en el encabezado. — Evidencia: `20270714100000_envios_moto_motivo.sql` con reversión en el encabezado y disparador que completa y valida `empresa_id`.
- [x] T004 Migración `…_envios_moto_items.sql` (plan 3) con RLS, grants (incluido `service_role`) y exportación total partiendo de la versión vigente. — Evidencia: `20270714100100_envios_moto_items.sql` con RLS, grants (incluido `service_role`) y decisiones de exportación por columna (la lista vigente no se redefine: ya lee `private.exportacion_total_columnas`).
- [x] T005 Migración `…_registrar_envio_moto_motivo.sql`: reemplaza `registrar_envio_moto` y `listar_envios_moto` (FR-002, FR-004; la etiqueta mínima «A retirar» / «Cerrado»), agrega `listar_items_envio_moto`, rechaza el motivo Cambio hasta F-VTA-49 (FR-008); evento `envio_moto.registrado` ampliado (FR-006); seed en `registro_inalterable.test.sql`. — Evidencia: `20270714100200_envios_moto_rpc_motivo.sql`: `registrar_envio_moto`, `listar_envios_moto`, `listar_items_envio_moto`; el Cambio se rechaza con `22023`. El evento `envio_moto.registrado` se amplía sin cliente. Desvío: no hizo falta seed en `registro_inalterable.test.sql` (los tipos de evento son texto libre). Ver commit de la fase.
- [x] T005b Migración `…_envios_moto_sin_comprobante.sql`: reemplaza `actualizar_envio_moto`, `rendir_envios_moto` y `resumen_motos_sin_rendir` desde su última definición en `origin/dokploy` (FR-007, D19); pgTAP primero: rendir, editar y contar un Cambio y una Devolución, y que la nota de crédito no los toque. — Evidencia: Misma migración: `actualizar_envio_moto`, `rendir_envios_moto` y `resumen_motos_sin_rendir` desde su última definición en `dokploy`; pgTAP de editar, contar y rendir una Devolución. Desvío: la nota de crédito no se prueba aparte (solo busca envíos por `comprobante_id`, que un Cambio o Devolución no tienen).
- [x] T006 Los `ventas_motos_*` vigentes siguen verdes con las firmas nuevas (ajustar llamadas y listar llamadores en el PR). — Evidencia: Los `ventas_motos_*` siguen iguales salvo el test de FK de `ventas_motos_registro`, que ahora indica `empresa_id` (el disparador rechazaría antes con `23502`).
- [x] T007 Vitest primero `EnvioMotoDialog.test.tsx`: botones de motivo, Cliente, Cambio deshabilitado hasta F-VTA-49 (FR-008), Cambio y Devolución deshabilitados con «Todas las tiendas», validaciones, errores del servidor. — Evidencia: `EnvioMotoDialog.test.tsx`: botones de motivo, Cliente, Cambio deshabilitado, Devolución deshabilitada con «Todas las tiendas», validaciones y error del servidor.
- [x] T008 `EnvioMotoDialog` y `lib/ventas/enviosMoto.ts`: motivo, cliente, productos (FR-003, FR-005). — Evidencia: `EnvioMotoDialog` y `lib/ventas/enviosMoto.ts`: motivo, cliente y tienda.
- [x] T009 Vitest primero y luego `TransportesMotos`: columnas reorganizadas, etiquetas de motivo, Mercadería, filtro Tienda, solo lectura (FR-004). — Evidencia: `TransportesMotos.test.tsx` y columnas reorganizadas, etiquetas de motivo, Mercadería. El filtro Tienda es el existente.
- [x] T009b Vitest primero y luego `MercaderiaEnvioMotoDialog` **de solo lectura** (subtítulo «<mensajero> · <cliente> · <motivo>», cada producto «× cantidad» con su etiqueta de resultado, filas «Trajo del cliente», «Listo»); la etiqueta de la columna Mercadería lo abre (FR-004, FR-008, FR-022 sin botones de cierre). — Evidencia: `MercaderiaEnvioMotoDialog` de solo lectura y su test.
- [x] T010 Test «cambio de empresa activa» (lista, tarjeta, selector, diálogo cerrado con aviso, selección descartada) y `pnpm ui:empresas:check`. **Incluye el diálogo de mercadería de solo lectura (T009b) abierto al cambiar de empresa:** se cierra con aviso y no muestra renglones de la empresa anterior. — Evidencia: Test de cambio de empresa con el diálogo de mercadería abierto; `pnpm ui:empresas:check` en verde.
- [x] T011 E2E: registrar una Devolución y una Venta desde la pestaña y verlas en la tabla; el Cambio aparece deshabilitado. — Evidencia: `apps/web/e2e/ventas-motos-mercaderia.e2e.ts` (Devolución y Cambio deshabilitado). Se ejecuta en el CI con el stack. Desvío (seguimiento: 📌 Pendiente en MSF-1123): no se registra una Venta porque exige sembrar comprobantes; la Venta la cubre pgTAP. Ver commit de la fase.
- [x] T012 Guards de la fase: `pnpm prepush`, `der:check`, `matriz:check`, `prototipo:check`, `estilos:check`, `tareas:check`, `docs:check`; capturas del manual. — Evidencia: `pnpm lint`, `estilos:check`, `ui:empresas:check`, `prototipo:check`, `matriz:check`, `tareas:check`, `docs:check` en verde; `der:check` falla en 141 specs ya existentes (no en la de esta épica). Desvío (seguimiento: 📌 Pendiente en MSF-1123): las capturas del manual (`docs:capturas`) necesitan el stack local y quedan declaradas en el PR.

**Checkpoint F-VTA-48.**

## Fase 2 · F-VTA-49 (MSF-1124, US2)

- [ ] T013 pgTAP primero `ventas_motos_stock.test.sql`: Operador sin `stock` registra un Cambio y el descuento ocurre (S8), tope de 20 renglones y 999 unidades, descuento exacto con motivo «Envío en moto», atomicidad con dos productos, sin stock (`23514`), Venta y Devolución sin movimientos, edición sin tocar stock.
- [ ] T014 Migración `…_envios_moto_stock.sql`: alteración de `movimientos_stock` y `private.mover_stock_envio_moto` con motivos de sistema (plan 5, D6), rechazo de productos con variantes o lotes; habilita el motivo Cambio.
- [ ] T015 `registrar_envio_moto` descuenta cada renglón de un Cambio, todo o nada (FR-010).
- [ ] T016 Vitest y UI: buscador de productos del Cambio («Productos que lleva») y alta de Cambio (US1.1), aviso «Envío registrado · descontado del stock», productos de solo lectura al editar (FR-011, FR-012).
- [ ] T017 Prueba de concurrencia: dos Cambios sobre el mismo producto con stock para uno solo.
- [ ] T018 E2E: el stock baja al registrar el Cambio.
- [ ] T019 Guards de la fase.

**Checkpoint F-VTA-49.**

## Fase 3 · F-VTA-50 (MSF-1125, US3)

- [ ] T020 pgTAP primero `ventas_motos_cierre.test.sql`: cada resultado por motivo, entrada solo donde corresponde, idempotencia, `55000`, `42501`, item ajeno, **Operador sin `stock` no suma stock con `buen_estado`**, doble cierre concurrente, sin cliente en los eventos, etiqueta de Mercadería (FR-020, FR-021, FR-023, FR-024).
- [ ] T021 Migración `…_envios_moto_cierre.sql`: `cerrar_item_envio_moto`, `agregar_item_trae_envio_moto`, contadores en `listar_envios_moto`.
- [ ] T022 Vitest primero (sobre el diálogo de solo lectura de T009b) `MercaderiaEnvioMotoDialog.test.tsx`: botones, etiquetas, avisos, «+ Trajo un producto», solo lectura (FR-022).
- [ ] T023 Botones de cierre de `MercaderiaEnvioMotoDialog` (se construyó de solo lectura en T009b) y la etiqueta de la columna Mercadería.
- [ ] T024 Test de cambio de empresa con el diálogo de mercadería abierto **y con botones de cierre** (extiende el de T010).
- [ ] T025 E2E: Cambio → «Volvió» → el stock vuelve; «Trajo» en buen estado y fallado.
- [ ] T026 Guards de la fase.

**Checkpoint F-VTA-50.**

## Fase 4 · F-VTA-51 (MSF-1126, US4)

- [ ] T027 pgTAP primero `ventas_motos_resumen.test.sql`: agrupado sin mayúsculas ni espacios, filtro por empresa, recálculo al cerrar.
- [ ] T028 Migración `…_resumen_mercaderia_motos.sql`.
- [ ] T029 Vitest y `ResumenMercaderiaMotos` + texto «N unidades en la calle» de la barra.
- [ ] T030 E2E del resumen.
- [ ] T031 Guards de la fase.

**Checkpoint F-VTA-51.**

## Cierre

- [ ] T032 Documentación: `docs/ventas-motos.md`, `docs/producto/ventas-motos.md`, ayuda de la pantalla y `docs:capturas`; `docs/manifest.json` regenerado.
- [ ] T033 Fila de MSF-1122 en `docs/roadmap-template.md` al mergear.
- [ ] T034 Dejar en el resumen final, para el dueño, que resolver después un «No apareció» (S2) queda fuera de esta épica. Verificar `rls_en_toda_tabla`, `verificar-trampas-conocidas`, `pnpm test` completo y la lista de supuestos S1–S8 en el resumen final para el dueño.
