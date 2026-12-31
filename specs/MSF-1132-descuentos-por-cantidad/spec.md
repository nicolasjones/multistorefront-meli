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
| S1 | **Conversión** de los x5/x10/x50 cargados: cada precio pasa a una escala **propia** con % = 1 − precio/lista, exacto al centavo; conceptos de partida **Pack 5 u., Caja 10 u., Bulto 50 u.** con % general 0 solo en organizaciones que los necesiten (D9). | **(confirmar)** nombres y % general |
| S2 | Un precio fijo **igual o mayor que la lista** (o sin lista) **no se convierte**: se avisa y queda en la tabla heredada para decidir caso por caso. | **(confirmar)** |
| S3 | **La escala nunca encarece**: rige el menor entre el precio normal que hoy rige (lista o descuento del cliente) y el de la escala; no se suman. La combinación completa es MSF-1081. | Decisión de la guía · **(confirmar)** el alcance |
| S4 | **El tope del descuento máximo** (MSF-1088) no se construye: el cálculo queda en una función para enganchar el tope; sin él, sin tope. | **(confirmar)** que se pueda entregar antes |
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

Al «Aplicar» en «Conceptos…» un cambio de unidades o %, aparece **un aviso por concepto cambiado**: «N productos usan el general y cambian. M productos tienen valores propios. ¿Qué hacemos con esos?» con tres opciones: **dejarlos como están** (marcada), **pasarlos todos al general** o **elegir uno por uno** (lista con buscador, «Hoy (propio)» y «Quedaría», «Tildar todos» y «Destildar todos»). Cancelar no aplica nada.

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
- **RF-PRE-27-3** DEBE mostrar el precio por unidad resultante y guardar los cambios (una acción para todas las filas, con conflicto por `updated_at`).
- **RF-PRE-27-4** DEBE aplicar el descuento por cantidad a **todos** los clientes (decidido; hoy es solo de mayoristas).
- **RF-PRE-27-5** DEBE reemplazar los precios fijos x1/x5/x10/x50 convirtiendo los ya cargados a valores propios, sin que ningún precio cambie solo (decidido; S1, S2).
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
- **RF-DQ-1** El precio de una línea (mostrador, presupuesto, pedido de la tienda) elige la escala de **mayores unidades efectivas ≤ cantidad** del producto y aplica su % sobre el precio normal de la tienda (D5, D6); sin escala que alcance, rige el precio normal.
- **RF-DQ-2** El precio de la línea es el **menor** entre el precio normal que rige (con lista o descuento del cliente) y el de la escala; nunca se suman y la escala nunca encarece (D7). La promoción sigue ganando solo si es estrictamente menor.
- **RF-DQ-3** El % de la escala se calcula en una **única función** (`private.descuento_escala_aplicable`) para que el descuento máximo (MSF-1088) lo frene sin otro cambio (D8). El precio resultante nunca es negativo ni cero por descuento: el % es menor a 100.
- **RF-DQ-4** La línea guarda el **snapshot** de la escala aplicada (D14); editar un concepto después no cambia lo vendido y la nota de crédito hereda el snapshot.
- **RF-DQ-5** La **conversión** (D9) corre en una migración aditiva: no cambia ningún precio (comprobado al centavo sobre todos los valores convertidos, y la migración aborta si alguno difiere), no borra la tabla heredada y cuenta en un aviso lo que no pudo convertir.
- **RF-DQ-6** `public.guardar_precios_escala` (importación, API) sigue funcionando: convierte lo recibido a escalas propias con la misma fórmula, o falla con error claro si no hay un concepto con esas unidades (D10). La tienda deja de depender del tipo de cliente para elegir escala (D11).
- **RF-DQ-7** **Autorización común** de toda RPC nueva: `security definer`, `search_path = ''`, organización tomada del contexto (nunca de un parámetro), nivel `edicion` en `productos` para escribir y para el conteo de impacto, y `lectura` para leer (`42501` si falta); un concepto o producto de otra organización da el mismo error que «no existe». `revoke … from public, anon` y `grant execute … to authenticated`. Tablas nuevas con RLS por organización, `select` para `authenticated` con `lectura`, **sin escritura directa**, sin privilegios para `anon` y con `grant … to service_role` (trampa T1).
- **RF-DQ-8** Las RPC que reciben listas (ids de productos del «uno por uno», filas de escalas de un producto) **acotan su tamaño** (200 productos por aplicación y 50 escalas por producto), validan que todo pertenezca a la organización y son idempotentes ante un reintento. Los listados acotan `p_limite` a 200.
- **RF-DQ-9** Cada alta, edición, baja de concepto y cada cambio de un general aplicado deja un evento en Actividad con conteos y sin nombres de producto; las dos tablas entran a la exportación total (trampas T4/T6).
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
| CA-PRE-27-4 | Dos escalas con las mismas unidades efectivas en un producto se rechazan, también cuando el choque lo causaría un cambio de general (S7) | US2 |
| CA-PRE-27-5 | Tras la conversión, el precio de cada producto con x5/x10/x50 cargado es el mismo que antes, al centavo; los no convertibles se informan | US2 |
| CA-DQ-1 | Un cliente con lista del −20 % que compra 10 unidades con escala −10 % paga el precio de la lista (no más caro); sin lista paga el de la escala | US2 |
| CA-DQ-2 | Una línea de 4 unidades con escalas desde 5 y 10 u. no recibe descuento; de 12 recibe la de 10 u. aunque la de 5 esté antes en la lista | US2 |
| CA-DQ-3 | Editar el concepto después de vender no cambia la línea ya guardada; la nota de crédito devuelve al precio cobrado | US2 |
| CA-DQ-4 | `guardar_precios_escala` con precios x5/x10/x50 los convierte a escalas propias; sin concepto de esas unidades responde con error claro | US2 |
| CA-PRE-28-1 | Con productos con valor propio, cambiar el general y dejarlos como están conserva su valor | US3 |
| CA-PRE-28-2 | Elegir uno por uno con dos tildados y aplicar pasa solo esos dos al general | US3 |
| CA-PRE-28-3 | El aviso muestra los conteos correctos (usan el general / tienen propios) y se repite por cada concepto cambiado | US3 |
| CA-PRE-28-4 | Cancelar el aviso o la ventana no cambia ningún dato | US3 |
| CA-PRE-29-1 | Con la vista abierta, tocar una casilla y guardar cambia solo ese producto | US4 |
| CA-PRE-29-2 | Con el filtro activado solo figuran los productos con valores propios | US4 |
| CA-PRE-29-3 | La lista carga por tandas hasta el final; buscar o filtrar la reinicia; el total sigue visible | US4 |
| CA-DQ-5 | Una persona con solo `lectura` ve todo y no tiene botones de edición; la RPC de escritura responde `42501` | todas |
| CA-DQ-6 | Aislamiento: otra organización no lee ni escribe nada y recibe el mismo error que ante un id inexistente; `anon` no ejecuta nada | todas |

## Verificación por requisito

| Requisito / criterio | Prueba |
|---|---|
| RF-PRE-26-*, CA-PRE-26-* | pgTAP `conceptos_escala.test.sql` (alta, edición, nombre repetido, en uso) y Vitest del diálogo «Conceptos…» |
| RF-PRE-27-1…4, 6, CA-PRE-27-1…4 | pgTAP `producto_escalas.test.sql` (valores propios y generales, unicidad efectiva, conflicto) y Vitest de la tarjeta |
| RF-PRE-27-5, RF-DQ-5, CA-PRE-27-5 | pgTAP `escalas_conversion.test.sql` (precio antes = después sobre un conjunto con decimales, USD y no convertibles) |
| RF-DQ-1…4, 6, CA-DQ-1…4 | pgTAP `escalas_motor_precio.test.sql` (cantidad, lista, promo, snapshot, nota de crédito, `guardar_precios_escala`) y paridad con el motor anterior sin escalas |
| RF-PRE-28-*, CA-PRE-28-* | pgTAP `concepto_cambio_general.test.sql` y Vitest del aviso (tres opciones, cancelar) |
| RF-PRE-29-*, CA-PRE-29-* | pgTAP `escalas_listado.test.sql` y Vitest de la vista (carga infinita, filtro, ventana) |
| RF-DQ-7…9, CA-DQ-5, 6 | pgTAP `escalas_seguridad.test.sql` (dos organizaciones, `anon`, `lectura` sin escritura, `search_path`, tope de listas) + `rls_en_toda_tabla`, `privilegios_anon_endurecidos` y `exportacion_total` verdes |
| RF-DQ-10 | Vitest «cambiar de empresa» (la vista y el diálogo abiertos no se cierran ni pierden datos) |
| Recorrido completo | E2E `apps/web/e2e/descuentos-por-cantidad.e2e.ts`: crear un concepto, asignarlo a un producto, cambiar el general con aviso y vender una cantidad que lo alcance |

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` se corrió sobre `ProductoEditar`, `DescuentosPorCantidad` y `VentasComprobante`. El inventario no recoge lo que las maquetas generan por código (filas de escalas, ventana de conceptos, aviso); se suman a mano (guía). La regla de fuentes manda: lo no pedido por estas historias (descuento máximo, descuento por monto, vínculo con Mercado Libre, variantes, precio y costo) **no se toca**.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| `ProductoEditar` · tarjeta de escalas: tabla Concepto, Desde unidades, Descuento, Precio c/u sin IVA, «Eliminar» por fila | CA-PRE-27-1…3 | El selector de concepto lista solo los no usados por el producto |
| «+ Agregar escala», «Guardar escalas», estado «sin guardar» | CA-PRE-27-3 | Textos de error del prototipo: «Elegí el concepto en todas las escalas» y «Las unidades tienen que ser 2 o más y no repetirse» |
| Ayuda «General» / «Propio (general: …)» bajo unidades y %, placeholders con el general | CA-PRE-27-2, 3 | |
| Nota «Frenado por el máximo (…)» | fuera de alcance | Es de MSF-1088 (S4); el campo «Descuento máximo» y su tarjeta no se tocan |
| Nota «Queda debajo del costo» | CA-PRE-27-3 | Solo a quien ya ve costos (D13); adición declarada: el precio c/u de la ficha se calcula sobre el precio de lista y la venta sobre el normal de la tienda |
| «Conceptos…» y ventana «Conceptos de escala»: Nombre, Unidades, % general, «Eliminar» (deshabilitado si está en uso), fila de alta («Nombre, ej.: Caja x12», «Unid.», «%», «Agregar») y «Listo» | CA-PRE-26-1…3 | |
| Aviso «Aplicar»: título por concepto, conteos, tres opciones con la primera marcada, buscador, tabla «Hoy (propio)» / «Quedaría», «Tildar todos», «Destildar todos», contador, «Aplicar» | CA-PRE-28-1…4 | El «120 productos» de la maqueta es de ejemplo; sale del servidor |
| `DescuentosPorCantidad` · pestañas de vistas «Listado», «Por categoría», «Precios calculados», «Descuentos por cantidad» | CA-PRE-29-1 | Solo se suma la cuarta vista y su acceso en el listado de Productos (guía); las otras no cambian |
| Tabla Producto + una columna por concepto con «general: …» / valor propio | CA-PRE-29-2 | **Adición declarada**: miniatura chica con zoom (`MiniaturaProducto`), «Ver ficha» por fila |
| Buscador «Buscar producto por nombre o código» y filtro «Solo los que tienen valores propios · N» | CA-PRE-29-2 | |
| Ventana de edición: campos «Desde unidades» y «Descuento», «Quitar escala», «Cancelar», «Guardar» | CA-PRE-29-1 | |
| Estados de lista (cargando, vacío, error con reintentar, fin), «Cargar más» accesible, total visible | CA-PRE-29-3 | Carga infinita (regla del repo), sin paginación |
| `VentasComprobante` · texto de cada línea («Caja −10 %») | CA-DQ-3 | Solo la **escala**; las marcas de lista, total de la compra y promoción (`descTxt`, «Por monto…») son de MSF-1078/MSF-1081 |
| **Empresa activa** | RF-DQ-10 | **Empresa activa: no aplica** a conceptos, escalas y a la vista «Descuentos por cantidad»: son de la organización y compartidos por las tiendas (S6). Ninguna consulta de estas pantallas filtra por empresa ni muestra columna «Empresa». Al cambiar la empresa en la barra superior, la vista, la ventana de edición y el diálogo abiertos **no se cierran ni cambian** (no leen la empresa); una prueba Vitest lo verifica. La venta sí usa la empresa del comprobante para el precio normal (D6) |

No se absorbe en otra pantalla: ningún listado existente administra escalas. **Ayuda y manual**: entrada de ayuda de la vista nueva y de la tarjeta, mapeo en `manualPorDestino.ts` y capturas del manual (`pnpm docs:capturas`). `ProductoAlta` y `ProductosCarga` reflejan el mismo cambio (sin x5/x10/x50 fijos).

## Flujos

1. **Armar escalas**: «Conceptos…» → crear Pack/Caja/Bulto → en la ficha «+ Agregar escala» → elegir concepto, ajustar propios → «Guardar escalas».
2. **Cambiar un general**: «Conceptos…» → editar % → «Aplicar» → aviso (uno por concepto) → elegir modo → `aplicar_cambio_concepto` en una transacción.
3. **Vender**: línea con cantidad → el motor busca la escala que alcanza, compara con el precio normal y guarda el snapshot.

## Riesgos y desvíos declarados

- **La conversión es lo más riesgoso** (precios reales): se prueba con un conjunto con decimales y USD, aborta si algo difiere y se corre una verificación previa en cada entorno (D9).
- **El motor de precios es compartido** (listas, promos, tienda, presupuestos): se exige paridad bit a bit con el motor anterior para líneas sin escala y se extiende sin cambiar firmas públicas.
- **Dependencias suaves**: MSF-1088 (tope) y MSF-1081 (combinación completa) no están; se dejan enganchados (D7, D8).
- **Limitación conocida** (MSF-970): un cambio de escala entre guardar y confirmar un borrador no dispara el aviso de «precios cambiaron».
- **Contradicción prototipo/requisitos**: el prototipo elige la escala por el orden de los conceptos y los requisitos por cantidad; rige la cantidad (D5). Se anota en el PR de implementación.
- **Migraciones aditivas**; reversión: `drop` de las dos tablas, las columnas nuevas y las RPC en una migración posterior, exportando antes los datos; la tabla heredada sigue disponible para volver a precios fijos.

## Fuera de alcance

Descuento máximo por producto (MSF-1088), descuento por total y su pantalla (MSF-1078), combinar todos los descuentos y las marcas de la línea (MSF-1081), mostrar descuentos en la ficha y la lista de la tienda (MSF-1083), conceptos por tienda, escalas con precio fijo, tipos de cliente con escala propia, borrar la tabla heredada de precios fijos y cambios en promociones o listas de precios.
