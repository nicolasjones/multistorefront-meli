# Spec · MSF-1101 · Compras y reposición

**Épica:** MSF-1101 · **Historias:** F-PRV-10 (MSF-1102), F-PRV-11 (MSF-1103), F-PRV-12 (MSF-1104), F-STK-22 (MSF-1105) · **Pedido por:** el cliente (15-dic).
**Alcance de entrega:** `refine` (`apps/web`) y `supabase` (migraciones, RPC, pgTAP). Sin `kestra`, `superset` ni `workers`: el aviso usa la cola y el flujo de avisos que ya existen.
**Decisiones y porqués:** [`decisiones.md`](./decisiones.md). **Plan:** [`plan.md`](./plan.md). **Tareas:** [`tasks.md`](./tasks.md).
**Pantallas aprobadas (31-dic, PR #1367):** `design/pantallas/StockOrdenCompra.dc.html` e `IngresoMercaderia.dc.html`.

## Objetivo

Armar una orden de compra en segundos aunque no se sepa el proveedor, cargar el ingreso de mercadería desde esa orden o desde un Excel, y que quien pidió se entere de que llegó su pedido.

## Estado de lo que ya existe (verificado en el código)

| Pieza | Estado |
|---|---|
| Órdenes de compra (`dominio.ordenes_compra`, `_items`, RPC `crear_orden_compra`, `cambiar_estado_orden_compra`, `listar_`/`detalle_orden_compra`, pantalla `pages/stock/ordenes-compra.tsx`, `OrdenCompraFormDialog`) — MSF-454 | Existe. **Hoy** exige proveedor, que cada producto sea de ese proveedor y siga en alerta; no tiene número ni «pedido por». |
| Ingreso de mercadería (`registrar_ingreso_mercaderia` con `p_nombre_compra`, `IngresoMercaderiaForm`, historial) — MSF-219 y MSF-1106 | Existe. No sabe de órdenes ni de Excel. |
| Carga masiva por Excel de **cantidades contadas** (`/stock/excel`, `validar_carga_stock`) — MSF-380 | Existe pero es otra cosa (ajusta stock, no ingresa mercadería). Se reutiliza su lector de `.xlsx` (`lib/cargaStock.ts`). |
| Avisos al registrar un ingreso («Para avisar» de faltantes) — MSF-270 | Existe. No se toca; debe seguir funcionando con los ingresos nuevos. |
| Campanita y cola de avisos (`tipos_aviso`, `avisos_pendientes`, preferencias) — F-NOT-01/02 | Existe. Se suma un tipo. |
| Recepción manual de una orden («Marcar como recibida», no mueve stock) | Existe. Pasa a avisar también (US3). |
| Orden sugerida con envío por correo al proveedor — MSF-1019 | **No existe y no se hace aquí** (opcional, sin aprobar). |

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.ordenes_compra` | alterada | `proveedor_id` pasa a opcional; se suman `numero` y `pedido_por` |
| `dominio.ordenes_compra_items` | existente | Sin cambios |
| `dominio.ingresos_mercaderia` | alterada | Se suma `orden_compra_id` (opcional) |
| `dominio.ingresos_mercaderia_lineas` | existente | Sin cambios |
| `dominio.proveedores` | existente | Proveedor opcional de la orden y del ingreso |
| `dominio.productos` | existente | Productos de las líneas; los SKU del Excel se resuelven contra ella |
| `dominio.empresas` | existente | Empresa de la compra |
| `public.tipos_aviso` | existente | Fila nueva `orden_compra_recibida` (dato, no esquema): sección `stock`, canal `cola_correo`, destino base `/stock/ordenes-compra` (regla MSF-1141) |
| `public.avisos_pendientes` | existente | Recibe el aviso «llegó tu pedido» |
| `public.organizaciones` | existente | Dueña de todo |

```mermaid
erDiagram
  organizaciones ||--o{ ordenes_compra : "órdenes"
  ordenes_compra {
    uuid id
    int numero "nueva: correlativo por organización"
    uuid proveedor_id "alterada: ahora opcional"
    uuid pedido_por "nueva: persona a avisar"
    text estado
  }
  ordenes_compra ||--|{ ordenes_compra_items : contiene
  proveedores ||--o{ ordenes_compra : "pedida a (opcional)"
  empresas ||--o{ ordenes_compra : "a nombre de"
  productos ||--o{ ordenes_compra_items : "se pide"
  ordenes_compra ||--o{ ingresos_mercaderia : "se recibe en"
  ingresos_mercaderia {
    uuid id
    uuid orden_compra_id "nueva: opcional, una orden se recibe una vez"
  }
  ingresos_mercaderia ||--|{ ingresos_mercaderia_lineas : contiene
  productos ||--o{ ingresos_mercaderia_lineas : "se ingresa"
    tipos_aviso ||--o{ avisos_pendientes : tipo
```

Esquema (Principio VII): las dos columnas viven en tablas de negocio → `dominio`; las RPC en `public`. Migraciones aditivas; reversión en [`plan.md`](./plan.md).

## Historias de usuario

### US1 · F-PRV-10 (MSF-1102) — Orden de compra rápida, sin proveedor obligatorio (P2)

Como responsable de compras quiero crear una orden sin tener que elegir proveedor para pedir rápido y completar el resto después.

- **RF-PRV-10-1** El diálogo «Nueva orden de compra» tiene: Empresa de la compra, Proveedor (opcional, «Sin definir»), Fecha de la orden, Pedido por, buscador de productos (SKU o nombre, Enter), lista de productos con cantidad, «Sumar los que están por faltar», Observaciones (opcional), «Cancelar» y «Crear orden».
- **RF-PRV-10-2** El proveedor es opcional: la orden se crea y se ve con «Sin definir».
- **RF-PRV-10-3** Cualquier producto activo de la organización se puede agregar, con o sin proveedor y esté o no en alerta. Cantidad entera mayor a cero; un producto una sola vez.
- **RF-PRV-10-4** «Sumar los que están por faltar» agrega los productos en alerta de reposición (con el proveedor elegido: los de ese proveedor; sin proveedor: todos) con su cantidad sugerida, sin duplicar los ya cargados, hasta 200 por orden.
- **RF-PRV-10-5** «Pedido por» lista personas de la organización con acceso a Stock (nombre y rol; sin correo) y arranca en quien crea. Al crear, el aviso «Orden creada · pedida por <nombre>».
- **RF-PRV-10-6a** El listado de órdenes carga por tandas con «Cargar más» (sin paginación), con total visible y los estados compartidos; filtrar por empresa o estado reinicia la lista (el listado no tiene buscador).
- **RF-PRV-10-6** Cada orden lleva un número correlativo de la organización, visible en el listado, el detalle y el selector del ingreso.
- **RF-PRV-10-7** El listado y el detalle muestran número, «Pedido por» y «Sin definir» cuando no hay proveedor; el listado se filtra por empresa y estado (la RPC conserva `p_proveedor`, pero la pantalla no lo expone).
- **RF-PRV-10-8** Se puede definir el proveedor de una orden `emitida` que no lo tenía.  *(supuesto a confirmar: la maqueta no lo dibuja; es lo mínimo para que «completar después» sea posible; si el dueño no lo quiere, se retira RF-PRV-10-8 y CA-PRV-10-4)*

### US2 · F-PRV-11 (MSF-1103) — Ingreso desde una orden (P2)

Como depósito quiero traer los productos de una orden al ingreso para no volver a tipearlos.

- **RF-PRV-11-1** En «Nuevo ingreso», el selector «Traer de una orden…» lista las órdenes `emitida` («Orden 14 · pedida por Emilse») de las empresas accesibles. Trae como máximo las **100 más recientes** y, si hay más, avisa «Mostramos las 100 más recientes de N órdenes» (no hay paginación: el tope es explícito, nunca silencioso).
- **RF-PRV-11-2** Al elegir una, se cargan sus productos y cantidades y aparece el aviso «Cargamos los productos de la orden N. Revisá las cantidades que llegaron.»; las cantidades se pueden corregir, quitar y sumar productos.
- **RF-PRV-11-3** Si la orden tiene proveedor **activo**, el proveedor del ingreso se precarga con él (se puede cambiar; uno inactivo no se precarga y se avisa «El proveedor de la orden está inactivo: elegí otro.») y el resto del ingreso no cambia (depósito, fecha, comprobante, costo). Si la orden no tiene proveedor, se elige el del ingreso (obligatorio como hoy) y la orden lo toma al recibirse (CA-PRV-11-8).
- **RF-PRV-11-4** «Registrar ingreso» con una orden cargada registra el ingreso por el camino de siempre (el stock sube y MSF-270 marca «Para avisar») y, en la **misma transacción**, deja la orden `recibida` con fecha de recepción igual a la del ingreso y vincula `orden_compra_id`. Aviso «Orden N recibida · le avisamos a <nombre> que llegó su pedido» solo si el aviso se encoló; si no (pidió quien recibe, falló, sin acceso, tipo apagado o sin correo) el aviso es «Orden N recibida».
- **RF-PRV-11-5a** La fecha del ingreso no puede ser anterior a la fecha de la orden: rechazo completo con «La fecha del ingreso no puede ser anterior a la de la orden N (dd/mm)».
- **RF-PRV-11-5** Si la orden dejó de estar `emitida` (la recibieron o anularon mientras tanto) el registro se rechaza completo con un mensaje claro y no mueve stock.
- **RF-PRV-11-6** Quitar la orden o «Limpiar» desvincula; el ingreso sin orden funciona como hoy.
- **RF-PRV-11-7** El historial de ingresos y el detalle de la orden se enlazan (la orden muestra su ingreso; el ingreso, su número de orden).

### US3 · F-PRV-12 (MSF-1104) — Aviso «llegó tu pedido» (P2)

Como persona que pidió la mercadería quiero enterarme de que llegó.

- **RF-PRV-12-1** Al pasar una orden a `recibida` —por ingreso o por «Marcar como recibida»— se avisa a «Pedido por» por la cola de avisos existente (campanita y correo comparten cola). El aviso lleva el tipo «Llegó tu pedido» y, como datos legibles, «Orden N», «Proveedor» (o «sin proveedor») y «Recibida el <fecha>». Sin precios, costos ni texto libre (ni observaciones). Si dentro de la ventana de agrupación se reciben varias órdenes, el aviso las agrupa como cualquier otro tipo.
- **RF-PRV-12-2** Una sola vez por orden. No se avisa si quien recibe es quien pidió, ni si «Pedido por» ya no tiene acceso a Stock o a la empresa de la orden. «Pedido por» se valida contra Stock **y** contra la empresa de la orden al crearla.
- **RF-PRV-12-3** Un fallo al encolar el aviso no impide el ingreso ni la recepción.
- **RF-PRV-12-4** El tipo aparece en «Avisos por correo» (`/cuenta/avisos`) con nombre claro, activo por omisión, y respeta la baja personal: apagar el tipo apaga campanita y correo, y quien no tiene correo registrado no recibe el aviso.
- **RF-PRV-12-5** Las órdenes anuladas no avisan.

### US4 · F-STK-22 (MSF-1105) — Ingreso por Excel (P2)

Como depósito quiero cargar el ingreso desde una planilla.

- **RF-STK-22-1** En el ingreso, «Subir Excel» acepta un `.xlsx` (plantilla descargable `ingreso.xlsx`: `sku`, `cantidad`) de hasta 500 filas y 2 MB.
- **RF-STK-22-2** Las filas reconocidas se vuelcan como líneas del formulario, reemplazando lo cargado; **no** se registra nada hasta «Registrar ingreso». El ingreso admite hasta **100 líneas** (`registrar_ingreso_mercaderia`, MSF-219, sin cambios): si hay más de 100 válidas se cargan las primeras 100 (RF-STK-22-7).
- **RF-STK-22-3** Las filas no reconocidas se informan sin frenar las demás: «Cargamos N productos del Excel. M filas no se reconocieron: SKU …». Motivos: SKU vacío, no existe, producto inactivo, repetido en la planilla, cantidad inválida (entero 1 a 999.999). Si quedaron productos sin cargar por el tope de 100, el aviso dice cuántos («quedaron N productos sin cargar»).
- **RF-STK-22-4** Sin ninguna fila válida no se toca el formulario y se explica por qué. Archivo que no es `.xlsx`, vacío, sin encabezados `sku`/`cantidad`, con más de 500 filas o de más de 2 MB: rechazo con mensaje, sin tocar nada.
- **RF-STK-22-5** El stock sube recién al registrar, por `registrar_ingreso_mercaderia` (MSF-270 sigue marcando «Para avisar»).
- **RF-STK-22-6** El Excel y la orden se excluyen: cargar uno quita el otro (RF-PRV-11-6).
- **RF-STK-22-7** Tope de la carga: hasta 100 líneas por ingreso (las de `registrar_ingreso_mercaderia`); el resto se sube en otro ingreso. Mientras se lee el Excel, «Registrar ingreso» queda deshabilitado. Límites de texto: `sku` hasta 100 caracteres y `cantidad` hasta 20; el servidor rechaza con `22023` una lista que los supere, y el navegador no envía un SKU largo («SKU no existe» con el SKU recortado) y cambia una cantidad larga por un valor inválido para que el servidor aplique su orden de motivos («Cantidad inválida» al final).

## Escenarios de aceptación

| ID | Dado | Cuando | Entonces |
|---|---|---|---|
| CA-PRV-10-1 | Un rol con Stock en edición, sin elegir proveedor | Agrego 2 productos y «Crear orden» | Orden `emitida` con número, «Sin definir», 2 líneas |
| CA-PRV-10-2 | Un producto sin proveedor y con stock suficiente | Lo busco y lo agrego | Se acepta |
| CA-PRV-10-3 | Proveedor elegido y 3 productos en alerta, 1 de otro proveedor también en alerta | «Sumar los que están por faltar» | Suma los 3 del proveedor con cantidad sugerida; sin duplicar |
| CA-PRV-10-4 | Una orden sin proveedor | Le defino el proveedor | Queda con el proveedor; una orden recibida o anulada no lo admite |
| CA-PRV-10-5 | «Pedido por» de otra organización o sin acceso a Stock | Creo la orden | Se rechaza (`42501`/`22023`); nada se guarda |
| CA-PRV-10-6 | Dos órdenes creadas a la vez | Se guardan | Números distintos y correlativos; otra organización cuenta aparte |
| CA-PRV-10-7 | Rol con Stock en lectura | Intento crear | Se rechaza `42501` |
| CA-PRV-11-1 | Orden 14 `emitida` con 2 productos | La traigo | Aparecen sus 2 productos y el aviso; edito una cantidad |
| CA-PRV-11-2 | Orden cargada y cantidades revisadas | «Registrar ingreso» | Stock sube por lo ingresado; orden `recibida` con la fecha del ingreso y `orden_compra_id` |
| CA-PRV-11-3 | Otra persona recibió la orden antes | Registro | Rechazo completo: ni ingreso ni stock |
| CA-PRV-11-4 | `orden_compra_id` de otra organización o de una empresa fuera de mi alcance | Registro | Rechazo `42501`; nada se guarda |
| CA-PRV-11-6 | Fecha del ingreso anterior a la de la orden | Registro | Rechazo completo con el mensaje de RF-PRV-11-5a; ni stock ni orden cambian |
| CA-PRV-11-7 | Orden de la empresa A e ingreso «a nombre de» B | Registro | Se registra (decisión 14): el ingreso puede ir a nombre de otra empresa y con un proveedor distinto del de la orden (ambos de la misma organización y accesibles para quien registra; el ingreso solo cierra la orden y queda vinculado); si la empresa A no es accesible para mí, se rechaza |
| CA-PRV-11-8 | Orden sin proveedor | Registro el ingreso con un proveedor | La orden queda `recibida` con ese proveedor y el aviso lo nombra |
| CA-PRV-11-5 | Un faltante abierto del producto | Registro el ingreso desde orden | Se marca «Para avisar» (MSF-270) |
| CA-PRV-12-1 | Emilse pidió, otra persona registra el ingreso | Registro | Emilse ve «Llegó tu pedido…» en la campanita |
| CA-PRV-12-2 | Emilse apagó el tipo, o no tiene correo | Registro | No se encola aviso; el ingreso se registra y el mensaje es «Orden N recibida» |
| CA-PRV-12-3 | Quien pidió registra la recepción | Registro | No hay aviso |
| CA-PRV-12-4 | Recepción repetida (reintento) | Se repite | Un solo aviso |
| CA-PRV-12-6 | «Pedido por» sin acceso a la empresa de la orden | Creo la orden / se recibe | Se rechaza al crear (`22023`); si perdió el acceso después, no se avisa |
| CA-PRV-12-5 | Falla el encolado | Registro | El ingreso queda hecho |
| CA-STK-22-1 | Excel con 2 SKU válidos y 1 inexistente | Lo subo | Dos líneas cargadas y aviso «…1 fila no se reconoció: SKU 9999x» |
| CA-STK-22-2 | Excel con SKU repetido | Lo subo | La segunda fila se informa como repetida |
| CA-STK-22-3 | Archivo no `.xlsx`, vacío o de más de 500 filas | Lo subo | Rechazo y formulario intacto |
| CA-STK-22-4 | Líneas cargadas del Excel | «Registrar ingreso» | Recién ahí sube el stock |
| CA-STK-22-5 | Excel con más de 100 filas válidas | Lo subo | Se cargan 100 líneas y el aviso dice cuántos productos quedaron sin cargar. Test: Vitest `IngresoMercaderiaForm.excel.test.tsx` («con más productos válidos que el tope…», con el tope achicado) y `planillaIngreso.test.ts` (`avisoDeExcel`) |
| CA-STK-22-6 | Excel sin ninguna fila válida, con una orden ya cargada | Lo subo | El formulario queda intacto, aparece el mensaje «No cargamos ningún producto del Excel…» y el aviso de la orden cargada sigue visible. Test: Vitest `IngresoMercaderiaForm.excel.test.tsx` («sin ninguna fila válida…») |

## Casos límite

Orden sin productos o cantidad 0 → rechazo. Fecha futura → rechazo (como hoy). Reintento de «Crear orden» → otra orden (el botón se deshabilita al guardar). Producto inactivo en una orden vieja traída al ingreso → se informa y no se carga. Un SKU del Excel con espacios, ceros a la izquierda o número → se lee como texto recortado. Excel: más de 500 filas o más de 2 MB → rechazo del archivo (CA-STK-22-3); sin encabezados `sku`/`cantidad` → rechazo; SKU repetido con otra capitalización → «SKU repetido» desde la segunda aparición (CA-STK-22-2); cantidad fuera de 1–999.999, decimal o vacía → «Cantidad inválida»; más de 100 válidas → se cargan 100 y se avisa (CA-STK-22-5); ninguna válida → formulario intacto con mensaje, sin pisar el aviso de una orden cargada (CA-STK-22-6); SKU de más de 100 caracteres → «SKU no existe» y no se envía; cantidad de más de 20 → se envía como valor inválido y el servidor decide el motivo (el servidor, si le llegara un texto más largo, responde `22023`); «Registrar ingreso» deshabilitado mientras se lee el Excel.

## Empresa activa

- **Orden de compra (diálogo):** «Empresa de la compra» arranca en la empresa activa; con «Todas mis empresas» hay que elegirla (no se preselecciona). Si cambia la empresa activa con el diálogo abierto, se cierra con aviso y no se guarda nada. «Sumar los que están por faltar» y el buscador no dependen de la empresa (el stock es uno solo).
- **Listado de órdenes (carga infinita, decisión 17):** filtra por empresa activa (o todas las accesibles, con columna Empresa); al cambiar se recargan listado y contadores, se reencuadra la carga infinita y se descarta la selección.
- **Ingreso desde orden:** «Traer de una orden…» lista solo las `emitida` de la empresa activa (con «Todas», de todas las accesibles, mostrando la empresa). Al cambiar la empresa, la orden cargada y sus líneas se descartan con aviso; nunca se registra un ingreso con una orden de otra empresa.
- **Excel:** el stock es único; las líneas del Excel no pertenecen a una empresa y no se descartan al cambiar, pero «Compra a nombre de» se reencuadra como ya hace el formulario.
- **Aviso «llegó tu pedido»:** la campanita es personal (no se reencuadra); un aviso solo se genera por órdenes de empresas a las que «Pedido por» accede.

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` revisado para `StockOrdenCompra` e `IngresoMercaderia`.

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| Órdenes · «Nueva orden de compra», «Cancelar», «Crear orden» | RF-PRV-10-1, CA-PRV-10-1 | |
| Órdenes · campo «Empresa de la compra» | RF-PRV-10-1, ver «Empresa activa» | |
| Órdenes · «Proveedor (opcional)» con «Sin definir» | RF-PRV-10-2, CA-PRV-10-1 | |
| Órdenes · «Fecha de la orden» | RF-PRV-10-1 | Como hoy |
| Órdenes · «Pedido por» | RF-PRV-10-5, CA-PRV-10-5 | |
| Órdenes · buscador «Escribí el SKU o el nombre, y Enter» y «No encontramos productos» | RF-PRV-10-3, CA-PRV-10-2 | |
| Órdenes · «Sumar los que están por faltar» y resumen | RF-PRV-10-4, CA-PRV-10-3 | |
| Órdenes · «Observaciones (opcional)» | RF-PRV-10-1 | Como hoy |
| Órdenes · listado (carga infinita) | RF-PRV-10-6a, RF-PRV-10-7 | Reemplaza `TablePagination` |
| Órdenes · «Orden creada · pedida por …» | RF-PRV-10-5 | |
| Ingreso · «Traer de una orden…» y «Orden 14 · pedida por Emilse» | RF-PRV-11-1, CA-PRV-11-1 | |
| Ingreso · aviso «Cargamos los productos de la orden…» | RF-PRV-11-2 | |
| Ingreso · «Orden N recibida · le avisamos a …» | RF-PRV-11-4, RF-PRV-12-1 | |
| Ingreso · buscador «Buscar o escribir uno nuevo» (Compra a nombre de), buscador de producto, «Buscar» | Fuera de alcance | Existen y no cambian |
| Ingreso · «Subir Excel» y «Cargamos N productos del Excel…» | RF-STK-22-1, RF-STK-22-3, CA-STK-22-1 | |
| Ingreso · motivo de cada fila no reconocida (lista bajo el aviso) y «Descargar plantilla» | RF-STK-22-1, RF-STK-22-3 | No están en la maqueta: los exige la spec (plantilla descargable, motivo por fila); se ven dentro del aviso y junto a «Subir Excel» |
| Ingreso · «Actualizar por Excel» (pestaña), pestañas de Stock, «Limpiar», «Registrar ingreso», «Actualizar el costo…», columnas del historial, Proveedor, Fecha, Remito, Depósito, «Compra a nombre de» | Fuera de alcance | Existen y no cambian (MSF-219, MSF-1106, MSF-380); «Limpiar» y «Registrar ingreso» se adaptan a la orden (RF-PRV-11-4, -6) |
| **Empresa activa** | Ver sección «Empresa activa» | Test que cambia de empresa en el diálogo, el listado y el ingreso |

## Fuera de alcance

Orden sugerida y envío por correo al proveedor (MSF-1019/1044); recepciones parciales; reabrir una orden al anular su ingreso; precios o costos en la orden; importar el costo desde el Excel; más columnas en la plantilla; aviso al proveedor.

## Supuestos a confirmar con el dueño

Decisiones 2, 5, 6, 8, 11 y 14 de [`decisiones.md`](./decisiones.md) y RF-PRV-10-8. Si no hay respuesta se implementan con la recomendación escrita.
