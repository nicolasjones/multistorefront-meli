-- MSF-1106 (F-STK-20, MSF-1108): los ingresos de mercadería pueden ir «a nombre de» un nombre de `dominio.nombres_compra`
-- (Todas las empresas, Mercado Libre, agregados) además de una empresa. Exactamente una de las dos referencias.
--
--   * `ingresos_mercaderia.empresa_id` pasa a nullable; se suma `nombre_compra_id` (FK compuesta con la organización) y un check
--     «exactamente una». Los ingresos anteriores conservan su `empresa_id` (CA-STK-20-2).
--   * `registrar_ingreso_mercaderia` (parte de 20270205110205) acepta `p_nombre_compra`; `listar_ingresos_mercaderia` suma el filtro
--     `p_a_nombre` y devuelve `a_nombre` en lugar de `empresa`; `detalle_ingreso_mercaderia` suma `a_nombre`.
--   * Dependientes de `empresa_id` corregidos: `anular_ingreso_mercaderia` (parte de 20261023120500; el detalle y la actividad usan el
--     nombre y la actividad lleva empresa nula) e `historial_costos_producto` (parte de 20270205110206; un ingreso a nombre de un
--     nombre no está atado a una empresa accesible, así que se ve igual).
--   * `dominio.archivo_ingresos_mercaderia` (historial anterior al sistema) no tiene `empresa_id` ni referencia a una empresa: no cambia.
--   * Cada firma nueva reemplaza a la anterior (`drop function`) y repite `revoke`/`grant`; `ingreso.registrado` e `ingreso.anulado`
--     llevan `empresa_id` nulo si es un nombre.
--
-- Migración aditiva. Reversión (migración posterior): volver a `empresa_id not null` exige reasignar antes los ingresos con nombre
-- (`update dominio.ingresos_mercaderia set empresa_id = <empresa>, nombre_compra_id = null where nombre_compra_id is not null`), luego
-- `alter table dominio.ingresos_mercaderia drop constraint ingresos_mercaderia_a_nombre_ck, alter column empresa_id set not null`
-- y restaurar las firmas de 20270205110205 (registrar), 20261021180200 (listar y detalle), 20261023120500 (anular) y
-- 20270205110206 (historial de costos).

alter table dominio.ingresos_mercaderia
  alter column empresa_id drop not null,
  add column if not exists nombre_compra_id uuid;

alter table dominio.ingresos_mercaderia
  add constraint ingresos_mercaderia_nombre_compra_fk
    foreign key (nombre_compra_id, organizacion_id)
    references dominio.nombres_compra (id, organizacion_id) on delete restrict
    deferrable initially deferred,
  add constraint ingresos_mercaderia_a_nombre_ck
    check (num_nonnulls(empresa_id, nombre_compra_id) = 1);

comment on column dominio.ingresos_mercaderia.nombre_compra_id is
  'F-STK-20: «Compra a nombre de» cuando no es una empresa (Todas las empresas, Mercado Libre, agregado). Exactamente una de empresa_id / nombre_compra_id.';

create index if not exists ingresos_mercaderia_nombre_compra_idx
  on dominio.ingresos_mercaderia (nombre_compra_id, organizacion_id);

-- Exportación total (MSF-817): la columna nueva sale como el resto de la cabecera.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
values ('dominio', 'ingresos_mercaderia', 'nombre_compra_id', true, null)
on conflict do nothing;

drop function if exists public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid);

create or replace function public.registrar_ingreso_mercaderia(
  p_empresa uuid,
  p_proveedor uuid,
  p_fecha date,
  p_comprobante text,
  p_lineas jsonb,
  p_actualizar_costo boolean default false,
  p_clave_idempotencia uuid default null,
  p_nombre_compra uuid default null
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
      v_producto, 'entrada', v_cantidad, v_motivo, v_nota, v_fecha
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

comment on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid) is
  'F-PRV-04/F-PRV-07/F-STK-20: registra un ingreso por proveedor a nombre de una empresa o de un nombre de compra (exactamente uno) y mueve el stock por cada línea con registrar_movimiento_stock. Exige edición en Stock; el costo exige edición en Rentabilidad y es opcional por línea.';

revoke execute on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid) from public, anon;
grant execute on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid) to authenticated;

drop function if exists public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer);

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
      'Depósito principal'::text as destino,
      coalesce(e.nombre, nc.nombre, 'Nombre no disponible') as a_nombre,
      coalesce(pr.razon_social, 'Proveedor no disponible') as proveedor,
      coalesce(nullif(i.actor_nombre, ''), '—') as operador
    from dominio.ingresos_mercaderia i
    join dominio.ingresos_mercaderia_lineas l on l.ingreso_id = i.id
    left join dominio.productos p on p.id = l.producto_id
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
  'F-PRV-05/F-STK-20: historial de ingresos con una fila por producto, columna «A nombre de» (empresa o nombre de compra), filtros (p_a_nombre = id de empresa o de nombre) y total para paginar. RLS del llamador.';

revoke execute on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) from public, anon;
grant execute on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) to authenticated;

create or replace function public.detalle_ingreso_mercaderia(p_ingreso uuid)
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'id', i.id,
    'fecha', i.fecha,
    'creado_en', i.creado_en,
    'estado', i.estado,
    'comprobante', i.comprobante,
    'motivo_anulacion', i.motivo_anulacion,
    'anulado_en', i.anulado_en,
    'empresa', e.nombre,
    'a_nombre', coalesce(e.nombre, nc.nombre),
    'proveedor', pr.razon_social,
    'operador', coalesce(nullif(i.actor_nombre, ''), '—'),
    'lineas', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'producto_id', l.producto_id,
          'producto_nombre', coalesce(p.nombre, 'Producto no disponible'),
          'producto_sku', p.sku,
          'cantidad', l.cantidad,
          'costo_unitario_usd', l.costo_unitario_usd,
          'movimiento_id', l.movimiento_id,
          'movimiento_anulacion_id', l.movimiento_anulacion_id
        )
        order by p.nombre, l.producto_id
      ),
      '[]'::jsonb
    )
  )
  from dominio.ingresos_mercaderia i
  join dominio.ingresos_mercaderia_lineas l on l.ingreso_id = i.id
  left join dominio.productos p on p.id = l.producto_id
  left join dominio.empresas e on e.id = i.empresa_id
  left join dominio.nombres_compra nc on nc.id = i.nombre_compra_id
  left join dominio.proveedores pr on pr.id = i.proveedor_id
  where i.id = p_ingreso
  group by i.id, e.nombre, nc.nombre, pr.razon_social;
$$;

comment on function public.detalle_ingreso_mercaderia(uuid) is
  'F-PRV-05/F-STK-20: detalle de un ingreso con «a_nombre» (empresa o nombre de compra), líneas y movimientos vinculados. RLS del llamador; null si no existe o es de otra organización.';

revoke execute on function public.detalle_ingreso_mercaderia(uuid) from public, anon;
grant execute on function public.detalle_ingreso_mercaderia(uuid) to authenticated;

create or replace function public.anular_ingreso_mercaderia(
  p_ingreso uuid,
  p_motivo text
)
returns dominio.ingresos_mercaderia
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
  v_ingreso dominio.ingresos_mercaderia;
  v_motivo_movimiento uuid;
  v_linea record;
  v_movimiento uuid;
  v_unidades integer := 0;
  v_productos integer := 0;
  v_proveedor text;
  v_empresa text;
  v_detalle text;
begin
  if v_actor is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede anular ingresos de mercadería' using errcode = '42501';
  end if;

  if v_motivo is null or length(v_motivo) < 3 or length(v_motivo) > 500 then
    raise exception 'El motivo de la anulación debe tener entre 3 y 500 caracteres' using errcode = '22023';
  end if;

  select * into v_ingreso
    from dominio.ingresos_mercaderia i
   where i.id = p_ingreso
     and i.organizacion_id = v_organizacion
   for update;

  if not found then
    raise exception 'No encontramos ese ingreso de mercadería' using errcode = '22023';
  end if;
  if v_ingreso.estado = 'anulado' then
    raise exception 'Ese ingreso ya está anulado' using errcode = '22023';
  end if;

  select m.id into v_motivo_movimiento
    from dominio.motivos_movimiento m
   where m.organizacion_id = v_organizacion
     and lower(btrim(m.nombre)) = 'anulación de ingreso de mercadería'
     and m.activo
     and 'salida' = any (m.aplica_a);
  if v_motivo_movimiento is null then
    raise exception 'Falta el motivo «Anulación de ingreso de mercadería» en la organización' using errcode = '22023';
  end if;

  select p.razon_social into v_proveedor
    from dominio.proveedores p where p.id = v_ingreso.proveedor_id;
  select coalesce(
           (select e.nombre from dominio.empresas e where e.id = v_ingreso.empresa_id),
           (select n.nombre from dominio.nombres_compra n where n.id = v_ingreso.nombre_compra_id))
    into v_empresa;

  -- La salida va al depósito donde entró cada línea (no al por defecto de hoy).
  -- Orden por producto: dos anulaciones concurrentes bloquean en el mismo orden y
  -- no se cruzan. Si una salida no tiene stock, la RPC de stock lanza y todo vuelve.
  for v_linea in
    select l.id, l.producto_id, l.cantidad, m.deposito_id
      from dominio.ingresos_mercaderia_lineas l
      join dominio.movimientos_stock m on m.id = l.movimiento_id
     where l.ingreso_id = v_ingreso.id
     order by l.producto_id
  loop
    v_movimiento := (public.registrar_movimiento_stock(
      v_linea.producto_id,
      'salida',
      v_linea.cantidad,
      v_motivo_movimiento,
      format('Anulación del ingreso %s', v_ingreso.id),
      current_date,
      v_linea.deposito_id
    )).id;

    update dominio.ingresos_mercaderia_lineas
       set movimiento_anulacion_id = v_movimiento
     where id = v_linea.id;

    v_unidades := v_unidades + v_linea.cantidad;
    v_productos := v_productos + 1;
  end loop;

  update dominio.ingresos_mercaderia
     set estado = 'anulado',
         motivo_anulacion = v_motivo,
         anulado_por = v_actor,
         anulado_en = now()
   where id = v_ingreso.id
   returning * into v_ingreso;

  v_detalle := format(
    'Anulación del ingreso de mercadería de %s a nombre de %s: %s unidades en %s %s (%s)',
    v_proveedor, v_empresa, v_unidades, v_productos,
    case when v_productos = 1 then 'producto' else 'productos' end,
    v_motivo
  );
  perform private.registrar_actividad('ingreso.anulado', v_detalle, v_ingreso.empresa_id);

  return v_ingreso;
end;
$$;

comment on function public.anular_ingreso_mercaderia(uuid, text) is
  'F-PRV-06/F-STK-20: anula un ingreso registrado (de una empresa o de un nombre de compra) con motivo y revierte el stock por línea. Exige edición en Stock; es atómica.';

revoke execute on function public.anular_ingreso_mercaderia(uuid, text) from public, anon;
grant execute on function public.anular_ingreso_mercaderia(uuid, text) to authenticated;

create or replace function public.historial_costos_producto(
  p_producto_id uuid,
  p_proveedor_id uuid default null
)
returns table (
  proveedor_id uuid,
  proveedor_razon_social text,
  ingreso_id uuid,
  fecha date,
  comprobante text,
  costo_unitario_usd numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  if (select auth.uid()) is null or v_organizacion is null
     or (select private.nivel_seccion('rentabilidad')) not in ('lectura', 'edicion')
     or (select private.nivel_seccion('proveedores')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el historial de costos' using errcode = '42501';
  end if;

  return query
  select i.proveedor_id,
         pr.razon_social,
         i.id,
         i.fecha,
         i.comprobante,
         l.costo_unitario_usd
    from dominio.ingresos_mercaderia_lineas l
    join dominio.ingresos_mercaderia i on i.id = l.ingreso_id
    join dominio.proveedores pr on pr.id = i.proveedor_id
   where l.organizacion_id = v_organizacion
     and i.organizacion_id = v_organizacion
     and l.producto_id = p_producto_id
     and l.costo_unitario_usd is not null
     and i.estado = 'registrado'
     and (i.empresa_id is null or i.empresa_id in (select private.empresas_accesibles()))
     and (p_proveedor_id is null or i.proveedor_id = p_proveedor_id)
   order by i.fecha, i.creado_en, i.id;
end;
$$;

comment on function public.historial_costos_producto(uuid, uuid) is
  'F-PRV-07: evolución del costo de un producto por ingreso registrado con costo (opcionalmente de un proveedor). Exige lectura o edición en Rentabilidad y Proveedores.';

revoke execute on function public.historial_costos_producto(uuid, uuid) from public, anon;
grant execute on function public.historial_costos_producto(uuid, uuid) to authenticated;
