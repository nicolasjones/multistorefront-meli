-- F-CAT-08 (spec 20261020-120000-catalogo-listado-y-categorias, Decisión 1 revisada): las categorías del catálogo
-- admiten 3 niveles (categoría / subcategoría / sub subcategoría) en vez de 2.
--
-- Por qué: el catálogo real del cliente (San Javucho) tiene árbol de tres niveles —«ACCESORIOS VIDEOJUEGOS >
-- SONY > PS3»— y hay que poder cargarlo tal cual, sin achatarlo ni renombrar sus categorías.
--
-- Qué cambia (nada se destruye: todo es aditivo o una redefinición de función):
--   * `private.validar_categorias_tres_niveles()` reemplaza a la de 2 niveles: una categoría puede tener padre
--     hasta el segundo nivel (queda en el tercero) y una categoría de tercer nivel no puede tener subcategorías.
--     Sigue sin permitirse que una categoría sea su propio padre ni que un nodo sea antepasado de sí mismo
--     (ciclos), ahora con la profundidad calculada sobre el árbol completo.
--   * El disparador diferido pasa de `dominio.categorias_dos_niveles` a `dominio.categorias_tres_niveles`, así
--     las validaciones siguen corriendo sobre el estado final de la transacción (un reordenado válido no falla
--     por estados intermedios) y las RPC siguen fallando con su mensaje claro.
--   * `private.categorias_visibles_efectivas(empresa)` es la nueva definición de «categoría visible»: la
--     categoría es visible si ella y TODAS sus antecesoras lo son (antes solo miraba al padre). Se usa en la
--     visibilidad efectiva del catálogo, en la lectura anónima y en la imagen pública.
--   * `private.ruta_categoria(id)` arma la ruta completa («Raíz > Sub > SubSub») para el registro de actividad.
--
-- Reversión (migración posterior, solo mientras no haya datos de tres niveles):
--   drop function private.categorias_visibles_efectivas(uuid);
--   drop function private.validar_categorias_tres_niveles();
--   create or replace function private.validar_categorias_dos_niveles() ... (la versión de 2 niveles);
--   drop trigger categorias_tres_niveles on dominio.categorias;
--   create constraint trigger categorias_dos_niveles after insert or update of padre_id on dominio.categorias
--     deferrable initially deferred for each row execute function private.validar_categorias_dos_niveles();
--   y volver a definir las RPC y las funciones de lectura con la versión de 2 niveles.

-- ============================================================================
-- Validación de la profundidad del árbol
-- ============================================================================


create or replace function private.validar_categorias_tres_niveles()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  v_padre uuid;
  v_profundidad integer := 1; -- 1 = raíz, 2 = subcategoría, 3 = sub subcategoría
  v_ciclo boolean := false;
begin
  select c.padre_id into v_padre from dominio.categorias c where c.id = new.id;
  if not found or v_padre is null then
    v_profundidad := 1;
  else
    if v_padre = new.id then
      raise exception 'Una categoría no puede ser su propia categoría padre' using errcode = '23514';
    end if;
    -- Profundidad del padre = cantidad de antecesoras (incluido él). El `union` (no `union all`) corta el
    -- recorrido aunque el árbol tuviera un ciclo, así que la consulta nunca se queda colgada.
    with recursive ancestros(id) as (
      select c.id from dominio.categorias c where c.id = v_padre
      union
      select c.padre_id
        from ancestros a
        join dominio.categorias c on c.id = a.id
       where c.padre_id is not null
    )
    select count(*), bool_or(a.id = new.id)
      into v_profundidad, v_ciclo
      from ancestros a;
    v_profundidad := coalesce(v_profundidad, 1) + 1;
    if v_ciclo then
      raise exception 'Una categoría no puede ser antepasada de sí misma' using errcode = '23514';
    end if;
    if v_profundidad > 3 then
      raise exception 'Las categorías admiten hasta 3 niveles: elegí una categoría de primer o segundo nivel como padre'
        using errcode = '23514';
    end if;
  end if;

  -- Una categoría de tercer nivel no puede tener subcategorías (el árbol tiene 3 niveles, no más).
  if v_profundidad >= 3 and exists (
    select 1 from dominio.categorias h where h.padre_id = new.id
  ) then
    raise exception 'Una categoría de tercer nivel no puede tener subcategorías (máximo 3 niveles)'
      using errcode = '23514';
  end if;
  return null;
end;
$$;

revoke execute on function private.validar_categorias_tres_niveles() from public, anon, authenticated;

drop trigger if exists categorias_dos_niveles on dominio.categorias;
drop trigger if exists categorias_tres_niveles on dominio.categorias;

create constraint trigger categorias_tres_niveles
  after insert or update of padre_id on dominio.categorias
  deferrable initially deferred
  for each row execute function private.validar_categorias_tres_niveles();

drop function if exists private.validar_categorias_dos_niveles();

-- ============================================================================
-- Visibilidad efectiva de una categoría: la categoría y todas sus antecesoras
-- ============================================================================

create or replace function private.categorias_visibles_efectivas(p_empresa uuid)
returns table (categoria_id uuid, visible boolean)
language sql
stable
security definer
set search_path = ''
as $$
  with recursive cat as (
    select c.id, c.padre_id, coalesce(ct.visible, true) as visible
      from dominio.categorias c
      join dominio.empresas e on e.id = p_empresa and e.organizacion_id = c.organizacion_id
      left join dominio.categorias_tienda ct on ct.empresa_id = p_empresa and ct.categoria_id = c.id
  ),
  efectivas as (
    select c.id, c.visible, 1 as nivel from cat c where c.padre_id is null
    union all
    select c.id, c.visible and p.visible, p.nivel + 1
      from cat c
      join efectivas p on p.id = c.padre_id
     where p.nivel < 5
  )
  select e.id, e.visible from efectivas e;
$$;

revoke execute on function private.categorias_visibles_efectivas(uuid) from public, anon, authenticated;

comment on function private.categorias_visibles_efectivas(uuid) is
  'F-CAT-08: visibilidad efectiva de cada categoría de una empresa: visible si ella y todas sus antecesoras lo están (árbol de 3 niveles).';

-- ============================================================================
-- Catálogo efectivo de la tienda (la usa la gestión y las lecturas públicas)
-- ============================================================================

-- Ruta completa de la categoría
-- ============================================================================
-- Ruta completa de la categoría (registro de actividad)
-- ============================================================================

create or replace function private.ruta_categoria(p_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  with recursive ruta(id, nombre, padre_id, camino, nivel) as (
    select c.id, c.nombre, c.padre_id, c.nombre, 1
      from dominio.categorias c
     where c.id = p_id
    union all
    select p.id, p.nombre, p.padre_id, p.nombre || ' > ' || r.camino, r.nivel + 1
      from ruta r
      join dominio.categorias p on p.id = r.padre_id
     where r.nivel < 5
  )
  select camino from ruta order by nivel desc limit 1;
$$;

-- Lecturas de la tienda y del catálogo: visibilidad por todas las antecesoras (definiciones vigentes, solo cambia el filtro de visibilidad)
CREATE OR REPLACE FUNCTION private.catalogo_tienda_efectivo(p_empresa uuid)
 RETURNS TABLE(producto_id uuid, nombre text, activo boolean, moneda text, precio numeric, stock integer, categoria_id uuid, visible boolean, destacado boolean, efectivo boolean, motivo text)
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  with cat as (
    -- Una categoría es visible si ella y todas sus antecesoras lo son.
    select v.categoria_id as id, v.visible
      from private.categorias_visibles_efectivas(p_empresa) v
  ),
  base as (
    select p.id, p.nombre, p.activo, p.moneda, p.precio_lista, p.categoria_id,
           coalesce(pt.visible, true) as visible,
           coalesce(pt.destacado, false) as destacado,
           coalesce(cat.visible, true) as cat_visible,
           ex.cantidad
      from dominio.producto_empresa pe
      join dominio.productos p on p.id = pe.producto_id and p.organizacion_id = pe.organizacion_id
      left join dominio.productos_tienda pt on pt.empresa_id = pe.empresa_id and pt.producto_id = p.id
      left join cat on cat.id = p.categoria_id
      left join dominio.existencias ex on ex.producto_id = p.id and ex.organizacion_id = p.organizacion_id
     where pe.empresa_id = p_empresa
  )
  select b.id, b.nombre, b.activo, b.moneda, b.precio_lista, b.cantidad, b.categoria_id, b.visible, b.destacado,
         b.activo and b.visible and b.cat_visible,
         case
           when not b.activo then 'No se muestra: producto inactivo'
           when not b.cat_visible then 'No se muestra: categoría oculta'
         end
    from base b;
$$;

CREATE OR REPLACE FUNCTION publico.catalogo_visible_por_dominio(host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  with t as (
    select e.id as empresa_id, e.organizacion_id
      from dominio.tiendas ti
      join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id
     where ti.dominio = private.normalizar_host(host) and e.activa
  ),
  prod as (
    select x.*
      from t, lateral private.catalogo_tienda_efectivo(t.empresa_id) x
     where x.efectivo
  ),
  cat as (
    select c.id, c.nombre, c.padre_id, c.posicion
      from t
      join dominio.categorias c on c.organizacion_id = t.organizacion_id
      join private.categorias_visibles_efectivas(t.empresa_id) v on v.categoria_id = c.id
     where v.visible
  )
  select case when not exists (select 1 from t) then null else jsonb_build_object(
    'categorias', coalesce((
      select jsonb_agg(jsonb_build_object('id', c.id, 'nombre', c.nombre, 'padre_id', c.padre_id)
                       order by (c.padre_id is not null), c.posicion, c.id) from cat c), '[]'::jsonb),
    'productos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', p.producto_id,
               'nombre', p.nombre,
               'moneda', p.moneda,
               'precio', p.precio,
               'tiene_imagen', exists (select 1 from dominio.producto_imagenes i where i.producto_id = p.producto_id),
               'categoria_id', p.categoria_id,
               'destacado', p.destacado
             ) order by p.destacado desc, lower(p.nombre), p.producto_id) from prod p), '[]'::jsonb)
  ) end;
$$;

CREATE OR REPLACE FUNCTION publico.categorias_por_dominio(host text)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  with recursive t as (
    select e.id as empresa_id, e.organizacion_id
      from dominio.tiendas ti
      join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id
     where ti.dominio = private.normalizar_host(host) and e.activa
  ),
  efectivos as materialized (
    select x.producto_id, x.nombre, x.categoria_id
      from t, lateral private.catalogo_tienda_efectivo(t.empresa_id) x
     where x.efectivo and x.categoria_id is not null
  ),
  conteo as materialized (
    select e.categoria_id, count(*) as n
      from efectivos e
     group by e.categoria_id
  ),
  cat as materialized (
    select c.id, c.nombre, c.padre_id, c.posicion
      from t
      join dominio.categorias c on c.organizacion_id = t.organizacion_id
      join private.categorias_visibles_efectivas(t.empresa_id) v on v.categoria_id = c.id
     where v.visible
  ),
  arbol(raiz, id, nivel) as (
    select c.id, c.id, 0 from cat c
    union all
    select a.raiz, c.id, a.nivel + 1 from arbol a join cat c on c.padre_id = a.id where a.nivel < 10
  ),
  total as (
    select a.raiz as id, sum(k.n) as n
      from arbol a join conteo k on k.categoria_id = a.id
     group by a.raiz
  ),
  img_producto as materialized (
    select distinct on (pi.producto_id) pi.producto_id, pi.ruta
      from efectivos e
      join dominio.producto_imagenes pi on pi.producto_id = e.producto_id
     order by pi.producto_id, pi.posicion
  ),
  imagen as materialized (
    select distinct on (a.raiz) a.raiz as id, ip.ruta
      from arbol a
      join efectivos e on e.categoria_id = a.id
      join img_producto ip on ip.producto_id = e.producto_id
     order by a.raiz, lower(e.nombre), e.producto_id
  )
  select case when not exists (select 1 from t) then null else jsonb_build_object(
    'categorias', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', c.id,
               'nombre', c.nombre,
               'padre_id', c.padre_id,
               'productos', tt.n,
               'imagen', im.ruta
             ) order by (c.padre_id is not null), c.posicion, c.id)
        from cat c
        join total tt on tt.id = c.id
        left join imagen im on im.id = c.id), '[]'::jsonb)
  ) end;
$$;

CREATE OR REPLACE FUNCTION private.imagen_publica(p_ruta text)
 RETURNS boolean
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $$
  select exists (
    select 1
      from dominio.producto_imagenes i
      join dominio.productos p on p.id = i.producto_id and p.organizacion_id = i.organizacion_id
      join dominio.producto_empresa pe on pe.producto_id = p.id and pe.organizacion_id = p.organizacion_id
      join dominio.tiendas ti on ti.empresa_id = pe.empresa_id and ti.organizacion_id = pe.organizacion_id
      join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id and e.activa
      left join dominio.productos_tienda pt on pt.empresa_id = e.id and pt.producto_id = p.id
     where i.ruta = p_ruta
       and p.activo
       and coalesce(pt.visible, true)
       and not exists (
         select 1
           from private.categorias_visibles_efectivas(e.id) v
          where v.categoria_id = p.categoria_id and not v.visible
       )
  );
$$;

create or replace view public.v_productos_listado
with (security_invoker = true) as
SELECT id,
    organizacion_id,
    nombre,
    sku,
    activo,
    ( SELECT i.ruta
           FROM dominio.producto_imagenes i
          WHERE ((i.producto_id = p.id) AND (i.organizacion_id = p.organizacion_id))
          ORDER BY i.posicion
         LIMIT 1) AS imagen_ruta,
    updated_at,
    COALESCE(( SELECT array_agg(pe.empresa_id ORDER BY pe.empresa_id) AS array_agg
           FROM dominio.producto_empresa pe
          WHERE ((pe.producto_id = p.id) AND (pe.organizacion_id = p.organizacion_id))), '{}'::uuid[]) AS empresa_ids,
    categoria_id,
    ( WITH RECURSIVE r(id, nombre, padre_id, camino, nivel) AS (
                 SELECT c.id, c.nombre, c.padre_id, c.nombre, 1
                   FROM dominio.categorias c
                  WHERE c.id = p.categoria_id AND c.organizacion_id = p.organizacion_id
                UNION ALL
                 SELECT q.id, q.nombre, q.padre_id, q.nombre || ' > ' || r.camino, r.nivel + 1
                   FROM r
                     JOIN dominio.categorias q ON q.id = r.padre_id AND q.organizacion_id = p.organizacion_id
                  WHERE r.nivel < 5
                )
         SELECT r.camino FROM r ORDER BY r.nivel DESC LIMIT 1) AS categoria_ruta,
    ( SELECT array_agg(a.id ORDER BY a.nivel)
           FROM ( WITH RECURSIVE ca(id, padre_id, nivel) AS (
                         SELECT c.id, c.padre_id, 1
                           FROM dominio.categorias c
                          WHERE c.id = p.categoria_id AND c.organizacion_id = p.organizacion_id
                        UNION ALL
                         SELECT c2.id, c2.padre_id, ca.nivel + 1
                           FROM ca
                             JOIN dominio.categorias c2 ON c2.id = ca.padre_id AND c2.organizacion_id = p.organizacion_id
                          WHERE ca.nivel < 5
                        )
                 SELECT ca.id, ca.nivel FROM ca) a) AS categoria_ids,
    COALESCE(disponibilidad_manual,
        CASE
            WHEN (id IN ( SELECT private.productos_con_stock() AS productos_con_stock)) THEN 'stock'::text
            ELSE 'sin_stock'::text
        END) AS disponibilidad,
    codigo_barras,
    compatible_con,
    ( SELECT
                CASE
                    WHEN ((e.cantidad - e.reservado) <= 0) THEN 'sin_stock'::text
                    WHEN ((e.cantidad - e.reservado) <= e.minimo) THEN 'stock_bajo'::text
                    ELSE 'disponible'::text
                END AS "case"
           FROM dominio.existencias e
          WHERE ((e.producto_id = p.id) AND (e.organizacion_id = p.organizacion_id))) AS estado_stock
   FROM dominio.productos p;

revoke all on public.v_productos_listado from public, anon;
grant select on public.v_productos_listado to authenticated;
