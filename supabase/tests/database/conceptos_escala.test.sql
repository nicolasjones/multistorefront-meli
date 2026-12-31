-- F-PRE-26 (descuentos por cantidad): catálogo de conceptos de escala de la organización.
-- Cubre: alta (recorte, límites de unidades y %), nombre repetido sin distinguir mayúsculas ni espacios, edición, cambio de
-- unidades o % solo en un concepto sin uso, eliminar en uso y sin uso (FK), permisos por rol, aislamiento entre dos
-- organizaciones, `anon` sin ejecución, `service_role`, eventos de Actividad con conteos y la unicidad efectiva de unidades.
begin;

select plan(61);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

-- Un concepto de la organización Dos (aislamiento) y dos productos de la Uno (uso).
insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 5, 5);

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto uno', 'ESC-1', 'ARS', 1000),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Producto dos', 'ESC-2', 'ARS', 2000);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Privilegios y estructura
-- ============================================================================

select ok((select relrowsecurity from pg_class where oid = 'dominio.conceptos_escala'::regclass), 'conceptos_escala tiene RLS');
select ok((select relrowsecurity from pg_class where oid = 'dominio.producto_escalas'::regclass), 'producto_escalas tiene RLS');
select is(
  has_table_privilege('anon', 'dominio.conceptos_escala', 'select') or has_table_privilege('anon', 'dominio.producto_escalas', 'select'),
  false, 'anon no lee las tablas de escalas'
);
select is(
  has_table_privilege('authenticated', 'dominio.conceptos_escala', 'insert')
    or has_table_privilege('authenticated', 'dominio.conceptos_escala', 'update')
    or has_table_privilege('authenticated', 'dominio.conceptos_escala', 'delete')
    or has_table_privilege('authenticated', 'dominio.producto_escalas', 'insert')
    or has_table_privilege('authenticated', 'dominio.producto_escalas', 'update')
    or has_table_privilege('authenticated', 'dominio.producto_escalas', 'delete'),
  false, 'authenticated no escribe las tablas: solo las RPC'
);
select ok(
  has_table_privilege('service_role', 'dominio.conceptos_escala', 'insert') and has_table_privilege('service_role', 'dominio.producto_escalas', 'delete'),
  'service_role opera las dos tablas (grant explícito de la migración)'
);
select ok(
  not has_function_privilege('anon', 'public.guardar_concepto_escala(uuid, text, integer, numeric)', 'execute')
  and has_function_privilege('authenticated', 'public.guardar_concepto_escala(uuid, text, integer, numeric)', 'execute'),
  'guardar_concepto_escala: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.eliminar_concepto_escala(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.eliminar_concepto_escala(uuid)', 'execute'),
  'eliminar_concepto_escala: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.listar_conceptos_escala()', 'execute')
  and has_function_privilege('authenticated', 'public.listar_conceptos_escala()', 'execute'),
  'listar_conceptos_escala: authenticated sí, anon no'
);
select is(
  (select count(*)::int from public.tipos_evento_actividad
    where tipo in ('concepto_escala.creado', 'concepto_escala.editado', 'concepto_escala.eliminado') and not sensible),
  3, 'los tres eventos de los conceptos están en el catálogo y no son sensibles'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('guardar_concepto_escala', 'eliminar_concepto_escala')
      and p.prosecdef and p.proconfig @> array['search_path=""']),
  2, 'las RPC de escritura son security definer con search_path vacío'
);

-- ============================================================================
-- Alta
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select lives_ok($$select public.guardar_concepto_escala(null, '  Caja x10  ', 10, 10)$$, 'administrador: crea un concepto');
select is((select nombre from dominio.conceptos_escala where nombre_normalizado = 'caja x10'), 'Caja x10', 'el nombre se guarda recortado');
select is(
  (select organizacion_id from dominio.conceptos_escala where nombre = 'Caja x10'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'la organización sale de la sesión'
);
select is((select unidades from dominio.conceptos_escala where nombre = 'Caja x10'), 10, 'guarda las unidades');
select is((select descuento_pct from dominio.conceptos_escala where nombre = 'Caja x10'), 10::numeric, 'guarda el % general');
select lives_ok($$select public.guardar_concepto_escala(null, 'Mínimo', 2, 0)$$, 'acepta 2 unidades y 0 %');
select lives_ok($$select public.guardar_concepto_escala(null, 'Máximo', 100000, 99.999999999)$$, 'acepta 100000 unidades y 99,999999999 %');

-- ============================================================================
-- Validaciones (RF-PRE-26-1/2, CA-PRE-26-3)
-- ============================================================================

select throws_ok($$select public.guardar_concepto_escala(null, 'caja X10', 12, 5)$$, '22023', null, 'el nombre repetido (otras mayúsculas) se rechaza');
select throws_ok($$select public.guardar_concepto_escala(null, ' mínimo ', 12, 5)$$, '22023', null, 'el nombre repetido con espacios sobrantes se rechaza');
select throws_ok($$select public.guardar_concepto_escala(null, '   ', 5, 5)$$, '22023', null, 'nombre vacío');
select throws_ok(format($$select public.guardar_concepto_escala(null, %L, 5, 5)$$, repeat('x', 61)), '22023', null, 'nombre de más de 60 caracteres');
select throws_ok($$select public.guardar_concepto_escala(null, 'Uno', 1, 5)$$, '22023', null, 'una unidad se rechaza (son 2 o más)');
select throws_ok($$select public.guardar_concepto_escala(null, 'Cero', 0, 5)$$, '22023', null, 'cero unidades se rechaza');
select throws_ok($$select public.guardar_concepto_escala(null, 'Enorme', 100001, 5)$$, '22023', null, 'más de 100000 unidades se rechaza');
select throws_ok($$select public.guardar_concepto_escala(null, 'Nulo', null, 5)$$, '22023', null, 'unidades nulas se rechazan');
select throws_ok($$select public.guardar_concepto_escala(null, 'Cien', 5, 100)$$, '22023', null, '100 % se rechaza (menos de 100)');
select throws_ok($$select public.guardar_concepto_escala(null, 'Negativo', 5, -1)$$, '22023', null, 'un % negativo se rechaza');
select throws_ok($$select public.guardar_concepto_escala(null, 'Nulo pct', 5, null)$$, '22023', null, 'un % nulo se rechaza');
select throws_ok($$select public.guardar_concepto_escala(null, 'Decimales', 5, 1.0000000001)$$, '22023', null, 'más de 9 decimales se rechaza');
select throws_ok($$select public.guardar_concepto_escala(null, 'NaN', 5, 'NaN'::numeric)$$, '22023', null, 'NaN se rechaza');

-- ============================================================================
-- Edición y uso
-- ============================================================================

select lives_ok(
  format($$select public.guardar_concepto_escala(%L, 'Caja de diez', 12, 15)$$, (select id from dominio.conceptos_escala where nombre = 'Caja x10')),
  'un concepto sin uso cambia nombre, unidades y %'
);
select is((select unidades from dominio.conceptos_escala where nombre = 'Caja de diez'), 12, 'las unidades quedan editadas');

reset role;
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id)
select 'a1000000-0000-0000-0000-000000000001', id, organizacion_id from dominio.conceptos_escala where nombre = 'Caja de diez';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select throws_ok(
  format($$select public.guardar_concepto_escala(%L, 'Caja de diez', 20, 15)$$, (select id from dominio.conceptos_escala where nombre = 'Caja de diez')),
  '22023', null, 'un concepto en uso no cambia sus unidades (D19: el aviso llega con la fase siguiente)'
);
select throws_ok(
  format($$select public.guardar_concepto_escala(%L, 'Caja de diez', 12, 20)$$, (select id from dominio.conceptos_escala where nombre = 'Caja de diez')),
  '22023', null, 'un concepto en uso no cambia su %'
);
select lives_ok(
  format($$select public.guardar_concepto_escala(%L, 'Caja grande', 12, 15)$$, (select id from dominio.conceptos_escala where nombre = 'Caja de diez')),
  'un concepto en uso sí cambia su nombre'
);
select throws_ok(
  format($$select public.guardar_concepto_escala(%L, 'mínimo', 12, 15)$$, (select id from dominio.conceptos_escala where nombre = 'Caja grande')),
  '22023', null, 'renombrar a un nombre ya tomado se rechaza'
);
select lives_ok(
  format($$select public.guardar_concepto_escala(%L, 'Caja grande', 12, 15)$$, (select id from dominio.conceptos_escala where nombre = 'Caja grande')),
  'guardar sin cambios es idempotente'
);
select throws_ok(
  $$select public.guardar_concepto_escala('c2000000-0000-0000-0000-000000000001', 'Robado', 5, 5)$$,
  'PT404', null, 'un concepto de otra organización responde como inexistente'
);

-- ============================================================================
-- Eliminar
-- ============================================================================

select throws_ok(
  format($$select public.eliminar_concepto_escala(%L)$$, (select id from dominio.conceptos_escala where nombre = 'Caja grande')),
  '22023', null, 'un concepto en uso no se elimina (CA-PRE-26-2)'
);
select lives_ok(
  format($$select public.eliminar_concepto_escala(%L)$$, (select id from dominio.conceptos_escala where nombre = 'Máximo')),
  'un concepto sin uso se elimina'
);
select throws_ok(
  format($$select public.eliminar_concepto_escala(%L)$$, (select id from dominio.conceptos_escala where nombre = 'Caja grande')),
  '22023', null, 'el rechazo se repite si sigue en uso'
);
select throws_ok(
  $$select public.eliminar_concepto_escala('c2000000-0000-0000-0000-000000000001')$$,
  'PT404', null, 'eliminar uno de otra organización responde como inexistente'
);
select throws_ok(
  $$select public.eliminar_concepto_escala('99999999-9999-9999-9999-999999999999')$$,
  'PT404', null, 'eliminar uno inexistente responde igual'
);

-- ============================================================================
-- Listado
-- ============================================================================

select is(
  (select array_agg(nombre order by unidades, lower(nombre)) from public.listar_conceptos_escala()),
  array['Mínimo', 'Caja grande'], 'el listado devuelve solo los conceptos de la organización, por unidades'
);
select is((select en_uso from public.listar_conceptos_escala() where nombre = 'Caja grande'), 1, 'cuenta los productos que usan el concepto');
select is((select en_uso from public.listar_conceptos_escala() where nombre = 'Mínimo'), 0, 'un concepto sin uso cuenta cero');

-- ============================================================================
-- Eventos de Actividad: conteos, sin nombres
-- ============================================================================

reset role;
select is(
  (select count(*)::int from registro_actividad where tipo = 'concepto_escala.creado'), 3,
  'registra concepto_escala.creado por cada alta (Caja x10, Mínimo y Máximo)'
);
select is((select count(*)::int from registro_actividad where tipo = 'concepto_escala.editado'), 2, 'registra el cambio de datos y el renombrado; no el guardado sin cambios');
select is((select count(*)::int from registro_actividad where tipo = 'concepto_escala.eliminado'), 1, 'registra concepto_escala.eliminado');
select is(
  (select count(*)::int from registro_actividad where tipo like 'concepto_escala.%' and (detalle ilike '%Caja%' or detalle ilike '%Mínimo%' or detalle ilike '%Máximo%')),
  0, 'el detalle de Actividad no lleva nombres de conceptos'
);

-- ============================================================================
-- Unicidad efectiva de unidades por producto (D4; respaldo del disparador)
-- ============================================================================

insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Pack', 5, 3),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Bulto', 50, 20);

insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades) values
  ('a1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', null);
select throws_ok(
  $$insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades)
    values ('a1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 5)$$,
  '23505', null, 'dos escalas del mismo producto con las mismas unidades efectivas (una propia, otra general) se rechazan'
);
select lives_ok(
  $$insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades)
    values ('a1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 60)$$,
  'unidades propias distintas conviven'
);
select throws_ok(
  $$update dominio.producto_escalas set unidades = 5
     where producto_id = 'a1000000-0000-0000-0000-000000000002' and concepto_id = 'c1000000-0000-0000-0000-000000000002'$$,
  '23505', null, 'cambiar unidades propias hacia las de otra escala se rechaza'
);
select throws_ok(
  $$update dominio.conceptos_escala set unidades = 60 where id = 'c1000000-0000-0000-0000-000000000001'$$,
  '23505', null, 'cambiar unidades generales de un concepto que dejaría un producto con unidades repetidas se rechaza'
);
select throws_ok(
  $$insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id)
    values ('a1000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111')$$,
  '23503', null, 'un concepto de otra organización no se puede asignar a un producto (clave foránea compuesta)'
);
select throws_ok(
  $$delete from dominio.conceptos_escala where id = 'c1000000-0000-0000-0000-000000000001'$$,
  '23503', null, 'la clave foránea impide borrar un concepto en uso'
);

-- ============================================================================
-- Permisos por rol
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok($$select public.guardar_concepto_escala(null, 'Sin permiso', 5, 5)$$, '42501', null, 'lectura no crea');
select throws_ok(
  format($$select public.eliminar_concepto_escala(%L)$$, (select id from public.listar_conceptos_escala() where nombre = 'Mínimo')),
  '42501', null, 'lectura no elimina'
);
select is((select count(*)::int from public.listar_conceptos_escala()), 4, 'lectura ve el catálogo de su organización');

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select array_agg(nombre) from public.listar_conceptos_escala()), array['Ajeno'], 'otra organización solo ve lo suyo');

reset role;
set local role anon;
select throws_ok($$select public.listar_conceptos_escala()$$, '42501', null, 'anon no ejecuta el listado');
reset role;

select * from finish();
rollback;
