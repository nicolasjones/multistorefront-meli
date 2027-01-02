---
owner: producto
sources:
  - apps/web/src/pages/stock/movimientos.tsx
  - apps/web/src/pages/stock/list.tsx
  - apps/web/src/pages/stock/mas-vendidos.tsx
  - apps/web/src/pages/stock/toma-inventario.tsx
  - apps/web/src/components/stock/ArbolCategoriasStock.tsx
---

# Stock: ver, mover y controlar

## Para qué sirve

Acá ves cuántas unidades hay de cada producto, registrás entradas, salidas y ajustes, consultás el historial completo de movimientos y definís el stock mínimo de cada producto para que el sistema te avise cuando hay que reponer. El stock es uno solo para todo el negocio: lo comparten todas las tiendas y canales.

## Quién puede hacerlo

| Rol | Qué puede hacer |
|---|---|
| Administrador, Operador, Depósito | Ver todo, registrar movimientos y definir el stock mínimo |
| Consulta, Mostrador, Administración | Ver el stock y el historial, sin registrar ni cambiar nada |
| Administrador | Además, editar los motivos de movimiento |

## Dónde lo encontrás

En el menú **Stock → Stock** está la pantalla **Stock actual**. Arriba hay pestañas para pasar a **Movimientos**, **Ingreso de mercadería**, **Depósitos de mercadería**, **Carga en lote**, **Toma de inventario**, **Faltantes**, **Actualizar por Excel** (solo si podés editar el stock) y **Más vendidos**.

![Pantalla Stock actual con el aviso de productos sin stock, los filtros y la tabla de productos](img/stock/01-listado.png)

*Stock actual: aviso de alertas, búsqueda, filtros por estado y una fila por producto.*

## Qué muestra cada columna

En el orden de la pantalla:

| Columna | Qué significa |
|---|---|
| **Producto** | Nombre y, debajo, «SKU · categoría» |
| **Stock** | Unidades que hay físicamente |
| **Reservado** | Unidades vendidas «a pedido» que esperan mercadería |
| **Disponible** | Lo que se puede vender: Stock menos Reservado |
| **Mercado Libre** | Unidades publicadas en las cuentas. Sin publicaciones se ve «—» y «sin publicar» |
| **Mínimo** | La cantidad definida como piso para ese producto |
| **Estado** | Disponible, Stock bajo o Sin stock (ver abajo) |
| **Último movimiento** | Fecha del último movimiento del producto, o «Sin movimientos» |

## Qué significa cada estado

| Estado | Cuándo aparece |
|---|---|
| **Disponible** | Hay más unidades disponibles que el mínimo |
| **Stock bajo** | Quedan unidades, pero no más que el mínimo |
| **Sin stock** | No quedan unidades disponibles |

El estado se calcula siempre sobre el disponible total del negocio, aunque estés mirando un solo depósito.

![Stock actual filtrado por el estado Sin stock, con el botón resaltado](img/stock-movimientos/02-filtro-sin-stock.png)

*Con el filtro **Sin stock** (1) la lista muestra solo los productos que no tienen unidades disponibles. Arriba se ve cuántos productos hay.*

![Stock actual filtrado por el estado Stock bajo, con el botón resaltado](img/stock-movimientos/03-filtro-stock-bajo.png)

*Con el filtro **Stock bajo** (1) ves los productos que llegaron al mínimo que definiste.*

## Buscar y filtrar

La barra de filtros tiene, en este orden:

- **Buscar por nombre o SKU**: escribir parte del nombre o del código.
- **Depósito de mercadería**: con **Todos** se ven los totales del negocio. Al elegir un depósito, Stock, Reservado y Disponible pasan a ser los de ese depósito. Ver [Depósitos y reservas](stock-depositos-y-reservas.md).
- **Todos / Sin stock / Stock bajo / Disponible**: filtrar por estado.
- **Exportar**: bajar a un archivo lo que se está viendo. Ver [Carga, exportación y avisos](stock-carga-exportacion-y-avisos.md).
- El contador de productos y el selector **Lista / Por categorías**.

Debajo está **Tienda**, un desplegable con buscador que arranca en la tienda activa de la barra superior y filtra la lista y la vista por categorías. El stock es uno solo para todas las tiendas: la tienda solo cambia qué productos se ven.

El **aviso «Necesitan reposición»** muestra, por ejemplo, «11 productos sin stock y 9 con stock bajo». Con **Ver solo alertas** la lista se limita a esos productos; con **Ver todos** vuelve a estar completa.

La lista carga de a 25 productos: cuando llegás al final se siguen cargando solos, o apretá **Cargar más** al pie. En la columna **Producto** cada fila muestra la **foto chica** del producto; pasá el mouse por ella para verla ampliada.

![Un producto de la lista con sus botones de fila resaltados](img/stock-movimientos/04-botones-por-producto.png)

*Al final de cada fila, **Movimiento** (1) abre el diálogo con ese producto ya elegido y **Editar mínimo** (2) cambia su stock mínimo. **Trasladar** se explica en [Depósitos y reservas](stock-depositos-y-reservas.md).*

## Registrar una entrada, una salida o un ajuste

1. En **Stock actual**, hacer clic en **Nuevo movimiento** (arriba a la derecha). Para un producto puntual, usar el botón **Movimiento** de su fila: el producto ya queda elegido.

    ![Pantalla Stock actual con el botón Nuevo movimiento resaltado arriba a la derecha](img/stock-movimientos/05-boton-nuevo-movimiento.png)

    *Paso 1: el botón **Nuevo movimiento** está arriba a la derecha.*

2. En **Registrar movimiento de stock**, elegir el **Producto**.
3. Elegir el **Tipo de movimiento**: **Entrada**, **Salida** o **Ajuste**. Debajo se explica qué hace cada uno.
4. Elegir el **Depósito de mercadería**. Viene marcado el depósito por defecto.
5. Escribir la **Cantidad** (en un **Ajuste** el campo se llama **Stock contado**) y controlar la **Fecha** (por defecto es hoy; no puede ser futura).
6. Controlar el **Motivo**. Viene elegido «Compra a proveedor» en una entrada, «Venta en local» en una salida y «Conteo de inventario» en un ajuste.
7. Si hace falta, agregar una **Nota (opcional)**, por ejemplo el número de remito.
8. Mirar **Stock resultante** (depósito: cantidad actual → cantidad final) y hacer clic en **Registrar**. Aparece «Movimiento registrado».

Quién lo hizo y cuándo queda guardado automáticamente: lo ves en el diálogo como «Responsable».

Así se ve el diálogo completado en cada caso. Para practicar, podés cerrarlo con **Cancelar** sin registrar nada.

![Diálogo Registrar movimiento de stock con una entrada de 12 unidades y el motivo Compra a proveedor](img/stock-movimientos/06-entrada-completada.png)

*Entrada: el recuadro «Stock resultante» muestra el efecto antes de confirmar.*

![Diálogo Registrar movimiento de stock con una salida de 3 unidades por rotura o pérdida](img/stock-movimientos/07-salida-completada.png)

*Salida: «Stock resultante» muestra cuánto hay en el depósito elegido y cuánto va a quedar.*

![Diálogo Registrar movimiento de stock con un ajuste, donde el campo se llama Stock contado](img/stock-movimientos/08-ajuste-completado.png)

*Ajuste: en vez de Cantidad se escribe el **Stock contado** y el sistema calcula la diferencia.*

### Cuándo usar cada tipo

| Tipo | Úsalo cuando… |
|---|---|
| **Entrada** | Sumás unidades (por ejemplo, una devolución o un hallazgo). Para mercadería de un proveedor conviene usar [Ingreso de mercadería](ingreso-de-mercaderia.md) |
| **Salida** | Restás unidades (rotura, pérdida, uso interno) |
| **Ajuste** | Corregís el stock a lo que contaste físicamente |

### Si algo no sale

| Mensaje | Qué significa y qué hacer |
|---|---|
| «No hay stock suficiente» con el detalle «Hay N unidades y la salida es de M» | La salida es mayor que lo disponible en ese depósito. Bajá la cantidad. El botón **Registrar** queda deshabilitado hasta que lo corrijas |
| «No hay stock suficiente. El stock cambió mientras cargabas el movimiento…» | Otra persona movió el producto en el medio. Revisá la cantidad y volvé a intentar |
| «La fecha no puede ser futura.» | Elegí hoy o una fecha anterior |
| «Ingresá una cantidad entera mayor a cero.» | La cantidad tiene que ser un número entero positivo |
| «Elegí un producto.», «Elegí un depósito.», «Elegí un motivo.» | Falta completar ese campo |
| «No pudimos registrar el movimiento. Intentá de nuevo.» | Probá otra vez; si se repite, avisá al administrador |

El stock nunca queda en negativo: el sistema no deja registrar una salida que supere lo disponible.

## Definir el stock mínimo

1. En **Stock actual**, en la fila del producto, hacé clic en **Editar mínimo**.
2. En **Stock mínimo** escribí la **Cantidad mínima**: con esa cantidad o menos, el producto se marca como **Stock bajo**.
3. Hacé clic en **Guardar**.

El mínimo tiene que ser un número entero de cero o más. Si dejás 0, el producto solo se marca cuando se queda **Sin stock**.

![Diálogo Stock mínimo con el nombre del producto y el campo Cantidad mínima](img/stock-movimientos/09-editar-minimo.png)

*Stock mínimo: escribí la cantidad mínima y hacé clic en **Guardar** (o **Cancelar** para salir sin cambios).*

## Ver el historial de movimientos

En **Stock → Movimientos** (o la pestaña **Movimientos**) está el historial de todo lo que se movió. Es solo de lectura: **un movimiento no se puede editar ni borrar**. Si te equivocaste, la corrección es un movimiento nuevo (por ejemplo, un ajuste).

![Pantalla Movimientos con el filtro por producto y el resumen por producto](img/stock-movimientos/01-movimientos.png)

*Movimientos: filtro por producto, botón Exportar y el resumen con lo que queda de cada producto.*

- **Filtrar por producto**: elegí un producto para ver solo sus movimientos. Arriba a la derecha ves cuántos movimientos hay.
- **Resumen por producto**: una tabla con **Producto**, **Ventas (30 días)**, **Queda**, **Reserv.** (reservado), **Disp.** (disponible), **Mercado Libre** y **Estado** (En stock, Bajo stock o Sin stock), en **Lista** o **Por categorías** y filtrada por **Tienda**.
- **Historial**: una fila por movimiento, de la más reciente a la más antigua, con estas columnas:

| Columna | Qué significa |
|---|---|
| **Fecha** | Día del movimiento |
| **Producto** | Nombre y código. Si no tenés acceso al catálogo, dice «Producto no disponible» |
| **Tipo** | Entrada, Salida o Ajuste. Los traslados entre depósitos figuran como «Traslado · Salida» y «Traslado · Entrada» |
| **Motivo / nota** | El motivo elegido y la nota, si hay |
| **Cantidad** | Unidades del movimiento. En un ajuste también se ve la diferencia (por ejemplo «Diferencia -3») |
| **Depósito** | En qué depósito ocurrió |
| **Saldo** | Cuánto quedó después del movimiento |
| **Responsable** | Quién lo registró |

Se muestran de a 25 movimientos: cuando llegás al final se siguen cargando solos, o apretá **Cargar más** al pie.

![Movimientos filtrados por el producto PlayStation 5 Pro con su resumen y su historial](img/stock-movimientos/10-historial-filtrado.png)

*Con el producto elegido (1), el resumen muestra su situación actual y el historial lista solo sus movimientos, incluidas las entregas de productos «a pedido» y los traslados.*

## Stock por categorías

En **Stock actual**, **Movimientos** (resumen por producto), **Más vendidos** y **Toma de inventario** hay un selector **Lista / Por categorías**. La lista es la que se abre primero.

![Pantalla Stock actual con el selector Lista y Por categorías resaltado con el número 1](img/stock/02-selector-vista.png)

![Stock actual en la vista Por categorías con una fila por categoría: productos, stock, reservado, disponible y cuántos hay para reponer](img/stock/03-por-categorias.png)

- **Por categorías** es una sola tabla, con las mismas columnas y acciones que la lista. Cada categoría es una fila que se abre y se cierra, con cuántos productos tiene y sus totales por columna, sumando **toda su rama** (la categoría y sus subcategorías). **Sin categoría** es una rama más. Las categorías sin productos no se muestran.
- Al entrar queda abierta la primera categoría hasta sus subcategorías. Debajo de una categoría abierta aparecen sus subcategorías y después sus productos directos, con miniatura y «SKU · categoría». Cada categoría trae sus productos por tandas, a medida que se llega al final (o con **Cargar más**).
- En **Stock actual**, la columna **Estado** de la categoría dice cuántos productos hay **para reponer** (sin stock o con stock bajo).
- Las categorías se ven **por tienda**. Si una categoría no es de la tienda elegida, una nota dice cuántos productos quedan fuera de la vista. El **stock es uno solo y compartido**.
- La vista se combina con el depósito, la búsqueda y el estado. En **Movimientos** y **Más vendidos** las filas suman también las **unidades vendidas** del período (en Movimientos, los últimos 30 días; netas de notas de crédito). En **Toma de inventario** el conteo es por el depósito elegido.
- La columna **Mercado Libre** muestra «sin publicar» hasta que se conecten las cuentas; después mostrará las unidades publicadas y, con más de una cuenta, «en N cuentas» con el detalle.

### ¿Qué es «Reservado»?

Son las unidades **vendidas «a pedido»** que esperan mercadería. Los pedidos y presupuestos de la web **no reservan**. La pantalla lo explica junto a los filtros.

Al cambiar la tienda activa se recarga todo y, si había un movimiento a medio cargar, se cierra con un aviso.

## Motivos de movimiento

Cada movimiento lleva un motivo. El Administrador puede agregar, renombrar o desactivar motivos con el botón **Motivos de movimiento** de la pantalla Stock actual. Entre los de uso habitual están «Compra a proveedor», «Venta en local», «Devolución» y «Rotura o pérdida».

## Preguntas frecuentes

**¿Por qué no veo los botones «Nuevo movimiento», «Editar mínimo» o «Trasladar»?** Porque tu rol solo puede mirar el stock. Pedile al Administrador que te dé permiso de edición en Stock.

![Stock actual visto con el rol Consulta: la tabla no tiene botones de acción ni el botón Nuevo movimiento](img/stock-movimientos/11-rol-consulta.png)

*Así ve Stock actual el rol Consulta: puede mirar y exportar, pero no hay botones para cambiar nada.*

**¿El stock cambia por empresa?** No. Hay un solo stock para todo el negocio; cambiar la empresa de la barra superior no cambia las cantidades. Solo cambia qué categorías y productos muestra la vista **Por categorías**.

**Me equivoqué en un movimiento, ¿cómo lo corrijo?** Registrá un movimiento nuevo que lo compense, o un ajuste con el stock contado.

## Ancho de la tabla (MSF-1144)

A 1280 px o más la tabla de esta pantalla entra completa, sin desplazarla hacia los costados: no se quitó ninguna columna, dato ni acción. Las acciones de cada fila y los textos largos bajan de renglón y las celdas tienen menos aire lateral.
