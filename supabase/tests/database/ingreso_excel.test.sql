-- F-STK-22 (MSF-1105, épica MSF-1101): `public.resolver_skus_ingreso`, la resolución de SKU del ingreso por Excel.
-- Cubre las filas reconocidas, los motivos de rechazo (SKU vacío, repetido, inexistente, producto inactivo, cantidad inválida),
-- los espacios y las mayúsculas del SKU, el orden y el número de fila, el tope de 500 filas y el tipo de `jsonb` en el
-- servidor, los tipos y el largo de `sku` (hasta 100) y `cantidad` (hasta 20) (22023), un SKU de otra organización, que no toca stock, los permisos y `anon`.
begin;

select no_plan();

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

insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto Uno', 'P-1', 50, true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Producto Dos', 'P-2', 40, true),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Producto Inactivo', 'P-OFF', 30, false),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Producto Numérico', '00123', 20, true),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto Org Dos', 'P-2O', 20, true);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.como_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
end $$;

create temp table res (r jsonb);
grant all on res to public;

-- Stock total antes de resolver: la RPC no mueve nada.
create temp table stock_antes as
  select coalesce(sum(cantidad), 0)::int as total from dominio.existencias;
grant select on stock_antes to public;

-- ============================================================================
-- Privilegios
-- ============================================================================

select ok(
  not has_function_privilege('anon', 'public.resolver_skus_ingreso(jsonb)', 'execute'),
  'anon no ejecuta resolver_skus_ingreso'
);
select ok(
  has_function_privilege('authenticated', 'public.resolver_skus_ingreso(jsonb)', 'execute'),
  'authenticated ejecuta resolver_skus_ingreso'
);
select is(
  (select prosecdef from pg_proc where oid = 'public.resolver_skus_ingreso(jsonb)'::regprocedure),
  true, 'resolver_skus_ingreso es security definer'
);
select ok(
  exists (
    select 1 from pg_proc p, unnest(p.proconfig) c
     where p.oid = 'public.resolver_skus_ingreso(jsonb)'::regprocedure and c like 'search\_path=%'
  ),
  'resolver_skus_ingreso fija el search_path'
);

-- ============================================================================
-- Filas reconocidas y motivos
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

insert into res
  select public.resolver_skus_ingreso($$[
    {"fila": 2, "sku": "P-1", "cantidad": "30"},
    {"fila": 3, "sku": "  p-2  ", "cantidad": 15},
    {"fila": 4, "sku": "9999x", "cantidad": "5"},
    {"fila": 5, "sku": "P-1", "cantidad": "7"},
    {"fila": 6, "sku": "P-OFF", "cantidad": "1"},
    {"fila": 7, "sku": "", "cantidad": "1"},
    {"fila": 8, "sku": "00123", "cantidad": "abc"},
    {"fila": 9, "sku": "P-2O", "cantidad": "1"},
    {"fila": 10, "sku": "123", "cantidad": "2"}
  ]$$) as r;

select is(jsonb_array_length((select r -> 'validas' from res)), 2, 'dos filas reconocidas (CA-STK-22-1)');
select is(
  (select r -> 'validas' -> 0 from res),
  jsonb_build_object('fila', 2, 'producto_id', 'a1000000-0000-0000-0000-000000000001', 'sku', 'P-1', 'nombre', 'Producto Uno', 'cantidad', 30),
  'la primera fila válida trae producto, SKU del catálogo y cantidad'
);
select is(
  (select r -> 'validas' -> 1 from res),
  jsonb_build_object('fila', 3, 'producto_id', 'a1000000-0000-0000-0000-000000000002', 'sku', 'P-2', 'nombre', 'Producto Dos', 'cantidad', 15),
  'el SKU con espacios y otra capitalización se reconoce; la cantidad numérica también'
);
select is(
  (select r -> 'rechazadas' from res),
  '[
    {"fila": 4, "sku": "9999x", "motivo": "SKU no existe"},
    {"fila": 5, "sku": "P-1", "motivo": "SKU repetido"},
    {"fila": 6, "sku": "P-OFF", "motivo": "Producto inactivo"},
    {"fila": 7, "sku": "", "motivo": "SKU vacío"},
    {"fila": 8, "sku": "00123", "motivo": "Cantidad inválida"},
    {"fila": 9, "sku": "P-2O", "motivo": "SKU no existe"},
    {"fila": 10, "sku": "123", "motivo": "SKU no existe"}
  ]'::jsonb,
  'las rechazadas salen en el orden de la planilla con su motivo; un SKU de otra organización no resuelve'
);

select is(
  (select r -> 'rechazadas' from (select public.resolver_skus_ingreso('[{"fila": 2, "sku": "P-1", "cantidad": "1"}, {"fila": 3, "sku": "p-1", "cantidad": "1"}]'::jsonb) as r) t),
  '[{"fila": 3, "sku": "p-1", "motivo": "SKU repetido"}]'::jsonb,
  'el SKU repetido (sin distinguir mayúsculas) se informa desde la segunda aparición (CA-STK-22-2)'
);

-- Cantidades: entero de 1 a 999.999.
select is(
  (select jsonb_agg(x ->> 'motivo' order by (x ->> 'fila')::int) from jsonb_array_elements(
    (public.resolver_skus_ingreso($$[
      {"fila": 1, "sku": "P-1", "cantidad": "0"},
      {"fila": 2, "sku": "P-2", "cantidad": "-3"},
      {"fila": 3, "sku": "00123", "cantidad": "1000000"},
      {"fila": 4, "sku": "P-OFF", "cantidad": "2.5"},
      {"fila": 5, "sku": "9999x", "cantidad": ""}
    ]$$)) -> 'rechazadas') x),
  '["Cantidad inválida", "Cantidad inválida", "Cantidad inválida", "Producto inactivo", "SKU no existe"]'::jsonb,
  'cantidad 0, negativa o de más de 999.999 es inválida; el motivo del SKU tiene precedencia'
);
select is(
  (public.resolver_skus_ingreso('[{"fila": 1, "sku": "P-1", "cantidad": 999999}, {"fila": 2, "sku": "P-2", "cantidad": "000012"}]'::jsonb)
     -> 'validas' -> 1 ->> 'cantidad')::int,
  12, 'el tope de 999.999 entra y una cantidad con ceros a la izquierda se lee como entero'
);
select is(
  public.resolver_skus_ingreso('[{"fila": 2, "sku": "P-1", "cantidad": "1.5"}, {"fila": 3, "sku": "P-2"}, {"fila": 4, "sku": "P-OFF", "cantidad": null}]'::jsonb) -> 'validas',
  '[]'::jsonb, 'cantidad decimal, ausente o nula no es válida'
);

-- El SKU se compara como texto recortado: un SKU numérico con ceros a la izquierda no se confunde con otro.
select is(
  (public.resolver_skus_ingreso('[{"fila": 2, "sku": " 00123 ", "cantidad": "4"}]'::jsonb) -> 'validas' -> 0 ->> 'nombre'),
  'Producto Numérico', 'un SKU numérico con ceros a la izquierda se reconoce por su texto'
);

-- Sin número de fila se usa la posición.
select is(
  public.resolver_skus_ingreso('[{"sku": "P-1", "cantidad": "1"}, {"sku": "nada", "cantidad": "1"}]'::jsonb) -> 'rechazadas' -> 0 ->> 'fila',
  '2', 'sin «fila» se usa la posición en la lista'
);
select is(
  public.resolver_skus_ingreso('[]'::jsonb), '{"validas": [], "rechazadas": []}'::jsonb,
  'una lista vacía no devuelve filas'
);

-- ============================================================================
-- Validación del servidor (22023)
-- ============================================================================

select throws_ok($$select public.resolver_skus_ingreso('{"sku": "P-1"}'::jsonb)$$, '22023', null, 'un objeto en lugar de un arreglo se rechaza');
select throws_ok($$select public.resolver_skus_ingreso('"P-1"'::jsonb)$$, '22023', null, 'un texto en lugar de un arreglo se rechaza');
select throws_ok($$select public.resolver_skus_ingreso(null)$$, '22023', null, 'null se rechaza');
select throws_ok($$select public.resolver_skus_ingreso('["P-1"]'::jsonb)$$, '22023', null, 'una fila que no es un objeto se rechaza');
select throws_ok(
  $$select public.resolver_skus_ingreso('[{"sku": 123, "cantidad": "1"}]'::jsonb)$$,
  '22023', null, 'un sku numérico se rechaza en el servidor'
);
select throws_ok(
  $$select public.resolver_skus_ingreso('[{"sku": ["P-1"], "cantidad": "1"}]'::jsonb)$$,
  '22023', null, 'un sku arreglo se rechaza'
);
select throws_ok(
  $$select public.resolver_skus_ingreso('[{"sku": "P-1", "cantidad": true}]'::jsonb)$$,
  '22023', null, 'una cantidad booleana se rechaza'
);
select throws_ok(
  $$select public.resolver_skus_ingreso('[{"sku": "P-1", "cantidad": {"a": 1}}]'::jsonb)$$,
  '22023', null, 'una cantidad objeto se rechaza'
);

select throws_ok(
  format($$select public.resolver_skus_ingreso(%L::jsonb)$$, jsonb_build_array(jsonb_build_object('fila', 2, 'sku', repeat('x', 101), 'cantidad', '1'))),
  '22023', null, 'un SKU de 101 caracteres se rechaza entero (el navegador lo separa antes)'
);
select lives_ok(
  format($$select public.resolver_skus_ingreso(%L::jsonb)$$, jsonb_build_array(jsonb_build_object('fila', 2, 'sku', repeat('x', 100), 'cantidad', '1'))),
  'un SKU de 100 caracteres entra y no existe'
);
select throws_ok(
  format($$select public.resolver_skus_ingreso(%L::jsonb)$$, jsonb_build_array(jsonb_build_object('fila', 2, 'sku', 'P-1', 'cantidad', repeat('9', 21)))),
  '22023', null, 'una cantidad de 21 caracteres se rechaza entera'
);

select lives_ok(
  $$select public.resolver_skus_ingreso((select jsonb_agg(jsonb_build_object('fila', n + 1, 'sku', 'P-1', 'cantidad', '1')) from generate_series(1, 500) n))$$,
  '500 filas entran (CA-STK-22-3)'
);
select throws_ok(
  $$select public.resolver_skus_ingreso((select jsonb_agg(jsonb_build_object('fila', n + 1, 'sku', 'P-1', 'cantidad', '1')) from generate_series(1, 501) n))$$,
  '22023', null, '501 filas se rechazan en el servidor'
);

-- El `row_number() over (partition by lower(sku))` sobre el join con productos es seguro porque el catálogo tiene a lo sumo un
-- producto por (organización, SKU normalizado): el índice único lo garantiza.
select ok(
  exists (
    select 1 from pg_index i
      join pg_class c on c.oid = i.indexrelid
     where c.relname = 'productos_org_sku_uidx' and i.indrelid = 'dominio.productos'::regclass and i.indisunique
  ),
  'productos_org_sku_uidx es único: el join por SKU trae a lo sumo un producto por fila'
);

-- ============================================================================
-- Aislamiento, permisos, anon y solo lectura
-- ============================================================================

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(
  public.resolver_skus_ingreso('[{"fila": 2, "sku": "P-1", "cantidad": "1"}, {"fila": 3, "sku": "P-2O", "cantidad": "1"}]'::jsonb),
  jsonb_build_object(
    'validas', jsonb_build_array(jsonb_build_object('fila', 3, 'producto_id', 'a2000000-0000-0000-0000-000000000001', 'sku', 'P-2O', 'nombre', 'Producto Org Dos', 'cantidad', 1)),
    'rechazadas', jsonb_build_array(jsonb_build_object('fila', 2, 'sku', 'P-1', 'motivo', 'SKU no existe'))
  ),
  'otra organización resuelve solo contra su catálogo'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.resolver_skus_ingreso('[{"fila": 2, "sku": "P-1", "cantidad": "1"}]'::jsonb)$$,
  '42501', null, 'quien solo consulta no resuelve SKU (exige edición en Stock)'
);

select pg_temp.como_anon();
select throws_ok(
  $$select public.resolver_skus_ingreso('[{"fila": 2, "sku": "P-1", "cantidad": "1"}]'::jsonb)$$,
  '42501', null, 'anon no resuelve SKU'
);

reset role;
select is(
  (select coalesce(sum(cantidad), 0)::int from dominio.existencias),
  (select total from stock_antes), 'resolver los SKU no mueve el stock (CA-STK-22-4)'
);

select * from finish();
rollback;
