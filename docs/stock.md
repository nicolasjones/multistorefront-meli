---
owner: producto
sources:
  - specs/20261017-120000-stock-movimientos
  - specs/20261022-180000-stock-depositos-y-reservas
  - specs/20261024-130000-stock-carga-exportacion-y-avisos
  - apps/web/src/pages/stock/movimientos.tsx
  - apps/web/src/pages/stock/list.tsx
  - apps/web/src/pages/stock/motivos.tsx
  - apps/web/src/pages/stock/NuevoMovimientoDialog.tsx
  - apps/web/src/pages/stock/EditarMinimoDialog.tsx
  - apps/web/src/lib/stock.ts
  - apps/web/src/lib/useExistenciasRealtime.ts
  - apps/web/e2e/stock-movimientos.e2e.ts
  - supabase/migrations/20261017140100_stock_registrar_movimiento.sql
  - supabase/migrations/20261017150000_stock_historial_inmutable.sql
  - supabase/migrations/20261017160000_stock_minimo_y_estados.sql
  - supabase/migrations/20261017170000_stock_sin_negativos.sql
  - supabase/migrations/20261018190000_stock_existencias_realtime.sql
  - supabase/migrations/20270220120400_catalogo_variantes_movimientos.sql
  - supabase/migrations/20270220180000_registrar_movimiento_stock_sin_firmas_viejas.sql
  - supabase/tests/database/stock_movimientos.test.sql
  - supabase/tests/database/stock_historial.test.sql
---

# Stock · movimientos, alertas e historial (MSF-136 y MSF-231)

Spec de base: `specs/20261017-120000-stock-movimientos/` (épica MSF-136). Esta guía cubre F-STK-02 (MSF-153):
existencias, registro de movimientos y motivos. El mínimo y los estados (F-STK-05), la prevención de negativos
(F-STK-06) y el historial inmodificable (F-STK-03) tienen su sección más abajo. La épica MSF-231 (stock único y
alertas) tiene su [guía de producto](producto/stock-unico-y-alertas.md) y su
[guía técnica](tecnico/stock-unico-y-alertas.md); acá queda el resumen y los enlaces.

Recorrido E2E de cierre (SC-001): `apps/web/e2e/stock-movimientos.e2e.ts` (ver `docs/e2e-app.md`).

## Qué resuelve

Que el equipo pueda registrar entradas, salidas y ajustes de cualquier producto, definir su mínimo, consultar el
historial completo e inmodificable y confiar en que el stock nunca queda en negativo. El stock es **único por
organización** y compartido entre empresas.

## Para quién

| Persona | Qué hace |
|---------|----------|
| **Operador/a con edición en Stock** | Registra movimientos, edita el mínimo y ve el historial y las alertas |
| **Consulta o cualquier rol sin edición** | Ve cantidades, estados, mínimo e historial en solo lectura; no registra ni edita |
| **Administrador/a** | Además, edita los motivos de movimiento (alta, renombre, tipos y activar/desactivar) |

## Límites

- No hay stock por empresa: una sola cantidad por producto, compartida entre empresas y canales. Los **depósitos**
  (F-STK-14), los **traslados** (F-STK-15) y las **reservas de productos a pedido** (F-STK-16) llegan con MSF-292
  (ver abajo); los **lotes y la toma de inventario** son de MSF-131; la **carga inicial por planilla**, la
  **exportación a CSV** y los **avisos de reposición** son de MSF-368 (ver más abajo).
- Los movimientos **no se editan ni se borran**; una corrección es un movimiento nuevo (ajuste).
- La fecha no puede ser futura y el responsable lo pone el servidor.
- El historial muestra el producto aunque no se tenga acceso a Catálogo («Producto no disponible»).

Los contratos técnicos (tablas, RPC, RLS, inmutabilidad, pruebas y reversión) están en
[Stock · movimientos, historial y estados](tecnico/stock-movimientos.md).

## Modelo (esquema `dominio`, Principio VII)

| Tabla | Para qué | Escritura |
|-------|----------|-----------|
| `dominio.existencias` | Cantidad vigente por producto (stock único por organización, compartido entre empresas). Nace en 0 al crear el producto (disparador `productos_crear_existencias`) y se rellena para los productos existentes. | Solo la RPC. |
| `dominio.movimientos_stock` | Libro de solo agregado: tipo, cantidad informada, `diferencia` con signo, `saldo`, motivo, nota (≤ 500), fecha, responsable (`actor_id`, `actor_nombre`). | Solo la RPC. |
| `dominio.motivos_movimiento` | Motivos por organización (nombre único sin distinguir mayúsculas, tipos a los que aplica, activo). Se siembran 6 por organización: Compra a proveedor, Venta en local, Conteo de inventario, Devolución, Rotura o pérdida y Anulación de ingreso de mercadería (F-PRV-06). | Solo Administrador (`private.puede_escribir()`); sin DELETE, se desactivan. |

Las tres tienen RLS por `organizacion_id` y `private.nivel_seccion('stock')` (`lectura`/`edicion` leen), y `anon` no
recibe ningún privilegio.

## RPC `public.registrar_movimiento_stock(p_producto, p_tipo, p_cantidad, p_motivo, p_nota, p_fecha)`

- *security definer*, `search_path = ''`; exige sesión, organización activa y `nivel_seccion('stock') = 'edicion'`.
  `revoke … from public, anon` y `grant execute … to authenticated`.
- `entrada`/`salida`: cantidad entera > 0. `ajuste`: se informa el **stock contado** (≥ 0) y se registra la diferencia.
- Fecha por defecto hoy; no se admite futura. El motivo debe estar activo, ser de la organización y aplicar al tipo.
- Bloquea la fila de existencias (`for update`): dos movimientos simultáneos se serializan y ninguno se pierde.
- Escribe el movimiento y el evento `stock.entrada` / `stock.salida` / `stock.ajuste` en `registro_actividad` en la misma
  transacción. Un saldo negativo lo rechaza el disparador de F-STK-06 (ver «Stock sin negativos») y revierte todo sin
  rastro.
- La fecha futura se compara contra `current_date` del servidor (UTC). Con husos por delante de UTC, cerca de la
  medianoche, el día local puede ser «mañana» para el servidor y la RPC lo rechaza con el mensaje de 22023: es un supuesto
  conocido; el diálogo limita la fecha máxima al día local.
- Organización y responsable salen de la sesión, nunca de parámetros.

### Variantes (F-CAT-15, MSF-229)

`registrar_movimiento_stock` pasó de 8 a **9 parámetros** (`p_variante uuid default null`, migración `20270220120400`): los llamadores existentes siguen válidos **para productos sin variantes** (los llamadores posicionales resuelven a la firma de 9 con el valor por defecto). En un producto con variantes ninguno de ellos funciona (ingreso de mercadería, toma de inventario, carga inicial, RMA, lotes: fallan con 22023 y, al ser todo-o-nada, abortan el ingreso o la toma completa; ver «Avisos de límites» en `docs/catalogo.md`). En un producto con variantes la variante es obligatoria y el movimiento queda en el libro con `variante_id`; sin variantes debe ser nula. El stock de un producto con variantes es la **suma de las variantes activas** (`dominio.existencias_variante`). Ver `docs/catalogo.md`.

**Firmas viejas (20270220180000):** la función debe tener UNA sola firma (la de 9 parámetros). Una base de dev quedó con la de 6 parámetros de la época de `20261017140100` y toda llamada de 6 argumentos fallaba con «function … is not unique» (la de 9 tiene valores por defecto, así que las dos aplican). La migración `20270220180000_registrar_movimiento_stock_sin_firmas_viejas.sql` borra las firmas de 6, 7 y 8 parámetros si existen; en una base armada desde cero no hace nada. Para detectar un resto parecido en otra función: `select proname, count(*) from pg_proc where pronamespace = 'public'::regnamespace group by 1 having count(*) > 1`.

## Interfaz (`apps/web`)

- Ítem **Stock** en la navegación (sección `stock`) y recurso `stock`; rutas `/stock` y `/stock/motivos`, ambas con
  carga diferida. `/stock/motivos` está envuelta en `RequiereAdministrador`: quien no es administrador ve «Solo para
  administradores» (la autorización real es la RLS de `dominio.motivos_movimiento`: escribe solo `puede_escribir()`).
- `/stock`: producto, SKU y cantidad, con «Nuevo movimiento» (general y por fila) solo para quien edita. El diálogo
  muestra el stock resultante antes de confirmar, el responsable, deshabilita el doble envío y confirma «Movimiento
  registrado».
- El diálogo sigue el orden del prototipo (MSF-1107): producto, tipo, depósito, cantidad y fecha, motivo y nota; tipo
  y depósito son botones segmentados con texto de ayuda, y la caja «Stock resultante» muestra el depósito elegido como
  «actual → resultante».
- `/stock/motivos` (Administrador): alta, renombre, tipos a los que aplica y activar/desactivar. Operador y Consulta no
  ven el acceso ni la pantalla. Desde MSF-189 la misma lista se edita en **Administración → Listas
  configurables** (`/configuracion/listas`); los cambios se ven en ambos lugares.

## Ingreso de mercadería por proveedor (MSF-219)

La tercera pestaña de Stock, **Ingreso de mercadería** (`/stock/ingresos`), registra la mercadería que llega de
un proveedor. No calcula stock: por cada línea llama a `public.registrar_movimiento_stock` con tipo `entrada` y
el motivo «Compra a proveedor»; la cabecera, las líneas, los movimientos, el costo opcional y el evento son
atómicos. La anulación crea una `salida` por línea con el motivo «Anulación de ingreso de mercadería» y, si no
alcanza el stock, no anula nada. El ingreso **no elige depósito**: entra al depósito por defecto. Con MSF-292 la
anulación devuelve la mercadería al depósito donde entró (no al por defecto de ese momento). Detalle:
[Ingreso de mercadería por proveedor](producto/ingreso-de-mercaderia.md) y
[modelo, RPC y flujos](tecnico/ingreso-de-mercaderia.md).

## Stock mínimo y estados (F-STK-05, MSF-194)

Migración `20261017160000_stock_minimo_y_estados.sql` (aditiva, sin tablas nuevas):

- Columna `dominio.existencias.minimo` (entero ≥ 0, por defecto 0). Se escribe solo con
  `public.definir_minimo_stock(p_producto, p_minimo)` (*security definer*, exige `edicion` en Stock, registra el
  evento `stock.minimo` solo si el valor cambia; `anon` sin ejecución).
- Vista `public.stock_estados` (*security_invoker*, hereda la RLS; `anon` sin acceso) — contrato para Inicio (MSF-156) y
  MSF-231: `producto_id`, `organizacion_id`, `nombre`, `sku`, `activo`, `cantidad`, `minimo`, `estado`,
  `ultimo_movimiento_en`. El estado se calcula en la vista:

  | Estado | Condición |
  |--------|-----------|
  | `sin_stock` | `cantidad = 0` (aunque el mínimo sea 0) |
  | `stock_bajo` | `0 < cantidad <= minimo` |
  | `disponible` | `cantidad > minimo` (con mínimo 0, cualquier cantidad > 0) |

  Con MSF-292 el estado se calcula sobre el **disponible** (`cantidad − reservado`) en lugar de la cantidad; con
  `reservado = 0` el resultado es idéntico (ver «Depósitos, traslados y reservas» más abajo).

- `/stock` lee de `stock_estados`: columnas mínimo, estado y último movimiento; búsqueda por nombre o SKU (el texto se
  sanea antes de armar el filtro); filtro por estado; aviso «N productos sin stock y M con stock bajo» con «Ver solo
  alertas»; «Editar mínimo» (diálogo de carga diferida) solo para quien edita.
- Reversión F-STK-05 (migración posterior): `drop view public.stock_estados`, `drop function
  public.definir_minimo_stock(uuid, integer)` y `alter table dominio.existencias drop column minimo`.

## Stock sin negativos (F-STK-06, MSF-214)

Migración `20261017170000_stock_sin_negativos.sql` (aditiva, sin tablas nuevas; `dominio.existencias` ya tiene RLS).

- Doble barrera en la base: `check (cantidad >= 0)` (`existencias_cantidad_no_negativa`) y el disparador
  `existencias_sin_negativos` (`BEFORE INSERT OR UPDATE OF cantidad`) que levanta «No hay stock suficiente» con el
  detalle «Hay N unidades y la salida es de M.» (SQLSTATE 23514). Protege la RPC, el SQL directo y futuras RPC.
- Un rechazo no deja rastro: ni cambio de cantidad, ni fila en `movimientos_stock`, ni evento de actividad (todo
  ocurre en la transacción que revierte).
- Concurrencia: la RPC serializa con `for update`; dos salidas simultáneas que superan el stock → solo una se acepta.
- Diálogo «Registrar movimiento de stock»: apenas la salida supera el stock muestra la alerta «No hay stock suficiente»
  con el detalle y deshabilita «Registrar». Si el servidor igual rechaza (carrera, 23514) muestra el mismo mensaje,
  relee el stock y deja reintentar.
- Reversión (migración posterior): `drop trigger existencias_sin_negativos on dominio.existencias; drop function
  private.rechazar_stock_negativo(); alter table dominio.existencias drop constraint existencias_cantidad_no_negativa;`

## Stock actual en vivo (F-STK-01, MSF-268)

`/stock` se actualiza solo cuando otra sesión cambia las existencias, sin pantalla nueva.

- **Publicación**: la migración `20261018190000_stock_existencias_realtime.sql` agrega `dominio.existencias` a la
  publicación `supabase_realtime` (Supabase self-hosted, sin Cloud). Es idempotente y no altera la tabla. Realtime
  aplica a cada suscriptor la RLS de la tabla, así que otra organización no recibe sus cambios (pgTAP
  `stock_realtime.test.sql`).
- **Suscripción**: el hook `apps/web/src/lib/useExistenciasRealtime.ts` escucha `postgres_changes` sobre
  `dominio.existencias` filtrado por la organización activa, agrupa ráfagas (300 ms: una tanda de avisos, un solo
  refresco) y cierra el canal al desmontar o cambiar de organización.
- **Qué se conserva al refrescar**: `list.tsx` vuelve a pedir listado y resumen con la búsqueda, el filtro de estado
  y la página actuales; la tabla no se vacía, así que el foco no se mueve.
- **Sin conexión en vivo**: si el canal falla (`CHANNEL_ERROR` / `TIMED_OUT`) o no se puede crear, queda un aviso en
  consola y el listado sigue usable por consulta normal (recargando o tras registrar un movimiento).
- **Reversión**: `alter publication supabase_realtime drop table dominio.existencias;` en una migración posterior.
  El listado vuelve a cargar solo por consulta.
- **Pruebas**: Vitest `useExistenciasRealtime.test.tsx` y `pages/stock/list.test.tsx`; E2E de dos sesiones
  `apps/web/e2e/stock-actual-vivo.e2e.ts` (requiere el stack local, ver `docs/e2e-app.md`).

## Reversión

Migraciones aditivas. Para deshacer (en una migración posterior; exportar antes los datos): `drop function
public.registrar_movimiento_stock(uuid, text, integer, uuid, text, date)` (firma de 8; la de 9 con `p_variante` la reemplaza, ver «Variantes»), los disparadores
`organizaciones_sembrar_motivos_movimiento` y `productos_crear_existencias` con sus funciones, y
`drop table dominio.movimientos_stock, dominio.motivos_movimiento, dominio.existencias`. El detalle está en el
encabezado de cada migración.

## Pruebas

pgTAP `supabase/tests/database/stock_movimientos.test.sql` (roles, aislamiento, escritura directa, motivos, actividad,
`anon`), `stock_minimo_estados.test.sql` (F-STK-05: estados en los bordes, permisos, evento, aislamiento) y `stock_sin_negativos.test.sql` (F-STK-06); Vitest en `apps/web/src/lib/stock.test.ts` y `apps/web/src/pages/stock/*.test.tsx`.
MSF-231 suma pgTAP `stock_cola_eventos.test.sql` y `stock_realtime.test.sql`, Vitest
`useExistenciasRealtime.test.tsx` y `pages/stock/list.test.tsx`, y los E2E `stock-concurrencia.e2e.ts` y
`stock-actual-vivo.e2e.ts` (requieren Supabase local; no corren en el CI público).

## Historial de movimientos (F-STK-03)

Ruta `/stock/movimientos` (pestañas «Stock actual · Movimientos»; visible con `lectura` o `edicion` en Stock,
solo lectura para todos). Migración `20261017150000_stock_historial_inmutable.sql` (aditiva; no crea tablas):

- **Inmutabilidad**: el disparador `movimientos_stock_inmutable_fila` (`BEFORE UPDATE OR DELETE`) y
  `movimientos_stock_inmutable_truncate` (`BEFORE TRUNCATE`) rechazan siempre con «Los movimientos de stock no se
  pueden modificar» (errcode `42501`), también para el propietario de la función; además se revocan
  `update`, `delete` y `truncate`. Para corregir un error se registra un movimiento nuevo (ajuste).
- **Baja de organización**: la migración `20261017150100_stock_historial_borrado_en_cascada.sql` deja pasar el
  `delete` de fila solo cuando la organización padre ya no existe (cascada de `public.organizaciones`); un `delete`
  directo sigue rechazado. Borrar `public.organizaciones` queda restringido: `authenticated` solo tiene `select` (RLS `organizaciones_select`) y únicamente `service_role` tiene `delete` (migración `20260908172920_fundacion_multitenant.sql`, líneas 264 y 276), así que un usuario de la app no puede abrir ese camino. Aditiva (reemplaza el cuerpo de la función; reversión: la definición de la migración anterior).
- **`public.listar_movimientos_stock(p_producto, p_limite = 25, p_desplazamiento = 0)`**: *security invoker* (rige la
  RLS por organización y `nivel_seccion('stock')`; `ninguno` no recibe filas). Orden `creado_en desc, id desc`, tope
  de 100 por página, columna `total` con el total del filtro y filtro opcional por producto. Devuelve nombre y SKU del
  producto (`left join`: sin acceso a Catálogo el movimiento igual aparece como «Producto no disponible»), motivo, nota,
  cantidad, diferencia, saldo y responsable. `anon` sin acceso; `authenticated` con grant explícito.
- **Pruebas**: pgTAP `supabase/tests/database/stock_historial.test.sql`; Vitest `apps/web/src/pages/stock/movimientos.test.tsx`.
- **Reversión** (migración posterior): quitar la función `public.listar_movimientos_stock(uuid, integer, integer)`, los
  disparadores (fila, truncate y sentencia `movimientos_stock_inmutable_sentencia`, que rechaza con 42501 aunque la RLS oculte las filas; deja pasar solo la cascada de organización) y las funciones `private.rechazar_*_movimiento_stock()`; el encabezado de la migración trae los comandos.

## Eventos de stock (F-STK-04, MSF-249)

Cada movimiento aceptado emite un evento `stock.actualizado` a la cola `public.cola_eventos`. Contrato, cola, reclamo y reversión en `docs/stock-eventos.md`.

## Disponibilidad del producto (F-CAT-17, MSF-335)

Catálogo deriva la etiqueta de disponibilidad (`stock` / `sin_stock`) de `dominio.existencias.cantidad` con `private.disponibilidad_producto(uuid)` y `private.productos_con_stock()`. **Contrato para MSF-292** (depósitos y reservas): al llegar, solo cambia el cuerpo de esas funciones (disponible = cantidad − reservado, sumando depósitos); consumidores, vista y filtro no cambian. Detalle en `docs/catalogo.md` («Disponibilidad del producto»).

La tienda online consume esta misma regla a través de `private.disponible_publico` (solo «Disponible» / «Sin stock», sin cantidades); al llegar depósitos y reservas solo cambia esa función. Ver [`tiendas-online.md`](./tiendas-online.md) («Disponibilidad visible»).

## Depósitos, traslados y reservas (épica MSF-292)

Spec: `specs/20261022-180000-stock-depositos-y-reservas/`. El stock pasa a ser **por depósito** y el disponible es
`cantidad − reservado`. Tres guías, una por historia:

| Guía | Historia | Contenido |
|------|----------|-----------|
| [`stock-depositos.md`](./stock-depositos.md) | F-STK-14 | Depósitos, existencias por depósito, `p_deposito` en los movimientos |
| [`stock-traslados.md`](./stock-traslados.md) | F-STK-15 | `trasladar_stock`, movimientos vinculados, motivo de sistema |
| [`stock-reservas.md`](./stock-reservas.md) | F-STK-16 | `reservar_stock` / `liberar_reserva` / `descontar_reserva` para productos «A pedido» |

Recorrido E2E de cierre (SC-008) y concurrencia mixta traslado + reserva + salida (SC-003):
`apps/web/e2e/stock-depositos-reservas.e2e.ts` (requiere el stack local, ver `docs/e2e-app.md`). Eventos:
`docs/stock-eventos.md`.

## Toma de inventario (F-STK-11, MSF-415)

Contar una categoría y corregir diferencias con ajustes (`confirmar_toma_inventario`): ver
[`stock-toma-inventario.md`](./stock-toma-inventario.md).

## Carga, exportación y avisos (épica MSF-368)

Spec: `specs/20261024-130000-stock-carga-exportacion-y-avisos/`. Cinco historias sobre el Stock ya
entregado (MSF-136/MSF-231/MSF-292) y las ventas de MSF-159; una guía por historia:

| Guía | Historia | Contenido |
|------|----------|-----------|
| [`stock-carga-excel.md`](./stock-carga-excel.md) | F-STK-07 (MSF-380) | Carga inicial y masiva por planilla (`/stock/excel`): plantilla `stock.xlsx`, vista previa fila por fila y aplicación de **solo las filas válidas** (una carga inicial por producto) |
| [`stock-exportacion.md`](./stock-exportacion.md) | F-STK-08 (MSF-388) | Botón «Exportar» en Stock actual y Movimientos: CSV con los filtros y las columnas visibles de la pantalla |
| [`stock-avisos-reposicion.md`](./stock-avisos-reposicion.md) | F-STK-09 (MSF-394) | Resumen por correo de los productos que **entraron en alerta** de reposición, sin duplicar y sin pantalla nueva |
| [`stock-faltantes.md`](./stock-faltantes.md) | F-STK-17 (MSF-405) | Pestaña «Faltantes» (`/stock/faltantes`): líneas «A pedido» de facturas confirmadas y aviso al cliente cuando el producto vuelve a tener stock |
| [`stock-mas-vendidos.md`](./stock-mas-vendidos.md) | F-STK-18 (MSF-414) | Reporte de unidades vendidas por producto en un período (`/stock/mas-vendidos`), con filtro por tienda que sigue a la empresa activa |

Guía de cierre de la épica MSF-131 (lotes e inventario): [`stock-lotes-e-inventario.md`](./stock-lotes-e-inventario.md).

## Salidas desde Service técnico (épica MSF-217)

Los repuestos de una reparación registran movimientos con `origen = 'service'` y `reparacion_id` sobre el depósito
elegido, con la misma barrera de disponible por depósito. Ver `docs/service-repuestos-stock.md`,
`docs/service-repuestos-devolucion.md` y `docs/service-repuestos-pendiente.md`.

## Listados con carga infinita e imagen del producto

Los listados de Stock siguen la regla de [`listados.md`](./listados.md): sin paginación numerada, cada tanda de 25 se suma
a lo ya mostrado (`useListadoAcumulado` + `CargaInfinita`, «Cargar más» como alternativa con teclado) y el producto lleva
su imagen principal como miniatura con zoom (`MiniaturaProducto`). La capa de datos de cada pantalla no cambió: sigue
pidiendo «la página N». Contador, filtros, orden y exportaciones (que usan los filtros, no la tanda visible) se conservan.

| Pantalla | Reinicia a la tanda 1 cuando cambia | Miniatura |
|---|---|---|
| Stock actual (`/stock`) | búsqueda, estado, depósito; un aviso en vivo o un movimiento nuevo recargan desde la tanda 1 (las cifras por depósito se acumulan por tanda) | sí |
| Movimientos (`/stock/movimientos`) | filtro de producto | sí |
| Faltantes (`/stock/faltantes`) | empresa/organización; tras avisar se recarga desde la tanda 1; «seleccionar todos» abarca las filas cargadas | sí (la vista `faltantes_listado` ya exponía `producto_id`) |
| Más vendidos (`/stock/mas-vendidos`) | tienda, organización y período | sí |
| Historial de ingresos | fechas, proveedor, empresa, producto, operador; un ingreso nuevo o una anulación recargan desde la tanda 1 | sí |
| Archivo anterior al sistema | sin filtros | no aplica: el archivo guarda el producto como texto, sin `producto_id` |
| Toma de inventario | no pagina (carga la categoría completa, con tope) | sí |

`HistorialLotes` («Ver más» por cursor) y el detalle de movimientos de un lote (solo nombre y SKU) quedan como estaban.

## Enlaces desde Inicio (MSF-820)

La lista de Stock lee `?filtro=sin_stock|stock_bajo` y `?deposito=<uuid>` al abrir (valores fuera de esa lista se ignoran y un depósito inexistente o inactivo vuelve a «todos»), para que los indicadores del tablero de Inicio lleven al listado ya filtrado. Detalle y diferencias de cálculo entre el indicador y la lista en [`inicio-y-alertas.md`](./inicio-y-alertas.md).

## Órdenes de compra a proveedores (F-PRV-09, MSF-454; orden rápida F-PRV-10, MSF-1102)

Pestaña «Órdenes de compra» (`/stock/ordenes-compra`): el pedido de mercadería que la organización le
hace a un proveedor. Se arma en segundos: el proveedor es opcional («Sin definir», se completa después desde el detalle),
cualquier producto activo se puede agregar (buscador por SKU o nombre) y «Sumar los que están por faltar» trae los productos en
alerta con su cantidad sugerida. Cada orden lleva un número correlativo y quién la pidió («Pedido por»). El listado carga por
tandas con «Cargar más». Estados `emitida` / `recibida` / `anulada`; recibir no mueve stock (la mercadería entra por «Ingreso de
mercadería»). Guía: [`ordenes-compra.md`](./ordenes-compra.md).

## Textos de Movimientos y Faltantes

La nota de un movimiento de una reserva «A pedido» muestra el número del comprobante («Reserva FAC-0005») en lugar de su referencia interna: `public.listar_movimientos_stock` lo busca con los permisos de quien consulta y en la misma organización (MSF-621, migración `20270507290000`; la referencia se reconoce sin distinguir mayúsculas y aunque tenga una letra acentuada pegada antes, igual que en la pantalla; la base usa una clase de caracteres explícita para no depender del idioma de la base; una referencia pegada a una letra ASCII, un dígito o un guion bajo, como en `precomprobante:`, no se reemplaza, y una letra acentuada u otro carácter no ASCII delante cuenta como separador). Si la persona no ve el comprobante o ya no existe, la pantalla muestra «el comprobante». La función pagina primero y cruza solo las filas de la página. Medición del autor (pg15 descartable, máquina cargada): una página de 25 sobre 50.000 movimientos tardó entre 109 y 189 ms como `authenticated` (con RLS). Para reproducirla, correr `supabase/tests/perf/movimientos_nota_comprobante.perf.sql`; el encabezado del script describe las variantes y lo observado. La ayuda de Faltantes dice que se cierra al entregar el pedido o al liberar la reserva; ingresar mercadería no lo cierra solo.

## Toma de inventario: depósito, «Sin categoría» y rol Depósito (lote 34)

- La pestaña muestra el **depósito** sobre el que opera (el principal, solo lectura): la RPC `confirmar_toma_inventario` ajusta siempre el depósito por defecto. Elegir otro depósito necesita un parámetro nuevo en la RPC (pendiente del lote de SQL).
- El selector ofrece **«Sin categoría»**: los productos activos sin categoría (`categoria_id is null`).
- El rol **Depósito** (edita Stock, sin la sección `categorias`) ve las categorías en el selector gracias a la política de lectura adicional en `dominio.categorias` que trae el PR #1136 (lote 32, dependencia de base); este lote no toca SQL.

## Ancho de la tabla (MSF-1144)

A 1280 px y 1440 px la tabla no se desplaza en horizontal: celdas del tema con 10 px laterales y encabezados que bajan de renglón, acciones de fila con `flexWrap`, textos largos con `overflowWrap: 'anywhere'` y, donde hacen falta, `compacta` de `ContenidoAdaptable` (6 px). No se quitó ninguna columna, dato ni acción. Lo verifica `apps/web/e2e/ancho-pantallas.e2e.ts`; criterios en `docs/sistema-de-diseno.md`.
