# Pedidos del cliente listos para especificar (30-dic-2026)

Guía de arranque para quien escriba las specs. Los requisitos y criterios de aceptación están en los
tickets; las pantallas, en `design/pantallas/`.

## Qué se especifica

### Listas para especificar

| Orden | Épica | Pantallas |
|---|---|---|
| 1 | MSF-1070 Cotización por proveedor | `CotizacionProveedor`, `Cotizacion` |
| 1 | MSF-1106 Stock y listado de productos | `ProductosPorCategoria`, `Productos`, `Stock`, `StockMovimientos`, `StockMasVendidos`, `StockTomaInventario`, `IngresoMercaderia` |
| 1 | MSF-1087 Protección de margen | `ProductoEditar` (tarjeta «Descuento por monto», campo «Descuento máximo») |
| 1 | MSF-1138 Selector de tienda desplegable en toda la aplicación | modelo: `Stock` |
| 2 | MSF-1078 Descuento por total de la compra | `VentasConfiguracion` (pestaña «Descuentos por monto»), `VentasComprobante` |
| 2 | MSF-1132 Descuentos por cantidad | `ProductoEditar` (escalas y «Conceptos…»), `DescuentosPorCantidad`, `VentasComprobante` |
| 3 | MSF-1083 Descuentos a la vista y pedido simple | `TiendaProducto`, `TiendaProductoM`, `TiendaMiLista`, `TiendaMiListaM`, `StoreCatalogo` y `SJ_StoreCatalogo` (tarjeta «Descuentos a la vista») |
| 3 | MSF-1096 Estadísticas de la tienda | sin pantalla: se incrustan los informes de Matomo |
| 3 | MSF-1119 Carga en grilla (aprobada el 31-dic) | `VentasComprobante`, `IngresoMercaderia`, `StockCargaEnLote` |
| 3 | MSF-1122 Mercadería en moto (aprobada el 31-dic) | `VentasTransportes`, pestaña «Motos» |
| 3 | MSF-1101 Compras y reposición (aprobada el 31-dic) | `StockOrdenCompra`, `IngresoMercaderia` |
| 3 | MSF-1111 Venta de mostrador (aprobada el 31-dic) | `VentasMostrador` |
| 3 | MSF-1115 Presupuesto: cliente y entrega (aprobada el 31-dic) | `VentasComprobante` |

MSF-1078 y MSF-1132 usan el descuento máximo (MSF-1087). MSF-1083 necesita las tres. MSF-1096 toma los pasos del pedido de MSF-1083. Máximo 3 en paralelo.

### Con pendientes

| Épica | Pantallas | Qué falta |
|---|---|---|
| MSF-1074 Precio calculado | `ProductoEditar` (tarjeta «Precio y costo»), `PreciosCalculados` | `PreciosCalculados` sin revisar. Depende de MSF-1070 |
| MSF-1127 Control de publicaciones | `MLControlPublicaciones` | sin revisar |
| MSF-1091 Opiniones | `Opiniones` (moderación) | sin maqueta: reportar error, bandeja y campo de foto |

### Sin trabajar

Ninguna.

## Decisiones ya tomadas

- Las vistas nuevas son adicionales. En las pantallas actuales cambia solo lo que muestran las maquetas de las épicas de arriba. El listado de productos, su vista por categoría y `PreciosCalculados` suman el acceso a «Descuentos por cantidad».
- Todo se ve por tienda. El filtro de tienda es una lista desplegable con buscador, y en «Todas» Mercado Libre muestra el total con «en N cuentas», que se abre al tocar. Ningún diseño supone que hay dos tiendas.
- Los tramos de descuento por total son propios de cada tienda, igual que el interruptor que los activa. El tramo se mide sobre el total CON IVA (los precios de la tienda ya lo incluyen).
- Entre la lista o descuento del cliente, la escala por cantidad, el total de la compra y la promo rige el precio menor para el cliente, sin sumar. El descuento máximo del producto frena los descuentos, pero no encarece una promo.
- Las escalas por cantidad reemplazan a los precios x1, x5, x10 y x50: los ya cargados pasan a valores propios del producto sin cambiar ningún precio.
- «Código web» es un campo propio del producto, distinto del SKU y opcional (como en `ProductosPorCategoria`).
- La moneda y el dólar de cada proveedor se configuran en la ventana de `CotizacionProveedor`; la ficha del proveedor no cambia.
- El historial de cargas es el actual: conserva todas sus columnas y suma el tipo de dólar y su filtro.
- El dólar asignado a un proveedor se usa en todos los lugares donde corresponda (costo y venta).
- Los tipos de dólar se crean desde la pantalla; las cargas se guardan en el historial existente.
- El precio de un producto se calcula en su ficha, con margen sobre el costo. `PreciosCalculados` es solo para lo masivo (márgenes por categoría, simulación, importación e historial).
- La integración con Mercado Libre se hace después: el control de publicaciones funciona con carga manual.

- El mostrador transforma la pantalla construida: el campo de escaneo pasa a buscar también por nombre y código web, y la venta suma stock a la vista, cantidad editable y quitar línea. Sin stock suficiente se avisa y no se puede cobrar hasta quitar el producto o bajar la cantidad (la regla de stock actual no cambia). Las formas de pago son las activas de la tienda. Como es a consumidor final, muestra precios con IVA en la columna «Precio» y un solo total, sin «Subtotal sin IVA» ni «IVA». Lo demás no cambia.

- En el comprobante, condición frente al IVA, CUIT/DNI y datos de entrega se cargan y quedan guardados en el comprobante; la ficha del cliente solo los propone.
- A consumidor final (MSF-1118) se cobra con IVA y no se discrimina: cada línea muestra el precio final, hay un solo total y no aparecen «Subtotal sin IVA» ni «IVA». Para las demás condiciones queda como hoy. Por confirmar con el cliente y su contador: que no quiso decir cobrar sin IVA, y si hay que informar el «IVA contenido».

- Carga en grilla: siempre hay un renglón vacío; se escribe nombre o código (o se escanea), Enter agrega y queda listo el siguiente; si el producto ya está, suma una unidad. Se saca «Agregar producto». El comprobante en borrador se guarda solo; ingreso y carga en lote conservan su botón porque mueven stock.

- Compras: la orden no exige proveedor, admite cualquier producto en grilla y guarda «Pedido por» (un usuario; por defecto quien la carga). El ingreso puede traer una orden o un Excel (supuesto: columnas SKU y cantidad). Al registrar el ingreso de una orden, queda recibida y se avisa dentro del sistema a quien la pidió. Supuesto: si llega menos de lo pedido, la orden queda recibida igual.

- Moto: se transforma la pestaña «Motos» sin quitar nada. «Registrar envío» suma motivo (Venta, Cambio, Devolución); en Cambio se cargan productos y se descuentan al entregarlos. El cliente pidió solo eso. Son propuesta propia, a confirmar con él: cerrar cada producto (Entregado, Volvió, No apareció), lo que trae del cliente (buen estado o fallado) y el resumen por mensajero. En una venta, lo que vuelve se repone con nota de crédito.

## Reglas para todas las pantallas (pedido de Nicolás, 31-dic)

- Ninguna pantalla se pasa del ancho de la ventana. Se corrige acomodando (juntar datos en una celda, bajar de renglón, desplazamiento dentro de la tabla), **sin quitar** columnas, datos ni acciones.
- Toda notificación lleva a su contenido al tocarla, y en la campana aparece todo lo que genera una alerta (MSF-1141, historias MSF-1142 y MSF-1143). La campana no cambia de aspecto, así que no tiene maqueta aparte. Los avisos nuevos (por ejemplo «llegó tu pedido») cumplen la misma regla.

## Preguntas abiertas

No inventar la respuesta: usar el supuesto, y dejarlo escrito en el spec para confirmarlo.

| Pregunta | Supuesto |
|---|---|
| ¿Los pedidos web deben reservar stock? | no, como hoy. «Reservado» = vendido a pedido que espera mercadería |
| ¿«Mercado Libre» como comprador («Compra a nombre de») necesita stock propio? | no: es solo un nombre |
| ¿Tipos de dólar compartidos entre empresas? | compartidos |
| ¿Un producto puede tener varios proveedores? | uno, como hoy |
| ¿Margen sobre costo o sobre venta? | sobre costo |
| ¿«Suma stock» modifica el stock? | no, es una marca |
| ¿Hace falta un estado «Publicada»? | sin definir; sin él no se mide lo publicado |
| ¿Cuántas cuentas de Mercado Libre? | las ya conectadas en el sistema |
| ¿Manda la moneda del producto o la del proveedor? | la del producto, como hoy; la del proveedor es el valor inicial. El dólar del proveedor aplica a sus productos en dólares |
| ¿El alta de producto (`ProductoAlta`, sin cambiar) lleva la misma tarjeta? | sí |
| ¿Qué es «Stock bajo» en la vista por categoría? | el mínimo de cada producto, como en Stock (la maqueta usa 3 de ejemplo) |
| ¿Quién ve costos, márgenes y precios calculados? | solo Administrador |
| ¿Quién carga publicaciones? | quien hoy tiene acceso a Mercado Libre |
| ¿Cómo se comporta cada pantalla con la empresa activa? | tipos de dólar y catálogo compartidos; el dólar General sigue siendo por empresa; definirlo en la matriz de cada spec |

## Cuidado al armar la matriz pantalla↔criterios

El inventario no recoge lo que las maquetas generan por código. Sumar a mano:

- `PreciosCalculados`: pestañas Márgenes, Simular aumento, Importar lista e Historial.
- `MLControlPublicaciones`: pestañas Registro, Historial y Productividad; filtros Persona, Cuenta, Período, Desde–hasta y Estado.
- `CotizacionProveedor`: Desactivar, Reactivar y Eliminar un tipo; filtro del historial.
- `Stock` y `StockMovimientos`: lista o árbol «Por categorías», desplegable de tienda y detalle «en N cuentas». Lo mismo, sin el detalle, en `StockMasVendidos` y `StockTomaInventario`.
- `IngresoMercaderia`: desplegable «Compra a nombre de» con «Agregar», y filtro «Ver compras de» del historial.
- `DescuentosPorCantidad`: columnas por concepto, filas de productos y ventana para editar una escala.
- `ProductoEditar`: filas de escalas, ventana «Conceptos…» y el aviso al cambiar un valor general (uno por cada concepto cambiado).
- `VentasConfiguracion`: filas de tramos, propias de cada tienda.
- `VentasComprobante`: marca del precio que rige en cada línea, texto del ahorro y líneas de la nota de crédito.
- `VentasComprobante` (cliente y entrega): desplegable de condición con «+ Agregar condición…» y su campo, y el botón de WhatsApp.
- Grilla (`VentasComprobante`, `IngresoMercaderia`, `StockCargaEnLote`): renglón vacío, lista de coincidencias y «No encontramos productos»; en el comprobante, «Guardado automáticamente».
- Compras (`StockOrdenCompra`, `IngresoMercaderia`): grilla, «Sumar los que están por faltar», «Traer de una orden», «Subir Excel» con filas no reconocidas y el aviso de llegada.
- `VentasMostrador`: lista de resultados de la búsqueda y «No encontramos productos», marcas «disponibles», «Stock bajo», «Sin stock» y «Hay N», aviso de stock insuficiente, botones − y +, campo de cantidad y «Quitar».
- `Opiniones`: fotos, datos de compra y confirmaciones de «Rechazar» y «Eliminar».
- `StockTomaInventario`: campo «Contado» y su diferencia.
- `TiendaMiLista` y `TiendaMiListaM`: líneas del pedido, «Quitar», lista vacía y barra del próximo descuento.
- `TiendaProducto` y `TiendaProductoM`: cuadro de Pack, Caja y Bulto.

El botón «Viendo: visitante sin cuenta / cliente con cuenta» de `TiendaMiLista` y `TiendaMiListaM` es un control de la maqueta para ver los dos casos: no se implementa.

## Pantallas que quedan alcanzadas y no se redibujaron

- `ProductoAlta`, `ProductosCarga`, `ClienteFicha` y `TiposCliente` siguen mostrando los precios x1, x5, x10 y x50: las alcanza RF-PRE-27-5 (MSF-1132).
- `Opiniones` y `VentasConfiguracion` todavía eligen la tienda con botones: el cambio al desplegable es alcance de MSF-1138.

## Acceso a las pantallas nuevas

- `StockMasVendidos` y `StockTomaInventario`: botones en el encabezado de `Stock`.
- `DescuentosPorCantidad`: cuarta vista del listado de productos.
- `TiendaProducto` y `TiendaProductoM`: variantes de la ficha de `MJC_Producto` con los descuentos; se abren desde el primer producto de `TiendaMiLista` y `TiendaMiListaM`. Las tiendas actuales (`MJC_*`, `SJ_*`) no se redibujaron.

En los listados con productos aplica la miniatura con zoom (`MiniaturaProducto`), aunque la maqueta no la dibuje.

## Cómo trabajar

- Reglas del repo: `CLAUDE.md`, `docs/prototipos.md` (matriz pantalla↔criterios y fila «Empresa activa») y `docs/flujo-sdlc.md`.
- Rama base `dokploy`. Una épica = una spec = una rama `epic/MSF-N-<slug>`.
- **No mover los tickets a `Ready For Spec` ni a `Spec Approved`** si se trabaja a mano con otra herramienta: el SDLC automático los toma y habría dos trabajando sobre lo mismo.
