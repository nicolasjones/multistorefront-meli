-- MSF-1143 (F-NOT-04, épica MSF-1141): los resúmenes semanal y de reposición llegan también a la campana.
--
-- Esquema (Principio VII): sin tablas nuevas. Se redefinen dos funciones de `service_role` desde su cuerpo vigente:
--   · public.cerrar_resumen_semanal (20270324100200, con las tablas ya en `dominio` desde 20270516000400).
--   · public.cerrar_resumen_reposicion (20261212140100).
-- Al cerrar un resumen como enviado se crea una notificación por destinatario (`private.emitir_notificacion`, idempotente por
-- `resumen:<id>`: un reintento del cierre no duplica). Los destinatarios son los del correo (mismo criterio de rol), sin exigir
-- el correo en sí. Un fallo al notificar solo registra el sqlstate y nunca impide cerrar el resumen (RF-NOT-04-8).
--
-- Quién recibe cada resumen se define UNA sola vez, por persona: `private.usuarios_resumen_semanal` y
-- `private.usuarios_resumen_reposicion` (nuevas). Las funciones de correo (`destinatarios_resumen_*`, vigentes en
-- 20270324100200 y 20261212140100) se redefinen para tomar de ahí a las personas y sumarle solo el correo; así el correo y la
-- campana no pueden divergir.
--
-- Migración aditiva. Reversión (migración posterior): recrear las cuatro funciones públicas/privadas con los cuerpos de las
-- migraciones citadas y `drop function private.usuarios_resumen_semanal(uuid), private.usuarios_resumen_reposicion(uuid)`.

create or replace function private.usuarios_resumen_semanal(p_organizacion uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select uo.user_id
    from public.usuarios_organizacion uo
   where uo.organizacion_id = p_organizacion
     and uo.estado = 'activo'
     and uo.rol_id = 'administrador';
$$;

create or replace function private.usuarios_resumen_reposicion(p_organizacion uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select uo.user_id
    from public.usuarios_organizacion uo
   where uo.organizacion_id = p_organizacion
     and uo.estado = 'activo'
     and coalesce(
       (select p.nivel from public.permisos_rol p
         where p.organizacion_id = uo.organizacion_id and p.rol_id = uo.rol_id and p.seccion = 'stock'),
       (select m.nivel from private.matriz_inicial() m
         where m.rol_id = uo.rol_id and m.seccion = 'stock')
     ) = 'edicion';
$$;

create or replace function private.destinatarios_resumen_semanal(p_organizacion uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct lower(btrim(u.email)) order by lower(btrim(u.email))), '{}'::text[])
  from private.usuarios_resumen_semanal(p_organizacion) r(user_id)
  join auth.users u on u.id = r.user_id
  where u.email is not null
    and btrim(u.email) <> ''
    and coalesce(
      (select p.activo from public.preferencias_aviso p
        where p.user_id = r.user_id and p.tipo_aviso = 'resumen_semanal'),
      true
    );
$$;

create or replace function private.destinatarios_resumen_reposicion(p_organizacion uuid)
returns text[]
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(array_agg(distinct lower(btrim(u.email))), '{}'::text[])
  from private.usuarios_resumen_reposicion(p_organizacion) r(user_id)
  join auth.users u on u.id = r.user_id
  where u.email is not null
    and btrim(u.email) <> '';
$$;

revoke execute on function private.usuarios_resumen_semanal(uuid) from public, anon, authenticated;
revoke execute on function private.usuarios_resumen_reposicion(uuid) from public, anon, authenticated;

create or replace function public.cerrar_resumen_semanal(p_resumen uuid, p_enviado boolean, p_error text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_desde date;
  v_hasta date;
  v_user uuid;
begin
  if p_enviado then
    -- `pausado` también: si la pausa llegó con el correo ya en camino, el envío salió y tiene que quedar registrado.
    update dominio.resumen_semanal_envios e
       set estado = 'enviado', enviado_en = now(), ultimo_error = null, updated_at = now()
     where e.id = p_resumen and e.estado in ('pendiente', 'pausado')
    returning e.organizacion_id, e.semana_desde, e.semana_hasta into v_org, v_desde, v_hasta;
    if found then
      -- Notificación en la campana: los administradores con el resumen encendido (la baja personal vale en correo_propio).
      begin
        for v_user in select r.user_id from private.usuarios_resumen_semanal(v_org) r(user_id)
        loop
          perform private.emitir_notificacion(
            'resumen_semanal', v_org,
            jsonb_build_object('Semana', to_char(v_desde, 'DD/MM') || ' al ' || to_char(v_hasta, 'DD/MM')),
            '/', null, 'resumen:' || p_resumen::text, v_user
          );
        end loop;
      exception when others then
        raise warning 'No se pudo avisar el resumen semanal en la campana: %', sqlstate;
      end;
      return 'enviado';
    end if;
    return null;
  end if;

  update dominio.resumen_semanal_envios e
     set estado = 'fallido',
         ultimo_error = left(nullif(btrim(regexp_replace(coalesce(p_error, ''), '\s+', ' ', 'g')), ''), 500),
         updated_at = now()
   where e.id = p_resumen and e.estado = 'pendiente';
  if found then
    return 'fallido';
  end if;
  return null;
end;
$$;

create or replace function public.cerrar_resumen_reposicion(p_resumen uuid, p_enviado boolean, p_error text default null)
returns text
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_resumen dominio.stock_avisos_reposicion%rowtype;
  v_user uuid;
begin
  select * into v_resumen
    from dominio.stock_avisos_reposicion r
   where r.id = p_resumen and r.estado = 'pendiente'
   for update;
  if not found then
    return null;
  end if;

  if p_enviado then
    insert into dominio.stock_alertas_avisadas (organizacion_id, producto_id, estado_avisado, avisado_en)
    select v_resumen.organizacion_id, (p ->> 'producto_id')::uuid, p ->> 'estado', now()
      from jsonb_array_elements(v_resumen.productos) p
     where p ->> 'estado' in ('stock_bajo', 'sin_stock')
       and exists (select 1 from dominio.productos pr
                    where pr.id = (p ->> 'producto_id')::uuid and pr.organizacion_id = v_resumen.organizacion_id)
    on conflict (organizacion_id, producto_id)
      do update set estado_avisado = excluded.estado_avisado, avisado_en = excluded.avisado_en;

    update dominio.stock_avisos_reposicion
       set estado = 'enviado', enviado_en = now(), ultimo_error = null, updated_at = now()
     where id = p_resumen;

    -- Notificación en la campana: las mismas personas que el correo (`usuarios_resumen_reposicion`), sin exigir el correo en sí.
    begin
      for v_user in select r.user_id from private.usuarios_resumen_reposicion(v_resumen.organizacion_id) r(user_id)
      loop
        perform private.emitir_notificacion(
          'resumen_reposicion', v_resumen.organizacion_id,
          jsonb_build_object('Productos', jsonb_array_length(v_resumen.productos)),
          '/stock', null, 'resumen:' || p_resumen::text, v_user
        );
      end loop;
    exception when others then
      raise warning 'No se pudo avisar el resumen de reposición en la campana: %', sqlstate;
    end;
    return 'enviado';
  end if;

  update dominio.stock_avisos_reposicion
     set estado = 'fallido',
         ultimo_error = left(nullif(btrim(regexp_replace(coalesce(p_error, ''), '\s+', ' ', 'g')), ''), 500),
         updated_at = now()
   where id = p_resumen;
  return 'fallido';
end;
$$;
