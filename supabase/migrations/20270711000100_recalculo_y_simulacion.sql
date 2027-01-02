-- MSF-1074 · F-PRE-20 · Recálculo y simulación con vista previa.
--
-- Esquemas (Principio VII): sin tablas nuevas. El cálculo de la simulación vive en `private` (no guarda datos, sin `grant` a `authenticated`);
-- la superficie sigue siendo `public.previsualizar_actualizacion_precios` y `public.aplicar_actualizacion_precios` (F-PRE-10, misma firma).
--
-- Qué cambia:
--   · Modo nuevo `simulacion` (parámetros: `alcance` = todos | proveedor | categoria, `alcance_id`, `cambio_costo_pct`). Cambiar el costo en un
--     porcentaje recalcula el precio de los productos «calculados» con `private.calcular_precio_producto` (el único cálculo); los productos «a mano»
--     cambian su costo y su precio no (R3); una fila que no se puede calcular se informa con `no_calculable` y no bloquea al resto (no usa `error`).
--     Con 0 % lista solo los calculados desactualizados (R4).
--   · `aplicar` en ese modo: huella de insumos (costo, dólar, margen, descuento, gastos y precio de lista) además del `updated_at` de F-PRE-10
--     (`40001` / `PT412`), bloqueo de `productos` y luego de `producto_precio_calculo` en orden de id, snapshot del cálculo y filas de
--     `precio_costo_historial` (origen `simulacion` o `recalculo`, con el lote). Preview: `rentabilidad` >= lectura; aplicar: edición.
--   · `dominio.actualizaciones_precio.modo` admite `simulacion`.
--
-- Los modos `porcentaje` y `planilla` (F-PRE-10) no cambian. Aditiva; reversión: recrear las dos RPC con su cuerpo de 20270706000400 y 20270706000300,
-- `drop function private.calcular_simulacion_precios(uuid, jsonb);` y restaurar el check `modo in ('porcentaje', 'planilla')` si no hay lotes `simulacion`.

alter table dominio.actualizaciones_precio drop constraint if exists actualizaciones_precio_modo_check;
alter table dominio.actualizaciones_precio
  add constraint actualizaciones_precio_modo_check check (modo in ('porcentaje', 'planilla', 'simulacion'));

create or replace function private.calcular_simulacion_precios(p_org uuid, p_parametros jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  c_tope constant integer := 5000;
  v_tipo text := coalesce(p_parametros->>'alcance', 'todos');
  v_id uuid;
  v_pct numeric;
  v_filas jsonb[] := '{}';
  v_prod record;
  v_r0 jsonb;
  v_r1 jsonb;
  v_modo text;
  v_costo_nuevo numeric;
  v_lista_nueva numeric;
  v_motivo text;
  v_dolar numeric;
  v_margen numeric;
  v_huella text;
begin
  if v_tipo not in ('todos', 'proveedor', 'categoria') then
    raise exception 'El alcance debe ser todos, un proveedor o una categoría' using errcode = '22023';
  end if;
  if jsonb_typeof(p_parametros->'cambio_costo_pct') is distinct from 'number' then
    raise exception 'Ingresá el cambio del costo en porcentaje' using errcode = '22023';
  end if;
  v_pct := (p_parametros->>'cambio_costo_pct')::numeric;
  if v_pct <= -100 or v_pct > 100000 then
    raise exception 'El cambio del costo tiene que ser mayor a -100 %%' using errcode = '22023';
  end if;
  if v_tipo <> 'todos' then
    if coalesce(p_parametros->>'alcance_id', '') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'El alcance elegido no es válido' using errcode = '22023';
    end if;
    v_id := (p_parametros->>'alcance_id')::uuid;
    if v_tipo = 'proveedor' and not exists (select 1 from dominio.proveedores x where x.id = v_id and x.organizacion_id = p_org) then
      raise exception 'El proveedor elegido no existe' using errcode = '22023';
    end if;
    if v_tipo = 'categoria' and not exists (select 1 from dominio.categorias x where x.id = v_id and x.organizacion_id = p_org) then
      raise exception 'La categoría elegida no existe' using errcode = '22023';
    end if;
  end if;

  if (select count(*) from dominio.productos p
       where p.organizacion_id = p_org and p.activo
         and (v_tipo = 'todos'
              or (v_tipo = 'proveedor' and p.proveedor_id = v_id)
              or (v_tipo = 'categoria' and p.categoria_id in (select private.categoria_rama(v_id))))) > c_tope then
    raise exception 'La simulación admite hasta 5.000 productos por vez; elegí un proveedor o una categoría' using errcode = '54000';
  end if;

  for v_prod in
    select p.id, p.sku, p.nombre, p.moneda, p.precio_lista, p.updated_at, p.proveedor_id, pv.razon_social as proveedor_nombre,
           k.costo, coalesce(c.modo, 'mano') as modo
      from dominio.productos p
      left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
      left join dominio.producto_precio_calculo c on c.producto_id = p.id and c.organizacion_id = p.organizacion_id
      left join dominio.proveedores pv on pv.id = p.proveedor_id and pv.organizacion_id = p.organizacion_id
     where p.organizacion_id = p_org and p.activo
       and (v_tipo = 'todos'
            or (v_tipo = 'proveedor' and p.proveedor_id = v_id)
            or (v_tipo = 'categoria' and p.categoria_id in (select private.categoria_rama(v_id))))
     order by lower(p.nombre), p.id
  loop
    v_modo := v_prod.modo;
    -- 0 %: solo el recálculo de los calculados; con un porcentaje, todo producto con costo.
    if v_pct = 0 and v_modo <> 'calculado' then
      continue;
    end if;
    if v_pct <> 0 and v_prod.costo is null then
      continue;
    end if;

    v_motivo := null;
    v_dolar := null;
    v_margen := null;
    v_huella := null;
    v_costo_nuevo := v_prod.costo;
    v_lista_nueva := v_prod.precio_lista;

    if v_prod.costo is not null and v_pct <> 0 then
      v_costo_nuevo := round(v_prod.costo * (1 + v_pct / 100), 2);
      if v_costo_nuevo >= 1000000000000 then
        v_motivo := 'El costo supera el máximo admitido';
      end if;
    end if;

    if v_modo = 'calculado' then
      v_r0 := private.calcular_precio_producto(p_org, v_prod.id, '{}'::jsonb);
      v_huella := md5(concat_ws('|', v_r0->>'costo', v_r0->>'dolar', v_r0->>'margen', v_r0->>'descuento', v_r0->>'gastos', v_prod.precio_lista::text));
      if v_motivo is null then
        v_r1 := case when v_pct = 0 then v_r0
                     else private.calcular_precio_producto(p_org, v_prod.id, jsonb_build_object('costo', v_costo_nuevo)) end;
        if (v_r1->>'calculable')::boolean then
          v_lista_nueva := (v_r1->>'precio')::numeric;
          v_dolar := (v_r1->>'dolar')::numeric;
          v_margen := (v_r1->>'margen')::numeric;
        else
          v_motivo := v_r1->>'motivo';
        end if;
      end if;
    end if;

    if v_motivo is not null then
      v_costo_nuevo := v_prod.costo;
      v_lista_nueva := v_prod.precio_lista;
    end if;

    -- 0 %: solo los desactualizados (cambian) o los que no se pueden calcular.
    if v_pct = 0 and v_motivo is null and v_lista_nueva is not distinct from v_prod.precio_lista then
      continue;
    end if;

    v_filas := array_append(v_filas, jsonb_build_object(
      'fila', null, 'producto_id', v_prod.id, 'sku', v_prod.sku, 'nombre', v_prod.nombre, 'moneda', v_prod.moneda,
      'proveedor_id', v_prod.proveedor_id, 'proveedor_nombre', v_prod.proveedor_nombre, 'modo', v_modo,
      'costo_antes', v_prod.costo, 'costo_despues', v_costo_nuevo,
      'lista_antes', v_prod.precio_lista, 'lista_despues', v_lista_nueva,
      'dolar', v_dolar, 'margen', v_margen, 'huella', v_huella,
      'actualizado', v_prod.updated_at, 'error', null, 'no_calculable', v_motivo,
      'cambia', v_motivo is null and (v_costo_nuevo is distinct from v_prod.costo or v_lista_nueva is distinct from v_prod.precio_lista)));
  end loop;

  return to_jsonb(v_filas);
end;
$$;

revoke execute on function private.calcular_simulacion_precios(uuid, jsonb) from public, anon, authenticated;

create or replace function public.previsualizar_actualizacion_precios(p_modo text, p_parametros jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_con_costo boolean := (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion');
  v_rent text := (select private.nivel_seccion('rentabilidad'));
  v_toca_costo boolean;
  v_filas jsonb;
  v_sin_calculo integer := 0;
  v_bajo integer := null;
begin
  if (select auth.uid()) is null or v_org is null or (select private.nivel_seccion('productos')) <> 'edicion'
     or (p_modo = 'simulacion' and not v_con_costo) then
    raise exception 'Tu rol no puede actualizar precios' using errcode = '42501';
  end if;
  -- MSF-363 (decisiones 14 y 15): bandera de apagado y permiso EN LAS TIENDAS (ver private.productos_edicion_en_todas_las_tiendas).
  if not (select private.bandera_activa('precios_masivos')) then
    raise exception 'La actualización masiva de precios está desactivada en este entorno' using errcode = '55000';
  end if;
  if not (select private.productos_edicion_en_todas_las_tiendas()) then
    raise exception 'Para actualizar precios necesitás permiso de edición de productos en todas las tiendas' using errcode = '42501';
  end if;
  if p_parametros is null or jsonb_typeof(p_parametros) <> 'object' then
    raise exception 'Faltan los parámetros de la actualización' using errcode = '22023';
  end if;
  -- Mismo criterio que `aplicar_actualizacion_precios`: cambiar costos exige `rentabilidad` en EDICIÓN. Antes la vista previa
  -- lo permitía con solo lectura y después aplicar respondía 42501.
  v_toca_costo := case p_modo
    when 'simulacion' then false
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

  -- MSF-1074 (F-PRE-20): la simulación la calcula `private.calcular_simulacion_precios`; los otros modos, F-PRE-10 sin cambios.
  if p_modo = 'simulacion' then
    v_filas := private.calcular_simulacion_precios(v_org, p_parametros);
    select count(*)::integer into v_sin_calculo from jsonb_array_elements(v_filas) f where f->>'no_calculable' is not null;
  else
    v_filas := private.calcular_actualizacion_precios(v_org, v_con_costo, p_modo, p_parametros);
  end if;

  -- Margen mínimo (D27): cuántos de los productos que cambian quedarían bajo el mínimo en alguna empresa accesible. Sin `rentabilidad` es nulo
  -- (la persona no ve costos). `margen_de_sesion_supuestos` repite la compuerta dentro y evalúa por conjuntos con los valores nuevos.
  if v_con_costo then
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
  end if;

  return jsonb_build_object(
    'afectados', (select count(*) from jsonb_array_elements(v_filas) f where (f->>'cambia')::boolean),
    'sin_cambio', (select count(*) from jsonb_array_elements(v_filas) f
                    where f->>'error' is null and f->>'no_calculable' is null and not (f->>'cambia')::boolean),
    'con_error', (select count(*) from jsonb_array_elements(v_filas) f where f->>'error' is not null),
    'no_calculables', v_sin_calculo,
    'bajo_minimo', v_bajo,
    'filas', v_filas
  );
end;
$$;

comment on function public.previsualizar_actualizacion_precios(text, jsonb) is
  'F-PRE-10: vista previa antes → después de una actualización masiva. Solo lee. El costo solo se devuelve con la sección Rentabilidad. MSF-1089: `bajo_minimo` cuenta los productos que cambian y quedarían bajo el margen mínimo. MSF-1074: modo `simulacion` (alcance y cambio del costo en %) con precio nuevo por producto, filas no calculables y huella de insumos; exige Rentabilidad.';

revoke execute on function public.previsualizar_actualizacion_precios(text, jsonb) from public, anon;
grant execute on function public.previsualizar_actualizacion_precios(text, jsonb) to authenticated;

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
  v_lote uuid;
  v_nombre text;
  v_resumen jsonb;
  v_detalle text;
  v_ids uuid[] := '{}';
  v_hist jsonb := '[]'::jsonb;
  v_origen text;
  v_huellas jsonb;
  v_modo_fila text;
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
    return jsonb_build_object('lote_id', v_existente.id, 'aplicados', v_existente.cantidad, 'repetido', true);
  end if;

  if p_modo not in ('porcentaje', 'planilla', 'simulacion') then
    raise exception 'El modo debe ser porcentaje, planilla o simulacion' using errcode = '22023';
  end if;
  v_versiones := p_parametros->'versiones';
  if jsonb_typeof(v_versiones) is distinct from 'object' then
    raise exception 'Primero generá la vista previa' using errcode = '22023';
  end if;

  v_toca_costo := case p_modo
    when 'simulacion' then true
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

  if p_modo = 'simulacion' then
    v_filas := private.calcular_simulacion_precios(v_org, p_parametros);
    v_huellas := p_parametros->'huellas';
    if jsonb_typeof(v_huellas) is distinct from 'object' then
      v_huellas := '{}'::jsonb;
    end if;
    v_origen := case when (p_parametros->>'cambio_costo_pct')::numeric = 0 then 'recalculo' else 'simulacion' end;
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

  for v_fila in
    select f from jsonb_array_elements(v_filas) f
     where (f->>'cambia')::boolean
     order by f->>'producto_id'
  loop
    v_esperado := (v_versiones->>(v_fila->>'producto_id'))::timestamptz;
    select p.updated_at into v_actual
      from dominio.productos p
     where p.id = (v_fila->>'producto_id')::uuid and p.organizacion_id = v_org
       for update;
    if v_esperado is null or v_actual is distinct from v_esperado then
      raise exception 'Un producto fue modificado por otra persona; repetí la vista previa' using errcode = 'PT412';
    end if;
    v_modo_fila := v_fila->>'modo';
    if p_modo = 'simulacion' then
      -- Mismo orden de bloqueo que guardar la ficha: productos y luego su cálculo. La huella cubre los insumos (costo, dólar, margen).
      perform 1 from dominio.producto_precio_calculo k
        where k.producto_id = (v_fila->>'producto_id')::uuid and k.organizacion_id = v_org for update;
      if v_fila->>'huella' is not null and (v_huellas->>(v_fila->>'producto_id')) is distinct from v_fila->>'huella' then
        raise exception 'El dólar, el margen o el costo de un producto cambió; repetí la vista previa' using errcode = '40001';
      end if;
    end if;

    v_costo_cambia := v_fila ? 'costo_despues'
      and (v_fila->>'costo_despues') is not null
      and (v_fila->>'costo_despues')::numeric is distinct from (v_fila->>'costo_antes')::numeric;
    if v_costo_cambia then
      insert into dominio.producto_costos as c (producto_id, organizacion_id, costo)
      values ((v_fila->>'producto_id')::uuid, v_org, (v_fila->>'costo_despues')::numeric)
      on conflict (producto_id) do update set costo = excluded.costo
        where c.costo is distinct from excluded.costo;
    end if;

    -- Un cambio de costo también avanza updated_at del producto (bloqueo optimista de F-CAT-04).
    perform set_config('catalogo.costo_cambio', case when v_costo_cambia then 'on' else 'off' end, true);
    if v_modo_fila = 'calculado' then
      perform set_config('precios.calculando', 'on', true);
    end if;
    update dominio.productos
       set precio_lista = (v_fila->>'lista_despues')::numeric
     where id = (v_fila->>'producto_id')::uuid and organizacion_id = v_org;
    perform set_config('catalogo.costo_cambio', 'off', true);
    perform set_config('precios.calculando', 'off', true);
    if p_modo = 'simulacion' then
      if v_modo_fila = 'calculado' then
        update dominio.producto_precio_calculo
           set costo_usado = (v_fila->>'costo_despues')::numeric, dolar_usado = (v_fila->>'dolar')::numeric,
               margen_usado = (v_fila->>'margen')::numeric, precio_calculado = (v_fila->>'lista_despues')::numeric,
               calculado_en = now(), updated_at = now()
         where producto_id = (v_fila->>'producto_id')::uuid and organizacion_id = v_org;
      end if;
      if v_costo_cambia then
        v_hist := v_hist || jsonb_build_object('producto_id', v_fila->'producto_id', 'proveedor_id', v_fila->'proveedor_id', 'campo', 'costo',
                                               'antes', v_fila->'costo_antes', 'despues', v_fila->'costo_despues');
      end if;
      if (v_fila->>'lista_despues')::numeric is distinct from (v_fila->>'lista_antes')::numeric then
        v_hist := v_hist || jsonb_build_object('producto_id', v_fila->'producto_id', 'proveedor_id', v_fila->'proveedor_id', 'campo', 'precio',
                                               'antes', v_fila->'lista_antes', 'despues', v_fila->'lista_despues');
      end if;
    end if;
    v_cantidad := v_cantidad + 1;
    v_ids := array_append(v_ids, (v_fila->>'producto_id')::uuid);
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
    when 'simulacion' then jsonb_build_object(
      'alcance', coalesce(p_parametros->>'alcance', 'todos'),
      'cambio_costo_pct', p_parametros->'cambio_costo_pct')
    when 'porcentaje' then jsonb_build_object(
      'cambia', p_parametros->>'cambia',
      'alcance', coalesce(p_parametros->>'alcance', 'todos'),
      'porcentaje', p_parametros->'porcentaje')
    else jsonb_build_object('filas', jsonb_array_length(p_parametros->'filas'))
  end;

  insert into dominio.actualizaciones_precio (organizacion_id, actor_id, actor_nombre, modo, parametros, cantidad, clave)
  values (v_org, v_actor, v_nombre, p_modo, v_resumen, v_cantidad, p_clave)
  returning id into v_lote;

  if p_modo = 'simulacion' and jsonb_array_length(v_hist) > 0 then
    insert into dominio.precio_costo_historial (organizacion_id, producto_id, proveedor_id, campo, valor_anterior, valor_nuevo, origen, lote_id, usuario_id)
    select v_org, (h->>'producto_id')::uuid, nullif(h->>'proveedor_id', '')::uuid, h->>'campo',
           (h->>'antes')::numeric, (h->>'despues')::numeric, v_origen, v_lote, v_actor
      from jsonb_array_elements(v_hist) h;
  end if;

  v_detalle := case p_modo
    when 'simulacion' then format('Actualización de precios calculados (%s): %s producto(s)',
      case v_origen when 'recalculo' then 'recálculo' else 'simulación de costos' end, v_cantidad)
    when 'porcentaje' then format('Actualización masiva de precios por porcentaje (%s %%): %s producto(s)',
      replace(p_parametros->>'porcentaje', '.', ','), v_cantidad)
    else format('Actualización masiva de precios por planilla: %s producto(s)', v_cantidad)
  end;
  perform private.insertar_actividad(v_org, v_actor, 'precios.actualizacion_masiva', v_detalle, null);

  return jsonb_build_object('lote_id', v_lote, 'aplicados', v_cantidad, 'repetido', false);
end;
$$;

comment on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) is
  'F-PRE-10 + MSF-363: aplica una actualización masiva de lista y costo (todo o nada, idempotente por clave, PT412 por updated_at). Exige bandera precios_masivos encendida y productos en edición en todas las tiendas; costo solo con Rentabilidad. MSF-1089: evento precios.bajo_minimo_lote por empresa. MSF-1074: modo `simulacion` recalcula los productos calculados (los a mano solo cambian el costo), exige Rentabilidad en edición, huella de insumos (40001) y deja historial de costo y precio con el lote.';

revoke execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) from public, anon;
grant execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) to authenticated;
