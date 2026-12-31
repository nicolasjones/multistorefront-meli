-- F-MLP-09 (MSF-1129): consulta del Historial de cambios (RF-MLP-7, RF-MLP-9, RF-MLP-20, CA-MLP-8 a CA-MLP-10): texto de «Qué hizo» por
-- tipo, cursor (created_at desc, id desc) con empate completo, filtros, período con la fecha de Buenos Aires, acotado a las empresas
-- accesibles y a la organización, nombre visible sin correo, historial inmutable y escrito por las RPC con quien actuó.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización A'),
  ('22222222-2222-2222-2222-222222222222', 'Organización B');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-a@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'lee-a1@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'edita-a@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-b@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');
insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A1', true),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda A2', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda B', true);
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion');
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'administracion', 'mercado_libre', 'lectura')
  on conflict (organizacion_id, rol_id, seccion) do update set nivel = 'lectura';
insert into public.perfiles_usuario (user_id, nombre, apellido) values
  ('d1000000-0000-0000-0000-000000000001', 'Ana', 'Admin'),
  ('d1000000-0000-0000-0000-000000000002', 'Beto', 'Lector'),
  ('d1000000-0000-0000-0000-000000000003', 'Carla', 'Editora');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Zapato', 'P-1', 'ARS', 10000),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Aro', 'P-2', 'ARS', 10000),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'Z-1', 'ARS', 10000);
insert into dominio.cuentas_control_publicaciones (id, organizacion_id, empresa_id, nombre) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M1'),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M2'),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'M1'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'M1');
insert into dominio.publicaciones_control (id, organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, referencia, fecha, cargado_por) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Subida', 2, 'MLA100', current_date, 'd1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000002', 'Vinculada', 1, null, current_date, 'd1000000-0000-0000-0000-000000000002'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000001', 'Subida', 1, 'MLA300', current_date, 'd1000000-0000-0000-0000-000000000001'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'Subida', 1, 'MLA999', current_date, 'd2000000-0000-0000-0000-000000000001');

-- Eventos con su momento a mano (la RPC escribe con now()): uno por tipo, un empate completo (h4 y h4b) y uno de otra organización.
insert into dominio.bitacora_control_publicaciones (id, organizacion_id, empresa_id, publicacion_id, persona_id, tipo, estado_nuevo, cambios, created_at) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'registro', null, '{}', now() - interval '3 days'),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000002', 'vinculo', null, '{}', now() - interval '2 days'),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000003', 'edicion', null, '{"cantidad": {"antes": 1, "despues": 2}}', now() - interval '1 day'),
  ('f1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'cambio_estado', 'Publicar', '{"estado": {"antes": "Revisar", "despues": "Publicar"}}', now() - interval '1 hour'),
  ('f1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'edicion', null, '{"cantidad": {"antes": 2, "despues": 3}}', now() - interval '1 hour'),
  ('f1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000003', 'd1000000-0000-0000-0000-000000000001', 'importacion', null, '{}', now() - interval '30 minutes'),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-000000000001', 'd2000000-0000-0000-0000-000000000001', 'registro', null, '{}', now() - interval '10 minutes');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- Orden: lo más reciente primero (CA-MLP-8); solo la organización A; el conteo coincide.
select is((select count(*)::int from public.listar_historial_control()), 6, 'el administrador ve los seis eventos de la organización A y ninguno de la B');
select is((select public.contar_historial_control()), 6::bigint, 'el conteo es el mismo');
select is((select id from public.listar_historial_control(p_limite => 1)), 'f1000000-0000-0000-0000-000000000006'::uuid, 'primero el más reciente');
select is((select array_agg(id order by created_at desc, id desc) from public.listar_historial_control()),
  (select array_agg(id order by created_at desc, id desc) from dominio.bitacora_control_publicaciones where organizacion_id = '11111111-1111-1111-1111-111111111111'),
  'el orden es created_at desc, id desc');

-- Texto de «Qué hizo» por tipo (CA-MLP-8).
select is((select que_hizo from public.listar_historial_control() where id = 'f1000000-0000-0000-0000-000000000001'), 'Registró la publicación', 'registro');
select is((select que_hizo from public.listar_historial_control() where id = 'f1000000-0000-0000-0000-000000000002'), 'Vinculó la publicación', 'vínculo');
select is((select que_hizo from public.listar_historial_control() where id = 'f1000000-0000-0000-0000-000000000003'), 'Editó la publicación', 'edición');
select is((select que_hizo from public.listar_historial_control() where id = 'f1000000-0000-0000-0000-000000000004'), 'Cambió el estado a «Publicar»', 'cambio de estado, con el estado nuevo');
select is((select que_hizo from public.listar_historial_control() where id = 'f1000000-0000-0000-0000-000000000006'), 'Importó la publicación', 'importación');

-- Publicación, cuenta y nombre visible (sin correo).
select is((select producto_nombre || '|' || cuenta_nombre || '|' || coalesce(referencia, '-') from public.listar_historial_control() where id = 'f1000000-0000-0000-0000-000000000001'),
  'Zapato|M1|MLA100', 'trae el producto, la cuenta y la referencia de la publicación');
select is((select persona_nombre from public.listar_historial_control() where id = 'f1000000-0000-0000-0000-000000000001'), 'Ana Admin', 'el nombre visible es nombre y apellido');
select is((select count(*)::int from public.listar_historial_control() l where l::text ilike '%@example.com%'), 0, 'ninguna fila lleva el correo');

-- Cursor: tandas de 2 recorren todo sin repetir ni saltear, incluido el empate completo (f…004 y f…005, mismo created_at).
create temp table tanda as select * from public.listar_historial_control(p_limite => 2);
grant select on tanda to public;
select is((select count(*)::int from tanda), 2, 'primera tanda de 2');
create temp table tanda2 as
  select * from public.listar_historial_control(p_cursor_creado => (select created_at from tanda order by created_at, id limit 1), p_cursor_id => (select id from tanda order by created_at, id limit 1), p_limite => 2);
create temp table tanda3 as
  select * from public.listar_historial_control(p_cursor_creado => (select created_at from tanda2 order by created_at, id limit 1), p_cursor_id => (select id from tanda2 order by created_at, id limit 1), p_limite => 2);
select is((select count(*)::int from (select id from tanda union all select id from tanda2 union all select id from tanda3) t), 6, 'tres tandas de 2 suman los seis eventos');
select is((select count(distinct id)::int from (select id from tanda union all select id from tanda2 union all select id from tanda3) t), 6, 'sin repetir ninguno');
select throws_ok($$select * from public.listar_historial_control(p_cursor_id => 'f1000000-0000-0000-0000-000000000001')$$, '22023', null, 'un cursor a medias (solo el id) se rechaza');
select throws_ok($$select * from public.listar_historial_control(p_cursor_creado => now())$$, '22023', null, 'un cursor a medias (solo el momento) se rechaza');

-- Filtros (CA-MLP-9): persona (quien actuó), cuenta, empresa, período y Desde–hasta con la fecha de Buenos Aires.
select is((select count(*)::int from public.listar_historial_control(p_persona => 'd1000000-0000-0000-0000-000000000002')), 1, 'filtra por quien actuó');
select is((select public.contar_historial_control(p_persona => 'd1000000-0000-0000-0000-000000000002')), 1::bigint, 'el conteo respeta la persona');
select is((select count(*)::int from public.listar_historial_control(p_cuenta => 'c1000000-0000-0000-0000-000000000001')), 4, 'filtra por la cuenta de la publicación');
select is((select public.contar_historial_control(p_cuenta => 'c1000000-0000-0000-0000-000000000001')), 4::bigint, 'el conteo respeta la cuenta');
select is((select count(*)::int from public.listar_historial_control(p_empresa => 'e1000000-0000-0000-0000-000000000002')), 1, 'filtra por empresa');
select is((select count(*)::int from public.listar_historial_control(p_periodo => 'hoy')), (select count(*)::int from dominio.bitacora_control_publicaciones
   where organizacion_id = '11111111-1111-1111-1111-111111111111' and (created_at at time zone 'America/Argentina/Buenos_Aires')::date = (now() at time zone 'America/Argentina/Buenos_Aires')::date),
  'el período «hoy» usa el día de Buenos Aires del evento');
select is((select count(*)::int from public.listar_historial_control(p_periodo => '7dias')), 6, 'últimos 7 días');
select is((select count(*)::int from public.listar_historial_control(p_desde => (now() at time zone 'America/Argentina/Buenos_Aires')::date - 1)), 4, 'Desde ayer excluye lo anterior');
select is((select count(*)::int from public.listar_historial_control(p_hasta => (now() at time zone 'America/Argentina/Buenos_Aires')::date - 3)), 1, 'Hasta hace tres días deja solo lo más viejo');
select is((select count(*)::int from public.listar_historial_control(p_periodo => 'hoy', p_desde => (now() at time zone 'America/Argentina/Buenos_Aires')::date - 3)), 6,
  'Desde–hasta manda sobre el período rápido');
select is((select count(*)::int from public.listar_historial_control(p_limite => 0)), 1, 'un límite menor que 1 se sube a 1');

-- Opciones del filtro Persona: quienes ACTUARON, no solo quienes cargaron (CA-MLP-9). Carla editó una publicación y nunca cargó ninguna.
select is((select array_agg(nombre order by nombre) from public.personas_historial_control()), array['Ana Admin', 'Beto Lector', 'Carla Editora'], 'las opciones son quienes actuaron, con nombre visible');
select is((select count(*)::int from public.personas_control_publicaciones() where nombre = 'Carla Editora'), 0, 'las del Registro (quienes cargaron) no la incluyen: por eso el Historial tiene las suyas');
select is((select count(*)::int from public.listar_historial_control(p_persona => 'd1000000-0000-0000-0000-000000000003')), 1, 'y se puede filtrar por ella');
select is((select count(*)::int from public.personas_historial_control(p_empresa => 'e1000000-0000-0000-0000-000000000002')), 1, 'acotadas a la empresa pedida');
select throws_ok($$select * from public.personas_historial_control(p_empresa => 'e2000000-0000-0000-0000-000000000001')$$, 'PT404', null, 'empresa de otra organización: PT404');

-- Empresa ajena o de otra organización: lo mismo que una inexistente.
select throws_ok($$select * from public.listar_historial_control(p_empresa => 'e2000000-0000-0000-0000-000000000001')$$, 'PT404', null, 'empresa de otra organización: PT404');
select throws_ok($$select public.contar_historial_control(p_empresa => 'e2000000-0000-0000-0000-000000000001')$$, 'PT404', null, 'el conteo también');

-- Empresas accesibles: quien solo ve la A1 no ve la A2 (CA-MLP-20).
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.listar_historial_control()), 5, 'con acceso solo a A1: cinco eventos, ninguno de A2');
select is((select public.contar_historial_control()), 5::bigint, 'y su conteo es el suyo');
select throws_ok($$select * from public.listar_historial_control(p_empresa => 'e1000000-0000-0000-0000-000000000002')$$, 'PT404', null, 'la empresa A2 no accesible contesta PT404');

-- Otra organización: solo lo suyo.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.listar_historial_control()), 1, 'otra organización: solo lo suyo');

-- Inmutabilidad y acceso directo (CA-MLP-10): nadie modifica ni borra una fila de historial, ni escribe fuera de las RPC.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$update dominio.bitacora_control_publicaciones set tipo = 'edicion'$$, '42501', null, 'UPDATE del historial rechazado');
select throws_ok($$delete from dominio.bitacora_control_publicaciones$$, '42501', null, 'DELETE del historial rechazado');
select throws_ok($$insert into dominio.bitacora_control_publicaciones (organizacion_id, empresa_id, publicacion_id, persona_id, tipo)
  values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', 'edicion')$$,
  '42501', null, 'INSERT directo en el historial rechazado');

-- El historial lo escriben las RPC con quien actuó (RF-MLP-7): un alta real aparece al instante, con su nombre.
select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000002', p_cuenta_nombre => 'M2', p_referencia => 'MLA555');
select is((select que_hizo || '|' || persona_nombre from public.listar_historial_control(p_limite => 1)), 'Registró la publicación|Ana Admin', 'un alta real queda como «Registró la publicación» a nombre de quien la hizo');

-- Sin permiso y anónimo.
reset role;
update public.permisos_rol set nivel = 'ninguno' where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'administracion' and seccion = 'mercado_libre';
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.listar_historial_control()$$, '42501', null, 'sin permiso en mercado_libre no hay historial');
select throws_ok($$select public.contar_historial_control()$$, '42501', null, 'ni conteo');
reset role;
set local role anon;
select throws_ok($$select * from public.listar_historial_control()$$, '42501', null, 'anon no lee el historial');
select throws_ok($$select public.contar_historial_control()$$, '42501', null, 'anon no cuenta el historial');
select throws_ok($$select * from public.personas_historial_control()$$, '42501', null, 'anon no lista las personas del historial');
reset role;

select * from finish();
rollback;
