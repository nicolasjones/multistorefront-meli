---
owner: tecnico
sources:
  - specs/20261109-103000-ordenes-de-compra-a-proveedores
  - supabase/migrations/20270334000000_ordenes_compra_tablas.sql
  - supabase/migrations/20270334000001_ordenes_compra_rpc.sql
  - supabase/migrations/20270334000002_exportacion_total_ordenes_compra.sql
  - supabase/migrations/20270714000000_ordenes_compra_rapida.sql
  - supabase/migrations/20270715000000_ingreso_desde_orden.sql
  - specs/MSF-1101-compras-y-reposicion
  - apps/web/src/lib/ordenesCompra.ts
---

# Stock · Órdenes de compra a proveedores (F-PRV-09, MSF-454; orden rápida F-PRV-10, MSF-1102)

Specs: `specs/20261109-103000-ordenes-de-compra-a-proveedores/` (MSF-454, épica MSF-450) y
`specs/MSF-1101-compras-y-reposicion/` (épica MSF-1101, historia F-PRV-10 · MSF-1102). La orden de compra es el
**pedido de mercadería que la organización le hace a un proveedor**. Desde F-PRV-10 se arma en segundos:
**el proveedor es opcional** («Sin definir» y se completa después), cualquier producto activo se puede pedir y
cada orden lleva un **número correlativo** y quién la pidió («Pedido por»).

## Modelo (esquema `dominio`, Principio VII)

| Tabla | Qué guarda |
|-------|-----------|
| `dominio.ordenes_compra` | Cabecera: empresa, proveedor (opcional), número, «pedido por», fecha, estado (`emitida` / `recibida` / `anulada`), observaciones, fecha de recepción y motivo de anulación |
| `dominio.ordenes_compra_items` | Línea: producto y cantidad pedida (una por producto) |

Las dos son de negocio → esquema `dominio`. Desde F-PRV-10 (migración `20270714000000`):

- `proveedor_id` es **opcional**: la orden se crea «Sin definir» y `definir_proveedor_orden_compra` lo completa mientras la
  orden siga `emitida` y sin proveedor. **Cualquier producto activo de la organización** se puede pedir, con o sin
  proveedor y esté o no en alerta de reposición (se quitó la regla «el producto es del proveedor y sigue en alerta»).
- `numero` es el **correlativo de la organización** (1, 2, 3…; cada organización cuenta aparte). Lo asigna el disparador
  `ordenes_compra_asignar_numero` (`private.asignar_numero_orden_compra`) bajo un candado de transacción por organización
  (`pg_advisory_xact_lock`) y lo protege `unique (organizacion_id, numero)`. Las órdenes anteriores se numeraron por fecha de
  creación al migrar. El disparador (y no la RPC) lo asigna para que también lo reciban las filas que inserta un seed o un test.
- `pedido_por` es la persona a quien pertenece el pedido (la que recibe el aviso «Llegó tu pedido», MSF-1104). Por omisión es quien crea; tiene
  que ser un miembro activo de la organización con Stock en lectura o edición **y** con acceso a la empresa de la orden
  (si no, `22023`). Si quien crea no es miembro (p. ej. el superadmin de la plataforma) la orden queda sin «Pedido por». Las
  órdenes anteriores no lo tienen. La lista de personas muestra nombre y rol, **nunca el correo**.

RLS por organización y por nivel de la sección `stock`: lectura con `lectura` o `edicion`. **No hay
escritura directa** desde el rol: las escriben solo las RPC `security definer` de esta historia.
`anon` sin privilegios.

## RPC (`public`)

| RPC | Qué hace |
|-----|----------|
| `crear_orden_compra(p_empresa, p_proveedor, p_fecha, p_observaciones, p_items, p_pedido_por)` | Crea la orden `emitida` con número correlativo y sus líneas (1 a 200). Valida empresa activa accesible, proveedor (si viene: activo de la organización), fecha no futura, permiso `edicion` en `stock`, producto activo de la organización (cualquiera), cantidades enteras mayores a cero, un producto una sola vez y «pedido por». |
| `definir_proveedor_orden_compra(p_orden, p_proveedor)` | Define el proveedor de una orden `emitida` que no lo tenía (proveedor activo de la organización, empresa accesible, `edicion` en Stock). Idempotente con el mismo valor; una orden con otro proveedor, recibida o anulada responde `22023`. Registra el evento de Actividad `orden_compra.proveedor_definido` (solo el número de la orden). |
| `listar_personas_orden_compra(p_empresa)` | Personas activas de la organización con Stock (y, si se indica, con acceso a la empresa): `user_id`, nombre, rol y si es quien consulta. Sin correo. Exige `edicion` en Stock. |
| `buscar_productos_orden_compra(p_texto)` | Hasta 20 productos activos por SKU o nombre (texto de hasta 100 caracteres, `%`/`_`/`\` escapados), con lo disponible y sin costos. Exige `edicion` en Stock. |
| `cambiar_estado_orden_compra(p_orden, p_estado, p_fecha_recepcion, p_motivo)` | `emitida` → `recibida` (con fecha; desde F-PRV-11 pasa por `private.recibir_orden_compra`, la única transición a `recibida`, que también usa el ingreso de mercadería y registra `orden_compra.recibida`) o → `anulada` (con motivo de 3 a 500 caracteres). Bloquea la fila. Idempotente: repetir la transición deja la orden como está. Los estados terminales no cambian. Solo opera sobre órdenes de empresas accesibles para la persona (una persona acotada a la empresa A recibe «La orden no existe» ante una orden de B) y la fecha de recepción no puede ser futura ni anterior a la fecha de la orden. |
| `productos_en_reposicion_de_proveedor(p_proveedor)` | Productos **en alerta** (`disponible <= mínimo`) con la cantidad sugerida `max(1, mínimo − disponible)`: los del proveedor o, con `p_proveedor` nulo, todos los de la organización; hasta 200. Alimenta «Sumar los que están por faltar». Expone solo datos de reposición (sin costos ni contacto). |
| `listar_ordenes_compra(p_estado, p_empresa, p_proveedor, p_desde, p_limite)` | Listado **por tandas** (`p_desde >= 0`, `p_limite` de 1 a 200) de la más nueva a la más vieja: número, fecha, proveedor (nulo = «Sin definir»), empresa, «pedido por», estado, unidades y el total de filas. `security invoker`: decide la RLS. |
| `detalle_orden_compra(p_orden)` | Cabecera (con número, proveedor nulo si no está definido y «pedido por») y líneas de la orden. `security definer` (con permiso solo de Stock el nombre del producto igual se ve, porque `dominio.productos` exige Productos): filtra por la organización de la sesión y por las empresas accesibles (`private.empresas_accesibles()`) y exige lectura de Stock; null si no existe, es de otra organización o de una empresa fuera del alcance de la persona. Las políticas `ordenes_compra_select` y `ordenes_compra_items_select` aplican el mismo alcance por empresa (migración `20270347000100`, seguridad retroactiva de #869); con eso también el listado queda acotado. |

## Estados

```mermaid
stateDiagram-v2
  [*] --> emitida
  emitida --> recibida: llegó la mercadería
  emitida --> anulada: se cancela (con motivo)
  recibida --> [*]
  anulada --> [*]
```

Una orden **no se edita ni se borra**: se anula con motivo. **«Marcar como recibida» no mueve stock**: la mercadería
entra por «Ingreso de mercadería» (F-PRV-04, `docs/ingreso-de-mercaderia.md`), que pide el costo unitario
y es el camino del stock. Desde F-PRV-11 (MSF-1103) el ingreso puede **traer una orden** («Traer de una orden…»): al registrarlo
la orden queda `recibida` en la misma transacción (fecha de recepción = fecha del ingreso) y se vincula con él
(`ingresos_mercaderia.orden_compra_id`); una orden sin proveedor toma el del ingreso y una con proveedor lo conserva. Detalle en
[Ingreso desde una orden](ingreso-de-mercaderia.md#ingreso-desde-una-orden-de-compra-f-prv-11-msf-1103). Anular el ingreso no reabre
la orden. Solo el detalle trae `ingreso_id` e `ingreso_fecha` (el listado no); el detalle de una orden recibida por un ingreso muestra
«ingreso del dd/mm/aaaa» enlazado a `/stock/ingresos`, y la pantalla abre el detalle de una orden con `?orden=<id>` (lo usa
el enlace «Orden N» de «Últimos ingresos»).

## Interfaz (`apps/web`)

- Ruta canónica: `/stock/ordenes-compra` (pestaña «Órdenes de compra» dentro de Stock, entrada de menú
  en el grupo Stock, sección `stock`).
- Listado: N.º, fecha, proveedor («Sin definir» cuando no hay), pedido por, tienda, estado y unidades; filtro por estado y por
  tienda (`FiltroEmpresa`, que sigue a la empresa activa de la barra superior). **Carga infinita** (`useListadoAcumulado` +
  `CargaInfinita`, tandas de 25 con «Cargar más»; sin `TablePagination`; sin buscador): cambiar la tienda o el estado reinicia
  la lista, no se repite una orden aunque el orden cambie entre tandas, y el total sigue visible («Mostrando N de M órdenes»).
  La RPC `listar_ordenes_compra` conserva el filtro `p_proveedor`, que la pantalla no expone. Tras crear, recibir, anular o definir el proveedor se recarga desde la primera tanda.
- «Nueva orden de compra» (maqueta `design/pantallas/StockOrdenCompra.dc.html`): Empresa de la compra (la activa por omisión; con
  «Todas mis empresas» hay que elegirla), Proveedor (opcional, «Sin definir»), Fecha de la orden, Pedido por (arranca en quien
  crea; nombre y rol), buscador «Escribí el SKU o el nombre, y Enter» (Enter agrega el primero; agregar uno ya cargado suma una
  unidad; «No encontramos productos.»), líneas con cantidad y ✕, «Sumar los que están por faltar» (con proveedor elegido, los de
  ese proveedor; sin proveedor, todos; sin duplicar y hasta 200), «N unidades a pedir», Observaciones (opcional), «Cancelar» y
  «Crear orden». Al crear: «Orden creada · pedida por <nombre>».
- Detalle: «Orden N», cabecera (proveedor o «Sin definir», pedido por) y líneas; «Marcar como recibida» y «Anular» (con motivo)
  y, con la orden `emitida` sin proveedor, «Definir proveedor» + «Guardar proveedor»; todo solo con `edicion` en `stock`. El
  diálogo abierto (alta, detalle o anulación) se cierra con aviso si cambia la empresa activa.
- Permisos de lectura: buscar productos y listar las personas de «Pedido por» exigen edición en Stock (alimentan el alta); las
  sugerencias de «Sumar los que están por faltar» aceptan lectura. Si «Sumar los que están por faltar» llega al tope de 200
  productos, avisa que puede haber más. «Pedido por» admite «Quien crea la orden» (se envía sin persona y el servidor asigna a quien crea) y lo explica si la lista no carga.

## Reversión

Migraciones aditivas `20270334000000` (tablas), `20270334000001` (RPC) y `20270714000000` (orden rápida; el camino de
reversión —restaurar las firmas anteriores, quitar el disparador, las RPC nuevas, las filas de exportación y el tipo de
actividad— está en su encabezado y en `specs/MSF-1101-compras-y-reposicion/plan.md`). Para deshacer la tabla, en una migración
posterior: `drop function public.crear_orden_compra(...)`, `drop function
public.cambiar_estado_orden_compra(...)`, `drop function public.productos_en_reposicion_de_proveedor(...)`,
`drop function public.listar_ordenes_compra(...)`, `drop function public.detalle_orden_compra(...)` y
después `drop table dominio.ordenes_compra_items; drop table dominio.ordenes_compra;` (las órdenes
cargadas son dato nuevo: exportarlas antes). El camino exacto está en el encabezado de cada migración.

## Pruebas

- pgTAP: `supabase/tests/database/ordenes_compra.test.sql` (aislamiento entre organizaciones, permisos por
  rol, los tres estados y sus transiciones, rechazo de datos inválidos, sin escritura directa, `anon`),
  `ordenes_compra_alcance_empresa.test.sql` y `ordenes_compra_rapida.test.sql` (proveedor opcional, número correlativo por
  organización, «pedido por» válido e inválido, producto libre, definir el proveedor, sugeridos sin proveedor, buscador, lista de
  personas sin correo, listado por tandas con total, detalle, alcance por empresa y `anon`) e `ingreso_desde_orden.test.sql`
  (recibir la orden desde el ingreso: todo o nada, proveedor de la orden o del ingreso, fecha, orden recibida/anulada/ajena,
  doble recepción, enlace orden-ingreso y `anon`).
- Vitest: `apps/web/src/lib/ordenesCompra.test.ts`, `apps/web/src/components/stock/OrdenCompraFormDialog.test.tsx`,
  `apps/web/src/pages/stock/ordenes-compra.test.tsx` y `ordenes-compra.empresa.test.tsx` (cambiar de empresa, Principio VIII).
- E2E: `apps/web/e2e/ordenes-compra.e2e.ts`, `ordenes-compra-rapida.e2e.ts` e `ingreso-desde-orden.e2e.ts` (requieren el stack local, ver `docs/e2e-app.md`).

## Fuera de alcance

Condiciones de compra, «Compra para», envío por correo al proveedor (MSF-1019), costo de la orden y varias empresas por orden.
El vínculo con el ingreso de mercadería («Traer de una orden…») ya está entregado (MSF-1103; ver `docs/ingreso-de-mercaderia.md`):
el ingreso recibe la orden y mueve el stock. «Marcar como recibida» sigue
sin mover stock: cierra la orden a mano y la mercadería entra por el ingreso.

## Aviso «Llegó tu pedido» (MSF-1104 · F-PRV-12)

`private.recibir_orden_compra` es la **única** transición a `recibida` (la usan el ingreso de mercadería y «Marcar como recibida») y,
al terminarla, encola un aviso a `pedido_por` con `private.emitir_aviso(…, p_user_id => pedido_por)`. El tipo `orden_compra_recibida`
(«Llegó tu pedido») es de sección `stock`, canal `cola_correo` y destino base `/stock/ordenes-compra`; cada aviso lleva el destino
`/stock/ordenes-compra?orden=<id>` (abre el detalle de la orden) y la empresa de la orden. Campanita y correo salen de la misma fila de
`avisos_pendientes`, así que:

- el tipo aparece en «Avisos por correo» (activo por omisión) y apagarlo apaga ambos; quien no tiene correo registrado no lo recibe;
- varias órdenes recibidas dentro de la ventana de agrupación llegan en un solo correo;
- `datos` lleva solo `Orden`, `Proveedor` («sin proveedor» si no tiene) y `Recibida el`: nunca costos, precios ni observaciones.

No se avisa si quien recibe es quien pidió, si «Pedido por» ya no está activa en la organización, perdió Stock o la empresa de la orden
(`emitir_aviso` devuelve 0 filas: `p_user_id` pasa por los mismos filtros que cualquier destinatario), si la orden no tiene «Pedido por»
(las anteriores a MSF-1102) o si se anula. Una sola vez por orden: la transición se hace con `update … where estado = 'emitida'` sobre
la fila bloqueada, y un reintento falla antes de llegar al aviso (o, en «Marcar como recibida», es idempotente y no hace nada). El
encolado va en un bloque con `exception` que solo registra el `sqlstate`: un fallo nunca revierte la recepción ni el ingreso.
`public.persona_avisada_orden_compra(p_orden)` devuelve el nombre de la persona avisada de una orden visible (o `null`); nunca el correo.
Pruebas: `supabase/tests/database/aviso_llego_pedido.test.sql` y `apps/web/e2e/aviso-llego-pedido.e2e.ts`.

## Exportación total

La exportación total vuelca **todas** las órdenes de la organización, sin el alcance por empresa de la lectura normal: es una copia de respaldo de la organización, no una pantalla. `private.conjuntos_exportacion_total()` solo es ejecutable por el rol de servicio `workers_orquestacion` (`revoke … from public, anon, authenticated`) y se invoca desde el worker de la exportación total tras `private.autorizar_llamante_ciclo`; ninguna persona de la app la llama directamente. Esta corrección no redefine esa función.

Las dos tablas (`dominio.ordenes_compra` y `dominio.ordenes_compra_items`) se exportan con la exportación total de la organización: son dato de negocio, igual que el ingreso de mercadería. Las suma `20270334000002_exportacion_total_ordenes_compra.sql` a `private.conjuntos_exportacion_total()`; el pgTAP `exportacion_total` exige que toda tabla con `organizacion_id` esté permitida o excluida. Las columnas `numero` y `pedido_por` (F-PRV-10) se decidieron como exportables en `private.exportacion_total_columnas` (`20270714000000`).
