-- MSF-1091 · F-OPI-22 (MSF-1094) · RPC de las fotos de opiniones (D8, D9, D15 de decisiones.md).
--
-- Esquemas (Principio VII, re-verificado): no se crea ni altera ninguna tabla.
--   * publico.reservar_foto_opinion_por_dominio / confirmar_foto_opinion_por_dominio / quitar_foto_opinion_por_dominio -> `publico`:
--     superficie de la tienda (sin tablas). Solo `authenticated`: `revoke … from public, anon` y `grant … to authenticated`.
--   * public.ruta_foto_opinion / foto_opinion_para_firmar / limite_foto_visitante / rutas_fotos_vigentes /
--     organizacion_del_administrador -> `public`: funciones de plataforma que usa SOLO la Edge Function `opinion-foto` con
--     `service_role`. `revoke … from public, anon, authenticated` y `grant … to service_role`. Son las únicas que conocen la ruta.
--   * publico.opiniones_producto_por_dominio y publico.mis_opiniones_por_dominio se redefinen con `create or replace` (misma firma,
--     mismos grants) para sumar `fotos: [{foto_id, orden}]`. Cuerpos de partida: los VIGENTES, 20270507000001 (la de la ficha) y
--     20270510000200 (mis opiniones, con su cupo por cuenta).
--
-- `guardar_opinion_por_dominio` y `borrar_opinion_por_dominio` NO se redefinen: editar el texto solo actualiza la fila de la opinión
-- (las fotos son filas aparte y se conservan) y borrar la opinión borra sus filas por la cascada de la FK de 20270620000100. Los
-- pgTAP de `opiniones_fotos.test.sql` lo comprueban. Redefinirlas sin cambio de comportamiento solo sumaría riesgo.
--
-- Reglas comunes de las tres de la cuenta (como las demás RPC de la cuenta web de opiniones):
--   * `security definer`, `search_path = ''`, nombres calificados, SIN SQL dinámico.
--   * Orden: bandera `tienda_opiniones` -> `private.cuenta_de_tienda(host)` (cuenta activa de la tienda del host) -> cupo -> validar ->
--     trabajar. `sin_acceso` es IDÉNTICO para bandera apagada, sin sesión, cuenta suspendida/no habilitada, usuario del panel, host
--     desconocido, tienda pausada, y opinión/foto de otra cuenta, otra tienda u otra organización (inexistente incluida).
--   * Ninguna recibe cuenta, tienda, organización ni ruta; nunca devuelven rutas: a lo sumo `foto_id` y `orden`.
--   * Respuestas `jsonb` con `estado` ∈ ok | sin_acceso | limite | tope | invalido | error. El `exception when others` registra solo
--     `sqlstate`, nunca `sqlerrm`.
--   * Cupo de SUBIDAS: `foto|<cuenta>`, 20 por minuto, solo en la reserva (confirmar y quitar son pasos de la misma subida y
--     solo operan sobre filas de la propia cuenta).
--
-- La foto cuenta y devuelve la opinión a `pendiente` SOLO al confirmarse (D9): reservar no toca el estado de la opinión, y un fallo de
-- subida (`quitar` sobre una reserva) tampoco. Quitar una foto ya confirmada sí devuelve la opinión a `pendiente` (es contenido
-- que cambió). Volver a `pendiente` limpia el motivo de rechazo y la moderación, igual que editar el texto (MSF-467).
--
-- Máximo de 3: se cuentan las confirmadas y las reservas de menos de 10 minutos, con la fila de la opinión bloqueada (`for update`)
-- para que dos subidas paralelas no superen el tope; las reservas vencidas (más de 10 minutos sin confirmar) se borran antes de contar.
--
-- Migración aditiva. Reversión (migración posterior; no se ejecuta en el mismo PR):
--   drop function if exists publico.reservar_foto_opinion_por_dominio(text, uuid);
--   drop function if exists publico.confirmar_foto_opinion_por_dominio(text, uuid, text);
--   drop function if exists publico.quitar_foto_opinion_por_dominio(text, uuid);
--   drop function if exists public.ruta_foto_opinion(uuid);
--   drop function if exists public.foto_opinion_para_firmar(text, uuid, uuid);
--   drop function if exists public.limite_foto_visitante(text);
--   drop function if exists public.rutas_fotos_vigentes(uuid);
--   drop function if exists public.organizacion_del_administrador(uuid);
--   drop function if exists private.limite_fotos_por_minuto();
--   drop function if exists private.limite_firmas_foto_por_minuto();
--   y restaurar publico.opiniones_producto_por_dominio y publico.mis_opiniones_por_dominio desde 20270507000001 y 20270510000200.

-- Cupos (funciones para ajustarlos sin tocar las RPC).
create or replace function private.limite_fotos_por_minuto()
returns integer
language sql
immutable
set search_path = ''
as $$ select 20; $$;

create or replace function private.limite_firmas_foto_por_minuto()
returns integer
language sql
immutable
set search_path = ''
as $$ select 60; $$;

revoke execute on function private.limite_fotos_por_minuto() from public, anon, authenticated;
revoke execute on function private.limite_firmas_foto_por_minuto() from public, anon, authenticated;

-- ============================================================================
-- Reservar el lugar de una foto (antes de subir el archivo)
-- ============================================================================
create or replace function publico.reservar_foto_opinion_por_dominio(host text, opinion_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  c_maximo constant integer := 3;
  v_cuenta record;
  v_cupo jsonb;
  v_opinion uuid;
  v_ocupadas integer;
  v_orden smallint;
  v_foto uuid;
begin
  if not private.bandera_activa('tienda_opiniones') then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  select * into v_cuenta from private.cuenta_de_tienda(host);
  if not found then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  -- Cupo de LLAMADAS por cuenta: se consume antes de mirar la opinión, así también cuentan las que apuntan a una ajena.
  v_cupo := private.registrar_pedido_publico('foto|' || v_cuenta.cuenta_cliente_id::text, private.limite_fotos_por_minuto());
  if (v_cupo ->> 'limitado')::boolean then
    return jsonb_build_object('estado', 'limite', 'espera_segundos', (v_cupo ->> 'espera_segundos')::integer);
  end if;

  if opinion_id is null then
    return jsonb_build_object('estado', 'invalido');
  end if;

  -- Solo la opinión de la propia cuenta en SU tienda. Se bloquea la fila: la cuenta de fotos es atómica aunque lleguen subidas
  -- en paralelo. Inexistente, de otra cuenta, de otra tienda u otra organización: el mismo `sin_acceso`.
  select o.id into v_opinion
    from dominio.opiniones_producto o
   where o.id = opinion_id
     and o.cuenta_cliente_id = v_cuenta.cuenta_cliente_id
     and o.empresa_id = v_cuenta.empresa_id
     and o.organizacion_id = v_cuenta.organizacion_id
     for update;
  if v_opinion is null then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  -- Las reservas vencidas no ocupan lugar: se liberan acá.
  delete from dominio.opiniones_fotos f
   where f.opinion_id = v_opinion
     and f.confirmada_en is null
     and f.reservada_en < pg_catalog.now() - interval '10 minutes';

  select count(*)::integer into v_ocupadas from dominio.opiniones_fotos f where f.opinion_id = v_opinion;
  if v_ocupadas >= c_maximo then
    return jsonb_build_object('estado', 'tope');
  end if;

  -- El primer orden libre (1 a 3): una foto quitada deja su lugar a la siguiente.
  select min(g.n)::smallint into v_orden
    from generate_series(1, c_maximo) g (n)
   where not exists (select 1 from dominio.opiniones_fotos f where f.opinion_id = v_opinion and f.orden = g.n);

  insert into dominio.opiniones_fotos (opinion_id, organizacion_id, empresa_id, orden)
  values (v_opinion, v_cuenta.organizacion_id, v_cuenta.empresa_id, v_orden)
  returning id into v_foto;

  return jsonb_build_object('estado', 'ok', 'foto_id', v_foto, 'orden', v_orden);
exception when others then
  raise warning 'reservar_foto_opinion_por_dominio falló: %', sqlstate;
  return jsonb_build_object('estado', 'error');
end;
$$;

revoke execute on function publico.reservar_foto_opinion_por_dominio(text, uuid) from public, anon;
grant execute on function publico.reservar_foto_opinion_por_dominio(text, uuid) to authenticated;

comment on function publico.reservar_foto_opinion_por_dominio(text, uuid) is
  'MSF-1094 (D9): reserva un lugar (orden 1-3) para una foto de la opinión PROPIA de la cuenta activa en la tienda del host. No cambia el estado de la opinión. Máximo 3 entre confirmadas y reservas de menos de 10 minutos (libera las vencidas); 20 por minuto por cuenta (foto|<cuenta>). Devuelve solo foto_id y orden, nunca la ruta. {estado: ok|sin_acceso|limite|tope|invalido|error}.';

-- ============================================================================
-- Confirmar la foto (después de validar y subir el archivo)
-- ============================================================================
create or replace function publico.confirmar_foto_opinion_por_dominio(host text, foto_id uuid, extension text)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_cuenta record;
  v_opinion uuid;
  v_foto dominio.opiniones_fotos%rowtype;
begin
  if not private.bandera_activa('tienda_opiniones') then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  select * into v_cuenta from private.cuenta_de_tienda(host);
  if not found then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  if foto_id is null then
    return jsonb_build_object('estado', 'invalido');
  end if;

  -- Solo la foto de una opinión de la propia cuenta en su tienda.
  select f.opinion_id into v_opinion
    from dominio.opiniones_fotos f
    join dominio.opiniones_producto o
      on o.id = f.opinion_id and o.organizacion_id = f.organizacion_id and o.empresa_id = f.empresa_id
   where f.id = foto_id
     and o.cuenta_cliente_id = v_cuenta.cuenta_cliente_id
     and o.empresa_id = v_cuenta.empresa_id
     and o.organizacion_id = v_cuenta.organizacion_id;
  if v_opinion is null then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  if extension is null or extension not in ('jpg', 'png', 'webp') then
    return jsonb_build_object('estado', 'invalido');
  end if;

  -- Bloquea la opinión y vuelve a leer la foto: pudo quitarse entre la lectura y el bloqueo.
  perform 1 from dominio.opiniones_producto o where o.id = v_opinion for update;
  select * into v_foto from dominio.opiniones_fotos f where f.id = foto_id for update;
  if not found then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  -- Idempotente: confirmar otra vez una foto confirmada no cambia nada (un reintento por red caída).
  if v_foto.confirmada_en is not null then
    return jsonb_build_object('estado', 'ok');
  end if;

  -- Una reserva vencida ya no tiene su lugar asegurado (la siguiente reserva puede haberlo reasignado).
  if v_foto.reservada_en < pg_catalog.now() - interval '10 minutes' then
    return jsonb_build_object('estado', 'invalido');
  end if;

  -- El archivo tiene que existir en el bucket: solo la función de borde (service_role) puede crearlo, así que confirmar sin subir
  -- (o con otra extensión) no marca una foto como lista. La reserva sigue en pie.
  perform 1 from storage.objects so
   where so.bucket_id = 'opiniones-fotos'
     and so.name = v_foto.organizacion_id::text || '/' || v_foto.empresa_id::text || '/' || v_foto.opinion_id::text || '/'
                   || v_foto.id::text || '.' || extension;
  if not found then
    return jsonb_build_object('estado', 'invalido');
  end if;

  update dominio.opiniones_fotos f
     set confirmada_en = pg_catalog.now(), extension = extension
   where f.id = v_foto.id;

  -- Contenido nuevo: la opinión se vuelve a moderar (como al editar el texto).
  update dominio.opiniones_producto o
     set estado = 'pendiente', motivo_rechazo = null, moderada_por = null, moderada_en = null,
         actualizada_en = pg_catalog.now()
   where o.id = v_opinion;

  return jsonb_build_object('estado', 'ok');
exception when others then
  raise warning 'confirmar_foto_opinion_por_dominio falló: %', sqlstate;
  return jsonb_build_object('estado', 'error');
end;
$$;

revoke execute on function publico.confirmar_foto_opinion_por_dominio(text, uuid, text) from public, anon;
grant execute on function publico.confirmar_foto_opinion_por_dominio(text, uuid, text) to authenticated;

comment on function publico.confirmar_foto_opinion_por_dominio(text, uuid, text) is
  'MSF-1094 (D9): confirma la foto reservada de la opinión PROPIA (extensión jpg, png o webp detectada por la función de borde): la cuenta cuenta y la opinión vuelve a pendiente. Exige que el objeto exista en storage (bucket opiniones-fotos, ruta con la extensión); si no, invalido y la reserva sigue. Idempotente; una reserva vencida responde invalido. {estado: ok|sin_acceso|invalido|error}.';

-- ============================================================================
-- Quitar la foto (borrar una subida fallida o una foto propia). Idempotente.
-- ============================================================================
create or replace function publico.quitar_foto_opinion_por_dominio(host text, foto_id uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_cuenta record;
  v_opinion uuid;
  v_confirmada timestamptz;
  v_borradas integer;
begin
  if not private.bandera_activa('tienda_opiniones') then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  select * into v_cuenta from private.cuenta_de_tienda(host);
  if not found then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  if foto_id is null then
    return jsonb_build_object('estado', 'invalido');
  end if;

  select f.opinion_id into v_opinion
    from dominio.opiniones_fotos f
    join dominio.opiniones_producto o
      on o.id = f.opinion_id and o.organizacion_id = f.organizacion_id and o.empresa_id = f.empresa_id
   where f.id = foto_id
     and o.cuenta_cliente_id = v_cuenta.cuenta_cliente_id
     and o.empresa_id = v_cuenta.empresa_id
     and o.organizacion_id = v_cuenta.organizacion_id;
  -- Inexistente o ajena: ok, sin distinguirlas (idempotente), pero `borrada = false`: la función de borde NO toca el archivo.
  if v_opinion is null then
    return jsonb_build_object('estado', 'ok', 'borrada', false);
  end if;

  perform 1 from dominio.opiniones_producto o where o.id = v_opinion for update;

  delete from dominio.opiniones_fotos f
   where f.id = foto_id and f.opinion_id = v_opinion
  returning f.confirmada_en into v_confirmada;
  get diagnostics v_borradas = row_count;

  -- Solo una foto ya confirmada cambia el contenido de la opinión; una reserva liberada no la toca.
  if v_confirmada is not null then
    update dominio.opiniones_producto o
       set estado = 'pendiente', motivo_rechazo = null, moderada_por = null, moderada_en = null,
           actualizada_en = pg_catalog.now()
     where o.id = v_opinion;
  end if;

  -- `borrada = true` SOLO si se borró una fila de ESTA cuenta: es la única señal para que la función de borde borre el archivo.
  return jsonb_build_object('estado', 'ok', 'borrada', v_borradas > 0);
exception when others then
  raise warning 'quitar_foto_opinion_por_dominio falló: %', sqlstate;
  return jsonb_build_object('estado', 'error');
end;
$$;

revoke execute on function publico.quitar_foto_opinion_por_dominio(text, uuid) from public, anon;
grant execute on function publico.quitar_foto_opinion_por_dominio(text, uuid) to authenticated;

comment on function publico.quitar_foto_opinion_por_dominio(text, uuid) is
  'MSF-1094 (D9): borra la fila de una foto de la opinión PROPIA (reservada o confirmada); si estaba confirmada, la opinión vuelve a pendiente. Idempotente: inexistente o ajena responde ok con borrada=false (la función de borde no toca el archivo); borrada=true solo si borró una fila de la propia cuenta. {estado: ok|sin_acceso|invalido|error, borrada}.';

-- ============================================================================
-- Solo service_role (Edge Function `opinion-foto`): rutas, firma y barrido
-- ============================================================================
-- Ruta completa del archivo (con extensión si está confirmada) o su prefijo sin extensión si todavía está reservada.
create or replace function public.ruta_foto_opinion(p_foto_id uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select f.organizacion_id::text || '/' || f.empresa_id::text || '/' || f.opinion_id::text || '/' || f.id::text
         || case when f.confirmada_en is not null and f.extension is not null then '.' || f.extension else '' end
    from dominio.opiniones_fotos f
   where f.id = p_foto_id;
$$;

revoke execute on function public.ruta_foto_opinion(uuid) from public, anon, authenticated;
grant execute on function public.ruta_foto_opinion(uuid) to service_role;

comment on function public.ruta_foto_opinion(uuid) is
  'MSF-1094 (D9): ruta del archivo <organizacion>/<empresa>/<opinión>/<foto>[.<extensión>] (la extensión solo si la foto está confirmada). Solo service_role (Edge Function): ninguna RPC de un navegador devuelve rutas.';

-- Ruta de una foto para firmar, o null. Idéntico para inexistente, sin confirmar, de otra tienda, opinión no aceptada ajena y bandera
-- apagada: la función de borde responde el mismo 404. Visible si la opinión está aceptada en la tienda del host o si `p_uid` es la
-- cuenta autora (activa) de la opinión.
create or replace function public.foto_opinion_para_firmar(p_host text, p_foto_id uuid, p_uid uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select f.organizacion_id::text || '/' || f.empresa_id::text || '/' || f.opinion_id::text || '/' || f.id::text || '.' || f.extension
    from dominio.opiniones_fotos f
    join dominio.opiniones_producto o
      on o.id = f.opinion_id and o.organizacion_id = f.organizacion_id and o.empresa_id = f.empresa_id
    join dominio.tiendas ti
      on ti.empresa_id = f.empresa_id and ti.organizacion_id = f.organizacion_id
     and ti.dominio = private.normalizar_host(p_host)
    join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id and e.activa
   where private.bandera_activa('tienda_opiniones')
     and f.id = p_foto_id
     and f.confirmada_en is not null
     and f.extension is not null
     and (
       o.estado = 'aceptada'
       or (p_uid is not null and exists (
             select 1 from public.cuentas_cliente cc
              where cc.id = o.cuenta_cliente_id and cc.auth_user_id = p_uid and cc.estado = 'activa'))
     );
$$;

revoke execute on function public.foto_opinion_para_firmar(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.foto_opinion_para_firmar(text, uuid, uuid) to service_role;

comment on function public.foto_opinion_para_firmar(text, uuid, uuid) is
  'MSF-1094 (D8): ruta de una foto CONFIRMADA solo si la bandera tienda_opiniones está encendida, la tienda del host es la de la foto y la opinión está aceptada o p_uid es la cuenta autora activa; si no, null (la función de borde responde un 404 uniforme). Solo service_role.';

-- Cupo de firmas por visitante: 60 por minuto. Devuelve true si la firma está DENTRO del cupo y false si lo superó (o si no hay
-- visitante identificable: falla cerrada). Clave propia `foto-firma|…`; usa el mismo contador que el resto de los cupos públicos.
create or replace function public.limite_foto_visitante(p_visitante text)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_cupo jsonb;
begin
  if p_visitante is null or pg_catalog.btrim(p_visitante) = '' then
    return false;
  end if;
  v_cupo := private.registrar_pedido_publico('foto-firma|' || p_visitante, private.limite_firmas_foto_por_minuto());
  return not (v_cupo ->> 'limitado')::boolean;
end;
$$;

revoke execute on function public.limite_foto_visitante(text) from public, anon, authenticated;
grant execute on function public.limite_foto_visitante(text) to service_role;

comment on function public.limite_foto_visitante(text) is
  'MSF-1094 (D9, CA-307): cupo de 60 firmas por minuto por visitante (clave foto-firma|<visitante>, HMAC de la IP calculado por la función de borde). Devuelve true si está dentro del cupo y false si lo superó o no hay visitante (falla cerrada). Solo service_role.';

-- Rutas con fila vigente para el barrido: confirmadas (ruta con extensión) y reservas de menos de 10 minutos (todavía sin extensión:
-- se devuelven las tres posibles, así el barrido compara por igualdad exacta). Borra antes las reservas vencidas de ese alcance.
-- `p_organizacion` nulo = todas las organizaciones (alcance global de service_role).
create or replace function public.rutas_fotos_vigentes(p_organizacion uuid default null)
returns setof text
language plpgsql
volatile
security definer
set search_path = ''
as $$
begin
  delete from dominio.opiniones_fotos f
   where f.confirmada_en is null
     and f.reservada_en < pg_catalog.now() - interval '10 minutes'
     and (p_organizacion is null or f.organizacion_id = p_organizacion);

  return query
    select b.base || case when f.confirmada_en is not null then '.' || f.extension else '' end
      from dominio.opiniones_fotos f
     cross join lateral (
       select f.organizacion_id::text || '/' || f.empresa_id::text || '/' || f.opinion_id::text || '/' || f.id::text as base
     ) b
     where f.confirmada_en is not null
       and (p_organizacion is null or f.organizacion_id = p_organizacion)
    union all
    select b.base || '.' || e.ext
      from dominio.opiniones_fotos f
     cross join lateral (
       select f.organizacion_id::text || '/' || f.empresa_id::text || '/' || f.opinion_id::text || '/' || f.id::text as base
     ) b
     cross join (values ('jpg'), ('png'), ('webp')) e (ext)
     where f.confirmada_en is null
       and (p_organizacion is null or f.organizacion_id = p_organizacion);
end;
$$;

revoke execute on function public.rutas_fotos_vigentes(uuid) from public, anon, authenticated;
grant execute on function public.rutas_fotos_vigentes(uuid) to service_role;

comment on function public.rutas_fotos_vigentes(uuid) is
  'MSF-1094 (D15): rutas de los archivos con fila vigente (confirmadas con su extensión; reservas de menos de 10 minutos con las tres extensiones posibles) para que el barrido solo borre archivos SIN fila. Antes borra las reservas vencidas. p_organizacion nulo = global. Solo service_role.';

-- Organización donde `p_uid` es Administrador vigente (una por usuario), o null. Para limitar el barrido de un Administrador a su prefijo.
create or replace function public.organizacion_del_administrador(p_uid uuid)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select u.organizacion_id
    from public.usuarios_organizacion u
   where u.user_id = p_uid
     and u.rol_id = 'administrador'
     and u.estado = 'activo';
$$;

revoke execute on function public.organizacion_del_administrador(uuid) from public, anon, authenticated;
grant execute on function public.organizacion_del_administrador(uuid) to service_role;

comment on function public.organizacion_del_administrador(uuid) is
  'MSF-1094 (D15): organización en la que p_uid es Administrador vigente (rol administrador, estado activo) o null. La Edge Function opinion-foto la usa para limitar el barrido de un Administrador a su propia organización. Solo service_role.';

-- ============================================================================
-- Lecturas: suman `fotos: [{foto_id, orden}]` (solo confirmadas; sin ruta)
-- ============================================================================
-- Ficha del producto: cuerpo vigente de 20270507000001; cada fila (opinión ACEPTADA) suma sus fotos confirmadas.
create or replace function publico.opiniones_producto_por_dominio(
  host text,
  producto_id uuid,
  desde_creada timestamptz default null,
  desde_id uuid default null,
  limite integer default 10
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_empresa uuid;
  v_org uuid;
  v_cuenta uuid;
  v_limite_llamadas jsonb;
  v_limite integer := least(greatest(coalesce(limite, 10), 1), 50);
  v_visible boolean;
  v_promedio numeric;
  v_cantidad bigint;
  v_filas jsonb;
  v_siguiente jsonb;
begin
  -- Bandera apagada: ficha idéntica a la de hoy, sin tocar datos ni gastar cupo.
  if not private.bandera_activa('tienda_opiniones') then
    return jsonb_build_object('estado', 'ok',
      'resumen', jsonb_build_object('promedio', null, 'cantidad', 0), 'filas', '[]'::jsonb, 'siguiente', null);
  end if;

  select e.id, e.organizacion_id into v_empresa, v_org
    from dominio.tiendas ti
    join dominio.empresas e on e.id = ti.empresa_id and e.organizacion_id = ti.organizacion_id and e.activa
   where ti.dominio = private.normalizar_host(host);
  if v_empresa is null then
    return jsonb_build_object('estado', 'error');
  end if;

  v_limite_llamadas := private.registrar_pedido_publico(
    'opinion|lectura|' || private.visitante_publico(host), private.limite_opiniones_lectura_por_minuto());
  if (v_limite_llamadas ->> 'limitado')::boolean then
    return jsonb_build_object('estado', 'limite', 'espera_segundos', (v_limite_llamadas ->> 'espera_segundos')::integer);
  end if;

  if producto_id is null then
    return jsonb_build_object('estado', 'no_encontrado');
  end if;

  select exists (
    select 1 from private.catalogo_tienda_efectivo(v_empresa) x
     where x.producto_id = producto_id and x.efectivo)
    into v_visible;
  if not v_visible then
    return jsonb_build_object('estado', 'no_encontrado');
  end if;

  -- Con sesión, marca la propia (si no hay sesión o cuenta válida, nadie es «mía»).
  select c.cuenta_cliente_id into v_cuenta from private.cuenta_de_tienda(host) c;

  -- El resumen y la lista salen del MISMO conjunto (aceptadas): promedio y cantidad siempre coinciden con lo que se puede
  -- paginar. El resumen se calcula SOLO sobre la tabla de opiniones (índice parcial cubriente `opiniones_producto_resumen_idx`).
  select round(avg(o.puntuacion)::numeric, 1), count(*)
    into v_promedio, v_cantidad
    from dominio.opiniones_producto o
   where o.empresa_id = v_empresa and o.organizacion_id = v_org
     and o.producto_id = producto_id and o.estado = 'aceptada';

  -- Un cursor a medias se ignora; el cursor (creada_en, id) solo ordena.
  with pagina as (
    select o.id, o.creada_en, o.puntuacion, o.comentario, o.cuenta_cliente_id
      from dominio.opiniones_producto o
     where o.empresa_id = v_empresa and o.organizacion_id = v_org
       and o.producto_id = producto_id and o.estado = 'aceptada'
       and (desde_creada is null or desde_id is null or (o.creada_en, o.id) < (desde_creada, desde_id))
     order by o.creada_en desc, o.id desc
     limit v_limite + 1
  ),
  numerada as (
    select p.*, row_number() over (order by p.creada_en desc, p.id desc) as n
      from pagina p
  )
  select coalesce(jsonb_agg(
           jsonb_build_object(
             'id', nu.id,
             'nombre_pila', private.nombre_publico_cliente(cl.nombre),
             'puntuacion', nu.puntuacion,
             'comentario', nu.comentario,
             'fecha', to_char(nu.creada_en at time zone 'America/Argentina/Buenos_Aires', 'YYYY-MM-DD'),
             'es_mia', v_cuenta is not null and nu.cuenta_cliente_id = v_cuenta,
             -- Solo fotos confirmadas y solo su identificador y orden: la ruta no sale nunca de la base hacia un navegador.
             'fotos', coalesce((
               select jsonb_agg(jsonb_build_object('foto_id', f.id, 'orden', f.orden) order by f.orden)
                 from dominio.opiniones_fotos f
                where f.opinion_id = nu.id and f.confirmada_en is not null), '[]'::jsonb)
           ) order by nu.n) filter (where nu.n <= v_limite), '[]'::jsonb),
         (select jsonb_build_object('creada', u.creada_en, 'id', u.id)
            from numerada u
           where u.n = v_limite and exists (select 1 from numerada s where s.n = v_limite + 1))
    into v_filas, v_siguiente
    from numerada nu
    join public.cuentas_cliente cc on cc.id = nu.cuenta_cliente_id
    join dominio.clientes cl on cl.id = cc.cliente_id and cl.organizacion_id = cc.organizacion_id;

  return jsonb_build_object('estado', 'ok',
    'resumen', jsonb_build_object('promedio', v_promedio, 'cantidad', v_cantidad),
    'filas', v_filas, 'siguiente', v_siguiente);
exception when others then
  raise warning 'opiniones_producto_por_dominio falló: %', sqlstate;
  return jsonb_build_object('estado', 'error');
end;
$$;

comment on function publico.opiniones_producto_por_dominio(text, uuid, timestamptz, uuid, integer) is
  'MSF-467 (RF-OPI-9, D7, D9): resumen {promedio (un decimal o null), cantidad} y opiniones ACEPTADAS del producto en la tienda del host, nuevas primero, cursor (creada_en, id) que solo ordena, límite 1-50 (10). Lista blanca: id, nombre_pila, puntuacion, comentario, fecha, es_mia, fotos. MSF-1094: fotos = [{foto_id, orden}] solo confirmadas, sin ruta. Producto no visible = no_encontrado; 30 llamadas por minuto por visitante; bandera apagada = lista vacía.';

-- «Mis opiniones»: cuerpo vigente de 20270510000200 (con su cupo por cuenta); cada fila suma las fotos confirmadas PROPIAS
-- (la cuenta autora ve las de sus opiniones pendientes, rechazadas y aceptadas; la lectura filtra por la cuenta de la sesión).
create or replace function publico.mis_opiniones_por_dominio(
  host text,
  desde_creada timestamptz default null,
  desde_id uuid default null,
  limite integer default 20
)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_cuenta record;
  v_limite_llamadas jsonb;
  v_cupo_cuenta jsonb;
  v_limite integer := least(greatest(coalesce(limite, 20), 1), 50);
  v_total bigint;
  v_filas jsonb;
  v_siguiente jsonb;
begin
  if not private.bandera_activa('tienda_opiniones') then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  select * into v_cuenta from private.cuenta_de_tienda(host);
  if not found then
    return jsonb_build_object('estado', 'sin_acceso');
  end if;

  -- MSF-1001: cupo por CUENTA (además del de visitante de abajo, que una cuenta con varios dispositivos o visitantes evita).
  v_cupo_cuenta := private.registrar_pedido_publico('opiniones_cuenta|' || v_cuenta.cuenta_cliente_id::text, private.limite_llamadas_cuenta_por_minuto());
  if (v_cupo_cuenta ->> 'limitado')::boolean then
    return jsonb_build_object('estado', 'limite', 'espera_segundos', (v_cupo_cuenta ->> 'espera_segundos')::integer);
  end if;

  -- Cupo de llamadas de LECTURA (el mismo `opinion|lectura|…` de la ficha: 30 por minuto por visitante). Acota el costo de evaluar el
  -- catálogo efectivo de la tienda en cada llamada. Con el límite superado responde `limite`.
  v_limite_llamadas := private.registrar_pedido_publico(
    'opinion|lectura|' || private.visitante_publico(host), private.limite_opiniones_lectura_por_minuto());
  if (v_limite_llamadas ->> 'limitado')::boolean then
    return jsonb_build_object('estado', 'limite', 'espera_segundos', (v_limite_llamadas ->> 'espera_segundos')::integer);
  end if;

  -- Solo productos visibles hoy (como los favoritos). El cursor (creada_en, id) solo ordena: la consulta siempre filtra por la cuenta.
  -- `base` se materializa: el catálogo efectivo se evalúa UNA vez aunque `base` se use dos veces (la tanda y el total).
  with base as materialized (
    select o.id, o.creada_en, o.producto_id, o.puntuacion, o.comentario, o.estado, o.motivo_rechazo, o.actualizada_en
      from dominio.opiniones_producto o
      join private.catalogo_tienda_efectivo(v_cuenta.empresa_id) x on x.producto_id = o.producto_id and x.efectivo
     where o.cuenta_cliente_id = v_cuenta.cuenta_cliente_id
       and o.empresa_id = v_cuenta.empresa_id
       and o.organizacion_id = v_cuenta.organizacion_id
  ),
  pagina as (
    select b.*
      from base b
     where desde_creada is null or desde_id is null or (b.creada_en, b.id) < (desde_creada, desde_id)
     order by b.creada_en desc, b.id desc
     limit v_limite + 1
  ),
  numerada as (
    select p.*, row_number() over (order by p.creada_en desc, p.id desc) as n
      from pagina p
  )
  select (select count(*) from base),
         coalesce(jsonb_agg(
           jsonb_build_object(
             'id', nu.id,
             'producto_id', nu.producto_id,
             'producto_nombre', pr.nombre,
             'puntuacion', nu.puntuacion,
             'comentario', nu.comentario,
             'estado', nu.estado,
             'motivo_rechazo', nu.motivo_rechazo,
             'creada_en', nu.creada_en,
             'actualizada_en', nu.actualizada_en,
             -- Solo fotos confirmadas y solo su identificador y orden: la ruta no sale nunca de la base hacia un navegador.
             'fotos', coalesce((
               select jsonb_agg(jsonb_build_object('foto_id', f.id, 'orden', f.orden) order by f.orden)
                 from dominio.opiniones_fotos f
                where f.opinion_id = nu.id and f.confirmada_en is not null), '[]'::jsonb)
           ) order by nu.n) filter (where nu.n <= v_limite), '[]'::jsonb),
         (select jsonb_build_object('creada', u.creada_en, 'id', u.id)
            from numerada u
           where u.n = v_limite and exists (select 1 from numerada s where s.n = v_limite + 1))
    into v_total, v_filas, v_siguiente
    from numerada nu
    join dominio.productos pr on pr.id = nu.producto_id and pr.organizacion_id = v_cuenta.organizacion_id;

  return jsonb_build_object('estado', 'ok', 'total', v_total, 'filas', v_filas, 'siguiente', v_siguiente);
exception when others then
  raise warning 'mis_opiniones_por_dominio falló: %', sqlstate;
  return jsonb_build_object('estado', 'error');
end;
$$;

comment on function publico.mis_opiniones_por_dominio(text, timestamptz, uuid, integer) is
  'MSF-467 (RF-OPI-8): opiniones de la cuenta activa en la tienda del host (solo de productos visibles hoy), nuevas primero, cursor (desde_creada, desde_id) que solo ordena, límite 1–50 (20). Incluye estado y motivo de rechazo: solo las ve la cuenta autora. MSF-1094: fotos = [{foto_id, orden}] confirmadas propias, sin ruta. 30 llamadas por minuto por visitante y 120 por cuenta (`limite`). siguiente = {creada, id} o null.';
