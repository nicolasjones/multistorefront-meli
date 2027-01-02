# Tasks · MSF-1101 Compras y reposición

**Spec:** [`spec.md`](./spec.md) · **Plan:** [`plan.md`](./plan.md).

Las tareas van en tabla porque esta spec se mergea sin implementar y el merge rechaza cualquier casilla abierta. Al implementar cada fase, el orquestador las escribe como casillas en su side-car `tasks/<HISTORIA>.md`, `pnpm tareas:consolidar` las vuelca acá y `pnpm tareas:check` exige cerrarlas: se hacen con evidencia o se cierran con `Desvío:` y seguimiento trazado. Una fase por corrida de `/speckit-implement`; un PR por historia.

| Tracker | Historia | Fase | Tareas |
|---|---|---|---|
| MSF-1102 | F-PRV-10 · Orden rápida sin proveedor | 1 | T001–T010 |
| MSF-1103 | F-PRV-11 · Ingreso desde una orden | 2 | T011–T019 |
| MSF-1104 | F-PRV-12 · «Llegó tu pedido» | 3 | T020–T026 |
| MSF-1105 | F-STK-22 · Ingreso por Excel | 4 | T027–T034 |
| — | Cierre | 5 | T035–T038 |

## Fase 1: F-PRV-10 · Orden rápida (MSF-1102)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T001 | US1 | pgTAP primero: proveedor opcional, `numero` (correlativo, por organización, concurrencia), `pedido_por` válido/ inválido, producto libre sin proveedor ni alerta, `definir_proveedor_orden_compra`, permisos, `anon`, aislamiento (CA-PRV-10-1…7) | `supabase/tests/database/ordenes_compra_rapida.test.sql` |
| T002 | US1 | Migración: columnas, relleno de `numero`, `unique`, `crear_orden_compra` y `productos_en_reposicion_de_proveedor` con firma nueva, `definir_proveedor_orden_compra`, `listar_personas_orden_compra`, búsqueda de productos, filas de exportación total y eventos de actividad; reversión en el encabezado | `supabase/migrations/…_ordenes_compra_rapida.sql` |
| T003 | US1 | pgTAP primero y migración de `listar_ordenes_compra` (por tandas con total) y `detalle_orden_compra` con número, «pedido por» y proveedor nulo (también `productos_en_reposicion_de_proveedor`: misma firma, cuerpo nuevo); ajustar pgTAP existente de órdenes (regla «producto del proveedor») | `supabase/migrations/…`, `supabase/tests/database/` |
| T004 | US1 | Vitest primero: diálogo (proveedor opcional, buscador, «Sumar los que están por faltar», Pedido por, empresa «Todas» sin preselección) | `apps/web/src/components/stock/OrdenCompraFormDialog.test.tsx` |
| T005 | US1 | `OrdenCompraFormDialog` y `lib/ordenesCompra.ts` según la maqueta | `apps/web/src/components/stock/`, `apps/web/src/lib/` |
| T006 | US1 | Listado (carga infinita con «Cargar más», sin `TablePagination`) y detalle: número, Pedido por, «Sin definir», definir proveedor | `apps/web/src/pages/stock/ordenes-compra.tsx`, `OrdenCompraDetalleDialog.tsx` |
| T007 | US1 | Vitest: cambiar de empresa cierra el diálogo con aviso y recarga el listado (Principio VIII) | `apps/web/src/pages/stock/ordenes-compra.empresa.test.tsx` |
| T008 | US1 | E2E: crear orden sin proveedor y completarlo después (CA-PRV-10-1, -4) | `apps/web/e2e/ordenes-compra-rapida.e2e.ts` |
| T009 | US1 | Documentación (`docs/ordenes-compra.md`, manual de Stock, ayuda) y capturas | `docs/` |
| T010 | US1 | `pnpm prototipo:check`, `pnpm der:check`, `pnpm estilos:check`, `pnpm ui:empresas:check` | — |

**Checkpoint:** US1 demostrable.

## Fase 2: F-PRV-11 · Ingreso desde una orden (MSF-1103)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T011 | US2 | pgTAP primero: ingreso con orden (todo o nada, recepción, fecha, vínculo), orden recibida/anulada/ajena/fuera de alcance, orden sin proveedor que toma el del ingreso, orden con proveedor que conserva el suyo (CA-PRV-11-8), proveedor de otra organización (rechazado y sin efecto) y proveedor inactivo (rechazado), doble recepción concurrente (por ingreso y por «Marcar como recibida»), fecha del ingreso anterior a la de la orden, «a nombre de» distinto de la empresa de la orden, faltantes de MSF-270 siguen marcándose, firma única, `anon` (CA-PRV-11-1…5) | `supabase/tests/database/ingreso_desde_orden.test.sql` |
| T012 | US2 | Migración (declara el evento `orden_compra.recibida` en `tipos_evento_actividad` y el seed de `registro_inalterable.test.sql`): `orden_compra_id`, `registrar_ingreso_mercaderia` con `p_orden_compra` (parte de la última definición), `private.recibir_orden_compra(p_orden, p_fecha, p_actor, p_proveedor)` (la orden toma el proveedor del ingreso con `coalesce`; `cambiar_estado_orden_compra` la reutiliza pasando `null`), `listar_ordenes_para_ingreso`, `lineas_orden_para_ingreso`, exportación total | `supabase/migrations/…_ingreso_desde_orden.sql` |
| T013 | US2 | Vitest primero: selector «Traer de una orden…», carga de líneas editables, proveedor precargado, «Limpiar» y quitar la orden, rechazo si la orden dejó de estar emitida | `apps/web/src/components/stock/IngresoMercaderiaForm.orden.test.tsx` |
| T014 | US2 | Formulario de ingreso: selector, aviso, registro con orden y mensajes | `apps/web/src/components/stock/IngresoMercaderiaForm.tsx` |
| T015 | US2 | Historial y detalle: enlace ingreso ↔ orden | `HistorialIngresos.tsx`, `OrdenCompraDetalleDialog.tsx` |
| T016 | US2 | Vitest: cambiar de empresa descarta la orden cargada con aviso | `IngresoMercaderiaForm.empresa.test.tsx` |
| T017 | US2 | E2E: crear orden → traerla → registrar → orden recibida y stock subido | `apps/web/e2e/ingreso-desde-orden.e2e.ts` |
| T018 | US2 | Documentación (`docs/ingreso-de-mercaderia.md`, manual, ayuda) y capturas | `docs/` |
| T019 | US2 | `pnpm prototipo:check`, `pnpm der:check`, `pnpm ui:empresas:check` | — |

**Checkpoint:** US2 demostrable.

## Fase 3: F-PRV-12 · «Llegó tu pedido» (MSF-1104)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T020 | US3 | pgTAP primero: un aviso por orden, no a sí mismo, sin acceso a Stock o a la empresa, `p_user_id` de otra organización/inactivo = 0 filas y sin ejecución para `authenticated`/`anon`, tipo apagado, anulada sin aviso, falla del encolado no rompe, regresión de los demás tipos, sin costos en `datos`, `anon` (CA-PRV-12-1…5) | `supabase/tests/database/aviso_llego_pedido.test.sql` |
| T021 | US3 | Migración: tipo `orden_compra_recibida`, sexto parámetro `p_user_id` en `private.emitir_aviso` (tras `p_destino` de MSF-1142; drop de la firma de 5, revoke, sin cambiar los demás tipos) y ajuste de `avisos_aislamiento.test.sql` y de todo pgTAP que cite la firma anterior, encolado en `recibir_orden_compra` | `supabase/migrations/…_aviso_llego_pedido.sql` |
| T022 | US3 | Vitest: la campanita y «Avisos por correo» muestran el tipo con su texto | `apps/web/src/components/navegacion/`, `apps/web/src/pages/cuenta/` |
| T023 | US3 | Texto del aviso y del tipo en el panel y en el correo (plantilla vigente, sin precios) | `apps/web/src/`, `supabase/functions/` si corresponde |
| T024 | US3 | E2E: otra persona recibe y quien pidió ve el aviso (CA-PRV-12-1) | `apps/web/e2e/aviso-llego-pedido.e2e.ts` |
| T025 | US3 | Documentación (`docs/notificaciones-en-panel.md`, `docs/avisos-por-correo.md`, manual) | `docs/` |
| T026 | US3 | `pnpm docs:check`, `pnpm der:check` | — |

**Checkpoint:** US3 demostrable.

## Fase 4: F-STK-22 · Ingreso por Excel (MSF-1105)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T027 | US4 | pgTAP primero: `resolver_skus_ingreso` (motivos, repetidos, tope 500, tipo de `jsonb` y largo de `sku`/`cantidad` en el servidor, cantidades, otra organización, permisos, `anon`) (CA-STK-22-1…3) | `supabase/tests/database/ingreso_excel.test.sql` |
| T028 | US4 | Migración de `resolver_skus_ingreso`; reversión en el encabezado | `supabase/migrations/…_ingreso_excel.sql` |
| T029 | US4 | Vitest primero: `leerPlanillaIngreso` (tipo, tamaño, encabezados, SKU numérico como texto, filas en blanco, 500 filas) | `apps/web/src/lib/planillaIngreso.test.ts` |
| T030 | US4 | `leerPlanillaIngreso` y plantilla `ingreso.xlsx` descargable | `apps/web/src/lib/planillaIngreso.ts` |
| T031 | US4 | Formulario de ingreso: «Subir Excel», volcado de líneas, aviso de no reconocidas y exclusión con la orden; no registra hasta «Registrar ingreso», tope de 100 líneas con aviso y aviso propio sin filas válidas (CA-STK-22-5, -6) | `IngresoMercaderiaForm.tsx` |
| T032 | US4 | E2E: subir un Excel con una fila inválida y registrar (CA-STK-22-1, -4) | `apps/web/e2e/ingreso-excel.e2e.ts` |
| T033 | US4 | Documentación (`docs/ingreso-de-mercaderia.md`, `docs/stock-carga-excel.md`, manual) y capturas | `docs/` |
| T034 | US4 | `pnpm prototipo:check`, `pnpm estilos:check`, `pnpm ui:empresas:check` | — |

**Checkpoint:** US4 demostrable.

## Fase 5: Cierre

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T035 | Cierre | Revisar la matriz pantalla↔criterios contra lo construido; `pnpm prototipo:check`, `pnpm matriz:check`, `pnpm der:check` | `specs/MSF-1101-compras-y-reposicion/` |
| T036 | Cierre | Actualizar `docs/roadmap-template.md` (estado y link a la spec) | `docs/roadmap-template.md` |
| T037 | Cierre | `pnpm lint`, `pnpm build`, `pnpm test`, `pnpm docs:check`, `pnpm ui:empresas:check`, `pnpm estilos:check` | — |
| T038 | Cierre | Dejar anotados los supuestos a confirmar y cualquier desvío con su seguimiento | `specs/MSF-1101-compras-y-reposicion/` |

**Checkpoint:** Épica cerrada.
