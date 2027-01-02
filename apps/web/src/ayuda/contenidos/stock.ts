import type { AyudaPorDestino } from '../tipos'

export const ayudaStock: AyudaPorDestino = {
  stock: {
    titulo: 'Stock',
    resumen:
      'Muestra cuánto hay de cada producto: stock, reservado, disponible, Mercado Libre, mínimo, estado y último movimiento. Con permiso de edición se pueden registrar movimientos, definir el mínimo y trasladar mercadería entre depósitos. Los administradores también gestionan los motivos de movimiento.',
    pasos: [
      'Buscar por nombre o SKU, o filtrar por depósito, estado y tienda.',
      'Elegir «Por categorías» para agrupar y sumar. «Reservado» = vendido «a pedido», a la espera de mercadería.',
      'Pulsar «Nuevo movimiento» (o «Movimiento» en la fila) para registrar una entrada, una salida o un ajuste.',
      'Usar «Editar mínimo» para definir desde qué cantidad el producto se considera con stock bajo.',
      'Pulsar «Trasladar» para pasar unidades de un depósito a otro.',
    ],
  },
  'stock-movimientos': {
    titulo: 'Movimientos',
    resumen:
      'Es el historial de todo lo que entró, salió o se ajustó en el stock: fecha, producto, depósito, cantidad, motivo, nota y quién lo registró. Es solo de consulta: los movimientos registrados no se modifican. También ofrece un resumen por producto, en lista o por categorías.',
    pasos: [
      'Elegir un producto en «Filtrar por producto» para ver solo sus movimientos.',
      'Revisar el motivo, la nota y el responsable de cada movimiento.',
      'Mirar el resumen por producto, arriba del historial: ventas de 30 días, queda, reservado y disponible.',
    ],
  },
  'stock-ingresos': {
    titulo: 'Ingreso de mercadería',
    resumen:
      'Sirve para registrar la mercadería que llega de un proveedor: sube el stock del depósito elegido y queda el historial de cada ingreso. Con permiso de edición en Stock se pueden cargar ingresos y anularlos con un motivo; con solo lectura se ve el historial. Si la mercadería es la de una orden de compra, se puede traer la orden para cargar sus productos y dejarla recibida al registrar; si viene en una planilla, «Subir Excel» carga las líneas (sku y cantidad) para revisarlas antes de registrar. Hay una pestaña aparte para consultar el archivo anterior al sistema.',
    pasos: [
      'Elegir «Compra a nombre de» (o agregar un nombre), el proveedor, la fecha, el remito y el depósito de destino.',
      'Si corresponde, traer una orden («Traer de una orden…») o cargar un Excel («Subir Excel») y corregir las cantidades.',
      'Agregar cada producto con su cantidad y su costo unitario en USD, y revisar el panel «Stock resultante».',
      'Pulsar «Registrar ingreso» para actualizar el stock.',
      'Ante un error, anular el ingreso desde «Últimos ingresos» indicando el motivo.',
    ],
  },
  'stock-depositos': {
    titulo: 'Depósitos de mercadería',
    resumen:
      'Lista los depósitos donde guardás mercadería, con su dirección, la cantidad de productos con stock, las unidades y qué empresas venden desde cada uno. Solo los administradores crean y editan depósitos; el resto puede consultarlos. Los depósitos no se borran: se desactivan.',
    pasos: [
      'Elegí la empresa en la barra superior para ver los depósitos desde los que vende.',
      'Pulsá «Nuevo depósito de mercadería» para crear uno.',
      'Pulsá «Usar por defecto» en el depósito principal: recibe los ingresos y aparece primero en los selectores.',
      'Para dejar de usar un depósito, apagá «Activo»; antes trasladá su stock. El depósito por defecto no se puede apagar.',
    ],
  },
  'stock-ordenes-compra': {
    titulo: 'Órdenes de compra',
    resumen:
      'Son los pedidos de mercadería que le hacés a un proveedor. Se arman en segundos: el proveedor es opcional («Sin definir») y se puede completar después, y cualquier producto se puede agregar, esté o no en alerta de reposición. Cada orden tiene un número y quién la pidió («Pedido por»), y pasa por tres estados: emitida, recibida o anulada. «Marcar como recibida» no mueve el stock: la mercadería entra por «Ingreso de mercadería», que puede traer la orden. Con solo lectura ves las órdenes; con permiso de edición en Stock las creás, las marcás como recibidas o las anulás.',
    pasos: [
      'Pulsá «Nueva orden de compra» y elegí la empresa; el proveedor es opcional.',
      'Buscá un producto por SKU o nombre y pulsá Enter, o sumá los que están por faltar.',
      'Ajustá las cantidades y pulsá «Crear orden».',
      'Con «Ver» definís el proveedor pendiente, recibís la orden o la anulás con motivo.',
      'Filtrá por estado o empresa; «Cargar más» trae más órdenes.',
    ],
  },
}
