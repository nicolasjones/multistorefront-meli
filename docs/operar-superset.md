---
owner: tecnico
sources:
  - infra/superset/compose.yaml
  - infra/superset/compose.estricto.yaml
  - infra/superset/superset_config.py
  - infra/superset/verificar_csv_imagen.py
  - infra/superset/configurar_embebido.py
  - infra/superset/asegurar_cuenta_admin.py
  - infra/superset/crear_cuenta_servicio_guest_token.py
  - infra/superset/importar-dashboards.mjs
  - infra/superset/datasets-tablero.mjs
  - infra/superset/verificar-csv-superset.mjs
  - apps/web/src/components/ReporteEmbebido.tsx
---

# Operar Superset local

Conocimiento operativo encontrado al ejercitar por primera vez la analítica
embebida (spec 007) contra datos reales en un producto derivado — no es una
funcionalidad de negocio, es infraestructura/configuración que cualquier
producto derivado que use este Superset va a pisar igual. `infra/superset/`
tiene la configuración real (`superset_config.py`,
`crear_cuenta_servicio_guest_token.py`, `configurar_embebido.py`,
`compose.yaml`).

## Qué se configura solo en cada `superset-init`

La analítica embebida depende de tres piezas de estado que antes se cargaban
a mano y se perdían al recrear contenedores o volúmenes. Ahora las deja
listas `compose.yaml` y `configurar_embebido.py`, que corre en
`superset-init` después de `crear_cuenta_servicio_guest_token.py`. El script
es idempotente y solo agrega: nunca saca un permiso ni un dominio cargado a
mano. Imprime `configurar_embebido: N cambios` con el detalle.

Dashboards o embeds creados en la UI después del init se cubren volviendo a
correr el init (no recrea `superset`):

```sh
docker compose -f infra/superset/compose.yaml run --rm superset-init
```

### Red cruzada entre proyectos Docker

Las Edge Functions de Supabase y Superset son de dos proyectos Compose
distintos, cada uno con su propia red. `emitir-acceso-reporte` llama a
`http://superset:8088`, así que el servicio `superset` se une a la red que
crea `supabase start` (`supabase_network_<project_id>`) con alias
`superset`. `host.docker.internal` no sirve: el runtime de Edge Functions
sandboxea la red de cada isolate.

- La red se declara `external`: **Supabase tiene que estar levantado antes**
  que `pnpm dev:superset`. Si no, Compose falla con `network
  supabase_network_… declared as external, but could not be found`.
- Un producto derivado cambia el default del nombre de red en
  `compose.yaml` por su `project_id` de `supabase/config.toml`, o define
  `SUPABASE_DOCKER_NETWORK` en `infra/superset/.env`.
- `compose.vps.yaml` la saca: en el VPS no hay stack local de Supabase.
- `emitir-acceso-reporte` corta cada llamada a Superset a los 10 s. Si falta
  la red, devuelve 503 `analitica_no_disponible` en vez de colgarse hasta el
  wall-clock.

### Orígenes permitidos del embed

Superset rechaza con 403 la carga del iframe (`GET /embedded/<uuid>`) si el
`Referer` no está en `allow_domain_list` del embed. El script agrega a cada
embed los mismos orígenes que `CORS_OPTIONS` de `superset_config.py`:
`REFINE_ORIGIN` y las variantes `localhost`/`127.0.0.1` con `WEB_PORT`.
Si Refine cambia de puerto, alcanza con ajustar `WEB_PORT` en
`infra/superset/.env` y volver a correr el init. Superset y Refine tienen
que ver el mismo `WEB_PORT`: cada `compose.yaml` lee el `.env` de su propia
carpeta.

### Permisos del rol `Guest`

`GUEST_ROLE_NAME` (`"Guest"`) no trae de fábrica lo que un dashboard
embebido necesita. Hay dos capas: el bootstrap del SDK (sin ella el
navegador muestra "Something went wrong with embedded authentication") y el
pedido de datos de cada chart (sin ella cada chart muestra `"Data error:
Forbidden"`). El guest token resuelve *a qué* dashboard y a qué filas
accede (`resources`/RLS); el rol resuelve *qué puede hacer* adentro.

`configurar_embebido.py` (`PERMISOS_GUEST`) otorga:

| Permiso | View menu | Para qué |
|---|---|---|
| `can_read` | `CurrentUserRestApi` | bootstrap del SDK |
| `can_read` | `Dashboard` | bootstrap del SDK |
| `can_read` | `Chart`, `Dataset` | datos de cada chart |
| `can_get`, `can_external_metadata`, `can_external_metadata_by_name` | `Datasource` | datos de cada chart |
| `can_query`, `can_time_range`, `can_query_form_data` | `Api` | datos de cada chart |
| `can_csv` | `Superset` | exportar a CSV/Excel/imagen desde el menú "..." |
| `can_share_chart` | `Superset` | "Copy permalink"/"Share by email"; "Embed code" se bloquea aparte (sección siguiente) |
| `datasource_access` | cada dataset usado por un dashboard con embed | derivado de la metadata: charts y filtros nativos |

Si `superset init` no registra alguno de los pares fijos (nombre mal
escrito o cambio de versión de Superset), el script falla en vez de crear
un par que nadie chequea.

**A propósito NO se otorga** `can_view_query` (`Dashboard`): "View query" no
debe quedar visible para quien entra por guest token.

### Verificación de punta a punta

`pnpm test:superset:embebido` (`scripts/verificar-superset-embebido.mjs`)
recorre el mismo camino que el SDK, sin credenciales admin de Superset:
login en Supabase, `emitir-acceso-reporte` por cada reporte visible,
`GET /embedded/<uuid>` con el `Referer` de Refine y `POST
/api/v1/chart/data` de cada chart con el guest token. Nunca imprime tokens.

```sh
SUPABASE_URL=http://127.0.0.1:8100 SUPABASE_ANON_KEY=<anon> VERIFICAR_EMAIL=<usuario> VERIFICAR_PASSWORD=<password> WEB_ORIGIN=http://localhost:3100 pnpm test:superset:embebido
```

## Despliegue en el VPS: credenciales obligatorias (modo estricto)

`infra/superset/compose.estricto.yaml` exige, sin valor por defecto, `SUPERSET_DB_PASSWORD`, `SUPERSET_SECRET_KEY`, `SUPERSET_ADMIN_PASSWORD`,
`SUPERSET_GUEST_TOKEN_JWT_SECRET` y `SUPERSET_GUEST_TOKEN_PASSWORD` (`${VAR:?}`). `scripts/deploy-vps.mjs` suma ese archivo a `docker compose` en
staging y production siempre, y en dev solo con `VPS_ESTRICTO=1`: en dev el preflight advierte (modo transicional) y el despliegue continúa. Los
valores van en el `.env.<entorno>` (secret `VPS_DEPLOY_ENV`); el detalle y el paso a modo estricto están en [deployment.md](deployment.md). El
servicio `superset` corre con `init: true` (tini como PID 1) para no acumular procesos zombi (`infra/superset/compose.yaml:78`).

## Idioma del panel de filtros embebido (pendiente, MSF-1007)

El panel de filtros del tablero «Rentabilidad · Comparativo» muestra textos del propio Superset en inglés («Filters and controls», «1000 options»). **Sigue pendiente** (ticket MSF-1007): `BABEL_DEFAULT_LOCALE = "es"` más `LANGUAGES` **no alcanza** con la imagen oficial `apache/superset:6.1.0`, que solo trae `translations/es/LC_MESSAGES/messages.po` (sin `messages.mo` el backend no traduce; sin `messages.json` no hay language pack del frontend: `get_language_pack("es")` cae al pack vacío en inglés, registra un ERROR en cada petición y `/superset/language_pack/es/` da 404). Además «Filters and controls» está marcada `fuzzy` («Controles adicionales») y «%s options» no tiene traducción exacta. Por eso esa configuración no se aplicó. Alternativas sin implementar: compilar el `.po` y generar `messages.json` en el Dockerfile con la traducción de esas cadenas, un build propio del language pack, u ocultar el panel nativo y usar filtros de la app.

## Vencimiento y renovación del guest token (MSF-678)

El tablero embebido ya no depende de un token estático. `superset_config.py` fija `GUEST_TOKEN_JWT_EXP_SECONDS` (600 s por defecto,
`SUPERSET_GUEST_TOKEN_JWT_EXP_SECONDS` lo cambia por entorno). `ReporteEmbebido.tsx` entrega al SDK el token que la Edge Function
`emitir-acceso-reporte` ya emitió **una sola vez** y, en cada renovación que pide el SDK antes del vencimiento, **pide un token nuevo** a
la misma función: así cada renovación vuelve a validar el acceso de la persona (si perdió el permiso, la renovación falla con 403 y el
componente avisa «prohibido» en vez de seguir mostrando datos con un token vencido). No hace falta infraestructura ni credenciales nuevas.

## El importador de dashboards falla si faltan variables (MSF-713)

`pnpm superset:importar-dashboards` importa los dashboards y registra los reportes en `public.reportes`. Si hay `reportes.json` y faltan
`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` o `SUPERSET_REPORTE_CREADO_POR`, ahora **termina en rojo** y nombra las que faltan (antes
salía en verde con un aviso y el catálogo quedaba sin actualizar). Para importar solo los dashboards a propósito (por ejemplo un Superset
local sin Supabase) se pasa `--omitir-reportes`, que lo deja dicho en el log. El deploy ya omite el paso entero, con aviso, cuando
`SUPERSET_URL` no está definida en el Environment.

## "Embed code" no se puede aislar solo con permisos de rol

Superset agrupa "Copy permalink to clipboard", "Share chart by email" y
"Embed code" bajo el mismo permiso de rol (`can_share_chart`) — sacar el
permiso saca los tres juntos, no se puede aislar solo "Embed code" a nivel
de rol. Por eso `EMBEDDABLE_CHARTS` va en `False` en `FEATURE_FLAGS` de
`superset_config.py` (default real de Superset: `True`) en vez de resolverse
con permisos — así se conserva "Copy permalink"/"Share by email" sin
exponer "Embed code" a nadie. Requiere reconstruir la imagen y recrear el
contenedor de Superset para tomar el cambio: `superset_config.py` va horneado en la
imagen (`COPY` del `Dockerfile`, sin bind mount), así que un `docker restart` relee el
archivo viejo (ver el procedimiento de redeploy en «Exportar reportes a CSV»).

## Mapeo de UUIDs: dashboard propio vs. UUID de embedding

Cada dashboard tiene dos UUIDs distintos, fáciles de confundir:

- `dashboard.uuid` — identidad interna del dashboard en Superset.
- El UUID de **embedding** (`POST /api/v1/dashboard/<id>/embedded`) — es el
  que se usa como `dashboard_uuid` en el guest token y en la tabla de
  reportes de cada producto (spec 007). Son distintos: el título interno
  del dashboard en Superset no tiene por qué coincidir con el nombre de
  negocio que el producto le da al reporte.

## Tableros de Rentabilidad (MSF-120)

Rentabilidad usa dos tableros embebidos (`Resumen` y `Por producto`) que leen **solo** el esquema `analitica` de
la base de la app con el rol `superset_analitica` (solo lectura). Se importan desde
`infra/superset/dashboards/rentabilidad/` con `pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/rentabilidad --entorno dev|staging|production`,
que además registra los reportes en `public.reportes` con `seccion = 'rentabilidad'`. La conexión necesita
`SUPERSET_ANALITICA_DB_HOST` y `SUPERSET_ANALITICA_DB_PASSWORD` (nunca en Git; el rol nace `nologin` y el operador le
asigna login y contraseña por entorno). El aislamiento entre organizaciones lo fuerza la cláusula `rls`
(`organizacion_id`) del guest token, no la base: ver la revisión de seguridad y la reversión en
[`rentabilidad.md`](./rentabilidad.md).

## Tableros de Ventas · Reportes (F-VTA-22, MSF-347)

«Más vendidos» es el primer tablero de **Ventas · Reportes**: la tabla de productos más
vendidos en un período (unidades, facturado neto y estado del stock vigente). Vive en
`infra/superset/dashboards/ventas-reportes/` y se importa con
`pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/ventas-reportes --entorno dev|staging|production`,
que además registra el reporte en `public.reportes` con `seccion = 'reportes'` y
`filtro_empresa = true` (el registro es idempotente: reimportar no duplica la fila). La conexión
(`Ventas analitica`) usa el mismo rol de solo lectura `superset_analitica` que la de Rentabilidad:
no puede leer nada fuera de `analitica`. El aislamiento entre organizaciones **y** empresas lo
fuerza la cláusula `rls` del guest token (`organizacion_id` + `empresa_id`), no la base.

`filtro_empresa` (columna de `public.reportes`, migración `20270116110200`) es **opt-in por
tablero**: la cláusula `rls` del guest token se aplica a todos los datasets del tablero, así que
solo puede llevar `empresa_id` si todas las vistas del tablero exponen esa columna. Ventas ·
Reportes lo declara en `true`; los tableros de Rentabilidad quedan en `false` (consolidados por
organización) y su cláusula sigue siendo solo `organizacion_id`. El importador toma el valor de
`reportes.json`; si falta, escribe `false`.

- **Dataset**: `analitica.ventas_producto_mas_vendido` (vista del contrato
  `specs/20270104-100000-ventas-reportes-basicos/contracts/analitica-ventas-reportes.md`). Su grano
  es empresa × producto × depósito × fecha: los **filtros nativos** (rango de fechas, empresa,
  categoría y ubicación de stock) se aplican sobre ese grano y el **gráfico** agrupa por producto y
  suma (métricas `unidades_total`, `facturado_total`, `posicion` y `stock_hoy_texto` del dataset).
- **Agrupación**: el gráfico agrupa por `producto_nombre` + `sku`. El nombre del producto **no** es
  único por organización (`productos_org_nombre_idx` no es único), así que agrupar solo por nombre
  fusionaba dos productos homónimos y su «Stock hoy» podía no ser el de ninguno; el SKU sí es único
  por organización (`productos_org_sku_uidx`), de modo que nombre + SKU identifican un producto igual
  que su id. Por eso el SKU es una columna de la tabla (el prototipo lo dibuja bajo el nombre).
- **Filtros nativos** (ids, para preseleccionarlos desde Refine por `dashboardUiConfig.urlParams`):
  `NATIVE_FILTER-rango` (rango de fechas, columna `fecha`), `NATIVE_FILTER-empresa` (`empresa_nombre`),
  `NATIVE_FILTER-categoria` (`categoria`) y `NATIVE_FILTER-deposito` (`deposito_nombre`).
- **Orden**: por unidades descendentes. En Superset 6.1.0 el viz de tabla **ignora `order_by_cols` en
  modo aggregate** (es un control solo-raw) y ordena por la métrica de `timeseries_limit_metric`, en
  descendente si `order_desc` está activo: el chart versiona `timeseries_limit_metric: unidades_total`
  + `order_desc: true`. `posicion` va primera en `metrics` solo por el **orden de las columnas**
  (`#`, Unidades, Facturado, Stock hoy), nunca para ordenar: es un `ROW_NUMBER` ascendente y, si
  fuera la primera métrica, el tablero mostraría los menos vendidos primero. La posición usa el mismo
  criterio (unidades descendentes, desempate por nombre y SKU), así el número es estable entre
  corridas.
- **Config que no se versiona**: `columns`, `include_time`, `server_page_length` y `order_by_cols` no
  hacen nada en 6.1.0 con este gráfico (son controles de modo raw o de paginación de servidor) y se
  quitaron para no confundir el mantenimiento.
- **Límites conocidos**: el viz de tabla de Superset muestra primero las columnas de agrupación, así
  que **«Producto» y «SKU» preceden a «#»** (el prototipo los trae al revés); «Stock hoy» es el **estado**
  del stock como texto («Sin stock» / «Stock bajo» / «Disponible»), no el chip con color del prototipo,
  porque el viz de tabla no dibuja chips. La pantalla de Refine (`/ventas/reportes`) preselecciona los
  filtros nativos de período y de empresa por `dashboardUiConfig.urlParams.native_filters` (rison):
  **verificar en un Superset real** tras importar que el rango de fechas y la tienda llegan
  preseleccionados; si la versión no los respeta, el tablero abre sin filtro (y el usuario los puede
  cambiar desde la barra de filtros del tablero). Verificar también que la posición arranca en 1 y que
  la fila más vendida es la primera.

## Tablero «Ranking de clientes» (F-VTA-23, MSF-358)

Es el segundo tablero de **Ventas · Reportes**: el ranking de clientes por facturación neta
(comprobantes, facturado, participación con barra y última compra). Vive en el mismo directorio
`infra/superset/dashboards/ventas-reportes/` y se importa **con el mismo paquete** que «Más
vendidos» (`pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/ventas-reportes --entorno dev|staging|production`):
se registran los dos reportes en `public.reportes` con `seccion = 'reportes'` y `filtro_empresa = true`
(el registro es idempotente: reimportar no duplica la fila).

- **Dataset**: `analitica.ventas_ranking_clientes` (vista del contrato
  `specs/20270104-100000-ventas-reportes-basicos/contracts/analitica-ventas-reportes.md`). Su grano es
  empresa × cliente × fecha: los **filtros nativos** (rango de fechas, empresa y «Consumidor final») se
  aplican sobre ese grano y el **gráfico** agrupa por cliente y suma.
- **Agrupación**: el gráfico agrupa por `nombre` + `numero` + `tipo_texto`. El nombre del cliente **no**
  es único por organización (`clientes_org_nombre_idx` no es único), así que agrupar solo por nombre
  fusionaría dos clientes homónimos y su facturación sería la suma de dos; el `numero` (correlativo por
  organización) sí es único (`clientes_org_numero_uq`), de modo que nombre + número identifican a un
  cliente igual que su `id` — el mismo desempate que usa `public.ranking_clientes`.
- **Filtros nativos**: `NATIVE_FILTER-rango` (rango de fechas, columna `fecha`), `NATIVE_FILTER-empresa`
  (`empresa_nombre`) y `NATIVE_FILTER-consumidor-final` (`consumidor_final_texto`, columna calculada
  «Sí» / «No»). El valor inicial del tablero **excluye** al «Consumidor final»; la pantalla de Refine
  (`/ventas/reportes`, pestaña «Ranking de clientes») lo mueve con su interruptor.
- **Barra de participación**: la columna `Participación` se dibuja con el formato de celda `CELL_BAR`
  (`conditional_formatting` del chart), que pinta una barra proporcional al valor de la celda.
- **Verificar en un Superset real** tras importar (no hay Superset en el entorno de desarrollo):
  que la barra de participación se pinte, que el filtro de «Consumidor final» llegue preseleccionado
  con «No» y que la posición arranque en 1 con el cliente de mayor facturación primero. Si la versión
  no respeta los `native_filters` de la URL, el tablero abre sin filtro (y el usuario los puede cambiar
  desde la barra de filtros del tablero).
- **Volumen esperado**: la vista deja una fila por empresa × cliente × día, así que el costo del
  tablero es del orden de la cantidad de clientes × tiendas y no de la cantidad de comprobantes. No se
  midió con 10.000 clientes por organización (el `row_limit` del gráfico es 10.000, como el de «Más
  vendidos»).

> Guía funcional, permisos, exportación y revisión de seguridad de **Ventas · Reportes**:
> [`ventas-reportes.md`](./ventas-reportes.md). La superficie se cubre con
> `supabase/tests/database/ventas_reportes_superficie.test.sql` y el recorrido con
> `apps/web/e2e/ventas-reportes.e2e.ts`.

## Tablero «Rentabilidad · Por producto» (F-REN-03, MSF-242)

Vive en `infra/superset/dashboards/rentabilidad/` junto al Resumen y se importa con el mismo paquete (slug `rentabilidad-por-producto`, registrado en `reportes.json` con `seccion = 'rentabilidad'`). Reusa el dataset `margen_producto_canal` (vista `analitica.margen_producto_canal`, una fila por producto y tienda), al que se le sumaron **columnas calculadas aditivas** (texto es-AR, colores, `estado_etiqueta`, `producto_busqueda`); la cláusula `rls` del guest token sigue siendo `organizacion_id`.

- **Tabla**: gráfico Handlebars `Productos por canal` (columnas del prototipo, barra de margen %, chip de estado, contador «N filas», «Sin resultados / Cambiá el filtro o la búsqueda.», negativos en el rojo de error). Orden fijo por margen % ascendente (menor margen primero).
- **Filtros nativos**: `Estado` (`estado_etiqueta`), `Canal` (`empresa_nombre`, solo tiendas) y `Buscar producto o SKU` (`producto_busqueda`).
- **Filtro inicial desde el resumen**: la pantalla `/rentabilidad/productos?estado=bajo_o_negativo|negativo` pasa `native_filters` (rison) por `dashboardUiConfig.urlParams` del SDK de embebido, apuntando al filtro `NATIVE_FILTER-estado`. Los valores salen de una lista cerrada (`apps/web/src/lib/rentabilidad.ts`). **Verificar en un Superset real** tras importar que el filtro llega preseleccionado; si la versión no lo respeta, el tablero abre sin filtro (ordenado por menor margen, donde aparecen primero los negativos).
- **Desvío (T025, selector «Mayor/Menor margen primero»)**: no existe como control; Superset no ofrece un orden como filtro nativo ni se pudo hacer con Handlebars sin scripts. El orden queda fijo por menor margen primero. Se acepta como límite definitivo de la vista Por producto (decisión del 2026-11-15, seguimientos **MSF-555** y **MSF-896**): es el orden más útil para detectar productos con problema; si se quiere un selector se abre un ítem propio con validación en Superset. La vista Comparativo sí ofrece el orden por la técnica de dataset repetido (ver más abajo), aplicable aquí si negocio lo pide.
- **Límites conocidos**: `Buscar producto o SKU` es un `filter_select` (lista desplegable con búsqueda), no un campo de texto libre (desvío del prototipo, límite permanente decidido en **MSF-896**, antes MSF-555); la tabla Handlebars no pagina (`row_limit` 10000, `server_page_length` no aplica) — el volumen esperado (estimación sin medición) es de cientos de filas producto×tienda por organización; no se midió con 10.000 filas.
- El contrato visible se fija en `apps/web/src/pages/rentabilidad/tableroPorProducto.contrato.test.ts` y las filas/filtros/orden contra Postgres en `supabase/tests/database/rentabilidad_por_producto.test.sql`.

## Tablero «Rentabilidad · Comparativo» (F-REN-06, MSF-261)

Vive en `infra/superset/dashboards/rentabilidad/` (slug `rentabilidad-comparativo`, registrado en `reportes.json` con `seccion = 'rentabilidad'`; el importador lo registra una sola vez, es idempotente). Lee la vista `analitica.margen_comparativo_producto` (solo productos con margen en 2 o más empresas; el rol `superset_analitica` solo hace `select`), sin cuentas de Mercado Libre.

- **Dataset virtual** `margen_comparativo_producto`: una fila por producto y por orden. Agrupa el margen % de cada empresa en `margenes_html` (nombres escapados), y expone `diferencia_pp`, `empresa_mejor`, `empresa_peor` y `organizacion_id` (columna del `rls` del guest token).
- **Orden por diferencia sin Jinja**: el dataset repite cada producto con `orden_etiqueta` = «Mayor diferencia primero» / «Menor diferencia primero» y su `posicion`; el filtro nativo `Orden por diferencia` (selección única, por defecto «Mayor…») elige el conjunto y la tabla ordena por `posicion`. No hace falta activar `ENABLE_TEMPLATE_PROCESSING`.
- **Filtros nativos**: `Buscar producto o SKU` (`producto_busqueda`, mismo límite de lista desplegable que «Por producto») y `Orden por diferencia`.
- **Vacío**: «Sin resultados» cuando no hay productos comparables o el filtro no coincide.
- Verificación: `supabase/tests/database/rentabilidad_comparativo.test.sql` y `rentabilidad_comparativo_aislamiento.test.sql` (vista y token por organización) e `infra/superset/importar-dashboards.test.mjs` (YAML y reporte).

## Tablero «Rentabilidad · Historia» (F-REN-07, MSF-280)

Vive en `infra/superset/dashboards/rentabilidad/` (slug `rentabilidad-historia`, registrado en `reportes.json` con `seccion = 'rentabilidad'`; idempotente). Lee la vista `analitica.margen_historico_producto_canal` (rol `superset_analitica` solo `select`), sin cuentas de Mercado Libre.

- **Dataset** `margen_historico_producto_canal`: una fila por producto × empresa × fecha; expone `organizacion_id` (columna del `rls` del guest token), `producto_etiqueta` (nombre y SKU, para el selector) y columnas de texto en pesos para la tabla.
- **Filtro nativo `Producto`** (selección única, obligatorio: `enableEmptyFilter`). Sin producto elegido Superset no dibuja series mezcladas. Si el SDK embebido no respetara el filtro obligatorio, es un desvío a documentar (ver riesgos del plan).
- **Gráficos**: serie `echarts_timeseries_line` de margen % por empresa a lo largo de la fecha, y tabla de apoyo (fecha, empresa, cotización, costo, neto, margen, margen %; la más reciente primero).
- **Vacío**: «Sin historia para este producto» con el motivo de negocio (falta un costo registrado o una cotización cargada).
- Verificación: `supabase/tests/database/rentabilidad_historia.test.sql` y `rentabilidad_historia_aislamiento.test.sql`, `infra/superset/importar-dashboards.test.mjs` y `tableroHistoria.contrato.test.ts`.
- **Métrica de la serie: sin columnas calculadas en SQL libre.** Superset no expande las columnas calculadas del dataset dentro de una métrica de tipo SQL libre. `Historia_serie_5.yaml` usaba `MAX(margen_pct_valor)` (columna calculada) y el gráfico fallaba; ahora la métrica lleva la expresión de esa columna, `MAX(round(margen_pct * 100, 1))`, con la misma etiqueta «Margen %». Al tocar métricas de otros gráficos, usá columnas físicas o la expresión completa, no el nombre de una columna calculada.

## Tablero «Rentabilidad · Ventas reales» (F-REN-09, MSF-223)

Vive en `infra/superset/dashboards/rentabilidad/` (slug `rentabilidad-ventas-reales`, registrado en `reportes.json` con `seccion = 'rentabilidad'` y rol por defecto `administracion`; idempotente). Lee la vista `analitica.rentabilidad_ventas_real` (rol `superset_analitica` solo `select`), sin Mercado Libre.

- **Dataset** `rentabilidad_ventas_real`: una fila por empresa × producto × fecha; expone `organizacion_id` (columna del `rls` del guest token) y métricas agregadas (`vendido_total`, `costo_total`, `costos_adicionales_total`, `margen_total`, `margen_pct_total`, `estado_total` con el umbral de la organización) más sus versiones de texto en pesos.
- **Filtro nativo** `Rango de fechas` (Desde / Hasta) sobre la fecha de la venta; no hay filtro de empresa (compara todas).
- **Gráficos**: totales del período (con la nota de ventas sin costo guardado), tabla por empresa y tabla por producto.
- **Vacío**: «Sin ventas en este período».
- Verificación: `supabase/tests/database/rentabilidad_ventas_real*.test.sql`, `infra/superset/importar-dashboards.test.mjs` y `tableroVentasReales.contrato.test.ts`.

## Tablero «Productos más consultados» (F-REP-04, MSF-236)

Paquete propio `infra/superset/dashboards/consultas-reportes/` (no comparte `reportes.json` con
`ventas-reportes/`): dataset sobre `analitica.consultas_producto_mas_consultado`, un gráfico de tabla (posición,
consultas, última consulta; orden por consultas descendente) y filtros nativos de rango y empresa. Se importa con
`pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/consultas-reportes --entorno dev|staging|production`
(idempotente) y se registra en `public.reportes` con `seccion = 'reportes'`, `filtro_empresa = true` y rol por defecto
`administracion`. Reutiliza la conexión «Ventas analitica» (mismo rol `superset_analitica`, contraseña por
`SUPERSET_ANALITICA_DB_PASSWORD`). Guía funcional: [`ventas-reportes.md`](./ventas-reportes.md).

## Tablero «Ventas por período y canal» (F-REP-05, MSF-248)

Paquete propio `infra/superset/dashboards/ventas-periodo-canal/`: dataset sobre `analitica.ventas_periodo_canal`, un
gráfico de barras apiladas por canal (facturado con IVA), una tabla por canal (facturado, comprobantes, unidades) y
filtros nativos de rango, empresa y «Agrupar por» (día, semana o mes; `filter_timegrain`). Se importa con
`pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/ventas-periodo-canal --entorno dev|staging|production`
(idempotente; el workflow de despliegue lo hace después de `consultas-reportes`) y se registra en `public.reportes`
con `seccion = 'reportes'`, `filtro_empresa = true` y rol por defecto `administracion`. Reutiliza la conexión «Ventas
analitica» (rol `superset_analitica`, contraseña por `SUPERSET_ANALITICA_DB_PASSWORD`). Guía funcional:
[`ventas-reportes.md`](./ventas-reportes.md).
## Inventario · Productos y stock (MSF-297)

Directorio `infra/superset/dashboards/inventario/` (sección `stock`, sin filtro por empresa). Se importa con
`pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/inventario --entorno <entorno>`, igual que
Rentabilidad y Ventas. El directorio trae tres tableros: «Productos y stock» (MSF-297, con costos: el reporte exige la acción `ver_costos` vía `accion_requerida` en `reportes.json`), «Productos y stock (cantidades)» (sin costo ni valor, para quien no la tiene) y «Reposición» (MSF-311, slug
`inventario-reposicion`, vista `analitica.inventario_reposicion`). Guía: [`reportes-inventario.md`](./reportes-inventario.md).

### Aislamiento de datasets entre tableros

El rol Guest es único y recibe `datasource_access` sobre todos los datasets embebidos. Para que el token de un tablero no
lea los datasets de otro, el token de **cada** tablero lleva una regla `rls` `1 = 0` por cada dataset de Superset que no sea
suyo (allowlist): `reportes.datasets_permitidos`, que el importador deriva de los YAML (gráficos y filtros nativos) y de
`datasets_permitidos_extra` de `reportes.json`. Sin allowlist, o sin poder listar o resolver los datasets, no se emite token
(503). Cuenta de servicio: `can_read Dataset` + `all_datasource_access` (riesgo y mitigación en `docs/reportes-inventario.md`).
Verificación contra un Superset real: `pnpm test:superset:aislamiento-tokens` (ver la cabecera de
`scripts/verificar-aislamiento-tokens-superset.mjs`: variables, qué prueba y qué solo se confirma con Superset real).
**Advertencia**: la allowlist sale de los YAML versionados; un dataset o gráfico creado/agregado en la UI de Superset y
no exportado queda vedado y se ve con filas vacías, sin error (flujo: exportar → commitear → actualizar
`infra/superset/datasets-tablero.snapshot.json` → reimportar). Orden de despliegue y detalle de las vías de la API
(`column/values`, `samples`): `docs/reportes-inventario.md`.

## Exportar reportes a CSV

Spec `20270201-100000-reportes-de-inventario-y-exportacion` (FR-007, FR-008, FR-009).
La descarga es la nativa de Superset: el rol guest tiene `can_csv`
(`configurar_embebido.py`, tabla de arriba) y no existe otro camino de descarga
fuera del tablero embebido. Sin token (403 de `emitir-acceso-reporte` por no
tener la sección del reporte) no hay tablero ni descarga.

`CSV_EXPORT` en `superset_config.py` es global y fija `sep=";"` y `decimal=","`,
para que el archivo abra bien en Excel en español. Aplica también a los reportes
de Ventas y Rentabilidad. El BOM UTF-8 (sin él Excel abre con doble clic como ANSI
y rompe tildes y ñ) NO sale de `encoding="utf-8-sig"`: Superset llama a `to_csv`
sin ruta de salida, pandas devuelve un `str` e ignora `encoding`. Por eso un
`after_request` (`FLASK_APP_MUTATOR` → `_anteponer_bom_csv`) antepone `EF BB BF`
a toda respuesta `text/csv`, de forma idempotente (y el mutador registra el hook una sola vez por app aunque corra dos veces). Reversión: quitar `CSV_EXPORT`
y `FLASK_APP_MUTATOR` (vuelve al formato por defecto de Superset).

Coma decimal en columnas NUMERIC (MSF-761, lote 123). Verificado contra el Superset
real de DEV: pandas aplica `decimal=","` solo a floats, y las columnas NUMERIC de
Postgres (facturado, stock, márgenes) llegan como `decimal.Decimal` en una columna
`object`, así que salían con punto (`6098.40`). `FLASK_APP_MUTATOR` →
`_parchear_exportador_csv` envuelve `superset.utils.csv.df_to_escaped_csv` (idempotente) y
pasa a float, antes de exportar, solo las columnas `object` cuyos valores no nulos son todos
`Decimal` convertibles; no toca texto, otros tipos ni columnas mixtas, y no convierte a texto
(`escape_value` antepone `'` a textos como `-5,0`; un float negativo no se escapa). Decisiones
tomadas (delegadas): parche en la configuración (descartada la alternativa de castear a
`float8` en las vistas, que cambiaría el tipo del dinero para los dashboards); valores no
finitos (`Infinity`, `sNaN`) o fuera de rango (magnitud >= 1e15 o < 1e-4 salvo el cero, que en
float saldrían como `inf`, `1e+30` o `1e-05`): la columna entera queda como estaba, con punto,
antes que perder el dato; y, si el parche no se puede aplicar o la conversión falla,
**se degrada, no se aborta** (descartada la alternativa de fallar duro: un detalle de formato
no justifica un crash-loop de la analítica). Degradar significa: log de nivel ERROR con
«MSF-761» (en el arranque, o por exporte) y el exportador original intacto, de modo que el
escape de fórmulas sigue y solo las columnas NUMERIC salen con punto. Como el aviso es solo un
log, el control real de que el parche está aplicado es `pnpm superset:verificar-csv-imagen`
(falla si la coma decimal no sale) y el chequeo post-redeploy de abajo. Limitaciones aceptadas
para exportes de lectura: se pierden los ceros finales (`6098,4` y no `6098,40`) y los valores
con más de ~15 dígitos significativos pierden precisión.

Exportes grandes (MSF-761): con >= `CSV_STREAMING_ROW_THRESHOLD` filas (100000 por defecto)
Superset usa el CSV por streaming (`commands/streaming_export/base.py`, `csv.writer` de la
stdlib), que NO pasa por `df_to_escaped_csv`: sin `;`, coma decimal, escape de fórmulas ni BOM.
Se cierra en tres capas desde `superset_config.py` (`FLASK_APP_MUTATOR`, idempotentes, con
degradación y log ERROR «MSF-761» si no se pueden aplicar):
1. `CSV_STREAMING_ROW_THRESHOLD = 10**9` (defensa en profundidad): la UI compara el umbral con
   las filas y nunca pide el streaming.
2. `_parchear_streaming_csv` hace que `ChartDataRestApi._should_use_streaming` devuelva siempre
   `False`. Hace falta porque esa función compara el umbral con el `row_limit` del **cuerpo de la
   petición**, que controla quien llama a `POST /api/v1/chart/data`.
3. `_bloquear_export_streaming` (`before_request`) responde 403 con JSON a
   `/api/v1/sqllab/export_streaming/`, que no consulta ningún umbral. Verificado en la imagen
   6.1.0: la UI de SQL Lab solo llama a ese endpoint cuando las filas superan el umbral (que ya
   no se alcanza), así que ningún flujo normal lo usa; el CSV de Alertas y reportes sale por otro
   camino.

Todo exporte pasa por el exportador con escape y queda acotado por el tope de filas de la
consulta: `SQL_MAX_ROW` (100000) y, con paginación en servidor, `TABLE_VIZ_MAX_ROW_SERVER`
(500000 por defecto, que `apply_max_row_limit` usa en ese caso), que la config iguala a
`SQL_MAX_ROW`. `ROW_LIMIT` por defecto es 50000. Costo: un exporte de hasta 100000 filas se arma
en memoria; recomendación (no se agregó `mem_limit` al compose porque no hay medición del
consumo para fijar un valor seguro): medir el consumo del servicio `superset` con un exporte de
100000 filas y, con ese dato, fijar un `mem_limit` conservador. `verificar_csv_imagen.py`
levanta la app real de la imagen (`create_app`) y falla si el umbral no supera los topes, si
`TABLE_VIZ_MAX_ROW_SERVER` no iguala a `SQL_MAX_ROW`, si `_should_use_streaming` no devuelve
`False` o si el endpoint de streaming no responde 403.

Hueco abierto, preexistente (MSF-1004): el CSV de las tablas pivote (`pivot_table_v2`, p. ej.
los gráficos de `analitica-avanzada`) sale por `charts/client_processing.py:392`, que llama a
`to_csv` sin `CSV_EXPORT` ni escape: sin `;`, sin coma decimal y sin escape de fórmulas (el BOM
sí). Visto en el código de la imagen; falta reproducirlo en vivo. Hasta cerrarlo, no tratar de
confiable el CSV bajado de un pivote. Los pivotes no usan el streaming: el bloqueo del endpoint
de streaming no los alcanza.

Cobertura: el CI NO ejecuta estas pruebas con pandas (los 7+ casos de `ExportadorCsvDecimal` se
saltan sin pandas; correr Docker con la imagen de ~1,5 GB queda fuera de las suites baratas,
`docs/control-ci.md`). La cobertura real es el chequeo manual en la imagen fijada
(`pnpm superset:verificar-csv-imagen` y `python3 infra/superset/superset_config.test.py`
dentro de la imagen) y el chequeo post-redeploy.

Redeploy del Superset DEV tras mergear (lo hace Nicolás; no se toca STG ni PRD desde este
lote). Un `docker restart` NO sirve: `superset_config.py` está horneado en la imagen
(`Dockerfile`: `COPY ... /app/pythonpath/`) y el compose no lo monta, así que el contenedor
reiniciado lee el archivo viejo. Hay que reconstruir y recrear, en el checkout del DEV del
VPS2 (`/root/multistorefront-meli`, rama `dokploy` al día; el proyecto Compose
`multistorefront-meli-superset-dev` viene del `name:` del compose):

1. `git pull` y `docker compose -f infra/superset/compose.yaml up -d --build` (es lo que
   hace `pnpm dev:superset`).
2. Comprobar que la imagen nueva trae el parche:
   `docker exec multistorefront-meli-superset-dev-superset-1 grep -c _parchear_exportador_csv /app/pythonpath/superset_config.py`
   (debe dar un número mayor que 0; con la imagen vieja da 0).
3. `/health` en 200 y `docker logs multistorefront-meli-superset-dev-superset-1 2>&1 | grep MSF-761`
   sin ninguna línea ERROR (cualquier línea indica que el parche degradó).
4. Descargar un gráfico con una columna NUMERIC (p. ej. `ventas_producto_mas_vendido`): debe
   salir `6098,4` y no `6098.40`.

Inyección de fórmulas (CWE-1236): el exportador de Superset (`df_to_escaped_csv`,
`superset.utils.csv.escape_value`) antepone `'` a los textos que empiezan con `=`,
`+`, `-` o `@`, así que un nombre de cliente o producto no se ejecuta en Excel. No
se agrega código propio. **Verificado sobre la imagen real `apache/superset:6.1.0`** (MSF-761, lote 103) con
`pnpm superset:verificar-csv-imagen` (necesita Docker y baja la imagen, ~1,5 GB; no corre en el CI; corre sin red y con el sistema de archivos de solo lectura, con la imagen fijada por digest `sha256:16b50bbe…`, el de `apache/superset:6.1.0` al 2026-11-29: el `Dockerfile` usa solo el tag, así que al subir la versión hay que actualizar también el digest de `package.json`): el script
`infra/superset/verificar_csv_imagen.py` ejecuta el exportador real (`df_to_escaped_csv`, el mismo que usan la descarga de gráficos en
`query_context_processor.py` y SQL Lab) con el `CSV_EXPORT` del repo y pasa el resultado por el `after_request` de
`superset_config.py`. Salida real: bytes iniciales `ef bb bf`, `'=1+1;1,5;1234,5`, `'+SUM(A1);2,25;6098,4`, `'-2+3;3,0;-5,0`, `'@cmd;4,0;`,
`Ñandú Pérez;5,0;0,5` (la última columna es un `Decimal`) (tildes y ñ intactas, `;` y coma decimal). Lo que **no** cubre: el clic de «Download» en un tablero embebido contra un
Superset completo con su base (pasos 3 y 4 del procedimiento de abajo) y la apertura en Excel. Para ese clic de «Download» (MSF-761): cargar un cliente `=1+1`, bajar el CSV y correr
`node infra/superset/verificar-csv-superset.mjs <archivo.csv>`, que comprueba los bytes `EF BB BF` iniciales (y que no estén
duplicados) y que la celda salió como `'=1+1` (pasos 3 y 4). La lógica del verificador tiene pruebas
(`verificar-csv-superset.test.mjs`) y el hook del BOM se prueba por condición (mimetype, passthrough, estado, frontera del BOM).

Regresión de formato: al ser global, Ventas y Rentabilidad también salen con `;` y
`,`. Ningún código del repo (workers, Kestra, web) consume esos CSV; la prueba
`test_ningun_consumidor_del_repo_parsea_csv_de_superset` falla si aparece uno.

Pruebas: `pnpm test:superset:config` (formato, conversión de Decimal con pandas si está instalado —también corre dentro de la imagen de Superset—, BOM sobre una respuesta Flask y permiso `can_csv`), `pnpm superset:verificar-csv-imagen` (sobre la imagen real, a mano) y el Vitest de
`ReporteEmbebido` (sin acceso no se monta el tablero).

Procedimiento manual de verificación (tras `pnpm dev:superset`):

1. Entrar a un tablero embebido con acceso, aplicar un filtro nativo.
2. Menú «...» de la tabla → «Download» → CSV.
3. Verificar que el archivo empiece con los bytes `EF BB BF` (`head -c3 f.csv | xxd`) y abrir en Excel: debe verse separado en columnas, con tildes correctas y
   decimales con coma, y solo con las filas filtradas.
4. Con un cliente cuyo nombre sea `=1+1`, el CSV debe traerlo como `'=1+1` (texto,
   no fórmula). Si no, Superset no escapa en esta versión y hay que neutralizar
   en la vista/dataset. Los pasos 3 y 4 se automatizan sobre el archivo descargado:
   `node infra/superset/verificar-csv-superset.mjs reporte.csv --celda "=1+1"` (sale con 1 y dice qué falló). Dejar la salida
   en el informe de la tarea (criterio de cierre de MSF-761).

## Tableros analíticos de la galería (F-REP-07, MSF-265)

Directorio `infra/superset/dashboards/analitica-avanzada/`: dos tableros nuevos —«Analítica · Ventas por tienda y categoría» (sección `reportes`, vista `analitica.ventas_empresa_categoria`) y «Analítica · Margen real por tienda, categoría y producto» (sección `rentabilidad`, vista `analitica.margen_real_categoria`)—, los dos con `filtro_empresa: true` y los filtros nativos `NATIVE_FILTER-rango`/`NATIVE_FILTER-empresa` que preselecciona la pantalla `/reportes/tableros`. Se importan con
`pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/analitica-avanzada --entorno <entorno>` (el workflow de despliegue lo hace en staging y producción) y la migración `20270324100100` los asigna a todas las organizaciones (prefijo «Analítica · »). El administrador **elige** entre tableros ya armados: no entra a Superset ni los edita, así que no cambia nada de la regla de la spec 007. Ver [Analítica avanzada](analitica-avanzada.md).

Verificado en código (MSF-949, `infra/superset/analitica-avanzada.test.mjs`): cada gráfico usa solo columnas y métricas de su dataset, los filtros nativos de período (`NATIVE_FILTER-rango`, columna `fecha`), tienda (`NATIVE_FILTER-empresa`, columna `empresa_nombre`) y agrupación apuntan al dataset de todos los gráficos de su tablero y no excluyen ninguno, y el paquete se importa contra un Superset simulado.

**Runbook de la verificación en un Superset real** (sigue pendiente: exige un Superset dev/staging; no hay en el entorno de desarrollo):

1. Importar: `pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/analitica-avanzada --entorno dev` (o dejar que lo haga el workflow de despliegue en staging).
2. En `/reportes/tableros` abrir cada uno de los dos tableros y comprobar que los 3 gráficos de cada uno renderizan (barras por período, pivote tienda × categoría y tabla por producto) sin error de columna.
3. Cambiar «Rango de fechas», «Empresa» (tienda) y «Agrupar por»: los 3 gráficos deben responder; elegir una tienda con la pantalla debe preseleccionar el filtro `NATIVE_FILTER-empresa`.
4. Con dos organizaciones, comprobar con el guest token que cada una ve solo sus filas y que el tablero de ventas no muestra costo ni margen.
5. Resumen semanal de punta a punta (Kestra + SMTP) en un entorno con correo: [Resumen semanal por correo](resumen-semanal-correo.md).
6. Anotar el resultado y capturas en el informe de MSF-949.

## Importador: la cookie de sesión también va al habilitar el embebido

`resolverEmbebidos` (`infra/superset/importar-dashboards.mjs`) pedía el token CSRF pero no reenviaba la cookie de sesión que llega con él, así que Superset respondía 400 («The CSRF token is missing») al habilitar el embebido de un dashboard nuevo y los reportes quedaban sin su UUID de embebido; `importarPaquete` ya lo hacía bien. Ahora ambas llamadas reenvían la cookie. Si un reporte quedó con el slug en lugar del UUID (verificalo con `select nombre, superset_dashboard_uuid from public.reportes`), basta con volver a correr el importador.

## Rotar las credenciales de Superset (MSF-713)

`superset-init` alinea en cada arranque la contraseña de la cuenta administradora (`asegurar_cuenta_admin.py`) y de la cuenta de servicio de
guest tokens (`crear_cuenta_servicio_guest_token.py`) con `SUPERSET_ADMIN_PASSWORD` y `SUPERSET_GUEST_TOKEN_PASSWORD` del `.env` del entorno.
Antes no pisaba una cuenta existente y la rotación del secret no tenía efecto. Para rotar: cambiar el valor en el secret del entorno **y**, para
la cuenta de servicio, en el valor `SUPERSET_GUEST_TOKEN_PASSWORD` de la Edge Function `emitir-acceso-reporte` en el mismo momento (si solo se
cambia uno de los dos, el login falla con 503 y todos los tableros caen); luego correr `superset-init`. Si el init no puede crear la cuenta
administradora, falla en vez de continuar. El deploy de staging y producción falla si falta `SUPERSET_URL` (antes staging omitía la importación en verde).

Los dos scripts de cuentas fallan cerrado: cualquier excepción corta el `superset-init` con código 1 (`superset shell` sale con 0 ante una excepción no capturada, así que van dentro de un `try`), solo se imprime el tipo de una excepción ajena, y tras crear o alinear la cuenta se inicia sesión con la contraseña del entorno (si no entra, el init falla). Contraseña vacía: corta. Contraseña de ejemplo (`change-me*`, `*-local`, `postgres`): sirve para crear la cuenta en un Superset local, pero no pisa la de una cuenta existente. Si `SUPERSET_ADMIN_USERNAME` o `SUPERSET_GUEST_TOKEN_USERNAME` coincide con una cuenta ajena (las del script se reconocen por su nombre «Local Admin» y «Guest Token Service»), el init falla y no se toca. Verificado con un Superset simulado (`asegurar_cuentas.test.py`); la salida de código con `superset shell` real la comprobó QA sobre `apache/superset:6.1.0`.
