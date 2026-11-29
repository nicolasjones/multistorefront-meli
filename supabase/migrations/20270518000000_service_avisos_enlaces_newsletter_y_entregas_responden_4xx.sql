-- Lote 102 (MSF-599, MSF-654 y MSF-655, decimosexta ola de la convención de códigos de negocio mapeados a 4xx): las RPC del aviso al
-- cliente de una reparación, el enlace de seguimiento, los ítems y adjuntos de una reparación, la imagen del newsletter, el reparto de
-- comisión y el reintento de entregas de la API dejan de contestar HTTP 500 cuando rechazan por «no existe» (`P0002`, pasa a `PT404`,
-- HTTP 404) o por «el estado no admite la acción» (`55000`, pasa a `PT409`, HTTP 409), con el mismo mensaje de siempre salvo en
-- `reintentar_entrega_api`. Qué código emite cada función: ver la fila 17 de la tabla de docs/errores-negocio-postgrest.md.
--
-- Funciones públicas: avisar_cliente_reparacion (PT404 y PT409), avisar_cliente_whatsapp (PT404 y PT409; incluye «El cliente no
-- existe»), avisos_de_reparacion, obtener_enlace_consulta, regenerar_enlace_consulta, quitar_item_reparacion,
-- quitar_adjunto_reparacion, registrar_imagen_newsletter, guardar_newsletter, guardar_newsletter_configuracion,
-- solicitar_prueba_newsletter, vista_previa_newsletter y productos_para_imagenes_newsletter (solo PT404; «La tienda no existe» y «El
-- producto no existe»), guardar_reparto_comision (solo PT409: su PT404 ya salió con
-- el lote 100) y reintentar_entrega_api (PT404 y PT409; ver abajo).
--
-- Auxiliares de `private` que lanzan el código en nombre de funciones públicas que un cliente autenticado alcanza por PostgREST
-- (se migran porque sin ellos esas funciones seguirían contestando 500; todos los llamadores son RPC de `public` ejecutables por
-- `authenticated`, ninguna Edge Function, Kestra ni worker los llama):
--   * private.bloquear_reparacion_para_items (PT404 y PT409): agregar_item_reparacion y quitar_item_reparacion;
--   * private.bloquear_reparacion_para_adjuntos (PT404 y PT409): registrar_adjunto_reparacion y quitar_adjunto_reparacion;
--   * private.exigir_admin_newsletter (PT404, «La tienda no existe»): guardar_newsletter, guardar_newsletter_configuracion,
--     vista_previa_newsletter, solicitar_prueba_newsletter, productos_para_imagenes_newsletter, registrar_imagen_newsletter,
--     enviar_newsletter, cancelar_envio_newsletter, descartar_newsletter, dar_de_baja_suscriptor_newsletter y
--     borrar_datos_suscriptor_newsletter. Con una tienda nula el auxiliar solo comprueba el rol y el chequeo «La tienda no existe» lo hace
--     el cuerpo de las cinco RPC que lo repiten: por eso esas cinco también cambian;
--   * private.armar_bloques_newsletter (PT404, «La tienda no existe»): vista_previa_newsletter, solicitar_prueba_newsletter,
--     enviar_newsletter y productos_para_imagenes_newsletter.
--
-- reintentar_entrega_api: su `P0002` mezclaba «la entrega no existe» y «no está agotada». Ahora la entrega que no es de la organización
-- (o no existe) responde PT404 con «La entrega no existe» y la propia que no está agotada responde PT409 con «La entrega no está
-- agotada: ya volvió a la cola o se entregó». Una entrega ajena e inexistente responden igual.
--
-- Cada función parte de su definición VIGENTE (la última migración que la define) y solo cambia el errcode (más el texto de
-- reintentar_entrega_api y un comentario de exigir_admin_newsletter que nombraba el código viejo): firma, `security definer`,
-- `search_path`, volatilidad y grants son los mismos (`create or replace` conserva privilegios y comentarios; no hay drop, grant ni revoke).
-- El `P0001` DEMASIADAS_REGENERACIONES, el `P0001` `sin_conexion`, los `22023` y los `42501` no cambian.
--
-- Ninguna la consume Kestra, un worker o una Edge Function por código (el aviso encola filas que lee Kestra, pero no llama a estas
-- RPC): solo la web, que acepta el código viejo y el nuevo (`P0002` o `PT404`, `esCodigoDeEstado`) porque la migración y el
-- despliegue no son simultáneos.
--
-- Quedan con el código anterior a propósito (detalle en «Queda para próximas olas» de la documentación):
--   (a) las invitaciones y las cuentas web de clientes (`aceptar_invitacion`, `cancelar_invitacion`, `vincular_invitacion`,
--       `guardar_asignaciones_invitacion`, `vincular_cuenta_cliente`, `cuentas_web_de_cliente`), la verificación de dominio de la tienda
--       (`preparar_verificacion_tienda`, `registrar_verificacion_dns`) e `iniciar_verificacion_restauracion`: las consume una Edge Function
--       o Kestra por código;
--   (b) `guardar_catalogo_tienda` y `guardar_tienda_identidad` (no las ejecuta `authenticated`), `marcar_conexion_oauth_invalida` (solo
--       `service_role`), `proveedores_efectivos_de_cliente` y `elegir_proveedor_capacidad_cliente` (contrato propio por prefijo de mensaje);
--   (c) los `55000` de bandera apagada (listas de precios, promociones, actualización masiva de precios, newsletter, opiniones), el
--       `55000` de inconsistencia de datos de `facturar_presupuesto` y el `40001` con hint `precios_cambiaron` de `confirmar_comprobante`;
--   (d) los auxiliares de `private` que alcanzan otras áreas (`empresa_de_cotizacion`, `bloquear_productos_masivo`,
--       `exigir_gestion_cuenta_cliente`, `guardar_empresas_cuenta_cobro`, `registrar_cobro_interno`, `marcar_estado_cobro_comprobante`,
--       `revertir_venta_comprobante`, `devolver_stock_nota_credito`, `empresa_de_tienda_editable`, y `aplicar_conciliacion`), el `40001` de `exportar_clientes` y el `54000` de los topes de lote: para otra ola.
--
-- Migración aditiva (create or replace).
--
-- Reversión: volver a aplicar, en una migración nueva, la definición vigente anterior de cada función (en el cuerpo, `PT404` vuelve a
-- `P0002` y `PT409` a `55000`, solo en las líneas que esta migración cambia; `reintentar_entrega_api` vuelve a su `P0002` único con
-- «La entrega no existe o no está agotada»; en `exigir_admin_newsletter` también el comentario). Definiciones vigentes anteriores (la
-- última migración que cada función define; las migraciones ya aplicadas no se editan):
--   bloquear_reparacion_para_items: 20261022100200; bloquear_reparacion_para_adjuntos: 20270219140300; exigir_admin_newsletter: 20270420000000;
--   avisar_cliente_reparacion, avisar_cliente_whatsapp y avisos_de_reparacion: 20270418000403; obtener_enlace_consulta: 20270219160200;
--   regenerar_enlace_consulta: 20270437000000; quitar_item_reparacion: 20270201200110; quitar_adjunto_reparacion: 20270219140400; registrar_imagen_newsletter: 20270513000100;
--   guardar_reparto_comision: 20270515020000; reintentar_entrega_api: 20270302110000; armar_bloques_newsletter y
--   productos_para_imagenes_newsletter: 20270513000100; guardar_newsletter: 20270507460000; guardar_newsletter_configuracion: 20270420000000;
--   solicitar_prueba_newsletter y vista_previa_newsletter: 20270420000300.

-- private.bloquear_reparacion_para_items
create or replace function private.bloquear_reparacion_para_items(p_id uuid)
returns dominio.reparaciones
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actual dominio.reparaciones;
  v_cierra boolean;
begin
  if v_org is null or (select auth.uid()) is null
     or (select private.nivel_seccion('service_tecnico')) is distinct from 'edicion' then
    raise exception 'Tu rol no puede modificar los ítems de una reparación' using errcode = '42501';
  end if;
  select * into v_actual
    from dominio.reparaciones r
   where r.id = p_id and r.organizacion_id = v_org
   for update;
  if not found then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;
  -- Una tienda inaccesible se trata como inexistente (no revela que existe), igual que obtener_reparacion.
  if not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_actual.empresa_id) then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;
  if v_actual.anulada_en is not null then
    raise exception 'La reparación está anulada: los ítems son de solo lectura' using errcode = 'PT409';
  end if;
  select s.cierra into v_cierra
    from dominio.estados_reparacion s
   where s.id = v_actual.estado_id and s.organizacion_id = v_org;
  if v_actual.entrega_real is not null or coalesce(v_cierra, false) then
    raise exception 'La reparación ya fue entregada o cerrada: los ítems son de solo lectura' using errcode = 'PT409';
  end if;
  return v_actual;
end;
$$;

-- private.bloquear_reparacion_para_adjuntos
create or replace function private.bloquear_reparacion_para_adjuntos(p_id uuid)
returns dominio.reparaciones
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actual dominio.reparaciones;
begin
  if v_org is null or (select auth.uid()) is null
     or (select private.nivel_seccion('service_tecnico')) is distinct from 'edicion' then
    raise exception 'Tu rol no puede modificar los adjuntos de una reparación' using errcode = '42501';
  end if;
  select * into v_actual
    from dominio.reparaciones r
   where r.id = p_id and r.organizacion_id = v_org
   for update;
  if not found
     or not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_actual.empresa_id) then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;
  if v_actual.anulada_en is not null then
    raise exception 'La reparación está anulada: los adjuntos son de solo lectura' using errcode = 'PT409';
  end if;
  return v_actual;
end;
$$;

-- private.exigir_admin_newsletter
create or replace function private.exigir_admin_newsletter(p_empresa uuid)
returns uuid
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select auth.uid()) is null
     or not (select private.es_administrador_propio_de(v_org))
     or (select private.nivel_seccion('clientes')) is distinct from 'edicion' then
    raise exception 'Solo un Administrador puede gestionar el newsletter' using errcode = '42501';
  end if;
  -- `p_empresa` nulo: solo se comprueba el rol (para responder PT404 sin filtrar si el suscriptor existe a quien no es Administrador).
  if p_empresa is not null then
    if not exists (select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = v_org) then
      raise exception 'La tienda no existe' using errcode = 'PT404';
    end if;
    if p_empresa not in (select private.empresas_accesibles()) then
      raise exception 'No tenés acceso a esa tienda' using errcode = '42501';
    end if;
  end if;
  return v_org;
end;
$$;

-- public.avisar_cliente_reparacion
create or replace function public.avisar_cliente_reparacion(p_reparacion uuid, p_estado_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_rep dominio.reparaciones;
  v_estado dominio.estados_reparacion;
  v_correo text;
  v_aviso dominio.reparacion_avisos;
  v_conexion uuid;
  v_capacidad uuid;
  v_ejecucion uuid;
begin
  if v_org is null or v_actor is null
     or (select private.nivel_seccion('service_tecnico')) <> 'edicion' then
    raise exception 'Tu rol no puede avisar a los clientes de las reparaciones' using errcode = '42501';
  end if;
  if p_reparacion is null then
    raise exception 'Indicá la reparación' using errcode = '22023';
  end if;

  select * into v_rep
    from dominio.reparaciones r
   where r.id = p_reparacion and r.organizacion_id = v_org
   for update;
  if not found
     or not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_rep.empresa_id) then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;
  if v_rep.anulada_en is not null then
    raise exception 'La reparación está anulada: no se puede avisar al cliente' using errcode = 'PT409';
  end if;

  select * into v_estado
    from dominio.estados_reparacion s
   where s.id = coalesce(p_estado_id, v_rep.estado_id) and s.organizacion_id = v_org;
  if not found then
    raise exception 'El estado no existe' using errcode = '22023', hint = 'estado_id';
  end if;

  select nullif(btrim(cl.correo), '') into v_correo
    from dominio.clientes cl
   where cl.id = v_rep.cliente_id and cl.organizacion_id = v_org;
  -- Sin correo válido no hay a quién avisar: no se crea nada (FR-023).
  if v_correo is null
     or length(v_correo) > 320
     or v_correo !~ '^[^[:space:]@,;<>]+@[^[:space:]@,;<>]+\.[^[:space:]@,;<>]+$' then
    return jsonb_build_object('resultado', 'sin_correo', 'aviso_id', null);
  end if;

  -- Un pendiente que ya no puede completarse se cierra como fallido; así «Reenviar» no queda bloqueado.
  perform private.expirar_avisos_reparacion(v_rep.id);

  -- Solo el aviso del canal `correo`: el de WhatsApp no lo tapa (MSF-952).
  select * into v_aviso
    from dominio.reparacion_avisos a
   where a.reparacion_id = v_rep.id and a.estado_id = v_estado.id
     and a.canal = 'correo' and a.estado_envio = 'pendiente';
  if found then
    return jsonb_build_object('resultado', 'encolado', 'aviso_id', v_aviso.id);
  end if;

  select c.id into v_conexion
    from public.conexiones c
   where c.organizacion_id = v_org and c.sistema_externo = 'comprobantes-pdf' and c.estado = 'activa'
   order by c.created_at desc
   limit 1;
  if v_conexion is null then
    raise exception 'El envío de avisos todavía no está habilitado para tu organización. Pedile a un administrador que lo active.'
      using errcode = 'P0001', hint = 'sin_conexion';
  end if;

  insert into dominio.reparacion_avisos
    (organizacion_id, empresa_id, reparacion_id, estado_id, estado_nombre, destinatario, canal, solicitado_por)
  values (v_org, v_rep.empresa_id, v_rep.id, v_estado.id, v_estado.nombre, v_correo, 'correo', v_actor)
  returning * into v_aviso;

  insert into public.capacidades_ejecucion (organizacion_id, conexion_id, clave, tiempo_max_seg)
  values (v_org, v_conexion, 'enviar-aviso-reparacion-' || v_aviso.id::text, 900)
  returning id into v_capacidad;

  insert into public.ejecuciones_worker (organizacion_id, conexion_id, capacidad_id, origen, actor, detalle)
  values (v_org, v_conexion, v_capacidad, 'manual', v_actor, jsonb_build_object('aviso_id', v_aviso.id))
  returning id into v_ejecucion;

  insert into public.despachos_ejecucion (ejecucion_id, organizacion_id) values (v_ejecucion, v_org);

  update dominio.reparacion_avisos a set ejecucion_id = v_ejecucion where a.id = v_aviso.id;

  perform private.registrar_actividad(
    'reparacion.aviso_solicitado',
    format('Pidió avisar al cliente de la reparación %s (estado «%s»)', private.codigo_reparacion(v_rep.numero), v_estado.nombre),
    v_rep.empresa_id
  );
  return jsonb_build_object('resultado', 'encolado', 'aviso_id', v_aviso.id);
end;
$$;

-- public.avisar_cliente_whatsapp
create or replace function public.avisar_cliente_whatsapp(p_reparacion uuid, p_estado_id uuid default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_rep dominio.reparaciones;
  v_estado dominio.estados_reparacion;
  v_cliente dominio.clientes;
  v_telefono text;
  v_aviso dominio.reparacion_avisos;
  v_conexion uuid;
  v_capacidad uuid;
  v_ejecucion uuid;
begin
  if v_org is null or v_actor is null
     or (select private.nivel_seccion('service_tecnico')) <> 'edicion' then
    raise exception 'Tu rol no puede avisar a los clientes de las reparaciones' using errcode = '42501';
  end if;
  if p_reparacion is null then
    raise exception 'Indicá la reparación' using errcode = '22023';
  end if;

  select * into v_rep
    from dominio.reparaciones r
   where r.id = p_reparacion and r.organizacion_id = v_org
   for update;
  if not found
     or not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_rep.empresa_id) then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;
  if v_rep.anulada_en is not null then
    raise exception 'La reparación está anulada: no se puede avisar al cliente' using errcode = 'PT409';
  end if;

  select * into v_estado
    from dominio.estados_reparacion s
   where s.id = coalesce(p_estado_id, v_rep.estado_id) and s.organizacion_id = v_org;
  if not found then
    raise exception 'El estado no existe' using errcode = '22023', hint = 'estado_id';
  end if;

  select * into v_cliente
    from dominio.clientes cl
   where cl.id = v_rep.cliente_id and cl.organizacion_id = v_org;
  if not found then
    raise exception 'El cliente no existe' using errcode = 'PT404';
  end if;

  -- Sin consentimiento del cliente no se encola nada (MSF-952).
  if not v_cliente.acepta_whatsapp then
    return jsonb_build_object('resultado', 'sin_consentimiento', 'aviso_id', null);
  end if;

  v_telefono := private.telefono_whatsapp(v_cliente.celular, v_cliente.telefono);
  if v_telefono is null then
    return jsonb_build_object('resultado', 'sin_telefono', 'aviso_id', null);
  end if;

  -- Un pendiente que ya no puede completarse se cierra como fallido; así el botón no queda bloqueado.
  perform private.expirar_avisos_reparacion(v_rep.id);

  select * into v_aviso
    from dominio.reparacion_avisos a
   where a.reparacion_id = v_rep.id and a.estado_id = v_estado.id
     and a.canal = 'whatsapp' and a.estado_envio = 'pendiente';
  if found then
    return jsonb_build_object('resultado', 'encolado', 'aviso_id', v_aviso.id);
  end if;

  -- La conexión es la misma que habilita los avisos por correo: sin conexión ni proveedor nuevos.
  select c.id into v_conexion
    from public.conexiones c
   where c.organizacion_id = v_org and c.sistema_externo = 'comprobantes-pdf' and c.estado = 'activa'
   order by c.created_at desc
   limit 1;
  if v_conexion is null then
    raise exception 'El envío de avisos todavía no está habilitado para tu organización. Pedile a un administrador que lo active.'
      using errcode = 'P0001', hint = 'sin_conexion';
  end if;

  insert into dominio.reparacion_avisos
    (organizacion_id, empresa_id, reparacion_id, estado_id, estado_nombre, destinatario, canal, clave_envio, solicitado_por)
  values (v_org, v_rep.empresa_id, v_rep.id, v_estado.id, v_estado.nombre, v_telefono, 'whatsapp', gen_random_uuid(), v_actor)
  returning * into v_aviso;

  insert into public.capacidades_ejecucion (organizacion_id, conexion_id, clave, tiempo_max_seg)
  values (v_org, v_conexion, 'enviar-aviso-whatsapp-' || v_aviso.id::text, 900)
  returning id into v_capacidad;

  insert into public.ejecuciones_worker (organizacion_id, conexion_id, capacidad_id, origen, actor, detalle)
  values (v_org, v_conexion, v_capacidad, 'manual', v_actor, jsonb_build_object('aviso_id', v_aviso.id))
  returning id into v_ejecucion;

  insert into public.despachos_ejecucion (ejecucion_id, organizacion_id) values (v_ejecucion, v_org);

  update dominio.reparacion_avisos a set ejecucion_id = v_ejecucion where a.id = v_aviso.id;

  -- La actividad NO lleva el número de teléfono: solo el código de la reparación y el estado avisado.
  perform private.registrar_actividad(
    'reparacion.aviso_whatsapp_solicitado',
    format('Pidió avisar al cliente por WhatsApp de la reparación %s (estado «%s»)', private.codigo_reparacion(v_rep.numero), v_estado.nombre),
    v_rep.empresa_id
  );
  return jsonb_build_object('resultado', 'encolado', 'aviso_id', v_aviso.id);
end;
$$;

-- public.avisos_de_reparacion
create or replace function public.avisos_de_reparacion(p_reparacion uuid)
returns table (
  id uuid,
  estado_id uuid,
  estado_nombre text,
  destinatario text,
  canal text,
  estado_envio text,
  error text,
  solicitado_en timestamptz,
  enviado_en timestamptz,
  solicitado_por_nombre text
)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_rep dominio.reparaciones;
begin
  if v_org is null or (select auth.uid()) is null
     or (select private.nivel_seccion('service_tecnico')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver los avisos de las reparaciones' using errcode = '42501';
  end if;
  select * into v_rep from dominio.reparaciones r where r.id = p_reparacion and r.organizacion_id = v_org;
  if not found
     or not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_rep.empresa_id) then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;

  perform private.expirar_avisos_reparacion(v_rep.id);

  return query
    select a.id, a.estado_id, a.estado_nombre, a.destinatario, a.canal, a.estado_envio, a.error, a.solicitado_en,
           a.enviado_en, nullif(btrim(concat_ws(' ', p.nombre, p.apellido)), '')
      from dominio.reparacion_avisos a
      left join public.perfiles_usuario p on p.user_id = a.solicitado_por
     where a.reparacion_id = v_rep.id and a.organizacion_id = v_org
     order by a.solicitado_en desc, a.id;
end;
$$;

-- public.obtener_enlace_consulta
create or replace function public.obtener_enlace_consulta(p_reparacion uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_rep dominio.reparaciones;
  v_token text;
  v_creado boolean := false;
begin
  if v_org is null or (select auth.uid()) is null
     or (select private.nivel_seccion('service_tecnico')) is distinct from 'edicion' then
    raise exception 'Tu rol no puede generar enlaces de seguimiento' using errcode = '42501';
  end if;

  select * into v_rep
    from dominio.reparaciones r
   where r.id = p_reparacion and r.organizacion_id = v_org;
  if not found then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;
  if not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_rep.empresa_id) then
    -- Misma respuesta que una reparación inexistente o de otra organización: no se confirma que el id exista.
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;

  select e.token into v_token
    from dominio.reparacion_enlaces_consulta e
   where e.reparacion_id = v_rep.id and e.organizacion_id = v_org;

  if v_token is null then
    insert into dominio.reparacion_enlaces_consulta (organizacion_id, reparacion_id, token, creado_por)
    values (
      v_org, v_rep.id,
      translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_'),
      (select auth.uid())
    )
    on conflict (reparacion_id) do nothing
    returning token into v_token;
    v_creado := v_token is not null;

    if v_token is null then
      select e.token into v_token
        from dominio.reparacion_enlaces_consulta e
       where e.reparacion_id = v_rep.id and e.organizacion_id = v_org;
    end if;
  end if;

  if v_creado then
    perform private.registrar_actividad(
      'reparacion.enlace_generado',
      format('Generó el enlace de seguimiento de %s', private.codigo_reparacion(v_rep.numero)),
      v_rep.empresa_id
    );
  end if;

  return jsonb_build_object('token', v_token);
end;
$$;

-- public.regenerar_enlace_consulta
create or replace function public.regenerar_enlace_consulta(p_reparacion uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_rep dominio.reparaciones;
  v_token text;
begin
  if v_org is null or (select auth.uid()) is null
     or (select private.nivel_seccion('service_tecnico')) is distinct from 'edicion' then
    raise exception 'Tu rol no puede regenerar enlaces de seguimiento' using errcode = '42501';
  end if;

  select * into v_rep
    from dominio.reparaciones r
   where r.id = p_reparacion and r.organizacion_id = v_org;
  if not found
     or not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_rep.empresa_id) then
    -- Misma respuesta que una reparación inexistente o de otra organización: no se confirma que el id exista.
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;

  -- Serializa las regeneraciones de la misma reparación (solo después de comprobar el alcance).
  perform 1 from dominio.reparaciones r where r.id = v_rep.id for update;

  -- Tope de frecuencia: 10 regeneraciones por persona por hora (cuenta la actividad ya registrada).
  if (select count(*) from public.registro_actividad ra
       where ra.organizacion_id = v_org
         and ra.actor_id = (select auth.uid())
         and ra.tipo = 'reparacion.enlace_regenerado'
         and ra.creado_en > now() - interval '1 hour') >= 10 then
    raise exception 'DEMASIADAS_REGENERACIONES: probá de nuevo en unos minutos' using errcode = 'P0001';
  end if;

  insert into dominio.reparacion_enlaces_consulta (organizacion_id, reparacion_id, token, creado_por)
  values (
    v_org, v_rep.id,
    translate(encode(extensions.gen_random_bytes(24), 'base64'), '+/=', '-_'),
    (select auth.uid())
  )
  on conflict (reparacion_id) do update
    set token = excluded.token,
        creado_por = excluded.creado_por,
        creado_en = now()
  returning token into v_token;

  perform private.registrar_actividad(
    'reparacion.enlace_regenerado',
    format('Regeneró el enlace de seguimiento de %s', private.codigo_reparacion(v_rep.numero)),
    v_rep.empresa_id
  );

  return jsonb_build_object('token', v_token);
end;
$$;

-- public.quitar_item_reparacion
create or replace function public.quitar_item_reparacion(p_item_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_reparacion uuid;
begin
  if v_org is null or (select auth.uid()) is null
     or (select private.nivel_seccion('service_tecnico')) is distinct from 'edicion' then
    raise exception 'Tu rol no puede modificar los ítems de una reparación' using errcode = '42501';
  end if;
  select i.reparacion_id into v_reparacion
    from dominio.reparacion_items i
   where i.id = p_item_id and i.organizacion_id = v_org;
  if not found then
    raise exception 'El ítem no existe' using errcode = 'PT404';
  end if;

  perform private.bloquear_reparacion_para_items(v_reparacion);

  -- Otra sesión pudo quitarlo mientras esperábamos el bloqueo: se relee ya bajo el bloqueo.
  perform 1 from dominio.reparacion_items i where i.id = p_item_id and i.organizacion_id = v_org for update;
  if not found then
    raise exception 'El ítem no existe' using errcode = 'PT404';
  end if;

  perform private.devolver_stock_item_reparacion(v_org, p_item_id);

  delete from dominio.reparacion_items where id = p_item_id and organizacion_id = v_org;
  perform private.recalcular_totales_reparacion(v_reparacion);

  return private.reparacion_json(v_reparacion);
end;
$$;

-- public.quitar_adjunto_reparacion
create or replace function public.quitar_adjunto_reparacion(p_adjunto uuid)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_reparacion uuid;
  v_actual dominio.reparaciones;
  v_fila dominio.reparacion_adjuntos;
begin
  if v_org is null or (select auth.uid()) is null
     or (select private.nivel_seccion('service_tecnico')) is distinct from 'edicion' then
    raise exception 'Tu rol no puede modificar los adjuntos de una reparación' using errcode = '42501';
  end if;
  select a.reparacion_id into v_reparacion
    from dominio.reparacion_adjuntos a
   where a.id = p_adjunto and a.organizacion_id = v_org;
  if not found then
    raise exception 'El adjunto no existe' using errcode = 'PT404';
  end if;

  v_actual := private.bloquear_reparacion_para_adjuntos(v_reparacion);

  -- Otra sesión pudo quitarlo mientras esperábamos el bloqueo.
  delete from dominio.reparacion_adjuntos a
   where a.id = p_adjunto and a.organizacion_id = v_org
  returning * into v_fila;
  if not found then
    raise exception 'El adjunto no existe' using errcode = 'PT404';
  end if;

  perform private.registrar_actividad(
    'reparacion.adjunto_quitado',
    format('Quitó la foto «%s» de la reparación %s', v_fila.nombre_original, private.codigo_reparacion(v_actual.numero)),
    v_actual.empresa_id
  );

  return jsonb_build_object('ruta', v_fila.ruta);
end;
$$;

-- public.registrar_imagen_newsletter
create or replace function public.registrar_imagen_newsletter(p_empresa uuid, p_producto uuid, p_imagen uuid, p_url text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.exigir_admin_newsletter(p_empresa);
  v_ruta text;
  v_cabeceras jsonb := coalesce(nullif(current_setting('request.headers', true), ''), '{}')::jsonb;
  v_host_api text;
  v_autoridad text;
begin
  if p_empresa is null or p_producto is null or p_imagen is null then
    raise exception 'Faltan datos de la imagen' using errcode = '22023';
  end if;
  if not exists (select 1 from dominio.productos p where p.id = p_producto and p.organizacion_id = v_org) then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;
  -- Solo un producto publicado en ESTA tienda (visible, activo y efectivo): no se copian imágenes de lo que la tienda no muestra.
  if not exists (select 1 from private.catalogo_tienda_efectivo(p_empresa) g where g.producto_id = p_producto and g.efectivo) then
    raise exception 'El producto no está publicado en la tienda' using errcode = '22023', hint = 'producto';
  end if;
  -- Solo la imagen principal actual: una copia de otra (o ya quitada) no sirve.
  if p_imagen is distinct from (select i.id from dominio.producto_imagenes i where i.producto_id = p_producto and i.organizacion_id = v_org order by i.posicion, i.id limit 1) then
    raise exception 'La imagen ya no es la principal del producto' using errcode = '22023', hint = 'imagen';
  end if;
  v_ruta := v_org::text || '/' || p_empresa::text || '/' || p_producto::text || '.webp';
  if not exists (select 1 from storage.objects o where o.bucket_id = 'newsletter-imagenes' and o.name = v_ruta) then
    raise exception 'La copia de la imagen no está en el bucket' using errcode = '22023', hint = 'archivo';
  end if;
  -- Dirección pública: se COMPARA entera contra la esperada, nunca se «parsea» un host de un texto libre. La esperada es
  -- `https://<host de la API>[:<puerto>]/storage/v1/object/public/newsletter-imagenes/<ruta>`, con el host que pone el proxy (`x-forwarded-host`, el primero de la
  -- lista, o `host`) y solo con letras, números, puntos y guiones (sin `@`, sin barras ni espacios). Una dirección con userinfo (`https://host:x@otro.com/...`), consulta,
  -- fragmento o de otro bucket no es igual a la esperada. LÍMITE HONESTO: la cabecera la pone el proxy, no es un secreto del servidor; es defensa en profundidad
  -- (un Administrador solo podría apuntar a una imagen de su propio correo), no un control fuerte. Se verifica en DEV qué cabecera llega (docs/newsletter.md).
  if p_url is null or char_length(p_url) > 500 or left(p_url, 8) <> 'https://' then
    raise exception 'La dirección pública de la imagen no es válida' using errcode = '22023', hint = 'url';
  end if;
  v_host_api := lower(btrim(split_part(coalesce(nullif(v_cabeceras ->> 'x-forwarded-host', ''), v_cabeceras ->> 'host', ''), ',', 1)));
  if v_host_api !~ '^[a-z0-9.-]+(:[0-9]{1,5})?$' then
    raise exception 'La dirección pública de la imagen no es de este servidor' using errcode = '22023', hint = 'host';
  end if;
  v_autoridad := lower(substring(p_url from '^https://([^/]*)'));
  -- (La forma del host ya la fija la cabecera: la autoridad de la dirección debe ser IGUAL a ella, así que no hace falta validarla aparte.)
  if v_autoridad is null or v_autoridad not in (v_host_api, regexp_replace(v_host_api, ':[0-9]+$', '')) then
    raise exception 'La dirección pública de la imagen no es de este servidor' using errcode = '22023', hint = 'host';
  end if;
  if p_url is distinct from 'https://' || substring(p_url from '^https://([^/]*)') || '/storage/v1/object/public/newsletter-imagenes/' || v_ruta then
    raise exception 'La dirección pública de la imagen no es válida' using errcode = '22023', hint = 'url';
  end if;

  insert into private.newsletter_imagenes (empresa_id, producto_id, organizacion_id, imagen_id, ruta, url, actualizada_en)
  values (p_empresa, p_producto, v_org, p_imagen, v_ruta, p_url, now())
  on conflict (empresa_id, producto_id) do update
    set imagen_id = excluded.imagen_id, url = excluded.url, actualizada_en = now();
  return jsonb_build_object('ruta', v_ruta);
end;
$$;

-- public.guardar_reparto_comision
create or replace function public.guardar_reparto_comision(p_reparacion uuid, p_reparto jsonb, p_motivo text default null)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_uid uuid := (select auth.uid());
  v_rep dominio.reparaciones;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_elem jsonb;
  v_tecnico uuid;
  v_pct numeric;
  v_suma numeric := 0;
  v_vistos uuid[] := '{}';
  v_antes jsonb;
  v_despues jsonb;
  v_entregada boolean;
begin
  if v_org is null or v_uid is null or (select private.nivel_seccion('service_tecnico')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar el reparto de comisión' using errcode = '42501';
  end if;
  select * into v_rep from dominio.reparaciones r where r.id = p_reparacion and r.organizacion_id = v_org for update;
  if not found or not exists (select 1 from private.empresas_accesibles() a(id) where a.id = v_rep.empresa_id) then
    raise exception 'La reparación no existe' using errcode = 'PT404';
  end if;
  if v_rep.anulada_en is not null then
    raise exception 'La reparación está anulada y no se puede modificar' using errcode = 'PT409';
  end if;
  v_entregada := v_rep.entrega_real is not null;
  if v_entregada and not (select private.puede_accion('service_tecnico', 'ver_comisiones')) then
    raise exception 'La reparación ya fue entregada: solo quien ve comisiones puede cambiar el reparto' using errcode = '42501';
  end if;

  if p_reparto is null or jsonb_typeof(p_reparto) <> 'array' then
    raise exception 'El reparto tiene que ser una lista de técnicos con su porcentaje' using errcode = '22023', hint = 'reparto';
  end if;
  if jsonb_array_length(p_reparto) > 10 then
    raise exception 'El reparto admite hasta 10 técnicos' using errcode = '22023', hint = 'reparto';
  end if;
  -- Lista vacía: vuelve al reparto por defecto (100 % al técnico asignado). Una entregada conserva siempre un reparto.
  if jsonb_array_length(p_reparto) = 0 and v_entregada then
    raise exception 'Una reparación entregada necesita un reparto que sume 100 %%' using errcode = '22023', hint = 'reparto';
  end if;
  if v_entregada and (length(v_motivo) < 3 or length(v_motivo) > 500) then
    raise exception 'Indicá el motivo del cambio (entre 3 y 500 caracteres)' using errcode = '22023', hint = 'motivo';
  end if;

  for v_elem in select e from jsonb_array_elements(p_reparto) e loop
    if jsonb_typeof(v_elem) <> 'object'
       or jsonb_typeof(v_elem -> 'tecnico_id') is distinct from 'string'
       or (v_elem ->> 'tecnico_id') !~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
       or jsonb_typeof(v_elem -> 'porcentaje') is distinct from 'number' then
      raise exception 'Cada línea del reparto lleva un técnico y un porcentaje' using errcode = '22023', hint = 'reparto';
    end if;
    v_tecnico := (v_elem ->> 'tecnico_id')::uuid;
    v_pct := (v_elem ->> 'porcentaje')::numeric;
    if v_pct <= 0 or v_pct > 100 or round(v_pct, 2) <> v_pct then
      raise exception 'Cada porcentaje tiene que ser mayor que 0, hasta 100 y con dos decimales como máximo' using errcode = '22023', hint = 'reparto';
    end if;
    if v_tecnico = any (v_vistos) then
      raise exception 'Un técnico no puede repetirse en el reparto' using errcode = '22023', hint = 'reparto';
    end if;
    if not exists (select 1 from public.usuarios_organizacion u where u.user_id = v_tecnico and u.organizacion_id = v_org) then
      raise exception 'El técnico no pertenece a la organización' using errcode = '22023', hint = 'reparto';
    end if;
    v_vistos := v_vistos || v_tecnico;
    v_suma := v_suma + v_pct;
  end loop;
  if jsonb_array_length(p_reparto) > 0 and v_suma <> 100 then
    raise exception 'Los porcentajes del reparto tienen que sumar 100 %%' using errcode = '22023', hint = 'reparto';
  end if;

  select coalesce(jsonb_agg(jsonb_build_object('tecnico', private.nombre_de_tecnico(t.tecnico_id), 'porcentaje', t.porcentaje)
                            order by t.porcentaje desc, t.id), '[]'::jsonb)
    into v_antes from dominio.reparacion_comision_reparto t where t.reparacion_id = v_rep.id;
  if jsonb_array_length(v_antes) = 0 and v_rep.tecnico_id is not null then
    v_antes := jsonb_build_array(jsonb_build_object('tecnico', private.nombre_de_tecnico(v_rep.tecnico_id), 'porcentaje', 100));
  end if;

  delete from dominio.reparacion_comision_reparto where reparacion_id = v_rep.id;
  insert into dominio.reparacion_comision_reparto (organizacion_id, reparacion_id, tecnico_id, porcentaje, creado_por)
  select v_org, v_rep.id, (e ->> 'tecnico_id')::uuid, (e ->> 'porcentaje')::numeric, v_uid
    from jsonb_array_elements(p_reparto) e;

  if jsonb_array_length(p_reparto) = 0 then
    v_despues := case when v_rep.tecnico_id is null then '[]'::jsonb
      else jsonb_build_array(jsonb_build_object('tecnico', private.nombre_de_tecnico(v_rep.tecnico_id), 'porcentaje', 100)) end;
  else
    select jsonb_agg(jsonb_build_object('tecnico', private.nombre_de_tecnico((e ->> 'tecnico_id')::uuid), 'porcentaje', (e ->> 'porcentaje')::numeric)
                     order by (e ->> 'porcentaje')::numeric desc, e ->> 'tecnico_id')
      into v_despues from jsonb_array_elements(p_reparto) e;
  end if;

  -- Antes y después (nombres y porcentajes) y motivo van al historial propio, que solo lee quien tiene ver_comisiones; la
  -- Actividad, que se lee con otro permiso, recibe un evento neutro.
  insert into dominio.reparacion_comision_historial (organizacion_id, reparacion_id, usuario_id, entregada, motivo, antes, despues)
  values (v_org, v_rep.id, v_uid, v_entregada, case when v_entregada then v_motivo else null end, v_antes, v_despues);
  perform private.registrar_actividad(
    'comision.reparto_cambiado',
    format('Cambió el reparto de comisión de %s', private.codigo_reparacion(v_rep.numero)),
    v_rep.empresa_id);

  return public.obtener_reparto_comision(v_rep.id);
end;
$$;

-- private.armar_bloques_newsletter
create or replace function private.armar_bloques_newsletter(p_empresa uuid, p_destacados boolean, p_promociones boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  c_tope constant integer := 6;
  v_nombre text;
  v_dominio text;
  v_destacados jsonb := '[]'::jsonb;
  v_promociones jsonb := '[]'::jsonb;
begin
  select e.nombre, t.dominio into v_nombre, v_dominio
    from dominio.empresas e
    left join dominio.tiendas t on t.empresa_id = e.id and t.organizacion_id = e.organizacion_id
   where e.id = p_empresa;
  if v_nombre is null then
    raise exception 'La tienda no existe' using errcode = 'PT404';
  end if;

  if p_destacados then
    select coalesce(jsonb_agg(jsonb_build_object(
             'producto_id', x.producto_id, 'nombre', x.nombre, 'precio', x.precio, 'imagen_url', private.url_imagen_newsletter(p_empresa, x.producto_id),
             'url', case when v_dominio is null then null else 'https://' || v_dominio || '/producto/' || x.producto_id end)
           order by lower(x.nombre), x.producto_id), '[]'::jsonb)
      into v_destacados
      from (
        select g.producto_id, g.nombre, pv.precio
          from private.catalogo_tienda_efectivo(p_empresa) g
          cross join lateral private.precio_vigente_empresa(g.producto_id, p_empresa, now()) pv
         where g.efectivo and g.destacado and pv.precio is not null
         order by lower(g.nombre), g.producto_id
         limit c_tope
      ) x;
  end if;

  -- Promociones: solo con la bandera encendida (`promocion_vigente` también la respeta); `precio_anterior` no nulo = hay promoción vigente.
  if p_promociones and private.bandera_activa('promociones_precio') then
    select coalesce(jsonb_agg(jsonb_build_object(
             'producto_id', x.producto_id, 'nombre', x.nombre, 'precio', x.precio_anterior, 'precio_promocional', x.precio,
             'imagen_url', private.url_imagen_newsletter(p_empresa, x.producto_id), 'hasta', x.hasta,
             'url', case when v_dominio is null then null else 'https://' || v_dominio || '/producto/' || x.producto_id end)
           order by x.hasta, lower(x.nombre), x.producto_id), '[]'::jsonb)
      into v_promociones
      from (
        select g.producto_id, g.nombre, pv.precio, pv.precio_anterior, p.hasta
          from private.catalogo_tienda_efectivo(p_empresa) g
          cross join lateral (
            select min(q.hasta) as hasta
              from dominio.promociones_precio q
             where q.empresa_id = p_empresa and q.producto_id = g.producto_id and q.anulada_at is null
               and q.desde <= now() and now() < q.hasta
          ) p
          cross join lateral private.precio_vigente_empresa(g.producto_id, p_empresa, now()) pv
         where g.efectivo and p.hasta is not null and pv.precio is not null and pv.precio_anterior is not null
         order by p.hasta, lower(g.nombre), g.producto_id
         limit c_tope
      ) x;
  end if;

  return jsonb_build_object(
    'generado_en', now(),
    'tienda', jsonb_build_object('nombre', v_nombre, 'dominio', v_dominio),
    'destacados', v_destacados,
    'promociones', v_promociones);
end;
$$;

-- public.guardar_newsletter
CREATE OR REPLACE FUNCTION public.guardar_newsletter(p_id uuid, p_version integer, p_empresa uuid, p_nombre text, p_asunto text, p_mensaje text, p_destacados boolean, p_promociones boolean)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_org uuid := private.exigir_admin_newsletter(p_empresa);
  v_fila dominio.newsletters%rowtype;
  v_version integer;
begin
  if p_empresa is null then
    raise exception 'La tienda no existe' using errcode = 'PT404';
  end if;
  if not private.bandera_activa('newsletter') then
    raise exception 'El newsletter no está habilitado en este entorno' using errcode = '55000';
  end if;
  if btrim(coalesce(p_nombre, '')) = '' or char_length(p_nombre) > 100 then
    raise exception 'El nombre interno es obligatorio y admite hasta 100 caracteres' using errcode = '22023', hint = 'nombre';
  end if;
  perform private.validar_redaccion_correo_masivo(p_asunto, p_mensaje);
  if p_destacados is null or p_promociones is null then
    raise exception 'Falta indicar las secciones del newsletter' using errcode = '22023';
  end if;

  if p_id is null then
    insert into dominio.newsletters (organizacion_id, empresa_id, nombre_interno, asunto, mensaje, incluir_destacados, incluir_promociones, creada_por)
    values (v_org, p_empresa, btrim(p_nombre), btrim(p_asunto), p_mensaje, p_destacados, p_promociones, (select auth.uid()))
    returning id, version into p_id, v_version;
  else
    select * into v_fila from dominio.newsletters n where n.id = p_id and n.organizacion_id = v_org for update;
    if not found then
      raise exception 'El newsletter no existe' using errcode = 'PT404';
    end if;
    -- Un borrador de una tienda sin acceso no se toca, aunque el destino sea otra.
    perform private.exigir_admin_newsletter(v_fila.empresa_id);
    if v_fila.enviada_en is not null then
      raise exception 'Un newsletter enviado no se puede editar' using errcode = 'PT409';
    end if;
    if p_version is distinct from v_fila.version then
      raise exception 'El borrador cambió: recargá para ver la última versión' using errcode = 'PT412';
    end if;
    update dominio.newsletters n
       set empresa_id = p_empresa, nombre_interno = btrim(p_nombre), asunto = btrim(p_asunto), mensaje = p_mensaje,
           incluir_destacados = p_destacados, incluir_promociones = p_promociones,
           version = n.version + 1, actualizada_en = now()
     where n.id = p_id
    returning version into v_version;
  end if;
  perform private.insertar_actividad(v_org, (select auth.uid()), 'newsletter.guardar', 'Guardó un borrador de newsletter', p_empresa);
  return jsonb_build_object('id', p_id, 'version', v_version);
end;
$function$;

-- public.guardar_newsletter_configuracion
create or replace function public.guardar_newsletter_configuracion(p_empresa uuid, p_activo boolean)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.exigir_admin_newsletter(p_empresa);
  v_nombre text;
begin
  if p_empresa is null then
    raise exception 'La tienda no existe' using errcode = 'PT404';
  end if;
  if p_activo is null then
    raise exception 'Falta indicar si el newsletter queda activo' using errcode = '22023';
  end if;
  if not private.bandera_activa('newsletter') then
    raise exception 'El newsletter no está habilitado en este entorno' using errcode = '55000';
  end if;
  insert into dominio.newsletter_configuracion (empresa_id, organizacion_id, activo, actualizado_en)
  values (p_empresa, v_org, p_activo, now())
  on conflict (empresa_id) do update set activo = excluded.activo, actualizado_en = now();
  select e.nombre into v_nombre from dominio.empresas e where e.id = p_empresa;
  perform private.insertar_actividad(v_org, (select auth.uid()), 'newsletter.configurar',
    format('%s el newsletter de %s', case when p_activo then 'Activó' else 'Desactivó' end, v_nombre), p_empresa);
  return jsonb_build_object('empresa_id', p_empresa, 'activo', p_activo);
end;
$$;

-- public.solicitar_prueba_newsletter
create or replace function public.solicitar_prueba_newsletter(
  p_empresa uuid,
  p_asunto text,
  p_mensaje text,
  p_destacados boolean,
  p_promociones boolean
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.exigir_admin_newsletter(p_empresa);
  v_actor uuid := (select auth.uid());
  v_correo text;
begin
  if p_empresa is null then
    raise exception 'La tienda no existe' using errcode = 'PT404';
  end if;
  if not private.bandera_activa('newsletter') then
    raise exception 'El newsletter no está habilitado en este entorno' using errcode = '55000';
  end if;
  perform private.validar_redaccion_correo_masivo(p_asunto, p_mensaje);
  if p_destacados is null or p_promociones is null then
    raise exception 'Falta indicar las secciones del newsletter' using errcode = '22023';
  end if;

  select nullif(btrim(u.email::text), '') into v_correo from auth.users u where u.id = v_actor;
  if v_correo is null or v_correo ~ '[{}]' then
    raise exception 'Tu usuario no tiene un correo para recibir la prueba' using errcode = '22023', hint = 'sin_correo';
  end if;

  -- Mismo cerrojo y tope que `solicitar_prueba_correo_masivo`: la prueba no sirve para inundar el buzón.
  perform pg_advisory_xact_lock(hashtextextended('prueba_correo_masivo:' || v_actor::text, 0));
  if (select count(*) from dominio.correo_masivo_pruebas p
       where p.organizacion_id = v_org and p.solicitado_por = v_actor and p.creada_en > now() - interval '1 hour') >= 5 then
    raise exception 'Ya pediste varias pruebas en la última hora. Probá de nuevo en un rato.' using errcode = '22023', hint = 'limite';
  end if;

  insert into dominio.correo_masivo_pruebas (organizacion_id, solicitado_por, correo, asunto, mensaje, bloques, empresa_id)
  values (v_org, v_actor, v_correo, btrim(p_asunto), p_mensaje, private.armar_bloques_newsletter(p_empresa, p_destacados, p_promociones), p_empresa);
  perform private.insertar_actividad(v_org, v_actor, 'newsletter.prueba', 'Pidió una prueba de newsletter', p_empresa);
  return jsonb_build_object('ok', true);
end;
$$;

-- public.vista_previa_newsletter
create or replace function public.vista_previa_newsletter(p_empresa uuid, p_mensaje text, p_destacados boolean, p_promociones boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.exigir_admin_newsletter(p_empresa);
  v_bloques jsonb;
begin
  if p_empresa is null then
    raise exception 'La tienda no existe' using errcode = 'PT404';
  end if;
  if char_length(coalesce(p_mensaje, '')) > 10000 then
    raise exception 'El mensaje admite hasta 10000 caracteres' using errcode = '22023', hint = 'mensaje';
  end if;
  if p_destacados is null or p_promociones is null then
    raise exception 'Falta indicar las secciones del newsletter' using errcode = '22023';
  end if;
  v_bloques := private.armar_bloques_newsletter(p_empresa, p_destacados, p_promociones);
  return jsonb_build_object(
    'bloques', v_bloques,
    'confirmados', (select count(*)::int from dominio.newsletter_suscriptores s
                     where s.organizacion_id = v_org and s.empresa_id = p_empresa and s.estado = 'confirmado'),
    'generado_en', v_bloques -> 'generado_en',
    -- El mismo HTML que recibirán los suscriptores, con un enlace de baja de ejemplo (D15). Se muestra en un iframe sin scripts.
    'html', private.cuerpo_html_newsletter(
      p_mensaje, v_bloques, v_bloques -> 'tienda' ->> 'nombre',
      'https://' || coalesce(v_bloques -> 'tienda' ->> 'dominio', 'tienda.ejemplo') || '/newsletter/baja/ejemplo'));
end;
$$;

-- public.productos_para_imagenes_newsletter
create or replace function public.productos_para_imagenes_newsletter(p_empresa uuid, p_destacados boolean, p_promociones boolean)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := private.exigir_admin_newsletter(p_empresa);
  v_bloques jsonb;
begin
  if p_empresa is null then
    raise exception 'La tienda no existe' using errcode = 'PT404';
  end if;
  if p_destacados is null or p_promociones is null then
    raise exception 'Falta indicar las secciones del newsletter' using errcode = '22023';
  end if;
  v_bloques := private.armar_bloques_newsletter(p_empresa, p_destacados, p_promociones);
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'producto_id', x.producto_id, 'organizacion_id', v_org, 'imagen_id', i.id, 'origen', i.ruta) order by x.producto_id)
      from (
        select distinct (e ->> 'producto_id')::uuid as producto_id
          from jsonb_array_elements(coalesce(v_bloques -> 'destacados', '[]'::jsonb) || coalesce(v_bloques -> 'promociones', '[]'::jsonb)) e
      ) x
      cross join lateral (
        select pi.id, pi.ruta from dominio.producto_imagenes pi
         where pi.producto_id = x.producto_id and pi.organizacion_id = v_org
         order by pi.posicion, pi.id limit 1
      ) i
  ), '[]'::jsonb);
end;
$$;

-- reintentar_entrega_api: la condición mezclaba «no existe» y «no está agotada». Se separan: sin entrega en la organización (o de otra)
-- responde PT404; con entrega propia que no está agotada, PT409.
create or replace function public.reintentar_entrega_api(p_entrega_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion_id uuid := (select private.organizacion_id());
begin
  if v_organizacion_id is null or not (select private.puede_escribir()) then
    raise exception 'Solo un administrador puede reintentar entregas de avisos' using errcode = '42501';
  end if;

  -- Hasta 200 entregas de la organización esperando su turno a la vez: pasado eso hay que dejar que la cola se vacíe.
  if (select count(*) from public.api_entregas d
       where d.organizacion_id = v_organizacion_id and d.estado = 'pendiente' and d.proximo_intento_en <= now()) >= 200 then
    raise exception 'Hay demasiadas entregas esperando para enviarse: esperá a que se vacíe la cola antes de reintentar más'
      using errcode = '54000';
  end if;

  update public.api_entregas
     set estado = 'pendiente',
         intentos = 0,
         proximo_intento_en = now(),
         actualizada_en = now()
   where public.api_entregas.id = p_entrega_id
     and public.api_entregas.organizacion_id = v_organizacion_id
     and public.api_entregas.estado = 'agotada';

  if not found then
    -- Una entrega de otra organización se trata como inexistente (no revela que existe).
    if exists (select 1 from public.api_entregas d where d.id = p_entrega_id and d.organizacion_id = v_organizacion_id) then
      raise exception 'La entrega no está agotada: ya volvió a la cola o se entregó' using errcode = 'PT409';
    end if;
    raise exception 'La entrega no existe' using errcode = 'PT404';
  end if;
end;
$$;
