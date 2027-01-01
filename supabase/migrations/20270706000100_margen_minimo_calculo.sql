-- MSF-1089 (F-PRE-31, épica MSF-1087): el cálculo del margen mínimo y el registro en Actividad (D13, D16, D18, D20).
-- Parte 2 de 5. Esquemas (Principio VII): todo es cálculo o registro → `private`; sin tablas ni columnas nuevas (los triggers se agregan a
-- tablas de `dominio` que ya existen).
--
-- Funciones (todas `security definer` con `search_path = ''`; ninguna ejecutable por `anon`):
--   private.margen_calculo(org, empresa, productos[], supuestos, regla)   NÚCLEO por conjuntos: una sola fórmula para un producto, para
--       muchos y para vistas previas con valores hipotéticos (`p_supuestos`: precio, costo, moneda y mínimo del producto; `p_regla`:
--       regla y mínimo de la empresa sin guardar). Filtra por `p_organizacion` en cada tabla; solo `service_role`.
--   private.evaluar_margen(org, producto, empresa)                       núcleo de un producto (D16a): valida que producto y empresa son
--       de la organización (si no, 0 filas); solo `service_role` (lo llama `recalcular_alertas_inicio`, que corre sin sesión).
--   private.margen_de_sesion(producto, empresa)                          D16b: organización de la sesión, compuerta `rentabilidad` ≥ lectura
--       y empresa entre las accesibles DENTRO de la función (sin eso, 0 filas); `grant` a `authenticated`.
--   private.margen_de_sesion_supuestos(empresa, productos[], supuestos, regla)   ídem con valores hipotéticos: lo usan las RPC de aviso
--       (`…000400`). `grant` a `authenticated`.
--   private.registrar_bajo_minimo_producto / private.registrar_bajo_minimo_lote y las funciones de trigger `private.margen_registrar_*`:
--       NO hay función de registro invocable (D16c): el evento lo escriben triggers de restricción `deferrable initially deferred`, sin
--       `grant`, que corren AL FINAL de la transacción con el estado completo (precio y costo ya nuevos).
--
-- Regla de dólar (D13): el costo y el precio se convierten con el MISMO dólar efectivo del producto en la empresa (el de su proveedor si el
-- producto está en USD y el proveedor trabaja en dólares; si no, el General según el alcance, `private.cotizacion_para`); un precio propio en
-- USD entra con ese dólar. Es la misma lógica de `private.precio_neto_empresa` / `private.a_pesos_producto` / `private.cotizacion_producto`
-- pero por conjuntos y sin depender de la sesión (un pgTAP compara el neto con `private.precio_neto_empresa`).
-- Sin costo, con costo 0 o sin mínimo efectivo NO se evalúa (0 filas). No resta comisión ni `costos_adicionales_canal` (límite declarado).
-- En modo conjunto (`p_productos` nulo) solo cuenta productos ACTIVOS; con una lista explícita evalúa los de la lista.
--
-- Trigger y marcas (D16c): solo escriben si la RPC marcó antes `set_config('margen.registrar', 'on', true)`; se omiten con `margen.lote = on`
-- (la edición masiva escribe su propio evento de lote). `margen.confirmo` solo es un dato del evento: NO decide nada. `margen.vez` (una por
-- llamada) acota el «sin duplicar por transacción» a la llamada de la RPC. Los caminos sin marca (importaciones, workers, dataset demo, SQL
-- directo) no registran nada: límite declarado. La condición `WHEN` se evalúa al producirse el cambio, así una importación masiva no encola
-- eventos diferidos. La función del trigger captura TODA excepción y emite un `raise warning`: un error diferido abortaría el `COMMIT` y
-- revertiría el guardado, que nunca debe rechazarse por el margen.
--
-- Migración aditiva. Reversión (migración posterior): `drop trigger if exists` de los ocho triggers `*_margen_alta` / `*_margen_cambio` (productos, producto_costos,
-- precios_propios_empresa y precios_empresa) y `drop function if exists` de las funciones `private.margen_registrar_*`,
-- `private.registrar_bajo_minimo_producto(uuid, uuid, uuid)`, `private.registrar_bajo_minimo_lote(uuid, uuid, uuid[])`,
-- `private.margen_de_sesion_supuestos(uuid, uuid[], jsonb, jsonb)`, `private.margen_de_sesion(uuid, uuid)`,
-- `private.evaluar_margen(uuid, uuid, uuid)` y `private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb)`; los eventos ya escritos quedan.

-- ============================================================================
-- Núcleo por conjuntos
-- ============================================================================

create or replace function private.margen_calculo(
  p_organizacion uuid,
  p_empresa uuid,
  p_productos uuid[] default null,
  p_supuestos jsonb default null,
  p_regla jsonb default null
)
returns table (
  producto_id uuid,
  minimo numeric,
  neto_ars numeric,
  costo_ars numeric,
  ganancia_pct numeric,
  bajo_minimo boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  with emp as (
    select e.id,
           e.organizacion_id,
           private.cotizacion_para(e.organizacion_id, e.id) as general,
           coalesce(p_regla ->> 'base', r.base, 'central') as base,
           coalesce((p_regla ->> 'ajuste_pct')::numeric, r.ajuste_pct, 0) as ajuste,
           coalesce(r.redondeo_pesos, 10) as redondeo,
           case when p_regla ? 'margen_minimo' then (p_regla ->> 'margen_minimo')::numeric else r.margen_minimo end as minimo_empresa
      from dominio.empresas e
      left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
     where e.id = p_empresa and e.organizacion_id = p_organizacion
  ),
  sup as (
    select s.producto_id, s.precio_lista, s.costo, s.moneda, s.cambiar_minimo, s.margen_minimo, s.pp_moneda, s.pp_importe
      from jsonb_to_recordset(coalesce(p_supuestos, '[]'::jsonb))
        as s(producto_id uuid, precio_lista numeric, costo numeric, moneda text, cambiar_minimo boolean, margen_minimo numeric,
             pp_moneda text, pp_importe numeric)
  ),
  fuente as (
    select p.id as producto_id,
           p.proveedor_id,
           coalesce(s.moneda, p.moneda) as moneda,
           coalesce(s.precio_lista, p.precio_lista) as precio_lista,
           coalesce(s.costo, k.costo) as costo,
           case when coalesce(s.cambiar_minimo, false) then s.margen_minimo else p.margen_minimo end as minimo_producto,
           s.pp_moneda as sup_pp_moneda,
           s.pp_importe as sup_pp_importe
      from dominio.productos p
      left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
      left join sup s on s.producto_id = p.id
     where p.organizacion_id = p_organizacion
       and ((p_productos is null and p.activo) or p.id = any (p_productos))
    union all
    -- Producto hipotético (alta): sin fila en `dominio.productos`; su dólar es el General.
    select null::uuid, null::uuid, s.moneda, s.precio_lista, s.costo,
           case when coalesce(s.cambiar_minimo, false) then s.margen_minimo else null end,
           s.pp_moneda, s.pp_importe
      from sup s
     where s.producto_id is null
  ),
  base as (
    select f.producto_id,
           coalesce(f.minimo_producto, emp.minimo_empresa) as minimo,
           f.moneda,
           f.precio_lista,
           f.costo,
           case when f.moneda = 'USD' then coalesce(dp.tasa, emp.general) else emp.general end as tasa,
           -- Precio propio propuesto (vista previa de `fijar_precio_propio`): si el supuesto lo trae, pisa al guardado.
           coalesce(f.sup_pp_moneda, pp.moneda) as pp_moneda,
           case when f.sup_pp_moneda is not null then f.sup_pp_importe else pp.importe end as pp_importe,
           emp.base,
           emp.ajuste,
           emp.redondeo
      from fuente f
      cross join emp
      left join lateral (
        select case a.dolar_modo when 'propio' then a.valor_propio when 'tipo' then t.valor end as tasa
          from dominio.proveedor_moneda_dolar a
          left join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id = a.organizacion_id
         where a.proveedor_id = f.proveedor_id
           and a.organizacion_id = p_organizacion
           and a.moneda_costo = 'USD'
           and a.dolar_modo in ('tipo', 'propio')
      ) dp on f.moneda = 'USD'
      left join dominio.precios_propios_empresa pp
        on pp.producto_id = f.producto_id and pp.empresa_id = emp.id and pp.organizacion_id = p_organizacion
     where coalesce(f.minimo_producto, emp.minimo_empresa) is not null
       and f.costo is not null and f.costo > 0
  ),
  neta as (
    select b.producto_id,
           b.minimo,
           b.costo,
           case when b.pp_moneda is not null
                then case b.pp_moneda when 'ARS' then b.pp_importe else round(b.pp_importe * b.tasa, 2) end
                else private.aplicar_regla_precio(private.a_pesos_con_tasa(b.precio_lista, b.moneda, b.tasa), b.base, b.ajuste, b.redondeo)
           end as neto,
           private.a_pesos_con_tasa(b.costo, b.moneda, b.tasa) as costo_ars
      from base b
  )
  select n.producto_id,
         n.minimo,
         n.neto,
         n.costo_ars,
         round((n.neto - n.costo_ars) / n.costo_ars * 100, 2),
         n.neto < round(n.costo_ars * (1 + n.minimo / 100), 2)
    from neta n
   where n.neto is not null and n.costo_ars is not null and n.costo_ars > 0;
$$;

comment on function private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb) is
  'MSF-1089 (D13/D16): margen mínimo por conjuntos. Una fila por producto evaluable (con costo > 0 y mínimo efectivo = coalesce(producto, empresa)): mínimo, neto sin IVA de la empresa, costo en pesos con el mismo dólar, ganancia sobre el costo y si queda bajo el mínimo (neto < round(costo × (1 + mínimo/100), 2)). Filtra por p_organizacion en cada tabla. p_supuestos (jsonb array: producto_id, precio_lista, costo, moneda, cambiar_minimo, margen_minimo y, opcionales, pp_moneda y pp_importe = precio propio propuesto de la empresa) y p_regla (base, ajuste_pct, margen_minimo) evalúan valores sin guardar; un supuesto sin producto_id es un alta. Sin p_productos evalúa los productos activos. Solo service_role.';

revoke execute on function private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb) from public, anon, authenticated;
grant execute on function private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb) to service_role;

-- ============================================================================
-- Núcleo de un producto (D16a) y consultas de sesión (D16b)
-- ============================================================================

create or replace function private.evaluar_margen(p_organizacion uuid, p_producto uuid, p_empresa uuid)
returns table (
  minimo numeric,
  neto_ars numeric,
  costo_ars numeric,
  ganancia_pct numeric,
  bajo_minimo boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  -- `margen_calculo` filtra producto y empresa por `p_organizacion`: uno ajeno o inexistente da 0 filas (no revela si existe).
  select m.minimo, m.neto_ars, m.costo_ars, m.ganancia_pct, m.bajo_minimo
    from private.margen_calculo(p_organizacion, p_empresa, array[p_producto]) m;
$$;

comment on function private.evaluar_margen(uuid, uuid, uuid) is
  'MSF-1089 (D16a): margen mínimo de un producto en una empresa de la organización indicada. Valida que producto y empresa son de p_organizacion (si no, 0 filas). 0 filas también sin costo, con costo 0 o sin mínimo. Solo service_role.';

revoke execute on function private.evaluar_margen(uuid, uuid, uuid) from public, anon, authenticated;
grant execute on function private.evaluar_margen(uuid, uuid, uuid) to service_role;

create or replace function private.margen_de_sesion(p_producto uuid, p_empresa uuid)
returns table (
  minimo numeric,
  neto_ars numeric,
  costo_ars numeric,
  ganancia_pct numeric,
  bajo_minimo boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  -- Compuerta DENTRO de la función (D19): sin `rentabilidad` no devuelve nada; la empresa debe estar entre las accesibles (SR-006).
  if v_organizacion is null
     or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion')
     or p_empresa is null
     or p_empresa not in (select private.empresas_accesibles()) then
    return;
  end if;
  return query
    select m.minimo, m.neto_ars, m.costo_ars, m.ganancia_pct, m.bajo_minimo
      from private.margen_calculo(v_organizacion, p_empresa, array[p_producto]) m;
end;
$$;

comment on function private.margen_de_sesion(uuid, uuid) is
  'MSF-1089 (D16b): margen mínimo de un producto con la organización de la sesión. Exige rentabilidad ≥ lectura y que la empresa esté entre las accesibles de la persona; si no, 0 filas. Es lo que usan las RPC y vistas security invoker.';

revoke execute on function private.margen_de_sesion(uuid, uuid) from public, anon;
grant execute on function private.margen_de_sesion(uuid, uuid) to authenticated;

create or replace function private.margen_de_sesion_supuestos(
  p_empresa uuid,
  p_productos uuid[] default null,
  p_supuestos jsonb default null,
  p_regla jsonb default null
)
returns table (
  producto_id uuid,
  minimo numeric,
  neto_ars numeric,
  costo_ars numeric,
  ganancia_pct numeric,
  bajo_minimo boolean
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  if v_organizacion is null
     or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion')
     or p_empresa is null
     or p_empresa not in (select private.empresas_accesibles()) then
    return;
  end if;
  return query
    select m.producto_id, m.minimo, m.neto_ars, m.costo_ars, m.ganancia_pct, m.bajo_minimo
      from private.margen_calculo(v_organizacion, p_empresa, p_productos, p_supuestos, p_regla) m;
end;
$$;

comment on function private.margen_de_sesion_supuestos(uuid, uuid[], jsonb, jsonb) is
  'MSF-1089 (D27): igual que margen_de_sesion pero por conjuntos y con valores sin guardar (supuestos del producto y regla de la empresa). Mismas compuertas dentro: rentabilidad ≥ lectura y empresa accesible.';

revoke execute on function private.margen_de_sesion_supuestos(uuid, uuid[], jsonb, jsonb) from public, anon;
grant execute on function private.margen_de_sesion_supuestos(uuid, uuid[], jsonb, jsonb) to authenticated;

-- ============================================================================
-- Registro en Actividad (D16c, D20): solo por trigger diferido, sin importes
-- ============================================================================

create or replace function private.registrar_bajo_minimo_producto(p_organizacion uuid, p_producto uuid, p_empresa uuid default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_confirmo boolean := coalesce(current_setting('margen.confirmo', true), '') = 'on';
  v_vez text := coalesce(current_setting('margen.vez', true), '');
  v_nombre text;
  v_fila record;
  v_marca text;
begin
  if v_actor is null then
    return;
  end if;
  select p.nombre into v_nombre
    from dominio.productos p
   where p.id = p_producto and p.organizacion_id = p_organizacion;
  if not found then
    return;
  end if;

  for v_fila in
    select e.id, e.nombre, m.minimo
      from dominio.empresas e
      cross join lateral private.evaluar_margen(p_organizacion, p_producto, e.id) m
     where e.organizacion_id = p_organizacion
       and e.activa
       and (p_empresa is null or e.id = p_empresa)
       and m.bajo_minimo
     order by e.nombre, e.id
  loop
    -- Sin duplicar dentro de la misma llamada: dos triggers (precio y costo) del mismo producto y empresa dejan un solo evento.
    v_marca := 'margen.h' || md5(v_vez || ':p:' || p_producto::text || ':' || v_fila.id::text);
    if coalesce(current_setting(v_marca, true), '') = 'on' then
      continue;
    end if;
    perform set_config(v_marca, 'on', true);
    perform private.insertar_actividad(
      p_organizacion, v_actor, 'producto.precio_bajo_minimo',
      format('%s quedó bajo el margen mínimo de %s (mínimo %s %%; %s)',
        v_nombre, v_fila.nombre, replace(trim_scale(v_fila.minimo)::text, '.', ','),
        case when v_confirmo then 'la persona confirmó el aviso' else 'sin confirmar el aviso' end),
      v_fila.id
    );
  end loop;
end;
$$;

comment on function private.registrar_bajo_minimo_producto(uuid, uuid, uuid) is
  'MSF-1089 (D20): deja un evento producto.precio_bajo_minimo por cada empresa activa donde el producto queda bajo el mínimo (o solo p_empresa). Sin precio, costo ni ganancia. La llaman únicamente los triggers diferidos; sin grant.';

revoke execute on function private.registrar_bajo_minimo_producto(uuid, uuid, uuid) from public, anon, authenticated;

create or replace function private.registrar_bajo_minimo_lote(p_organizacion uuid, p_empresa uuid default null, p_productos uuid[] default null)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_confirmo boolean := coalesce(current_setting('margen.confirmo', true), '') = 'on';
  v_vez text := coalesce(current_setting('margen.vez', true), '');
  v_fila record;
  v_cantidad bigint;
  v_marca text;
begin
  if v_actor is null then
    return;
  end if;
  for v_fila in
    select e.id, e.nombre
      from dominio.empresas e
     where e.organizacion_id = p_organizacion
       and e.activa
       and (p_empresa is null or e.id = p_empresa)
     order by e.nombre, e.id
  loop
    -- Una consulta por empresa, por conjuntos (no una llamada al núcleo por producto).
    select count(*) into v_cantidad
      from private.margen_calculo(p_organizacion, v_fila.id, p_productos) m
     where m.bajo_minimo;
    if v_cantidad = 0 then
      continue;
    end if;
    v_marca := 'margen.h' || md5(v_vez || ':l:' || v_fila.id::text);
    if coalesce(current_setting(v_marca, true), '') = 'on' then
      continue;
    end if;
    perform set_config(v_marca, 'on', true);
    perform private.insertar_actividad(
      p_organizacion, v_actor, 'precios.bajo_minimo_lote',
      format('%s %s bajo el margen mínimo de %s (%s)',
        v_cantidad,
        case when v_cantidad = 1 then 'producto quedó' else 'productos quedaron' end,
        v_fila.nombre,
        case when v_confirmo then 'la persona confirmó el aviso' else 'sin confirmar el aviso' end),
      v_fila.id
    );
  end loop;
end;
$$;

comment on function private.registrar_bajo_minimo_lote(uuid, uuid, uuid[]) is
  'MSF-1089 (D20): deja un evento precios.bajo_minimo_lote por empresa activa con la cantidad de productos bajo el mínimo (de p_productos, o todos los activos si es nulo). Solo empresa y cantidad. La llaman el trigger de precios_empresa y la edición masiva; sin grant.';

revoke execute on function private.registrar_bajo_minimo_lote(uuid, uuid, uuid[]) from public, anon, authenticated;

-- ============================================================================
-- Funciones de trigger (capturan toda excepción: el guardado nunca se rechaza por el margen)
-- ============================================================================

create or replace function private.margen_registrar_producto()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('margen.registrar', true), '') <> 'on' or coalesce(current_setting('margen.lote', true), '') = 'on' then
    return null;
  end if;
  begin
    perform private.registrar_bajo_minimo_producto(new.organizacion_id, new.id);
  exception when others then
    raise warning 'No se pudo registrar el margen mínimo del producto %: % (%)', new.id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;

create or replace function private.margen_registrar_costo()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('margen.registrar', true), '') <> 'on' or coalesce(current_setting('margen.lote', true), '') = 'on' then
    return null;
  end if;
  begin
    perform private.registrar_bajo_minimo_producto(new.organizacion_id, new.producto_id);
  exception when others then
    raise warning 'No se pudo registrar el margen mínimo del producto %: % (%)', new.producto_id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;

create or replace function private.margen_registrar_precio_propio()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('margen.registrar', true), '') <> 'on' or coalesce(current_setting('margen.lote', true), '') = 'on' then
    return null;
  end if;
  begin
    perform private.registrar_bajo_minimo_producto(new.organizacion_id, new.producto_id, new.empresa_id);
  exception when others then
    raise warning 'No se pudo registrar el margen mínimo del producto %: % (%)', new.producto_id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;

create or replace function private.margen_registrar_regla()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if coalesce(current_setting('margen.registrar', true), '') <> 'on' or coalesce(current_setting('margen.lote', true), '') = 'on' then
    return null;
  end if;
  begin
    perform private.registrar_bajo_minimo_lote(new.organizacion_id, new.empresa_id);
  exception when others then
    raise warning 'No se pudo registrar el margen mínimo de la empresa %: % (%)', new.empresa_id, sqlerrm, sqlstate;
  end;
  return null;
end;
$$;

revoke execute on function private.margen_registrar_producto() from public, anon, authenticated;
revoke execute on function private.margen_registrar_costo() from public, anon, authenticated;
revoke execute on function private.margen_registrar_precio_propio() from public, anon, authenticated;
revoke execute on function private.margen_registrar_regla() from public, anon, authenticated;

-- ============================================================================
-- Triggers de restricción diferidos (D16c). La condición WHEN corta en origen: sin la marca de una RPC no se encola nada.
-- ============================================================================

drop trigger if exists productos_margen_alta on dominio.productos;
create constraint trigger productos_margen_alta
  after insert on dominio.productos
  deferrable initially deferred
  for each row
  when (current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on')
  execute function private.margen_registrar_producto();

drop trigger if exists productos_margen_cambio on dominio.productos;
create constraint trigger productos_margen_cambio
  after update of precio_lista, moneda, margen_minimo on dominio.productos
  deferrable initially deferred
  for each row
  when (
    current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on'
    and (old.precio_lista is distinct from new.precio_lista or old.moneda is distinct from new.moneda
         or old.margen_minimo is distinct from new.margen_minimo)
  )
  execute function private.margen_registrar_producto();

drop trigger if exists producto_costos_margen_alta on dominio.producto_costos;
create constraint trigger producto_costos_margen_alta
  after insert on dominio.producto_costos
  deferrable initially deferred
  for each row
  when (current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on')
  execute function private.margen_registrar_costo();

drop trigger if exists producto_costos_margen_cambio on dominio.producto_costos;
create constraint trigger producto_costos_margen_cambio
  after update of costo on dominio.producto_costos
  deferrable initially deferred
  for each row
  when (
    current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on'
    and old.costo is distinct from new.costo
  )
  execute function private.margen_registrar_costo();

drop trigger if exists precios_propios_margen_alta on dominio.precios_propios_empresa;
create constraint trigger precios_propios_margen_alta
  after insert on dominio.precios_propios_empresa
  deferrable initially deferred
  for each row
  when (current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on')
  execute function private.margen_registrar_precio_propio();

drop trigger if exists precios_propios_margen_cambio on dominio.precios_propios_empresa;
create constraint trigger precios_propios_margen_cambio
  after update of moneda, importe on dominio.precios_propios_empresa
  deferrable initially deferred
  for each row
  when (
    current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on'
    and (old.moneda is distinct from new.moneda or old.importe is distinct from new.importe)
  )
  execute function private.margen_registrar_precio_propio();

drop trigger if exists precios_empresa_margen_alta on dominio.precios_empresa;
create constraint trigger precios_empresa_margen_alta
  after insert on dominio.precios_empresa
  deferrable initially deferred
  for each row
  when (
    current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on'
    and (new.margen_minimo is not null or new.base <> 'central' or new.ajuste_pct <> 0)
  )
  execute function private.margen_registrar_regla();

drop trigger if exists precios_empresa_margen_cambio on dominio.precios_empresa;
create constraint trigger precios_empresa_margen_cambio
  after update of base, ajuste_pct, redondeo_pesos, margen_minimo on dominio.precios_empresa
  deferrable initially deferred
  for each row
  when (
    current_setting('margen.registrar', true) = 'on' and current_setting('margen.lote', true) is distinct from 'on'
    and (old.base is distinct from new.base or old.ajuste_pct is distinct from new.ajuste_pct
         or old.redondeo_pesos is distinct from new.redondeo_pesos or old.margen_minimo is distinct from new.margen_minimo)
  )
  execute function private.margen_registrar_regla();
