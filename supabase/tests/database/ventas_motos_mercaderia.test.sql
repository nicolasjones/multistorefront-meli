-- MSF-1122 · F-VTA-48 (MSF-1123): motivo del envío en moto (Venta, Cambio, Devolución) y su mercadería.
--
-- Cubre: las columnas nuevas de `dominio.envios_moto` y su `check`; la tabla `dominio.envios_moto_items` (RLS, sin escritura
-- directa, `anon` sin privilegios, `service_role`); `registrar_envio_moto` con cada motivo (Devolución válida, Venta que copia los
-- renglones de la factura, Cambio rechazado hasta F-VTA-49, cada rechazo de FR-002, `42501` sin permiso y para `anon`);
-- `listar_envios_moto` (comprobante nulo, cliente escrito, etiqueta mínima «A retirar» / «Cerrado», aislamiento por empresa);
-- `listar_items_envio_moto`; `actualizar_envio_moto`, `rendir_envios_moto` y `resumen_motos_sin_rendir` con un envío sin
-- comprobante; y que el cliente escrito a mano NO llega al registro de actividad.
--
-- El fixture corre como postgres (RLS no aplica) y las verificaciones como «authenticated» vía request.jwt.claims. Prefijos
-- hexadecimales: a empresas, b formas de envío, c clientes, d usuarios, f comprobantes, 9 productos.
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

-- Renglones de F1: Joystick 2 + Cable 3 + Joystick 1 (el mismo producto dos veces suma 3).
insert into dominio.comprobantes_venta_lineas
  (id, organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, escala, deposito_id, subtotal_sin_iva, iva)
select x.id, '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', x.orden, x.producto_id, x.descripcion, x.cantidad, 100, 'x1',
       (select d.id from dominio.depositos d where d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto),
       100, 0
from (values
  ('1a000000-0000-0000-0000-000000000001'::uuid, 1, '90000000-0000-0000-0000-000000000001'::uuid, 'Joystick', 2),
  ('1a000000-0000-0000-0000-000000000002'::uuid, 2, '90000000-0000-0000-0000-000000000002'::uuid, 'Cable HDMI', 3),
  ('1a000000-0000-0000-0000-000000000003'::uuid, 3, '90000000-0000-0000-0000-000000000001'::uuid, 'Joystick', 1)
) x(id, orden, producto_id, descripcion, cantidad);

-- Una línea de Service (sin producto ni stock) en la misma factura: no es mercadería y no debe romper el alta.
insert into dominio.comprobantes_venta_lineas
  (id, organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, sin_stock, subtotal_sin_iva, iva)
values ('1a000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 4, null, 'Armado', 1, 50, true, 50, 0);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Esquema, RLS y grants
-- ============================================================================

select has_column('dominio', 'envios_moto', 'motivo', 'envios_moto tiene motivo');
select has_column('dominio', 'envios_moto', 'cliente_nombre', 'envios_moto tiene cliente_nombre');
select has_column('dominio', 'envios_moto', 'empresa_id', 'envios_moto tiene empresa_id');
select col_is_null('dominio', 'envios_moto', 'comprobante_id', 'comprobante_id admite nulo');
select col_not_null('dominio', 'envios_moto', 'empresa_id', 'empresa_id es obligatoria');

select ok(
  exists (select 1 from pg_class c join pg_namespace n on n.oid = c.relnamespace
           where n.nspname = 'dominio' and c.relname = 'envios_moto_items' and c.relrowsecurity),
  'envios_moto_items vive en «dominio» y tiene RLS activada'
);
select is(
  (select count(*)::int from pg_policies
    where schemaname = 'dominio' and tablename = 'envios_moto_items' and cmd <> 'SELECT'),
  0, 'envios_moto_items no tiene políticas de escritura'
);
select ok(
  not has_table_privilege('anon', 'dominio.envios_moto_items', 'select')
  and not has_table_privilege('authenticated', 'dominio.envios_moto_items', 'insert')
  and not has_table_privilege('authenticated', 'dominio.envios_moto_items', 'update')
  and not has_table_privilege('authenticated', 'dominio.envios_moto_items', 'delete')
  and has_table_privilege('authenticated', 'dominio.envios_moto_items', 'select')
  and has_table_privilege('service_role', 'dominio.envios_moto_items', 'insert'),
  'anon sin privilegios; authenticated solo lectura (sin delete); service_role opera'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('registrar_envio_moto', 'listar_envios_moto', 'listar_items_envio_moto')
      and has_function_privilege('anon', p.oid, 'execute')),
  0, 'anon no ejecuta las RPC de envíos en moto'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname in ('registrar_envio_moto', 'listar_envios_moto', 'listar_items_envio_moto')
      and p.prosecdef
      and coalesce(p.proconfig, array[]::text[]) @> array['search_path=""']),
  3, 'las tres RPC son security definer con search_path vacío'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'registrar_envio_moto'),
  1, 'hay una sola firma de registrar_envio_moto (sin sobrecarga ambigua)'
);

-- Restricciones de la tabla (se prueban como postgres, saltando RLS).
select throws_ok(
  $$insert into dominio.envios_moto (organizacion_id, motivo, comprobante_id, mensajero)
    values ('11111111-1111-1111-1111-111111111111', 'otro', 'f1000000-0000-0000-0000-000000000001', 'X')$$,
  '23514', null, 'el motivo tiene que ser venta, cambio o devolucion'
);
select throws_ok(
  $$insert into dominio.envios_moto (organizacion_id, motivo, empresa_id, mensajero)
    values ('11111111-1111-1111-1111-111111111111', 'venta', 'a1000000-0000-0000-0000-00000000000a', 'X')$$,
  '23514', null, 'una venta exige comprobante'
);
select throws_ok(
  $$insert into dominio.envios_moto (organizacion_id, motivo, comprobante_id, mensajero)
    values ('11111111-1111-1111-1111-111111111111', 'devolucion', 'f1000000-0000-0000-0000-000000000001', 'X')$$,
  '23514', null, 'una devolución no admite comprobante'
);
select throws_ok(
  $$insert into dominio.envios_moto (organizacion_id, motivo, empresa_id, mensajero)
    values ('11111111-1111-1111-1111-111111111111', 'devolucion', 'a1000000-0000-0000-0000-00000000000a', 'X')$$,
  '23514', null, 'una devolución exige el cliente'
);
select throws_ok(
  $$insert into dominio.envios_moto (organizacion_id, motivo, empresa_id, cliente_nombre, mensajero)
    values ('11111111-1111-1111-1111-111111111111', 'devolucion', 'a1000000-0000-0000-0000-00000000000a', ' Ana ', 'X')$$,
  '23514', null, 'el cliente no admite espacios sobrantes'
);
select throws_ok(
  $$insert into dominio.envios_moto (organizacion_id, comprobante_id, empresa_id, mensajero)
    values ('11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-00000000000b', 'X')$$,
  '23514', null, 'el envío de una venta no puede tener una empresa distinta a la de su comprobante'
);
select lives_ok(
  $$insert into dominio.envios_moto (id, organizacion_id, comprobante_id, mensajero)
    values ('e1000000-0000-0000-0000-000000000099', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000006', 'Directo')$$,
  'un alta directa de venta sin empresa la completa el disparador'
);
select is(
  (select empresa_id from dominio.envios_moto where id = 'e1000000-0000-0000-0000-000000000099'),
  'a1000000-0000-0000-0000-00000000000b'::uuid, 'la empresa del envío de una venta es la de su comprobante'
);
select is(
  (select motivo from dominio.envios_moto where id = 'e1000000-0000-0000-0000-000000000099'),
  'venta', 'el motivo por defecto es venta'
);
select throws_ok(
  $$insert into dominio.envios_moto_items (organizacion_id, envio_id, sentido, producto_id, cantidad)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000099', 'lleva', '90000000-0000-0000-0000-000000000001', 1000)$$,
  '23514', null, 'la cantidad de un renglón va de 1 a 999'
);
select throws_ok(
  $$insert into dominio.envios_moto_items (organizacion_id, envio_id, sentido, producto_id, cantidad, resultado, cerrado_en)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000099', 'lleva', '90000000-0000-0000-0000-000000000001', 1, 'buen_estado', now())$$,
  '23514', null, 'el resultado tiene que corresponder al sentido'
);
select throws_ok(
  $$insert into dominio.envios_moto_items (organizacion_id, envio_id, sentido, producto_id, cantidad, resultado)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000099', 'lleva', '90000000-0000-0000-0000-000000000001', 1, 'entregado')$$,
  '23514', null, 'un renglón cerrado lleva su fecha de cierre'
);
delete from dominio.envios_moto where id = 'e1000000-0000-0000-0000-000000000099';

-- ============================================================================
-- registrar_envio_moto: Devolución, Venta y rechazos
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');

select lives_ok(
  $$select public.registrar_envio_moto(
      p_mensajero => '  Juan   Perez ', p_abono => 150, p_enviado => true,
      p_motivo => 'devolucion', p_cliente => '  Marta   Gómez  ', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  'el Operador registra una Devolución con cliente escrito y sin comprobante'
);
select lives_ok(
  $$select public.registrar_envio_moto('f1000000-0000-0000-0000-000000000001', 'Ana', null, 10, 0, false)$$,
  'la llamada posicional de seis argumentos de una Venta sigue funcionando'
);

reset role;

select is(
  (select motivo || '|' || cliente_nombre || '|' || mensajero || '|' || empresa_id::text || '|' || (comprobante_id is null)::text
     from dominio.envios_moto where motivo = 'devolucion'),
  'devolucion|Marta Gómez|Juan Perez|a1000000-0000-0000-0000-00000000000a|true',
  'la Devolución guarda cliente y mensajero normalizados, la empresa elegida y ningún comprobante'
);
select is(
  (select count(*)::int from dominio.envios_moto_items i join dominio.envios_moto e on e.id = i.envio_id where e.motivo = 'devolucion'),
  0, 'la Devolución no tiene mercadería que lleva'
);
select is(
  (select array_agg(i.cantidad order by p.sku) from dominio.envios_moto_items i
     join dominio.envios_moto e on e.id = i.envio_id
     join dominio.productos p on p.id = i.producto_id
    where e.comprobante_id = 'f1000000-0000-0000-0000-000000000001' and i.sentido = 'lleva' and i.resultado is null),
  array[3, 3]::int[], 'la Venta copia los renglones de la factura, sumando las cantidades del mismo producto'
);
select is(
  (select motivo from dominio.envios_moto where comprobante_id = 'f1000000-0000-0000-0000-000000000001'),
  'venta', 'la Venta queda con motivo venta'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000012');

-- Cambio: rechazado hasta F-VTA-49 (FR-008, D20).
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'cambio', p_cliente => 'Marta',
      p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1}]'::jsonb)$$,
  '22023', null, 'un Cambio se rechaza hasta que entre el descuento de stock'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'robo', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '22023', null, 'un motivo desconocido se rechaza'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '22023', null, 'una Devolución sin cliente se rechaza'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta')$$,
  '22023', null, 'una Devolución sin tienda se rechaza'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => '  ', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '22023', null, 'una Devolución sin mensajero se rechaza'
);
select throws_ok(
  format($$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => %L, p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$, repeat('x', 121)),
  '22023', null, 'un cliente de más de 120 caracteres se rechaza'
);
select throws_ok(
  $$select public.registrar_envio_moto('f1000000-0000-0000-0000-000000000002', 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '22023', null, 'una Devolución con comprobante se rechaza'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1}]'::jsonb)$$,
  '22023', null, 'una Devolución no admite productos que lleva'
);
select throws_ok(
  $$select public.registrar_envio_moto('f1000000-0000-0000-0000-000000000002', 'Juan', p_cliente => 'Marta')$$,
  '22023', null, 'una Venta no admite cliente escrito'
);
select throws_ok(
  $$select public.registrar_envio_moto('f1000000-0000-0000-0000-000000000002', 'Juan',
      p_items => '[{"producto_id":"90000000-0000-0000-0000-000000000001","cantidad":1}]'::jsonb)$$,
  '22023', null, 'una Venta toma sus productos de la factura'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan')$$,
  '22023', null, 'una Venta sin comprobante se rechaza'
);
-- Permisos por empresa: el Operador de San Javucho no registra en Mundo JC ni en la otra organización.
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000b')$$,
  '42501', null, 'una Devolución en una tienda donde no es Operador da 42501'
);
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a2000000-0000-0000-0000-00000000000c')$$,
  '42501', null, 'una tienda de otra organización da el mismo 42501'
);
reset role;

select is(
  (select count(*)::int from dominio.envios_moto),
  2, 'los rechazos no dejan envíos (solo quedan la Devolución y la Venta)'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '42501', null, 'el Mostrador no registra una Devolución'
);
reset role;
select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '42501', null, 'Consulta no registra una Devolución'
);
reset role;
set local role anon;
select throws_ok(
  $$select public.registrar_envio_moto(p_mensajero => 'Juan', p_motivo => 'devolucion', p_cliente => 'Marta', p_empresa => 'a1000000-0000-0000-0000-00000000000a')$$,
  '42501', null, 'anon no ejecuta registrar_envio_moto'
);
reset role;

-- El cliente escrito es dato personal: no llega al registro de actividad.
select is(
  (select count(*)::int from public.registro_actividad
    where tipo = 'envio_moto.registrado' and organizacion_id = '11111111-1111-1111-1111-111111111111'),
  2, 'cada alta deja un evento envio_moto.registrado y los rechazos no'
);
select is(
  (select count(*)::int from public.registro_actividad
    where organizacion_id = '11111111-1111-1111-1111-111111111111' and detalle ilike '%Marta%'),
  0, 'el cliente escrito a mano no aparece en ningún evento'
);
select ok(
  (select detalle like '%por devolución%' and detalle like '%Juan Perez%'
     from public.registro_actividad where tipo = 'envio_moto.registrado' and detalle like '%devolución%'),
  'el evento de la Devolución nombra el motivo y el mensajero'
);

-- ============================================================================
-- listar_envios_moto y listar_items_envio_moto
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select is(
  (select count(*)::int from public.listar_envios_moto()),
  2, 'el Operador A lista la Devolución y la Venta'
);
select is(
  (select comprobante_numero is null and cliente = 'Marta Gómez' and motivo = 'devolucion' and mercaderia = 'A retirar'
            and puede_editar and empresa = 'San Javucho'
     from public.listar_envios_moto() where motivo = 'devolucion'),
  true, 'la Devolución se lista sin comprobante, con el cliente escrito y la etiqueta «A retirar»'
);
select is(
  (select comprobante_numero || '|' || cliente || '|' || mercaderia from public.listar_envios_moto() where motivo = 'venta'),
  '0001-00000001|Cliente Uno|Cerrado', 'la Venta se lista con su factura, el cliente de la factura y la etiqueta «Cerrado»'
);
select is(
  (select filas from public.listar_envios_moto() limit 1),
  2::bigint, 'el total de filas viaja en cada fila'
);
select is(
  (select array_agg(producto || ' ×' || cantidad order by producto)
     from public.listar_items_envio_moto((select id from dominio.envios_moto where motivo = 'venta'))),
  array['Cable HDMI ×3', 'Joystick ×3']::text[], 'listar_items_envio_moto muestra la mercadería de la Venta'
);
select is(
  (select count(*)::int from public.listar_items_envio_moto((select id from dominio.envios_moto where motivo = 'devolucion'))),
  0, 'la Devolución no tiene renglones'
);
select is(
  (select count(*)::int from dominio.envios_moto_items),
  2, 'el Operador A lee los renglones de su tienda por RLS'
);
reset role;

-- Otra tienda y otra organización no ven nada. El id de la Venta se guarda antes de cambiar de rol: el Operador B no lo vería por RLS.
reset role;
select set_config('test.envio_venta', (select id::text from dominio.envios_moto where motivo = 'venta'), false);
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select is(
  (select count(*)::int from public.listar_items_envio_moto(current_setting('test.envio_venta')::uuid)),
  2, 'control: quien sí ve la tienda obtiene los 2 renglones del envío de la Venta'
);
reset role;
select pg_temp.como('d1000000-0000-0000-0000-000000000013');
select is((select count(*)::int from public.listar_envios_moto()), 0, 'el Operador B no lista los envíos de San Javucho');
select is((select count(*)::int from dominio.envios_moto), 0, 'el Operador B no lee envíos de San Javucho por RLS');
select is((select count(*)::int from dominio.envios_moto_items), 0, 'el Operador B no lee su mercadería por RLS');
select is(
  (select count(*)::int from public.listar_items_envio_moto(current_setting('test.envio_venta')::uuid)),
  0, 'pedir los renglones de un envío ajeno devuelve vacío'
);
reset role;
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.listar_envios_moto()), 0, 'otra organización no lista nada');
select is((select count(*)::int from dominio.envios_moto_items), 0, 'otra organización no lee mercadería');
reset role;

-- El Administrador ve todo y el filtro de tienda acota.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.listar_envios_moto('a1000000-0000-0000-0000-00000000000a')), 2, 'el filtro de tienda incluye los envíos de esa tienda');
select is((select count(*)::int from public.listar_envios_moto('a1000000-0000-0000-0000-00000000000b')), 0, 'el filtro de tienda excluye los de otra tienda');
reset role;

-- ============================================================================
-- Editar, contar y rendir un envío sin comprobante (FR-007)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select lives_ok(
  format($$select public.actualizar_envio_moto(%L, 'Juan Perez', 'G-1', 20, 150, true, %L)$$,
    (select id from dominio.envios_moto where motivo = 'devolucion'),
    (select updated_at from dominio.envios_moto where motivo = 'devolucion')),
  'el Operador edita una Devolución (guía y costo)'
);
select is(
  (select guia from dominio.envios_moto where motivo = 'devolucion'), 'G-1', 'la edición de la Devolución se guardó'
);
select throws_ok(
  format($$select public.actualizar_envio_moto(%L, 'Juan Perez', 'G-2', 20, 150, true, %L)$$,
    (select id from dominio.envios_moto where motivo = 'devolucion'), now() - interval '1 day'),
  'PT412', null, 'el bloqueo optimista también rige para una Devolución'
);
select is(
  (select monto from public.resumen_motos_sin_rendir()), 150::numeric,
  'la tarjeta «Motos sin rendir» cuenta el abono de una Devolución'
);
select is(
  (select entregas from public.resumen_motos_sin_rendir()), 1, 'la tarjeta cuenta un envío sin comprobante'
);
reset role;
select ok(
  not exists (select 1 from public.registro_actividad where detalle ilike '%Marta%'),
  'editar no copia el cliente al registro de actividad'
);

-- Rinde solo el Administrador.
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select throws_ok(
  format($$select public.rendir_envios_moto(array[%L]::uuid[])$$, (select id from dominio.envios_moto where motivo = 'devolucion')),
  '42501', null, 'el Operador no rinde'
);
reset role;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select puede_rendir and puede_editar from public.listar_envios_moto() where motivo = 'devolucion'),
  true, 'el Administrador ve una Devolución enviada, con abono y sin rendir como rendible y editable'
);
select is(
  (select public.rendir_envios_moto(array[(select id from dominio.envios_moto where motivo = 'devolucion')]::uuid[]) ->> 'cantidad'),
  '1', 'el Administrador rinde una Devolución'
);
reset role;
select is(
  (select rendido::text || '|' || (cobro_id is null)::text from dominio.envios_moto where motivo = 'devolucion'),
  'true|true', 'la Devolución quedó rendida sin asiento en el libro de cobros'
);
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'envio_moto.rendido' and detalle not ilike '%Marta%'),
  1, 'el evento de la rendición no nombra al cliente'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000012');
select is(
  (select count(*)::int from public.resumen_motos_sin_rendir() where entregas > 0), 0,
  'rendido, el envío sin comprobante sale de la tarjeta'
);
select throws_ok(
  format($$select public.actualizar_envio_moto(%L, 'Juan Perez', 'G-1', 20, 150, true, %L)$$,
    (select id from dominio.envios_moto where motivo = 'devolucion'),
    (select updated_at from dominio.envios_moto where motivo = 'devolucion')),
  'PT409', null, 'una Devolución rendida es de solo lectura'
);
reset role;

select * from finish();
rollback;
