---
owner: producto
sources:
  - apps/web/src/pages/consultas
---

# Consultas de las tiendas online

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../consultas.md).

## Para qué sirve

Cuando alguien te escribe desde la tienda online, el mensaje llega acá. La bandeja de Consultas junta todo en un solo lugar para que el equipo sepa qué consultas llegaron, quién se está ocupando y cuáles ya se resolvieron.

## Qué es una consulta

Hay tres formas de que llegue una:

- **Formulario**: la persona completó el formulario de contacto de la tienda con su nombre, un dato de contacto y un mensaje.
- **WhatsApp**: la persona tocó el botón de WhatsApp de un producto en la tienda. Queda registrado el producto que le interesaba, aunque no haya dejado mensaje.
- **Pedido**: la persona armó una **lista de pedido** en la tienda (varios productos con sus cantidades) y la envió sin pagar. Es una función que el equipo técnico activa para la tienda: si no está activada, esta forma no aparece. Lo explicamos abajo en [Atender un pedido de la tienda](#atender-un-pedido-de-la-tienda).

Las respuestas **se dan por fuera del sistema**, por correo o por WhatsApp. En Consultas solo registrás si ya fue atendida.

## Quién puede hacerlo

| Rol | Qué puede hacer |
|---|---|
| Quien tiene permiso de edición en Consultas | Ver todo, asignar responsable, cambiar el estado, anotar, responder y administrar las respuestas rápidas. |
| Quien tiene solo lectura | Ve la bandeja y el detalle, sin cambiar nada («Solo lectura: tu rol puede ver las consultas pero no cambiarlas.»). |

El Administrador define el permiso de cada rol en **Administración → Roles y permisos**. Si tu rol no incluye Consultas, no vas a ver la opción en el menú.

## Dónde lo encontrás

Menú lateral **Canales → Consultas**. Al lado del nombre aparece el número de consultas nuevas sin atender.

![Bandeja de Consultas con las solapas de tienda, el buscador, los botones de estado y la tabla de consultas con su contacto, producto y origen](img/consultas/01-bandeja.png)

*La bandeja de Consultas, con datos de ejemplo.*

## Cómo se ve la bandeja

Cada fila es una consulta, de la más nueva a la más vieja. La lista carga de a 25: cuando llegás al final se siguen cargando solas, o apretá **Cargar más** al pie. Ver [Cómo se muestran las listas](listados.md).

| Columna | Qué muestra |
|---|---|
| **Estado** | Nueva, En curso o Resuelta. |
| **Cuándo** | Día y hora en que llegó. |
| **Empresa** | La tienda a la que le escribieron. |
| **Contacto** | El nombre (hacé clic para abrir la consulta) y su correo o teléfono. |
| **Producto** | El producto de interés, o «Sin producto». En un pedido dice «Pedido de 3 productos» (o «Pedido de 1 producto»). |
| **Origen** | Formulario, WhatsApp o Pedido. |

## Filtrar y buscar

- **Tienda**: «Todas las tiendas» o una en particular. También se filtra con la empresa elegida en la barra superior.

![Filtro de tienda con San Javucho elegido](img/consultas/04-filtro-tienda.png)

*Elegí una tienda (1) para ver solo sus consultas.*

- **Buscar consultas**: escribí parte del nombre, del producto o del mensaje.
- **Todas / Nuevas / En curso / Resuelta**: filtra por estado. En «Nuevas» ves entre paréntesis cuántas hay.

![Filtro de estado con Nuevas marcado y la lista de consultas nuevas](img/consultas/02-filtro-nuevas.png)

*Con «Nuevas» (1) ves solo las que nadie tomó.*

![Bandeja filtrada por estado Resuelta](img/consultas/03-filtro-resueltas.png)

*Con «Resuelta» ves las que ya fueron atendidas.*

- **Desde** y **Hasta**: acotan por fecha.

Si no hay coincidencias ves «Sin resultados para el filtro». Si todavía no llegó ninguna, «Todavía no hay consultas».

## Atender una consulta

1. Hacé clic en el nombre de la persona para abrir la consulta. Se abre una ventana con la tienda, el origen, el estado, el contacto, el producto de interés y el mensaje.

![Consulta recibida por el formulario de contacto, con estado, responsable y nota interna](img/consultas/05-detalle-formulario.png)

*Una consulta del formulario: tiene mensaje y el botón para responder por WhatsApp, porque dejó un teléfono.*

![Consulta recibida por WhatsApp, con el producto de interés](img/consultas/06-detalle-whatsapp.png)

*Una consulta de WhatsApp: muestra el producto que le interesaba y no trae mensaje propio.*

2. En **Responsable** elegí quién se ocupa, o «Sin responsable».
3. En **Estado** elegí Nueva, En curso o Resuelta.
4. En **Nota interna** anotá lo que el equipo necesite saber. Solo la ve el equipo, nunca la persona que escribió.
5. Hacé clic en **Guardar**.

### Atender un pedido de la tienda

Un pedido **no es una compra**: la persona no pagó nada y no se reservó stock. Es una lista de productos que quiere que le confirmes. Al abrirlo ves:

- **Pedido**: una tabla con cada producto, su código (SKU), la cantidad, el **precio de referencia** y el subtotal, y debajo el **total de referencia**. Son los precios tal como los vio la persona en la tienda al enviar el pedido: **no son firmes**, confirmalos al responder. En el celular cada producto aparece como una tarjeta.
- **Nota de la persona**: lo que escribió al enviar (si no escribió nada, dice «Sin nota»).
- **Cliente**: si la persona entró con su cuenta de la tienda, ves su número y su nombre. Si no, no aparece.

Lo que la persona escribió se muestra **tal cual**, como texto. Los productos sin precio dicen «Sin precio». Si no se pueden cargar los productos del pedido aparece «No pudimos cargar los productos del pedido.» con el botón **Reintentar**.

**Responder por correo** o **Responder por WhatsApp** abre tu aplicación con un mensaje que ya lista los productos y dice que vas a confirmar disponibilidad y precio. Como siempre, el sistema no envía nada por vos.

**Crear presupuesto** (si tu rol puede editar Ventas): genera un presupuesto de Ventas con los productos del pedido y te lleva a él. Es un presupuesto normal: el precio **no** copia el de referencia, lo calcula el sistema para el cliente de la consulta (si la persona no tenía cuenta, para Consumidor final) y vos lo revisás antes de enviarlo. Los productos que ya no existen en el catálogo no se pasan y el aviso te dice cuántos fueron. El botón no cambia el estado de la consulta ni envía nada: seguís respondiendo por correo o WhatsApp y marcás la consulta como siempre.

Cada persona puede mandar hasta 5 pedidos o consultas por hora; si manda más, la tienda le pide esperar. Los pedidos **no se borran solos**: quedan guardados con el nombre, el contacto, la nota y los productos de la persona. Si tenés que borrar uno, pedíselo al equipo técnico.

### Responder desde la consulta

Si el contacto es un correo o un teléfono, aparece el botón **Responder por correo** o **Responder por WhatsApp**. Se abre tu aplicación de correo o WhatsApp con un mensaje inicial. El sistema no envía nada por vos: mandás el mensaje desde esa aplicación.

Al responder, una consulta Nueva pasa a **En curso** y, si no tenía responsable, queda a tu nombre. Una consulta En curso o Resuelta conserva su estado.

### Usar una respuesta rápida

Si el equipo guardó textos frecuentes para esa tienda, en el detalle aparece **Respuesta rápida**. Elegí uno y después tocá **Responder por correo** o **Responder por WhatsApp**: el mensaje inicial se abre con ese texto y las variables ya completadas. Si no elegís ninguno, se usa el texto de siempre.

Las respuestas rápidas no envían nada: solo arman el mensaje que abrís en tu correo o WhatsApp. El sistema no sabe si el mensaje salió. Para crearlas o cambiarlas, mirá [Respuestas rápidas](contactos.md#respuestas-rapidas).

### Sumar la consulta a la libreta de contactos

En el detalle de la consulta podés guardar a la persona en la libreta de **Contactos**. Si todavía no está, aparece **Crear contacto**; si ya está vinculada, aparece **Contacto en la libreta** con un enlace a su ficha. El formulario trae el nombre y el contacto de la consulta, y al guardar la consulta queda vinculada. Ver [Contactos](contactos.md#crear-un-contacto).

## Avisos de consultas nuevas

Cada consulta nueva (también cada pedido, con el resumen de los productos) genera un aviso por correo para las personas que tienen acceso a Consultas y mantienen activado el aviso «Consulta nueva». Si llegan varias seguidas, se juntan en un solo correo. Cada persona activa o desactiva este aviso desde su cuenta; mirá [Avisos y listas configurables](avisos-y-listas.md).

## Estados

En la bandeja siempre existen tres estados:

| Estado | Cuándo usarlo |
|---|---|
| **Nueva** | Llegó y nadie la tomó. |
| **En curso** | Alguien se está ocupando. |
| **Resuelta** | Ya fue atendida. |

![Consulta resuelta con responsable y nota interna](img/consultas/07-consulta-resuelta.png)

*Una consulta resuelta: queda con su responsable y la nota interna del equipo.*

El Administrador puede agregar más estados en **Administración → Listas configurables** (por ejemplo «Descartada»). Esos estados aparecen en el filtro de la bandeja y en el selector «Estado» de cada consulta. Los tres de arriba no se pueden desactivar ni renombrar. Si desactivás un estado, las consultas que ya estaban en él lo siguen mostrando y podés seguir guardando su nota o su responsable, pero no se lo puede elegir para otra consulta.

Cuando filtrás por una tienda distinta de la empresa de la barra superior, el número de «Nuevas» del filtro cuenta las de esa tienda y puede no coincidir con el del menú, que sigue a la barra superior.

## Cuánto tiempo se guardan los datos

Cuando una consulta lleva **24 meses sin actividad** (sin cambios de estado, responsable ni nota), el sistema la **anonimiza** solo, una vez por mes: el nombre, el contacto y el mensaje pasan a decir «[anonimizado]» y se borra la nota interna. La consulta no desaparece: siguen el producto, la tienda, el origen, el estado y las fechas, así que los reportes no cambian. Lo anonimizado no se puede recuperar.

Del mismo modo, la **nota** que la persona escribió al pedir un presupuesto desde la tienda se vacía sola a los 24 meses de enviado el presupuesto; el presupuesto y la venta como documento siguen como estaban.

Si una persona pide que borren sus datos antes de ese plazo, avisale al equipo técnico: puede suprimir sus consultas, los productos de sus pedidos y la nota de sus presupuestos de la tienda de una vez. Los presupuestos y las ventas como documento no se tocan.

## Si algo no sale

| Mensaje | Qué hacer |
|---|---|
| «La consulta cambió.» | Otra persona la modificó mientras la editabas. Hacé clic en **Recargar** y volvé a cargar tus cambios. |
| «No se guardó la consulta.» / «No pudimos guardar la consulta. Intentá de nuevo.» | Reintentá; si sigue, recargá la página. |
| «No se registró la respuesta.» | Se abrió tu aplicación, pero el cambio de estado no quedó guardado. Hacé clic en **Reintentar**. |
| «No encontramos esa consulta o no tenés acceso a ella.» | El enlace es viejo o es de otra tienda a la que no tenés acceso. |
| «No pudimos cargar las consultas.» | Hacé clic en **Reintentar**. |
| «Ya existe un contacto con ese correo o teléfono en esta empresa.» | La persona ya está en la libreta de esa tienda. Abrí el contacto existente o vinculá la consulta a él. Ver [Contactos](contactos.md). |

### Reportes de error

Si la tienda tiene encendida la opción «Reportar un error», los avisos de fallos de los visitantes llegan a esta bandeja con el origen **Error reportado**. Pueden venir sin nombre ni contacto: en ese caso se ve «Sin contacto» y no aparece el botón «Responder por». El resto (estado, responsable, nota) funciona igual.
