---
owner: producto
sources:
  - apps/web/src/pages/productos/promociones.tsx
  - apps/web/src/pages/productos/listas-de-precios.tsx
---

# Cómo se calcula el precio final

## Para qué sirve

Esta guía explica de dónde sale el precio que ve cada cliente: el precio de lista que cargás en el producto, las escalas por cantidad, el ajuste de cada tienda y el IVA. También cómo decidir si cada tienda muestra los precios con o sin IVA.

## Quién puede hacerlo

Con los permisos que trae el sistema por defecto:

| Tarea | Quién |
|---|---|
| Cargar precio de lista, escalas e IVA de un producto | Administrador y Operador |
| Cargar el costo del producto | Administrador |
| Ver el costo y el margen | Administrador y Administración |
| Elegir el IVA de una categoría | Administrador y Operador |
| Definir el ajuste de precio y el IVA de una tienda | Administrador |

## El camino del precio, paso a paso

1. **Precio de lista (sin IVA).** Es el precio base de cada producto. Lo cargás en la ficha, en pesos o en dólares.
2. **Si está en dólares**, el sistema lo pasa a pesos con la [cotización del dólar](precios-dolar.md) vigente. Los precios en pesos no se guardan fijos: se calculan con el dólar de cada momento, por eso al confirmar una cotización nueva todo queda actualizado.
3. **Escala por cantidad.** Si el cliente es mayorista, el precio depende de cuántas unidades compra (ver abajo).
4. **Ajuste de la tienda.** Cada tienda puede vender al mismo precio que el central o con un porcentaje de más o de menos.
5. **Redondeo.** El precio de la tienda se redondea al $ 10 más cercano.
6. **IVA.** Si la tienda muestra precios con IVA incluido, se suma el IVA del producto.

## Precio y costo de un producto

En **Catálogo → Productos**, en el bloque **Precio y costo** del formulario del producto:

- **Moneda**: «USD · dólares» o «ARS · pesos».
- **Precio de lista (sin IVA)**: obligatorio y mayor que cero. El precio de lista siempre se carga sin IVA.
- **Precio en pesos**: es solo informativo. Si el producto está en dólares, muestra el valor convertido («Con dólar $ 1.570…»). En la captura el proveedor usa su propio dólar y dice «Con el dólar de Distribuidora Gamer Norte S.R.L. $ 1.565». Si el proveedor elegido trabaja en dólares con su propio dólar (un tipo o un valor propio), se convierte con ese dólar y lo dice («Con el dólar de Proveedor Blue $ 1.510»). Si no hay cotización cargada, dice «Cargá la cotización» y no inventa un precio.
- **Costo**: solo lo ven quienes pueden ver costos. El margen se calcula sobre el precio sin IVA, así que mostrar o no el IVA no cambia el margen.

![Bloque Precio y costo del formulario de producto con la moneda, el precio de lista sin IVA, el precio en pesos, el costo y el margen estimado](img/catalogo-productos/06-form-precio-costo.png)

*El bloque **Precio y costo** del formulario de producto.*

## Descuentos por cantidad

En el formulario de un producto ya creado, la tarjeta **Descuentos por cantidad** lista las escalas del producto: para cada una se ve el **concepto** (por ejemplo «Caja»), **desde cuántas unidades** rige, el **descuento** y el **precio por unidad sin IVA** que resulta sobre el precio de lista.

- Los conceptos (nombre, unidades y descuento general) se definen una vez para toda la organización desde **Conceptos…**; cada producto elige cuáles usa. Un campo vacío usa el valor general del concepto; escribir un valor lo vuelve propio de ese producto.
- «+ Agregar escala» suma una fila y **Guardar escalas** guarda el conjunto completo. Si otra persona cambió las escalas mientras editabas, te avisamos y cargamos las vigentes.
- El descuento rige para **todos los clientes** según la cantidad de la línea: con la escala de mayores unidades que la cantidad alcanza. Si el producto tiene un **descuento máximo**, el descuento de la escala no lo supera («Frenado por el máximo»).
- Si tu rol puede ver costos, una fila avisa **«Queda debajo del costo»** cuando el precio por unidad no cubre el costo.
- El precio de una línea es el **menor** entre el que le corresponde al cliente (lista, descuento personal o precio propio) y el de la escala: nunca se suman ni se cobra más que antes.
- Los precios fijos x5, x10 y x50 que ya tenías se convirtieron en escalas propias del producto (Pack, Caja y Bulto) con el descuento que da el mismo precio; los que no se pudieron convertir quedaron informados.

*(Las capturas de esta tarjeta se rehacen al cerrar la épica de descuentos por cantidad.)*

### Quién ve los tramos

| Cliente | Qué ve en la tienda |
|---|---|
| **Visitante o minorista** | El precio de la línea ya con el descuento que le corresponde por cantidad. |
| **Mayorista con cuenta activa** | Además, en la ficha del producto, la tabla de tramos por cantidad. |

El tipo de cliente se define en la ficha de cada cliente (ver [Clientes](clientes.md)). Los tramos no son confidenciales: cualquier visitante puede deducirlos probando cantidades en su lista de pedido; lo que no se muestra a nadie es el concepto, el porcentaje ni el costo. En la tienda online, un mayorista con cuenta activa ve los tramos en la ficha del producto (ver [Cuenta web del cliente](cuenta-web-cliente.md)).

El precio del revendedor se arma con el tipo de cliente, los descuentos por cantidad de cada producto y, si las listas de precios están activadas en tu entorno, la lista asignada al cliente o a su tipo de cliente (ver [Listas de precios](listas-de-precios.md)).

## Ajuste de precio de cada tienda

1. Entrá a **Canales → Empresas** y hacé clic en **Editar** en la tienda que querés.
2. Elegí la pestaña **Precios y moneda**.

![Pestaña Precios y moneda de San Javucho con la base del precio, si el cliente ve IVA, la moneda y la tabla Así quedan los precios](img/precios-e-iva/01-precios-san-javucho.png)

*Paso 2: la pestaña **Precios y moneda** de la empresa, con la tabla «Así quedan los precios» a la derecha.*

3. En **Base** elegí:
   - **Igual al central**: la tienda vende al precio central.
   - **Central con ajuste**: escribí el **Ajuste sobre el precio central** en porcentaje. Un número negativo baja el precio (por ejemplo, −5) y uno positivo lo sube (por ejemplo, 8).

![Pantalla de precios de la empresa con Central con ajuste elegido y un ajuste de menos 5 por ciento escrito](img/precios-e-iva/02-ajuste-central.png)

*Paso 3: con «Central con ajuste» aparece el campo del porcentaje y la tabla de la derecha se actualiza al escribir.*

4. El **Redondeo** es siempre «Al $ 10 más cercano».
5. En **Precios que ve el cliente** elegí **Sin IVA** o **Con IVA incluido**. Es una decisión de cada tienda: dos tiendas pueden mostrar el mismo producto de forma distinta.

![Pantalla de precios de la empresa con la opción Sin IVA resaltada con el número 5 y la tabla con los precios sin IVA](img/precios-e-iva/03-sin-iva.png)

*Paso 5: con «Sin IVA» la tabla muestra el precio de la tienda sin sumar el impuesto.*

6. Mirá la tabla **Así quedan los precios**: muestra una muestra de productos con el precio **Central** y el de la tienda. Se actualiza mientras escribís el ajuste, antes de guardar.
7. Hacé clic en **Guardar**. Vas a ver «Precios de la empresa guardados».

Esta pantalla también te muestra la moneda de la tienda («ARS · Peso argentino») y la cotización que usa («La general del sistema», con el dólar vigente). Esos dos datos no se cambian desde acá.

Para pasar a otra tienda sin volver al listado, usá el botón **Cambiar a… ↔** de la parte de arriba.

![Pestaña Precios y moneda de Mundo JC con su propia configuración de precios](img/precios-e-iva/04-precios-mundo-jc.png)

*La otra tienda, Mundo JC, tiene su propia configuración: el mismo producto puede tener un precio distinto en cada una.*

## Precio propio de un producto en una empresa

A veces un producto tiene que valer otra cosa en una empresa, sin importar la regla de ajuste. Para eso fijás un **precio propio**: es el precio sin IVA que reemplaza al calculado en esa empresa. El IVA de la empresa se suma encima, como siempre. Las demás empresas no cambian.

El precio propio puede estar en pesos o en dólares. Si está en dólares, se convierte con la cotización que corresponde a esa empresa (la general o la propia, según la [configuración de la cotización](precios-dolar.md#configuracion-de-la-cotizacion)) y se actualiza solo cuando confirmás un dólar nuevo.

Lo puede fijar quien tiene permiso de edición en Productos. Consulta lo ve sin poder cambiarlo.

### Fijar o quitar un precio propio

1. Entrá a **Productos** y abrí el producto.
2. En el bloque **Precio propio por empresa** hay una fila por cada empresa a la que se vende el producto.
3. Elegí la **Moneda**, escribí el **Precio propio** y hacé clic en **Guardar**. La fila queda con la marca «Precio propio» y ves un precio neto de ejemplo.
4. Para volver a la regla de la empresa, hacé clic en **Quitar**.

Si el importe está vacío, es cero, negativo o no es un número, ves un mensaje y no se guarda. Cada cambio queda en la actividad del producto, sin los importes.

Límites de hoy:

- Se fija desde la ficha de un producto que ya existe; en el alta todavía no.
- El listado de productos no muestra la marca «Precio propio».
- Los precios propios no se envían a Mercado Libre: eso llega cuando esa integración esté activa.

## Listas de precios

En **Catálogo → Listas de precios** un administrador crea listas: cada una es un **porcentaje de ajuste sobre el precio central** (por ejemplo «Revendedores -20 %»; de -90 a +100, con hasta 2 decimales). Se asigna a un cliente desde su ficha («Editar cliente», una sola lista por cliente; el Consumidor final no admite lista), a varios clientes a la vez desde Clientes, o a todo un tipo de cliente (minoristas o mayoristas) desde la propia pantalla de listas.

Cuando las listas están activadas en tu entorno, la venta al cliente sale al precio de su lista; si están desactivadas, la pantalla lo avisa, solo deja archivar o restaurar y los precios son los de siempre. Una lista no se borra: se archiva, y no se puede archivar si tiene clientes asignados (primero reasignalos o quitales la lista). El detalle de qué precio gana y cómo se usa está en [Listas de precios por cliente](listas-de-precios.md).

## Probar un cambio antes de guardar: «Así quedan los precios»

En la pestaña **Precios y moneda** de cada empresa, la tabla **Así quedan los precios** muestra una muestra de productos y se recalcula mientras cambiás **Base**, **Ajuste** o **Precios que ve el cliente**, antes de guardar. Si salís sin guardar, no se escribe nada.

Cada fila dice de dónde sale su precio:

- **Precio propio**: el producto tiene un precio fijado en esa empresa. Su valor no se mueve con el ajuste.
- **Ajustado**: el ajuste que estás probando lo mueve.
- **Central**: queda igual que el precio central.

Al lado, el bloque **Cómo se calcula** muestra los pasos: precio central, ajuste de la empresa, precio propio si existe y recargo de Mercado Libre. Al abrir otra empresa, la pestaña arranca limpia, sin la regla ni la simulación de la anterior.

## IVA

El IVA se define por categoría y, si hace falta, por producto:

- **IVA de la categoría**: al crear o editar una categoría elegís la alícuota (21 %, 10,5 % o Exento). Ver [Productos y categorías](catalogo-productos.md).

![Pantalla Categorías con la columna IVA que muestra 21 % en cada categoría](img/precios-e-iva/05-iva-por-categoria.png)

*En **Catálogo → Categorías**, la columna **IVA** muestra la alícuota de cada categoría.*

- **IVA del producto**: en el campo **IVA** del formulario del producto elegís «Heredar de la categoría (21 %)» o una alícuota propia.

![Formulario de producto con los selectores de Categoría e IVA, con Heredar de la categoría (21 %) elegido](img/precios-e-iva/06-iva-del-producto.png)

*El campo **IVA** del producto: por defecto hereda el de su categoría.*

- Un producto usa su IVA propio si lo tiene; si no, el de su categoría. **Exento** significa que el precio final es igual al precio sin IVA.
- Si falta el IVA (el producto no tiene alícuota ni su categoría), la tabla «Así quedan los precios» no puede mostrar el precio con IVA y lo indica.

## Casos comunes

- **Quiero que una tienda venda 10 % más caro.** En su pestaña **Precios y moneda**, elegí «Central con ajuste» y escribí 10.
- **Quiero que una tienda muestre los precios con IVA.** En **Precios que ve el cliente**, elegí «Con IVA incluido».
- **Alguien compra 12 unidades de un producto con el descuento «Caja» desde 10 unidades.** Se cobra el menor entre el precio normal y el de la escala.
- **El producto no tiene descuentos por cantidad.** Se cobra el precio de lista.

## Si algo no sale

| Mensaje | Qué significa y qué hacer |
|---|---|
| **Ingresá el ajuste en %. Ej.: −5 o 8.** | El campo de ajuste está vacío. |
| **El ajuste debe ser mayor a −100 %.** | Un ajuste de −100 % o menos dejaría el precio en cero. |
| **Ingresá un número válido, con hasta 3 decimales. Usá coma para los decimales.** | Corregí el número. |
| **Otra persona modificó los precios de esta empresa.** | Recargá la pantalla para ver los cambios y volvé a intentar. |
| **Solo el Administrador puede editar los precios de la empresa.** | Pedile al Administrador que lo haga. |
| **Sin precio: falta cargar la cotización** (en la tabla) | El producto está en dólares y no hay dólar cargado. Ver [Cotización del dólar](precios-dolar.md). |
| **Tu rol no puede cambiar el IVA.** | Pedile al Administrador que lo cambie. |
| **Esa alícuota no está activa. Elegí otra.** | Elegí otra de la lista. |
