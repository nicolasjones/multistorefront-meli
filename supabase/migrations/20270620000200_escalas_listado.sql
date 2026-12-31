-- F-PRE-29 (MSF-1136, épica MSF-1132, spec descuentos-por-cantidad), fase 4: la vista «Descuentos por cantidad» de Productos, con una fila
-- por producto y una columna por concepto. Esta migración solo agrega las dos RPC de lectura que la alimentan y un índice de apoyo:
-- editar la escala de un producto sigue pasando por `guardar_escalas_producto` (con su versión, sus choques y su evento de Actividad).
--
-- Qué hace cada RPC (SECURITY DEFINER, `search_path = ''`, organización y persona de la SESIÓN; `lectura` o `edicion` en `productos`):
--   · `listar_escalas_productos(buscar, solo_propios, despues_orden, despues_id, limite)` → una fila por producto con sus escalas
--     [{concepto_id, unidades_propias, descuento_propio}] (nulo = usa el general; los valores generales los trae el catálogo de conceptos,
--     que la pantalla ya lee). Orden por nombre sin distinguir mayúsculas y luego por id; cursor por (orden_nombre, producto_id); tandas de
--     hasta 200 (por defecto 50). El buscador mira nombre y código (SKU) sin comodines; «solo_propios» deja los productos con algún valor propio.
--   · `contar_escalas_productos(buscar, solo_propios)` → el total de la lista con esos filtros y cuántos de los que cumplen el buscador tienen
--     valores propios (el número del filtro).
--   Ninguna devuelve costo, margen ni precios: son datos de escalas, y el costo lo sigue viendo quien ya lo ve en la ficha.
--
-- Esquema (Principio VII): sin tablas nuevas ni columnas nuevas. Las RPC viven en `public` (superficie de ejecución, sin datos propios);
-- el índice es de `dominio.producto_escalas` y solo acelera el filtro de valores propios.
-- Permisos: `revoke ... from public, anon` y `grant execute ... to authenticated` (anon solo ejecuta las RPC de acceso).
-- Actividad: ninguna (son lecturas; el guardado emite `producto_escalas.guardado`, ya declarado).
--
-- Migración aditiva. Reversión (migración posterior):
--   drop function public.contar_escalas_productos(text, boolean);
--   drop function public.listar_escalas_productos(text, boolean, text, uuid, integer);
--   drop index dominio.producto_escalas_propias_idx;

-- Los productos con valores propios (el filtro de la vista) sin recorrer las escalas que usan solo el general.
create index if not exists producto_escalas_propias_idx
  on dominio.producto_escalas (organizacion_id, producto_id)
  where unidades is not null or descuento_pct is not null;

create or replace function public.listar_escalas_productos(
  p_buscar text default null,
  p_solo_propios boolean default false,
  p_despues_orden text default null,
  p_despues_id uuid default null,
  p_limite integer default 50
)
returns table (producto_id uuid, sku text, nombre text, orden_nombre text, escalas jsonb)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_buscar text;
  v_limite integer := least(greatest(coalesce(p_limite, 50), 1), 200);
begin
  if v_organizacion is null or (select auth.uid()) is null
     or (select private.nivel_seccion('productos')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver los productos' using errcode = '42501';
  end if;

  -- Sin comodines: se busca el texto tal cual (position), no un patrón.
  v_buscar := left(lower(btrim(coalesce(p_buscar, ''))), 100);

  return query
  select p.id, p.sku, p.nombre, lower(p.nombre),
         coalesce((
           select jsonb_agg(
                    jsonb_build_object('concepto_id', pe.concepto_id, 'unidades_propias', pe.unidades, 'descuento_propio', pe.descuento_pct)
                    order by pe.concepto_id)
             from dominio.producto_escalas pe
            where pe.producto_id = p.id and pe.organizacion_id = v_organizacion
         ), '[]'::jsonb)
    from dominio.productos p
   where p.organizacion_id = v_organizacion
     and (v_buscar = '' or position(v_buscar in lower(p.nombre)) > 0 or position(v_buscar in lower(coalesce(p.sku, ''))) > 0)
     and (not coalesce(p_solo_propios, false) or exists (
           select 1 from dominio.producto_escalas pe
            where pe.producto_id = p.id and pe.organizacion_id = v_organizacion
              and (pe.unidades is not null or pe.descuento_pct is not null)))
     and (p_despues_id is null or p_despues_orden is null or (lower(p.nombre), p.id) > (p_despues_orden, p_despues_id))
   order by lower(p.nombre), p.id
   limit v_limite;
end;
$$;

comment on function public.listar_escalas_productos(text, boolean, text, uuid, integer) is
  'F-PRE-29: una fila por producto con sus escalas (valores propios; nulo = general), orden por nombre, cursor (orden_nombre, producto_id), buscador por nombre o código sin comodines y filtro de valores propios; tandas de hasta 200. Exige lectura en productos. Sin costo ni margen.';

revoke execute on function public.listar_escalas_productos(text, boolean, text, uuid, integer) from public, anon;
grant execute on function public.listar_escalas_productos(text, boolean, text, uuid, integer) to authenticated;

create or replace function public.contar_escalas_productos(
  p_buscar text default null,
  p_solo_propios boolean default false
)
returns table (total integer, con_propios integer)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_buscar text;
begin
  if v_organizacion is null or (select auth.uid()) is null
     or (select private.nivel_seccion('productos')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver los productos' using errcode = '42501';
  end if;

  v_buscar := left(lower(btrim(coalesce(p_buscar, ''))), 100);

  return query
  select (count(*) filter (where not coalesce(p_solo_propios, false) or x.propios))::integer,
         (count(*) filter (where x.propios))::integer
    from (
      select exists (
               select 1 from dominio.producto_escalas pe
                where pe.producto_id = p.id and pe.organizacion_id = v_organizacion
                  and (pe.unidades is not null or pe.descuento_pct is not null)) as propios
        from dominio.productos p
       where p.organizacion_id = v_organizacion
         and (v_buscar = '' or position(v_buscar in lower(p.nombre)) > 0 or position(v_buscar in lower(coalesce(p.sku, ''))) > 0)
    ) x;
end;
$$;

comment on function public.contar_escalas_productos(text, boolean) is
  'F-PRE-29: total de la lista con el buscador y el filtro, y cuántos de los que cumplen el buscador tienen valores propios. Exige lectura en productos.';

revoke execute on function public.contar_escalas_productos(text, boolean) from public, anon;
grant execute on function public.contar_escalas_productos(text, boolean) to authenticated;
