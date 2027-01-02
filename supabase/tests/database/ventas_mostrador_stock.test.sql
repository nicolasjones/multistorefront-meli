-- MSF-1111 (F-VTA-40/41, spec MSF-1111-venta-de-mostrador): stock de la venta de mostrador: piezas privadas y
-- `public.stock_de_venta_mostrador`.
-- Cubre `private.deposito_mostrador` (mismo depósito que asigna `guardar_lineas_comprobante`, CA-VTA-41-7),
-- `private.stock_mostrador` (disponible nunca negativo, estados, «a pedido», sin fila de existencias, depósito ajeno,
-- CA-VTA-41-1/-9, igualdad con `estado_stock` del listado) y que ninguna se ejecuta desde la API.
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

-- Existencias: cantidad y reservado totales = suma de los depósitos. P1 tiene 12 en el principal, 10 en Local y 7 en «Otro» (que la tienda E1 no usa).
insert into dominio.existencias (producto_id, organizacion_id, cantidad, reservado, minimo) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 29, 0, 3),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 2, 0, 3),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 0, 0, 3)
on conflict (producto_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado, minimo = excluded.minimo;
insert into dominio.existencias_deposito (producto_id, deposito_id, organizacion_id, cantidad, reservado) values
  ('b1000000-0000-0000-0000-000000000001', (select principal from datos), '11111111-1111-1111-1111-111111111111', 12, 0),
  ('b1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 10, 0),
  ('b1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 7, 0),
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

-- Reservado: P8 con 5 en el principal y 5 reservadas (disponible 0, nunca negativo).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, categoria_id, activo) values
  ('b1000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 'Todo reservado', 'RES-1', 'ARS', 100, 'c1000000-0000-0000-0000-000000000001', true);
insert into dominio.existencias (producto_id, organizacion_id, cantidad, reservado, minimo) values
  ('b1000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 5, 5, 0)
on conflict (producto_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado, minimo = excluded.minimo;
insert into dominio.existencias_deposito (producto_id, deposito_id, organizacion_id, cantidad, reservado) values
  ('b1000000-0000-0000-0000-000000000008', (select principal from datos), '11111111-1111-1111-1111-111111111111', 5, 5);

-- ============================================================================
-- Privilegios
-- ============================================================================

select is(
  (select count(*) from unnest(array[
    'private.deposito_mostrador(uuid,uuid)',
    'private.stock_mostrador(uuid,uuid,uuid,uuid)'
  ]) as f where has_function_privilege('authenticated', f::regprocedure, 'execute')
             or has_function_privilege('anon', f::regprocedure, 'execute'))::int,
  0, 'ni authenticated ni anon ejecutan las funciones de apoyo del mostrador'
);

-- ============================================================================
-- Depósito (CA-VTA-41-7)
-- ============================================================================

select is(private.deposito_mostrador('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001'),
  (select principal from datos), 'el depósito del mostrador es el principal que vende para la tienda');
select is(private.deposito_mostrador('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002'),
  null::uuid, 'una tienda sin el depósito principal entre los que venden no tiene depósito del mostrador');

-- Es el mismo que `guardar_lineas_comprobante` asigna a una línea sin depósito.
create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
insert into comps (clave, id)
select 'uno', c.id from public.crear_comprobante('factura', 'a1000000-0000-0000-0000-000000000001',
  (select id from dominio.clientes where organizacion_id = '11111111-1111-1111-1111-111111111111' and es_consumidor_final),
  'mostrador', (now() at time zone 'America/Argentina/Buenos_Aires')::date) c;
select lives_ok($$select public.guardar_lineas_comprobante(
    (select id from comps where clave = 'uno'),
    jsonb_build_array(jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000001', 'cantidad', 1)),
    (select c.updated_at from dominio.comprobantes_venta c where c.id = (select id from comps where clave = 'uno')))$$,
  'se guarda una línea sin depósito');
reset role;
select is(
  (select l.deposito_id from dominio.comprobantes_venta_lineas l where l.comprobante_id = (select id from comps where clave = 'uno')),
  private.deposito_mostrador('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001'),
  'coincide con el depósito que la línea guarda sin que se elija uno');

-- ============================================================================
-- Stock (CA-VTA-41-1, CA-VTA-41-9)
-- ============================================================================

create function pg_temp.stock(p_producto uuid, p_deposito uuid default null, p_empresa uuid default 'a1000000-0000-0000-0000-000000000001')
returns text language sql as $$
  select disponible || ':' || estado
    from private.stock_mostrador('11111111-1111-1111-1111-111111111111', p_empresa, p_producto,
                                 coalesce(p_deposito, (select principal from datos)))
$$;

select is(pg_temp.stock('b1000000-0000-0000-0000-000000000001'), '12:disponible', '12 con mínimo 3: disponible');
select is(pg_temp.stock('b1000000-0000-0000-0000-000000000002'), '2:stock_bajo', '2 con mínimo 3: stock bajo');
select is(pg_temp.stock('b1000000-0000-0000-0000-000000000003'), '0:sin_stock', '0: sin stock');
select is(pg_temp.stock('b1000000-0000-0000-0000-000000000007'), '0:sin_stock', 'sin fila de existencias: sin stock');
select is(pg_temp.stock('b1000000-0000-0000-0000-000000000008'), '0:sin_stock', 'todo reservado: el disponible no es negativo');
select is(pg_temp.stock('b1000000-0000-0000-0000-000000000006'), '0:a_pedido', 'un producto a pedido se marca «a pedido»');
select is(pg_temp.stock('b1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002'), '10:disponible',
  'el stock es el del depósito pedido, no la suma');
select is(pg_temp.stock('b1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000003'), '0:sin_stock',
  'un depósito desde el que la tienda no vende no devuelve su stock');
select is(pg_temp.stock('b2000000-0000-0000-0000-000000000001'), null,
  'un producto de otra organización no devuelve nada');
select is(
  (select array_agg(a order by a) from unnest((select proargnames from pg_proc
     where oid = 'private.stock_mostrador(uuid,uuid,uuid,uuid)'::regprocedure)) a where a = 'minimo'),
  null::text[], 'la función no devuelve el mínimo del producto');

-- Mismos estados que el listado de productos (`estado_stock`).
select pg_temp.como('f1000000-0000-0000-0000-000000000001');
select is(
  (select string_agg(v.estado_stock, ',' order by v.sku) from public.v_productos_listado v
    where v.id in ('b1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000003')),
  'sin_stock,disponible,stock_bajo'::text,
  'el listado clasifica igual (sin stock, disponible, stock bajo) que el mostrador'
);
reset role;

-- ============================================================================
-- `public.stock_de_venta_mostrador` (CA-VTA-41-1, -6, -7, -8, -9)
-- ============================================================================

select is(
  (select count(*) from unnest(array['public.stock_de_venta_mostrador(uuid)']) as f
    where has_function_privilege('anon', f::regprocedure, 'execute'))::int,
  0, 'anon no ejecuta stock_de_venta_mostrador');
select is(has_function_privilege('authenticated', 'public.stock_de_venta_mostrador(uuid)'::regprocedure, 'execute'), true,
  'authenticated ejecuta stock_de_venta_mostrador');
select is(
  (select array_agg(a order by a) from unnest((select proargnames from pg_proc
     where oid = 'public.stock_de_venta_mostrador(uuid)'::regprocedure)) a where a = 'minimo'),
  null::text[], 'stock_de_venta_mostrador no devuelve el mínimo');

-- Una venta con un producto por estado: P2 (2, mínimo 3), P3 (0), P6 (a pedido), P1 (12) y P7 (sin existencias).
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
insert into comps (clave, id)
select 'dos', c.id from public.crear_comprobante('factura', 'a1000000-0000-0000-0000-000000000001',
  (select id from dominio.clientes where organizacion_id = '11111111-1111-1111-1111-111111111111' and es_consumidor_final),
  'mostrador', (now() at time zone 'America/Argentina/Buenos_Aires')::date) c;
select lives_ok($$select public.guardar_lineas_comprobante(
    (select id from comps where clave = 'dos'),
    jsonb_build_array(
      jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000002', 'cantidad', 1),
      jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000003', 'cantidad', 1),
      jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000006', 'cantidad', 4),
      jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000001', 'cantidad', 20),
      jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-000000000007', 'cantidad', 1)),
    (select c.updated_at from dominio.comprobantes_venta c where c.id = (select id from comps where clave = 'dos')))$$,
  'se guarda una venta con un producto por estado (sin stock se carga, D7)');

select is(
  (select string_agg(s.producto_id::text || '=' || s.disponible || ':' || s.estado_stock, ',' order by l.orden)
     from public.stock_de_venta_mostrador((select id from comps where clave = 'dos')) s
     join dominio.comprobantes_venta_lineas l on l.id = s.linea_id),
  'b1000000-0000-0000-0000-000000000002=2:stock_bajo,b1000000-0000-0000-0000-000000000003=0:sin_stock,'
  'b1000000-0000-0000-0000-000000000006=0:a_pedido,b1000000-0000-0000-0000-000000000001=12:disponible,'
  'b1000000-0000-0000-0000-000000000007=0:sin_stock',
  'devuelve una fila por línea con el disponible del depósito de la línea (no la suma) y su estado, en el orden de la venta');
select is(
  (select count(*) from public.stock_de_venta_mostrador((select id from comps where clave = 'uno')) s
    where s.deposito_id = (select principal from datos) and s.disponible = 12 and s.estado_stock = 'disponible'),
  1::bigint, 'el depósito devuelto es el que la línea guardó y el disponible es el suyo (12 del principal, no 22)');
select is(
  (select bool_and(s.disponible >= 0) from public.stock_de_venta_mostrador((select id from comps where clave = 'dos')) s),
  true, 'el disponible nunca es negativo');

-- Las líneas `sin_stock` (de Service) no se incluyen: se marca una de las líneas guardadas como tal y sale del resultado.
reset role;
update dominio.comprobantes_venta_lineas set sin_stock = true, producto_id = null, deposito_id = null, escala = null
 where comprobante_id = (select id from comps where clave = 'dos') and producto_id = 'b1000000-0000-0000-0000-000000000003';
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select is(
  (select count(*) from public.stock_de_venta_mostrador((select id from comps where clave = 'dos')))::int,
  4, 'una línea sin_stock (de Service) no aparece en el stock de la venta');
reset role;

-- El «a pedido» de la línea guardada coincide con el estado.
select is(
  (select l.a_pedido from dominio.comprobantes_venta_lineas l
    where l.comprobante_id = (select id from comps where clave = 'dos') and l.producto_id = 'b1000000-0000-0000-0000-000000000006'),
  true, 'la línea guardada de un producto a pedido es a_pedido, igual que su estado');

-- Un depósito desde el que la tienda no vende no devuelve su stock.
update dominio.comprobantes_venta_lineas set deposito_id = 'd1000000-0000-0000-0000-000000000003'
 where comprobante_id = (select id from comps where clave = 'uno');
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select is(
  (select s.disponible || ':' || s.estado_stock from public.stock_de_venta_mostrador((select id from comps where clave = 'uno')) s),
  '0:sin_stock', 'una línea con un depósito que la tienda no usa no expone su stock');

-- El nivel es por empresa, no el global: `mixto` edita ventas en E1 y solo lee en E2.
select pg_temp.como('f1000000-0000-0000-0000-000000000001');
insert into comps (clave, id)
select 'e2', c.id from public.crear_comprobante('factura', 'a1000000-0000-0000-0000-000000000002',
  (select id from dominio.clientes where organizacion_id = '11111111-1111-1111-1111-111111111111' and es_consumidor_final),
  'mostrador', (now() at time zone 'America/Argentina/Buenos_Aires')::date) c;
select pg_temp.como('f1000000-0000-0000-0000-000000000004');
select lives_ok($$select * from public.stock_de_venta_mostrador((select id from comps where clave = 'uno'))$$,
  'quien edita ventas en la tienda del comprobante (E1) lo consulta');
select throws_ok($$select * from public.stock_de_venta_mostrador((select id from comps where clave = 'e2'))$$,
  '42501', 'No se puede consultar el stock de esta venta', 'quien solo lee ventas en la tienda del comprobante (E2) responde 42501 aunque edite en otra');

-- Guardas: un único 42501 con el mismo mensaje.
select throws_ok($$select * from public.stock_de_venta_mostrador('99999999-9999-9999-9999-999999999999')$$,
  '42501', 'No se puede consultar el stock de esta venta', 'un comprobante inexistente responde 42501');
select throws_ok($$select * from public.stock_de_venta_mostrador(null)$$,
  '42501', 'No se puede consultar el stock de esta venta', 'un id nulo responde 42501');

select pg_temp.como('f1000000-0000-0000-0000-000000000003');
select throws_ok($$select * from public.stock_de_venta_mostrador((select id from comps where clave = 'dos'))$$,
  '42501', 'No se puede consultar el stock de esta venta', 'sin ventas en edición en la tienda responde 42501');

select pg_temp.como('f2000000-0000-0000-0000-000000000001');
select throws_ok($$select * from public.stock_de_venta_mostrador((select id from comps where clave = 'dos'))$$,
  '42501', 'No se puede consultar el stock de esta venta', 'el comprobante de otra organización responde 42501 igual que uno inexistente');

-- Una venta confirmada deja de ser consultable.
reset role;
update dominio.comprobantes_venta set estado = 'anulada' where id = (select id from comps where clave = 'dos');
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.stock_de_venta_mostrador((select id from comps where clave = 'dos'))$$,
  '42501', 'No se puede consultar el stock de esta venta', 'un comprobante que ya no es borrador responde 42501');

-- Sin sesión.
reset role;
select set_config('request.jwt.claims', '', true);
set local role authenticated;
select throws_ok($$select * from public.stock_de_venta_mostrador((select id from comps where clave = 'uno'))$$,
  '42501', 'No se puede consultar el stock de esta venta', 'sin sesión responde 42501');
reset role;

select * from finish();
rollback;
