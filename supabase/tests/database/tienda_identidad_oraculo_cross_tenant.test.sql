-- MSF-560 / #1003 (lote 109): `private.ruta_identidad_referenciada` ya no es un oráculo cross-tenant. Un usuario autenticado
-- solo obtiene respuesta de su propia organización: preguntar por una ruta referenciada de OTRA organización devuelve falso
-- (igual que una ruta sin referencia). Sin JWT (mantenimiento) y como service_role la respuesta sigue siendo la real.
begin;

select plan(10);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Dos', true);

insert into dominio.tienda_identidad (empresa_id, organizacion_id, logo_ruta) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '11111111-1111-1111-1111-111111111111/e1000000-0000-0000-0000-000000000001/logo-uno.png'),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', '22222222-2222-2222-2222-222222222222/e2000000-0000-0000-0000-000000000001/logo-dos.png');

create function pg_temp.como(p_user uuid, p_rol text) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', p_rol)::text, true);
  execute format('set local role %I', p_rol);
end;
$$;

-- Sin JWT (tareas de mantenimiento): respuesta real para cualquier organización.
select is(private.ruta_identidad_referenciada('22222222-2222-2222-2222-222222222222/e2000000-0000-0000-0000-000000000001/logo-dos.png'), true,
  'sin JWT: ve la referencia real de cualquier organización');

-- Usuaria de la organización Uno.
select pg_temp.como('d1000000-0000-0000-0000-000000000001', 'authenticated');
select is(private.ruta_identidad_referenciada('11111111-1111-1111-1111-111111111111/e1000000-0000-0000-0000-000000000001/logo-uno.png'), true,
  'authenticated: ruta propia referenciada = true');
select is(private.ruta_identidad_referenciada('11111111-1111-1111-1111-111111111111/e1000000-0000-0000-0000-000000000001/otra.png'), false,
  'authenticated: ruta propia sin referencia = false');
select is(private.ruta_identidad_referenciada('22222222-2222-2222-2222-222222222222/e2000000-0000-0000-0000-000000000001/logo-dos.png'), false,
  'authenticated: ruta REFERENCIADA de otra organización = false (sin oráculo)');
select is(private.ruta_identidad_referenciada('22222222-2222-2222-2222-222222222222/e2000000-0000-0000-0000-000000000001/inexistente.png'), false,
  'authenticated: ruta inexistente de otra organización = false (indistinguible de la anterior)');
select is(private.ruta_identidad_referenciada('11111111-1111-1111-1111-111111111111/99999999-9999-9999-9999-999999999999/x.png'), false,
  'authenticated: empresa que no existe = false');

-- service_role ve la respuesta real. La función no tiene `execute` para service_role (solo authenticated), así que se simula el claim
-- `role = service_role` desde el rol dueño: es lo que `auth.role()` lee dentro de la función.
reset role;
select set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
select is(private.ruta_identidad_referenciada('22222222-2222-2222-2222-222222222222/e2000000-0000-0000-0000-000000000001/logo-dos.png'), true,
  'service_role: ve la referencia real de otra organización');

reset role;
select is(
  (select p.prosecdef and p.proconfig = array['search_path=""'] from pg_proc p where p.oid = 'private.ruta_identidad_referenciada(text)'::regprocedure),
  true, 'sigue siendo security definer con search_path vacío');

-- Permisos tras el `create or replace` (lote 115, BAJO de #1246): authenticated conserva `execute` (la política de borrado del bucket la llama) y anon no.
select is(has_function_privilege('authenticated', 'private.ruta_identidad_referenciada(text)', 'execute'), true, 'authenticated conserva execute');
select is(has_function_privilege('anon', 'private.ruta_identidad_referenciada(text)', 'execute'), false, 'anon no tiene execute');

select * from finish();
rollback;
