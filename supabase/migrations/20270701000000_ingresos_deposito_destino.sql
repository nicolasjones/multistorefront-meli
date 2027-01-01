-- MSF-1106 (MSF-1108): el ingreso de mercadería entra al depósito de destino que elige la persona.
--
--   * `registrar_ingreso_mercaderia` (parte de 20270611000200) suma `p_deposito` al final, con valor por defecto nulo (= el
--     depósito por defecto, como hasta ahora: el panel anterior sigue funcionando). La firma de 8 parámetros se borra: no
--     quedan sobrecargas.
--   * `listar_ingresos_mercaderia` (misma firma) devuelve en `destino` el depósito del movimiento de entrada de cada línea,
--     en lugar del texto fijo «Depósito principal».
--
-- Esquemas (Principio VII): sin cambios de esquema; solo funciones de `public` sobre tablas de `dominio`.
-- Sin datos nuevos: el depósito queda en `movimientos_stock.deposito_id` (la anulación ya lo usa).
-- Reversión (migración posterior): `drop function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean,
-- uuid, uuid, uuid);` y restaurar las definiciones de `registrar_ingreso_mercaderia` y `listar_ingresos_mercaderia` (con sus
-- `revoke`/`grant`) de 20270611000200.

drop function if exists public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid);

create or replace function public.registrar_ingreso_mercaderia(
  p_empresa uuid,
  p_proveedor uuid,
  p_fecha date,
  p_comprobante text,
  p_lineas jsonb,
  p_actualizar_costo boolean default false,
  p_clave_idempotencia uuid default null,
  p_nombre_compra uuid default null,
  p_deposito uuid default null
)
returns dominio.ingresos_mercaderia
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_actor_nombre text;
  v_fecha date := coalesce(p_fecha, current_date);
  v_comprobante text := nullif(btrim(coalesce(p_comprobante, '')), '');
  v_clave uuid := coalesce(p_clave_idempotencia, gen_random_uuid());
  v_motivo uuid;
  v_ingreso dominio.ingresos_mercaderia;
  v_existente dominio.ingresos_mercaderia;
  v_linea jsonb;
  v_producto uuid;
  v_cantidad integer;
  v_costo numeric(14, 2);
  v_movimiento uuid;
  v_unidades integer := 0;
  v_productos integer := 0;
  v_vistos uuid[] := '{}';
  v_proveedor text;
  v_empresa text;
  v_detalle text;
  v_nota text;
  v_deposito uuid;
begin
  if v_actor is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede registrar ingresos de mercadería' using errcode = '42501';
  end if;

  -- Reintento con la misma clave: devuelve el ingreso ya creado sin mover stock.
  if p_clave_idempotencia is not null then
    select * into v_existente
      from dominio.ingresos_mercaderia
     where organizacion_id = v_organizacion
       and clave_idempotencia = v_clave;
    if found then
      -- Un reintento nunca se da por bueno en un depósito distinto del elegido.
      if p_deposito is not null and exists (
        select 1
          from dominio.ingresos_mercaderia_lineas l
          join dominio.movimientos_stock m on m.id = l.movimiento_id
         where l.ingreso_id = v_existente.id
           and m.deposito_id is distinct from p_deposito
      ) then
        raise exception 'Este ingreso ya se registró en otro depósito' using errcode = '23505';
      end if;
      return v_existente;
    end if;
  end if;

  if num_nonnulls(p_empresa, p_nombre_compra) <> 1 then
    raise exception 'Elegí a nombre de quién es la compra: una empresa o un nombre' using errcode = '22023';
  end if;
  if p_empresa is not null and (
     p_empresa not in (select private.empresas_accesibles())
     or not exists (
       select 1 from dominio.empresas e
        where e.id = p_empresa
          and e.organizacion_id = v_organizacion
          and e.activa
     )) then
    raise exception 'Elegí una empresa activa a la que tengas acceso' using errcode = '22023';
  end if;
  if p_nombre_compra is not null and not exists (
    select 1 from dominio.nombres_compra n
     where n.id = p_nombre_compra and n.organizacion_id = v_organizacion
  ) then
    raise exception 'Elegí un nombre de compra de la organización' using errcode = '22023';
  end if;

  if p_proveedor is null or not exists (
    select 1 from dominio.proveedores p
     where p.id = p_proveedor
       and p.organizacion_id = v_organizacion
       and p.activo
  ) then
    raise exception 'Elegí un proveedor activo de la organización' using errcode = '22023';
  end if;

  -- Depósito de destino: el elegido o, si no llega, el que está por defecto. Todas las líneas entran al mismo, y
  -- `for share` impide que se lo desactive o cambie mientras entra la mercadería.
  select d.id into v_deposito
    from dominio.depositos d
   where d.organizacion_id = v_organizacion
     and d.activo
     and (d.id = p_deposito or (p_deposito is null and d.por_defecto))
   for share;
  if v_deposito is null then
    raise exception 'Elegí un depósito de destino activo de la organización' using errcode = '22023';
  end if;

  if v_fecha > current_date then
    raise exception 'La fecha del ingreso no puede ser futura' using errcode = '22023';
  end if;
  if v_comprobante is not null and length(v_comprobante) > 100 then
    raise exception 'El comprobante admite hasta 100 caracteres' using errcode = '22023';
  end if;

  if p_lineas is null or jsonb_typeof(p_lineas) <> 'array' or jsonb_array_length(p_lineas) = 0 then
    raise exception 'Agregá al menos un producto para registrar el ingreso' using errcode = '22023';
  end if;
  if jsonb_array_length(p_lineas) > 100 then
    raise exception 'Un ingreso admite hasta 100 productos' using errcode = '22023';
  end if;

  if coalesce(p_actualizar_costo, false)
     and (select private.nivel_seccion('rentabilidad')) <> 'edicion' then
    raise exception 'Tu rol no puede actualizar el costo de los productos' using errcode = '42501';
  end if;

  select coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), u.email::text)
    into v_actor_nombre
    from auth.users u
    left join public.perfiles_usuario pu on pu.user_id = u.id
   where u.id = v_actor;

  select p.razon_social into v_proveedor
    from dominio.proveedores p where p.id = p_proveedor;
  select coalesce(
           (select e.nombre from dominio.empresas e where e.id = p_empresa),
           (select n.nombre from dominio.nombres_compra n where n.id = p_nombre_compra))
    into v_empresa;

  select m.id into v_motivo
    from dominio.motivos_movimiento m
   where m.organizacion_id = v_organizacion
     and lower(btrim(m.nombre)) = 'compra a proveedor'
     and m.activo
     and 'entrada' = any (m.aplica_a);
  if v_motivo is null then
    raise exception 'Falta el motivo «Compra a proveedor» en la organización' using errcode = '22023';
  end if;

  -- La clave de idempotencia es única por organización: dos envíos simultáneos con
  -- la misma clave no crean dos ingresos. El segundo devuelve el primero.
  begin
    insert into dominio.ingresos_mercaderia
      (organizacion_id, empresa_id, nombre_compra_id, proveedor_id, fecha, comprobante,
       clave_idempotencia, actor_id, actor_nombre)
    values
      (v_organizacion, p_empresa, p_nombre_compra, p_proveedor, v_fecha, v_comprobante,
       v_clave, v_actor, v_actor_nombre)
    returning * into v_ingreso;
  exception when unique_violation then
    select * into v_ingreso
      from dominio.ingresos_mercaderia
     where organizacion_id = v_organizacion
       and clave_idempotencia = v_clave;
    if found then
      -- El envío simultáneo que ganó pudo haber entrado en otro depósito: misma regla que el reintento.
      if p_deposito is not null and exists (
        select 1
          from dominio.ingresos_mercaderia_lineas l
          join dominio.movimientos_stock m on m.id = l.movimiento_id
         where l.ingreso_id = v_ingreso.id
           and m.deposito_id is distinct from p_deposito
      ) then
        raise exception 'Este ingreso ya se registró en otro depósito' using errcode = '23505';
      end if;
      return v_ingreso;
    end if;
    raise;
  end;

  for v_linea in select value from jsonb_array_elements(p_lineas) loop
    if jsonb_typeof(v_linea) <> 'object'
       or not (v_linea ? 'producto_id')
       or not (v_linea ? 'cantidad')
       or jsonb_typeof(v_linea -> 'producto_id') <> 'string'
       or jsonb_typeof(v_linea -> 'cantidad') <> 'number'
       or jsonb_typeof(coalesce(v_linea -> 'costo_unitario_usd', 'null'::jsonb)) not in ('number', 'null') then
      raise exception 'Cada línea necesita producto y cantidad; el costo unitario es opcional' using errcode = '22023';
    end if;

    if (v_linea ->> 'producto_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then
      raise exception 'La línea tiene un producto inválido' using errcode = '22023';
    end if;
    if (v_linea ->> 'cantidad') !~ '^[0-9]{1,7}$' then
      raise exception 'La cantidad debe ser un entero mayor a cero' using errcode = '22023';
    end if;
    if (v_linea ->> 'costo_unitario_usd') is not null
       and (v_linea ->> 'costo_unitario_usd') !~ '^[0-9]{1,12}(\.[0-9]{1,2})?$' then
      raise exception 'El costo unitario debe ser un número de hasta dos decimales' using errcode = '22023';
    end if;

    v_producto := (v_linea ->> 'producto_id')::uuid;
    v_cantidad := (v_linea ->> 'cantidad')::integer;
    v_costo := (v_linea ->> 'costo_unitario_usd')::numeric(14, 2);  -- nulo si no vino

    if v_cantidad <= 0 or v_cantidad > 1000000 then
      raise exception 'La cantidad debe ser un entero entre 1 y 1.000.000' using errcode = '22023';
    end if;

    if v_producto = any (v_vistos) then
      raise exception 'No se puede repetir el mismo producto en un ingreso' using errcode = '22023';
    end if;
    v_vistos := array_append(v_vistos, v_producto);

    if not exists (
      select 1 from dominio.productos p
       where p.id = v_producto
         and p.organizacion_id = v_organizacion
         and p.activo
    ) then
      raise exception 'Uno de los productos no existe, está inactivo o es de otra organización' using errcode = '22023';
    end if;

    v_nota := case
      when v_comprobante is null then 'Ingreso de mercadería por proveedor'
      else format('Ingreso de mercadería · comprobante %s', v_comprobante)
    end;

    v_movimiento := (public.registrar_movimiento_stock(
      v_producto, 'entrada', v_cantidad, v_motivo, v_nota, v_fecha, v_deposito
    )).id;

    insert into dominio.ingresos_mercaderia_lineas
      (ingreso_id, organizacion_id, producto_id, cantidad, costo_unitario_usd, movimiento_id)
    values
      (v_ingreso.id, v_organizacion, v_producto, v_cantidad, v_costo, v_movimiento);

    if coalesce(p_actualizar_costo, false) and v_costo is not null then
      insert into dominio.producto_costos (producto_id, organizacion_id, costo)
      values (v_producto, v_organizacion, v_costo)
      on conflict (producto_id) do update
        set costo = excluded.costo,
            organizacion_id = excluded.organizacion_id;
    end if;

    v_unidades := v_unidades + v_cantidad;
    v_productos := v_productos + 1;
  end loop;

  v_detalle := format(
    'Ingreso de mercadería de %s a nombre de %s: %s unidades en %s %s',
    v_proveedor, v_empresa, v_unidades, v_productos,
    case when v_productos = 1 then 'producto' else 'productos' end
  );
  if v_comprobante is not null then
    v_detalle := v_detalle || format(' (comprobante %s)', v_comprobante);
  end if;
  perform private.registrar_actividad('ingreso.registrado', v_detalle, p_empresa);

  return v_ingreso;
end;
$$;

comment on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid) is
  'F-PRV-04/F-PRV-07/F-STK-20: registra un ingreso por proveedor a nombre de una empresa o de un nombre de compra (exactamente uno) y mueve el stock por cada línea, en el depósito de destino elegido (o el por defecto), con registrar_movimiento_stock. Exige edición en Stock; el costo exige edición en Rentabilidad y es opcional por línea.';

revoke execute on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid) from public, anon;
grant execute on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid) to authenticated;

create or replace function public.listar_ingresos_mercaderia(
  p_desde date default null,
  p_hasta date default null,
  p_proveedor uuid default null,
  p_empresa uuid default null,
  p_producto uuid default null,
  p_operador uuid default null,
  p_pagina integer default 1,
  p_tamano integer default 25,
  p_a_nombre uuid default null
)
returns table (
  ingreso_id uuid,
  fecha date,
  creado_en timestamptz,
  estado text,
  comprobante text,
  motivo_anulacion text,
  anulado_en timestamptz,
  producto_id uuid,
  producto_nombre text,
  producto_sku text,
  cantidad integer,
  costo_unitario_usd numeric,
  destino text,
  a_nombre text,
  proveedor text,
  operador text,
  total bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with filas as (
    select
      i.id as ingreso_id,
      i.fecha,
      i.creado_en,
      i.estado,
      i.comprobante,
      i.motivo_anulacion,
      i.anulado_en,
      l.producto_id,
      coalesce(p.nombre, 'Producto no disponible') as producto_nombre,
      p.sku as producto_sku,
      l.cantidad,
      l.costo_unitario_usd,
      coalesce(dep.nombre, 'Depósito no disponible') as destino,
      coalesce(e.nombre, nc.nombre, 'Nombre no disponible') as a_nombre,
      coalesce(pr.razon_social, 'Proveedor no disponible') as proveedor,
      coalesce(nullif(i.actor_nombre, ''), '—') as operador
    from dominio.ingresos_mercaderia i
    join dominio.ingresos_mercaderia_lineas l on l.ingreso_id = i.id
    left join dominio.productos p on p.id = l.producto_id
    left join dominio.movimientos_stock m on m.id = l.movimiento_id
    left join dominio.depositos dep on dep.id = m.deposito_id
    left join dominio.empresas e on e.id = i.empresa_id
    left join dominio.nombres_compra nc on nc.id = i.nombre_compra_id
    left join dominio.proveedores pr on pr.id = i.proveedor_id
    where (p_desde is null or i.fecha >= p_desde)
      and (p_hasta is null or i.fecha <= p_hasta)
      and (p_proveedor is null or i.proveedor_id = p_proveedor)
      and (p_empresa is null or i.empresa_id = p_empresa)
      and (p_a_nombre is null or i.empresa_id = p_a_nombre or i.nombre_compra_id = p_a_nombre)
      and (p_producto is null or l.producto_id = p_producto)
      and (p_operador is null or i.actor_id = p_operador)
  )
  select
    f.ingreso_id, f.fecha, f.creado_en, f.estado, f.comprobante,
    f.motivo_anulacion, f.anulado_en, f.producto_id, f.producto_nombre,
    f.producto_sku, f.cantidad, f.costo_unitario_usd, f.destino, f.a_nombre,
    f.proveedor, f.operador,
    count(*) over () as total
  from filas f
  order by f.creado_en desc, f.ingreso_id, f.producto_nombre
  limit greatest(1, least(coalesce(p_tamano, 25), 100))
  offset (greatest(coalesce(p_pagina, 1), 1) - 1)
    * greatest(1, least(coalesce(p_tamano, 25), 100));
$$;

comment on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) is
  'F-PRV-05/F-STK-20: historial de ingresos con una fila por producto, columna «A nombre de» (empresa o nombre de compra), filtros (p_a_nombre = id de empresa o de nombre), destino según el depósito del movimiento de entrada y total para paginar. RLS del llamador.';

revoke execute on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) from public, anon;
grant execute on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) to authenticated;
