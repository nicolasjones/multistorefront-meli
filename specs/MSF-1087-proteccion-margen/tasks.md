# Tasks: Protección de margen (MSF-1087)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: `- [ ] T### [P] [Historia] descripción (FR/SC)`; las marcas `[x]` las escribe el orquestador en `tasks/F-PRE-30.md` y `pnpm tareas:consolidar` las vuelca acá (regla del repo).
**Validación**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII).

## Fase 1: F-PRE-30 · Descuento máximo por producto (única fase)

- [x] T001 [F-PRE-30] pgTAP `supabase/tests/database/productos_descuento_maximo.test.sql`: columna y `check` (SC-002), `descuento_con_tope` con sus casos de aislamiento y permisos (SC-003), RPC (una sola sobrecarga, `42501` en las dos RPC; `update` directo sin edición = 0 filas afectadas y valor intacto (no `42501`), rol de solo lectura, `p_cambiar = false`, `default` no pisa, vacío vs `0`, conflicto), `anon` y cuenta web (SC-004), `updated_at` y `producto.editado` al cambiar solo el máximo y exportación total (SC-008), regresión de precios (SC-006) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T002 [F-PRE-30] Migración `20270610000000_productos_descuento_maximo.sql`: columna, `check`, grants por columna, `private.descuento_con_tope` (`definer`, sin `grant` a `authenticated`), reversión en el encabezado; renumerar sobre `origin/dokploy` (FR-001, FR-006) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T003 [F-PRE-30] Migración `20270610000100_productos_rpc_descuento_maximo.sql`: `drop function` + `create` de `actualizar_producto` (desde `20270507410000`) y `crear_producto` (desde `20261022120900`) con `revoke`/`grant` sobre la firma nueva, y redefinición de los dos triggers con `descuento_maximo` en las tuplas; renumerar sobre `origin/dokploy` (FR-002, FR-009) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T004 [F-PRE-30] Auditar con `grep` las vistas y RPC con `p.*`/`to_jsonb(p)` sobre `dominio.productos`, listarlas en el encabezado y escribir el pgTAP de catálogo SC-005 (a–d), que cubre funciones **y vistas** (FR-007) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T005 [P] [F-PRE-30] Vitest primero de `productos.ts`: validación 0–100, ≤ 2 decimales, coma, vacío vs `0`, mapeo a los parámetros nuevos (SC-001, SC-002) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T006 [F-PRE-30] `productos.ts` y `duplicarProducto.ts`: campo, validación, mapeo y copia al duplicar (FR-004, FR-005, FR-008) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T007 [F-PRE-30] Tarjeta «Descuento por monto» en el formulario compartido (alta y edición), deshabilitada sin edición; mensaje «Ingresá un porcentaje entre 0 y 100.»; `pnpm prototipo:inventario` y matriz (FR-003, SC-004, SC-007) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T008 [F-PRE-30] Vitest de la tarjeta: valor, vacío, `0`, errores, permiso, alta, duplicado y **cambio de empresa activa** (Principio VIII) Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T009 [F-PRE-30] E2E Playwright: guardar `15`, recargar, vaciar Desvío: no se corrió localmente (sin stack); lo ejecuta el CI. Evidencia: marca de cierre en `tasks/F-PRE-30.md`.
- [x] T010 [F-PRE-30] Documentación: `docs/proteccion-margen.md` (contrato D4 para MSF-1078/1132), ayuda y manual, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` y validaciones de la fase Desvío: capturas del manual diferidas (sin stack local); seguimiento en `tasks/F-PRE-30.md`. Evidencia: marca de cierre en `tasks/F-PRE-30.md`.

**Checkpoint F-PRE-30**: validaciones verdes y PR con las tres revisiones.

## Fuera de alcance (sin tareas)

F-PRE-31 (MSF-1089) y F-PRE-32 (MSF-1090): sin requisitos hasta que el dueño los defina (D12).
