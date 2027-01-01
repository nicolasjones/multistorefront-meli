-- MSF-1106 (F-CAT-19): «Código web» del producto y helper de rama de categorías.
begin;

select plan(23);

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
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto A', 'A-1', 'USD', 10),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto B', 'B-1', 'USD', 10);

insert into dominio.categorias (id, organizacion_id, nombre, padre_id) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Raíz', null),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Hija', 'c1000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Nieta', 'c1000000-0000-0000-0000-000000000002'),
  ('c1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Otra raíz', null),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Raíz dos', null);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- helper de rama (corre como postgres con la sesión simulada)
select set_config('request.jwt.claims', json_build_object('sub', 'd1000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
select is(
  (select count(*)::int from private.categoria_rama('c1000000-0000-0000-0000-000000000001')),
  3, 'la rama de la raíz incluye raíz, hija y nieta'
);
select is(
  (select count(*)::int from private.categoria_rama('c1000000-0000-0000-0000-000000000002')),
  2, 'la rama de la hija incluye hija y nieta'
);
select is(
  (select count(*)::int from private.categoria_rama('c1000000-0000-0000-0000-000000000004')),
  1, 'una categoría sin hijas devuelve solo ella'
);
select is(
  (select count(*)::int from private.categoria_rama('c2000000-0000-0000-0000-000000000001')),
  0, 'la categoría de otra organización devuelve vacío'
);
select is(
  has_function_privilege('authenticated', 'private.categoria_rama(uuid)', 'execute'),
  false, 'authenticated no ejecuta el helper'
);

-- código web
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', '  WEB-001  '),
  'WEB-001', 'guarda el código web recortado'
);
select is(
  (select codigo_web from public.v_productos_listado where id = 'a1000000-0000-0000-0000-000000000001'),
  'WEB-001', 'el listado expone el código web'
);
select is(
  public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', '   '),
  null, 'vacío se guarda como sin código'
);
select is(
  (select codigo_web from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
  null, 'el producto queda sin código web'
);
select throws_ok(
  $$select public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', repeat('x', 61))$$,
  '22023', null, 'más de 60 caracteres se rechaza'
);
select throws_ok(
  $$select public.guardar_codigo_web('a2000000-0000-0000-0000-000000000001', 'X')$$,
  'PT404', null, 'un producto de otra organización no existe'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', 'X')$$,
  '42501', null, 'consulta no puede editar'
);

reset role;

-- Valor esperado (MSF-1127): no pisa el cambio de otra persona y deja rastro.
create temp table antes_codigo as
  select updated_at, (select count(*)::int from registro_actividad where tipo = 'producto.editado') as eventos
    from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001';
grant select on antes_codigo to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', 'WEB-002', ''),
  'WEB-002', 'con el esperado «sin código» correcto, guarda'
);
select throws_ok(
  $$select public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', 'WEB-003', 'OTRO')$$,
  'PT412', null, 'si el código cambió mientras tanto, no se pisa'
);
select is(
  (select codigo_web from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
  'WEB-002', 'se conserva el código vigente'
);
select is(
  public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', 'WEB-002', 'OTRO'),
  'WEB-002', 'pedir el valor que ya está no es conflicto'
);
reset role;
select ok(
  (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001') > (select updated_at from antes_codigo),
  'el cambio de código web avanza updated_at'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'producto.editado'),
  (select eventos + 1 from antes_codigo), 'y deja un solo evento producto.editado'
);
-- Ficha y alta llaman sin `p_esperado`: no suman un segundo evento al guardado del producto.
create temp table antes_ficha as
  select (select count(*)::int from registro_actividad where tipo = 'producto.editado') as eventos;
grant select on antes_ficha to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.actualizar_producto(id, updated_at, 'Producto A editado', descripcion, sku, compatible_con, moneda, precio_lista, null)
  from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001';
select public.guardar_codigo_web('a1000000-0000-0000-0000-000000000001', 'WEB-004');
reset role;
select is(
  (select count(*)::int from registro_actividad where tipo = 'producto.editado'),
  (select eventos + 1 from antes_ficha), 'guardar la ficha con código web deja un solo producto.editado'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.guardar_codigo_web((public.crear_producto('Alta con código', null, 'ALTA-WEB', '{}', 'USD', 10)).id, 'WEB-005');
reset role;
select is(
  (select count(*)::int from registro_actividad where tipo = 'producto.editado'),
  (select eventos + 1 from antes_ficha), 'el alta con código web no deja producto.editado'
);
select is(
  (select count(*)::int from pg_proc where proname = 'guardar_codigo_web' and pronamespace = 'public'::regnamespace),
  1, 'sin sobrecargas'
);
select is(
  has_function_privilege('anon', 'public.guardar_codigo_web(uuid, text, text)', 'execute'),
  false, 'anon no ejecuta guardar_codigo_web'
);
select throws_ok(
  $$update dominio.productos set codigo_web = repeat('x', 61) where id = 'a1000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'el check de la tabla rechaza más de 60 caracteres'
);

select * from finish();
rollback;
