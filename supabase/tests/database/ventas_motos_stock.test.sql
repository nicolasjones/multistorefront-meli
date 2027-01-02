-- MSF-1122 · F-VTA-49 (MSF-1124): el Cambio descuenta stock al registrarse.
--
-- Cubre: descuento exacto con el motivo «Envío en moto» y el id del movimiento en el renglón; el código no comprueba el permiso
-- de Stock (S8); atomicidad con dos productos; stock insuficiente (`23514`, sin envío ni movimientos); tope de 20
-- renglones y 999 unidades, productos ajenos, inactivos o con variantes (`22023`); Venta y Devolución sin movimientos; editar
-- un envío no toca el stock; y que la rutina de movimiento no la ejecuta ningún rol de la aplicación.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'mostrador-uno@example.com'),
  ('d1000000-0000-0000-0000-000000000005', 'consulta-uno@example.com'),
  ('d1000000-0000-0000-0000-000000000012', 'operador-a-uno@example.com'),
  ('d1000000-0000-0000-0000-000000000013', 'operador-b-uno@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'mostrador', 'activo'),
  ('d1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('d1000000-0000-0000-0000-000000000012', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('d1000000-0000-0000-0000-000000000013', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Mundo JC'),
  ('a2000000-0000-0000-0000-00000000000c', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');

-- Mostrador, Consulta y el Operador A trabajan en San Javucho; el Operador B, en Mundo JC.
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'mostrador'),
  ('d1000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d1000000-0000-0000-0000-000000000012', 'a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000013', 'a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'operador');

insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente Uno', 'minorista');

insert into dominio.formas_envio (id, organizacion_id, empresa_id, nombre, tipo) values
  ('b1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'Moto', 'moto'),
  ('b1000000-0000-0000-0000-00000000000c', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'Moto', 'moto');

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('90000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joystick', 'JOY-1', 'ARS', 1000),
  ('90000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Cable HDMI', 'CAB-1', 'ARS', 500);

-- F1 y F2: facturas confirmadas con moto en San Javucho; F6: en Mundo JC.
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, confirmado_en, envio_id) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000001', '2027-02-01', 'confirmada', 1000, 1000, now(), 'b1000000-0000-0000-0000-00000000000a'),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000002', '2027-02-02', 'confirmada', 500, 500, now(), 'b1000000-0000-0000-0000-00000000000a'),
  ('f1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000006', '2027-02-06', 'confirmada', 900, 900, now(), 'b1000000-0000-0000-0000-00000000000c');


-- La factura F1 lleva 1 Joystick: la Venta copia ese renglón como mercadería, pero NO descuenta stock (ya salió con la factura).
insert into dominio.comprobantes_venta_lineas
  (id, organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, escala, deposito_id, subtotal_sin_iva, iva)
values ('1a000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 1,
        '90000000-0000-0000-0000-000000000001', 'Joystick', 1, 100, 'x1',
        (select d.id from dominio.depositos d where d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto), 100, 0);

-- 20 productos con 1 unidad de stock cada uno (el borde del tope de renglones) y uno con 999 (el borde de la cantidad).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('91000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Lote ' || n, 'LOT-' || n, 'ARS', 10
  from generate_series(1, 20) n;
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('92000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Mucho stock', 'MUCHO-1', 'ARS', 10);

-- Un producto con variantes y otro inactivo (no se pueden enviar por cambio).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, activo) values
  ('90000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Remera', 'REM-1', 'ARS', 100, true),
  ('90000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Discontinuado', 'DIS-1', 'ARS', 100, false);
insert into dominio.producto_variantes (organizacion_id, producto_id, nombre, codigo, orden) values
  ('11111111-1111-1111-1111-111111111111', '90000000-0000-0000-0000-000000000003', 'Talle M', 'REM-1-M', 1);
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('90000000-0000-0000-0000-0000000000f2', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'AJE-1', 'ARS', 100);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;


create function pg_temp.detalle_error(p_sql text) returns text language plpgsql as $$
declare v_detalle text;
begin
  execute p_sql;
  return 'sin error';
exception when others then
  get stacked diagnostics v_detalle = pg_exception_detail;
  return nullif(v_detalle, '');
end $$;

create temp table datos as
select (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto) as principal,
       (select id from dominio.motivos_movimiento where organizacion_id = '11111111-1111-1111-1111-111111111111' and nombre = 'Compra a proveedor') as motivo_compra;
grant select on datos to authenticated;

-- Stock inicial (como Administrador): 10 Joystick y 1 Cable.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.registrar_movimiento_stock('90000000-0000-0000-0000-000000000001', 'entrada', 10, (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));
select public.registrar_movimiento_stock('90000000-0000-0000-0000-000000000002', 'entrada', 1, (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));

do $$
declare n integer;
begin
  for n in 1..20 loop
    perform public.registrar_movimiento_stock(('91000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, 'entrada', 1,
      (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));
  end loop;
end $$;
select public.registrar_movimiento_stock('92000000-0000-0000-0000-000000000001', 'entrada', 999, (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));

select pg_temp.como('d1000000-0000-0000-0000-000000000012');

-- ============================================================================
-- Descuento exacto
-- ============================================================================

select lives_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":2}]'::jsonb)$$,
  'un Operador registra un Cambio con stock suficiente'
);
reset role;
select is((select cantidad from dominio.existencias where producto_id = '90000000-0000-0000-0000-000000000001'), 8,
  'el stock del Joystick bajó exactamente 2');
select is(
  (select m.diferencia || '|' || m.tipo || '|' || m.origen || '|' || mo.nombre
     from dominio.movimientos_stock m join dominio.motivos_movimiento mo on mo.id = m.motivo_id
    where m.origen = 'envio_moto'),
  '-2|salida|envio_moto|Envío en moto', 'queda una salida de 2 con el motivo «Envío en moto»');
select is(
  (select i.movimiento_salida_id is not distinct from m.id and i.sentido = 'lleva' and i.cantidad = 2
     from dominio.envios_moto_items i, dominio.movimientos_stock m where m.origen = 'envio_moto'),
  true, 'el id del movimiento queda en el renglón que lleva');
select is((select e.motivo || '|' || e.cliente_nombre from dominio.envios_moto e where e.motivo = 'cambio'), 'cambio|Marta',
  'el envío quedó como Cambio con su cliente');
select is((select m.deposito_id from dominio.movimientos_stock m where m.origen = 'envio_moto'), (select principal from datos),
  'el movimiento sale del depósito por defecto');
select matches((select m.nota from dominio.movimientos_stock m where m.origen = 'envio_moto'), '^Envío en moto [0-9a-f]{8}$',
  'la nota del movimiento es solo la referencia del envío: no lleva el nombre del cliente');
select is(
  (select count(*)::int from pg_proc p where p.pronamespace in ('public'::regnamespace, 'private'::regnamespace)
     and p.proname in ('registrar_envio_moto', 'mover_stock_envio_moto') and p.prosrc ~ 'nivel_seccion'),
  0, 'S8: ni registrar_envio_moto ni la rutina de movimiento comprueban el permiso de Stock');

-- ============================================================================
-- Stock insuficiente y atomicidad
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":100}]'::jsonb)$$,
  '23514', null, 'sin stock suficiente el Cambio se rechaza'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1},{"producto_id":"90000000-0000-0000-0000-000000000002","cantidad":5}]'::jsonb)$$,
  '23514', null, 'si el segundo producto no alcanza se rechaza todo'
);
reset role;
select is((select cantidad from dominio.existencias where producto_id = '90000000-0000-0000-0000-000000000001'), 8,
  'todo o nada: el primer producto no se descontó');
select is((select count(*)::int from dominio.movimientos_stock where origen = 'envio_moto'), 1, 'no quedó ningún movimiento extra');
select is((select count(*)::int from dominio.envios_moto where motivo = 'cambio'), 1, 'no quedó ningún envío extra');
select is((select count(*)::int from dominio.envios_moto_items), 1, 'no quedó ningún renglón extra');
select matches(
  (select detalle from public.registro_actividad where tipo = 'envio_moto.registrado' and detalle like '%por cambio%'),
  'Joystick ×2', 'el evento del Cambio nombra los productos y cantidades que salieron del stock');


-- ============================================================================
-- Validaciones de los productos (22023)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '22023', null, 'un Cambio sin productos se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a', p_items => '[]'::jsonb)$$,
  '22023', null, 'una lista vacía se rechaza');
select throws_ok(
  format($$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a', p_items => %L::jsonb)$$,
    (select jsonb_agg(jsonb_build_object('producto_id', '90000000-0000-0000-0000-000000000001', 'cantidad', 1))::text from generate_series(1, 21))),
  '22023', null, 'más de 20 renglones se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1000}]'::jsonb)$$,
  '22023', null, 'más de 999 unidades se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":500},{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":500}]'::jsonb)$$,
  '22023', null, 'el mismo producto repetido no puede pasar de 999 en total');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":0}]'::jsonb)$$,
  '22023', null, 'una cantidad cero se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1.5}]'::jsonb)$$,
  '22023', null, 'una cantidad con decimales se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"no-es-un-uuid","cantidad":1}]'::jsonb)$$,
  '22023', null, 'un identificador inválido se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-0000000000f2","cantidad":1}]'::jsonb)$$,
  '22023', null, 'un producto de otra organización se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000004","cantidad":1}]'::jsonb)$$,
  '22023', null, 'un producto inactivo se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000003","cantidad":1}]'::jsonb)$$,
  '22023', null, 'un producto con variantes se rechaza');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1}]'::jsonb)$$,
  '22023', null, 'una Devolución sigue sin admitir productos');

-- ============================================================================
-- Permisos
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1}]'::jsonb)$$,
  '42501', null, 'Consulta no registra un Cambio');
select pg_temp.como('d1000000-0000-0000-0000-000000000013');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1}]'::jsonb)$$,
  '42501', null, 'un Operador de otra tienda no registra un Cambio en esta');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-0000000000aa","cantidad":1}]'::jsonb)$$,
  '42501', null, 'sin permiso se responde 42501 aunque el producto no exista: no se sondean productos');
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":500}]'::jsonb)$$,
  '23514', 'No hay stock suficiente', 'el error de stock no lleva el detalle del saldo');
select is(
  pg_temp.detalle_error($$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":500}]'::jsonb)$$),
  null, 'el error de stock no trae `detail` con las unidades disponibles');
reset role;
select is(
  (select array_agg(r order by r) from unnest(array['public', 'anon', 'authenticated']) r
    where has_function_privilege(r, 'private.mover_stock_envio_moto(uuid, uuid, uuid, uuid, integer, text)', 'execute')),
  null, 'ningún rol de la aplicación ejecuta la rutina que mueve el stock');
select is(
  (select count(*)::int from pg_proc where proname = 'registrar_envio_moto' and pronamespace = 'public'::regnamespace
      and has_function_privilege('anon', oid, 'execute')),
  0, 'anon no ejecuta registrar_envio_moto');

-- ============================================================================
-- Venta y Devolución no mueven stock; editar tampoco
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select lives_ok(
  $$select public.registrar_envio_moto('f1000000-0000-0000-0000-000000000001', 'Ana', null, 10, 0, false)$$,
  'se registra una Venta');
select is(
  (select count(*)::int from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id where e.motivo = 'venta'),
  1, 'la Venta copió su renglón como mercadería (y aun así no mueve stock)');
select lives_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  'se registra una Devolución');
select lives_ok(
  format($$select public.actualizar_envio_moto(%L, 'Juan Perez', 'G-1', 20, 150, true, %L)$$,
    (select id from dominio.envios_moto where motivo = 'cambio'),
    (select updated_at from dominio.envios_moto where motivo = 'cambio')),
  'se edita el Cambio (mensajero, guía, costo, abono y Enviado)');
reset role;
select is((select count(*)::int from dominio.movimientos_stock where origen = 'envio_moto'), 1,
  'la Venta, la Devolución y la edición no generaron movimientos');
select is((select cantidad from dominio.existencias where producto_id = '90000000-0000-0000-0000-000000000001'), 8,
  'el stock del Joystick sigue en 8');
select is(
  (select count(*)::int from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id where e.motivo = 'cambio'),
  1, 'la edición no tocó la mercadería del Cambio');

-- ============================================================================
-- Idempotencia de la rutina
-- ============================================================================

select is(
  private.mover_stock_envio_moto('11111111-1111-1111-1111-111111111111',
    (select id from dominio.envios_moto where motivo = 'cambio'),
    (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id where e.motivo = 'cambio' limit 1),
    '90000000-0000-0000-0000-000000000001', 2, 'salida'),
  false, 'repetir la salida del mismo renglón no mueve nada');
select is((select cantidad from dominio.existencias where producto_id = '90000000-0000-0000-0000-000000000001'), 8,
  'el stock no se descontó dos veces');

-- Los bordes que sí se aceptan: exactamente 20 renglones y exactamente 999 unidades en uno.
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select lives_ok(
  format($$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a', p_items => %L::jsonb)$$,
    (select jsonb_agg(jsonb_build_object('producto_id', ('91000000-0000-0000-0000-' || lpad(n::text, 12, '0')), 'cantidad', 1))::text from generate_series(1, 20) n)),
  'exactamente 20 renglones se aceptan');
select lives_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"92000000-0000-0000-0000-000000000001","cantidad":999}]'::jsonb)$$,
  'exactamente 999 unidades en un renglón se aceptan');
reset role;
select is((select cantidad from dominio.existencias where producto_id = '92000000-0000-0000-0000-000000000001'), 0, 'salieron las 999 unidades');
select is((select sum(cantidad)::int from dominio.existencias where producto_id::text like '91000000-%'), 0, 'salieron los 20 productos');

select * from finish();
rollback;
