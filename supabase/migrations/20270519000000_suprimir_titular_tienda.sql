-- MSF-944 (US2, lote 105): supresión a pedido del titular de los datos personales de las consultas, los ítems de pedido,
-- las notas de los presupuestos de la tienda y las copias de los avisos.
--
-- Decisión tomada (delegada por Nicolás, 2026-11-29): la supresión es un PROCEDIMIENTO DEL EQUIPO TÉCNICO, no una pantalla ni
-- una RPC de la API (el pedido llega al negocio, el negocio verifica a la persona y el equipo ejecuta). Anonimiza, no borra la
-- fila (misma marca «[anonimizado]» y mismo criterio que la retención de 24 meses del lote 39, `anonimizar_consultas_antiguas`).
-- Alternativa descartada: borrar las consultas (pierde los agregados de los reportes y es más agresivo que la retención ya
-- vigente); y una pantalla del panel (superficie nueva, prototipo y permisos para una operación de baja frecuencia).
-- No se agregan columnas ni se toca la emisión de avisos: la cola se reconoce por el contacto que guarda en el payload.
--
-- `private.coincide_contacto(valor, contacto)`: el contacto del titular (correo o teléfono) coincide con un valor guardado.
--   Correo: sin distinguir mayúsculas ni espacios. Teléfono: por dígitos o por su número internacional.
-- `private.suprimir_titular_tienda(p_organizacion, p_contacto)`: devuelve la cantidad de consultas suprimidas.
--   · Identifica al titular por el contacto pasado y por su ficha de cliente / cuenta web de ESA organización (así suprime también la
--     consulta que escribió por otro medio). Nunca toca otra organización.
--   · Consultas: `nombre` y `contacto` pasan a «[anonimizado]»; `mensaje` a «[anonimizado]» en las de formulario y a nulo en las de
--     WhatsApp y de pedido; `nota_interna` nula; se cortan `cliente_id` y `contacto_id`.
--   · Ítems del pedido (`dominio.consulta_items`) de esas consultas: se borran (son la copia de lo que pidió la persona).
--   · Presupuestos de la tienda del titular: `nota` nula; el comprobante de venta NO se toca (un comprobante se anula, no se borra).
--   · Cola de avisos de la organización: los `pendiente`/`fallido` con su contacto se borran; los demás pierden las claves
--     `Nombre`, `Contacto`, `Mensaje`, `Pedido` y `Cliente`.
--   · Actividad: un evento `tienda.titular_suprimido` con CANTIDADES, nunca datos de la persona; solo si se suprimió algo.
--   · Idempotente. Solo roles de servicio (`service_role`, `kestra_orquestacion`, `workers_orquestacion`); `p_contacto` vacío → 22023.
--
-- Migración aditiva (sin tablas ni columnas). Reversión (lo ya suprimido no se recupera):
--   drop function private.suprimir_titular_tienda(uuid, text); drop function private.coincide_contacto(text, text);
--   delete from public.tipos_evento_actividad where tipo = 'tienda.titular_suprimido';

insert into public.tipos_evento_actividad (tipo, sensible, descripcion)
values ('tienda.titular_suprimido', false, 'Supresión a pedido del titular de los datos personales de consultas y presupuestos de la tienda')
on conflict (tipo) do nothing;

create or replace function private.coincide_contacto(p_valor text, p_contacto text)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select coalesce(case
    when p_contacto is null or btrim(p_contacto) = '' then false
    when position('@' in btrim(p_contacto)) > 0 then
      lower(btrim(coalesce(p_valor, ''))) = lower(btrim(p_contacto))
    else
      (position('@' in coalesce(p_valor, '')) = 0
       and nullif(regexp_replace(coalesce(p_valor, ''), '\D', '', 'g'), '')
           = nullif(regexp_replace(btrim(p_contacto), '\D', '', 'g'), ''))
      or (private.telefono_whatsapp(p_valor, null) is not null
          and private.telefono_whatsapp(p_valor, null) = private.telefono_whatsapp(btrim(p_contacto), null))
  end, false);
$$;

comment on function private.coincide_contacto(text, text) is
  'MSF-944: el contacto del titular (correo o teléfono) coincide con un valor guardado. Correo: minúsculas y sin espacios. Teléfono: por dígitos o por su número internacional. Sin acceso de API.';

revoke all on function private.coincide_contacto(text, text) from public, anon, authenticated;

create or replace function private.suprimir_titular_tienda(p_organizacion uuid, p_contacto text)
returns integer
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_contacto text := lower(btrim(coalesce(p_contacto, '')));
  v_contactos text[] := '{}'::text[];
  v_clientes uuid[] := '{}'::uuid[];
  v_consultas uuid[] := '{}'::uuid[];
  v_presupuestos integer := 0;
  v_total integer := 0;
begin
  if p_organizacion is null then
    raise exception 'Falta la organización' using errcode = '22023';
  end if;
  if v_contacto = '' then
    raise exception 'Falta el contacto del titular' using errcode = '22023';
  end if;

  -- El titular puede tener cuenta web o ficha de cliente (de ahí salen sus consultas y presupuestos) o ninguna.
  select coalesce(array_agg(distinct c.id), '{}'::uuid[])
    into v_clientes
    from (
      select cc.cliente_id as id
        from public.cuentas_cliente cc
        join auth.users au on au.id = cc.auth_user_id
       where cc.organizacion_id = p_organizacion
         and (private.coincide_contacto(au.email, v_contacto)
              or private.coincide_contacto(au.phone, v_contacto))
      union
      select cl.id
        from dominio.clientes cl
       where cl.organizacion_id = p_organizacion
         and (private.coincide_contacto(cl.correo, v_contacto)
              or private.coincide_contacto(cl.telefono, v_contacto)
              or private.coincide_contacto(cl.celular, v_contacto))
    ) c;

  -- Todos los contactos del titular: el pasado, más los de su ficha y su cuenta web (quien escribió por teléfono y por correo
  -- es la misma persona).
  select coalesce(array_agg(distinct x.contacto) filter (where x.contacto is not null), '{}'::text[])
    into v_contactos
    from (
      select v_contacto as contacto
      union all select cl.correo from dominio.clientes cl where cl.id = any(v_clientes)
      union all select cl.telefono from dominio.clientes cl where cl.id = any(v_clientes)
      union all select cl.celular from dominio.clientes cl where cl.id = any(v_clientes)
      union all
      select au.email from public.cuentas_cliente cc join auth.users au on au.id = cc.auth_user_id
       where cc.organizacion_id = p_organizacion and cc.cliente_id = any(v_clientes)
      union all
      select au.phone from public.cuentas_cliente cc join auth.users au on au.id = cc.auth_user_id
       where cc.organizacion_id = p_organizacion and cc.cliente_id = any(v_clientes)
    ) x;

  select coalesce(array_agg(c.id), '{}'::uuid[])
    into v_consultas
    from dominio.consultas c
   where c.organizacion_id = p_organizacion
     and not (c.nombre = '[anonimizado]' and c.contacto = '[anonimizado]')
     and (
       exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(c.contacto, v.contacto))
       or (c.cliente_id is not null and c.cliente_id = any(v_clientes))
     );

  update dominio.consultas c
     set nombre = '[anonimizado]',
         contacto = '[anonimizado]',
         mensaje = case when c.origen = 'formulario' then '[anonimizado]' else null end,
         nota_interna = null,
         cliente_id = null,
         contacto_id = null
   where c.id = any(v_consultas);
  get diagnostics v_total = row_count;

  delete from dominio.consulta_items i where i.consulta_id = any(v_consultas);

  -- Cola de avisos: SIEMPRE filtrada por organización (la misma persona puede ser cliente de dos organizaciones).
  delete from public.avisos_pendientes a
   where a.organizacion_id = p_organizacion
     and a.estado in ('pendiente', 'fallido')
     and exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(a.datos ->> 'Contacto', v.contacto));

  update public.avisos_pendientes a
     set datos = a.datos - 'Nombre' - 'Contacto' - 'Mensaje' - 'Pedido' - 'Cliente'
   where a.organizacion_id = p_organizacion
     and exists (select 1 from unnest(v_contactos) v(contacto) where private.coincide_contacto(a.datos ->> 'Contacto', v.contacto));

  -- La nota del presupuesto es dato personal; el comprobante de venta no se toca.
  update dominio.presupuestos_tienda p
     set nota = null
   where p.organizacion_id = p_organizacion
     and p.nota is not null
     and p.cliente_id = any(v_clientes);
  get diagnostics v_presupuestos = row_count;

  if v_total > 0 or v_presupuestos > 0 then
    perform private.insertar_actividad(
      p_organizacion, null, 'tienda.titular_suprimido',
      format('Suprimió los datos personales de %s consulta(s) y %s presupuesto(s) de la tienda a pedido del titular', v_total, v_presupuestos)
    );
  end if;

  return v_total;
end;
$$;

comment on function private.suprimir_titular_tienda(uuid, text) is
  'MSF-944: suprime a pedido del titular los datos personales de una organización (consultas, ítems de pedido, notas de presupuestos de la tienda y copias de avisos): anonimiza las consultas, borra sus ítems, vacía las notas y deja un evento tienda.titular_suprimido con cantidades. No toca el comprobante de venta ni otra organización. Solo roles de servicio; devuelve la cantidad de consultas suprimidas.';

revoke all on function private.suprimir_titular_tienda(uuid, text) from public, anon, authenticated;
grant execute on function private.suprimir_titular_tienda(uuid, text) to service_role;

do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'kestra_orquestacion') then
    grant usage on schema private to kestra_orquestacion;
    grant execute on function private.suprimir_titular_tienda(uuid, text) to kestra_orquestacion;
  end if;
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'workers_orquestacion') then
    grant usage on schema private to workers_orquestacion;
    grant execute on function private.suprimir_titular_tienda(uuid, text) to workers_orquestacion;
  end if;
end;
$$;
