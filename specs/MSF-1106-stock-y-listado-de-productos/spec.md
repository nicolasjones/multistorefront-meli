# Spec · MSF-1106 · Stock y listado de productos

**Épica:** MSF-1106 · **Historias:** F-STK-19 (MSF-1107), F-STK-20 (MSF-1108), F-CAT-19 (MSF-1109), F-CAT-20 (MSF-1110) · **Prioridad:** P2 · **Pedido por:** el cliente.
**Alcance de entrega:** `refine` (`apps/web`) y `supabase` (migraciones, RPC, pgTAP). Sin `kestra`, `superset` ni `workers`.
**Decisiones y porqués:** [`decisiones.md`](./decisiones.md). **Plan:** [`plan.md`](./plan.md) (con la sección «Desvíos de la implementación»). **Tareas:** [`tasks.md`](./tasks.md).

## Objetivo

El equipo filtra el stock por categorías, entiende qué está reservado, carga compras a nombre de más opciones y tiene una vista por categoría con stock real, tomado y disponible.

## Estado de lo que ya existe (verificado en el código)

| Pieza | Estado |
|---|---|
| Stock actual (`pages/stock/list.tsx`), con Reservado y Disponible desde `stock_estados` | Existe. Falta vista por categorías, Mercado Libre y la explicación de «Reservado». |
| Movimientos, Más vendidos y Toma de inventario (`pages/stock/*.tsx`) | Existen sin vista por categorías ni tienda. |
| Categorías de hasta 3 niveles, visibles por tienda (`categorias`, `categorias_tienda`, `producto_empresa`) | Existe (F-CAT-08, migración `20270608000000`). Se reutiliza. |
| Reservas «A pedido» (`dominio.reservas_stock`, `existencias.reservado`) | Existe (F-STK-16). Es la fuente de «Reservado» y «Tomado». |
| Ingreso de mercadería con «Compra a nombre de» = empresa y columna «Tienda» en el historial | Existe (MSF-219). Se amplía. |
| Listado de Productos (`pages/productos/list.tsx`) | Existe y sigue siendo la vista por defecto. Falta la vista «Por categoría». |
| «Código web» | **No existe** en el modelo. |
| Cuentas y unidades de Mercado Libre | **No existen** (llegan con MSF-1127). |

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.productos` | alterada | Columna nueva `codigo_web` (texto opcional) |
| `dominio.nombres_compra` | nueva | Nombres para «Compra a nombre de» que no son empresas |
| `dominio.ingresos_mercaderia` | alterada | `empresa_id` pasa a nullable y se suma `nombre_compra_id`; exactamente una de las dos |
| `dominio.ingresos_mercaderia_lineas` | existente | Sin cambios |
| `dominio.empresas` | existente | Tiendas; siguen siendo una opción de «Compra a nombre de» |
| `dominio.categorias` | existente | Árbol de categorías |
| `dominio.categorias_tienda` | existente | Visibilidad de la categoría en cada tienda |
| `dominio.producto_empresa` | existente | Tiendas donde está publicado el producto |
| `dominio.archivo_ingresos_mercaderia` | existente | Copia de ingresos archivados; debe aceptar ingresos a nombre de un nombre |
| `dominio.existencias` | existente | Stock, reservado y mínimo por producto |
| `dominio.reservas_stock` | existente | Origen de lo reservado/tomado |
| `public.organizaciones` | existente | Dueña de todo |

```mermaid
erDiagram
  organizaciones ||--o{ productos : "catálogo"
  organizaciones ||--o{ nombres_compra : "nombres"
  organizaciones ||--o{ ingresos_mercaderia : "ingresos"
  productos {
    uuid id
    text sku
    text codigo_web "nueva: texto opcional, hasta 60"
  }
  nombres_compra {
    uuid id
    uuid organizacion_id "nueva"
    text nombre "nueva: único sin mayúsculas"
    text tipo "nueva: todas, mercado_libre o agregado"
  }
  ingresos_mercaderia {
    uuid id
    uuid empresa_id "alterada: ahora opcional"
    uuid nombre_compra_id "nueva: opcional"
  }
  empresas ||--o{ ingresos_mercaderia : "a nombre de (empresa)"
  nombres_compra ||--o{ ingresos_mercaderia : "a nombre de (nombre)"
  ingresos_mercaderia ||--|{ ingresos_mercaderia_lineas : contiene
  ingresos_mercaderia ||--o| archivo_ingresos_mercaderia : "se archiva en"
  productos ||--o{ ingresos_mercaderia_lineas : "se ingresa"
  productos ||--o| existencias : "stock y reservado"
  productos ||--o{ reservas_stock : reserva
  organizaciones ||--o{ categorias : tiene
  categorias ||--o{ categorias : "subcategoría"
  categorias ||--o{ categorias_tienda : "visible en"
  empresas ||--o{ categorias_tienda : tienda
  productos ||--o{ producto_empresa : "publicado en"
  empresas ||--o{ producto_empresa : tienda
  productos }o--o| categorias : "categoría"
```

Esquema (Principio VII): `nombres_compra` es negocio del stock → `dominio`. Las RPC viven en `public`. Migraciones aditivas; reversión en [`plan.md`](./plan.md).

## Historias de usuario

### US1 · F-STK-19 — Stock por categorías y «Reservado» explicado (P2)

Como administrador quiero filtrar el stock por ramas de categorías y entender qué es «Reservado» para acotar más de 2.000 productos sin confundirme.

- **RF-STK-19-1** La vista actual sigue siendo la de arranque; se suma «Por categorías» (selector Lista / Por categorías) en el mismo listado.
- **RF-STK-19-2** Cada categoría es una fila que se abre, con subcategorías y productos adentro.
- **RF-STK-19-3** Cada categoría suma stock, reservado y disponible de toda su rama y avisa cuántos productos hay para reponer (sin stock o con stock bajo).
- **RF-STK-19-4** Las categorías se ven por tienda (una, o «Todas»); el stock es uno solo y compartido.
- **RF-STK-19-5** Al elegir una tienda que no usa una categoría se avisa cuántos productos quedan fuera.
- **RF-STK-19-6** La vista se combina con depósito, búsqueda y estado.
- **RF-STK-19-12** «Por categorías» es una sola tabla (como el prototipo): mismas columnas y acciones que la lista, filas de categoría con totales por columna y «SKU · categoría» en cada producto. Abre con la primera categoría desplegada hasta sus subcategorías. Cada categoría carga sus productos directos por tandas, sin repetirlos.
- **RF-STK-19-7** La pantalla explica que «Reservado» son unidades vendidas «a pedido» que esperan mercadería y que los pedidos y presupuestos de la web no reservan.
- **RF-STK-19-8** La misma vista «Por categorías» (categorías por tienda y sumas por rama) está en Stock actual, Movimientos → resumen por producto, Más vendidos y Toma de inventario, con un único componente compartido (un test comprueba que las cuatro lo usan). El árbol suma, por rama, stock, reservado, disponible y a reponer (siempre actuales, de la tienda y el depósito elegidos) y, en Movimientos y Más vendidos, también las unidades vendidas del período de la pantalla. «Sin categoría» es una rama más.
- **RF-STK-19-9** Columna «Mercado Libre» en Stock actual y en Movimientos → resumen por producto, con desglose por cuenta y «Sin publicar» cuando corresponda. Preparada; los datos reales llegan con MSF-1127.
- **RF-STK-19-10** Los datos siguen a la tienda elegida (empresa activa): sus categorías, productos, ventas y unidades de su cuenta de Mercado Libre; con «Todas», el total con el desglose. El stock físico no cambia.
- **RF-STK-19-11** El selector de tienda es una lista desplegable con buscador; en «Todas», Mercado Libre muestra el total y «en N cuentas» con el detalle al tocarlo; sin textos ni columnas que supongan dos tiendas.

### US2 · F-STK-20 — «Compra a nombre de» ampliado (P2)

Como administrador quiero elegir a nombre de quién es cada ingreso, incluidas Mercado Libre y «Todas las empresas».

- **RF-STK-20-1** «Compra a nombre de» es una lista desplegable con buscador: las empresas, «Todas las empresas», «Mercado Libre» y las agregadas.
- **RF-STK-20-2** Se puede agregar un nombre nuevo desde la misma lista, sin duplicados (sin distinguir mayúsculas ni espacios extremos, y sin repetir el nombre de una empresa).
- **RF-STK-20-3** «Todas las empresas», «Mercado Libre» y las agregadas son solo un nombre: no crean empresas, no facturan ni separan stock.
- **RF-STK-20-4** El ingreso guarda lo elegido y el historial lo muestra en la columna «A nombre de».
- **RF-STK-20-5** El historial se filtra por «A nombre de» («Ver compras de»). La primera opción es «Todas las compras» y un nombre recién agregado aparece sin recargar la pantalla.
- **RF-STK-20-6** (fidelidad al prototipo) La pantalla se titula «Ingreso de mercadería», con su descripción; formulario y «Stock resultante» en dos columnas y «Últimos ingresos» debajo. «Compra a nombre de» y «Ver compras de» son botones en forma de chip que abren una lista con buscador; la primera ofrece «+ Agregar «X»». «A nombre de» se muestra como chip.
- **RF-STK-20-7** El ingreso entra al «Depósito de mercadería de destino» elegido (precargado con el por defecto; solo activos). La confirmación y la columna «Destino» nombran ese depósito. Si el elegido deja de estar disponible no se reemplaza solo.
- **RF-STK-20-8** «Stock resultante» muestra, por producto cargado, las unidades de cada depósito, el cambio en el de destino y el total. No muestra costos.

### US3 · F-CAT-19 — Vista por categoría en Productos (P2)

Como administrador quiero ver por categoría cuánto hay, cuánto está tomado y cuánto queda.

- **RF-CAT-19-1** Productos suma la vista «Por categoría» con un selector (control segmentado arriba del título), sin cambiar el listado actual ni que sea el que abre por defecto. Las categorías se eligen con chips («Todas las categorías», cada categoría con su ruta y «Sin categoría»), solo las visibles en la tienda elegida (con «Todas», en alguna accesible) que tienen productos en ella.
- **RF-CAT-19-2** Por producto: SKU, código web, stock real, tomado, disponible y vendidos (30 días).
- **RF-CAT-19-3** Advierte cuando hay unidades tomadas (reservadas).
- **RF-CAT-19-5** (fidelidad al prototipo) Subtítulo «Stock real, unidades tomadas por pedidos que esperan mercadería y lo que queda para ofrecer.» (el prototipo dice «pedidos armados»; manda el comportamiento de RF-STK-19-7). Cada producto muestra debajo el nombre de su categoría, sin miniatura; «Tomado» es un chip; «Disponible» va en número grande con el chip «Sin stock», «Bajo» o «Hay»; «Estado» es solo «Activo» o «Inactivo»; bajo la tabla, «Disponible = stock real menos lo tomado.».
- **RF-CAT-19-4** «Código web» es un campo propio del producto, distinto del SKU y opcional; sin dato se muestra «—». Se carga en el alta y la edición del producto.

### US4 · F-CAT-20 — Accesos y orden en la vista por categoría (P2, requiere US3)

- **RF-CAT-20-1** Accesos a «Inactivos» y «Stock bajo» con su cantidad dentro de la categoría elegida. Son independientes, se combinan (juntos no dan resultados, porque el stock bajo solo cuenta activos) y se mantienen al cambiar de categoría. «Stock bajo» incluye los productos activos sin stock, en la lista y en la cantidad.
- **RF-CAT-20-2** Orden por producto, SKU, estado, stock y más vendidos, en un control segmentado. Arranca en «Más vendidos»; «Stock» ordena por disponible de menor a mayor.

## Escenarios de aceptación

| ID | Dado | Cuando | Entonces |
|---|---|---|---|
| CA-STK-19-1 | una categoría con subcategorías | se la elige | se ven los productos de toda la rama |
| CA-STK-19-2 | categoría y depósito elegidos | se busca por SKU | se aplican los tres criterios |
| CA-STK-19-3 | una tienda que no usa una categoría | se la elige | la categoría no aparece y se avisa cuántos productos quedan fuera |
| CA-STK-19-4 | stock 22 y reservado 5 en una rama | se ve la fila de la categoría | muestra 22, 5 y 17 disponibles |
| CA-STK-19-5 | cualquiera de las cuatro pantallas de stock con productos | se elige «Por categorías» | misma vista y mismas sumas |
| CA-STK-19-6 | sin datos de Mercado Libre | se abre Stock actual | la columna dice «Sin publicar» |
| CA-STK-20-1 | un nombre nuevo agregado | se carga un ingreso | aparece en el selector y queda guardado |
| CA-STK-20-2 | un ingreso anterior | se consulta | conserva su asignación (la empresa de siempre) |
| CA-STK-20-3 | un nombre ya existente (otra mayúscula) | se intenta agregar | no se duplica; se elige el existente |
| CA-STK-20-4 | ingresos a nombre de «Mercado Libre» y de una empresa | se filtra por «Mercado Libre» | solo se ven los primeros |
| CA-STK-20-5 | dos depósitos activos | se registra eligiendo el que no es el por defecto | el stock sube solo en él, y la confirmación y el historial lo nombran |
| CA-STK-20-6 | un producto cargado con 5 unidades y 8 en el destino | se mira «Stock resultante» | muestra «8 → 13» en ese depósito y el total |
| CA-CAT-19-1 | 22 unidades y 5 tomadas | se abre la vista | muestra 22, 5 tomadas y 17 disponibles |
| CA-CAT-19-2 | la vista actual | se entra a Productos | se ve igual que hoy, más el selector |
| CA-CAT-19-3 | un producto sin código web | se abre la vista | muestra «—» |
| CA-CAT-20-1 | una categoría con 2 productos con stock bajo | se pulsa «Stock bajo» | se ven esos 2 |
| CA-CAT-20-2 | orden «Más vendidos» | se aplica | van primero los de más ventas |

## Empresa activa

**Pantallas de stock (US1) y vista «Por categoría» (US3–US4):** son de empresa. Con una empresa activa filtran categorías visibles, productos de esa tienda, ventas y unidades de Mercado Libre de esa tienda; el stock, reservado y depósitos son de la organización y no cambian. Con «Todas mis empresas» se ve la unión de las categorías visibles en las empresas a las que la persona tiene acceso y sus productos (nunca las de empresas sin acceso), y Mercado Libre muestra el total con «en N cuentas». Al cambiar de empresa se invalidan y recargan **todas** las consultas de la pantalla (resumen por categoría, listas, contadores), se reinicia la carga por tandas, y se descarta la categoría elegida si no es visible en la nueva tienda. El diálogo «Registrar movimiento» abierto se cierra con aviso: nunca guarda con la empresa anterior.
**Ingreso de mercadería (US2):** la empresa activa es el valor inicial de «Compra a nombre de» (como hoy); el filtro «Ver compras de» del historial parte de ella y también ofrece «Todas las empresas», Mercado Libre y los nombres agregados (primera opción: «Todas las compras»). Con «Todas mis empresas» el formulario no trae valor inicial (se elige) y el filtro del historial queda en «Todas». Al cambiar la empresa con el formulario sin tocar se actualiza el valor inicial; si la persona ya eligió, no se pisa. Los depósitos y el stock son de la organización: al cambiar la empresa se vuelven a leer y el destino elegido se conserva.

## Casos borde

- Producto sin categoría: fila «Sin categoría». Categoría sin productos en la tienda o con los filtros elegidos: no se muestra (como el prototipo).
- Producto inactivo: cuenta en «Inactivos» y no en las sumas de stock bajo.
- Reservado mayor al stock o disponible negativo: se muestra tal cual; no se corrige en pantalla.
- Más de 2.000 productos: lista por tandas con carga infinita; el árbol se calcula en el servidor.
- Nombre de compra en blanco, de más de 100 caracteres o igual al de una empresa: se rechaza con mensaje.
- Un ingreso anulado conserva su «A nombre de».
- Dos personas agregan el mismo nombre a la vez: gana la primera; la segunda recibe el existente.
- Código web con espacios: se recorta; vacío se guarda como sin dato.
- Anular un ingreso a nombre de un nombre funciona y deja el evento de actividad completo; el historial de costos del producto sigue mostrando esos ingresos.
- Dar de baja una organización borra también sus nombres de compra.
- Importar o exportar productos por planilla no incluye «Código web» (fuera de alcance de esta épica).

## Seguridad y permisos

- Lectura: sección Stock en lectura o edición (RLS por organización). Agregar un nombre de compra y registrar ingresos: sección Stock en edición. «Código web» lo escribe quien ya edita productos.
- Las RPC nuevas validan organización y permiso en el servidor (toda empresa, depósito, categoría y nombre debe ser de la organización de la persona; con «Todas» solo cuentan las empresas accesibles), acotan sus parámetros (tope de filas, listas cerradas, búsqueda escapada), fijan `search_path`, y se cierran a `anon`; los nombres de compra y el código web no son datos personales.
- Ninguna vista de stock expone costos ni márgenes. La tienda pública no cambia.

## Requisitos transversales

- **RF-TRV-1** Los listados nuevos cargan por tandas con carga infinita, «Cargar más» accesible, y estados de carga, error y fin (patrones compartidos); buscar, filtrar u ordenar los reinicia.
- **RF-TRV-2** Las miniaturas de producto usan `MiniaturaProducto`.
- **RF-TRV-3** El filtro de tienda de los listados usa el desplegable con buscador del patrón de tienda del repo; no se agregan variantes propias.

## Fuera de alcance

- Traer datos reales de Mercado Libre y las cuentas (MSF-1127).
- Que los pedidos de la tienda tomen o reserven stock.
- Stock propio o efectos contables por nombre de compra.
- La barra superior de tienda global (MSF-1138).
- Las vistas «Precios calculados» y «Descuentos por cantidad» del selector de Productos (otras épicas).
- Reemplazar el listado actual de Productos.

## Supuestos a confirmar (no son decisiones del dueño)

1. «Tomado» y «Reservado» salen de la misma fuente: las reservas «A pedido» (decisiones 1).
2. «Código web» se carga en alta y edición del producto, sin unicidad (decisión 2).
3. «Compra a nombre de» con nombres agregados es solo un nombre (decisión 3).
4. «Stock bajo» usa el mínimo de cada producto (decisión 10).
5. F-STK-19 y F-STK-20 no tienen maqueta propia de edición: se usan las de Stock e IngresoMercaderia.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` revisado para `Stock`, `StockMovimientos`, `StockMasVendidos`, `StockTomaInventario`, `IngresoMercaderia`, `ProductosPorCategoria` y `Productos`.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| Stock · botones «Lista» / «Por categorías» | RF-STK-19-1, CA-STK-19-5 | Selector de vista |
| Stock · filas de categoría que se abren, «· N productos» | RF-STK-19-2, RF-STK-19-3, CA-STK-19-1, CA-STK-19-4 | Sumas por rama |
| Stock · «Necesitan reposición» | RF-STK-19-3 | Cuenta por categoría |
| Stock · desplegable «Tienda» con buscador, nota de tienda | RF-STK-19-4, RF-STK-19-5, RF-STK-19-11, CA-STK-19-3 | Aviso de productos fuera |
| Stock · texto «Reservado: …» y nota «Un solo stock…» | RF-STK-19-7 | Texto literal de la maqueta |
| Stock · columna «Mercado Libre» y detalle «en N cuentas» | RF-STK-19-9, RF-STK-19-10, CA-STK-19-6 | Sin datos: «Sin publicar» |
| Stock · filtros Depósito y estado, búsqueda | RF-STK-19-6, CA-STK-19-2 | Combinables |
| Stock · «Más vendidos», «Toma de inventario», «Ingreso de mercadería», «Nuevo movimiento», «Ver solo alertas», subtítulo, orden de columnas y de la barra de filtros, estado vacío | RF-STK-19-12 | Como el prototipo |
| Stock · pestañas, «Actualizar por Excel», «Exportar», «Editar mínimo», «Trasladar», «Motivos de movimiento» | Fuera de alcance | Funciones existentes que el prototipo no dibuja; se conservan hasta que se decida |
| Stock · diálogo «Registrar movimiento de stock»: orden, segmentados, ayudas, motivo por defecto, «Stock resultante» | RF-STK-19-12 | Se cierra al cambiar de empresa (ver «Empresa activa») |
| Stock · diálogo «Tienda o canal», estados «A pedido»/«Entrante», costos | Fuera de alcance | Sin datos todavía |
| Movimientos · «Lista / Por categorías», «Categoría: ·», columna «Mercado Libre», tienda | RF-STK-19-8, RF-STK-19-9, RF-STK-19-10 | Resumen por producto |
| Movimientos · tablero por período (Inicial, Entradas, Ventas, Devol., Ajustes, Cobertura, Última venta), detalle al clic, «Exportar», «Nuevo movimiento» | Fuera de alcance | El tablero se construye en otra tanda |
| Más vendidos · «Lista / Por categorías», «Buscar tienda», columna «Stock actual» | RF-STK-19-8, RF-STK-19-10, RF-STK-19-12 | Mismas sumas |
| Toma de inventario · «Lista / Por categorías», «Buscar tienda», conteo por depósito, lista de todos los productos | RF-STK-19-8, RF-STK-19-12 | El campo «Contado» no cambia |
| Ingreso · desplegable «Compra a nombre de» con «Buscar o escribir uno nuevo» | RF-STK-20-1, RF-STK-20-2, CA-STK-20-1, CA-STK-20-3 | Con «Agregar» |
| Ingreso · columna «A nombre de» del historial | RF-STK-20-4, CA-STK-20-2 | Reemplaza la columna «Tienda» actual |
| Ingreso · filtro «Ver compras de» | RF-STK-20-5, CA-STK-20-4 | |
| Ingreso · título, descripción, dos columnas, «Últimos ingresos», ayuda bajo «Compra a nombre de», chip de «A nombre de» | RF-STK-20-6 | |
| Ingreso · «Depósito de mercadería de destino» | RF-STK-20-7, CA-STK-20-5 | |
| Ingreso · «Stock resultante» | RF-STK-20-8, CA-STK-20-6 | |
| Ingreso · aviso «Stock entrante en breve pasa a Stock al registrar» | Fuera de alcance | El sistema no lo hace (F-CAT-17: lo elegido a mano sigue mandando); requiere decisión del dueño |
| Ingreso · «Traer de una orden…», «Subir Excel», campo único «Escribí el nombre, el código o escaneá» | Fuera de alcance | Pendientes: hoy se usa una lista por línea y «Agregar producto» |
| Ingreso · Proveedor, Fecha, Remito, cantidad, costo, «Limpiar», «Registrar ingreso» | RF-STK-20-6 | Misma función que antes |
| Ingreso · pestaña «Archivo anterior al sistema», filtros del historial, Estado y «Anular» (no están en el prototipo) | RF-STK-20-6 | Se conservan |
| Productos · selector de vista «Listado» (actual, por defecto) | RF-CAT-19-1, CA-CAT-19-2 | El resto de la pantalla actual no cambia |
| Por categoría · botones «Listado» / «Por categoría» | RF-CAT-19-1, CA-CAT-19-2 | «Precios calculados» y «Descuentos por cantidad»: otras épicas |
| Por categoría · chips de categoría | RF-CAT-19-1 | |
| Por categoría · subtítulo, categoría bajo el producto, chips de Tomado, Disponible y Estado | RF-CAT-19-5 | |
| Por categoría · columnas Producto, SKU, Código web, Stock real, Tomado, Disponible, Vendidos 30 días, Estado | RF-CAT-19-2, RF-CAT-19-4, CA-CAT-19-1, CA-CAT-19-3 | |
| Por categoría · texto «Disponible = stock real menos lo tomado» y aviso de tomado | RF-CAT-19-3, RF-CAT-19-5 | |
| Por categoría · búsqueda, desplegable «Tienda», chip «Sin categoría» y cantidad de productos (no están en el prototipo) | RF-CAT-19-1, RF-TRV-1, RF-TRV-3 | Se conservan |
| Por categoría · «Inactivos · N», «Stock bajo · N» | RF-CAT-20-1, CA-CAT-20-1 | |
| Por categoría · «Ordenar por» | RF-CAT-20-2, CA-CAT-20-2 | |
| Por categoría · «No hay productos con esos filtros» | RF-TRV-1 | Estado vacío compartido |
| **Empresa activa** | RF-STK-19-10, RF-STK-20-1, RF-CAT-19-1 | Ver sección «Empresa activa»; test que cambia de empresa en cada pantalla |

## Verificación

Cada CA queda cubierto por una prueba E2E de Playwright o pgTAP (detalle por tarea en `tasks.md`). Contrato de datos en `plan.md`.
