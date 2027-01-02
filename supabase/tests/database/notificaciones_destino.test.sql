-- MSF-1142 · F-NOT-03 (CA-NOT-03-1, -2, -3, -4, -7, -8, -10; RF-NOT-03-1 a -3): cada aviso guarda su destino y empresa.
-- El fixture corre como postgres (RLS no aplica); las lecturas de la campana, como authenticated vía request.jwt.claims.
begin;

select plan(54);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'admin1@example.com'),
  ('a1000000-0000-0000-0000-000000000003', 'operador@example.com'),
  ('a2000000-0000-0000-0000-000000000001', 'admin2@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Mundo JC');

-- La persona operadora accede a Consultas solo por la empresa B.
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('a1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-00000000000b',
   '11111111-1111-1111-1111-111111111111', 'operador');

-- Tipo de la sección consultas sin destino base: el aviso sin destino propio no lleva a ningún lado.
insert into public.tipos_aviso (clave, nombre, seccion, canal) values
  ('tipo_sin_base', 'Tipo sin base', 'consultas', 'cola_correo');

-- ============================================================================
-- Esquema y regla del formato del destino (CA-NOT-03-8)
-- ============================================================================
select has_column('public', 'avisos_pendientes', 'destino', 'avisos_pendientes tiene destino');
select has_column('public', 'avisos_pendientes', 'empresa_id', 'avisos_pendientes tiene empresa_id');
select has_column('public', 'tipos_aviso', 'canal', 'tipos_aviso tiene canal');
select has_column('public', 'tipos_aviso', 'destino_base', 'tipos_aviso tiene destino_base');

select lives_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/')$$, 'el destino raíz es válido');
select lives_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/ventas/comprobantes/a1b2-c3_d4')$$, 'una ruta con segmentos es válida');
select lives_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/consultas?consulta=a1b2-c3')$$, 'una ruta con query clave=valor es válida');
select lives_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/a?x=1&y=2')$$, 'una query con dos pares es válida');

select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '//evil.com')$$, '23514', null, 'rechaza //host (redirección abierta)');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), 'https://evil.com/x')$$, '23514', null, 'rechaza una URL absoluta');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), 'javascript:alert(1)')$$, '23514', null, 'rechaza javascript:');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/a/../b')$$, '23514', null, 'rechaza segmentos con punto (..)');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/a b')$$, '23514', null, 'rechaza espacios');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), E'/a\nb')$$, '23514', null, 'rechaza saltos de línea');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), E'/a\\b')$$, '23514', null, 'rechaza la barra invertida');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/a?x')$$, '23514', null, 'rechaza una query sin valor');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), '/a?x=1&')$$, '23514', null, 'rechaza un & colgando');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, destino) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), repeat('/a', 101))$$, '23514', null, 'rechaza más de 200 caracteres');
select throws_ok($$update public.tipos_aviso set destino_base = '//evil.com' where clave = 'consulta_nueva'$$, '23514', null, 'el destino base tiene el mismo formato cerrado');
select throws_ok($$update public.tipos_aviso set canal = 'correo_y_sms' where clave = 'consulta_nueva'$$, '23514', null, 'el canal solo admite los tres valores');

delete from public.avisos_pendientes;

-- Los tres tipos actuales declaran canal y destino base (RF-NOT-03-3).
select is((select canal || ' ' || destino_base from public.tipos_aviso where clave = 'consulta_nueva'), 'cola_correo /consultas', 'consulta_nueva: canal y destino base');
select is((select canal || ' ' || destino_base from public.tipos_aviso where clave = 'presupuesto_tienda_nuevo'), 'cola_correo /ventas/presupuestos', 'presupuesto_tienda_nuevo: canal y destino base');
select is((select canal || ' ' || destino_base from public.tipos_aviso where clave = 'resumen_semanal'), 'correo_propio /', 'resumen_semanal: canal y destino base');

-- ============================================================================
-- Emisión con 3, 4 y 5 argumentos
-- ============================================================================
select is(private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 1}'), 2, 'con 3 argumentos sigue funcionando (administrador y operador)');
select is((select count(*)::int from public.avisos_pendientes where destino is null and empresa_id is null), 2, 'sin destino ni empresa quedan nulos');

select is(private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 2}', 'a1000000-0000-0000-0000-00000000000a'), 1, 'con 4 argumentos y la empresa A solo llega a quien accede a A');
select is((select empresa_id from public.avisos_pendientes where datos ->> 'n' = '2'), 'a1000000-0000-0000-0000-00000000000a'::uuid, 'el aviso guarda la empresa');
select is((select user_id from public.avisos_pendientes where datos ->> 'n' = '2'), 'a1000000-0000-0000-0000-000000000001'::uuid, 'y es la persona administradora (el operador no accede a A)');

select is(private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 3}', 'a1000000-0000-0000-0000-00000000000b', '/consultas?consulta=c1'), 2, 'con 5 argumentos emite a quienes acceden a B');
select is((select count(*)::int from public.avisos_pendientes where datos ->> 'n' = '3' and destino = '/consultas?consulta=c1' and empresa_id = 'a1000000-0000-0000-0000-00000000000b'), 2, 'cada aviso guarda destino y empresa');
select throws_ok($$select private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{}', null, '//evil.com')$$, '23514', null, 'un destino fuera del formato aborta la emisión');
select is(private.emitir_aviso('consulta_nueva', '22222222-2222-2222-2222-222222222222', '{"n": 4}', null, '/consultas'), 1, 'otra organización: solo su administrador');
select is((select count(*)::int from public.avisos_pendientes where datos ->> 'n' = '4' and user_id = 'a2000000-0000-0000-0000-000000000001'), 1, 'y ninguna persona de la organización Uno recibe ese aviso');
select is((select count(*)::int from public.avisos_pendientes where datos ->> 'n' = '4'), 1, 'el aviso de la organización Dos no se copia a la Uno');

select is(has_function_privilege('anon', 'private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid)', 'execute'), false, 'anon no ejecuta emitir_aviso');
select is(has_function_privilege('authenticated', 'private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid)', 'execute'), false, 'authenticated tampoco');

-- ============================================================================
-- Emisores actuales: destino puntual (CA-NOT-03-1)
-- ============================================================================
delete from public.avisos_pendientes;

insert into dominio.consultas (id, organizacion_id, empresa_id, origen, nombre, contacto, mensaje) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111',
   'a1000000-0000-0000-0000-00000000000b', 'formulario', 'Ana', 'ana@example.com', 'Hola');

select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'), 2, 'la consulta de la empresa B avisa a quienes acceden a B');
select is((select count(distinct destino)::int from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'), 1, 'todos los avisos llevan el mismo destino');
select is((select destino from public.avisos_pendientes where tipo_aviso = 'consulta_nueva' limit 1), '/consultas?consulta=c1000000-0000-0000-0000-000000000001', 'el aviso de consulta lleva a esa consulta');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'consulta_nueva' and empresa_id = 'a1000000-0000-0000-0000-00000000000b'), 2, 'y guarda la empresa de la consulta');

-- ============================================================================
-- Lectura de la campana: destino propio, base y empresa (CA-NOT-03-3, -4)
-- ============================================================================
delete from public.avisos_pendientes;

insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, datos, destino, empresa_id, creado_en) values
  ('b0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003',
   'consulta_nueva', gen_random_uuid(), '{"n":"propio"}', '/consultas?consulta=c1', 'a1000000-0000-0000-0000-00000000000b', now() - interval '1 hour'),
  ('b0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003',
   'consulta_nueva', gen_random_uuid(), '{"n":"viejo"}', null, null, now() - interval '2 hours'),
  ('b0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003',
   'tipo_sin_base', gen_random_uuid(), '{"n":"sin destino"}', null, null, now() - interval '3 hours'),
  ('b0000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003',
   'consulta_nueva', gen_random_uuid(), '{"n":"de A"}', '/consultas?consulta=c2', 'a1000000-0000-0000-0000-00000000000a', now());

select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;

select is(public.contar_notificaciones_sin_leer(), 3, 'el conteo excluye el aviso de la empresa A a la que no accede (CA-NOT-03-10)');
select is((public.listar_notificaciones()->>'total')::int, 3, 'el total excluye el aviso de la empresa A');
select is((select count(*)::int from jsonb_array_elements(public.listar_notificaciones()->'items') i where i->>'id' = 'b0000000-0000-0000-0000-000000000004'), 0, 'la lista no trae el aviso de la empresa A');
select is((select i->>'destino' from jsonb_array_elements(public.listar_notificaciones()->'items') i where i->>'id' = 'b0000000-0000-0000-0000-000000000001'), '/consultas?consulta=c1', 'devuelve el destino propio');
select is((select i->>'empresa_id' from jsonb_array_elements(public.listar_notificaciones()->'items') i where i->>'id' = 'b0000000-0000-0000-0000-000000000001'), 'a1000000-0000-0000-0000-00000000000b', 'devuelve la empresa del contenido');
select is((select i->>'destino' from jsonb_array_elements(public.listar_notificaciones()->'items') i where i->>'id' = 'b0000000-0000-0000-0000-000000000002'), '/consultas', 'un aviso anterior a la épica cae al destino base del tipo (CA-NOT-03-3)');
select ok((select i->'destino' = 'null'::jsonb from jsonb_array_elements(public.listar_notificaciones()->'items') i where i->>'id' = 'b0000000-0000-0000-0000-000000000003'), 'sin destino propio ni base el destino es nulo (CA-NOT-03-4)');
select ok((select bool_and(not (i ? 'grupo_id' or i ? 'tipo_aviso' or i ? 'user_id' or i ? 'organizacion_id')) from jsonb_array_elements(public.listar_notificaciones()->'items') i), 'ningún ítem devuelve ids internos del aviso');

-- Me sacan la empresa B: lo de B deja de listarse y de contarse; lo que no tiene empresa sigue.
reset role;
delete from usuarios_empresas where user_id = 'a1000000-0000-0000-0000-000000000003';
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.contar_notificaciones_sin_leer(), 2, 'sin acceso a ninguna empresa solo cuentan los avisos sin empresa');
select is((public.listar_notificaciones()->>'total')::int, 2, 'el total coincide con el conteo');

-- La persona administradora accede a todas las empresas: ve el aviso de A (ajeno, no suyo): solo los propios.
reset role;
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.contar_notificaciones_sin_leer(), 0, 'la otra persona no ve avisos ajenos');

-- Persona suspendida: no lista ni cuenta nada.
reset role;
update usuarios_organizacion set estado = 'suspendido' where user_id = 'a1000000-0000-0000-0000-000000000003';
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.contar_notificaciones_sin_leer(), 0, 'una persona suspendida no cuenta avisos');
reset role;

-- Acceso a una sección perdida: un tipo de otra sección no se lista (CA-NOT-03-7).
update usuarios_organizacion set estado = 'activo' where user_id = 'a1000000-0000-0000-0000-000000000003';
insert into public.tipos_aviso (clave, nombre, seccion, canal, destino_base) values
  ('tipo_sin_acceso', 'Tipo sin acceso', 'seccion_inexistente', 'cola_correo', '/ventas/presupuestos');
insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, creado_en) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003', 'tipo_sin_acceso', gen_random_uuid(), now());
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(public.listar_notificaciones()->'items') i where i->>'destino' = '/ventas/presupuestos'), 0, 'un aviso de una sección sin acceso no se lista aunque tenga destino base');
select is(public.contar_notificaciones_sin_leer(), 2, 'ni cuenta como sin leer: solo siguen contando los dos avisos sin empresa de secciones con acceso');
reset role;

select * from finish();
rollback;
