---
owner: tecnico
sources:
  - specs/MSF-1074-precio-calculado
  - supabase/migrations/20270709000100_categoria_margenes.sql
  - supabase/migrations/20270709000200_producto_precio_calculo.sql
  - supabase/migrations/20270709000300_precio_costo_historial.sql
  - supabase/migrations/20270709000400_ficha_precio_calculado.sql
  - apps/web/src/lib/precioCalculado.ts
  - apps/web/src/hooks/useVistaPreviaPrecio.ts
  - apps/web/src/components/precios/PrecioCostoBloque.tsx
  - apps/web/src/components/productos/VistaPreciosCalculados.tsx
---

# Precio calculado desde costo y margen (MSF-1074)

Épica con tres historias: **F-PRE-19** (costo, margen y precio calculado en la ficha, entregada), F-PRE-20 (recálculo y simulación) y F-PRE-21 (importar la lista del proveedor e historial). Spec, plan, tareas y decisiones: `specs/MSF-1074-precio-calculado/`. Manual de usuario: [`producto/precio-calculado.md`](./producto/precio-calculado.md).

## Modelo (Principio VII)

| Objeto | Esquema | Naturaleza |
|---|---|---|
| `producto_precio_calculo` (modo, descuento, gastos, margen propio y snapshot del último cálculo) | `dominio` | dato de negocio |
| `categoria_margenes` (margen de una categoría; lo heredan sus subcategorías hasta tres niveles) | `dominio` | dato de negocio |
| `precio_costo_historial` (costo y precio con origen y usuario, append-only) | `dominio` | dato de negocio |
| `private.calcular_precio_producto`, `private.margen_efectivo`, `private.dolar_efectivo_proveedor`, `private.param_numerico` | `private` | cálculo, sin datos; sin `execute` para `authenticated` |
| RPC `previsualizar_precio_producto`, `guardar_precio_calculo`, `guardar_margen_categoria`, `listar_margenes_categoria` y `p_calculo` en `crear_producto` / `actualizar_producto` | `public` | superficie de ejecución |

Historial: lo escribe `guardar_precio_calculo` (costo y precio, con origen `ficha` y el usuario); el alta deja siempre su fila de precio con anterior nulo. Los cambios de costo por otros caminos (ficha de un producto a mano sin cálculo, precios masivos, importación CSV) no entran en este historial hasta F-PRE-20 y F-PRE-21; el costo ya tiene su propio historial (`producto_costos_historial`).

Las tres tablas tienen RLS por organización y por `rentabilidad`≥`lectura`, sin política de escritura (solo escriben las RPC `security definer`), `anon` sin privilegios, `grant … to service_role` y alta en la exportación total. Sin fila de cálculo un producto está **a mano** (todos los existentes al desplegar: no cambia ningún precio).

## Cálculo (R1)

`precio = (costo × dólar × (1 − descuento/100) + gastos) × (1 + margen/100)`. El dólar es el efectivo del proveedor (MSF-1070) si el costo está en USD y 1 si está en pesos; los gastos son pesos. Se guarda en la moneda del producto con 2 decimales. **Vive solo en `private.calcular_precio_producto`**: el navegador muestra lo que devuelve `previsualizar_precio_producto` (guardián de Vitest en `lib/precioCalculado.test.ts`). Un resultado no positivo o que desborda `numeric(14,2)` es «no se puede calcular» y no se guarda. Margen efectivo (R2): el del producto, si no el de la categoría más cercana con margen subiendo hasta la raíz.

## Invariante de `precio_lista` (R7)

En un producto calculado `precio_lista` y `moneda` solo los escribe `public.guardar_precio_calculo`. El trigger `productos_invariante_precio_calculado` rechaza (`22023`) cualquier otro cambio salvo que la marca `precios.calculando` esté fijada **y** quien escribe sea el dueño de las funciones `definer` (`authenticated` no lo es). La marca por sí sola no es la barrera. Inventario de escritores de `precio_lista` y qué hace cada uno con un producto calculado:

| Escritor | Comportamiento |
|---|---|
| `actualizar_producto` (un solo producto) | `22023`: «Precio calculado: cambiá el costo o el margen» (con `rentabilidad`) o «El precio de este producto no se puede editar desde acá» (sin ella); con `p_calculo` guarda el cálculo en la misma transacción |
| `crear_producto` | Con `p_calculo` el precio del alta sale del cálculo del servidor |
| `aplicar_actualizacion_precios` (F-PRE-10, modo precio) | La vista previa deja el precio de lista sin cambio con el motivo en `omitido`, que la pantalla muestra como «Sin cambio: …»; el costo sí cambia; las demás filas siguen |
| `private.aplicar_fila_importacion_productos` (importación masiva) | No pisa el precio de lista de un calculado y la fila lo dice: «Producto actualizado (su precio es calculado: no se cambió)» |

Decisión de implementación: `actualizar_producto` y `crear_producto` son `security invoker`, así que no se revocó el `UPDATE`/`INSERT` por columna de `authenticated` (el plan lo preveía con la migración `…050`); la barrera es el trigger (solo el dueño de las funciones `definer` puede escribir un calculado) más que `authenticated` no tiene privilegios de escritura sobre las tablas de cálculo. Ver `decisiones.md`.

## Permisos

Costo, descuento, gastos, margen, snapshot e historial exigen `rentabilidad` (hoy solo Administrador). Guardar el cálculo exige `rentabilidad`=`edicion` y `productos`=`edicion`. Una persona sin `rentabilidad` ve el precio pero no la tarjeta de cálculo.

## Pantallas

- **Ficha y alta de producto** (`PrecioCostoBloque`): «Prefiero poner el precio yo» (a mano), «Costo original», «Descuento de compra (%)», «Gastos adicionales ($)», «Margen de rentabilidad (%)» y «Precio de venta (sin IVA)» con su detalle, calculado por el servidor con espera y cancelando la petición anterior. Por defecto un producto nuevo queda **a mano** (la casilla marcada): el precio calculado es una elección.
- **Precios calculados** (cuarta vista del listado de Productos, con `rentabilidad`≥`lectura`): «Margen por categoría» y «Simular un aumento o una baja de costos» (F-PRE-20). Guardar un margen no cambia ningún precio. Es una pantalla de la organización: al cambiar de empresa activa se recarga y se descarta lo escrito.

## Simulación y recálculo (F-PRE-20)

Vista «Precios calculados» → «Simular un aumento o una baja de costos». Usa las mismas RPC de F-PRE-10 en un modo nuevo, `simulacion`
(migración `20270711000100_recalculo_y_simulacion.sql`); el cálculo sale de `private.calcular_simulacion_precios`, que llama al único
`private.calcular_precio_producto`.

- **Parámetros:** `alcance` (`todos`, `proveedor` o `categoria` con su rama) + `alcance_id` y `cambio_costo_pct` (> −100). Tope de 5.000 productos (`54000`).
- **Productos calculados:** el costo nuevo se recalcula con margen, dólar, descuento y gastos vigentes. Si no se puede (sin margen, sin cotización, precio no positivo), la fila trae `no_calculable` con el motivo, no se aplica y no frena al resto (no usa `error`, que sí frena el lote).
- **Productos a mano (R3):** cambian el costo; su precio no. Un producto sin costo no entra.
- **0 %:** solo los calculados desactualizados (recálculo, R4); es la única forma de publicar un cambio de dólar o de margen de categoría.
- **Aplicar:** todo o nada, clave idempotente. Además del `updated_at` de F-PRE-10 (`PT412`), cada calculado lleva una huella de sus insumos (costo, dólar, margen, descuento, gastos y precio de lista): si cambió desde la vista previa, `40001` sin aplicar nada. Bloquea `productos` y luego `producto_precio_calculo` (mismo orden que guardar la ficha), actualiza el snapshot y escribe en `precio_costo_historial` una fila de costo y otra de precio por producto con cambio real, con origen `simulacion` (o `recalculo` si es 0 %), el lote y quién aplicó.
- **Permisos:** vista previa con `rentabilidad`≥`lectura`; aplicar con `rentabilidad`=`edicion`, `productos`=`edicion` en todas las tiendas y la bandera `precios_masivos`. El evento `precios.actualizacion_masiva` no lleva importes.
- **Empresa activa:** es de la organización; al cambiarla se descarta la simulación y se cierra el diálogo de confirmación con aviso.
- Pruebas: pgTAP `recalculo_simulacion.test.sql`; Vitest `SimulacionPrecios.test.tsx` y `VistaPreciosCalculados.test.tsx`.

## Reversión

Cada migración lleva la suya en el encabezado. Orden: quitar el trigger de `productos`, luego funciones y tablas. Revertir `precio_costo_historial` pierde su historial (exportar antes).
