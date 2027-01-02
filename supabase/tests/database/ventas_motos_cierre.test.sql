-- MSF-1122 · F-VTA-50 (MSF-1125): cierre por producto de la mercadería de un envío en moto.
--
-- Cubre: cada resultado por motivo (Cambio: «Volvió» suma stock; Venta: «Volvió» no lo mueve; «Entregado», «No apareció» y «Fallado»
-- no lo mueven; «En buen estado» de lo traído lo suma); idempotencia y `55000`; un resultado que no corresponde al sentido;
-- `42501` (Consulta; Operador sin Stock no suma stock con «En buen estado»); producto o envío de otra tienda u organización
-- (no encontrado); alta de «trae» con sus topes, variantes y productos inactivos; la etiqueta de Mercadería por prioridad; los
-- eventos sin el cliente; y los privilegios de las RPC. El doble cierre simultáneo no se puede probar en una sola sesión: la
-- exclusión la da el bloqueo `for update` del renglón y la referencia única del movimiento.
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

-- Stock inicial (como Administrador): 10 Joystick y 5 Cable. El Teclado arranca sin stock.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.registrar_movimiento_stock('90000000-0000-0000-0000-000000000001', 'entrada', 10, (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));
select public.registrar_movimiento_stock('90000000-0000-0000-0000-000000000002', 'entrada', 5, (select motivo_compra from datos), null, (now() at time zone 'America/Argentina/Buenos_Aires')::date, (select principal from datos));
reset role;

create function pg_temp.stock(p_producto uuid) returns integer language sql as $$
  select coalesce((select sum(e.cantidad)::integer from dominio.existencias e where e.producto_id = p_producto), 0)
$$;

-- El Operador A registra un Cambio con 2 Joystick y 1 Cable, y una Venta de F1 (con un Joystick).
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
  p_empresa => 'a1000000-0000-0000-0000-00000000000a',
  p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":2},{"producto_id":"90000000-0000-0000-0000-000000000002","cantidad":1}]'::jsonb);
select public.registrar_envio_moto('f1000000-0000-0000-0000-000000000001', 'Ana', null, 10, 0, false);
select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta',
  p_empresa => 'a1000000-0000-0000-0000-00000000000a');
reset role;

create temp table ids as
select (select id from dominio.envios_moto where motivo = 'cambio') as cambio,
       (select id from dominio.envios_moto where motivo = 'venta') as venta,
       (select id from dominio.envios_moto where motivo = 'devolucion') as devolucion,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.motivo = 'cambio' and i.producto_id = '90000000-0000-0000-0000-000000000001') as joy,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.motivo = 'cambio' and i.producto_id = '90000000-0000-0000-0000-000000000002') as cab,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.motivo = 'venta') as venta_joy;
grant select on ids to authenticated;

create function pg_temp.etiqueta(p_envio uuid) returns text language sql as $$
  select l.mercaderia from public.listar_envios_moto() l where l.id = p_envio
$$;


-- ============================================================================
-- Antes de cerrar nada
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select is(pg_temp.etiqueta((select cambio from ids)), '3 en la calle', 'el Cambio recién registrado: 3 unidades en la calle');
select is(pg_temp.etiqueta((select venta from ids)), '1 en la calle', 'la Venta con su renglón copiado: 1 en la calle');
select is(pg_temp.etiqueta((select devolucion from ids)), 'A retirar', 'una Devolución sin nada traído: A retirar');
reset role;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000001'), 8, 'el Cambio descontó 2 Joystick');

-- ============================================================================
-- Cambio · «Volvió» suma stock, una sola vez
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select results_eq(
  $$select resultado, movio_stock from public.cerrar_item_envio_moto((select joy from ids), 'volvio')$$,
  $$values ('volvio'::text, true)$$,
  'Volvió en un Cambio cierra el producto y mueve stock');
reset role;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000001'), 10, 'los 2 Joystick volvieron al stock');
select is(
  (select count(*)::int from dominio.movimientos_stock m
    join dominio.motivos_movimiento mo on mo.id = m.motivo_id
   where m.origen = 'envio_moto' and m.tipo = 'entrada' and mo.nombre = 'Devolución de envío en moto'),
  1, 'hay una entrada con el motivo «Devolución de envío en moto»');
select isnt((select movimiento_entrada_id from dominio.envios_moto_items where id = (select joy from ids)), null,
  'el renglón guarda el movimiento de entrada');

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select results_eq(
  $$select resultado, movio_stock from public.cerrar_item_envio_moto((select joy from ids), 'volvio')$$,
  $$values ('volvio'::text, false)$$,
  'repetir el mismo resultado es idempotente y no mueve stock');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select joy from ids), 'entregado')$$,
  '55000', null, 'un resultado distinto sobre un producto cerrado responde 55000');
reset role;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000001'), 10, 'el stock sigue en 10 tras repetir');
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'envio_moto.item_cerrado'), 1,
  'repetir el cierre no deja un evento nuevo');

-- ============================================================================
-- Cambio · «No apareció»: el stock queda descontado y la unidad pendiente
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select is(pg_temp.etiqueta((select cambio from ids)), '1 en la calle', 'queda 1 unidad en la calle (el Cable)');
select results_eq(
  $$select resultado, movio_stock from public.cerrar_item_envio_moto((select cab from ids), 'no_aparecio')$$,
  $$values ('no_aparecio'::text, false)$$,
  'No apareció se cierra sin mover stock');
select is(pg_temp.etiqueta((select cambio from ids)), '1 sin aparecer', 'la etiqueta pasa a «1 sin aparecer»');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select cab from ids), 'volvio')$$,
  '55000', null, 'lo que no apareció no se reabre');
reset role;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000002'), 4, 'el Cable sigue descontado');

-- ============================================================================
-- Resultado que no corresponde al sentido
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select venta_joy from ids), 'buen_estado')$$,
  '22023', null, 'lo que lleva no se cierra como «en buen estado»');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select venta_joy from ids), 'inventado')$$,
  '22023', null, 'un resultado desconocido responde 22023');

-- ============================================================================
-- Venta · «Volvió» no mueve stock; «Entregado» solo cierra
-- ============================================================================

select results_eq(
  $$select resultado, movio_stock from public.cerrar_item_envio_moto((select venta_joy from ids), 'volvio')$$,
  $$values ('volvio'::text, false)$$,
  'Volvió en una Venta no mueve stock (se repone con nota de crédito)');
select is(pg_temp.etiqueta((select venta from ids)), 'Cerrado', 'la Venta con todo cerrado: Cerrado');
reset role;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000001'), 10, 'el stock del Joystick no cambió con la Venta');

-- ============================================================================
-- Lo que trae el cliente
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select lives_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  'se suma un producto que trajo el cliente');
select is(pg_temp.etiqueta((select devolucion from ids)), 'Trajo: revisar', 'lo traído sin revisar: Trajo: revisar');
select lives_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  'se suma un segundo producto traído');
reset role;
create temp table trae as
select (array_agg(i.id order by i.created_at, i.id))[1] as uno, (array_agg(i.id order by i.created_at, i.id))[2] as dos
  from dominio.envios_moto_items i where i.envio_id = (select devolucion from ids) and i.sentido = 'trae';
grant select on trae to authenticated;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000005'), 0, 'sumar lo traído no mueve stock');

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select results_eq(
  $$select resultado, movio_stock from public.cerrar_item_envio_moto((select uno from trae), 'buen_estado')$$,
  $$values ('buen_estado'::text, true)$$,
  'En buen estado suma al stock');
select results_eq(
  $$select resultado, movio_stock from public.cerrar_item_envio_moto((select dos from trae), 'fallado')$$,
  $$values ('fallado'::text, false)$$,
  'Fallado se aparta sin mover stock');
select is(pg_temp.etiqueta((select devolucion from ids)), 'Cerrado', 'todo lo traído revisado: Cerrado');
reset role;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000005'), 1, 'solo el producto en buen estado entró al stock');

-- ============================================================================
-- Permisos
-- ============================================================================

-- Un Operador con Ventas en edición pero sin Stock en edición no suma stock con «En buen estado» (sí puede cerrar como fallado).
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel)
values ('11111111-1111-1111-1111-111111111111', 'operador', 'stock', 'lectura')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select lives_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  'agregar lo traído no exige Stock');
reset role;
create temp table trae3 as
select i.id from dominio.envios_moto_items i
 where i.envio_id = (select devolucion from ids) and i.sentido = 'trae' and i.resultado is null;
grant select on trae3 to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select id from trae3), 'buen_estado')$$,
  '42501', null, 'sin permiso de Stock no se suma stock con «En buen estado»');
reset role;
select is(pg_temp.stock('90000000-0000-0000-0000-000000000005'), 1, 'el stock del Teclado no cambió');
select is((select resultado from dominio.envios_moto_items where id = (select id from trae3)), null, 'el producto sigue abierto');
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select lives_ok(
  $$select public.cerrar_item_envio_moto((select id from trae3), 'fallado')$$,
  'sin permiso de Stock sí se puede cerrar como fallado');
reset role;
update public.permisos_rol set nivel = 'edicion'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'stock';

-- Consulta no cierra ni agrega.
select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select joy from ids), 'entregado')$$,
  '42501', null, 'Consulta no cierra mercadería');
select throws_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  '42501', null, 'Consulta no suma mercadería');

-- Mostrador tiene Ventas en edición en la tienda pero no el rol de operador: no cierra ni suma (la regla de FR-020).
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select joy from ids), 'entregado')$$,
  '42501', null, 'Mostrador (sin rol de operador) no cierra mercadería');
select throws_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  '42501', null, 'Mostrador (sin rol de operador) no suma mercadería');

-- El Administrador sí suma y cierra.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  'el Administrador suma lo traído');
reset role;
create temp table trae_admin as
select i.id from dominio.envios_moto_items i
 where i.envio_id = (select devolucion from ids) and i.sentido = 'trae' and i.resultado is null;
grant select on trae_admin to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.cerrar_item_envio_moto((select id from trae_admin), 'fallado')$$,
  'el Administrador cierra lo traído');

-- Un Operador de otra tienda y un Administrador de otra organización: el renglón no existe para ellos.
select pg_temp.como('d1000000-0000-0000-0000-000000000013');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select id from trae3), 'entregado')$$,
  'P0002', null, 'un Operador de otra tienda no encuentra el renglón');
select throws_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  'P0002', null, 'un Operador de otra tienda no encuentra el envío');
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select joy from ids), 'entregado')$$,
  'P0002', null, 'otra organización no encuentra el renglón');
reset role;


-- ============================================================================
-- Prioridad de la etiqueta de Mercadería (FR-023): en la calle > sin aparecer > Trajo: revisar
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select public.registrar_envio_moto(p_mensajero => 'Luis', p_motivo => 'cambio', p_cliente => 'Marta',
  p_empresa => 'a1000000-0000-0000-0000-00000000000a',
  p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1},{"producto_id":"90000000-0000-0000-0000-000000000002","cantidad":1}]'::jsonb);
reset role;
create temp table ids2 as
select (select id from dominio.envios_moto where mensajero = 'Luis') as cambio,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.mensajero = 'Luis' and i.producto_id = '90000000-0000-0000-0000-000000000001') as joy,
       (select i.id from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id
         where e.mensajero = 'Luis' and i.producto_id = '90000000-0000-0000-0000-000000000002') as cab;
grant select on ids2 to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select public.cerrar_item_envio_moto((select cab from ids2), 'no_aparecio');
select is(pg_temp.etiqueta((select cambio from ids2)), '1 en la calle', 'con unidades abiertas y otra sin aparecer gana «en la calle»');
select public.cerrar_item_envio_moto((select joy from ids2), 'entregado');
select is(pg_temp.etiqueta((select cambio from ids2)), '1 sin aparecer', 'sin unidades abiertas queda «sin aparecer»');
select public.agregar_item_trae_envio_moto((select cambio from ids2), '90000000-0000-0000-0000-000000000005');
select is(pg_temp.etiqueta((select cambio from ids2)), '1 sin aparecer', 'con lo no aparecido y lo traído sin revisar gana «sin aparecer»');
reset role;
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  $$select public.cerrar_item_envio_moto((select i.id from dominio.envios_moto_items i where i.envio_id = (select cambio from ids2) and i.sentido = 'trae'), 'entregado')$$,
  '22023', null, 'lo que trae el cliente no se cierra como «entregado»');
reset role;

-- ============================================================================
-- Alta de lo traído: topes y productos no válidos
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000003')$$,
  '22023', null, 'un producto con variantes se rechaza');
select throws_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000004')$$,
  '22023', null, 'un producto inactivo se rechaza');
select throws_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-0000000000f2')$$,
  '22023', null, 'un producto de otra organización se rechaza');
-- Ya hay 4 renglones «trae»: se llega a 20 y el 21.º se rechaza.
do $$
declare n integer;
begin
  for n in 1..16 loop
    perform public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005');
  end loop;
end $$;
select throws_ok(
  $$select public.agregar_item_trae_envio_moto((select devolucion from ids), '90000000-0000-0000-0000-000000000005')$$,
  '22023', null, 'el renglón 21 de lo traído se rechaza');
reset role;
select is((select count(*)::int from dominio.envios_moto_items where envio_id = (select devolucion from ids) and sentido = 'trae'), 20,
  'el envío quedó con exactamente 20 renglones «trae»');

-- ============================================================================
-- Eventos sin el cliente, y privilegios
-- ============================================================================

select cmp_ok((select count(*)::int from public.registro_actividad where tipo = 'envio_moto.item_agregado'), '>=', 20,
  'cada alta de lo traído deja su evento');
select is((select count(*)::int from public.registro_actividad
            where tipo in ('envio_moto.item_cerrado', 'envio_moto.item_agregado') and detalle like '%Marta%'), 0,
  'los eventos no llevan el nombre del cliente');
select is(has_function_privilege('anon', 'public.cerrar_item_envio_moto(uuid, text)', 'execute'), false, 'anon no cierra mercadería');
select is(has_function_privilege('anon', 'public.agregar_item_trae_envio_moto(uuid, uuid)', 'execute'), false, 'anon no suma mercadería');
select is(has_function_privilege('authenticated', 'public.cerrar_item_envio_moto(uuid, text)', 'execute'), true, 'authenticated cierra mercadería');

select * from finish();
rollback;
