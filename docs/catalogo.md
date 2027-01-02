---
owner: producto
sources:
  - specs/20261017-120000-catalogo-alta-y-edicion
  - specs/20261020-120000-catalogo-listado-y-categorias
  - specs/20261022-120000-precios-e-iva
  - specs/20261103-100000-catalogo-productividad
  - specs/20270125-100000-catalogo-compatibilidad-y-planillas
  - specs/20270125-100000-catalogo-variantes
  - apps/web/src/pages/productos/list.tsx
  - apps/web/src/pages/productos/create.tsx
  - apps/web/src/pages/productos/edit.tsx
  - apps/web/src/components/productos/ProveedoresDelProducto.tsx
  - supabase/migrations/20270512000100_productos_proveedores.sql
  - apps/web/src/components/productos/DialogoProducto.tsx
  - apps/web/src/lib/productosListado.ts
  - apps/web/src/lib/productos.ts
  - apps/web/e2e/productos-variantes.e2e.ts
  - apps/web/e2e/productos-relacionados.e2e.ts
  - supabase/tests/database/catalogo_edicion_masiva.test.sql
revisada: 2026-11-29
---

# Catálogo de productos

> **Precio calculado (MSF-1074):** el precio de lista de un producto puede calcularse desde el costo y el margen; ver [`precio-calculado.md`](./precio-calculado.md). Un producto calculado no acepta otro precio desde la ficha ni desde la importación.

Spec: `specs/20261017-120000-catalogo-alta-y-edicion/` (épica MSF-456). Cubre alta (F-CAT-02), SKU único (F-CAT-03),
edición (F-CAT-04), imágenes (F-CAT-05) y estado activo/inactivo (F-CAT-06); y la épica MSF-160
(`specs/20261020-120000-catalogo-listado-y-categorias/`): listado (F-CAT-01), empresas que venden el producto (F-CAT-07) y
categorías (F-CAT-08). Permisos: `docs/permisos-por-rol.md`;
aislamiento: `docs/aislamiento-por-organizacion.md`; eventos: `docs/actividad.md`.

## Alcance y seguimiento

- Categoría y listado real se entregaron en MSF-160 (secciones «Listado», «Empresas» y «Categorías» más abajo). Fuera de
  alcance: proveedor (MSF-205). El código de barras se entregó como seguimiento (MSF-529); ver también `docs/proveedores.md`.
- Importación y exportación CSV (F-CAT-10/11, épica MSF-202): `docs/catalogo-importacion.md` y
  `docs/catalogo-exportacion.md`. Los hallazgos de código de la revisión independiente de la épica están resueltos (imágenes
  pendientes que el reintento recupera, errores transitorios con tope de intentos, topes por celda, limpieza de
  temporales, seguimiento en la URL, aviso de conexión faltante, exportación con cursor y tope de 50.000). Lo que
  queda a propósito: el borrado de temporales es de mejor esfuerzo y la conexión `importar-productos` la crea un
  Administrador (ver el «Seguimiento pendiente» de `docs/catalogo-importacion.md`).
- El E2E de punta a punta «crear, editar, subir fotos y desactivar» queda pendiente de fixtures por rol: ver
  `docs/e2e-app.md`. Mientras tanto lo cubren pgTAP (`catalogo_*`) y Vitest (`pages/productos`, `lib/productos*`).

## Modelo (esquema `dominio`, Principio VII)

| Tabla | Contenido | RLS |
|---|---|---|
| `dominio.productos` | nombre, SKU, descripción, «Compatible con» (`text[]`), moneda (`USD`/`ARS`), precio de lista sin IVA, `activo` | `organizacion_id = private.organizacion_id()`; select con `lectura`/`edicion` en `productos`; insert/update con `edicion`; **sin DELETE** (se desactiva, no se borra) |
| `dominio.producto_costos` | costo, separado para restringirlo por fila | select con `lectura`/`edicion` en `rentabilidad`; insert/update con `edicion` en `rentabilidad`; sin DELETE |

- Ambas son entidades del negocio del producto → `dominio`. `rls_en_toda_tabla` las recorre.
- Grants por columna: el llamador no fija `creado_en`/`updated_at` ni cambia `organizacion_id`; `anon` no tiene
  privilegios. La FK compuesta `(producto_id, organizacion_id)` impide un costo apuntando a otra organización.
- La base normaliza al escribir (`private.normalizar_producto`): nombre recortado y no vacío, SKU recortado,
  «Compatible con» sin vacíos ni repetidos.

## Alta (`public.crear_producto`)

RPC `security invoker` (rige RLS): exige `edicion` en `productos`; el costo exige `edicion` en `rentabilidad`
(Operador: error `42501`, y 0 filas de `producto_costos` en lectura). Valida moneda, precio `> 0` con hasta
2 decimales y nombre. **No recibe stock** ni organización (sale de la sesión). `grant ... to authenticated`,
`revoke ... from public, anon`. Importes: hasta 12 enteros y 2 decimales (`numeric(14,2)`; el formulario lo valida y
`22003` se mapea a un mensaje claro). Cada valor de «Compatible con» admite hasta 100 caracteres: el trigger
`normalizar_producto` rechaza con `22023` en vez de descartar en silencio.

## Edición (F-CAT-04, migración `20261017120400`)

RPC `public.actualizar_producto(p_id, p_actualizado_en, nombre, descripcion, sku, compatible_con, moneda, precio, costo)`
(F-PRV-03 suma `p_proveedor_id`, `p_codigo_proveedor` y `p_cambiar_proveedor`, ver `docs/proveedores.md`),
`security invoker` (rige RLS): exige `edicion` en `productos`; el costo exige `edicion` en `rentabilidad`
(Operador: `42501`). **Bloqueo optimista**: `p_actualizado_en` es el `updated_at` leído al abrir la ficha; si la
fila cambió se rechaza como conflicto de edición (la pantalla avisa, conserva lo escrito y ofrece recargar) y como «no existe» si el
producto no existe o es de otra organización (códigos en [errores de negocio](errores-negocio-postgrest.md)). `p_costo` nulo = no tocar el costo (no hay baja de costo todavía).
El disparador `productos_updated_at_real` hace que `updated_at` solo avance ante cambios reales (o de costo), y
`producto.editado` se registra solo en ese caso, sin costo. Ruta `/productos/:id/edit` con guard de sección; con
solo lectura se ve la ficha sin guardar y con lectura en Rentabilidad el costo se ve deshabilitado. La entrada
desde una grilla llega con F-CAT-06.

Reversión (migración posterior): `drop trigger productos_registrar_actividad_edicion`, `drop trigger
productos_updated_at_real`, `drop function private.registrar_actividad_producto_editado()`,
`drop function private.conservar_updated_at_producto()`, `drop function public.actualizar_producto(...)`.

## Pantalla

- Menú **Catálogo → Productos** (`/productos`, ícono Inventory2, sección `productos`, audiencia organización).
  `/productos` es el listado con búsqueda, filtros, orden y paginación en servidor (ver «Listado»); los productos
  inactivos se listan con la etiqueta «Inactivo». Con permiso de edición suma «Nuevo producto», «Editar» y Activar/Desactivar
  por fila; con solo lectura no hay acciones. El alta, la ficha y la grilla se descargan bajo demanda (`lazy`). «Nuevo producto» y «Editar» abren el formulario en un popup (`components/productos/DialogoProducto.tsx`, que reutiliza `AltaProducto` y `EdicionProducto`): no se cierra con Esc ni al hacer clic afuera, se sale con «Cancelar» (pide confirmar si hay datos) o «Cerrar» ya guardado, y el listado se recarga desde el principio; las rutas `/productos/create` y `/productos/:id/edit` siguen existiendo (`App.tsx`).
- Formulario: aviso «Faltan datos obligatorios», diálogo «Descartar cambios», bloque «Precio y costo» (ver
  «Precio y costo en pesos o dólares» más abajo), ayuda del SKU «Se genera solo si lo dejás vacío», costo solo con edición en
  Rentabilidad. Sin stock inicial.
- Diferencias con el prototipo: sin variantes, relacionados, escalas, video ni
  categoría (la agrega MSF-160); el proveedor y su código se cargan en el formulario (F-PRV-03, ver `docs/proveedores.md`); tras guardar se confirma en la misma pantalla porque la ficha llega con F-CAT-04.

## Estado activo / inactivo (F-CAT-06, migración `20261017120600`)

- `public.cambiar_estado_producto(p_id, p_activo)`: `security invoker` (rige RLS: `edicion` en `productos`),
  `revoke … public, anon` + `grant … authenticated`. Solo escribe `activo`: nombre, SKU, precio, costo e imágenes
  quedan intactos (no hay DELETE: se desactiva, no se borra). Idempotente (el mismo estado no escribe ni registra).
- El cambio avanza `updated_at` (una ficha abierta en otra pestaña detecta el conflicto al guardar). Desde la
  ficha, tras cambiar el estado se recarga para tomar ese `updated_at`; lo no guardado en el formulario se pierde
  (la UI lo avisa junto al botón: «Guardá tus cambios antes de cambiar el estado»).
- Actividad: `producto.activado` / `producto.desactivado` (trigger `registrar_actividad_producto_estado`, también ante
  un UPDATE directo de `activo`); detalle «Activó|Desactivó el producto <nombre> (SKU …)», sin costo ni precio.
  El estado no cuenta como `producto.editado`.
- Reversión (migración posterior): `drop trigger productos_registrar_actividad_estado`,
  `drop function private.registrar_actividad_producto_estado()`, `drop function public.cambiar_estado_producto(uuid, boolean)`.
- pgTAP `catalogo_estado_producto`; Vitest `pages/productos/list.test.tsx` y `edit.test.tsx`.

## Actividad

`producto.creado` (trigger `registrar_actividad_producto`, misma transacción, solo con sesión); `producto.activado` / `producto.desactivado` los registra `registrar_actividad_producto_estado` (ver arriba). El detalle lleva
«Creó el producto <nombre> (SKU …)» y **nunca** costo ni precio.

## SKU único (F-CAT-03, migración `20261017120300`)

- Único por organización sin distinguir mayúsculas ni espacios extremos: índice `dominio.productos_org_sku_uidx`
  sobre `(organizacion_id, lower(btrim(sku)))`. Es el árbitro de las altas simultáneas: una gana, la otra recibe `23505`.
  Otra organización puede repetir el SKU.
- SKU vacío (alta o edición) → la base genera `PRD-` + 8 hexadecimales en mayúsculas
  (`private.asegurar_sku_producto`, disparador `productos_sku`), con reintento ante colisión; uno cargado a mano se respeta.
  La migración rellena los SKU vacíos de F-CAT-02. Antes de aplicarla hay una consulta de duplicados en su encabezado.
- La pantalla mapea `23505` a «Ese SKU ya existe» y conserva lo cargado (`mensajeDeError` en `lib/productos.ts`).
- Reversión: `drop trigger productos_sku`, `drop function private.asegurar_sku_producto()`,
  `drop index dominio.productos_org_sku_uidx` (los SKU generados quedan como datos válidos).

## Imágenes del producto (F-CAT-05, migración `20261017120500`)

- **Tabla `dominio.producto_imagenes`** (entidad del negocio → `dominio`; `rls_en_toda_tabla` la recorre): `producto_id`,
  `organizacion_id` (FK compuesta, no puede apuntar a un producto de otra organización), `posicion` 1..4 y `ruta`.
  La imagen de menor `posicion` es la **principal**; al quitar una no se renumera, la siguiente pasa a ser la principal.
- **RLS**: select con `lectura`/`edicion` en `productos`; insert y delete con `edicion`. Sin UPDATE (no se reordena ni
  reemplaza). `anon` sin privilegios. El insert es por columnas: el llamador no fija `creado_en`.
- **Tope de 4 y formato en la base**, también ante llamada directa: disparador `producto_imagenes_tope` (candado
  asesor por producto; rechaza la quinta con `23514`), `posicion between 1 and 4` (`23514`), único `(producto_id, posicion)`
  (`23505`), `ruta` con extensión jpg/jpeg/png/webp y prefijo `<organizacion_id>/<producto_id>/` propio (`23514`).
- **Storage**: bucket privado `productos-imagenes` (plataforma; patrón de `logos-organizacion`), 2 MB, solo
  `image/jpeg|png|webp` (sin SVG). Políticas sobre `storage.objects`: lectura con acceso a Productos de la organización;
  alta solo con `edicion` y sobre un producto de la propia organización; baja con `edicion`. Sin política UPDATE.
- **Pantalla**: `ImagenesProducto` dentro de `FormularioProducto` (alta y edición). Optimiza en el cliente (WebP, 1600 px; origen hasta 15 MB) y valida (tipo, 2 MB sobre el archivo optimizado, 4 como
  máximo) con mensajes claros; los archivos se **suben al guardar** el producto. Si una imagen falla el producto queda
  guardado y se ofrece «Reintentar subida»; si falla el registro de la fila se borra el archivo recién subido. Quitar
  borra primero la fila y después el archivo (si el archivo no se borra, se avisa). Con solo lectura se ven las imágenes
  sin agregar ni quitar. Las vistas usan URLs firmadas de 5 minutos.
- **Límites conocidos**: el tipo se valida por `file.type` (lo declara el cliente, igual que el bucket); no se verifican los
  bytes del archivo, y al ser un bucket privado con URL firmada el riesgo es bajo. La política de alta de Storage exige
  `<organizacion>/<producto>/<archivo>` con extensión jpg/jpeg/png/webp. Si se borra la fila pero falla el borrado del
  archivo, este queda huérfano en el bucket (se avisa al usuario); no hay barrido automático de huérfanos. Al guardar, la
  edición llama a `actualizar_producto` solo si cambian los datos del formulario; «Reintentar» repite subidas y borrados fallidos.
- **Actividad**: `producto.imagen_agregada` y `producto.imagen_eliminada` (trigger `producto_imagenes_registrar_actividad`,
  misma transacción, solo con sesión). El detalle nombra el producto y nunca lleva la ruta ni el costo.
- **Pruebas**: pgTAP `catalogo_producto_imagenes` (aislamiento en tabla y Storage, roles, quinta imagen, formato, eventos);
  Vitest de `lib/productoImagenes`, `ImagenesProducto` y las pantallas de alta y edición.
- **Reversión** (migración posterior, no en el mismo PR; exportar y vaciar el bucket antes): quitar los disparadores
  `producto_imagenes_registrar_actividad` y `producto_imagenes_tope`, las funciones
  `private.registrar_actividad_producto_imagen()` y `private.limitar_imagenes_producto()`, las tres políticas
  `productos_imagenes_*` de `storage.objects`, el bucket `productos-imagenes` y la tabla `dominio.producto_imagenes`.

## Reversión (migraciones `20261017120100` y `20261017120200`)

Aditivas. Se revierten en una migración posterior (no en el mismo PR): `drop trigger productos_registrar_actividad`,
`drop function private.registrar_actividad_producto()`, `drop function public.crear_producto(...)`,
`drop trigger productos_normalizar`, `drop function private.normalizar_producto()`,
`drop table dominio.producto_costos`, `drop table dominio.productos` (exportar los datos antes).

## Código de barras (MSF-529, migración `20261019120000`)

- `dominio.productos.codigo_barras` (esquema `dominio`): opcional, **13 dígitos** (`productos_codigo_barras_formato`; no se valida
  el dígito verificador porque hay códigos internos) y **único por organización** (índice parcial
  `productos_org_codigo_barras_uidx`). Otra organización puede repetirlo. Solo por producto: el de variantes es de otra épica.
- `crear_producto` suma `p_codigo_barras`; `actualizar_producto` suma `p_codigo_barras` + `p_cambiar_codigo_barras`
  (default `false` = sin cambio; el formulario siempre manda `true`, nulo = quitar). Se reemplazan las firmas anteriores
  (cambio de contrato); permisos: `authenticated` sí, `anon` no.
- Pantalla: campo «Código de barras (EAN-13)» en alta y edición; `23505` → «Ese código de barras ya existe». El listado no
  suma columna: el inventario del prototipo (`Productos.inventory.json`) no la tiene (solo figura entre las columnas a exportar).
- Reversión: restaurar las RPC y disparadores de `20261018190600`, luego `drop index dominio.productos_org_codigo_barras_uidx`
  y `alter table dominio.productos drop column codigo_barras` (exportar los datos antes).

## Precio y costo en pesos o dólares (F-PRE-01, MSF-115, épica MSF-114)

Spec: `specs/20261022-120000-precios-e-iva/`. Todo aditivo; el cálculo se hace **al leer**, no se guarda ningún importe en pesos.

- `dominio.cotizacion_inicial` (esquema `dominio`: dato de negocio de la organización): una fila por organización, `valor > 0`
  (`numeric(14,4)`), `updated_at` (avanza solo si el valor cambia). RLS por organización; lectura con `productos`; escritura
  con `empresas` = `edicion` (Administrador); sin DELETE; `anon` sin privilegios. La RPC `public.fijar_cotizacion_inicial(p_valor)`
  (`security invoker`; `42501` sin permiso, `23514` valor inválido, `22003` fuera de rango) es idempotente. La carga con pantalla y el
  recálculo masivo son de MSF-116: hasta entonces `private.a_pesos` es el único punto de lectura de la cotización.
- `private.a_pesos(importe, moneda, organizacion)`: ARS igual; USD × cotización con `round(…, 2)`; **sin cotización → `null`**
  (no se inventa un valor). `private.precio_central_ars(producto)` es el precio de lista en pesos sin IVA.
- Vista `public.productos_precio_costo` (`security_invoker`, lectura para `authenticated`): `precio_central_ars`, `cotizacion`,
  `cotizacion_fecha`, `costo_ars` y `margen` = (neto − costo en pesos) / neto. El costo sale de `producto_costos` con LEFT JOIN: sin la
  sección `rentabilidad` la RLS no entrega esa fila y `costo_ars`/`margen` quedan en `null`. Con el dólar del proveedor (MSF-1070) el precio, el costo
  y el margen de la fila usan el mismo dólar efectivo; el listado del panel muestra `precio_central_ars` y `margen` tal como salen de la vista y no los recalcula.
- Actividad: `producto.precio_actualizado` ante un cambio de moneda, de precio de lista (antes → después) o de costo; sin evento si no
  cambió nada ni al crear el producto. El detalle del **costo no lleva importes** (la Actividad la ve quien no tiene `rentabilidad`).
  Convive con `producto.editado`.
- Pantalla: el formulario de alta y edición reemplaza el campo «Precio en pesos: No disponible» por el bloque «Precio y costo»
  (`components/precios/`): vista previa en pesos, hint «costo $ … · con dólar $ … (fecha)», aviso «Cargá la cotización» si falta y
  «Margen estimado (escala x1)» solo con `rentabilidad`. El botón `Cotización →` (que hoy lleva a la pantalla del dólar, ver más abajo)
  (MSF-116). La vista previa espeja `private.a_pesos` (`lib/precios.ts`) solo mientras se escribe; la autoridad es la base.
- Reversión (migración posterior; exportar antes los datos): `drop trigger producto_costos_registrar_precio on dominio.producto_costos`,
  `drop trigger productos_registrar_precio on dominio.productos`, `drop function private.registrar_precio_costo_producto()`,
  `drop function private.registrar_precio_producto()`, `drop view public.productos_precio_costo`,
  `drop function private.precio_central_ars(uuid)`, `drop function private.a_pesos(numeric, text, uuid)`,
  `drop function public.fijar_cotizacion_inicial(numeric)`, `drop table dominio.cotizacion_inicial`.

## Regla de precio por empresa (F-PRE-07, MSF-172, épica MSF-114)

Spec: `specs/20261022-120000-precios-e-iva/`. Aditivo; el neto de cada empresa se **calcula al leer** desde el precio central (F-PRE-01).

- `dominio.precios_empresa` (esquema `dominio`: regla de negocio de cada empresa): una fila por empresa (`empresa_id` único),
  `base` ∈ {`central`, `central_ajuste`}, `ajuste_pct` (`numeric(7,3)`, `> −100`), `redondeo_pesos` = 10 y `updated_at` (avanza solo ante
  un cambio real). FK compuesta `(empresa_id, organizacion_id)` → `dominio.empresas` (por eso `empresas` suma
  `unique (id, organizacion_id)`). RLS por organización; lectura con `empresas` ≥ `lectura`; escritura con `empresas` = `edicion`;
  sin DELETE; `anon` sin privilegios. **Sin fila, la empresa es «Igual al central».**
- `public.guardar_regla_precio_empresa(p_empresa, p_base, p_ajuste_pct, p_updated_at)` (`security invoker`): valida base y ajuste,
  bloqueo optimista por `updated_at` (conflicto de edición; `null` si la empresa aún no tenía regla; código en [errores de negocio](errores-negocio-postgrest.md)), idempotente (repetir lo ya guardado no da
  conflicto ni evento). Con «Igual al central» el ajuste se guarda en 0. Errores: `42501` sin permiso, `23514` inválido, `22003`
  fuera de rango, empresa inexistente en la organización («no existe», ver [errores de negocio](errores-negocio-postgrest.md)).
- Cálculo (`private.aplicar_regla_precio`, única fórmula): `neto = central` o `round(central × (1 + ajuste/100) / 10) × 10`
  («Al $ 10 más cercano», mitad hacia arriba). `private.precio_neto_empresa(producto, empresa)` lo aplica a un producto; es el único
  punto de extensión para el «precio propio por empresa» (MSF-352); aún sin consumidor, conserva el `grant` a `authenticated` porque pgTAP
  lo ejercita con RLS (es `security invoker`, no amplía acceso). La moneda de la tienda es ARS.
- Vista `public.precios_empresa_neto` (`security_invoker`): `central_ars` y `neto_ars` por producto y empresa. **Solo devuelve filas a
  quien tiene la sección `empresas`** (lectura o edición): la regla vive bajo esa sección y, sin verla, el cálculo saldría «Igual al
  central» (un precio engañoso). **La vista es productos × empresas**: los consumidores deben filtrar por `empresa_id` o `producto_id`. Un consumidor de otra sección (p. ej. Ventas) necesitará ampliar esa lectura en su historia.
  `public.previsualizar_precios_empresa(empresa, base, ajuste, muestra)` calcula en el servidor una muestra de productos activos con
  una regla **sin guardar** (misma fórmula); la pantalla no recalcula.
- Actividad: `empresa.regla_precio_actualizada` (antes → después, con la empresa) ante un cambio real; sin evento si no cambió.
- Pantalla: `/empresas/edit/:id/precios`, pestaña «Precios y moneda» de la ficha de la empresa (junto a «General»), protegida por la
  sección `empresas` («Acceso restringido» sin acceso; solo lectura con `lectura`). Una empresa por ruta: al abrir otra
  (`Cambiar a <otra> ↔`) se reinician la regla, el formulario, la vista previa y los avisos. Pendiente de otras historias: «Precios que
  ve el cliente» (IVA, F-PRE-12), «precio propio» (MSF-352) y el destino de `Cotización →` (MSF-116).
- Reversión (migración posterior; exportar antes los datos): `drop function public.previsualizar_precios_empresa(uuid, text, numeric, integer)`,
  `drop view public.precios_empresa_neto`, `drop function private.precio_neto_empresa(uuid, uuid)`,
  `drop function private.aplicar_regla_precio(numeric, text, numeric, integer)`,
  `drop function public.guardar_regla_precio_empresa(uuid, text, numeric, timestamptz)`,
  `drop trigger precios_empresa_registrar on dominio.precios_empresa`, `drop function private.registrar_regla_precio_empresa()`,
  `drop function private.describir_regla_precio(text, numeric)`, `drop trigger precios_empresa_tocar on dominio.precios_empresa`,
  `drop function private.tocar_precios_empresa()`, `drop table dominio.precios_empresa`,
  `alter table dominio.empresas drop constraint empresas_id_organizacion_key`.

## Código de barras en el listado (F-CAT-14, MSF-350, migración `20261022120100`)

El buscador del listado acepta también un **código de barras EAN-13** (lector que teclea y envía Enter):

- **Regla**: un texto de **exactamente 13 dígitos** (sin espacios extremos) se resuelve por **coincidencia exacta** de `codigo_barras` en la organización (`eq`, por el índice único existente `productos_org_codigo_barras_uidx`); cualquier otro texto sigue por nombre/SKU parcial. Sin coincidencia: «No hay productos que coincidan».
- **Enter**: dispara la consulta al instante, sin la espera de tipeo de 300 ms; el campo no se desmonta y conserva el foco para el siguiente escaneo.
- **Vista**: `public.v_productos_listado` suma `codigo_barras` **al final** (`create or replace`, `security_invoker`, sin costo, sin `anon`). Esquema: ninguna tabla nueva; la columna vive en `dominio.productos` (MSF-529).
- **Reversión**: `drop view public.v_productos_listado` y volver a crearla con la definición de `20261022120900_catalogo_disponibilidad.sql` (más sus `revoke`/`grant`); no se pierde ningún dato.
- **Diferencia con el prototipo**: el rótulo del buscador pasa de «Buscar por nombre o SKU» a «Buscar por nombre, SKU o código de barras» (lo pide la spec, FR-012).
- **Alta/edición (FR-014)**: el campo «Código de barras (EAN-13)» mantiene su validación (13 dígitos, único por organización) y muestra la ayuda del prototipo «Se puede escanear al armar un pedido o ingresar mercadería.» con el marcador «13 dígitos, o escanealo».
- **Pruebas**: `catalogo_listado_codigo_barras.test.sql` (aislamiento, sin costo, `anon`), Vitest de `productosListado` y del listado. Nota SC-003: el filtro es una igualdad sobre la columna con índice único `(organizacion_id, codigo_barras)`, por lo que no recorre la tabla; la medición con 10 000 productos queda para el CI de base de datos (no hay Postgres local en esta sesión).

## Listado (F-CAT-01, MSF-252, migraciones `20261020120000` y `20261020120101`)

`/productos` (Catálogo → Productos) lee `public.v_productos_listado` y resuelve **en el servidor** la búsqueda, el filtro, el orden y la carga por tandas (25 por tanda, `range` + `count`; **carga infinita**, sin paginación numerada: ver «Carga infinita del listado»). La vista es de **`public`** (es una vista, no una tabla; no se crea ninguna tabla), `security_invoker = true` —rige la RLS de `dominio.productos` y `dominio.producto_imagenes`—, sin acceso de `anon` y **sin costo ni precio** (Decisión 5). Columnas del contrato: `id, organizacion_id, nombre, sku, activo, imagen_ruta, updated_at, empresa_ids` (esta última desde F-CAT-07); las historias F-CAT-07 y F-CAT-08 (y MSF-179/202) solo agregan columnas **al final**. `imagen_ruta` es la de menor posición del bucket privado; la app la firma por página.

- **Columnas**: Producto (miniatura, nombre, SKU), Precio (en pesos: ver «Precio en el listado»), Costo y Margen (solo con acceso a Rentabilidad; Margen = (precio − costo) / precio en pesos, «—» si falta precio o costo; con un tooltip que lo aclara como estimación: `apps/web/src/pages/productos/list.tsx:119-131`, `apps/web/src/lib/productosListado.ts:224-236`), Stock (etiqueta de disponibilidad, F-CAT-17), Estado y acciones (Editar, Activar/Desactivar, solo con edición en Productos).
- **Búsqueda**: por nombre o SKU (y, desde F-CAT-14, por código de barras: ver su sección), parcial y sin distinguir mayúsculas (`ilike`), con espera de tipeo de 300 ms, 80 caracteres como máximo, comodines `%`/`_` escapados y `, ( ) " \` descartados (`filtroBusquedaProductos`). Vuelve a la página 1.
- **Filtros**: Todos e Inactivos (y, desde F-CAT-17, «Disponibilidad»: ver su sección). «Stock bajo» (MSF-611) deja los productos cuyo disponible (cantidad − reservado) está en o bajo el mínimo sin llegar a cero, con la misma regla que la pantalla Stock: lo resuelve la columna `estado_stock` de `v_productos_listado` (migración `20270510000100`) y el filtro `stock_bajo` de `exportar_productos`, así «Lo filtrado (N)» baja lo mismo que se ve. Solo se ofrece a quien tiene acceso a Stock (sin él la base no devuelve el estado). «Sin vincular a ML» se quitó: Mercado Libre está fuera de alcance. «Limpiar filtros» aparece cuando hay alguno activo.
- **Orden**: por encabezado Producto y Estado (tabla ancha) y, en cualquier ancho —incluidas las tarjetas de <600 px—, con el selector «Ordenar por» (Producto, SKU, Estado) y el botón Ascendente/Descendente; desempate estable por `id`. La búsqueda quita también el comodín `*` de PostgREST.
- **Estados**: carga, «Todavía no hay productos cargados.» (catálogo vacío), «No hay productos que coincidan» + «Probá con otra búsqueda o limpiá los filtros.» y error con «Reintentar».
- **Índices** (`dominio.productos`): GIN trigram sobre `nombre` y `sku` y btree `(organizacion_id, nombre, id)` / `(organizacion_id, sku, id)`. Se indexa la columna cruda (no `lower(...)`, como decía la tarea T002) porque PostgREST expresa `ilike`/`order` sobre la columna y un índice sobre `lower()` no se usaría. Requiere `pg_trgm`.
- **Pruebas**: pgTAP `catalogo_listado.test.sql` (aislamiento, `anon`, sin costo, comodines escapados) y `catalogo_listado_plan.test.sql` (10 000 productos sembrados; `explain` de la condición `ilike` sobre la vista usa los índices trigram y `explain` del orden usa los btree). El plan de búsqueda se mide sin el filtro de organización: con el catálogo de una sola organización ese filtro no discrimina y, a 10 000 filas, el planner prefiere el btree por organización; el trigram es el único índice que resuelve el `ilike` y rinde cuando el catálogo crece. Se ejecutan en el CI (job `database`); localmente hace falta `pnpm dev:supabase`.
- **Reversión** (migración posterior, no en el mismo PR): `drop view public.v_productos_listado;` y `drop index dominio.productos_nombre_trgm_idx, dominio.productos_sku_trgm_idx, dominio.productos_org_nombre_orden_idx, dominio.productos_org_sku_orden_idx;`.
- **Sin cambios** en la ruta `/productos`, los permisos ni las acciones de F-CAT-06.

### Carga infinita del listado

Primera pantalla migrada a la regla de listados de la constitución (Principio VI): el listado no usa `TablePagination`. La tanda 1 reemplaza la lista y las siguientes (`pagina` + 1, `range` de 25) se **suman** a lo ya mostrado, junto con sus miniaturas firmadas, precios y costos. Las pide el componente compartido `components/pagina/CargaInfinita`: `IntersectionObserver` con 400 px de anticipo, botón «Cargar más» operable con teclado (y única vía sin `IntersectionObserver`), indicador de carga, «No hay más resultados.» al final y, si falla una tanda, «No pudimos cargar más resultados.» con «Reintentar» sin perder lo ya cargado. Buscar, filtrar (estado, tienda, categoría, disponibilidad) u ordenar vuelve a la tanda 1; activar/desactivar un producto recarga desde el principio. El contador «N productos» sigue visible. Sin migración. Las demás pantallas con paginación se migran de forma gradual reutilizando `CargaInfinita`.

### Precio en el listado

La columna **Precio** muestra siempre pesos. El listado pide los precios de la página (por los ids de los productos visibles) a la vista `public.productos_precio_costo` (F-PRE-01) y usa `precio_central_ars`, que la base ya convierte con la cotización vigente (`private.a_pesos`); la pantalla no calcula ni redondea nada. Formatos (`formatearPrecioListado`, `lib/productosListado.ts`): producto en ARS → `$ 2.500,50`; producto en USD → `$ 157.000,00 (USD 100,00)` (pesos = USD × última cotización, el USD entre paréntesis); USD sin cotización cargada → `USD 100,00 (sin cotización)`; sin precio → «—». Es el precio de lista, sin IVA, el mismo del formulario. Si la consulta de precios falla, el listado se muestra igual con «—» en Precio y un aviso («No pudimos cargar los precios…»). Sin migración ni cambios de permisos: la vista es `security_invoker` y rige su RLS.

## Empresas que venden el producto (F-CAT-07, MSF-276, migraciones `20261020130000`, `20261020130101` y `20261020130201`)

El catálogo es único y compartido; cada producto se publica solo en las empresas (tiendas) que se elijan. **Sin cantidad fija de empresas**: ningún código asume dos.

- **Tabla** `dominio.producto_empresa` (esquema **`dominio`**: relación de negocio, junto a `productos` y `empresas`): PK `(producto_id, empresa_id)`, `organizacion_id`, `creado_en`; FKs **compuestas** `(producto_id, organizacion_id)` y `(empresa_id, organizacion_id)` que impiden cruzar organizaciones (la migración suma `unique (id, organizacion_id)` a `dominio.empresas`, aditivo). RLS: lectura con `lectura`/`edicion` en `productos`; insert/delete con `edicion`; **sin UPDATE** y sin privilegios para `anon`. Un producto nuevo no se vende en ninguna empresa hasta marcarlas.
- **Escritura** `public.definir_empresas_producto(p_producto_id, p_empresa_ids uuid[])` → cantidad que queda. `security invoker`; exige `edicion` en `productos` (`42501`); producto inexistente («no existe», ver [errores de negocio](errores-negocio-postgrest.md)); `22023` empresa de otra organización/inexistente o valores vacíos (sin cambios parciales). **Atómica e idempotente**: calcula el delta, inserta lo que falta y borra lo que sobra, con candado por producto; repetir la lista no cambia nada. `revoke … public, anon` / `grant execute … authenticated`.
- **Actividad** `producto.empresas_actualizadas`: triggers por sentencia sobre `producto_empresa`, misma transacción, solo con sesión y **solo ante cambios reales**; un único evento por guardado con detalle «Cambió las empresas del producto <nombre> (SKU …): agregó A, B; quitó C». Sin precios ni costo. Ver `docs/actividad.md`.
- **Formulario** (`EmpresasProducto` dentro de `FormularioProducto`, alta y edición): «Empresas que lo venden», texto «El producto y su stock son únicos y compartidos. Cada tienda lo publica con su propio precio y estado.», una fila por empresa de la organización (nombre, «Precio: —» hasta Precios/MSF-114, interruptor `role="switch"` con el nombre de la empresa) y la nota «Visible en … y ….» / «No se muestra en ninguna store: el producto no aparece en el catálogo público.». El prototipo muestra también el dominio web de cada tienda: `dominio.empresas` todavía no lo guarda, por eso no se muestra. Con solo lectura los interruptores quedan deshabilitados (y la base rechaza la llamada directa). Alta: el producto se crea primero y las empresas se guardan después; si fallan, el producto queda creado y se ofrece **«Reintentar empresas»** con lo elegido. Edición: si solo cambian las empresas no se llama a `actualizar_producto` (no sube `updated_at`).
- **Listado**: `v_productos_listado` suma `empresa_ids` **al final** (`create or replace view`, todas las columnas previas intactas; F-CAT-08 vuelve a repetir la definición completa). Columna «Visible en» con un chip por empresa (relleno si la vende, contorno si no; el `aria-label` dice «se vende»/«no se vende»). El filtro de tienda (`FiltroEmpresa`: «Todas las tiendas» o una por empresa) **sigue la empresa activa** (`useFiltroPorEmpresaActiva`) y se resuelve en el servidor (`empresa_ids @> {empresa}`); elegir otra tienda acá no cambia la empresa activa persistida. **Rendimiento (justificado):** `empresa_ids` es un `array_agg` correlacionado, así que el filtro por tienda no usa `producto_empresa_empresa_idx`: evalúa, por cada producto de la organización, un subselect por la PK `(producto_id, empresa_id)`. El volumen es el de un catálogo por organización (miles de productos, un puñado de empresas) y la consulta ya viene acotada por `organizacion_id` y paginada; a esa escala el costo es un recorrido de la organización con búsquedas por PK, por eso no se agrega un `explain`. Si el catálogo crece a decenas de miles, la salida es filtrar con `exists` sobre `producto_empresa` (usa el índice por empresa) en una migración posterior. Un producto nuevo no tiene empresas: con una tienda activa filtrando no aparece hasta elegir «Todas las tiendas» o marcarle una tienda; el texto de ayuda del listado lo avisa.
- **Pruebas**: pgTAP `catalogo_producto_empresa.test.sql` (aislamiento, FK cruzada, permisos por rol, empresa ajena, atomicidad, idempotencia, evento sin precios, RLS de la tabla) y Vitest (`EmpresasProducto`, `productoEmpresas`, `create`/`edit`/`list`). Los pgTAP corren en el CI (job `database`); localmente hace falta `pnpm dev:supabase`.
- **Reversión** (migración posterior, no en el mismo PR): `drop trigger producto_empresa_actividad_baja/alta on dominio.producto_empresa;` `drop function private.registrar_actividad_empresas_baja(), private.registrar_actividad_empresas_alta(), private.registrar_actividad_empresas_producto(uuid, uuid, text, text), public.definir_empresas_producto(uuid, uuid[]);` `drop table dominio.producto_empresa;` `alter table dominio.empresas drop constraint empresas_id_organizacion_uk;` y `create or replace view public.v_productos_listado` con la definición de `20261020120000` (sin `empresa_ids`).

## Productos relacionados (F-CAT-18, MSF-416, migración `20270220120100`)

Lista **ordenada** de otros productos de la misma organización por producto («En este producto (el orden es el que ve el cliente)»). Es **unidireccional**: relacionar A con B no relaciona B con A. Contrato en `specs/20270125-100000-catalogo-variantes/contracts/relacionados.md`.

- **Tabla** `dominio.producto_relacionados` (esquema **`dominio`**: vínculo de negocio entre productos): PK `(producto_id, relacionado_id)`, `organizacion_id`, `orden >= 1`, `check (producto_id <> relacionado_id)` y FKs **compuestas** a `productos` en ambos extremos con `on delete cascade` (no cruza organizaciones; borrar un producto borra sus vínculos). RLS: select con `lectura`/`edicion` en `productos`; insert/update/delete con `edicion`; update solo de `orden`; `anon` sin privilegios.
- **Escritura** `public.guardar_relacionados(p_producto, p_relacionados uuid[])` → `{ relacionados: [{ id, orden }] }`. `security definer` (el evento de actividad solo lo registra una función definer; valida organización y rol antes de escribir); exige `edicion` en `productos` (`42501`); producto o relacionado inexistente o de otra organización («no existe», ver [errores de negocio](errores-negocio-postgrest.md)); `22023` el propio producto, un id repetido o vacío. **Reemplazo completo e idempotente** con candado por producto: el orden del arreglo es la posición. `revoke … public, anon` / `grant execute … authenticated`.
- **Lectura** `public.v_producto_relacionados` (VISTA, `security_invoker`): `producto_id, relacionado_id, orden, nombre, sku, categoria, precio, moneda, activo`, ordenada por `orden`; `anon` sin acceso. Es el punto de enlace para la ficha pública y los comprobantes (specs propias).
- **Actividad** `producto.relacionados_editados`: lo registra la RPC en la misma transacción, con sesión y **solo ante cambio real** (agregar, quitar o reordenar). Sin precios ni costo. Ver `docs/actividad.md`.
- **Formulario** (`BloqueRelacionados` dentro de `FormularioProducto`, alta y edición): título, subtítulo, contador («0 productos» / «1 producto» / «N productos»), buscador «Buscar por nombre, SKU o categoría» (hasta 4 resultados, sin el propio producto ni los ya agregados, con «Agregar»), lista numerada con ↑ ↓ ✕ (↑ del primero y ↓ del último atenuados) y los avisos «Agregado a relacionados: …» / «Quitado de relacionados». Con solo lectura se ve la lista sin buscador ni controles. Alta: el producto se crea primero y los relacionados se guardan después; si fallan, el producto queda creado y se ofrece **«Reintentar relacionados»**. Edición: se guardan con «Guardar cambios» y, si solo cambian ellos, no se llama a `actualizar_producto`. Si la lectura de los relacionados falla, el bloque ofrece reintentar y no se guardan.
- **Empresa activa:** no aplica (Principio VIII): los productos son únicos y compartidos entre empresas, así que el bloque no depende de la empresa de la barra superior.
- **Pruebas**: pgTAP `catalogo_relacionados.test.sql` (orden, autorrelación, duplicado, cruce de organización, aislamiento, `anon`, solo lectura, cascada, evento) y Vitest (`BloqueRelacionados`, `productos-relacionados`, `create`/`edit`). E2E `apps/web/e2e/productos-relacionados.e2e.ts` (buscar, agregar, reordenar, guardar y reabrir; se omite sin el stack local — ver `docs/e2e-app.md`).
- **Reversión** (migración posterior, no en el mismo PR): `drop function public.guardar_relacionados(uuid, uuid[]); drop view public.v_producto_relacionados; drop table dominio.producto_relacionados;`.

## Variantes (F-CAT-15, MSF-408, migraciones `20270220120200` a `20270220120600`)

Una variante (color, talle, modelo) es una fila de `dominio.producto_variantes` que cuelga de un producto **sin duplicar la ficha**. Contrato en `specs/20270125-100000-catalogo-variantes/contracts/variantes.md`.

- **Tabla** `dominio.producto_variantes` (esquema **`dominio`**: entidad de negocio del catálogo): `nombre` (1–120), `codigo` (1–80), `codigo_barras` opcional (13 dígitos), `activa` y `orden >= 1`; FK **compuesta** `(producto_id, organizacion_id)` a `productos` con `on delete cascade`. RLS por organización: select con `lectura`/`edicion` en `productos`; **sin escritura directa** (ni INSERT, UPDATE ni DELETE para `authenticated`: se escribe solo por `guardar_variantes_producto`, que aplica la Decisión 4, el bloqueo optimista y el evento; se desactiva en vez de borrar para conservar código, stock e historial); `anon` sin privilegios.
- **Unicidad (FR-002)**: el `codigo` es único por organización entre variantes y no puede coincidir con `productos.sku`; el `codigo_barras` es EAN-13 y único entre variantes y contra `productos.codigo_barras`. Se hace cumplir en ambos sentidos (disparadores y `pg_advisory_xact_lock`), con el valor chocado en el mensaje (`23505`).
- **Stock (FR-005, FR-006, FR-010)**: `dominio.existencias_variante` guarda la cantidad por variante y depósito (RLS por `nivel_seccion('stock')`; solo escriben las RPC de stock). El stock del producto con variantes es la **suma de las activas**; sin variantes se comporta como siempre. Desactivar una variante la saca de la suma pero conserva su stock; si todas están inactivas, el producto queda «Sin stock». `private.disponibilidad_producto`, `private.productos_con_stock` y `private.disponible_publico` cambian **solo el cuerpo** (firmas y grants sin cambios).
- **Movimientos (FR-007)**: `dominio.movimientos_stock.variante_id` (nullable) registra la variante en el libro. `public.registrar_movimiento_stock` suma `p_variante uuid default null` (firma de 8 → 9; los llamadores existentes siguen válidos): en un producto con variantes es obligatoria y en uno sin variantes debe ser nula. `stock.actualizado` no se emite para movimientos de variante hasta que los canales se adapten (Decisión 5).
- **Escritura** `public.guardar_variantes_producto(p_producto, p_actualizado_en, p_variantes jsonb)` (`security definer`, exige `edicion` en `productos`): reemplazo completo e idempotente con el orden del arreglo, bloqueo optimista («conflicto de edición»), «no existe» si el producto no existe o es de otra organización, `23505`/`22023` con el campo en `details`, `42501` sin permiso. Una fila con `stock` distinto exige además `edicion` en `stock` y registra un `ajuste` «Conteo de inventario» en el depósito por defecto. Rechaza agregar la primera variante a un producto con stock > 0 (Decisión 4). Evento `producto.variantes_editadas`, sin costo, solo con cambio real.
- **Lectura** `public.v_producto_variantes` (VISTA, `security_invoker`): `id, producto_id, nombre, codigo, codigo_barras, activa, orden, stock` (el stock es nulo sin acceso a Stock), `anon` sin acceso. **No expone precio ni costo.**
- **Precio (FR-009, bloque D)**: la variante **no tiene precio propio**: hereda el precio del producto, calculado por Precios (IVA, dólar, escalas) con las funciones vigentes. `private.precio_para(p_producto, p_empresa, p_escala)` **no cambia**; la vista expone `producto_id` para que Precios resuelva por producto al leer una variante. Un precio distinto por variante es otra historia.
- **Formulario** (`BloqueVariantes` dentro de `FormularioProducto`, alta y edición): título «Variantes», subtítulo, tabla Variante / Código / Código de barras / Stock / Activa (tarjetas en `xs`), «Agregar variante» con «Nueva variante», código `<SKU>-<n>`, código de barras vacío, stock 0 y activa, aviso «Variante agregada: completá código y stock», celdas editables e interruptor Activa. Sin acceso a Stock la columna muestra «—»; el stock solo se edita con `edicion` en Stock. Con solo lectura se ve sin editar. Los errores de unicidad quedan en su campo conservando lo escrito. Alta: el producto se crea primero y las variantes se guardan después; si fallan, se ofrece **«Reintentar variantes»**. Edición: se guardan con «Guardar cambios» y el `updated_at` leído al abrir la ficha.
- **Empresa activa:** no aplica (Principio VIII): variantes y stock pertenecen a la organización (stock único compartido entre empresas) y el prototipo no muestra selector de empresa en el bloque; cambiarla no lo recarga ni lo altera.
- **Pruebas**: pgTAP `catalogo_variantes_datos.test.sql`, `catalogo_variantes_stock.test.sql` y `catalogo_variantes_rpc.test.sql` (unicidad cruzada, EAN-13, RLS, `anon`, sin DELETE, suma y disponibilidad, libro con variante, regla de la primera variante, idempotencia, conflicto de edición, evento sin costo, vista sin precio) y Vitest (`productos-variantes`, `BloqueVariantes`, `FormularioProducto.regresion` y `create`/`edit`).
- **Reversión** (migración posterior, no en el mismo PR; exportar antes el libro con variante): `drop function public.guardar_variantes_producto(uuid, timestamptz, jsonb); drop view public.v_producto_variantes;` restaurar los cuerpos de `private.disponibilidad_producto`, `private.productos_con_stock`, `private.disponible_publico`, `private.emitir_stock_actualizado` y la firma de 8 parámetros de `registrar_movimiento_stock`; `alter table dominio.movimientos_stock drop column variante_id; drop function private.aplicar_movimiento_variante(uuid, uuid, uuid, uuid, integer); drop table dominio.existencias_variante; drop trigger productos_unicidad_variantes on dominio.productos; drop function private.unicidad_codigo_producto_vs_variantes(); drop table dominio.producto_variantes; drop function private.normalizar_variante();`.

### Avisos de límites de las variantes (cierre de MSF-229)

- **Ventas, reservas, comprobantes, Mercado Libre y tienda no se adaptan a variantes en esta épica.** Vender o reservar un producto con variantes **no baja el stock de la variante**: `confirmar_comprobante` y las reservas leen y mueven `dominio.existencias` del **producto**, que para un producto con variantes vale 0, así que la venta se rechaza con «No hay stock suficiente… hay 0» (salvo líneas «a pedido»). Falla cerrado (no hay sobreventa), pero **un producto con variantes hoy no se puede vender**. El stock del producto es la suma de las variantes activas y solo cambia por `registrar_movimiento_stock` con `p_variante` o por el guardado de la ficha. Cargar variantes solo en productos que no se vendan por esos canales hasta que sus specs los adapten (decisión 5 de la spec).
- **Los demás llamadores de `registrar_movimiento_stock` no pasan `p_variante`** y, sobre un producto con variantes, fallan con 22023 («Este producto tiene variantes: elegí la variante…»): el **ingreso de mercadería** (y su anulación), la **toma de inventario** (`confirmar_toma_inventario`), la **carga inicial de stock**, el reingreso de **RMA**, los lotes y el diálogo «Nuevo movimiento». Como son todo-o-nada, **una línea con un producto con variantes aborta todo el ingreso o toda la confirmación de la toma**: hay que dejar ese producto fuera. Está aceptado y queda como seguimiento (adaptar esos flujos, o excluir de los selectores los productos con variantes).
- **Las pantallas que leen el stock del producto no suman variantes**: `public.stock_estados` (pantalla Stock y alertas de Inicio), `analitica.inventario_productos_stock` (reportes de inventario) y `listar_catalogo_tienda` leen `dominio.existencias`. Un producto con variantes aparece «Con stock» en el catálogo y la ficha (suma de variantes) pero «Sin stock» en Stock, en las alertas y en los reportes. Solo `disponibilidad_producto`, `productos_con_stock` y `disponible_publico` (catálogo y tienda) suman variantes (FR-006).
- **Las variantes no se borran**: un producto con variantes queda en «modo variantes» (la variante es obligatoria en cada movimiento) aunque todas estén inactivas. `registrar_movimiento_stock` acepta movimientos sobre una variante inactiva (FR-010: se conserva su stock), que entran al libro pero no suman a la disponibilidad.
- **Guardar la ficha no pisa el stock que otra persona movió**: la ficha manda `stock` solo de las variantes cuyo stock editaste, con el valor que viste (`stock_leido`); si en la base ya es otro, la RPC responde un conflicto con `detail = 'stock'` y hay que recargar. La RPC toma los bloqueos en el mismo orden que `registrar_movimiento_stock` (primero `existencias`, después `productos`) y sin edición en Stock rechaza cualquier valor de stock (42501), aunque coincida con el actual.
- **Detalles aceptados**: intercambiar los códigos de dos variantes en un solo guardado se rechaza con un 23505 «ya lo usa otra variante» (se hace en dos pasos); no hay tope de cantidad de variantes ni de relacionados; «Duplicar» no copia variantes ni relacionados; el buscador de relacionados incluye productos inactivos; **la ficha pública consume la lista curada** (MSF-846, `20270305100200_tienda_relacionados_manuales.sql`): `publico.relacionados_por_dominio` muestra primero los relacionados manuales (en su orden, hasta 4, solo los visibles en esa tienda; el empate de `orden` se desempata por id) y, si faltan, completa con la regla por categoría.
- **Escritura directa de relacionados**: además de `guardar_relacionados`, quien edita Productos puede insertar, borrar y reordenar filas de `producto_relacionados` por PostgREST (RLS por organización y claves foráneas compuestas: no cruza organizaciones); esa vía no registra el evento de actividad y no garantiza un `orden` sin huecos. Es una decisión del diseño original (las pruebas pgTAP la ejercitan); si se quiere solo por RPC, quitar esos permisos en una migración posterior.
- **Mercado Libre** está fuera de alcance: el repositorio no tiene hoy ninguna integración (ni función, ni migración, ni pantalla) de vínculos, envío de stock o de precios, y el prototipo del listado retiró la columna y el filtro «Sin vincular a ML» (lote 105; las migraciones solo lo mencionan en comentarios). La **importación/planillas** (MSF-202) sigue operando por producto.
- **Seguridad (T028, FR-020):** las tres tablas nuevas (`producto_variantes`, `existencias_variante`, `producto_relacionados`) tienen RLS por organización y `anon` sin privilegios; las vistas `v_producto_variantes` y `v_producto_relacionados` son `security_invoker`; el buscador de relacionados consulta `v_productos_listado` (RLS por organización). Lo cubren los pgTAP de cada historia y `rls_en_toda_tabla`.
- **E2E de cierre:** `apps/web/e2e/productos-variantes.e2e.ts` (variantes + relacionados + suma de stock).

## Categorías (F-CAT-08, MSF-298, migraciones `20261020140001`, `20261020140100`, `20261020140200` y `20270608000000`)

Catálogo → Categorías (`/categorias`, sección `categorias`, ruta con `RequiereAccesoSeccion`, carga diferida) administra el árbol del menú de cada tienda. **Tres niveles**: categoría raíz, subcategoría y sub subcategoría (la Decisión 1 de la spec fijaba 2; se revisó a 3 porque el catálogo real del cliente tiene árbol de tres niveles y hay que cargarlo tal cual). El orden es manual por posición, no alfabético.

- **Tablas** (esquema **`dominio`**: estructura de negocio del catálogo): `dominio.categorias` (`nombre` recortado de 1–100, `padre_id`, `posicion`, `organizacion_id`) y `dominio.categorias_empresa` (visibilidad por tienda: PK `(categoria_id, empresa_id)`, `organizacion_id`). FKs **compuestas** con `organizacion_id`; borrar el padre sube al hijo a raíz (`on delete set null (padre_id)`). RLS por organización y por la sección `categorias` (lectura/edición; nunca `puede_escribir()`), sin privilegios para `anon`. Grants por columna: el llamador no fija `organizacion_id` ni `updated_at`.
- **Reglas en la base** (FR-015/FR-016): nombre único por nivel sin distinguir mayúsculas ni espacios extremos (`(organizacion_id, padre, lower(btrim(nombre)))`); el padre puede ser raíz o subcategoría (la categoría queda en el segundo o el tercer nivel), una categoría de tercer nivel no puede tener subcategorías, una categoría con hijos no puede quedar en el tercer nivel y nadie es su propio padre ni antepasado de sí mismo. Se valida sobre el estado **final** con un disparador de restricción diferido, así un reordenado válido no falla por estados intermedios. Toda escritura toma el mismo candado asesor por organización (`pg_advisory_xact_lock`), de modo que dos reordenados/ediciones simultáneos se serializan.
- **Escritura** (tres RPC `security invoker`, atómicas, `revoke … public, anon` / `grant execute … authenticated`):
  - `public.guardar_categoria(p_id, p_nombre, p_padre_id, p_empresa_ids)` → id (alta si `p_id` es nulo). `42501` sin permiso, `22023` datos inválidos, `P0002` padre/categoría inexistente, `23505` nombre repetido en el nivel, `23514` viola los 3 niveles, `23505`/`23514` también al mover. La visibilidad se reemplaza en la misma transacción.
  - `public.reordenar_categorias(p_orden)` recibe `[{id, padre_id, posicion}]`, persiste padre y posición en una sola sentencia y valida los 3 niveles sobre el resultado. Devuelve cuántas filas cambiaron.
  - `public.eliminar_categoria(p_id)` sube las subcategorías a raíz, deja los productos sin categoría (`on delete set null (categoria_id)`) y devuelve `{productos, subcategorias}` afectados; si una subcategoría choca de nombre con una raíz rechaza con `23505` y no borra nada.
- **Asignación al producto** (`public.asignar_categoria_producto(p_producto_id, p_categoria_id)`): `security invoker`, exige `edicion` en `productos`; `p_categoria_id` nulo quita la categoría. La FK compuesta impide asignar una categoría de otra organización.
- **Actividad** (FR-023): `categoria.creada|editada|reordenada|eliminada` y `producto.categoria_asignada`, en la misma transacción, solo con sesión y solo ante cambios reales; los detalles no llevan datos sensibles. Ver `docs/actividad.md`.
- **Pantalla**: árbol con conteo de productos por categoría (los de una raíz incluyen los de sus subcategorías), chips de visibilidad por tienda, «Expandir todo»/«Contraer todo», filtro de tienda que sigue la empresa activa y se puede limpiar, y estados de carga, vacío («Todavía no hay categorías.») y error con «Reintentar». Con un filtro activo el contador dice «X de Y categorías · tienda» (no solo Y), para que no parezca que faltan categorías. Con solo lectura se ve el árbol sin acciones.
- **Reordenar**: arrastrar y soltar HTML5 nativo (sin librería) y Subir/Bajar por teclado; ambos persisten con `reordenar_categorias`. Un movimiento que viola los 3 niveles se rechaza con un aviso visible y no se aplica.
- **Formulario** (`FormularioCategoria`, Nueva/Editar): Nombre, Categoría padre (raíces o subcategorías, cada opción con su ruta; si la categoría ya tiene subcategorías solo se ofrecen raíces), Visible en por empresa (una casilla por empresa, las inactivas se marcan como tales), ruta resultante «Padre > Hija» y Cancelar/Guardar. El nombre vacío se marca en el campo; el duplicado se avisa **conservando lo escrito** (chequeo en la app y, si el servidor lo rechaza, también se conserva).
- **Eliminar** (`EliminarCategoriaDialogo`): texto del prototipo con productos directos y subcategorías afectadas («… Los productos quedan sin categoría y las subcategorías suben un nivel.») y confirmación atómica con el botón deshabilitado mientras trabaja.
- **Producto**: `SelectorCategoria` opcional en alta y edición, con «Sin categoría», raíces, subcategorías y sub subcategorías en ruta «Padre > Hija > SubHija». Si la categoría actual no está en la lista (p. ej. sin permiso de lectura en Categorías) se conserva y se avisa, sin mostrar el id técnico.
- **Listado**: `v_productos_listado` suma **al final** `categoria_id`, `categoria_ruta` (la ruta completa: «Raíz > Sub > SubSub») y `categoria_ids` (la cadena de antecesoras: `[categoría, padre, abuelo]` o `[raíz]`). La columna «Categoría» muestra la ruta o «—»; el filtro por categoría se resuelve en el servidor y elegir una raíz incluye sus subcategorías y sub subcategorías (`categoria_ids` contiene el id elegido). El contrato previo de columnas no cambia. Rendimiento: `categoria_ids` es una columna calculada de la vista, así que `contains` sobre ella no usa `productos_categoria_idx` (recorre los productos de la organización, ya acotados por RLS); es aceptable con los catálogos actuales y no se midió con volúmenes grandes — si el listado se vuelve lento, filtrar por `categoria_id in (raíz + hijas)` para aprovechar el índice. Si la categoría filtrada se elimina, el listado descarta el filtro. Con la vista filtrada por tienda, Subir/Bajar intercambia con la hermana visible más cercana.
- **Pruebas**: pgTAP `catalogo_categorias.test.sql` (3 niveles, nombre único por nivel, RLS por sección y organización, reordenado y concurrencia con el candado asesor, eliminar, asignación, eventos, `rls_en_toda_tabla`; SC-004/SC-005) y Vitest (`lib/categorias`, `ArbolCategorias`, `FormularioCategoria`, `EliminarCategoriaDialogo`, `SelectorCategoria`, `pages/categorias/list`, `productos/list|create|edit`). Los pgTAP corren en el CI (job `database`); localmente hace falta `pnpm dev:supabase`.
- **Límites conocidos** (aceptados): las lecturas de la pantalla (`categorias`, `categorias_empresa`, `v_categorias_productos`) no paginan y PostgREST corta en `max-rows` (1000 por defecto): con más filas, los chips «Visible en», el filtro por tienda y los conteos quedarían incompletos; el volumen esperado (decenas de categorías) queda muy por debajo, y si crece hay que paginar con `range`. `reordenar_categorias` recibe el árbol completo calculado en el cliente: con dos editores simultáneos **gana el último** y puede revertir un movimiento ajeno (el candado asesor solo serializa, no fusiona). El `DELETE` directo sobre `dominio.categorias` sigue concedido a quien edita la sección (RLS acota por organización, sin fuga entre organizaciones), pero no toma el candado ni ordena las subcategorías como `eliminar_categoria`: la app solo usa la RPC. Al cambiar de **organización** la pantalla vacía el árbol, reinicia la expansión, cierra los diálogos y recarga (Principio VIII). En la vista filtrada por tienda, el conteo de la raíz suma solo sus productos directos y los de las subcategorías visibles.
- **Reversión** (migración posterior, no en el mismo PR): `drop trigger productos_actividad_categoria on dominio.productos;` `drop function private.registrar_actividad_producto_categoria(), public.asignar_categoria_producto(uuid, uuid);` `drop view public.v_categorias_productos;` `alter table dominio.productos drop column categoria_id;` `create or replace view public.v_productos_listado` con la definición de `20261020130201` (sin categoría); `drop trigger categorias_actividad_alta/cambio/baja on dominio.categorias;` `drop function private.registrar_actividad_categoria_alta(), private.registrar_actividad_categoria_cambio(), private.registrar_actividad_categoria_baja(), private.ruta_categoria(uuid), public.guardar_categoria(uuid, text, uuid, uuid[]), public.reordenar_categorias(jsonb), public.eliminar_categoria(uuid);` `drop table dominio.categorias_empresa, dominio.categorias;` y `drop function private.normalizar_categoria(), private.validar_categorias_tres_niveles(), private.categorias_visibles_efectivas(uuid);` (y volver a la versión de 2 niveles de las funciones redefinidas).
- **Sin cambios** en las rutas ni en los permisos existentes: la sección `categorias` ya existía en la matriz de permisos.

## Disponibilidad del producto (F-CAT-17, MSF-335, migración `20261022120000`)

Cada producto tiene una **disponibilidad**: `stock`, `sin_stock` (se **derivan** de las existencias) o `a_pedido`, `stock_entrante` (se **eligen** a mano y mandan sobre la derivada).

- **Dato** (esquema `dominio`, Principio VII): columna aditiva `dominio.productos.disponibilidad_manual` (nulo | `a_pedido` | `stock_entrante`, con CHECK; grant de columna insert/update a `authenticated`; hereda la RLS de `productos`, sin políticas nuevas). Ninguna tabla nueva.
- **Contrato para MSF-292 (Stock · depósitos y reservas, FR-011)**: la regla vive en la base y los consumidores solo leen la etiqueta.
  - `private.disponibilidad_producto(uuid) → text` (`security definer`, `search_path ''`, `stable`): `disponibilidad_manual` si existe; si no, `stock` cuando el disponible es > 0 y `sin_stock` si es 0. **Hoy** disponible = `existencias.cantidad` y reservado = 0. Filtra por `private.organizacion_id()` y exige lectura en `productos`; devuelve nulo si el producto no existe o es de otra organización. Devuelve **solo la etiqueta**, nunca cantidades: por eso quien no tiene acceso a Stock ve la disponibilidad correcta sin ver existencias.
  - `private.productos_con_stock() → setof uuid`: misma regla por lotes (ids con disponible > 0). La usa la vista del listado como subconsulta no correlacionada (se evalúa una vez, no por fila).
  - **Qué cambia MSF-292**: solo el cuerpo de esas dos funciones (disponible = cantidad − reservado, sumando depósitos). Deben seguir dando el mismo resultado entre sí (lo verifica `catalogo_disponibilidad.test.sql`). La columna `disponibilidad` de la vista, el filtro y la pantalla no cambian.
  - `anon` sin ejecución; `authenticated` con `grant execute` explícito.
- **Vista**: `public.v_productos_listado` suma `disponibilidad` **al final** (sin costo, `security_invoker`, sin `anon`).
- **RPC (cambio de contrato, alto riesgo)**: `crear_producto` (+`p_disponibilidad_manual`, 11.º parámetro opcional) y `actualizar_producto` (+`p_disponibilidad_manual` y `p_cambiar_disponibilidad`, parámetros 15.º y 16.º). Los llamadores anteriores siguen funcionando: la disponibilidad solo cambia con `p_cambiar_disponibilidad = true` (nulo = quitar la elección). Un valor distinto de `a_pedido`/`stock_entrante` se rechaza (`22023`). Exigen edición en `productos`; `revoke … from public, anon` + `grant execute … to authenticated`.
- **Actividad**: el cambio sube `updated_at` y deja `producto.editado` («Editó el producto …»), sin datos de costo.
- **Pantalla**: el formulario de alta y edición tiene la sección «Disponibilidad» con las cuatro opciones del prototipo («Stock» y «Sin stock» se muestran como *calculado* y no se eligen; «A pedido» y «Stock entrante en breve» se eligen) y «Quitar la elección manual». El listado muestra la etiqueta en la columna Stock (Stock = éxito, Sin stock = error, A pedido = info, Stock entrante en breve = primario) y suma el filtro «Disponibilidad» (Todos, Stock, Sin stock, A pedido, Stock entrante en breve), resuelto en el servidor sobre la vista. El chip «Sin stock» deshabilitado de MSF-160 se reemplaza por este filtro.
- **Diferencia con el prototipo**: la ayuda de «A pedido» dice «Se consigue bajo pedido.» (el prototipo agrega «no descuenta stock»; la regla de reserva/descuento es de MSF-292, Decisión 2 de la spec). Anotado en el PR.
- **Rendimiento (SC-004)**: `catalogo_disponibilidad_rendimiento.test.sql` siembra 10 000 productos y mide página + total de cada filtro corriendo como `authenticated`. El objetivo de producto es < 2 s; la aserción del test es una cota de humo de 10 s (el reloj del runner self-hosted daría falsos rojos con 2 s). **Límite conocido**: `disponibilidad` es una columna calculada, así que filtrar por ella no puede usar índice: la consulta hace un `hashed subplan` de productos con existencias más un recorrido por organización, y la latencia crece con el tamaño del catálogo de esa organización. Aceptado por la spec; si un catálogo lo supera, materializar la disponibilidad (MSF-292).
- **Reversión** (migración posterior; exportar antes `disponibilidad_manual`): restaurar `crear_producto`/`actualizar_producto` y los disparadores de `20261019120000` y la vista de `20261020140200`; luego `drop function private.disponibilidad_producto(uuid); drop function private.productos_con_stock(); alter table dominio.productos drop column disponibilidad_manual;`.

## Costo, proveedor y escalas de precio (F-CAT-16, MSF-321; sin migración)

- **Columna «Costo» del listado (FR-002).** Solo existe con `lectura`/`edicion` en `rentabilidad`
  (`useNivelSeccion('rentabilidad')`). Tras cargar la página de `v_productos_listado`, `consultarCostos`
  (`lib/productosListado.ts`) hace **una** segunda consulta `dominio.producto_costos` por los ids de la página.
  Los ids viajan en el `in.(…)` de la URL del GET, así que se reparten en lotes de `MAXIMO_IDS_POR_PETICION`
  (100) con el helper de `lib/repartoIds.ts`: una página de 25 ids sigue siendo una sola petición, pero un
  llamador con muchos ids no excede el límite del proxy (MSF-716).
  Sin acceso la columna no se renderiza y no se consulta; RLS devuelve 0 filas al Operador aunque se pida a mano.
  `v_productos_listado` **no** expone costo (pgTAP `catalogo_costo_visibilidad.test.sql`, SC-002). Si la consulta
  de costos falla, el listado se muestra igual con «—» y un aviso «No pudimos cargar los costos». El costo se muestra con dos decimales, sin símbolo de
  moneda: `producto_costos` no guarda moneda.
- **Costo y proveedor en alta/edición (FR-001, FR-003).** Ya entregados por MSF-456 y MSF-205; los cubren los
  tests existentes de `create.test.tsx` («el Operador no ve el campo Costo», «con edición en Rentabilidad se ve el
  costo y viaja», «el proveedor es opcional», «elige un proveedor activo… y manda su código») y de `edit.test.tsx`
  («sin acceso a Rentabilidad oculta el costo…», «con lectura… de solo lectura», «quitar el proveedor borra el
  código»). Esta historia no agrega tests de formulario.
- **Bloque «Precios por escala · sin IVA» en la ficha (FR-004): reemplazado.** Desde F-PRE-27 (MSF-1134) la ficha ya no muestra
  los precios fijos x1/x5/x10/x50 ni existen `components/productos/EscalasPrecio.tsx`, `useEscalasPrecio` ni `lib/escalasPrecio.ts`:
  la tarjeta **«Descuentos por cantidad»** (`components/productos/EscalasCantidad.tsx`) lista las escalas del producto (concepto,
  desde unidades, descuento y precio c/u sin IVA), se edita y se guarda desde la propia ficha. El alta de un producto no la ofrece:
  se carga al editar. Ver [Precios](precios.md).

## Proveedores del producto (MSF-530, lote 93)

La edición del producto suma la sección **Proveedores del producto** (`ProveedoresDelProducto.tsx`): varios proveedores con código y costo por
vínculo y uno principal. El campo «Proveedor» del formulario sigue siendo el principal (`productos.proveedor_id` es su espejo) y las firmas de
`crear_producto` y `actualizar_producto` no cambian. Decisiones, tabla y RPC en [Proveedores](proveedores.md#varios-proveedores-por-producto-msf-530-seguimiento-de-msf-205).

## Filtro «Compatible con» y etiquetas (F-CAT-09, MSF-360, épica MSF-202; migraciones `20270206100101` y `20270206100102`)

Spec: `specs/20270125-100000-catalogo-compatibilidad-y-planillas/` (US1). El campo «Compatible con» del alta/edición **no cambia** (texto separado por comas, `dominio.productos.compatible_con text[]`, hasta 50 valores de 100 caracteres); un test de regresión lo cubre (`FormularioProducto.test.tsx`).

- **Base (aditiva, sin tablas nuevas; Principio VII):** `public.v_productos_listado` suma `compatible_con text[]` **al final**; índice GIN `productos_compatible_con_gin` sobre `dominio.productos(compatible_con)`; `public.listar_compatibles()` (`security definer`, `stable`, solo lectura, exige lectura en Productos, `revoke … from public, anon` + `grant … to authenticated`) devuelve los valores distintos de la organización, ordenados y sin vacíos. Reversión en el encabezado de cada migración.
- **Listado:** selector múltiple «Compatible con» en la barra de filtros (aparece solo si hay valores cargados). Muestra los productos con **alguno** (OR) de los valores elegidos, sin distinguir mayúsculas, combinado con búsqueda, categoría, tienda y disponibilidad. Cada valor del producto se ve como etiqueta bajo el nombre; sin valores no se muestra nada.
- **Mayúsculas:** la base guarda cada valor como se tipeó. El selector agrupa por clave en minúsculas y la consulta envía **todas las variantes guardadas** (`compatible_con && {…}` con el literal entrecomillado y escapado), así se usa el índice GIN y no se altera el dato.
- **Empresa activa (Principio VIII):** al cambiar de empresa se recargan los valores y los productos, se descartan los valores elegidos que ya no existen y se vuelve a la página 1. «Limpiar filtros» limpia también este filtro.
- **«Etiquetas»:** no es una entidad nueva; son los propios valores de «Compatible con» (Decisión 2 de la spec, confirmada por Nicolás).
- **Pruebas:** pgTAP `catalogo_compatible_filtro.test.sql`; Vitest `filtro-compatible`, `FormularioProducto`.
- **Contrato de la vista:** `compatible_con` pasa a ser la última columna de `v_productos_listado` (tras `codigo_barras`); `catalogo_listado.test.sql` y `catalogo_categorias.test.sql` verifican ese orden.

## Duplicar producto (F-CAT-13, MSF-398, épica MSF-218; sin migración)

«Duplicar» es una acción de fila del listado (solo con edición en Productos) que navega a `/productos/create?duplicar_de=<id>`. `lib/duplicarProducto.ts` lee el origen (RLS oculta los de otra organización) y precarga el alta: nombre, descripción, «Compatible con», moneda, precio de lista, categoría y empresas; costo y proveedor solo con acceso a Rentabilidad. SKU y código de barras quedan vacíos, no se copian imágenes ni stock y el producto nace activo. Nada se guarda hasta confirmar: el guardado es `crear_producto` con sus validaciones (el parámetro `duplicar_de` nunca llega al servidor). Origen inexistente o ajeno: aviso y alta vacía. Sin tablas, RPC ni migración; reversión: quitar la acción y el parámetro.

## Revisión de seguridad de la épica MSF-179 (T021, FR-016)

Revisión de `20261022120000` y `20261022120100` (authz-security), sin hallazgos que corregir:

- **Costo y proveedor**: el costo vive solo en `dominio.producto_costos` (RLS por organización y por `rentabilidad`); ninguna vista lo expone (`catalogo_costo_visibilidad.test.sql`). La columna «Costo» solo consulta con `lectura`/`edicion` en `rentabilidad`; las RPC exigen `edicion` en `rentabilidad` para escribir costo.
- **`security definer`** (`private.disponibilidad_producto`, `private.productos_con_stock`): `search_path ''`, objetos calificados, acotadas por `private.organizacion_id()` y por lectura en `productos`; devuelven solo la etiqueta o ids, nunca cantidades. Sin `anon` ni `public`.
- **Cambio de contrato de `crear_producto`/`actualizar_producto`** (alto riesgo): parámetros nuevos al final y opcionales, firmas anteriores compatibles, `revoke … public, anon` + `grant execute … authenticated`; valor de disponibilidad validado (`22023`).
- **Vista `v_productos_listado`**: `security_invoker`, sin `anon`, sin costo; `codigo_barras` solo de la propia organización.
- **Verificación**: `rls_en_toda_tabla` y el test de grants de `anon` (pgTAP) cubren las tablas y RPC; el recorrido Administrador/Operador está en `e2e/catalogo-costo-disponibilidad.e2e.ts` (ver `docs/e2e-app.md`).

## Esquemas de las tablas y vistas del catálogo (Principio VII)

| Objeto | Esquema | Por qué |
|---|---|---|
| `dominio.productos`, `producto_costos`, `producto_imagenes` | `dominio` | Entidades del negocio |
| `dominio.producto_empresa` (F-CAT-07) | `dominio` | Relación de negocio producto↔empresa |
| `dominio.categorias`, `dominio.categorias_empresa` (F-CAT-08) | `dominio` | Estructura de negocio del catálogo |
| `public.v_productos_listado`, `public.v_categorias_productos` | `public` | Vistas `security_invoker` (no son tablas; rige la RLS de las tablas base); las RPC públicas son la superficie que llama la app |

Todas las tablas tienen RLS por organización y por sección, sin privilegios para `anon`; `rls_en_toda_tabla` (pgTAP) las recorre.

## Nota de versiones al integrar la base `dokploy` (MSF-160)

Al integrar la base de deploy a DEV coincidieron cuatro versiones con migraciones propias de la épica. Se renombraron las de la épica (+1 segundo; el contenido no cambió): `20261020120100_catalogo_listado_indices` → `20261020120101`, `20261020130100_catalogo_producto_empresa_rpc` → `20261020130101`, `20261020130200_catalogo_listado_visible_en` → `20261020130201` y `20261020140000_catalogo_categorias` → `20261020140001`. Las migraciones de proveedores `20261019120000_productos_de_proveedor_costo` y `20261019120000_proveedores_empresas` ya se habían renombrado en la épica a `20261021233001`/`20261021233002`; al integrar la base quedaron con los nombres de esta última (`20261019120001`/`20261019120002`, mismo contenido), que es la versión ya aplicada en DEV.

## Diferencias con el prototipo (MSF-160)

- **Categorías de 3 niveles** (raíz, subcategoría y sub subcategoría), igual que el prototipo (Decisión 1 de la spec, revisada: el catálogo real del cliente tiene tres niveles).
- **Sin IVA** en el listado ni en el precio mostrado; el listado no expone costo ni precio.
- **Acciones masivas**: solo las de «Productividad» (mover de categoría, estado y empresas; ver la sección homónima).
- **Precio, Costo y Margen** ya muestran datos reales (ver «Columnas»): «—» solo si falta el dato o el rol no ve Costo y Margen (la columna Stock muestra la disponibilidad, F-CAT-17); el filtro Stock bajo funciona (con acceso a Stock) y «Sin vincular a ML» ya no existe (MSF-611).
- El dominio web de cada tienda no se muestra en «Empresas que lo venden»: `dominio.empresas` todavía no lo guarda.

## Revisión de seguridad de MSF-160 (T030, SC-006)

Revisión de las migraciones `20261020120000`…`20261020140200` (authz-security), sin hallazgos que corregir:

- **RLS y grants**: las tres tablas nuevas tienen RLS por `private.organizacion_id()` y por `nivel_seccion` (`productos` / `categorias`); `producto_empresa` y `categorias_empresa` sin UPDATE; grants por columna; `revoke all … public, anon, authenticated` antes de conceder.
- **`anon`**: sin acceso a las vistas ni a las RPC (`definir_empresas_producto`, `guardar_categoria`, `reordenar_categorias`, `eliminar_categoria`, `asignar_categoria_producto`: `revoke … public, anon` + `grant … authenticated`); las funciones `private.*` de triggers no son ejecutables por nadie.
- **Entre organizaciones**: todas las FK hijas son compuestas con `organizacion_id`; las RPC (`security invoker`) vuelven a acotar por `private.organizacion_id()` y rechazan empresas, padres y categorías ajenas (`22023`, o «no existe» según la función: ver [errores de negocio](errores-negocio-postgrest.md)).
- **Búsqueda**: `%`, `_` y `\` escapados y `, ( ) " *` descartados antes de armar el filtro de PostgREST, con tope de 80 caracteres.
- **Vistas**: `security_invoker = true`, sin costo ni precio.
- **Observación aceptada**: el `DELETE` directo sobre `dominio.categorias` sigue concedido a quien edita la sección (acotado por RLS a su organización); ver «Límites conocidos».

## Productividad: edición masiva (F-CAT-12, MSF-392, migración `20270215100000`)

Spec: `specs/20261103-100000-catalogo-productividad/` (contrato en `contracts/edicion-masiva.md`). Junto con «Duplicar» (F-CAT-13, sección anterior) forma la épica MSF-218; no cambia la matriz de permisos (`docs/permisos-por-rol.md`): ambas acciones exigen `edicion` en Productos.

- **Quién**: solo quien tiene `edicion` en Productos ve las casillas (por fila y «Seleccionar todos» en el encabezado, sobre las filas ya cargadas) y la barra «N seleccionados». Con `lectura` no aparece nada.
- **Acciones**: «Mover de categoría» (árbol de MSF-160, un clic mueve), «Cambiar estado» (Activar / Desactivar, no borra nada) y «Cambiar empresas» (`SelectorEmpresas`: «Agregar a» y «Quitar de»; el resultado por producto es `(actuales ∪ agregar) − quitar`). Los diálogos se cargan de forma diferida.
- **Base**: tres RPC en `public` (`mover_productos_categoria`, `cambiar_estado_productos`, `definir_empresas_productos`), `security invoker`, de 1 a 100 ids recibidos (el tope cuenta los repetidos), atómicas e idempotentes; devuelven cuántos productos cambiaron (si ninguno, el aviso es «No hubo cambios»). Reutilizan las RPC individuales, así que cada producto con cambio real deja su evento de Actividad (`producto.categoria_asignada`, `producto.activado|desactivado`, `producto.empresas_actualizadas`). Sin tablas nuevas (Principio VII); `anon` sin ejecución. Reversión: `drop function` de las tres RPC y de `private.bloquear_productos_masivo`.
- **Desvíos aceptados (decisión de Nicolás)**: RF-CAT-12-1 «seleccionar todos los resultados» no se construye (la casilla marca solo las filas cargadas, tope 100) y RF-CAT-12-3 evento único `producto.edicion_masiva` no existe (un evento por producto con cambio real).
- **Empresa activa (Principio VIII)**: la selección se descarta al cambiar empresa, filtro, búsqueda u orden (pedir más filas con la carga infinita no la descarta), y un diálogo abierto se cierra con aviso.
- **Diferencias con el prototipo**: no se construyen «Marcar destacado», «Enviar al newsletter» ni «Borrar» (el producto se desactiva, no se borra); el texto «hasta 3.er nivel» se omite (el árbol es de 2 niveles); «Cambiar estado» y «Cambiar empresas» no están dibujados y usan el mismo patrón de botón y diálogo.

### Revisión de seguridad de MSF-218 (cierre, SC-004)

Revisión (authz-security) de `20270215100000_catalogo_edicion_masiva.sql`, sin hallazgos que corregir:

- **Sin tablas**: ninguna tabla nueva ni alterada (Principio VII); las RPC viven en `public` y los datos siguen en `dominio` con su RLS.
- **Grants**: las tres RPC con `revoke … from public, anon` y `grant execute … to authenticated`; `anon` no ejecuta nada (lo verifica el test de grants de pgTAP).
- **Authz**: `security invoker`; rigen la RLS y la sección `productos` en `edicion`. Productos o categoría inexistentes o de otra organización: «no existe» (código en [Errores de negocio de las RPC](errores-negocio-postgrest.md)) y nada cambia (atómica); empresa ajena o inexistente: `22023`. Tope de 100 ids **recibidos** (`22023`), medido antes de quitar repetidos (migración `20270215400000`).
- **Concurrencia**: filas bloqueadas en orden de id para evitar interbloqueos entre dos ediciones masivas.
- **Duplicar**: sin RPC ni contrato nuevos; `crear_producto` conserva sus validaciones y `duplicar_de` no llega al servidor.
- **Verificación**: `supabase/tests/database/catalogo_edicion_masiva.test.sql` y `rls_en_toda_tabla`.

## Importar y exportar productos (épica MSF-202)

Índice de la carga y la descarga masivas del catálogo (spec `specs/20270125-100000-catalogo-compatibilidad-y-planillas/`):

- Importar desde CSV (F-CAT-10): [`catalogo-importacion.md`](catalogo-importacion.md).
- Exportar a CSV (F-CAT-11): [`catalogo-exportacion.md`](catalogo-exportacion.md).
- Ambas son solo del Administrador (`es_administrador_de`); el costo y el proveedor exigen además Rentabilidad
  (`docs/permisos-por-rol.md`, no cambia la matriz: no hay acciones nuevas).

### Revisión de seguridad de la épica MSF-202 (T032)

- **Tablas nuevas** (`dominio.importaciones_productos` y `…_filas`, esquema `dominio`): RLS por organización, solo `select`
  para `authenticated`, escritura por RPC `security definer` con `search_path` fijo; `anon` sin privilegios.
- **RPC**: `exportar_productos`, `validar_importacion_productos`, `solicitar_importacion_productos` y
  `obtener_importacion_productos` llevan `revoke … from public, anon` + `grant … to authenticated` y exigen Administrador
  (`42501`). Las `private.*` del worker solo las ejecuta `workers_orquestacion`.
- **Bucket temporal** `productos-importaciones`: privado, solo JPG/PNG/WebP de hasta 2 MB, rutas `<organización>/<clave>/<archivo>`
  acotadas a la organización de la sesión.
- **Inyección de fórmulas**: el CSV exportado y el reporte de errores de la importación pasan por `neutralizarFormula`.
- **Service-role**: no aparece en `apps/web`; solo la usa el worker en `workers/`.
- **Observación (no bloqueante, queda para aparte)**: el bucket se llama «temporal», pero solo se vacía cuando el usuario toca
  «Cancelar» (`importacion-productos.ts`); el worker no borra las imágenes de origen tras aplicar la importación, así que quedan
  guardadas. Es costo de almacenamiento, no riesgo de acceso (bucket privado y acotado por organización). Borrarlas al terminar
  exige cuidar la idempotencia del reintento (CA-CAT-10-7), por eso no se cambió en el cierre.
- Sin hallazgos de acceso que corregir.

## Exportar productos (F-CAT-11)

El Administrador exporta el listado a CSV desde el diálogo «Exportar productos». Detalle en [`catalogo-exportacion.md`](catalogo-exportacion.md).

## Búsqueda sin tildes y SKU de 13 dígitos (MSF-722)

La búsqueda por nombre de Productos, Stock y «Agregar producto» ignora mayúsculas y tildes (columna calculada
`nombre_norm`, migración `20270203120000`, sobre `private.normalizar_busqueda`). Un texto de 13 dígitos se busca por
código de barras **o** por SKU. El buscador de «Agregar producto» avisa «Hay más resultados» al superar los 20.

> Nota (MSF-1106): el alta y la edición de producto suman el campo opcional «Código web» (distinto del SKU) y Productos suma la vista «Por categoría»; el resto de lo descripto acá no cambia. Detalle en [Catálogo, listado y categorías](producto/catalogo-listado-y-categorias.md).

> Nota (MSF-1134): `pages/productos/create.tsx` y `edit.tsx` ya no guardan precios por escala ni ofrecen «Reintentar precios por escala»; las escalas por cantidad se editan en la tarjeta «Descuentos por cantidad» de la ficha (`EscalasCantidad`). Ver [Precios](precios.md).

> Nota (MSF-1088): el alta y la edición de producto suman la tarjeta «Descuento por monto» con el campo opcional «Descuento máximo» (vacío = sin máximo; 0 % = no admite descuento). No cambia ningún precio actual; el resto de lo descripto acá no cambia. Detalle en [Protección de margen](proteccion-margen.md).

> Nota (MSF-1127): el «Código web» del producto también se ve y se puede cambiar desde Control de publicaciones (con edición en Productos). El cambio queda en Actividad como «Editó el producto» y avanza la fecha de actualización del producto.

## Ancho de la tabla (MSF-1144)

A 1280 px y 1440 px la tabla no se desplaza en horizontal: celdas del tema con 10 px laterales y encabezados que bajan de renglón, acciones de fila con `flexWrap`, textos largos con `overflowWrap: 'anywhere'` y, donde hacen falta, `compacta` de `ContenidoAdaptable` (6 px). No se quitó ninguna columna, dato ni acción. Lo verifica `apps/web/e2e/ancho-pantallas.e2e.ts`; criterios en `docs/sistema-de-diseno.md`.

Con acceso a Rentabilidad, el listado de productos suma la columna «Ganancia sobre el costo» (con la marca «Bajo el mínimo») y el filtro «Bajo el mínimo»; sin ese acceso no aparecen. Detalle en [Protección de margen](proteccion-margen.md).
