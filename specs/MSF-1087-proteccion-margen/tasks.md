# Tasks: Protección de margen (MSF-1087)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |` (`T### [P] [Historia] descripción (FR/SC)`); al iniciar la implementación pasan a casillas `[ ]` y ninguna queda abierta (regla del repo).
**Validación**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII).

## Fase 1: F-PRE-30 · Descuento máximo por producto (única fase)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-PRE-30] pgTAP `supabase/tests/database/productos_descuento_maximo.test.sql`: columna y `check` (SC-002), `descuento_con_tope` (SC-003), RPC (permiso, `default` no pisa, vacío vs `0`, conflicto), `anon` (SC-004), evento `producto.editado` (SC-008), regresión de precios (SC-006) | pendiente |
| T002 | [F-PRE-30] Migración `20270610000000_productos_descuento_maximo.sql`: columna, `check`, grants por columna, `private.descuento_con_tope`, reversión en el encabezado; renumerar sobre `origin/dokploy` (FR-001, FR-006) | pendiente |
| T003 | [F-PRE-30] Migración `20270610000100_productos_rpc_descuento_maximo.sql`: `crear_producto` y `actualizar_producto` desde la última definición vigente, parámetros nuevos con `default` y disparador de Actividad si lista columnas (FR-002, FR-009) | pendiente |
| T004 | [F-PRE-30] pgTAP de catálogo: ninguna función `publico.*` ni vista de tienda devuelve `descuento_maximo`; auditar con `grep` y listar en el encabezado (SC-005, FR-007) | pendiente |
| T005 | [P] [F-PRE-30] Vitest primero de `productos.ts`: validación 0–100, ≤ 2 decimales, coma, vacío vs `0`, mapeo a los parámetros nuevos (SC-001, SC-002) | pendiente |
| T006 | [F-PRE-30] `productos.ts` y `duplicarProducto.ts`: campo, validación, mapeo y copia al duplicar (FR-004, FR-005, FR-008) | pendiente |
| T007 | [F-PRE-30] Tarjeta «Descuento por monto» en el formulario compartido (alta y edición), deshabilitada sin edición; mensaje «Ingresá un porcentaje entre 0 y 100.»; `pnpm prototipo:inventario` y matriz (FR-003, SC-004, SC-007) | pendiente |
| T008 | [F-PRE-30] Vitest de la tarjeta: valor, vacío, `0`, errores, permiso, alta, duplicado y **cambio de empresa activa** (Principio VIII) | pendiente |
| T009 | [F-PRE-30] E2E Playwright: guardar `15`, recargar, vaciar | pendiente |
| T010 | [F-PRE-30] Documentación: `docs/proteccion-margen.md` (contrato D4 para MSF-1078/1132), ayuda y manual, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` y validaciones de la fase | pendiente |

**Checkpoint F-PRE-30**: validaciones verdes y PR con las tres revisiones.

## Fuera de alcance (sin tareas)

F-PRE-31 (MSF-1089) y F-PRE-32 (MSF-1090): sin requisitos hasta que el dueño los defina (D12).
