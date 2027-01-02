# Marcas de F-PRE-31 (margen mínimo, MSF-1089)

PR #1381, rama `epic/MSF-1087-margen-minimo`. Sin Docker ni dependencias en el nodo de trabajo: los pgTAP, los Vitest y el E2E no se corrieron localmente; los valida el CI.

- [x] T011 pgTAP `supabase/tests/database/margen_minimo.test.sql` (columnas y grants, núcleo, RPC de aviso, eventos por cada camino de escritura, casos de borde, SR-006, lectura de Actividad, exportación, catálogo SC-015, rendimiento con 50.000 productos) y firmas nuevas en `registro_inalterable.test.sql`. `aplicar_actualizacion_precios` se mide por tanda de 200 (lo único que la pantalla envía) con 50.000 productos en la organización; ver medición abajo y commit 38d6fd045.
- [x] T012 Migraciones `20270706000000_margen_minimo.sql` (columnas, grants, `tocar_precios_empresa`, exportación total, tipos de evento), `…000100_margen_minimo_calculo.sql` (`margen_calculo`, `evaluar_margen`, `margen_de_sesion`, triggers diferidos) y `…000200_margen_minimo_actividad.sql` (D31).
- [x] T013 `…000300_margen_minimo_rpc.sql`: las cinco RPC de D28 y los dos triggers de `productos`.
- [x] T014 `…000400_margen_minimo_previa.sql`: `previsualizar_margen_minimo`, `_regla` y `_precio_propio` (D32) y `bajo_minimo` en la vista previa masiva.
- [x] T015 Firmas literales actualizadas en los pgTAP existentes, `exportacion_total.test.sql` y `docs/exportacion-total.md`; `registro_inalterable.test.sql`.
- [x] T016 Vitest de `productos.ts`, `margenMinimo.ts` y `duplicarProducto.ts` (incluye el aviso al borrar el costo).
- [x] T017 `productos.ts`, `duplicarProducto.ts`, llamadores de las cinco RPC, `MargenMinimoProducto` y `ReglaPrecioEmpresa`.
- [x] T018 Diálogo «Queda bajo el margen mínimo», avisos de regla, masivo y precio propio, etiquetas de Actividad.
- [x] T019 Vitest del diálogo, los campos y el cambio de empresa activa; pgTAP `margen_minimo.test.sql` (eventos por camino, casos de borde, SR-006 y rendimiento con 50.000 productos). Desvío: los pgTAP y el E2E no se corrieron localmente (sin Docker); los ejecuta el CI.
- [x] T020 `docs/proteccion-margen.md`, `docs/precios.md` (sección «Margen mínimo»), `docs/actividad.md`, ayuda, notas de manual, inventario y DER. Capturas de la ficha de producto y de «Precios y moneda» rehechas con `pnpm docs:capturas`; ver commit 38d6fd045.

Medición cerrada (commit 38d6fd045; stack local aislado con migraciones de la rama, dataset demo y `analyze` tras sembrar; el CI es unas 4 a 7 veces más lento que local):

- `aplicar_actualizacion_precios` modo `costo`, tanda de 200 productos calculados, con más de 50.000 productos en la organización, el mínimo de margen fijado para que los 200 queden bajo el mínimo (evento de lote escrito) y `set local statement_timeout = '8s'` del rol `authenticated`: **0,90 s** (0,76 s sin el evento). En el CI, a 4 o 7 veces, entre 3,6 y 6,3 s: entra en los 8 s. Lo cubre el pgTAP `recalculo_simulacion.test.sql` (la tanda de «Cerca» ya escribe el evento).
- `private.registrar_bajo_minimo_lote` por cantidad de productos con mínimo, en local: 200 ids 0,03 s; 1.500 ids 0,14 s; 5.000 ids 0,45 s; 50.000 ids 5,1 s (≈ 35 s en el CI, que es el tramo que mide `margen_minimo.test.sql`). Escala lineal y el tope por llamada es 200 (1.500 en la vista previa, que no lo llama), así que nunca corre sobre 50.000 ids dentro de una aplicación: no hace falta optimizarlo ni hay migración.
- Los modos `porcentaje` y `planilla` (F-PRE-10) quedan como estaban (tope de 5.000 por llamada, sin cambio de esta épica): el registro del lote sobre 5.000 ids cuesta 0,45 s local.
