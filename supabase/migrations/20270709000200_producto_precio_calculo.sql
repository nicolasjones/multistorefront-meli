-- MSF-1074 · F-PRE-19 · Precio calculado desde costo y margen: parámetros por producto y cálculo único.
--
-- Esquemas (Principio VII): `dominio.producto_precio_calculo` es dato de negocio (`dominio`); las funciones de cálculo viven en `private`
-- (no guardan datos) y ninguna se ejecuta por `authenticated`: solo las RPC públicas ya autorizadas (migración 20270709000400) las invocan.
-- Excepción declarada: `private.producto_es_calculado(uuid)` (lo llama el trigger invariante como `authenticated`; devuelve un booleano y
-- `private` no está expuesto por la API).
--
-- Migración aditiva. Reversión (antes de quitar las tablas): `drop trigger productos_invariante_precio_calculado on dominio.productos;`,
-- `drop function private.guardar_invariante_precio_calculado(), private.producto_es_calculado(uuid), private.calcular_precio_producto(uuid,uuid,jsonb),
-- private.param_numerico(jsonb,text,numeric), private.dolar_efectivo_proveedor(uuid,uuid), private.margen_efectivo(uuid,uuid,numeric);`,
-- `delete from private.exportacion_total_columnas where tabla = 'producto_precio_calculo'; drop table dominio.producto_precio_calculo;`.
-- Los productos calculados conservan su último `precio_lista` y quedan «a mano» de hecho.

create table if not exists dominio.producto_precio_calculo (
  producto_id uuid primary key,
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  modo text not null default 'mano' check (modo in ('calculado', 'mano')),
  descuento_compra_pct numeric(5,2) not null default 0
    check (descuento_compra_pct >= 0 and descuento_compra_pct < 100),
  gastos_adicionales numeric(14,2) not null default 0
    check (gastos_adicionales >= 0 and gastos_adicionales <= 99999999999999.99),
  margen_pct numeric(7,2) check (margen_pct >= 0 and margen_pct <= 1000),
  costo_usado numeric(14,2) check (costo_usado >= 0 and costo_usado <= 99999999999999.99),
  dolar_usado numeric check (dolar_usado > 0 and dolar_usado < 99999999999),
  margen_usado numeric(7,2) check (margen_usado >= 0 and margen_usado <= 1000),
  precio_calculado numeric(14,2) check (precio_calculado > 0 and precio_calculado <= 99999999999999.99),
  calculado_en timestamptz,
  updated_at timestamptz not null default now(),
  foreign key (producto_id, organizacion_id) references dominio.productos (id, organizacion_id) on delete cascade
);
comment on table dominio.producto_precio_calculo is
  'MSF-1074: modo (calculado o mano), descuento de compra, gastos, margen propio y snapshot del último cálculo de cada producto. Sin fila = a mano.';

create index if not exists producto_precio_calculo_org_idx on dominio.producto_precio_calculo (organizacion_id);
create index if not exists producto_precio_calculo_producto_org_idx on dominio.producto_precio_calculo (producto_id, organizacion_id);
create index if not exists producto_precio_calculo_calculados_idx
  on dominio.producto_precio_calculo (organizacion_id) where modo = 'calculado';

alter table dominio.producto_precio_calculo enable row level security;
create policy producto_precio_calculo_select on dominio.producto_precio_calculo
  for select to authenticated
  using (organizacion_id = (select private.organizacion_id())
         and (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion'));
revoke all on dominio.producto_precio_calculo from public, anon, authenticated;
grant select on dominio.producto_precio_calculo to authenticated;
grant select, insert, update, delete on dominio.producto_precio_calculo to service_role;

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', 'producto_precio_calculo', c, true, null
  from unnest(array['producto_id', 'organizacion_id', 'modo', 'descuento_compra_pct', 'gastos_adicionales', 'margen_pct', 'costo_usado',
                    'dolar_usado', 'margen_usado', 'precio_calculado', 'calculado_en', 'updated_at']) c
on conflict do nothing;

-- Lee un número de un jsonb de parámetros: ausente = valor por defecto; null = null; cualquier otro tipo o no finito = 22023.
create function private.param_numerico(p_params jsonb, p_clave text, p_defecto numeric)
returns numeric
language plpgsql immutable
set search_path = ''
as $$
declare
  v numeric;
begin
  if not (p_params ? p_clave) then
    return p_defecto;
  end if;
  case jsonb_typeof(p_params -> p_clave)
    when 'null' then return null;
    when 'number' then
      v := (p_params ->> p_clave)::numeric;
      if v = 'NaN'::numeric or v in ('Infinity'::numeric, '-Infinity'::numeric) then
        raise exception 'El valor de % no es válido', p_clave using errcode = '22023';
      end if;
      return v;
    else
      raise exception 'El valor de % debe ser un número', p_clave using errcode = '22023';
  end case;
end;
$$;

-- Dólar efectivo de un proveedor (MSF-1070): el propio o el tipo que tiene asignado; si no, la cotización general de la organización.
create function private.dolar_efectivo_proveedor(p_org uuid, p_proveedor uuid)
returns numeric
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_tasa numeric;
begin
  if p_proveedor is not null then
    select case a.dolar_modo when 'propio' then a.valor_propio when 'tipo' then t.valor end
      into v_tasa
      from dominio.proveedor_moneda_dolar a
      left join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id = a.organizacion_id
     where a.proveedor_id = p_proveedor and a.organizacion_id = p_org
       and a.moneda_costo = 'USD' and a.dolar_modo in ('tipo', 'propio');
  end if;
  return coalesce(v_tasa, private.cotizacion_para(p_org, null));
end;
$$;

-- Margen efectivo (R2): el del producto; si no, el de la categoría más cercana con margen subiendo hasta la raíz (hasta tres niveles).
create function private.margen_efectivo(p_org uuid, p_categoria uuid, p_margen_producto numeric)
returns table (margen numeric, origen text, categoria_id uuid, categoria_nombre text, heredado boolean)
language plpgsql stable security definer
set search_path = ''
as $$
begin
  if p_margen_producto is not null then
    return query select p_margen_producto, 'producto'::text, null::uuid, null::text, false;
    return;
  end if;
  return query
    with recursive anc(id, padre_id, nivel) as (
      select c.id, c.padre_id, 1 from dominio.categorias c where c.id = p_categoria and c.organizacion_id = p_org
      union all
      select c.id, c.padre_id, a.nivel + 1
        from anc a join dominio.categorias c on c.id = a.padre_id and c.organizacion_id = p_org
       where a.nivel < 3
    )
    select m.margen_pct, 'categoria'::text, c.id, c.nombre, (c.id is distinct from p_categoria)
      from anc a
      join dominio.categoria_margenes m on m.categoria_id = a.id and m.organizacion_id = p_org
      join dominio.categorias c on c.id = a.id and c.organizacion_id = p_org
     order by a.nivel
     limit 1;
end;
$$;

-- El ÚNICO cálculo del precio (R1). Los parámetros explícitos (`p_params`) pisan los guardados; sin producto (alta) todo sale de `p_params`.
-- Devuelve jsonb: calculable, motivo, precio (en la moneda del producto), precio_pesos, moneda, costo, dolar, descuento, gastos, margen y su origen.
create function private.calcular_precio_producto(p_org uuid, p_producto uuid, p_params jsonb default '{}'::jsonb)
returns jsonb
language plpgsql stable security definer
set search_path = ''
as $$
declare
  v_prod dominio.productos;
  v_calc dominio.producto_precio_calculo;
  v_costo numeric;
  v_moneda text;
  v_prov uuid;
  v_cat uuid;
  v_desc numeric;
  v_gastos numeric;
  v_margen_prop numeric;
  v_m record;
  v_dolar numeric;
  v_pesos numeric;
  v_precio numeric;
  v_base jsonb;
begin
  p_params := coalesce(p_params, '{}'::jsonb);
  if jsonb_typeof(p_params) <> 'object' then
    raise exception 'Los parámetros del cálculo no son válidos' using errcode = '22023';
  end if;
  if p_producto is not null then
    select * into v_prod from dominio.productos where id = p_producto and organizacion_id = p_org;
    if not found then
      return jsonb_build_object('calculable', false, 'motivo', 'El producto no existe');
    end if;
    select * into v_calc from dominio.producto_precio_calculo where producto_id = p_producto and organizacion_id = p_org;
    select c.costo into v_costo from dominio.producto_costos c where c.producto_id = p_producto and c.organizacion_id = p_org;
  end if;

  v_costo := private.param_numerico(p_params, 'costo', v_costo);
  v_moneda := coalesce(nullif(p_params ->> 'moneda', ''), v_prod.moneda, 'USD');
  v_prov := case when p_params ? 'proveedor_id' then nullif(p_params ->> 'proveedor_id', '')::uuid else v_prod.proveedor_id end;
  v_cat := case when p_params ? 'categoria_id' then nullif(p_params ->> 'categoria_id', '')::uuid else v_prod.categoria_id end;
  v_desc := coalesce(private.param_numerico(p_params, 'descuento_compra_pct', v_calc.descuento_compra_pct), 0);
  v_gastos := coalesce(private.param_numerico(p_params, 'gastos_adicionales', v_calc.gastos_adicionales), 0);
  v_margen_prop := private.param_numerico(p_params, 'margen_pct', v_calc.margen_pct);

  v_base := jsonb_build_object('moneda', v_moneda, 'costo', v_costo, 'descuento', v_desc, 'gastos', v_gastos);

  if v_moneda not in ('USD', 'ARS') then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'La moneda debe ser USD o ARS');
  end if;
  if v_costo is null then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'Cargá el costo del producto');
  end if;
  if v_costo < 0 or v_costo > 99999999999999.99 then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'El costo debe ser 0 o más y caber en el importe máximo');
  end if;
  if v_desc < 0 or v_desc >= 100 then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'El descuento de compra debe ser de 0 a menos de 100');
  end if;
  if v_gastos < 0 or v_gastos > 99999999999999.99 then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'Los gastos adicionales deben ser 0 o más');
  end if;
  if v_margen_prop is not null and (v_margen_prop < 0 or v_margen_prop > 1000) then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'El margen debe estar entre 0 y 1000');
  end if;

  select * into v_m from private.margen_efectivo(p_org, v_cat, v_margen_prop);
  if v_m.margen is null then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'Cargá un margen en el producto o en su categoría');
  end if;
  v_base := v_base || jsonb_build_object('margen', v_m.margen, 'margen_origen', v_m.origen, 'margen_categoria_id', v_m.categoria_id,
                                         'margen_categoria_nombre', v_m.categoria_nombre, 'margen_heredado', v_m.heredado);

  if v_moneda = 'USD' then
    v_dolar := private.dolar_efectivo_proveedor(p_org, v_prov);
    if v_dolar is null or v_dolar <= 0 then
      return v_base || jsonb_build_object('calculable', false, 'motivo', 'No hay cotización del dólar para calcular');
    end if;
  else
    v_dolar := 1;
  end if;
  v_base := v_base || jsonb_build_object('dolar', case when v_moneda = 'USD' then v_dolar end);

  -- R1: (costo × dólar × (1 − descuento) + gastos) × (1 + margen); se guarda en la moneda del producto.
  begin
    v_pesos := round((v_costo * v_dolar * (1 - v_desc / 100) + v_gastos) * (1 + v_m.margen / 100), 2);
    v_precio := round(v_pesos / v_dolar, 2);
  exception when numeric_value_out_of_range then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'El precio resultante es demasiado grande');
  end;
  if v_precio <= 0 or v_precio > 99999999999999.99 then
    return v_base || jsonb_build_object('calculable', false, 'motivo', 'El precio resultante tiene que ser mayor que cero');
  end if;
  return v_base || jsonb_build_object('calculable', true, 'motivo', null, 'precio', v_precio, 'precio_pesos', round(v_precio * v_dolar, 2));
end;
$$;

revoke execute on function private.param_numerico(jsonb, text, numeric) from public, anon, authenticated;
revoke execute on function private.dolar_efectivo_proveedor(uuid, uuid) from public, anon, authenticated;
revoke execute on function private.margen_efectivo(uuid, uuid, numeric) from public, anon, authenticated;
revoke execute on function private.calcular_precio_producto(uuid, uuid, jsonb) from public, anon, authenticated;
-- El disparador invariante referencia esta función: service_role la ejecuta como el resto de los helpers evaluados por disparadores.
grant execute on function private.calcular_precio_producto(uuid, uuid, jsonb) to service_role;

-- Invariante (R7): en un producto calculado `precio_lista` y `moneda` solo los escribe el cálculo. La marca `precios.calculando` es un GUC
-- (cualquier sesión puede fijarla): no es la barrera. El trigger exige además que quien escribe sea el dueño de las funciones `definer`
-- del cálculo (no `authenticated`, `anon` ni `service_role`).
create function private.producto_es_calculado(p_producto uuid)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  select exists (select 1 from dominio.producto_precio_calculo c where c.producto_id = p_producto and c.modo = 'calculado'
    and ((private.organizacion_id() is null and coalesce(current_setting('role', true), '') not in ('authenticated', 'anon'))
         or c.organizacion_id = private.organizacion_id()));
$$;
revoke execute on function private.producto_es_calculado(uuid) from public, anon;
grant execute on function private.producto_es_calculado(uuid) to authenticated, service_role;

create function private.guardar_invariante_precio_calculado()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.precio_lista is distinct from old.precio_lista or new.moneda is distinct from old.moneda)
     and private.producto_es_calculado(new.id)
     and not (
       coalesce(current_setting('precios.calculando', true), '') = 'on'
       and current_user = (select pg_get_userbyid(p.proowner) from pg_catalog.pg_proc p
                            where p.oid = 'private.calcular_precio_producto(uuid,uuid,jsonb)'::regprocedure)
     ) then
    raise exception 'El precio de este producto no se puede editar desde acá' using errcode = '22023';
  end if;
  return new;
end;
$$;
revoke execute on function private.guardar_invariante_precio_calculado() from public, anon, authenticated;

create trigger productos_invariante_precio_calculado
  before update of precio_lista, moneda on dominio.productos
  for each row execute function private.guardar_invariante_precio_calculado();
