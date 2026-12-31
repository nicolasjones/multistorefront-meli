-- F-PRE-27 (descuentos por cantidad): seguridad de las escalas de un producto.
-- Cubre: dos organizaciones (producto y concepto ajenos responden igual que «no existe»), rol de solo lectura, `anon` sin ejecución, funciones
-- `private` sin execute para ningún rol de la API, `search_path` fijado, listado sin costo ni margen, idempotencia de guardar y Actividad con
-- conteos y sin el nombre del concepto.
begin;

select plan(28);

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
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto uno', 'SE-1', 'ARS', 1000),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'SE-2', 'ARS', 1000);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 600);
insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'ConceptoReservadoXYZ', 5, 5),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Caja', 10, 10),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 5, 5);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.version() returns text language sql security definer as $$
  select private.version_escalas_producto('a1000000-0000-0000-0000-000000000001')
$$;

-- ============================================================================
-- Privilegios y search_path
-- ============================================================================
select is(
  (select count(*)::int from unnest(array[
      'public.guardar_escalas_producto(uuid, text, jsonb)', 'public.listar_escalas_producto(uuid)',
      'public.guardar_precios_escala(uuid, numeric, numeric, numeric)']) f
    where has_function_privilege('anon', f::regprocedure, 'execute')),
  0, 'anon no ejecuta ninguna RPC de las escalas'
);
select is(
  (select count(*)::int from unnest(array[
      'private.version_escalas_producto(uuid)', 'private.escala_por_cantidad(uuid, integer)', 'private.descuento_escala_aplicable(uuid, integer)',
      'private.neto_escala(uuid, uuid, numeric)', 'private.neto_precio_fijo(uuid, uuid, numeric)',
      'private.evaluar_conversion_escala(uuid, integer, numeric)', 'private.convertir_precio_escala(uuid, integer, numeric, boolean)',
      'private.escalas_no_convertibles()', 'private.precio_final_publico_cantidad(uuid, uuid, integer, uuid)']) f
    cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f::regprocedure, 'execute')),
  0, 'las funciones private de las escalas no tienen execute para anon, authenticated ni service_role'
);
select is(
  (select count(*)::int from unnest(array[
      'public.guardar_escalas_producto(uuid, text, jsonb)', 'public.listar_escalas_producto(uuid)',
      'public.guardar_precios_escala(uuid, numeric, numeric, numeric)', 'private.version_escalas_producto(uuid)',
      'private.escala_por_cantidad(uuid, integer)', 'private.descuento_escala_aplicable(uuid, integer)', 'private.neto_escala(uuid, uuid, numeric)',
      'private.neto_precio_fijo(uuid, uuid, numeric)', 'private.evaluar_conversion_escala(uuid, integer, numeric)',
      'private.convertir_precio_escala(uuid, integer, numeric, boolean)', 'private.escalas_no_convertibles()',
      'private.precio_final_publico_cantidad(uuid, uuid, integer, uuid)']) f
    join pg_proc p on p.oid = f::regprocedure
   where p.prosecdef and not coalesce(p.proconfig @> array['search_path=""'], false)),
  0, 'toda función security definer de las escalas fija search_path vacío'
);

-- ============================================================================
-- Aislamiento: lo ajeno responde igual que lo inexistente
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select e ->> 'concepto_id' from jsonb_array_elements((public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas')) e limit 1),
  null, 'sin escalas guardadas el listado viene vacío'
);
select throws_ok(
  $$select public.listar_escalas_producto('a2000000-0000-0000-0000-000000000001')$$,
  'PT404', 'El producto no existe', 'listar: un producto de otra organización responde 404'
);
select throws_ok(
  $$select public.listar_escalas_producto('ffffffff-0000-0000-0000-000000000000')$$,
  'PT404', 'El producto no existe', 'listar: uno inexistente responde exactamente igual'
);
select throws_ok(
  format($f$select public.guardar_escalas_producto('a2000000-0000-0000-0000-000000000001', %L, '[]'::jsonb)$f$, 'x'),
  'PT404', 'El producto no existe', 'guardar: un producto ajeno responde 404'
);
select throws_ok(
  format($f$select public.guardar_escalas_producto('ffffffff-0000-0000-0000-000000000000', %L, '[]'::jsonb)$f$, 'x'),
  'PT404', 'El producto no existe', 'guardar: uno inexistente responde igual'
);
select throws_ok(
  format($f$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[{"concepto_id":"c2000000-0000-0000-0000-000000000001"}]'::jsonb)$f$, (select pg_temp.version())),
  'PT404', 'El concepto no existe', 'guardar: un concepto de otra organización responde 404'
);
select throws_ok(
  format($f$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[{"concepto_id":"ffffffff-0000-0000-0000-000000000000"}]'::jsonb)$f$, (select pg_temp.version())),
  'PT404', 'El concepto no existe', 'guardar: un concepto inexistente responde igual'
);
select throws_ok(
  format($f$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[{"concepto_id":"no-es-uuid"}]'::jsonb)$f$, (select pg_temp.version())),
  'PT404', 'El concepto no existe', 'guardar: un concepto que ni es un uuid no filtra el error de conversión'
);
select is(
  (select count(*)::int from dominio.producto_escalas where organizacion_id = '22222222-2222-2222-2222-222222222222'),
  0, 'ninguno de los intentos dejó escalas en la otra organización'
);

-- ============================================================================
-- Guardado, idempotencia y Actividad
-- ============================================================================
select lives_ok(
  format($f$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L,
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000001","descuento_pct":7},{"concepto_id":"c1000000-0000-0000-0000-000000000002"}]'::jsonb)$f$, (select pg_temp.version())),
  'el administrador guarda dos escalas'
);
select lives_ok(
  format($f$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L,
    '[{"concepto_id":"c1000000-0000-0000-0000-000000000001","descuento_pct":7},{"concepto_id":"c1000000-0000-0000-0000-000000000002"}]'::jsonb)$f$, (select pg_temp.version())),
  'guardar otra vez lo mismo con la versión vigente es un éxito sin cambios'
);
reset role;
select is((select count(*)::int from public.registro_actividad where tipo = 'producto_escalas.guardado'), 1, 'repetir el guardado no deja un segundo evento');
select is(
  (select detalle from public.registro_actividad where tipo = 'producto_escalas.guardado'),
  'Guardó las escalas de un producto (2 escalas, 1 con valores propios)', 'el evento lleva conteos'
);
select is(
  (select count(*)::int from public.registro_actividad where detalle ilike '%ConceptoReservadoXYZ%' or detalle ilike '%Producto uno%'),
  0, 'la Actividad no nombra ni el concepto ni el producto'
);

-- ============================================================================
-- El listado no trae costo ni margen
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select array_agg(k order by k) from (select distinct jsonb_object_keys(e) k from jsonb_array_elements(public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001') -> 'escalas') e) t),
  array['concepto', 'concepto_id', 'descuento_general', 'descuento_pct', 'descuento_propio', 'unidades', 'unidades_general', 'unidades_propias'],
  'cada escala del listado trae solo concepto, unidades y descuento'
);
select is(
  (select array_agg(k order by k) from jsonb_object_keys(public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001')) k),
  array['escalas', 'version'], 'y la respuesta es solo la versión y las escalas (sin costo, margen ni precios)'
);
select ok(
  position('600' in public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001')::text) = 0,
  'el costo del producto no aparece en el listado'
);

-- ============================================================================
-- Solo lectura y otra organización
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select lives_ok($$select public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001')$$, 'consulta (lectura) puede listar las escalas');
select throws_ok(
  format($f$select public.guardar_escalas_producto('a1000000-0000-0000-0000-000000000001', %L, '[]'::jsonb)$f$, (select pg_temp.version())),
  '42501', null, 'consulta (lectura) no puede guardar escalas'
);
select throws_ok($$select public.guardar_precios_escala('a1000000-0000-0000-0000-000000000001', 900, null, null)$$, '42501', null, 'consulta no convierte precios fijos');
select is((select count(*)::int from dominio.producto_escalas), 2, 'y las escalas siguen intactas');
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from dominio.producto_escalas), 0, 'la otra organización no ve las escalas de la primera');
select throws_ok(
  $$select public.listar_escalas_producto('a1000000-0000-0000-0000-000000000001')$$,
  'PT404', 'El producto no existe', 'ni las lista por la RPC'
);

-- ============================================================================
-- Borrar una organización con escalas no lo traba el `restrict` del concepto
-- ============================================================================
reset role;
insert into organizaciones (id, nombre) values ('33333333-3333-3333-3333-333333333333', 'Organización Tres');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a3000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Producto tres', 'SE-3', 'ARS', 1000);
insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c3000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Caja', 10, 10);
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id) values
  ('a3000000-0000-0000-0000-000000000001', 'c3000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333');
select lives_ok(
  $$delete from public.organizaciones where id = '33333333-3333-3333-3333-333333333333'$$,
  'borrar una organización con conceptos en uso por sus productos no choca con el restrict del concepto'
);
select is(
  (select count(*)::int from dominio.producto_escalas where organizacion_id = '33333333-3333-3333-3333-333333333333')
  + (select count(*)::int from dominio.conceptos_escala where organizacion_id = '33333333-3333-3333-3333-333333333333'),
  0, 'y se van las escalas y los conceptos junto con la organización'
);

select * from finish();
rollback;
