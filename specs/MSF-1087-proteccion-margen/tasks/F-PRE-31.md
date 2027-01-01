# Marcas de F-PRE-31 (margen mínimo, MSF-1089)

PR #1381, rama `epic/MSF-1087-margen-minimo`. Sin Docker ni dependencias en el nodo de trabajo: los pgTAP, los Vitest y el E2E no se corrieron localmente; los valida el CI.

- [x] T011 pgTAP `supabase/tests/database/margen_minimo.test.sql` (columnas y grants, núcleo, RPC de aviso, eventos por cada camino de escritura, casos de borde, SR-006, lectura de Actividad, exportación, catálogo SC-015, rendimiento con 50.000 productos) y firmas nuevas en `registro_inalterable.test.sql`. Desvío: `aplicar_actualizacion_precios` completo no se mide con 50.000 productos (recorre los productos uno por uno y arma la vista previa completa; no se afirma su costo); se mide `guardar_regla_precio_empresa` completo y el evento de lote de la edición masiva; ver plan.
- [x] T012 Migraciones `20270706000000_margen_minimo.sql` (columnas, grants, `tocar_precios_empresa`, exportación total, tipos de evento), `…000100_margen_minimo_calculo.sql` (`margen_calculo`, `evaluar_margen`, `margen_de_sesion`, triggers diferidos) y `…000200_margen_minimo_actividad.sql` (D31).
- [x] T013 `…000300_margen_minimo_rpc.sql`: las cinco RPC de D28 y los dos triggers de `productos`.
- [x] T014 `…000400_margen_minimo_previa.sql`: `previsualizar_margen_minimo`, `_regla` y `_precio_propio` (D32) y `bajo_minimo` en la vista previa masiva.
- [x] T015 Firmas literales actualizadas en los pgTAP existentes, `exportacion_total.test.sql` y `docs/exportacion-total.md`; `registro_inalterable.test.sql`.
- [x] T016 Vitest de `productos.ts`, `margenMinimo.ts` y `duplicarProducto.ts` (incluye el aviso al borrar el costo).
- [x] T017 `productos.ts`, `duplicarProducto.ts`, llamadores de las cinco RPC, `MargenMinimoProducto` y `ReglaPrecioEmpresa`.
- [x] T018 Diálogo «Queda bajo el margen mínimo», avisos de regla, masivo y precio propio, etiquetas de Actividad.
- [x] T019 Vitest del diálogo, los campos y el cambio de empresa activa; pgTAP `margen_minimo.test.sql` (eventos por camino, casos de borde, SR-006 y rendimiento con 50.000 productos). Desvío: los pgTAP y el E2E no se corrieron localmente (sin Docker); los ejecuta el CI.
- [x] T020 `docs/proteccion-margen.md`, `docs/precios.md` (sección «Margen mínimo»), `docs/actividad.md`, ayuda, notas de manual, inventario y DER. Desvío: las capturas del manual (`pnpm docs:capturas`) de la ficha de producto y de «Precios y moneda» no se rehicieron por falta de stack local con dataset demo; ver seguimiento.

Seguimiento: medir `aplicar_actualizacion_precios` completo con 50.000 productos en el CI (pgTAP de rendimiento de F-PRE-32 o de la edición masiva de la épica MSF-1087), sin tope asumido hasta tener la medición; y, con esa medición a la vista, optimizar `private.registrar_bajo_minimo_lote` (≈ 35 s con 50.000 productos en el CI) si hace falta.
Seguimiento: rehacer las capturas de `docs/producto/img/` de la ficha de producto y de «Precios y moneda» cuando haya stack local con dataset demo (misma deuda que F-PRE-30).
