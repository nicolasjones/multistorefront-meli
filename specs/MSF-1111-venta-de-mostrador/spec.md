# Feature Specification: Venta de mostrador (F-VTA-40…42)

**Épica**: MSF-1111 (Cliente · Venta de mostrador) · **Spec**: `venta-de-mostrador` · **Historias**: MSF-1112 `F-VTA-40` Buscar productos · MSF-1113 `F-VTA-41` Stock a la vista y cobro frenado · MSF-1114 `F-VTA-42` Cambiar cantidad y quitar productos · **Prioridad**: P1 (F-VTA-40/41) y P2 (F-VTA-42)
**Alcance de entrega**: `refine` y `supabase` (sin `kestra`, `superset` ni `workers`).
**Estado**: spec redactada, **sin implementar**. No hay migraciones, RPC ni pantallas en este PR.
**Fuente**: ticket MSF-1111 y sus tres historias, `design/pantallas/VentasMostrador.dc.html` (aprobada el 31-dic, PR #1359) y su inventario, `design/GUIA-pedidos-cliente.md`, la spec de la venta de mostrador original (`specs/20261027-100000-ventas-mejoras`, F-VTA-31), constitución (Principios VII y VIII) y el código de `dokploy`. Decisiones y alternativas descartadas: [`decisiones.md`](./decisiones.md).

## Objetivo

Transformar la venta de mostrador ya construida para **encontrar productos sin lector** (por nombre, código web, SKU o código de barras), **ver el stock antes de cobrar** y **corregir la venta** (cambiar cantidades, quitar productos). Pedido del cliente (15-dic): buscador intuitivo por palabra y por código web; que los productos sin stock se avisen con claridad; indicar el stock bajo al cargar un producto. Lo demás **no cambia**: formas de pago activas de la tienda, cuenta de cobro, avisos de precios y de promociones, cobro con reintento y permisos.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| Pantalla `/ventas/mostrador` (`pages/ventas/mostrador.tsx`), `LectorCodigoBarras`, cola de escaneos, descarte al cambiar de tienda, cobro con reintento | **Existe y se transforma** |
| `public.buscar_producto_por_codigo_barras` (EAN-13 exacto) | **Existe, sin cambios**: sigue siendo el camino del lector (D11) |
| Código web del producto (`dominio.productos.codigo_web`, migración `20270610000100`) | **Existe** (MSF-1106) |
| `guardar_lineas_comprobante` con versión y repreciado, `obtener_comprobante` (línea con `alicuota_porcentaje`, `deposito_id`) | **Existe**: se reutiliza para cantidad y quitar |
| `confirmar_comprobante`: rechaza con `P0001` / `hint = 'stock'` si el depósito no alcanza | **Existe, sin cambios**: es la autoridad del stock (D7) |
| Stock por depósito (`existencias_deposito`: `cantidad`, `reservado`), mínimo del producto, `estado_stock` del listado | **Existe**: se reutiliza la misma regla (D6) |
| Buscar por varios campos con stock y precio en una sola consulta; stock de las líneas de una venta | **No existe**: dos RPC de lectura nuevas |
| Cantidad editable y «Quitar» en la venta de mostrador | **No existe**: hoy solo se incrementa escaneando |
| Precios con IVA y un solo total en el mostrador | **No existe**: hoy «Precio s/IVA», «Subtotal sin IVA», «IVA», «Total» |

Las tres historias están **por hacer**.

## Decisiones delegadas y supuestos a confirmar

Detalle en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | Sin stock suficiente el producto **se carga con aviso y no se puede cobrar**; la regla de stock del servidor no cambia (D7). | Decisión del dueño (31-dic) |
| S2 | El stock bajo se **marca en la venta**; no se deriva a otra pantalla. | Decisión del dueño (31-dic) |
| S3 | «Stock bajo» = disponible ≤ mínimo del producto, la misma regla de `estado_stock` del listado (D6). | **(confirmar)** |
| S4 | Quien vende en el mostrador ve el **disponible** de los productos que busca aunque no tenga la sección Stock (D3); la cifra en cada sugerencia está en la maqueta aprobada. | Decisión del dueño (maqueta aprobada 31-dic); riesgo declarado |
| S5 | **Presentación con IVA** (guía: «El mostrador transforma la pantalla construida…»): «Precio», «Subtotal» y un solo «Total», sin «Subtotal sin IVA» ni «IVA» (maqueta y guía, MSF-1118). El **total cobrado no cambia**. La suma de subtotales redondeados puede diferir centavos del total (manda la base) (D12). | Decisión de la guía y de la maqueta; **(confirmar)** con el cliente y su contador solo el «IVA contenido», como pide la guía |
| S6 | El texto de menos de 13 dígitos deja de ser el error «El código debe tener 13 dígitos» y pasa a ser una búsqueda (D11). | **(confirmar)** |
| S7 | La búsqueda cubre los productos activos de la organización, el mismo universo del escaneo actual (D10). | **(confirmar)** |

## Modelo de datos (DER)

Sin cambios de esquema: no hay tablas ni columnas nuevas (D1). Las dos funciones nuevas son RPC de lectura en `public` (plataforma, Principio VII) que leen tablas de `dominio`.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.productos` | existente | Se lee nombre, SKU, código web, código de barras y `activo` |
| `dominio.existencias` | existente | Se lee el mínimo del producto |
| `dominio.existencias_deposito` | existente | Se lee `cantidad` y `reservado` del depósito |
| `dominio.depositos` | existente | Depósito de la línea y principal de la tienda |
| `dominio.comprobantes_venta` | existente | Venta en curso (borrador, canal Mostrador) |
| `dominio.comprobantes_venta_lineas` | existente | Líneas: cantidad y depósito |

```mermaid
erDiagram
  productos ||--o| existencias : "tiene mínimo"
  productos ||--o{ existencias_deposito : "stock por depósito"
  depositos ||--o{ existencias_deposito : "guarda"
  productos ||--o{ comprobantes_venta_lineas : "se vende en"
  depositos ||--o{ comprobantes_venta_lineas : "sale de"
  comprobantes_venta ||--o{ comprobantes_venta_lineas : "tiene"
```

## User Scenarios & Testing *(mandatory)*

### US1 · Buscar productos (F-VTA-40, MSF-1112) — P1
La persona escribe parte del nombre, el código web, el SKU o el código de barras y elige el producto de una lista de sugerencias, sin lector. El lector sigue funcionando igual.
**Escenarios:** (1) escribir «joy» muestra los productos con «joy» en el nombre, cada uno con código web, código de barras, marca de stock y precio con IVA; (2) escribir «MJC-0142» (código web) o el SKU muestra ese producto primero; (3) tocar una sugerencia o apretar Enter/«Agregar» agrega la primera; (4) un código de 13 dígitos + Enter agrega por el escaneo exacto sin esperar la lista; (5) sin coincidencias se lee «No encontramos productos para «…»»; (6) un producto ya en la venta suma una unidad.

### US2 · Stock a la vista y cobro frenado (F-VTA-41, MSF-1113) — P1
La venta muestra, por producto, cuánto hay y avisa si falta; no deja cobrar mientras alguna línea pida más de lo que hay.
**Escenarios:** (1) cada sugerencia y cada línea muestran «N disponibles», «Stock bajo · N», «Hay N» o «Sin stock»; (2) cargar un producto con stock bajo lo marca sin frenar; (3) cargar un producto sin stock lo agrega con la marca y aparece «Hay productos sin stock suficiente en esta tienda. Quitalos o bajá la cantidad para cobrar.»; (4) con ese aviso **Cobrar** está deshabilitado; (5) al quitar el producto o bajar la cantidad hasta lo que hay, el aviso desaparece y **Cobrar** se habilita; (6) si el stock cambia entre ver y cobrar, el servidor rechaza y la pantalla lo informa y actualiza las marcas.

### US3 · Cambiar la cantidad y quitar productos (F-VTA-42, MSF-1114) — P2
La persona corrige la venta sin empezar de nuevo.
**Escenarios:** (1) «−» y «+» restan o suman uno (nunca menos de 1); (2) escribir una cantidad y salir del campo o apretar Enter la guarda; (3) «Quitar» saca la línea; (4) quitar la última línea vuelve a «Todavía no hay productos»; (5) el subtotal y el total se actualizan con lo que calcula la base (escalas, promociones); (6) una cantidad inválida (vacía, 0, negativa o decimal) no se guarda y vuelve a la última válida.

### Casos borde
- Producto sin fila de existencias: «Sin stock». Producto inactivo o de otra organización: no aparece.
- Dos escaneos seguidos con una cantidad pendiente de guardar: se procesan en orden (cola única).
- Conflicto de versión o `precios_cambiaron` al cambiar la cantidad: mismo tratamiento que al agregar (aviso y relectura).
- Cambio de tienda con la búsqueda abierta o un guardado en vuelo: la respuesta vieja se descarta.
- Fallo al leer el stock: aviso con «Reintentar»; **Cobrar** no se bloquea (D9).

## Requirements *(mandatory)*

### Búsqueda (F-VTA-40)
- **RF-VTA-40-1** El campo de la pantalla busca por **nombre, código web, SKU y código de barras** de productos activos de la organización, sin distinguir mayúsculas ni tildes, con mínimo 2 caracteres y a lo sumo 8 sugerencias (D10).
- **RF-VTA-40-2** Cada sugerencia muestra nombre, «Código web …», código de barras, la marca de stock (RF-VTA-41-1) y el precio con IVA que tendría la línea con 1 unidad.
- **RF-VTA-40-3** Tocar una sugerencia la agrega; Enter o «Agregar» agrega la **primera** sugerencia. Un texto de exactamente 13 dígitos + Enter/«Agregar» usa el escaneo exacto existente y su cola (D11).
- **RF-VTA-40-4** Sin coincidencias se muestra «No encontramos productos para «…»». Un código de 13 dígitos inexistente sigue mostrando «Producto no encontrado».
- **RF-VTA-40-5** La búsqueda aplica las guardas de D2b que le corresponden (sesión, organización, `ventas` en edición en la empresa pedida, patrón escapado, máximo de 100 caracteres, sin actividad registrada). Es una RPC de lectura `public.buscar_productos_mostrador(p_empresa_id, p_q, p_limite)` con las garantías de D2; ordena código exacto, luego SKU/código web que empieza con lo escrito, luego nombre.
- **RF-VTA-40-6** El campo conserva el foco tras agregar y se limpia; las sugerencias se cierran con Esc, al agregar o al cambiar de tienda; son navegables con teclado y anunciadas a lectores de pantalla.

### Stock (F-VTA-41)
- **RF-VTA-41-1** Marcas (D6): «Sin stock» (error), «Hay N» (error, cantidad > disponible), «Stock bajo · N» (aviso) y «N disponibles» (ok). El **color no es el único canal**: el texto lleva el estado.
- **RF-VTA-41-2** La tabla de la venta suma la columna **Stock** entre «Producto» y «Cantidad» con la marca de cada línea para su cantidad y depósito.
- **RF-VTA-41-3** El stock de las líneas viene de `public.stock_de_venta_mostrador(p_comprobante_id)` (D4) y se actualiza tras cada guardado de líneas (D8).
- **RF-VTA-41-4** Con alguna línea en «Sin stock» o «Hay N» se muestra el aviso «Hay productos sin stock suficiente en esta tienda. Quitalos o bajá la cantidad para cobrar.» (`role="alert"`) y **Cobrar** queda deshabilitado, con la razón accesible para quien usa teclado o lector de pantalla.
- **RF-VTA-41-5** Un producto sin stock **se puede agregar** (D7). El stock bajo se marca en la venta y no deriva a otra pantalla.
- **RF-VTA-41-6** `confirmar_comprobante` y `registrar_cobro` **no cambian**. Si el servidor rechaza por stock (`P0001`, `hint = 'stock'`), la pantalla muestra su mensaje, refresca las marcas y no cobra.
- **RF-VTA-41-8** Un producto «a pedido» se marca «A pedido» y no frena **Cobrar** (D7b); la cantidad se valida de 1 a 9 999 999 y hasta 200 líneas (D13), con el mensaje de la base traducido.
- **RF-VTA-41-9** `stock_de_venta_mostrador` aplica las guardas de D2b que le corresponden: `ventas` en edición en la empresa del comprobante, comprobante en borrador y un único `42501` para ajeno, inexistente o confirmado; el stock de cada línea sale solo de un depósito desde el que esa empresa vende (si el de la línea no lo es, devuelve 0 / «Sin stock» sin exponer su stock).
- **RF-VTA-41-7** Las RPC nuevas devuelven solo disponible y estado (el mínimo no sale): ni costos, ni otros depósitos, ni datos de otra organización (D3).

### Cantidad y quitar (F-VTA-42)
- **RF-VTA-42-1** Cada línea tiene «−», campo numérico de cantidad (con nombre accesible «Cantidad») y «+»; «−» no baja de 1.
- **RF-VTA-42-2** La cantidad escrita se guarda al salir del campo o con Enter; vacía, 0, negativa o decimal no se guarda y se restaura la última válida (D13).
- **RF-VTA-42-3** «Quitar» saca la línea; sin líneas se vuelve a «Todavía no hay productos» y el próximo producto reutiliza el mismo borrador.
- **RF-VTA-42-4** Cambiar la cantidad o quitar usa `guardar_lineas_comprobante` con la versión, se encola con los escaneos y relee la venta: los precios y totales los calcula la base.
- **RF-VTA-42-5** Cambios concurrentes (versión vieja, `precios_cambiaron`) se resuelven como hoy al agregar: mensaje y relectura, sin pisar.

### Presentación y alcance transversal
- **RF-VTA-43-1** La tabla muestra «Precio» y «Subtotal» **con IVA** y debajo un solo «Total»; ya no se muestran «Subtotal sin IVA» ni «IVA» (S5). El total cobrado es `total_con_iva` de la base.
- **RF-VTA-43-2** El encabezado de la pantalla pasa a «Escaneá los productos y cobrá en el momento. Por defecto la venta es a Consumidor final.» más la tienda activa; el campo se rotula «Escaneá el código de barras o buscá por nombre o código web».
- **RF-VTA-43-3** **Empresa activa:** la venta sigue siendo de **una sola tienda** y con «Todas mis empresas» se pide elegir una (sin cambios). Al cambiar de tienda se descarta la venta con el aviso existente, se cierran y limpian las sugerencias, se invalidan la búsqueda y el stock y se ignoran respuestas de la tienda anterior (D14).
- **RF-VTA-43-4** Sin cambios: formas de pago activas de la tienda, cuenta de cobro, avisos de precios y bandera de promociones, cobro con reintento y permisos de ruta y de cobro (D16).
- **RF-VTA-43-5** Ayuda y manual de la pantalla actualizados (entrada de ayuda, `manualPorDestino.ts`, capturas del manual).

## Criterios de aceptación

| ID | Criterio | Verificación |
|---|---|---|
| CA-VTA-40-1 | Dado «Joystick inalámbrico PS4» (código web «MJC-0142»), escribir «joy», «MJC-0142», su SKU o su EAN lo sugiere; «JOY» y «joystick» sin tildes lo encuentran igual | pgTAP + Vitest |
| CA-VTA-40-2 | Un producto inactivo o de otra organización no aparece; con 1 carácter no se busca; hay a lo sumo 8 sugerencias | pgTAP |
| CA-VTA-40-3 | Enter con «joy» agrega la primera sugerencia; tocar la tercera agrega la tercera; el campo se limpia y conserva el foco | Vitest + E2E |
| CA-VTA-40-4 | 13 dígitos + Enter agrega por el escaneo exacto (cola intacta, «Producto no encontrado» si no existe) | Vitest |
| CA-VTA-40-5 | Sin coincidencias: «No encontramos productos para «xyz»» | Vitest |
| CA-VTA-40-6 | El precio de la sugerencia es igual al de la línea una vez agregado (1 unidad, Consumidor final, misma tienda) | pgTAP + E2E |
| CA-VTA-41-1 | Con mínimo 3: disponible 12 → «12 disponibles»; 2 → «Stock bajo · 2»; 0 → «Sin stock»; pedir 5 con 4 → «Hay 4» | pgTAP + Vitest |
| CA-VTA-41-2 | Un producto sin stock se agrega con su marca y aparece el aviso; **Cobrar** deshabilitado | Vitest + E2E |
| CA-VTA-41-3 | Quitar la línea sin stock o bajar la cantidad hasta el disponible quita el aviso y habilita **Cobrar** | Vitest (el E2E cubre aviso, Cobrar deshabilitado y quitar) |
| CA-VTA-41-4 | El stock bajo no frena el cobro | Vitest |
| CA-VTA-41-5 | Si entre ver y cobrar el stock baja, `confirmar_comprobante` rechaza, la pantalla muestra el motivo y actualiza las marcas; no se registra cobro | Vitest (el E2E no cobra: ver el Desvío de T028) |
| CA-VTA-41-6 | `stock_de_venta_mostrador` con una venta ajena o inexistente responde `42501` igual; el disponible nunca es negativo; sin `ventas` en edición responde `42501`; `anon` no ejecuta | pgTAP |
| CA-VTA-41-9 | Un producto «a pedido» sin existencias se agrega con «A pedido», no genera el aviso y **Cobrar** queda habilitado; coincide con `a_pedido` de la línea guardada | pgTAP + Vitest |
| CA-VTA-41-10 | Cantidad 10 000 000 o una línea 201 se rechazan sin romper la venta: mensaje claro y la cantidad anterior se conserva | Vitest |
| CA-VTA-40-8 | `buscar_productos_mostrador`: sin sesión, con `ventas` en solo lectura, con otra organización, con una empresa donde solo tiene lectura (aunque edite otra) o como `anon` responde `42501`/sin execute; un texto de más de 100 caracteres responde `22023`; `_`, `\` y `%%` se tratan como texto y no devuelven todo el catálogo | pgTAP |
| CA-VTA-41-8 | `stock_de_venta_mostrador`: sin sesión, solo lectura, otra organización, empresa con solo lectura, comprobante ajeno, inexistente o confirmado o `anon` responde `42501`/sin execute; una línea con un depósito desde el que la empresa no vende devuelve 0 / «Sin stock», aunque ese depósito tenga stock | pgTAP |
| CA-VTA-41-7 | El stock de la sugerencia es el del depósito que la base asigna a la línea (no el total de todos) | pgTAP |
| CA-VTA-42-1 | «+» pasa de 1 a 2; «−» de 2 a 1; «−» en 1 no hace nada | Vitest |
| CA-VTA-42-2 | Escribir 7 y salir del campo guarda 7 y recalcula con la base; escribir 0, vacío, −1 o 1,5 restaura la cantidad anterior sin llamar a la base | Vitest |
| CA-VTA-42-3 | «Quitar» saca la línea; quitar la última vuelve al estado vacío; escanear después reutiliza el mismo borrador | Vitest + E2E |
| CA-VTA-42-5 | Un `precios_cambiaron` al cambiar la cantidad muestra el aviso y relee la venta | Vitest |
| CA-VTA-40-7 | Las sugerencias son un `listbox` navegable con flechas, se cierran con Esc y se anuncian; el motivo de **Cobrar** deshabilitado es legible por lector de pantalla | Vitest (roles ARIA) |
| CA-VTA-43-4 | El encabezado y el rótulo del campo dicen lo de RF-VTA-43-2 | Vitest |
| CA-VTA-42-4 | Un conflicto de versión al cambiar la cantidad muestra el mensaje y relee, sin perder la venta | Vitest |
| CA-VTA-43-1 | La tabla muestra «Precio» y «Subtotal» con IVA y un solo «Total»; el importe cobrado es el `total_con_iva` de la base | Vitest + E2E |
| CA-VTA-43-2 | Cambiar de tienda con sugerencias abiertas y stock cargado las cierra, descarta la venta con aviso y no muestra datos de la tienda anterior; una respuesta tardía de la tienda anterior se ignora | Vitest |
| CA-VTA-43-3 | Regresión: forma de pago, cuenta de cobro, reintento de cobro, avisos de precios y de promociones y permisos se comportan como antes | Vitest (suite existente en verde) |

## Verificación por requisito
RF-VTA-40-1/2/5 → pgTAP `ventas_mostrador_busqueda.test.sql` (universo, orden, tope, normalización, depósito, permisos, `anon`). RF-VTA-41-3/7 → pgTAP `ventas_mostrador_stock.test.sql`. RF-VTA-40-3/4/6, RF-VTA-41-1/2/4/6, RF-VTA-42-*, RF-VTA-43-1/3 → Vitest de `mostrador.tsx` y sus componentes. Flujo completo (buscar, agregar sin stock, quitar, cobrar) → se amplía el E2E existente `apps/web/e2e/ventas-mostrador.e2e.ts`. La regresión de F-VTA-31 (CA-VTA-31-1, «Producto no encontrado») se mantiene; solo cambia el caso de menos de 13 dígitos (S6), cuyos tests se actualizan.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` se corrió sobre `VentasMostrador` (inventario en `design/pantallas/VentasMostrador.inventory.json`). El inventario no recoge lo que la maqueta genera por código; se suma a mano (guía): lista de resultados, «No encontramos productos», marcas de stock, aviso de stock insuficiente, «−», «+», campo de cantidad y «Quitar».

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| Tabla: columnas «Producto», «Stock», «Cantidad», «Precio», «Subtotal», «Quitar» | RF-VTA-41-2, RF-VTA-42-1/3, RF-VTA-43-1 | «Precio» y «Subtotal» con IVA |
| Campo de búsqueda («Probá «joy», «MJC-0142» o escaneá») y rótulo «Escaneá el código de barras o buscá por nombre o código web» | CA-VTA-40-1, RF-VTA-43-2 | |
| Botón «Agregar» | CA-VTA-40-3 | Agrega la primera sugerencia |
| Lista de resultados: nombre, «Código web … · EAN», marca de stock, precio | CA-VTA-40-1, CA-VTA-40-6 | La lista es un autocompletado acotado (8): **excepción declarada** a la carga infinita, no es un listado paginado |
| «No encontramos productos para «…»» | CA-VTA-40-5 | |
| Marcas «N disponibles», «Stock bajo · N», «Hay N», «Sin stock» | CA-VTA-41-1 | |
| Aviso «Hay productos sin stock suficiente…» | CA-VTA-41-2, CA-VTA-41-3 | |
| «−», campo «Cantidad», «+» | CA-VTA-42-1/2 | |
| «Quitar» | CA-VTA-42-3 | |
| Estado vacío «Todavía no hay productos» y su texto | CA-VTA-42-3 | |
| «Total», «Forma de pago» («Las activas de la tienda»), «Cuenta de cobro», «Cobrar» | CA-VTA-43-1, CA-VTA-43-3 | Sin cambios de comportamiento |
| Aviso «Venta cobrada · …» | CA-VTA-43-3 | Sin cambios |
| **Empresa activa** | RF-VTA-43-3, CA-VTA-43-2 | Una sola tienda por venta; con «Todas mis empresas» se pide elegir una. Qué filtra: búsqueda, depósito y stock de la tienda activa. Columnas: ninguna de empresa (la tienda va en el encabezado). Al cambiar: se invalidan búsqueda, stock y venta, se cierran las sugerencias, se descarta la venta con aviso y nada de la tienda anterior se guarda ni se cobra. Test Vitest que cambia de empresa |

No se agrega pantalla nueva ni se absorbe en otra: se transforma la existente. **Ayuda y manual:** entrada de ayuda de `/ventas/mostrador`, `manualPorDestino.ts` y capturas (`pnpm docs:capturas`). Sin `Chip` ni `Select` propios para empresas (no hay selección de empresas); las marcas de stock usan el `Chip` de estado ya usado en la app.

## Flujos
1. **Vender sin lector**: escribir «joy» → sugerencias con stock y precio → tocar una → queda en la venta con su marca → ajustar cantidad → **Cobrar**.
2. **Sin stock**: agregar un producto sin stock → aviso y **Cobrar** deshabilitado → «Quitar» o bajar la cantidad → **Cobrar**.
3. **Lector**: 13 dígitos + Enter → agrega como siempre.

## Riesgos y desvíos declarados
- **El stock mostrado puede quedar viejo** entre la lectura y el cobro: la base rechaza (D7/D8) y la pantalla lo explica.
- **Exposición del disponible** a roles de mostrador sin sección Stock (S4/D3), acotada a los productos que buscan y sin costos.
- **Precio de la sugerencia** depende del motor de precios por línea; sale del núcleo `private.precio_linea_venta` y CA-VTA-40-6 manda que coincida con la línea.
- **Cambio de criterio de F-VTA-31** para el texto de menos de 13 dígitos (S6) y para la presentación con IVA (S5): se actualizan los tests y la documentación existentes.

## Fuera de alcance
Derivar a otra pantalla desde el stock bajo; reservar stock al cargar; crear o gestionar pedidos «a pedido» (reservas) desde el mostrador —solo se reconoce al producto ya marcado a pedido para no frenarlo por stock (D7b)—; cambiar formas de pago, cuenta de cobro, cliente de la venta o totales; búsqueda por tienda o categoría; suscripciones en tiempo real; imágenes en las sugerencias.
