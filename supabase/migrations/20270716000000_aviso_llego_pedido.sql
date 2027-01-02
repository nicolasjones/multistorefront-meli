-- F-PRV-12 (MSF-1104, épica MSF-1101): aviso «Llegó tu pedido» cuando una orden de compra pasa a `recibida`.
--
-- Esquema (Principio VII): no crea tablas ni columnas. Toca funciones de plataforma (`private`/`public`) y agrega una fila al
-- catálogo `public.tipos_aviso`:
--   * Tipo `orden_compra_recibida` («Llegó tu pedido»): sección `stock`, canal `cola_correo` (campanita y correo salen de la misma
--     fila, así que apagarlo en «Avisos por correo» apaga ambos; quien no tiene correo registrado no lo recibe) y destino base
--     `/stock/ordenes-compra` (regla de avisos MSF-1141).
--   * `private.emitir_aviso` suma un sexto parámetro opcional `p_user_id`: con él el único destinatario posible es esa persona y
--     **pasa por los mismos filtros** que todos (activa en la organización, con correo, con acceso a la sección, con acceso a
--     la empresa si viene y con la preferencia encendida). Otra organización, inactiva o sin acceso = 0 filas. Se hace `drop` de
--     la firma de 5 parámetros (un `create or replace` dejaría dos sobrecargas ambiguas) y se recrea con 6, con el cuerpo
--     vigente de 20270707000300 (rechazo de los tipos que no son de cola de correo incluido).
--   * `private.recibir_orden_compra` (20270715000000, única transición a `recibida`) encola el aviso a «Pedido por» al final de
--     la transición. Mismo retorno y firma: `create or replace`.
--   * `public.persona_avisada_orden_compra(p_orden)`: nombre de la persona a quien se avisó de esa orden (o null) para que el
--     formulario de ingreso diga «le avisamos a <nombre>» solo si el aviso se encoló (RF-PRV-11-4). Solo lectura; no devuelve
--     el correo. Evita cambiar el retorno público de `registrar_ingreso_mercaderia`.
--
-- Migración aditiva. Reversión (migración posterior):
--   * `drop function public.persona_avisada_orden_compra(uuid);`
--   * volver a crear `private.recibir_orden_compra` con el cuerpo de 20270715000000 (sin el bloque del aviso);
--   * `drop function private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid);` y recrear la de 5 parámetros con el cuerpo de
--     20270707000300 (más su `comment` y su `revoke`);
--   * `delete from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida';`
--     `delete from public.preferencias_aviso where tipo_aviso = 'orden_compra_recibida';`
--     `delete from public.tipos_aviso where clave = 'orden_compra_recibida';`.

-- ============================================================================
-- Tipo de aviso
-- ============================================================================
insert into public.tipos_aviso (clave, nombre, seccion, canal, destino_base) values
  ('orden_compra_recibida', 'Llegó tu pedido', 'stock', 'cola_correo', '/stock/ordenes-compra')
on conflict (clave) do nothing;

-- ============================================================================
-- emitir_aviso con destinatario único opcional
-- ============================================================================
drop function if exists private.emitir_aviso(text, uuid, jsonb, uuid, text);

create function private.emitir_aviso(
  p_tipo text,
  p_organizacion uuid,
  p_datos jsonb,
  p_empresa uuid default null,
  p_destino text default null,
  p_user_id uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seccion text;
  v_canal text;
  v_destinatario uuid;
  v_encolados integer := 0;
  v_grupo uuid;
  v_vence timestamptz;
begin
  select t.seccion, t.canal into v_seccion, v_canal from public.tipos_aviso t where t.clave = p_tipo;
  if not found then
    raise exception 'Tipo de aviso desconocido' using errcode = '22023';
  end if;
  -- MSF-1143: la cola de correo es solo de los tipos cola_correo; los de campana se emiten con emitir_notificacion.
  if v_canal <> 'cola_correo' then
    raise exception 'El tipo de aviso no es de cola de correo' using errcode = '22023';
  end if;

  -- Nunca se amplía el alcance por error: una empresa de otra organización no emite.
  if p_empresa is not null and not exists (
    select 1 from dominio.empresas e
    where e.id = p_empresa and e.organizacion_id = p_organizacion
  ) then
    raise exception 'La empresa no pertenece a la organización' using errcode = '22023';
  end if;

  for v_destinatario in
    select u.user_id
    from public.usuarios_organizacion u
    join auth.users a on a.id = u.user_id
    where u.organizacion_id = p_organizacion
      and u.estado = 'activo'
      -- MSF-1104: `p_user_id` solo reduce el conjunto de destinatarios válidos; una persona ajena a la organización no recibe nada.
      and (p_user_id is null or u.user_id = p_user_id)
      and btrim(coalesce(a.email, '')) <> ''
      and private.nivel_seccion_de_usuario(u.user_id, v_seccion) <> 'ninguno'
      and (
        p_empresa is null
        or exists (
          select 1 from private.empresas_accesibles_de_usuario(u.user_id) ea(id)
          where ea.id = p_empresa
        )
      )
      and coalesce(
        (select p.activo from public.preferencias_aviso p
          where p.user_id = u.user_id and p.tipo_aviso = p_tipo),
        true
      )
  loop
    -- Evita que dos emisiones simultáneas abran dos grupos para lo mismo.
    perform pg_advisory_xact_lock(hashtextextended(v_destinatario::text || ':' || p_tipo, 0));

    v_grupo := null;
    select a.grupo_id, a.ventana_vence_en into v_grupo, v_vence
    from public.avisos_pendientes a
    where a.user_id = v_destinatario
      and a.tipo_aviso = p_tipo
      and a.organizacion_id = p_organizacion
      and a.estado = 'pendiente'
      and a.ventana_vence_en > now()
    order by a.ventana_vence_en desc
    limit 1;

    if v_grupo is null then
      v_grupo := gen_random_uuid();
      v_vence := now() + (select private.ventana_agrupacion_aviso());
    end if;

    insert into public.avisos_pendientes
      (organizacion_id, user_id, tipo_aviso, grupo_id, datos, ventana_vence_en, creado_en, destino, empresa_id)
    values
      -- clock_timestamp(): el orden de llegada del detalle no se pierde entre avisos de una misma transacción.
      (p_organizacion, v_destinatario, p_tipo, v_grupo, coalesce(p_datos, '{}'::jsonb), v_vence, clock_timestamp(), p_destino, p_empresa);
    v_encolados := v_encolados + 1;
  end loop;

  return v_encolados;
end;
$$;

comment on function private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid) is
  'Encola un aviso para cada destinatario con acceso a la sección del tipo y preferencia encendida, agrupando por destinatario + tipo en la ventana de private.ventana_agrupacion_aviso(). Con p_empresa, solo destinatarios con acceso a esa empresa (y el aviso la guarda). Con p_destino, el aviso lleva a esa ruta interna (formato cerrado, lo verifica un check). Con p_user_id, el único destinatario posible es esa persona y pasa por los mismos filtros (activa en la organización, con correo, con acceso a la sección y a la empresa, preferencia encendida): si no los cumple, 0 filas. Rechaza los tipos que no son de cola de correo. Devuelve la cantidad de destinatarios. Solo para funciones security definer de otros componentes.';

revoke execute on function private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid) from public, anon, authenticated;

-- ============================================================================
-- Única transición a «recibida», ahora con el aviso
-- ============================================================================
-- Mismo cuerpo y firma que 20270715000000; suma al final el encolado del aviso a «Pedido por». La transición (`update ... where
-- estado = 'emitida'` sobre la fila bloqueada) ocurre una sola vez por orden, así que el aviso también: un reintento falla antes de
-- llegar acá. Un fallo al encolar se aísla en su propio bloque y nunca revierte la recepción ni el ingreso (RF-PRV-12-3).

create or replace function private.recibir_orden_compra(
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
  v_proveedor_nombre text;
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

  -- F-PRV-12: «Llegó tu pedido» a quien pidió, salvo que sea quien recibe. `emitir_aviso` descarta a la persona que dejó la
  -- organización, que perdió Stock o la empresa de la orden, que apagó el tipo o que no tiene correo (0 filas, sin error).
  -- `datos` lleva solo número, proveedor y fecha: sin costos, precios ni observaciones (RF-PRV-12-1).
  if v_orden.pedido_por is not null and v_orden.pedido_por is distinct from p_actor then
    begin
      select pr.razon_social into v_proveedor_nombre
        from dominio.ordenes_compra o
        join dominio.proveedores pr on pr.id = o.proveedor_id
       where o.id = v_orden.id;

      perform private.emitir_aviso(
        'orden_compra_recibida',
        v_orden.organizacion_id,
        jsonb_build_object(
          'Orden', v_orden.numero,
          'Proveedor', coalesce(v_proveedor_nombre, 'sin proveedor'),
          'Recibida el', to_char(v_fecha, 'DD/MM/YYYY')
        ),
        v_orden.empresa_id,
        '/stock/ordenes-compra?orden=' || v_orden.id::text,
        v_orden.pedido_por
      );
    exception when others then
      -- Solo el sqlstate: `sqlerrm` podría traer datos de la organización.
      raise warning 'No se pudo encolar el aviso de la orden recibida: %', sqlstate;
    end;
  end if;
end;
$$;

comment on function private.recibir_orden_compra(uuid, date, uuid, uuid) is
  'F-PRV-11/F-PRV-12: única transición de una orden emitida a recibida (fecha de recepción entre la de la orden y hoy; la orden sin proveedor toma p_proveedor). La usan el ingreso de mercadería y «Marcar como recibida». Al terminar encola «Llegó tu pedido» a «Pedido por» si no es quien recibe; un fallo del aviso no revierte nada. Sin grant a authenticated.';

revoke execute on function private.recibir_orden_compra(uuid, date, uuid, uuid) from public, anon, authenticated;

-- ============================================================================
-- ¿A quién se le avisó? (para el mensaje del ingreso)
-- ============================================================================
-- Responde solo por órdenes de la organización y de empresas accesibles de la sesión; nunca devuelve el correo. Null = no se
-- encoló aviso (pidió quien recibe, falló, sin acceso, tipo apagado o sin correo) o la orden no es visible.

create function public.persona_avisada_orden_compra(p_orden uuid)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_destinatario uuid;
begin
  if (select auth.uid()) is null or v_organizacion is null
     or (select private.nivel_seccion('stock')) = 'ninguno' then
    raise exception 'Tu rol no puede ver los avisos de las órdenes de compra' using errcode = '42501';
  end if;

  if not exists (
    select 1 from dominio.ordenes_compra o
     where o.id = p_orden
       and o.organizacion_id = v_organizacion
       and o.empresa_id in (select private.empresas_accesibles())
  ) then
    return null;
  end if;

  select a.user_id into v_destinatario
    from public.avisos_pendientes a
   where a.organizacion_id = v_organizacion
     and a.tipo_aviso = 'orden_compra_recibida'
     and a.destino = '/stock/ordenes-compra?orden=' || p_orden::text
   order by a.creado_en desc
   limit 1;
  if v_destinatario is null then
    return null;
  end if;

  return private.nombre_miembro_orden(v_destinatario);
end;
$$;

comment on function public.persona_avisada_orden_compra(uuid) is
  'F-PRV-12: nombre de la persona a quien se le avisó «Llegó tu pedido» de esa orden (null si no se encoló aviso o la orden no es visible para la sesión). Nunca devuelve el correo. Exige algún acceso a Stock.';

revoke execute on function public.persona_avisada_orden_compra(uuid) from public, anon;
grant execute on function public.persona_avisada_orden_compra(uuid) to authenticated;
