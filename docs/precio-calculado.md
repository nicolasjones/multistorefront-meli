---
owner: tecnico
sources:
  - specs/MSF-1074-precio-calculado
  - supabase/migrations/20270709000100_categoria_margenes.sql
  - supabase/migrations/20270709000200_producto_precio_calculo.sql
  - supabase/migrations/20270709000300_precio_costo_historial.sql
  - supabase/migrations/20270709000400_ficha_precio_calculado.sql
  - supabase/migrations/20270710000100_recalculo_y_simulacion.sql
  - apps/web/src/lib/recalculoPrecios.ts
  - apps/web/src/components/productos/SimularCostos.tsx
  - apps/web/src/lib/precioCalculado.ts
  - apps/web/src/hooks/useVistaPreviaPrecio.ts
  - apps/web/src/components/precios/PrecioCostoBloque.tsx
  - apps/web/src/components/productos/VistaPreciosCalculados.tsx
---

# Precio calculado desde costo y margen (MSF-1074)

Épica con tres historias: **F-PRE-19** (costo, margen y precio calculado en la ficha, entregada), **F-PRE-20** (recálculo y simulación, entregada) y F-PRE-21 (importar la lista del proveedor e historial). Spec, plan, tareas y decisiones: `specs/MSF-1074-precio-calculado/`. Manual de usuario: [`producto/precio-calculado.md`](./producto/precio-calculado.md).

## Modelo (Principio VII)

| Objeto | Esquema | Naturaleza |
|---|---|---|
| `producto_precio_calculo` (modo, descuento, gastos, margen propio y snapshot del último cálculo) | `dominio` | dato de negocio |
| `categoria_margenes` (margen de una categoría; lo heredan sus subcategorías hasta tres niveles) | `dominio` | dato de negocio |
| `precio_costo_historial` (costo y precio con origen y usuario, append-only) | `dominio` | dato de negocio |
| `private.calcular_precio_producto`, `private.margen_efectivo`, `private.dolar_efectivo_proveedor`, `private.param_numerico` | `private` | cálculo, sin datos; sin `execute` para `authenticated` |
| `private.precio_desactualizado`, `private.huella_precio_insumos`, `private.calcular_actualizacion_costos` (F-PRE-20) | `private` | cálculo de solo lectura, sin `execute` para `authenticated` |
| RPC `previsualizar_precio_producto`, `guardar_precio_calculo`, `guardar_margen_categoria`, `listar_margenes_categoria` y `p_calculo` en `crear_producto` / `actualizar_producto` | `public` | superficie de ejecución |

Historial: lo escribe `guardar_precio_calculo` (costo y precio, con origen `ficha` y el usuario) y, desde F-PRE-20, `aplicar_actualizacion_precios` en el modo `costo` (origen `simulacion`, o `recalculo` con 0 %, y el lote); el alta deja siempre su fila de precio con anterior nulo. Los cambios de costo por otros caminos (ficha de un producto a mano sin cálculo, precios masivos, importación CSV) no entran en este historial (F-PRE-21 suma el origen `excel`); el costo ya tiene su propio historial (`producto_costos_historial`).

Las tres tablas tienen RLS por organización y por `rentabilidad`≥`lectura`, sin política de escritura (solo escriben las RPC `security definer`), `anon` sin privilegios, `grant … to service_role` y alta en la exportación total. Sin fila de cálculo un producto está **a mano** (todos los existentes al desplegar: no cambia ningún precio).

## Cálculo (R1)

`precio = (costo × dólar × (1 − descuento/100) + gastos) × (1 + margen/100)`. El dólar es el efectivo del proveedor (MSF-1070) si el costo está en USD y 1 si está en pesos; los gastos son pesos. Se guarda en la moneda del producto con 2 decimales. **Vive solo en `private.calcular_precio_producto`**: el navegador muestra lo que devuelve `previsualizar_precio_producto` (guardián de Vitest en `lib/precioCalculado.test.ts`). Un resultado no positivo o que desborda `numeric(14,2)` es «no se puede calcular» y no se guarda. Margen efectivo (R2): el del producto, si no el de la categoría más cercana con margen subiendo hasta la raíz.

## Invariante de `precio_lista` (R7)

En un producto calculado `precio_lista` y `moneda` solo los escriben `public.guardar_precio_calculo` (la ficha) y, desde F-PRE-20, `public.aplicar_actualizacion_precios` en el modo `costo` (simular y recalcular), que recalcula el precio en el servidor y lo escribe con la marca `precios.calculando`. El trigger `productos_invariante_precio_calculado` rechaza (`22023`) cualquier otro cambio salvo que la marca `precios.calculando` esté fijada **y** quien escribe sea el dueño de las funciones `definer` (`authenticated` no lo es). La marca por sí sola no es la barrera. Inventario de escritores de `precio_lista` y qué hace cada uno con un producto calculado:

| Escritor | Comportamiento |
|---|---|
| `actualizar_producto` (un solo producto) | `22023`: «Precio calculado: cambiá el costo o el margen» (con `rentabilidad`) o «El precio de este producto no se puede editar desde acá» (sin ella); con `p_calculo` guarda el cálculo en la misma transacción |
| `crear_producto` | Con `p_calculo` el precio del alta sale del cálculo del servidor |
| `aplicar_actualizacion_precios` (F-PRE-20, modo `costo`) | Único otro escritor del `precio_lista` de un calculado: lo recalcula con `calcular_precio_producto`, exige que coincida con lo revisado y lo escribe con la marca `precios.calculando`; quien llama es `authenticated`, pero la función es `definer` (la barrera es marca + dueño de la función) |
| `aplicar_actualizacion_precios` (F-PRE-10, modo precio) | La vista previa deja el precio de lista sin cambio con el motivo en `omitido`, que la pantalla muestra como «Sin cambio: …»; el costo sí cambia; las demás filas siguen |
| `private.aplicar_fila_importacion_productos` (importación masiva) | No pisa el precio de lista de un calculado y la fila lo dice: «Producto actualizado (su precio es calculado: no se cambió)» |

Decisión de implementación: `actualizar_producto` y `crear_producto` son `security invoker`, así que no se revocó el `UPDATE`/`INSERT` por columna de `authenticated` (el plan lo preveía con la migración `…050`); la barrera es el trigger (solo el dueño de las funciones `definer` puede escribir un calculado) más que `authenticated` no tiene privilegios de escritura sobre las tablas de cálculo. Ver `decisiones.md`.

## Permisos

Costo, descuento, gastos, margen, snapshot e historial exigen `rentabilidad` (hoy solo Administrador). Guardar el cálculo exige `rentabilidad`=`edicion` y `productos`=`edicion`. Una persona sin `rentabilidad` ve el precio pero no la tarjeta de cálculo.

## Pantallas

- **Ficha y alta de producto** (`PrecioCostoBloque`): «Prefiero poner el precio yo» (a mano), «Costo original», «Descuento de compra (%)», «Gastos adicionales ($)», «Margen de rentabilidad (%)» y «Precio de venta (sin IVA)» con su detalle, calculado por el servidor con espera y cancelando la petición anterior. Por defecto un producto nuevo queda **a mano** (la casilla marcada): el precio calculado es una elección.
- **Precios calculados** (cuarta vista del listado de Productos, con `rentabilidad`≥`lectura`), con dos vistas: «Márgenes» (margen por categoría; guardar un margen no cambia ningún precio) y «Simular aumento» (F-PRE-20, abajo). Es una pantalla de la organización: al cambiar de empresa activa se recarga, se descarta la simulación y se cierra el diálogo de confirmación con un aviso.

## Recálculo y simulación (F-PRE-20)

Extiende «Actualizar precios» (F-PRE-10) con el modo **`costo`**; no hay otro motor (D10). Parámetros: `porcentaje` (cambio del costo; negativo baja; **0 = recalcular los «desactualizados»**) y, como máximo, uno de `proveedor` o `categoria` (la categoría incluye sus descendientes hasta el tercer nivel). Solo productos activos con costo; tope de 1.500 productos en la vista previa y de 200 por llamada al aplicar (`54000`, verificado antes de calcular; aplicar cuesta unos 5 ms por producto por los disparadores de `productos` y el rol `authenticated` corta a los 8 s). Un parámetro `ids` (hasta 200 uuid) limita el alcance a una tanda; la pantalla aplica en tandas secuenciales con una clave por tanda.

- **Vista previa** (`previsualizar_actualizacion_precios('costo', …)`, solo lectura): por producto, costo y precio de hoy y nuevos, proveedor, modo (`calculado` o `mano`), `huella` de los insumos y, si el cálculo no sale, `no_calculable` con el motivo (la fila no se aplica y no frena al resto). El precio nuevo de un producto **a mano es el de hoy**: solo cambia su costo (R3). Exige `rentabilidad`≥`lectura` además del permiso de F-PRE-10 (`productos` en edición en todas las tiendas y bandera `precios_masivos`).
- **Aplicar** (`aplicar_actualizacion_precios('costo', …)`): exige `rentabilidad`=`edicion`. Recalcula en el servidor, bloquea `productos` y después `producto_precio_calculo` en orden de id (el mismo orden que guardar la ficha) y rechaza esa llamada con `PT412` (el `40001` de la spec; es el código de conflicto que ya usa F-PRE-10) si cambió el `updated_at` **o** la huella (costo, dólar efectivo, margen efectivo, descuento, gastos o precio) de cualquier producto desde la vista previa. Escribe el costo, el precio de los calculados con la marca `precios.calculando`, el snapshot del cálculo y el historial (`precio_costo_historial`: una fila de costo y una de precio por producto con cambio real, con origen `simulacion` o `recalculo`, el lote y el usuario). Los modos `porcentaje` y `planilla` siguen como estaban (bloqueo solo por `updated_at`). Cada llamada aplica hasta 200 productos (todo o nada) y es un lote con su evento de Actividad (y su evento de margen mínimo por empresa); con más productos la pantalla aplica en tandas y una falla deja aplicadas las anteriores (lo informa).
- **Desactualizado** (R4): `private.precio_desactualizado` compara el precio guardado con el del cálculo de hoy (un calculado que ya no se puede calcular también cuenta). Como el precio se guarda en la moneda del producto, en dólares solo depende del dólar si hay gastos en pesos; en pesos depende de costo y margen.
- **Lote**: `dominio.actualizaciones_precio.modo` admite `costo`; el resumen guarda el origen, el tipo de alcance y el porcentaje, sin importes de costo ni ids. La Actividad es `precios.actualizacion_masiva` con un detalle sin importes.

## Reversión

Cada migración lleva la suya en el encabezado. Orden: quitar el trigger de `productos`, luego funciones y tablas. Revertir `precio_costo_historial` pierde su historial (exportar antes).
