# Marcas de cierre · F-PRE-20

- [x] T012 Evidencia: `supabase/tests/database/recalculo_simulacion.test.sql` (106 pruebas, verde; incluye 50.000 productos para el tope y el recálculo, 1.600 para el tope de la vista previa y una tanda de 200 calculados y la vista previa de 1.500 calculados, ambas con `statement_timeout` de 8 s).
- [x] T013 Evidencia: `20270710000100_recalculo_y_simulacion.sql` (modo `costo`, `private.precio_desactualizado`, `private.huella_precio_insumos`, `private.calcular_actualizacion_costos`).
- [x] T014 Evidencia: `SimularCostos.tsx` y la vista «Simular aumento» en `VistaPreciosCalculados.tsx`; `lib/recalculoPrecios.ts`.
- [x] T015 Evidencia: `SimularCostos.test.tsx`, `recalculoPrecios.test.ts` y `VistaPreciosCalculados.test.tsx` (simulación, 0 %, «No se puede calcular», aplicar, conflicto, tope, permisos y cambio de empresa activa).
- [x] T016 Desvío: las capturas del manual se rehacen una sola vez al cerrar la épica (fase 4), no en este PR. Evidencia: `docs/precio-calculado.md`, `docs/producto/precio-calculado.md`, `docs/precios-masivos.md`, ayuda de Productos (`catalogo.ts`).
