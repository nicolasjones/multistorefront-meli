-- F-PRE-27 (MSF-1134, épica MSF-1132, spec descuentos-por-cantidad), conversión de los precios fijos x5/x10/x50 a escalas por cantidad (D9, D10).
-- Mismo despliegue que 20270619000400 (motor): el motor ya no lee `producto_precios_escala`, así que esta migración pasa cada precio fijo cargado a una
-- escala PROPIA del producto (Pack 5 u., Caja 10 u., Bulto 50 u.) con `descuento_pct = (1 − precio_fijo / precio_de_lista) × 100`.
--
-- Garantías (RF-PRE-27-5, RF-DQ-5):
--   · Verificación contra la cadena del motor, por producto y por tienda (empresa): el neto de la escala nueva (lista × (1 − %) → pesos → regla de la
--     tienda) debe ser IGUAL, al centavo, al neto que daba el precio fijo (precio fijo → pesos → regla de la tienda). Lo que no coincide NO se convierte.
--   · No convertible: sin precio de lista, precio fijo mayor o igual que la lista o cero, neto que no coincide, nombre Pack/Caja/Bulto ocupado por otras
--     unidades, o unidades repetidas en el producto. No se aborta (no se bloquea un despliegue con datos reales): se informa con `raise notice` y en el
--     resumen de Actividad; esos precios quedan solo en la tabla heredada, que el motor no lee: ESE cliente pasa a pagar el precio normal, o sea MÁS que con
--     el precio fijo (la conversión es lo único que lo evita). Por eso `private.escalas_no_convertibles()` es un PASO OBLIGATORIO antes de desplegar
--     en cada entorno: lista producto por producto qué precios fijos se pierden y permite corregirlos antes (spec, plan y docs/precios.md).
--   · La tabla heredada NO se borra (migraciones aditivas): queda congelada. Su borrado es una migración posterior.
--   · Un concepto de la organización con las mismas unidades se REUTILIZA; si no hay, se crea con el nombre de partida y % general 0. Como todos los valores
--     convertidos son propios, el general no cambia ningún precio.
--
-- «Debajo del costo»: los costos viven por proveedor y moneda (ficha del producto); esta migración no los consulta. La verificación previa por entorno
-- (`private.escalas_no_convertibles()`) lista lo que no se convertiría; el cruce con el costo queda como seguimiento.
--
-- Esquemas (Principio VII): sin tablas nuevas; funciones en `private` (sin `execute` para la API) y la RPC pública que ya existía.
-- Cuerpo de partida de `public.guardar_precios_escala`: 20270507420000 (misma firma; pasa de invoker a definer con los mismos permisos explícitos,
-- porque ahora escribe en tablas sin privilegio de escritura para `authenticated`; sigue sin `execute` para `anon`).
--
-- Migración aditiva en datos. Reversión (migración posterior): restaurar el cuerpo de 20270507420000 y `drop function` de las tres funciones nuevas;
-- las escalas convertidas son datos del producto y se conservan.

-- ============================================================================
-- 1. Neto de un precio fijo: `private.neto_precio_fijo` se define en 20270619000400 (la cadena única que comparte con `private.neto_escala`)
-- ============================================================================

-- ============================================================================
-- 2. Evaluación (sin escribir) de convertir un precio fijo a una escala
-- ============================================================================
create or replace function private.evaluar_conversion_escala(p_producto uuid, p_unidades integer, p_precio numeric)
returns table (r_ok boolean, r_motivo text, r_pct numeric, r_concepto uuid, r_nombre text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_lista numeric;
  v_pct numeric;
  v_nombre text;
  v_nombre_existente text;
  v_concepto uuid;
  v_empresa uuid;
  v_viejo numeric;
  v_nuevo numeric;
begin
  select p.organizacion_id, p.precio_lista into v_org, v_lista from dominio.productos p where p.id = p_producto;
  if v_org is null then
    return query select false, 'producto_inexistente', null::numeric, null::uuid, null::text;
    return;
  end if;
  v_nombre := case p_unidades when 5 then 'Pack' when 10 then 'Caja' when 50 then 'Bulto' end;
  if v_nombre is null then
    return query select false, 'unidades_no_estandar', null::numeric, null::uuid, null::text;
    return;
  end if;
  if v_lista is null or v_lista <= 0 then
    return query select false, 'sin_precio_de_lista', null::numeric, null::uuid, v_nombre;
    return;
  end if;
  if p_precio is null or p_precio <= 0 then
    return query select false, 'precio_fijo_en_cero', null::numeric, null::uuid, v_nombre;
    return;
  end if;
  if p_precio >= v_lista then
    return query select false, 'precio_fijo_no_menor_que_la_lista', null::numeric, null::uuid, v_nombre;
    return;
  end if;
  v_pct := round((1 - p_precio / v_lista) * 100, 9);
  if v_pct < 0 or v_pct >= 100 then
    return query select false, 'descuento_fuera_de_rango', null::numeric, null::uuid, v_nombre;
    return;
  end if;

  -- Verificación contra el motor, por tienda del producto: el neto nuevo debe ser igual al viejo al centavo (y no bajar de $ 0,01).
  -- Tiendas del producto; si todavía no está en ninguna (p. ej. un alta que asigna las tiendas después), se verifica contra todas las de la organización.
  for v_empresa in
    select e.id
      from dominio.empresas e
     where e.organizacion_id = v_org
       and (exists (select 1 from dominio.producto_empresa pe where pe.producto_id = p_producto and pe.empresa_id = e.id and pe.organizacion_id = v_org)
            or not exists (select 1 from dominio.producto_empresa pe2 where pe2.producto_id = p_producto and pe2.organizacion_id = v_org))
     order by e.id
  loop
    v_viejo := round(private.neto_precio_fijo(p_producto, v_empresa, p_precio), 2);
    v_nuevo := round(private.neto_escala(p_producto, v_empresa, v_pct), 2);
    if v_viejo is distinct from v_nuevo or (v_nuevo is not null and v_nuevo < 0.01) then
      return query select false, 'el_neto_no_coincide', v_pct, null::uuid, v_nombre;
      return;
    end if;
  end loop;

  -- Concepto: el de la organización con esas unidades; si no hay, se propone el de partida salvo que el nombre esté tomado con otras unidades.
  select c.id, c.nombre into v_concepto, v_nombre_existente
    from dominio.conceptos_escala c
   where c.organizacion_id = v_org and c.unidades = p_unidades
   order by (c.nombre_normalizado = lower(btrim(v_nombre))) desc, c.created_at, c.id
   limit 1;
  if v_concepto is null and exists (
       select 1 from dominio.conceptos_escala c where c.organizacion_id = v_org and c.nombre_normalizado = lower(btrim(v_nombre))) then
    return query select false, 'nombre_ocupado_con_otras_unidades', v_pct, null::uuid, v_nombre;
    return;
  end if;

  return query select true, 'ok', v_pct, v_concepto, coalesce(v_nombre_existente, v_nombre);
end;
$$;

revoke execute on function private.evaluar_conversion_escala(uuid, integer, numeric) from public, anon, authenticated, service_role;

-- ============================================================================
-- 3. Conversión de un precio fijo (escribe la escala propia del producto)
-- ============================================================================
create or replace function private.convertir_precio_escala(p_producto uuid, p_unidades integer, p_precio numeric, p_crear_concepto boolean)
returns table (r_ok boolean, r_motivo text)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ev record;
  v_org uuid;
  v_concepto uuid;
  v_filas integer;
begin
  select * into v_ev from private.evaluar_conversion_escala(p_producto, p_unidades, p_precio);
  if not v_ev.r_ok then
    return query select false, v_ev.r_motivo;
    return;
  end if;
  select p.organizacion_id into v_org from dominio.productos p where p.id = p_producto;

  v_concepto := v_ev.r_concepto;
  if v_concepto is null and not p_crear_concepto then
    return query select false, 'no_hay_concepto_con_esas_unidades';
    return;
  end if;

  -- Concepto y escala en un solo subbloque: si la escala no entra, el concepto recién creado se deshace con ella (sin huérfanos).
  begin
    if v_concepto is null then
      insert into dominio.conceptos_escala (organizacion_id, nombre, unidades, descuento_pct)
      values (v_org, v_ev.r_nombre, p_unidades, 0)
      on conflict (organizacion_id, nombre_normalizado) do nothing
      returning id into v_concepto;
      if v_concepto is null then
        -- Otra sesión lo creó en paralelo: se reutiliza si tiene esas unidades.
        select c.id into v_concepto from dominio.conceptos_escala c
         where c.organizacion_id = v_org and c.unidades = p_unidades order by c.created_at, c.id limit 1;
        if v_concepto is null then
          return query select false, 'nombre_ocupado_con_otras_unidades';
          return;
        end if;
      end if;
    end if;

    insert into dominio.producto_escalas as pe (producto_id, concepto_id, organizacion_id, unidades, descuento_pct)
    values (p_producto, v_concepto, v_org, null, v_ev.r_pct)
    on conflict (producto_id, concepto_id) do update
      set unidades = null, descuento_pct = excluded.descuento_pct, updated_at = now()
      where pe.unidades is not null or pe.descuento_pct is distinct from excluded.descuento_pct;
    get diagnostics v_filas = row_count;
  exception when unique_violation then
    return query select false, 'unidades_repetidas_en_el_producto';
    return;
  end;
  -- Idempotente: si la escala ya estaba como se pedía no cambió nada (el llamador no deja un evento de Actividad).
  return query select true, case when v_filas = 0 then 'sin_cambios' else 'ok' end;
end;
$$;

revoke execute on function private.convertir_precio_escala(uuid, integer, numeric, boolean) from public, anon, authenticated, service_role;

-- ============================================================================
-- 4. Verificación previa por entorno: qué precios fijos NO se convertirían
-- ============================================================================
create or replace function private.escalas_no_convertibles()
returns table (organizacion_id uuid, producto_id uuid, sku text, escala text, precio_fijo numeric, precio_lista numeric, motivo text)
language sql
stable
security definer
set search_path = ''
as $$
  select s.organizacion_id, s.producto_id, p.sku, s.escala, s.precio, p.precio_lista, ev.r_motivo
    from dominio.producto_precios_escala s
    join dominio.productos p on p.id = s.producto_id and p.organizacion_id = s.organizacion_id
    cross join lateral private.evaluar_conversion_escala(
      s.producto_id, case s.escala when 'x5' then 5 when 'x10' then 10 when 'x50' then 50 end, s.precio) ev
   where s.precio is not null and not ev.r_ok
   order by s.organizacion_id, p.sku, s.escala;
$$;

revoke execute on function private.escalas_no_convertibles() from public, anon, authenticated, service_role;

comment on function private.escalas_no_convertibles() is
  'F-PRE-27: lista, sin escribir, los precios fijos x5/x10/x50 que no se convertirían a escalas por cantidad y por qué (verificación previa por entorno, D9). Sin execute para la API.';

-- ============================================================================
-- 5. Conversión de los datos ya cargados (no aborta; informa)
-- ============================================================================
do $$
declare
  v_fila record;
  v_org record;
  v_bien boolean;
  v_motivo text;
begin
  create temp table _conv_escalas (organizacion_id uuid, convertidas integer, no_convertidas integer) on commit drop;

  for v_fila in
    select s.organizacion_id, s.producto_id, s.escala, s.precio, p.sku
      from dominio.producto_precios_escala s
      join dominio.productos p on p.id = s.producto_id and p.organizacion_id = s.organizacion_id
     where s.precio is not null
     order by s.organizacion_id, s.producto_id, s.escala
  loop
    begin
      select r.r_ok, r.r_motivo into v_bien, v_motivo
        from private.convertir_precio_escala(
          v_fila.producto_id, case v_fila.escala when 'x5' then 5 when 'x10' then 10 when 'x50' then 50 end, v_fila.precio, true) r;
    exception when others then
      -- Un error transitorio (deadlock/serialización 40, recursos 53, objeto ocupado 55, operador 57) no se traga: aborta el despliegue
      -- para que se reintente, en vez de dejar esa fila sin convertir para siempre.
      if sqlstate like '40%' or sqlstate like '53%' or sqlstate like '55%' or sqlstate like '57%' then
        raise;
      end if;
      v_bien := false;
      v_motivo := 'error_inesperado ' || sqlstate;
    end;
    if v_bien then
      insert into _conv_escalas values (v_fila.organizacion_id, 1, 0);
    else
      insert into _conv_escalas values (v_fila.organizacion_id, 0, 1);
      raise notice 'Escala sin convertir: producto % (sku %), %: %', v_fila.producto_id, v_fila.sku, v_fila.escala, v_motivo;
    end if;
  end loop;

  for v_org in
    select c.organizacion_id as org, sum(c.convertidas)::integer as n_ok, sum(c.no_convertidas)::integer as n_no
      from _conv_escalas c group by c.organizacion_id
  loop
    perform private.insertar_actividad(
      v_org.org, null, 'producto_escalas.conversion_resumen',
      format('Convirtió precios por escala en descuentos por cantidad (%s convertidos, %s sin convertir)', v_org.n_ok, v_org.n_no), null);
  end loop;
end;
$$;

-- ============================================================================
-- 6. guardar_precios_escala (importación, API, panel anterior): ahora convierte
-- ============================================================================
create or replace function public.guardar_precios_escala(
  p_producto uuid,
  p_x5 numeric default null,
  p_x10 numeric default null,
  p_x50 numeric default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_escala text;
  v_precio numeric;
  v_unidades integer;
  v_res record;
  v_cambios integer := 0;
begin
  if v_org is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede editar productos' using errcode = '42501';
  end if;
  if not exists (select 1 from dominio.productos p where p.id = p_producto and p.organizacion_id = v_org) then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;

  -- Mismo candado por producto que `guardar_escalas_producto` y los disparadores: no se cruza con una edición de la ficha.
  perform pg_advisory_xact_lock(hashtextextended(p_producto::text, 0));

  for v_escala, v_precio in
    select t.escala, t.precio from (values ('x5', p_x5), ('x10', p_x10), ('x50', p_x50)) as t (escala, precio)
  loop
    if v_precio is not null and (v_precio < 0 or v_precio <> round(v_precio, 2)) then
      raise exception 'El precio de la escala % debe ser cero o mayor, con hasta 2 decimales', v_escala
        using errcode = '23514';
    end if;
    if v_precio is not null and v_precio >= 1e12 then
      raise exception 'El precio de la escala % es demasiado grande', v_escala using errcode = '22003';
    end if;
    v_unidades := case v_escala when 'x5' then 5 when 'x10' then 10 else 50 end;

    if v_precio is null then
      -- Sin precio (nulo o ausente): no se toca nada. Antes un nulo borraba el precio fijo; ahora las escalas de esas unidades pueden venir de la
      -- ficha (con concepto, % o unidades propios) y una llamada parcial no debe borrarlas ni saltarse la versión (D21): se quitan con
      -- `guardar_escalas_producto`.
      continue;
    end if;

    select * into v_res from private.convertir_precio_escala(p_producto, v_unidades, v_precio, false);
    if not v_res.r_ok then
      raise exception 'No se pudo guardar el precio de la escala %: %', v_escala,
        case v_res.r_motivo
          when 'no_hay_concepto_con_esas_unidades' then format('no hay un concepto de escala de %s unidades; creá uno en «Conceptos de escala»', v_unidades)
          when 'sin_precio_de_lista' then 'el producto no tiene precio de lista'
          when 'precio_fijo_no_menor_que_la_lista' then 'tiene que ser menor que el precio de lista'
          when 'precio_fijo_en_cero' then 'tiene que ser mayor que cero'
          when 'el_neto_no_coincide' then 'no se puede reproducir al centavo en todas las tiendas del producto'
          when 'unidades_repetidas_en_el_producto' then 'el producto ya tiene otra escala con esas unidades'
          else v_res.r_motivo
        end
        using errcode = '22023', hint = v_res.r_motivo;
    end if;
    if v_res.r_motivo is distinct from 'sin_cambios' then
      v_cambios := v_cambios + 1;
    end if;
  end loop;

  if v_cambios > 0 then
    perform private.insertar_actividad(
      v_org, v_usuario, 'producto_escalas.guardado',
      format('Guardó las escalas de un producto (%s cambios por precios de escala)', v_cambios), null);
  end if;
end;
$$;

revoke execute on function public.guardar_precios_escala(uuid, numeric, numeric, numeric) from public, anon;
grant execute on function public.guardar_precios_escala(uuid, numeric, numeric, numeric) to authenticated;

comment on function public.guardar_precios_escala(uuid, numeric, numeric, numeric) is
  'F-PRE-27: convierte los precios fijos x5/x10/x50 recibidos (importación, API, panel anterior) a escalas propias del producto: % = 1 − precio/lista, verificado al centavo contra la cadena del motor en cada tienda; falla con 22023 (y el motivo en hint) si no hay un concepto con esas unidades o la conversión no es posible; un precio nulo no toca nada (las escalas se quitan con guardar_escalas_producto). Exige edición de productos.';
