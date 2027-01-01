# Plan · MSF-1106 Stock y listado de productos

**Spec:** [`spec.md`](./spec.md) · **Decisiones:** [`decisiones.md`](./decisiones.md). Alcance: `refine` + `supabase`.

## Orden y dependencias

1. **Base compartida:** `codigo_web` (columna y RPC de producto) y helper de rama de categorías.
2. US1 (stock por categorías), US2 (ingresos), US3 (vista por categoría): US2 es independiente. US4 requiere US3: **los contratos de filtro, contadores y orden se construyen y prueban en US3** (la RPC se entrega completa con su pgTAP en la fase 4); US4 solo agrega los accesos de la interfaz.
3. Una fase por corrida de `/speckit-implement`.

## Reglas comunes de todas las RPC nuevas

- **Modo:** todas las RPC nuevas son `security definer` con `search_path = ''`, porque llaman a helpers `private.*` que `authenticated` no puede ejecutar (p. ej. `categorias_visibles_efectivas`, `categoria_rama`, `empresas_accesibles`). Por eso **validan dentro de la función**: organización (`private.organizacion_id()`), sección Stock en `lectura` o `edicion` (lectura) o `edicion` (escritura) y empresas accesibles, y filtran por `organizacion_id` cada tabla que leen. Se prueba con pgTAP que otra organización no ve nada.
- **Pertenencia:** toda empresa, depósito, categoría y nombre recibido debe ser de `private.organizacion_id()`; si no, error `42501`. Con `p_empresa` nulo («Todas») solo cuentan `private.empresas_accesibles()`.
- **Acotado:** `p_limite` entre 1 y 200, `p_desde >= 0`; `p_filtro`, `p_estado` y `p_orden` son listas cerradas (valor inválido = error `22023`, nunca SQL concatenado); `p_busqueda` y `p_buscar` de hasta 100 caracteres con `%`, `_` y `\` escapados.
- **Privilegios:** `revoke execute … from public, anon` y `grant execute … to authenticated` en cada firma nueva (también las reemplazadas); los helpers `private.*` sin `grant` a `authenticated`. pgTAP: aislamiento entre organizaciones y entre empresas, `anon` cerrado, valores inválidos.

## Decisiones técnicas

- **Árbol en el servidor.** `public.stock_resumen_categorias(p_empresa uuid, p_deposito uuid, p_busqueda text, p_estado text, p_periodo_desde date default null, p_periodo_hasta date default null)` (se pasan los dos o ninguno; `hasta >= desde` y un rango de hasta 366 días, si no error `22023`): por categoría visible devuelve `categoria_id, padre_id, nombre, posicion, nivel, productos, stock, reservado, disponible, a_reponer, vendidas` (suma de toda la rama; `vendidas` solo si hay período; netas de notas de crédito) y una fila «Sin categoría» (`categoria_id` nulo). Se filtra por `visible = true` (la función devuelve todas las categorías con esa columna booleana). Devuelve además `fuera_de_tienda` (productos que quedan fuera de la tienda elegida; 0 con «Todas»). **Visibilidad:** con una empresa, `private.categorias_visibles_efectivas(p_empresa)`; con «Todas», la unión de esa función sobre las empresas accesibles.
- **Filtrar por rama.** Cada pantalla de stock recibe `p_categoria uuid` (rama completa, vía `private.categoria_rama(uuid)`, 3 niveles) y `p_sin_categoria boolean` para «Sin categoría». Se agregan RPC nuevas de lectura (`listar_stock`, `listar_movimientos_resumen`, `listar_mas_vendidos_categoria`, `listar_toma_inventario`) con sus firmas definidas en la tarea de cada pantalla; no se altera la vista `stock_estados` (la usan Inicio, la API y la IA).
- **Productos «Por categoría».** `public.listar_productos_por_categoria(p_empresa, p_categoria, p_sin_categoria, p_filtro ('todos'|'inactivos'|'stock_bajo'), p_busqueda, p_orden ('producto'|'sku'|'estado'|'stock'|'vendidos'), p_direccion, p_desde, p_limite)` → `producto_id, nombre, sku, codigo_web, stock, tomado (=reservado), disponible, vendidos_30d, activo, estado_stock, miniatura`, y por separado `total`, `inactivos` y `stock_bajo` de la categoría. **Se entrega completa en la fase 4** con el pgTAP de filtro, contadores y todos los órdenes.
- **Mercado Libre.** Las RPC devuelven `ml_total int null` y `ml_cuentas jsonb` (`[]`); sin fuente la UI dice «Sin publicar». Sin migración; MSF-1127 completa los datos.
- **Código web.** `alter table dominio.productos add column codigo_web text check (codigo_web is null or (btrim(codigo_web) <> '' and length(codigo_web) <= 60))`. Se suma a `crear_producto` y `actualizar_producto` **reemplazando** su firma (`drop function` de la anterior y mismos permisos, para no dejar sobrecargas ambiguas); la RPC recorta y convierte vacío en nulo y exige la sección Productos en `edicion` (ya lo exige). También a `v_productos_listado` (columna al final). Importar/exportar por planilla no lo incluye.
- **Nombres de compra.** `dominio.nombres_compra (id, organizacion_id, nombre, tipo check in ('todas','mercado_libre','agregado'), creado_por, creado_en)`, `unique (id, organizacion_id)`, índice único `(organizacion_id, lower(btrim(nombre)))`, único parcial `(organizacion_id, tipo)` para los de sistema; los de sistema son inmutables: un trigger rechaza UPDATE y DELETE de ellos salvo el borrado en cascada de la baja de la organización (se permite cuando la organización ya no existe). Sembrados para cada organización existente y por la rutina de alta. Privilegios: `revoke all … from anon, public`; `grant select … to authenticated`; `grant … to service_role`; sin insert/update/delete para `authenticated` (escribe solo la RPC). RLS select: organización y sección Stock en `lectura` o `edicion`. Entra en `private.conjuntos_exportacion_total()` **en la misma migración** (partiendo de la lista vigente completa de `origin/dokploy`) y en `baja_organizacion` (verificar al implementar cómo enumera las tablas).
  - `public.crear_nombre_compra(p_nombre text)`: normaliza, rechaza vacío, > 100 caracteres, igual al de una empresa de la organización, y duplicado (devuelve el existente); **tope de 200 nombres por organización** con error claro. Registra el evento `nombre_compra.creado` (sin empresa; se ve en la actividad sin filtro de empresa) y se declara en el seed de `registro_inalterable.test.sql`.
  - `public.listar_opciones_compra(p_buscar text)`: empresas accesibles + nombres de la organización, hasta 50 filas.
  - **Ingresos.** `ingresos_mercaderia.empresa_id` pasa a nullable con `check (num_nonnulls(empresa_id, nombre_compra_id) = 1)` y FK compuesta `(nombre_compra_id, organizacion_id)`. `registrar_ingreso_mercaderia` acepta `p_nombre_compra uuid` además de `p_empresa` (exactamente una); `listar_ingresos_mercaderia` suma `p_a_nombre uuid` (id de empresa o de nombre; se resuelve contra ambas tablas) y devuelve `a_nombre text`; `detalle_ingreso_mercaderia` también. Cada firma nueva reemplaza a la anterior (`drop function`) y repite `revoke`/`grant`. `ingreso.registrado` e `ingreso.anulado` llevan `empresa_id` nulo si es un nombre.
  - **Dependientes de `empresa_id` a revisar y corregir (con pgTAP):** `anular_ingreso_mercaderia`, `historial_costos_producto`, `dominio.archivo_ingresos_mercaderia` (y su archivado), la exportación y `HistorialIngresos`.
- **Selector de tienda de stock.** Se extiende `FiltroEmpresa` con una variante desplegable con buscador (test propio); `pnpm ui:empresas:check` debe seguir en verde. Cuando MSF-1138 entregue el selector global se reemplaza sin tocar las pantallas.
- **Vista «Por categorías».** Componente único `ArbolCategoriasStock` para las cuatro pantallas; productos de cada rama por tandas con `IntersectionObserver` y «Cargar más». Las cuatro pantallas pasan a carga infinita en las vistas nuevas.
- **Empresa activa.** Las claves de consulta incluyen la empresa; al cambiar se invalidan todas, se reinicia la tanda, se descarta la categoría no visible y se cierra «Registrar movimiento» con aviso.

## Archivos previstos

Migraciones (numeración final desde `origin/dokploy`): `…_productos_codigo_web.sql`, `…_categoria_rama.sql`, `…_stock_categorias.sql`, `…_nombres_compra.sql`, `…_ingresos_a_nombre_de.sql`, `…_productos_por_categoria.sql`; pgTAP en `supabase/tests/database/`; `apps/web/src/pages/stock/*`, `pages/productos/list.tsx`, `pages/productos/create.tsx|edit.tsx`, `components/stock/{ArbolCategoriasStock,IngresoMercaderiaForm,HistorialIngresos}.tsx`, `components/pagina/FiltroEmpresa.tsx`, componente de la vista nueva en `components/productos/`; ayuda (`ayuda/contenidos/stock.ts`, `manualPorDestino.ts`), `docs/producto/` y `docs/tecnico/`.

## Reversión (migraciones aditivas)

- `codigo_web`: columna nullable; se puede dejar sin uso; quitarla es un PR posterior (exportar antes). Las firmas anteriores de `crear_producto`/`actualizar_producto` se restauran desde la última migración que las define (se identifica al implementar).
- `nombres_compra` y `nombre_compra_id`: aditivos. Volver a `empresa_id not null` exige reasignar antes los ingresos con nombre (migración posterior documentada).
- Firmas de ingreso: `registrar_ingreso_mercaderia` vigente = `20270205110205_costo_ingreso_opcional.sql`; `listar_`/`detalle_` y `anular_` = su última redefinición (grep al implementar). Las RPC nuevas se quitan con `drop function`.
- La interfaz se revierte con `git revert -m 1` del merge.

## Pruebas por riesgo

- **pgTAP:** árbol y sumas (CA-STK-19-1/-3/-4), visibilidad con «Todas», aislamiento entre organizaciones y empresas, valores inválidos y tope de filas, nombres de compra (duplicado, empresa, tope, inmutables, permisos, RLS, `anon`), ingresos anteriores intactos y anulación/archivado/historial de costos con ingreso a nombre de un nombre (CA-STK-20-1…-4), vista por categoría con filtro, contadores y órdenes (CA-CAT-19/20).
- **Vitest:** componentes, una prueba por pantalla de stock con selector y mismas sumas (CA-STK-19-5), texto de «Reservado» (RF-STK-19-7) y el test que cambia de empresa en cada pantalla (Principio VIII).
- **E2E:** un recorrido por historia, sin escritura con service key en tablas sin grant.
- **Docs y capturas:** `pnpm docs:capturas` para las pantallas tocadas.

## Desvíos de la implementación (mandan sobre el texto anterior)

- **Código web:** se guarda con `public.guardar_codigo_web(uuid, text)` (más `grant update (codigo_web)`), no con parámetros nuevos de `crear_producto`/`actualizar_producto` (11 y 17 parámetros con varios llamadores). El alta y la edición lo llaman después de guardar el producto. `v_productos_listado` parte de la definición de tres niveles de `20270608000000`.
- **Exportación total y baja:** desde MSF-817 `conjuntos_exportacion_total()` no lleva lista de tablas: lee `private.exportacion_total_columnas`. Se suman filas ahí para `productos.codigo_web`, `nombres_compra` y `ingresos_mercaderia.nombre_compra_id`. No existe `baja_organizacion`: la baja es la cascada de `organizaciones`, que el disparador de nombres de sistema contempla.
- **Archivo de ingresos:** `dominio.archivo_ingresos_mercaderia` no guarda empresa (proveedor y operador van como texto), así que no cambia.
- **«Todas» en Stock vs. Productos:** en las pantallas de stock «Todas» incluye todas las categorías y todos los productos con existencias de la organización (el stock es uno solo), así las sumas coinciden con el total de productos y `fuera_de_tienda` vale 0. En «Por categoría» de Productos, «Todas» cuenta los productos publicados en alguna tienda accesible. Un producto sin publicar aparece en Stock y no en Productos «Por categoría»: es deliberado y está probado en pgTAP.
- **Período en Movimientos:** la pantalla no tiene selector de período; las vendidas de su vista por categorías son las de los últimos 30 días.
- **Cambio de tienda en «Por categoría»:** vuelve siempre a «Todas las categorías» (en vez de comprobar visibilidad); el servidor devuelve vacío para una categoría oculta.
- **Toma de inventario:** su árbol cuenta solo productos activos (`p_solo_activos`), igual que su lista.
- **«Ver compras de»** parte de la empresa activa y queda en «Todas» con «Todas mis empresas».
- **Capturas del manual y E2E:** no se pudieron rehacer/correr en el nodo sin stack local; quedan como seguimiento trazado con `sdlc pendiente` en cada historia.
- **Fidelidad del ingreso de mercadería (RF-STK-20-6…-8):** `registrar_ingreso_mercaderia` suma `p_deposito` y `listar_ingresos_mercaderia` toma el destino del movimiento (sin cambios de esquema). El panel se publica antes que la migración: ante `PGRST202` reintenta sin `p_deposito` solo si el elegido es el depósito por defecto.

