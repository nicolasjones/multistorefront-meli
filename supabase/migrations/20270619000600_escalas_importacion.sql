-- F-PRE-27 (MSF-1134, épica MSF-1132, spec descuentos-por-cantidad), fase 2: la importación de productos deja de escribir los precios fijos
-- x5/x10/x50 (la tabla `producto_precios_escala` quedó congelada: el motor ya no la lee) y los convierte en escalas por cantidad propias con
-- `private.convertir_precio_escala` (20270619000500). Las columnas de la planilla no cambian. Una fila cuyo precio no se pueda convertir se
-- omite con el motivo, como cualquier otro error de datos.
--
-- Esquema (Principio VII): ninguna tabla nueva ni alterada. Solo se redefine `private.aplicar_fila_importacion_productos` (private, sin
-- exposición a la API), partiendo de la definición vigente de 20270217200000; firma, `security definer`, `search_path` y grants no cambian.
-- Migración aditiva. Reversión: volver a aplicar la definición de 20270217200000_importacion_productos_robustez.sql.

create or replace function private.aplicar_fila_importacion_productos(p_ejecucion_id uuid, p_fila_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_imp dominio.importaciones_productos;
  v_f dominio.importaciones_productos_filas;
  c record;
  v_producto dominio.productos;
  v_categoria uuid;
  v_proveedor uuid;
  v_tiendas jsonb;
  v_ids uuid[];
  v_imagenes jsonb;
  v_nuevo boolean;
  v_precio numeric;
  v_escala record;
  v_conversion record;
  v_mensaje text;
begin
  v_imp := private.autorizar_worker_importacion_productos(p_ejecucion_id);

  select * into v_f from dominio.importaciones_productos_filas f
   where f.id = p_fila_id and f.importacion_id = v_imp.id
   for update;
  if not found then
    raise exception 'FILA_DESCONOCIDA: %', p_fila_id using errcode = 'P0001';
  end if;
  if v_f.resultado <> 'pendiente' then
    return jsonb_build_object(
      'resultado', v_f.resultado, 'producto_id', v_f.producto_id, 'mensaje', v_f.resultado_mensaje,
      'imagenes', case when v_f.resultado = 'aplicada' then private.imagenes_de_carga_importacion(v_f.carga) else '[]'::jsonb end
    );
  end if;

  select * into c from jsonb_to_record(v_f.carga) as x(
    sku text, nombre text, categoria text, costo text, precio_x1 text, precio_x5 text, precio_x10 text,
    precio_x50 text, proveedor text, codigo_barras text, tiendas text, imagenes text);

  begin
    v_categoria := private.resolver_categoria_importacion(v_imp.organizacion_id, c.categoria);
    if v_categoria is null then
      raise exception 'La categoría «%» ya no existe', left(btrim(coalesce(c.categoria, '')), 100) using errcode = 'P0001';
    end if;

    select * into v_producto from dominio.productos p
     where p.organizacion_id = v_imp.organizacion_id and lower(btrim(p.sku)) = lower(btrim(c.sku))
     for update;
    v_nuevo := not found;

    v_proveedor := case when btrim(coalesce(c.proveedor, '')) <> ''
                        then private.resolver_proveedor_importacion(v_imp.organizacion_id, c.proveedor) end;

    if v_nuevo then
      if btrim(coalesce(c.precio_x1, '')) = '' then
        raise exception 'Falta el precio x1 de un producto nuevo' using errcode = 'P0001';
      end if;
      insert into dominio.productos (organizacion_id, nombre, sku, precio_lista, categoria_id, proveedor_id, codigo_barras)
      values (v_imp.organizacion_id, btrim(c.nombre), btrim(c.sku), btrim(c.precio_x1)::numeric,
              v_categoria, v_proveedor, nullif(btrim(coalesce(c.codigo_barras, '')), ''))
      returning * into v_producto;
    else
      -- Una celda vacía no pisa el valor actual (Decisión 7).
      update dominio.productos p
         set nombre = btrim(c.nombre),
             categoria_id = v_categoria,
             precio_lista = case when btrim(coalesce(c.precio_x1, '')) <> '' then btrim(c.precio_x1)::numeric else p.precio_lista end,
             proveedor_id = coalesce(v_proveedor, p.proveedor_id),
             codigo_barras = coalesce(nullif(btrim(coalesce(c.codigo_barras, '')), ''), p.codigo_barras)
       where p.id = v_producto.id
      returning * into v_producto;
    end if;

    -- Costo: solo si quien importó tenía Rentabilidad al solicitar (FR-106).
    if v_imp.con_costo and btrim(coalesce(c.costo, '')) <> '' then
      insert into dominio.producto_costos as pc (producto_id, organizacion_id, costo)
      values (v_producto.id, v_imp.organizacion_id, btrim(c.costo)::numeric)
      on conflict (producto_id) do update set costo = excluded.costo
        where pc.costo is distinct from excluded.costo;
    end if;

    -- Precios por cantidad x5, x10 y x50 (x1 es el precio de lista): desde F-PRE-27 ya no son precios fijos, se convierten en una
    -- escala por cantidad propia del producto (Pack 5, Caja 10, Bulto 50) con el % que da el mismo precio. Si no se puede convertir
    -- (sin precio de lista, precio fijo no menor que la lista…), la fila se omite con el motivo y no se aplica nada de ella.
    for v_escala in
      select * from (values ('x5', 5, c.precio_x5), ('x10', 10, c.precio_x10), ('x50', 50, c.precio_x50)) as e(escala, unidades, precio)
       where btrim(coalesce(e.precio, '')) <> ''
    loop
      v_precio := btrim(v_escala.precio)::numeric;
      select r.r_ok, r.r_motivo into v_conversion
        from private.convertir_precio_escala(v_producto.id, v_escala.unidades, v_precio, true) r;
      if not v_conversion.r_ok then
        raise exception 'El precio % no se pudo convertir en un descuento por cantidad (%)', v_escala.escala,
          case v_conversion.r_motivo
            when 'sin_precio_de_lista' then 'el producto no tiene precio de lista'
            when 'precio_fijo_no_menor_que_la_lista' then 'tiene que ser menor que el precio de lista'
            when 'precio_fijo_en_cero' then 'no puede ser cero'
            when 'nombre_ocupado_con_otras_unidades' then 'ya existe un concepto con ese nombre y otras unidades'
            when 'unidades_repetidas_en_el_producto' then 'el producto ya tiene una escala desde esas unidades'
            else v_conversion.r_motivo
          end
          using errcode = 'P0001';
      end if;
    end loop;

    -- Tiendas: con valor, el producto queda publicado en esas tiendas; vacía = no se toca.
    v_tiendas := private.resolver_tiendas_importacion(v_imp.organizacion_id, c.tiendas);
    select coalesce(array_agg(x::uuid), '{}') into v_ids from jsonb_array_elements_text(v_tiendas -> 'ids') as x;
    if cardinality(v_ids) > 0 then
      delete from dominio.producto_empresa pe
       where pe.producto_id = v_producto.id and not (pe.empresa_id = any (v_ids));
      insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id)
      select v_producto.id, e, v_imp.organizacion_id from unnest(v_ids) as e
      on conflict (producto_id, empresa_id) do nothing;
    end if;

    perform private.insertar_actividad(
      v_imp.organizacion_id, v_imp.solicitante,
      case when v_nuevo then 'producto.creado' else 'producto.editado' end,
      format('%s el producto %s (SKU %s) desde una importación CSV',
             case when v_nuevo then 'Creó' else 'Actualizó' end, v_producto.nombre, v_producto.sku),
      null
    );

    v_imagenes := private.imagenes_de_carga_importacion(v_f.carga);

    update dominio.importaciones_productos_filas
       set resultado = 'aplicada', producto_id = v_producto.id, aplicada_en = now(),
           imagenes_pendientes = jsonb_array_length(v_imagenes) > 0,
           resultado_mensaje = case when v_nuevo then 'Producto creado' else 'Producto actualizado' end
     where id = v_f.id;

    return jsonb_build_object(
      'resultado', 'aplicada', 'producto_id', v_producto.id,
      'mensaje', case when v_nuevo then 'Producto creado' else 'Producto actualizado' end,
      'imagenes', v_imagenes
    );
  exception when others then
    -- Errores transitorios o del servidor (40 rollback/deadlock, 53 recursos, 55 estado del objeto/lock, 57 cancelación)
    -- NO son un problema de los datos de la fila: se propagan para que el flow reintente en vez de dejarla omitida
    -- para siempre. Los errores de datos (23xxx, 22xxx, P0001 propios) siguen omitiendo la fila con su motivo.
    if left(sqlstate, 2) in ('40', '53', '55', '57') then
      raise;
    end if;
    -- La fila se omite con un motivo legible; sus efectos parciales se deshacen con el subbloque.
    v_mensaje := case
      when sqlstate = '23505' then 'El SKU o el código de barras ya lo usa otro producto'
      when sqlstate = 'P0001' then left(sqlerrm, 300)
      else 'No se pudo aplicar la fila (' || sqlstate || ')'
    end;
  end;

  update dominio.importaciones_productos_filas
     set resultado = 'omitida', resultado_mensaje = v_mensaje, aplicada_en = now()
   where id = v_f.id;
  return jsonb_build_object('resultado', 'omitida', 'producto_id', null, 'mensaje', v_mensaje, 'imagenes', '[]'::jsonb);
end;
$$;

revoke execute on function private.aplicar_fila_importacion_productos(uuid, uuid) from public, anon, authenticated;
grant execute on function private.aplicar_fila_importacion_productos(uuid, uuid) to workers_orquestacion;
