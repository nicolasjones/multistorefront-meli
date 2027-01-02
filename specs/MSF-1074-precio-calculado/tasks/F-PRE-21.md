# Marcas de cierre · F-PRE-21

- [x] T017 Desvío: no se suma ninguna dependencia nueva. La lectura del `.xlsx` usa `fflate` (ya en `apps/web`, fijado en `0.8.3`, sin dependencias propias) en streaming y el `DOMParser` del navegador, según la decisión previa de esta historia (ver `decisiones.md`, «Ajustes de implementación F-PRE-21»): se descartaron `read-excel-file` y `exceljs`, y el paquete `xlsx` por regla. Topes propios verificados con los bytes realmente descomprimidos (no los declarados) en `lib/importacionCostos.ts`; probados con un zip de 2 MB que descomprime a más de 8 MB. Evidencia: `importacionCostos.test.ts`.
- [x] T018 Evidencia: `supabase/tests/database/importacion_costos_historial.test.sql` (85 pruebas; corre en el job `database` del CI).
- [x] T019 Evidencia: `20270712000100_importacion_costos_e_historial.sql` (`private.calcular_importacion_costos`, `previsualizar_importacion_costos`, modo `excel` de `aplicar_actualizacion_precios`, `listar_historial_precios`).
- [x] T020 Evidencia: `apps/web/src/lib/importacionCostos.ts` y `importacionCostos.test.ts` (lectura de `.xlsx` y CSV, topes, prefijo `'`, modelo y archivo de errores).
- [x] T021 Evidencia: `ImportarLista.tsx` y `HistorialPrecios.tsx`, vistas «Importar lista» e «Historial» de `VistaPreciosCalculados.tsx`.
- [x] T022 Evidencia: `ImportarLista.test.tsx`, `HistorialPrecios.test.tsx` y `VistaPreciosCalculados.test.tsx` (incluyen el cambio de empresa activa); E2E `apps/web/e2e/precio-calculado-importacion.e2e.ts`.
- [x] T023 Desvío: las capturas del manual se rehacen una sola vez al cerrar la épica (fase 4, tarea T026), no en este PR. Evidencia: `docs/precio-calculado.md`, `docs/producto/precio-calculado.md`, `docs/precios-masivos.md`, ayuda de Productos (`catalogo.ts`).
