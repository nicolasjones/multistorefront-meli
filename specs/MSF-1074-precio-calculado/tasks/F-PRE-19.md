# Marcas de cierre · F-PRE-19

- [x] T000 Evidencia: Inventario en `docs/precio-calculado.md` y en el encabezado de `20270709000400`: cuatro escritores (`actualizar_producto`, `crear_producto`, F-PRE-10, importación masiva).
- [x] T000b Evidencia: Desvío: no se revoca el grant por columna (`actualizar_producto` y `crear_producto` son invoker); barrera = trigger + sin privilegios sobre las tablas de cálculo, probado por catálogo en `precio_calculado.test.sql`. Ver decisiones.
- [x] T001 Evidencia: `supabase/tests/database/precio_calculado.test.sql` (68 pruebas, verde).
- [x] T002 Evidencia: `20270709000200_producto_precio_calculo.sql`.
- [x] T003 Evidencia: Cubierto en `precio_calculado.test.sql` (márgenes, aislamiento, sin `rentabilidad`, `anon`).
- [x] T003b Evidencia: `20270709000100_categoria_margenes.sql`; evento sembrado en `registro_inalterable.test.sql`.
- [x] T004 Evidencia: `precio_calculado.test.sql` (append-only, RLS, exportación, borrado de organización).
- [x] T004b Evidencia: `20270709000300_precio_costo_historial.sql`.
- [x] T005 Evidencia: `precio_calculado.test.sql` (vista previa, guardado atómico, historial «ficha», invariante R7, sin `rentabilidad`, `PT404` de otra organización).
- [x] T006 Evidencia: `20270709000400_ficha_precio_calculado.sql`.
- [x] T007 Evidencia: `lib/precioCalculado.ts`, `hooks/useVistaPreviaPrecio.ts` y `lib/precioCalculado.test.ts` (guardián SC-003).
- [x] T008 Evidencia: `PrecioCostoBloque.tsx` + `FormularioProducto.tsx`; tests en `PrecioCostoBloque.calculado.test.tsx`, `edit.test.tsx` y `create.test.tsx`.
- [x] T009 Evidencia: `VistaPreciosCalculados.tsx` y cuarta vista en `list.tsx`.
- [x] T010 Evidencia: Tests de ficha, alta (separados), «marcar de nuevo conserva el último precio», márgenes y cambio de empresa activa.
- [x] T011 Desvío: las capturas del manual de la ficha y del listado se rehacen una sola vez al cerrar la épica (T023), no en este PR; `manualPorDestino.ts` no cambia (no hay pantalla nueva). Evidencia: Ayuda (`catalogo.ts`), `docs/precio-calculado.md`, `docs/producto/precio-calculado.md`, `docs/precios.md`.
