-- F-PRV-11 (MSF-1103, épica MSF-1101, spec specs/MSF-1101-compras-y-reposicion): ingreso de mercadería desde una orden de compra.
--
-- «Nuevo ingreso» puede traer los productos de una orden `emitida`; al registrar, la orden queda `recibida` en la MISMA
-- transacción y se vincula el ingreso:
--   * `dominio.ingresos_mercaderia.orden_compra_id` (nullable) con FK compuesta a la orden y un índice único: una orden se
--     recibe una sola vez (la FK no se evalúa con nulo: el ingreso sin orden no cambia).
--   * `private.recibir_orden_compra(p_orden, p_fecha, p_actor, p_proveedor)`: único punto de transición a `recibida`.
--     La usan el ingreso y «Marcar como recibida» (`cambiar_estado_orden_compra`, que pasa `null` de proveedor). Si la orden
--     no tenía proveedor toma el del ingreso (`coalesce`); uno ya definido nunca se pisa.
--   * `registrar_ingreso_mercaderia` suma `p_orden_compra` al final (parte de 20270701000000, 9 parámetros; el cuerpo no cambia
--     salvo la orden, así los disparadores de stock y los faltantes de MSF-270 siguen igual). La firma de 9 se borra.
--   * `listar_ordenes_para_ingreso` y `lineas_orden_para_ingreso`: el selector «Traer de una orden…» (solo lectura, sin costos).
--   * `listar_ordenes_compra`, `detalle_orden_compra` y `listar_ingresos_mercaderia` enlazan orden e ingreso (RF-PRV-11-7).
--
-- El aviso «llegó tu pedido» NO va acá: se enchufa en `private.recibir_orden_compra` en F-PRV-12 (MSF-1104).
--
-- Esquemas (Principio VII), verificado tabla por tabla:
--   dominio.ingresos_mercaderia   dominio (ALTERADA)   negocio: `orden_compra_id` nuevo.
--   dominio.ordenes_compra        dominio (existente)  sin cambios de esquema; la transición a `recibida` la hace la función privada.
--   dominio.ordenes_compra_items, dominio.proveedores, dominio.productos, dominio.empresas  existentes, solo lectura.
--   public.usuarios_organizacion, public.perfiles_usuario  plataforma, solo lectura (nombre de «pedido por», sin correo).
-- Las funciones son de plataforma/API: RPC en `public`, ayuda en `private`. Ninguna tabla nueva.
--
-- Seguridad: cada RPC usa la organización y la persona de la sesión (nunca un argumento), exige Stock en `edicion` para
-- escribir y para los selectores, y filtra por las empresas accesibles. `anon` no ejecuta nada; la función privada no se
-- concede a `authenticated`. Las firmas reemplazadas se quitan con `drop function`.
--
-- La FK nueva es `deferrable initially deferred`: la baja de una organización borra en cascada ingresos y órdenes y el orden
-- entre ambos no está definido (mismo criterio que 20270324120300).
--
-- Migración aditiva. Reversión (migración posterior documentada):
--   * `drop function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid);` y
--     recrear la de 9 parámetros de 20270701000000; restaurar `cambiar_estado_orden_compra` de 20270347000100 y
--     `listar_ordenes_compra`, `detalle_orden_compra` de 20270714000000 y `listar_ingresos_mercaderia` de 20270701000000
--     (con `drop function` de las nuevas antes).
--   * `drop function public.listar_ordenes_para_ingreso(uuid); drop function public.lineas_orden_para_ingreso(uuid);`
--     `drop function private.recibir_orden_compra(uuid, date, uuid, uuid);`
--   * `delete from private.exportacion_total_columnas where tabla = 'ingresos_mercaderia' and columna = 'orden_compra_id';`
--   * `delete from public.tipos_evento_actividad where tipo = 'orden_compra.recibida'` solo si no tiene filas (Actividad es inalterable).
--   * La columna `orden_compra_id` se puede dejar sin uso: no se destruye nada aquí.

-- ============================================================================
-- Vínculo ingreso -> orden
-- ============================================================================

alter table dominio.ingresos_mercaderia
  add column if not exists orden_compra_id uuid;

alter table dominio.ingresos_mercaderia
  add constraint ingresos_mercaderia_orden_compra_fk
    foreign key (orden_compra_id, organizacion_id)
    references dominio.ordenes_compra (id, organizacion_id)
    deferrable initially deferred;

comment on column dominio.ingresos_mercaderia.orden_compra_id is
  'Orden de compra que este ingreso recibió (F-PRV-11); nulo si el ingreso no vino de una orden. Una orden se recibe una sola vez.';

-- Único por orden (y cubre la FK compuesta): los nulos no chocan entre sí.
create unique index if not exists ingresos_mercaderia_orden_compra_uq
  on dominio.ingresos_mercaderia (orden_compra_id, organizacion_id);

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
values
  ('dominio', 'ingresos_mercaderia', 'orden_compra_id', true, null)
on conflict do nothing;

-- No sensible: el detalle lleva solo el número de la orden, sin proveedor ni texto libre.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('orden_compra.recibida', false, 'Una orden de compra se recibió (por un ingreso de mercadería o al marcarla como recibida)')
on conflict (tipo) do nothing;

-- ============================================================================
-- Única transición a «recibida»
-- ============================================================================
-- Sin grant a `authenticated`: solo la llaman `registrar_ingreso_mercaderia` y `cambiar_estado_orden_compra` (security
-- definer). Bloquea la fila de la orden, exige `emitida` y empresa accesible, valida el proveedor y la fecha y deja la orden
-- `recibida`. Cualquier error revierte también el ingreso que la llamó.

create function private.recibir_orden_compra(
  p_orden uuid,
  p_fecha date,
  p_actor uuid,
  p_proveedor uuid default null
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_orden dominio.ordenes_compra;
  v_fecha date := coalesce(p_fecha, current_date);
  v_filas integer;
begin
  if p_actor is null or v_organizacion is null then
    raise exception 'Tu rol no puede recibir órdenes de compra' using errcode = '42501';
  end if;

  select o.* into v_orden
    from dominio.ordenes_compra o
   where o.id = p_orden
     and o.organizacion_id = v_organizacion
     and o.empresa_id in (select private.empresas_accesibles())
   for update of o;
  if not found then
    raise exception 'No tenés acceso a esa orden de compra' using errcode = '42501';
  end if;

  if v_orden.estado <> 'emitida' then
    raise exception 'La orden % ya no está pendiente de recibir: otra persona la recibió o la anuló', v_orden.numero
      using errcode = '22023';
  end if;

  if v_fecha > current_date then
    raise exception 'La fecha de recepción no puede ser futura' using errcode = '22023';
  end if;
  if v_fecha < v_orden.fecha then
    raise exception 'La fecha del ingreso no puede ser anterior a la de la orden % (%)',
      v_orden.numero, to_char(v_orden.fecha, 'DD/MM') using errcode = '22023';
  end if;

  -- El proveedor que llega debe ser activo y de la organización de la orden, aunque la orden ya tenga el suyo.
  if p_proveedor is not null and not exists (
    select 1 from dominio.proveedores p
     where p.id = p_proveedor
       and p.organizacion_id = v_orden.organizacion_id
       and p.activo
  ) then
    raise exception 'Elegí un proveedor activo de la organización' using errcode = '22023';
  end if;

  -- Un proveedor ya definido nunca se pisa; si la orden no tenía, toma el del ingreso.
  update dominio.ordenes_compra
     set estado = 'recibida',
         fecha_recepcion = v_fecha,
         proveedor_id = coalesce(proveedor_id, p_proveedor)
   where id = v_orden.id
     and estado = 'emitida';
  get diagnostics v_filas = row_count;
  if v_filas <> 1 then
    raise exception 'La orden % ya no está pendiente de recibir', v_orden.numero using errcode = '22023';
  end if;

  perform private.registrar_actividad(
    'orden_compra.recibida',
    format('Recibió la orden %s', v_orden.numero),
    v_orden.empresa_id
  );

  -- F-PRV-12 (MSF-1104): acá se encola el aviso «llegó tu pedido» a `pedido_por` (con `p_actor` para no avisar a quien ya
  -- sabe). Hoy no se avisa.
end;
$$;

comment on function private.recibir_orden_compra(uuid, date, uuid, uuid) is
  'F-PRV-11: única transición de una orden emitida a recibida (fecha de recepción entre la de la orden y hoy; la orden sin proveedor toma p_proveedor). La usan el ingreso de mercadería y «Marcar como recibida». Sin grant a authenticated.';

revoke execute on function private.recibir_orden_compra(uuid, date, uuid, uuid) from public, anon, authenticated;

-- ============================================================================
-- «Marcar como recibida»: reutiliza la transición única
-- ============================================================================
-- Mismo cuerpo y firma que 20270347000100; cambia solo el bloqueo de la fila y la rama «recibida».

create or replace function public.cambiar_estado_orden_compra(
  p_orden uuid,
  p_estado text,
  p_fecha_recepcion date default null,
  p_motivo text default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_orden dominio.ordenes_compra;
  v_motivo text := nullif(btrim(coalesce(p_motivo, '')), '');
begin
  if v_actor is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar el estado de una orden de compra' using errcode = '42501';
  end if;

  if p_estado not in ('recibida', 'anulada') then
    raise exception 'El estado tiene que ser «recibida» o «anulada»' using errcode = '22023';
  end if;

  -- La fila se bloquea: una recepción y una anulación (o un ingreso) simultáneos no se pisan.
  select o.* into v_orden
    from dominio.ordenes_compra o
   where o.id = p_orden
     and o.organizacion_id = v_organizacion
     and o.empresa_id in (select private.empresas_accesibles())
   for update of o;
  if not found then
    raise exception 'La orden no existe' using errcode = '22023';
  end if;

  -- Idempotente: repetir la transición deja la orden como está.
  if v_orden.estado = p_estado then
    return v_orden.id;
  end if;
  if v_orden.estado <> 'emitida' then
    raise exception 'Esa orden ya está cerrada: no se cambia más' using errcode = '22023';
  end if;

  if p_estado = 'recibida' then
    if p_fecha_recepcion is not null
       and (p_fecha_recepcion > current_date or p_fecha_recepcion < v_orden.fecha) then
      raise exception 'La fecha de recepción no puede ser futura ni anterior a la de la orden' using errcode = '22023';
    end if;
    perform private.recibir_orden_compra(v_orden.id, p_fecha_recepcion, v_actor, null);
  else
    if v_motivo is null or length(v_motivo) < 3 or length(v_motivo) > 500 then
      raise exception 'El motivo debe tener entre 3 y 500 caracteres' using errcode = '22023';
    end if;
    update dominio.ordenes_compra
       set estado = 'anulada',
           motivo_anulacion = v_motivo,
           anulado_por = v_actor,
           anulado_en = now()
     where id = v_orden.id;
  end if;

  return v_orden.id;
end;
$$;

comment on function public.cambiar_estado_orden_compra(uuid, text, date, text) is
  'F-PRV-09: marca la orden como recibida (con fecha entre la de la orden y hoy; pasa por private.recibir_orden_compra) o la anula (con motivo). Solo órdenes de empresas accesibles para la persona. No mueve stock: la mercadería entra por Ingreso de mercadería. Exige edición en Stock.';

revoke execute on function public.cambiar_estado_orden_compra(uuid, text, date, text) from public, anon;
grant execute on function public.cambiar_estado_orden_compra(uuid, text, date, text) to authenticated;

-- ============================================================================
-- Registrar el ingreso (con o sin orden)
-- ============================================================================

drop function if exists public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid);

create function public.registrar_ingreso_mercaderia(
  p_empresa uuid,
  p_proveedor uuid,
  p_fecha date,
  p_comprobante text,
  p_lineas jsonb,
  p_actualizar_costo boolean default false,
  p_clave_idempotencia uuid default null,
  p_nombre_compra uuid default null,
  p_deposito uuid default null,
  p_orden_compra uuid default null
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
  v_orden dominio.ordenes_compra;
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

  -- Ingreso desde una orden (F-PRV-11): la fila de la orden se bloquea hasta el final, así dos ingresos (o un ingreso y
  -- «Marcar como recibida») de la misma orden no pasan a la vez: el segundo espera y después la ve ya cerrada. Lo que no se
  -- ve (otra organización, otra empresa sin acceso) se rechaza con 42501 sin revelar si existe.
  if p_orden_compra is not null then
    select o.* into v_orden
      from dominio.ordenes_compra o
     where o.id = p_orden_compra
       and o.organizacion_id = v_organizacion
       and o.empresa_id in (select private.empresas_accesibles())
     for update of o;
    if not found then
      raise exception 'No tenés acceso a esa orden de compra' using errcode = '42501';
    end if;
    if v_orden.estado <> 'emitida' then
      raise exception 'La orden % ya no está pendiente de recibir: otra persona la recibió o la anuló', v_orden.numero
        using errcode = '22023';
    end if;
    if v_fecha < v_orden.fecha then
      raise exception 'La fecha del ingreso no puede ser anterior a la de la orden % (%)',
        v_orden.numero, to_char(v_orden.fecha, 'DD/MM') using errcode = '22023';
    end if;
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
       clave_idempotencia, actor_id, actor_nombre, orden_compra_id)
    values
      (v_organizacion, p_empresa, p_nombre_compra, p_proveedor, v_fecha, v_comprobante,
       v_clave, v_actor, v_actor_nombre, p_orden_compra)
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
    -- Sin ingreso con esa clave, el choque es el de la orden (índice único): otro ingreso ya la recibió.
    if p_orden_compra is not null then
      raise exception 'La orden % ya tiene un ingreso registrado', v_orden.numero using errcode = '22023';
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

  -- La orden pasa a «recibida» en la misma transacción: si falla (por ejemplo, el proveedor), todo el ingreso se revierte.
  -- Es el único punto de transición a «recibida»: «Marcar como recibida» usa la misma función.
  if p_orden_compra is not null then
    perform private.recibir_orden_compra(p_orden_compra, v_fecha, v_actor, p_proveedor);
  end if;

  v_detalle := format(
    'Ingreso de mercadería de %s a nombre de %s: %s unidades en %s %s',
    v_proveedor, v_empresa, v_unidades, v_productos,
    case when v_productos = 1 then 'producto' else 'productos' end
  );
  if v_comprobante is not null then
    v_detalle := v_detalle || format(' (comprobante %s)', v_comprobante);
  end if;
  if p_orden_compra is not null then
    v_detalle := v_detalle || format(' · orden %s', v_orden.numero);
  end if;
  perform private.registrar_actividad('ingreso.registrado', v_detalle, p_empresa);

  return v_ingreso;
end;
$$;

comment on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid) is
  'F-PRV-04/F-PRV-07/F-STK-20: registra un ingreso por proveedor a nombre de una empresa o de un nombre de compra (exactamente uno) y mueve el stock por cada línea, en el depósito de destino elegido (o el por defecto), con registrar_movimiento_stock. Exige edición en Stock; el costo exige edición en Rentabilidad y es opcional por línea.';


comment on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid) is
  'F-PRV-04/F-PRV-07/F-STK-20/F-PRV-11: registra un ingreso por proveedor a nombre de una empresa o de un nombre de compra (exactamente uno) y mueve el stock por cada línea, en el depósito de destino elegido (o el por defecto). Con p_orden_compra recibe esa orden emitida (y de una empresa accesible) en la misma transacción y la vincula. Exige edición en Stock; el costo exige edición en Rentabilidad y es opcional por línea.';

revoke execute on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid) from public, anon;
grant execute on function public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid) to authenticated;

-- ============================================================================
-- Selector «Traer de una orden…» y sus líneas (solo lectura, sin costos)
-- ============================================================================

create function public.listar_ordenes_para_ingreso(p_empresa uuid default null)
returns table (
  orden_id uuid,
  numero integer,
  fecha date,
  empresa_id uuid,
  empresa text,
  proveedor_id uuid,
  proveedor text,
  pedido_por_nombre text,
  lineas integer
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    o.id,
    o.numero,
    o.fecha,
    o.empresa_id,
    coalesce(e.nombre, 'Empresa no disponible'),
    o.proveedor_id,
    case when o.proveedor_id is null then null
         else coalesce(pr.razon_social, 'Proveedor no disponible') end,
    private.nombre_miembro_orden(o.pedido_por),
    (select count(*)::integer from dominio.ordenes_compra_items i where i.orden_id = o.id)
  from dominio.ordenes_compra o
  left join dominio.empresas e on e.id = o.empresa_id
  left join dominio.proveedores pr on pr.id = o.proveedor_id
  where o.organizacion_id = (select private.organizacion_id())
    and o.estado = 'emitida'
    and o.empresa_id in (select private.empresas_accesibles())
    and (p_empresa is null or o.empresa_id = p_empresa)
    and (select private.nivel_seccion('stock')) = 'edicion'
  order by o.fecha desc, o.numero desc, o.id
  limit 100;
$$;

comment on function public.listar_ordenes_para_ingreso(uuid) is
  'F-PRV-11: hasta 100 órdenes emitidas de las empresas accesibles (número, empresa, proveedor o null, pedido por, cantidad de líneas) para «Traer de una orden…». Sin costos. Exige edición en Stock.';

revoke execute on function public.listar_ordenes_para_ingreso(uuid) from public, anon;
grant execute on function public.listar_ordenes_para_ingreso(uuid) to authenticated;

create function public.lineas_orden_para_ingreso(p_orden uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_orden dominio.ordenes_compra;
  v_proveedor text;
begin
  if (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede registrar ingresos de mercadería' using errcode = '42501';
  end if;

  select o.* into v_orden
    from dominio.ordenes_compra o
   where o.id = p_orden
     and o.organizacion_id = (select private.organizacion_id())
     and o.empresa_id in (select private.empresas_accesibles());
  if not found then
    raise exception 'No tenés acceso a esa orden de compra' using errcode = '42501';
  end if;
  if v_orden.estado <> 'emitida' then
    raise exception 'La orden % ya no está pendiente de recibir: otra persona la recibió o la anuló', v_orden.numero
      using errcode = '22023';
  end if;

  select pr.razon_social into v_proveedor
    from dominio.proveedores pr where pr.id = v_orden.proveedor_id;

  return jsonb_build_object(
    'orden_id', v_orden.id,
    'numero', v_orden.numero,
    'fecha', v_orden.fecha,
    'proveedor_id', v_orden.proveedor_id,
    'proveedor', v_proveedor,
    'lineas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'producto_id', i.producto_id, 'sku', pr.sku, 'nombre', pr.nombre, 'cantidad', i.cantidad)
             order by pr.nombre, i.producto_id)
        from dominio.ordenes_compra_items i
        join dominio.productos pr on pr.id = i.producto_id and pr.organizacion_id = v_orden.organizacion_id
       where i.orden_id = v_orden.id and pr.activo
    ), '[]'::jsonb),
    'omitidos', coalesce((
      select jsonb_agg(jsonb_build_object(
               'producto_id', i.producto_id, 'sku', pr.sku, 'nombre', pr.nombre, 'cantidad', i.cantidad)
             order by pr.nombre, i.producto_id)
        from dominio.ordenes_compra_items i
        join dominio.productos pr on pr.id = i.producto_id and pr.organizacion_id = v_orden.organizacion_id
       where i.orden_id = v_orden.id and not pr.activo
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.lineas_orden_para_ingreso(uuid) is
  'F-PRV-11: productos activos de una orden emitida accesible (producto, SKU, nombre, cantidad pedida) y, aparte, los omitidos por estar inactivos; con el proveedor de la orden (null = sin definir). Sin costos. Exige edición en Stock; 42501 si la orden no es visible, 22023 si ya no está emitida.';

revoke execute on function public.lineas_orden_para_ingreso(uuid) from public, anon;
grant execute on function public.lineas_orden_para_ingreso(uuid) to authenticated;

-- ============================================================================
-- Enlace orden <-> ingreso en el listado y el detalle de órdenes
-- ============================================================================
-- `listar_ordenes_compra` cambia su tipo de retorno (suma `ingreso_id` e `ingreso_fecha`): se borra y se recrea con los mismos
-- argumentos. El cuerpo es el de 20270714000000 más el left join al ingreso.

drop function if exists public.listar_ordenes_compra(text, uuid, uuid, integer, integer);

create function public.listar_ordenes_compra(
  p_estado text default null,
  p_empresa uuid default null,
  p_proveedor uuid default null,
  p_desde integer default 0,
  p_limite integer default 25
)
returns table (
  orden_id uuid,
  numero integer,
  fecha date,
  estado text,
  proveedor text,
  empresa text,
  pedido_por_nombre text,
  unidades integer,
  fecha_recepcion date,
  motivo_anulacion text,
  ingreso_id uuid,
  ingreso_fecha date,
  total bigint
)
language sql
stable
security invoker
set search_path = ''
as $$
  with cabeceras as (
    select
      o.id as orden_id,
      o.numero,
      o.fecha,
      o.estado,
      -- Sin proveedor = null («Sin definir» lo dibuja la pantalla); con proveedor que ya no se ve, un texto neutro.
      case when o.proveedor_id is null then null
           else coalesce(pb.razon_social, 'Proveedor no disponible') end as proveedor,
      coalesce(e.nombre, 'Empresa no disponible') as empresa,
      private.nombre_miembro_orden(o.pedido_por) as pedido_por_nombre,
      coalesce((
        select sum(i.cantidad)
          from dominio.ordenes_compra_items i
         where i.orden_id = o.id
      ), 0)::integer as unidades,
      o.fecha_recepcion,
      o.motivo_anulacion,
      ing.id as ingreso_id,
      ing.fecha as ingreso_fecha
    from dominio.ordenes_compra o
    left join public.proveedores_basico pb on pb.id = o.proveedor_id
    left join dominio.empresas e on e.id = o.empresa_id
    left join dominio.ingresos_mercaderia ing
      on ing.orden_compra_id = o.id and ing.organizacion_id = o.organizacion_id
    where (p_estado is null or o.estado = p_estado)
      and (p_empresa is null or o.empresa_id = p_empresa)
      and (p_proveedor is null or o.proveedor_id = p_proveedor)
  )
  select
    c.orden_id, c.numero, c.fecha, c.estado, c.proveedor, c.empresa, c.pedido_por_nombre, c.unidades,
    c.fecha_recepcion, c.motivo_anulacion, c.ingreso_id, c.ingreso_fecha,
    count(*) over () as total
  from cabeceras c
  order by c.fecha desc, c.numero desc, c.orden_id
  limit greatest(1, least(coalesce(p_limite, 25), 200))
  offset greatest(coalesce(p_desde, 0), 0);
$$;

comment on function public.listar_ordenes_compra(text, uuid, uuid, integer, integer) is
  'F-PRV-10/F-PRV-11: listado por tandas (p_desde >= 0, p_limite de 1 a 200) de órdenes de compra con número, proveedor (null = sin definir), «pedido por», el ingreso que la recibió (si hubo) y el total de filas; filtros por estado, empresa y proveedor. RLS del llamador.';

revoke execute on function public.listar_ordenes_compra(text, uuid, uuid, integer, integer) from public, anon;
grant execute on function public.listar_ordenes_compra(text, uuid, uuid, integer, integer) to authenticated;

-- Mismo cuerpo y firma que 20270714000000 con el ingreso que recibió la orden.
create or replace function public.detalle_orden_compra(p_orden uuid)
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'id', o.id,
    'numero', o.numero,
    'fecha', o.fecha,
    'estado', o.estado,
    'observaciones', o.observaciones,
    'fecha_recepcion', o.fecha_recepcion,
    'motivo_anulacion', o.motivo_anulacion,
    'empresa', e.nombre,
    'proveedor_id', o.proveedor_id,
    'proveedor', case when o.proveedor_id is null then null
                      else coalesce(pb.razon_social, 'Proveedor no disponible') end,
    'pedido_por', o.pedido_por,
    'pedido_por_nombre', private.nombre_miembro_orden(o.pedido_por),
    'ingreso_id', ing.id,
    'ingreso_fecha', ing.fecha,
    'lineas', coalesce(
      jsonb_agg(
        jsonb_build_object(
          'producto_id', i.producto_id,
          'producto_nombre', coalesce(pr.nombre, 'Producto no disponible'),
          'producto_sku', pr.sku,
          'cantidad', i.cantidad
        )
        order by pr.nombre, i.producto_id
      ),
      '[]'::jsonb
    )
  )
  from dominio.ordenes_compra o
  join dominio.ordenes_compra_items i on i.orden_id = o.id
  left join dominio.productos pr on pr.id = i.producto_id
  left join dominio.empresas e on e.id = o.empresa_id
  left join public.proveedores_basico pb on pb.id = o.proveedor_id
  left join dominio.ingresos_mercaderia ing
    on ing.orden_compra_id = o.id and ing.organizacion_id = o.organizacion_id
  where o.id = p_orden
    and o.organizacion_id = (select private.organizacion_id())
    and o.empresa_id in (select private.empresas_accesibles())
    and (select private.nivel_seccion('stock')) in ('lectura', 'edicion')
  group by o.id, e.nombre, pb.razon_social, ing.id, ing.fecha;
$$;

comment on function public.detalle_orden_compra(uuid) is
  'F-PRV-10/F-PRV-11: detalle de una orden de compra con número, proveedor (null = sin definir), «pedido por», el ingreso que la recibió (si hubo) y sus líneas. Es security definer para que el nombre del producto salga con permiso solo de Stock: filtra por la organización de la sesión y por las empresas accesibles y exige lectura de Stock; null si no existe o está fuera del alcance.';

revoke execute on function public.detalle_orden_compra(uuid) from public, anon;
grant execute on function public.detalle_orden_compra(uuid) to authenticated;

-- ============================================================================
-- Historial de ingresos: número de la orden de cada ingreso
-- ============================================================================
-- Cambia el tipo de retorno (suma `orden_compra_id` y `orden_numero`): se borra y se recrea con los mismos argumentos.

drop function if exists public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid);

create function public.listar_ingresos_mercaderia(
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
  orden_compra_id uuid,
  orden_numero integer,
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
      coalesce(nullif(i.actor_nombre, ''), '—') as operador,
      i.orden_compra_id,
      oc.numero as orden_numero
    from dominio.ingresos_mercaderia i
    join dominio.ingresos_mercaderia_lineas l on l.ingreso_id = i.id
    left join dominio.productos p on p.id = l.producto_id
    left join dominio.movimientos_stock m on m.id = l.movimiento_id
    left join dominio.depositos dep on dep.id = m.deposito_id
    left join dominio.empresas e on e.id = i.empresa_id
    left join dominio.nombres_compra nc on nc.id = i.nombre_compra_id
    left join dominio.proveedores pr on pr.id = i.proveedor_id
    left join dominio.ordenes_compra oc on oc.id = i.orden_compra_id and oc.organizacion_id = i.organizacion_id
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
    f.proveedor, f.operador, f.orden_compra_id, f.orden_numero,
    count(*) over () as total
  from filas f
  order by f.creado_en desc, f.ingreso_id, f.producto_nombre
  limit greatest(1, least(coalesce(p_tamano, 25), 100))
  offset (greatest(coalesce(p_pagina, 1), 1) - 1)
    * greatest(1, least(coalesce(p_tamano, 25), 100));
$$;

comment on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) is
  'F-PRV-05/F-STK-20: historial de ingresos con una fila por producto, columna «A nombre de» (empresa o nombre de compra), filtros (p_a_nombre = id de empresa o de nombre), destino según el depósito del movimiento de entrada, la orden de compra que recibió cada ingreso (id y número) y total para paginar. RLS del llamador.';

revoke execute on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) from public, anon;
grant execute on function public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid) to authenticated;

