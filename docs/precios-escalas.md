---
owner: tecnico
sources:
  - apps/web/src/lib/escalas.ts
  - apps/web/src/lib/tiendaPreciosCliente.ts
---

# Escalas de precio por cantidad y tipo de cliente (F-PRE-15 · MSF-220)

> **Reemplazado por F-PRE-27 (MSF-1134).** Los precios fijos x5/x10/x50 por tipo de cliente quedaron **congelados** (`dominio.producto_precios_escala` ya no se escribe ni se lee para cobrar) y se convirtieron en **descuentos por cantidad** de cada producto, que rigen para todos los clientes por la cantidad de la línea. Lo vigente está en [Precios · Escalas por cantidad en cada producto](precios.md). Este documento conserva el modelo anterior como referencia de lo que se convirtió; donde contradiga a `precios.md`, manda `precios.md`.

- **Esquema** (Principio VII): `dominio.producto_precios_escala` es un dato de negocio del producto → `dominio`. La RPC `public.guardar_precios_escala` es superficie de ejecución en `public` y no guarda datos; `private.precio_para` es una función de cálculo en `private`. Migraciones aditivas `20261022150000` y `20261022150100`; la reversión está en el encabezado de cada una.
- **Modelo**: x1 es el **precio de lista** del producto (no se duplica); la tabla guarda solo x5, x10 y x50, sin IVA y en la moneda del producto. `precio` nulo = «escala sin precio cargado»: como la tabla no tiene `DELETE`, así se quitaba una escala (tabla congelada desde F-PRE-27: ver el aviso del comienzo).
- **Permisos**: lectura con `productos` ≥ lectura, escritura con `productos` = edición (RLS por organización, FK compuesta `(producto_id, organizacion_id)`). `anon` sin privilegios; la RPC lleva `revoke … from public, anon` y `grant execute … to authenticated`.
- **`public.guardar_precios_escala(producto, x5, x10, x50)`**: desde F-PRE-27 convierte cada precio no nulo en una escala por cantidad propia del producto (un nulo no toca nada) y deja el evento `producto_escalas.guardado` solo ante un cambio real; antes guardaba las tres escalas de una vez (nulo = sin precio) con el evento `producto.precio_actualizado`. Errores: `42501` sin permiso, producto inexistente o ajeno («no existe», ver [errores de negocio](errores-negocio-postgrest.md)), `23514` precio negativo o con más de 2 decimales, `22003` importe demasiado grande.

## Contrato `private.precio_para(producto, empresa, escala default 'x1')`

Devuelve `escala_usada`, `neto`, `alicuota_id`, `alicuota_nombre`, `alicuota_porcentaje`, `alicuota_exenta` y `final`:

1. Parte del precio de la escala pedida; si esa escala no tiene precio cargado usa el de lista y `escala_usada = 'x1'`.
2. Lo convierte a pesos (`private.a_pesos`), aplica la regla de la empresa (`private.aplicar_regla_precio`) y el IVA (`private.aplicar_iva`): las mismas fórmulas únicas de F-PRE-01/07/12.
3. Una escala fuera de `x1/x5/x10/x50` da `22023` con mensaje claro, no un precio. Producto o empresa ajenos no devuelven filas; USD sin cotización devuelve `neto` nulo.
4. Como `precios_empresa_neto`, devuelve filas solo con la sección `empresas` (sin ver la regla el cálculo parecería «Igual al central»).

## Contrato con Clientes y proveedores: `tipos_cliente.escala_precio`

`precio_para` **no consulta `tipos_cliente`**: quien necesita el precio (Ventas, cuenta web) lee `tipos_cliente.escala_precio` (texto, p. ej. `x5` para «Mayorista») y se lo pasa. La pantalla Tipos de cliente es de Clientes y proveedores. Mientras la tabla no exista, el contrato se prueba con un tipo simulado (`supabase/tests/database/precios_escala.test.sql`) y `escalaDeTipoCliente` (`apps/web/src/lib/escalas.ts`) hace el mapeo: sin escala = `x1`, valor inválido = error.

La selección de escala por **cantidad** de la línea la resolvió F-PRE-27: rige la de mayores unidades alcanzada, para todos los clientes. Por eso el texto del prototipo «Mayorista usa la escala según la cantidad» se adapta a «cada tipo de cliente usa su escala».

## Formulario de producto

- La tarjeta **«Precios por escala · sin IVA»** (`components/precios/EscalasPrecio.tsx`) ya no existe: la reemplaza la tarjeta **«Descuentos por cantidad»** (`components/productos/EscalasCantidad.tsx`), que solo aparece en un producto ya creado, con concepto, desde unidades, descuento y precio c/u. Ya no hay «Reintentar precios por escala».
- `docs/schema.html` no se regeneró: necesita el Supabase local corriendo y expone `public`; la tabla de `dominio` queda documentada en la migración `20261022150000`. La guía general es [Precios](precios.md).

## Precios de la tienda según el tipo de cliente (F-CLI-07, MSF-432)

La tienda pública muestra a un cliente con **cuenta web activa** los precios de su tipo (spec `20261024-051500-cuenta-web-del-cliente`, US3):

- **Base**: `private.precio_final_publico_escala(producto, empresa, escala)` (migración `20261211110000`) aplica las fórmulas únicas de Precios (`a_pesos` → `aplicar_regla_precio` → `aplicar_iva` según el interruptor de la empresa; escala sin precio ⇒ x1) y no tiene `grant` a `anon`/`authenticated`. Reversión: `drop function private.precio_final_publico_escala(uuid, uuid, text)`.
- **API**: `publico.precios_cliente_por_dominio(host, productos uuid[])` (migración `20261211110100`, solo `authenticated`, máx. 50 productos). Reutiliza el estado efectivo de `publico.acceso_cliente_por_dominio`: solo responde a una cuenta **activa y habilitada** en esa tienda; visitante, suspendida, sin cuenta, no habilitada, host desconocido o empresa desactivada reciben `null`. El tipo sale de la base (no se puede pedir la escala de otro tipo): **minorista → x1**, **mayorista → x1, x5, x10, x50** con su rango (1–4, 5–9, 10–49, 50 o más). Respuesta de lista blanca (`producto_id`, `escala`, `desde`, `hasta`, `final`): sin costos, margen, existencias ni `organizacion_id`. **Promociones (MSF-932, migración `20270507000200`)**: si la tienda tiene una promoción vigente (bandera `promociones_precio` encendida) menor al precio de esa escala, gana el más bajo sin acumular: `final` es el precio promocional y la escala suma `precio_anterior` (el precio de la escala, para tacharlo); solo en las escalas donde la promoción baja el precio. Con la bandera apagada o sin promoción la respuesta es la de siempre. Reversión: `drop function publico.precios_cliente_por_dominio(text, uuid[])`.
- **Web**: `apps/web/src/lib/tiendaPreciosCliente.ts` + `hooks/usePreciosCliente.ts` hacen una llamada por carga de la ficha, sin caché de escala (el cambio de tipo o la suspensión rigen en la próxima carga); sin sesión no se llama a la base. La ficha (`ficha/PreciosCliente.tsx`) muestra «Tu precio» (minorista) o «Tus precios por cantidad» (mayorista). Las **tarjetas del catálogo no cambian**: siguen mostrando el precio x1 público.
- **Pruebas**: pgTAP `supabase/tests/database/precios_cliente.test.sql` (paridad con `precio_para`, lista blanca, estados), Vitest `tiendaPreciosCliente.test.ts`, `ficha/ficha-precios-cliente.test.tsx` (con axe) y `catalogo/TarjetaProducto.test.tsx`.
- **Decisión D3**: en el listado el mayorista sigue viendo x1; la tabla de escalas está solo en la ficha. Si se pide otra cosa, se ajusta en `TarjetaProducto.tsx` sin tocar la base.

## Convivencia con las listas de precios (F-PRE-14 y F-CLI-21)

Desde F-PRE-27 la **escala por cantidad** compite con la lista de precios del cliente: el precio de la línea es el **menor** entre el precio normal (lista, descuento personal o precio propio) y el de la escala, sin sumarlos; la lista sigue fijando el precio de las líneas que ninguna escala mejora. La lista no cambia el tipo de cliente ni la escala que corresponde a la cantidad. Precedencia completa en [Precios](precios.md#como-se-calcula-el-precio-con-una-lista-fases-3-y-4) y guía en [Listas de precios](listas-de-precios.md).

## Cupo por cuenta (MSF-1001)

`publico.precios_cliente_por_dominio` toma un cupo de 240 llamadas por minuto y cuenta; superado responde `{estado: limite}` y la tienda cae al precio público. Detalle en [Revisión de seguridad de la tienda](seguridad-tienda-compra-y-cuentas.md).

> **Lote 106 (MSF-1002):** los módulos de la tienda que este documento describe usan ahora `lib/supabaseTienda.ts` en lugar de `lib/supabase.ts`: un visitante sin sesión resuelve las RPC anónimas y la firma de imágenes con `fetch` directo, y el cliente real de supabase-js se carga solo con sesión o enlace de Auth. El comportamiento y los contratos no cambian; ver [Tienda en celular](tienda-movil.md).

> Nota (MSF-1134): el precio fijo x5/x10/x50 quedó **congelado** y `guardar_precios_escala` ahora lo **convierte** en una escala por cantidad propia (Pack 5 / Caja 10 / Bulto 50) con el % que da el mismo neto; si no se puede convertir responde `22023` con el motivo. El motor y la tienda aplican la escala por cantidad con el menor precio entre el normal y el de la escala; ver la sección «Escalas por cantidad en cada producto» de `docs/precios.md`.
