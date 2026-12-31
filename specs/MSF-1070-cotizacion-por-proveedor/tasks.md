# Tasks: Cotización por proveedor (MSF-1070)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: casillas `- [ ] T### [P] [Historia][USx] descripción (FR/SC)`; las marcas `[x]` con su evidencia viven en `tasks/<HISTORIA>.md` y se vuelcan acá con `pnpm tareas:consolidar` (MSF-914).
**Validación por fase**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`. Cada tabla nueva: esquema `dominio` re-verificado (Principio VII). Antes de cada fase: re-verificar la numeración de migraciones contra `origin/dokploy`. Tras tocar código: `graphify update .`.

## Fase 1: F-PRE-16 · Tipos de dólar, moneda y dólar de cada proveedor

- [x] T001 [F-PRE-16][US1] pgTAP primero `supabase/tests/database/tipos_dolar.test.sql`: alta/edición/desactivar/eliminar, nombre repetido/vacío/«General»/«Propio», valor no positivo o fuera de 1–1.000.000, bloqueo por proveedores que lo usan, **carrera desactivar↔asignar**, permisos por rol (incl. rol acotado por empresa), dos organizaciones, `anon`, **borrado de organización** (FR-001, SC-001) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T002 [F-PRE-16][US1] Migración `20270614000100_tipos_dolar.sql`: tabla, RLS, grants (incl. `service_role`), filas en `private.exportacion_total_columnas`, eventos `tipo_dolar.*` + seed de `registro_inalterable.test.sql`, RPC `guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar` con `for update`; `revoke … from public, anon`, `grant execute … to authenticated` (FR-001, FR-010, FR-012) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T003 [F-PRE-16][US1] pgTAP `cotizaciones_tipo_dolar_columnas.test.sql`: `check` de exclusión, trigger append-only cubre las columnas nuevas, cada lector existente (historial, aviso de Inicio, variación, `cotizacion_vigente`, umbral) ignora filas de tipo o proveedor, **cargar un tipo o un valor propio no cambia `cotizacion_para`**, variación por serie, filas existentes salen como «General» (FR-005, FR-013) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T004 [F-PRE-16][US1] Migración `20270614000200_cotizaciones_tipo_dolar.sql`: columnas, `check`, índice, FK `no action`, filtro del General en cada lector (auditado con `grep` y listado en el encabezado) y variación por serie (FR-005, FR-013) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T005 [F-PRE-16][US1] pgTAP `proveedor_moneda_dolar.test.sql`: asignación en los tres modos con historial del valor propio, coherencia moneda/modo, **confirmación por `confirmacion_pct` exigida y rechazo sin `p_confirmar`**, FK entre organizaciones, `cascade` al eliminar proveedor, proveedor con valor propio en historial no se elimina, listado sin CUIT ni contacto que **exige `proveedores` y `cotizacion_dolar`** (dos perfiles) y cuenta bajo RLS (FR-002, FR-003, FR-013) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T006 [F-PRE-16][US1] Migración `20270614000300_proveedor_moneda_dolar.sql`: tabla, RLS, grants, exportación, evento `proveedor.dolar_asignado` + seed, RPC `asignar_dolar_proveedor` y `listar_proveedores_dolar` (invoker) (FR-002, FR-003, FR-010, FR-012) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T007 [P] [F-PRE-16][US1] `apps/web/src/lib/cotizacionProveedor.ts` y hooks (`useTiposDolar`, `useProveedoresDolar`): formato, validación, mapeo de errores a los mensajes de la maqueta (FR-001–003) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T008 [F-PRE-16][US1] Selector «General | Por proveedor» en `/cotizacion` (pantalla actual sin cambios) y vista `PorProveedor`: tarjeta de tipos, «+ Nuevo tipo de dólar», `Crear`/`Cancelar`, `Desactivar`/`Reactivar`/`Eliminar` con sus avisos (FR-011) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T009 [F-PRE-16][US1] Tabla de proveedores y diálogo «Moneda y dólar de …» (moneda, dólares activos, «Propio», avisos, confirmación de variación, `Cancelar`/`Aplicar`); solo lectura sin edición (FR-011) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T010 [F-PRE-16][US1] Vitest de la vista y diálogos y de la **empresa activa** (recarga, diálogo abierto se cierra con aviso, General de la empresa activa) (SC-004) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.
- [x] T011 [F-PRE-16][US1] Ayuda (`ayuda/contenidos`, `manualPorDestino.ts`), `docs/cotizacion-por-proveedor.md`, capturas (`pnpm docs:capturas`); `pnpm prototipo:inventario` y validaciones de la fase (FR-011) Evidencia: marca de cierre en `tasks/F-PRE-16.md`.

**Checkpoint F-PRE-16**: validaciones de la fase verdes.

## Fase 2: F-PRE-17 · Carga de cotizaciones con vista previa e historial

- [x] T012 [F-PRE-17][US2] pgTAP `guardar_cotizaciones_tipos.test.sql`: guardado atómico de varios tipos, `p_confirmar` sobre `confirmacion_pct` exigido en el servidor, conflicto concurrente, `cargada_por` fijado por la base, `productos_alcanzados` calculado en el servidor, filtro del historial por tipo y búsqueda por nombre, `previsualizar_dolar_proveedor` **con costos en `null` para quien tiene `cotizacion_dolar` sin `rentabilidad`**, permisos y `anon` (FR-004, FR-005, FR-006) Evidencia: marca de cierre en `tasks/F-PRE-17.md`.
- [x] T013 [F-PRE-17][US2] Migración `20270614000400_guardar_cotizaciones_tipos.sql`: `private.a_pesos_con_tasa`, `previsualizar_cotizaciones_tipos`, `guardar_cotizaciones_tipos` (transacción, `p_confirmar`, actividad), `previsualizar_dolar_proveedor`, evento `tipo_dolar.valor_actualizado` con su seed en `registro_inalterable.test.sql` y filtro por tipo en `listar_cotizaciones` (FR-004, FR-005, FR-006, FR-010) Evidencia: marca de cierre en `tasks/F-PRE-17.md`.
- [x] T014 [P] [F-PRE-17][US2] Edición de valores en la tarjeta de tipos: «N cambio(s) sin guardar», `Descartar`, `Guardar cotizaciones`, vista previa de impacto y alerta de variación inusual, rótulo «Todavía no se aplica a los precios» mientras el motor no lo usaba (retirado en T030) (FR-004) Evidencia: marca de cierre en `tasks/F-PRE-17.md`.
- [x] T015 [F-PRE-17][US2] Vista previa del diálogo «Moneda y dólar de …» (`Costo USD`, `Costo hoy`, `Costo nuevo`, `Venta hoy`, `Venta nueva`) y mostrar y filtrar el valor propio registrado en fase 1 como «Propio» (FR-006) Evidencia: marca de cierre en `tasks/F-PRE-17.md`.
- [x] T016 [F-PRE-17][US2] Historial: columna y filtro de tipo (`Todos`, tipos, `Propio`), campo «buscar» por nombre de tipo, `Mercado Libre` «—», todas las columnas actuales, «Cargar más» (FR-005) Evidencia: marca de cierre en `tasks/F-PRE-17.md`.
- [x] T017 [F-PRE-17][US2] Vitest de edición, guardado, historial, filtro y búsqueda, cambio de empresa activa y permisos; documentación y capturas; validaciones de la fase (SC-004) Evidencia: marca de cierre en `tasks/F-PRE-17.md`.

**Checkpoint F-PRE-17**: validaciones de la fase verdes.

## Fase 3: F-PRE-18a · Motor: el dólar efectivo en el cálculo

- [x] T018 [F-PRE-18][US3] **Primero**: test de catálogo `cotizacion_producto_catalogo.test.sql` (recorre funciones y vistas con `a_pesos(` y compara con la lista explícita y justificada de excepciones, con las funciones nuevas de `private` como únicas llamadas con justificación propia; escrito antes de las migraciones del motor) (FR-009, SC-002) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T019 [F-PRE-18][US3] pgTAP del dólar efectivo `cotizacion_producto.test.sql`: casos R1 (tipo, propio, General, proveedor en pesos, sin proveedor, producto en pesos), General por empresa, **cuatro perfiles** (usuario de otra organización, cliente de tienda, `anon`, vía definer), y otra organización sin ver ni mezclar asignaciones; sin error por organización: la tienda pública calcula con cualquier sesión (FR-007, SC-001) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T020 [F-PRE-18][US3] Migración `20270616000000_cotizacion_producto.sql`: `private.cotizacion_producto(p_producto, p_empresa)` (definer, `search_path = ''`, organización tomada de la fila del producto) y `private.a_pesos_producto` (invoker), con los grants del plan (FR-007) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T021 [F-PRE-18][US3] Migraciones por familia: costo y margen (`productos_precio_costo` une `private.dolares_proveedores()`, que filtra por la organización de la sesión, en vez de un `left join` a las tablas con RLS; sin una llamada por fila, lo comprueba el catálogo), precio central/final/sin sesión (FR-007) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T022 [F-PRE-18][US3] Migraciones por familia (`…000400` y `…000700`): precio propio, promociones, listas de cliente, simulador e impacto del dólar; los conteos de las vistas previas del General cuentan exacto (`…000900`) (FR-007) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T023 [F-PRE-18][US3] Migraciones por familia (`…000300`, `…000600` y `…000800`): tienda con y sin sesión y analítica de margen y rentabilidad (actual e histórica); el motor de presupuesto pasa por `precio_final_publico*` y `precio_para_calculo` sin migración propia (FR-007) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T024 [F-PRE-18][US3] `confirmar_comprobante*` (migración `…000500`; `guardar_lineas_comprobante` no cambia, nunca recibió `cotizacion`): la línea guarda la `cotizacion` efectiva calculada en el servidor; verificar que ningún insert/RPC acepte `cotizacion` del cliente; pgTAP de comprobante confirmado inmutable (FR-008, FR-013, SC-003) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T025 [F-PRE-18][US3] Hacer verde el test de catálogo (T018), `pnpm test:db` completo y validaciones de la fase Evidencia: marca de cierre en `tasks/F-PRE-18.md`.

**Checkpoint F-PRE-18a**: catálogo verde y `pnpm test:db` completo.

## Fase 4: F-PRE-18b · Superficies web y verificación extremo a extremo

- [x] T026 [F-PRE-18][US3] Guardián Vitest: ningún archivo de `apps/web/src` convierte USD→pesos por su cuenta fuera de `lib/precios.ts` (única conversión permitida: formato de lo que devuelve el servidor); corregir los que lo hagan (FR-007) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T027 [F-PRE-18][US3] Panel: listado y ficha de producto, bloque Precio y costo, simulador e impacto muestran el cálculo del servidor con el dólar efectivo; la vista previa de «Guardar cotizaciones» coincide (US3·4) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T028 [F-PRE-18][US3] Reportes de margen/rentabilidad y publicaciones (precio a publicar = precio de venta calculado; sin envío a Mercado Libre) (US3·7–8) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T029 [F-PRE-18][US3] E2E Playwright: crear tipo → asignar a proveedor → precio y costo cambian → vender y comprobar la cotización guardada; cambio de empresa activa (SC-004) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T030 [F-PRE-18][US3] Retirar el rótulo «Todavía no se aplica a los precios»; documentación y capturas del manual; validaciones de la fase Evidencia: marca de cierre en `tasks/F-PRE-18.md`.

**Checkpoint F-PRE-18b**: E2E y validaciones verdes.

## Fase 5: Cierre

- [x] T031 Actualizar `docs/roadmap-template.md` (estado y link a la spec), `docs/precios.md` y las specs de dólar previas con un puntero a esta; `pnpm tareas:consolidar` y `pnpm tareas:check` Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
- [x] T032 `pnpm prepush` y PR de implementación contra `dokploy`; anotar en la descripción las diferencias con el prototipo (regla de fuentes) Evidencia: marca de cierre en `tasks/F-PRE-18.md`.
