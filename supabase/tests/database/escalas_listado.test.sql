-- F-PRE-29 (descuentos por cantidad): vista de todos los productos con sus escalas.
-- Cubre: una fila por producto con sus escalas (valores propios; nulo = usa el general), orden por nombre sin distinguir mayúsculas,
-- filtro «solo los que tienen valores propios», buscador por nombre o código sin comodines y combinado con el filtro, cursor por tandas,
-- tope de `p_limite`, conteos, permisos (`lectura` lista; sin organización y `anon` no), aislamiento entre organizaciones,
-- que no se devuelva costo ni margen y que las dos RPC sean `security definer` con `search_path` vacío.
begin;

select plan(31);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d1000000-0000-0000-0000-000000000009', 'sin-organizacion@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

-- Diez productos. El segundo empieza con minúscula: ordenado por nombre sin distinguir mayúsculas va segundo, no último.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('a1000000-0000-0000-0000-0000000000' || lpad(v.n::text, 2, '0'))::uuid, '11111111-1111-1111-1111-111111111111',
       v.nombre, 'LE-' || lpad(v.n::text, 2, '0'), 'ARS', 1000
  from (values
    (1, 'Alfa Joystick'), (2, 'beta Vidrio'), (3, 'Case OLED'), (4, 'delta cable'), (5, 'Eco'),
    (6, 'Foco'), (7, 'Gama'), (8, 'Hielo'), (9, 'Iman'), (10, 'Jarra')
  ) as v(n, nombre);
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'AJ-1', 'ARS', 1000);

insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Pack', 5, 5),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Caja', 10, 10),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Bulto', 50, 15),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 5, 5);

-- (producto, concepto, unidades propias, % propio). Nulo = usa el general.
--   LE-01: Pack propio (6 u.) + Caja general   LE-02: Bulto con % propio (18)   LE-03: Pack general   LE-05: Caja propia (12 u., 12 %)
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct)
select ('a1000000-0000-0000-0000-0000000000' || lpad(v.p::text, 2, '0'))::uuid,
       ('c1000000-0000-0000-0000-00000000000' || v.c::text)::uuid,
       '11111111-1111-1111-1111-111111111111', v.u, v.d
  from (values
    (1, 1, 6, null::numeric), (1, 2, null::integer, null::numeric),
    (2, 3, null, 18),
    (3, 1, null, null),
    (5, 2, 12, 12)
  ) as v(p, c, u, d);
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct) values
  ('a2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', null, null);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Privilegios y permisos
-- ============================================================================
select ok(
  not has_function_privilege('anon', 'public.listar_escalas_productos(text, boolean, text, uuid, integer)', 'execute')
  and not has_function_privilege('anon', 'public.contar_escalas_productos(text, boolean)', 'execute'),
  'anon no ejecuta ninguna de las dos RPC de la vista'
);
select ok(
  has_function_privilege('authenticated', 'public.listar_escalas_productos(text, boolean, text, uuid, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.contar_escalas_productos(text, boolean)', 'execute'),
  'authenticated ejecuta las dos RPC de la vista'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000009');
select throws_ok($$select * from public.listar_escalas_productos()$$, '42501', null, 'sin organización no se listan productos');
select throws_ok($$select * from public.contar_escalas_productos()$$, '42501', null, 'sin organización no se cuentan productos');

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.listar_escalas_productos()), 10, 'con solo lectura sí se listan los productos (CA-DQ-5)');

-- ============================================================================
-- Listado: una fila por producto, orden por nombre, escalas con valores propios
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select string_agg(sku, ',') from public.listar_escalas_productos()),
  'LE-01,LE-02,LE-03,LE-04,LE-05,LE-06,LE-07,LE-08,LE-09,LE-10', 'una fila por producto, ordenadas por nombre sin distinguir mayúsculas (CA-PRE-29-3)');
select is((select escalas from public.listar_escalas_productos() where sku = 'LE-01'),
  '[{"concepto_id":"c1000000-0000-0000-0000-000000000001","unidades_propias":6,"descuento_propio":null},
    {"concepto_id":"c1000000-0000-0000-0000-000000000002","unidades_propias":null,"descuento_propio":null}]'::jsonb,
  'las escalas de un producto traen su concepto y sus valores propios (nulo = general), sin los generales');
select is((select ((escalas -> 0) ->> 'descuento_propio')::numeric from public.listar_escalas_productos() where sku = 'LE-02'), 18::numeric,
  'un % propio llega como número');
select is((select escalas from public.listar_escalas_productos() where sku = 'LE-04'), '[]'::jsonb, 'un producto sin escalas llega con la lista vacía');

-- ============================================================================
-- Filtro «solo los que tienen valores propios» (CA-PRE-29-2) y buscador (CA-PRE-29-4)
-- ============================================================================
select is((select string_agg(sku, ',') from public.listar_escalas_productos(null, true)), 'LE-01,LE-02,LE-05',
  'con el filtro solo figuran los productos con algún valor propio (LE-03 usa solo el general y no figura)');
select is((select string_agg(sku, ',') from public.listar_escalas_productos('VIDRIO')), 'LE-02', 'el buscador encuentra por nombre sin distinguir mayúsculas');
select is((select string_agg(sku, ',') from public.listar_escalas_productos('le-05')), 'LE-05', 'el buscador encuentra por código');
select is((select count(*)::int from public.listar_escalas_productos('%')), 0, 'el buscador no interpreta comodines');
select is((select count(*)::int from public.listar_escalas_productos('case')), 1, 'sin el filtro, un producto con solo el general sí figura');
select is((select count(*)::int from public.listar_escalas_productos('case', true)), 0, 'el buscador se combina con el filtro: «case» con valores propios no existe');
select is((select string_agg(sku, ',') from public.listar_escalas_productos('joystick', true)), 'LE-01', 'buscador y filtro juntos encuentran al que cumple los dos');

-- ============================================================================
-- Tandas con cursor (CA-PRE-29-3)
-- ============================================================================
select is((select string_agg(sku, ',') from public.listar_escalas_productos(null, false, null, null, 4)), 'LE-01,LE-02,LE-03,LE-04', 'primera tanda de 4');
select is((select string_agg(sku, ',') from public.listar_escalas_productos(null, false,
  (select orden_nombre from public.listar_escalas_productos(null, false, null, null, 4) order by orden_nombre desc limit 1),
  'a1000000-0000-0000-0000-000000000004', 4)), 'LE-05,LE-06,LE-07,LE-08', 'la segunda tanda sigue donde terminó la primera, sin repetir');
select is((select string_agg(sku, ',') from public.listar_escalas_productos(null, false, 'hielo', 'a1000000-0000-0000-0000-000000000008', 4)), 'LE-09,LE-10',
  'la última tanda trae solo lo que queda');

-- ============================================================================
-- Conteos: total de la lista y cuántos tienen valores propios (chip del filtro)
-- ============================================================================
select is((select total || '/' || con_propios from public.contar_escalas_productos()), '10/3', 'conteo sin filtros: 10 productos, 3 con valores propios');
select is((select total || '/' || con_propios from public.contar_escalas_productos('case')), '1/0', 'el conteo respeta el buscador');
select is((select total || '/' || con_propios from public.contar_escalas_productos(null, true)), '3/3', 'con el filtro, el total son los que tienen valores propios');
select is((select total || '/' || con_propios from public.contar_escalas_productos('vidrio', true)), '1/1', 'conteo con buscador y filtro');

-- ============================================================================
-- Aislamiento, que no se filtre costo ni margen y definición de las funciones
-- ============================================================================
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select string_agg(sku, ',') from public.listar_escalas_productos()), 'AJ-1', 'la otra organización ve solo sus productos');
select is((select total || '/' || con_propios from public.contar_escalas_productos()), '1/0', 'y solo cuenta los suyos (su escala usa el general)');

reset role;
select ok(pg_get_function_result('public.listar_escalas_productos(text, boolean, text, uuid, integer)'::regprocedure) !~* '(costo|margen|precio)',
  'el listado no devuelve costo, margen ni precios');
select ok(
  (select bool_and(p.prosecdef and p.proconfig @> array['search_path=""'])
     from pg_proc p where p.pronamespace = 'public'::regnamespace and p.proname in ('listar_escalas_productos', 'contar_escalas_productos')),
  'las dos RPC son security definer con search_path vacío');
select ok(
  exists (select 1 from pg_indexes where schemaname = 'dominio' and tablename = 'producto_escalas' and indexname = 'producto_escalas_propias_idx'),
  'existe el índice de apoyo del filtro de valores propios');

-- ============================================================================
-- Tope de `p_limite`: 205 productos más y pedir 1000 trae 200
-- ============================================================================
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('a3000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Producto de relleno ' || lpad(n::text, 3, '0'), 'RE-' || n, 'ARS', 1000
  from generate_series(1, 205) n;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.listar_escalas_productos(null, false, null, null, 1000)), 200, 'pedir más de 200 trae como máximo 200');
select is((select count(*)::int from public.listar_escalas_productos(null, false, null, null, 0)), 1, 'un límite de 0 trae 1 (nunca se devuelve una lista vacía por el límite)');
select is((select total from public.contar_escalas_productos()), 215, 'el conteo no depende del límite');

select * from finish();
rollback;
