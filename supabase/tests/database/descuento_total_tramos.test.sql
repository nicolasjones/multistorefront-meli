-- F-PRE-22 (MSF-1079, épica MSF-1078, spec descuento-por-total): tramos de descuento por total de la compra, por tienda.
-- Cubre CA-PRE-22-1…6, CA-PRE-22-8 y CA-DT-2 (tablas): esquema `dominio` con RLS, instalación nueva apagada y sin tramos, reglas de
-- cada tramo y de la lista, carga malformada (22023 sin escribir), permisos (Administrador con `ventas` = edición en la tienda),
-- lectura con `ventas` ≥ lectura, escritura directa que falla, control de versión (40001), idempotencia, evento sin importes,
-- exportación total y `anon` sin ejecución. F-PRE-22 no toca precios: no depende de la bandera `descuento_total`.
-- El fixture corre como postgres (RLS no aplica) y las verificaciones como "authenticated" vía request.jwt.claims.
begin;

select plan(70);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('f1000000-0000-0000-0000-000000000002', 'operador-uno@example.com'),
  ('f1000000-0000-0000-0000-000000000003', 'consulta-uno@example.com'),
  ('f2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Mundo JC'),
  ('a2000000-0000-0000-0000-00000000000c', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');

-- El operador trabaja en San Javucho; la persona de consulta, en Mundo JC.
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'consulta');
insert into usuario_empresa_activa (user_id, empresa_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-00000000000a'),
  ('f1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-00000000000b');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Versión vigente de la configuración de una tienda (nula si todavía no tiene fila).
create function pg_temp.ver(p_empresa uuid) returns timestamptz language sql as $$
  select (public.obtener_descuento_total(p_empresa) ->> 'actualizado_en')::timestamptz
$$;

-- Código y pista (hint) del error que lanza una sentencia: «sqlstate:hint».
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  return 'sin error';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  return sqlstate || ':' || coalesce(v_hint, '');
end $$;

-- ============================================================================
-- Esquema (Principio VII) y grants
-- ============================================================================

select ok(
  (select count(*) = 2 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'dominio' and c.relname in ('descuento_total_config', 'descuento_total_tramos') and c.relrowsecurity),
  'las dos tablas viven en «dominio» y tienen RLS activada'
);
select ok(
  not exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
               where n.nspname = 'public' and c.relname in ('descuento_total_config', 'descuento_total_tramos')),
  'no existe una copia en «public»'
);
select ok(
  has_table_privilege('service_role', 'dominio.descuento_total_config', 'select, insert, update, delete')
  and has_table_privilege('service_role', 'dominio.descuento_total_tramos', 'select, insert, update, delete'),
  'service_role opera las dos tablas (trampa T1)'
);
select ok(
  not has_table_privilege('anon', 'dominio.descuento_total_config', 'select')
  and not has_table_privilege('anon', 'dominio.descuento_total_tramos', 'select'),
  'anon no tiene privilegios sobre las tablas'
);
select ok(
  has_table_privilege('authenticated', 'dominio.descuento_total_tramos', 'select')
  and not has_table_privilege('authenticated', 'dominio.descuento_total_tramos', 'insert')
  and not has_table_privilege('authenticated', 'dominio.descuento_total_tramos', 'update')
  and not has_table_privilege('authenticated', 'dominio.descuento_total_tramos', 'delete')
  and has_table_privilege('authenticated', 'dominio.descuento_total_config', 'select')
  and not has_table_privilege('authenticated', 'dominio.descuento_total_config', 'insert')
  and not has_table_privilege('authenticated', 'dominio.descuento_total_config', 'update')
  and not has_table_privilege('authenticated', 'dominio.descuento_total_config', 'delete'),
  'authenticated solo lee las tablas: se escriben únicamente por la RPC (D24)'
);
select ok(
  not has_function_privilege('anon', 'public.guardar_descuento_total(uuid, boolean, jsonb, timestamptz)', 'execute')
  and not has_function_privilege('anon', 'public.obtener_descuento_total(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.guardar_descuento_total(uuid, boolean, jsonb, timestamptz)', 'execute')
  and has_function_privilege('authenticated', 'public.obtener_descuento_total(uuid)', 'execute'),
  'anon no ejecuta las RPC y authenticated sí'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('guardar_descuento_total', 'obtener_descuento_total')
      and p.prosecdef and coalesce(p.proconfig @> array['search_path=""'], false)),
  2, 'las dos RPC son security definer con search_path vacío'
);

-- ============================================================================
-- Instalación nueva: apagada y sin tramos, sin montos cargados por la migración (CA-PRE-22-4, RF-PRE-22-8)
-- ============================================================================

select is(
  (select (select count(*) from dominio.descuento_total_config) + (select count(*) from dominio.descuento_total_tramos))::int,
  0, 'la migración no carga configuración ni tramos'
);

select pg_temp.como('f1000000-0000-0000-0000-000000000001');
select is(
  public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a'),
  '{"activo": false, "actualizado_en": null, "tramos": []}'::jsonb,
  'una tienda nueva figura apagada, sin tramos y con versión nula'
);

-- ============================================================================
-- Guardado y relectura ordenada (CA-PRE-22-1)
-- ============================================================================

select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', false,
      '[{"desde": 250000, "descuento_pct": 5}, {"desde": 100000, "descuento_pct": 3}]'::jsonb, null)$$,
  'el primer guardado de una tienda sin fila acepta la versión nula'
);
select is(
  public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a') -> 'tramos',
  '[{"desde": 100000.00, "descuento_pct": 3.00}, {"desde": 250000.00, "descuento_pct": 5.00}]'::jsonb,
  'releer devuelve los dos tramos ordenados por «Compra desde»'
);
select is(
  public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a') -> 'activo',
  'false'::jsonb, 'guardar con el interruptor apagado lo deja apagado'
);
select isnt(pg_temp.ver('a1000000-0000-0000-0000-00000000000a'), null, 'tras guardar la tienda tiene versión');
select is(
  public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000b'),
  '{"activo": false, "actualizado_en": null, "tramos": []}'::jsonb,
  'la otra tienda no ve los tramos'
);

-- Encender y apagar conserva los tramos (CA-PRE-22-4).
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 100000, "descuento_pct": 3}, {"desde": 250000, "descuento_pct": 5}]'::jsonb,
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  'encender el interruptor'
);
select is((public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a') ->> 'activo')::boolean, true, 'queda encendido');
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', false,
      '[{"desde": 100000, "descuento_pct": 3}, {"desde": 250000, "descuento_pct": 5}]'::jsonb,
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  'apagar el interruptor'
);
select is(
  jsonb_array_length(public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a') -> 'tramos'), 2,
  'apagar conserva los tramos'
);

-- Un descuento igual en un total más alto es válido; el mismo contenido que el vigente no mueve la versión.
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', false,
      '[{"desde": 100000, "descuento_pct": 3}, {"desde": 250000, "descuento_pct": 3}, {"desde": 999999999999.99, "descuento_pct": 99.99}]'::jsonb,
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  'un descuento que no baja y los extremos válidos (999 999 999 999,99 y 99,99 %) se aceptan'
);
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', false,
      '[{"desde": 100000, "descuento_pct": 3}, {"desde": 250000, "descuento_pct": 5}]'::jsonb,
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  'se vuelve a la lista de dos tramos'
);

-- ============================================================================
-- Reglas de cada tramo y de la lista (CA-PRE-22-2, CA-PRE-22-3): 22023 y no se escribe nada
-- ============================================================================

select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 0, "descuento_pct": 5}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:desde_invalido', '«Compra desde» 0 se rechaza');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": -10, "descuento_pct": 5}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:desde_invalido', '«Compra desde» negativo se rechaza');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000000000000, "descuento_pct": 5}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:desde_invalido', '«Compra desde» de un billón o más se rechaza');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000.123, "descuento_pct": 5}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:desde_invalido', '«Compra desde» con 3 decimales se rechaza');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000, "descuento_pct": 0}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:descuento_invalido', 'un descuento de 0 se rechaza');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000, "descuento_pct": 100}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:descuento_invalido', 'un descuento de 100 se rechaza');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000, "descuento_pct": 5.123}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:descuento_invalido', 'un descuento con 3 decimales se rechaza');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000, "descuento_pct": 5}, {"desde": 1000.00, "descuento_pct": 6}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:tramo_repetido', 'dos tramos con el mismo «Compra desde» se rechazan');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      (select jsonb_agg(jsonb_build_object('desde', n * 1000, 'descuento_pct', 5)) from generate_series(1, 21) n),
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:demasiados_tramos', '21 tramos se rechazan (el máximo es 20)');
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000b', false,
      (select jsonb_agg(jsonb_build_object('desde', n * 1000, 'descuento_pct', n)) from generate_series(1, 20) n),
      null)$$,
  '20 tramos se aceptan');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 100000, "descuento_pct": 5}, {"desde": 250000, "descuento_pct": 3}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:descuento_decreciente', 'un total más alto con menos descuento se rechaza (100 000/5 % y 250 000/3 %)');

-- Lo rechazado no dejó rastro en la tienda San Javucho.
reset role;
select is(
  (select coalesce(string_agg(format('%s:%s', desde, descuento_pct), '|' order by desde), '') from dominio.descuento_total_tramos
    where empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  '100000.00:3.00|250000.00:5.00', 'tras los rechazos San Javucho conserva exactamente sus dos tramos'
);
select pg_temp.como('f1000000-0000-0000-0000-000000000001');

-- ============================================================================
-- Carga malformada: 22023 con hint y sin escribir (D33)
-- ============================================================================

select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true, '{"desde": 1}'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'p_tramos que no es un arreglo');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true, '[5]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'un elemento que no es objeto');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": "abc", "descuento_pct": 5}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'un valor no numérico');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000, "descuento_pct": null}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'un valor nulo');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'una clave que falta');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 1000, "descuento_pct": 5, "extra": 1}]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'una clave ajena');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', null, '[]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'p_activo nulo');
select is(
  pg_temp.err($$select public.guardar_descuento_total(null, true, '[]'::jsonb, null)$$),
  '22023:carga_invalida', 'p_empresa nula');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true, null, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$),
  '22023:carga_invalida', 'p_tramos nulo');

reset role;
select is(
  (select count(*)::int from dominio.descuento_total_tramos where empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  2, 'ninguna carga malformada tocó los tramos de San Javucho'
);
select pg_temp.como('f1000000-0000-0000-0000-000000000001');

-- ============================================================================
-- Permisos (CA-PRE-22-5, CA-DT-2)
-- ============================================================================

select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select throws_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true, '[]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  '42501', 'Tu rol no puede cambiar el descuento por total',
  'un rol con edición en Ventas que no es Administrador no puede guardar');
select is(
  jsonb_array_length(public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a') -> 'tramos'), 2,
  'pero sí ve los tramos de su tienda');
select is(
  (select count(*)::int from dominio.descuento_total_tramos), 2,
  'y la tabla le devuelve solo las filas de su tienda');

select pg_temp.como('f1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000b', true, '[]'::jsonb, pg_temp.ver('a1000000-0000-0000-0000-00000000000b'))$$,
  '42501', 'Tu rol no puede cambiar el descuento por total', 'con Ventas en lectura no puede guardar');
select is(
  jsonb_array_length(public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000b') -> 'tramos'), 20,
  'con Ventas en lectura ve los tramos de su tienda');
select throws_ok(
  $$select public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a')$$,
  '42501', 'Tu rol no puede ver el descuento por total', 'no ve la tienda a la que no tiene acceso');

reset role;
update permisos_rol set nivel = 'ninguno'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'consulta' and seccion = 'ventas';
select pg_temp.como('f1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000b')$$,
  '42501', 'Tu rol no puede ver el descuento por total', 'con Ventas en «ninguno» no ve nada');
select is((select count(*)::int from dominio.descuento_total_tramos), 0, 'ni por la tabla');

-- Una administración de otra organización recibe el mismo error que ante un id inexistente.
select pg_temp.como('f2000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true, '[]'::jsonb, null)$$,
  '42501', 'Tu rol no puede cambiar el descuento por total', 'un administrador de otra organización no guarda en una tienda ajena');
select throws_ok(
  $$select public.guardar_descuento_total('99999999-9999-9999-9999-999999999999', true, '[]'::jsonb, null)$$,
  '42501', 'Tu rol no puede cambiar el descuento por total', 'una tienda inexistente responde igual que una ajena');
select throws_ok(
  $$select public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a')$$,
  '42501', 'Tu rol no puede ver el descuento por total', 'tampoco la lee');
select is((select count(*)::int from dominio.descuento_total_tramos), 0, 'la organización Dos no ve tramos ajenos');

-- Escritura directa como authenticated (administrador incluido): falla.
select pg_temp.como('f1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct)
    values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 500000, 9)$$,
  '42501', null, 'un insert directo en los tramos falla');
select throws_ok(
  $$update dominio.descuento_total_tramos set descuento_pct = 1 where empresa_id = 'a1000000-0000-0000-0000-00000000000a'$$,
  '42501', null, 'un update directo en los tramos falla');
select throws_ok(
  $$update dominio.descuento_total_config set activo = true where empresa_id = 'a1000000-0000-0000-0000-00000000000a'$$,
  '42501', null, 'un update directo en la configuración falla');

-- ============================================================================
-- Versión y concurrencia (CA-PRE-22-6, D22)
-- ============================================================================

select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 100000, "descuento_pct": 4}]'::jsonb, '2020-01-01T00:00:00Z')$$),
  '40001:conflicto', 'una versión vieja se rechaza con 40001');
select is(
  pg_temp.err($$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 100000, "descuento_pct": 4}]'::jsonb, null)$$),
  '40001:conflicto', 'una versión nula cuando la tienda ya tiene fila se rechaza con 40001 (segundo «primer guardado»)');
select throws_ok(
  $$select public.guardar_descuento_total('a2000000-0000-0000-0000-00000000000c', true, '[]'::jsonb, null)$$,
  '42501', null, 'la tienda ajena sigue sin poder guardarse');

-- Idempotencia: el mismo contenido con la versión vigente es éxito y no mueve la versión.
create temp table version_antes as select pg_temp.ver('a1000000-0000-0000-0000-00000000000a') as v;
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', false,
      '[{"desde": 250000, "descuento_pct": 5}, {"desde": 100000, "descuento_pct": 3}]'::jsonb,
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  'guardar el mismo contenido con la versión vigente no falla');
select is(pg_temp.ver('a1000000-0000-0000-0000-00000000000a'), (select v from version_antes), 'y no mueve la versión');

-- Cualquier cambio mueve la versión.
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 100000, "descuento_pct": 3}, {"desde": 250000, "descuento_pct": 5}]'::jsonb,
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  'cambiar el interruptor');
select ok(pg_temp.ver('a1000000-0000-0000-0000-00000000000a') > (select v from version_antes), 'mueve la versión');
select lives_ok(
  $$select public.guardar_descuento_total('a1000000-0000-0000-0000-00000000000a', true,
      '[{"desde": 100000, "descuento_pct": 3}, {"desde": 250000, "descuento_pct": 6}]'::jsonb,
      pg_temp.ver('a1000000-0000-0000-0000-00000000000a'))$$,
  'cambiar un tramo con la versión vigente');
select is(
  public.obtener_descuento_total('a1000000-0000-0000-0000-00000000000a') -> 'tramos' -> 1 ->> 'descuento_pct',
  '6.00', 'el tramo cambió');

-- ============================================================================
-- Actividad (CA-PRE-22-8) y exportación total (CA-DT-2)
-- ============================================================================

reset role;
select is(
  (select count(*)::int from public.tipos_evento_actividad where tipo = 'descuento_total.guardado' and not sensible),
  1, 'el evento descuento_total.guardado está en el catálogo y no es sensible');
select ok(
  (select count(*) from registro_actividad where tipo = 'descuento_total.guardado') >= 3,
  'cada guardado real deja un evento');
select is(
  (select count(*)::int from registro_actividad
    where tipo = 'descuento_total.guardado'
      and (detalle ~ '[0-9]+[.,][0-9]' or detalle like '%100000%' or detalle like '%250000%' or detalle ~ '[0-9]{4,}')),
  0, 'el evento no contiene importes ni porcentajes');
select is(
  (select count(*)::int from private.exportacion_total_columnas
    where esquema = 'dominio' and tabla in ('descuento_total_config', 'descuento_total_tramos') and exportar),
  (select count(*)::int from pg_attribute a join pg_class c on c.oid = a.attrelid
    where c.relnamespace = 'dominio'::regnamespace and c.relname in ('descuento_total_config', 'descuento_total_tramos')
      and a.attnum > 0 and not a.attisdropped),
  'todas las columnas de las dos tablas entran en la exportación total');

select * from finish();
rollback;
