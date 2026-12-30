# Plan · MSF-1106 Stock y listado de productos

**Spec:** [`spec.md`](./spec.md) · **Decisiones:** [`decisiones.md`](./decisiones.md). Alcance: `refine` + `supabase`.

## Orden y dependencias

1. **Base compartida** (migración de `codigo_web`, árbol de categorías por rama y componente de vista «Por categorías»): la usan US1, US3 y US4.
2. US2 (ingresos) es independiente de las demás.
3. US4 requiere US3. Las historias se implementan una por una (`/speckit-implement` por fase).

## Decisiones técnicas

- **Árbol en el servidor.** `public.stock_resumen_categorias(p_empresa uuid, p_deposito uuid, p_busqueda text, p_estado text)`: devuelve por categoría visible (`categorias_visibles_efectivas`) `categoria_id, padre_id, nombre, posicion, nivel, productos, stock, reservado, disponible, a_reponer`, con las sumas de toda la rama (descendientes) más una fila «Sin categoría», y `fuera_de_tienda` (productos de la organización fuera de la tienda elegida). Con `p_empresa` nulo = «Todas».
- **Productos de una rama.** Las consultas de las cuatro pantallas de stock reciben `categoria_id` y filtran por la rama con un helper `private.categoria_rama(uuid)` (recursivo, hasta 3 niveles). Se prefiere una RPC por pantalla (`listar_stock`, y los equivalentes de Movimientos, Más vendidos y Toma) sobre cambiar la vista `stock_estados`, para no romper a sus consumidores (Inicio, API, IA).
- **Vista «Por categoría» de Productos.** `public.listar_productos_por_categoria(p_empresa, p_categoria, p_filtro, p_busqueda, p_orden, p_desde, p_limite)` → `producto_id, nombre, sku, codigo_web, stock, tomado (=reservado), disponible, vendidos_30d, activo, estado_stock`, más `total`, `inactivos` y `stock_bajo` dentro de la categoría. `p_orden` es una lista cerrada (`producto|sku|estado|stock|vendidos`) mapeada en el servidor, nunca SQL concatenado.
- **Vendidos 30 días.** Misma regla que `productos_mas_vendidos` (resta notas de crédito), acotada a la tienda.
- **Mercado Libre.** El contrato de las RPC incluye `ml_total int null` y `ml_cuentas jsonb` (`[]`); sin fuente, la UI muestra «Sin publicar». No hay migración. MSF-1127 completa los datos.
- **Código web.** `alter table dominio.productos add column codigo_web text check (codigo_web is null or (btrim(codigo_web) <> '' and length(codigo_web) <= 60))`; trigger/RPC de guardado normaliza (`btrim`, vacío → null). Se suma a las RPC de alta/edición, a `v_productos_listado` (columna al final) y a la búsqueda de la vista nueva.
- **Nombres de compra.** `dominio.nombres_compra (id, organizacion_id, nombre, tipo check in ('todas','mercado_libre','agregado'), creado_por, creado_en)`; índice único `(organizacion_id, lower(btrim(nombre)))`; `unique (organizacion_id, tipo)` parcial para los dos de sistema; sembrados para cada organización existente y por la rutina de alta (patrón `sembrar_motivos_movimiento`). RLS: select por organización y sección Stock; sin escritura directa de `authenticated`.
  - `public.crear_nombre_compra(p_nombre text)` (edición de Stock): normaliza, rechaza vacío, > 100 caracteres, duplicado (devuelve el existente) y nombre igual al de una empresa de la organización.
  - `public.listar_opciones_compra(p_buscar text)`: empresas accesibles + nombres de la organización.
  - `registrar_ingreso_mercaderia` acepta `p_nombre_compra uuid` **además** de `p_empresa` (una sola de las dos; versión nueva con `drop function` de la firma anterior en la misma migración, conservando permisos). `listar_ingresos_mercaderia` suma `p_a_nombre uuid`/`p_a_nombre_tipo` y devuelve `a_nombre text`; `detalle_ingreso_mercaderia` también. El evento `ingreso.registrado` lleva `empresa_id` nulo si es un nombre.
  - `ingresos_mercaderia.empresa_id` → nullable con `check (num_nonnulls(empresa_id, nombre_compra_id) = 1)`; FK compuesta `(nombre_compra_id, organizacion_id)`.
- **Selector de tienda de las pantallas de stock.** Componente compartido `SelectorTiendaStock` (desplegable con buscador) que lee/escribe la empresa activa (`useFiltroPorEmpresaActiva`). Cuando MSF-1138 entregue el selector global se reemplaza sin tocar las pantallas.
- **Vista «Por categorías».** Componente `ArbolCategoriasStock` reutilizado por las cuatro pantallas y datos de `stock_resumen_categorias`; productos de cada rama por tandas con `IntersectionObserver` y «Cargar más».
- **Empresa activa.** Las claves de consulta incluyen la empresa; al cambiar se invalidan todas, se reinicia la tanda, se descarta la categoría no visible y se cierra el diálogo «Registrar movimiento» con aviso.

## Archivos previstos

`supabase/migrations/20270609…` (códigos y nombres de compra), `…_stock_categorias.sql` (árbol y listados), `…_productos_por_categoria.sql`; `supabase/tests/database/*.test.sql`; `apps/web/src/pages/stock/*`, `apps/web/src/pages/productos/list.tsx` y un componente de vista nuevo en `apps/web/src/components/productos/`, `apps/web/src/components/stock/IngresoMercaderiaForm.tsx` y `HistorialIngresos.tsx`; ayuda (`ayuda/contenidos/stock.ts`, `manualPorDestino.ts`), `docs/producto/` y `docs/tecnico/`. La numeración final se toma de `origin/dokploy` al implementar (`verificar-migraciones --estricto`).

## Reversión (migraciones aditivas)

- `codigo_web`: columna nullable; se puede dejar sin uso. Quitarla en un PR posterior (`alter table dominio.productos drop column codigo_web`) exige exportar antes.
- `nombres_compra` y `nombre_compra_id`: aditivos. Volver a `empresa_id not null` solo es posible tras reasignar los ingresos con nombre; se documenta como migración posterior.
- Las RPC nuevas se quitan con `drop function`; las firmas anteriores de ingreso se restauran desde las migraciones `20261021180*`.
- La interfaz se revierte con `git revert -m 1` del merge de la spec.

## Pruebas por riesgo

- **pgTAP** (alto riesgo): árbol y sumas por rama (CA-STK-19-1/-3/-4), orden y filtros de la vista por categoría (CA-CAT-19-1, CA-CAT-20-1/-2), nombres de compra (duplicado, empresa, permisos, CA-STK-20-1…-4), RLS y cierre a `anon`, ingreso anterior intacto (CA-STK-20-2).
- **Vitest**: componentes (árbol, selector de tienda, formulario de ingreso, vista nueva) y el test que **cambia de empresa** en cada pantalla (Principio VIII).
- **E2E (Playwright, sin escritura directa con service key a tablas sin grant):** un recorrido por historia (stock por categorías y Reservado, ingreso a nombre de Mercado Libre, vista por categoría con orden y accesos).
- **Documentación y capturas:** `pnpm docs:capturas` para las pantallas tocadas.
