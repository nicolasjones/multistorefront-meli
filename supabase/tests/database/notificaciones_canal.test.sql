-- MSF-1143 · F-NOT-04 (RF-NOT-04-1, -5, -7, -8; CA-NOT-04-6, -9, -13): emisión de avisos de campana y canales.
-- El fixture corre como postgres; las lecturas de la campana, como authenticated vía request.jwt.claims.
begin;

select plan(38);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

-- U_SIN no tiene correo registrado: igual recibe lo de la campana (CA-NOT-04-6).
insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@example.com'),
  ('a1000000-0000-0000-0000-000000000002', 'admin-b@example.com'),
  ('a1000000-0000-0000-0000-000000000003', 'operador@example.com'),
  ('a2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into auth.users (id) values ('a1000000-0000-0000-0000-000000000004');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a2000000-0000-0000-0000-00000000000a', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');

-- Permisos fijados para que el resultado no dependa de la matriz inicial: Stock en lectura para operador y consulta.
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'operador', 'stock', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'stock', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'operador', 'usuarios_permisos', 'ninguno'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'usuarios_permisos', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

-- ============================================================================
-- Catálogo (RF-NOT-04-1)
-- ============================================================================
select is(
  (select count(*)::int from public.tipos_aviso
    where clave in ('alerta_sin_stock', 'alerta_stock_bajo', 'alerta_consultas_sin_atender', 'alerta_dolar_sin_cargar',
                    'alerta_margen_negativo', 'alerta_cobros_pendientes', 'alerta_faltantes', 'resumen_reposicion')
      and canal = 'solo_campana' and destino_base is not null),
  8, 'los 8 tipos nuevos existen, de canal solo_campana y con destino base');
select is((select seccion || ' ' || destino_base from public.tipos_aviso where clave = 'alerta_dolar_sin_cargar'),
  'cotizacion_dolar /cotizacion', 'el dólar sin cargar es de la sección cotizacion_dolar y lleva a Cotización');
select is((select seccion || ' ' || destino_base from public.tipos_aviso where clave = 'resumen_reposicion'),
  'stock /stock', 'el resumen de reposición es de Stock y lleva a /stock');

-- ============================================================================
-- Esquema: episodio único y estado solo_campana
-- ============================================================================
select has_column('public', 'avisos_pendientes', 'clave_episodio', 'avisos_pendientes tiene clave_episodio');
select has_column('public', 'avisos_pendientes', 'descartado_en', 'avisos_pendientes tiene descartado_en');
select has_index('public', 'avisos_pendientes', 'avisos_pendientes_episodio_uq', 'hay un índice único por persona y episodio');

select lives_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, estado, clave_episodio) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana', 'dup:1')$$, 'el estado solo_campana es válido');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, estado, clave_episodio) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana', 'dup:1')$$, '23505', null, 'dos avisos abiertos del mismo episodio para la misma persona no caben');
select lives_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, estado, clave_episodio) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana', 'dup:1')$$, 'otra persona sí puede tener el mismo episodio');
select lives_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, estado) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana')$$, 'sin episodio no hay límite');
select throws_ok($$insert into public.avisos_pendientes (organizacion_id, user_id, tipo_aviso, grupo_id, estado) values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'otro')$$, '23514', null, 'un estado desconocido sigue rechazado');

delete from public.avisos_pendientes;

-- ============================================================================
-- emitir_notificacion: destinatarios por sección y sin correo (CA-NOT-04-6)
-- ============================================================================
select is(private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{"Cantidad": 3}', '/stock', null, 'k1'), 4,
  'llega a las 4 personas con acceso a Stock de la organización (dos administradores, operador y consulta)');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and clave_episodio = 'k1'), 1,
  'la persona sin correo registrado también la recibe');
select is((select count(*)::int from public.avisos_pendientes where clave_episodio = 'k1' and estado = 'solo_campana' and destino = '/stock' and empresa_id is null), 4,
  'todas quedan en estado solo_campana, con el destino y sin empresa');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a2000000-0000-0000-0000-000000000001'), 0,
  'la persona de otra organización no recibe nada');

select is(private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{"Cantidad": 9}', '/stock', null, 'k1'), 0,
  'repetir el mismo episodio no duplica');
select is((select count(*)::int from public.avisos_pendientes where clave_episodio = 'k1'), 4, 'sigue un solo aviso por persona');

-- Sin acceso a la sección no hay aviso: el operador pierde Stock.
update public.permisos_rol set nivel = 'ninguno' where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'stock';
select is(private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}', '/stock', null, 'k2'), 3,
  'quien no tiene acceso a la sección del tipo no recibe el aviso');
update public.permisos_rol set nivel = 'lectura' where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'stock';

-- ============================================================================
-- Preferencias: solo en correo_propio (decisión 7)
-- ============================================================================
insert into public.preferencias_aviso (user_id, tipo_aviso, activo) values
  ('a1000000-0000-0000-0000-000000000001', 'resumen_semanal', false),
  ('a1000000-0000-0000-0000-000000000003', 'alerta_sin_stock', false);

select is(private.emitir_notificacion('resumen_semanal', '11111111-1111-1111-1111-111111111111', '{"Semana": "01/06 al 07/06"}', '/', null, 'resumen:r1'), 1,
  'el resumen semanal (correo_propio) respeta la baja personal: solo llega a quien no lo apagó');
select is((select user_id from public.avisos_pendientes where clave_episodio = 'resumen:r1'), 'a1000000-0000-0000-0000-000000000002'::uuid,
  'y es la otra persona administradora');
select is(private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}', '/stock', null, 'k3'), 4,
  'una alerta solo_campana ignora las preferencias (no hay correo que apagar)');

-- ============================================================================
-- p_solo_user solo reduce; empresa; canal cruzado (RF-NOT-04-7)
-- ============================================================================
select is(private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}', '/stock', null, 'k4', 'a1000000-0000-0000-0000-000000000001'), 1,
  'p_solo_user acota a una persona de la organización');
select is(private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}', '/stock', null, 'k5', 'a2000000-0000-0000-0000-000000000001'), 0,
  'un user_id de otra organización no genera nada (CA-NOT-04-13)');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a2000000-0000-0000-0000-000000000001'), 0,
  'y la persona ajena no tiene ninguna fila');
select throws_ok($$select private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}', '/stock', 'a2000000-0000-0000-0000-00000000000a', 'k6')$$, '22023', null,
  'una empresa de otra organización no emite');
select throws_ok($$select private.emitir_notificacion('tipo_que_no_existe', '11111111-1111-1111-1111-111111111111', '{}', '/stock', null, 'k7')$$, '22023', null,
  'un tipo desconocido se rechaza');
select throws_ok($$select private.emitir_notificacion('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{}', '/consultas', null, 'k8')$$, '22023', null,
  'un tipo de cola de correo no se emite por la vía de campana');
select throws_ok($$select private.emitir_aviso('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}')$$, '22023', null,
  'un tipo de campana no se emite por la cola de correo');
select throws_ok($$select private.emitir_aviso('resumen_semanal', '11111111-1111-1111-1111-111111111111', '{}')$$, '22023', null,
  'tampoco uno de correo propio');
select throws_ok($$select private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}', '//evil.com', null, 'k9')$$, '23514', null,
  'un destino fuera del formato cerrado aborta la emisión');

-- ============================================================================
-- El flow de correo nunca reclama una fila solo_campana (RF-NOT-04-5)
-- ============================================================================
delete from public.avisos_pendientes;
select private.emitir_notificacion('alerta_sin_stock', '11111111-1111-1111-1111-111111111111', '{}', '/stock', null, 'k10');
select private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 1}');
update public.avisos_pendientes set ventana_vence_en = now() - interval '1 minute';

select cmp_ok((select count(*)::int from private.reclamar_avisos_listos(50)), '>', 0, 'el flow reclama las filas de la cola de correo');
select is((select count(*)::int from public.avisos_pendientes where estado = 'solo_campana' and intentos = 0 and reclamado_hasta is null), 4,
  'y deja intactas las filas solo_campana');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_sin_stock' and estado <> 'solo_campana'), 0,
  'ninguna fila de campana cambió de estado');

-- ============================================================================
-- «Avisos por correo» no lista los tipos solo_campana (CA-NOT-04-9)
-- ============================================================================
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from public.listar_preferencias_aviso() where tipo like 'alerta\_%' or tipo = 'resumen_reposicion'), 0,
  'el listado de preferencias no incluye las alertas ni el resumen de reposición');
select is((select count(*)::int from public.listar_preferencias_aviso() where tipo = 'resumen_semanal'), 1,
  'pero sí el resumen semanal (correo propio)');
reset role;

-- ============================================================================
-- Permisos de ejecución
-- ============================================================================
select is(has_function_privilege('anon', 'private.emitir_notificacion(text, uuid, jsonb, text, uuid, text, uuid)', 'execute'), false, 'anon no ejecuta emitir_notificacion');
select is(has_function_privilege('authenticated', 'private.emitir_notificacion(text, uuid, jsonb, text, uuid, text, uuid)', 'execute'), false, 'authenticated tampoco');
select is(has_function_privilege('authenticated', 'private.avisar_alertas_inicio(uuid)', 'execute')
       or has_function_privilege('anon', 'private.avisar_alertas_inicio(uuid)', 'execute')
       or has_function_privilege('authenticated', 'private.destinatarios_alertas_inicio(uuid)', 'execute')
       or has_function_privilege('anon', 'private.destinatarios_alertas_inicio(uuid)', 'execute'), false,
  'ni avisar_alertas_inicio ni destinatarios_alertas_inicio son ejecutables por la app');

select * from finish();
rollback;
