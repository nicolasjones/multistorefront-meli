# Feature Specification: Descuentos por cantidad (F-PRE-26…29)

**Épica**: MSF-1132 (Cliente · Precios y dólar · Descuentos por cantidad) · **Spec**: `descuentos-por-cantidad` · **Historias**: MSF-1133 `F-PRE-26` Catálogo de conceptos de escala · MSF-1134 `F-PRE-27` Escalas por cantidad en cada producto · MSF-1135 `F-PRE-28` Aviso al cambiar un valor general · MSF-1136 `F-PRE-29` Ver y editar las escalas de todos los productos · **Prioridad**: P1 (F-PRE-26/27) y P2 (F-PRE-28/29)
**Alcance de entrega**: `refine` y `supabase` (sin `kestra`, `superset` ni `workers`: todo se calcula al leer o al guardar líneas).
**Estado**: spec redactada, **sin implementar**. No hay migraciones, RPC ni pantallas en este PR.
**Fuente**: ticket MSF-1132 y sus cuatro historias (requisitos y escenarios), `design/GUIA-pedidos-cliente.md`, prototipos `ProductoEditar.dc.html`, `DescuentosPorCantidad.dc.html` y `VentasComprobante.dc.html` con sus inventarios, constitución (Principios VII y VIII) y el código de `dokploy`. Decisiones y alternativas descartadas: [`decisiones.md`](./decisiones.md).

## Objetivo

Que cada producto tenga las **escalas de descuento por cantidad** que necesite, armadas con **conceptos generales** (p. ej. Pack, Caja, Bulto: nombre, unidades y % general) que se eligen de una lista. Un producto puede usar el valor general o uno propio; cambiar un general avisa a qué productos afecta. El descuento rige para **todos los clientes** y reemplaza a los precios fijos x1/x5/x10/x50.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| Precios fijos por escala x5/x10/x50 (`dominio.producto_precios_escala`, RPC `guardar_precios_escala`, `private.precio_para`, tarjeta `EscalasPrecio` de la ficha) | **Existe y se reemplaza** (F-PRE-15) |
| Elección de la escala por tipo de cliente y cantidad (`private.escala_para_linea`: solo mayoristas) | **Existe y cambia**: rige la cantidad, para todos |
| Motor único del precio de línea (`private.precio_para_calculo`, `precio_linea_venta`, lista del cliente, promoción) y la línea de venta con su `escala` (`check` x1…x50) | **Existe y se extiende** |
| Tienda pública (`precio_final_publico_escala`), presupuesto de la tienda, importación de productos y API que mencionan x5/x10/x50 | **Existen y se adaptan** sin romperse (D10) |
| Conceptos, escalas por cantidad, vista «Descuentos por cantidad», aviso de cambio general | **No existen**: todo nuevo |
| Descuento máximo del producto (MSF-1087/1088), descuento por total (MSF-1078) y «rige el menor» completo (MSF-1081) | **No existen** y son otras épicas |
| `MiniaturaProducto`, carga infinita, `FiltroEmpresa`, patrones de ayuda y manual | **Existen** y se reutilizan |

Las cuatro historias están **por hacer**.

## Decisiones delegadas y supuestos a confirmar

Detalle en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | **Conversión** de los x5/x10/x50 cargados: cada precio pasa a una escala **propia** con % = 1 − precio/lista, verificado contra el motor por tienda; **ese precio mayorista pasa a todos los clientes** (baja el precio al público de esos productos); conceptos de partida **Pack 5 u., Caja 10 u., Bulto 50 u.** con % general 0 solo en organizaciones que los necesiten (D9). | **(confirmar)** nombres y % general |
| S2 | Un precio fijo **igual o mayor que la lista**, sin lista o que el motor no reproduzca **no se convierte** y se informa; ese cliente pasa a pagar el precio normal (nunca más que antes). El cruce con el **costo** no está en el servidor (los costos viven por proveedor y moneda): la ficha avisa «Queda debajo del costo» a quien ya ve costos y el listado por entorno de lo no convertible es `private.escalas_no_convertibles()`; el cruce del costo en la conversión queda como seguimiento trazado. | **(confirmar)** |
| S3 | **La escala nunca encarece**: rige el menor entre el precio normal que hoy rige (lista o descuento del cliente) y el de la escala; no se suman. La combinación completa es MSF-1081. | Decisión de la guía · **(confirmar)** el alcance |
| S4 | **El tope del descuento máximo** lo especifica MSF-1087 (historia F-PRE-30, ticket MSF-1088) con `private.descuento_con_tope(producto, organizacion, descuento)`; **esta épica no lo redefine**. El % de la escala pasa siempre por `private.descuento_escala_aplicable`, único punto donde se llama a `descuento_con_tope`. Si MSF-1087 ya está implementada cuando se implementa F-PRE-27, el enganche es **obligatorio** (y la marca «Frenado por el máximo (N %)» de la ficha, que MSF-1087 asigna a esta épica, se construye); si no, sin tope y la marca queda como tarea condicional con seguimiento trazado. | **(confirmar)** que se pueda entregar antes |
| S5 | **Permisos**: sección `productos` existente (`lectura` ve, `edicion` administra); sin acción nueva. | **(confirmar)** |
| S6 | **Conceptos compartidos** por toda la organización (ambas tiendas); sin conceptos por tienda. | Supuesto del ticket |
| S7 | Un **cambio de unidades** que repita las unidades de otra escala de un producto se **rechaza** hasta darle unidades propias (D4). | **(confirmar)** |

## Modelo de datos (DER)

Dos tablas nuevas en `dominio` (datos de negocio del producto; Principio VII verificado objeto por objeto: no hay nada de plataforma). Se **altera** `comprobantes_venta_lineas` con columnas nuevas (aditivo). La tabla heredada de precios fijos queda **sin cambios** y congelada.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.conceptos_escala` | nueva | Concepto general de la organización: nombre, unidades y % general |
| `dominio.producto_escalas` | nueva | Escala de un producto: concepto elegido y valores propios (nulos = general) |
| `dominio.comprobantes_venta_lineas` | alterada | Snapshot de la escala aplicada: concepto, unidades y %; la columna heredada `escala` queda en `x1` |
| `dominio.producto_precios_escala` | existente | Precios fijos heredados: se convierten y quedan congelados (no se borra) |
| `dominio.productos` | existente | Producto con su precio de lista |
| `public.organizaciones` | existente | Organización dueña de los datos |

```mermaid
erDiagram
  organizaciones ||--o{ conceptos_escala : "tiene"
  conceptos_escala ||--o{ producto_escalas : "se elige en"
  productos ||--o{ producto_escalas : "tiene"
  productos ||--o{ producto_precios_escala : "heredado"
  productos ||--o{ comprobantes_venta_lineas : "se vende en"

  conceptos_escala {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    text nombre "nueva: 1 a 60 caracteres"
    text nombre_normalizado "nueva: lower(btrim), único por organización"
    integer unidades "nueva: 2 o más"
    numeric descuento_pct "nueva: numeric(13,9), de 0 a menos de 100"
    timestamptz created_at "nueva"
    timestamptz updated_at "nueva"
  }
  producto_escalas {
    uuid producto_id PK "nueva: FK compuesta (producto_id, organizacion_id)"
    uuid concepto_id PK "nueva: FK compuesta (concepto_id, organizacion_id), on delete restrict"
    uuid organizacion_id FK "nueva"
    integer unidades "nueva: propia, nula = general; 2 o más"
    numeric descuento_pct "nueva: propio, nulo = general; de 0 a menos de 100"
    timestamptz created_at "nueva"
    timestamptz updated_at "nueva"
  }
  comprobantes_venta_lineas {
    uuid id PK
    text escala "existente: heredada, las líneas nuevas llevan x1"
    text escala_concepto "nueva: nombre del concepto aplicado"
    integer escala_unidades "nueva: unidades efectivas al vender"
    numeric escala_descuento_pct "nueva: % efectivo al vender"
  }
  producto_precios_escala { uuid producto_id PK }
  productos { uuid id PK }
  organizaciones { uuid id PK }
```

Coherencia entre filas: `producto_escalas` apunta a `productos (id, organizacion_id)` y a `conceptos_escala (id, organizacion_id)` (los dos de la **misma organización**); `unique (organizacion_id, nombre_normalizado)` en conceptos; borrar un concepto en uso lo impide la FK (`on delete restrict`), y la RPC traduce el error (RF-PRE-26-3). La unicidad de unidades efectivas por producto la hace la RPC y un disparador de respaldo (D4). Índices de uso: `producto_escalas (organizacion_id, concepto_id)` (conteo de impacto) y `(producto_id)`.

## User Scenarios & Testing *(mandatory)*

### US1 · Catálogo de conceptos de escala (F-PRE-26, MSF-1133) — P1

Quien administra productos abre «Conceptos…» en la ficha de un producto y ve la lista de conceptos con **Nombre, Unidades y % general**. Puede agregar (nombre, unidades, %), editar y eliminar; un concepto en uso no se elimina (el botón figura deshabilitado con el motivo). El mismo catálogo se ve desde la vista «Descuentos por cantidad» (US4).

### US2 · Escalas por cantidad en cada producto (F-PRE-27, MSF-1134) — P1

En la ficha, la tarjeta de escalas lista **Concepto, Desde unidades, Descuento y Precio c/u sin IVA**. «+ Agregar escala» suma una fila donde el concepto se **elige de la lista** (sin tipear). Unidades y % muestran el general como ayuda; escribir un valor lo vuelve **propio** («Propio (general: …)») y vaciarlo vuelve al general. «Guardar escalas» guarda todo junto. Rige para **todos los clientes**; el precio por unidad resultante se ve en la fila. Al vender, la línea usa la escala de mayores unidades que la cantidad alcance, y los x5/x10/x50 cargados ya pasaron a valores propios sin cambiar ningún precio.

### US3 · Aviso al cambiar un valor general (F-PRE-28, MSF-1135) — P2

Los conceptos se editan en el lugar, sin «Aplicar» por fila, y «Listo» guarda lo editado (como la maqueta). «Listo» no cierra con datos inválidos, con un alta sin agregar ni si el servidor rechaza un guardado; cerrar con la cruz, Escape o clic afuera con cambios pide confirmar el descarte. Mientras se escribe no se cierra. Antes de guardar se relee el catálogo y solo se pisan los campos tocados; si el mismo campo cambió por otra persona, o el concepto ya no existe, se avisa. Los renombres encadenados se guardan en el orden que libera cada nombre; un intercambio directo se rechaza con su explicación. En el aviso, la cruz, Escape, clic afuera y «Cancelar» después de un rechazo vuelven a la ventana con lo escrito, para corregirlo o reintentarlo con «Listo». Al pulsar «Listo» con un cambio de unidades o % de un concepto en uso, aparece **un aviso por concepto cambiado**: «N productos usan el general y cambian. M productos tienen valores propios. ¿Qué hacemos con esos?» con tres opciones: **dejarlos como están** (marcada), **pasarlos todos al general** o **elegir uno por uno** (lista con buscador, «Hoy (propio)» y «Quedaría», «Tildar todos» y «Destildar todos»). «Cancelar» (sin un rechazo previo) no aplica nada y deja ese concepto como estaba; resuelto el último aviso, la ventana se cierra.

### US4 · Ver y editar las escalas de todos los productos (F-PRE-29, MSF-1136) — P2

Productos suma la cuarta vista «Descuentos por cantidad»: una **fila por producto** y una **columna por concepto** con el valor que rige, distinguiendo propio y general. Buscador y filtro «Solo los que tienen valores propios». Al tocar la casilla de un producto y concepto se abre una ventana para cambiar, agregar o quitar esa escala («Guardar», «Quitar escala», «Cancelar»). La lista carga por tandas.

## Requirements *(mandatory)*

**Catálogo (F-PRE-26)**
- **RF-PRE-26-1** DEBE permitir agregar, editar y eliminar conceptos con nombre, unidades (2 o más) y % general (de 0 a menos de 100).
- **RF-PRE-26-2** NO DEBE permitir dos conceptos con el mismo nombre en la organización (sin distinguir mayúsculas ni espacios sobrantes).
- **RF-PRE-26-3** NO DEBE permitir eliminar un concepto en uso por algún producto.
- **RF-PRE-26-4** DEBE aplicar el cambio de un general a los productos que no tengan valor propio de ese campo (el aviso y sus opciones son RF-PRE-28).

**Escalas del producto (F-PRE-27)**
- **RF-PRE-27-1** DEBE permitir agregar y quitar escalas eligiendo el concepto de una lista, sin escribir el nombre; un concepto no se repite en un producto.
- **RF-PRE-27-2** DEBE permitir cambiar unidades, % o ambos en el producto; vacío usa el general.
- **RF-PRE-27-3** DEBE mostrar el precio por unidad resultante y guardar los cambios (una acción para todas las filas, con control de conflicto por una versión del conjunto de escalas del producto, D21).
- **RF-PRE-27-4** DEBE aplicar el descuento por cantidad a **todos** los clientes (decidido; hoy es solo de mayoristas).
- **RF-PRE-27-5** DEBE reemplazar los precios fijos x1/x5/x10/x50 convirtiendo los ya cargados a valores propios, sin que el neto de ninguna escala cambie al convertir y sin que nadie pague más que antes (decidido; S1, S2).
- **RF-PRE-27-6** NO DEBE tener un producto dos escalas con las mismas unidades efectivas.

**Aviso (F-PRE-28)**
- **RF-PRE-28-1** DEBE avisar antes de aplicar un cambio de unidades o %, con cuántos productos usan el general y cuántos tienen valores propios.
- **RF-PRE-28-2** DEBE ofrecer: dejarlos como están (marcado por defecto), pasarlos todos al general o elegir uno por uno.
- **RF-PRE-28-3** DEBE mostrar, al elegir uno por uno, el valor de hoy y cómo quedaría, con buscador.
- **RF-PRE-28-4** NO DEBE aplicar nada si se cancela.

**Vista de todos los productos (F-PRE-29)**
- **RF-PRE-29-1** DEBE agregar en Productos la vista «Descuentos por cantidad», sin reemplazar las vistas actuales.
- **RF-PRE-29-2** DEBE mostrar una fila por producto y una columna por concepto, distinguiendo valor propio y general.
- **RF-PRE-29-3** DEBE ofrecer buscador y filtro de productos con valores propios.
- **RF-PRE-29-4** DEBE permitir desde una casilla cambiar, agregar o quitar la escala de ese producto.
- **RF-PRE-29-5** DEBE cargar la lista de forma diferida (lazy loading) por tandas, con «Cargar más» accesible por teclado.

**Motor y seguridad (transversales, de esta spec)**
- **RF-DQ-1** El precio de una línea (mostrador, presupuesto, pedido de la tienda) elige la escala de **mayores unidades efectivas ≤ cantidad** del producto y aplica su % sobre el precio de lista, en la misma cadena (pesos, regla de la tienda, IVA) que hoy usa el precio fijo (D5, D6); sin escala que alcance, rige el precio normal.
- **RF-DQ-2** El precio de la línea es el **menor** entre el precio normal que rige (con lista o descuento del cliente) y el de la escala; nunca se suman y la escala nunca encarece (D7); si el neto de la escala redondea a menos de $ 0,01, no se aplica. La promoción sigue ganando solo si es estrictamente menor.
- **RF-DQ-3** El % de la escala se calcula en una **única función** (`private.descuento_escala_aplicable`) para que el descuento máximo (`private.descuento_con_tope` de MSF-1087) lo frene sin otro cambio (D8). El % es menor a 100 y el piso de $ 0,01 de RF-DQ-2 impide que el descuento deje la línea en cero.
- **RF-DQ-4** La línea guarda el **snapshot** de la escala aplicada (D14); editar un concepto después no cambia lo vendido y la nota de crédito hereda el snapshot.
- **RF-DQ-5** La **conversión** (D9) corre en una migración aditiva: reproduce el neto de cada escala al centavo **por producto y empresa contra el motor** (moneda, regla y redondeo incluidos); lo que no coincide no se convierte y se informa (la migración no aborta); no borra la tabla heredada y emite un resumen con conteos.
- **RF-DQ-6** `public.guardar_precios_escala` (importación, API) sigue funcionando: convierte lo recibido a escalas propias con la misma fórmula, o falla con error claro si no hay un concepto con esas unidades o la conversión no es posible (D10). La tienda y el presupuesto dejan de depender del tipo de cliente: el consumidor sin tipo también recibe la escala por cantidad (D11, D22); las RPC públicas de la tienda devuelven solo el precio resultante, nunca concepto, unidades ni %; **la única excepción** es la tabla de tramos de `precios_cliente`, que la ven solo quienes la ven hoy (cliente con cuenta y tipo mayorista) y muestra desde cuántas unidades y el precio por unidad, **sin nombre de concepto ni %**; un cliente sin tipo o sin cuenta no la recibe.
- **RF-DQ-7** **Autorización común** de toda RPC nueva: `security definer`, `search_path = ''`, organización tomada del contexto (nunca de un parámetro), nivel `edicion` en `productos` para escribir y para el conteo y el listado de impacto (`contar_impacto_concepto`, `listar_impacto_concepto`, que enumeran productos), y `lectura` para leer (`42501` si falta); un concepto o producto de otra organización da el mismo error que «no existe». `revoke … from public, anon` y `grant execute … to authenticated`. Tablas nuevas con RLS por organización, `select` para `authenticated` con `lectura`, **sin escritura directa**, sin privilegios para `anon` y con `grant … to service_role` (trampa T1).
- **RF-DQ-8** Las RPC que reciben listas (ids de productos del «uno por uno», filas de escalas de un producto) **acotan su tamaño** (200 productos por aplicación, 50 escalas por producto y, al cambiar las unidades o el % de un concepto, hasta 5000 productos que lo usen: más allá se rechaza con `concepto_muy_usado`), validan que todo pertenezca a la organización y son idempotentes ante un reintento. Los listados acotan `p_limite` a 200.
- **RF-DQ-9** Cada alta, edición y baja de concepto, cada cambio de un general aplicado, **cada guardado de escalas de un producto** (ficha, vista F-PRE-29 y `guardar_precios_escala`) y la conversión dejan un evento en Actividad con conteos, sin nombres de producto ni importes; las dos tablas entran a la exportación total desde la fase 1 (trampas T4/T6).
- **RF-DQ-11** Las escalas de la ficha se leen por `public.listar_escalas_producto(producto)`, que devuelve cada escala con sus valores propios, los generales, los efectivos y la **versión** del conjunto (D21); `guardar_escalas_producto` la exige. Cambiar unidades de un concepto, pasar al general o guardar escalas que dejen unidades efectivas repetidas en algún producto se rechaza entero (`23505`, sin escribir nada; D20). Mientras no exista el aviso (fase 3), un concepto en uso solo admite cambiar el nombre (D19).
- **RF-DQ-10** **Empresa activa** (Principio VIII): ver «Matriz pantalla↔criterios».

## Criterios de aceptación

| ID | Criterio | Historia |
|---|---|---|
| CA-PRE-26-1 | Con el concepto Caja de 10 u. y 10 %, un producto que lo usa sin valores propios rige 10 u. y 10 % | US1 |
| CA-PRE-26-2 | Un concepto en uso no se puede eliminar; uno sin uso sí | US1 |
| CA-PRE-26-3 | Un nombre repetido («caja», « Caja ») se rechaza; unidades 1 o % de 100 se rechazan | US1 |
| CA-PRE-27-1 | Con la escala Caja 10 u. 10 %, vender 10 unidades a un consumidor final descuenta 10 % | US2 |
| CA-PRE-27-2 | Un producto con % propio de 18 sigue en 18 % cuando cambia el general | US2 |
| CA-PRE-27-3 | Al borrar el valor propio y guardar, el producto vuelve al general | US2 |
| CA-PRE-27-4 | Dos escalas con las mismas unidades efectivas en un producto se rechazan (el choque por cambio de general se prueba en CA-PRE-28-5, S7) | US2 |
| CA-PRE-27-5 | Tras la conversión, el neto de cada escala convertida es el mismo que daba el precio fijo, al centavo, en cada tienda (con regla, redondeo, precio propio, USD y lista del cliente); los no convertibles se informan y nadie paga más que antes; el consumidor final pasa a recibir el precio mayorista | US2 |
| CA-PRE-27-6 | Un concepto no se puede repetir en un producto; la ficha lista las escalas de la base y dos personas que editan a la vez no se pisan (`40001`) | US2 |
| CA-DQ-1 | Un cliente con lista del −20 % que compra 10 unidades con escala −10 % paga el precio de la lista (no más caro); sin lista paga el de la escala | US2 |
| CA-DQ-2 | Una línea de 4 unidades con escalas desde 5 y 10 u. no recibe descuento; de 12 recibe la de 10 u. aunque la de 5 esté antes en la lista | US2 |
| CA-DQ-3 | Editar el concepto después de vender no cambia la línea ya guardada; la nota de crédito devuelve al precio cobrado | US2 |
| CA-DQ-4 | `guardar_precios_escala` con precios x5/x10/x50 los convierte a escalas propias; sin concepto de esas unidades responde con error claro | US2 |
| CA-PRE-28-1 | Con productos con valor propio, cambiar el general y dejarlos como están conserva su valor | US3 |
| CA-PRE-28-2 | Elegir uno por uno con dos tildados y aplicar pasa solo esos dos al general | US3 |
| CA-PRE-28-3 | El aviso muestra los conteos correctos (usan el general / tienen propios) y se repite por cada concepto cambiado | US3 |
| CA-PRE-28-4 | Cancelar el aviso o la ventana no cambia ningún dato | US3 |
| CA-PRE-28-5 | Si pasar al general (todos o uno por uno) dejara a algún producto con unidades repetidas, se rechaza todo y no se escribe nada; editar un concepto entre el conteo y la aplicación da conflicto | US3 |
| CA-PRE-29-1 | Con la vista abierta, tocar una casilla y guardar cambia solo ese producto | US4 |
| CA-PRE-29-2 | Con el filtro activado solo figuran los productos con valores propios | US4 |
| CA-PRE-29-3 | La lista carga por tandas hasta el final; buscar o filtrar la reinicia; el total sigue visible | US4 |
| CA-PRE-29-4 | El buscador filtra por nombre o código y combina con el filtro de valores propios | US4 |
| CA-DQ-7 | Con un % que deja el neto en menos de $ 0,01 la escala no se aplica y rige el precio normal | US2 |
| CA-DQ-8 | Reintentar una aplicación o guardado ya hecho no duplica ni cambia nada (con la versión vieja responde `40001`; con el mismo contenido y la versión vigente es éxito sin cambios); una lista de ids de más de 200 se rechaza | US3 |
| CA-DQ-9 | La tienda, el presupuesto y el mostrador aplican la misma escala a un consumidor sin tipo; las RPC públicas no devuelven concepto, unidades ni % (salvo los tramos de `precios_cliente`, abajo); un cliente sin tipo o sin cuenta no recibe tramos desde `precios_cliente` y uno mayorista recibe unidades y precio por unidad sin concepto ni % | US2 |
| CA-DQ-10 | Los listados de escalas no devuelven costo ni margen; «Queda debajo del costo» solo aparece a quien ya ve costos | US2 |
| CA-DQ-11 | Con el tope de MSF-1087 disponible, un producto con máximo 5 % y escala de 10 % descuenta 5 % y la fila de la ficha muestra «Frenado por el máximo (5 %)»; sin máximo no hay marca (condicional a S4) | US2 |
| CA-DQ-5 | Una persona con solo `lectura` ve todo y no tiene botones de edición; las RPC de escritura y las de impacto (`contar_impacto_concepto`, `listar_impacto_concepto`) responden `42501` | todas |
| CA-DQ-6 | Aislamiento: otra organización no lee ni escribe nada y recibe el mismo error que ante un id inexistente; `anon` no ejecuta nada | todas |

## Verificación por requisito

| Requisito / criterio | Prueba |
|---|---|
| RF-PRE-26-*, CA-PRE-26-* | pgTAP `conceptos_escala.test.sql` (alta, edición, nombre repetido, en uso) y Vitest del diálogo «Conceptos…» |
| RF-PRE-27-1…4, 6, CA-PRE-27-1…4 | pgTAP `producto_escalas.test.sql` (valores propios y generales, unicidad efectiva, conflicto) y Vitest de la tarjeta |
| RF-PRE-27-5, RF-DQ-5, CA-PRE-27-5 | pgTAP `escalas_conversion.test.sql` (neto antes = después **por tienda** contra el motor, con regla y redondeo, precio propio, USD, lista del cliente, no convertibles; «debajo del costo» es solo de la ficha, ver S2) |
| RF-DQ-1…4, 6, CA-DQ-1…4 | pgTAP `escalas_motor_precio.test.sql` (cantidad, lista, promo, snapshot, nota de crédito, `guardar_precios_escala`) y paridad con el motor anterior sin escalas |
| RF-PRE-28-*, CA-PRE-28-* | pgTAP `concepto_cambio_general.test.sql` y Vitest del aviso (tres opciones, cancelar) |
| RF-PRE-29-*, CA-PRE-29-* | pgTAP `escalas_listado.test.sql` y Vitest de la vista (carga infinita, filtro, ventana) |
| RF-DQ-7…9, CA-DQ-5, 6 | pgTAP `escalas_seguridad.test.sql` (dos organizaciones, `anon`, `lectura` sin escritura, `search_path`, tope de listas) + `rls_en_toda_tabla`, `privilegios_anon_endurecidos` y `exportacion_total` verdes |
| RF-DQ-10 | Vitest «cambiar de empresa» (la vista, el diálogo y la tarjeta de la ficha abiertos no se cierran ni pierden datos) |
| RF-DQ-3, RF-DQ-6, RF-DQ-8, RF-DQ-11, CA-PRE-27-6, CA-PRE-28-5, CA-DQ-7…10 (CA-DQ-11, condicional a S4: pgTAP del tope y Vitest de la marca) | pgTAP `escalas_motor_precio` (piso de $ 0,01; consumidor sin tipo en mostrador, presupuesto y tienda), `escalas_seguridad` (idempotencia, tope de ids, costo ausente de los listados, RPC públicas sin concepto ni %), `concepto_cambio_general` (choques y conflicto) y Vitest de la ficha (dos ediciones concurrentes) |
| CA-DQ-5, RF-PRE-29-3, CA-PRE-29-4 | Vitest: con solo `lectura` no hay botones de edición; el buscador combina con el filtro; los eventos de Actividad (conteos, sin nombres) en pgTAP `escalas_seguridad` |
| Recorrido completo | E2E `apps/web/e2e/descuentos-por-cantidad.e2e.ts`: crear un concepto, asignarlo a un producto, cambiar el general con aviso y vender una cantidad que lo alcance |

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` se corrió sobre `ProductoEditar`, `DescuentosPorCantidad` y `VentasComprobante`. El inventario no recoge lo que las maquetas generan por código (filas de escalas, ventana de conceptos, aviso); se suman a mano (guía). La regla de fuentes manda: lo no pedido por estas historias (descuento máximo, descuento por monto, vínculo con Mercado Libre, variantes, precio y costo) **no se toca**.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| `ProductoEditar` · tarjeta de escalas: tabla Concepto, Desde unidades, Descuento, Precio c/u sin IVA, «Eliminar» por fila | CA-PRE-27-1…3 | El selector de concepto lista solo los no usados por el producto |
| «+ Agregar escala», «Guardar escalas», estado «sin guardar» | CA-PRE-27-3 | Textos de error del prototipo: «Elegí el concepto en todas las escalas» y «Las unidades tienen que ser 2 o más y no repetirse» |
| Ayuda «General» / «Propio (general: …)» bajo unidades y %, placeholders con el general | CA-PRE-27-2, 3 | |
| Nota «Frenado por el máximo (…)» | CA-DQ-11 | **Condicional**: se construye en la tarjeta de escalas cuando `private.descuento_con_tope` ya existe (S4); mientras no exista, queda fuera con seguimiento trazado. El campo «Descuento máximo» y su tarjeta son de MSF-1087 y no se tocan |
| Nota «Queda debajo del costo» | CA-DQ-10 | Solo a quien ya ve costos (D13); el precio c/u de la ficha se calcula sobre el precio de lista, sin empresa (D23), y la venta aplica la regla de cada tienda |
| «Conceptos…» y ventana «Conceptos de escala»: Nombre, Unidades, % general, «Eliminar» («En uso» y deshabilitado si está en uso), fila de alta («Nombre, ej.: Caja x12», «Unid.», «%», «Agregar») y «Listo» | CA-PRE-26-1…3 | |
| Aviso «Aplicar»: título por concepto, conteos, tres opciones con la primera marcada, buscador, tabla «Hoy (propio)» / «Quedaría», «Tildar todos», «Destildar todos», contador, «Aplicar» | CA-PRE-28-1…4 | El «120 productos» de la maqueta es de ejemplo; sale del servidor. Desvío: sin productos con valores propios no se muestran las tres opciones (no hay nada que decidir) |
| `DescuentosPorCantidad` · pestañas de vistas «Listado», «Por categoría», «Precios calculados», «Descuentos por cantidad» | CA-PRE-29-1 | Solo se suma la cuarta vista y su acceso en el listado de Productos (guía); las otras no cambian |
| Tabla Producto + una columna por concepto con «general: …» / valor propio | CA-PRE-29-2 | **Adición declarada**: miniatura chica con zoom (`MiniaturaProducto`), «Ver ficha» por fila |
| Buscador «Buscar producto por nombre o código» y filtro «Solo los que tienen valores propios · N» | CA-PRE-29-2, CA-PRE-29-4 | |
| Ventana de edición: campos «Desde unidades» y «Descuento», «Quitar escala», «Cancelar», «Guardar» | CA-PRE-29-1 | |
| Estados de lista (cargando, vacío, error con reintentar, fin), «Cargar más» accesible, total visible | CA-PRE-29-3 | Carga infinita (regla del repo), sin paginación |
| `VentasComprobante` · texto de cada línea («Caja −10 %») | CA-DQ-3 | Solo la **escala**; las marcas de lista, total de la compra y promoción (`descTxt`, «Por monto…») son de MSF-1078/MSF-1081 |
| **Empresa activa** | RF-DQ-10 | **Empresa activa: no aplica** a conceptos, escalas y a la vista «Descuentos por cantidad»: son de la organización y compartidos por las tiendas (S6). Ninguna consulta de estas pantallas filtra por empresa ni muestra columna «Empresa». Al cambiar la empresa en la barra superior, la vista, la ventana de edición y el diálogo abiertos **no se cierran ni cambian** (no leen la empresa); una prueba Vitest lo verifica. La tarjeta de escalas de la ficha tampoco lee la empresa (precio c/u sobre el precio de lista, D23) y una prueba Vitest cambia de empresa con la ficha abierta. La venta sí usa la empresa del comprobante para aplicar la regla de la tienda (D6) |

No se absorbe en otra pantalla: ningún listado existente administra escalas. **Ayuda y manual**: entrada de ayuda de la vista nueva y de la tarjeta, mapeo en `manualPorDestino.ts` y capturas del manual (`pnpm docs:capturas`). `ProductoAlta` y `ProductosCarga` reflejan el mismo cambio (sin x5/x10/x50 fijos).

## Flujos

1. **Armar escalas**: «Conceptos…» → crear Pack/Caja/Bulto → en la ficha «+ Agregar escala» → elegir concepto, ajustar propios → «Guardar escalas».
2. **Cambiar un general**: «Conceptos…» → editar % → «Listo» → aviso (uno por concepto) → elegir modo → `aplicar_cambio_concepto` en una transacción.
3. **Vender**: línea con cantidad → el motor busca la escala que alcanza, compara con el precio normal y guarda el snapshot.

## Riesgos y desvíos declarados

- **La conversión es lo más riesgoso** (precios reales): se prueba por tienda contra el motor con regla, redondeo, precio propio y USD, lo que no coincide no se convierte y se corre una verificación previa en cada entorno (D9). El % queda fijo respecto de la lista (D18d).
- **El motor de precios es compartido** (listas, promos, tienda, presupuestos): se exige paridad bit a bit con el motor anterior para líneas sin escala y se extiende con funciones nuevas (D22); donde cambia un `returns table` se recrea la función partiendo de su última versión vigente.
- **La conversión baja el precio al público** de los productos con precio mayorista cargado (ahora lo recibe todo el mundo) y puede dejar precios por debajo del costo (la ficha lo avisa, no hay control en el servidor): antes de desplegar en cada entorno se corre `select * from private.escalas_no_convertibles()` (paso obligatorio) y se confirma con el dueño (S1, S2).
- **Dependencias suaves**: el tope de MSF-1087 (especificado, `private.descuento_con_tope`) y la combinación completa de MSF-1081 (no está): se dejan enganchados (D7, D8); el orden de implementación lo decide el dueño y esta épica no redefine el tope.
- **Guarda de precios desactualizados**: **no cubre las escalas** (limitación declarada en la implementación, MSF-1134): `private.lineas_con_promocion_desactualizada` solo recalcula líneas con promoción o con lista; un cambio de escala entre guardar un borrador y confirmarlo no se detecta y se cobra el precio guardado (cuando la guarda sí rechaza, es `PT412` con hint `precios_cambiaron`). Seguimiento trazado para que la guarda considere el snapshot de la escala.
- **Ficha de la tienda**: la tabla de tramos de `precios_cliente` se conserva para quien la ve hoy (mayorista con cuenta) y pasa a mostrar unidades y precio por unidad de las escalas nuevas, sin concepto ni %; mostrar descuentos «a la vista» a todos es MSF-1083.
- **Contradicción prototipo/requisitos**: el prototipo elige la escala por el orden de los conceptos y los requisitos por cantidad; rige la cantidad (D5). Se anota en el PR de implementación y se corrige la maqueta (tarea de cierre).
- **Migraciones aditivas**; reversión: `drop` de las dos tablas, las columnas nuevas y las RPC en una migración posterior, exportando antes los datos; la tabla heredada sigue disponible para volver a precios fijos.

## Fuera de alcance

El campo y la regla del descuento máximo por producto (MSF-1087), descuento por total y su pantalla (MSF-1078), combinar todos los descuentos y las marcas de la línea (MSF-1081), mostrar descuentos en la ficha y la lista de la tienda (MSF-1083), conceptos por tienda, escalas con precio fijo, tipos de cliente con escala propia, borrar la tabla heredada de precios fijos y cambios en promociones o listas de precios.
