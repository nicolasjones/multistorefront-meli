---
owner: producto
sources:
  - apps/web/src/pages/ventas/comprobantes.tsx
  - apps/web/src/pages/ventas/comprobante.tsx
  - apps/web/src/pages/ventas/presupuestos.tsx
---

# Crear un presupuesto o una factura

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../ventas-comprobantes.md).

## Para qué sirve

Acá cargás una **factura** o un **presupuesto** para un cliente: elegís quién compra, en qué tienda, por qué canal, y sumás los productos con su precio. El sistema calcula el precio según el tipo de cliente y la cantidad, y te muestra cuánto hay en cada depósito.

Los comprobantes son **internos**: no son facturas fiscales y no tienen validez impositiva. Las impresiones llevan la leyenda «Documento no válido como factura».

## Quién puede hacerlo

| Rol | Qué puede hacer |
|---|---|
| **Administrador, Administración, Operador y Mostrador** | Crear y editar facturas y presupuestos, y confirmar facturas. |
| **Administrador y Operador** | Además, cambiar a mano el precio de una línea (es un permiso aparte; el Administrador puede darlo o sacarlo por rol). |
| **Depósito y Consulta** | Solo ven los comprobantes. Si abren uno, aparece el aviso «Tu rol puede ver este comprobante, no modificarlo.» |

## Dónde lo encontrás

Menú **Ventas → Comprobantes** y botón **Nuevo comprobante**. Para un presupuesto: menú **Ventas → Presupuestos** y botón **Nuevo presupuesto**.

![Listado de Ventas, Comprobantes, con los botones Exportar y Nuevo comprobante arriba a la derecha](img/ventas-comprobantes/01-listado.png)

*Ventas → Comprobantes: desde acá se crea una factura con «Nuevo comprobante».*

## Paso a paso: cargar un comprobante nuevo

1. Hacé clic en **Nuevo comprobante** (o **Nuevo presupuesto**).
2. En **Tipo de comprobante** elegí **Factura** o **Presupuesto**.
3. En **Tienda** elegí la tienda. Viene marcada la tienda activa de la barra superior.
4. En **Canal de venta** elegí **Mostrador**, **Tienda online** o **Teléfono/WhatsApp**.
5. En **Cliente** buscá al cliente por nombre. Si no hay datos, elegí **Consumidor final**. Al elegirlo se completan **CUIT / DNI** y **Dirección de entrega** (solo lectura).
6. Revisá la **Fecha**. En un presupuesto podés completar **Válido hasta**.
7. El campo **Operador** muestra tu usuario y se registra al guardar.
8. Hacé clic en **Guardar cambios**. El sistema le asigna un número y aparece el mensaje «Factura … creado» o «Presupuesto … creado».

![Listado de comprobantes con el botón Nuevo comprobante resaltado arriba a la derecha](img/ventas-comprobantes/02-boton-nuevo.png)

*Paso 1: el botón «Nuevo comprobante» está arriba a la derecha del listado.*

![Formulario de nuevo comprobante completo, con el tipo, la tienda, el canal y el cliente señalados con números](img/ventas-comprobantes/03-formulario-completo.png)

*Pasos 2 a 5 y 8: elegí tipo, tienda, canal y cliente, y guardá con «Guardar cambios».*

![Formulario de nuevo presupuesto con el campo Válido hasta señalado](img/ventas-comprobantes/04-formulario-presupuesto.png)

*Paso 6: en un presupuesto aparece el campo «Válido hasta».*

!!! note "La tienda no se puede cambiar después"
    Una vez guardado, el comprobante queda en esa tienda para siempre. Si te equivocaste de tienda, tenés que crear otro comprobante.

Hasta que no guardes, no vas a poder sumar productos: la pantalla te avisa «Guardá los datos del comprobante para agregar productos y ver los totales.»

## Agregar productos

1. Con el comprobante guardado, en la tarjeta **Líneas** hacé clic en **Agregar producto**.
2. En **Buscar producto del catálogo** escribí el nombre o el código (SKU) y elegí el producto. Te muestra cuánto hay disponible en el depósito por defecto.
3. Hacé clic en **Agregar**. El producto queda como una línea nueva.
4. En cada línea podés cambiar:
   - **Depósito de mercadería**: de qué depósito sale el producto.
   - **Cantidad**: con los botones **−** y **+**, o escribiendo (número entero de 1 a 99.999).
   - **Precio s/IVA**: solo si tu rol puede editar precios (ver más abajo).
5. Para sacar una línea, usá el ícono del tacho de basura.

![Tarjeta Líneas de un borrador con dos líneas, el botón Agregar producto señalado y los totales abajo](img/ventas-comprobantes/05-lineas-y-totales.png)

*Un borrador con dos líneas. El botón «Agregar producto» está arriba a la derecha de la tarjeta «Líneas»; los totales se ven abajo.*

![Ventana Agregar producto con el buscador completado y el botón Agregar señalado](img/ventas-comprobantes/06-agregar-producto.png)

*Pasos 2 y 3: buscá el producto por nombre o código y hacé clic en «Agregar». Abajo se lee cuánto hay disponible.*

Abajo de las líneas se ven **Subtotal sin IVA**, **IVA** y **Total**.

### Columnas de las líneas

| Columna | Qué muestra |
|---|---|
| **Producto** | Nombre y código del producto. Los productos «A pedido» llevan la etiqueta «A pedido · no descuenta stock». |
| **Stock** | **Disp.** es lo disponible en el depósito elegido (existencias menos lo reservado). **Res.** es lo reservado. |
| **Depósito de mercadería** | Depósito de donde sale. |
| **Cantidad** | Unidades de la línea. |
| **Precio s/IVA** | Precio unitario sin IVA y, debajo, de dónde sale: el descuento por cantidad que se cobró (por ejemplo «Caja −10 %»), el descuento por monto de la compra («Por monto −5 %», con «(tope del producto)» si el descuento máximo del producto lo frenó), la lista del cliente, «promoción» (con el precio anterior tachado) o «precio manual». En cada línea rige **un solo** descuento, el que más conviene: no se suman. |
| **Subtotal** | Cantidad por precio, sin IVA. |

### Cómo se calcula el precio

- El precio sale del producto según la **cantidad de esa línea**. El IVA se suma aparte según la categoría del producto.
- Si el producto tiene **descuentos por cantidad** y la línea alcanza sus unidades, rige el de mayores unidades alcanzado, para **todos los clientes**.
- Se cobra el **menor** entre ese precio y el que le corresponde al cliente (lista o descuento personal): nunca se suman.
- **Descuento por monto de la compra** (solo si está activado para la tienda): cuando el total de la compra con IVA llega a un tramo de «Descuentos por monto», las líneas de catálogo cobran el descuento del tramo si resulta menor que su otro precio (con el tope del descuento máximo del producto). Sobre la tabla de líneas se lee «Total de la compra con IVA: $ X → tramo del N %.» o «La compra no llega al primer tramo.». Las líneas con precio manual o sin stock no cuentan para el total ni reciben el descuento. Si el tramo cambia antes de confirmar, el diálogo avisa y pide revisar el total.
- **Qué descuento rige** en cada línea (solo rige el menor; si dos dan el mismo precio, queda el primero de esta lista):

  | Orden | Descuento | Cuándo gana |
  |---|---|---|
  | 1 | Lista del cliente o descuento personal | Es el precio de partida; gana los empates |
  | 2 | Descuento por cantidad | Si su precio es menor que el anterior |
  | 3 | Descuento por monto de la compra | Si su precio es menor que el mejor de los anteriores |
  | 4 | Promoción | Si su precio es menor que el mejor de los anteriores |

  El descuento máximo del producto frena el descuento por cantidad y el de monto, pero **no** la lista del cliente, el descuento personal ni una promoción publicada.
- Sobre la tabla de líneas, cuando la tienda usa descuento por monto, se lee el cierre «Ahorro sobre el precio normal: $ …»: lo que ahorró el cliente contra el precio de lista de la tienda sumando escalas, monto, lista y promociones (para un consumidor final con IVA; para los demás, sin IVA y con « + IVA»). Debajo de los datos del cliente hay una ayuda que recuerda que en cada línea rige el descuento que más conviene.
- Si cambiás el cliente del comprobante y guardás, los precios de las líneas se recalculan con el tipo del nuevo cliente.

### Descuento por cliente

Si el cliente de la factura tiene un **descuento propio**, el precio de cada línea baja ese porcentaje
**antes** del IVA. Debajo del precio se lee de dónde salió: «5 % de descuento».

- El descuento lo fija el **Administrador** en la ficha del cliente (ver
  [Clientes](clientes.md#descuento-por-cliente)). Vos no lo escribís en la línea.
- Si la línea alcanza un descuento por cantidad, se cobra el menor entre el precio con el descuento del cliente y el de la escala; no se suman y la línea no lleva el descuento del cliente.
- Si en una línea el precio está **cargado a mano**, ese precio **no** lleva descuento.
- **Lo ya vendido no cambia**: si después se edita el descuento del cliente, esa factura sigue con el
  precio con el que se hizo. El descuento nuevo se aplica a las ventas siguientes.

### Cambiar el precio a mano

Si tu rol puede editar precios, la columna **Precio s/IVA** es un campo editable. Escribí el precio (cero o más, hasta dos decimales) y apretá Enter. La línea queda marcada como «precio manual». Para volver al precio calculado, borrá el valor y apretá Enter.

Si tu rol no puede, ves el aviso «Tu rol no puede editar precios: el precio sale del precio de lista del producto o de su descuento por cantidad.»

![Tarjeta Líneas con el precio sin IVA como campo editable para un usuario con rol Operador](img/ventas-comprobantes/07-precio-manual-operador.png)

*Con un rol que puede editar precios (acá, Operador), la columna «Precio s/IVA» es un campo editable. Con otros roles se ve solo el número y el aviso de arriba.*

## Aviso de faltante de stock

Si pedís más unidades que las disponibles en el depósito elegido, la línea muestra en rojo: «Hay N disponibles en … y la línea pide M. Para confirmar la factura elegí otro depósito o bajá la cantidad.»

El aviso **no te impide guardar** el borrador, pero sí confirmar la factura.

![Línea con aviso rojo de que hay 10 unidades disponibles y la línea pide 400](img/ventas-comprobantes/08-aviso-faltante.png)

*El aviso rojo aparece debajo de la línea que pide más de lo disponible.*

## Confirmar una factura

Mientras la factura está en **Borrador** no mueve stock. Cuando está lista:

1. Revisá que tenga al menos una línea.
2. Hacé clic en **Confirmar factura**. Se abre una ventana que explica qué va a pasar.
3. Hacé clic en **Confirmar**.

![Ventana Confirmar factura con el botón Confirmar señalado](img/ventas-comprobantes/09-dialogo-confirmar.png)

*Paso 3: la ventana explica qué va a pasar. «Confirmar» descuenta el stock; «Cancelar» cierra sin cambios.*

### Qué pasa con el stock al confirmar

- Cada producto **se descuenta del depósito elegido en su línea**.
- Los productos **«A pedido»** no se descuentan: **se reservan** y se descuentan recién cuando la factura se entrega (ver [Despacho y faltantes](ventas-despacho-y-faltantes.md)).
- Es todo o nada: si en algún depósito no alcanza el stock, no se descuenta nada y la ventana te dice qué producto y en qué depósito falta. Corregí las líneas y volvé a intentar.
- Después de confirmarla, **ya no se puede modificar**. Si hubo un error, mirá cómo corregirlo en [Listado, estados y anulación](ventas-listado-estados-y-anulacion.md).
- Un **presupuesto nunca se confirma** ni mueve stock.

Al confirmar, la factura pasa a **Pendiente** y entra al circuito de cobro y de despacho.

## Presupuestos

En **Ventas → Presupuestos** ves todos los presupuestos con **Comprobante**, **Tienda**, **Fecha**, **Cliente**, **Operador**, **Válido hasta**, **Estado** y **Total**. Podés buscar por cliente o número y filtrar por estado.

**Presupuestos pedidos desde la tienda.** Cuando un cliente con cuenta pide un presupuesto desde la tienda, aparece acá como cualquier otro: **Pendiente**, con la columna **Operador** en **Tienda online (cliente)** (no tiene operador). Al abrirlo ves el rótulo **Creado desde la tienda por el cliente**, el campo **Operador** con ese mismo texto y, si el cliente la escribió, la **Nota del cliente**. Lo podés modificar, aceptar o copiar con los flujos de siempre; la tienda no lo toca después de crearlo. Un presupuesto nunca se anula (ni este ni los demás): queda pendiente hasta que lo aceptás o lo convertís, y mientras el cliente tenga 10 abiertos no puede pedir otro.

| Estado | Qué significa |
|---|---|
| **Pendiente** | Todavía no lo aceptó el cliente. |
| **Aceptado** | El cliente lo aceptó. No reserva ni descuenta stock. |
| **Vencido** | Estaba pendiente y pasó la fecha de «Válido hasta». Se marca solo. |
| **Convertido en factura** | Ya se facturó: con **Facturar** se creó la factura y el presupuesto quedó vinculado a ella. Ya no se modifica ni se factura de nuevo; sí se puede copiar. |

En cada fila tenés estos botones (según tu rol y el estado):

- **Imprimir** y **Enviar por correo**: ver [Imprimir facturas, remitos y presupuestos](ventas-impresion.md).
- **Aceptar**: pasa el presupuesto de Pendiente a Aceptado.
- **Copiar**: crea un presupuesto nuevo, Pendiente y con número nuevo, listo para editar. El original no cambia. También está el botón **Copiar** dentro del presupuesto. Si tu tienda usa el descuento por monto de la compra, la copia se calcula con los descuentos de hoy: si los tramos cambiaron desde el original, el precio de la copia puede ser distinto.
- **Modificar**: abre el presupuesto para editarlo, solo mientras está Pendiente.

![Lista de presupuestos con el botón Copiar de la primera fila señalado](img/ventas-comprobantes/10-presupuesto-copiar.png)

*Cada fila trae sus botones: Imprimir, Enviar por correo, Aceptar, Facturar, Copiar y Modificar. «Copiar» hace un presupuesto nuevo a partir de este.*

**Facturar**: en un presupuesto **Aceptado** y que no esté vencido, el botón **Facturar** (en la fila o dentro del presupuesto) crea la factura en **Borrador** con el mismo cliente, tienda y líneas, **al precio del presupuesto aceptado** (aunque la lista de precios o los tramos del descuento por monto hayan cambiado después: la factura conserva el precio y la marca «Por monto −N %» de cada línea). El presupuesto pasa a **Convertido en factura** y se abre la factura, que confirmás como cualquier otra (ahí se controla el stock). Si hacés doble clic o reintentás, se abre la misma factura: un presupuesto se factura una sola vez. En la factura ves «Esta factura nació del presupuesto N» con el enlace, y en el presupuesto convertido ves la factura y un botón **Ver factura**. Si el presupuesto está pendiente, vencido, o un producto ya no está activo, el aviso te dice qué hacer. Para facturar con precios nuevos, **Copiá** el presupuesto.

### Presupuestos pedidos desde la tienda

Hay una función nueva, todavía **apagada** en tu ambiente, por la que un cliente con cuenta en la tienda pide
un presupuesto desde la propia tienda (ver [Pedidos y presupuesto desde la tienda](../tienda-compra-y-cuentas.md)).
Cuando llegue uno:

- aparece en **Ventas → Presupuestos** con estado **Pendiente** y con la columna **Operador** que dice
  **«Tienda online (cliente)»**;
- en la ficha del comprobante, al lado del estado, aparece el rótulo **«Creado desde la tienda por el cliente»**,
  el Operador dice **«Tienda online (cliente)»** y aparece la **Nota del cliente** que escribió;
- lo modificás, lo aceptás o lo copiás con los mismos botones de siempre. Un presupuesto **no se anula** (el
  anulamiento solo existe para facturas confirmadas): queda pendiente hasta que lo aceptes o lo conviertas;
- **no mueve stock ni registra cobros**: el presupuesto es solo una propuesta de precio.

En **Actividad** figura con **Quién: Tienda online** y el detalle del presupuesto con su número y el cliente.

## Cambiar de tienda con un comprobante abierto

Si con un comprobante abierto cambiás la tienda activa en la barra superior, el comprobante se cierra con el aviso «Cambiaste de tienda: cerramos el comprobante para no mezclar datos de dos tiendas.» No se pierde nada de lo ya guardado.

## Si algo no sale

| Mensaje | Qué significa y qué hacer |
|---|---|
| «Revisá los campos marcados antes de guardar.» | Falta un dato obligatorio (cliente, fecha, canal o tienda). Completá lo marcado en rojo. |
| «Otra persona modificó este comprobante mientras lo editabas. Recargá para ver sus cambios; no se guardó nada tuyo.» | Dos personas editaron a la vez. Hacé clic en **Recargar** y volvé a cargar tu cambio. |
| «Este comprobante ya está cerrado: solo se puede consultar.» | La factura ya fue confirmada (o anulada). No admite cambios. |
| «Ingresá una cantidad entera de 1 a 99999.» | La cantidad tiene que ser un número entero. |
| «Ingresá un precio de cero o más, con hasta dos decimales.» | El precio manual no es válido. |
| «No hay stock suficiente para confirmar. Corregí estas líneas y volvé a intentar» | Cambiá el depósito o bajá la cantidad de las líneas que se listan. |
| «No pudimos confirmar la factura. No se descontó nada: probá de nuevo.» | Falló la confirmación y no se movió stock. Reintentá. |

## Preguntas frecuentes

**¿Puedo cargar una venta con un producto sin stock?** Podés guardar el borrador con el aviso de faltante, pero no confirmar la factura hasta elegir otro depósito o bajar la cantidad. Los productos «A pedido» no tienen este límite.

**¿Dónde se elige la forma de pago?** No se elige al crear el comprobante: se registra al cobrar. Ver [Cobros y conciliación](ventas-cobros-y-conciliacion.md).

**¿Puedo vender por Mercado Libre?** Por ahora no: el canal Mercado Libre todavía no está disponible.
