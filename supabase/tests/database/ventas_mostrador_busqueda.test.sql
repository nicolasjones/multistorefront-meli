-- MSF-1112 (F-VTA-40, spec MSF-1111-venta-de-mostrador): `public.buscar_productos_mostrador`.
-- Cubre CA-VTA-40-1/-2/-6/-8 y CA-VTA-41-7: universo (activos de la organización), normalización, tope, orden, stock del
-- depósito asignado, precio igual al de la línea, guardas (sin sesión, solo lectura, otra organización, empresa con solo
-- lectura aunque edite otra, `anon`), `%`, `_`, `\` como texto y texto de más de 100 caracteres.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('f1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('f1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('f1000000-0000-0000-0000-000000000004', 'mixto@example.com'),
  ('f2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('f1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

-- E1 es la tienda del mostrador; E2 es otra tienda de la misma organización (sin depósito propio).
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Segunda tienda'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');

insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('f1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'consulta');

insert into dominio.categorias (id, organizacion_id, nombre) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joysticks'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajena');

-- Productos inventados. P1 mínimo 3 y 12 disponibles; P2 mínimo 3 y 2 disponibles; P3 sin stock; P4 inactivo;
-- P5 de otra organización; P6 «a pedido»; P7 sin fila de existencias.
insert into dominio.productos (id, organizacion_id, nombre, sku, codigo_web, codigo_barras, moneda, precio_lista, categoria_id, disponibilidad_manual, activo) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joystick inalámbrico PS4', 'JOY-100', 'MJC-0142', '7790001000011', 'ARS', 1000, 'c1000000-0000-0000-0000-000000000001', null, true),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Joystick Xbox', 'JOY-200', 'MJC-0200', '7790001000028', 'ARS', 2000, 'c1000000-0000-0000-0000-000000000001', null, true),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Cable HDMI', 'CAB-200', 'WEB-CABLE-1', '7790001000035', 'ARS', 500, 'c1000000-0000-0000-0000-000000000001', null, true),
  ('b1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Joystick viejo', 'JOY-300', 'MJC-0300', '7790001000042', 'ARS', 100, 'c1000000-0000-0000-0000-000000000001', null, false),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Joystick de otra org', 'JOY-900', 'MJC-0900', '7790009000019', 'ARS', 100, 'c2000000-0000-0000-0000-000000000001', null, true),
  ('b1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'Consola bajo pedido', 'CON-1', 'WEB-CONSOLA-1', '7790001000066', 'ARS', 3000, 'c1000000-0000-0000-0000-000000000001', 'a_pedido', true),
  ('b1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'Funda sin existencias', 'FUN-1', 'WEB-FUNDA-1', '7790001000073', 'ARS', 300, 'c1000000-0000-0000-0000-000000000001', null, true);

-- Depósitos: el principal lo siembra la organización; «Local» también vende para E1 y «Otro» solo para E2.
insert into dominio.depositos (id, organizacion_id, nombre) values
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Local'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Otro');

create temp table datos as
  select (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto) as principal;
grant select on datos to public;

insert into dominio.depositos_empresas (deposito_id, empresa_id, organizacion_id)
select d, 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'
  from (select principal as d from datos union all select 'd1000000-0000-0000-0000-000000000002'::uuid) x
on conflict do nothing;
insert into dominio.depositos_empresas (deposito_id, empresa_id, organizacion_id) values
  ('d1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111')
on conflict do nothing;

-- Existencias: cantidad y reservado totales = suma de los depósitos. P1 tiene 12 en el principal y 10 en Local.
insert into dominio.existencias (producto_id, organizacion_id, cantidad, reservado, minimo) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 22, 0, 3),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 2, 0, 3),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 0, 0, 3)
on conflict (producto_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado, minimo = excluded.minimo;
insert into dominio.existencias_deposito (producto_id, deposito_id, organizacion_id, cantidad, reservado) values
  ('b1000000-0000-0000-0000-000000000001', (select principal from datos), '11111111-1111-1111-1111-111111111111', 12, 0),
  ('b1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 10, 0),
  ('b1000000-0000-0000-0000-000000000002', (select principal from datos), '11111111-1111-1111-1111-111111111111', 2, 0)
on conflict (producto_id, deposito_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado;

-- El disparador de productos crea la fila de existencias de cada producto: P7 se queda sin ella a propósito.
delete from dominio.existencias where producto_id = 'b1000000-0000-0000-0000-000000000007';

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.ids(p_empresa uuid, p_q text, p_limite int default 8) returns text language sql as $$
  select coalesce(string_agg(right(producto_id::text, 2), ',' order by ord), '') from (
    select producto_id, row_number() over () as ord from public.buscar_productos_mostrador(p_empresa, p_q, p_limite)) x
$$;

-- ============================================================================
-- Privilegios
-- ============================================================================

select is(has_function_privilege('anon', 'public.buscar_productos_mostrador(uuid,text,integer)', 'execute'), false,
  'anon no ejecuta la búsqueda del mostrador');
select is(has_function_privilege('authenticated', 'public.buscar_productos_mostrador(uuid,text,integer)', 'execute'), true,
  'authenticated ejecuta la búsqueda del mostrador');
select is(
  (select array_agg(a) from unnest((select proargnames from pg_proc
     where oid = 'public.buscar_productos_mostrador(uuid,text,integer)'::regprocedure)) a where a = 'minimo'),
  null::text[], 'la búsqueda no devuelve el mínimo de stock');

-- ============================================================================
-- Universo, normalización y orden (CA-VTA-40-1, CA-VTA-40-2)
-- ============================================================================

select pg_temp.como('f1000000-0000-0000-0000-000000000002');

select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'joy'), '01,02', '«joy» sugiere los joysticks activos de la organización');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'JOY'), '01,02', 'mayúsculas da igual');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'inalambrico'), '01', 'sin tildes encuentra «inalámbrico»');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'inalámbrico'), '01', 'con tildes también');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'MJC-0142'), '01', 'el código web encuentra el producto');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'mjc-0142'), '01', 'el código web no distingue mayúsculas');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'JOY-100'), '01', 'el SKU encuentra el producto');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', '7790001000011'), '01', 'el código de barras encuentra el producto');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', '0001000011'), '01', 'un tramo del código de barras (desde 4 dígitos) lo encuentra');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'MJC-0300'), '', 'un producto inactivo no aparece');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'MJC-0900'), '', 'un producto de otra organización no aparece');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'zzzzqq'), '', 'sin coincidencias no devuelve filas');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', 'MJC-0'), '01,02', 'el código web que empieza con lo escrito va antes que el resto y ordena por nombre');
select throws_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'j')$$, '22023', null,
  'con 1 carácter no se busca');
select throws_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', null)$$, '22023', null,
  'un texto nulo no se busca');

-- Tope (8 por defecto, 1 a 20).
reset role;
insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista, categoria_id, activo)
select '11111111-1111-1111-1111-111111111111', 'Teclado gamer ' || n, 'TEC-' || n, 'ARS', 100, 'c1000000-0000-0000-0000-000000000001', true
  from generate_series(1, 25) n;
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'teclado')), 8,
  'a lo sumo 8 sugerencias por defecto');
select is((select count(*)::int from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'teclado', 3)), 3, 'el tope pedido se respeta');
select is((select count(*)::int from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'teclado', 500)), 20, 'el tope máximo es 20');

-- ============================================================================
-- Texto escapado y largo máximo (CA-VTA-40-8)
-- ============================================================================

select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', '%%'), '', '«%%» se trata como texto y no devuelve el catálogo');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', '__'), '', '«__» se trata como texto');
select is(pg_temp.ids('a1000000-0000-0000-0000-000000000001', '\\'), '', '«\\» se trata como texto');
select throws_ok(format($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', %L)$$, repeat('a', 101)),
  '22023', null, 'un texto de más de 100 caracteres se rechaza');
select lives_ok(format($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', %L)$$, repeat('a', 100)),
  'un texto de 100 caracteres se acepta');

-- ============================================================================
-- Stock y precio (CA-VTA-41-1, CA-VTA-41-7, CA-VTA-40-6)
-- ============================================================================

select is(
  (select disponible || ':' || estado_stock from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'JOY-100')),
  '12:disponible', 'el stock de la sugerencia es el del depósito de la venta (12), no la suma de todos (22)');
select is(
  (select disponible || ':' || estado_stock from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'JOY-200')),
  '2:stock_bajo', 'con 2 y mínimo 3: stock bajo');
select is(
  (select disponible || ':' || estado_stock from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'CAB-200')),
  '0:sin_stock', 'sin stock');
select is(
  (select disponible || ':' || estado_stock from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'CON-1')),
  '0:a_pedido', 'un producto a pedido se marca «a pedido»');
select is(
  (select disponible || ':' || estado_stock from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'FUN-1')),
  '0:sin_stock', 'sin fila de existencias: sin stock');

-- El precio con IVA de la sugerencia es el de la línea recién agregada (1 unidad, Consumidor final, misma tienda).
reset role;
create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
insert into comps (clave, id)
select 'uno', c.id from public.crear_comprobante('factura', 'a1000000-0000-0000-0000-000000000001',
  (select id from dominio.clientes where organizacion_id = '11111111-1111-1111-1111-111111111111' and es_consumidor_final),
  'mostrador', (now() at time zone 'America/Argentina/Buenos_Aires')::date) c;
select public.guardar_lineas_comprobante(
  (select id from comps where clave = 'uno'),
  jsonb_build_array(
    jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000001', 'cantidad', 1),
    jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000002', 'cantidad', 1)),
  (select c.updated_at from dominio.comprobantes_venta c where c.id = (select id from comps where clave = 'uno')));
select is(
  (select array_agg(p.precio_con_iva order by p.producto_id) from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'joy') p),
  (select array_agg(round((l ->> 'subtotal_sin_iva')::numeric + round((l ->> 'subtotal_sin_iva')::numeric * (l ->> 'alicuota_porcentaje')::numeric / 100, 2), 2)
                    order by l ->> 'producto_id')
     from jsonb_array_elements(public.obtener_comprobante((select id from comps where clave = 'uno')) -> 'lineas') l),
  'el precio con IVA de cada sugerencia es el de su línea con una unidad');

-- ============================================================================
-- Guardas (CA-VTA-40-8)
-- ============================================================================

-- Una tienda sin el depósito principal entre los que venden: el disponible es 0 (no se usa el de otra tienda).
select pg_temp.como('f1000000-0000-0000-0000-000000000001');
select is(
  (select disponible || ':' || estado_stock from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000002', 'JOY-100')),
  '0:sin_stock', 'una tienda sin depósito del mostrador no muestra el stock de otra');

-- Sin acceso a esa empresa.
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000002', 'joy')$$, '42501', null,
  'una empresa a la que la persona no accede responde 42501');
select throws_ok($$select * from public.buscar_productos_mostrador(null, 'joy')$$, '42501', null, 'sin empresa responde 42501');
select throws_ok($$select * from public.buscar_productos_mostrador('a2000000-0000-0000-0000-000000000001', 'joy')$$, '42501', null,
  'una empresa de otra organización responde 42501');

-- Solo lectura en la empresa.
select pg_temp.como('f1000000-0000-0000-0000-000000000003');
select throws_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'joy')$$, '42501', null,
  'con ventas en solo lectura responde 42501');

-- Edita en una empresa y solo lee en otra: la segunda se rechaza.
select pg_temp.como('f1000000-0000-0000-0000-000000000004');
select lives_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'joy')$$,
  'con edición en la tienda busca');
select throws_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000002', 'joy')$$, '42501', null,
  'con solo lectura en la otra tienda responde 42501 aunque edite la primera');

-- Otra organización: solo ve lo suyo y no la empresa ajena.
select pg_temp.como('f2000000-0000-0000-0000-000000000001');
select is(pg_temp.ids('a2000000-0000-0000-0000-000000000001', 'joystick'), '01', 'cada organización busca solo en su catálogo');
select throws_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'joy')$$, '42501', null,
  'con otra organización responde 42501');

-- Sin sesión.
reset role;
select set_config('request.jwt.claims', '{"role":"authenticated"}', true);
set local role authenticated;
select throws_ok($$select * from public.buscar_productos_mostrador('a1000000-0000-0000-0000-000000000001', 'joy')$$, '42501', null,
  'sin sesión responde 42501');

reset role;
select * from finish();
rollback;
