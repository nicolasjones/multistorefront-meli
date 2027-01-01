-- MSF-1143 · F-NOT-04 (RF-NOT-04-2, -3, -8; CA-NOT-04-1 a -6, -11, -12): las alertas de Inicio llegan a la campana por episodio.
-- El fixture corre como postgres; las lecturas de Inicio (la política que define quién ve cada alerta), como authenticated.
begin;

select plan(46);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'admin@example.com'),
  ('a1000000-0000-0000-0000-000000000002', 'mixto@example.com'),
  ('a1000000-0000-0000-0000-000000000003', 'solo-b@example.com'),
  ('a2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
-- Sin correo registrado y sin empresas asignadas.
insert into auth.users (id) values ('a1000000-0000-0000-0000-000000000004');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Mundo JC'),
  ('a2000000-0000-0000-0000-00000000000a', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');

-- La persona mixta es operadora en la empresa A y consulta en la B; la otra solo accede a la B.
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('a1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('a1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'operador');

-- Matriz fijada: el resultado no depende de la matriz inicial. Dólar: el operador solo lee, el administrador edita.
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel)
select '11111111-1111-1111-1111-111111111111', v.rol, v.seccion, v.nivel
  from (values
    ('operador', 'stock', 'lectura'), ('operador', 'consultas', 'edicion'), ('operador', 'ventas', 'ninguno'),
    ('operador', 'cotizacion_dolar', 'lectura'), ('operador', 'rentabilidad', 'ninguno'),
    ('consulta', 'stock', 'lectura'), ('consulta', 'consultas', 'lectura'), ('consulta', 'ventas', 'lectura'),
    ('consulta', 'cotizacion_dolar', 'ninguno'), ('consulta', 'rentabilidad', 'ninguno')
  ) as v(rol, seccion, nivel)
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

-- Las 7 alertas de Inicio de la organización Uno y una de la Dos.
insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace) values
  ('11111111-1111-1111-1111-111111111111', null, 'sin_stock', 'stock', 3, '/stock'),
  ('11111111-1111-1111-1111-111111111111', null, 'stock_bajo', 'stock', 2, '/stock'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'consultas_sin_atender', 'consultas', 4, '/consultas'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'consultas_sin_atender', 'consultas', 1, '/consultas'),
  ('11111111-1111-1111-1111-111111111111', null, 'dolar_sin_cargar', 'cotizacion_dolar', 1, '/cotizacion'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'margen_negativo', 'rentabilidad', 2, '/rentabilidad/productos'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'cobros_pendientes', 'ventas', 5, '/ventas/comprobantes'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'faltantes', 'stock', 1, '/stock/faltantes'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'faltantes', 'stock', 6, '/stock/faltantes'),
  ('22222222-2222-2222-2222-222222222222', null, 'sin_stock', 'stock', 9, '/stock');

create temp table vis (user_id uuid, tipo text, empresa_id uuid);
grant select, insert on vis to public;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Lo que la política de Inicio deja ver a cada persona (es la definición de «quién ve la alerta»).
select pg_temp.como('a1000000-0000-0000-0000-000000000001');
insert into vis select 'a1000000-0000-0000-0000-000000000001', tipo, empresa_id from public.alertas_inicio_visibles;
select pg_temp.como('a1000000-0000-0000-0000-000000000002');
insert into vis select 'a1000000-0000-0000-0000-000000000002', tipo, empresa_id from public.alertas_inicio_visibles;
select pg_temp.como('a1000000-0000-0000-0000-000000000003');
insert into vis select 'a1000000-0000-0000-0000-000000000003', tipo, empresa_id from public.alertas_inicio_visibles;
select pg_temp.como('a1000000-0000-0000-0000-000000000004');
insert into vis select 'a1000000-0000-0000-0000-000000000004', tipo, empresa_id from public.alertas_inicio_visibles;
reset role;

select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select private.avisar_alertas_inicio('22222222-2222-2222-2222-222222222222');

-- ============================================================================
-- CA-NOT-04-1: cada alerta viva llega como un aviso a quienes tienen acceso
-- ============================================================================
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and clave_episodio like 'alerta:%'), 9,
  'el administrador recibe un aviso por cada alerta viva de su organización');
select is((select count(distinct tipo_aviso)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001'), 7,
  'están los 7 tipos de alerta');
select is((select count(*)::int from public.avisos_pendientes where estado = 'solo_campana' and user_id = 'a1000000-0000-0000-0000-000000000001'), 9,
  'todos en estado solo_campana: no hay correo');
select is((select datos from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'),
  '{"Cantidad": 3}'::jsonb, '«Productos sin stock · Cantidad: 3» (alerta de la organización, sin empresa)');
select is((select destino from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'),
  '/stock', 'lleva a /stock');
select is((select datos from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_consultas_sin_atender' and empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  '{"Cantidad": 4, "Empresa": "San Javucho"}'::jsonb, 'una alerta de empresa trae Cantidad y Empresa');
select is((select destino from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_faltantes' and empresa_id = 'a1000000-0000-0000-0000-00000000000b'),
  '/stock/faltantes', 'el destino es el enlace de la alerta');

-- ============================================================================
-- CA-NOT-04-4 y -5: los destinatarios son quienes ven la alerta en Inicio
-- ============================================================================
select is_empty($$
  select v.user_id, 'alerta_' || v.tipo, v.empresa_id from vis v
   where v.tipo <> 'dolar_sin_cargar' or private.nivel_seccion_de_usuario(v.user_id, 'cotizacion_dolar') = 'edicion'
  except
  select a.user_id, a.tipo_aviso, a.empresa_id from public.avisos_pendientes a where a.clave_episodio like 'alerta:%'
$$, 'todo lo que una persona ve en Inicio le llega a la campana');
select is_empty($$
  select a.user_id, a.tipo_aviso, a.empresa_id from public.avisos_pendientes a
   where a.clave_episodio like 'alerta:%' and a.organizacion_id = '11111111-1111-1111-1111-111111111111'
  except
  select v.user_id, 'alerta_' || v.tipo, v.empresa_id from vis v
$$, 'y nadie recibe una alerta que no ve en Inicio (roles distintos por empresa incluidos)');

select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000003' and empresa_id = 'a1000000-0000-0000-0000-00000000000a'), 0,
  'quien solo accede a la empresa B no recibe las alertas de la A');
select cmp_ok((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000003' and empresa_id = 'a1000000-0000-0000-0000-00000000000b'), '>', 0,
  'pero sí las de la B a las que accede');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'), 1,
  'la persona sin correo registrado recibe las alertas (CA-NOT-04-6)');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and empresa_id is not null), 0,
  'sin ninguna empresa asignada no recibe alertas de empresa');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_dolar_sin_cargar' and user_id = 'a1000000-0000-0000-0000-000000000001'), 1,
  'el dólar sin cargar le llega a quien edita la cotización');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_dolar_sin_cargar' and user_id = 'a1000000-0000-0000-0000-000000000002'), 0,
  'y no a quien solo la lee (CA-NOT-04-5)');

-- Roles distintos por empresa: la persona mixta es consulta en la B (Ventas en lectura) y la otra, operadora en la B (Ventas en ninguno).
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000002' and tipo_aviso = 'alerta_cobros_pendientes'), 1,
  'el rol de una empresa que habilita Ventas alcanza para recibir la alerta de cobros de la otra');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000003' and tipo_aviso = 'alerta_cobros_pendientes'), 0,
  'y quien solo tiene un rol sin Ventas no la recibe aunque acceda a la empresa');

-- CA-NOT-04-12: aislamiento entre organizaciones.
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a2000000-0000-0000-0000-000000000001' and clave_episodio like 'alerta:%'), 1,
  'la otra organización recibe solo sus alertas');
select is((select count(*)::int from public.avisos_pendientes where organizacion_id = '22222222-2222-2222-2222-222222222222' and user_id <> 'a2000000-0000-0000-0000-000000000001'), 0,
  'y ninguna persona de la Uno recibe avisos de la Dos');
select is((select count(*)::int from public.avisos_pendientes where organizacion_id = '11111111-1111-1111-1111-111111111111' and user_id = 'a2000000-0000-0000-0000-000000000001'), 0,
  'ni la persona de la Dos recibe los de la Uno');

-- ============================================================================
-- CA-NOT-04-2: episodio — recalcular no duplica y actualiza la cantidad si está sin leer
-- ============================================================================
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and clave_episodio like 'alerta:%'), 9,
  'un recálculo más no crea otro aviso');

update dominio.alertas_inicio set cantidad = 5 where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'sin_stock';
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select datos from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'),
  '{"Cantidad": 5}'::jsonb, 'la alerta pasa a 5: el aviso sin leer se actualiza');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'), 1,
  'sigue un solo aviso');

-- Leído con la alerta viva: no se toca, ni se duplica durante varios recálculos.
update public.avisos_pendientes set leido_en = now()
 where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock';
update dominio.alertas_inicio set cantidad = 8 where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'sin_stock';
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select datos from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'),
  '{"Cantidad": 5}'::jsonb, 'un aviso leído con la alerta viva no se toca');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'), 1,
  'y no nace otro durante varios recálculos');
select is((select datos from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'),
  '{"Cantidad": 8}'::jsonb, 'mientras el de otra persona sin leer sí sigue la cantidad');

-- ============================================================================
-- CA-NOT-04-3: la alerta desaparece y reaparece
-- ============================================================================
delete from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'sin_stock';
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select estado from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'), 'descartado',
  'el aviso sin leer se descarta al desaparecer la alerta');
select isnt((select descartado_en from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'), null,
  'y guarda cuándo se descartó');
select is((select clave_episodio from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'), null,
  'el episodio queda cerrado');
select is((select estado || ' ' || coalesce(clave_episodio, 'cerrado') from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'), 'solo_campana cerrado',
  'el aviso leído sigue visible pero con el episodio cerrado');

-- Reaparece dentro de las 6 horas: se reabre el mismo aviso sin leer.
create temp table previo as
  select id from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock';
insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
  values ('11111111-1111-1111-1111-111111111111', null, 'sin_stock', 'stock', 7, '/stock');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'), 1,
  'reaparece antes de 6 horas: no nace otro aviso');
select is((select a.id from public.avisos_pendientes a where a.user_id = 'a1000000-0000-0000-0000-000000000004' and a.tipo_aviso = 'alerta_sin_stock'), (select id from previo),
  'se reabre el mismo');
select is((select estado || ' ' || (datos ->> 'Cantidad') || ' ' || coalesce(descartado_en::text, 'sin descarte') from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'),
  'solo_campana 7 sin descarte', 'vuelve a estado solo_campana con los datos nuevos');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and tipo_aviso = 'alerta_sin_stock'), 2,
  'quien ya había leído el anterior recibe uno nuevo (el leído no se reabre)');

-- Pasadas las 6 horas nace uno nuevo.
delete from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'sin_stock';
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
update public.avisos_pendientes set descartado_en = now() - interval '7 hours'
 where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock';
insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
  values ('11111111-1111-1111-1111-111111111111', null, 'sin_stock', 'stock', 6, '/stock');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock'), 2,
  'reaparece pasadas las 6 horas: nace otro aviso');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_sin_stock' and estado = 'solo_campana'), 1,
  'y solo el nuevo está abierto');

-- ============================================================================
-- CA-NOT-04-11: una alerta que titila no genera diez avisos
-- ============================================================================
do $$
begin
  for i in 1..10 loop
    delete from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'stock_bajo';
    perform private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
    insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
      values ('11111111-1111-1111-1111-111111111111', null, 'stock_bajo', 'stock', i, '/stock');
    perform private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
  end loop;
end $$;
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_stock_bajo'), 1,
  'diez ciclos de aparecer y desaparecer en menos de 6 horas dejan un solo aviso');

-- Con una alerta que ya vivía hace más de 6 horas (aviso creado hace 10 horas) pasa lo mismo.
update public.avisos_pendientes set creado_en = now() - interval '10 hours'
 where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_stock_bajo';
do $$
begin
  for i in 1..10 loop
    delete from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'stock_bajo';
    perform private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
    insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
      values ('11111111-1111-1111-1111-111111111111', null, 'stock_bajo', 'stock', i, '/stock');
    perform private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
  end loop;
end $$;
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_stock_bajo'), 1,
  'también con un aviso que ya vivía hace más de 6 horas: se reabre, no se duplica');

-- Elección de un único candidato: con dos avisos descartados sin leer de la misma persona y alerta, se reabre el más reciente.
delete from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'stock_bajo';
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, estado, descartado_en) values
  ('b0000000-0000-0000-0000-0000000000d1', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000004', 'alerta_stock_bajo', gen_random_uuid(), 'descartado', now() - interval '3 hours');
insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
  values ('11111111-1111-1111-1111-111111111111', null, 'stock_bajo', 'stock', 2, '/stock');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select estado from public.avisos_pendientes where id = 'b0000000-0000-0000-0000-0000000000d1'), 'descartado', 'el descartado más viejo no se reabre');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_stock_bajo' and estado = 'solo_campana'), 1,
  'se reabre uno solo: el más reciente');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000004' and tipo_aviso = 'alerta_stock_bajo'), 2,
  'y no nace ninguno nuevo');

-- ============================================================================
-- RF-NOT-04-8: recalcular_alertas_inicio avisa y un fallo al avisar no frena el recálculo
-- ============================================================================
delete from public.avisos_pendientes;
delete from dominio.alertas_inicio;
insert into dominio.consultas (id, organizacion_id, empresa_id, origen, nombre, contacto, mensaje) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'formulario', 'Ana', 'ana@example.com', 'Hola');
delete from public.avisos_pendientes;

select lives_ok($$select public.recalcular_alertas_inicio('11111111-1111-1111-1111-111111111111')$$, 'el recálculo corre');
select cmp_ok((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'alerta_consultas_sin_atender' and user_id = 'a1000000-0000-0000-0000-000000000001'), '=', 1,
  'y deja el aviso de la alerta en la campana del administrador');

delete from public.avisos_pendientes where tipo_aviso like 'alerta\_%';
delete from dominio.alertas_inicio;
create function public.zz_falla_avisos() returns trigger language plpgsql as $$
begin
  raise exception 'falla simulada al avisar';
end $$;
create trigger zz_falla_avisos before insert on public.avisos_pendientes
  for each row when (new.tipo_aviso like 'alerta\_%') execute function public.zz_falla_avisos();

select lives_ok($$select public.recalcular_alertas_inicio('11111111-1111-1111-1111-111111111111')$$,
  'un fallo al crear los avisos no impide el recálculo');
select cmp_ok((select count(*)::int from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111'), '>', 0,
  'las alertas quedan calculadas igual');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso like 'alerta\_%'), 0,
  'y no quedan avisos a medias');

drop trigger zz_falla_avisos on public.avisos_pendientes;
drop function public.zz_falla_avisos();

select * from finish();
rollback;
