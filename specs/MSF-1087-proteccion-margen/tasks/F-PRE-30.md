# Marcas de F-PRE-30 (descuento máximo por producto)

Fase única de MSF-1087. Sin Docker en el nodo: los pgTAP y el E2E no se corrieron localmente; los valida el CI.

- [x] T001 pgTAP `productos_descuento_maximo.test.sql` (columna, check, función de tope, RPC, 42501, RLS, anon, catálogo, updated_at) y firmas nuevas en los pgTAP que nombran las RPC.
- [x] T002 Migración `20270617000000_productos_descuento_maximo.sql` (renumerada sobre `origin/dokploy`, máxima `20270616000900`).
- [x] T003 Migración `20270617000100_productos_rpc_descuento_maximo.sql` (RPC y triggers).
- [x] T004 Auditoría en el encabezado de la migración y prueba de catálogo SC-005 en el pgTAP (funciones y vistas).
- [x] T005 Vitest de `productos.ts` (validación, decimales, coma, vacío vs 0, mapeo).
- [x] T006 `productos.ts`, `duplicarProducto.ts` (+ test) y lectura en `edit.tsx`.
- [x] T007 Tarjeta `DescuentoMaximoProducto` en el formulario compartido; inventario del prototipo sin cambios (la pantalla ya traía la tarjeta).
- [x] T008 Vitest de la tarjeta, la edición, el alta y el duplicado; cambio de empresa activa declarado «no aplica» y probado sin efecto.
- [x] T009 E2E `productos-descuento-maximo.e2e.ts`. Desvío: no se corrió localmente (sin stack); lo ejecuta el CI.
- [x] T010 `docs/proteccion-margen.md`, manual y ayuda, fila del roadmap. Desvío: capturas del manual (`pnpm docs:capturas`) pendientes por falta de stack local; ver seguimiento.

Seguimiento: rehacer las capturas de `docs/producto/img/` de la ficha de producto cuando haya stack local con dataset demo.
