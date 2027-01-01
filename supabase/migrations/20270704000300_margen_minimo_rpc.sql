-- MSF-1089 (F-PRE-31, épica MSF-1087, D6, D14, D17, D18, D28, D29): las cinco RPC de escritura llevan el margen mínimo y la confirmación del aviso.
-- Parte 4 de 5. Esquemas (Principio VII): RPC en `public` (superficie de ejecución, sin datos propios) y funciones de trigger en `private`; sin tablas nuevas.
--
-- Cada función cambia de firma: `drop function if exists` de la firma vigente EXACTA, `create` partiendo de SU última definición, `revoke … from public, anon`
-- y `grant execute … to authenticated` sobre la firma nueva (si no, queda una sobrecarga y PostgREST contesta PGRST203). Los parámetros nuevos van al final y
-- son opcionales: un llamador viejo (la web anterior, el dataset demo) no cambia ni borra el mínimo.
--
--   crear_producto                  (20270617000100)  + p_margen_minimo, p_confirmo_bajo_minimo. Escribe el mínimo del producto (nulo = rige el de la empresa).
--   actualizar_producto             (20270617000100)  + p_margen_minimo, p_cambiar_margen_minimo (con false el valor se ignora), p_confirmo_bajo_minimo.
--   guardar_regla_precio_empresa    (20270507420000)  + p_margen_minimo, p_cambiar_margen_minimo (sin él un cliente viejo borraría el mínimo), p_confirmo_bajo_minimo.
--                                                     La rama idempotente compara también el mínimo (cambiar solo el mínimo es un cambio real y mueve `updated_at`).
--   fijar_precio_propio             (20270507420000)  + p_confirmo_bajo_minimo.
--   aplicar_actualizacion_precios   (20270507470000)  + p_confirmo_bajo_minimo. `security definer`: marca `margen.lote` (los triggers por fila se omiten) y
--                                                     escribe UN evento de lote por empresa al final (cantidad de productos cambiados que quedan bajo el mínimo).
-- Las cuatro primeras son `security invoker` (chequeo `42501` explícito dentro, como antes); `fijar_precio_propio` y `aplicar_actualizacion_precios` siguen `security definer`.
-- Ninguna devuelve un indicador de «quedó bajo el mínimo» (D18): la persona lo supo antes con las RPC de aviso (`…000400`).
-- Cada una pone, tras validar y antes de la primera escritura, las marcas LOCALES a la transacción `margen.registrar` (o `margen.lote`), `margen.confirmo` y
-- `margen.vez`: sin ellas los triggers diferidos de `…000100` no registran nada. El servidor nunca rechaza por el margen: el registro captura toda excepción.
--
-- Además redefine los dos triggers de `dominio.productos` (vigentes en 20270617000100) sumando `margen_minimo` a sus tuplas, para que cambiar solo el mínimo
-- mueva `updated_at` (bloqueo optimista) y deje `producto.editado`.
--
-- Migración aditiva. Reversión (migración posterior): `drop function if exists` de las cinco firmas nuevas y recrear las anteriores con sus `grant`
-- (`public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric)` y `public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean)` de 20270617000100; `public.guardar_regla_precio_empresa(uuid, text, numeric, timestamptz, boolean)` y `public.fijar_precio_propio(uuid, uuid, text, numeric)` de 20270507420000; `public.aplicar_actualizacion_precios(text, jsonb, uuid)` de 20270507470000);
-- restaurar los dos triggers de `productos` a su tupla de 20270617000100.

drop function if exists public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric);
drop function if exists public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean);
drop function if exists public.guardar_regla_precio_empresa(uuid, text, numeric, timestamptz, boolean);
drop function if exists public.fijar_precio_propio(uuid, uuid, text, numeric);
drop function if exists public.aplicar_actualizacion_precios(text, jsonb, uuid);

create or replace function public.crear_producto(
  p_nombre text,
  p_descripcion text,
  p_sku text,
  p_compatible_con text[],
  p_moneda text,
  p_precio_lista numeric,
  p_costo numeric default null,
  p_proveedor_id uuid default null,
  p_codigo_proveedor text default null,
  p_codigo_barras text default null,
  p_disponibilidad_manual text default null,
  p_descuento_maximo numeric default null,
  p_margen_minimo numeric default null,
  p_confirmo_bajo_minimo boolean default false
)
returns dominio.productos
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_organizacion_id uuid := (select private.organizacion_id());
  v_fila dominio.productos;
begin
  if v_organizacion_id is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede crear productos' using errcode = '42501';
  end if;
  if p_costo is not null and (select private.nivel_seccion('rentabilidad')) <> 'edicion' then
    raise exception 'Tu rol no puede cargar el costo' using errcode = '42501';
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

  if p_costo is not null then
    insert into dominio.producto_costos (producto_id, organizacion_id, costo)
    values (v_fila.id, v_organizacion_id, p_costo);
  end if;

  return v_fila;
end;
$$;

comment on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric, numeric, boolean) is
  'F-CAT-02: alta de producto (activo) en la organización de la sesión; costo opcional solo con edición en Rentabilidad. Sin stock inicial. F-PRV-03: proveedor y código del proveedor opcionales. MSF-529: código de barras (13 dígitos, único por organización) opcional. F-CAT-17: disponibilidad manual opcional (a_pedido | stock_entrante). MSF-1088: descuento máximo opcional (0 a 100, 2 decimales; nulo = sin máximo). MSF-1089: margen mínimo opcional (0 o más, 2 decimales; nulo = rige el de la empresa); p_confirmo_bajo_minimo solo es un dato del evento de Actividad, no decide nada. No devuelve ningún indicador de margen.';

revoke execute on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric, numeric, boolean) from public, anon;
grant execute on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric, numeric, boolean) to authenticated;


create or replace function public.actualizar_producto(
  p_id uuid,
  p_actualizado_en timestamptz,
  p_nombre text,
  p_descripcion text,
  p_sku text,
  p_compatible_con text[],
  p_moneda text,
  p_precio_lista numeric,
  p_costo numeric default null,
  p_proveedor_id uuid default null,
  p_codigo_proveedor text default null,
  p_cambiar_proveedor boolean default false,
  p_codigo_barras text default null,
  p_cambiar_codigo_barras boolean default false,
  p_disponibilidad_manual text default null,
  p_cambiar_disponibilidad boolean default false,
  p_borrar_costo boolean default false,
  p_descuento_maximo numeric default null,
  p_cambiar_descuento_maximo boolean default false,
  p_margen_minimo numeric default null,
  p_cambiar_margen_minimo boolean default false,
  p_confirmo_bajo_minimo boolean default false
)
returns dominio.productos
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_actual dominio.productos;
  v_fila dominio.productos;
  v_costo_cambio boolean := false;
  v_filas integer;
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

  if p_costo is not null then
    insert into dominio.producto_costos as c (producto_id, organizacion_id, costo)
    values (p_id, v_actual.organizacion_id, p_costo)
    on conflict (producto_id) do update set costo = excluded.costo
      where c.costo is distinct from excluded.costo;
    get diagnostics v_filas = row_count;
    v_costo_cambio := v_filas > 0;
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
         moneda = p_moneda,
         precio_lista = p_precio_lista,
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
$$;

comment on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean, numeric, boolean, boolean) is
  'F-CAT-04: edita un producto con bloqueo optimista por updated_at (PT412 ante conflicto); costo solo con edición en Rentabilidad, nulo = sin cambio, p_borrar_costo = true lo borra (MSF-723). F-PRV-03: proveedor y código solo cambian con p_cambiar_proveedor = true. MSF-529: el código de barras solo cambia con p_cambiar_codigo_barras = true. F-CAT-17: la disponibilidad manual solo cambia con p_cambiar_disponibilidad = true. MSF-1088: el descuento máximo (0 a 100; nulo = sin máximo) solo cambia con p_cambiar_descuento_maximo = true. MSF-1089: el margen mínimo (0 o más; nulo = rige el de la empresa) solo cambia con p_cambiar_margen_minimo = true; con false el valor enviado se ignora. p_confirmo_bajo_minimo solo es un dato del evento de Actividad. No devuelve ningún indicador de margen.';

revoke execute on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean, numeric, boolean, boolean) from public, anon;
grant execute on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean, numeric, boolean, boolean) to authenticated;

-- Triggers: updated_at y actividad cuentan también el margen mínimo.
create or replace function private.conservar_updated_at_producto()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('catalogo.costo_cambio', true), 'off') <> 'on'
     and (new.nombre, new.sku, new.descripcion, new.compatible_con, new.moneda, new.precio_lista, new.activo,
          new.proveedor_id, new.codigo_proveedor, new.codigo_barras, new.disponibilidad_manual, new.descuento_maximo, new.margen_minimo)
         is not distinct from
         (old.nombre, old.sku, old.descripcion, old.compatible_con, old.moneda, old.precio_lista, old.activo,
          old.proveedor_id, old.codigo_proveedor, old.codigo_barras, old.disponibilidad_manual, old.descuento_maximo, old.margen_minimo) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  return new;
end;
$$;

revoke execute on function private.conservar_updated_at_producto() from public, anon, authenticated;

create or replace function private.registrar_actividad_producto_editado()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
begin
  if v_actor is null or new.updated_at is not distinct from old.updated_at then
    return new;
  end if;
  if new.activo is distinct from old.activo
     and (new.nombre, new.sku, new.descripcion, new.compatible_con, new.moneda, new.precio_lista,
          new.proveedor_id, new.codigo_proveedor, new.codigo_barras, new.disponibilidad_manual, new.descuento_maximo, new.margen_minimo)
         is not distinct from
         (old.nombre, old.sku, old.descripcion, old.compatible_con, old.moneda, old.precio_lista,
          old.proveedor_id, old.codigo_proveedor, old.codigo_barras, old.disponibilidad_manual, old.descuento_maximo, old.margen_minimo) then
    return new;
  end if;
  perform private.insertar_actividad(
    new.organizacion_id, v_actor, 'producto.editado',
    format('Editó el producto %s%s', new.nombre, case when new.sku is null then '' else format(' (SKU %s)', new.sku) end),
    null
  );
  return new;
end;
$$;

revoke execute on function private.registrar_actividad_producto_editado() from public, anon, authenticated;


create or replace function public.guardar_regla_precio_empresa(
  p_empresa uuid,
  p_base text,
  p_ajuste_pct numeric default 0,
  p_updated_at timestamptz default null,
  p_mostrar_con_iva boolean default null,
  p_margen_minimo numeric default null,
  p_cambiar_margen_minimo boolean default false,
  p_confirmo_bajo_minimo boolean default false
)
returns dominio.precios_empresa
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_ajuste numeric;
  v_mostrar boolean;
  v_minimo numeric;
  v_actual dominio.precios_empresa;
  v_fila dominio.precios_empresa;
begin
  if v_organizacion is null or (select private.nivel_seccion('empresas')) <> 'edicion' then
    raise exception 'Tu rol no puede editar los precios de la empresa' using errcode = '42501';
  end if;
  if p_base is null or p_base not in ('central', 'central_ajuste') then
    raise exception 'Elegí una base de precio válida' using errcode = '23514';
  end if;
  -- Con «Igual al central» el ajuste no rige: se guarda en 0 (resultado determinista).
  v_ajuste := case when p_base = 'central' then 0 else p_ajuste_pct end;
  if v_ajuste is null or v_ajuste <= -100 or v_ajuste <> round(v_ajuste, 3) then
    raise exception 'El ajuste debe ser mayor a −100 %% y tener hasta 3 decimales' using errcode = '23514';
  end if;
  if abs(v_ajuste) >= 10000 then
    raise exception 'El ajuste es demasiado grande' using errcode = '22003';
  end if;

  -- Con p_cambiar_margen_minimo = false el valor enviado se ignora: un llamador viejo (sin el parámetro) no borra el mínimo (D28).
  if coalesce(p_cambiar_margen_minimo, false) and p_margen_minimo is not null
     and (p_margen_minimo < 0 or p_margen_minimo >= 10000 or p_margen_minimo <> round(p_margen_minimo, 2)) then
    raise exception 'El margen mínimo debe ser 0 o más, con hasta 2 decimales' using errcode = '23514';
  end if;

  if not exists (
    select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = v_organizacion
  ) then
    raise exception 'La empresa no existe en tu organización' using errcode = 'PT404';
  end if;

  -- Marcas locales para los triggers diferidos de registro (D16c); el evento de lote lo escribe el trigger de `precios_empresa`.
  -- Van ANTES del `select … into`: `perform` reescribe `found` y el `if not found` de abajo depende de ese select.
  perform set_config('margen.registrar', 'on', true);
  perform set_config('margen.confirmo', case when coalesce(p_confirmo_bajo_minimo, false) then 'on' else 'off' end, true);
  perform set_config('margen.vez', gen_random_uuid()::text, true);

  select * into v_actual from dominio.precios_empresa r where r.empresa_id = p_empresa for update;

  if not found then
    if p_updated_at is not null then
      raise exception 'La regla de precio fue modificada por otra persona' using errcode = 'PT412';
    end if;
    begin
      -- Sin regla previa, nulo = «Sin IVA».
      insert into dominio.precios_empresa (empresa_id, organizacion_id, base, ajuste_pct, mostrar_con_iva, margen_minimo)
      values (p_empresa, v_organizacion, p_base, v_ajuste, coalesce(p_mostrar_con_iva, false),
              case when coalesce(p_cambiar_margen_minimo, false) then p_margen_minimo else null end)
      returning * into v_fila;
    exception when unique_violation then
      -- Otra persona creó la regla entre la lectura y este insert.
      raise exception 'La regla de precio fue modificada por otra persona' using errcode = 'PT412';
    end;
    return v_fila;
  end if;

  -- Nulo = sin cambio del interruptor.
  v_mostrar := coalesce(p_mostrar_con_iva, v_actual.mostrar_con_iva);
  -- El mínimo, al revés: sin p_cambiar_margen_minimo se conserva (nulo es un valor válido: «sin mínimo»).
  v_minimo := case when coalesce(p_cambiar_margen_minimo, false) then p_margen_minimo else v_actual.margen_minimo end;

  -- Idempotente: lo pedido ya está guardado.
  if (v_actual.base, v_actual.ajuste_pct, v_actual.mostrar_con_iva, v_actual.margen_minimo)
     is not distinct from (p_base, v_ajuste, v_mostrar, v_minimo) then
    return v_actual;
  end if;
  if p_updated_at is null or v_actual.updated_at <> p_updated_at then
    raise exception 'La regla de precio fue modificada por otra persona' using errcode = 'PT412';
  end if;

  update dominio.precios_empresa
     set base = p_base, ajuste_pct = v_ajuste, mostrar_con_iva = v_mostrar, margen_minimo = v_minimo
   where empresa_id = p_empresa
  returning * into v_fila;
  return v_fila;
end;
$$;

comment on function public.guardar_regla_precio_empresa(uuid, text, numeric, timestamptz, boolean, numeric, boolean, boolean) is
  'F-PRE-07/F-PRE-12: guarda la regla de precio neto y el interruptor «Precios que ve el cliente» de una empresa (solo Administrador). p_mostrar_con_iva nulo = sin cambio. MSF-1089: el margen mínimo de la empresa (0 o más, 2 decimales; nulo = sin mínimo) solo cambia con p_cambiar_margen_minimo = true; p_confirmo_bajo_minimo solo es un dato del evento de lote. 42501 sin permiso, 23514 inválido, PT404 empresa inexistente, PT412 conflicto de edición. No devuelve ningún indicador de margen.';

revoke execute on function public.guardar_regla_precio_empresa(uuid, text, numeric, timestamptz, boolean, numeric, boolean, boolean) from public, anon;
grant execute on function public.guardar_regla_precio_empresa(uuid, text, numeric, timestamptz, boolean, numeric, boolean, boolean) to authenticated;


create or replace function public.fijar_precio_propio(
  p_producto uuid,
  p_empresa uuid,
  p_moneda text,
  p_importe numeric,
  p_confirmo_bajo_minimo boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_nombre text;
  v_empresa text;
  v_previo dominio.precios_propios_empresa;
begin
  if v_org is null or v_actor is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede editar productos' using errcode = '42501';
  end if;

  select p.nombre into v_nombre from dominio.productos p where p.id = p_producto and p.organizacion_id = v_org;
  if not found then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;
  select e.nombre into v_empresa from dominio.empresas e where e.id = p_empresa and e.organizacion_id = v_org;
  if not found then
    raise exception 'La empresa no existe' using errcode = 'PT404';
  end if;

  if p_moneda is null or p_moneda not in ('ARS', 'USD') then
    raise exception 'La moneda del precio propio debe ser ARS o USD' using errcode = '22023';
  end if;
  if p_importe is null then
    raise exception 'Ingresá el precio propio' using errcode = '22023';
  end if;
  if p_importe <= 0 then
    raise exception 'El precio propio debe ser mayor que cero' using errcode = '23514';
  end if;
  if p_importe <> round(p_importe, 2) then
    raise exception 'El precio propio admite hasta 2 decimales' using errcode = '23514';
  end if;
  if p_importe >= 1e12 then
    raise exception 'El precio propio es demasiado grande' using errcode = '22003';
  end if;

  -- Serializa los cambios del mismo (producto, empresa): el valor previo que queda en el historial es el real.
  perform pg_advisory_xact_lock(hashtextextended('precio_propio:' || p_producto::text || ':' || p_empresa::text, 0));

  select * into v_previo from dominio.precios_propios_empresa x
   where x.producto_id = p_producto and x.empresa_id = p_empresa;

  -- Idempotente: fijar lo mismo no toca la fila ni deja evento.
  if found and v_previo.moneda = p_moneda and v_previo.importe = p_importe then
    return jsonb_build_object('moneda', v_previo.moneda, 'importe', v_previo.importe);
  end if;

  -- Marcas locales para el trigger diferido de registro (D16c): la RPC es definer, pero la marca es solo un dato de contexto.
  perform set_config('margen.registrar', 'on', true);
  perform set_config('margen.confirmo', case when coalesce(p_confirmo_bajo_minimo, false) then 'on' else 'off' end, true);
  perform set_config('margen.vez', gen_random_uuid()::text, true);

  insert into dominio.precios_propios_empresa as x (producto_id, empresa_id, organizacion_id, moneda, importe)
  values (p_producto, p_empresa, v_org, p_moneda, p_importe)
  on conflict (producto_id, empresa_id) do update
    set moneda = excluded.moneda, importe = excluded.importe, updated_at = clock_timestamp();

  insert into dominio.precios_propios_historial
    (organizacion_id, producto_id, empresa_id, accion, moneda_anterior, importe_anterior, moneda_nueva, importe_nuevo,
     actor_id, actor_nombre)
  values (v_org, p_producto, p_empresa, 'fijado', v_previo.moneda, v_previo.importe, p_moneda, p_importe,
          v_actor, private.nombre_de_actor(v_actor));

  perform private.insertar_actividad(
    v_org, v_actor, 'producto.precio_propio_fijado',
    format('Fijó el precio propio de %s en %s', v_nombre, v_empresa), p_empresa
  );

  return jsonb_build_object('moneda', p_moneda, 'importe', p_importe);
end;
$$;

comment on function public.fijar_precio_propio(uuid, uuid, text, numeric, boolean) is
  'F-PRE-08: fija (crea o actualiza) el precio propio sin IVA de un producto en una empresa, en ARS o USD. Idempotente; la actividad no lleva importes pero cada cambio queda en dominio.precios_propios_historial con valor anterior y nuevo (MSF-352). MSF-1089: p_confirmo_bajo_minimo solo es un dato del evento de Actividad producto.precio_bajo_minimo (que escribe un trigger del servidor). 42501 sin edición en productos, PT404 producto o empresa ajenos, 22023 moneda o importe vacío, 23514 importe <= 0 o con más de 2 decimales, 22003 demasiado grande.';

revoke execute on function public.fijar_precio_propio(uuid, uuid, text, numeric, boolean) from public, anon;
grant execute on function public.fijar_precio_propio(uuid, uuid, text, numeric, boolean) to authenticated;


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

  if p_modo not in ('porcentaje', 'planilla') then
    raise exception 'El modo debe ser porcentaje o planilla' using errcode = '22023';
  end if;
  v_versiones := p_parametros->'versiones';
  if jsonb_typeof(v_versiones) is distinct from 'object' then
    raise exception 'Primero generá la vista previa' using errcode = '22023';
  end if;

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

  v_filas := private.calcular_actualizacion_precios(v_org, v_rent = 'edicion', p_modo, p_parametros);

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
    update dominio.productos
       set precio_lista = (v_fila->>'lista_despues')::numeric
     where id = (v_fila->>'producto_id')::uuid and organizacion_id = v_org;
    perform set_config('catalogo.costo_cambio', 'off', true);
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
    when 'porcentaje' then jsonb_build_object(
      'cambia', p_parametros->>'cambia',
      'alcance', coalesce(p_parametros->>'alcance', 'todos'),
      'porcentaje', p_parametros->'porcentaje')
    else jsonb_build_object('filas', jsonb_array_length(p_parametros->'filas'))
  end;

  insert into dominio.actualizaciones_precio (organizacion_id, actor_id, actor_nombre, modo, parametros, cantidad, clave)
  values (v_org, v_actor, v_nombre, p_modo, v_resumen, v_cantidad, p_clave)
  returning id into v_lote;

  v_detalle := case p_modo
    when 'porcentaje' then format('Actualización masiva de precios por porcentaje (%s %%): %s producto(s)',
      replace(p_parametros->>'porcentaje', '.', ','), v_cantidad)
    else format('Actualización masiva de precios por planilla: %s producto(s)', v_cantidad)
  end;
  perform private.insertar_actividad(v_org, v_actor, 'precios.actualizacion_masiva', v_detalle, null);

  return jsonb_build_object('lote_id', v_lote, 'aplicados', v_cantidad, 'repetido', false);
end;
$$;

comment on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) is
  'F-PRE-10 + MSF-363: aplica una actualización masiva de lista y costo (todo o nada, idempotente por clave, PT412 por updated_at). Exige bandera precios_masivos encendida y productos en edición en todas las tiendas activas de la organización; costo solo con Rentabilidad. MSF-1089: deja un evento precios.bajo_minimo_lote por empresa con la cantidad de productos que quedan bajo el margen mínimo (p_confirmo_bajo_minimo solo es un dato del evento).';

revoke execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) from public, anon;
grant execute on function public.aplicar_actualizacion_precios(text, jsonb, uuid, boolean) to authenticated;
