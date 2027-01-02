# Tasks: Protección de margen (MSF-1087)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |` (`T### [P] [Historia] descripción (FR/SC)`). Las marcas de cada historia viven en su side-car `tasks/<HISTORIA>.md` (no se edita este archivo en los PR de historia); `pnpm tareas:consolidar` las vuelca al cerrar la spec y ninguna queda abierta (regla del repo).
**Validación**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII).

## Fase 1: F-PRE-30 · Descuento máximo por producto (única fase)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-PRE-30] pgTAP `supabase/tests/database/productos_descuento_maximo.test.sql`: columna y `check` (SC-002), `descuento_con_tope` con sus casos de aislamiento y permisos (SC-003), RPC (una sola sobrecarga, `42501` en las dos RPC; `update` directo sin edición = 0 filas afectadas y valor intacto (no `42501`), rol de solo lectura, `p_cambiar = false`, `default` no pisa, vacío vs `0`, conflicto), `anon` y cuenta web (SC-004), `updated_at` y `producto.editado` al cambiar solo el máximo y exportación total (SC-008), regresión de precios (SC-006) | hecha (PR #1351) |
| T002 | [F-PRE-30] Migración `20270617000000_productos_descuento_maximo.sql`: columna, `check`, grants por columna, `private.descuento_con_tope` (`definer`, sin `grant` a `authenticated`), reversión en el encabezado; renumerar sobre `origin/dokploy` (FR-001, FR-006) | hecha (PR #1351) |
| T003 | [F-PRE-30] Migración `20270617000100_productos_rpc_descuento_maximo.sql`: `drop function` + `create` de `actualizar_producto` (desde `20270507410000`) y `crear_producto` (desde `20261022120900`) con `revoke`/`grant` sobre la firma nueva, y redefinición de los dos triggers con `descuento_maximo` en las tuplas; renumerar sobre `origin/dokploy` (FR-002, FR-009) | hecha (PR #1351) |
| T004 | [F-PRE-30] Auditar con `grep` las vistas y RPC con `p.*`/`to_jsonb(p)` sobre `dominio.productos`, listarlas en el encabezado y escribir el pgTAP de catálogo SC-005 (a–d), que cubre funciones **y vistas** (FR-007) | hecha (PR #1351) |
| T005 | [P] [F-PRE-30] Vitest primero de `productos.ts`: validación 0–100, ≤ 2 decimales, coma, vacío vs `0`, mapeo a los parámetros nuevos (SC-001, SC-002) | hecha (PR #1351) |
| T006 | [F-PRE-30] `productos.ts` y `duplicarProducto.ts`: campo, validación, mapeo y copia al duplicar (FR-004, FR-005, FR-008) | hecha (PR #1351) |
| T007 | [F-PRE-30] Tarjeta «Descuento por monto» en el formulario compartido (alta y edición), deshabilitada sin edición; mensaje «Ingresá un porcentaje entre 0 y 100.»; `pnpm prototipo:inventario` y matriz (FR-003, SC-004, SC-007) | hecha (PR #1351) |
| T008 | [F-PRE-30] Vitest de la tarjeta: valor, vacío, `0`, errores, permiso, alta, duplicado y **cambio de empresa activa** (Principio VIII) | hecha (PR #1351) |
| T009 | [F-PRE-30] E2E Playwright: guardar `15`, recargar, vaciar | hecha (PR #1351) |
| T010 | [F-PRE-30] Documentación: `docs/proteccion-margen.md` (contrato D4 para MSF-1078/1132), ayuda y manual, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` y validaciones de la fase | hecha (PR #1351) |

**Checkpoint F-PRE-30**: entregada (PR #1351); marcas en `tasks/F-PRE-30.md`.

## Fase 2: F-PRE-31 · Margen mínimo (MSF-1089) — un PR

| Tarea | Descripción | Estado |
|---|---|---|
| T011 | [F-PRE-31] pgTAP `supabase/tests/database/margen_minimo.test.sql` (SC-009–SC-012, SC-015, SC-016): columnas, grants y `update` directo; núcleo y funciones (cuenta 130,00/129,99, costo `0`, USD con dólar de proveedor, empresa y General, precio propio en USD, organizaciones cruzadas, compuerta `rentabilidad`); las cinco RPC y las tres de aviso con un rol `authenticated` real, una sola sobrecarga, `anon` sin ejecución, llamador viejo sin borrar el mínimo; empresa no accesible; disparador acotado; eventos por trigger diferido sin importes con y sin confirmar (también con `empresas` = edición sin `productos` = edición), alta con costo bajo el mínimo, solo costo, precio y costo juntos, importación y `update` directo sin marca que no registran, imposibles de fabricar, fallo de registro que no revierte, lectura de Actividad (detalle, lista, **`exportar_actividad` y su total**, opciones) sin `rentabilidad` y con la acción `exportar`, lectura de los eventos con `set constraints all immediate`, fallo forzado del registro, medición con ≥ 50 000 productos de `guardar_regla_precio_empresa` y del evento de lote de la edición masiva, catálogo de las dos columnas contra `anon` y cuenta web; exportación total; declarar los dos tipos de evento en `registro_inalterable.test.sql` | hecha (PR #1381) |
| T012 | [F-PRE-31] Migración de columnas, grants, funciones `evaluar_margen` y `margen_de_sesion`, triggers diferidos de registro (productos, producto_costos, precios_propios_empresa, precios_empresa), `private.evento_actividad_visible`, política `registro_actividad_select`, `exportar_actividad` y demás lectores `definer` auditados (D31), `tocar_precios_empresa`, filas de exportación total y tipos de evento (FR-011, FR-012) | hecha (PR #1381) |
| T013 | [F-PRE-31] Migración de RPC: las cinco de D28 y los dos triggers de `productos`, partiendo de la última definición de cada una; registro del evento solo si cambia precio, costo o mínimo; sin indicador en la respuesta (FR-011, FR-014, FR-018) | hecha (PR #1381) |
| T014 | [F-PRE-31] Migración de las RPC de aviso (`previsualizar_margen_minimo`, `previsualizar_margen_minimo_regla` y `previsualizar_margen_minimo_precio_propio`, D32) y `bajo_minimo` en la vista previa masiva (FR-013) | hecha (PR #1381) |
| T015 | [F-PRE-31] Actualizar las firmas literales de los pgTAP existentes (`catalogo_actualizar_producto`, `catalogo_productos`, `lote38_producto_borrar_costo`, `proveedores_productos`, `precios_empresa`, `precios_propios_empresa`, conteo de `catalogo_codigo_barras`), `exportacion_total.test.sql` y `docs/exportacion-total.md` (FR-018) | hecha (PR #1381) |
| T016 | [P] [F-PRE-31] Vitest primero de `productos.ts` y de los campos: validación, vacío vs `0`, coma, permisos, duplicado (SC-009) | hecha (PR #1381) |
| T017 | [F-PRE-31] `productos.ts`, `duplicarProducto.ts`, llamadores de las cinco RPC (`precios.ts`, `preciosPropios.ts`, `preciosMasivos.ts`, `create.tsx`, `edit.tsx`, dataset demo), campo «Margen mínimo» de la ficha y de «Precios y moneda» (FR-015, FR-018) | hecha (PR #1381) |
| T018 | [F-PRE-31] Diálogo «Queda bajo el margen mínimo» en ficha y precio propio y aviso con cantidad en regla de empresa y masivo; solo con `rentabilidad`; nunca bloquea; etiquetas de Actividad y `actividad.tipos.test.ts` (FR-013, SC-011) | hecha (PR #1381) |
| T019 | [F-PRE-31] Vitest del diálogo y de los campos, incluido el **cambio de empresa activa** (Principio VIII); E2E (SC-009, SC-011) | hecha (PR #1381) |
| T020 | [F-PRE-31] Documentación (`docs/proteccion-margen.md`, `docs/actividad.md`, ayuda, manual, capturas), `pnpm prototipo:inventario`, matriz, DER y validaciones | hecha (PR #1381) |

**Checkpoint F-PRE-31**: validaciones verdes y PR propio con las tres revisiones y merge por el script.

## Fase 3: F-PRE-32 · Reportes de margen (MSF-1090) — un PR, va última

| Tarea | Descripción | Estado |
|---|---|---|
| T021 | [F-PRE-32] Re-verificar el estado de MSF-1132 y MSF-1078 y anotar en `docs/` con qué precio se evalúa (D23) | hecha (PR #1397) |
| T022 | [F-PRE-32] pgTAP `margen_minimo_reportes.test.sql` (SC-013, SC-014): vistas con y sin `rentabilidad`, filtro armado a mano sin permiso, contador, empresa activa y todas, alerta por empresa y sección, `check` ampliados, contrato `analitica` vs núcleo | hecha (PR #1397) |
| T023 | [F-PRE-32] Migración: `empresas_bajo_minimo` en `v_productos_listado` (con revisión y regresión de `nombre_norm`, `exportar_productos` y demás dependientes), columnas en la vista de `analitica`, `check` de `dominio.alertas_inicio` y `recalcular_alertas_inicio` por conjuntos, partiendo de cada versión vigente; medición de rendimiento del listado y del recálculo con el umbral del plan (FR-016, FR-017) | hecha (PR #1397) |
| T024 | [P] [F-PRE-32] Vitest primero del listado y de la alerta (columna, marca, filtro, permiso, cambio de empresa) | hecha (PR #1397) |
| T025 | [F-PRE-32] `pages/productos/list.tsx`, `productosListado.ts`, `FiltrosListado.tsx`, `lib/inicio.ts` y `AlertasInicio` (FR-016, FR-017) | hecha (PR #1397) |
| T026 | [F-PRE-32] Superset: dataset `margen_producto_canal.yaml`, charts y dashboard `Rentabilidad_Por_producto_2.yaml` con la columna, la marca y el filtro, y `tableroPorProducto.contrato.test.ts` (FR-016) | hecha (PR #1397) |
| T027 | [F-PRE-32] E2E del filtro «Bajo el mínimo» y documentación (manual, capturas, ayuda) y validaciones | hecha (PR #1397) |

**Checkpoint F-PRE-32**: validaciones verdes y PR propio con las tres revisiones y merge por el script. Al mergear, cierre de la spec: consolidar `tasks.md` y pasar la fila del roadmap a «Implementado».

## Fuera de alcance (sin tareas)

Lo listado en `spec.md` (topes por proveedor/tienda, CSV, escalas y descuentos por total y cantidad, promociones y listas).
