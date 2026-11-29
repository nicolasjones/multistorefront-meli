-- MSF-732 (lote 109): `invitar-miembro` resolvía la cuenta de Auth de un correo recorriendo TODOS los usuarios (`listUsers` de 1000 en
-- 1000) en cada invitación; como cada cuenta web de cliente es un usuario de Auth, la latencia crecía con los clientes. Esta función
-- busca por correo con una consulta indexada sobre `auth.users`. GoTrue guarda el correo en minúsculas y su índice único es PARCIAL
-- (`users_email_partial_key` sobre `email` donde `is_sso_user = false`): por eso la consulta repite `is_sso_user = false` (sin ese
-- predicado el planificador no puede usar el índice parcial; se verificó con EXPLAIN en una base descartable con ese índice) y
-- además excluye cuentas SSO, que no se invitan por correo. Limitación conocida: un correo guardado con mayúsculas (importado por SQL)
-- no se encuentra, porque comparar con `lower(email)` no usa el índice; GoTrue normaliza a minúsculas al crear la cuenta.
--
-- Seguridad: security definer con search_path vacío (lee `auth.users`, que ningún rol de la API puede leer); devuelve solo las
-- columnas que usa la función (id, estado de la invitación y de la sesión), nunca hashes ni metadatos. Solo `service_role` la
-- ejecuta (la llama la Edge Function con la service-role key, nunca el navegador): revoke a public/anon/authenticated.
--
-- Migración aditiva. Reversión (migración posterior; la Edge Function vuelve a `listUsers` si se revierte el código):
--   drop function public.cuenta_auth_por_correo(text);

create or replace function public.cuenta_auth_por_correo(p_correo text)
returns table (id uuid, email text, invited_at timestamptz, last_sign_in_at timestamptz, email_confirmed_at timestamptz)
language sql
stable
security definer
set search_path = ''
as $$
  select u.id, u.email::text, u.invited_at, u.last_sign_in_at, u.email_confirmed_at
    from auth.users u
   where u.email = lower(btrim(p_correo))
     and u.is_sso_user = false
   order by u.created_at
   limit 1;
$$;

revoke all on function public.cuenta_auth_por_correo(text) from public, anon, authenticated;
grant execute on function public.cuenta_auth_por_correo(text) to service_role;

comment on function public.cuenta_auth_por_correo(text) is
  'Cuenta de Auth por correo (consulta indexada). Solo service_role: la usa la Edge Function invitar-miembro en lugar de recorrer listUsers.';
