-- F-PRE-16 (MSF-1071, épica MSF-1070) · FR-005, FR-013: el historial `dominio.cotizaciones` suma el tipo de dólar y el proveedor.
-- Cubre: columnas nuevas y `check` de exclusión (un tipo o un proveedor, nunca los dos), claves compuestas contra la
-- misma organización, inmutabilidad de las columnas nuevas, y que TODO lector del General ignore las filas de un tipo o de
-- un valor propio (cotización vigente, variación, aviso de Inicio, alertas, analítica e historial), con la variación
-- medida por serie. Las filas anteriores a la épica salen como «General».
begin;

select plan(34);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786'),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor Dos', '30701234568');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1510),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 900);

-- Cotización inicial de la organización Uno (900): la que rige los precios mientras no haya una aplicada.
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 900);

-- Historial de la organización Uno, de la más vieja a la más nueva. General: 1000 → 1050 → 1100. En el medio, y como
-- lo ÚLTIMO cargado, filas de un tipo (Blue) y de un valor propio: si un lector no las ignora, el General se confunde con ellas.
insert into dominio.cotizaciones (id, organizacion_id, valor, cargada_por_nombre, cargada_en, recalculo_aplicado, tipo_dolar_id, tipo_dolar_nombre, proveedor_id) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 1000, 'Javier', now() - interval '6 days', true, null, null, null),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 1050, 'Javier', now() - interval '5 days', true, null, null, null),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 1100, 'Javier', now() - interval '4 days', true, null, null, null),
  ('c1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 1510, 'Ana', now() - interval '3 days', true, 'f1000000-0000-0000-0000-000000000001', 'Blue', null),
  ('c1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 1475, 'Ana', now() - interval '2 days', true, null, null, 'b1000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 1520, 'Ana', clock_timestamp(), false, 'f1000000-0000-0000-0000-000000000001', 'Blue', null),
  ('c1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 1480, 'Ana', clock_timestamp(), false, null, null, 'b1000000-0000-0000-0000-000000000001');
-- Organización Dos: una sola carga del General.
insert into dominio.cotizaciones (id, organizacion_id, valor, cargada_por_nombre, cargada_en) values
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 2000, 'Marta', now() - interval '1 day');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Estructura, check de exclusión y claves compuestas
-- ============================================================================

select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'dominio' and table_name = 'cotizaciones'
      and column_name in ('tipo_dolar_id', 'proveedor_id', 'tipo_dolar_nombre', 'productos_alcanzados')),
  4, 'el historial suma tipo_dolar_id, proveedor_id, tipo_dolar_nombre y productos_alcanzados'
);
select is(
  (select count(*)::int from dominio.cotizaciones where productos_alcanzados <> 0 and organizacion_id = '11111111-1111-1111-1111-111111111111'),
  0, 'productos_alcanzados nace en cero'
);
select is(
  (select count(*)::int from dominio.cotizaciones
    where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo_dolar_id is null and proveedor_id is null),
  3, 'las filas sin tipo ni proveedor son el General'
);
select throws_ok(
  $$insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, tipo_dolar_id, proveedor_id)
    values ('11111111-1111-1111-1111-111111111111', 1500, 'X', 'f1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001')$$,
  '23514', null, 'una fila no puede ser de un tipo y de un proveedor a la vez'
);
select throws_ok(
  $$insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, tipo_dolar_id)
    values ('11111111-1111-1111-1111-111111111111', 1500, 'X', 'f2000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'no se puede cargar el valor de un tipo de otra organización'
);
select throws_ok(
  $$insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, proveedor_id)
    values ('11111111-1111-1111-1111-111111111111', 1500, 'X', 'b2000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'no se puede cargar el valor propio de un proveedor de otra organización'
);
select throws_ok(
  $$insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, productos_alcanzados)
    values ('11111111-1111-1111-1111-111111111111', 1500, 'X', -1)$$,
  '23514', null, 'los productos alcanzados no son negativos'
);

-- ============================================================================
-- Inmutabilidad: el trigger append-only cubre las columnas nuevas
-- ============================================================================

select throws_ok($$update dominio.cotizaciones set productos_alcanzados = 7 where id = 'c1000000-0000-0000-0000-000000000004'$$, '42501', null, 'no se modifican los productos alcanzados');
select throws_ok($$update dominio.cotizaciones set tipo_dolar_id = null where id = 'c1000000-0000-0000-0000-000000000004'$$, '42501', null, 'no se desasocia una carga de su tipo');
select throws_ok($$update dominio.cotizaciones set proveedor_id = null where id = 'c1000000-0000-0000-0000-000000000005'$$, '42501', null, 'no se desasocia una carga de su proveedor');
select throws_ok($$delete from dominio.cotizaciones where id = 'c1000000-0000-0000-0000-000000000004'$$, '42501', null, 'no se borra la carga de un tipo');

-- ============================================================================
-- Lectores del General: ignoran las filas de un tipo o de un valor propio
-- ============================================================================

select is(private.cotizacion_vigente('11111111-1111-1111-1111-111111111111'), 1100.0000::numeric,
  'cotizacion_vigente: la última del General, aunque lo último cargado sea de un tipo o de un valor propio');
select is(private.cotizacion_vigente_para('11111111-1111-1111-1111-111111111111', null), 1100.0000::numeric,
  'cotizacion_vigente_para (sin empresa): lo mismo');
select is(private.cotizacion_para('11111111-1111-1111-1111-111111111111', null), 900::numeric,
  'cargar un tipo o un valor propio no cambia la cotización que rige los precios (cotizacion_para)');
select is(private.cotizacion_vigente('22222222-2222-2222-2222-222222222222'), 2000.0000::numeric,
  'la organización Dos sigue con su General');
select is(analitica.cotizacion_cercana('11111111-1111-1111-1111-111111111111', now() - interval '2 days'), 1100.0000::numeric,
  'analítica (historia): la cotización más cercana es del General, no el valor propio que está a un paso');
select is(analitica.cotizacion_cercana('11111111-1111-1111-1111-111111111111', now() - interval '3 days', null), 1100.0000::numeric,
  'analítica por empresa: ídem entre las cargas aplicadas (el tipo Blue está más cerca y se ignora)');
select is(
  (select count(*)::int from unnest(array[
      'private.cotizacion_vigente(uuid)', 'private.cotizacion_vigente_para(uuid, uuid)', 'public.estado_cotizacion(uuid)',
      'public.cotizacion_del_dia(uuid)', 'public.recalcular_alertas_inicio(uuid)', 'public.listar_cotizaciones(integer, text, uuid, text, text)',
      'analitica.cotizacion_cercana(uuid, timestamptz)', 'analitica.cotizacion_cercana(uuid, timestamptz, uuid)'
    ]) as f (firma)
    where coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure(f.firma)), '')
          !~ 'tipo_dolar_id is null and [a-z]+\.proveedor_id is null'),
  0, 'cada lector del General declara el filtro tipo_dolar_id y proveedor_id nulos'
);
-- Cada lectura de dominio.cotizaciones (hay funciones con dos o más ramas) lleva su propio filtro del General.
select is(
  (select count(*)::int from unnest(array[
      'private.cotizacion_vigente(uuid)', 'private.cotizacion_vigente_para(uuid, uuid)', 'public.estado_cotizacion(uuid)',
      'public.cotizacion_del_dia(uuid)', 'public.recalcular_alertas_inicio(uuid)', 'public.listar_cotizaciones(integer, text, uuid, text, text)',
      'analitica.cotizacion_cercana(uuid, timestamptz)', 'analitica.cotizacion_cercana(uuid, timestamptz, uuid)'
    ]) as f (firma)
    where regexp_count(coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure(f.firma)), ''), '(from|join)\s+dominio\.cotizaciones', 1, 'i')
          > regexp_count(coalesce((select p.prosrc from pg_proc p where p.oid = to_regprocedure(f.firma)), ''), 'tipo_dolar_id is null and [a-z]+\.proveedor_id is null', 1, 'i')),
  0, 'cada lectura de cotizaciones de cada lector (incluidas las ramas por empresa) lleva el filtro del General'
);
select ok(
  pg_get_viewdef('analitica.margen_historico_producto_canal'::regclass) ~* 'tipo_dolar_id IS NULL',
  'la historia de márgenes (vista de analítica) ignora las cargas de un tipo o un valor propio'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  (select jsonb_agg(f -> 'valor') from jsonb_array_elements(public.listar_cotizaciones(10, null, null) -> 'filas') f),
  '[1100, 1050, 1000]'::jsonb,
  'el historial actual muestra solo el General (más nueva primero)'
);
select is(
  (select jsonb_agg(f -> 'variacion_pct') from jsonb_array_elements(public.listar_cotizaciones(10, null, null) -> 'filas') f),
  '[4.7619, 5.0000, null]'::jsonb,
  'la variación se mide contra la carga anterior de la misma serie (1100 contra 1050, no contra el valor propio de 1475)'
);
select is(
  (select jsonb_agg(f -> 'variacion_pct') from jsonb_array_elements(public.listar_cotizaciones(2, null, null) -> 'filas') f),
  '[4.7619, 5.0000]'::jsonb,
  'una página corta conserva la variación de su última fila (viene de la serie, no de la página)'
);
select is(
  (public.estado_cotizacion(null) -> 'vigente' ->> 'valor')::numeric, 1100::numeric,
  'estado_cotizacion: la cotización vigente del General'
);
select is(
  (public.cotizacion_del_dia(null) ->> 'cargada_hoy')::boolean, false,
  'cotizacion_del_dia: una carga de hoy de un tipo o de un valor propio no cuenta como la del día'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is(jsonb_array_length(public.listar_cotizaciones(10, null, null) -> 'filas'), 3, 'operador (lectura): ve el historial del General');

select pg_temp.como('d2000000-0000-0000-0000-000000000001');

select is(
  (select jsonb_agg(f -> 'valor') from jsonb_array_elements(public.listar_cotizaciones(10, null, null) -> 'filas') f),
  '[2000]'::jsonb, 'la organización Dos solo ve su historial'
);

-- ============================================================================
-- Alertas de Inicio: sin carga del General hoy, la alerta del dólar sigue activa
-- ============================================================================

reset role;
select public.recalcular_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is(
  (select count(*)::int from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'dolar_sin_cargar'),
  1, 'recalcular_alertas_inicio: cargar el dólar de un tipo o un valor propio hoy no apaga «Cargá el dólar de hoy»'
);
insert into dominio.cotizaciones (id, organizacion_id, valor, cargada_por_nombre, cargada_en) values
  ('c1000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 1120, 'Javier', clock_timestamp());
select public.recalcular_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is(
  (select count(*)::int from dominio.alertas_inicio where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'dolar_sin_cargar'),
  0, 'con una carga del General hoy, la alerta del dólar se apaga'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (public.cotizacion_del_dia(null) ->> 'cargada_hoy')::boolean, true,
  'cotizacion_del_dia: la carga del General de hoy sí cuenta'
);
select is(
  (public.cotizacion_del_dia(null) ->> 'valor')::numeric, 1120::numeric,
  'y devuelve el valor del General, no el del tipo cargado después'
);

-- ============================================================================
-- Privilegios de la tabla
-- ============================================================================

reset role;
select is(
  has_table_privilege('authenticated', 'dominio.cotizaciones', 'insert')
    or has_table_privilege('authenticated', 'dominio.cotizaciones', 'update')
    or has_table_privilege('authenticated', 'dominio.cotizaciones', 'delete')
    or has_table_privilege('anon', 'dominio.cotizaciones', 'select'),
  false, 'sigue sin escritura para authenticated y sin lectura para anon'
);
select is(
  (select count(*)::int from private.exportacion_total_columnas
    where esquema = 'dominio' and tabla = 'cotizaciones' and exportar
      and columna in ('tipo_dolar_id', 'proveedor_id', 'tipo_dolar_nombre', 'productos_alcanzados')),
  4, 'las columnas nuevas entran en la exportación total'
);
select is(
  (select count(*)::int from private.conjuntos_exportacion_total() c
    where c.esquema = 'dominio' and c.tabla = 'cotizaciones' and 'tipo_dolar_id' = any (c.columnas) and 'proveedor_id' = any (c.columnas)),
  1, 'la exportación total incluye el tipo y el proveedor de cada carga'
);

select * from finish();
rollback;
