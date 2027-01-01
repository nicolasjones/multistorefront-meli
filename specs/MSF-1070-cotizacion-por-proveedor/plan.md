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

**Numeración vigente de migraciones: la de este plan** (`20270614…` y, para el motor, `20270616…`); `tasks.md` quedó alineado con ella en el cierre (T031).

| Migración | Fase | Contenido (reversión en el encabezado) |
|---|---|---|
| `20270614000100_tipos_dolar.sql` | 1 | Tabla, RLS, grants, exportación, eventos y RPC `guardar_tipo_dolar`, `cambiar_estado_tipo_dolar`, `eliminar_tipo_dolar` |
| `20270614000200_cotizaciones_tipo_dolar.sql` | 1 | Columnas y `check` en `cotizaciones`, filtro del General en **todo** lector existente (`cotizacion_vigente`, aviso de Inicio, variación, `listar_cotizaciones`, analítica) y variación por serie |
| `20270614000300_proveedor_moneda_dolar.sql` | 1 | Tabla, RLS, grants, exportación, eventos, RPC `asignar_dolar_proveedor` (escribe el valor propio en el historial; `p_confirmar`) y `listar_proveedores_dolar` |
| `20270614000400_guardar_cotizaciones_tipos.sql` | 2 | `private.a_pesos_con_tasa(importe, moneda, tasa)` (pura), `previsualizar_cotizaciones_tipos`, `guardar_cotizaciones_tipos` (con evento y seed), `previsualizar_dolar_proveedor`, filtro por tipo en `listar_cotizaciones` (se recrea con `p_tipo` y `p_buscar`; sin ellos devuelve lo de siempre), `private.cambios_tipos_dolar` (validación del JSON de cambios) |
| `20270616000000_cotizacion_producto.sql` | 3 | `private.cotizacion_producto(p_producto, p_empresa[, p_general])` (definer, `search_path = ''`; `grant execute … to authenticated`; `revoke … from public, anon`), `private.a_pesos_producto` (invoker), `private.neto_precio_propio_producto`, `private.dolares_proveedores()` y `analitica.dolares_proveedores()` (definer; los listados los unen como tabla) |
| `20270616000100_precio_costo_dolar_proveedor.sql` | 3 | Costo y margen: `precio_central_ars`, `productos_precio_costo` (une `dolares_proveedores()`, sin una llamada por fila) y `analitica.inventario_productos_stock` |
| `20270616000200_precios_central_neto_empresa.sql` | 3 | Precio central y neto por empresa: `precio_neto_empresa`, `precios_empresa_neto`, `precio_propio_empresa` |
| `20270616000300_precios_tienda_dolar_producto.sql` | 3 | Precio final de la tienda con y sin escala y con cliente: `precio_final_publico`, `precio_final_publico_escala` |
| `20270616000400_presupuesto_listas_promociones_dolar_producto.sql` | 3 | Motor de presupuesto y listas de cliente (`precio_para_calculo`), aviso de promoción bajo el costo (`promocion_con_aviso`) y retiro de `neto_precio_propio` |
| `20270616000500_comprobantes_dolar_producto.sql` | 3 | `confirmar_comprobante`: la línea guarda el dólar efectivo y el costo con él |
| `20270616000600_analitica_margen_dolar_producto.sql` | 3 | `analitica.margen_producto_canal` |
| `20270616000700_simulador_e_impacto_dolar_producto.sql` | 3 | `previsualizar_precios_empresa`, `previsualizar_impacto_dolar`, `previsualizar_cambio_alcance` y `previsualizar_cotizacion(uuid)` |
| `20270616000800_analitica_margen_historico_dolar_producto.sql` | 3 | `analitica.margen_historico_producto_canal` con la cotización cercana del tipo o del valor propio del proveedor |
| `20270616000900_precios_usd_por_empresa_exacto.sql` | 3 | `private.precios_usd_por_empresa` sin los productos con dólar de proveedor: los conteos de «precios que cambian» (vistas previas, `confirmar_cotizacion`, `cambiar_alcance_cotizacion`) son exactos |

**Reversión** — fase 1: `drop function` de las RPC nuevas; restaurar los lectores de `cotizaciones` a su cuerpo anterior; `drop table proveedor_moneda_dolar, tipos_dolar` (exportar antes) y `alter table cotizaciones drop column` de las cuatro columnas **solo si no hay filas con tipo o proveedor**. Fase 2: `drop function` de las RPC y de `a_pesos_con_tasa`. Fase 3: restaurar cada función a su cuerpo anterior (se cita la migración de origen en el encabezado) y borrar las funciones nuevas; no hay datos que migrar. La reversión **funcional** es borrar las asignaciones (sin fila = USD + General).

**Fase 2 · historial**: carga por tandas con «Cargar más» (`listar_cotizaciones` pagina por cursor; no devuelve el total), así que el contador de la pantalla es el de las filas mostradas y no un total del servidor; la variación se calcula por serie antes de paginar y la primera carga de un tipo se mide contra el valor que tenía al crearlo (crear un tipo no escribe historial).

**Fase 2 y el motor**: las vistas previas usan `a_pesos_con_tasa` con el dólar hipotético, así que no dependen de la fase 3; la interfaz rotuló «Todavía no se aplica a los precios» mientras F-PRE-18a no estuvo entregada y la tarea T030 (F-PRE-18b) retiró el rótulo.

## Lectores de `cotizaciones` y lugares de conversión (inventario)

El inventario se **genera por código** (no a mano) y vive en un test pgTAP `supabase/tests/database/cotizacion_producto_catalogo.test.sql`: recorre `pg_proc`/`pg_views` buscando `a_pesos(` y compara con una lista explícita de excepciones (General: carga, vista previa del General, aviso de Inicio, `cotizacion_sugerida`). Familias cubiertas: costo y margen (`productos_precio_costo`), precio central y final (`precio_para*`, `precio_final_publico*`, `precio_sin_sesion`), precio propio y promociones, listas de cliente, motor de presupuesto y tienda, comprobantes (`confirmar_comprobante*`, `guardar_lineas_comprobante`), analítica y márgenes, simulador e impacto del dólar. Del lado web: `lib/precios.ts`, `lib/productosListado.ts`, `components/precios/*`, `FormularioProducto`, `pages/ventas/presupuestos.tsx`, `tienda-publica/lista/DialogoPresupuesto.tsx`, `lib/tiendaPedido.ts` y la tarjeta del Inicio: ninguno convierte por su cuenta; muestran lo que devuelve el servidor (se verifica con un grep guardián en Vitest y se corrige lo que convierta en el cliente).

## Seguridad (resumen; decisiones D7, D8, D10, D11, D13)

Conversión `definer` que deduce la organización de la fila del producto y devuelve solo un número (cuatro perfiles probados: otra organización sin acceso a asignaciones ajenas, cliente de tienda, `anon` sin execute, vía definer; producto inexistente = `null`); tablas nuevas sin acceso de `anon`; escritura solo por RPC con `cotizacion_dolar` = `edicion`; confirmación por `confirmacion_pct` en el servidor; `cargada_por` fijado por la base; costos solo con `rentabilidad`; listado sin CUIT ni contacto y conteo bajo RLS; historial con `check` de exclusión y triggers append-only extendidos; `cotizacion` de línea solo la calcula el servidor; `cotizacion_dolar` es sección de organización (quien edita tipos mueve precios de todas las empresas, como ya ocurre con el General) y se prueba el rol acotado por empresa.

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

## Fase 3 · diferencias con lo escrito originalmente en `tasks.md` y en la spec (alineadas en T031)

Estas redacciones originales quedaron superadas por la implementación; T031 las alineó en `tasks.md` y esta lista queda como registro:

- **T018** habla de «las dos funciones nuevas de `private`» y de que el test «hoy falla con todas las llamadas»: el test (`cotizacion_producto_catalogo.test.sql`) recorre `pg_proc` y las vistas en vivo y exige que toda función o vista que llame a `a_pesos(`, `cotizacion_para(`, `cotizacion_vigente(` o `cotizacion_vigente_para(` esté en la lista de excepciones justificada; las funciones nuevas están en ella (el punto único usa el General de respaldo).
- **T019** promete «error genérico sin revelar existencia» para otra organización: no se hace (ver `decisiones.md`, «Ajustes de la fase 3»): la tienda pública calcula con cualquier sesión; los cuatro perfiles quedan probados como «otra organización no ve ni mezcla asignaciones», «cliente de tienda sin organización», `anon` sin execute y vía definer sin sesión.
- **T020** dice que `a_pesos_producto` es definer: es invoker; solo `cotizacion_producto`, `neto_precio_propio_producto` y las listas de dólares son definer.
- **T021** promete `left join` a las tablas nuevas en SQL puro: se une `private.dolares_proveedores()` (definer) porque las tablas tienen RLS por `cotizacion_dolar` y el precio no puede depender del rol. Sigue sin una llamada por fila (lo comprueba el catálogo).
- **T022 y T023** agrupan familias que quedaron en las migraciones `…000200` a `…000700` (ver la tabla de arriba); «motor de presupuesto y tienda (con y sin sesión)» no necesitó una migración propia: ambos pasan por `precio_final_publico*` y `precio_para_calculo`.
- **T024** dice que `guardar_lineas_comprobante` cambia: no cambia (nunca recibió `cotizacion`); lo que cambia es `confirmar_comprobante`, que calcula el dólar y el costo de cada línea en el servidor.
- **T022** además: `previsualizar_cambio_alcance`, `previsualizar_cotizacion` y los conteos de `confirmar_cotizacion` / `cambiar_alcance_cotizacion` cuentan exacto (migración `…000900`); lo prueba `cotizacion_precios_exactos.test.sql`.

## Fase 4 y cierre · diferencias con lo escrito originalmente en `tasks.md`

- **T028** pedía «precio a publicar = precio de venta calculado»: no hay precio a publicar en el panel (control de publicaciones no calcula precio y no se envía nada a Mercado Libre, D14); se verificó eso y que los reportes leen el cálculo del servidor.
- **T029** incluía «cambio de empresa activa»: no aplica a listado y ficha de producto (precio central de la organización); el cambio de empresa de «Por proveedor» lo cubre Vitest desde la fase 1.
- **T030** incluía las capturas del manual: las rehace el PR #1345 sobre `dokploy` después de mergear el de la historia F-PRE-18.
- **T031** pedía un puntero en las specs de dólar previas: va en sus documentos de `docs/`, no en su `spec.md` (`pnpm der:check`).
