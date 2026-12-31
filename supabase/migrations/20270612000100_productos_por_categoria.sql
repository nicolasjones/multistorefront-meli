-- MSF-1106 (F-CAT-19 y F-CAT-20): vista «Por categoría» de Productos.
-- `public.listar_productos_por_categoria` devuelve los productos de una categoría (toda su rama), de una tienda o de «Todas»
-- (las empresas accesibles), con stock real, tomado (= `existencias.reservado`), disponible, vendidos de los últimos 30 días
-- (netos de notas de crédito, igual que `productos_mas_vendidos`), estado y código web; con filtro «Inactivos» / «Stock bajo» y
-- cinco órdenes. `public.contar_productos_por_categoria` devuelve los contadores de la categoría (total, inactivos, stock bajo).
-- Ambas son `security definer` con `search_path = ''` porque llaman a helpers `private.*` que `authenticated` no ejecuta; validan
-- organización, sección Stock (lectura o edición) y empresas accesibles dentro de la función, y filtran cada tabla por organización.
-- Sin costos ni márgenes. Sin tablas nuevas (Principio VII). Migración aditiva.
-- Reversión (migración posterior): drop function public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer);
--   drop function public.contar_productos_por_categoria(uuid, uuid, boolean, text);
--   drop function private.productos_por_categoria_base(uuid, uuid, boolean, text);

create or replace function private.productos_por_categoria_base(
  p_empresa uuid,
  p_categoria uuid,
  p_sin_categoria boolean,
  p_busqueda text
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  codigo_web text,
  activo boolean,
  stock integer,
  tomado integer,
  estado_stock text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_patron text;
begin
  if v_org is null or (select private.nivel_seccion('stock')) not in ('lectura', 'edicion') then
    raise exception 'Sin permiso para ver el stock.' using errcode = '42501';
  end if;
  if p_empresa is not null and p_empresa not in (select private.empresas_accesibles()) then
    raise exception 'La tienda elegida no está disponible.' using errcode = '42501';
  end if;
  if p_categoria is not null and not exists (
    select 1 from dominio.categorias c where c.id = p_categoria and c.organizacion_id = v_org
  ) then
    raise exception 'La categoría elegida no está disponible.' using errcode = '42501';
  end if;
  if p_categoria is not null and coalesce(p_sin_categoria, false) then
    raise exception 'Elegí una categoría o «Sin categoría», no las dos.' using errcode = '22023';
  end if;
  if p_busqueda is not null and length(p_busqueda) > 100 then
    raise exception 'La búsqueda admite hasta 100 caracteres.' using errcode = '22023';
  end if;
  v_patron := case
    when nullif(btrim(coalesce(p_busqueda, '')), '') is null then null
    else '%' || replace(replace(replace(btrim(p_busqueda), '\', '\\'), '%', '\%'), '_', '\_') || '%'
  end;

  -- Una categoría que la tienda no muestra (ella o una antecesora oculta) no devuelve productos.
  if p_categoria is not null and not exists (
    select 1
      from (
        select cv.categoria_id
          from private.categorias_visibles_efectivas(p_empresa) cv
         where p_empresa is not null and cv.visible
        union
        select cv.categoria_id
          from private.empresas_accesibles() ea(id)
          cross join lateral private.categorias_visibles_efectivas(ea.id) cv
         where p_empresa is null and cv.visible
      ) v
     where v.categoria_id = p_categoria
  ) then
    return;
  end if;

  return query
  select p.id,
         p.nombre,
         p.sku,
         p.codigo_web,
         p.activo,
         coalesce(e.cantidad, 0),
         coalesce(e.reservado, 0),
         case
           when e.producto_id is null or e.cantidad - e.reservado <= 0 then 'sin_stock'
           when e.cantidad - e.reservado <= e.minimo then 'stock_bajo'
           else 'disponible'
         end
    from dominio.productos p
    left join dominio.existencias e on e.producto_id = p.id and e.organizacion_id = p.organizacion_id
   where p.organizacion_id = v_org
     and exists (
       select 1
         from dominio.producto_empresa pe
        where pe.producto_id = p.id
          and pe.organizacion_id = v_org
          and ((p_empresa is not null and pe.empresa_id = p_empresa)
            or (p_empresa is null and pe.empresa_id in (select private.empresas_accesibles())))
     )
     and (p_categoria is null or p.categoria_id in (select private.categoria_rama(p_categoria)))
     and (not coalesce(p_sin_categoria, false) or p.categoria_id is null)
     and (v_patron is null
          or p.nombre ilike v_patron escape '\'
          or p.sku ilike v_patron escape '\'
          or p.codigo_web ilike v_patron escape '\');
end;
$$;

revoke execute on function private.productos_por_categoria_base(uuid, uuid, boolean, text) from public, anon, authenticated;

create or replace function public.listar_productos_por_categoria(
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
  estado_stock text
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
  if p_filtro is null or p_filtro not in ('todos', 'inactivos', 'stock_bajo') then
    raise exception 'El filtro debe ser todos, inactivos o stock_bajo.' using errcode = '22023';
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
     where p_filtro = 'todos'
        or (p_filtro = 'inactivos' and not b.activo)
        or (p_filtro = 'stock_bajo' and b.activo and b.estado_stock = 'stock_bajo')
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
             when 'stock' then b.stock::numeric
             when 'vendidos' then coalesce(d.unidades, 0)::numeric
             when 'estado' then (case when not b.activo then 0 else 1 end * 10
                                 + case b.estado_stock when 'sin_stock' then 0 when 'stock_bajo' then 1 else 2 end)::numeric
           end as clave_num
      from base b
      left join vendidos d on d.pid = b.producto_id
  )
  select f.pid, f.pnombre, f.psku, f.pcodigo, f.pstock, f.ptomado, f.pstock - f.ptomado, f.pvendidos, f.pactivo, f.pestado
    from filas f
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
  'MSF-1106: productos de una categoría (toda su rama) o «Sin categoría» para una tienda o «Todas»: stock, tomado (reservado), disponible, vendidos 30 días netos de notas de crédito, estado y código web. Filtro todos|inactivos|stock_bajo; orden producto|sku|estado|stock|vendidos. Exige stock en lectura/edicion.';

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
         count(*) filter (where b.activo and b.estado_stock = 'stock_bajo')::bigint
    from private.productos_por_categoria_base(p_empresa, p_categoria, p_sin_categoria, p_busqueda) b;
$$;

comment on function public.contar_productos_por_categoria(uuid, uuid, boolean, text) is
  'MSF-1106: contadores de la vista «Por categoría»: productos, inactivos y con stock bajo (solo activos) de la categoría y tienda elegidas.';

revoke execute on function public.contar_productos_por_categoria(uuid, uuid, boolean, text) from public, anon;
grant execute on function public.contar_productos_por_categoria(uuid, uuid, boolean, text) to authenticated;
