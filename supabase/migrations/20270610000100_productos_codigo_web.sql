-- MSF-1106 (F-CAT-19): «Código web» del producto, texto opcional propio distinto del SKU.
-- Columna nullable en `dominio.productos` (esquema `dominio`: dato del producto, Principio VII), sin unicidad (nadie la pidió).
-- Se escribe por una RPC propia `public.guardar_codigo_web` en vez de sumar un parámetro a `crear_producto`/`actualizar_producto`:
-- esas firmas tienen 11 y 17 parámetros, las llaman la web, la importación y el script de demostración, y reemplazarlas
-- arriesga sobrecargas ambiguas. Misma regla de permisos (sección Productos en edición) y RLS de la tabla (security invoker).
-- Se suma al final de `v_productos_listado`. Importar/exportar por planilla no lo incluye.
-- Migración aditiva. Reversión (migración posterior): `drop function public.guardar_codigo_web(uuid, text)`, recrear
-- `v_productos_listado` sin la columna (definición de 20270608000000) y, solo tras exportarla, `alter table dominio.productos drop column codigo_web`.

alter table dominio.productos
  add column if not exists codigo_web text
  check (codigo_web is null or (btrim(codigo_web) <> '' and length(codigo_web) <= 60));

comment on column dominio.productos.codigo_web is
  'MSF-1106: código con el que el producto se conoce en la web; opcional, hasta 60 caracteres, sin unicidad, distinto del SKU.';

-- Las RPC son security invoker: los privilegios de `authenticated` sobre `dominio.productos` son por columna.
grant update (codigo_web) on dominio.productos to authenticated;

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
          WHERE ((e.producto_id = p.id) AND (e.organizacion_id = p.organizacion_id))) AS estado_stock,
    codigo_web
   FROM dominio.productos p;

revoke all on public.v_productos_listado from public, anon;
grant select on public.v_productos_listado to authenticated;

-- Exportación total (MSF-817): la columna nueva exporta con la organización.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
values ('dominio', 'productos', 'codigo_web', true, null)
on conflict do nothing;
