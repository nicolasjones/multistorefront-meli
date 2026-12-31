# Tasks: Protección de margen (MSF-1087)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |` (`T### [P] [Historia] descripción (FR/SC)`); al iniciar la implementación pasan a casillas `[ ]` y ninguna queda abierta (regla del repo).
**Validación**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII).

## Fase 1: F-PRE-30 · Descuento máximo por producto (única fase)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-PRE-30] pgTAP `supabase/tests/database/productos_descuento_maximo.test.sql`: columna y `check` (SC-002), `descuento_con_tope` con sus casos de aislamiento y permisos (SC-003), RPC (una sola sobrecarga, `42501` en las dos RPC; `update` directo sin edición = 0 filas afectadas y valor intacto (no `42501`), rol de solo lectura, `p_cambiar = false`, `default` no pisa, vacío vs `0`, conflicto), `anon` y cuenta web (SC-004), `updated_at` y `producto.editado` al cambiar solo el máximo y exportación total (SC-008), regresión de precios (SC-006) | pendiente |
| T002 | [F-PRE-30] Migración `20270610000000_productos_descuento_maximo.sql`: columna, `check`, grants por columna, `private.descuento_con_tope` (`definer`, sin `grant` a `authenticated`), reversión en el encabezado; renumerar sobre `origin/dokploy` (FR-001, FR-006) | pendiente |
| T003 | [F-PRE-30] Migración `20270610000100_productos_rpc_descuento_maximo.sql`: `drop function` + `create` de `actualizar_producto` (desde `20270507410000`) y `crear_producto` (desde `20261022120900`) con `revoke`/`grant` sobre la firma nueva, y redefinición de los dos triggers con `descuento_maximo` en las tuplas; renumerar sobre `origin/dokploy` (FR-002, FR-009) | pendiente |
| T004 | [F-PRE-30] Auditar con `grep` las vistas y RPC con `p.*`/`to_jsonb(p)` sobre `dominio.productos`, listarlas en el encabezado y escribir el pgTAP de catálogo SC-005 (a–d), que cubre funciones **y vistas** (FR-007) | pendiente |
| T005 | [P] [F-PRE-30] Vitest primero de `productos.ts`: validación 0–100, ≤ 2 decimales, coma, vacío vs `0`, mapeo a los parámetros nuevos (SC-001, SC-002) | pendiente |
| T006 | [F-PRE-30] `productos.ts` y `duplicarProducto.ts`: campo, validación, mapeo y copia al duplicar (FR-004, FR-005, FR-008) | pendiente |
| T007 | [F-PRE-30] Tarjeta «Descuento por monto» en el formulario compartido (alta y edición), deshabilitada sin edición; mensaje «Ingresá un porcentaje entre 0 y 100.»; `pnpm prototipo:inventario` y matriz (FR-003, SC-004, SC-007) | pendiente |
| T008 | [F-PRE-30] Vitest de la tarjeta: valor, vacío, `0`, errores, permiso, alta, duplicado y **cambio de empresa activa** (Principio VIII) | pendiente |
| T009 | [F-PRE-30] E2E Playwright: guardar `15`, recargar, vaciar | pendiente |
| T010 | [F-PRE-30] Documentación: `docs/proteccion-margen.md` (contrato D4 para MSF-1078/1132), ayuda y manual, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` y validaciones de la fase | pendiente |

**Checkpoint F-PRE-30**: entregada (PR #1351); marcas en `tasks/F-PRE-30.md`.

## Fase 2: F-PRE-31 · Margen mínimo (MSF-1089) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T011 | [F-PRE-31] pgTAP `supabase/tests/database/margen_minimo.test.sql`: columnas y `check` (SC-009), funciones y cuenta (SC-010), RPC (sobrecarga única, `42501`, `update` directo, `p_cambiar`), eventos de Actividad y que nunca rechaza (SC-011, SC-012), catálogo (SC-015), exportación total; declarar los dos tipos de evento en el seed de `registro_inalterable.test.sql` | pendiente |
| T012 | [F-PRE-31] Migración de columnas, funciones `private`, filas de exportación total y tipos de evento (FR-011, FR-012) | pendiente |
| T013 | [F-PRE-31] Migración de RPC: `guardar_regla_precio_empresa`, `crear_producto`, `actualizar_producto`, `fijar_precio_propio`, `aplicar_actualizacion_precios` y los dos triggers, partiendo de la última definición de cada una; registro de eventos por el servidor (FR-011, FR-013, FR-014) | pendiente |
| T014 | [F-PRE-31] Migración de las RPC de solo lectura para el aviso (`rentabilidad`, `42501`, revoke/grant) (FR-013) | pendiente |
| T015 | [P] [F-PRE-31] Vitest primero de `productos.ts` y del campo: validación, vacío vs `0`, coma, permisos, duplicado (SC-009) | pendiente |
| T016 | [F-PRE-31] `productos.ts`, `duplicarProducto.ts`, campo «Margen mínimo» de la ficha y de «Precios y moneda» (FR-015) | pendiente |
| T017 | [F-PRE-31] Diálogo «Queda bajo el margen mínimo» en ficha y precio propio y aviso con cantidad en regla de empresa y masivo; solo con `rentabilidad`; nunca bloquea; etiquetas de Actividad (FR-013, SC-011) | pendiente |
| T018 | [F-PRE-31] Vitest del diálogo y de los campos, incluido el **cambio de empresa activa** (Principio VIII); E2E (SC-009, SC-011) | pendiente |
| T019 | [F-PRE-31] Documentación (`docs/proteccion-margen.md`, `docs/actividad.md`, ayuda, manual, capturas), `pnpm prototipo:inventario`, matriz, DER y validaciones | pendiente |

**Checkpoint F-PRE-31**: validaciones verdes y PR propio con las tres revisiones y merge por el script.

## Fase 3: F-PRE-32 · Reportes de margen (MSF-1090) — un PR, va última

| Tarea | Descripción | Estado |
|---|---|---|
| T020 | [F-PRE-32] Re-verificar el estado de MSF-1132 y MSF-1078 y anotar en `docs/` con qué precio se evalúa (D23) | pendiente |
| T021 | [F-PRE-32] pgTAP `margen_minimo_reportes.test.sql`: vistas con y sin `rentabilidad`, empresa activa y todas, alerta por empresa (SC-013, SC-014) | pendiente |
| T022 | [F-PRE-32] Migración: columna, marca y filtro en `productos_precio_costo` y en la vista de Rentabilidad; tipo `margen_bajo_minimo` en `recalcular_alertas_inicio`, partiendo de cada versión vigente (FR-016, FR-017) | pendiente |
| T023 | [P] [F-PRE-32] Vitest primero del listado, de Rentabilidad y de la alerta (columna, marca, filtro que reinicia la lista, permiso, cambio de empresa) | pendiente |
| T024 | [F-PRE-32] `pages/productos/list.tsx`, `productosListado.ts`, Rentabilidad de productos y `lib/inicio.ts` con `AlertasInicio` (FR-016, FR-017) | pendiente |
| T025 | [F-PRE-32] E2E del filtro «Bajo el mínimo» y documentación (manual, capturas, ayuda, roadmap al cierre de la spec) y validaciones | pendiente |

**Checkpoint F-PRE-32**: validaciones verdes y PR propio con las tres revisiones y merge por el script. Al mergear, cierre de la spec: consolidar `tasks.md` y pasar la fila del roadmap a «Implementado».

## Fuera de alcance (sin tareas)

Lo listado en `spec.md` (topes por proveedor/tienda, CSV, escalas y descuentos por total y cantidad, promociones y listas).
