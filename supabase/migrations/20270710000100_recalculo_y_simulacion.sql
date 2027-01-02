-- MSF-1074 · F-PRE-20 · Recálculo y simulación con vista previa: nuevo modo `costo` de «Actualizar precios» (F-PRE-10).
--
-- Esquemas (Principio VII): sin tablas nuevas. Funciones de apoyo en `private` (cálculo; sin `execute` para `authenticated`, `anon` ni `public`);
-- las dos RPC existentes (`public`) se amplían con el modo `costo` y conservan sus firmas y grants. El modo `costo` cambia el costo de los
-- productos del alcance (todos, un proveedor o una categoría) en un porcentaje (negativo baja; 0 % = recálculo de los «desactualizados»)
-- y deja cada producto a mano con su precio; el calculado recibe el precio que da `private.calcular_precio_producto` (el único cálculo).
--
-- Partimos de las definiciones VIGENTES (no de las citadas en el plan): `previsualizar_actualizacion_precios` de 20270706000400 (con
-- `bajo_minimo`) y `aplicar_actualizacion_precios` de 20270706000300 (con el margen mínimo y el remapeo de errores 4xx). El conflicto de
-- bloqueo optimista responde `PT412` (el mismo código que hoy: es el `40001` de la spec según docs/errores-negocio-postgrest.md).
--
-- Contrato de permisos (R7): el modo `porcentaje`/`planilla` no cambia (`productos` = edición en todas las tiendas, sin datos de costo ni de
-- margen para quien no tiene `rentabilidad`). El modo `costo` exige además `rentabilidad` ≥ lectura para ver y = edición para aplicar; sin
-- ella `42501`. Nada de la vista previa del modo `costo` sale sin `rentabilidad`.
--
-- Migración aditiva. Reversión: recrear las dos RPC con las definiciones de 20270706000400 y 20270706000300, restaurar el check de
-- `dominio.actualizaciones_precio.modo` a ('porcentaje', 'planilla') (antes borrar o migrar los lotes con modo `costo`) y
-- `drop function private.calcular_actualizacion_costos(uuid, jsonb, integer), private.huella_precio_insumos(uuid, uuid), private.precio_desactualizado(uuid, uuid)`.

alter table dominio.actualizaciones_precio drop constraint if exists actualizaciones_precio_modo_check;
alter table dominio.actualizaciones_precio
  add constraint actualizaciones_precio_modo_check check (modo in ('porcentaje', 'planilla', 'costo'));

-- «Desactualizado» (R4): un producto calculado cuyo precio guardado difiere del que daría el cálculo de hoy (o que ya no se puede calcular).
-- No escribe. Solo lo usan RPC que exigen `rentabilidad`.
create function private.precio_desactualizado(p_org uuid, p_producto uuid)
returns boolean
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_r jsonb;
  v_precio numeric;
begin
  if not exists (select 1 from dominio.producto_precio_calculo c
                  where c.producto_id = p_producto and c.organizacion_id = p_org and c.modo = 'calculado') then
    return false;
  end if;
  select p.precio_lista into v_precio from dominio.productos p where p.id = p_producto and p.organizacion_id = p_org;
  v_r := private.calcular_precio_producto(p_org, p_producto, '{}'::jsonb);
  return not (v_r ->> 'calculable')::boolean or (v_r ->> 'precio')::numeric is distinct from v_precio;
end;
$$;

-- Huella de los insumos de un producto (bloqueo optimista que se SUMA al de `updated_at`): costo, dólar efectivo, margen efectivo,
-- descuento, gastos y precio de lista; para un producto a mano, costo y precio de lista.
create function private.huella_precio_insumos(p_org uuid, p_producto uuid)
returns text
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_p record;
  v_margen numeric;
begin
  select p.precio_lista, p.moneda, p.proveedor_id, p.categoria_id, k.costo,
         c.modo, c.descuento_compra_pct, c.gastos_adicionales, c.margen_pct
    into v_p
    from dominio.productos p
    left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
    left join dominio.producto_precio_calculo c on c.producto_id = p.id and c.organizacion_id = p.organizacion_id
   where p.id = p_producto and p.organizacion_id = p_org;
  if v_p.modo is distinct from 'calculado' then
    return md5(jsonb_build_array(v_p.costo, v_p.precio_lista)::text);
  end if;
  -- Los mismos insumos que usa el cálculo (sin repetirlo): costo, moneda, dólar efectivo, margen efectivo, descuento, gastos y precio.
  select m.margen into v_margen from private.margen_efectivo(p_org, v_p.categoria_id, v_p.margen_pct) m;
  return md5(jsonb_build_array(v_p.costo, v_p.moneda,
    case when v_p.moneda = 'USD' then private.dolar_efectivo_proveedor(p_org, v_p.proveedor_id) end,
    v_margen, v_p.descuento_compra_pct, v_p.gastos_adicionales, v_p.precio_lista)::text);
end;
$$;

-- Núcleo del modo `costo` (solo lectura): una fila por producto afectado. Con 0 % solo los calculados «desactualizados».
-- Parámetros: `porcentaje` (número, > -100), y como máximo uno de `proveedor` o `categoria` (uuid; sin ninguno = todos los productos).
create function private.calcular_actualizacion_costos(p_org uuid, p_parametros jsonb, p_tope integer)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  c_max_ids constant integer := 500;
  c_uuid constant text := '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
  v_pct numeric;
  v_prov uuid;
  v_cat uuid;
  v_ids uuid[];
  v_texto text;
  v_cantidad integer;
  v_filas jsonb[] := '{}';
  v_prod record;
  v_nuevo_costo numeric;
  v_nuevo_lista numeric;
  v_r jsonb;
  v_calculado boolean;
  v_motivo text;
begin
  if jsonb_typeof(p_parametros -> 'porcentaje') is distinct from 'number' then
    raise exception 'Ingresá el porcentaje' using errcode = '22023';
  end if;
  v_pct := (p_parametros ->> 'porcentaje')::numeric;
  if v_pct <= -100 or v_pct > 100000 or v_pct <> round(v_pct, 2) then
    raise exception 'El porcentaje tiene que ser mayor a -100 %% y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if jsonb_typeof(p_parametros -> 'proveedor') is not null and jsonb_typeof(p_parametros -> 'proveedor') <> 'null'
     and jsonb_typeof(p_parametros -> 'categoria') is not null and jsonb_typeof(p_parametros -> 'categoria') <> 'null' then
    raise exception 'Elegí un proveedor o una categoría, no los dos' using errcode = '22023';
  end if;
  if coalesce(jsonb_typeof(p_parametros -> 'proveedor'), 'null') not in ('null', 'string')
     or coalesce(jsonb_typeof(p_parametros -> 'categoria'), 'null') not in ('null', 'string') then
    raise exception 'El alcance elegido no es válido' using errcode = '22023';
  end if;
  v_texto := lower(btrim(coalesce(p_parametros ->> 'proveedor', '')));
  if v_texto <> '' then
    if v_texto !~ c_uuid then
      raise exception 'El proveedor elegido no existe' using errcode = '22023';
    end if;
    v_prov := v_texto::uuid;
    -- «No existe» y «es de otra organización» dan el mismo mensaje.
    if not exists (select 1 from dominio.proveedores pv where pv.id = v_prov and pv.organizacion_id = p_org) then
      raise exception 'El proveedor elegido no existe' using errcode = '22023';
    end if;
  end if;
  v_texto := lower(btrim(coalesce(p_parametros ->> 'categoria', '')));
  if v_texto <> '' then
    if v_texto !~ c_uuid then
      raise exception 'La categoría elegida no existe' using errcode = '22023';
    end if;
    v_cat := v_texto::uuid;
    if not exists (select 1 from dominio.categorias c where c.id = v_cat and c.organizacion_id = p_org) then
      raise exception 'La categoría elegida no existe' using errcode = '22023';
    end if;
  end if;

  -- Tanda (aplicar de a 500): `ids` limita el alcance a esos productos; debe ser un arreglo de uuid de a lo sumo 500.
  if p_parametros ? 'ids' and jsonb_typeof(p_parametros -> 'ids') <> 'null' then
    if jsonb_typeof(p_parametros -> 'ids') <> 'array' then
      raise exception 'La lista de productos no es válida' using errcode = '22023';
    end if;
    if jsonb_array_length(p_parametros -> 'ids') > c_max_ids then
      raise exception 'Una tanda admite hasta 500 productos' using errcode = '54000';
    end if;
    if exists (select 1 from jsonb_array_elements(p_parametros -> 'ids') e
                where jsonb_typeof(e) <> 'string' or lower(e #>> '{}') !~ c_uuid) then
      raise exception 'La lista de productos no es válida' using errcode = '22023';
    end if;
    select coalesce(array_agg(lower(e #>> '{}')::uuid), '{}') into v_ids from jsonb_array_elements(p_parametros -> 'ids') e;
  end if;

  -- Tope por llamada (antes de calcular nada): la vista previa admite hasta 1.500 productos y aplicar, 500 por tanda (medido: aplicar cuesta
  -- unos 5 ms por producto por los disparadores de `productos` y el rol `authenticated` corta a los 8 s). Con 0 % cuentan los calculados del
  -- alcance; con otro cambio, los productos con costo.
  select count(*) into v_cantidad
    from dominio.productos p
    join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
    left join dominio.producto_precio_calculo c on c.producto_id = p.id and c.organizacion_id = p.organizacion_id
   where p.organizacion_id = p_org and p.activo
     and (v_pct <> 0 or c.modo = 'calculado')
     and (v_ids is null or p.id = any(v_ids))
     and (v_prov is null or p.proveedor_id = v_prov)
     and (v_cat is null or p.categoria_id in (select private.categoria_rama(v_cat)));
  if v_cantidad > p_tope then
    raise exception 'Se admiten hasta % productos por vez; %', p_tope,
      case when p_tope > 500 then 'acotá el alcance (un proveedor o una categoría)' else 'aplicá por tandas de hasta 500 productos' end using errcode = '54000';
  end if;

  for v_prod in
    select p.id, p.sku, p.nombre, p.moneda, p.precio_lista, p.updated_at, p.proveedor_id, pv.razon_social as proveedor_nombre,
           k.costo, coalesce(c.modo, 'mano') as modo
      from dominio.productos p
      join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
      left join dominio.producto_precio_calculo c on c.producto_id = p.id and c.organizacion_id = p.organizacion_id
      left join dominio.proveedores pv on pv.id = p.proveedor_id and pv.organizacion_id = p.organizacion_id
     where p.organizacion_id = p_org and p.activo
       and (v_pct <> 0 or c.modo = 'calculado')
       and (v_ids is null or p.id = any(v_ids))
       and (v_prov is null or p.proveedor_id = v_prov)
       and (v_cat is null or p.categoria_id in (select private.categoria_rama(v_cat)))
       and (v_pct <> 0 or case when c.modo = 'calculado' then private.precio_desactualizado(p_org, p.id) else false end)
     order by lower(p.nombre), p.id
  loop
    v_calculado := v_prod.modo = 'calculado';
    v_motivo := null;
    v_nuevo_costo := round(v_prod.costo * (1 + v_pct / 100), 2);
    v_nuevo_lista := v_prod.precio_lista;
    if v_nuevo_costo >= 1000000000000 then
      v_motivo := 'El costo supera el máximo admitido';
    elsif v_calculado then
      v_r := private.calcular_precio_producto(p_org, v_prod.id, jsonb_build_object('costo', v_nuevo_costo));
      if (v_r ->> 'calculable')::boolean then
        v_nuevo_lista := (v_r ->> 'precio')::numeric;
      else
        v_motivo := v_r ->> 'motivo';
      end if;
    end if;
    v_filas := array_append(v_filas, jsonb_build_object(
      'fila', null, 'producto_id', v_prod.id, 'sku', v_prod.sku, 'nombre', v_prod.nombre, 'moneda', v_prod.moneda,
      'proveedor_id', v_prod.proveedor_id, 'proveedor_nombre', v_prod.proveedor_nombre, 'modo', v_prod.modo,
      'costo_antes', v_prod.costo, 'costo_despues', case when v_motivo is null then v_nuevo_costo else v_prod.costo end,
      'lista_antes', v_prod.precio_lista, 'lista_despues', case when v_motivo is null then v_nuevo_lista else v_prod.precio_lista end,
      'actualizado', v_prod.updated_at, 'huella', private.huella_precio_insumos(p_org, v_prod.id),
      'error', null, 'no_calculable', v_motivo, 'omitido', null,
      'cambia', v_motivo is null and (v_nuevo_costo is distinct from v_prod.costo or v_nuevo_lista is distinct from v_prod.precio_lista)));
  end loop;
  return to_jsonb(v_filas);
end;
$$;

revoke execute on function private.precio_desactualizado(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.huella_precio_insumos(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.calcular_actualizacion_costos(uuid, jsonb, integer) from public, anon, authenticated;

comment on function private.calcular_actualizacion_costos(uuid, jsonb, integer) is
  'MSF-1074 (F-PRE-20): filas de la simulación/recálculo (modo costo). Solo lectura. Sin execute para authenticated: la llaman las RPC de precios masivos ya autorizadas.';

-- Vista previa: suma el modo `costo` (misma firma que 20270706000400).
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
  v_bajo integer := null;
begin
  if (select auth.uid()) is null or v_org is null or (select private.nivel_seccion('productos')) <> 'edicion' then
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
  if p_modo = 'costo' then
    -- MSF-1074: simular o recalcular exige `rentabilidad` (ver márgenes y costos); aplicar exige edición.
    if not v_con_costo then
      raise exception 'Tu rol no puede simular costos' using errcode = '42501';
    end if;
    v_filas := private.calcular_actualizacion_costos(v_org, p_parametros, 1500);
  else
    -- Mismo criterio que `aplicar_actualizacion_precios`: cambiar costos exige `rentabilidad` en EDICIÓN.
    v_toca_costo := case p_modo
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
    v_filas := private.calcular_actualizacion_precios(v_org, v_con_costo, p_modo, p_parametros);
  end if;

  -- Margen mínimo (D27): cuántos de los productos que cambian quedarían bajo el mínimo en alguna empresa accesible. Sin `rentabilidad` es nulo.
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
    'no_calculables', (select count(*) from jsonb_array_elements(v_filas) f where f->>'no_calculable' is not null),
    'bajo_minimo', v_bajo,
    'filas', v_filas
  );
end;
$$;

comment on function public.previsualizar_actualizacion_precios(text, jsonb) is
  'F-PRE-10: vista previa antes → después de una actualización masiva. Solo lee. El costo solo se devuelve con la sección Rentabilidad. MSF-1089: `bajo_minimo` cuenta los productos que cambian y quedarían bajo el margen mínimo en alguna empresa accesible (nulo sin Rentabilidad). MSF-1074: el modo `costo` (simulación y recálculo) exige Rentabilidad y devuelve por producto el modo, el precio nuevo y, si no se puede calcular, el motivo.';

revoke execute on function public.previsualizar_actualizacion_precios(text, jsonb) from public, anon;
grant execute on function public.previsualizar_actualizacion_precios(text, jsonb) to authenticated;

-- Aplicar: suma el modo `costo` (misma firma que 20270706000300).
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
    return jsonb_build_object('lote_id', v_existente.id, 'aplicados', v_existente.cantidad, 'repetido', true);
  end if;

  if p_modo not in ('porcentaje', 'planilla', 'costo') then
    raise exception 'El modo debe ser porcentaje, planilla o costo' using errcode = '22023';
  end if;
  v_versiones := p_parametros->'versiones';
  if jsonb_typeof(v_versiones) is distinct from 'object' then
    raise exception 'Primero generá la vista previa' using errcode = '22023';
  end if;

  -- El modo `costo` (simulación o recálculo) siempre exige `rentabilidad` en edición: cambia costos y precios calculados.
  v_toca_costo := case p_modo
    when 'costo' then true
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

  if p_modo = 'costo' then
    v_filas := private.calcular_actualizacion_costos(v_org, p_parametros, 500);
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

  if p_modo = 'costo' then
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

    if p_modo = 'costo' then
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
    else jsonb_build_object('filas', jsonb_array_length(p_parametros->'filas'))
  end;

  insert into dominio.actualizaciones_precio (id, organizacion_id, actor_id, actor_nombre, modo, parametros, cantidad, clave)
  values (v_lote, v_org, v_actor, v_nombre, p_modo, v_resumen, v_cantidad, p_clave);

  v_detalle := case p_modo
    when 'porcentaje' then format('Actualización masiva de precios por porcentaje (%s %%): %s producto(s)',
      replace(p_parametros->>'porcentaje', '.', ','), v_cantidad)
    when 'costo' then case v_origen
      when 'recalculo' then format('Recálculo de precios desactualizados: %s producto(s)', v_cantidad)
      else format('Actualización masiva de costos y precios calculados: %s producto(s)', v_cantidad) end
    else format('Actualización masiva de precios por planilla: %s producto(s)', v_cantidad)
  end;
  perform private.insertar_actividad(v_org, v_actor, 'precios.actualizacion_masiva', v_detalle, null);

  return jsonb_build_object('lote_id', v_lote, 'aplicados', v_cantidad, 'repetido', false);
end;
$$;

comment on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) is
  'F-PRE-10 + MSF-363: aplica una actualización masiva de lista y costo (todo o nada, idempotente por clave, PT412 por updated_at). Exige bandera precios_masivos encendida y productos en edición en todas las tiendas activas de la organización; costo solo con Rentabilidad. MSF-1089: deja un evento precios.bajo_minimo_lote por empresa con la cantidad de productos que quedan bajo el margen mínimo (p_confirmo_bajo_minimo solo es un dato del evento). MSF-1074: el modo `costo` (simulación o recálculo con 0 %) cambia el costo del alcance y el precio de los productos calculados (los a mano conservan su precio), con bloqueo por huella de insumos y historial con origen y lote; exige Rentabilidad en edición.';

revoke execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) from public, anon;
grant execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) to authenticated;
