---
owner: producto
sources:
  - apps/web/src/components/ventas/EnvioMotoDialog.tsx
  - apps/web/src/components/ventas/MercaderiaEnvioMotoDialog.tsx
  - apps/web/src/components/ventas/RendicionMotosDialog.tsx
  - apps/web/src/components/ventas/ResumenMercaderiaMotos.tsx
  - apps/web/src/lib/ventas/enviosMoto.ts
  - apps/web/src/lib/ventas/enviosMotoRendicion.ts
  - apps/web/src/pages/ventas/transportes/TransportesMotos.tsx
---

# Envíos en moto: registrar y rendir

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../ventas-motos.md).

## Para qué sirve

Cuando entregás con **mensajería propia (motos)**, cada envío se registra con quién lo lleva (el **mensajero**), la **guía** si la hay, el **costo de envío** y lo que el cliente **abona al recibir**. Después, cuando el mensajero te devuelve la plata, **rendís** esas entregas, una por una o en lote. Al rendir, el dinero queda cobrado en la factura.

## Quién puede hacerlo

| Tarea | Quién |
|---|---|
| Ver los envíos | Quien tiene Ventas en lectura o edición **en la tienda del envío** |
| Registrar, editar y marcar «Enviado» | Operador y Administrador con edición de Ventas en la tienda (Mostrador no registra) |
| **Rendir** | Solo el Administrador |

## Dónde lo encontrás

**Ventas → Transportes**, pestaña **Motos**. Contrarreembolsos sigue siendo la pestaña que se abre por defecto. Arriba ves la tarjeta **Motos sin rendir** (suma de lo que abonan los envíos todavía sin rendir y cuántas entregas son).

## Qué facturas se pueden enviar en moto

- Solo **facturas emitidas** (confirmadas o en cualquier otro estado que no sea borrador ni anulada) cuya forma de envío es de tipo moto y de la misma tienda. Un presupuesto, un **borrador** o una factura **anulada** no se ofrecen; si probás registrar sobre un borrador, el sistema pide confirmarlo antes.
- Cada factura tiene **un solo envío**: no se puede registrar dos veces.

## Registrar un envío

1. Hacé clic en **Registrar envío** y elegí la factura (se busca por número o por cliente).
2. Escribí el **Mensajero**, la guía (opcional), el **Costo de envío** y **Abona al recibir**.
3. Marcá **Enviado** cuando salga y guardá. Mientras no se rinda, podés **Editar** el envío.

### Envíos por cambio (el mensajero lleva mercadería)

1. En **Registrar envío** elegí el motivo **Cambio** (necesitás estar en una tienda, como en la devolución).
2. Escribí el **Cliente** y el **Mensajero**, y en **Productos que lleva** buscá cada producto y poné su cantidad (hasta 20 productos, de 1 a 999 unidades). Un producto con variantes todavía no se puede enviar por cambio.
3. Al guardar, el aviso dice **Envío registrado · descontado del stock**: los productos salen del stock en ese momento. Si falta stock de alguno no se registra nada. Editar el envío después no toca el stock.

### Cerrar la mercadería producto por producto

Al tocar la etiqueta de la columna **Mercadería** se abre **Mercadería del envío**. Cada producto que lleva la moto se cierra como:

- **Entregado**: el cliente lo recibió («Entregado al cliente»).
- **Volvió**: en un Cambio se suma al stock («Volvió: sumado al stock»); en una Venta no mueve stock y el aviso dice que hagas la nota de crédito para sumarlo.
- **No apareció**: el stock queda descontado y la unidad queda pendiente a nombre del mensajero.

Con **+ Trajo un producto del cliente** anotás lo que la moto trae (una unidad por vez, hasta 20): lo cerrás como **En buen estado** (suma al stock; necesitás permiso de edición en Stock, si no el botón aparece deshabilitado) o **Fallado** (se aparta: no se vende). Un producto cerrado no se reabre. La etiqueta de la tabla cuenta «N en la calle», «N sin aparecer», «Trajo: revisar», «A retirar» o «Cerrado».

### Resumen por mensajero

Debajo de la tabla de envíos hay un resumen con las columnas **Mensajero**, **Unidades en la calle** y **No aparecieron**. Cuenta lo que cada mensajero lleva sin cerrar y lo que marcaste como «No apareció»; «Juan» y « juan » son la misma persona. Solo salen los mensajeros que tienen algo pendiente. Respeta el filtro **Tienda** y se actualiza solo cada vez que cerrás un producto. En la barra de arriba, junto al total de envíos, aparece «N unidades en la calle» con la suma de todos los mensajeros.

### Envíos por devolución (a retirar mercadería)

1. En **Registrar envío** elegí el motivo **Devolución**.
2. Escribí el **Cliente** (no lleva factura), el **Mensajero** y los importes. Necesitás estar en una tienda: si tenés **Todas las tiendas** en el filtro y más de una tienda, primero elegí una.
3. En la tabla, la columna **Mercadería** muestra **A retirar**; al tocarla ves la mercadería del envío. Las ventas muestran **Cerrado** cuando todo está cerrado.

Un envío por devolución se edita, se rinde y cuenta en «Motos sin rendir» como cualquier otro; el efectivo que rinde no genera un cobro porque no hay factura.

## Rendir

Activá la llave **Rendido** de una fila o tildá varias y usá **Rendir seleccionados** (el lote tiene que ser de **un solo mensajero**). Un diálogo muestra los totales. El **total de la rendición es lo que abonaron los clientes**; el costo se muestra aparte y el neto es informativo.

**Rendir cobra la factura.** Por cada entrega rendida se registra un cobro en la factura por el menor valor entre lo que abonó el cliente y lo que la factura todavía debe (saldo neto: total menos cobros menos notas de crédito). Ese cobro figura como cobro de contrarreembolso, y la factura pasa a **Cobrada** si queda sin saldo. Si el abono es 0, o la factura ya no debe nada, el envío se rinde sin cobro. La rendición es **todo o nada** y **no se puede revertir** desde la pantalla.

Si la factura no tiene forma de pago, se usa la forma «Contrarreembolso» activa de la tienda; si no hay ninguna, la rendición no se hace.

## Casos especiales

- **Factura anulada después de registrar el envío:** el envío queda **bloqueado** («Factura anulada» y el motivo): no se puede editar ni rendir, y no suma en «Motos sin rendir». Los ya rendidos no cambian.
- **Factura en borrador con abono:** aparece «Confirmá la factura antes de rendir» y no se puede rendir hasta confirmarla.
- **Nota de crédito posterior:** baja el **abono pendiente** de los envíos sin rendir hasta el saldo neto de la factura. Los ya rendidos no se tocan, y si la nota se anulara el abono no vuelve a subir.
- Al cambiar de tienda en la barra superior, la pantalla se recarga y cualquier diálogo abierto se cierra con aviso.

Ver también: [Cobros y conciliación](ventas-cobros-y-conciliacion.md) y [Catálogos de ventas](ventas-catalogos.md). Detalle técnico: [Ventas en moto (técnico)](../tecnico/ventas-motos.md).

<!-- TODO (dueño: documentación de producto): rehacer con `pnpm docs:capturas` las capturas de la pestaña Motos (registro, mercadería del envío, cierre por producto, resumen por mensajero y rendición). Necesitan el stack local con el dataset demo; seguimiento trazado en MSF-1122. -->
