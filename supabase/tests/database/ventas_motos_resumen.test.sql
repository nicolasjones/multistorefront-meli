-- MSF-1122 · F-VTA-51 (MSF-1126): resumen de la mercadería en la calle por mensajero (`resumen_mercaderia_motos`).
--
-- Cubre: el agrupado sin distinguir mayúsculas ni espacios, la cuenta de «en la calle» (renglones «lleva» sin resultado) y de «no
-- aparecieron», que lo traído («trae») no suma, el recálculo al cerrar cada producto, el filtro de tienda, el alcance por empresas
-- accesibles (un Operador de otra tienda no ve lo ajeno), el aislamiento por organización, la lectura con `ventas` en lectura
-- (Consulta) y los privilegios de la RPC (sin `anon`).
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
  ('b1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'Moto', 'moto');

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('90000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joystick', 'JOY-1', 'ARS', 1000),
  ('90000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Cable HDMI', 'CAB-1', 'ARS', 500),
  ('90000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Teclado', 'TEC-1', 'ARS', 800);
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, activo) values
  ('90000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Remera', 'REM-1', 'ARS', 100, true),
  ('90000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Discontinuado', 'DIS-1', 'ARS', 100, false);
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('90000000-0000-0000-0000-0000000000f2', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'AJE-1', 'ARS', 100);
insert into dominio.producto_variantes (organizacion_id, producto_id, nombre, codigo, orden) values
  ('11111111-1111-1111-1111-111111111111', '90000000-0000-0000-0000-000000000003', 'Talle M', 'REM-1-M', 1);

-- F1: factura confirmada con moto en San Javucho.
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, confirmado_en, envio_id) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000001', '2027-02-01', 'confirmada', 1000, 1000, now(), 'b1000000-0000-0000-0000-00000000000a');

-- La factura F1 lleva 1 Joystick: la Venta copia ese renglón como mercadería, pero NO descuenta stock (ya salió con la factura).
insert into dominio.comprobantes_venta_lineas
  (id, organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, escala, deposito_id, subtotal_sin_iva, iva)
values ('1a000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 1,
        '90000000-0000-0000-0000-000000000001', 'Joystick', 1, 100, 'x1',
        (select d.id from dominio.depositos d where d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto), 100, 0);


create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;




create function pg_temp.resumen(p_empresa uuid default null) returns text language sql as $$
  select coalesce(string_agg(r.mensajero || ':' || r.en_calle || ':' || r.no_aparecieron, ' | ' order by lower(r.mensajero)), '')
    from public.resumen_mercaderia_motos(p_empresa) r
$$;

create temp table datos as
select (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto) as principal,
       (select id from dominio.motivos_movimiento where organizacion_id = '11111111-1111-1111-1111-111111111111' and nombre = 'Compra a proveedor') as motivo_compra;
grant select on datos to authenticated;

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.registrar_movimiento_stock('90000000-0000-0000-0000-000000000001', 'entrada', 10, (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));
select public.registrar_movimiento_stock('90000000-0000-0000-0000-000000000002', 'entrada', 5, (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));
reset role;

-- Juan: un Cambio con 2 Joystick y 1 Cable, y otro con 1 Joystick cargado como « juan » (otra grafía del mismo mensajero).
-- Ana: una Venta de F1 (1 Joystick). Luis: un Cambio de 1 Cable en la otra tienda.
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
  p_empresa => 'a1000000-0000-0000-0000-00000000000a',
  p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":2},{"producto_id":"90000000-0000-0000-0000-000000000002","cantidad":1}]'::jsonb);
select public.registrar_envio_moto(p_mensajero => '  juan ', p_motivo => 'cambio', p_cliente => 'Pedro',
  p_empresa => 'a1000000-0000-0000-0000-00000000000a',
  p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1}]'::jsonb);
select public.registrar_envio_moto('f1000000-0000-0000-0000-000000000001', 'Ana', null, 10, 0, false);
select pg_temp.como('d1000000-0000-0000-0000-000000000013');
select public.registrar_envio_moto(p_mensajero => 'Luis', p_motivo => 'cambio', p_cliente => 'Sofía',
  p_empresa => 'a1000000-0000-0000-0000-00000000000b',
  p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000002","cantidad":1}]'::jsonb);
reset role;

create temp table ids as
select (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.cliente_nombre = 'Marta' and i.producto_id = '90000000-0000-0000-0000-000000000001') as joy2,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.cliente_nombre = 'Marta' and i.producto_id = '90000000-0000-0000-0000-000000000002') as cab,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.cliente_nombre = 'Pedro') as joy1,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.motivo = 'venta') as venta_joy,
       (select id from dominio.envios_moto where cliente_nombre = 'Marta') as cambio_juan;
grant select on ids to authenticated;

-- ============================================================================
-- Agrupado, cuenta y filtro de tienda
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(pg_temp.resumen(), 'Ana:1:0 | Juan:4:0 | Luis:1:0',
  'el Administrador ve a cada mensajero una sola vez (Juan y « juan » se suman) con sus unidades en la calle');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000a'), 'Ana:1:0 | Juan:4:0', 'con el filtro de San Javucho no aparece Luis');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000b'), 'Luis:1:0', 'con el filtro de Mundo JC solo aparece Luis');

-- Lo traído por el cliente no es mercadería en la calle.
select public.agregar_item_trae_envio_moto((select cambio_juan from ids), '90000000-0000-0000-0000-000000000005');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000a'), 'Ana:1:0 | Juan:4:0', 'un renglón «trae» abierto no suma a lo que está en la calle');

-- ============================================================================
-- Recálculo al cerrar
-- ============================================================================

select public.cerrar_item_envio_moto((select joy2 from ids), 'volvio');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000a'), 'Ana:1:0 | Juan:2:0', 'al volver 2 Joystick, Juan queda con 2 en la calle');
select public.cerrar_item_envio_moto((select cab from ids), 'no_aparecio');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000a'), 'Ana:1:0 | Juan:1:1',
  'lo que no aparece sale de «en la calle» y se cuenta en «No aparecieron» a nombre del mensajero');
select public.cerrar_item_envio_moto((select joy1 from ids), 'entregado');
select public.cerrar_item_envio_moto((select venta_joy from ids), 'entregado');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000a'), 'Juan:0:1',
  'entregado no suma; el mensajero sin nada en la calle ni sin aparecer sale del resumen, y Juan queda con lo que no apareció');
reset role;

-- ============================================================================
-- Alcance: tienda, lectura y organización
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select is(pg_temp.resumen(), 'Juan:0:1', 'el Operador de San Javucho no ve lo de otra tienda');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000b'), '', 'pedir la tienda ajena no devuelve nada');
reset role;

select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select is(pg_temp.resumen('a1000000-0000-0000-0000-00000000000a'), 'Juan:0:1', 'Consulta (ventas en lectura) puede ver el resumen de su tienda');
reset role;

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(pg_temp.resumen(), '', 'otra organización no ve nada de esta');
reset role;

-- ============================================================================
-- Sin acceso a Ventas, sin membresía y anónimo: 42501
-- ============================================================================

-- Consulta sin la sección Ventas: la RPC lo rechaza aunque esté asignada a la tienda.
reset role;
update public.permisos_rol set nivel = 'ninguno'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'consulta' and seccion = 'ventas';
select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select throws_ok($$select * from public.resumen_mercaderia_motos()$$, '42501', null, 'sin acceso a Ventas no ve el resumen');
reset role;

-- Una persona autenticada sin membresía en ninguna organización.
insert into auth.users (id, email) values ('d3000000-0000-0000-0000-000000000001', 'sin-membresia@example.com');
select pg_temp.como('d3000000-0000-0000-0000-000000000001');
select throws_ok($$select * from public.resumen_mercaderia_motos()$$, '42501', null, 'sin membresía no ve el resumen');
reset role;

-- Anónimo: la RPC no está concedida.
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select throws_ok($$select * from public.resumen_mercaderia_motos()$$, '42501', null, 'anon no ejecuta el resumen');
reset role;

-- ============================================================================
-- Privilegios
-- ============================================================================

select ok(not has_function_privilege('anon', 'public.resumen_mercaderia_motos(uuid)', 'execute'), 'anon no ejecuta el resumen');
select ok(has_function_privilege('authenticated', 'public.resumen_mercaderia_motos(uuid)', 'execute'), 'authenticated ejecuta el resumen');

select * from finish();
rollback;
