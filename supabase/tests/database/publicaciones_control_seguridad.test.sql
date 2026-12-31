-- F-MLP-08 (MSF-1128): seguridad del control de publicaciones: `anon`, nivel, empresa accesible, FK compuestas, inmutabilidad,
-- grants, `search_path`, correo ausente y fecha de Buenos Aires (RF-MLP-15, 16, 18, 19; CA-MLP-24).
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización A'),
  ('22222222-2222-2222-2222-222222222222', 'Organización B');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-a@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'edita-a1@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'lee-a@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-b@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');
insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A1', true),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda A2', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda B', true);
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'consulta');
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'administracion', 'mercado_libre', 'edicion'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'mercado_libre', 'lectura')
  on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Zapato', 'P-1', 'ARS', 10000),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'Z-1', 'ARS', 10000);
insert into dominio.cuentas_control_publicaciones (id, organizacion_id, empresa_id, nombre) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M1'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'M1'),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'M1');
insert into dominio.publicaciones_control (id, organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, fecha, cargado_por) values
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'Subida', 1, (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'd2000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'Subida', 1, (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'd1000000-0000-0000-0000-000000000001');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create temp table ids (clave text primary key, id uuid);
grant all on ids to public;

-- FK compuestas (defensa en profundidad, aun escribiendo como dueño): cuenta de otra empresa y producto de otra organización.
select throws_ok($$insert into dominio.publicaciones_control (organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, fecha, cargado_por)
  values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Subida', 1, current_date, 'd1000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'una cuenta de otra empresa no se puede usar (FK compuesta)');
select throws_ok($$insert into dominio.publicaciones_control (organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, fecha, cargado_por)
  values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'Subida', 1, current_date, 'd1000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'un producto de otra organización no se puede usar (FK compuesta)');

-- anon no ejecuta ninguna RPC ni lee las tablas.
set local role anon;
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001')$$, '42501', null, 'anon no guarda');
select throws_ok($$select * from public.listar_publicaciones_control()$$, '42501', null, 'anon no lista');
select throws_ok($$select public.contar_publicaciones_control()$$, '42501', null, 'anon no cuenta');
select throws_ok($$select * from public.sugerir_cuentas_control()$$, '42501', null, 'anon no sugiere cuentas');
select throws_ok($$select * from public.personas_control_publicaciones()$$, '42501', null, 'anon no lista personas');
select throws_ok($$select count(*) from dominio.publicaciones_control$$, '42501', null, 'anon no lee la tabla');
reset role;

-- Solo lectura: lee, no escribe.
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select lives_ok($$select * from public.listar_publicaciones_control()$$, 'lectura: puede listar');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1')$$,
  '42501', null, 'lectura: no puede guardar');
select throws_ok($$insert into dominio.publicaciones_control (organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, fecha, cargado_por)
  values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Subida', 1, current_date, 'd1000000-0000-0000-0000-000000000003')$$,
  '42501', null, 'lectura: tampoco por INSERT directo (sin grant)');
reset role;

-- Edición solo en la empresa A1: no escribe en A2 ni en otra organización; el error es el mismo que «no existe».
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_referencia => 'https://articulo.mercadolibre.com.ar/MLA-123456789-zapato?token=SECRETO#frag')$$,
  'edición en su empresa: guarda');
insert into ids select 'p1', id from dominio.publicaciones_control limit 1;
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000002', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1')$$,
  'PT404', null, 'edición en otra empresa de la misma organización a la que no tiene acceso: PT404');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e2000000-0000-0000-0000-000000000001', p_producto => 'b2000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1')$$,
  'PT404', null, 'empresa de otra organización: PT404 (igual que una inexistente)');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b2000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1')$$,
  'PT404', null, 'producto de otra organización: PT404 (indistinguible de «no existe»)');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => '99999999-9999-9999-9999-999999999999', p_cuenta_nombre => 'M1')$$,
  'PT404', null, 'producto inexistente: el mismo error');

-- Una cuenta o una publicación enviadas por id: de otra empresa de la organización a la que no tiene acceso, o de otra organización,
-- contestan lo mismo que «no existe» (CA-MLP-24); la FK compuesta (23503) no es la primera defensa.
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_id => 'c1000000-0000-0000-0000-000000000002')$$,
  'PT404', null, 'cuenta de otra empresa enviada por id: PT404');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_id => 'c2000000-0000-0000-0000-000000000001')$$,
  'PT404', null, 'cuenta de otra organización enviada por id: PT404');
select throws_ok(format($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => %L, p_actualizado => now(), p_cantidad => 2)$$,
    'a2000000-0000-0000-0000-000000000001'), 'PT404', null, 'editar una publicación de otra organización: PT404');
select throws_ok(format($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => %L, p_actualizado => now(), p_cantidad => 2)$$,
    'a1000000-0000-0000-0000-000000000009'), 'PT404', null, 'editar una publicación de otra empresa (se pide con una empresa que no es la suya): PT404');

-- Ni token ni credenciales del enlace se guardan (RF-MLP-4, RF-MLP-20).
reset role;
select is((select referencia from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 'MLA123456789', 'del enlace solo queda MLA + dígitos');
select is((select count(*)::int from dominio.publicaciones_control where referencia ilike '%SECRETO%' or referencia ilike '%token%'), 0, 'el token del enlace no se guardó');

-- Fecha del día de Buenos Aires y responsable fijados por el servidor.
select is((select fecha from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
  (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'la fecha es el día de Buenos Aires');
select is((select cargado_por from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 'd1000000-0000-0000-0000-000000000002'::uuid, 'el responsable es quien guardó');

-- Aislamiento por RLS: la organización B no ve nada de A, ni siquiera por SELECT directo.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from dominio.publicaciones_control where organizacion_id = '11111111-1111-1111-1111-111111111111'), 0, 'RLS: otra organización no ve las publicaciones de A');
select is((select count(*)::int from dominio.publicaciones_control), 1, 'RLS: y sí ve la suya');
select is((select count(*)::int from dominio.bitacora_control_publicaciones), 0, 'RLS: ni el historial');
select is((select count(*)::int from dominio.cuentas_control_publicaciones where organizacion_id = '11111111-1111-1111-1111-111111111111'), 0, 'RLS: ni las cuentas');
reset role;

-- Inmutabilidad (RF-MLP-19): historial sin UPDATE ni DELETE ni para el dueño; columnas protegidas fijas; sin borrado.
select throws_ok($$update dominio.bitacora_control_publicaciones set tipo = 'edicion'$$, '42501', null, 'historial: UPDATE rechazado');
select throws_ok($$delete from dominio.bitacora_control_publicaciones$$, '42501', null, 'historial: DELETE rechazado');
select throws_ok($$delete from dominio.publicaciones_control$$, '42501', null, 'publicaciones: DELETE rechazado');
select throws_ok($$update dominio.publicaciones_control set fecha = fecha - 1$$, '42501', null, 'la fecha no se puede cambiar');
select throws_ok($$update dominio.publicaciones_control set cargado_por = 'd1000000-0000-0000-0000-000000000001'$$, '42501', null, 'el responsable no se puede cambiar');
select throws_ok($$update dominio.publicaciones_control set empresa_id = 'e1000000-0000-0000-0000-000000000002'$$, '42501', null, 'la empresa no se puede cambiar');
select throws_ok($$update dominio.publicaciones_control set organizacion_id = '22222222-2222-2222-2222-222222222222'$$, '42501', null, 'la organización no se puede cambiar');
select throws_ok($$update dominio.publicaciones_control set created_at = created_at - interval '1 day'$$, '42501', null, 'created_at no se puede cambiar');

-- Funciones: search_path fijo, security definer y sin ejecución para anon/public.
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('guardar_publicacion_control', 'listar_publicaciones_control', 'contar_publicaciones_control',
              'sugerir_cuentas_control', 'personas_control_publicaciones') and p.prosecdef and p.proconfig @> array['search_path=""']), 5,
  'las cinco RPC son security definer con search_path vacío');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('guardar_publicacion_control', 'listar_publicaciones_control', 'contar_publicaciones_control',
              'sugerir_cuentas_control', 'personas_control_publicaciones') and has_function_privilege('anon', p.oid, 'execute')), 0, 'anon no ejecuta ninguna');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('guardar_publicacion_control', 'listar_publicaciones_control', 'contar_publicaciones_control',
              'sugerir_cuentas_control', 'personas_control_publicaciones') and has_function_privilege('authenticated', p.oid, 'execute')), 5, 'authenticated las ejecuta');

-- Correo ausente en toda respuesta de personas y sugerencias.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.personas_control_publicaciones() t where t::text like '%@%'), 0, 'personas: ningún correo');
select is((select count(*)::int from public.sugerir_cuentas_control() t where t::text like '%@%'), 0, 'cuentas: ningún correo');

-- Normalización de la referencia con entradas adversas (RF-MLP-4, RF-MLP-20): sin MLA en el enlace se guarda host + ruta, y es ahí
-- donde se filtraría una credencial o un token. Se prueba la función directamente, como dueño.
reset role;
select is(private.normalizar_referencia_control('https://u:p@host.com/ruta?token=x#f'), 'host.com/ruta', 'quita usuario, contraseña, query y fragmento');
select is(private.normalizar_referencia_control('https://usuario:cla/ve@host.com/x'), 'host.com/x', 'una contraseña con barra sin codificar no queda en la ruta');
select throws_ok($$select private.normalizar_referencia_control('https://host.com/ruta#a@b')$$, '22023', null, 'una arroba en el fragmento es ambigua: se rechaza');
select throws_ok($$select private.normalizar_referencia_control('https://host.com/ruta?x=a@b')$$, '22023', null, 'una arroba en la query es ambigua: se rechaza');
select throws_ok($$select private.normalizar_referencia_control('https://user:pa?ss@host.com/x')$$, '22023', null, 'una contraseña con «?» sin codificar no se guarda a medias');
select throws_ok($$select private.normalizar_referencia_control('https://user:pa#ss@host.com/x')$$, '22023', null, 'una contraseña con «#» sin codificar no se guarda a medias');
select is(private.normalizar_referencia_control('https://mla123.ejemplo.com/x'), 'mla123.ejemplo.com/x', 'el número MLA se busca en la ruta, no en el host');
select is(private.normalizar_referencia_control('https://u:p@host.com'), 'host.com', 'sin ruta: solo el host');
select is(private.normalizar_referencia_control('HTTPS://Host.COM/Ruta/'), 'host.com/ruta', 'minúsculas y sin barra final');
select is(private.normalizar_referencia_control('www.Host.com/x?y=1'), 'www.host.com/x', 'sin esquema, con www');
select is(private.normalizar_referencia_control('mla-123'), 'MLA123', 'un número suelto se normaliza');
select is(private.normalizar_referencia_control('  '), null, 'vacío es nulo');
select is((select count(*)::int from (values
    (private.normalizar_referencia_control('https://u:p@host.com/a?token=SECRETO#frag')),
    (private.normalizar_referencia_control('https://usuario:cla/ve@host.com/a')),
    (private.normalizar_referencia_control('https://host.com/a?clave=SECRETO'))) v(r)
  where r ~* '(secreto|usuario|cla|token|clave|frag)'), 0, 'ninguna salida conserva credenciales, token ni fragmento');

select * from finish();
rollback;
