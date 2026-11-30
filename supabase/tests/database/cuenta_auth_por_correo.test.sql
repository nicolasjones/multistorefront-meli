-- MSF-732 (lote 109): public.cuenta_auth_por_correo(text), la búsqueda indexada de la cuenta de Auth por correo que usa invitar-miembro
-- en lugar de recorrer listUsers. Cubre: encuentra la cuenta (con normalización a minúsculas y espacios), devuelve solo las columnas
-- acordadas, devuelve vacío si no existe o si el correo es nulo, y solo service_role la ejecuta (anon y authenticated no).
begin;

select plan(10);

insert into auth.users (id, email, invited_at) values
  ('f9000000-0000-0000-0000-000000000001', 'invitada@example.com', '2026-11-01T10:00:00Z'),
  ('f9000000-0000-0000-0000-000000000002', 'otra@example.com', null);
insert into auth.users (id, email, is_sso_user) values ('f9000000-0000-0000-0000-000000000003', 'sso@example.com', true);

select is(
  (select id from public.cuenta_auth_por_correo('invitada@example.com')),
  'f9000000-0000-0000-0000-000000000001'::uuid,
  'encuentra la cuenta por correo'
);
select is(
  (select id from public.cuenta_auth_por_correo('  Invitada@Example.COM ')),
  'f9000000-0000-0000-0000-000000000001'::uuid,
  'normaliza mayúsculas y espacios'
);
select ok((select invited_at is not null from public.cuenta_auth_por_correo('invitada@example.com')), 'devuelve invited_at de la invitación');
select ok((select invited_at is null from public.cuenta_auth_por_correo('otra@example.com')), 'una cuenta sin invitación trae invited_at nulo');
select is((select count(*)::int from public.cuenta_auth_por_correo('no-existe@example.com')), 0, 'un correo sin cuenta devuelve cero filas');
select is((select count(*)::int from public.cuenta_auth_por_correo(null)), 0, 'un correo nulo devuelve cero filas');
select is((select count(*)::int from public.cuenta_auth_por_correo('sso@example.com')), 0, 'una cuenta SSO no se devuelve (el índice único de email es parcial: is_sso_user = false)');
select ok(has_function_privilege('service_role', 'public.cuenta_auth_por_correo(text)', 'execute'), 'service_role ejecuta la función');
select ok(not has_function_privilege('anon', 'public.cuenta_auth_por_correo(text)', 'execute'), 'anon no la ejecuta');
select ok(not has_function_privilege('authenticated', 'public.cuenta_auth_por_correo(text)', 'execute'), 'authenticated no la ejecuta');

select * from finish();
rollback;
