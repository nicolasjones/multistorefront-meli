---
owner: producto
sources:
  - apps/web/src/components/navegacion/destinosPanel.ts
  - template-capabilities.json
---

# Qué podés hacer con el sistema

Este resumen cuenta, área por área, qué resuelve MSF. Cada área tiene su guía con el paso a paso. Lo que veas en tu menú depende de tu rol: [Usuarios y roles](usuarios-y-roles.md).

En todas las pantallas las listas se van cargando solas al bajar y las filas que son de un producto muestran su foto: [Cómo se muestran las listas](listados.md).

## Catálogo
Un solo catálogo de productos para todas las tiendas, con categorías, fotos y estado activo o inactivo. Cada tienda decide cuáles muestra. Guía: [Productos](catalogo-productos.md).

## Precios y dólar
- Precios y costos en pesos o en dólares, con **precios por escala** según la cantidad (x1, x5, x10, x50) y el IVA de cada categoría. Guía: [Precios e IVA](precios-e-iva.md).
- **Cotización del dólar** cargada una vez por día: al confirmarla se recalculan los precios en dólares. Guía: [Precios y dólar](precios-dolar.md).
- **Actualización masiva**: subir o bajar costo y precio de lista de muchos productos de una vez (por porcentaje o por planilla), con vista previa antes de aplicar. Exige edición de Productos en todas las tiendas y viene apagada por defecto en cada entorno. Guía: [Actualizar precios en bloque](precios-masivos.md).
- **Promociones de precio** por empresa, con fecha de inicio y fin: la tienda muestra el precio promocional con el anterior tachado. Vienen apagadas por defecto en cada entorno (las activa el equipo técnico). Guía: [Promociones de precio](promociones.md).

## Stock
Ver las existencias por producto y depósito, registrar movimientos, trasladar mercadería entre depósitos, reservar, hacer tomas de inventario, cargar y exportar stock y recibir avisos. Guías: [Movimientos](stock-movimientos.md) · [Depósitos y reservas](stock-depositos-y-reservas.md) · [Lotes e inventario](stock-lotes-e-inventario.md) · [Carga, exportación y avisos](stock-carga-exportacion-y-avisos.md).

## Reportes de inventario
Ver cuánto vale el inventario y qué productos están sin stock o con stock bajo, con el faltante sugerido y el proveedor, y descargar cualquiera de las dos tablas a una planilla. Guía: [Reportes de inventario](reportes-de-inventario.md).

## Compras
Registrar la mercadería que llega de un proveedor (con su costo, opcional) y mantener la lista de proveedores, con sus contactos y el historial de costo de cada producto. Guías: [Ingreso de mercadería](ingreso-de-mercaderia.md) · [Proveedores](proveedores.md).

## Ventas
Armar facturas y presupuestos, buscar y anular comprobantes, imprimirlos, y vender en el mostrador escaneando el código de barras. Guías: [Venta de mostrador](ventas-mostrador.md) · [Comprobantes](ventas-comprobantes.md) · [Listado, estados y anulación](ventas-listado-estados-y-anulacion.md) · [Impresión](ventas-impresion.md).

## Cobros
Registrar cómo se cobra cada venta, conciliar transferencias y depósitos, controlar los contrarreembolsos y cerrar la caja del día. Guías: [Cobros y conciliación](ventas-cobros-y-conciliacion.md) · [Cierre de caja](ventas-cierre-caja.md).

## Despacho
Preparar y entregar los pedidos, y ver qué ventas quedaron con faltantes. Guía: [Despacho y faltantes](ventas-despacho-y-faltantes.md).

## Avisos de faltantes
Ver qué pedidos ya se pueden cubrir porque volvió a haber mercadería, y avisarle al cliente por correo. Guía: [Avisos de faltantes](ventas-avisos-de-faltantes.md).

## Devoluciones
Registrar devoluciones y reclamos (RMA) por producto. Guía: [Devoluciones](ventas-rma-devoluciones.md).

## Service técnico
Recibir equipos, seguir el estado de cada reparación, cargar mano de obra y repuestos, e imprimir la orden de ingreso y el remito de entrega. También se ven y se reparten las **comisiones** de los técnicos por la mano de obra de las reparaciones entregadas. Guías: [Service técnico](service-listado-items-impresion.md) · [Repuestos y stock](service-repuestos-y-stock.md) · [Comisiones](service-comisiones.md).

## Clientes
Ficha de cada cliente, con su tipo (minorista o mayorista), su descuento propio, su historial de compras y su saldo deudor (la cuenta corriente: qué comprobantes tiene abiertos y cuánto debe). Imprimir la etiqueta de envío para pegar en el paquete y unir dos fichas del mismo cliente cuando quedaron duplicadas. Guía: [Clientes](clientes.md).

## Tiendas online
Cada empresa tiene su tienda web: identidad visual, contenido, qué productos se muestran, su dirección web (dominio) y las versiones publicadas. Los clientes mayoristas pueden tener una cuenta para ver sus precios por escala. Guías: [Tiendas online](tiendas-online.md) · [Dominio e identidad](tienda-dominio-e-identidad.md) · [Dominio y publicación](tienda-dominio-y-publicacion.md) · [Cuenta web del cliente](cuenta-web-cliente.md).

## Consultas
Una bandeja con los mensajes que los visitantes envían desde las tiendas, y avisos por correo cuando entra uno nuevo. Guías: [Consultas](consultas.md) · [Avisos y listas](avisos-y-listas.md).

## Contactos
Una libreta con las personas que consultan o compran, por tienda y sin duplicados, con su consentimiento, su historial de consultas y compras y la opción de anonimizar sus datos. También incluye textos frecuentes para responder más rápido. Guía: [Contactos](contactos.md).

## Newsletter
Cada tienda puede juntar suscriptores propios desde un formulario en el pie, con confirmación por correo y baja de un clic, y el Administrador compone y envía newsletters desde el panel. La función está construida pero **apagada por defecto**: la enciende el equipo técnico. Guía: [Newsletter de la tienda](newsletter.md).

## Conexión con otros sistemas y asistente
Un Administrador puede crear **claves de API de solo lectura** para que otro sistema consulte productos, stock, precios y ventas de la organización, y suscripciones para que el otro sistema reciba avisos de cambios. Además, el chat flotante del panel responde preguntas sobre el catálogo, el stock, los precios y las ventas, sin modificar nada. Guías: [API y avisos](api-y-avisos.md) · [Asistente con IA](asistente.md).

## Rentabilidad
Ver cuánto margen deja cada producto en cada tienda y detectar los de margen bajo o negativo. Guía: [Rentabilidad](rentabilidad.md).

## Gastos
Anotar lo que cuesta operar cada tienda (alquiler, servicios, sueldos, fletes, insumos, impuestos y otros) y verlo por período, tienda y concepto. No cambia ningún margen: el reparto de los costos fijos sobre los productos es una medida aparte, que el equipo técnico habilita por etapas. Guía: [Gastos de cada tienda](gastos.md).

## Tableros analíticos y resumen semanal
Tableros ya armados para cruzar ventas, tiendas, categorías y margen, y un resumen de la semana por correo para los administradores. Guía: [Tableros analíticos y resumen semanal](tableros-analiticos.md).

## Actividad
Un historial de quién hizo qué y cuándo. Guía: [Actividad](actividad.md).

## Usuarios, roles y empresas
Invitar personas, darles un rol, suspenderlas, ajustar los permisos de cada rol y administrar las empresas de la organización. Guías: [Usuarios y roles](usuarios-y-roles.md) · [Tu organización y tus empresas](organizacion-y-empresas.md) · [Ingresar y recuperar el acceso](acceso-y-sesion.md).

## Carga inicial de datos
Para empezar a usar el sistema con la información del panel anterior: [Migración inicial de datos](migracion-inicial-de-datos.md).

> Nota: la entrada «Cierre de caja» del menú **Ventas** ya está disponible; guía en [Cierre de caja](ventas-cierre-caja.md).
