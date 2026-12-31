-- MSF-1088 (F-PRE-30, épica MSF-1087): «Descuento máximo» por producto.
-- Cubre la columna y su check, `private.descuento_con_tope`, las RPC de alta y edición (una sola sobrecarga, 42501, p_cambiar,
-- vacío vs 0), RLS, `anon` y sesiones sin organización, el catálogo (el máximo no se publica) y `updated_at`/`producto.editado`.
begin;

select plan(54);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d3000000-0000-0000-0000-000000000001', 'sin-organizacion@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta');

insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista, updated_at, descuento_maximo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Con máximo 15', 'P-15', 100, '2026-01-01 10:00:00+00', 15),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Con máximo 0', 'P-0', 100, '2026-01-01 10:00:00+00', 0),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Sin máximo', 'P-N', 100, '2026-01-01 10:00:00+00', null),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno con máximo 5', 'P-A', 100, '2026-01-01 10:00:00+00', 5);

insert into dominio.producto_precios_escala (producto_id, organizacion_id, escala, precio) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'x5', 90);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.actualizar_directo() returns bigint language plpgsql as $$
declare n bigint;
begin
  update dominio.productos set descuento_maximo = 1 where id = 'a1000000-0000-0000-0000-000000000001';
  get diagnostics n = row_count;
  return n;
end $$;

-- ============================================================================
-- Columna y check (SC-002)
-- ============================================================================
select col_type_is('dominio', 'productos', 'descuento_maximo', 'numeric(5,2)', 'la columna es numeric(5,2)');
select col_is_null('dominio', 'productos', 'descuento_maximo', 'la columna admite nulo (sin máximo)');
select throws_ok(
  $$update dominio.productos set descuento_maximo = 101 where id = 'a1000000-0000-0000-0000-000000000003'$$,
  '23514', null, 'el check rechaza más de 100'
);
select throws_ok(
  $$update dominio.productos set descuento_maximo = -1 where id = 'a1000000-0000-0000-0000-000000000003'$$,
  '23514', null, 'el check rechaza negativos'
);
select lives_ok(
  $$update dominio.productos set descuento_maximo = 100 where id = 'a1000000-0000-0000-0000-000000000003'$$,
  'el check admite 100'
);
select lives_ok(
  $$update dominio.productos set descuento_maximo = null where id = 'a1000000-0000-0000-0000-000000000003'$$,
  'el check admite nulo'
);

-- ============================================================================
-- private.descuento_con_tope (SC-003)
-- ============================================================================
select is(private.descuento_con_tope('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 20), 15::numeric, '20 % con máximo 15 % → 15 %');
select is(private.descuento_con_tope('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10), 10::numeric, '10 % con máximo 15 % → 10 %');
select is(private.descuento_con_tope('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 30), 0::numeric, 'máximo 0 % → 0 % sea cual sea el descuento');
select is(private.descuento_con_tope('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 30), 30::numeric, 'sin máximo → el descuento sin tocar');
select is(private.descuento_con_tope('a2000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 30), 30::numeric, 'producto de otra organización → sin cambios');
select is(private.descuento_con_tope('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 30), 5::numeric, 'la organización dueña sí ve su tope');
select is(private.descuento_con_tope('a9000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 30), 30::numeric, 'producto inexistente → sin cambios');
select is(private.descuento_con_tope(null, '11111111-1111-1111-1111-111111111111', 30), 30::numeric, 'producto nulo → sin cambios');
select is(private.descuento_con_tope('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', null), null::numeric, 'descuento nulo → nulo');

-- La función es definer con search_path vacío: no depende del rol ni de RLS de quien la llame (el máximo no se lee con el rol invocador).
select is(
  (select p.prosecdef and p.proconfig @> array['search_path=""'] from pg_proc p where p.oid = 'private.descuento_con_tope(uuid, uuid, numeric)'::regprocedure),
  true, 'descuento_con_tope es security definer con search_path vacío'
);

select is(has_function_privilege('authenticated', 'private.descuento_con_tope(uuid, uuid, numeric)', 'execute'), false, 'authenticated no ejecuta la función de tope');
select is(has_function_privilege('anon', 'private.descuento_con_tope(uuid, uuid, numeric)', 'execute'), false, 'anon no ejecuta la función de tope');
select is(has_function_privilege('service_role', 'private.descuento_con_tope(uuid, uuid, numeric)', 'execute'), true, 'service_role sí la ejecuta');

-- ============================================================================
-- RPC: una sola sobrecarga y grants (FR-002)
-- ============================================================================
select is((select count(*)::int from pg_proc where proname = 'actualizar_producto' and pronamespace = 'public'::regnamespace), 1, 'una sola sobrecarga de actualizar_producto');
select is((select count(*)::int from pg_proc where proname = 'crear_producto' and pronamespace = 'public'::regnamespace), 1, 'una sola sobrecarga de crear_producto');
select is(
  (select count(*)::int from pg_proc p where p.proname in ('crear_producto', 'actualizar_producto') and p.pronamespace = 'public'::regnamespace
     and has_function_privilege('anon', p.oid, 'execute')),
  0, 'anon no ejecuta ninguna de las dos RPC'
);

-- ============================================================================
-- Edición como administrador
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  (select descuento_maximo from public.actualizar_producto(
     p_id => 'a1000000-0000-0000-0000-000000000003',
     p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
     p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
     p_descuento_maximo => 15, p_cambiar_descuento_maximo => true)),
  15::numeric, 'guarda 15'
);
select is(
  (select descuento_maximo from public.actualizar_producto(
     p_id => 'a1000000-0000-0000-0000-000000000003',
     p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
     p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
     p_descuento_maximo => 50, p_cambiar_descuento_maximo => false)),
  15::numeric, 'con p_cambiar = false el valor enviado se ignora'
);
select is(
  (select descuento_maximo from public.actualizar_producto(
     p_id => 'a1000000-0000-0000-0000-000000000003',
     p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
     p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100)),
  15::numeric, 'llamar sin los parámetros nuevos no cambia el valor'
);
select is(
  (select descuento_maximo from public.actualizar_producto(
     p_id => 'a1000000-0000-0000-0000-000000000003',
     p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
     p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
     p_descuento_maximo => 0, p_cambiar_descuento_maximo => true)),
  0::numeric, 'guarda 0 (no admite descuento)'
);
select is(
  (select descuento_maximo is null from public.actualizar_producto(
     p_id => 'a1000000-0000-0000-0000-000000000003',
     p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
     p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
     p_descuento_maximo => null, p_cambiar_descuento_maximo => true)),
  true, 'vaciar con p_cambiar = true deja nulo (no 0)'
);
select throws_ok(
  $$select public.actualizar_producto(
      p_id => 'a1000000-0000-0000-0000-000000000003',
      p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
      p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
      p_descuento_maximo => 101, p_cambiar_descuento_maximo => true)$$,
  '22023', null, 'el servidor rechaza 101'
);
select throws_ok(
  $$select public.actualizar_producto(
      p_id => 'a1000000-0000-0000-0000-000000000003',
      p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
      p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
      p_descuento_maximo => 10.123, p_cambiar_descuento_maximo => true)$$,
  '22023', null, 'el servidor rechaza más de 2 decimales'
);
select throws_ok(
  $$select public.actualizar_producto(
      p_id => 'a1000000-0000-0000-0000-000000000003',
      p_actualizado_en => '2020-01-01 00:00:00+00',
      p_nombre => 'Sin máximo', p_descripcion => null, p_sku => 'P-N', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
      p_descuento_maximo => 7, p_cambiar_descuento_maximo => true)$$,
  'PT412', null, 'el bloqueo optimista sigue rigiendo (conflicto)'
);
select is((select descuento_maximo from public.crear_producto(
  p_nombre => 'Alta con máximo', p_descripcion => null, p_sku => 'ALTA-1', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 10,
  p_descuento_maximo => 12.5)), 12.5::numeric, 'el alta escribe el máximo');
select throws_ok(
  $$select public.crear_producto(p_nombre => 'Mal', p_descripcion => null, p_sku => 'ALTA-2', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 10, p_descuento_maximo => -1)$$,
  '22023', null, 'el alta rechaza un máximo fuera de rango'
);

-- ============================================================================
-- updated_at y producto.editado al cambiar solo el máximo (SC-008)
-- ============================================================================
reset role;
create temp table antes as
  select updated_at, (select count(*)::int from registro_actividad where tipo = 'producto.editado') as eventos
    from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001';
grant select on antes to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.actualizar_producto(
      p_id => 'a1000000-0000-0000-0000-000000000001',
      p_actualizado_en => (select updated_at from antes),
      p_nombre => 'Con máximo 15', p_descripcion => null, p_sku => 'P-15', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
      p_descuento_maximo => 20, p_cambiar_descuento_maximo => true)$$,
  'cambia solo el máximo'
);
select isnt((select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'), (select updated_at from antes), 'cambiar solo el máximo mueve updated_at');
select is(
  (select count(*)::int from registro_actividad where tipo = 'producto.editado') - (select eventos from antes),
  1, 'cambiar solo el máximo deja un producto.editado'
);

-- Regresión de precios (SC-006): el máximo no toca ningún precio (ni lista ni escala).
reset role;
select is(
  (select precio from dominio.producto_precios_escala where producto_id = 'a1000000-0000-0000-0000-000000000001' and escala = 'x5'),
  90::numeric, 'el precio de la escala x5 no cambia al fijar el máximo'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select precio_lista from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
  100::numeric, 'el precio de lista no cambia al fijar el máximo'
);

-- ============================================================================
-- Sin edición: consulta (solo lectura), sin organización y anon (SC-004)
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is((select descuento_maximo from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'), 20::numeric, 'quien solo lee ve el valor');
select throws_ok(
  $$select public.actualizar_producto(
      p_id => 'a1000000-0000-0000-0000-000000000001',
      p_actualizado_en => (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
      p_nombre => 'Con máximo 15', p_descripcion => null, p_sku => 'P-15', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 100,
      p_descuento_maximo => 1, p_cambiar_descuento_maximo => true)$$,
  '42501', null, 'sin edición, actualizar_producto da 42501'
);
select throws_ok(
  $$select public.crear_producto(p_nombre => 'X', p_descripcion => null, p_sku => 'X-1', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 1, p_descuento_maximo => 1)$$,
  '42501', null, 'sin edición, crear_producto da 42501'
);
select is(pg_temp.actualizar_directo(), 0::bigint, 'update directo sin edición: 0 filas afectadas');
select is((select descuento_maximo from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'), 20::numeric, 'el valor sigue intacto');

select pg_temp.como('d3000000-0000-0000-0000-000000000001');
-- Una cuenta web de la tienda no pertenece a la organización ni tiene la sección productos: se comporta como esta sesión.
select is((select count(*)::int from dominio.productos), 0, 'una sesión sin organización ni sección productos (como una cuenta web) no lee productos');
select is((select count(*)::int from dominio.productos where descuento_maximo is not null), 0, 'tampoco lee el máximo por consulta directa');
select throws_ok(
  $$select public.crear_producto(p_nombre => 'X', p_descripcion => null, p_sku => 'X-2', p_compatible_con => '{}', p_moneda => 'USD', p_precio_lista => 1, p_descuento_maximo => 1)$$,
  '42501', null, 'una sesión sin organización no puede escribir por RPC'
);

reset role;
select is(has_column_privilege('anon', 'dominio.productos', 'descuento_maximo', 'select'), false, 'anon no lee la columna');
select is(has_column_privilege('anon', 'dominio.productos', 'descuento_maximo', 'update'), false, 'anon no escribe la columna');

-- Exportación total (SC-008): la columna exporta con la organización.
select is(
  (select count(*)::int from private.conjuntos_exportacion_total() c
    where c.esquema = 'dominio' and c.tabla = 'productos' and 'descuento_maximo' = any (c.columnas)),
  1, 'la exportación total incluye descuento_maximo'
);

-- ============================================================================
-- Catálogo: el máximo no se publica (SC-005)
-- ============================================================================
select is(
  (select count(*)::int from pg_proc p where p.pronamespace in ('publico'::regnamespace) and p.prosrc ilike '%descuento\_maximo%'),
  0, 'ninguna función de publico referencia descuento_maximo'
);
select is(
  (select count(*)::int from pg_proc p where p.pronamespace = 'public'::regnamespace and p.prosrc ilike '%descuento\_maximo%'
      and p.proname not in ('crear_producto', 'actualizar_producto') and has_function_privilege('anon', p.oid, 'execute')),
  0, 'ninguna RPC de public ejecutable por anon referencia descuento_maximo'
);
select is(
  (select count(*)::int from pg_proc p where p.pronamespace in ('public'::regnamespace, 'publico'::regnamespace)
      and p.prorettype = 'dominio.productos'::regtype and has_function_privilege('anon', p.oid, 'execute')),
  0, 'ninguna función ejecutable por anon devuelve la fila completa de productos'
);
select is(
  (select count(*)::int from pg_class c where c.relkind in ('v', 'm') and c.relnamespace in ('public'::regnamespace, 'publico'::regnamespace)
      and pg_get_viewdef(c.oid) ilike '%descuento\_maximo%'),
  0, 'ninguna vista de public o publico referencia descuento_maximo'
);
select is(has_table_privilege('anon', 'dominio.productos', 'select'), false, 'anon no tiene select sobre dominio.productos');
select is(has_table_privilege('anon', 'dominio.productos', 'insert'), false, 'anon no inserta en dominio.productos');

select * from finish();
rollback;
