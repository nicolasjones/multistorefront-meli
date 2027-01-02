-- F-MLP-08 (MSF-1128): consulta del Registro: cursor (fecha desc, created_at desc, id desc), filtros, período con la fecha de Buenos Aires, Desde–hasta,
-- texto, tope de límite, conteo coherente, nombre visible sin correo y acotado a las empresas accesibles (RF-MLP-8, 8b, 11, 20).
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización A'),
  ('22222222-2222-2222-2222-222222222222', 'Organización B');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-a@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'lee-a1@example.com'),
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
  ('d1000000-0000-0000-0000-000000000001', 'Ana', 'Admin');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Zapato', 'P-1', 'ARS', 10000),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Aro', 'P-2', 'ARS', 10000),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'Z-1', 'ARS', 10000);
insert into dominio.cuentas_control_publicaciones (id, organizacion_id, empresa_id, nombre) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M1'),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M2'),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'M1'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'M1');

-- Siembra como dueño (la RPC fija la fecha de hoy; acá se necesitan fechas distintas). Hoy es el día de Buenos Aires.
create temp table hoy as select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d;
insert into dominio.publicaciones_control (id, organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, suma_stock, estado, referencia, fecha, cargado_por) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Subida', 2, false, 'Revisar', 'MLA100', (select d from hoy), 'd1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'Vinculada', 1, true, 'Publicar', 'MLA200', (select d from hoy) - 3, 'd1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'Subida', 5, false, 'Sumar', null, (select d from hoy) - 10, 'd1000000-0000-0000-0000-000000000002'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'Subida', 1, false, 'Revisar', 'MLA999', (select d from hoy), 'd2000000-0000-0000-0000-000000000001');
-- Misma fecha que la 001 pero cargada una hora después: el desempate es por momento de carga, no por el id aleatorio.
insert into dominio.publicaciones_control (id, organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, suma_stock, estado, referencia, fecha, cargado_por, created_at, updated_at)
values ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000001',
  'Subida', 1, false, 'Analizar', 'MLA300', (select d from hoy), 'd1000000-0000-0000-0000-000000000001', now() + interval '1 hour', now() + interval '1 hour');
-- Empate completo (misma fecha y mismo momento de carga, p. ej. una importación): el id desempata. Organización B.
insert into dominio.publicaciones_control (id, organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, referencia, fecha, cargado_por, created_at, updated_at)
select i, '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001',
  'Subida', 1, 'MLAB' || right(i::text, 2), (select d from hoy), 'd2000000-0000-0000-0000-000000000001', now() + interval '2 hours', now() + interval '2 hours'
  from unnest(array['a2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000003']::uuid[]) i;
grant select on hoy to public;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- Sin filtros: las cuatro de la organización A (nunca la de B), de la más reciente a la más antigua.
select is((select count(*)::int from public.listar_publicaciones_control()), 4, 'sin filtros: las 4 de la organización A y ninguna de B');
select is((select public.contar_publicaciones_control()), 4::bigint, 'el conteo coincide con el listado');
select is((select fecha from public.listar_publicaciones_control() order by fecha asc limit 1), (select d from hoy) - 10, 'incluye la más antigua');
select is((select string_agg(id::text, ',' order by ord) from (select id, row_number() over () as ord from public.listar_publicaciones_control()) q where ord = 4),
  'a1000000-0000-0000-0000-000000000003', 'el orden es fecha descendente (la de hace 10 días va última)');
select is((select id from public.listar_publicaciones_control() limit 1), 'a1000000-0000-0000-0000-000000000004'::uuid,
  'el mismo día, lo cargado más tarde va arriba (CA-MLP-1: lo recién registrado queda arriba)');
select is((select id from (select id, row_number() over () as ord from public.listar_publicaciones_control()) q where ord = 2), 'a1000000-0000-0000-0000-000000000001'::uuid,
  'y la anterior del mismo día va segunda');

-- Nombre visible, nunca el correo (RF-MLP-8b, RF-MLP-20).
select is((select cargado_por_nombre from public.listar_publicaciones_control() where id = 'a1000000-0000-0000-0000-000000000001'), 'Ana Admin', 'nombre y apellido de quien cargó');
select is((select cargado_por_nombre from public.listar_publicaciones_control() where id = 'a1000000-0000-0000-0000-000000000003'), 'Sin nombre', 'sin perfil: «Sin nombre», nunca el correo');
select is((select count(*)::int from public.listar_publicaciones_control() t where t::text like '%@%'), 0, 'ninguna fila devuelve un correo');

-- Filtros.
select is((select count(*)::int from public.listar_publicaciones_control(p_empresa => 'e1000000-0000-0000-0000-000000000002')), 1, 'filtra por empresa');
select is((select count(*)::int from public.listar_publicaciones_control(p_persona => 'd1000000-0000-0000-0000-000000000002')), 1, 'filtra por persona');
select is((select count(*)::int from public.listar_publicaciones_control(p_cuenta => 'c1000000-0000-0000-0000-000000000001')), 2, 'filtra por cuenta');
select is((select count(*)::int from public.listar_publicaciones_control(p_estado => 'Publicar')), 1, 'filtra por estado');
select is((select count(*)::int from public.listar_publicaciones_control(p_periodo => 'hoy')), 2, 'período «hoy»: las de hoy en Buenos Aires');
select is((select count(*)::int from public.listar_publicaciones_control(p_periodo => '7dias')), 3, 'período «7dias»: hoy y los 6 días anteriores');
select is((select count(*)::int from public.listar_publicaciones_control(p_periodo => 'todo')), 4, 'período «todo»');
select is((select count(*)::int from public.listar_publicaciones_control(p_periodo => 'hoy', p_desde => (select d from hoy) - 4, p_hasta => (select d from hoy) - 2)), 1,
  'Desde–hasta manda sobre el período rápido');
select is((select count(*)::int from public.listar_publicaciones_control(p_desde => (select d from hoy) - 3)), 3, 'solo Desde');
select is((select count(*)::int from public.listar_publicaciones_control(p_hasta => (select d from hoy) - 3)), 2, 'solo Hasta');
select is((select count(*)::int from public.listar_publicaciones_control(p_texto => 'ZAPATO')), 3, 'texto: nombre del producto sin distinguir mayúsculas');
select is((select count(*)::int from public.listar_publicaciones_control(p_texto => 'p-2')), 1, 'texto: SKU');
select is((select count(*)::int from public.listar_publicaciones_control(p_texto => 'mla200')), 1, 'texto: referencia');
select is((select public.contar_publicaciones_control(p_texto => 'zapato', p_periodo => '7dias')), 2::bigint, 'el conteo respeta los mismos filtros');

-- «Código web» del producto: viaja en la tanda, se busca por él y el conteo lo respeta (sin código: nulo).
reset role;
update dominio.productos set codigo_web = 'WEB-1042' where id = 'b1000000-0000-0000-0000-000000000001';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select producto_codigo_web from public.listar_publicaciones_control() where id = 'a1000000-0000-0000-0000-000000000001'), 'WEB-1042', 'devuelve el código web del producto');
select is((select producto_codigo_web from public.listar_publicaciones_control() where id = 'a1000000-0000-0000-0000-000000000002'), null, 'producto sin código web: nulo');
select is((select count(*)::int from public.listar_publicaciones_control(p_texto => 'web-1042')), 3, 'texto: código web sin distinguir mayúsculas');
select is((select public.contar_publicaciones_control(p_texto => 'web-1042')), 3::bigint, 'y el conteo coincide');
select is((select count(*)::int from public.exportar_publicaciones_control(p_texto => 'web-1042') where producto_codigo_web = 'WEB-1042'), 3, 'la exportación lo trae y lo busca igual');
select is((select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname in
    ('listar_publicaciones_control', 'contar_publicaciones_control', 'exportar_publicaciones_control')), 3, 'sin sobrecargas');

-- Cursor: tandas de 2 en 2 recorren todo sin repetir ni saltear.
select is((select count(*)::int from public.listar_publicaciones_control(p_limite => 2)), 2, 'el límite corta la tanda');
select is((select count(*)::int from public.listar_publicaciones_control(p_limite => 0)), 1, 'un límite menor que 1 se sube a 1');
select is((select count(distinct id)::int from (
    select id from public.listar_publicaciones_control(p_limite => 2)
    union all
    select t.id from (select fecha, created_at, id from public.listar_publicaciones_control(p_limite => 2) order by fecha, created_at, id limit 1) c,
      lateral public.listar_publicaciones_control(p_cursor_fecha => c.fecha, p_cursor_creado => c.created_at, p_cursor_id => c.id, p_limite => 2) t
  ) q), 4, 'dos tandas con cursor cubren las 4 sin repetir');
select is((select count(*)::int from public.listar_publicaciones_control(
    p_cursor_fecha => (select d from hoy), p_cursor_creado => now() + interval '1 hour', p_cursor_id => 'a1000000-0000-0000-0000-000000000004')), 3,
  'el cursor de la primera fila devuelve las otras tres, sin repetirla');

-- Validaciones y empresas ajenas.
select throws_ok($$select * from public.listar_publicaciones_control(p_estado => 'Otro')$$, '22023', null, 'estado inválido');
select throws_ok($$select * from public.listar_publicaciones_control(p_periodo => 'ayer')$$, '22023', null, 'período inválido');
select throws_ok(format($$select * from public.listar_publicaciones_control(p_desde => %L, p_hasta => %L)$$, (select d from hoy), (select d from hoy) - 1),
  '22023', null, 'Desde posterior a Hasta');
select throws_ok($$select * from public.listar_publicaciones_control(p_empresa => 'e2000000-0000-0000-0000-000000000001')$$, 'PT404', null, 'empresa de otra organización: como si no existiera');
select throws_ok($$select public.contar_publicaciones_control(p_empresa => 'e2000000-0000-0000-0000-000000000001')$$, 'PT404', null, 'el conteo también');

-- Lectura sin edición, acotada a su empresa asignada.
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.listar_publicaciones_control()), 3, 'con lectura y solo la empresa A1: ve las de A1 y no las de A2');
select throws_ok($$select * from public.listar_publicaciones_control(p_empresa => 'e1000000-0000-0000-0000-000000000002')$$, 'PT404', null, 'empresa de la organización a la que no tiene acceso: PT404');

-- Organización B no ve nada de A.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.listar_publicaciones_control()), 3, 'otra organización: solo lo suyo');
select is((select public.contar_publicaciones_control()), 3::bigint, 'y su conteo es el suyo');
-- Con tres filas del mismo día y dos con el mismo momento de carga, recorrer de a una no repite ni saltea (rama del empate por id).
select is((select id from public.listar_publicaciones_control(p_limite => 1)), 'a2000000-0000-0000-0000-000000000003'::uuid, 'primera: el empate se resuelve por id descendente');
select is((select id from public.listar_publicaciones_control(
    p_cursor_fecha => (select d from hoy), p_cursor_creado => now() + interval '2 hours', p_cursor_id => 'a2000000-0000-0000-0000-000000000003', p_limite => 1)),
  'a2000000-0000-0000-0000-000000000002'::uuid, 'segunda: la otra del empate, sin repetir la primera');
select is((select id from public.listar_publicaciones_control(
    p_cursor_fecha => (select d from hoy), p_cursor_creado => now() + interval '2 hours', p_cursor_id => 'a2000000-0000-0000-0000-000000000002', p_limite => 1)),
  'a2000000-0000-0000-0000-000000000001'::uuid, 'tercera: la cargada antes, sin saltear nada');
select throws_ok($$select * from public.listar_publicaciones_control(p_cursor_fecha => current_date)$$, '22023', null, 'un cursor a medias (solo fecha) se rechaza');
select throws_ok($$select * from public.listar_publicaciones_control(p_cursor_fecha => current_date, p_cursor_id => 'a2000000-0000-0000-0000-000000000001')$$, '22023', null, 'un cursor sin momento de carga se rechaza');

select * from finish();
rollback;
