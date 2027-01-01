-- F-STK-20: «Compra a nombre de». Nombres que no son empresas: siembra, alta sin duplicados, tope, inmutables de sistema,
-- baja de la organización, permisos, RLS y `anon` sin acceso.
begin;

select plan(31);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Dos', true);

insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'consulta');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Siembra (la rutina de alta de organización los crea).
select is(
  (select array_agg(nombre order by nombre) from dominio.nombres_compra where organizacion_id = '11111111-1111-1111-1111-111111111111'),
  array['Mercado Libre', 'Todas las empresas'], 'cada organización nace con «Todas las empresas» y «Mercado Libre»'
);
select is(
  (select count(*)::int from dominio.nombres_compra where organizacion_id = '22222222-2222-2222-2222-222222222222'),
  2, 'la otra organización también tiene los suyos'
);

-- Alta (administrador)
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.crear_nombre_compra('  Mi Socio  ')$$, 'administrador: agrega un nombre');
select is(
  (select tipo || '|' || nombre from dominio.nombres_compra where lower(nombre) = 'mi socio'),
  'agregado|Mi Socio', 'queda recortado y como agregado'
);
select is(
  (select (public.crear_nombre_compra('MI SOCIO')).id),
  (select id from dominio.nombres_compra where lower(nombre) = 'mi socio'),
  'un duplicado sin distinguir mayúsculas devuelve el existente'
);
select is(
  (select count(*)::int from dominio.nombres_compra where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'agregado'),
  1, 'el duplicado no crea otra fila'
);
select is(
  (select (public.crear_nombre_compra(' mercado libre ')).tipo),
  'mercado_libre', 'repetir un nombre de sistema devuelve el de sistema'
);
select throws_ok($$select public.crear_nombre_compra('tienda uno')$$, '22023', null, 'no se puede repetir el nombre de una empresa');
select throws_ok($$select public.crear_nombre_compra('   ')$$, '22023', null, 'un nombre vacío se rechaza');
select throws_ok($$select public.crear_nombre_compra(repeat('x', 101))$$, '22023', null, 'más de 100 caracteres se rechaza');
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'nombre_compra.creado' and empresa_id is null),
  1, 'el alta deja el evento nombre_compra.creado sin empresa (solo el primero, no el duplicado)'
);
select throws_ok(
  $$insert into dominio.nombres_compra (organizacion_id, nombre, tipo) values ('11111111-1111-1111-1111-111111111111', 'Directo', 'agregado')$$,
  '42501', null, 'authenticated no escribe la tabla directo'
);

-- Opciones
select is(
  (select count(*)::int from public.listar_opciones_compra()),
  4, 'administrador: 1 empresa + 2 de sistema + 1 agregado'
);
select is(
  (select array_agg(tipo order by tipo) from public.listar_opciones_compra('mercado')),
  array['mercado_libre'], 'la búsqueda filtra por texto'
);
select is(
  (select count(*)::int from public.listar_opciones_compra('%')),
  0, 'el comodín % se escapa y no devuelve todo'
);
select throws_ok($$select * from public.listar_opciones_compra(repeat('x', 101))$$, '22023', null, 'la búsqueda tiene tope de 100 caracteres');

-- Consulta: lee pero no escribe
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.listar_opciones_compra()), 4, 'consulta (lectura) ve las opciones');
select is((select count(*)::int from dominio.nombres_compra), 3, 'consulta lee los nombres de su organización por RLS');
select throws_ok($$select public.crear_nombre_compra('Otro')$$, '42501', null, 'consulta no agrega nombres');

-- Otra organización no ve nada de la primera
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from dominio.nombres_compra where nombre = 'Mi Socio'), 0, 'otra organización no ve «Mi Socio»');
select is((select count(*)::int from public.listar_opciones_compra() where nombre = 'Mi Socio'), 0, 'ni lo recibe en las opciones');

-- anon
reset role;
select is(has_function_privilege('anon', 'public.crear_nombre_compra(text)', 'execute'), false, 'anon no ejecuta crear_nombre_compra');
select is(has_function_privilege('anon', 'public.listar_opciones_compra(text)', 'execute'), false, 'anon no ejecuta listar_opciones_compra');
select is(has_table_privilege('anon', 'dominio.nombres_compra', 'select'), false, 'anon no lee la tabla');
select is(has_table_privilege('service_role', 'dominio.nombres_compra', 'insert'), true, 'service_role opera la tabla');

-- Inmutables de sistema
select throws_ok(
  $$update dominio.nombres_compra set nombre = 'Otro' where tipo = 'todas' and organizacion_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'un nombre de sistema no se edita'
);
select throws_ok(
  $$delete from dominio.nombres_compra where tipo = 'mercado_libre' and organizacion_id = '11111111-1111-1111-1111-111111111111'$$,
  '42501', null, 'un nombre de sistema no se borra'
);

-- Baja de la organización: la cascada borra también los de sistema.
insert into organizaciones (id, nombre) values ('33333333-3333-3333-3333-333333333333', 'Organización Tres');
select is((select count(*)::int from dominio.nombres_compra where organizacion_id = '33333333-3333-3333-3333-333333333333'), 2, 'la organización nueva trae sus dos nombres');
select lives_ok($$delete from organizaciones where id = '33333333-3333-3333-3333-333333333333'$$, 'la baja de la organización borra sus nombres de sistema');
select is((select count(*)::int from dominio.nombres_compra where organizacion_id = '33333333-3333-3333-3333-333333333333'), 0, 'no queda ninguno');

-- Tope de 200 agregados
insert into dominio.nombres_compra (organizacion_id, nombre, tipo)
select '11111111-1111-1111-1111-111111111111', 'Relleno ' || g, 'agregado' from generate_series(1, 199) g;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.crear_nombre_compra('Uno más')$$, '22023', null, 'con 200 agregados no se admite otro');

select * from finish();
rollback;
