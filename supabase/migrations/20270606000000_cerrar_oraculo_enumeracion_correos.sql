-- MSF-478 / MSF-473 (Seg. MSF-477 / MSF-470): cierra el oráculo de enumeración de correos
-- del bloqueo de ingreso.
--
-- Oráculo que había: el hook `password_verification_attempt` (20261014100000) cuenta los
-- fallos solo de usuarios EXISTENTES (GoTrue no lo invoca para un correo inexistente) y
-- comparte la fila de contador con el cliente. Tras 5 llamados directos a
-- /auth/v1/token con un correo, `bloqueo_acceso_hasta(correo)` (ejecutable por `anon`) y
-- `registrar_fallo_acceso(correo)` devolvían un bloqueo vigente solo si el correo existía;
-- y el rechazo del hook («Demasiados intentos…») se distinguía de `invalid_credentials`.
--
-- Cierre (Decisión tomada (delegada): separar los contadores; alternativa descartada: un
-- gateway/Edge Function delante de /token, que es infraestructura aparte y no editable
-- desde este repo):
--   1. Contador del CLIENTE aparte del contador del HOOK. Lo que `anon` puede ver
--      (`bloqueo_acceso_cliente`, `registrar_fallo_acceso`) depende solo de los llamados
--      que el propio `anon` hace a `registrar_fallo_acceso`, nunca de que el correo exista
--      ni de lo que pase en /token: respuesta idéntica para correos existentes e
--      inexistentes. La fila del cliente usa el hash HMAC de 'cliente' || chr(1) || correo
--      (espacio de nombres propio; la fila del hook sigue siendo el HMAC del correo).
--   2. `bloqueo_acceso_hasta` (consulta el contador del hook) deja de ser ejecutable por
--      `anon`, `authenticated` y PUBLIC: queda para el dueño/mantenimiento. El front usa
--      `bloqueo_acceso_cliente` antes de autenticar.
--   3. El rechazo del hook usa el mismo mensaje que GoTrue da a una contraseña inválida
--      («Invalid login credentials»). Por LECTURA del código de GoTrue v2.196.0 (STG/PRD) y
--      v2.197.0 (DEV), internal/api/token.go: el rechazo del hook (líneas 165-174) y el
--      usuario inexistente (líneas 110-111) devuelven NewBadRequestError(
--      ErrorCodeInvalidCredentials, mensaje): mismo status 400, error_code y msg. Eso NO está
--      verificado en vivo: PENDIENTE `pnpm test:auth:hook-bloqueo:e2e` en DEV (MSF-1006).
--      El «Demasiados intentos» del panel y de la tienda sale del contador del cliente.
--   4. `limpiar_intentos_acceso` limpia ambos contadores del usuario autenticado.
-- Límite que NO se cierra desde el repo: el TIEMPO de respuesta de GoTrue para un
-- correo inexistente frente a uno existente (ver docs/tecnico/acceso.md) y la verificación
-- en vivo del punto 3; seguimiento en MSF-1006.
--
-- Idempotente (create or replace + revoke/grant explícitos), sin DDL destructivo, sin
-- cambios de tabla. Funciones nuevas: security definer + search_path vacío.
-- Reversión (PR posterior): restaurar el grant de `bloqueo_acceso_hasta` a anon y
-- authenticated, `registrar_fallo_acceso` y `limpiar_intentos_acceso` a las definiciones de
-- 20261014100000 / 20270507190500, el mensaje del hook a su definición de 20261014100000, y
-- eliminar private.hash_correo_acceso_cliente y public.bloqueo_acceso_cliente.

-- Hash del contador del cliente: mismo HMAC con secreto de Vault, otro espacio de nombres.
-- Normaliza igual que hash_correo_acceso (minúsculas y espacios) antes de anteponer el prefijo.
create or replace function private.hash_correo_acceso_cliente(p_correo text)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select private.hash_correo_acceso('cliente' || chr(1) || lower(btrim(p_correo)));
$$;

revoke execute on function private.hash_correo_acceso_cliente(text) from public, anon, authenticated;

-- Hasta cuándo el CLIENTE tiene bloqueado el correo (null si no). Solo mira el contador
-- del cliente: no depende de que el correo exista ni de los intentos hechos en /token.
-- plpgsql con corte antes de hashear: abierta a anon, un texto enorme no debe hashearse.
create or replace function public.bloqueo_acceso_cliente(p_correo text)
returns timestamptz
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_hasta timestamptz;
begin
  if p_correo is null or btrim(p_correo) = '' or length(p_correo) > 254 then
    return null;
  end if;
  select bloqueado_hasta into v_hasta from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso_cliente(p_correo)
    and bloqueado_hasta > now();
  return v_hasta;
end;
$$;

revoke execute on function public.bloqueo_acceso_cliente(text) from public;
grant execute on function public.bloqueo_acceso_cliente(text) to anon, authenticated;

-- RPC del cliente: cuenta en SU contador (el del hook es aparte), misma firma y grants.
create or replace function public.registrar_fallo_acceso(p_correo text)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
begin
  if p_correo is null or btrim(p_correo) = '' or length(p_correo) > 254 then
    return null;
  end if;
  return private.contar_fallo_acceso(private.hash_correo_acceso_cliente(p_correo), false);
end;
$$;

revoke execute on function public.registrar_fallo_acceso(text) from public;
grant execute on function public.registrar_fallo_acceso(text) to anon, authenticated;

-- Tras un ingreso exitoso limpia los contadores (cliente y hook) del propio usuario, por
-- el correo del JWT. No levanta un bloqueo vigente.
create or replace function public.limpiar_intentos_acceso()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from public.intentos_acceso
  where correo_hash in (
      private.hash_correo_acceso(auth.jwt() ->> 'email'),
      private.hash_correo_acceso_cliente(auth.jwt() ->> 'email'))
    and (bloqueado_hasta is null or bloqueado_hasta <= now());
$$;

revoke execute on function public.limpiar_intentos_acceso() from public, anon;
grant execute on function public.limpiar_intentos_acceso() to authenticated;

-- Auth Hook: igual que en 20261014100000, salvo el mensaje del rechazo: el mismo texto que
-- GoTrue da a una contraseña inválida, para que un correo bloqueado no se distinga de uno
-- inexistente en el cuerpo de /auth/v1/token.
create or replace function public.verificar_intento_acceso(event jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_correo text;
  v_hash text;
  v_bloqueo timestamptz;
begin
  select email into v_correo from auth.users
  where id = (event ->> 'user_id')::uuid;

  -- Sin correo no hay contador que aplicar.
  if v_correo is null or btrim(v_correo) = '' or length(v_correo) > 254 then
    return jsonb_build_object('decision', 'continue');
  end if;

  v_hash := private.hash_correo_acceso(v_correo);

  -- Mismo lock que contar_fallo_acceso, antes de mirar el bloqueo (serializa los
  -- intentos concurrentes del mismo correo).
  perform pg_advisory_xact_lock(20261014, hashtext(v_hash));

  select bloqueado_hasta into v_bloqueo from public.intentos_acceso
  where correo_hash = v_hash and bloqueado_hasta > now();

  -- Bloqueado: se rechaza siempre (contraseña válida o no) con el mensaje genérico de
  -- credenciales inválidas. Los intentos rechazados no suman fallos.
  if v_bloqueo is not null then
    return jsonb_build_object(
      'decision', 'reject',
      'message', 'Invalid login credentials');
  end if;

  if coalesce((event ->> 'valid')::boolean, false) then
    delete from public.intentos_acceso where correo_hash = v_hash;
    perform private.purgar_intentos_acceso(v_hash);
  else
    perform private.contar_fallo_acceso(v_hash, true);
  end if;

  return jsonb_build_object('decision', 'continue');
end;
$$;

revoke execute on function public.verificar_intento_acceso(jsonb) from public, anon, authenticated;
grant execute on function public.verificar_intento_acceso(jsonb) to supabase_auth_admin;

-- El cierre en sí: anon (ni PUBLIC ni authenticated) ya no consulta el contador del hook.
revoke execute on function public.bloqueo_acceso_hasta(text) from public, anon, authenticated;
