---
owner: producto
sources:
  - apps/web/src/pages/ventas/mostrador.tsx
---

# Venta de mostrador

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../ventas-mostrador.md).

## Para qué sirve

En el mostrador escaneás los productos con el lector de código de barras y cobrás en el momento, sin
cargar la venta a mano. Cada producto escaneado se agrega solo a una factura; cuando terminás, apretás
**Cobrar** y queda todo confirmado y cobrado de una vez.

Por defecto la venta es a **Consumidor final**: no hace falta buscar ni elegir un cliente.

## Quién puede hacerlo

| Acción | Quién |
|---|---|
| Usar la pantalla de venta de mostrador | Administrador, Operador, Mostrador y Administración (roles con **Ventas en edición**). |
| **Cobrar** la venta | Mostrador, Administración y Administrador. |
| Ver la pantalla sin poder cobrar | Los roles que solo tienen **Ventas en lectura** ven «Acceso restringido». |

Si tu rol puede cargar ventas pero no registrar cobros, podés escanear y preparar la venta, pero el
botón **Cobrar** queda deshabilitado y se lee «Tu rol no puede registrar cobros en esta tienda.».

## Dónde lo encontrás

En el menú de la izquierda: **Ventas → Venta de mostrador** (es la primera pantalla del grupo).

Antes de empezar, elegí en la barra superior **una tienda concreta**. La venta es de una sola tienda:
si dejás «Todas mis empresas», la pantalla te pide que elijas una.

## Vender con el lector

1. Entrá en **Ventas → Venta de mostrador**.
2. Pasá el lector por el código de barras del producto (o escribí el código a mano y apretá `Enter`).
   El campo se limpia solo después de cada lectura, así que podés seguir escaneando sin hacer clic.

   *Si tenés el lector plugueado, no tenés que hacer nada más: el lector escribe el código y manda
   `Enter` por vos.*

3. El producto aparece en la tabla, con **Cantidad 1** y su precio.

   *Si el mismo producto ya estaba en la venta, la cantidad sube y **no** se duplica la fila.*

4. Seguí escaneando hasta que termines.

## Buscar sin lector

1. En el campo, escribí parte del **nombre**, el **código web** (por ejemplo «MJC-0142»), el **SKU** o el **código de barras**
   (al menos 2 caracteres). No importan las mayúsculas ni las tildes.
2. Aparece una lista de hasta 8 productos con su código web, código de barras, cuánto hay («12 disponibles», «Stock bajo · 2»,
   «Sin stock» o «A pedido») y el precio con IVA.
3. Tocá el producto, o apretá `Enter` (o **Agregar**) para sumar el primero de la lista. Con `Esc` se cierra la lista.

*Un texto de exactamente 13 dígitos + `Enter` sigue funcionando como el lector: agrega ese código sin esperar la lista.*

## Si algo no se escanea

| Lo que pasa | Qué dice la pantalla | Qué hacer |
|---|---|---|
| El código no existe o no es de tu organización | «Producto no encontrado» | Revisá que el código esté bien y que el producto tenga **código de barras** cargado en el catálogo. |
| Escribís un texto que no coincide con ningún producto | «No encontramos productos para «…»» | Probá con otra parte del nombre, el código web o el SKU. |
| No se pudo buscar | «No pudimos buscar productos. Probá de nuevo.» | Volvé a escribir; si sigue, recargá la pantalla. |
| No se pudo agregar el producto | «No pudimos agregar el producto. Probá de nuevo.» | Volvé a escanear. |
| Tu organización no tiene un cliente «Consumidor final» | «No hay un cliente «Consumidor final» en tu organización. Pedile a un administrador que lo cree.» | Pedile a un administrador que lo cree. |
| No se pudieron cargar las formas de pago | «No pudimos cargar las formas de pago de esta tienda. Probá de nuevo.» | Recargá la pantalla. |

## Totales

La tabla muestra, por línea, el **Precio** y el **Subtotal** **con IVA**, y abajo un solo **Total**: lo que hay que cobrar. Ese
total es el que calcula el sistema; si la suma de los subtotales difiere en centavos por el redondeo, vale el **Total**.

## Corregir la venta

En cada línea podés:

- **«−» y «+»**: restar o sumar una unidad sobre la cantidad vigente de la venta (dos toques seguidos suman dos; no baja de 1). Mientras hay un cambio sin terminar, «Cobrar» queda deshabilitado.
- **Escribir la cantidad** en el campo y salir de él (o apretar `Enter`): se guarda y se recalculan el subtotal y el total. Si
  escribís algo que no sirve (vacío, 0, negativo o con decimales) no se guarda: vuelve la cantidad anterior y se lee «Ingresá una
  cantidad entera de 1 a 9.999.999.».
- **Quitar**: saca la línea. Si quitás la última, la pantalla vuelve a «Todavía no hay productos» y el próximo producto sigue en la
  misma venta.

Si otra persona tocó la misma venta, se avisa y se vuelve a leer: no se pisa nada.

Si el cliente tiene una **lista de precios** (o su tipo de cliente la tiene) y la línea no tiene precio manual, debajo del nombre se ve la marca «Lista: nombre ±N %».

Si la tienda tiene activado el **descuento por monto** y la venta llega a un tramo, la línea suma la marca «Por monto −N %» (con «(tope del producto)» si el descuento máximo del producto lo frenó). El mostrador no muestra la frase del total; el detalle del comprobante sí. Si el tramo cambia al cobrar, el aviso dice «El descuento por el total de la compra cambió: revisá el total y cobrá de nuevo».

### Si los precios cambian con la venta abierta

El mostrador queda abierto todo el día, así que los precios pueden cambiar mientras armás una venta:

- Si al cobrar el sistema detecta que cambiaron los precios, recalcula la venta y te avisa para que revises el total y cobres de nuevo. Si lo que cambió fue el precio de la lista del cliente, el aviso dice «El precio de la lista cambió: revisá el total y cobrá de nuevo.»
- Si las **promociones de precio** se activan o se desactivan con la venta abierta, aparece un aviso arriba: al activarse, revisá los precios y volvé a guardar las líneas (si al confirmar aparece «los precios cambiaron», es lo esperado); al desactivarse, las líneas conservan su precio promocional hasta que se vuelvan a guardar, así que revisá los precios antes de cobrar. Podés cerrar el aviso.

## Stock a la vista

La tabla tiene una columna **Stock** con una marca por línea (el texto dice el estado, no solo el color): «12 disponibles»,
«Stock bajo · 2» (avisa, no frena el cobro), «Hay 4» (pediste más de lo que hay) o «Sin stock». Un producto **a pedido** se marca
«A pedido» y no se frena por stock.

Un producto sin stock **se puede agregar** a la venta, pero mientras alguna línea no tenga stock suficiente se lee «Hay productos
sin stock suficiente en esta tienda. Quitalos o bajá la cantidad para cobrar.» y **Cobrar** queda deshabilitado. Al quitar la
línea o bajar la cantidad hasta lo que hay, el aviso desaparece y podés cobrar. El stock se vuelve a leer tras cada cambio de la
venta. Si no se puede leer, se avisa con «Reintentar» y **Cobrar** sigue habilitado: el sistema vuelve a controlar el stock al
cobrar, y si justo faltó, muestra el motivo, actualiza las marcas y no cobra.

## Cobrar

1. Elegí la **Forma de pago** (las que tiene la tienda). Si esa forma de pago pide una **cuenta de
   cobro** (por ejemplo, una transferencia o un depósito bancario), aparece también el campo
   **Cuenta de cobro** y tenés que elegir una.
2. Hacé clic en **Cobrar**.
3. Se ve el aviso «Venta cobrada · <número de factura> · <importe>» y la tabla se vacía para la venta
   siguiente.

!!! tip "Si el cobro falla"
    Si la factura se confirmó pero el cobro no se pudo registrar, la pantalla lo avisa: «La venta se
    confirmó pero no pudimos registrar el cobro. Probá de nuevo: no se duplica la venta.» Podés
    apretar **Cobrar** otra vez: **no** se vuelve a confirmar la factura y **no** se pueden agregar más
    productos a esa venta.

## Cambiar de tienda con una venta abierta

Si cambiás de tienda en la barra superior mientras tenés una venta a medio cargar, la venta en curso se
**descarta** y se te avisa: «Cambiaste de tienda: se descartó la venta en curso (…). Empezá una nueva
escaneando un producto.»

La factura que se había armado queda en **Ventas → Comprobantes** como borrador: no se cobró ni se
guardó bajo la otra tienda.

## Si la venta no se cobró

- La factura queda en **Ventas → Comprobantes** como **borrador**. Desde ahí la podés completar,
  imprimir o cancelar.
- Para más detalle de las facturas, mirá [Presupuestos y facturas](ventas-comprobantes.md).
- Para registrar o conciliar cobros de ventas ya cargadas, mirá
  [Cobros y conciliación](ventas-cobros-y-conciliacion.md).

## Capturas

Las capturas de esta pantalla están pendientes de generar; el seguimiento está en la guía técnica de la
épica. Hasta que estén, seguí los pasos de esta página.
