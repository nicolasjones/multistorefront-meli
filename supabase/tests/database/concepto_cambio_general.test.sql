-- F-PRE-28 (descuentos por cantidad): aviso al cambiar un valor general de un concepto de escala.
-- Cubre: conteos (usan el general / tienen valores propios) por campo cambiado, listado de los propios con buscador y cursor,
-- «dejar», «pasar todos» y «uno por uno» (CA-PRE-28-1…3), choques de unidades que rechazan todo sin escribir (CA-PRE-28-5),
-- conflicto por `updated_at` del concepto y reintento (CA-DQ-8: 40001 sin cambios), tope de 200 ids, ids ajenos o que no son
-- propios, permisos (`lectura` y `anon`), aislamiento entre organizaciones y eventos de Actividad solo con conteos.
begin;

select plan(62);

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

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('a1000000-0000-0000-0000-0000000000' || lpad(n::text, 2, '0'))::uuid, '11111111-1111-1111-1111-111111111111',
       'Producto ' || lpad(n::text, 2, '0'), 'CG-' || lpad(n::text, 2, '0'), 'ARS', 1000
  from generate_series(1, 14) n;
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'AJ-1', 'ARS', 1000);

-- Conceptos de la organización Uno (unidades, % general) y uno de la Dos (aislamiento).
insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Caja', 10, 10),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Pack', 5, 5),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Dos', 20, 0),
  ('c1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Tres', 30, 0),
  ('c1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Alfa', 40, 1),
  ('c1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'Beta', 50, 2),
  ('c1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'Gama', 60, 3),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 5, 5);

-- (producto, concepto, unidades propias, % propio). Nulo = usa el general.
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct)
select ('a1000000-0000-0000-0000-0000000000' || lpad(v.p::text, 2, '0'))::uuid,
       ('c1000000-0000-0000-0000-00000000000' || v.c::text)::uuid,
       '11111111-1111-1111-1111-111111111111', v.u, v.d
  from (values
    (1, 1, null::integer, null::numeric), (2, 1, 12, null), (3, 1, null, 20), (4, 1, 15, 30),
    (5, 3, null, null), (5, 2, null, null),
    (6, 4, 31, null), (6, 2, null, null),
    (7, 5, null, null), (8, 5, 41, null), (9, 5, null, 5),
    (10, 6, null, null), (11, 6, 51, 7),
    (12, 7, 61, null), (13, 7, 62, null), (14, 7, 63, null)
  ) as v(p, c, u, d);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Privilegios
-- ============================================================================
select ok(
  not has_function_privilege('anon', 'public.contar_impacto_concepto(uuid, integer, numeric)', 'execute')
  and not has_function_privilege('anon', 'public.listar_impacto_concepto(uuid, integer, numeric, text, uuid, integer)', 'execute')
  and not has_function_privilege('anon', 'public.aplicar_cambio_concepto(uuid, text, integer, numeric, timestamptz, text, uuid[])', 'execute'),
  'anon no ejecuta ninguna de las tres RPC del aviso'
);
select ok(
  has_function_privilege('authenticated', 'public.contar_impacto_concepto(uuid, integer, numeric)', 'execute')
  and has_function_privilege('authenticated', 'public.listar_impacto_concepto(uuid, integer, numeric, text, uuid, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.aplicar_cambio_concepto(uuid, text, integer, numeric, timestamptz, text, uuid[])', 'execute'),
  'authenticated ejecuta las tres RPC del aviso'
);

-- ============================================================================
-- Permisos: `lectura` no cuenta, no lista ni aplica (los listados enumeran productos)
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok($$select * from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 10)$$, '42501', null, 'lectura no cuenta el impacto');
select throws_ok($$select * from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 10, null, null, 50)$$, '42501', null, 'lectura no lista el impacto');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000001', 'Caja', 12, 10, now(), 'dejar', null)$$, '42501', null, 'lectura no aplica el cambio');

-- ============================================================================
-- Conteos (RF-PRE-28-1, CA-PRE-28-3)
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select usan || ',' || propios from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 10)), '2,2',
  'cambiar solo las unidades: 2 usan el general (1 y 3) y 2 tienen unidades propias (2 y 4)');
select is((select usan || ',' || propios from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 10, 12)), '2,2',
  'cambiar solo el %: 2 usan el general (1 y 2) y 2 tienen % propio (3 y 4)');
select is((select usan || ',' || propios from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12)), '1,3',
  'cambiar los dos: solo el que usa los dos generales cambia solo; los otros tres tienen algún valor propio');
select is((select usan || ',' || propios from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 10, 10)), '0,0',
  'sin cambio de unidades ni %, no hay impacto');
select throws_ok($$select * from public.contar_impacto_concepto('c2000000-0000-0000-0000-000000000001', 6, 5)$$, 'PT404', null, 'un concepto de otra organización no existe');
select throws_ok($$select * from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 1, 10)$$, '22023', null, 'unidades menores que 2 se rechazan');

-- ============================================================================
-- Listado de los que tienen valores propios (RF-PRE-28-3): hoy, cómo quedaría, buscador y cursor
-- ============================================================================
select is((select array_agg(x.sku) from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12, null, null, 50) x),
  array['CG-02', 'CG-03', 'CG-04'], 'el listado trae solo los que tienen valores propios, ordenados');
select is((select x.hoy_unidades || '/' || x.hoy_unidades_propias::text from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12, 'CG-04', null, 50) x),
  '15/true', 'hoy: 15 unidades, propias');
select is((select x.quedaria_unidades || '/' || trim_scale(x.quedaria_descuento)::text from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12, 'CG-04', null, 50) x),
  '12/12', 'quedaría: las unidades y el % generales nuevos');
select is((select count(*)::int from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12, 'producto 03', null, 50)), 1,
  'el buscador encuentra por nombre sin distinguir mayúsculas');
select is((select count(*)::int from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12, '%', null, 50)), 0,
  'el comodín % del buscador no es un comodín');
select is((select count(*)::int from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12, null, null, 2)), 2, 'el límite corta la tanda');
select is((select array_agg(x.sku) from public.listar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 12, null, 'a1000000-0000-0000-0000-000000000003', 50) x),
  array['CG-04'], 'el cursor sigue después del último id leído');

-- ============================================================================
-- Validaciones y conflicto por `updated_at`
-- ============================================================================
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'Alfa', 45, 4, now() - interval '1 day', 'dejar', null)$$, '40001', null,
  'un concepto editado entre el conteo y la aplicación da conflicto');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'Alfa', 45, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'cualquiera', null)$$, '22023', null, 'un modo desconocido se rechaza');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'Alfa', 1, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'dejar', null)$$, '22023', null, 'unidades inválidas se rechazan al aplicar');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'Alfa', 45, 100,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'dejar', null)$$, '22023', null, 'un % de 100 o más se rechaza al aplicar');
select throws_ok($$select public.aplicar_cambio_concepto('c2000000-0000-0000-0000-000000000001', 'Ajeno', 6, 5, now(), 'dejar', null)$$, 'PT404', null, 'aplicar sobre un concepto de otra organización: no existe');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000007', 'Gama', 65, 3,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000007', 65, 3)), 'elegidos',
  (select array_agg(gen_random_uuid()) from generate_series(1, 201)))$$, '22023', null, 'más de 200 ids se rechazan');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000007', 'Gama', 65, 3,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000007', 65, 3)), 'elegidos',
  array['a2000000-0000-0000-0000-000000000001']::uuid[])$$, '22023', null, 'un producto de otra organización se rechaza igual que uno inexistente');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000001', 'Caja', 12, 10,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 10)), 'elegidos',
  array['a1000000-0000-0000-0000-000000000001']::uuid[])$$, '22023', null, 'un producto que usa el general (no tiene valor propio) no se puede elegir');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'beta ', 45, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'dejar', null)$$, '22023', 'Ya existe un concepto con ese nombre.',
  'renombrar a un nombre que ya tiene otro concepto (sin distinguir mayúsculas ni espacios) se rechaza');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', '   ', 45, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'dejar', null)$$, '22023', 'Escribí un nombre para el concepto.',
  'un nombre vacío se rechaza al aplicar');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', repeat('x', 61), 45, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'dejar', null)$$, '22023', 'El nombre del concepto admite hasta 60 caracteres.',
  'un nombre de más de 60 caracteres se rechaza al aplicar');
select throws_ok($$select public.guardar_concepto_escala('c1000000-0000-0000-0000-000000000001', 'Caja', 12, 10)$$, '22023', null,
  'guardar_concepto_escala sigue sin cambiar unidades o % de un concepto en uso: eso pasa por el aviso');

-- ============================================================================
-- «Dejarlos como están» (CA-PRE-28-1): Alfa 40 u./1 % → 45 u./4 %
-- ============================================================================
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'Alfa', 45, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'dejar', null)$$,
  'aplicar con «dejarlos como están»');
reset role;
select is((select unidades || '/' || trim_scale(descuento_pct)::text from dominio.conceptos_escala where id = 'c1000000-0000-0000-0000-000000000005'), '45/4', 'el general cambió');
select is((select unidades::text from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000008'), '41', 'el que tenía unidades propias las conserva');
select is((select trim_scale(descuento_pct)::text from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000009'), '5', 'el que tenía % propio lo conserva');
select is((select count(*)::int from public.registro_actividad where tipo = 'concepto_escala.editado'), 1, 'el cambio deja un evento de Actividad');
select is((select count(*)::int from public.registro_actividad where tipo = 'concepto_escala.editado' and detalle ~* '(alfa|beta|gama|caja)'), 0, 'el evento lleva solo conteos, sin nombres');

-- Reintento (CA-DQ-8): con el `updated_at` viejo es conflicto sin cambios; con el vigente y el mismo contenido es éxito sin cambios.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'Alfa', 45, 4, now() - interval '1 day', 'todos', null)$$, '40001', null,
  'repetir con el updated_at ya usado da conflicto');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000005', 'Alfa', 45, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000005', 45, 4)), 'todos', null)$$,
  'repetir el mismo contenido con la versión vigente es éxito');
reset role;
select is((select unidades::text from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000008'), '41', 'y no pasó nada a los que tienen valores propios (el modo no se aplica sin cambio)');
select is((select count(*)::int from public.registro_actividad where tipo = 'concepto_escala.editado'), 1, 'ni dejó otro evento');

-- ============================================================================
-- «Pasarlos todos al general»: Beta 50 u./2 % → 55 u./3 %
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000006', 'Beta', 55, 3,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000006', 55, 3)), 'todos', null)$$,
  'aplicar con «pasarlos todos al general»');
reset role;
select is((select coalesce(unidades::text, 'general') || '/' || coalesce(descuento_pct::text, 'general') from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000011'),
  'general/general', 'el que tenía valores propios pasó a usar el general');

-- ============================================================================
-- «Elegir uno por uno» (CA-PRE-28-2): Gama 60 u. → 65 u., solo dos tildados
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000007', 'Gama', 65, 3,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000007', 65, 3)), 'elegidos',
  array['a1000000-0000-0000-0000-000000000012', 'a1000000-0000-0000-0000-000000000014']::uuid[])$$,
  'aplicar eligiendo dos productos');
reset role;
select is((select array_agg(coalesce(unidades::text, 'g') order by producto_id) from dominio.producto_escalas where concepto_id = 'c1000000-0000-0000-0000-000000000007'),
  array['g', '62', 'g'], 'solo los dos elegidos pasaron al general; el tercero conserva su valor propio');

-- ============================================================================
-- Choques de unidades (CA-PRE-28-5): se rechaza todo y no se escribe nada
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000003', 'Dos', 5, 0,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000003', 5, 0)), 'dejar', null)$$, '23505', null,
  'el general nuevo repite las unidades de otra escala del producto que lo usa: se rechaza');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000004', 'Tres', 5, 0,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000004', 5, 0)), 'todos', null)$$, '23505', null,
  'pasarlos todos al general repetiría unidades: se rechaza todo');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000004', 'Tres', 5, 0,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000004', 5, 0)), 'elegidos',
  array['a1000000-0000-0000-0000-000000000006']::uuid[])$$, '23505', null, 'elegir uno por uno uno que repetiría unidades: se rechaza todo');
reset role;
select is((select unidades::text || '/' || (select unidades::text from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000006' and concepto_id = 'c1000000-0000-0000-0000-000000000004')
  from dominio.conceptos_escala where id = 'c1000000-0000-0000-0000-000000000004'), '30/31', 'tras los rechazos no se escribió nada');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000004', 'Tres', 5, 0,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000004', 5, 0)), 'dejar', null)$$,
  'dejándolo con su valor propio el mismo cambio sí se aplica (no hay choque)');

-- ============================================================================
-- Pasar al general anula SOLO el campo que cambia: el otro valor propio se conserva
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000001', 'Caja', 12, 10,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000001', 12, 10)), 'todos', null)$$,
  'Caja cambia solo las unidades (10 → 12) y se pasan todos al general');
reset role;
select is((select coalesce(unidades::text, 'general') || '/' || coalesce(trim_scale(descuento_pct)::text, 'general') from dominio.producto_escalas
  where producto_id = 'a1000000-0000-0000-0000-000000000004'), 'general/30', 'el producto con unidades y % propios pasó al general solo en unidades: conserva su 30 %');
select is((select coalesce(unidades::text, 'general') || '/' || coalesce(trim_scale(descuento_pct)::text, 'general') from dominio.producto_escalas
  where producto_id = 'a1000000-0000-0000-0000-000000000003'), 'general/20', 'el que solo tenía % propio no lo pierde cuando cambian las unidades');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000007', 'Gama', 65, 4,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000007', 65, 4)), 'todos', null)$$,
  'Gama cambia solo el % (3 → 4) y se pasan todos al general');
reset role;
select is((select unidades::text from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000013'), '62',
  'el producto con unidades propias las conserva cuando solo cambia el %');

-- ============================================================================
-- Tope exacto de 200 ids y tope de productos por concepto
-- ============================================================================
reset role;
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('a3000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Producto doscientos ' || n, 'DC-' || n, 'ARS', 1000
  from generate_series(1, 200) n;
insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 'Doscientos', 70, 1),
  ('c1000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 'Masivo', 80, 1);
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct)
select ('a3000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'c1000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 1000 + n, null
  from generate_series(1, 200) n;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000008', 'Doscientos', 71, 1,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000008', 71, 1)), 'elegidos',
  (select array_agg(producto_id) from dominio.producto_escalas where concepto_id = 'c1000000-0000-0000-0000-000000000008'))$$,
  'exactamente 200 ids elegidos se aceptan');
reset role;
select is((select count(*)::int from dominio.producto_escalas where concepto_id = 'c1000000-0000-0000-0000-000000000008' and unidades is null), 200,
  'los 200 elegidos pasaron al general');

-- Un concepto usado por más de 5000 productos no se cambia de una vez (un candado por producto en una sola transacción).
-- Se inserta sin disparadores (réplica) para no tomar 5001 candados al preparar el escenario.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('a4000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Producto masivo ' || n, 'MS-' || n, 'ARS', 1000
  from generate_series(1, 5001) n;
set local session_replication_role = replica;
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct)
select ('a4000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'c1000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', null, null
  from generate_series(1, 5001) n;
set local session_replication_role = origin;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000009', 'Masivo', 81, 1,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000009', 81, 1)), 'dejar', null)$$, '22023',
  'Este concepto lo usan 5001 productos: con más de 5000 no se puede cambiar de una vez.',
  'un concepto usado por más de 5000 productos no cambia sus unidades de una vez');
reset role;
select is((select unidades from dominio.conceptos_escala where id = 'c1000000-0000-0000-0000-000000000009'), 80, 'y no se escribió nada');
-- Renombrarlo, en cambio, no toma candados y sigue permitido aunque lo usen más de 5000.
reset role;
create temp table candados_antes as select count(*)::int as n from pg_locks where locktype = 'advisory' and pid = pg_backend_pid();
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.aplicar_cambio_concepto('c1000000-0000-0000-0000-000000000009', 'Masivo 2', 80, 1,
  (select concepto_updated_at from public.contar_impacto_concepto('c1000000-0000-0000-0000-000000000009', 80, 1)), 'dejar', null)$$,
  'cambiar solo el nombre de un concepto muy usado se permite');
reset role;
select is((select nombre from dominio.conceptos_escala where id = 'c1000000-0000-0000-0000-000000000009'), 'Masivo 2', 'y el nombre cambió');
select is((select count(*)::int from pg_locks where locktype = 'advisory' and pid = pg_backend_pid()), (select n from candados_antes),
  'renombrar no toma ningún candado advisory (uno por producto agotaría la memoria de candados)');

-- Respaldo contra la carrera con un alta de escala concurrente: el disparador de restricción revalida después de la clave foránea.
select ok((select bool_and(pg_get_triggerdef(t.oid) ~ 'CONSTRAINT TRIGGER .* AFTER INSERT OR UPDATE OF unidades, concepto_id, producto_id ON dominio.producto_escalas')
             from pg_trigger t where t.tgrelid = 'dominio.producto_escalas'::regclass and t.tgname = 'producto_escalas_unidades_unicas_final'),
  'producto_escalas tiene el disparador de restricción que revalida las unidades efectivas después de la clave foránea');

select * from finish();
rollback;
