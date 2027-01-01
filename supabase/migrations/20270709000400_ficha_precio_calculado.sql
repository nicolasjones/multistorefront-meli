-- MSF-1074 · F-PRE-19 · Ficha con precio calculado: vista previa, guardado atómico, e integración con los escritores de `precio_lista`.
--
-- Esquemas (Principio VII): RPC en `public`; el cálculo vive en `private` (migración 20270709000200). Sin tablas nuevas.
-- Inventario de escritores de `dominio.productos.precio_lista`/`moneda` (T000, R7):
--   · `actualizar_producto` (invoker): rechaza con 22023 cambiar precio o moneda de un producto calculado; con `p_calculo` guarda el cálculo.
--   · `crear_producto` (invoker): con `p_calculo` el precio del alta sale del cálculo del servidor.
--   · `aplicar_actualizacion_precios` (F-PRE-10, definer): la vista previa (`private.calcular_actualizacion_precios`) deja el precio de lista de
--     un calculado sin cambio con el motivo en `omitido` y sigue con las demás filas.
--   · `private.aplicar_fila_importacion_productos` (importación masiva, definer): no pisa el precio de lista de un calculado.
--   · Triggers `sincronizar_*` de proveedor/costo: no escriben precio.
-- Decisión de implementación (se descartó la migración del plan que revocaba los grants por columna): `actualizar_producto` y `crear_producto` son `security invoker`, así
-- que el `UPDATE`/`INSERT` por columna de `authenticated` sobre `precio_lista`/`moneda` no se puede revocar sin reescribirlos como `definer`.
-- La barrera es el trigger invariante (exige que escriba el dueño de las funciones `definer` del cálculo) y que `authenticated` no tiene
-- privilegios de escritura sobre `producto_precio_calculo` (solo `select` bajo RLS de `rentabilidad`). Ver `specs/MSF-1074-precio-calculado/decisiones.md`.
--
-- Migración aditiva en lo funcional. Reversión: recrear `actualizar_producto` y `crear_producto` con las firmas de 20270706000300 y de su
-- migración vigente (sin `p_calculo`), restaurar `private.calcular_actualizacion_precios` y `private.aplicar_fila_importacion_productos`
-- a su cuerpo anterior y `drop function public.guardar_precio_calculo(uuid, jsonb), public.previsualizar_precio_producto(uuid, jsonb);`.

create function public.previsualizar_precio_producto(p_producto uuid, p_parametros jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_r jsonb;
begin
  if (select auth.uid()) is null or v_org is null
     or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion')
     or (select private.nivel_seccion('productos')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede calcular precios' using errcode = '42501';
  end if;
  if p_parametros is null or jsonb_typeof(p_parametros) <> 'object' then
    raise exception 'Los parámetros del cálculo no son válidos' using errcode = '22023';
  end if;
  if octet_length(p_parametros::text) > 4096 then
    raise exception 'Los parámetros del cálculo son demasiado grandes' using errcode = '54000';
  end if;
  if p_producto is not null and not exists (select 1 from dominio.productos p where p.id = p_producto and p.organizacion_id = v_org) then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;
  v_r := private.calcular_precio_producto(v_org, p_producto, p_parametros);
  return v_r || jsonb_build_object('precio_actual',
    (select p.precio_lista from dominio.productos p where p.id = p_producto and p.organizacion_id = v_org));
end;
$$;

create function public.guardar_precio_calculo(p_producto uuid, p_parametros jsonb)
returns jsonb
language plpgsql security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_prod dominio.productos;
  v_modo text;
  v_r jsonb;
  v_costo_prev numeric;
  v_costo numeric;
  v_desc numeric;
  v_gastos numeric;
  v_margen numeric;
  v_prov uuid;
  v_costo_cambio boolean := false;
  v_precio numeric;
  v_moneda text;
begin
  if v_actor is null or v_org is null
     or (select private.nivel_seccion('rentabilidad')) <> 'edicion'
     or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede guardar el cálculo de precios' using errcode = '42501';
  end if;
  if p_parametros is null or jsonb_typeof(p_parametros) <> 'object' then
    raise exception 'Los parámetros del cálculo no son válidos' using errcode = '22023';
  end if;
  if octet_length(p_parametros::text) > 4096 then
    raise exception 'Los parámetros del cálculo son demasiado grandes' using errcode = '54000';
  end if;

  -- Marcas locales de registro del margen mínimo: las fija siempre esta función (nunca se heredan de la sesión); la confirmación
  -- del aviso llega como dato de `p_parametros`, igual que `p_confirmo_bajo_minimo` en las otras RPC.
  perform set_config('margen.registrar', 'on', true);
  perform set_config('margen.confirmo', case when p_parametros ->> 'confirmo_bajo_minimo' = 'true' then 'on' else 'off' end, true);
  perform set_config('margen.vez', gen_random_uuid()::text, true);

  select * into v_prod from dominio.productos where id = p_producto and organizacion_id = v_org for update;
  if not found then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;

  v_modo := coalesce(p_parametros ->> 'modo', 'mano');
  if v_modo not in ('calculado', 'mano') then
    raise exception 'El modo debe ser calculado o mano' using errcode = '22023';
  end if;

  select c.costo into v_costo_prev from dominio.producto_costos c where c.producto_id = p_producto and c.organizacion_id = v_org;
  v_costo := private.param_numerico(p_parametros, 'costo', v_costo_prev);
  v_desc := coalesce(private.param_numerico(p_parametros, 'descuento_compra_pct',
    (select k.descuento_compra_pct from dominio.producto_precio_calculo k where k.producto_id = p_producto)), 0);
  v_gastos := coalesce(private.param_numerico(p_parametros, 'gastos_adicionales',
    (select k.gastos_adicionales from dominio.producto_precio_calculo k where k.producto_id = p_producto)), 0);
  v_margen := private.param_numerico(p_parametros, 'margen_pct',
    (select k.margen_pct from dominio.producto_precio_calculo k where k.producto_id = p_producto));
  if p_parametros ? 'proveedor_id' and coalesce(p_parametros ->> 'proveedor_id', '') !~* '^([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})?$' then
    raise exception 'El proveedor no es válido' using errcode = '22023';
  end if;
  v_prov := case when p_parametros ? 'proveedor_id' then nullif(p_parametros ->> 'proveedor_id', '')::uuid else v_prod.proveedor_id end;

  if v_prov is not null and not exists (select 1 from dominio.proveedores pv where pv.id = v_prov and pv.organizacion_id = v_org) then
    raise exception 'El proveedor no existe' using errcode = 'PT404';
  end if;
  if v_costo is not null and (v_costo < 0 or v_costo > 99999999999999.99 or v_costo <> round(v_costo, 2)) then
    raise exception 'El costo no puede ser negativo y admite hasta 2 decimales' using errcode = '22023';
  end if;
  if v_desc < 0 or v_desc >= 100 or v_desc <> round(v_desc, 2) then
    raise exception 'El descuento de compra debe ser de 0 a menos de 100, con hasta 2 decimales' using errcode = '22023';
  end if;
  if v_gastos < 0 or v_gastos > 99999999999999.99 or v_gastos <> round(v_gastos, 2) then
    raise exception 'Los gastos adicionales deben ser 0 o más, con hasta 2 decimales' using errcode = '22023';
  end if;
  if v_margen is not null and (v_margen < 0 or v_margen > 1000 or v_margen <> round(v_margen, 2)) then
    raise exception 'El margen debe estar entre 0 y 1000, con hasta 2 decimales' using errcode = '22023';
  end if;

  v_r := private.calcular_precio_producto(v_org, p_producto, p_parametros);
  if v_modo = 'calculado' and not (v_r ->> 'calculable')::boolean then
    raise exception '%', v_r ->> 'motivo' using errcode = '22023';
  end if;

  -- Costo (se escribe en cualquier modo; el historial lo registra con origen «ficha»).
  if v_costo is not null and v_costo is distinct from v_costo_prev then
    insert into dominio.producto_costos as c (producto_id, organizacion_id, costo)
    values (p_producto, v_org, v_costo)
    on conflict (producto_id) do update set costo = excluded.costo where c.costo is distinct from excluded.costo;
    insert into dominio.precio_costo_historial (organizacion_id, producto_id, proveedor_id, campo, valor_anterior, valor_nuevo, origen, usuario_id)
    values (v_org, p_producto, v_prov, 'costo', v_costo_prev, v_costo, 'ficha', v_actor);
    v_costo_cambio := true;
    perform set_config('catalogo.costo_cambio', 'on', true);
  end if;

  if v_modo = 'calculado' then
    v_precio := (v_r ->> 'precio')::numeric;
    v_moneda := v_r ->> 'moneda';
    perform set_config('precios.calculando', 'on', true);
    update dominio.productos set moneda = v_moneda, precio_lista = v_precio where id = p_producto and organizacion_id = v_org;
    perform set_config('precios.calculando', 'off', true);
    if v_prod.creado_en = now() or v_precio is distinct from v_prod.precio_lista or v_moneda is distinct from v_prod.moneda then
      insert into dominio.precio_costo_historial (organizacion_id, producto_id, proveedor_id, campo, valor_anterior, valor_nuevo, origen, usuario_id)
      values (v_org, p_producto, v_prov, 'precio', case when v_prod.creado_en = now() then null else v_prod.precio_lista end, v_precio, 'ficha', v_actor);
    end if;
    insert into dominio.producto_precio_calculo as k
      (producto_id, organizacion_id, modo, descuento_compra_pct, gastos_adicionales, margen_pct,
       costo_usado, dolar_usado, margen_usado, precio_calculado, calculado_en, updated_at)
    values (p_producto, v_org, 'calculado', v_desc, v_gastos, v_margen,
            (v_r ->> 'costo')::numeric, (v_r ->> 'dolar')::numeric, (v_r ->> 'margen')::numeric, v_precio, now(), now())
    on conflict (producto_id) do update set modo = 'calculado', descuento_compra_pct = excluded.descuento_compra_pct,
      gastos_adicionales = excluded.gastos_adicionales, margen_pct = excluded.margen_pct, costo_usado = excluded.costo_usado,
      dolar_usado = excluded.dolar_usado, margen_usado = excluded.margen_usado, precio_calculado = excluded.precio_calculado,
      calculado_en = excluded.calculado_en, updated_at = now();
  else
    insert into dominio.producto_precio_calculo as k
      (producto_id, organizacion_id, modo, descuento_compra_pct, gastos_adicionales, margen_pct,
       costo_usado, dolar_usado, margen_usado, precio_calculado, calculado_en, updated_at)
    values (p_producto, v_org, 'mano', v_desc, v_gastos, v_margen, null, null, null, null, null, now())
    on conflict (producto_id) do update set modo = 'mano', descuento_compra_pct = excluded.descuento_compra_pct,
      gastos_adicionales = excluded.gastos_adicionales, margen_pct = excluded.margen_pct, costo_usado = null,
      dolar_usado = null, margen_usado = null, precio_calculado = null, calculado_en = null, updated_at = now();
    v_precio := v_prod.precio_lista;
    v_moneda := v_prod.moneda;
  end if;

  perform set_config('catalogo.costo_cambio', 'off', true);
  -- Sin importes de costo ni de precio en la Actividad.
  perform private.insertar_actividad(v_org, v_actor, 'precio.calculo_guardado',
    format('Se guardó el cálculo de precio (%s) del producto %s', case v_modo when 'calculado' then 'calculado' else 'a mano' end, v_prod.nombre), null);

  return jsonb_build_object('modo', v_modo, 'precio_lista', v_precio, 'moneda', v_moneda, 'costo_cambio', v_costo_cambio, 'calculo', v_r);
end;
$$;

revoke execute on function public.previsualizar_precio_producto(uuid, jsonb) from public, anon;
revoke execute on function public.guardar_precio_calculo(uuid, jsonb) from public, anon;
grant execute on function public.previsualizar_precio_producto(uuid, jsonb) to authenticated;
grant execute on function public.guardar_precio_calculo(uuid, jsonb) to authenticated;

-- ===== funciones existentes modificadas (generadas desde la definición vigente) =====

drop function if exists public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean, numeric, boolean, boolean);
drop function if exists public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric, numeric, boolean);

CREATE FUNCTION public.actualizar_producto(p_id uuid, p_actualizado_en timestamp with time zone, p_nombre text, p_descripcion text, p_sku text, p_compatible_con text[], p_moneda text, p_precio_lista numeric, p_costo numeric DEFAULT NULL::numeric, p_proveedor_id uuid DEFAULT NULL::uuid, p_codigo_proveedor text DEFAULT NULL::text, p_cambiar_proveedor boolean DEFAULT false, p_codigo_barras text DEFAULT NULL::text, p_cambiar_codigo_barras boolean DEFAULT false, p_disponibilidad_manual text DEFAULT NULL::text, p_cambiar_disponibilidad boolean DEFAULT false, p_borrar_costo boolean DEFAULT false, p_descuento_maximo numeric DEFAULT NULL::numeric, p_cambiar_descuento_maximo boolean DEFAULT false, p_margen_minimo numeric DEFAULT NULL::numeric, p_cambiar_margen_minimo boolean DEFAULT false, p_confirmo_bajo_minimo boolean DEFAULT false, p_calculo jsonb DEFAULT NULL::jsonb)
 RETURNS dominio.productos
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_actual dominio.productos;
  v_fila dominio.productos;
  v_costo_cambio boolean := false;
  v_filas integer;
  v_calc jsonb;
  v_precio numeric := p_precio_lista;
  v_moneda text := p_moneda;
begin
  if (select private.organizacion_id()) is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede editar productos' using errcode = '42501';
  end if;
  if (p_costo is not null or coalesce(p_borrar_costo, false))
     and (select private.nivel_seccion('rentabilidad')) <> 'edicion' then
    raise exception 'Tu rol no puede cargar el costo' using errcode = '42501';
  end if;
  if coalesce(p_borrar_costo, false) and p_costo is not null then
    raise exception 'No se puede cargar y borrar el costo a la vez' using errcode = '22023';
  end if;
  if coalesce(p_borrar_costo, false)
     and coalesce(p_calculo ->> 'modo', case when private.producto_es_calculado(p_id) then 'calculado' else 'mano' end) = 'calculado' then
    raise exception 'Un precio calculado necesita costo: no se puede borrar' using errcode = '22023';
  end if;

  if btrim(coalesce(p_nombre, '')) = '' then
    raise exception 'El nombre del producto es obligatorio' using errcode = '22023';
  end if;
  if coalesce(p_cambiar_proveedor, false) and p_codigo_proveedor is not null and btrim(p_codigo_proveedor) <> '' and p_proveedor_id is null then
    raise exception 'El código del proveedor requiere elegir un proveedor' using errcode = '22023';
  end if;
  if nullif(btrim(p_codigo_barras), '') is not null and btrim(p_codigo_barras) !~ '^[0-9]{13}$' then
    raise exception 'El código de barras debe tener 13 dígitos' using errcode = '22023';
  end if;
  if p_disponibilidad_manual is not null and p_disponibilidad_manual not in ('a_pedido', 'stock_entrante') then
    raise exception 'La disponibilidad solo puede ser A pedido o Stock entrante en breve' using errcode = '22023';
  end if;
  -- Con p_cambiar_descuento_maximo = false el valor enviado se ignora (no se valida ni se escribe).
  if coalesce(p_cambiar_descuento_maximo, false) and p_descuento_maximo is not null
     and (p_descuento_maximo < 0 or p_descuento_maximo > 100 or p_descuento_maximo <> round(p_descuento_maximo, 2)) then
    raise exception 'El descuento máximo debe estar entre 0 y 100, con hasta 2 decimales' using errcode = '22023';
  end if;
  -- Con p_cambiar_margen_minimo = false el valor enviado se ignora (no se valida ni se escribe): un llamador viejo no borra el mínimo.
  if coalesce(p_cambiar_margen_minimo, false) and p_margen_minimo is not null
     and (p_margen_minimo < 0 or p_margen_minimo >= 10000 or p_margen_minimo <> round(p_margen_minimo, 2)) then
    raise exception 'El margen mínimo debe ser 0 o más, con hasta 2 decimales' using errcode = '22023';
  end if;
  if p_moneda is null or p_moneda not in ('USD', 'ARS') then
    raise exception 'La moneda debe ser USD o ARS' using errcode = '22023';
  end if;
  if p_precio_lista is null or p_precio_lista <= 0 or p_precio_lista <> round(p_precio_lista, 2) then
    raise exception 'El precio de lista debe ser mayor a cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if p_costo is not null and (p_costo < 0 or p_costo <> round(p_costo, 2)) then
    raise exception 'El costo no puede ser negativo y admite hasta 2 decimales' using errcode = '22023';
  end if;

  -- Serializa ediciones concurrentes del mismo producto; RLS acota a la organización.
  select * into v_actual from dominio.productos where id = p_id for update;
  if not found then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;
  if p_actualizado_en is null or v_actual.updated_at <> p_actualizado_en then
    raise exception 'El producto fue modificado por otra persona' using errcode = 'PT412';
  end if;

  -- Marcas locales para los triggers diferidos de registro (D16c): solo una RPC las pone, la confirmación es un dato del evento.
  perform set_config('margen.registrar', 'on', true);
  perform set_config('margen.confirmo', case when coalesce(p_confirmo_bajo_minimo, false) then 'on' else 'off' end, true);
  perform set_config('margen.vez', gen_random_uuid()::text, true);

  -- MSF-1074 (R7): un producto calculado no acepta otro precio ni otra moneda por este camino; con `p_calculo` se guarda el cálculo
  -- (atómico con el resto de la ficha) y el precio sale del cálculo del servidor.
  if p_calculo is not null then
    if jsonb_typeof(p_calculo) <> 'object' then
      raise exception 'Los parámetros del cálculo no son válidos' using errcode = '22023';
    end if;
    v_calc := public.guardar_precio_calculo(
      p_id,
      p_calculo
        || jsonb_strip_nulls(jsonb_build_object('costo', p_costo, 'moneda', p_moneda))
        || jsonb_build_object('confirmo_bajo_minimo', coalesce(p_confirmo_bajo_minimo, false))
        || case when coalesce(p_cambiar_proveedor, false) then jsonb_build_object('proveedor_id', p_proveedor_id) else '{}'::jsonb end);
    if v_calc->>'modo' = 'calculado' then
      v_precio := (v_calc->>'precio_lista')::numeric;
      v_moneda := v_calc->>'moneda';
    end if;
    v_costo_cambio := coalesce((v_calc->>'costo_cambio')::boolean, false);
  elsif private.producto_es_calculado(p_id)
        and (p_precio_lista is distinct from v_actual.precio_lista or p_moneda is distinct from v_actual.moneda) then
    raise exception '%', case when (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion')
                              then 'Precio calculado: cambiá el costo o el margen'
                              else 'El precio de este producto no se puede editar desde acá' end
      using errcode = '22023';
  end if;

  if p_costo is not null then
    insert into dominio.producto_costos as c (producto_id, organizacion_id, costo)
    values (p_id, v_actual.organizacion_id, p_costo)
    on conflict (producto_id) do update set costo = excluded.costo
      where c.costo is distinct from excluded.costo;
    get diagnostics v_filas = row_count;
    v_costo_cambio := v_costo_cambio or v_filas > 0;
  elsif coalesce(p_borrar_costo, false) then
    -- «Vaciar» el costo lo borra (un costo nulo = «sin cambio» no lo distinguía de «no se envió»).
    v_costo_cambio := private.borrar_costo_producto(p_id, v_actual.organizacion_id);
  end if;

  -- Avisa al disparador de updated_at que un cambio de costo cuenta como cambio real.
  perform set_config('catalogo.costo_cambio', case when v_costo_cambio then 'on' else 'off' end, true);

  update dominio.productos
     set nombre = p_nombre,
         descripcion = p_descripcion,
         sku = p_sku,
         compatible_con = coalesce(p_compatible_con, '{}'),
         moneda = v_moneda,
         precio_lista = v_precio,
         proveedor_id = case when coalesce(p_cambiar_proveedor, false) then p_proveedor_id else proveedor_id end,
         codigo_proveedor = case when coalesce(p_cambiar_proveedor, false) then p_codigo_proveedor else codigo_proveedor end,
         codigo_barras = case when coalesce(p_cambiar_codigo_barras, false) then nullif(btrim(p_codigo_barras), '') else codigo_barras end,
         disponibilidad_manual = case when coalesce(p_cambiar_disponibilidad, false) then p_disponibilidad_manual else disponibilidad_manual end,
         descuento_maximo = case when coalesce(p_cambiar_descuento_maximo, false) then p_descuento_maximo else descuento_maximo end,
         margen_minimo = case when coalesce(p_cambiar_margen_minimo, false) then p_margen_minimo else margen_minimo end
   where id = p_id
  returning * into v_fila;
  if not found then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;

  perform set_config('catalogo.costo_cambio', 'off', true);
  return v_fila;
end;
$function$;

CREATE FUNCTION public.crear_producto(p_nombre text, p_descripcion text, p_sku text, p_compatible_con text[], p_moneda text, p_precio_lista numeric, p_costo numeric DEFAULT NULL::numeric, p_proveedor_id uuid DEFAULT NULL::uuid, p_codigo_proveedor text DEFAULT NULL::text, p_codigo_barras text DEFAULT NULL::text, p_disponibilidad_manual text DEFAULT NULL::text, p_descuento_maximo numeric DEFAULT NULL::numeric, p_margen_minimo numeric DEFAULT NULL::numeric, p_confirmo_bajo_minimo boolean DEFAULT false, p_calculo jsonb DEFAULT NULL::jsonb)
 RETURNS dominio.productos
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  v_organizacion_id uuid := (select private.organizacion_id());
  v_fila dominio.productos;
  v_calc jsonb;
begin
  if v_organizacion_id is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede crear productos' using errcode = '42501';
  end if;
  if (p_costo is not null or p_calculo is not null) and (select private.nivel_seccion('rentabilidad')) <> 'edicion' then
    raise exception 'Tu rol no puede cargar el costo' using errcode = '42501';
  end if;
  if p_calculo is not null and jsonb_typeof(p_calculo) <> 'object' then
    raise exception 'Los parámetros del cálculo no son válidos' using errcode = '22023';
  end if;

  if btrim(coalesce(p_nombre, '')) = '' then
    raise exception 'El nombre del producto es obligatorio' using errcode = '22023';
  end if;
  if p_codigo_proveedor is not null and btrim(p_codigo_proveedor) <> '' and p_proveedor_id is null then
    raise exception 'El código del proveedor requiere elegir un proveedor' using errcode = '22023';
  end if;
  if nullif(btrim(p_codigo_barras), '') is not null and btrim(p_codigo_barras) !~ '^[0-9]{13}$' then
    raise exception 'El código de barras debe tener 13 dígitos' using errcode = '22023';
  end if;
  if p_disponibilidad_manual is not null and p_disponibilidad_manual not in ('a_pedido', 'stock_entrante') then
    raise exception 'La disponibilidad solo puede ser A pedido o Stock entrante en breve' using errcode = '22023';
  end if;
  if p_descuento_maximo is not null and (p_descuento_maximo < 0 or p_descuento_maximo > 100 or p_descuento_maximo <> round(p_descuento_maximo, 2)) then
    raise exception 'El descuento máximo debe estar entre 0 y 100, con hasta 2 decimales' using errcode = '22023';
  end if;
  if p_margen_minimo is not null and (p_margen_minimo < 0 or p_margen_minimo >= 10000 or p_margen_minimo <> round(p_margen_minimo, 2)) then
    raise exception 'El margen mínimo debe ser 0 o más, con hasta 2 decimales' using errcode = '22023';
  end if;
  if p_moneda is null or p_moneda not in ('USD', 'ARS') then
    raise exception 'La moneda debe ser USD o ARS' using errcode = '22023';
  end if;
  if p_precio_lista is null or p_precio_lista <= 0 or p_precio_lista <> round(p_precio_lista, 2) then
    raise exception 'El precio de lista debe ser mayor a cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if p_costo is not null and (p_costo < 0 or p_costo <> round(p_costo, 2)) then
    raise exception 'El costo no puede ser negativo y admite hasta 2 decimales' using errcode = '22023';
  end if;

  -- Marcas locales para los triggers diferidos de registro (D16c): solo una RPC las pone, la confirmación es un dato del evento.
  perform set_config('margen.registrar', 'on', true);
  perform set_config('margen.confirmo', case when coalesce(p_confirmo_bajo_minimo, false) then 'on' else 'off' end, true);
  perform set_config('margen.vez', gen_random_uuid()::text, true);

  insert into dominio.productos (organizacion_id, nombre, sku, descripcion, compatible_con, moneda, precio_lista, proveedor_id, codigo_proveedor, codigo_barras, disponibilidad_manual, descuento_maximo, margen_minimo)
  values (v_organizacion_id, p_nombre, p_sku, p_descripcion, coalesce(p_compatible_con, '{}'), p_moneda, p_precio_lista, p_proveedor_id, p_codigo_proveedor, nullif(btrim(p_codigo_barras), ''), p_disponibilidad_manual, p_descuento_maximo, p_margen_minimo)
  returning * into v_fila;

  if p_costo is not null and p_calculo is null then
    insert into dominio.producto_costos (producto_id, organizacion_id, costo)
    values (v_fila.id, v_organizacion_id, p_costo);
  end if;

  -- MSF-1074: con `p_calculo` el precio del alta sale del cálculo del servidor (el costo ya quedó cargado arriba).
  if p_calculo is not null then
    v_calc := public.guardar_precio_calculo(v_fila.id, p_calculo || jsonb_strip_nulls(jsonb_build_object('costo', p_costo, 'moneda', p_moneda)) || jsonb_build_object('confirmo_bajo_minimo', coalesce(p_confirmo_bajo_minimo, false)));
    select * into v_fila from dominio.productos where id = v_fila.id;
  end if;

  return v_fila;
end;
$function$;

CREATE OR REPLACE FUNCTION private.aplicar_fila_importacion_productos(p_ejecucion_id uuid, p_fila_id uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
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
  v_msg_ok text;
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
             precio_lista = case when btrim(coalesce(c.precio_x1, '')) <> '' and not private.producto_es_calculado(p.id) then btrim(c.precio_x1)::numeric else p.precio_lista end,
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

    v_msg_ok := case when v_nuevo then 'Producto creado'
                     when btrim(coalesce(c.precio_x1, '')) <> '' and private.producto_es_calculado(v_producto.id)
                       then 'Producto actualizado (su precio es calculado: no se cambió)'
                     else 'Producto actualizado' end;

    update dominio.importaciones_productos_filas
       set resultado = 'aplicada', producto_id = v_producto.id, aplicada_en = now(),
           imagenes_pendientes = jsonb_array_length(v_imagenes) > 0,
           resultado_mensaje = v_msg_ok
     where id = v_f.id;

    return jsonb_build_object(
      'resultado', 'aplicada', 'producto_id', v_producto.id,
      'mensaje', v_msg_ok,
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
$function$;

CREATE OR REPLACE FUNCTION private.calcular_actualizacion_precios(p_org uuid, p_con_costo boolean, p_modo text, p_parametros jsonb)
 RETURNS jsonb
 LANGUAGE plpgsql
 SET search_path TO ''
AS $function$
declare
  c_tope constant integer := 5000;
  v_filas jsonb[] := '{}';
  v_cambia text;
  v_alcance text;
  v_pct numeric;
  v_entrada jsonb;
  v_fila jsonb;
  v_i integer;
  v_numero integer;
  v_sku text;
  v_clave text;
  v_vistos text[] := '{}';
  v_repetidos text[] := '{}';
  v_nuevo_lista numeric;
  v_nuevo_costo numeric;
  v_error text;
  v_prod record;
  v_pid uuid;
  v_psku text;
  v_pnombre text;
  v_pmoneda text;
  v_plista numeric;
  v_pact timestamptz;
  v_pcosto numeric;
  v_lista_in jsonb;
  v_costo_in jsonb;
  v_categoria uuid;
begin
  if p_modo = 'porcentaje' then
    v_cambia := p_parametros->>'cambia';
    v_alcance := coalesce(p_parametros->>'alcance', 'todos');
    if v_cambia is null or v_cambia not in ('costo', 'precio_lista', 'ambos') then
      raise exception 'Elegí qué cambia: costo, precio de lista o ambos' using errcode = '22023';
    end if;
    if jsonb_typeof(p_parametros->'porcentaje') is distinct from 'number' then
      raise exception 'Ingresá el porcentaje' using errcode = '22023';
    end if;
    v_pct := (p_parametros->>'porcentaje')::numeric;
    if v_pct <= -100 or v_pct > 100000 then
      raise exception 'El porcentaje tiene que ser mayor a -100 %%' using errcode = '22023';
    end if;
    if v_alcance <> 'todos' then
      begin
        v_categoria := v_alcance::uuid;
      exception when invalid_text_representation then
        raise exception 'La categoría elegida no es válida' using errcode = '22023';
      end;
      if not exists (select 1 from dominio.categorias c where c.id = v_categoria and c.organizacion_id = p_org) then
        raise exception 'La categoría elegida no existe' using errcode = '22023';
      end if;
    end if;
    if (select count(*) from dominio.productos p
         where p.organizacion_id = p_org and p.activo
           and (v_categoria is null or p.categoria_id = v_categoria
                or p.categoria_id in (select h.id from dominio.categorias h
                                       where h.organizacion_id = p_org and h.padre_id = v_categoria))) > c_tope then
      raise exception 'La actualización admite hasta 5.000 productos por vez; elegí una categoría' using errcode = '54000';
    end if;

    for v_prod in
      select p.id, p.sku, p.nombre, p.moneda, p.precio_lista, p.updated_at, k.costo
        from dominio.productos p
        left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
       where p.organizacion_id = p_org and p.activo
         and (v_categoria is null or p.categoria_id = v_categoria
              or p.categoria_id in (select h.id from dominio.categorias h
                                     where h.organizacion_id = p_org and h.padre_id = v_categoria))
       order by lower(p.nombre), p.id
    loop
      v_error := null;
      v_nuevo_lista := v_prod.precio_lista;
      v_nuevo_costo := v_prod.costo;
      if v_cambia in ('precio_lista', 'ambos') then
        v_nuevo_lista := round(v_prod.precio_lista * (1 + v_pct / 100), 2);
        if v_nuevo_lista <= 0 then
          v_error := 'El precio de lista quedaría en cero o menos';
        elsif v_nuevo_lista >= 1000000000000 then
          v_error := 'El precio de lista supera el máximo admitido';
        end if;
      end if;
      if p_con_costo and v_cambia in ('costo', 'ambos') and v_prod.costo is not null then
        v_nuevo_costo := round(v_prod.costo * (1 + v_pct / 100), 2);
        if v_nuevo_costo >= 1000000000000 then
          v_error := coalesce(v_error, 'El costo supera el máximo admitido');
        end if;
      end if;
      v_fila := jsonb_build_object(
        'fila', null, 'producto_id', v_prod.id, 'sku', v_prod.sku, 'nombre', v_prod.nombre,
        'moneda', v_prod.moneda, 'lista_antes', v_prod.precio_lista, 'lista_despues', v_nuevo_lista,
        'actualizado', v_prod.updated_at, 'error', v_error
      );
      if p_con_costo then
        v_fila := v_fila || jsonb_build_object('costo_antes', v_prod.costo, 'costo_despues', v_nuevo_costo);
      end if;
      v_fila := v_fila || jsonb_build_object('cambia',
        v_error is null and (v_nuevo_lista is distinct from v_prod.precio_lista
                             or (p_con_costo and v_nuevo_costo is distinct from v_prod.costo)));
      v_filas := array_append(v_filas, v_fila);
    end loop;

  elsif p_modo = 'planilla' then
    if jsonb_typeof(p_parametros->'filas') is distinct from 'array' or jsonb_array_length(p_parametros->'filas') = 0 then
      raise exception 'La planilla no tiene filas' using errcode = '22023';
    end if;
    if jsonb_array_length(p_parametros->'filas') > c_tope then
      raise exception 'La planilla admite hasta 5.000 filas por vez' using errcode = '54000';
    end if;

    -- SKU repetidos dentro de la planilla: ambas filas se marcan con error.
    for v_i in 0 .. jsonb_array_length(p_parametros->'filas') - 1 loop
      v_clave := lower(btrim(coalesce(p_parametros->'filas'->v_i->>'sku', '')));
      if v_clave <> '' then
        if v_clave = any (v_vistos) then
          v_repetidos := array_append(v_repetidos, v_clave);
        else
          v_vistos := array_append(v_vistos, v_clave);
        end if;
      end if;
    end loop;

    for v_i in 0 .. jsonb_array_length(p_parametros->'filas') - 1 loop
      v_entrada := p_parametros->'filas'->v_i;
      v_error := null;
      v_pid := null;
      v_numero := case when jsonb_typeof(v_entrada->'fila') = 'number' then (v_entrada->>'fila')::numeric::integer else v_i + 2 end;
      v_sku := btrim(coalesce(v_entrada->>'sku', ''));
      v_clave := lower(v_sku);
      v_lista_in := case when jsonb_typeof(v_entrada->'precio_lista') = 'number' then v_entrada->'precio_lista' end;
      v_costo_in := case when jsonb_typeof(v_entrada->'costo') = 'number' then v_entrada->'costo' end;
      v_nuevo_lista := null;
      v_nuevo_costo := null;

      if v_sku = '' then
        v_error := 'Falta el SKU';
      elsif v_clave = any (v_repetidos) then
        v_error := 'El SKU está repetido en la planilla';
      elsif v_lista_in is null and v_costo_in is null then
        v_error := 'Cargá el costo, el precio de lista o ambos (números válidos)';
      end if;

      if v_error is null then
        select p.id, p.sku, p.nombre, p.moneda, p.precio_lista, p.updated_at, k.costo
          into v_pid, v_psku, v_pnombre, v_pmoneda, v_plista, v_pact, v_pcosto
          from dominio.productos p
          left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
         where p.organizacion_id = p_org and lower(btrim(p.sku)) = v_clave;
        if v_pid is null then
          v_error := 'No existe un producto con ese SKU';
        end if;
      end if;

      if v_error is null and v_lista_in is not null then
        v_nuevo_lista := (v_lista_in #>> '{}')::numeric;
        if v_nuevo_lista <= 0 then
          v_error := 'El precio de lista debe ser mayor a cero';
        elsif v_nuevo_lista <> round(v_nuevo_lista, 2) then
          v_error := 'El precio de lista admite hasta 2 decimales';
        elsif v_nuevo_lista >= 1000000000000 then
          v_error := 'El precio de lista supera el máximo admitido';
        end if;
      end if;
      if v_error is null and v_costo_in is not null then
        v_nuevo_costo := (v_costo_in #>> '{}')::numeric;
        if v_nuevo_costo < 0 then
          v_error := 'El costo no puede ser negativo';
        elsif v_nuevo_costo <> round(v_nuevo_costo, 2) then
          v_error := 'El costo admite hasta 2 decimales';
        elsif v_nuevo_costo >= 1000000000000 then
          v_error := 'El costo supera el máximo admitido';
        end if;
      end if;

      if v_pid is null then
        v_fila := jsonb_build_object(
          'fila', v_numero, 'producto_id', null, 'sku', nullif(v_sku, ''), 'nombre', null, 'moneda', null,
          'lista_antes', null, 'lista_despues', null, 'actualizado', null, 'error', v_error, 'cambia', false
        );
        if p_con_costo then
          v_fila := v_fila || jsonb_build_object('costo_antes', null, 'costo_despues', null);
        end if;
      else
        -- Sin la sección Rentabilidad el costo de la planilla se omite de la vista previa.
        v_nuevo_lista := coalesce(v_nuevo_lista, v_plista);
        v_nuevo_costo := case when p_con_costo then coalesce(v_nuevo_costo, v_pcosto) else v_pcosto end;
        v_fila := jsonb_build_object(
          'fila', v_numero, 'producto_id', v_pid, 'sku', v_psku, 'nombre', v_pnombre,
          'moneda', v_pmoneda, 'lista_antes', v_plista, 'lista_despues', v_nuevo_lista,
          'actualizado', v_pact, 'error', v_error
        );
        if p_con_costo then
          v_fila := v_fila || jsonb_build_object('costo_antes', v_pcosto, 'costo_despues', v_nuevo_costo);
        end if;
        v_fila := v_fila || jsonb_build_object('cambia',
          v_error is null and (v_nuevo_lista is distinct from v_plista
                               or (p_con_costo and v_nuevo_costo is distinct from v_pcosto)));
      end if;
      v_filas := array_append(v_filas, v_fila);
    end loop;
  else
    raise exception 'El modo debe ser porcentaje o planilla' using errcode = '22023';
  end if;

  -- MSF-1074 (R7): un producto calculado no cambia su precio por acá; la fila cambia solo el costo (si corresponde) y dice por qué.
  for v_i in 1 .. coalesce(array_length(v_filas, 1), 0) loop
    v_fila := v_filas[v_i];
    if v_fila->>'producto_id' is not null and v_fila->>'error' is null
       and (v_fila->>'lista_despues')::numeric is distinct from (v_fila->>'lista_antes')::numeric
       and private.producto_es_calculado((v_fila->>'producto_id')::uuid) then
      v_fila := v_fila || jsonb_build_object(
        'lista_despues', v_fila->'lista_antes',
        'omitido', case when p_con_costo then 'Precio calculado: cambiá el costo o el margen' else 'El precio de este producto no se puede editar desde acá' end);
      v_fila := v_fila || jsonb_build_object('cambia',
        p_con_costo and (v_fila->>'costo_despues') is distinct from (v_fila->>'costo_antes'));
      v_filas[v_i] := v_fila;
    end if;
  end loop;

  return to_jsonb(v_filas);
end;
$function$;

revoke execute on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean, numeric, boolean, boolean, jsonb) from public, anon;
grant execute on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean, numeric, boolean, boolean, jsonb) to authenticated;
revoke execute on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric, numeric, boolean, jsonb) from public, anon;
grant execute on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric, numeric, boolean, jsonb) to authenticated;

-- Comentarios de las RPC (los de las firmas anteriores se perdieron al recrearlas).
comment on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric, numeric, boolean, jsonb) is
  'F-CAT-02: alta de producto (activo) en la organización de la sesión; costo opcional solo con edición en Rentabilidad. Sin stock inicial. F-PRV-03: proveedor y código del proveedor opcionales. MSF-529: código de barras (13 dígitos, único por organización) opcional. F-CAT-17: disponibilidad manual opcional (a_pedido | stock_entrante). MSF-1088: descuento máximo opcional (0 a 100, 2 decimales; nulo = sin máximo). MSF-1089: margen mínimo opcional (0 o más, 2 decimales; nulo = rige el de la empresa); p_confirmo_bajo_minimo solo es un dato del evento de Actividad, no decide nada. MSF-1074: p_calculo (opcional, solo con edición en Rentabilidad) deja el producto con precio calculado desde el costo; el precio lo fija el servidor. No devuelve ningún indicador de margen.';
comment on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean, numeric, boolean, boolean, jsonb) is
  'F-CAT-04: edita un producto con bloqueo optimista por updated_at (PT412 ante conflicto); costo solo con edición en Rentabilidad, nulo = sin cambio, p_borrar_costo = true lo borra (MSF-723). F-PRV-03: proveedor y código solo cambian con p_cambiar_proveedor = true. MSF-529: el código de barras solo cambia con p_cambiar_codigo_barras = true. F-CAT-17: la disponibilidad manual solo cambia con p_cambiar_disponibilidad = true. MSF-1088: el descuento máximo (0 a 100; nulo = sin máximo) solo cambia con p_cambiar_descuento_maximo = true. MSF-1089: el margen mínimo (0 o más; nulo = rige el de la empresa) solo cambia con p_cambiar_margen_minimo = true; con false el valor enviado se ignora. p_confirmo_bajo_minimo solo es un dato del evento de Actividad. MSF-1074: p_calculo guarda el cálculo del precio (modo, descuento, gastos, margen) en la misma transacción; un producto calculado rechaza otro precio o moneda. No devuelve ningún indicador de margen.';
comment on function public.previsualizar_precio_producto(uuid, jsonb) is
  'MSF-1074: calcula en el servidor el precio de un producto con los parámetros dados, sin guardar nada. Exige Rentabilidad y lectura de Productos.';
comment on function public.guardar_precio_calculo(uuid, jsonb) is
  'MSF-1074: guarda el costo y el cálculo del precio de un producto (modo calculado o a mano) con su historial. Exige edición de Rentabilidad y de Productos.';
