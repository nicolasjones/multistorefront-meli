-- MSF-1089 (F-PRE-31, épica MSF-1087, D18, D19, D27): las RPC de aviso del margen mínimo y la cantidad `bajo_minimo` de la vista previa masiva.
-- Parte 5 de 5. Esquemas (Principio VII): RPC en `public` (superficie de ejecución, solo lectura, sin datos propios); sin tablas ni columnas nuevas.
--
-- Contrato (la web nunca calcula con el costo): las dos RPC son SOLO LECTURA, `security invoker`, y exigen `rentabilidad` ≥ lectura (sin ella `42501`: la
-- interfaz tampoco las llama). Validan que `p_producto` y `p_empresa` son de la organización de la sesión y que la empresa está entre las ACCESIBLES de
-- la persona (si no, `PT404`, igual que uno inexistente: no revelan si existe); el cálculo lo hace `private.margen_de_sesion_supuestos`, que repite la
-- compuerta dentro. El guardado NUNCA se bloquea por esto: la persona confirma («Guardar igual») y las RPC de guardado (`…000300`) no devuelven indicador.
--
--   public.previsualizar_margen_minimo(p_producto, p_precio_lista, p_costo, p_moneda, p_margen_minimo, p_cambiar_margen_minimo)
--       → una fila por empresa accesible donde el producto quedaría bajo el mínimo: (empresa_id, empresa_nombre, margen_minimo, ganancia_pct).
--       `p_producto` nulo = alta (exige precio y moneda; su dólar es el General: la RPC de aviso no recibe proveedor). Los demás parámetros nulos
--       significan «el valor actual»; `p_margen_minimo` solo rige con `p_cambiar_margen_minimo = true` (nulo entonces = rige el de la empresa).
--       El precio propuesto pasa por la regla de cada empresa y por su precio propio como lo haría `private.precio_neto_empresa`.
--   public.previsualizar_margen_minimo_regla(p_empresa, p_base, p_ajuste_pct, p_margen_minimo)
--       → cuántos productos activos de la empresa quedarían bajo el mínimo con la regla propuesta (también al SUBIR el mínimo). `p_base` y
--       `p_ajuste_pct` nulos = los actuales; `p_margen_minimo` es el valor propuesto tal cual (nulo = sin mínimo).
--   public.previsualizar_margen_minimo_precio_propio(p_producto, p_empresa, p_moneda, p_importe)
--       → una fila (empresa_id, empresa_nombre, margen_minimo, ganancia_pct) si con ese precio propio (validado como `fijar_precio_propio`: importe > 0
--       con 2 decimales, moneda USD/ARS) el producto quedaría bajo el mínimo efectivo de ESA empresa; vacío si no. Misma compuerta y mismos PT404.
--   public.previsualizar_actualizacion_precios(p_modo, p_parametros)  (partiendo de 20270228300200; misma firma) suma la clave `bajo_minimo` al jsonb:
--       cuántos productos que cambian quedarían bajo el mínimo en alguna empresa accesible; nula sin `rentabilidad`.
--
-- Cada una con una sola sobrecarga, `revoke … from public, anon` y `grant execute … to authenticated` explícitos.
--
-- Migración aditiva. Reversión (migración posterior): `drop function if exists public.previsualizar_margen_minimo(uuid, numeric, numeric, text, numeric, boolean)`
-- `public.previsualizar_margen_minimo_regla(uuid, text, numeric, numeric)` y `public.previsualizar_margen_minimo_precio_propio(uuid, uuid, text, numeric)`; recrear `public.previsualizar_actualizacion_precios(text, jsonb)` con la
-- definición de 20270228300200 (sin la clave `bajo_minimo`).

drop function if exists public.previsualizar_margen_minimo(uuid, numeric, numeric, text, numeric, boolean);

create or replace function public.previsualizar_margen_minimo(
  p_producto uuid default null,
  p_precio_lista numeric default null,
  p_costo numeric default null,
  p_moneda text default null,
  p_margen_minimo numeric default null,
  p_cambiar_margen_minimo boolean default false
)
returns table (
  empresa_id uuid,
  empresa_nombre text,
  margen_minimo numeric,
  ganancia_pct numeric
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_productos uuid[];
  v_supuestos jsonb;
begin
  if v_organizacion is null or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el margen' using errcode = '42501';
  end if;
  if p_precio_lista is not null and (p_precio_lista <= 0 or p_precio_lista <> round(p_precio_lista, 2)) then
    raise exception 'El precio de lista debe ser mayor a cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if p_costo is not null and (p_costo < 0 or p_costo <> round(p_costo, 2)) then
    raise exception 'El costo no puede ser negativo y admite hasta 2 decimales' using errcode = '22023';
  end if;
  if p_moneda is not null and p_moneda not in ('USD', 'ARS') then
    raise exception 'La moneda debe ser USD o ARS' using errcode = '22023';
  end if;
  if coalesce(p_cambiar_margen_minimo, false) and p_margen_minimo is not null
     and (p_margen_minimo < 0 or p_margen_minimo >= 10000 or p_margen_minimo <> round(p_margen_minimo, 2)) then
    raise exception 'El margen mínimo debe ser 0 o más, con hasta 2 decimales' using errcode = '22023';
  end if;

  if p_producto is null then
    -- Alta: no hay producto que leer; sin precio y moneda no hay nada que evaluar.
    if p_precio_lista is null or p_moneda is null then
      return;
    end if;
    v_productos := '{}'::uuid[];
  else
    if not exists (select 1 from dominio.productos p where p.id = p_producto and p.organizacion_id = v_organizacion) then
      raise exception 'El producto no existe' using errcode = 'PT404';
    end if;
    v_productos := array[p_producto];
  end if;

  v_supuestos := jsonb_build_array(jsonb_build_object(
    'producto_id', p_producto,
    'precio_lista', p_precio_lista,
    'costo', p_costo,
    'moneda', p_moneda,
    'cambiar_minimo', coalesce(p_cambiar_margen_minimo, false),
    'margen_minimo', p_margen_minimo
  ));

  return query
    select e.id, e.nombre, m.minimo, m.ganancia_pct
      from private.empresas_accesibles() as ea(id)
      join dominio.empresas e on e.id = ea.id and e.organizacion_id = v_organizacion
      cross join lateral private.margen_de_sesion_supuestos(e.id, v_productos, v_supuestos, null) m
     where m.bajo_minimo
     order by e.nombre, e.id;
end;
$$;

comment on function public.previsualizar_margen_minimo(uuid, numeric, numeric, text, numeric, boolean) is
  'MSF-1089 (D27): empresas accesibles donde un producto quedaría bajo el margen mínimo con el precio, costo, moneda y mínimo propuestos (nulos = el valor actual; p_producto nulo = alta). Solo lectura: no guarda ni bloquea. Exige rentabilidad ≥ lectura (42501); PT404 si el producto no es de la organización; 22023 valores inválidos.';

revoke execute on function public.previsualizar_margen_minimo(uuid, numeric, numeric, text, numeric, boolean) from public, anon;
grant execute on function public.previsualizar_margen_minimo(uuid, numeric, numeric, text, numeric, boolean) to authenticated;

drop function if exists public.previsualizar_margen_minimo_regla(uuid, text, numeric, numeric);

create or replace function public.previsualizar_margen_minimo_regla(
  p_empresa uuid,
  p_base text default null,
  p_ajuste_pct numeric default null,
  p_margen_minimo numeric default null
)
returns integer
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_cantidad integer;
begin
  if v_organizacion is null or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el margen' using errcode = '42501';
  end if;
  if p_base is not null and p_base not in ('central', 'central_ajuste') then
    raise exception 'Elegí una base de precio válida' using errcode = '23514';
  end if;
  if p_ajuste_pct is not null and (p_ajuste_pct <= -100 or p_ajuste_pct <> round(p_ajuste_pct, 3) or abs(p_ajuste_pct) >= 10000) then
    raise exception 'El ajuste debe ser mayor a −100 %% y tener hasta 3 decimales' using errcode = '23514';
  end if;
  if p_margen_minimo is not null and (p_margen_minimo < 0 or p_margen_minimo >= 10000 or p_margen_minimo <> round(p_margen_minimo, 2)) then
    raise exception 'El margen mínimo debe ser 0 o más, con hasta 2 decimales' using errcode = '23514';
  end if;
  -- Empresa inexistente, de otra organización o fuera del alcance de la persona: el mismo PT404 (no revela si existe).
  if p_empresa is null
     or not exists (select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = v_organizacion)
     or p_empresa not in (select private.empresas_accesibles()) then
    raise exception 'La empresa no existe' using errcode = 'PT404';
  end if;

  select count(*)::integer into v_cantidad
    from private.margen_de_sesion_supuestos(
      p_empresa, null, null,
      jsonb_build_object('base', p_base, 'ajuste_pct', p_ajuste_pct, 'margen_minimo', p_margen_minimo)
    ) m
   where m.bajo_minimo;
  return coalesce(v_cantidad, 0);
end;
$$;

comment on function public.previsualizar_margen_minimo_regla(uuid, text, numeric, numeric) is
  'MSF-1089 (D27): cuántos productos activos de la empresa quedarían bajo el margen mínimo con la regla y el mínimo propuestos (p_base y p_ajuste_pct nulos = los actuales; p_margen_minimo es el valor propuesto, nulo = sin mínimo). También al subir el mínimo. Solo lectura. Exige rentabilidad ≥ lectura (42501); PT404 si la empresa no es de la organización o no está entre las accesibles.';

revoke execute on function public.previsualizar_margen_minimo_regla(uuid, text, numeric, numeric) from public, anon;
grant execute on function public.previsualizar_margen_minimo_regla(uuid, text, numeric, numeric) to authenticated;

drop function if exists public.previsualizar_margen_minimo_precio_propio(uuid, uuid, text, numeric);

create or replace function public.previsualizar_margen_minimo_precio_propio(
  p_producto uuid,
  p_empresa uuid,
  p_moneda text,
  p_importe numeric
)
returns table (
  empresa_id uuid,
  empresa_nombre text,
  margen_minimo numeric,
  ganancia_pct numeric
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  if v_organizacion is null or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el margen' using errcode = '42501';
  end if;
  if p_moneda is null or p_moneda not in ('USD', 'ARS') then
    raise exception 'La moneda debe ser USD o ARS' using errcode = '22023';
  end if;
  if p_importe is null or p_importe <= 0 or p_importe <> round(p_importe, 2) then
    raise exception 'El importe debe ser mayor a cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if p_producto is null or not exists (select 1 from dominio.productos p where p.id = p_producto and p.organizacion_id = v_organizacion) then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;
  -- Empresa inexistente, de otra organización o fuera del alcance de la persona: el mismo PT404 (no revela si existe).
  if p_empresa is null
     or not exists (select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = v_organizacion)
     or p_empresa not in (select private.empresas_accesibles()) then
    raise exception 'La empresa no existe' using errcode = 'PT404';
  end if;

  return query
    select e.id, e.nombre, m.minimo, m.ganancia_pct
      from dominio.empresas e
      cross join lateral private.margen_de_sesion_supuestos(
        e.id, array[p_producto],
        jsonb_build_array(jsonb_build_object('producto_id', p_producto, 'pp_moneda', p_moneda, 'pp_importe', p_importe)),
        null
      ) m
     where e.id = p_empresa and e.organizacion_id = v_organizacion and m.bajo_minimo;
end;
$$;

comment on function public.previsualizar_margen_minimo_precio_propio(uuid, uuid, text, numeric) is
  'MSF-1089 (D18): la empresa, con su mínimo y la ganancia resultante, si fijar ese precio propio (moneda/importe) dejaría el producto bajo el margen mínimo efectivo; vacío si no. Solo lectura. Exige rentabilidad ≥ lectura (42501); PT404 si el producto o la empresa no son de la organización o la empresa no es accesible; 22023 valores inválidos.';

revoke execute on function public.previsualizar_margen_minimo_precio_propio(uuid, uuid, text, numeric) from public, anon;
grant execute on function public.previsualizar_margen_minimo_precio_propio(uuid, uuid, text, numeric) to authenticated;

-- Vista previa masiva: suma `bajo_minimo` (misma firma que 20270228300200; `create or replace` conserva los grants, que se repiten).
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
  -- Mismo criterio que `aplicar_actualizacion_precios`: cambiar costos exige `rentabilidad` en EDICIÓN. Antes la vista previa
  -- lo permitía con solo lectura y después aplicar respondía 42501.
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
                    where f->>'error' is null and not (f->>'cambia')::boolean),
    'con_error', (select count(*) from jsonb_array_elements(v_filas) f where f->>'error' is not null),
    'bajo_minimo', v_bajo,
    'filas', v_filas
  );
end;
$$;

comment on function public.previsualizar_actualizacion_precios(text, jsonb) is
  'F-PRE-10: vista previa antes → después de una actualización masiva. Solo lee. El costo solo se devuelve con la sección Rentabilidad. MSF-1089: `bajo_minimo` cuenta los productos que cambian y quedarían bajo el margen mínimo en alguna empresa accesible (nulo sin Rentabilidad).';

revoke execute on function public.previsualizar_actualizacion_precios(text, jsonb) from public, anon;
grant execute on function public.previsualizar_actualizacion_precios(text, jsonb) to authenticated;
