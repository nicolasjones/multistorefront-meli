---
owner: producto
sources:
  - apps/web/src/pages/stock/ingresos.tsx
---

# Registrar un ingreso de mercadería

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../ingreso-de-mercaderia.md).

## Para qué sirve

Registrar la mercadería que llega de un proveedor: el stock sube en el momento en el depósito elegido y queda un historial con la fecha, el producto, la cantidad, el destino, el nombre de la compra, el proveedor y quién lo cargó. Un error no se edita ni se borra: el ingreso se **anula con un motivo**.

## Quién puede hacerlo

| Rol | Qué puede hacer |
|---|---|
| Administrador, Operador, Depósito | Registrar y anular ingresos |
| Administrador | Además, actualizar el costo de los productos desde el ingreso (ver más abajo) |
| Consulta, Mostrador, Administración | Ver el historial. No ven el formulario ni el botón **Anular** |

## Dónde está

**Stock → Ingreso de mercadería**. La pantalla tiene dos solapas: **Ingresos** (el formulario **Nuevo ingreso**, el panel **Stock resultante** y **Últimos ingresos**) y **Archivo anterior al sistema** (ingresos viejos, solo para consultar).

![Pantalla Ingreso de mercadería con el formulario Nuevo ingreso completado y el panel Stock resultante](img/ingreso-de-mercaderia/01-formulario.png)

*Nuevo ingreso: a nombre de quién, proveedor, fecha, remito, depósito de destino y las líneas de productos. A la derecha, el stock resultante.*

## Registrar un ingreso

![Lista desplegada de Compra a nombre de, con las empresas, Todas las empresas y Mercado Libre](img/ingreso-de-mercaderia/10-compra-a-nombre-de.png)

1. En **Compra a nombre de**, abrir la lista y elegir a nombre de quién se hizo la compra: una empresa, **Todas las empresas**, **Mercado Libre** o un nombre agregado antes. Viene la empresa elegida en la barra superior (con «Todas mis empresas» arranca sin elegir) y lo elegido a mano no cambia al cambiar de empresa en la barra. Si el nombre no está, escribirlo en «Buscar o escribir uno nuevo» y pulsar **+ Agregar «nombre»**: no se repiten nombres (no importan mayúsculas ni espacios de los extremos) ni se puede usar el de una empresa. Cada organización admite hasta 200 nombres agregados.
2. Elegir el **Proveedor**.
3. Revisar la **Fecha** (hoy por defecto; no puede ser futura).
4. Si corresponde, escribir el **Remito o factura de compra** (opcional, hasta 100 caracteres).
5. Revisar el **Depósito de mercadería de destino**. Viene el depósito por defecto; para ingresar en otro, pulsar su nombre. Solo aparecen los depósitos activos.
6. En **Producto 1**, buscar y elegir el producto. Cargar la **Cantidad** (también con los botones + y −) y el **Costo unit. USD** (opcional: sin costo, el ingreso se guarda igual).
7. Para agregar más productos, pulsar **Agregar producto**. El ícono del tacho quita una línea. Debajo se ve el total, por ejemplo «12 unidades en 1 producto». Un ingreso admite hasta 100 productos y un producto no se puede repetir.
8. Revisar **Stock resultante**: por cada producto muestra las unidades de cada depósito, cuántas quedan en el de destino (por ejemplo «4 → 16») y el total.
9. Si el rol lo permite, marcar **Actualizar el costo del producto con este ingreso** (ver abajo).
10. Pulsar **Registrar ingreso**. Aparece «Ingreso registrado» con las unidades y el depósito, y el ingreso aparece en **Últimos ingresos**.

**Limpiar** vacía el formulario (y suelta la orden, si había una) sin tocar lo ya registrado.

### Traer los productos de una orden de compra

Si la mercadería que llegó es la de una [orden de compra](stock-unico-y-alertas.md#ordenes-de-compra-armar-un-pedido-rapido-f-prv-10), no hace falta cargar los productos a mano:

1. Arriba a la derecha de **Nuevo ingreso**, abrir **Traer de una orden…** y elegir, por ejemplo, «Orden 14 · pedida por Emilse». Solo aparecen las órdenes **emitidas** de la empresa activa de la barra superior (con «Todas mis empresas», las de todas las empresas a las que tenés acceso).
2. Se cargan sus productos y cantidades y aparece «Cargamos los productos de la orden 14. Revisá las cantidades que llegaron.». Si la orden tenía un producto dado de baja, se avisa y no se carga.
3. Corregir lo que llegó de verdad: las cantidades se pueden cambiar, se pueden quitar productos y sumar otros. Si la orden tiene proveedor, viene elegido (se puede cambiar); si no lo tiene, elegir el **Proveedor** del ingreso: la orden lo toma al recibirse.
4. Pulsar **Registrar ingreso**. El stock sube por lo ingresado (no por lo pedido), la orden queda **Recibida** con la fecha del ingreso y aparece «Orden 14 recibida». Si la pidió otra persona, el mensaje agrega «· le avisamos a Emilse que llegó su pedido» (recibe el aviso «Llegó tu pedido» en su campanita y por correo). En **Últimos ingresos** el ingreso muestra «Orden 14», que abre la orden, y en el detalle de la orden se ve el ingreso.

### Cargar el ingreso desde un Excel

Si el remito tiene muchas líneas, podés cargarlas desde una planilla:

1. Pulsá **Descargar plantilla** (arriba a la derecha de **Nuevo ingreso**) y completá las columnas `sku` y `cantidad`, una fila por producto. Hasta 500 filas y 2 MB.
2. Pulsá **Subir Excel** y elegí el archivo. Se cargan los productos reconocidos (reemplazan lo que había) y aparece, por ejemplo, «Cargamos 2 productos del Excel. 1 fila no se reconoció: SKU 9999x.», con el motivo de cada fila que no se pudo cargar (SKU inexistente, repetido, producto inactivo, cantidad inválida).
3. Revisá las cantidades, elegí el **Proveedor** y pulsá **Registrar ingreso**: recién ahí sube el stock. Subir el Excel no registra nada.

Si el archivo no es un `.xlsx`, está vacío, no tiene las columnas `sku` y `cantidad` o pasa los límites, se rechaza con un mensaje y el formulario queda como estaba. El Excel y la orden se excluyen: subir un Excel suelta la orden que hubieras traído, y traer una orden reemplaza lo del Excel. Un ingreso admite hasta 100 productos: si el Excel trae más, se cargan los primeros 100 y se avisa cuántos quedaron para otro ingreso. Cambiar de empresa en la barra superior no borra las líneas del Excel.

Elegir la opción vacía **Traer de una orden…** quita la orden y deja las líneas como un ingreso común. La fecha del ingreso no puede ser anterior a la de la orden, y si mientras tanto otra persona recibió o anuló la orden, el registro se rechaza completo (no se mueve stock) y hay que elegir otra. Si cambiás la empresa activa con una orden cargada, se descarta con un aviso y hay que traerla de nuevo. Anular el ingreso **no** vuelve a abrir la orden. No se avisa a quien pidió si es quien registra el ingreso, si ya no tiene acceso a Stock o a la tienda de la orden, si apagó «Llegó tu pedido» en **Avisos por correo** o si no tiene correo registrado; en esos casos el mensaje es solo «Orden 14 recibida».

![Panel Stock resultante con tres productos: unidades por depósito, el cambio en el depósito de destino y el total](img/ingreso-de-mercaderia/11-stock-resultante.png)

*Stock resultante: cómo queda cada producto antes de registrar.*

Cuando el ingreso incluye un producto que tenía pedidos esperando mercadería, esos pedidos quedan marcados
**Para avisar** en **Ventas → Faltantes de despacho**: el sistema los señala para avisar al cliente, pero no manda
ningún correo por su cuenta. Ver [Avisar a los clientes cuando vuelve a haber stock](ventas-avisos-de-faltantes.md).

![Formulario Nuevo ingreso con tres productos cargados, con su cantidad y su costo unitario en dólares](img/ingreso-de-mercaderia/03-formulario-varias-lineas.png)

*Un ingreso con tres productos: cada línea lleva su cantidad y su costo. Abajo se ve el total de unidades.*

El registro es todo o nada: si una línea tiene un problema, no se guarda ninguna. Un doble clic no registra el ingreso dos veces.

### Datos a tener en cuenta

- **Cantidad**: número entero, de 1 en adelante.
- **Costo unit. USD**: el costo de una unidad en dólares, de cero en adelante, con hasta dos decimales. Es **opcional**: si queda vacío, la línea se guarda **sin costo** (que no es lo mismo que costo cero) y, aunque esté marcado **Actualizar el costo del producto con este ingreso**, esa línea no cambia el costo del producto.
- **Compra a nombre de** solo indica a nombre de quién se compró. «Todas las empresas», «Mercado Libre» y los nombres agregados son solo un nombre: no crean empresas, no facturan ni separan stock. El stock es uno solo y lo ven todas las tiendas.
- El producto no tiene que estar asignado al proveedor elegido. Si coincide, la pantalla lo indica: «Proveedor del producto: coincide».
- La mercadería entra al **depósito de destino elegido**. Después se puede mover con un traslado ([ver cómo](stock-depositos-y-reservas.md)).
- El proveedor tiene que estar activo (ver [Proveedores](proveedores.md)).

### Actualizar el costo del producto

Al marcar **Actualizar el costo del producto con este ingreso**, el costo de cada producto del ingreso pasa a ser el cargado. El precio de venta **no cambia**. Esta casilla solo aparece para quien tiene permiso sobre la rentabilidad (hoy, el Administrador). Más sobre costos y márgenes en [Rentabilidad](rentabilidad.md).

![Formulario Nuevo ingreso con la casilla Actualizar el costo del producto con este ingreso marcada y el botón Registrar ingreso resaltado](img/ingreso-de-mercaderia/04-costo-y-registrar.png)

*La casilla de costo (1) y **Registrar ingreso** (2), que confirma; hasta ahí no se guarda nada.*

### Si algo no sale

| Mensaje | Qué significa y qué hacer |
|---|---|
| «Elegí a nombre de quién es la compra.» / «Elegí el proveedor.» / «Elegí la fecha del ingreso.» | Falta completar ese campo |
| «Agregá al menos un producto para registrar el ingreso.» | Cargar al menos una línea |
| «Elegí un producto.» / «No repitas el mismo producto.» | Revisar las líneas |
| «Costo en USD con hasta dos decimales.» | Corregir el costo |
| «La fecha no puede ser futura.» | Elegir hoy o una fecha anterior |
| «El comprobante admite hasta 100 caracteres.» | Acortar el remito o factura |
| «Tu rol no puede actualizar el costo de los productos. Destildá la opción e intentá de nuevo.» | Desmarcar la casilla del costo y registrar |
| «Elegí un proveedor activo de la organización.» | El proveedor está desactivado; elegir otro o reactivarlo |
| «Revisá los productos: alguno no existe, está inactivo o es de otra organización.» | Cambiar el producto que corresponda |
| «Este ingreso ya fue registrado. Recargá el historial para verlo.» | No volver a cargarlo: ya está en el historial |
| «Ese depósito ya no está disponible. Elegí otro.» | El depósito se desactivó; elegir otro |
| «Este ingreso ya había quedado registrado en el depósito anterior y no se volvió a cargar…» | El primer envío sí había entrado. Revisarlo en **Últimos ingresos** y, si el depósito no era el correcto, anularlo y cargarlo de nuevo |
| «No pudimos registrar el ingreso. Intentá de nuevo.» | No se guardó nada; reintentar |

## Ver el historial de ingresos

Debajo del formulario está **Últimos ingresos**, de lo más reciente a lo más antiguo, con una fila por producto y la cantidad de líneas junto al título.

![Historial de ingresos de mercadería con producto, cantidad, destino, tienda, proveedor, operador y estado](img/ingreso-de-mercaderia/02-historial.png)

*Historial: cada línea muestra su estado y, si corresponde, el botón Anular.*

| Columna | Qué significa |
|---|---|
| **Fecha** | Día del ingreso |
| **Producto** | Nombre y SKU |
| **Cantidad** | Unidades que entraron (por ejemplo +53) |
| **Destino** | Depósito al que entró |
| **A nombre de** | Lo elegido en «Compra a nombre de» (empresa o nombre) |
| **Proveedor** | A quién se le compró |
| **Operador** | Quién lo registró |
| **Estado** | **Registrado** o **Anulado** (con su motivo) |

Para encontrar un ingreso, usar **Ver compras de** (arriba a la derecha: «Todas las compras», una empresa o un nombre, con buscador) y los filtros **Desde**, **Hasta**, **Proveedor**, **Producto** y **Operador**; se pueden combinar. **Limpiar filtros** vuelve a la lista completa. Sin resultados aparece «No hay ingresos con esos filtros.» La lista carga de a 25 líneas: al llegar al final se cargan solas, o se puede pulsar **Cargar más** al pie.

![Historial de ingresos con los filtros Desde, Hasta, Proveedor y Ver compras de resaltados](img/ingreso-de-mercaderia/05-historial-filtros.png)

*Filtros del historial: **Desde** (1), **Hasta** (2), **Proveedor** (3) y **Ver compras de** (4). Se combinan entre sí.*

![Historial filtrado por un proveedor con dos ingresos en estado Anulado y su motivo debajo](img/ingreso-de-mercaderia/06-ingreso-anulado.png)

*Un ingreso **Anulado** muestra su motivo debajo del estado y ya no tiene el botón **Anular**.*

La solapa **Archivo anterior al sistema** muestra los ingresos del sistema anterior (Fecha, Producto, Cantidad, Proveedor, Operador). Es solo de consulta y no modifica el stock.

![Solapa Archivo anterior al sistema con el aviso de solo consulta y la lista de ingresos viejos](img/ingreso-de-mercaderia/08-archivo-anterior.png)

*Archivo anterior al sistema (1): ingresos viejos, solo para consultar.*

Con el rol Consulta (o cualquier rol que solo pueda mirar) la pantalla muestra el aviso «Tu rol puede ver el historial, pero no registrar ingresos de mercadería.» y el historial, sin formulario ni botón **Anular**. En la columna **Proveedor** puede aparecer «Proveedor no disponible» si tu rol no tiene acceso a Proveedores.

![Pantalla de Ingreso de mercadería vista con el rol Consulta: aviso de solo lectura y el historial](img/ingreso-de-mercaderia/09-rol-consulta.png)

*Así se ve la pantalla con el rol Consulta.*

## Anular un ingreso

Sirve ante un error de carga o cuando la mercadería nunca llegó.

1. En **Últimos ingresos**, buscar la línea y pulsar **Anular** (solo aparece en ingresos **Registrado**).
2. Se abre **Anular ingreso**: avisa que se van a dar de baja las unidades del ingreso y que no se puede deshacer.
3. Escribir el **Motivo de la anulación** (entre 3 y 500 caracteres).
4. Pulsar **Anular ingreso**. Aparece «Ingreso anulado».

![Diálogo Anular ingreso con el aviso de que no se puede deshacer y el motivo escrito](img/ingreso-de-mercaderia/07-dialogo-anular.png)

*Pasos 2 y 3: el diálogo avisa que no se puede deshacer y pide el motivo. **Cancelar** cierra sin anular.*

El stock baja en todas las cantidades del ingreso, descontando del depósito donde habían entrado. El ingreso queda en el historial como **Anulado**, con su motivo.

| Mensaje | Qué significa y qué hacer |
|---|---|
| «No hay stock suficiente para anular: parte de la mercadería ya se movió.» | Parte de esas unidades ya se vendió o se movió. No se anula nada; corregir con un movimiento de stock |
| «Ese ingreso ya está anulado.» | No hay nada más que hacer |

## Preguntas frecuentes

**¿Se puede editar un ingreso?** No. Se anula con motivo y se carga de nuevo correctamente.

**¿Se puede cargar un ingreso con la fecha de otro día?** Sí, de hoy o anterior; no futura.

**El formulario no aparece.** Solo quienes editan el stock pueden registrar ingresos.

**¿El costo es obligatorio?** No. Sin costo, la línea se guarda así y el producto no cambia de costo. Después se puede ver el costo de cada compra en la [evolución del costo del proveedor](proveedores.md#ver-la-evolucion-del-costo-de-un-producto).

**Con el costo vacío, ¿el producto queda sin costo?** No: el costo del producto solo cambia con la casilla **Actualizar el costo del producto con este ingreso** marcada y un costo en esa línea.

> Nota (MSF-1106): al cambiar la empresa activa, el historial de ingresos cierra con aviso una anulación abierta.
