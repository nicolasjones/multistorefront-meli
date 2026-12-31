# Tasks · MSF-1111 Venta de mostrador

**Spec:** [`spec.md`](./spec.md) · **Plan:** [`plan.md`](./plan.md).

Las tareas van en tabla porque esta spec se mergea sin implementar y el merge rechaza cualquier casilla abierta. Al implementar cada fase, el orquestador las escribe como casillas en su side-car `tasks/<HISTORIA>.md`, `pnpm tareas:consolidar` las vuelca acá y `pnpm tareas:check` exige cerrarlas: se hacen con evidencia o se cierran con `Desvío:` y seguimiento trazado. Una fase por corrida de `/speckit-implement`.

| Tracker | Historia | Fase | Tareas |
|---|---|---|---|
| — | Base compartida | 1 | T001–T004 |
| MSF-1112 | F-VTA-40 · Buscar productos | 2 | T005–T012 |
| MSF-1113 | F-VTA-41 · Stock a la vista y cobro frenado | 3 | T013–T022 |
| MSF-1114 | F-VTA-42 · Cantidad y quitar | 4 | T023–T029 |
| — | Cierre | 5 | T030–T032 |

## Fase 1: Base compartida

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T001 | Base | Investigar el motor de precios y la resolución del depósito de una línea sin depósito; decidir y dejar escrito en el plan cómo se invocan sin comprobante (o la extracción a `private`) | `specs/MSF-1111-venta-de-mostrador/plan.md` |
| T002 | Base | pgTAP primero: `private.stock_mostrador` (disponible nunca negativo, estados, sin fila de existencias, sin grant a `authenticated`/`anon`) | `supabase/tests/database/ventas_mostrador_stock.test.sql` |
| T003 | Base | Migración de `private.stock_mostrador` y, si hace falta, extracción de la resolución de depósito y del precio por línea sin cambiar su comportamiento; reversión en el encabezado | `supabase/migrations/…_mostrador_busqueda_y_stock.sql` |
| T004 | Base | Vitest primero y `marcaDeStock`, `esBusquedaPorLector`, `precioConIva` y `MarcaStock` (texto + color) | `apps/web/src/lib/ventasMostrador.ts`, `apps/web/src/components/ventas/MarcaStock.tsx` |

**Checkpoint:** migración aplica en limpio; `pnpm test:db` y `pnpm test` en verde.

## Fase 2: F-VTA-40 · Buscar productos (MSF-1112)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T005 | US1 | pgTAP primero: `buscar_productos_mostrador` (CA-VTA-40-1, -2, -6; guardas de D2b: sin sesión, solo lectura, empresa ajena, otra organización, `anon`; patrón `%%` escapado; orden y tope) | `supabase/tests/database/ventas_mostrador_busqueda.test.sql` |
| T006 | US1 | Migración de `public.buscar_productos_mostrador` con `revoke … from public, anon` y `grant execute … to authenticated` | `supabase/migrations/…_mostrador_busqueda_y_stock.sql` |
| T007 | US1 | Vitest primero: buscador (retardo, mínimo 2, respuesta vieja ignorada, Esc, flechas y Enter, «No encontramos productos», 13 dígitos va al escaneo exacto) | `apps/web/src/components/ventas/BuscadorMostrador.test.tsx` |
| T008 | US1 | Componente `BuscadorMostrador` (combobox accesible) que reemplaza el cuerpo de `LectorCodigoBarras` conservando la cola de escaneos | `apps/web/src/components/ventas/BuscadorMostrador.tsx` |
| T009 | US1 | Cliente `buscarProductosMostrador` y mensajes; rótulos nuevos del campo y del encabezado | `apps/web/src/lib/ventasMostrador.ts` |
| T010 | US1 | Integrar el buscador en la pantalla: agregar al elegir, Enter agrega la primera, foco conservado | `apps/web/src/pages/ventas/mostrador.tsx` |
| T011 | US1 | Test de empresa activa: cambiar de tienda con sugerencias abiertas las cierra y descarta la respuesta vieja | `apps/web/src/pages/ventas/mostrador.empresa.test.tsx` |
| T012 | US1 | Actualizar los tests y e2e de F-VTA-31 afectados (menos de 13 dígitos ahora busca) | `apps/web/src/pages/ventas/mostrador.test.tsx`, `apps/web/e2e/ventas-mostrador.e2e.ts` |

**Checkpoint:** US1 demostrable; ninguna tarea abierta.

## Fase 3: F-VTA-41 · Stock a la vista y cobro frenado (MSF-1113)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T013 | US2 | pgTAP primero: `stock_de_venta_mostrador` (CA-VTA-41-1, -6, -7, -8: borrador editable, ajeno, confirmado, otra empresa, `anon`) | `supabase/tests/database/ventas_mostrador_stock.test.sql` |
| T014 | US2 | Migración de `public.stock_de_venta_mostrador` con sus privilegios | `supabase/migrations/…_mostrador_busqueda_y_stock.sql` |
| T015 | US2 | Vitest primero: columna Stock, marcas por línea, aviso, **Cobrar** deshabilitado y habilitado (CA-VTA-41-2…4) | `apps/web/src/pages/ventas/mostrador.test.tsx` |
| T016 | US2 | Cliente `stockDeVentaMostrador` y consulta por `(empresa, comprobante, versión)` con «Reintentar» (D9) | `apps/web/src/lib/ventasMostrador.ts`, `apps/web/src/hooks/useStockMostrador.ts` |
| T017 | US2 | Columna «Stock» y marcas en las sugerencias y en la tabla | `apps/web/src/pages/ventas/mostrador.tsx` |
| T018 | US2 | Aviso «Hay productos sin stock suficiente…» y **Cobrar** frenado con razón accesible | `apps/web/src/pages/ventas/mostrador.tsx` |
| T019 | US2 | Rechazo `P0001`/`hint = 'stock'` al cobrar: mensaje del servidor, refresco de marcas, sin cobro (CA-VTA-41-5) | `apps/web/src/lib/ventasMostrador.ts`, `apps/web/src/pages/ventas/mostrador.tsx` |
| T020 | US2 | Test de empresa activa: el stock de la tienda anterior no se muestra ni se usa tras cambiar | `apps/web/src/pages/ventas/mostrador.empresa.test.tsx` |
| T021 | US2 | E2E: producto sin stock se agrega, aviso, **Cobrar** frenado, quitar y cobrar | `apps/web/e2e/ventas-mostrador.e2e.ts` |
| T022 | US2 | Verificar que `confirmar_comprobante` no cambió (diff vacío de su definición) y que el mostrador no usa «a pedido» | `supabase/migrations/` |

**Checkpoint:** US2 demostrable; ninguna tarea abierta.

## Fase 4: F-VTA-42 · Cantidad y quitar (MSF-1114)

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T023 | US3 | Vitest primero: −/+, cantidad escrita (válida e inválida), «Quitar», última línea, conflicto de versión (CA-VTA-42-1…4) | `apps/web/src/pages/ventas/mostrador.test.tsx` |
| T024 | US3 | Funciones `cambiarCantidadLinea` y `quitarLinea` sobre `guardar_lineas_comprobante` con versión | `apps/web/src/lib/ventasMostrador.ts` |
| T025 | US3 | Extender la cola serializada a cantidad y quitar | `apps/web/src/pages/ventas/mostrador.tsx` |
| T026 | US3 | Controles −, campo «Cantidad», + y «Quitar» por línea | `apps/web/src/pages/ventas/mostrador.tsx` |
| T027 | US3 | Presentación con IVA: «Precio», «Subtotal» y un solo «Total»; se quitan «Subtotal sin IVA» e «IVA» (CA-VTA-43-1) | `apps/web/src/pages/ventas/mostrador.tsx` |
| T028 | US3 | Regresión: suite existente de forma de pago, cuenta de cobro, reintento y avisos en verde (CA-VTA-43-3) | `apps/web/src/pages/ventas/mostrador.test.tsx` |
| T029 | US3 | E2E: cambiar la cantidad, quitar y cobrar con el total de la base | `apps/web/e2e/ventas-mostrador.e2e.ts` |

**Checkpoint:** US3 demostrable; ninguna tarea abierta.

## Fase 5: Cierre

| Tarea | Historia | Descripción | Archivo |
|---|---|---|---|
| T030 | Cierre | Documentación: `docs/tecnico/ventas-mostrador.md`, `docs/ventas-mostrador.md`, `docs/producto/ventas-mostrador.md`, ayuda y `manualPorDestino.ts` | `docs/`, `apps/web/src/ayuda/` |
| T031 | Cierre | Capturas del manual con `pnpm docs:capturas 20-ventas`; `pnpm prototipo:check`, `pnpm matriz:check`, `pnpm der:check` y `pnpm estilos:check` en verde | `docs/producto/img/` |
| T032 | Cierre | Actualizar la fila de MSF-1111 en `docs/roadmap-template.md` al cerrar la spec | `docs/roadmap-template.md` |
