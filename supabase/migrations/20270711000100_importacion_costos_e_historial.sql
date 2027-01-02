-- MSF-1074 · F-PRE-21 · Importar la lista del proveedor (Excel/CSV) e historial de costos y precios.
--
-- Esquemas (Principio VII): sin tablas nuevas (`dominio.precio_costo_historial` ya existe desde F-PRE-19 y admite el origen `excel`).
-- Funciones de apoyo en `private` (sin `execute` para `authenticated`, `anon` ni `public`); las RPC nuevas son `public`.
--
--  * `public.previsualizar_importacion_costos(p_filas)`: valida las filas leídas en el navegador (código del proveedor o SKU, costo, moneda)
--    y devuelve, por fila, el producto, el costo y el precio nuevos o el motivo de falla. Solo lee; no guarda el archivo ni estado alguno.
--  * `public.aplicar_actualizacion_precios(...)` suma el modo `excel` (mismo núcleo, clave idempotente, PT412 por `updated_at` y huella;
--    historial con origen `excel`, el lote y la persona). Parte de la definición VIGENTE de 20270710000100.
--  * `public.listar_historial_precios(...)`: historial por tandas (más reciente primero), filtro por proveedor y búsqueda de producto.
--
-- Contrato de permisos (D14): la vista previa de la importación exige la bandera, `productos` en edición en todas las tiendas y `rentabilidad` ≥ lectura;
-- el historial exige `rentabilidad` ≥ lectura y `productos` ≥ lectura (sin ellas `42501`); aplicar exige `rentabilidad` =
-- edición y `productos` = edición en todas las tiendas, además de la bandera `precios_masivos`, como «Actualizar precios».
--
-- Migración aditiva. Reversión: recrear `aplicar_actualizacion_precios` con la definición de 20270710000100, restaurar el check de
-- `dominio.actualizaciones_precio.modo` a ('porcentaje', 'planilla', 'costo') (antes borrar o migrar los lotes con modo `excel`) y
-- `drop function public.previsualizar_importacion_costos(jsonb), public.listar_historial_precios(uuid, text, jsonb),
-- private.calcular_importacion_costos(uuid, jsonb, integer)`.

-- Huella del contenido de una importación (control de la clave idempotente). Vive aparte y sin acceso para `authenticated`: en el lote (legible con
-- `productos`) un hash de las filas permitiría probar costos offline. Sin `organizacion_id`: cuelga del lote y se borra con él.
create table if not exists private.importaciones_costos_contenido (
  lote_id uuid primary key references dominio.actualizaciones_precio (id) on delete cascade,
  contenido text not null
);
revoke all on private.importaciones_costos_contenido from public, anon, authenticated;

alter table dominio.actualizaciones_precio drop constraint if exists actualizaciones_precio_modo_check;
alter table dominio.actualizaciones_precio
  add constraint actualizaciones_precio_modo_check check (modo in ('porcentaje', 'planilla', 'costo', 'excel'));

-- Núcleo de la importación (solo lectura): una fila por fila del archivo, con el mismo formato que la simulación (F-PRE-20) más `fila` y
-- `codigo`. Una fila con `error` no se aplica y se informa; el resto sigue. «No existe», «es de otra organización» e «inactivo» dan el
-- mismo motivo (no se revela qué existe en otra organización). Forma de cada elemento de `p_filas`: {fila, codigo, costo, moneda?}.
create function private.calcular_importacion_costos(p_org uuid, p_filas jsonb, p_tope integer)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  c_max_bytes constant integer := 2 * 1024 * 1024;
  c_max_texto constant integer := 80;
  v_elem jsonb;
  v_filas jsonb[] := '{}';
  v_vistos_codigo text[] := '{}';
  v_vistos_prod uuid[] := '{}';
  v_n integer := 0;
  v_fila_n integer;
  v_codigo text;
  v_clave text;
  v_moneda text;
  v_costo numeric;
  v_motivo text;
  v_prod record;
  v_coinciden integer;
  v_coinc jsonb;
  v_nuevo_lista numeric;
  v_no_calc text;
  v_r jsonb;
begin
  if p_filas is null or jsonb_typeof(p_filas) <> 'array' then
    raise exception 'Las filas de la lista no son válidas' using errcode = '22023';
  end if;
  if octet_length(p_filas::text) > c_max_bytes then
    raise exception 'La lista supera los 2 MB admitidos' using errcode = '54000';
  end if;
  if jsonb_array_length(p_filas) > p_tope then
    raise exception 'Se admiten hasta % filas por vez', p_tope using errcode = '54000';
  end if;
  if exists (select 1 from jsonb_array_elements(p_filas) e where jsonb_typeof(e) <> 'object') then
    raise exception 'Las filas de la lista no son válidas' using errcode = '22023';
  end if;

  -- Todos los códigos se resuelven de una vez (un recorrido de los productos activos de la organización, no dos por fila).
  select coalesce(jsonb_object_agg(g.k, g.ids), '{}'::jsonb) into v_coinc
    from (
      select m.k, jsonb_agg(m.id) as ids
        from (
          select c.k, p.id
            from (select distinct lower(btrim(e ->> 'codigo')) as k from jsonb_array_elements(p_filas) e
                   where btrim(coalesce(e ->> 'codigo', '')) <> '') c
            join dominio.productos p on p.organizacion_id = p_org and p.activo and lower(p.sku) = c.k
          union
          select c.k, p.id
            from (select distinct lower(btrim(e ->> 'codigo')) as k from jsonb_array_elements(p_filas) e
                   where btrim(coalesce(e ->> 'codigo', '')) <> '') c
            join dominio.productos p on p.organizacion_id = p_org and p.activo and lower(p.codigo_proveedor) = c.k
        ) m
       group by m.k
    ) g;

  for v_elem in select e from jsonb_array_elements(p_filas) e loop
    v_n := v_n + 1;
    v_motivo := null;
    v_no_calc := null;
    v_nuevo_lista := null;
    v_fila_n := case when jsonb_typeof(v_elem -> 'fila') = 'number' and (v_elem ->> 'fila') ~ '^\d{1,7}$' then (v_elem ->> 'fila')::integer else v_n + 1 end;
    if coalesce(jsonb_typeof(v_elem -> 'codigo'), 'null') not in ('null', 'string')
       or coalesce(jsonb_typeof(v_elem -> 'moneda'), 'null') not in ('null', 'string') then
      raise exception 'Las filas de la lista no son válidas' using errcode = '22023';
    end if;
    v_codigo := btrim(coalesce(v_elem ->> 'codigo', ''));
    v_moneda := upper(btrim(coalesce(v_elem ->> 'moneda', '')));
    if length(v_codigo) > c_max_texto or length(v_moneda) > c_max_texto then
      raise exception 'Un texto de la lista es demasiado largo' using errcode = '22023';
    end if;
    v_clave := lower(v_codigo);

    -- Costo: un número finito (JSON no admite NaN ni infinitos), de 0 a menos de 10^12.
    v_costo := null;
    if jsonb_typeof(v_elem -> 'costo') = 'number' then
      v_costo := (v_elem ->> 'costo')::numeric;
    end if;

    if v_codigo = '' and v_costo is null then
      v_motivo := 'Fila vacía';
    elsif v_codigo = '' then
      v_motivo := 'Falta el código del proveedor o el SKU';
    elsif v_costo is null or v_costo < 0 or v_costo >= 1000000000000 or v_costo <> round(v_costo, 2) then
      v_motivo := 'Costo inválido (un número de 0 o más, con hasta 2 decimales)';
    elsif v_clave = any(v_vistos_codigo) then
      v_motivo := 'Código repetido en el archivo';
    end if;
    v_vistos_codigo := array_append(v_vistos_codigo, v_clave);

    if v_motivo is null then
      v_coinciden := coalesce(jsonb_array_length(v_coinc -> v_clave), 0);
      if v_coinciden = 0 then
        v_motivo := 'Producto no encontrado';
      elsif v_coinciden > 1 then
        v_motivo := 'Código repetido en varios productos';
      end if;
    end if;

    if v_motivo is null then
      select p.id, p.sku, p.nombre, p.moneda, p.precio_lista, p.updated_at, p.proveedor_id, pv.razon_social as proveedor_nombre,
             k.costo, coalesce(c.modo, 'mano') as modo
        into v_prod
        from dominio.productos p
        left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
        left join dominio.producto_precio_calculo c on c.producto_id = p.id and c.organizacion_id = p.organizacion_id
        left join dominio.proveedores pv on pv.id = p.proveedor_id and pv.organizacion_id = p.organizacion_id
       where p.organizacion_id = p_org and p.id = (v_coinc -> v_clave ->> 0)::uuid;
      if v_prod.id = any(v_vistos_prod) then
        v_motivo := 'El producto ya figura en otra fila del archivo';
      elsif v_moneda <> '' and v_moneda <> v_prod.moneda then
        v_motivo := 'Moneda distinta de la del producto';
      end if;
    end if;

    if v_motivo is not null then
      v_filas := array_append(v_filas, jsonb_build_object(
        'fila', v_fila_n, 'codigo', left(v_codigo, c_max_texto), 'producto_id', null, 'sku', null, 'nombre', null, 'moneda', null,
        'proveedor_id', null, 'proveedor_nombre', null, 'modo', null, 'costo_antes', null, 'costo_despues', null,
        'lista_antes', null, 'lista_despues', null, 'actualizado', null, 'huella', null,
        'error', v_motivo, 'no_calculable', null, 'omitido', null, 'cambia', false, 'costo_leido', v_costo));
      continue;
    end if;

    v_vistos_prod := array_append(v_vistos_prod, v_prod.id);
    v_nuevo_lista := v_prod.precio_lista;
    if v_prod.modo = 'calculado' then
      v_r := private.calcular_precio_producto(p_org, v_prod.id, jsonb_build_object('costo', v_costo));
      if (v_r ->> 'calculable')::boolean then
        v_nuevo_lista := (v_r ->> 'precio')::numeric;
      else
        v_no_calc := v_r ->> 'motivo';
      end if;
    end if;
    v_filas := array_append(v_filas, jsonb_build_object(
      'fila', v_fila_n, 'codigo', left(v_codigo, c_max_texto), 'producto_id', v_prod.id, 'sku', v_prod.sku, 'nombre', v_prod.nombre,
      'moneda', v_prod.moneda, 'proveedor_id', v_prod.proveedor_id, 'proveedor_nombre', v_prod.proveedor_nombre, 'modo', v_prod.modo,
      'costo_antes', v_prod.costo, 'costo_despues', case when v_no_calc is null then v_costo else v_prod.costo end,
      'lista_antes', v_prod.precio_lista, 'lista_despues', case when v_no_calc is null then v_nuevo_lista else v_prod.precio_lista end,
      'actualizado', v_prod.updated_at, 'huella', private.huella_precio_insumos(p_org, v_prod.id),
      'error', null, 'no_calculable', v_no_calc, 'omitido', null, 'costo_leido', v_costo,
      'cambia', v_no_calc is null and (v_costo is distinct from v_prod.costo or v_nuevo_lista is distinct from v_prod.precio_lista)));
  end loop;
  return to_jsonb(v_filas);
end;
$$;

revoke execute on function private.calcular_importacion_costos(uuid, jsonb, integer) from public, anon, authenticated;

comment on function private.calcular_importacion_costos(uuid, jsonb, integer) is
  'MSF-1074 (F-PRE-21): filas de la importación de la lista del proveedor. Solo lectura. Sin execute para authenticated: la llaman las RPC de precios masivos ya autorizadas.';

-- Vista previa de la importación: mismas exigencias que la simulación (F-PRE-20) más el tope de filas de la importación.
create function public.previsualizar_importacion_costos(p_filas jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_filas jsonb;
  v_bajo integer;
begin
  if (select auth.uid()) is null or v_org is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede actualizar precios' using errcode = '42501';
  end if;
  if not (select private.bandera_activa('precios_masivos')) then
    raise exception 'La actualización masiva de precios está desactivada en este entorno' using errcode = '55000';
  end if;
  if not (select private.productos_edicion_en_todas_las_tiendas()) then
    raise exception 'Para actualizar precios necesitás permiso de edición de productos en todas las tiendas' using errcode = '42501';
  end if;
  if (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede importar costos' using errcode = '42501';
  end if;

  v_filas := private.calcular_importacion_costos(v_org, p_filas, 1500);

  select count(distinct m.producto_id)::integer into v_bajo
    from private.empresas_accesibles() as ea(id)
    cross join lateral private.margen_de_sesion_supuestos(
      ea.id,
      coalesce((select array_agg((f->>'producto_id')::uuid)
                  from jsonb_array_elements(v_filas) f
                 where (f->>'cambia')::boolean and f->>'producto_id' is not null), '{}'::uuid[]),
      (select jsonb_agg(jsonb_build_object('producto_id', f->'producto_id', 'precio_lista', f->'lista_despues', 'costo', f->'costo_despues'))
         from jsonb_array_elements(v_filas) f
        where (f->>'cambia')::boolean and f->>'producto_id' is not null),
      null
    ) m
   where m.bajo_minimo;

  return jsonb_build_object(
    'afectados', (select count(*) from jsonb_array_elements(v_filas) f where (f->>'cambia')::boolean),
    'sin_cambio', (select count(*) from jsonb_array_elements(v_filas) f
                    where f->>'error' is null and f->>'no_calculable' is null and not (f->>'cambia')::boolean),
    'con_error', (select count(*) from jsonb_array_elements(v_filas) f where f->>'error' is not null),
    'no_calculables', (select count(*) from jsonb_array_elements(v_filas) f where f->>'no_calculable' is not null),
    'bajo_minimo', v_bajo,
    'filas', v_filas
  );
end;
$$;

comment on function public.previsualizar_importacion_costos(jsonb) is
  'MSF-1074 (F-PRE-21): vista previa de la importación de la lista del proveedor (código o SKU, costo, moneda). Solo lee, no guarda el archivo. Exige Rentabilidad y las mismas condiciones que «Actualizar precios». Hasta 1.500 filas y 2 MB.';

revoke execute on function public.previsualizar_importacion_costos(jsonb) from public, anon;
grant execute on function public.previsualizar_importacion_costos(jsonb) to authenticated;

-- Historial de costos y precios (FR-004): del más reciente al más antiguo, por tandas con cursor (fecha, id), filtro por proveedor y búsqueda
-- por nombre o SKU del producto. `p_cursor` = {"creado_en": timestamptz, "id": uuid} de la última fila recibida. «Quién» solo muestra
-- miembros de la misma organización; quien ya no lo es figura como «Usuario eliminado».
create function public.listar_historial_precios(p_proveedor uuid default null, p_busqueda text default null, p_cursor jsonb default null)
returns jsonb
language plpgsql stable
security definer
set search_path = ''
as $$
declare
  c_tanda constant integer := 50;
  v_org uuid := (select private.organizacion_id());
  v_texto text := nullif(btrim(coalesce(p_busqueda, '')), '');
  v_patron text;
  v_fecha timestamptz;
  v_id uuid;
  v_filas jsonb;
  v_total integer;
  v_hay_mas boolean;
begin
  if (select auth.uid()) is null or v_org is null
     or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion')
     or (select private.nivel_seccion('productos')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el historial de costos y precios' using errcode = '42501';
  end if;
  if v_texto is not null then
    if length(v_texto) > 100 then
      raise exception 'La búsqueda es demasiado larga' using errcode = '22023';
    end if;
    v_patron := '%' || replace(replace(replace(translate(lower(v_texto), 'áéíóúü', 'aeiouu'), '\', '\\'), '%', '\%'), '_', '\_') || '%';
  end if;
  if p_proveedor is not null
     and not exists (select 1 from dominio.proveedores pv where pv.id = p_proveedor and pv.organizacion_id = v_org) then
    raise exception 'El proveedor elegido no existe' using errcode = '22023';
  end if;
  if p_cursor is not null and jsonb_typeof(p_cursor) <> 'null' then
    if jsonb_typeof(p_cursor) <> 'object' or jsonb_typeof(p_cursor -> 'creado_en') is distinct from 'string'
       or jsonb_typeof(p_cursor -> 'id') is distinct from 'string'
       or lower(p_cursor ->> 'id') !~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'El cursor del historial no es válido' using errcode = '22023';
    end if;
    begin
      v_fecha := (p_cursor ->> 'creado_en')::timestamptz;
    exception when data_exception then
      raise exception 'El cursor del historial no es válido' using errcode = '22023';
    end;
    v_id := lower(p_cursor ->> 'id')::uuid;
  end if;

  select count(*) into v_total
    from dominio.precio_costo_historial h
    join dominio.productos p on p.id = h.producto_id and p.organizacion_id = h.organizacion_id
   where h.organizacion_id = v_org
     and (p_proveedor is null or h.proveedor_id = p_proveedor)
     and (v_patron is null or translate(lower(p.nombre), 'áéíóúü', 'aeiouu') like v_patron escape '\'
          or translate(lower(p.sku), 'áéíóúü', 'aeiouu') like v_patron escape '\');

  with pagina as (
    select h.id, h.creado_en, h.producto_id, p.nombre, p.sku, p.moneda, h.proveedor_id, pv.razon_social as proveedor_nombre,
           h.campo, h.valor_anterior, h.valor_nuevo, h.origen, h.usuario_id
      from dominio.precio_costo_historial h
      join dominio.productos p on p.id = h.producto_id and p.organizacion_id = h.organizacion_id
      left join dominio.proveedores pv on pv.id = h.proveedor_id and pv.organizacion_id = h.organizacion_id
     where h.organizacion_id = v_org
       and (p_proveedor is null or h.proveedor_id = p_proveedor)
       and (v_patron is null or translate(lower(p.nombre), 'áéíóúü', 'aeiouu') like v_patron escape '\'
            or translate(lower(p.sku), 'áéíóúü', 'aeiouu') like v_patron escape '\')
       and (v_fecha is null or (h.creado_en, h.id) < (v_fecha, v_id))
     order by h.creado_en desc, h.id desc
     limit c_tanda + 1
  )
  select coalesce(jsonb_agg(jsonb_build_object(
           'id', x.id, 'creado_en', x.creado_en, 'producto_id', x.producto_id, 'producto_nombre', x.nombre, 'sku', x.sku, 'moneda', x.moneda,
           'proveedor_id', x.proveedor_id, 'proveedor_nombre', x.proveedor_nombre, 'campo', x.campo,
           'valor_anterior', x.valor_anterior, 'valor_nuevo', x.valor_nuevo, 'origen', x.origen,
           'usuario', coalesce(
             (select coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre')
                from public.usuarios_organizacion uo
                left join public.perfiles_usuario pu on pu.user_id = uo.user_id
               where uo.user_id = x.usuario_id and uo.organizacion_id = v_org),
             'Usuario eliminado')) order by x.creado_en desc, x.id desc) filter (where x.rn <= c_tanda), '[]'::jsonb),
         coalesce(bool_or(x.rn > c_tanda), false)
    into v_filas, v_hay_mas
    from (select pagina.*, row_number() over (order by pagina.creado_en desc, pagina.id desc) as rn from pagina) x;

  return jsonb_build_object('total', v_total, 'hay_mas', v_hay_mas, 'filas', v_filas);
end;
$$;

comment on function public.listar_historial_precios(uuid, text, jsonb) is
  'MSF-1074 (F-PRE-21): historial de costos y precios por tandas de 50 (cursor fecha+id), filtro por proveedor y búsqueda de producto. Exige Rentabilidad y ver Productos. Solo muestra como «Quién» a miembros de la misma organización.';

revoke execute on function public.listar_historial_precios(uuid, text, jsonb) from public, anon;
grant execute on function public.listar_historial_precios(uuid, text, jsonb) to authenticated;

-- Aplicar: suma el modo `excel` (misma firma que 20270706000300; parte de la definición vigente de 20270710000100).
create or replace function public.aplicar_actualizacion_precios(p_modo text, p_parametros jsonb, p_clave uuid, p_confirmo_bajo_minimo boolean default false)
returns jsonb
language plpgsql
security definer
set search_path to ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_rent text := (select private.nivel_seccion('rentabilidad'));
  v_existente dominio.actualizaciones_precio;
  v_filas jsonb;
  v_fila jsonb;
  v_versiones jsonb;
  v_errores jsonb;
  v_toca_costo boolean;
  v_esperado timestamptz;
  v_actual timestamptz;
  v_costo_cambia boolean;
  v_cantidad integer := 0;
  v_lote uuid := gen_random_uuid();
  v_nombre text;
  v_resumen jsonb;
  v_detalle text;
  v_ids uuid[] := '{}';
  v_pid uuid;
  v_origen text;
  v_pct numeric;
  v_ver jsonb;
  v_r jsonb;
  v_calculado boolean;
  v_prov uuid;
  v_toco boolean;
begin
  if v_actor is null or v_org is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede actualizar precios' using errcode = '42501';
  end if;
  -- MSF-363 (decisiones 14 y 15): bandera de apagado y permiso EN LAS TIENDAS (ver private.productos_edicion_en_todas_las_tiendas).
  if not (select private.bandera_activa('precios_masivos')) then
    raise exception 'La actualización masiva de precios está desactivada en este entorno' using errcode = '55000';
  end if;
  if not (select private.productos_edicion_en_todas_las_tiendas()) then
    raise exception 'Para actualizar precios necesitás permiso de edición de productos en todas las tiendas' using errcode = '42501';
  end if;
  if p_clave is null then
    raise exception 'Falta la clave de la operación' using errcode = '22023';
  end if;
  if p_parametros is null or jsonb_typeof(p_parametros) <> 'object' then
    raise exception 'Faltan los parámetros de la actualización' using errcode = '22023';
  end if;

  -- Serializa reintentos simultáneos del mismo lote.
  perform pg_advisory_xact_lock(hashtextextended('precios_masivos:' || v_org::text || ':' || p_clave::text, 0));

  select * into v_existente
    from dominio.actualizaciones_precio
   where organizacion_id = v_org and clave = p_clave;
  if found then
    -- Importación: repetir la clave con otro contenido es un conflicto; nunca se devuelve el resultado de otra operación.
    if p_modo = 'excel' or v_existente.modo = 'excel' then
      if p_modo is distinct from v_existente.modo
         or (select c.contenido from private.importaciones_costos_contenido c where c.lote_id = v_existente.id)
            is distinct from md5(coalesce((p_parametros -> 'filas')::text, '')) then
        raise exception 'Esta clave ya se usó con otro contenido; repetí la vista previa' using errcode = 'PT412';
      end if;
    end if;
    return jsonb_build_object('lote_id', v_existente.id, 'aplicados', v_existente.cantidad, 'repetido', true);
  end if;

  if p_modo not in ('porcentaje', 'planilla', 'costo', 'excel') then
    raise exception 'El modo debe ser porcentaje, planilla, costo o excel' using errcode = '22023';
  end if;
  v_versiones := p_parametros->'versiones';
  if jsonb_typeof(v_versiones) is distinct from 'object' then
    raise exception 'Primero generá la vista previa' using errcode = '22023';
  end if;

  -- El modo `costo` (simulación o recálculo) siempre exige `rentabilidad` en edición: cambia costos y precios calculados.
  v_toca_costo := case p_modo
    when 'costo' then true
    when 'excel' then true
    when 'porcentaje' then coalesce(p_parametros->>'cambia', '') in ('costo', 'ambos')
    else exists (
      select 1 from jsonb_array_elements(
        case when jsonb_typeof(p_parametros->'filas') = 'array' then p_parametros->'filas' else '[]'::jsonb end
      ) f where jsonb_typeof(f->'costo') = 'number'
    )
  end;
  if v_toca_costo and v_rent <> 'edicion' then
    raise exception 'Tu rol no puede cambiar costos' using errcode = '42501';
  end if;

  if p_modo = 'excel' then
    v_filas := private.calcular_importacion_costos(v_org, p_parametros -> 'filas', 200);
    v_origen := 'excel';
  elsif p_modo = 'costo' then
    v_filas := private.calcular_actualizacion_costos(v_org, p_parametros, 200);
    v_pct := (p_parametros ->> 'porcentaje')::numeric;
    v_origen := case when v_pct = 0 then 'recalculo' else 'simulacion' end;
  else
    v_filas := private.calcular_actualizacion_precios(v_org, v_rent = 'edicion', p_modo, p_parametros);
  end if;

  select jsonb_agg(f) into v_errores from jsonb_array_elements(v_filas) f where f->>'error' is not null;
  if v_errores is not null then
    raise exception 'Hay filas con errores; corregilas y volvé a generar la vista previa'
      using errcode = '22023', detail = v_errores::text;
  end if;

  select count(*) into v_cantidad from jsonb_array_elements(v_filas) f where (f->>'cambia')::boolean;
  if v_cantidad = 0 then
    raise exception 'No hay cambios para aplicar' using errcode = '22023';
  end if;
  v_cantidad := 0;

  -- Margen mínimo (D16c, D18): los triggers por fila se omiten con `margen.lote`; esta función escribe UN evento de lote por empresa al final.
  perform set_config('margen.lote', 'on', true);
  perform set_config('margen.confirmo', case when coalesce(p_confirmo_bajo_minimo, false) then 'on' else 'off' end, true);
  perform set_config('margen.vez', gen_random_uuid()::text, true);

  if p_modo in ('costo', 'excel') then
    -- Orden de bloqueo (igual al de guardar la ficha): primero `productos` y después `producto_precio_calculo`, ambos en orden de id.
    perform 1 from dominio.productos p
      where p.organizacion_id = v_org
        and p.id in (select (f->>'producto_id')::uuid from jsonb_array_elements(v_filas) f where (f->>'cambia')::boolean)
      order by p.id for update;
    perform 1 from dominio.producto_precio_calculo c
      where c.organizacion_id = v_org
        and c.producto_id in (select (f->>'producto_id')::uuid from jsonb_array_elements(v_filas) f where (f->>'cambia')::boolean)
      order by c.producto_id for update;
  end if;

  for v_fila in
    select f from jsonb_array_elements(v_filas) f
     where (f->>'cambia')::boolean
     order by f->>'producto_id'
  loop
    v_pid := (v_fila->>'producto_id')::uuid;

    if p_modo in ('costo', 'excel') then
      -- Bloqueo optimista doble: `updated_at` (como F-PRE-10) y la huella de los insumos (costo, dólar, margen, descuento, gastos y precio).
      v_ver := v_versiones -> (v_fila->>'producto_id');
      if jsonb_typeof(v_ver) is distinct from 'object' then
        raise exception 'Un producto fue modificado por otra persona; repetí la vista previa' using errcode = 'PT412';
      end if;
      select p.updated_at, p.proveedor_id into v_actual, v_prov
        from dominio.productos p where p.id = v_pid and p.organizacion_id = v_org;
      begin
        v_esperado := (v_ver->>'u')::timestamptz;
      exception when data_exception then
        -- Una versión que no es una fecha es un dato viejo o adulterado: se trata como conflicto (abajo), no como un error de conversión.
        v_esperado := null;
      end;
      if v_esperado is null or v_actual is distinct from v_esperado
         or (v_ver->>'h') is distinct from private.huella_precio_insumos(v_org, v_pid) then
        raise exception 'Un producto fue modificado por otra persona; repetí la vista previa' using errcode = 'PT412';
      end if;
      v_calculado := exists (select 1 from dominio.producto_precio_calculo c
                              where c.producto_id = v_pid and c.organizacion_id = v_org and c.modo = 'calculado');
      v_toco := false;

      v_costo_cambia := (v_fila->>'costo_despues')::numeric is distinct from (v_fila->>'costo_antes')::numeric;
      if v_costo_cambia then
        insert into dominio.producto_costos as c (producto_id, organizacion_id, costo)
        values (v_pid, v_org, (v_fila->>'costo_despues')::numeric)
        on conflict (producto_id) do update set costo = excluded.costo
          where c.costo is distinct from excluded.costo;
        insert into dominio.precio_costo_historial (organizacion_id, producto_id, proveedor_id, campo, valor_anterior, valor_nuevo, origen, lote_id, usuario_id)
        values (v_org, v_pid, v_prov, 'costo', (v_fila->>'costo_antes')::numeric, (v_fila->>'costo_despues')::numeric, v_origen, v_lote, v_actor);
      end if;

      perform set_config('catalogo.costo_cambio', case when v_costo_cambia then 'on' else 'off' end, true);
      if v_calculado then
        -- El precio se recalcula acá con el valor que se revisó: si no coincide, alguien cambió un insumo y nada se publica.
        v_r := private.calcular_precio_producto(v_org, v_pid, '{}'::jsonb);
        if not (v_r ->> 'calculable')::boolean or (v_r ->> 'precio')::numeric is distinct from (v_fila->>'lista_despues')::numeric then
          raise exception 'Un producto fue modificado por otra persona; repetí la vista previa' using errcode = 'PT412';
        end if;
        if (v_r ->> 'precio')::numeric is distinct from (v_fila->>'lista_antes')::numeric then
          perform set_config('precios.calculando', 'on', true);
          update dominio.productos set precio_lista = (v_r ->> 'precio')::numeric where id = v_pid and organizacion_id = v_org;
          perform set_config('precios.calculando', 'off', true);
          v_toco := true;
          insert into dominio.precio_costo_historial (organizacion_id, producto_id, proveedor_id, campo, valor_anterior, valor_nuevo, origen, lote_id, usuario_id)
          values (v_org, v_pid, v_prov, 'precio', (v_fila->>'lista_antes')::numeric, (v_r ->> 'precio')::numeric, v_origen, v_lote, v_actor);
        end if;
        update dominio.producto_precio_calculo
           set costo_usado = (v_r ->> 'costo')::numeric, dolar_usado = (v_r ->> 'dolar')::numeric, margen_usado = (v_r ->> 'margen')::numeric,
               precio_calculado = (v_r ->> 'precio')::numeric, calculado_en = now(), updated_at = now()
         where producto_id = v_pid and organizacion_id = v_org;
      end if;
      if v_costo_cambia and not v_toco then
        -- Un cambio de costo también avanza updated_at del producto (bloqueo optimista de F-CAT-04), aunque el precio no cambie.
        update dominio.productos set precio_lista = precio_lista where id = v_pid and organizacion_id = v_org;
      end if;
      perform set_config('catalogo.costo_cambio', 'off', true);
    else
      v_esperado := (v_versiones->>(v_fila->>'producto_id'))::timestamptz;
      select p.updated_at into v_actual
        from dominio.productos p
       where p.id = v_pid and p.organizacion_id = v_org
         for update;
      if v_esperado is null or v_actual is distinct from v_esperado then
        raise exception 'Un producto fue modificado por otra persona; repetí la vista previa' using errcode = 'PT412';
      end if;

      v_costo_cambia := v_fila ? 'costo_despues'
        and (v_fila->>'costo_despues') is not null
        and (v_fila->>'costo_despues')::numeric is distinct from (v_fila->>'costo_antes')::numeric;
      if v_costo_cambia then
        insert into dominio.producto_costos as c (producto_id, organizacion_id, costo)
        values (v_pid, v_org, (v_fila->>'costo_despues')::numeric)
        on conflict (producto_id) do update set costo = excluded.costo
          where c.costo is distinct from excluded.costo;
      end if;

      -- Un cambio de costo también avanza updated_at del producto (bloqueo optimista de F-CAT-04).
      perform set_config('catalogo.costo_cambio', case when v_costo_cambia then 'on' else 'off' end, true);
      update dominio.productos
         set precio_lista = (v_fila->>'lista_despues')::numeric
       where id = v_pid and organizacion_id = v_org;
      perform set_config('catalogo.costo_cambio', 'off', true);
    end if;
    v_cantidad := v_cantidad + 1;
    v_ids := array_append(v_ids, v_pid);
  end loop;

  -- Cada producto cambió precio o costo: cuenta cuántos quedan bajo el mínimo por empresa. Un fallo del registro no revierte la edición.
  begin
    perform private.registrar_bajo_minimo_lote(v_org, null, v_ids);
  exception when others then
    raise warning 'No se pudo registrar el margen mínimo de la edición masiva: % (%)', sqlerrm, sqlstate;
  end;
  perform set_config('margen.lote', 'off', true);

  select coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), u.email::text)
    into v_nombre
    from auth.users u
    left join public.perfiles_usuario pu on pu.user_id = u.id
   where u.id = v_actor;

  -- Sin importes de costo: la tabla y la Actividad las ve quien no tiene `rentabilidad`.
  v_resumen := case p_modo
    when 'porcentaje' then jsonb_build_object(
      'cambia', p_parametros->>'cambia',
      'alcance', coalesce(p_parametros->>'alcance', 'todos'),
      'porcentaje', p_parametros->'porcentaje')
    when 'costo' then jsonb_build_object(
      'origen', v_origen,
      'alcance', case when nullif(p_parametros->>'proveedor', '') is not null then 'proveedor'
                      when nullif(p_parametros->>'categoria', '') is not null then 'categoria' else 'todos' end,
      'porcentaje', p_parametros->'porcentaje')
    when 'excel' then jsonb_build_object(
      'origen', 'excel', 'filas', jsonb_array_length(p_parametros->'filas'))
    else jsonb_build_object('filas', jsonb_array_length(p_parametros->'filas'))
  end;

  insert into dominio.actualizaciones_precio (id, organizacion_id, actor_id, actor_nombre, modo, parametros, cantidad, clave)
  values (v_lote, v_org, v_actor, v_nombre, p_modo, v_resumen, v_cantidad, p_clave);
  if p_modo = 'excel' then
    insert into private.importaciones_costos_contenido (lote_id, contenido) values (v_lote, md5(coalesce((p_parametros -> 'filas')::text, '')));
  end if;

  v_detalle := case p_modo
    when 'porcentaje' then format('Actualización masiva de precios por porcentaje (%s %%): %s producto(s)',
      replace(p_parametros->>'porcentaje', '.', ','), v_cantidad)
    when 'costo' then case v_origen
      when 'recalculo' then format('Recálculo de precios desactualizados: %s producto(s)', v_cantidad)
      else format('Actualización masiva de costos y precios calculados: %s producto(s)', v_cantidad) end
    when 'excel' then format('Importación de la lista del proveedor: %s producto(s)', v_cantidad)
    else format('Actualización masiva de precios por planilla: %s producto(s)', v_cantidad)
  end;
  perform private.insertar_actividad(v_org, v_actor, 'precios.actualizacion_masiva', v_detalle, null);

  return jsonb_build_object('lote_id', v_lote, 'aplicados', v_cantidad, 'repetido', false);
end;
$$;

comment on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) is
  'F-PRE-10 + MSF-363: aplica una actualización masiva de lista y costo (todo o nada, idempotente por clave, PT412 por updated_at). Exige bandera precios_masivos encendida y productos en edición en todas las tiendas activas de la organización; costo solo con Rentabilidad. MSF-1089: deja un evento precios.bajo_minimo_lote por empresa con la cantidad de productos que quedan bajo el margen mínimo (p_confirmo_bajo_minimo solo es un dato del evento). MSF-1074: el modo `excel` (importación de la lista del proveedor, con origen `excel` en el historial) y el modo `costo` (simulación o recálculo con 0 %) cambia el costo del alcance y el precio de los productos calculados (los a mano conservan su precio), con bloqueo por huella de insumos y historial con origen y lote; exige Rentabilidad en edición.';

revoke execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) from public, anon;
grant execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) to authenticated;
