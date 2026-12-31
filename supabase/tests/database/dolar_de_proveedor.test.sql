-- F-PRE-18b (MSF-1074, épica MSF-1070): `public.dolar_de_proveedor(proveedor)` entrega el dólar de los productos en USD de un proveedor al
-- formulario de producto. Cubre tipo, valor propio, proveedor en pesos, inexistente, el aislamiento entre organizaciones, el rol sin la
-- sección `cotizacion_dolar`, una sesión sin organización, `anon` y los privilegios.
begin;

select plan(11);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'deposito@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com'),
  ('d3000000-0000-0000-0000-000000000001', 'cliente@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'deposito'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno');

-- General de la organización Uno: 1000. La organización Dos: 2000.
insert into dominio.cotizacion_inicial (organizacion_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 1000),
  ('22222222-2222-2222-2222-222222222222', 2000);

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786'),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Proveedor Propio', '30701234568'),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor en pesos', '33555555550'),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor Ajeno', '30700000040');

insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1500),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 2500);

insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001', null),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'USD', 'propio', null, 1200),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'ARS', 'general', null, null),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'USD', 'tipo', 'f2000000-0000-0000-0000-000000000001', null);


create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select is(has_function_privilege('anon', 'public.dolar_de_proveedor(uuid)', 'EXECUTE'), false, 'anon no ejecuta dolar_de_proveedor');
select is(has_function_privilege('authenticated', 'public.dolar_de_proveedor(uuid)', 'EXECUTE'), true, 'authenticated ejecuta dolar_de_proveedor');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(public.dolar_de_proveedor('b1000000-0000-0000-0000-000000000001'), 1500.0000, 'un proveedor con el tipo Blue: su valor');
select is(public.dolar_de_proveedor('b1000000-0000-0000-0000-000000000002'), 1200.0000, 'un proveedor con valor propio: ese valor');
select is(public.dolar_de_proveedor('b1000000-0000-0000-0000-000000000003'), null, 'un proveedor en pesos: null (usa el General)');
select is(public.dolar_de_proveedor('b9999999-0000-0000-0000-000000000000'), null, 'un proveedor inexistente: null');
select is(public.dolar_de_proveedor('b2000000-0000-0000-0000-000000000001'), null, 'un proveedor de otra organización: null, sin revelar su dólar');

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is(public.dolar_de_proveedor('b1000000-0000-0000-0000-000000000001'), 1500.0000, 'un rol sin cotizacion_dolar obtiene el mismo valor (el precio no depende del rol)');

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(public.dolar_de_proveedor('b2000000-0000-0000-0000-000000000001'), 2500.0000, 'la otra organización ve su propio dólar');

select pg_temp.como('d3000000-0000-0000-0000-000000000001');
select is(public.dolar_de_proveedor('b1000000-0000-0000-0000-000000000001'), null, 'una sesión sin organización no obtiene nada');

reset role;
set local role anon;
select throws_ok($$select public.dolar_de_proveedor('b1000000-0000-0000-0000-000000000001')$$, '42501', null, 'anon recibe permiso denegado');

select * from finish();
rollback;
