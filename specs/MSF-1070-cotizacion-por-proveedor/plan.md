# Plan: Cotización por proveedor (MSF-1070)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historias**: F-PRE-16 (MSF-1071), F-PRE-17 (MSF-1072), F-PRE-18 (MSF-1073, en dos fases).

## Enfoque

- **Aditivo y al leer**: nada de lo guardado se reescribe. La nueva fuente de dólar entra por **un punto único** (`private.cotizacion_producto`) y se cambia, función por función, cada lugar que hoy llama a `private.a_pesos` con un producto a mano. El General no se toca.
- **Orden por riesgo**: 1) tablas y pantalla de gestión (sin efecto en precios), 2) cargas por tipo e historial (el valor propio ya se registra en la fase 1; sin efecto en precios: nadie usa aún el dólar del proveedor; vistas previas con `a_pesos_con_tasa`), 3) el motor (único paso que cambia lo que se ve, con su gate de catálogo primero), 4) superficies restantes. Cada fase se mergea y verifica sola.
- **Sin bandera**: las asignaciones nacen vacías (sin fila = USD + General), así que el comportamiento es idéntico al de hoy hasta que el administrador asigne un dólar. Es la forma de reversión funcional: borrar las asignaciones.

## Esquemas (Principio VII; re-verificado en spec, plan y tareas)

`tipos_dolar`, `proveedor_moneda_dolar` y las columnas nuevas de `cotizaciones` → `dominio` (dato de negocio). RPC → `public`. Cálculo → `private`. Ninguna tabla va a `public`.

## Modelo (resumen; el DER completo está en la spec)

- `dominio.tipos_dolar(id, organizacion_id, nombre, valor numeric(14,4) check (valor between 1 and 1000000), activo, creado_por, creado_en, updated_at)`; `unique (id, organizacion_id)`; índice único `(organizacion_id, lower(nombre))`; `check` que impide «general» y «propio».
- `dominio.proveedor_moneda_dolar(proveedor_id unique, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio check (between 1 and 1000000), updated_at)`; coherencia por `check` (modo `tipo` ⇒ tipo y sin valor propio; `propio` ⇒ valor y sin tipo; `general` ⇒ ninguno; moneda `ARS` ⇒ modo `general`).
- **Claves foráneas**: `proveedor_moneda_dolar → proveedores (proveedor_id, organizacion_id)` **`on delete cascade`** (es configuración); `→ tipos_dolar (tipo_dolar_id, organizacion_id)` **`no action`**; `cotizaciones.tipo_dolar_id` y `.proveedor_id` **`no action`**. Consecuencias probadas con pgTAP: borrar una organización sigue funcionando (todo cae por `cascade` de `organizaciones`); un proveedor con asignación se puede eliminar (cae la asignación); uno con valor propio en el historial no se elimina (se desactiva, como hoy lo permite `activo`); un tipo con proveedores o historial no se elimina (la RPC lo explica).
- **Carrera tipo↔asignación**: `guardar_tipo_dolar` (desactivar), `eliminar_tipo_dolar` y `asignar_dolar_proveedor` toman `select … for update` sobre la fila del tipo; `asignar` verifica `activo` en esa transacción.
- `dominio.cotizaciones`: `tipo_dolar_id`, `proveedor_id`, `tipo_dolar_nombre`, `productos_alcanzados int default 0`, `check (tipo_dolar_id is null or proveedor_id is null)`; índice `(organizacion_id, tipo_dolar_id, proveedor_id, cargada_en desc)`. El trigger append-only `cotizaciones_inmutable_fila` compara la fila entera (`to_jsonb(new)`), así que ya cubre las columnas nuevas: se verifica con un pgTAP, no se reescribe.
- **Variación por serie**: `listar_cotizaciones` calcula la variación con `partition by tipo_dolar_id, proveedor_id` antes de filtrar y paginar; el General solo se compara con el General (también para el aviso de Inicio y la variación inusual).
- RLS: `organizacion_id = private.organizacion_id()` y `nivel_seccion('cotizacion_dolar')` ≥ `lectura`; sin política de escritura; `revoke all … from public, anon, authenticated`; `grant select … to authenticated`; `grant … to service_role`; cada tabla nueva tiene filas en `private.exportacion_total_columnas` **en la misma migración que la crea**, partiendo de la última versión vigente en `origin/dokploy` (trampas T1, T4, T6).
- **Eventos de actividad** (y su seed en `registro_inalterable.test.sql`) viajan en la migración de cada RPC que los emite.
- **Listado «Por proveedor»**: RPC `security invoker` que exige `proveedores`≥lectura y `cotizacion_dolar`≥lectura; devuelve nombre, moneda, dólar, valor y conteo (bajo RLS), sin CUIT ni contacto.
- **Anulación de costos en el servidor**: `previsualizar_dolar_proveedor` devuelve `null` en `Costo USD`, `Costo hoy` y `Costo nuevo` si falta `rentabilidad`≥lectura.
- **Confirmación por `confirmacion_pct`**: `guardar_cotizaciones_tipos` y `asignar_dolar_proveedor` calculan en el servidor la variación (valor del tipo; dólar efectivo del proveedor antes y después) y exigen `p_confirmar`; sin él, error `22023` con el detalle. Tope de rango por `check`.

## Migraciones (numeración por encima de la máxima de `origin/dokploy`, hoy `20270613000400`; se re-verifica y renumera al implementar cada fase)

**Numeración vigente de migraciones: la de este plan** (`20270614…`); `tasks.md` conserva `20270609…` en T002, T004, T006, T013 y T020, y se alinea al consolidar en el PR de cierre. **Paso obligatorio de T031:** reemplazar en `tasks.md` toda numeración `20270609…` por la de este plan (`20270614…`, o la que corresponda tras re-verificar contra `origin/dokploy`) y corregir la redacción de T002 («filas en `private.exportacion_total_columnas`», no `conjuntos_exportacion_total()`) y la de T016 (quitar «y exportación»: el historial de cotizaciones nunca tuvo exportación, ver `spec.md` US2·7); `pnpm tareas:check` no lo detecta, por eso queda escrito acá.

| Migración | Fase | Contenido (reversión en el encabezado) |
|---|---|---|
| `20270614000100_tipos_dolar.sql` | 1 | Tabla, RLS, grants, exportación, eventos y RPC `guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar` |
| `20270614000200_cotizaciones_tipo_dolar.sql` | 1 | Columnas y `check` en `cotizaciones`, filtro del General en **todo** lector existente (`cotizacion_vigente`, aviso de Inicio, variación, `listar_cotizaciones`, analítica) y variación por serie |
| `20270614000300_proveedor_moneda_dolar.sql` | 1 | Tabla, RLS, grants, exportación, eventos, RPC `asignar_dolar_proveedor` (escribe el valor propio en el historial; `p_confirmar`) y `listar_proveedores_dolar` |
| `20270614000400_guardar_cotizaciones_tipos.sql` | 2 | `private.a_pesos_con_tasa(importe, moneda, tasa)` (pura), `previsualizar_cotizaciones_tipos`, `guardar_cotizaciones_tipos` (con evento y seed), `previsualizar_dolar_proveedor`, filtro por tipo en `listar_cotizaciones` (se recrea con `p_tipo` y `p_buscar`; sin ellos devuelve lo de siempre), `private.cambios_tipos_dolar` (validación del JSON de cambios) |
| `20270614000500_cotizacion_producto.sql` | 3 | `private.cotizacion_producto(p_producto, p_empresa)` y `a_pesos_producto` (definer, `search_path = ''`; `grant execute … to authenticated`; `revoke … from public, anon`) |
| `20270614000600_precio_costo_dolar_proveedor.sql` y siguientes, una por familia (`…000700_precios_central_final`, `…000800_precio_propio_promociones_listas`, `…000900_tienda_y_presupuesto`, `…001000_comprobantes`, `…001100_analitica_margen`, `…001200_simulador_impacto`) | 3 | `create or replace` con la **definición vigente** más el cambio. En vistas de listado (`productos_precio_costo`) el dólar se resuelve con `left join` a las tablas nuevas en SQL puro; `cotizacion_producto` se reserva para consultas por producto |

**Reversión** — fase 1: `drop function` de las RPC nuevas; restaurar los lectores de `cotizaciones` a su cuerpo anterior; `drop table proveedor_moneda_dolar, tipos_dolar` (exportar antes) y `alter table cotizaciones drop column` de las cuatro columnas **solo si no hay filas con tipo o proveedor**. Fase 2: `drop function` de las RPC y de `a_pesos_con_tasa`. Fase 3: restaurar cada función a su cuerpo anterior (se cita la migración de origen en el encabezado) y borrar las funciones nuevas; no hay datos que migrar. La reversión **funcional** es borrar las asignaciones (sin fila = USD + General).

**Fase 2 · historial**: carga por tandas con «Cargar más» (`listar_cotizaciones` pagina por cursor; no devuelve el total), así que el contador de la pantalla es el de las filas mostradas y no un total del servidor; la variación se calcula por serie antes de paginar y la primera carga de un tipo se mide contra el valor que tenía al crearlo (crear un tipo no escribe historial).

**Fase 2 y el motor**: las vistas previas usan `a_pesos_con_tasa` con el dólar hipotético, así que no dependen de la fase 3; hasta que F-PRE-18a se entregue, la interfaz rotula «Todavía no se aplica a los precios» y la tarea T030 retira el rótulo.

## Lectores de `cotizaciones` y lugares de conversión (inventario)

El inventario se **genera por código** (no a mano) y vive en un test pgTAP `supabase/tests/database/cotizacion_producto_catalogo.test.sql`: recorre `pg_proc`/`pg_views` buscando `a_pesos(` y compara con una lista explícita de excepciones (General: carga, vista previa del General, aviso de Inicio, `cotizacion_sugerida`). Familias cubiertas: costo y margen (`productos_precio_costo`), precio central y final (`precio_para*`, `precio_final_publico*`, `precio_sin_sesion`), precio propio y promociones, listas de cliente, motor de presupuesto y tienda, comprobantes (`confirmar_comprobante*`, `guardar_lineas_comprobante`), analítica y márgenes, simulador e impacto del dólar. Del lado web: `lib/precios.ts`, `lib/productosListado.ts`, `components/precios/*`, `FormularioProducto`, `pages/ventas/presupuestos.tsx`, `tienda-publica/lista/DialogoPresupuesto.tsx`, `lib/tiendaPedido.ts` y la tarjeta del Inicio: ninguno convierte por su cuenta; muestran lo que devuelve el servidor (se verifica con un grep guardián en Vitest y se corrige lo que convierta en el cliente).

## Seguridad (resumen; decisiones D7, D8, D10, D11, D13)

Conversión `definer` que deduce la organización del producto (cuatro perfiles probados: otra organización, cliente de tienda, `anon`, vía definer); tablas nuevas sin acceso de `anon`; escritura solo por RPC con `cotizacion_dolar` = `edicion`; confirmación por `confirmacion_pct` en el servidor; `cargada_por` fijado por la base; costos solo con `rentabilidad`; listado sin CUIT ni contacto y conteo bajo RLS; historial con `check` de exclusión y triggers append-only extendidos; `cotizacion` de línea solo la calcula el servidor; `cotizacion_dolar` es sección de organización (quien edita tipos mueve precios de todas las empresas, como ya ocurre con el General) y se prueba el rol acotado por empresa.

## Pruebas por riesgo

- **pgTAP (TDD primero)**: dólar efectivo (casos R1), aislamiento entre organizaciones, permisos por rol, `anon`, integridad referencial (`no action`/`cascade`, FK compuestas), confirmación por `confirmacion_pct`, concurrencia por tipo, cargar un tipo no cambia `cotizacion_para`, comprobante confirmado inmutable, catálogo de `a_pesos`.
- **Vitest**: vista «Por proveedor», diálogos, vista previa, historial con filtro y «Cargar más», **cambio de empresa activa**, permisos (lectura/edición/sin `rentabilidad`).
- **E2E (Playwright)**: crear tipo → asignarlo a un proveedor → ver costo y precio de un producto cambiar → confirmar una venta y verificar su cotización guardada.
- **Documentación**: `docs/cotizacion-por-proveedor.md`, ayuda y manual con capturas (`pnpm docs:capturas`), `docs/roadmap-template.md` al cierre.

## Fases

1. **F-PRE-16** · tipos y asignación (migraciones 1–3, RPC, pantalla y selector).
2. **F-PRE-17** · cargas, vista previa e historial (migración 4, UI de guardado e historial).
3. **F-PRE-18a** · motor: todas las familias de SQL (costo y margen, precios, tienda y presupuesto, comprobantes, analítica, simulador e impacto). Primera tarea: el test de catálogo.
4. **F-PRE-18b** · superficies web (panel, reportes, publicaciones) y verificación extremo a extremo; sin migraciones salvo hallazgos.
5. **Cierre** · documentación, capturas, roadmap.

## Excepción a la carga infinita: «Por proveedor» (FR-011)

`listar_proveedores_dolar` y `TablaProveedoresDolar` devuelven el conjunto completo, sin tandas. Barrera real: los proveedores son un conjunto acotado por organización (catálogo propio, de decenas y no de miles), así que el listado completo es barato; además la tabla muestra los conteos de proveedores con dólar propio y el aviso de confirmación sobre el conjunto entero, que una tanda parcial no daría. La RPC es `security invoker` y está acotada por RLS a la organización. Si el volumen real lo exige, el seguimiento es paginar por clave en el servidor.
