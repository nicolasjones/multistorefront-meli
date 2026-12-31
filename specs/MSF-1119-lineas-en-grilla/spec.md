# Feature Specification: Líneas en grilla (F-VTA-46, F-VTA-47, F-STK-21)

**Épica**: MSF-1119 (Cliente · Líneas en grilla) · **Spec**: `lineas-en-grilla` · **Historias**: MSF-1120 `F-VTA-46` Guardado automático del comprobante · MSF-1121 `F-VTA-47` Carga en grilla en el comprobante · MSF-1140 `F-STK-21` Carga en grilla en ingreso de mercadería y carga en lote · **Prioridad**: P1 (F-VTA-46 y F-VTA-47) y P2 (F-STK-21, agregada por Nicolás: el cliente no la pidió)
**Alcance de entrega**: `refine` (sin `supabase`, `kestra`, `superset` ni `workers`: se usan las RPC que ya existen).
**Estado**: spec redactada, **sin implementar**. No hay código, migraciones ni pruebas en este PR.
**Fuente**: ticket MSF-1119 y sus tres historias (requisitos y escenarios), pedido del cliente del 15-dic, `design/GUIA-pedidos-cliente.md`, prototipos `VentasComprobante`, `IngresoMercaderia` y `StockCargaEnLote` (aprobados el 31-dic, PR #1366) con sus inventarios, y el código de `dokploy`. Decisiones y alternativas descartadas: [`decisiones.md`](./decisiones.md).

## Objetivo

Que al definir una línea aparezca sola otra debajo, sin tocar «+ Agregar producto» ni trabajar en desplegables o ventanas: un **renglón vacío siempre al final** donde se escribe el nombre, el código o se escanea, y «Enter» agrega el producto y deja el renglón listo. Para que se pueda cargar sin frenar, el comprobante en borrador **se guarda solo**.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| Líneas del comprobante: cada cambio reemplaza las líneas con `guardar_lineas_comprobante` (la base recalcula precio, escala, IVA y totales) y relee el comprobante (`reemplazarLineas` en `pages/ventas/comprobante.tsx`) | **Existe**: el guardado de líneas ya es inmediato |
| Suma de una unidad si el producto ya está (`conProductoAgregado`, mismo producto y depósito sin precio manual) | **Existe** y se reutiliza |
| «Agregar producto»: botón + ventana `AgregarProductoDialog` (nombre o SKU, muestra el disponible), **solo con el comprobante ya creado** | **Existe y se reemplaza** |
| Comprobante nuevo: cabecera + «Guardar» (`crear_comprobante`); cambios posteriores con «Guardar cambios» (`guardar_comprobante` con `updated_at`) | **Existe y cambia** (autoguardado) |
| Cliente «Consumidor final» (`obtenerConsumidorFinal`, `lib/ventasMostrador.ts`) | **Existe** y se reutiliza (no se duplica) |
| Búsqueda de productos por nombre o SKU (`buscarProductosConAviso`, hoy en `lib/reparacionItems.ts`: se importa de ahí o se mueve a `lib/stock.ts` sin cambiar su comportamiento) y por código de barras exacto (consulta de igualdad sobre `productos.codigo_barras`; la RPC del mostrador exige permiso de Ventas y no sirve para stock) | **Existen**; el renglón las combina |
| Ingreso de mercadería (`IngresoMercaderiaForm`) y carga en lote (`LoteStockForm`): una línea vacía obligatoria con desplegable de producto y botón «Agregar producto» (tope 100) | **Existen y cambian** |
| Idempotencia, validaciones y tope de 100 líneas de ingreso y lote | **Existen** y no cambian |
| «Agregar flete» y «Relacionados» del prototipo del comprobante | **No existen en el código**: son de otras épicas, no se tocan |
| `renderOpcionProducto` (miniatura con zoom), `useImagenesProductos` | **Existen** y se reutilizan |

Las tres historias están **por hacer**.

## Decisiones delegadas y supuestos a confirmar

Detalle en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | Un comprobante nuevo **arranca con «Consumidor final»** (como el prototipo) para poder cargar sin tocar «Guardar»; sin ese cliente en la organización, no se autoguarda hasta elegir uno (D11). | **(confirmar)** |
| S2 | «Enter» agrega **la primera coincidencia** cuando nada está resaltado (es lo del prototipo); con código de barras o SKU exacto agrega ese producto (D3). | **(confirmar)** que no prefieran elegir siempre de la lista |
| S3 | Se **quita «Guardar cambios»** en el borrador editable: el estado «Guardado automáticamente» lo reemplaza; ingreso y lote conservan su botón (D7, D13). | Decisión de la guía |
| S4 | Un fallo entre crear el comprobante y guardar su primera línea puede dejar un **borrador vacío** (dos llamadas no atómicas); se avisa, se reintenta sobre el mismo y se acepta el hueco para no migrar la base (D9). | **(confirmar)** |
| S5 | El autoguardado de la cabecera espera **1 s** tras el último cambio y guarda también al salir del campo (D7). | Supuesto técnico |
| S7 | El renglón requiere acceso de lectura a Productos (igual que hoy); sin él avisa «No tenés acceso al catálogo de productos» (D12b). | Verificar contra roles semilla |
| S6 | No se implementa a la vez que el **descuento por monto total (MSF-1078)**: mismas pantallas (D18). | Pedido del ticket |

## Modelo de datos (DER)

Sin cambios de esquema. Ninguna tabla se crea ni se altera; la carga en grilla y el autoguardado usan las RPC y consultas que ya existen (D1). Las tablas que se leen o escriben, todas **existentes y sin cambios**:

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.comprobantes_venta` | existente | Cabecera del comprobante (se crea y se actualiza por las RPC actuales) |
| `dominio.comprobantes_venta_lineas` | existente | Líneas del comprobante (las reemplaza `guardar_lineas_comprobante`) |
| `dominio.productos` | existente | Catálogo que busca el renglón |
| `dominio.ingresos_mercaderia` | existente | Ingreso de mercadería (lo registra la RPC actual) |
| `dominio.lotes_stock` | existente | Carga en lote (la registra la RPC actual) |

```mermaid
erDiagram
  comprobantes_venta ||--o{ comprobantes_venta_lineas : "tiene"
  productos ||--o{ comprobantes_venta_lineas : "se vende en"
  productos ||--o{ ingresos_mercaderia : "ingresa por"
  productos ||--o{ lotes_stock : "se carga en"
```

## User Scenarios & Testing *(mandatory)*

### US1 · Guardado automático del comprobante (F-VTA-46, MSF-1120) — P1

Quien arma un presupuesto o una factura en borrador ya creado cambia datos o productos y el comprobante se guarda solo; la pantalla muestra «Guardado automáticamente». Si un guardado falla, se avisa y no se pierde nada de lo cargado. **La creación del borrador al cargar el primer producto de un comprobante nuevo (sin tocar «Guardar» y sin dejar borradores vacíos al abrir y salir) se entrega con US2**, que trae el renglón que la dispara (D17b): hasta entonces el comprobante nuevo conserva «Crear».

### US2 · Carga en grilla en el comprobante (F-VTA-47, MSF-1121) — P1

Un comprobante nuevo se crea al cargar su primer producto, sin tocar «Guardar» (RF-VTA-46-2/3, CA-VTA-46-1/2/8). En un presupuesto o factura en borrador, debajo de las líneas hay siempre un renglón vacío. Se escribe nombre, código o código de barras (o se escanea), «Enter» agrega el producto y el renglón queda listo para el siguiente. La lista de coincidencias aparece al escribir para elegir entre productos parecidos. Si el producto ya está, suma una unidad. «Agregar producto» y su ventana desaparecen. Precios, stock y totales se calculan como hoy.

### US3 · Carga en grilla en ingreso de mercadería y carga en lote (F-STK-21, MSF-1140) — P2

Las dos pantallas de stock muestran el mismo renglón vacío siempre al final de la lista. El producto se agrega con «Enter» (o eligiéndolo de la lista) y suma una unidad si ya estaba. El stock se mueve solo al tocar «Registrar ingreso» o «Confirmar», como hoy.

## Requirements *(mandatory)*

**Guardado automático (F-VTA-46)**
- **RF-VTA-46-1** Un comprobante en borrador DEBE guardarse solo al cambiar sus datos o líneas y mostrar «Guardado automáticamente». Las líneas se guardan en cada cambio; la cabecera, 1 s después del último cambio y al salir del campo (D7).
- **RF-VTA-46-2** En un comprobante nuevo DEBE poder cargarse productos sin tocar antes «Guardar»: el primer producto crea el borrador (D8) con «Consumidor final» si no se eligió otro cliente (S1).
- **RF-VTA-46-3** NO DEBEN quedar borradores vacíos por solo abrir la pantalla ni por salir sin cargar nada (D8).
- **RF-VTA-46-4** Si el guardado falla DEBE avisarlo («No se pudo guardar», con «Reintentar») sin perder lo cargado; el comprobante creado no se duplica al reintentar (D9, D10).
- **RF-VTA-46-5** Un comprobante emitido, anulado o de solo lectura NO cambia su comportamiento (D12).
- **RF-VTA-46-6** Un conflicto de edición (otra persona guardó antes) DEBE conservar el aviso y el flujo actuales y NO pisar los cambios ajenos (D10).
- **RF-VTA-46-7** El estado de guardado DEBE anunciarse a lectores de pantalla (`role="status"`).

**Entrega**: F-VTA-46 entrega el autoguardado de un borrador ya creado; RF-VTA-46-2 y RF-VTA-46-3 (crear al primer producto) se entregan y verifican con F-VTA-47, que trae el renglón (D17b). Un comprobante nuevo conserva «Crear» entre ambas historias.

**Carga en grilla en el comprobante (F-VTA-47)**
- **RF-VTA-47-1** Presupuesto y factura en borrador DEBEN mostrar siempre un renglón vacío que busca por nombre, código o código de barras; «Enter» agrega el producto y deja el renglón listo (D2, D3, D6).
- **RF-VTA-47-2** Si el producto ya está, DEBE sumar una unidad (D5).
- **RF-VTA-47-3** DEBE quitarse «Agregar producto» y su ventana; lo demás del encabezado de líneas queda como está (D17).
- **RF-VTA-47-4** Precios, stock y totales DEBEN calcularse como hoy: el renglón nunca fija un precio, lo calcula la base al guardar las líneas.
- **RF-VTA-47-5** La lista de coincidencias DEBE mostrarse al escribir, con miniatura y, en el comprobante, el disponible (D14b), para elegir entre productos parecidos (D15, D16).
- **RF-VTA-47-6** Sin coincidencias DEBE mostrar «No encontramos productos» y NO agregar nada ni borrar lo escrito (D4).
- **RF-VTA-47-7** El renglón SOLO DEBE ofrecerse con nivel `edicion` y comprobante editable (D12).

**Carga en grilla en stock (F-STK-21)**
- **RF-STK-21-1** Ingreso de mercadería y carga en lote DEBEN mostrar siempre un renglón vacío que busca por nombre, código o código de barras; «Enter» agrega el producto y deja el renglón listo.
- **RF-STK-21-2** Si el producto ya está en la lista, DEBE sumar una unidad.
- **RF-STK-21-3** DEBE quitarse el botón «Agregar producto» y los desplegables de producto por línea.
- **RF-STK-21-4** El stock DEBE moverse solo al tocar «Registrar ingreso» o «Confirmar», como hoy (D13).
- **RF-STK-21-5** DEBEN conservarse los topes de líneas (100) y las validaciones actuales; al llegar al tope el renglón se deshabilita con aviso (D13).

**Transversales**
- **RF-LG-1** El renglón DEBE ser el mismo componente en las tres pantallas, operable solo con teclado (flechas para resaltar, «Enter» para agregar, «Escape» para cerrar la lista) y con rol de lista desplegable accesible; tras agregar, anuncia «Agregado: producto, cantidad N» (D2, D6).
- **RF-LG-2** Un escaneo (código seguido de «Enter») DEBE agregar el producto sin esperar a que cargue la lista (D3).
- **RF-LG-3** **Empresa activa** (Principio VIII): ver «Matriz pantalla↔criterios».
- **RF-LG-6** Quien no tiene acceso al catálogo DEBE ver un aviso distinto de «No encontramos productos» (D12b).
- **RF-LG-4** El renglón NO DEBE armar consultas con el texto escrito: usa el filtro acotado y escapado del catálogo o la consulta de igualdad sobre `codigo_barras` con la RLS del catálogo (D15, D19).
- **RF-LG-5** Creación del borrador, líneas y cabecera DEBEN escribirse en una sola cola ordenada: dos «Enter» o escaneos seguidos antes de terminar de crear generan un solo comprobante y no se pisan las líneas (D8b).

## Criterios de aceptación

| ID | Criterio | Historia |
|---|---|---|
| CA-VTA-46-1 | Un presupuesto nuevo con «Consumidor final» por defecto: al agregar un producto queda guardado solo (existe el comprobante, con su número) y se muestra «Guardado automáticamente» | US2 |
| CA-VTA-46-2 | La pantalla de comprobante nuevo abierta y cerrada sin cargar nada no crea ningún borrador | US2 |
| CA-VTA-46-3 | Al cambiar la fecha de un borrador y esperar 1 s, la cabecera queda guardada; dos cambios seguidos producen **una** escritura | US1 |
| CA-VTA-46-4 | Si el guardado falla, se ve «No se pudo guardar» y «Reintentar», lo cargado sigue en pantalla y al reintentar se guarda sin duplicar el comprobante | US1 |
| CA-VTA-46-5 | Un comprobante emitido o anulado no muestra renglón ni «Guardado automáticamente» y se comporta como hoy | US1 |
| CA-VTA-46-6 | En un comprobante ya creado, con una cabecera inválida (p. ej. fecha vacía) no se guarda, se marca el campo y las líneas ya agregadas siguen guardadas | US1 |
| CA-LG-1 | Con la sección Productos en ninguno el renglón muestra «No tenés acceso al catálogo de productos» y no «No encontramos productos»; con `productos` en lectura y Ventas en ninguno, un rol de stock igual resuelve el código de barras | US2, US3 |
| CA-VTA-46-7 | Si otra persona guardó antes, aparece el aviso de conflicto de hoy y no se pisa nada | US1 |
| CA-VTA-46-8 | Dos «Enter» seguidos en un comprobante nuevo crean un solo borrador con los dos productos; un fallo al guardar la primera línea se reintenta solo y, si persiste, el borrador vacío es anulable | US2 |
| CA-VTA-47-1 | En un presupuesto, escribir un producto y «Enter» lo deja cargado y hay otro renglón vacío con el foco | US2 |
| CA-VTA-47-2 | Con un lector de códigos, escanear en el renglón agrega el producto sin elegir de la lista | US2 |
| CA-VTA-47-3 | Agregar un producto ya cargado sube su cantidad en 1 (no crea otra línea) | US2 |
| CA-VTA-47-4 | Con varias coincidencias, la lista se muestra y se puede elegir con flechas y «Enter» o con el mouse | US2 |
| CA-VTA-47-5 | Un texto sin coincidencias muestra «No encontramos productos», conserva lo escrito y no agrega nada | US2 |
| CA-VTA-47-6 | No existen el botón «Agregar producto» ni su ventana en el comprobante; con solo `lectura` tampoco hay renglón | US2 |
| CA-VTA-47-7 | Los precios, la escala, el IVA, el disponible y los totales de la línea agregada son los que calcula la base, igual que antes | US2 |
| CA-VTA-47-8 | En la lista del comprobante el disponible se pide solo para las primeras 8 opciones y, si la consulta falla, muestra «—» sin reintentar; en ingreso y lote no se muestra | US2 |
| CA-STK-21-1 | En un ingreso nuevo, escribir un producto y «Enter» lo carga y deja otro renglón vacío; sin productos «Registrar ingreso» no se habilita | US3 |
| CA-STK-21-2 | Agregar de nuevo un producto ya cargado sube su cantidad en 1 | US3 |
| CA-STK-21-3 | En la carga en lote ocurre lo mismo; no hay botón «Agregar producto» ni desplegables por línea | US3 |
| CA-STK-21-4 | No se mueve stock hasta tocar «Registrar ingreso» o «Confirmar»; el reintento sigue idempotente como hoy | US3 |
| CA-STK-21-5 | Con 100 productos cargados el renglón se deshabilita con «Llegaste al máximo de 100 productos» | US3 |

## Verificación por requisito

| Requisito / criterio | Prueba |
|---|---|
| RF-VTA-46-1, 4…7, CA-VTA-46-3…7 (F-VTA-46) | Vitest del hook de autoguardado (espera de 1 s y una escritura por ráfaga, fallo y reintento, conflicto, cambio de cliente que re-envía líneas, solo borrador editable con `edicion`) y de la pantalla sobre un borrador ya creado (cabecera inválida marca el campo y no guarda) con las RPC simuladas |
| RF-VTA-46-2, 3, CA-VTA-46-1, 2, 8 (se verifican en F-VTA-47, D17b) | Vitest de la cola con dos pasos seguidos (un solo borrador, líneas en orden), `updated_at` tras crear, reintento de la primera línea, creación al primer producto sin borrador al abrir y salir, y paso de `/nuevo` a `/:id` sin perder la cola |
| RF-VTA-47-1…7, CA-VTA-47-1…8 | Vitest del renglón y de `LineasComprobante` (Enter, escáner, suma de unidad, lista, sin coincidencias, `lectura`, ausencia de «Agregar producto», disponible solo de las primeras 8 opciones y «—» si falla) |
| RF-STK-21-1…5, CA-STK-21-1…5 | Vitest de `IngresoMercaderiaForm` y `LoteStockForm` (lista sin líneas vacías, suma, tope de 100, stock solo al confirmar, idempotencia) |
| RF-LG-1, 2, 4 | Vitest del renglón: teclado (flechas, Enter, Escape), anuncio de lectura de pantalla, orden de resolución del Enter (código de barras → SKU → nombre; sin permiso de Ventas igual resuelve el código de barras), texto con caracteres del filtro (`,` `(` `%`) sin romper la consulta |
| RF-LG-3 | Vitest «cambiar de empresa» y «Todas mis empresas» en las tres pantallas (ver matriz) |
| RF-LG-5, RF-LG-6, CA-VTA-46-8, CA-LG-1 | Vitest de la cola (dos pasos seguidos, un solo borrador), del reintento de la primera línea y de que el borrador vacío que queda es anulable con la acción de anular de hoy; Vitest del aviso de acceso al catálogo |
| Recorrido completo | E2E `apps/web/e2e/lineas-en-grilla.e2e.ts`: presupuesto nuevo → buscar y Enter → queda guardado solo → segundo producto → recargar la página y comprobar que están las dos líneas; ingreso de mercadería con dos productos y «Registrar ingreso» |

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` se corrió sobre `VentasComprobante`, `IngresoMercaderia` y `StockCargaEnLote` (PR #1366): los inventarios de las tres ya están al día en `main`. La regla de fuentes manda: se implementa **solo** lo que estas historias piden; el resto de lo que muestran las maquetas (cliente y entrega, descuentos, mostrador, compras, «Sumar los que están por faltar», «Traer de una orden», «Subir Excel», «Agregar flete», «Relacionados») es de otras épicas y **no se toca**.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| `VentasComprobante` · campo «(buscar: Escribí el nombre, el código o escaneá, y Enter)» bajo las líneas, con borde punteado | CA-VTA-47-1, 2 | Etiqueta accesible «Agregar producto a la línea nueva» |
| `VentasComprobante` · lista de coincidencias (nombre, código, disponible, «Agregar») y «No encontramos productos» | CA-VTA-47-4, 5 | Miniatura con zoom del patrón compartido (D16), adición declarada |
| `VentasComprobante` · texto «Guardado automáticamente» (está en el `.dc.html`, no en el inventario) junto a los botones del encabezado | CA-VTA-46-1 | Se suman «Guardando…» y «No se pudo guardar» + «Reintentar» (no están en la maqueta; hacen cumplir RF-VTA-46-4) |
| Botón «Agregar producto» y su ventana **del código actual** (el inventario del prototipo no lo trae: la maqueta ya no los tiene) | CA-VTA-47-6 | **Se quita** (RF-VTA-47-3) |
| `VentasComprobante` · columnas Producto, Cantidad, Precio, Importe y demás campos y botones del inventario | CA-VTA-47-7 | Sin cambios: el cálculo es el de hoy |
| `VentasComprobante` · «Agregar flete», «Relacionados», «Facturar», «Copiar», cliente y entrega, «Ir a Pagos →» | — | Fuera de alcance: de otras épicas o ya existentes, no se tocan |
| `IngresoMercaderia` · campo «(buscar: Escribí el nombre, el código o escaneá, y Enter)» bajo la lista, texto «Cargá al menos un producto para registrar el ingreso.», «Limpiar», «Registrar ingreso» | CA-STK-21-1, 2, 4 | «Limpiar» vacía la lista y deja el renglón |
| `IngresoMercaderia` · lista de coincidencias y «No encontramos productos» | CA-STK-21-1 | Mismo componente que el comprobante |
| Botón «Agregar producto» **del código actual** del ingreso (no está en el inventario) | CA-STK-21-3 | **Se quita** |
| `IngresoMercaderia` · Compra a nombre de, Proveedor, Fecha, Remito, Depósito de destino, «Actualizar el costo…», historial, pestañas | — | Sin cambios |
| `StockCargaEnLote` · campo «(buscar: Escribí el nombre, el código o escaneá, y Enter)», «Confirmar», Proveedor, Fecha, Motivo | CA-STK-21-1…4 | Mismo componente |
| Botón «Agregar producto» y desplegables por línea **del código actual** de la carga en lote (no están en el inventario) | CA-STK-21-3 | **Se quitan** |
| **Empresa activa** | RF-LG-3 | **Comprobante**: con una empresa activa, el comprobante nuevo toma esa tienda; con «Todas mis empresas» (sin empresa activa) la tienda queda sin elegir, no se crea el borrador y el renglón avisa «Elegí la tienda para empezar a guardar» conservando el producto elegido. Mientras no se creó el borrador, cambiar la empresa en la barra superior cambia la tienda del formulario y conserva el producto y lo escrito (el catálogo es de la organización y la búsqueda no filtra por tienda); una vez creado, cambiar de empresa cierra el comprobante con el aviso de hoy y **nunca se autoguarda con la tienda anterior** (se cancela el autoguardado pendiente; no hay diálogo abierto). **Ingreso de mercadería**: «Compra a nombre de» sigue a la empresa activa mientras nadie la elija a mano (comportamiento de hoy, que no cambia); cambiar la empresa en la barra superior no borra las líneas cargadas y el ingreso se registra con el valor que tenga el campo; con «Todas mis empresas» el campo queda sin valor y «Registrar ingreso» pide elegirlo. **Carga en lote**: Empresa activa: no aplica (el lote es de la organización y la búsqueda no filtra por tienda). Ninguna muestra columna «Empresa» ni selección que invalidar. Un test Vitest por pantalla cambia de empresa y de «Todas mis empresas» con el renglón y las líneas cargados |

No se absorbe en otra pantalla: las tres ya existen. **Ayuda y manual**: se actualizan la ayuda de la pantalla (`ayuda/contenidos/…`) y las páginas del manual de comprobantes, ingreso de mercadería y carga en lote, y se rehacen las capturas (`pnpm docs:capturas`).

## Flujos

1. **Cargar un presupuesto nuevo**: «Nuevo presupuesto» → tienda y canal precargados, «Consumidor final» → escribir en el renglón y «Enter» → nace el borrador (número) y la pantalla pasa a su dirección → seguir escribiendo y «Enter» → «Guardado automáticamente».
2. **Escanear**: foco en el renglón → el lector escribe el código y manda «Enter» → el producto se agrega sin pasar por la lista.
3. **Producto repetido**: escribir uno ya cargado → su cantidad sube 1.
4. **Fallo de guardado**: «No se pudo guardar» + «Reintentar» → lo cargado sigue visible → al reintentar se guarda sobre el mismo comprobante.
5. **Ingreso de mercadería**: cargar productos con el renglón → ajustar cantidad y costo → «Registrar ingreso» (recién ahí se mueve el stock).

## Riesgos y desvíos declarados

- **Dos llamadas no atómicas al crear** (D9, S4): puede quedar un borrador vacío si falla el guardado de la primera línea y la persona se va. Mitigación: reintento sobre el mismo comprobante, aviso visible; se anula como cualquier borrador. Si el dueño lo prefiere, una RPC transaccional queda como épica aparte.
- **Autoguardado y conflictos**: una escritura a la vez y `updated_at` en cada guardado para no pisar a otra persona; un conflicto no se resuelve solo (D10).
- **Enter agrega la primera coincidencia** (S2): un nombre ambiguo puede agregar el producto equivocado; la lista, la línea resaltada y el anuncio de lectura lo hacen visible y se quita con un clic en la línea.
- **Choque con MSF-1078** (S6): mismas pantallas; se implementan por separado y se verifica antes de empezar cada historia.
- **Contradicción declarada del prototipo**: el prototipo del comprobante muestra «Agregar flete» y «Relacionados», que no existen en el código: no se construyen aquí.
- **Sin migraciones**: no hay reversión de datos; revertir es un `git revert -m 1` del PR de cada historia (la historia 2 deja de ofrecer el renglón; la 1 vuelve a «Guardar cambios»).

## Fuera de alcance

Descuento por monto total (MSF-1078), cliente y entrega del comprobante (MSF-1115), venta de mostrador (MSF-1111, tiene su propia carga), compras y reposición («Traer de una orden», «Subir Excel», «Sumar los que están por faltar»), «Agregar flete», «Relacionados», una RPC que cree el comprobante con sus líneas en una transacción, autoguardado de ingreso y lote (mueven stock), edición del precio en el renglón y cualquier cambio de cálculo de precios, stock o totales.
