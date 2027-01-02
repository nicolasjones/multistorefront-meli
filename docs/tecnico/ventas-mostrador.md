---
owner: tecnico
sources:
  - specs/20261027-100000-ventas-mejoras
  - apps/web/src/pages/ventas/mostrador.tsx
  - apps/web/src/lib/ventasMostrador.ts
  - apps/web/src/components/ventas/BuscadorMostrador.tsx
  - apps/web/src/components/ventas/MarcaStock.tsx
  - apps/web/src/components/ventas/ControlCantidad.tsx
  - apps/web/src/components/ventas/ControlCantidad.test.tsx
  - apps/web/src/components/ventas/AvisoBanderaPromociones.tsx
  - apps/web/src/hooks/useBanderaPromociones.ts
  - apps/web/src/lib/avisoBanderaPromociones.ts
  - apps/web/src/lib/presupuestoDesdePedido.ts
  - supabase/migrations/20270202200400_mostrador_buscar_producto.sql
  - supabase/migrations/20270711000000_mostrador_stock_base.sql
  - supabase/migrations/20270711000100_mostrador_busqueda.sql
  - supabase/migrations/20270713000000_mostrador_stock_de_venta.sql
  - apps/web/src/hooks/useStockMostrador.ts
  - supabase/migrations/20261213100100_stock_carga_inicial_rpc.sql
---

# Ventas · venta de mostrador (técnico, MSF-193)

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../ventas-mostrador.md).

Implementación de la épica **MSF-193** (*Ventas y despacho · Ventas mejoras*, spec
`specs/20261027-100000-ventas-mejoras`), historia **F-VTA-31** (Jira **MSF-329**): la **venta de
mostrador con lector de código de barras**. La vista de producto está en
[Venta de mostrador (producto)](../producto/ventas-mostrador.md).

Las otras dos historias de la épica están en
[Precios especiales por cliente (técnico)](ventas-precios-especiales.md) (F-VTA-32 / MSF-340) y en
[Cierre de caja (técnico)](ventas-cierre-caja.md) (F-VTA-33 / MSF-349).

!!! note "Estado"
    Implementado en la rama `dokploy` (rama de integración), **pendiente de merge a `main`**. La migración
    `20270202200400_mostrador_buscar_producto.sql` está solo en `dokploy`; la rama de la épica
    `epic/MSF-193-ventas-mejoras` no la tiene. La historia llegó por la rama `feat/story-MSF-329`
    (PR #637, merge `aafba45e`).
    Alcance de entrega: `refine` y `supabase`. Sin `kestra`, `superset` ni `workers`.

!!! warning "Banda de versiones de las migraciones"
    La migración usa una banda **nueva y mayor** a propósito (`20270202200400`): con los números que
    nombra `tasks.md` (`20261213100100`) quedaba por debajo de la cola ya aplicada en `dokploy` y
    `supabase db push` la rechaza (*«found local migration files to be inserted before the last
    migration on remote database»*); el guard `scripts/verificar-migraciones.mjs` lo marca como «versión
    REUSADA» y `pnpm docs:check` falla. La épica renumeró sus seis migraciones en el commit
    `9b546a58` y corrigió las referencias en `1d6db0d3`.

## Pantallas y rutas

| Ruta | Pantalla | Archivos | Historia |
|---|---|---|---|
| `/ventas/mostrador` | **Venta de mostrador**: campo de búsqueda y escaneo, tabla de líneas, totales y **Cobrar**. | `apps/web/src/pages/ventas/mostrador.tsx`, `apps/web/src/components/ventas/BuscadorMostrador.tsx`, `apps/web/src/lib/ventasMostrador.ts` | F-VTA-31 |

- Menú **Ventas** (`apps/web/src/components/navegacion/destinosPanel.ts`): la épica agrega la entrada
  **«Venta de mostrador»** (`/ventas/mostrador`, icono `QrCodeScannerIcon`, `seccionPermiso: 'ventas'`),
  primera del grupo.
- Guarda de ruta (`apps/web/src/App.tsx`): `RequiereAccesoSeccion seccion="ventas" nivelMinimo="edicion"`
  — con `ventas` en solo lectura la ruta muestra **«Acceso restringido»**.
- Componente de campo: `BuscadorMostrador` (`apps/web/src/components/ventas/BuscadorMostrador.tsx`),
  un `TextField` con foco automático que se limpia tras cada lectura y un botón **Agregar**; el
  `submit` al `Enter` resuelve igual que el teclado (un lector USB «tipea» el código y manda `Enter`).

## Modelo de datos

La historia **no crea ni altera tablas**: la base ya tenía el producto con EAN-13, el comprobante, las
líneas y el libro de cobros.

| Objeto | Esquema | Estado | Cambio |
|---|---|---|---|
| `dominio.productos` | `dominio` | existente | Sin cambio: se lee `codigo_barras` (EAN-13, índice único `productos_org_codigo_barras_uidx`), `nombre`, `sku` y `activo`. |
| `dominio.comprobantes_venta` | `dominio` | existente | Sin cambio: la venta en curso es una factura `borrador` de canal Mostrador (MSF-159). |
| `dominio.comprobantes_venta_lineas` | `dominio` | existente | Sin cambio: las líneas se guardan con `guardar_lineas_comprobante` (MSF-159). |
| `dominio.cobros_comprobante` | `dominio` | existente | Sin cambio: el cobro del mostrador lo registra `registrar_cobro` (MSF-195). |
| `dominio.clientes` | `public` | existente | Sin cambio: se lee el cliente «Consumidor final» (`es_consumidor_final = true`, no archivado). |
| `public.buscar_producto_por_codigo_barras(text)` | `public` (RPC) | **nueva** | Función de plataforma que resuelve el producto por EAN-13. No es una tabla. |

El DER completo está en [Datos y DER](datos.md#ventas-mejoras-msf-193).

## RPC

### `public.buscar_producto_por_codigo_barras` (FR-001)

Migración `20270202200400_mostrador_buscar_producto.sql`.

```sql
public.buscar_producto_por_codigo_barras(p_codigo_barras text)
  returns table (producto_id uuid, nombre text, sku text, codigo_barras text)
```

- `security definer` + `set search_path = ''`: el aislamiento lo hacen el filtro por organización de la
  sesión y el gate de sección, no la RLS del llamador.
- **Gate**: exige `private.nivel_seccion('ventas') = 'edicion'` en la empresa activa. Sin `ventas` en
  edición responde `42501` («Tu rol no puede vender en el mostrador de esta tienda»). Con la sesión sin
  organización responde `42501`.
- **Formato**: valida EAN-13 con `^[0-9]{13}$`; otro formato responde `22023` con
  `hint = 'codigo_barras'`.
- **Resolución**: solo `dominio.productos` de la organización de la sesión y `activo = true`. Sin
  coincidencia **no devuelve filas** (la pantalla muestra «Producto no encontrado», CA-VTA-31-1): no
  distingue entre «no existe» y «es de otra organización».
- **Privilegios**: `revoke execute … from public, anon` + `grant execute … to authenticated`. No expone
  costo ni datos de otra organización.

### `public.buscar_productos_mostrador` (F-VTA-40, MSF-1112)

Migración `20270711000100_mostrador_busqueda.sql` (spec `MSF-1111-venta-de-mostrador`). Sugerencias del buscador sin lector.

```sql
public.buscar_productos_mostrador(p_empresa_id uuid, p_q text, p_limite integer default 8)
  returns table (producto_id uuid, nombre text, sku text, codigo_web text, codigo_barras text,
                 precio_con_iva numeric, disponible integer, estado_stock text)
```

- `security definer` + `search_path = ''`. Exige `private.nivel_ventas_en_empresa(p_empresa_id) = 'edicion'` (el nivel **por
  empresa** de `guardar_lineas_comprobante`): sin sesión, otra organización, otra empresa, solo lectura o empresa nula responden
  el mismo `42501`. Un texto de más de 100 caracteres, o de menos de 2 una vez normalizado, responde `22023`.
- Universo: productos **activos** de la organización. Sin mayúsculas ni tildes (`private.normalizar_busqueda`); la
  comparación es por `strpos`, así que `%`, `_` y `\` son texto. Nombre por subcadena o similitud `pg_trgm`; SKU y código web
  por subcadena; código de barras igual o subcadena desde 4 dígitos. Orden: código exacto, SKU o código web que empieza con lo
  escrito, el resto por similitud y nombre. Tope de 1 a 20 (8 por defecto).
- `disponible` y `estado_stock` (`disponible`, `stock_bajo`, `sin_stock`, `a_pedido`) son los del depósito que la base asigna a
  una línea sin depósito (`private.deposito_mostrador`: el por defecto de la organización, activo y con venta para la tienda);
  `private.stock_mostrador` calcula `cantidad - reservado` (mínimo 0) con la regla de `estado_stock` del listado. **El mínimo no
  sale** y no hay costos ni otros depósitos. Un rol de mostrador sin la sección Stock ve el disponible de los productos que busca
  (riesgo declarado en la spec, D3).
- `precio_con_iva`: `private.precio_linea_venta` (con la compuerta de sesión del guardado: si no pasa, el precio es nulo y la pantalla muestra «—») con 1 unidad y el cliente «Consumidor final» de la organización, con la regla
  de IVA del guardado de líneas (exento = 0, redondeo de línea); coincide con la línea una vez agregada. Nulo si no hay
  Consumidor final o el producto no tiene precio.
- `revoke … from public, anon` + `grant execute … to authenticated`. No registra actividad. Las dos funciones `private` de apoyo
  no tienen privilegios para `authenticated` ni `anon`.
- Pantalla: `BuscadorMostrador` (combobox MUI) pide con 250 ms de retardo desde 2 caracteres, ignora respuestas viejas y al
  cambiar de tienda cierra y limpia las sugerencias; un texto de **13 dígitos exactos** + Enter sigue por el escaneo exacto
  (`buscar_producto_por_codigo_barras`); cualquier otro texto busca y Enter o «Agregar» agregan la primera sugerencia. Lo elegido
  y lo escaneado comparten una sola cola. Un texto de menos de 13 dígitos dejó de ser el error «13 dígitos».
- **`public.stock_de_venta_mostrador(p_comprobante_id uuid)`** (MSF-1113, F-VTA-41): devuelve `linea_id, producto_id, deposito_id,
  disponible, estado_stock` por línea de la venta (sin las `sin_stock` de Service), con el disponible del **depósito que la base
  guardó en la línea** (no la suma de depósitos) y el estado de `private.stock_mostrador` (`sin_stock`, `stock_bajo`, `disponible`,
  `a_pedido`). `security definer` + `search_path = ''`; exige `ventas` en `edicion` en la empresa del comprobante y que sea un
  **borrador de factura**; **un único `42501`** (sin sesión, ajeno, inexistente, sin permiso o ya cerrado: no se revela si existe).
  No devuelve el mínimo ni costos ni otros depósitos; solo lectura, sin actividad. `revoke … from public, anon` + `grant execute … to
  authenticated`. **No** toca `guardar_lineas_comprobante` ni `confirmar_comprobante` (T029).
- Pantalla (F-VTA-41): `useStockMostrador` pide el stock por (tienda, venta, versión `updated_at`), así que se vuelve a leer tras cada
  guardado de líneas y al cambiar la tienda o la venta se descarta lo viejo. La columna **Stock** usa `MarcaStock`
  (`marcaDeStock(estado, disponible, cantidad)`: `a_pedido`, «Sin stock», «Hay N», «Stock bajo · N», «N disponibles»). Con alguna línea
  `lineaSinStockSuficiente` se muestra el aviso (`role="alert"`) y **Cobrar** se deshabilita (con `aria-describedby` al aviso; también
  mientras la lectura está en curso). Si la lectura falla: aviso con «Reintentar» y **Cobrar** no se bloquea (D9). Un rechazo del
  servidor al cobrar (`P0001`, hint `stock`) muestra su mensaje, vuelve a leer el stock y no cobra. La base rechaza cantidad fuera de
  1–9.999.999 y más de 200 líneas con `22023` (hint `cantidad`/`lineas`): la pantalla lo traduce y conserva lo anterior.
- Reversión (migración posterior): `drop function public.stock_de_venta_mostrador(uuid);
  drop function public.buscar_productos_mostrador(uuid, text, integer);
  drop function private.stock_mostrador(uuid, uuid, uuid, uuid); drop function private.deposito_mostrador(uuid, uuid);`.

## Reglas de negocio

### La venta en curso (FR-002, FR-003)

- **No se crea un borrador al abrir la pantalla**: el comprobante nace en el **primer escaneo** que
  resuelve un producto, con `crear_comprobante` (MSF-159) como factura `borrador`, canal **Mostrador**,
  cliente **Consumidor final** por defecto y la **empresa activa**.
- El cliente por defecto se resuelve con `obtenerConsumidorFinal()`: el cliente de la organización con
  `es_consumidor_final = true` y no archivado. Si la organización no tiene ese cliente, la pantalla avisa
  «No hay un cliente «Consumidor final» en tu organización. Pedile a un administrador que lo cree.» y no
  arma la venta.
- **Cada escaneo agrega una línea** con `guardar_lineas_comprobante`: cantidad 1; si el producto ya
  estaba en la venta, **incrementa** la cantidad y no duplica la línea (caso borde de la spec). Para que
  eso funcione, la línea nueva reutiliza el `deposito_id` que la base ya guardó en la venta
  (`depositoParaAgregar`): si se mandara `null`, el segundo escaneo del mismo producto no encontraría la
  línea guardada y la duplicaría.
- **Cola de escaneos**: un lector USB manda el siguiente código mientras el anterior todavía se resuelve.
  Los códigos se encolan (`pendientes` en `apps/web/src/pages/ventas/mostrador.tsx`) y se procesan en
  orden, cada uno con la tienda en la que se leyó: no se pierde ninguno y la venta no queda con el total
  corto.
- **Precios y totales los calcula la base**: la pantalla no calcula nada. La línea muestra el precio
  **con** IVA (derivado de `alicuota_porcentaje` solo para mostrar, `precioConIva`); abajo un solo «Total» (`total_con_iva` de la base,
  que es lo que se cobra). La suma de subtotales redondeados puede diferir centavos del total: manda la base.
- **Cantidad y quitar (F-VTA-42, MSF-1114)**: `ControlCantidad` («−», campo «Cantidad», «+») y «Quitar» por línea usan
  `cambiarCantidadLinea` y `quitarLinea` (`ventasMostrador.ts`), que vuelven a guardar las líneas con `guardar_lineas_comprobante`
  y la versión (`updated_at`) y releen la venta; la base reprecia. Una línea se identifica por producto y depósito (el guardado la
  recrea y su id cambia). La cantidad escrita se guarda al salir del campo o con Enter; vacía, 0, negativa, decimal o mayor a
  9.999.999 no se guarda y vuelve a la última válida sin llamar a la base. «−» y «+» viajan como cambio relativo (`delta`) y se resuelven al procesar la cola sobre la cantidad vigente de la venta (acotada de 1 a 9.999.999), así dos toques seguidos suman dos. Los cambios entran en la misma cola que los escaneos y «Cobrar» se deshabilita mientras haya algo sin terminar (`enCola`). Ante
  `PT412`/`precios_cambiaron` se avisa y se relee la venta. Quitar la última línea deja la venta vacía sobre el mismo borrador. Cada
  cambio registra un `comprobante.editado` (volumen aceptado, D15).

### Cobrar (FR-004)

1. `confirmar_comprobante(comprobante_id)` (MSF-159) — confirma la factura.
2. `registrar_cobro(comprobante_id, { forma_pago_id, cuenta_cobro_id, importe })` (MSF-195) — registra el
   cobro por el total (`total_con_iva`).

- La **forma de pago** se elige en la pantalla (las activas de la tienda); si la forma **exige cuenta de
  cobro**, aparece también el campo **Cuenta de cobro** y sin elegirlo el botón **Cobrar** queda
  deshabilitado.
- **Reintento sin duplicar**: si el cobro falla después de confirmar, la pantalla guarda el
  `confirmadaId` y el reintento **no vuelve a confirmar** ni habilita agregar más productos; el mensaje es
  «La venta se confirmó pero no pudimos registrar el cobro. Probá de nuevo: no se duplica la venta.»
- Si el rol no puede registrar cobros en esa tienda, la pantalla avisa «Tu rol no puede registrar
  cobros en esta tienda.» y **Cobrar** queda deshabilitado.

### Empresa activa (FR-005, Principio VIII)

- La venta es **de una sola tienda**: con «Todas mis empresas» la pantalla pide elegir una
  («Elegí una tienda… La venta de mostrador es de una sola tienda: elegila en la barra superior.»).
- Al **cambiar de empresa** la venta en curso se **descarta con aviso**: «Cambiaste de tienda: se
  descartó la venta en curso (…). Empezá una nueva escaneando un producto.» El borrador ya creado
  queda en Comprobantes como `borrador`; no se cobra ni se guarda bajo la otra empresa.
- Si la tienda cambia mientras un escaneo está en vuelo, la respuesta vieja se descarta: la venta no se
  muestra ni se cobra bajo la nueva tienda y se avisa.

### Permisos

| Acción | Requisito |
|---|---|
| Ver la pantalla | `ventas` en **edición** en la empresa activa (guarda de ruta y RPC). |
| Escanear y agregar líneas | La misma RPC; con solo lectura responde `42501`. |
| Cobrar | `registrar_cobro` de MSF-195 por empresa; la pantalla consulta `puedeRegistrarCobro`. |

La épica **no agrega** filas a `public.permisos_rol_accion`: reutiliza las acciones `ventas` (edición) y
`registrar_cobro` de MSF-195.

## Actividad

La venta de mostrador **no registra eventos propios**: reusa los de MSF-159 (`comprobante.editado`) y de
MSF-195 (`comprobante.cobro_registrado`). No hay evento de «venta de mostrador».

## Pruebas

- **pgTAP** `supabase/tests/database/ventas_mostrador.test.sql` (`pnpm test:db`): la RPC resuelve solo
  productos de la organización, ignora los inactivos, el código inexistente devuelve sin filas, el
  formato no EAN-13 se rechaza, el rol sin `ventas` en edición no accede y `anon` no ejecuta. La RPC no
  crea ni altera tablas, así que `rls_en_toda_tabla` sigue verde.
- **Vitest** (`pnpm test:web`): `apps/web/src/lib/ventasMostrador.test.ts` y
  `apps/web/src/pages/ventas/mostrador.test.tsx` (incremento de la línea con el depósito real, cola de
  escaneos, descarte al cambiar de tienda, error al cargar las formas de pago, precios con IVA con un solo total, y cantidad y quitar con toques seguidos,
  cola y cambio de tienda) y `apps/web/src/components/ventas/ControlCantidad.test.tsx`.
- **E2E** (`pnpm test:e2e`): `apps/web/e2e/ventas-mostrador.e2e.ts`, rótulo
  **`[MSF-329:T007] [F-VTA-31#1]`**. Siembra con la API admin desde Node (la service-role key nunca
  llega al navegador) y **se omite** si no hay `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY` locales: no
  corre en el CI público. Incluye cambiar la cantidad, ver el total recalculado y quitar (F-VTA-42); no cobra.

## Cómo probarlo

### Prerrequisitos

- Stack local: `pnpm dev:supabase` (Postgres + Auth) y `pnpm dev` (panel en `http://localhost:5173`).
- Sesión con **Ventas en edición** en la empresa activa (rol **Mostrador** o **Administrador**), con al
  menos una **forma de pago activa** en la tienda.
- Un producto **activo** con **código de barras EAN-13 de 13 dígitos** cargado (por ejemplo
  `7790001000011`) y un cliente «Consumidor final» en la organización (lo crea el sistema al dar de alta
  la organización).
- Para el E2E: `SUPABASE_URL` y `SUPABASE_SERVICE_ROLE_KEY` del stack **local**.

### Pasos (a mano, en el panel)

1. Entrá con tu usuario y elegí en la barra superior una **tienda concreta** (no «Todas mis empresas»).
2. Andá a **Ventas → Venta de mostrador**. Se ve el campo «Escaneá el código de barras o buscá por nombre o código web» y el
   aviso «Todavía no hay productos».
3. Escribí el EAN-13 del producto y apretá `Enter` (o el botón **Agregar**). **Se tiene que ver** una
   fila en la tabla con el nombre del producto, cantidad **1**, el precio y el subtotal con IVA; abajo,
   un solo «Total».
4. Escribí **el mismo código** otra vez y apretá `Enter`. **Se tiene que ver** la misma fila con
   cantidad **2** (no dos filas).
5. Escribí un código de 13 dígitos que no exista (por ejemplo `0000000000000`) y apretá `Enter`. **Se
   tiene que ver** el mensaje «Producto no encontrado» en el campo de escaneo.
6. Escribí «joy» (o parte del nombre, código web o SKU de un producto cargado) y apretá `Enter`. **Se tiene que ver** la lista
   de sugerencias y, al apretar `Enter`, el primer producto agregado a la venta.
7. Elegí la **Forma de pago** (si la forma exige cuenta, elegí también la **Cuenta de cobro**) y hacé
   clic en **Cobrar**. **Se tiene que ver** el aviso «Venta cobrada · <número> · <importe>» y la tabla
   de líneas vacía de nuevo.
8. Cambiá de tienda en la barra superior. **Se tiene que ver** que la venta en curso se descarta con
   aviso y que no queda nada de la tienda anterior.

### Pasos (a nivel de base, pgTAP)

```bash
pnpm dev:supabase          # base local
pnpm test:db               # corre supabase/tests/database/ventas_mostrador.test.sql
```

Con la base a mano, la comprobación del aislamiento se puede hacer con el cliente SQL de Supabase
Studio, con la sesión de un usuario **autenticado** de la organización de ejemplo:

```sql
-- 1. Resuelve el producto de la organización (FR-001).
select * from public.buscar_producto_por_codigo_barras('7790001000011');

-- 2. Código inexistente: no devuelve filas (no es un error).
select * from public.buscar_producto_por_codigo_barras('0000000000000');

-- 3. Formato inválido: 22023 con hint 'codigo_barras'.
select * from public.buscar_producto_por_codigo_barras('123');

-- 4. Sin sesión de organización: 42501.
select * from public.buscar_producto_por_codigo_barras('7790001000011');
```

### Resultado esperado

- **Given** un producto activo con EAN-13, **when** el vendedor escanea el código, **then** se agrega
  una línea al comprobante de mostrador (cantidad 1; si ya estaba, se incrementa) — CA-VTA-31-1.
- **Given** un código de barras inexistente, **when** el vendedor escanea, **then** se muestra
  «Producto no encontrado» — CA-VTA-31-1.
- **Given** la venta de mostrador, **then** el comprobante nace como factura con canal Mostrador,
  cliente **Consumidor final** por defecto y la empresa activa preseleccionada.
- **Given** líneas cargadas, **when** el vendedor pulsa «Cobrar», **then** se confirma la factura y se
  registra el cobro por el total.

### Cómo automatizarlo

- **Ya existe**: `apps/web/e2e/ventas-mostrador.e2e.ts` con el rótulo **`[MSF-329:T007] [F-VTA-31#1]`**
  (escaneo agrega la línea; código inexistente muestra «Producto no encontrado»; buscar por SKU y apretar Enter agrega la primera sugerencia). Corre solo contra el
  stack local.
- **Pendiente de automatizar**: la cobertura de la **cola de escaneos** y del **descarte al cambiar de
  tienda** está en Vitest (`apps/web/src/pages/ventas/mostrador.test.tsx`), no en E2E. Cuando se quiera
  un E2E de esos dos casos, el rótulo a asignar es **`[MSF-329:T007]`** (mismo archivo).

## Reversión

Migración **aditiva**; el encabezado trae la reversión:

```sql
drop function public.buscar_producto_por_codigo_barras(text);
```

No hay tablas ni datos que respaldar: la RPC no altera ninguna. La venta de mostrador no crea
comprobantes propios (usa los de MSF-159), así que revertir la historia no deshace ventas ya cargadas.

## Aviso de cambio de la bandera de promociones (MSF-937)

Con una venta abierta, el mostrador avisa si la bandera `promociones_precio` cambió desde que se abrió la
venta. Es solo de interfaz: la base ya rechaza una vez con `precios_cambiaron` al confirmar (detalle en
[Ventas · comprobantes](../ventas-comprobantes.md)).

- `apps/web/src/hooks/useBanderaPromociones.ts`: lee la bandera al montar y, mientras hay venta abierta, al volver
  a la pestaña y cada 60 s (`INTERVALO_RELECTURA_BANDERA_MS`); dos eventos de «volver» dentro de 1 s cuentan
  como una sola lectura. Si una lectura falla conserva la última conocida.
- `apps/web/src/pages/ventas/mostrador.tsx` (`INTENTOS_BASE_BANDERA = 4`): la base de comparación sale de una
  lectura nueva hecha al abrir la venta; si falla, reintenta con espera creciente hasta 4 veces y, agotado, no hay
  base y no se avisa.
- `apps/web/src/lib/avisoBanderaPromociones.ts`: `avisoCambioBandera(alAbrir, actual)` devuelve el texto de
  «activadas» o «desactivadas», o `null` si no hay cambio o falta alguna lectura (ante la duda no inventa un cambio).
  El aviso se muestra con `components/ventas/AvisoBanderaPromociones.tsx`.
- `obtenerConsumidorFinal(organizacionId?)` (`apps/web/src/lib/ventasMostrador.ts`) filtra explícitamente por la
  organización cuando se le pasa (la usa `presupuestoDesdePedido.ts`); sin argumento depende solo de la RLS.

## Fuera de alcance

- **Editar el cliente de la venta**: la venta de mostrador es a «Consumidor final»; no hay pantalla para
  cambiarle el cliente al comprobante.
- **Cobrar en cuotas o con cuentas de cobro Multiple**: la pantalla cobra el total de una vez.
- **Aplicar un descuento al mostrador**: el descuento por cliente (F-VTA-32) se aplica en el cálculo de
  la línea, pero la venta de mostrador es siempre a «Consumidor final», que no tiene descuento.
- **Impresión del ticket**: la impresión de comprobantes es de MSF-213
  ([Impresión (técnico)](ventas-impresion.md)).
- **Pedidos deDelivery, preventa y reservas**: no pertenecen a esta historia.
- **Gastos**: la pantalla `VentasGastos.dc.html` del prototipo no corresponde a esta épica ni a ninguna
  de sus historias.

## Pendientes

- **TODO (Documentación · Owner: agente Documentador)**: faltan las **capturas** de la pantalla
  `/ventas/mostrador` en `docs/producto/img/ventas-mostrador/` (no existe esa carpeta). El comando para
  regenerar las capturas del manual **existe**: `pnpm docs:capturas` (`package.json` raíz, que delega en
  `apps/web/package.json:13`, `playwright test -c playwright.capturas.config.ts`; guiones en
  `apps/web/e2e/capturas/`), pero ninguno de esos guiones cubre `/ventas/mostrador`, y requiere el stack
  local levantado (`pnpm dev:supabase` + `pnpm dev`). **No se inventaron imágenes.** Para completarlas:
  sembrar un producto con EAN-13 y una forma de pago y capturar (1) la pantalla vacía, (2) la pantalla
  con líneas y totales, (3) el mensaje «Producto no encontrado», (4) el aviso de descarte por cambio de
  tienda.

## Descuento por total de la compra en el mostrador (F-PRE-23)

El mostrador reutiliza los helpers de `lib/ventasLineas.ts`: la leyenda de cada línea suma «Por monto −N %» (`marcaTotalLinea`) cuando el servidor aplicó un tramo, y el rechazo de cobro `PT412` con detalle `descuento_total` o `descuento_maximo` muestra el aviso del descuento (`mensajeDePreciosCambiaronCobro`). El prototipo `VentasMostrador.dc.html` no tiene tramo, por eso no hay frase del total. Al cambiar de empresa la venta en curso se descarta con aviso. Detalle en [Precios](../precios.md).
