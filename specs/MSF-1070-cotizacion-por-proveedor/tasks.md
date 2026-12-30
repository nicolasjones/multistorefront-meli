# Tasks: Cotización por proveedor (MSF-1070)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: `- [ ] T### [P] [Historia][USx] descripción (FR/SC)`. `[P]` = paralelizable. Cada FR/SC tiene una tarea dueña. Orden dentro de cada fase; entre fases rige el orden numérico.
**Validación por fase**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`. Cada tabla nueva: esquema `dominio` re-verificado (Principio VII). Tras tocar código: `graphify update .`.

## Fase 1: F-PRE-16 · Tipos de dólar, moneda y dólar de cada proveedor

- [ ] T001 [F-PRE-16][US1] pgTAP primero `supabase/tests/database/tipos_dolar.test.sql`: alta/edición/desactivar/eliminar, nombre repetido/vacío/«General»/«Propio», valor no positivo, bloqueo por proveedores que lo usan, permisos por rol, dos organizaciones, `anon` (FR-001, SC-001)
- [ ] T002 [F-PRE-16][US1] Migración `20270609000000_tipos_dolar.sql`: tabla, RLS, grants (incl. `service_role`), RPC `guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar` con actividad; `revoke … from public, anon` y `grant execute … to authenticated` (FR-001, FR-010)
- [ ] T003 [F-PRE-16][US1] pgTAP `proveedor_moneda_dolar.test.sql`: asignación en los tres modos, coherencia moneda/modo, FK compuestas entre organizaciones, `restrict`, listado sin CUIT ni contacto y conteo bajo RLS (FR-002, FR-003)
- [ ] T004 [F-PRE-16][US1] Migración `20270609000100_proveedor_moneda_dolar.sql`: tabla, RLS, RPC `asignar_dolar_proveedor` y `listar_proveedores_dolar` (invoker) (FR-002, FR-003)
- [ ] T005 [F-PRE-16][US1] Migración `20270609000200_…exportacion_y_eventos.sql`: `conjuntos_exportacion_total()` desde la última versión vigente de `origin/dokploy` + 2 filas, eventos en `tipos_evento_actividad` y el seed de `registro_inalterable.test.sql` (FR-010, FR-012)
- [ ] T006 [P] [F-PRE-16][US1] `apps/web/src/lib/cotizacionProveedor.ts` y hooks (`useTiposDolar`, `useProveedoresDolar`): formato, validación de nombre y valor, mapeo de errores a mensajes de la maqueta (FR-001–003)
- [ ] T007 [F-PRE-16][US1] Selector «General | Por proveedor» en `/cotizacion` (la pantalla actual sin cambios) y vista `pages/cotizacion/PorProveedor.tsx` con carga diferida: tarjeta de tipos, «+ Nuevo tipo de dólar», `Crear`/`Cancelar`, `Desactivar`/`Reactivar`/`Eliminar` con sus avisos (FR-011)
- [ ] T008 [F-PRE-16][US1] Tabla de proveedores y diálogo «Moneda y dólar de …» (moneda, dólares activos, «Propio», avisos, `Cancelar`/`Aplicar`) con componentes del sistema de diseño; solo lectura sin edición (FR-011)
- [ ] T009 [F-PRE-16][US1] Vitest de la vista, de los diálogos y de la **empresa activa** (recarga de tipos y proveedores, diálogo abierto se cierra con aviso, General de la empresa activa) (SC-004)
- [ ] T010 [F-PRE-16][US1] Ayuda (`ayuda/contenidos`, `manualPorDestino.ts`), `docs/cotizacion-por-proveedor.md` y capturas del manual (`pnpm docs:capturas`) (FR-011)
- [ ] T011 [F-PRE-16][US1] `pnpm prototipo:inventario`, confirmar la matriz de la spec y ejecutar las validaciones de la fase

**Checkpoint F-PRE-16**: validaciones de la fase verdes.

## Fase 2: F-PRE-17 · Carga de cotizaciones con vista previa e historial

- [ ] T012 [F-PRE-17][US2] pgTAP `cotizaciones_tipo_dolar.test.sql`: guardado atómico de varios tipos, alerta >15 % exigida en el servidor, conflicto concurrente, `cargada_por` fijado por la base, inmutabilidad de las columnas nuevas, `check` de exclusión, **cargar un tipo o un valor propio no cambia `cotizacion_para` ni el aviso de Inicio ni el umbral del General**, filtro del historial, permisos y `anon` (FR-004, FR-005, FR-013)
- [ ] T013 [F-PRE-17][US2] Migración `20270609000300_cotizaciones_tipo_dolar.sql`: columnas, `check`, índices, triggers, filtro del General en cada lector existente (auditar con `grep` y listarlos en el encabezado), `listar_cotizaciones` con filtro por tipo (FR-005, FR-013)
- [ ] T014 [F-PRE-17][US2] Misma migración: `previsualizar_cotizaciones_tipos`, `guardar_cotizaciones_tipos` (transacción, `p_confirmar`, actividad) y `previsualizar_dolar_proveedor` (muestra de productos; costo solo con `rentabilidad`) (FR-004, FR-006)
- [ ] T015 [P] [F-PRE-17][US2] Edición de valores en la tarjeta de tipos: «N cambio(s) sin guardar», `Descartar`, `Guardar cotizaciones`, vista previa de impacto y alerta de variación inusual (FR-004)
- [ ] T016 [F-PRE-17][US2] Vista previa del diálogo «Moneda y dólar de …» (`Costo USD`, `Costo hoy`, `Costo nuevo`, `Venta hoy`, `Venta nueva`) y registro del valor propio como «Propio» (FR-006)
- [ ] T017 [F-PRE-17][US2] Historial: columna y filtro de tipo (`Todos`, tipos, `Propio`), `Mercado Libre` «—», todas las columnas actuales y exportación, carga por tandas con «Cargar más» (FR-005)
- [ ] T018 [F-PRE-17][US2] Vitest de edición, guardado, historial y filtro, cambio de empresa activa y permisos; documentación y capturas; validaciones de la fase (SC-004)

**Checkpoint F-PRE-17**: validaciones de la fase verdes.

## Fase 3: F-PRE-18a · Motor: el dólar efectivo en el cálculo

- [ ] T019 [F-PRE-18][US3] **Primero**: test de catálogo `cotizacion_producto_catalogo.test.sql` (recorre funciones y vistas con `a_pesos(` y compara con la lista explícita y justificada de excepciones; hoy falla con todas las llamadas) (FR-009, SC-002)
- [ ] T020 [F-PRE-18][US3] pgTAP del dólar efectivo `cotizacion_producto.test.sql`: casos R1 (tipo, propio, General, proveedor en pesos, sin proveedor, producto en pesos), General por empresa, aislamiento entre organizaciones, `anon` sin ejecución, deduce la organización del producto (FR-007, SC-001)
- [ ] T021 [F-PRE-18][US3] Migración `20270609000400_cotizacion_producto.sql`: `private.cotizacion_producto` y `a_pesos_producto` (definer, `search_path = ''`) (FR-007)
- [ ] T022 [F-PRE-18][US3] Migraciones por familia: costo y margen (`productos_precio_costo`), precio central/final/sin sesión, precio propio y promociones, listas de cliente, simulador e impacto del dólar: cada `create or replace` parte de la definición vigente y cita su migración de origen (FR-007)
- [ ] T023 [F-PRE-18][US3] Migraciones por familia: motor de presupuesto y tienda (con y sin sesión) y analítica de margen y rentabilidad (FR-007)
- [ ] T024 [F-PRE-18][US3] `confirmar_comprobante*` y `guardar_lineas_comprobante`: la línea guarda la `cotizacion` efectiva calculada en el servidor; verificar que ningún insert/RPC acepte `cotizacion` del cliente; pgTAP de comprobante confirmado inmutable (FR-008, FR-013, SC-003)
- [ ] T025 [F-PRE-18][US3] Hacer verde el test de catálogo (T019) y ejecutar `pnpm test:db`; validaciones de la fase

**Checkpoint F-PRE-18a**: catálogo verde y `pnpm test:db` completo.

## Fase 4: F-PRE-18b · Superficies y verificación extremo a extremo

- [ ] T026 [F-PRE-18][US3] Guardián Vitest: ningún archivo de `apps/web/src` convierte USD→pesos por su cuenta fuera de `lib/precios.ts`; corregir los que lo hagan (listado, ficha, simulador, presupuestos, tienda, Inicio) (FR-007)
- [ ] T027 [F-PRE-18][US3] Panel: listado y ficha de producto, bloque Precio y costo, simulador e impacto muestran el cálculo del servidor con el dólar efectivo; la vista previa de «Guardar cotizaciones» coincide (US3·4)
- [ ] T028 [F-PRE-18][US3] Reportes de margen/rentabilidad y publicaciones (precio a publicar = precio de venta calculado; sin envío a Mercado Libre) (US3·7–8)
- [ ] T029 [F-PRE-18][US3] E2E Playwright: crear tipo → asignar a proveedor → precio y costo cambian → vender y comprobar la cotización guardada; cambio de empresa activa (SC-004)
- [ ] T030 [F-PRE-18][US3] Documentación y capturas del manual; validaciones de la fase

**Checkpoint F-PRE-18b**: E2E y validaciones verdes.

## Fase 5: Cierre

- [ ] T031 Actualizar `docs/roadmap-template.md` (estado y link a la spec), `docs/precios.md` y las specs de dólar previas con un puntero a esta; `pnpm tareas:consolidar` y `pnpm tareas:check`
- [ ] T032 Revisar con `pnpm prepush` y abrir el PR de implementación contra `dokploy`; anotar en la descripción las diferencias con el prototipo (regla de fuentes)
