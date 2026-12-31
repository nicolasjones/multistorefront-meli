-- MSF-1088 (F-PRE-30, épica MSF-1087): el alta y la edición de producto escriben el «Descuento máximo» (columna de 20270615000000).
-- `crear_producto` suma `p_descuento_maximo` (el alta siempre lo escribe; nulo = sin máximo). `actualizar_producto` suma `p_descuento_maximo` y
-- `p_cambiar_descuento_maximo` (patrón de `p_cambiar_disponibilidad`): con false el valor enviado se ignora y llamar sin los parámetros nuevos no
-- lo cambia. Ambas conservan `security invoker`, el chequeo explícito `productos` = edición (42501) y el bloqueo optimista por `updated_at`.
-- Cada función cambia de firma: borrado de la firma de la firma vigente exacta, `create`, `revoke … from public, anon` y `grant execute … to authenticated`
-- sobre la firma nueva (si no, queda una sobrecarga y PostgREST contesta PGRST203). Definiciones de partida: `crear_producto` en
-- 20261022120900 y `actualizar_producto` en 20270507410000; el resto del cuerpo es idéntico.
-- Además redefine los dos triggers de `dominio.productos` (vigentes en 20261022120900) sumando `descuento_maximo` a sus tuplas, para que cambiar
-- solo el máximo mueva `updated_at` (el bloqueo optimista detecta la edición simultánea) y deje el evento `producto.editado`.
--
-- Auditoría (FR-007): ninguna vista ni RPC de `publico`/tienda lee la fila completa de `dominio.productos` (los `p.*` del repo son de CTE
-- de paginación sobre otras tablas) ni `descuento_maximo`; las únicas funciones que devuelven `dominio.productos` son las RPC de edición
-- del panel (`crear_producto`, `actualizar_producto`, `cambiar_estado_producto`), todas con `productos` = edición y sin `grant` a `anon`.
-- La prueba de catálogo está en `productos_descuento_maximo.test.sql`.
--
-- Reversión (migración posterior): borrado de la firma de las dos firmas nuevas, recrear `crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text)` (20261022120900) y
-- `actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean)` (20270507410000) con sus grants, y restaurar los dos triggers a su tupla de 20261022120900.

drop function if exists public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text);
drop function if exists public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean);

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
  p_descuento_maximo numeric default null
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
  if p_moneda is null or p_moneda not in ('USD', 'ARS') then
    raise exception 'La moneda debe ser USD o ARS' using errcode = '22023';
  end if;
  if p_precio_lista is null or p_precio_lista <= 0 or p_precio_lista <> round(p_precio_lista, 2) then
    raise exception 'El precio de lista debe ser mayor a cero y tener hasta 2 decimales' using errcode = '22023';
  end if;
  if p_costo is not null and (p_costo < 0 or p_costo <> round(p_costo, 2)) then
    raise exception 'El costo no puede ser negativo y admite hasta 2 decimales' using errcode = '22023';
  end if;

  insert into dominio.productos (organizacion_id, nombre, sku, descripcion, compatible_con, moneda, precio_lista, proveedor_id, codigo_proveedor, codigo_barras, disponibilidad_manual, descuento_maximo)
  values (v_organizacion_id, p_nombre, p_sku, p_descripcion, coalesce(p_compatible_con, '{}'), p_moneda, p_precio_lista, p_proveedor_id, p_codigo_proveedor, nullif(btrim(p_codigo_barras), ''), p_disponibilidad_manual, p_descuento_maximo)
  returning * into v_fila;

  if p_costo is not null then
    insert into dominio.producto_costos (producto_id, organizacion_id, costo)
    values (v_fila.id, v_organizacion_id, p_costo);
  end if;

  return v_fila;
end;
$$;

comment on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric) is
  'F-CAT-02: alta de producto (activo) en la organización de la sesión; costo opcional solo con edición en Rentabilidad. Sin stock inicial. F-PRV-03: proveedor y código del proveedor opcionales. MSF-529: código de barras (13 dígitos, único por organización) opcional. F-CAT-17: disponibilidad manual opcional (a_pedido | stock_entrante). MSF-1088: descuento máximo opcional (0 a 100, 2 decimales; nulo = sin máximo).';

revoke execute on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric) from public, anon;
grant execute on function public.crear_producto(text, text, text, text[], text, numeric, numeric, uuid, text, text, text, numeric) to authenticated;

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
  p_cambiar_descuento_maximo boolean default false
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
         descuento_maximo = case when coalesce(p_cambiar_descuento_maximo, false) then p_descuento_maximo else descuento_maximo end
   where id = p_id
  returning * into v_fila;
  if not found then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;

  perform set_config('catalogo.costo_cambio', 'off', true);
  return v_fila;
end;
$$;

comment on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean) is
  'F-CAT-04: edita un producto con bloqueo optimista por updated_at (PT412 ante conflicto); costo solo con edición en Rentabilidad, nulo = sin cambio, p_borrar_costo = true lo borra (MSF-723). F-PRV-03: proveedor y código solo cambian con p_cambiar_proveedor = true. MSF-529: el código de barras solo cambia con p_cambiar_codigo_barras = true. F-CAT-17: la disponibilidad manual solo cambia con p_cambiar_disponibilidad = true. MSF-1088: el descuento máximo (0 a 100; nulo = sin máximo) solo cambia con p_cambiar_descuento_maximo = true; con false el valor enviado se ignora.';

revoke execute on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean) from public, anon;
grant execute on function public.actualizar_producto(uuid, timestamptz, text, text, text, text[], text, numeric, numeric, uuid, text, boolean, text, boolean, text, boolean, boolean, numeric, boolean) to authenticated;

-- Triggers: updated_at y actividad cuentan también el descuento máximo.
create or replace function private.conservar_updated_at_producto()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if coalesce(current_setting('catalogo.costo_cambio', true), 'off') <> 'on'
     and (new.nombre, new.sku, new.descripcion, new.compatible_con, new.moneda, new.precio_lista, new.activo,
          new.proveedor_id, new.codigo_proveedor, new.codigo_barras, new.disponibilidad_manual, new.descuento_maximo)
         is not distinct from
         (old.nombre, old.sku, old.descripcion, old.compatible_con, old.moneda, old.precio_lista, old.activo,
          old.proveedor_id, old.codigo_proveedor, old.codigo_barras, old.disponibilidad_manual, old.descuento_maximo) then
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
          new.proveedor_id, new.codigo_proveedor, new.codigo_barras, new.disponibilidad_manual, new.descuento_maximo)
         is not distinct from
         (old.nombre, old.sku, old.descripcion, old.compatible_con, old.moneda, old.precio_lista,
          old.proveedor_id, old.codigo_proveedor, old.codigo_barras, old.disponibilidad_manual, old.descuento_maximo) then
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
