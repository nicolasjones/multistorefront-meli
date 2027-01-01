-- MSF-1107 (F-STK-19): la vista «Por categorías» pasa a ser una sola tabla como el prototipo, y las vistas «Lista» de Stock
-- leen de las mismas funciones (misma tienda, mismas filas).
--
--   * `p_solo_directos`: los productos de una categoría sin los de sus subcategorías (cada producto aparece una sola vez en el árbol).
--   * Las listas devuelven el nombre de la categoría del producto («SKU · Categoría»); Más vendidos suma el stock actual.
--   * Con una tienda elegida, la lista sin categoría deja afuera los productos cuya categoría no se usa en ella (igual que el árbol).
--   * `p_solo_vendidos` en el árbol: en Más vendidos las filas de categoría cuentan solo los productos vendidos en el período.
--   * El período admite hasta 5 años. Solo en Más vendidos lo vendido cuenta aunque el producto no esté publicado (misma regla
--     que el reporte de más vendidos, que ahora lee de acá); el ranking deja afuera las unidades netas en cero o menos y la
--     «Posición» es la del ranking completo, también al abrir una categoría.
--   * `p_producto` en el árbol y en el resumen de Movimientos (filtro por producto de la pantalla).
--
-- Sin tablas nuevas ni cambios de permisos: mismas validaciones (helper `private.stock_productos_filtrados`), `security definer`,
-- `search_path = ''`, cerradas a `anon`; no exponen costos ni márgenes. Las firmas cambian, así que cada función se borra y se crea
-- de nuevo; los parámetros nuevos tienen valor por defecto. Reversión: `drop function` de estas firmas y volver a aplicar las de
-- `20270610000300_stock_categorias.sql`.

drop function if exists private.stock_productos_filtrados(uuid, uuid, text, text, date, date);
drop function if exists public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean);
drop function if exists public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer);
drop function if exists public.listar_movimientos_resumen(uuid, uuid, text, text, uuid, boolean, date, date, integer, integer);
drop function if exists public.listar_mas_vendidos_categoria(uuid, date, date, uuid, boolean, integer, integer);
drop function if exists public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer);

create or replace function private.stock_productos_filtrados(
  p_empresa uuid,
  p_deposito uuid,
  p_busqueda text,
  p_estado text,
  p_periodo_desde date,
  p_periodo_hasta date,
  p_incluir_vendidos boolean default false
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
  if p_periodo_desde is not null and p_periodo_hasta > (p_periodo_desde + interval '5 years')::date then
    raise exception 'El rango máximo es de 5 años.' using errcode = '22023';
  end if;
  if v_busqueda is not null then
    v_busqueda := replace(replace(replace(v_busqueda, '\', '\\'), '%', '\%'), '_', '\_');
  end if;

  return query
  with visibles as (
    select c from private.stock_categorias_visibles(p_empresa) c
  ), empresas_con_ventas as materialized (
    -- Una vez por empresa, no por línea vendida.
    select e.id from dominio.empresas e
     where p_periodo_desde is not null and e.organizacion_id = v_org
       and private.nivel_ventas_en_empresa(e.id) in ('lectura', 'edicion')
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
       and v.empresa_id in (select ev.id from empresas_con_ventas ev)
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
         -- Más vendidos: lo vendido cuenta aunque el producto ya no esté publicado en la tienda.
         or p_incluir_vendidos and vd.unidades > 0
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

revoke execute on function private.stock_productos_filtrados(uuid, uuid, text, text, date, date, boolean) from public, anon, authenticated;

create or replace function public.stock_resumen_categorias(
  p_empresa uuid default null,
  p_deposito uuid default null,
  p_busqueda text default null,
  p_estado text default 'todos',
  p_periodo_desde date default null,
  p_periodo_hasta date default null,
  p_solo_activos boolean default false,
  p_solo_vendidos boolean default false,
  p_producto uuid default null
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
    select f.* from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, p_estado, p_periodo_desde, p_periodo_hasta, coalesce(p_solo_vendidos, false)) f
     where (not coalesce(p_solo_activos, false) or f.activo)
       and (not coalesce(p_solo_vendidos, false) or f.vendidas > 0)
       and (p_producto is null or f.producto_id = p_producto)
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

comment on function public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean, boolean, uuid) is
  'MSF-1106/1107: árbol de categorías visibles de la tienda con sumas por rama, más «Sin categoría»; p_solo_vendidos cuenta solo los productos con ventas en el período. Exige Stock en lectura/edición.';

revoke execute on function public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean, boolean, uuid) from public, anon;
grant execute on function public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean, boolean, uuid) to authenticated;

create or replace function public.listar_stock(
  p_empresa uuid default null,
  p_deposito uuid default null,
  p_busqueda text default null,
  p_estado text default 'todos',
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_desde integer default 0,
  p_limite integer default 25,
  p_solo_directos boolean default false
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
  total_filas bigint,
  categoria text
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
         null::integer, '[]'::jsonb, count(*) over (), c.nombre
    from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, p_estado, null, null) b
    left join dominio.categorias c on c.id = b.categoria_id and c.organizacion_id = (select private.organizacion_id())
   where ((p_categoria is null and not coalesce(p_sin_categoria, false)
           and (p_empresa is null or b.categoria_visible))
      or (coalesce(p_sin_categoria, false) and b.categoria_id is null)
      or (p_categoria is not null and b.categoria_visible
          and case when coalesce(p_solo_directos, false) then b.categoria_id = p_categoria
                   else b.categoria_id in (select private.categoria_rama(p_categoria)) end))
   order by b.nombre, b.producto_id
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer, boolean) is
  'MSF-1106/1107: Stock actual por tienda, depósito, búsqueda, estado y categoría (rama o solo directos), por tandas de hasta 200.';

revoke execute on function public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer, boolean) from public, anon;
grant execute on function public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer, boolean) to authenticated;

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
  p_limite integer default 25,
  p_solo_directos boolean default false,
  p_producto uuid default null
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
  total_filas bigint,
  categoria text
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
         null::integer, '[]'::jsonb, count(*) over (), c.nombre
    from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, p_estado, p_periodo_desde, p_periodo_hasta) b
    left join dominio.categorias c on c.id = b.categoria_id and c.organizacion_id = (select private.organizacion_id())
   where ((p_categoria is null and not coalesce(p_sin_categoria, false)
           and (p_empresa is null or b.categoria_visible))
      or (coalesce(p_sin_categoria, false) and b.categoria_id is null)
      or (p_categoria is not null and b.categoria_visible
          and case when coalesce(p_solo_directos, false) then b.categoria_id = p_categoria
                   else b.categoria_id in (select private.categoria_rama(p_categoria)) end))
     and (p_producto is null or b.producto_id = p_producto)
   order by b.nombre, b.producto_id
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_movimientos_resumen(uuid, uuid, text, text, uuid, boolean, date, date, integer, integer, boolean, uuid) is
  'MSF-1106/1107: resumen por producto de Movimientos por tienda y categoría (rama o solo directos).';

revoke execute on function public.listar_movimientos_resumen(uuid, uuid, text, text, uuid, boolean, date, date, integer, integer, boolean, uuid) from public, anon;
grant execute on function public.listar_movimientos_resumen(uuid, uuid, text, text, uuid, boolean, date, date, integer, integer, boolean, uuid) to authenticated;

create or replace function public.listar_mas_vendidos_categoria(
  p_empresa uuid default null,
  p_periodo_desde date default null,
  p_periodo_hasta date default null,
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_desde integer default 0,
  p_limite integer default 25,
  p_solo_directos boolean default false
)
returns table (
  posicion bigint,
  producto_id uuid,
  nombre text,
  sku text,
  unidades bigint,
  total_filas bigint,
  categoria text,
  stock integer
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
  with ranking as (
    -- Posición sobre el ranking completo de la tienda: abrir una categoría no la renumera.
    select b.producto_id as pid, b.nombre as pnombre, b.sku as psku, b.vendidas as punidades, b.categoria_id as pcat,
           b.categoria_visible as pvisible, b.cantidad as pstock,
           row_number() over (order by b.vendidas desc, lower(b.nombre), b.producto_id) as pos
      from private.stock_productos_filtrados(p_empresa, null, null, 'todos', p_periodo_desde, p_periodo_hasta, true) b
     where b.vendidas > 0
       and (p_empresa is null or b.categoria_visible)
  )
  select r.pos, r.pid, r.pnombre, r.psku, r.punidades, count(*) over (), c.nombre, r.pstock
    from ranking r
    left join dominio.categorias c on c.id = r.pcat and c.organizacion_id = (select private.organizacion_id())
   where (p_categoria is null and not coalesce(p_sin_categoria, false))
      or (coalesce(p_sin_categoria, false) and r.pcat is null)
      or (p_categoria is not null and r.pvisible
          and case when coalesce(p_solo_directos, false) then r.pcat = p_categoria
                   else r.pcat in (select private.categoria_rama(p_categoria)) end)
   order by r.pos
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_mas_vendidos_categoria(uuid, date, date, uuid, boolean, integer, integer, boolean) is
  'MSF-1106/1107: más vendidos del período (unidades netas de notas de crédito) con categoría y stock actual, por tienda y categoría.';

revoke execute on function public.listar_mas_vendidos_categoria(uuid, date, date, uuid, boolean, integer, integer, boolean) from public, anon;
grant execute on function public.listar_mas_vendidos_categoria(uuid, date, date, uuid, boolean, integer, integer, boolean) to authenticated;

create or replace function public.listar_toma_inventario(
  p_empresa uuid default null,
  p_deposito uuid default null,
  p_busqueda text default null,
  p_categoria uuid default null,
  p_sin_categoria boolean default false,
  p_desde integer default 0,
  p_limite integer default 50,
  p_solo_directos boolean default false
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  sistema integer,
  total_filas bigint,
  categoria text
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
  select b.producto_id, b.nombre, b.sku, b.cantidad, count(*) over (), c.nombre
    from private.stock_productos_filtrados(p_empresa, p_deposito, p_busqueda, 'todos', null, null) b
    left join dominio.categorias c on c.id = b.categoria_id and c.organizacion_id = (select private.organizacion_id())
   where ((p_categoria is null and not coalesce(p_sin_categoria, false)
           and (p_empresa is null or b.categoria_visible))
      or (coalesce(p_sin_categoria, false) and b.categoria_id is null)
      or (p_categoria is not null and b.categoria_visible
          and case when coalesce(p_solo_directos, false) then b.categoria_id = p_categoria
                   else b.categoria_id in (select private.categoria_rama(p_categoria)) end))
     and b.activo
   order by b.nombre, b.producto_id
   offset p_desde limit p_limite;
end;
$$;

comment on function public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer, boolean) is
  'MSF-1106/1107: productos activos con su stock en el depósito de la toma, todos o por categoría (rama o solo directos), por tandas de hasta 200.';

revoke execute on function public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer, boolean) from public, anon;
grant execute on function public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer, boolean) to authenticated;
