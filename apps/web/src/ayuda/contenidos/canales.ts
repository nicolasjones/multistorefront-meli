import type { AyudaPorDestino } from '../tipos'

export const ayudaCanales: AyudaPorDestino = {
  consultas: {
    titulo: 'Consultas',
    resumen:
      'Bandeja con los mensajes que llegan desde el formulario de contacto de las tiendas, el interés por WhatsApp desde las fichas de producto y los errores que reportan los visitantes. Cada consulta tiene un estado, el contacto, el producto y de qué tienda viene. El número junto al menú indica cuántas son nuevas.',
    pasos: [
      'Buscá o filtrá por estado y por fechas para encontrar una consulta.',
      'Tocá el nombre del contacto para abrir el detalle.',
      'Si podés editar, cambiá el estado, elegí un responsable y dejá una nota interna.',
      'Usá «Respuestas rápidas» para consultar los textos preparados.',
      'Un «Error reportado» puede venir sin nombre ni contacto: se ve «Sin contacto» y no se ofrece «Responder por».',
    ],
  },
  contactos: {
    titulo: 'Contactos',
    resumen:
      'Libreta de personas que consultan o compran, organizada por tienda. Cada contacto tiene su ficha con nombre, correo, teléfono, consentimiento e historial de consultas y compras. Podés crear contactos nuevos y, si hace falta, anonimizarlos.',
    pasos: [
      'Elegí una tienda con el filtro de empresas para acotar la lista.',
      'Buscá por nombre, correo o teléfono.',
      'Tocá un contacto para abrir su ficha e historial.',
      'Elegí una tienda y usá «Nuevo contacto» para crear uno.',
    ],
  },
  'control-publicaciones': {
    titulo: 'Control de publicaciones',
    resumen:
      'Registro de las publicaciones de Mercado Libre que el equipo sube o vincula, para dejar de llevarlo en un Excel. Cada una guarda el producto, la cuenta, la acción, la cantidad y el estado, y queda con la fecha y la persona que la cargó. El «Código web» es el del producto. «Suma stock» es solo una marca: no modifica el stock. Para registrar y editar hace falta permiso de edición en Mercado Libre; con lectura solo se consulta.',
    pasos: [
      'Elegir la tienda y acotar por persona, cuenta, período, fechas o estado; buscar por producto, SKU, código web o número de la publicación.',
      'Tocar «+ Registrar publicación», elegir el producto, la cuenta y el estado, y guardar.',
      'Tocar «Editar» en una fila para corregir los datos; la fecha y quién la cargó no cambian.',
      'Ver en «Historial» quién cambió qué y cuándo, y en «Productividad» cuánto cargó cada persona. Ambas son de solo lectura.',
      'Usar «Exportar» para bajar el Registro filtrado a Excel; «Importar Excel» muestra una vista previa antes de cargar.',
    ],
  },
  empresas: {
    titulo: 'Empresas',
    resumen:
      'Pantalla solo para administradores. Muestra las empresas o tiendas de la organización y si están activas o pausadas. Desde cada una podés editar sus datos y su regla de precios (la moneda es pesos argentinos y no se cambia), o entrar a la configuración de su tienda. También podés crear una empresa nueva.',
    pasos: [
      'Revisá el estado de cada empresa en la lista.',
      'Tocá «Editar» para cambiar los datos generales y, en «Precios y moneda», la regla de precios.',
      'Tocá «Tienda» para entrar a la configuración de su tienda online.',
      'Tocá «Nueva empresa» para crear otra.',
    ],
  },
  opiniones: {
    titulo: 'Opiniones',
    resumen:
      'Pantalla solo para administradores. Muestra las opiniones que los clientes dejan sobre tus productos, con sus estrellas y su texto. Una opinión nueva queda pendiente: solo las que aceptás se muestran en la tienda. Podés rechazarlas, con un motivo opcional, o eliminarlas junto con sus fotos. Cada opinión muestra sus fotos y los datos de compra del cliente, que solo ves vos.',
    pasos: [
      'Elegí la tienda con el filtro de empresas, o mirá todas.',
      'Filtrá por Pendientes, Aceptadas, Rechazadas o Todas.',
      'Leé cada opinión, sus fotos y el recuadro del cliente (con lo que compró de ese producto) y pulsá Aceptar o Rechazar.',
      'Eliminar borra la opinión y sus fotos y no se puede deshacer; pide confirmación.',
      'Si el sistema te avisa que las opiniones están desactivadas, solo podés rechazar.',
    ],
  },
}
