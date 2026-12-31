-- MSF-1106 (F-CAT-19): «Código web» del producto, texto opcional propio distinto del SKU.
-- Columna nullable en `dominio.productos` (esquema `dominio`: dato del producto, Principio VII), sin unicidad (nadie la pidió).
-- Se escribe por una RPC propia `public.guardar_codigo_web` en vez de sumar un parámetro a `crear_producto`/`actualizar_producto`:
-- esas firmas tienen 11 y 17 parámetros, las llaman la web, la importación y el script de demostración, y reemplazarlas
-- arriesga sobrecargas ambiguas. Misma regla de permisos (sección Productos en edición) y RLS de la tabla (security invoker).
-- Se suma al final de `v_productos_listado`. Importar/exportar por planilla no lo incluye.
-- Migración aditiva. Reversión (migración posterior): `drop function public.guardar_codigo_web(uuid, text)`, recrear
-- `v_productos_listado` sin la columna (definición de 20270510000100) y, solo tras exportarla, `alter table dominio.productos drop column codigo_web`.

alter table dominio.productos
  add column if not exists codigo_web text
  check (codigo_web is null or (btrim(codigo_web) <> '' and length(codigo_web) <= 60));

comment on column dominio.productos.codigo_web is
  'MSF-1106: código con el que el producto se conoce en la web; opcional, hasta 60 caracteres, sin unicidad, distinto del SKU.';

create or replace function public.guardar_codigo_web(p_producto_id uuid, p_codigo_web text)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_codigo text := nullif(btrim(coalesce(p_codigo_web, '')), '');
  v_filas integer;
begin
  if (select private.organizacion_id()) is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede editar productos' using errcode = '42501';
  end if;
  if v_codigo is not null and length(v_codigo) > 60 then
    raise exception 'El código web admite hasta 60 caracteres' using errcode = '22023';
  end if;

  update dominio.productos
     set codigo_web = v_codigo
   where id = p_producto_id
     and organizacion_id = (select private.organizacion_id())
     and codigo_web is distinct from v_codigo;
  get diagnostics v_filas = row_count;

  if v_filas = 0 and not exists (
    select 1 from dominio.productos
     where id = p_producto_id and organizacion_id = (select private.organizacion_id())
  ) then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;

  return v_codigo;
end;
$$;

comment on function public.guardar_codigo_web(uuid, text) is
  'MSF-1106: guarda el código web del producto (recortado; vacío = sin código; hasta 60 caracteres). Exige edición en Productos. Devuelve el valor guardado.';

revoke execute on function public.guardar_codigo_web(uuid, text) from public, anon;
grant execute on function public.guardar_codigo_web(uuid, text) to authenticated;

create or replace view public.v_productos_listado
with (security_invoker = true) as
select
  p.id,
  p.organizacion_id,
  p.nombre,
  p.sku,
  p.activo,
  (select i.ruta
     from dominio.producto_imagenes i
    where i.producto_id = p.id and i.organizacion_id = p.organizacion_id
    order by i.posicion
    limit 1) as imagen_ruta,
  p.updated_at,
  coalesce(
    (select array_agg(pe.empresa_id order by pe.empresa_id)
       from dominio.producto_empresa pe
      where pe.producto_id = p.id and pe.organizacion_id = p.organizacion_id),
    '{}'::uuid[]
  ) as empresa_ids,
  p.categoria_id,
  (select case when cp.id is null then c.nombre else cp.nombre || ' > ' || c.nombre end
     from dominio.categorias c
     left join dominio.categorias cp on cp.id = c.padre_id and cp.organizacion_id = c.organizacion_id
    where c.id = p.categoria_id and c.organizacion_id = p.organizacion_id) as categoria_ruta,
  (select array_remove(array[c.id, c.padre_id], null)
     from dominio.categorias c
    where c.id = p.categoria_id and c.organizacion_id = p.organizacion_id) as categoria_ids,
  coalesce(
    p.disponibilidad_manual,
    case when p.id in (select private.productos_con_stock()) then 'stock' else 'sin_stock' end
  ) as disponibilidad,
  p.codigo_barras,
  p.compatible_con,
  (select case
            when e.cantidad - e.reservado <= 0 then 'sin_stock'
            when e.cantidad - e.reservado <= e.minimo then 'stock_bajo'
            else 'disponible'
          end
     from dominio.existencias e
    where e.producto_id = p.id and e.organizacion_id = p.organizacion_id) as estado_stock,
  p.codigo_web
from dominio.productos p;

revoke all on public.v_productos_listado from public, anon;
grant select on public.v_productos_listado to authenticated;
