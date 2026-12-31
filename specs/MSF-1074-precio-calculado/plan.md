# Plan: Precio calculado desde costo y margen (MSF-1074)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historias**: F-PRE-19 (MSF-1075), F-PRE-20 (MSF-1076), F-PRE-21 (MSF-1077). Un PR por historia, en ese orden (cada una requiere la anterior).

## Enfoque

- **Aditivo y sin tocar lectores.** El precio calculado se escribe en `dominio.productos.precio_lista` (D2): los ~40 lectores de precio de MSF-1070 no cambian. Todo producto existente es «a mano» (sin fila) y no cambia nada al desplegar; la reversión funcional es no usar el modo calculado.
- **Un solo cálculo.** `private.calcular_precio_producto(p_producto)` implementa R1 y usa `private.cotizacion_producto` (dólar efectivo) y `private.margen_efectivo` (R2). La ficha, el guardado, el recálculo y la importación lo llaman; el navegador solo muestra lo que devuelve (guardián de Vitest). Es `security definer`, `search_path = ''`; **toda** función nueva de `private` (`calcular_precio_producto`, `margen_efectivo`, `precio_desactualizado`, la huella y auxiliares) lleva `revoke … from public, anon, authenticated`, con un test de catálogo; solo lo invocan RPC públicas ya autorizadas, que verifican la organización de la sesión contra la del producto.
- **Reutilizar F-PRE-10** (D10): `previsualizar_actualizacion_precios` (base `20270228300200`) y `aplicar_actualizacion_precios` (base vigente `20270507470000`, con el remapeo de errores 4xx) ganan alcance por proveedor, el modo `precio_costo` (cambio de costo) y la importación `excel`; conservan clave idempotente, tope 5.000, bandera `precios_masivos` y permiso por tienda. La vista previa devuelve costo y precio hoy/nuevo, modo y motivo de «no se puede calcular».
- **Orden por riesgo:** 1) F-PRE-19 (tablas, cálculo, ficha: sin efecto sobre lo existente), 2) F-PRE-20 (aplicar en masa: único paso que cambia precios reales, con confirmación), 3) F-PRE-21 (importación e historial completo).

## Esquemas (Principio VII; re-verificado en spec, plan y tareas)

Las tres tablas nuevas → `dominio` (dato de negocio). RPC → `public`. Cálculo → `private`. Ninguna va a `public`.

## Modelo (resumen; el DER completo está en la spec)

- `dominio.producto_precio_calculo(producto_id pk, organizacion_id, modo check in ('calculado','mano') default 'mano', descuento_compra_pct numeric(5,2) check (>=0 and <100) default 0, gastos_adicionales numeric(14,2) check (>=0) default 0, margen_pct numeric(7,2) check (between 0 and 1000), costo_usado, dolar_usado, margen_usado, precio_calculado, calculado_en, updated_at)`; FK compuesta a `productos` `on delete cascade`.
- `dominio.categoria_margenes(categoria_id pk, organizacion_id, margen_pct check (between 0 and 1000), updated_at)`; FK compuesta a `categorias` `on delete cascade`.
- `dominio.precio_costo_historial(id, organizacion_id, producto_id, proveedor_id null, campo check in ('costo','precio'), valor_anterior, valor_nuevo, origen check in ('ficha','simulacion','recalculo','excel'), lote_id null, usuario_id, creado_en)`; FK compuestas a `productos` sin borrado (los productos se desactivan, no se borran) y a `organizaciones` `on delete cascade` (el trigger de inmutabilidad permite solo ese borrado); `proveedor_id` y `usuario_id` sin FK dura (el dato se conserva); «Quién» se une a los miembros de la misma organización y, si ya no está, muestra «Usuario eliminado»; índices `(organizacion_id, creado_en desc, id)` y `(organizacion_id, proveedor_id, creado_en desc)`; triggers de inmutabilidad; nombre del proveedor y del producto se unen al leer.
- RLS de las tres: `organizacion_id = (select private.organizacion_id())` y `nivel_seccion('rentabilidad')` ≥ `lectura`; sin política de escritura; `revoke all … from public, anon, authenticated`; `grant select … to authenticated`; `grant … to service_role`; filas en `private.conjuntos_exportacion_total()` (rama rebasada sobre la última versión vigente, trampa T6) y en las columnas de exportación.
- **Margen efectivo** (`private.margen_efectivo(producto)`): producto → categoría más cercana con margen subiendo hasta la raíz (hasta tres niveles, con `private.categoria_rama`) → `null`.
- **Desactualizado** (R4): `private.precio_desactualizado(producto)` compara `precio_lista` con el cálculo de hoy (sin escribir); solo lo usan RPC con `rentabilidad`≥`lectura`.
- **Huella de insumos** para el bloqueo optimista de aplicar: `md5` de (costo, dólar efectivo, margen efectivo, descuento, gastos, `precio_lista`); rige para productos calculados y para los modos con costo, **además** del bloqueo por `updated_at` de F-PRE-10, que se conserva sin cambios en el modo precio y en los productos a mano. Aplicar bloquea `productos` y luego `producto_precio_calculo`, `for update`, en orden de id (mismo orden que guardar la ficha).
- **Invariante** (R7): trigger `before update of precio_lista, moneda` en `productos` (cubre también un cambio de `moneda` solo): si `new.precio_lista is distinct from old.precio_lista` en un producto calculado y no viene del cálculo (marca `precios.calculando` con `set_config(…, true)`, local a la transacción, como `catalogo.sincronizando_proveedores`), rechaza. Cambiar `moneda` de un producto calculado fuera de `guardar_precio_calculo` se rechaza; proveedor o categoría lo marcan «desactualizado». La marca `precios.calculando` es un GUC y cualquier sesión SQL puede fijarla, así que **no es la barrera**: el trigger la acepta solo si además `current_user` es el dueño de las funciones `definer` del cálculo (no `authenticated`, `anon` ni `service_role`), y la barrera real es que `authenticated` no tiene `UPDATE` directo sobre `dominio.productos` (test de catálogo). El test fija la marca desde una sesión `authenticated` y comprueba que sigue sin poder escribir `precio_lista` ni `moneda`, ni directo ni por `actualizar_producto`. Los motivos y errores `22023` son neutros («precio no editable desde acá») para quien no tiene `rentabilidad`, para no revelar el modo. `actualizar_producto` (un solo producto) rechaza con `22023`; los escritores en lote (F-PRE-10, importación masiva de productos) **saltean la fila con motivo** y siguen; un inventario de todos los escritores es la primera tarea.
- **Eventos de actividad** (`precio.calculo_guardado`, `categoria.margen_guardado`; `precios.actualizacion_masiva` ya existe) y su seed en `registro_inalterable.test.sql` viajan en la migración de cada RPC; sin importes de costo.

## RPC (todas `security definer` salvo indicación, `search_path = ''`, `revoke … from public, anon`, `grant execute … to authenticated`)

| RPC | Historia | Exige |
|---|---|---|
| `previsualizar_precio_producto(p_producto, p_parametros)` — definer, `search_path = ''`; verifica la organización del producto y acota `p_parametros`; en el alta usa parámetros explícitos sin id; la ficha la llama con debounce y cancela la petición anterior; recalcula sin escribir | F-PRE-19 | `rentabilidad`≥`lectura`, `productos`≥`lectura` |
| `guardar_precio_calculo`, extensión de `crear_producto`/`actualizar_producto` | F-PRE-19 | `rentabilidad`=`edicion` para parámetros y costo; `productos`=`edicion` para el precio |
| `guardar_margen_categoria(p_categoria, p_margen)`, `listar_margenes_categoria()` | F-PRE-19 | `rentabilidad`=`edicion` / ≥`lectura` |
| `previsualizar_actualizacion_precios` y `aplicar_actualizacion_precios` extendidas | F-PRE-20, F-PRE-21 | Modo `precio`: como hoy (`productos`=`edicion`, costo y modo en `null`, calculados salteados). Modos con costo, simulación, recálculo e importación: `rentabilidad`≥`lectura` para ver y `rentabilidad`=`edicion` + `productos`=`edicion` en todas las tiendas para aplicar |
| `previsualizar_importacion_costos(p_filas jsonb)` — sin escritura; valida arreglo de objetos, ≤ 5.000 filas, ≤ 2 MB y largo por texto | F-PRE-21 | `rentabilidad`≥`lectura` |
| `listar_historial_precios(p_proveedor, p_busqueda, p_cursor)` — por tandas; comodines escapados, largo máximo, cursor tipado (timestamp, uuid) | F-PRE-21 | `rentabilidad`≥`lectura` |

Errores de negocio: `42501`, `22023` (dato inválido), `40001` (conflicto), `54000` (tope), `55000` (bandera), `PT404`.

## Migraciones (numeración por encima de la máxima de `origin/dokploy`, hoy `20270617000200`; se re-verifica y renumera al implementar cada historia)

| Migración | Historia | Contenido (reversión en el encabezado) |
|---|---|---|
| `20270618000050_productos_sin_update_directo_de_precio.sql` | F-PRE-19 | `revoke update (precio_lista, moneda)` y `revoke insert (precio_lista, moneda) on dominio.productos from authenticated` (hoy existen los grants por columna de `20261017120100:176` y `:178`, que dejan escribir esas columnas por PostgREST con solo la RLS; el alta pasa por `crear_producto`). Los escritores legítimos son RPC `security definer` (`crear_producto`, `actualizar_producto`, F-PRE-10, importación); T000 verifica que el navegador no escribe esas columnas directo (la ficha usa la RPC). Reversión: `grant update (moneda, precio_lista)` y `grant insert (moneda, precio_lista) on dominio.productos to authenticated` |
| `20270618000100_producto_precio_calculo.sql` | F-PRE-19 | Tabla, RLS, grants, exportación (copia la lista vigente de `conjuntos_exportacion_total()` y suma solo sus filas); `private.margen_efectivo`, `private.calcular_precio_producto`; invariante de `precio_lista` |
| `20270618000200_categoria_margenes.sql` | F-PRE-19 | Tabla, RLS, grants, exportación; `guardar_margen_categoria`, `listar_margenes_categoria` y su evento |
| `20270618000300_precio_costo_historial.sql` | F-PRE-19 | Tabla append-only, RLS, grants, exportación; escritura desde las RPC |
| `20270618000400_ficha_precio_calculado.sql` | F-PRE-19 | `previsualizar_precio_producto`, `guardar_precio_calculo`, extensión de `crear/actualizar_producto` y evento |
| `20270619000100_recalculo_y_simulacion.sql` | F-PRE-20 | Extensión de `previsualizar/aplicar_actualizacion_precios`: alcance por proveedor, respeto del modo, huella, historial con origen y lote |
| `20270620000100_importacion_costos_e_historial.sql` | F-PRE-21 | `previsualizar_importacion_costos`, `listar_historial_precios` y el origen `excel` en aplicar |

## Reversión

Cada migración lleva la suya en el encabezado. Orden: quitar el trigger de `productos`, luego las funciones y las tablas. Revertir `precio_costo_historial` pierde su historial (exportar antes). Los productos calculados conservan su último `precio_lista` y quedan a mano de hecho.

## Pruebas por riesgo

- **pgTAP (TDD primero):** cálculo y R1–R7; los tres `CA`; dos organizaciones; con y sin `rentabilidad`; `anon`; orden de bloqueo y carrera ficha↔recálculo; huella; idempotencia; fila huérfana; invariante de `precio_lista` en `actualizar_producto` y F-PRE-10.
- **Vitest:** la tarjeta en ficha y en alta (tests separados), el caso «marcar de nuevo conserva el último precio», «0 %» y «No se puede calcular» en la vista previa, guardián «el navegador no repite la fórmula» (SC-003), ficha, `PreciosCalculados`, importación (lectura del archivo, topes, fórmulas como valor), historial, cambio de empresa activa en cada pantalla.
- **E2E (Playwright):** ficha con cálculo → guardar → simular y aplicar con un producto a mano intacto → importar un Excel con una fila inválida → historial con origen y usuario.

## Dependencia nueva

Lectura de `.xlsx` en el navegador: una librería de solo lectura en `apps/web` (el paquete `xlsx` de npm está congelado con CVE conocidos: se evalúan `exceljs` o `read-excel-file`), con tope de hojas y de celdas antes de recorrer (un zip comprimido de 2 MB no acota lo descomprimido), revisada con `supply-chain-security` antes de añadirla (T-primera de F-PRE-21). Si se rechaza, la importación acepta solo el CSV de F-PRE-10 y se anota como desvío.

## Excepciones y riesgos declarados

- La vista previa de aplicar no usa carga infinita (ver spec); el historial sí.
- El «desactualizado» recorre productos calculados: se acota al alcance elegido y al tope de 5.000; un índice parcial en `producto_precio_calculo(organizacion_id) where modo = 'calculado'`.
- Documentación: `docs/precio-calculado.md` (nueva), `docs/precios.md`, `docs/precios-masivos.md` (ruta nueva), ayuda del manual, capturas y `docs/roadmap-template.md` al cierre.
