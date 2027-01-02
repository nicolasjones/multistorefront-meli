-- MSF-1109 / MSF-1110: la vista «Por categoría» de Productos responde al prototipo (`ProductosPorCategoria.dc.html`).
--   * «Stock bajo» (filtro y contador) incluye los productos activos sin stock.
--   * p_filtro admite además «inactivos_stock_bajo» (los dos accesos marcados a la vez).
--   * El orden «stock» es por disponible (stock menos tomado), no por stock real.
--   * El listado devuelve el nombre de la categoría de cada producto.
--   * `categorias_con_productos` dice qué categorías se ofrecen como chip en la tienda elegida (o «Todas»).
-- El listado se quita y se vuelve a crear en la misma transacción porque suma una columna de salida; los parámetros no cambian,
-- así que la web anterior sigue funcionando. Sin tablas ni columnas nuevas y sin costos.
-- Reversión (migración posterior): drop function public.categorias_con_productos(uuid); drop function public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer);
--   y volver a crear el listado y los contadores como en `20270612000100_productos_por_categoria.sql`, con sus grants.

drop function if exists public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer);

create function public.listar_productos_por_categoria(
  p_empresa uuid default null,
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_filtro text default 'todos',
  p_busqueda text default null,
  p_orden text default 'producto',
  p_direccion text default 'asc',
  p_desde integer default 0,
  p_limite integer default 50
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  codigo_web text,
  stock integer,
  tomado integer,
  disponible integer,
  vendidos_30d bigint,
  activo boolean,
  estado_stock text,
  categoria text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_hoy date := (now() at time zone 'America/Argentina/Buenos_Aires')::date;
begin
  if p_filtro is null or p_filtro not in ('todos', 'inactivos', 'stock_bajo', 'inactivos_stock_bajo') then
    raise exception 'El filtro debe ser todos, inactivos, stock_bajo o inactivos_stock_bajo.' using errcode = '22023';
  end if;
  if p_orden is null or p_orden not in ('producto', 'sku', 'estado', 'stock', 'vendidos') then
    raise exception 'El orden debe ser producto, sku, estado, stock o vendidos.' using errcode = '22023';
  end if;
  if p_direccion is null or p_direccion not in ('asc', 'desc') then
    raise exception 'La dirección debe ser asc o desc.' using errcode = '22023';
  end if;
  if p_desde is null or p_desde < 0 or p_limite is null or p_limite < 1 or p_limite > 200 then
    raise exception 'El desde debe ser 0 o más y el límite estar entre 1 y 200.' using errcode = '22023';
  end if;

  return query
  with base as (
    select b.*
      from private.productos_por_categoria_base(p_empresa, p_categoria, p_sin_categoria, p_busqueda) b
     -- «Inactivos» y «Stock bajo» se combinan (ambos a la vez). «Stock bajo» incluye los sin stock y solo cuenta activos.
     where (p_filtro not in ('inactivos', 'inactivos_stock_bajo') or not b.activo)
       and (p_filtro not in ('stock_bajo', 'inactivos_stock_bajo') or (b.activo and b.estado_stock <> 'disponible'))
  ), vendidos as (
    select l.producto_id as pid,
           sum(case when v.tipo = 'nota_credito' then -l.cantidad else l.cantidad end)::bigint as unidades
      from dominio.comprobantes_venta_lineas l
      join dominio.comprobantes_venta v
        on v.id = l.comprobante_id and v.organizacion_id = l.organizacion_id
     where l.organizacion_id = v_org
       and l.producto_id in (select x.producto_id from base x)
       and v.fecha between v_hoy - 29 and v_hoy
       and private.comprobante_cuenta_como_facturado(v.tipo, v.estado)
       and ((p_empresa is not null and v.empresa_id = p_empresa)
         or (p_empresa is null and v.empresa_id in (select private.empresas_accesibles())))
       and (select private.nivel_ventas_en_empresa(v.empresa_id)) in ('lectura', 'edicion')
     group by l.producto_id
  ), filas as (
    select b.producto_id as pid, b.nombre as pnombre, b.sku as psku, b.codigo_web as pcodigo, b.stock as pstock,
           b.tomado as ptomado, coalesce(d.unidades, 0)::bigint as pvendidos, b.activo as pactivo, b.estado_stock as pestado,
           case p_orden
             when 'producto' then lower(b.nombre)
             when 'sku' then lower(coalesce(b.sku, ''))
           end as clave_texto,
           case p_orden
             when 'stock' then (b.stock - b.tomado)::numeric
             when 'vendidos' then coalesce(d.unidades, 0)::numeric
             when 'estado' then (case when not b.activo then 0 else 1 end * 10
                                 + case b.estado_stock when 'sin_stock' then 0 when 'stock_bajo' then 1 else 2 end)::numeric
           end as clave_num
      from base b
      left join vendidos d on d.pid = b.producto_id
  )
  select f.pid, f.pnombre, f.psku, f.pcodigo, f.pstock, f.ptomado, f.pstock - f.ptomado, f.pvendidos, f.pactivo, f.pestado, c.nombre
    from filas f
    join dominio.productos p on p.id = f.pid and p.organizacion_id = v_org
    left join dominio.categorias c on c.id = p.categoria_id and c.organizacion_id = v_org
   order by
     case when p_direccion = 'asc' then f.clave_texto end asc,
     case when p_direccion = 'desc' then f.clave_texto end desc,
     case when p_direccion = 'asc' then f.clave_num end asc,
     case when p_direccion = 'desc' then f.clave_num end desc,
     lower(f.pnombre), f.pid
   limit p_limite
  offset p_desde;
end;
$$;

comment on function public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer) is
  'MSF-1109: productos de una categoría (toda su rama) o «Sin categoría» para una tienda o «Todas», con el nombre de su categoría: stock, tomado (reservado), disponible, vendidos 30 días netos de notas de crédito, estado y código web. Filtro todos|inactivos|stock_bajo|inactivos_stock_bajo (stock bajo incluye sin stock); orden producto|sku|estado|stock (disponible)|vendidos. Exige stock en lectura/edicion.';

revoke execute on function public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer) from public, anon;
grant execute on function public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer) to authenticated;

create or replace function public.contar_productos_por_categoria(
  p_empresa uuid default null,
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_busqueda text default null
)
returns table (total bigint, inactivos bigint, stock_bajo bigint)
language sql
stable
security definer
set search_path = ''
as $$
  select count(*)::bigint,
         count(*) filter (where not b.activo)::bigint,
         count(*) filter (where b.activo and b.estado_stock <> 'disponible')::bigint
    from private.productos_por_categoria_base(p_empresa, p_categoria, p_sin_categoria, p_busqueda) b;
$$;

comment on function public.contar_productos_por_categoria(uuid, uuid, boolean, text) is
  'MSF-1110: contadores de la vista «Por categoría»: productos, inactivos y con stock bajo o sin stock (solo activos) de la categoría y tienda elegidas.';

revoke execute on function public.contar_productos_por_categoria(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.contar_productos_por_categoria(uuid, uuid, boolean, text) to authenticated;

-- Chips de la vista: categorías visibles en la tienda (con «Todas», en alguna tienda accesible; misma fuente que el listado,
-- `private.categorias_visibles_efectivas`) que tienen productos de esa tienda, propios o de sus subcategorías. Una fila con
-- categoría nula significa que hay productos sin categoría.
create function public.categorias_con_productos(p_empresa uuid default null)
returns table (categoria_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_column
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select private.nivel_seccion('stock')) not in ('lectura', 'edicion') then
    raise exception 'Sin permiso para ver el stock.' using errcode = '42501';
  end if;
  if p_empresa is not null and p_empresa not in (select private.empresas_accesibles()) then
    raise exception 'La tienda elegida no está disponible.' using errcode = '42501';
  end if;

  return query
  with recursive tiendas as (
    select p_empresa as id where p_empresa is not null
    union all
    select ea.id from private.empresas_accesibles() ea(id) where p_empresa is null
  ), propias as (
    select distinct p.categoria_id as id
      from dominio.productos p
     where p.organizacion_id = v_org
       and exists (
         select 1 from dominio.producto_empresa pe
          where pe.producto_id = p.id and pe.organizacion_id = v_org and pe.empresa_id in (select t.id from tiendas t)
       )
  ), con_productos as (
    select pr.id from propias pr where pr.id is not null
    union
    select c.padre_id
      from dominio.categorias c
      join con_productos h on h.id = c.id
     where c.organizacion_id = v_org and c.padre_id is not null
  ), visibles as (
    select distinct cv.categoria_id as id
      from tiendas t
      cross join lateral private.categorias_visibles_efectivas(t.id) cv
     where cv.visible
  )
  select n.id from con_productos n join visibles v on v.id = n.id
  union all
  select null::uuid where exists (select 1 from propias pr where pr.id is null);
end;
$$;

comment on function public.categorias_con_productos(uuid) is
  'MSF-1109: categorías visibles y con productos en la tienda elegida (o en las accesibles); una fila nula = hay productos sin categoría. Exige stock en lectura/edicion.';

revoke execute on function public.categorias_con_productos(uuid) from public, anon;
grant execute on function public.categorias_con_productos(uuid) to authenticated;
