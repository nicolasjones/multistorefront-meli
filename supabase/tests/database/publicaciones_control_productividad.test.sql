-- F-MLP-10 (MSF-1130): productividad por persona (RF-MLP-10, RF-MLP-11, RF-MLP-20, CA-MLP-11 a CA-MLP-13): las seis medidas, la
-- coincidencia con el Registro filtrado igual, los filtros (persona, cuenta, empresa, período y Desde–hasta con la fecha de Buenos
-- Aires), solo personas con publicaciones, acotado a las empresas accesibles y a la organización, nombre visible sin correo.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización A'),
  ('22222222-2222-2222-2222-222222222222', 'Organización B');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-a@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'lee-a1@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'sin-nada-a@example.com'),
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
  ('d1000000-0000-0000-0000-000000000003', 'Carla', 'Sin Cargas');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Zapato', 'P-1', 'ARS', 10000),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'Z-1', 'ARS', 10000);
insert into dominio.cuentas_control_publicaciones (id, organizacion_id, empresa_id, nombre) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M1'),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M2'),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'M1'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'M1');

-- Hoy es el día de Buenos Aires. Ana: 3 cargadas (2 Subidas, 1 Vinculada, 1 en «Publicar», 6 unidades); Beto: 2 (1 y 1, 1 en «Publicar», 6 unidades),
-- una de ellas de hace 10 días. Carla no cargó nada. La de A2 es de Ana.
create temp table hoy as select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d;
grant select on hoy to public;
insert into dominio.publicaciones_control (organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, estado, fecha, cargado_por) values
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Subida', 2, 'Revisar', (select d from hoy), 'd1000000-0000-0000-0000-000000000001'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'Vinculada', 1, 'Publicar', (select d from hoy) - 1, 'd1000000-0000-0000-0000-000000000001'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000003', 'b1000000-0000-0000-0000-000000000001', 'Subida', 3, 'Sumar', (select d from hoy), 'd1000000-0000-0000-0000-000000000001'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'Subida', 5, 'Publicar', (select d from hoy), 'd1000000-0000-0000-0000-000000000002'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 'Vinculada', 1, 'Analizar', (select d from hoy) - 10, 'd1000000-0000-0000-0000-000000000002'),
  ('22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'b2000000-0000-0000-0000-000000000001', 'Subida', 9, 'Publicar', (select d from hoy), 'd2000000-0000-0000-0000-000000000001');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- Las seis medidas (CA-MLP-11): Ana primero (más cargadas), solo quienes cargaron, nunca el correo.
select is((select count(*)::int from public.productividad_control()), 2, 'solo aparecen las personas con publicaciones (Carla no)');
select is((select persona_nombre from public.productividad_control() limit 1), 'Ana Admin', 'primero quien más cargó, con nombre visible');
select is((select cargadas || '|' || subidas || '|' || vinculadas || '|' || pendientes || '|' || unidades from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000001'),
  '3|2|1|1|6', 'Ana: cargadas, subidas, vinculadas, pendientes de publicar y unidades');
select is((select cargadas || '|' || subidas || '|' || vinculadas || '|' || pendientes || '|' || unidades from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000002'),
  '2|1|1|1|6', 'Beto: ídem');
select is((select count(*)::int from public.productividad_control() p where p::text ilike '%@example.com%'), 0, 'ninguna fila lleva el correo');

-- Coincidencia con el Registro filtrado igual (CA-MLP-11).
select is((select cargadas from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000001'),
  public.contar_publicaciones_control(p_persona => 'd1000000-0000-0000-0000-000000000001'), 'cargadas = conteo del Registro de esa persona');
select is((select cargadas from public.productividad_control(p_periodo => 'hoy') where persona_id = 'd1000000-0000-0000-0000-000000000002'),
  public.contar_publicaciones_control(p_persona => 'd1000000-0000-0000-0000-000000000002', p_periodo => 'hoy'), 'coincide también con el período «hoy»');
select is((select subidas from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000001'),
  (select count(*) from public.listar_publicaciones_control(p_persona => 'd1000000-0000-0000-0000-000000000001', p_limite => 200) where accion = 'Subida'), 'subidas = filas «Subida» del Registro');
select is((select unidades from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000001'),
  (select sum(cantidad) from public.listar_publicaciones_control(p_persona => 'd1000000-0000-0000-0000-000000000001', p_limite => 200)), 'unidades = suma de cantidades del Registro');
select is((select pendientes from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000002'),
  (select count(*) from public.listar_publicaciones_control(p_persona => 'd1000000-0000-0000-0000-000000000002', p_estado => 'Publicar', p_limite => 200)), 'pendientes = filas en «Publicar» del Registro');

-- Comparación (CA-MLP-13): parte de las cargadas sobre el total filtrado; suma 1 entre las personas mostradas.
select is((select round(comparacion, 4) from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000001'), 0.6::numeric, 'Ana: 3 de 5');
select is((select round(sum(comparacion), 6) from public.productividad_control()), 1::numeric, 'la comparación suma 100 %');
select is((select round(sum(comparacion), 6) from public.productividad_control(p_periodo => '7dias')), 1::numeric, 'también con otro filtro');

-- Filtros (CA-MLP-12).
select is((select cargadas from public.productividad_control(p_periodo => '7dias') where persona_id = 'd1000000-0000-0000-0000-000000000002'), 1::bigint, '«Últimos 7 días» deja afuera la de hace 10 días');
select is((select count(*)::int from public.productividad_control(p_persona => 'd1000000-0000-0000-0000-000000000002')), 1, 'filtra por persona');
select is((select comparacion from public.productividad_control(p_persona => 'd1000000-0000-0000-0000-000000000002')), 1::numeric, 'una sola persona es el 100 %');
select is((select cargadas from public.productividad_control(p_cuenta => 'c1000000-0000-0000-0000-000000000001') where persona_id = 'd1000000-0000-0000-0000-000000000001'), 1::bigint, 'filtra por cuenta');
select is((select count(*)::int from public.productividad_control(p_empresa => 'e1000000-0000-0000-0000-000000000002')), 1, 'filtra por empresa');
select is((select cargadas from public.productividad_control(p_desde => (select d from hoy) - 1, p_hasta => (select d from hoy) - 1)), 1::bigint, 'Desde–hasta de un solo día');
select is((select count(*)::int from public.productividad_control(p_periodo => 'hoy', p_desde => (select d from hoy) - 30)), 2, 'Desde–hasta manda sobre el período rápido');
select is((select count(*)::int from public.productividad_control(p_desde => (select d from hoy) + 30)), 0, 'un rango sin datos no devuelve filas');

-- Empresa ajena o de otra organización: lo mismo que una inexistente.
select throws_ok($$select * from public.productividad_control(p_empresa => 'e2000000-0000-0000-0000-000000000001')$$, 'PT404', null, 'empresa de otra organización: PT404');

-- Empresas accesibles: quien solo ve la A1 no suma lo de la A2 (CA-MLP-20).
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select cargadas from public.productividad_control() where persona_id = 'd1000000-0000-0000-0000-000000000001'), 2::bigint, 'con acceso solo a A1: Ana tiene 2, no 3');
select is((select round(sum(comparacion), 6) from public.productividad_control()), 1::numeric, 'y la comparación se calcula sobre lo que ve');
select throws_ok($$select * from public.productividad_control(p_empresa => 'e1000000-0000-0000-0000-000000000002')$$, 'PT404', null, 'la empresa A2 no accesible contesta PT404');

-- Otra organización: solo lo suyo.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.productividad_control()), 1, 'otra organización: solo su persona');
select is((select unidades from public.productividad_control()), 9::bigint, 'y sus propias unidades');

-- Rendimiento (T020): con ~50.000 publicaciones el agregado por persona sigue respondiendo en una fracción de segundo.
reset role;
insert into dominio.publicaciones_control (organizacion_id, empresa_id, cuenta_id, producto_id, accion, cantidad, estado, fecha, cargado_por)
select '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001',
       case when g % 3 = 0 then 'Vinculada' else 'Subida' end, 1 + g % 5, (array['Revisar', 'Analizar', 'Publicar', 'Sumar'])[1 + g % 4],
       (select d from hoy) - (g % 60), case when g % 2 = 0 then 'd1000000-0000-0000-0000-000000000001'::uuid else 'd1000000-0000-0000-0000-000000000002'::uuid end
  from generate_series(1, 50000) g;
analyze dominio.publicaciones_control;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
create temp table medida as select clock_timestamp() as inicio;
grant select on medida to public;
create temp table resultado as select * from public.productividad_control(p_periodo => '7dias');
select cmp_ok(clock_timestamp() - (select inicio from medida), '<', interval '2 seconds', 'con ~50.000 publicaciones el cálculo tarda menos de 2 segundos');
select is((select sum(cargadas)::bigint from resultado), public.contar_publicaciones_control(p_periodo => '7dias'), 'y sigue coincidiendo con el conteo del Registro');

-- Sin permiso y anónimo.
reset role;
update public.permisos_rol set nivel = 'ninguno' where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'administracion' and seccion = 'mercado_libre';
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.productividad_control()$$, '42501', null, 'sin permiso en mercado_libre no hay productividad');
reset role;
set local role anon;
select throws_ok($$select * from public.productividad_control()$$, '42501', null, 'anon no lee la productividad');
reset role;

select * from finish();
rollback;
