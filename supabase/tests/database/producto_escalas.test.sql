-- F-PRE-27 (descuentos por cantidad): escalas de un producto y snapshot de la línea.
-- Cubre: listar (vacío, efectivas, propias vs generales, versión), guardar (valores propios, vuelta al general, concepto repetido,
-- tope de 50, unidades inválidas, % inválido, unidades efectivas repetidas con rechazo entero, intercambio de unidades),
-- versión (40001 con la vieja, éxito sin cambios con el mismo contenido y la vigente), aislamiento, permisos, `anon`, eventos de
-- Actividad con conteos y las columnas de snapshot de la línea de venta.
begin;

select plan(56);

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

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto uno', 'PE-1', 'ARS', 1000),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'PE-2', 'ARS', 1000);

insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Pack', 5, 5),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Caja', 10, 10),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Bulto', 50, 20),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 5, 5);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Versión vigente del producto uno (la lee la función privada, como lo hace la RPC).
create function pg_temp.version() returns text language sql security definer as $$
  select private.version_escalas_producto('a1000000-0000-0000-0000-000000000001')
$$;

-- ============================================================================
-- Privilegios, columnas y eventos
-- ============================================================================

select ok(
  not has_function_privilege('anon', 'public.guardar_escalas_producto(uuid, text, jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.guardar_escalas_producto(uuid, text, jsonb)', 'execute'),
  'guardar_escalas_producto: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.listar_escalas_producto(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.listar_escalas_producto(uuid)', 'execute'),
  'listar_escalas_producto: authenticated sí, anon no'
);
select is(
  has_function_privilege('authenticated', 'private.version_escalas_producto(uuid)', 'execute'),
  false, 'la versión es privada: authenticated no la ejecuta'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('guardar_escalas_producto', 'listar_escalas_producto')
      and p.prosecdef and p.proconfig @> array['search_path=""']),
  2, 'las RPC son security definer con search_path vacío'
);
select is(
  (select count(*)::int from public.tipos_evento_actividad
    where tipo in ('producto_escalas.guardado', 'producto_escalas.conversion_resumen') and not sensible),
  2, 'los eventos de las escalas están en el catálogo y no son sensibles'
);
select has_column('dominio', 'comprobantes_venta_lineas', 'escala_concepto', 'la línea guarda el concepto aplicado');
select has_column('dominio', 'comprobantes_venta_lineas', 'escala_unidades', 'la línea guarda las unidades aplicadas');
select has_column('dominio', 'comprobantes_venta_lineas', 'escala_descuento_pct', 'la línea guarda el % aplicado');
select is(
  (select count(*)::int from pg_constraint
    where conrelid = 'dominio.comprobantes_venta_lineas'::regclass and contype = 'c'
      and conname in ('comprobantes_venta_lineas_escala_concepto_largo', 'comprobantes_venta_lineas_escala_unidades_rango', 'comprobantes_venta_lineas_escala_descuento_rango')),
  3, 'las columnas de snapshot tienen su check'
);

-- ============================================================================
-- Listar
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas', '[]'::jsonb,
  'un producto sin escalas devuelve una lista vacía'
);
select is(
  public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') ->> 'version', md5(''),
  'el conjunto vacío tiene la versión fija'
);

-- ============================================================================
-- Guardar
-- ============================================================================

select lives_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$,
    md5(''),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000002","unidades":null,"descuento_pct":null},
      {"concepto_id":"c1000000-0000-0000-0000-000000000001","unidades":6,"descuento_pct":18}]'),
  'guarda dos escalas: una general (Caja) y una con valores propios (Pack 6 u., 18 %)'
);
select is(
  (select jsonb_agg(e -> 'concepto' order by ordinality) from jsonb_array_elements(public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas') with ordinality as t(e, ordinality)),
  '["Pack", "Caja"]'::jsonb, 'las escalas salen ordenadas por unidades efectivas (6 y 10)'
);
select is(
  (public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas' -> 0 ->> 'unidades')::int, 6,
  'Pack rige con sus unidades propias'
);
select is(
  (public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas' -> 0 ->> 'descuento_pct')::numeric, 18::numeric,
  'Pack rige con su % propio (CA-PRE-27-2)'
);
select is(
  (public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas' -> 0 ->> 'unidades_general')::int, 5,
  'la lista también trae el general'
);
select is(
  (public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas' -> 1 ->> 'descuento_pct')::numeric, 10::numeric,
  'Caja rige con el % general (CA-PRE-26-1)'
);
select is(
  public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas' -> 1 -> 'unidades_propias', 'null'::jsonb,
  'Caja no tiene unidades propias'
);
select is(
  public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') ->> 'version', pg_temp.version(),
  'la versión que devuelve la lista es la vigente'
);

-- Vuelta al general (CA-PRE-27-3): se borran los valores propios y se guarda.
select lives_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$,
    pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000002"},{"concepto_id":"c1000000-0000-0000-0000-000000000001"}]'),
  'quitar los valores propios y guardar vuelve al general'
);
select is(
  (public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas' -> 0 ->> 'unidades')::int, 5,
  'Pack vuelve a sus unidades generales'
);
select is(
  (select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000001' and unidades is null and descuento_pct is null),
  2, 'las dos escalas quedan sin valores propios'
);

-- Versión: la vieja da 40001 y no cambia nada; el mismo contenido con la vigente es éxito sin cambios.
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[]'::jsonb)$$, md5('')),
  '40001', null, 'guardar con una versión vieja responde 40001 (otra edición cambió el conjunto)'
);
select is(
  (select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  2, 'el conflicto no escribió nada'
);
select is(
  public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000001"},{"concepto_id":"c1000000-0000-0000-0000-000000000002"}]'::jsonb),
  pg_temp.version(), 'el mismo contenido con la versión vigente es éxito y devuelve la misma versión'
);
reset role;
select is(
  (select count(*)::int from registro_actividad where tipo = 'producto_escalas.guardado'),
  2, 'solo los dos guardados con cambios dejaron evento; el idempotente no'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'producto_escalas.guardado' and (detalle ilike '%Pack%' or detalle ilike '%Caja%' or detalle ilike '%Producto uno%')),
  0, 'el detalle de Actividad lleva solo conteos'
);
select is(
  (select array_agg(detalle order by detalle) from registro_actividad where tipo = 'producto_escalas.guardado'),
  array['Guardó las escalas de un producto (2 escalas, 0 con valores propios)', 'Guardó las escalas de un producto (2 escalas, 1 con valores propios)'],
  'cada evento lleva el conteo de escalas y de valores propios'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- Otra persona cambia el general: la versión cambia aunque las filas no.
reset role;
update dominio.conceptos_escala set descuento_pct = 12 where id = 'c1000000-0000-0000-0000-000000000002';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select isnt(
  public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') ->> 'version',
  md5(''), 'la versión es de un conjunto no vacío'
);

-- ============================================================================
-- Validaciones
-- ============================================================================

select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000003"},{"concepto_id":"c1000000-0000-0000-0000-000000000003"}]'),
  '22023', null, 'un concepto repetido en el conjunto se rechaza (RF-PRE-27-1)'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000003","unidades":1}]'),
  '22023', null, 'una unidad propia se rechaza'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000003","unidades":100001}]'),
  '22023', null, 'más de 100000 unidades propias se rechazan'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000003","descuento_pct":100}]'),
  '22023', null, 'un % propio de 100 se rechaza'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000003","descuento_pct":-1}]'),
  '22023', null, 'un % propio negativo se rechaza'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000003","descuento_pct":1.0000000001}]'),
  '22023', null, 'más de 9 decimales en el % propio se rechazan'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(), '[{"unidades":8}]'),
  '22023', null, 'una escala sin concepto se rechaza'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '{}'::jsonb)$$, pg_temp.version()),
  '22023', null, 'lo que no es una lista se rechaza'
);
select throws_ok(
  $$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', null, '[]'::jsonb)$$,
  '22023', null, 'la versión es obligatoria'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    (select jsonb_agg(jsonb_build_object('concepto_id', 'c1000000-0000-0000-0000-000000000003', 'unidades', 1000 + g))::text from generate_series(1, 51) g)),
  '22023', null, 'más de 50 escalas se rechazan (RF-DQ-8)'
);

-- Unidades efectivas repetidas: Pack (general 5) y Bulto con 5 propias.
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000001"},{"concepto_id":"c1000000-0000-0000-0000-000000000003","unidades":5}]'),
  '23505', null, 'dos escalas con las mismas unidades efectivas se rechazan (CA-PRE-27-4)'
);
select is(
  (select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  2, 'el rechazo no escribió nada: sigue habiendo las dos escalas de antes'
);

-- Intercambio de unidades entre dos escalas: no choca a mitad de camino.
select lives_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000001","unidades":10},{"concepto_id":"c1000000-0000-0000-0000-000000000002","unidades":5}]'),
  'intercambiar las unidades de dos escalas funciona'
);
select is(
  (select array_agg(unidades order by concepto_id) from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  array[10, 5], 'el intercambio quedó guardado'
);

-- Concepto o producto ajeno: mismo error que inexistente.
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"c2000000-0000-0000-0000-000000000001"}]'),
  'PT404', null, 'un concepto de otra organización responde como inexistente'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, %L::jsonb)$$, pg_temp.version(),
    '[{"concepto_id":"99999999-9999-9999-9999-999999999999"}]'),
  'PT404', null, 'un concepto inexistente responde igual'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a2000000-0000-0000-0000-000000000001', %L, '[]'::jsonb)$$, md5('')),
  'PT404', null, 'un producto de otra organización responde como inexistente'
);
select throws_ok(
  $$select public.listar_escalas_producto('a2000000-0000-0000-0000-000000000001')$$,
  'PT404', null, 'listar el producto de otra organización responde como inexistente'
);

-- ============================================================================
-- Vaciar y permisos
-- ============================================================================

select lives_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[]'::jsonb)$$, pg_temp.version()),
  'guardar una lista vacía quita todas las escalas'
);
select is(
  (select count(*)::int from dominio.producto_escalas where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  0, 'el producto queda sin escalas'
);
select is(
  public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') ->> 'version', md5(''),
  'vacío vuelve a la versión fija'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[]'::jsonb)$$, md5('')),
  '42501', null, 'lectura no guarda escalas (CA-DQ-5)'
);
select lives_ok(
  $$select public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001')$$,
  'lectura sí lista las escalas'
);

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001')$$,
  'PT404', null, 'otra organización no lista las escalas del producto'
);
select throws_ok(
  format($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[]'::jsonb)$$, md5('')),
  'PT404', null, 'otra organización no guarda escalas en el producto'
);

reset role;
set local role anon;
select throws_ok($$select public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001')$$, '42501', null, 'anon no lista');
select throws_ok($$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', 'x', '[]'::jsonb)$$, '42501', null, 'anon no guarda');
reset role;

select * from finish();
rollback;
