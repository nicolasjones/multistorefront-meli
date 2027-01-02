---
owner: producto
sources:
  - specs/20261021-183246-ingreso-de-mercaderia-por-proveedor
  - supabase/migrations/20270715000000_ingreso_desde_orden.sql
  - supabase/migrations/20270718000000_ingreso_excel.sql
  - apps/web/src/lib/planillaIngreso.ts
  - apps/web/src/components/stock/IngresoMercaderiaForm.tsx
---

# Ingreso de mercadería por proveedor

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [versión técnica](tecnico/ingreso-de-mercaderia.md) · [guía de uso](producto/ingreso-de-mercaderia.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Épica MSF-219. Al terminar, el depósito registra la mercadería que llega de cada
proveedor, el stock del depósito único sube de forma atómica y queda un historial
con fecha, producto, cantidad, operador y proveedor.

## Alcance de esta entrega

- **F-PRV-04 (MSF-383)**: registrar un ingreso con empresa, proveedor, fecha,
  comprobante opcional y N líneas (producto, cantidad, costo unitario USD).
- **F-PRV-05 (MSF-393)**: historial paginado; los filtros completos y la
  anulación llegan con su historia.
- **F-PRV-06 (MSF-404)**: anulación con motivo, reversión atómica del stock y
  trazabilidad de la salida.

## Pantalla

- Ruta `/stock/ingresos`, dentro del ítem **Stock**, pestaña «Ingreso de
  mercadería».
- Formulario «Nuevo ingreso» y «Últimos ingresos» debajo, como el prototipo.
- Con Stock en solo lectura se ve el historial y se oculta el formulario.
- El selector de depósito y la separación Local/Depósito del prototipo **no
  aplican** al stock único de MSF-136: «Destino» se muestra como «Depósito
  principal». Los depósitos llegan con MSF-292.

## Modelo de datos

| Tabla | Qué guarda | Escritura |
|---|---|---|
| `dominio.ingresos_mercaderia` | empresa, proveedor, fecha, comprobante, estado (`registrado` / `anulado`), datos de anulación, actor, `clave_idempotencia` | Solo `public.registrar_ingreso_mercaderia` (security definer). |
| `dominio.ingresos_mercaderia_lineas` | producto, cantidad, costo unitario USD, vínculo al movimiento de entrada y al de anulación | Solo la RPC. |
| `dominio.movimientos_stock` | entrada por línea con motivo «Compra a proveedor»; salida al anular | Solo `public.registrar_movimiento_stock` (MSF-136). |
| `dominio.producto_costos` | costo del producto cuando se marca «Actualizar el costo…» | Solo la RPC, con `rentabilidad` en edición. |

Las tablas nuevas tienen RLS de solo lectura para `authenticated` con
`nivel_seccion('stock')` en `lectura` o `edicion`; `anon` no tiene privilegios y
no hay políticas de escritura directa.

## RPC

### `public.registrar_ingreso_mercaderia(...)`

Parámetros: `p_empresa`, `p_proveedor`, `p_fecha`, `p_comprobante`, `p_lineas`
(JSON con `producto_id`, `cantidad`, `costo_unitario_usd`), `p_actualizar_costo`
y `p_clave_idempotencia`.

- Exige `nivel_seccion('stock') = 'edicion'` y una empresa accesible y activa.
- Valida proveedor activo, productos activos de la organización, fecha no futura,
  cantidades enteras > 0, costos ≥ 0 con hasta dos decimales y sin productos
  repetidos (hasta 100 líneas).
- Por cada línea llama a `registrar_movimiento_stock` con tipo `entrada` y motivo
  «Compra a proveedor», y vincula el movimiento.
- Con `p_actualizar_costo = true` exige `rentabilidad` en edición y actualiza
  `dominio.producto_costos.costo`; no toca el precio de lista.
- Todo ocurre en una transacción: si una línea falla, no queda cabecera, línea,
  movimiento, costo ni evento.
- Registra `ingreso.registrado` en la actividad, sin importes.

**Idempotencia**: `(organizacion_id, clave_idempotencia)` es única. El cliente
genera la clave; un reintento con la misma clave devuelve el ingreso existente
sin volver a mover stock.

### `public.anular_ingreso_mercaderia(p_ingreso, p_motivo)`

- Exige `stock` en edición y un motivo de 3 a 500 caracteres.
- Bloquea la cabecera (`for update`), rechaza un ingreso ya anulado y crea una
  `salida` por línea con el motivo «Anulación de ingreso de mercadería».
- Si alguna línea no tiene stock suficiente, **no anula nada** (la RPC de stock
  falla y toda la transacción se revierte).
- Marca la cabecera `anulado` con actor y fecha, vincula los movimientos de
  anulación y registra `ingreso.anulado`.
- Dos anulaciones concurrentes se serializan con el bloqueo de la cabecera.

### `public.listar_ingresos_mercaderia(...)`

`security invoker` (RLS): una fila por producto con fecha, producto/SKU,
cantidad, costo, destino, empresa, proveedor, operador, estado y el total del
conjunto filtrado. Pagina en el servidor (25 por defecto, tope 100) y acepta
filtros por fechas, proveedor, empresa, producto y operador.

Número de fila del archivo de ingresos: `previsualizar_lote_archivo_ingresos` y
`aplicar_lote_archivo_ingresos` exigen un entero positivo (`^[1-9]\d{0,8}$`); la
fila `0`, los ceros a la izquierda, los decimales y los valores fuera de rango
se rechazan con `22023`.

## Ingreso desde una orden de compra (F-PRV-11, MSF-1103)

Spec: `specs/MSF-1101-compras-y-reposicion/` (historia US2). Migración `20270715000000_ingreso_desde_orden.sql`. Guía de uso en
[Registrar un ingreso](producto/ingreso-de-mercaderia.md); las órdenes en [Órdenes de compra](ordenes-compra.md).

**Qué hace.** «Nuevo ingreso» ofrece **Traer de una orden…** con las órdenes `emitida` de las empresas accesibles («Orden 14 ·
pedida por Emilse»). Al elegir una se cargan sus productos y cantidades (se pueden corregir, quitar y sumar), con el aviso
«Cargamos los productos de la orden N. Revisá las cantidades que llegaron.»; si la orden tiene proveedor, el del ingreso se precarga
(se puede cambiar: el ingreso manda). **Registrar ingreso** con la orden cargada registra el ingreso por el camino de siempre y, en la
**misma transacción**, deja la orden `recibida` con la fecha del ingreso y vincula `orden_compra_id`; la confirmación agrega
«Orden N recibida». Quitar la orden (opción vacía) la desvincula y conserva las líneas; «Limpiar» vacía todo. **Aviso «Llegó tu pedido»
(MSF-1104):** al recibirse la orden, `private.recibir_orden_compra` encola el aviso a «Pedido por» (ver `docs/ordenes-compra.md`); si se
encoló, la confirmación agrega «· le avisamos a <nombre> que llegó su pedido». El formulario lo sabe llamando después del registro a
`public.persona_avisada_orden_compra(p_orden)` (`lib/ordenesIngreso.ts`), que devuelve el nombre de la persona avisada o `null`: así
no cambia el retorno de `registrar_ingreso_mercaderia`. Si la consulta falla, el mensaje queda en «Orden N recibida».

**Datos.** `dominio.ingresos_mercaderia.orden_compra_id uuid` (nullable) con FK compuesta `(orden_compra_id, organizacion_id)` a
`dominio.ordenes_compra` (`deferrable initially deferred`: la baja de una organización borra ambas en cascada) y un índice único
`ingresos_mercaderia_orden_compra_uq`: **una orden se recibe una sola vez**. Sale en la exportación total.

**RPC.**

| RPC | Qué hace |
|---|---|
| `registrar_ingreso_mercaderia(..., p_deposito, p_orden_compra)` | Reemplaza la firma de 9 parámetros (que se borra; no quedan sobrecargas) sumando `p_orden_compra uuid default null`. Sin orden, el cuerpo es el de siempre. Con orden: bloquea la fila (`for update`), exige que sea de la organización de la sesión y de una empresa accesible (`42501` si no; no revela si existe), `emitida` (`22023` «La orden N ya no está pendiente de recibir…») y una fecha de ingreso no anterior a la de la orden («La fecha del ingreso no puede ser anterior a la de la orden N (dd/mm)»). El proveedor del ingreso se valida (activo y de la organización) antes de tocar la orden. Los disparadores de stock y de faltantes (MSF-270) no cambian: las líneas se insertan igual. «A nombre de» es independiente de la empresa de la orden. |
| `private.recibir_orden_compra(p_orden, p_fecha, p_actor, p_proveedor)` | **Única transición a `recibida`** (sin grant a `authenticated`). Bloquea la orden, exige `emitida` y empresa accesible, valida fecha (no futura ni anterior a la de la orden) y proveedor (si viene, activo y de la organización), deja `estado = 'recibida'`, `fecha_recepcion` y `proveedor_id = coalesce(proveedor_id, p_proveedor)` (una orden sin proveedor toma el del ingreso; **uno ya definido no se pisa**) y registra `orden_compra.recibida`. Un error revierte también el ingreso. `cambiar_estado_orden_compra(..., 'recibida')` la reutiliza pasando `null` de proveedor. |
| `listar_ordenes_para_ingreso(p_empresa)` | Las 100 órdenes emitidas más recientes de las accesibles (número, fecha, empresa, proveedor o nulo, pedido por, cantidad de líneas) y `total`, con cuántas hay en total: si hay más de 100 el formulario avisa «Mostramos las 100 más recientes de N órdenes». Solo lectura, sin costos; exige edición en Stock. |
| `lineas_orden_para_ingreso(p_orden)` | `jsonb` con la orden y sus líneas de productos **activos** (producto, SKU, nombre, cantidad pedida) y, aparte, `omitidos` (inactivos, que no pasan al ingreso). El `proveedor_id` solo viene si el proveedor de la orden está activo; con uno inactivo llega `null` y `proveedor_inactivo = true`, y el formulario avisa «El proveedor de la orden está inactivo: elegí otro.». `42501` si la orden no es visible, `22023` si ya no está emitida. Sin costos. |
| `detalle_orden_compra`, `listar_ingresos_mercaderia` | Enlazan orden e ingreso: `ingreso_id` e `ingreso_fecha` en el detalle de la orden (el listado de órdenes no los trae); `orden_compra_id` y `orden_numero` en el historial. |

**Decisión: empresa y proveedor del ingreso no se fuerzan a los de la orden.** El ingreso puede ir «a nombre de» una empresa
distinta de la de la orden y con un proveedor distinto del de la orden: ambos son de la misma organización y accesibles a quien
registra, y el ingreso solo cierra la orden y queda vinculado a ella (la orden conserva su proveedor; si no tenía, toma el del
ingreso). La pantalla precarga el proveedor de la orden, salvo que esté inactivo. La RPC no cruza esos datos a propósito.

**Doble recepción.** Un ingreso y «Marcar como recibida» sobre la misma orden se serializan con el bloqueo de la fila: el segundo espera y
después la ve `recibida` (mensaje claro, sin stock movido). Si algo saltea la función, el índice único es la red (`23505`; la función lo
traduce a «La orden N ya tiene un ingreso registrado»). Anular el ingreso **no reabre** la orden (límite conocido, decisión 6 de la épica).

**Empresa activa (Principio VIII).** El selector pide las órdenes de la **empresa activa** (con «Todas mis empresas», las de todas las
accesibles). Al cambiar de empresa la lista se vuelve a pedir y una orden ya cargada se **descarta con aviso** junto con los productos y
el proveedor que vinieron de ella; una orden que llega cuando la empresa ya cambió no se carga. Nunca se registra con la orden de la empresa
anterior. Tests: `IngresoMercaderiaForm.empresa.test.tsx`.

**Enlaces.** «Últimos ingresos» muestra «Orden N» bajo el proveedor, enlazado a `/stock/ordenes-compra?orden=<id>` (abre el detalle);
el detalle de una orden recibida por un ingreso muestra «ingreso del dd/mm/aaaa» enlazado a `/stock/ingresos`.

**Pruebas.** pgTAP `supabase/tests/database/ingreso_desde_orden.test.sql`; Vitest `IngresoMercaderiaForm.orden.test.tsx`,
`IngresoMercaderiaForm.empresa.test.tsx`, `HistorialIngresos.test.tsx`, `ordenes-compra.test.tsx`; E2E `e2e/ingreso-desde-orden.e2e.ts`.

**Reversión** (migración posterior): `drop function` de la firma de 10 parámetros y recrear la de 9 de `20270701000000`; restaurar
`cambiar_estado_orden_compra`, `detalle_orden_compra` y `listar_ingresos_mercaderia`; quitar
`listar_ordenes_para_ingreso`, `lineas_orden_para_ingreso`, `private.recibir_orden_compra` y la fila de exportación; la columna
`orden_compra_id` puede quedar sin uso.

### Ingreso por Excel (F-STK-22, MSF-1105)

**Qué hace.** **Subir Excel** (junto a «Traer de una orden…») acepta un `.xlsx` con las columnas `sku` y `cantidad` (plantilla
`ingreso.xlsx`, «Descargar plantilla»: solo los dos encabezados, sin fórmulas). Las filas reconocidas **reemplazan las líneas del
formulario** y se avisa «Cargamos N productos del Excel. M filas no se reconocieron: SKU …», con el motivo de cada una debajo
(«SKU vacío», «SKU repetido», «SKU no existe», «Producto inactivo», «Cantidad inválida»). **No se registra nada**: el stock sube
recién con «Registrar ingreso», por `registrar_ingreso_mercaderia` (MSF-270 sigue marcando «Para avisar»). Sin ninguna fila válida,
o con un archivo rechazado (no `.xlsx`, vacío, sin encabezados, de más de 2 MB o de más de 500 filas), el formulario no se toca y se
explica por qué. **Excel y orden se excluyen** (RF-STK-22-6): subir un Excel suelta la orden cargada (y el proveedor que vino de ella) y
traer una orden reemplaza lo del Excel. El ingreso admite hasta 100 productos (`registrar_ingreso_mercaderia`): si el Excel trae más de
100 válidos se cargan los primeros 100 y el aviso dice cuántos quedaron (se suben en otro ingreso; decisión 20 de la épica).

**Lectura del archivo (navegador).** `lib/planillaIngreso.ts` (`leerPlanillaIngreso`, función pura con test) reutiliza `leerPlanilla` de
`lib/cargaStock.ts` con topes propios: extensión `.xlsx`, **2 MB** comprimido, 500 filas (las en blanco se ignoran) y encabezados
`sku`/`cantidad` (sin distinguir mayúsculas; `motivo` se ignora). **Antes de descomprimir** se revisa el directorio del zip con `fflate`
(`filter` sin extraer nada): más de 20 MB declarados o 200 entradas se rechazan («.xlsx muy comprimido»). Un SKU numérico se lee como
texto recortado (espacios, ceros a la izquierda intactos). El `sku` de una fila rechazada se muestra siempre como texto plano.

**RPC.** `public.resolver_skus_ingreso(p_filas jsonb)` (migración `20270718000000_ingreso_excel.sql`): `[{fila, sku, cantidad}]` →
`{validas: [{fila, producto_id, sku, nombre, cantidad}], rechazadas: [{fila, sku, motivo}]}`. Solo lectura; `security definer`,
`search_path = ''`, organización de la sesión, Stock en `edicion` (`42501` si no). El **servidor** valida que `p_filas` sea un arreglo,
el tope de 500 filas, que cada fila sea un objeto, los tipos de `sku` (texto) y `cantidad` (número o texto) y su largo (`sku` hasta 100
caracteres, `cantidad` hasta 20), con `22023` y antes de procesar nada; una fila más larga hace fallar la lista entera. Por eso el
navegador (`resolverSkusIngreso`) no envía un SKU de más de 100 caracteres (lo informa como «SKU no existe», con el SKU recortado a
100; no participa de la detección de repetidos) y cambia una cantidad de más de 20 por un valor inválido de un carácter, de modo que el
servidor aplique su orden de motivos (SKU vacío, SKU repetido, SKU no existe, producto inactivo y, al final, cantidad inválida). Compara el SKU
recortado y sin distinguir mayúsculas contra el catálogo de la organización (otra organización no resuelve). Un SKU repetido en la
planilla se rechaza desde la segunda aparición; la cantidad es un entero de 1 a 999.999. `revoke ... from public, anon` y
`grant execute ... to authenticated`. Reversión: `drop function public.resolver_skus_ingreso(jsonb);`.

**Empresa activa (Principio VIII).** Las líneas del Excel no pertenecen a una empresa: al cambiar la empresa activa **no se descartan**
(ni su aviso); «Compra a nombre de» se reencuadra como siempre y la lista de órdenes se vuelve a pedir. Tests:
`IngresoMercaderiaForm.excel.test.tsx`.

**Pruebas.** pgTAP `supabase/tests/database/ingreso_excel.test.sql`; Vitest `lib/planillaIngreso.test.ts` (incluye un `.xlsx` muy
comprimido) e `IngresoMercaderiaForm.excel.test.tsx`; E2E `e2e/ingreso-excel.e2e.ts`.

## Permisos

| Acción | Requisito |
|---|---|
| Ver el historial | `stock` en `lectura` o `edicion` |
| Registrar un ingreso (también desde una orden o un Excel) | `stock` en `edicion` |
| Actualizar el costo del producto | además, `rentabilidad` en `edicion` |
| Anular (F-PRV-06) | `stock` en `edicion` |

La UI oculta lo que el rol no puede hacer; la base lo vuelve a validar.

## Pruebas

- pgTAP `ingresos_mercaderia_base.test.sql` (esquema, RLS, privilegios, motivo).
- pgTAP `ingresos_mercaderia_registrar.test.sql` (stock atómico, costo por
  permiso, idempotencia, rechazos, aislamiento, `anon`).
- pgTAP `ingresos_mercaderia_historial.test.sql` (orden, total, filtros,
  paginación, detalle, operadores, `anon`).
- pgTAP `ingresos_mercaderia_anular.test.sql` (reversión, motivo, doble
  anulación, stock insuficiente, permisos y aislamiento).
- Vitest de `lib/ingresos`, `useRegistrarIngreso` e `IngresoMercaderiaForm`.

## Archivo anterior al sistema (F-MIG-03, MSF-330)

Segunda pestaña de Stock › Ingreso de mercadería: el historial de ingresos del panel
anterior, como archivo de **solo consulta** (no dibujada en el prototipo; usa la tabla del
historial con Fecha, Producto, Cantidad, Proveedor y Operador, paginada en servidor).

- **Tabla** `dominio.archivo_ingresos_mercaderia` (esquema `dominio`: historial del negocio).
  Producto, proveedor y operador son **texto** (los ~19 operadores históricos no son usuarios).
  Único por `(organizacion_id, id_externo)`: reimportar actualiza, no duplica.
- **Solo lectura:** RLS con `select` por organización (`stock` en `lectura`/`edicion`); sin
  insert/update/delete para `authenticated` ni acceso para `anon`. Escribe únicamente la RPC
  `aplicar_lote_archivo_ingresos` (Administrador), desde el asistente en
  `/migracion/importar/ingresos_archivo` (`previsualizar_lote_archivo_ingresos` solo lee).
- **No toca stock** ni `dominio.ingresos_mercaderia`: sin FK a productos, proveedores ni
  depósitos; el stock inicial entra por la carga inicial de Stock (F-STK-07).
- **Empresa activa (Principio VIII):** el archivo es de la organización (el panel anterior no
  tenía empresas); la pestaña lo dice y no filtra ni recarga al cambiar de empresa.
- **Plantilla CSV** `ingresos-anteriores.csv`: Identificador del panel actual, Fecha
  (`AAAA-MM-DD` o `DD/MM/AAAA`), Producto, Cantidad (entero), Proveedor, Operador.
- **Confirmación abierta (FR-035):** falta confirmar que el panel actual **exporta ingresos a
  CSV/Excel** (para clientes ya está confirmado). Si no exporta, la carga depende de otra vía.
- **Reimportar no borra valores:** si `proveedor` u `operador` vienen vacíos en una reimportación, se conserva el valor anterior (`coalesce`); para vaciarlos hay que corregirlos con un valor explícito.
- **Identificador repetido:** la vista previa marca como error el `id_externo` repetido dentro del mismo lote (gana la primera fila válida), igual que el aplicado; entre lotes distintos solo el aplicado lo detecta.
- **Pruebas:** pgTAP `archivo_ingresos.test.sql` (escritura directa rechazada, `anon`, rol,
  aislamiento, idempotencia, stock e ingresos intactos); Vitest `ArchivoIngresos`,
  entidad `ingresos` y guarda de fixtures sintéticas.
- **Reversión** (migración posterior, exportando antes los datos): `drop function
  public.previsualizar_lote_archivo_ingresos(jsonb), public.aplicar_lote_archivo_ingresos(uuid,
  integer, jsonb), private.clasificar_fila_archivo_ingreso(uuid, jsonb),
  private.validar_fila_archivo_ingreso(jsonb), private.fecha_archivo_ingreso(text);` y
  `drop table dominio.archivo_ingresos_mercaderia;`.

## Selectores de proveedor y producto (MSF-693)

Los selectores de «Nuevo ingreso» y los filtros Proveedor/Producto del historial buscan en el
servidor (`hooks/useBuscadorCatalogo`):

- **Búsqueda en servidor:** al desplegar la lista traen los primeros 500 por nombre; al escribir,
  consultan con `ilike` (razón social del proveedor; nombre o SKU del producto) con 250 ms de
  espera. El texto se sanea antes de armar el filtro (`hooks/useBuscadorCatalogo.ts`): se acota el
  largo, se quitan los caracteres que separan o agrupan condiciones de PostgREST (`,` `(` `)`
  `"` `\`) y el comodín `*`, y se escapan los comodines de LIKE (`%` `_`), igual que en el listado
  de productos. La última búsqueda gana: una respuesta vieja no pisa a la vigente.
- **Aviso de truncado:** se pide una fila de más para detectar el corte. Si hay más de 500
  coincidencias se muestra «Hay más de 500 productos: escribí para buscar el que necesitás.» y el
  aviso sigue visible después de elegir (no lo tapa el texto del producto elegido).
- **Filtro de tiendas del historial:** trae hasta 500 tiendas (se pide una de más para detectar el corte). Si hay más,
  muestra «Se muestran las primeras 500 tiendas; hay más.» bajo las píldoras, para que nadie crea que la lista está completa.
- **Lo elegido se conserva:** el proveedor o producto elegido se guarda aparte de la lista
  visible, así sigue en el campo aunque cambie la búsqueda o el registro no esté en la página
  actual. Al elegir se vuelve a la lista completa.
- **Errores:** si la consulta falla, el campo lo dice («No pudimos buscar productos. Probá de
  nuevo.») y el formulario sigue operativo.

Sin migración: aplican la RLS existente de `dominio.proveedores` y `dominio.productos` (la
organización la resuelve la RLS; la búsqueda no cambia los permisos).

## Reversión

Migraciones posteriores, exportando antes los datos:

```sql
drop function public.anular_ingreso_mercaderia(uuid, text);
drop function public.operadores_ingresos_mercaderia();
drop function public.detalle_ingreso_mercaderia(uuid);
drop function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer);
drop function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid);
drop table dominio.ingresos_mercaderia_lineas;
drop table dominio.ingresos_mercaderia;
-- restaurar private.sembrar_motivos_movimiento y borrar el motivo de anulación
```

## Costo opcional y evolución del costo (F-PRV-07, MSF-448)

- **Costo opcional por línea.** `dominio.ingresos_mercaderia_lineas.costo_unitario_usd` admite `NULL`
  (migración `20270205110205_costo_ingreso_opcional.sql`). `registrar_ingreso_mercaderia` (misma firma)
  acepta líneas sin costo —clave ausente o `null`— y las guarda con costo nulo, **no cero**. Con
  `p_actualizar_costo`, una línea sin costo no toca el costo del producto. El formulario deja el campo
  «Costo unit. USD» vacío sin error; un costo mal escrito (más de dos decimales) sigue rechazándose.
- **Evolución del costo.** `public.historial_costos_producto(p_producto_id, p_proveedor_id default null)`
  (`20270205110206_historial_costos_producto.sql`, `security definer`, solo lectura): una fila por línea de
  ingreso **registrado** (no anulado) **con costo**, con proveedor, fecha, comprobante y costo, ordenada por
  fecha. Exige lectura/edición en **Rentabilidad y Proveedores** (no depende de Stock), toma la organización de
  la sesión y respeta las empresas accesibles. `anon` sin acceso. No crea tablas (esquema: función en `public`).
- **UI.** En la ficha del proveedor, cada producto ofrece «Evolución del costo» (solo con ambos permisos):
  `DialogoEvolucionCosto` muestra una serie por proveedor (todas las que vendieron el producto, para comparar)
  con fecha, comprobante y USD; estados de carga, vacío, error y sin permiso. Empresa activa (Principio VIII):
  no aplica, la ficha del proveedor no se filtra por la empresa de la barra superior; los datos se acotan a las
  empresas accesibles del usuario en la base.
- **Decisión pendiente (spec, decisión abierta 1).** Se relajó la columna existente en vez de agregar otra; falta
  el OK de Nicolás.
- **Reversión** (migración posterior): restaurar la versión de `registrar_ingreso_mercaderia` de `20261021180100`,
  `drop function public.historial_costos_producto(uuid, uuid);` y
  `alter table dominio.ingresos_mercaderia_lineas alter column costo_unitario_usd set not null;` solo si no
  quedan filas con costo nulo.
