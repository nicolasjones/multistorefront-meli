-- MSF-1106 (F-STK-19): stock por categorías. Lecturas del servidor para las cuatro pantallas de Stock (Stock actual, Movimientos →
-- resumen por producto, Más vendidos y Toma de inventario): árbol de categorías con sumas por rama y listados de productos por rama.
--
-- Esquemas (Principio VII): sin tablas nuevas; funciones de lectura en `public` (contrato de la web) y helpers en `private`.
-- Todas las RPC son `security definer` con `search_path = ''` porque llaman a helpers `private.*` que `authenticated` no ejecuta.
-- Validan DENTRO: organización de la sesión, sección Stock en lectura/edición, empresa accesible, depósito y categoría de la organización,
-- listas cerradas (`p_estado`), búsqueda acotada y con `%`, `_` y `\` escapados, período completo, ordenado y de hasta 366 días,
-- tope de filas por pedido. Cada tabla leída se filtra por `organizacion_id`.
--
-- Modelo de tienda: con una empresa, los productos son los publicados en ella (`producto_empresa`) y las categorías las visibles en ella
-- (`categorias_visibles_efectivas`); los productos cuya categoría no es visible en esa tienda NO entran al árbol y se cuentan en
-- `fuera_de_tienda`. Con «Todas» (`p_empresa` nulo) entran todos los productos sin publicación o publicados en una empresa accesible, con
-- todas las categorías visibles, y `fuera_de_tienda` es 0. El stock es uno solo por organización: la tienda no cambia las cantidades.
-- «Mercado Libre»: columna preparada (`ml_total` nulo, `ml_cuentas` vacío) hasta que MSF-1127 traiga las cuentas y las unidades.
--
-- Migración aditiva. Reversión (migración posterior): `drop function` de cada función creada abajo (las públicas con su firma y las
-- `private.stock_*`); no se altera ninguna tabla ni vista existente (`stock_estados` queda igual).

-- ============================================================================
-- Helpers
-- ============================================================================

create or replace function private.stock_categorias_visibles(p_empresa uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select c.id
    from dominio.categorias c
   where c.organizacion_id = (select private.organizacion_id())
     and (
       p_empresa is null
       or c.id in (
         select f.categoria_id from private.categorias_visibles_efectivas(p_empresa) f where f.visible
       )
     );
$$;

revoke execute on function private.stock_categorias_visibles(uuid) from public, anon, authenticated;

-- Productos de la tienda y del depósito elegidos, con sus cifras y, si hay período, las unidades vendidas netas de notas de crédito.
-- Es la única fuente de las sumas: el árbol y los listados de las cuatro pantallas salen de acá (misma regla de visibilidad).
create or replace function private.stock_productos_filtrados(
  p_empresa uuid,
  p_deposito uuid,
  p_busqueda text,
  p_estado text,
  p_periodo_desde date,
  p_periodo_hasta date
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  activo boolean,
  categoria_id uuid,
  categoria_visible boolean,
  cantidad integer,
  reservado integer,
  disponible integer,
  minimo integer,
  estado text,
  ultimo_movimiento_en timestamptz,
  vendidas bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.organizacion_id();
  v_busqueda text := nullif(btrim(coalesce(p_busqueda, '')), '');
  v_estado text := coalesce(p_estado, 'todos');
begin
  if v_org is null or (select private.nivel_seccion('stock')) not in ('lectura', 'edicion') then
    raise exception 'Sin permiso para ver el stock.' using errcode = '42501';
  end if;
  if p_empresa is not null and p_empresa not in (select private.empresas_accesibles()) then
    raise exception 'La tienda no es de tu organización o no tenés acceso.' using errcode = '42501';
  end if;
  if p_deposito is not null
     and not exists (select 1 from dominio.depositos d where d.id = p_deposito and d.organizacion_id = v_org) then
    raise exception 'El depósito no es de tu organización.' using errcode = '42501';
  end if;
  if v_estado not in ('todos', 'alertas', 'sin_stock', 'stock_bajo', 'disponible') then
    raise exception 'El estado de stock no es válido.' using errcode = '22023';
  end if;
  if v_busqueda is not null and length(v_busqueda) > 100 then
    raise exception 'La búsqueda admite hasta 100 caracteres.' using errcode = '22023';
  end if;
  if (p_periodo_desde is null) <> (p_periodo_hasta is null) then
    raise exception 'Indicá las fechas Desde y Hasta del período.' using errcode = '22023';
  end if;
  if p_periodo_desde is not null and p_periodo_hasta < p_periodo_desde then
    raise exception 'Hasta no puede ser anterior a Desde.' using errcode = '22023';
  end if;
  if p_periodo_desde is not null and p_periodo_hasta - p_periodo_desde > 365 then
    raise exception 'El período admite hasta 366 días.' using errcode = '22023';
  end if;
  if v_busqueda is not null then
    v_busqueda := replace(replace(replace(v_busqueda, '\', '\\'), '%', '\%'), '_', '\_');
  end if;

  return query
  with visibles as (
    select c from private.stock_categorias_visibles(p_empresa) c
  ), vendidas as (
    select l.producto_id as pid,
           sum(case when v.tipo = 'nota_credito' then -l.cantidad else l.cantidad end)::bigint as unidades
      from dominio.comprobantes_venta_lineas l
      join dominio.comprobantes_venta v
        on v.id = l.comprobante_id and v.organizacion_id = l.organizacion_id
     where p_periodo_desde is not null
       and l.organizacion_id = v_org
       and v.fecha between p_periodo_desde and p_periodo_hasta
       and private.comprobante_cuenta_como_facturado(v.tipo, v.estado)
       and (p_empresa is null or v.empresa_id = p_empresa)
       and (select private.nivel_ventas_en_empresa(v.empresa_id)) in ('lectura', 'edicion')
     group by l.producto_id
  ), base as (
    select p.id as pid, p.nombre as pnombre, p.sku as psku, p.activo as pactivo, p.categoria_id as pcat,
           (p.categoria_id is null or p.categoria_id in (select c from visibles)) as pvisible,
           case when p_deposito is null then e.cantidad else coalesce(xd.cantidad, 0) end as cant,
           case when p_deposito is null then e.reservado else coalesce(xd.reservado, 0) end as res,
           e.minimo as pmin,
           case
             when e.cantidad - e.reservado <= 0 then 'sin_stock'
             when e.cantidad - e.reservado <= e.minimo then 'stock_bajo'
             else 'disponible'
           end as pestado,
           e.ultimo_movimiento_en as pultimo,
           vd.unidades as punidades
      from dominio.productos p
      join dominio.existencias e
        on e.producto_id = p.id and e.organizacion_id = p.organizacion_id
      left join dominio.existencias_deposito xd
        on p_deposito is not null and xd.producto_id = p.id and xd.deposito_id = p_deposito and xd.organizacion_id = p.organizacion_id
      left join vendidas vd on vd.pid = p.id
     where p.organizacion_id = v_org
       and (
         p_empresa is not null and exists (
           select 1 from dominio.producto_empresa pe
            where pe.producto_id = p.id and pe.empresa_id = p_empresa and pe.organizacion_id = v_org)
         or p_empresa is null and (
           not exists (select 1 from dominio.producto_empresa pe
                        where pe.producto_id = p.id and pe.organizacion_id = v_org)
           or exists (select 1 from dominio.producto_empresa pe
                       where pe.producto_id = p.id and pe.organizacion_id = v_org
                         and pe.empresa_id in (select private.empresas_accesibles()))
         )
       )
       and (v_busqueda is null
            or p.nombre ilike '%' || v_busqueda || '%' escape '\'
            or p.sku ilike '%' || v_busqueda || '%' escape '\')
  )
  select b.pid, b.pnombre, b.psku, b.pactivo, b.pcat, b.pvisible,
         b.cant, b.res, b.cant - b.res, b.pmin, b.pestado, b.pultimo, b.punidades
    from base b
   where v_estado = 'todos'
      or (v_estado = 'alertas' and b.pestado in ('sin_stock', 'stock_bajo'))
      or b.pestado = v_estado;
end;
$$;

revoke execute on function private.stock_productos_filtrados(uuid, uuid, text, text, date, date) from public, anon, authenticated;

-- Validación común de los listados de productos por rama.
create or replace function private.stock_validar_pagina(p_categoria uuid, p_sin_categoria boolean, p_desde integer, p_limite integer)
returns void
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_categoria is not null and coalesce(p_sin_categoria, false) then
    raise exception 'Elegí una categoría o «Sin categoría», no las dos.' using errcode = '22023';
  end if;
  if p_categoria is not null
     and not exists (select 1 from dominio.categorias c
                      where c.id = p_categoria and c.organizacion_id = (select private.organizacion_id())) then
    raise exception 'La categoría no es de tu organización.' using errcode = '42501';
  end if;
  if p_desde is null or p_desde < 0 then
    raise exception 'El desplazamiento no puede ser negativo.' using errcode = '22023';
  end if;
  if p_limite is null or p_limite < 1 or p_limite > 200 then
    raise exception 'El límite debe estar entre 1 y 200.' using errcode = '22023';
  end if;
end;
$$;

revoke execute on function private.stock_validar_pagina(uuid, boolean, integer, integer) from public, anon, authenticated;

-- ============================================================================
-- Árbol de categorías con sumas por rama
-- ============================================================================

create or replace function public.stock_resumen_categorias(
  p_empresa uuid default null,
  p_deposito uuid default null,
  p_busqueda text default null,
  p_estado text default 'todos',
  p_periodo_desde date default null,
  p_periodo_hasta date default null,
  p_solo_activos boolean default false
)
returns table (
  categoria_id uuid,
  padre_id uuid,
  nombre text,
  posicion integer,
  nivel integer,
  productos bigint,
  stock bigint,
  reservado bigint,
  disponible bigint,
  a_reponer bigint,
  vendidas bigint,
  fuera_de_tienda bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.organizacion_id();
begin
  -- La validación completa (sección, tienda, depósito, estado, búsqueda y período) vive en el helper que arma la base.
  return query
  with recursive base as (
    select * from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, p_estado, p_periodo_desde, p_periodo_hasta)
     where not coalesce(p_solo_activos, false) or activo
  ), cats as (
    select c.id, c.padre_id, c.nombre, c.posicion
      from dominio.categorias c
     where c.organizacion_id = v_org
       and c.id in (select x from private.stock_categorias_visibles(p_empresa) x)
  ), niveles as (
    select c.id, 1 as nivel from cats c where c.padre_id is null or c.padre_id not in (select id from cats)
    union all
    select c.id, n.nivel + 1 from cats c join niveles n on c.padre_id = n.id where n.nivel < 5
  ), ramas as (
    select c.id as raiz, c.id as hoja from cats c
    union all
    select r.raiz, c.id from ramas r join cats c on c.padre_id = r.hoja
  ), fuera as (
    select count(*)::bigint as n from base b where p_empresa is not null and not b.categoria_visible
  ), por_categoria as (
    select r.raiz as cid,
           count(b.producto_id)::bigint as productos,
           coalesce(sum(b.cantidad), 0)::bigint as stock,
           coalesce(sum(b.reservado), 0)::bigint as reservado,
           coalesce(sum(b.disponible), 0)::bigint as disponible,
           count(b.producto_id) filter (where b.estado in ('sin_stock', 'stock_bajo'))::bigint as a_reponer,
           case when p_periodo_desde is null then null else coalesce(sum(b.vendidas), 0)::bigint end as vendidas
      from ramas r
      left join base b on b.categoria_id = r.hoja and b.categoria_visible
     group by r.raiz
  )
  select c.id, c.padre_id, c.nombre, c.posicion, n.nivel,
         pc.productos, pc.stock, pc.reservado, pc.disponible, pc.a_reponer, pc.vendidas, (select f.n from fuera f)
    from cats c
    join niveles n on n.id = c.id
    join por_categoria pc on pc.cid = c.id
  union all
  select null::uuid, null::uuid, 'Sin categoría'::text, 2147483647, 1,
         count(b.producto_id)::bigint,
         coalesce(sum(b.cantidad), 0)::bigint,
         coalesce(sum(b.reservado), 0)::bigint,
         coalesce(sum(b.disponible), 0)::bigint,
         count(b.producto_id) filter (where b.estado in ('sin_stock', 'stock_bajo'))::bigint,
         case when p_periodo_desde is null then null else coalesce(sum(b.vendidas), 0)::bigint end,
         (select f.n from fuera f)
    from base b
   where b.categoria_id is null
   order by 4, 3;
end;
$$;

comment on function public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean) is
  'MSF-1106: árbol de categorías visibles de la tienda con productos, stock, reservado, disponible, a reponer y vendidas (si hay período, netas de notas de crédito) sumados por toda la rama, más la fila «Sin categoría» (categoria_id nulo). fuera_de_tienda = productos de la tienda cuya categoría no es visible en ella (0 con «Todas»). Exige Stock en lectura/edición.';

revoke execute on function public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean) from public, anon;
grant execute on function public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean) to authenticated;

-- ============================================================================
-- Listados de productos por rama (uno por pantalla)
-- ============================================================================

create or replace function public.listar_stock(
  p_empresa uuid default null,
  p_deposito uuid default null,
  p_busqueda text default null,
  p_estado text default 'todos',
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_desde integer default 0,
  p_limite integer default 25
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  cantidad integer,
  reservado integer,
  disponible integer,
  minimo integer,
  estado text,
  ultimo_movimiento_en timestamptz,
  ml_total integer,
  ml_cuentas jsonb,
  total_filas bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.stock_validar_pagina(p_categoria, p_sin_categoria, p_desde, p_limite);
  return query
  select b.producto_id, b.nombre, b.sku, b.cantidad, b.reservado, b.disponible, b.minimo, b.estado, b.ultimo_movimiento_en,
         null::integer, '[]'::jsonb, count(*) over ()
    from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, p_estado, null, null) b
   where (p_categoria is null and not coalesce(p_sin_categoria, false))
      or (coalesce(p_sin_categoria, false) and b.categoria_id is null)
      or (p_categoria is not null and b.categoria_visible and b.categoria_id in (select private.categoria_rama(p_categoria)))
   order by b.nombre, b.producto_id
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer) is
  'MSF-1106: Stock actual por tienda, depósito, búsqueda, estado y rama de categorías (o «Sin categoría»), por tandas de hasta 200. ml_total/ml_cuentas quedan vacíos hasta MSF-1127.';

revoke execute on function public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer) from public, anon;
grant execute on function public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer) to authenticated;

create or replace function public.listar_movimientos_resumen(
  p_empresa uuid default null,
  p_deposito uuid default null,
  p_busqueda text default null,
  p_estado text default 'todos',
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_periodo_desde date default null,
  p_periodo_hasta date default null,
  p_desde integer default 0,
  p_limite integer default 25
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  cantidad integer,
  reservado integer,
  disponible integer,
  estado text,
  vendidas bigint,
  ml_total integer,
  ml_cuentas jsonb,
  total_filas bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  perform private.stock_validar_pagina(p_categoria, p_sin_categoria, p_desde, p_limite);
  return query
  select b.producto_id, b.nombre, b.sku, b.cantidad, b.reservado, b.disponible, b.estado,
         case when p_periodo_desde is null then null else coalesce(b.vendidas, 0) end,
         null::integer, '[]'::jsonb, count(*) over ()
    from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, p_estado, p_periodo_desde, p_periodo_hasta) b
   where (p_categoria is null and not coalesce(p_sin_categoria, false))
      or (coalesce(p_sin_categoria, false) and b.categoria_id is null)
      or (p_categoria is not null and b.categoria_visible and b.categoria_id in (select private.categoria_rama(p_categoria)))
   order by b.nombre, b.producto_id
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_movimientos_resumen(uuid, uuid, text, text, uuid, boolean, date, date, integer, integer) is
  'MSF-1106: resumen por producto de Movimientos (Queda, Reservado, Disponible, Estado, vendidas del período y Mercado Libre) por rama de categorías.';

revoke execute on function public.listar_movimientos_resumen(uuid, uuid, text, text, uuid, boolean, date, date, integer, integer) from public, anon;
grant execute on function public.listar_movimientos_resumen(uuid, uuid, text, text, uuid, boolean, date, date, integer, integer) to authenticated;

create or replace function public.listar_mas_vendidos_categoria(
  p_empresa uuid default null,
  p_periodo_desde date default null,
  p_periodo_hasta date default null,
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_desde integer default 0,
  p_limite integer default 25
)
returns table (
  posicion bigint,
  producto_id uuid,
  nombre text,
  sku text,
  unidades bigint,
  total_filas bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_periodo_desde is null or p_periodo_hasta is null then
    raise exception 'Indicá las fechas Desde y Hasta.' using errcode = '22023';
  end if;
  perform private.stock_validar_pagina(p_categoria, p_sin_categoria, p_desde, p_limite);
  return query
  with filtrado as (
    select b.producto_id as pid, b.nombre as pnombre, b.sku as psku, b.vendidas as punidades
      from private.stock_productos_filtrados(p_empresa, null, null, 'todos', p_periodo_desde, p_periodo_hasta) b
     where b.vendidas is not null
       and ((p_categoria is null and not coalesce(p_sin_categoria, false))
         or (coalesce(p_sin_categoria, false) and b.categoria_id is null)
         or (p_categoria is not null and b.categoria_visible and b.categoria_id in (select private.categoria_rama(p_categoria))))
  ), ordenado as (
    select f.*, row_number() over (order by f.punidades desc, lower(f.pnombre), f.pid) as pos, count(*) over () as filas
      from filtrado f
  )
  select o.pos, o.pid, o.pnombre, o.psku, o.punidades, o.filas
    from ordenado o
   order by o.pos
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_mas_vendidos_categoria(uuid, date, date, uuid, boolean, integer, integer) is
  'MSF-1106: más vendidos del período (unidades netas de notas de crédito, misma regla que productos_mas_vendidos) acotados a una tienda y a una rama de categorías o «Sin categoría».';

revoke execute on function public.listar_mas_vendidos_categoria(uuid, date, date, uuid, boolean, integer, integer) from public, anon;
grant execute on function public.listar_mas_vendidos_categoria(uuid, date, date, uuid, boolean, integer, integer) to authenticated;

create or replace function public.listar_toma_inventario(
  p_empresa uuid default null,
  p_deposito uuid default null,
  p_busqueda text default null,
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_desde integer default 0,
  p_limite integer default 50
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  sistema integer,
  total_filas bigint
)
language plpgsql
stable
security definer
set search_path = ''
as $$
begin
  if p_deposito is null then
    raise exception 'Elegí el depósito de la toma.' using errcode = '22023';
  end if;
  perform private.stock_validar_pagina(p_categoria, p_sin_categoria, p_desde, p_limite);
  return query
  select b.producto_id, b.nombre, b.sku, b.cantidad, count(*) over ()
    from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, 'todos', null, null) b
   where b.activo
     and ((p_categoria is null and not coalesce(p_sin_categoria, false))
       or (coalesce(p_sin_categoria, false) and b.categoria_id is null)
       or (p_categoria is not null and b.categoria_visible and b.categoria_id in (select private.categoria_rama(p_categoria))))
   order by b.nombre, b.producto_id
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer) is
  'MSF-1106: productos activos de una rama (o «Sin categoría») con su stock en el depósito de la toma, por tandas de hasta 200. El conteo es por el depósito elegido.';

revoke execute on function public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer) from public, anon;
grant execute on function public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer) to authenticated;
