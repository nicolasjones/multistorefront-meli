-- F-PRV-10 (MSF-1102, épica MSF-1101): orden de compra rápida.
-- Cubre proveedor opcional, número correlativo por organización, «pedido por» válido e inválido, producto libre (sin proveedor
-- ni alerta), definir el proveedor después, los sugeridos sin proveedor, el buscador de productos, la lista de personas (sin
-- correo), el listado por tandas con total, el detalle, el alcance por empresa, el aislamiento entre organizaciones y `anon`.
begin;

select plan(128);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d1000000-0000-0000-0000-000000000004', 'sin-stock@example.com'),
  ('d1000000-0000-0000-0000-000000000005', 'operador-b@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'mostrador'),
  ('d1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

-- «mostrador» no ve la sección Stock en esta organización (permiso explícito).
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'mostrador', 'stock', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

-- La persona de consulta no completó su perfil: sale como «Sin nombre».
insert into public.perfiles_usuario (user_id, nombre, apellido) values
  ('d1000000-0000-0000-0000-000000000001', 'Ana', 'Admin'),
  ('d1000000-0000-0000-0000-000000000002', 'Olga', 'Operadora'),
  ('d2000000-0000-0000-0000-000000000001', 'Beto', 'Bee');

insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Tienda A', true),
  ('e1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Tienda B', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Dos', true);

insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'mostrador'),
  ('d1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'operador');

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit, activo) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786', true),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Proveedor Inactivo', '30701234568', false),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor Tres', '30500010912', true),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor Dos', '33555555550', true);

insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista, proveedor_id, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto Alerta', 'P-1', 50, 'f1000000-0000-0000-0000-000000000001', true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Producto Stock Bajo', 'P-2', 40, 'f1000000-0000-0000-0000-000000000001', true),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Producto Otro Proveedor', 'P-3', 30, 'f1000000-0000-0000-0000-000000000003', true),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Producto Con Stock', 'P-4', 20, 'f1000000-0000-0000-0000-000000000001', true),
  ('a1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Producto Sin Proveedor', 'P-5', 20, null, true),
  ('a1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'Producto Inactivo', 'P-6', 20, null, false),
  ('a1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', '100% _raro', 'P-7', 20, null, true),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto Org Dos', 'P-2O', 20, 'f2000000-0000-0000-0000-000000000001', true);

-- «En alerta» es disponible <= mínimo: solo A, B y C de la organización Uno.
update dominio.existencias set minimo = 10, cantidad = 0 where producto_id = 'a1000000-0000-0000-0000-000000000001';
update dominio.existencias set minimo = 5, cantidad = 3 where producto_id = 'a1000000-0000-0000-0000-000000000002';
update dominio.existencias set minimo = 4, cantidad = 0 where producto_id = 'a1000000-0000-0000-0000-000000000003';
update dominio.existencias set minimo = 0, cantidad = 20 where producto_id = 'a1000000-0000-0000-0000-000000000004';
update dominio.existencias set minimo = 0, cantidad = 50 where producto_id = 'a1000000-0000-0000-0000-000000000005';
update dominio.existencias set minimo = 0, cantidad = 30 where producto_id = 'a1000000-0000-0000-0000-000000000007';
update dominio.existencias set minimo = 2, cantidad = 0 where producto_id = 'a2000000-0000-0000-0000-000000000001';

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Esquema, exportación y catálogo de actividad
-- ============================================================================

select is(
  (select is_nullable from information_schema.columns
    where table_schema = 'dominio' and table_name = 'ordenes_compra' and column_name = 'proveedor_id'),
  'YES', 'el proveedor de la orden es opcional'
);
select col_not_null('dominio', 'ordenes_compra', 'numero', 'el número de la orden es obligatorio');
select col_type_is('dominio', 'ordenes_compra', 'pedido_por', 'uuid', 'pedido_por es un uuid');
select is(
  (select count(*)::int from pg_constraint where conname = 'ordenes_compra_numero_org_uq' and contype = 'u'),
  1, 'el número es único por organización'
);
select ok(
  (select prosrc ~ 'pg_advisory_xact_lock' from pg_proc where oid = 'private.asignar_numero_orden_compra()'::regprocedure),
  'el número se asigna bajo un candado de transacción por organización'
);
select is(
  (select count(*)::int from private.exportacion_total_columnas
    where tabla = 'ordenes_compra' and columna in ('numero', 'pedido_por') and exportar),
  2, 'número y «pedido por» salen en la exportación total'
);
select is(
  (select sensible from public.tipos_evento_actividad where tipo = 'orden_compra.proveedor_definido'),
  false, 'orden_compra.proveedor_definido está en el catálogo de actividad y no es sensible'
);
select is(
  to_regprocedure('public.crear_orden_compra(uuid, uuid, date, text, jsonb)'),
  null, 'la firma anterior de crear_orden_compra ya no existe'
);

-- ============================================================================
-- Alta de la orden (operador con edición en Stock, acotado a la empresa A)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

-- CA-PRV-10-1 y -2: sin proveedor, con un producto de alerta y uno sin proveedor ni alerta.
select lives_ok(
  $$select public.crear_orden_compra(
      'e1000000-0000-0000-0000-00000000000a', null, current_date, '  Urgente  ',
      jsonb_build_array(
        jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 10),
        jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000005', 'cantidad', 3)
      )
    )$$,
  'operador: crea una orden sin proveedor con un producto sin proveedor y con stock'
);
select is((select count(*)::int from dominio.ordenes_compra), 1, 'queda una orden');
select is((select numero from dominio.ordenes_compra), 1, 'la primera orden es la número 1');
select is((select proveedor_id from dominio.ordenes_compra), null, 'la orden queda sin proveedor');
select is((select estado from dominio.ordenes_compra), 'emitida', 'la orden nace emitida');
select is(
  (select pedido_por from dominio.ordenes_compra),
  'd1000000-0000-0000-0000-000000000002'::uuid, '«pedido por» es quien crea si no se indica'
);
select is((select count(*)::int from dominio.ordenes_compra_items), 2, 'quedan dos líneas');
select is((select observaciones from dominio.ordenes_compra), 'Urgente', 'las observaciones se recortan');

select lives_ok(
  $$select public.crear_orden_compra(
      'e1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000001', current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000003', 'cantidad', 2)),
      'd1000000-0000-0000-0000-000000000001'
    )$$,
  'operador: crea una orden con proveedor, un producto de otro proveedor y «pedido por» otra persona'
);
select is(
  (select pedido_por from dominio.ordenes_compra where numero = 2),
  'd1000000-0000-0000-0000-000000000001'::uuid, '«pedido por» es la persona indicada'
);
select is((select proveedor_id from dominio.ordenes_compra where numero = 2), 'f1000000-0000-0000-0000-000000000001'::uuid, 'la orden guarda el proveedor elegido');

select lives_ok(
  $$select public.crear_orden_compra(
      'e1000000-0000-0000-0000-00000000000a', null, current_date, 'tercera',
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000004', 'cantidad', 1)),
      'd1000000-0000-0000-0000-000000000003'
    )$$,
  '«pedido por» puede ser una persona con Stock solo en lectura'
);
select is(
  (select array_agg(numero order by numero) from dominio.ordenes_compra),
  array[1, 2, 3], 'los números son correlativos'
);

-- CA-PRV-10-5: «pedido por» inválido.
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)),
      'd1000000-0000-0000-0000-000000000004')$$,
  '22023', null, '«pedido por» sin acceso a Stock se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)),
      'd1000000-0000-0000-0000-000000000005')$$,
  '22023', null, '«pedido por» sin acceso a la empresa de la orden se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)),
      'd2000000-0000-0000-0000-000000000001')$$,
  '22023', null, '«pedido por» de otra organización se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)),
      'ffffffff-ffff-ffff-ffff-ffffffffffff')$$,
  '22023', null, '«pedido por» inexistente se rechaza'
);

-- Otros rechazos: nada queda a medias.
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000002', current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '22023', null, 'un proveedor inactivo se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', 'f2000000-0000-0000-0000-000000000001', current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '22023', null, 'un proveedor de otra organización se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a2000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '22023', null, 'un producto de otra organización se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000006', 'cantidad', 1)))$$,
  '22023', null, 'un producto inactivo se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 0)))$$,
  '22023', null, 'una cantidad cero se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(
        jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1),
        jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 2)))$$,
  '22023', null, 'repetir un producto se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null, '[]'::jsonb)$$,
  '22023', null, 'una orden sin productos se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date + 1, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '22023', null, 'una fecha futura se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e2000000-0000-0000-0000-000000000001', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '22023', null, 'una empresa de otra organización se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000b', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '22023', null, 'una empresa fuera del alcance de la persona se rechaza'
);
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      (select jsonb_agg(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)) from generate_series(1, 201)))$$,
  '22023', 'Una orden admite hasta 200 productos', 'más de 200 productos se rechaza'
);
select is((select count(*)::int from dominio.ordenes_compra), 3, 'los rechazos no dejan órdenes a medias');

-- Permisos: lectura no escribe; sin Stock tampoco.
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '42501', null, 'consulta (solo lectura) no puede crear órdenes'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000004');
select throws_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  '42501', null, 'sin acceso a Stock no puede crear órdenes'
);

-- CA-PRV-10-6: cada organización cuenta aparte.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.crear_orden_compra('e2000000-0000-0000-0000-000000000001', null, current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a2000000-0000-0000-0000-000000000001', 'cantidad', 1)))$$,
  'otra organización crea su primera orden'
);
select is((select numero from dominio.ordenes_compra), 1, 'otra organización arranca su propia numeración en 1');

-- ============================================================================
-- Definir el proveedor después (CA-PRV-10-4)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select lives_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 1), 'f1000000-0000-0000-0000-000000000001')$$,
  'operador: define el proveedor de una orden emitida sin proveedor'
);
select is(
  (select proveedor_id from dominio.ordenes_compra where numero = 1),
  'f1000000-0000-0000-0000-000000000001'::uuid, 'la orden queda con el proveedor'
);
select lives_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 1), 'f1000000-0000-0000-0000-000000000001')$$,
  'repetir con el mismo proveedor no falla'
);
reset role;
select is(
  (select count(*)::int from public.registro_actividad
    where tipo = 'orden_compra.proveedor_definido' and organizacion_id = '11111111-1111-1111-1111-111111111111'),
  1, 'queda un solo evento de actividad (repetir no duplica)'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 1), 'f1000000-0000-0000-0000-000000000003')$$,
  '22023', 'La orden ya tiene proveedor', 'una orden con proveedor no admite otro'
);
select throws_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 3), 'f1000000-0000-0000-0000-000000000002')$$,
  '22023', null, 'un proveedor inactivo se rechaza'
);
select throws_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 3), 'f2000000-0000-0000-0000-000000000001')$$,
  '22023', null, 'un proveedor de otra organización se rechaza'
);
select throws_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 3), null)$$,
  '22023', null, 'sin proveedor se rechaza'
);
select throws_ok(
  $$select public.definir_proveedor_orden_compra('ffffffff-ffff-ffff-ffff-ffffffffffff', 'f1000000-0000-0000-0000-000000000001')$$,
  '22023', 'La orden no existe', 'una orden inexistente se rechaza'
);

-- Una orden recibida o anulada no admite proveedor.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'para recibir',
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000002', 'cantidad', 1)))$$,
  'operador: crea otra orden sin proveedor (la número 4)'
);
select lives_ok(
  $$select public.cambiar_estado_orden_compra((select id from dominio.ordenes_compra where numero = 4), 'recibida')$$,
  'operador: la marca como recibida'
);
select throws_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 4), 'f1000000-0000-0000-0000-000000000001')$$,
  '22023', 'Solo se define el proveedor de una orden emitida', 'una orden recibida no admite proveedor'
);
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'para anular',
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000002', 'cantidad', 1)))$$,
  'operador: crea otra orden sin proveedor (la número 5)'
);
select lives_ok(
  $$select public.cambiar_estado_orden_compra((select id from dominio.ordenes_compra where numero = 5), 'anulada', null, 'Ya no hace falta')$$,
  'operador: la anula'
);
select throws_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 5), 'f1000000-0000-0000-0000-000000000001')$$,
  '22023', 'Solo se define el proveedor de una orden emitida', 'una orden anulada no admite proveedor'
);

-- Permisos y alcance del cambio.
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.definir_proveedor_orden_compra((select id from dominio.ordenes_compra where numero = 3), 'f1000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'con Stock en lectura no se define el proveedor'
);
reset role;
select id as orden_3 from dominio.ordenes_compra where numero = 3 and organizacion_id = '11111111-1111-1111-1111-111111111111' \gset
select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select throws_ok(
  format($f$select public.definir_proveedor_orden_compra(%L, 'f1000000-0000-0000-0000-000000000001')$f$, :'orden_3'),
  '22023', 'La orden no existe', 'la orden de una empresa fuera del alcance responde como si no existiera'
);
select is((select count(*)::int from dominio.ordenes_compra), 0, 'quien no accede a la empresa A no ve sus órdenes (política)');
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select throws_ok(
  format($f$select public.definir_proveedor_orden_compra(%L, 'f2000000-0000-0000-0000-000000000001')$f$, :'orden_3'),
  '22023', 'La orden no existe', 'otra organización no define el proveedor de una orden ajena'
);

-- ============================================================================
-- Sugeridos sin proveedor y buscador de productos
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is(
  (select count(*)::int from public.productos_en_reposicion_de_proveedor('f1000000-0000-0000-0000-000000000001')),
  2, 'con proveedor: solo sus productos en alerta'
);
select is(
  (select count(*)::int from public.productos_en_reposicion_de_proveedor(null)),
  3, 'sin proveedor: todos los productos en alerta de la organización'
);
select is(
  (select cantidad_sugerida from public.productos_en_reposicion_de_proveedor(null) where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  10, 'la cantidad sugerida es el mínimo menos lo disponible'
);
select is(
  (select count(*)::int from public.productos_en_reposicion_de_proveedor(null) where producto_id = 'a2000000-0000-0000-0000-000000000001'),
  0, 'los sugeridos no traen productos de otra organización'
);
select ok(
  pg_get_function_result('public.productos_en_reposicion_de_proveedor(uuid)'::regprocedure) !~* 'costo|precio',
  'los sugeridos no exponen costos ni precios'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000004');
select is(
  (select count(*)::int from public.productos_en_reposicion_de_proveedor(null)),
  0, 'sin acceso a Stock no hay sugeridos'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is((select count(*)::int from public.buscar_productos_orden_compra('P-5')), 1, 'el buscador encuentra por SKU');
select is((select count(*)::int from public.buscar_productos_orden_compra('producto sin prov')), 1, 'el buscador encuentra por nombre sin importar mayúsculas');
select is((select count(*)::int from public.buscar_productos_orden_compra('p-')), 6, 'el buscador trae los productos activos de la organización');
select is((select count(*)::int from public.buscar_productos_orden_compra('%')), 1, '«%» se busca como texto, no como patrón');
select is((select count(*)::int from public.buscar_productos_orden_compra('_')), 1, '«_» se busca como texto, no como patrón');
select is((select count(*)::int from public.buscar_productos_orden_compra('P-6')), 0, 'el buscador no trae productos inactivos');
select is((select count(*)::int from public.buscar_productos_orden_compra('P-2O')), 0, 'el buscador no trae productos de otra organización');
select is((select count(*)::int from public.buscar_productos_orden_compra('   ')), 0, 'un texto vacío no trae nada');
select is((select disponible from public.buscar_productos_orden_compra('P-2')), 3, 'el buscador informa lo disponible');
select throws_ok(
  format($f$select * from public.buscar_productos_orden_compra(%L)$f$, repeat('a', 101)),
  '22023', null, 'un texto de más de 100 caracteres se rechaza'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.buscar_productos_orden_compra('P-5')), 0, 'con Stock solo en lectura el buscador no devuelve nada');

-- ============================================================================
-- «Pedido por»: personas con acceso a Stock (nombre y rol, sin correo)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is(
  (select array_agg(user_id order by user_id) from public.listar_personas_orden_compra('e1000000-0000-0000-0000-00000000000a')),
  array['d1000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000003']::uuid[],
  'con la empresa A: las personas con Stock que la ven (no la de rol sin Stock ni la de la empresa B)'
);
select is(
  (select count(*)::int from public.listar_personas_orden_compra()),
  4, 'sin empresa: todas las personas con Stock de la organización'
);
select is(
  (select user_id from public.listar_personas_orden_compra() where es_actual),
  'd1000000-0000-0000-0000-000000000002'::uuid, 'marca a quien consulta'
);
select is(
  (select nombre || ' · ' || rol from public.listar_personas_orden_compra() where user_id = 'd1000000-0000-0000-0000-000000000001'),
  'Ana Admin · Administrador', 'nombre y rol de una persona'
);
select is(
  (select nombre from public.listar_personas_orden_compra() where user_id = 'd1000000-0000-0000-0000-000000000003'),
  'Sin nombre', 'sin perfil completado sale «Sin nombre»'
);
select ok(
  not exists (select 1 from public.listar_personas_orden_compra() t where t::text ~ '@'),
  'la lista de personas no trae ningún correo'
);
select is(
  (select count(*)::int from public.listar_personas_orden_compra('e1000000-0000-0000-0000-00000000000b')),
  0, 'una empresa fuera de mi alcance no revela quiénes la ven'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.listar_personas_orden_compra()), 0, 'con Stock solo en lectura no se lista a las personas');
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(
  (select array_agg(user_id) from public.listar_personas_orden_compra()),
  array['d2000000-0000-0000-0000-000000000001']::uuid[], 'otra organización solo ve a su gente'
);

-- ============================================================================
-- Listado por tandas y detalle
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is(
  (select array_agg(numero) from public.listar_ordenes_compra()),
  array[5, 4, 3, 2, 1], 'el listado trae las órdenes de la empresa, de la más nueva a la más vieja'
);
select is((select min(total) from public.listar_ordenes_compra()), 5::bigint, 'cada fila trae el total');
select is(
  (select array_agg(numero) from public.listar_ordenes_compra(p_desde => 0, p_limite => 2)),
  array[5, 4], 'primera tanda'
);
select is(
  (select min(total) from public.listar_ordenes_compra(p_desde => 0, p_limite => 2)),
  5::bigint, 'la tanda trae el total de todo el listado'
);
select is(
  (select array_agg(numero) from public.listar_ordenes_compra(p_desde => 2, p_limite => 2)),
  array[3, 2], 'segunda tanda'
);
select is(
  (select array_agg(numero) from public.listar_ordenes_compra(p_desde => 4, p_limite => 2)),
  array[1], 'última tanda, incompleta'
);
select is((select count(*)::int from public.listar_ordenes_compra(p_desde => 10)), 0, 'más allá del final no trae nada');
select is(
  (select array_agg(numero) from public.listar_ordenes_compra(p_proveedor => 'f1000000-0000-0000-0000-000000000001')),
  array[2, 1], 'el filtro por proveedor sigue funcionando'
);
select is((select array_agg(numero) from public.listar_ordenes_compra('recibida')), array[4], 'el filtro por estado: recibidas');
select is((select array_agg(numero) from public.listar_ordenes_compra('anulada')), array[5], 'el filtro por estado: anuladas');
select is((select proveedor from public.listar_ordenes_compra() where numero = 3), null, 'una orden sin proveedor sale con proveedor nulo');
select is((select proveedor from public.listar_ordenes_compra() where numero = 2), 'Proveedor Uno', 'una orden con proveedor trae su nombre');
select is((select pedido_por_nombre from public.listar_ordenes_compra() where numero = 2), 'Ana Admin', 'el listado trae «pedido por»');
select is((select pedido_por_nombre from public.listar_ordenes_compra() where numero = 3), 'Sin nombre', '«pedido por» sin perfil sale «Sin nombre»');

select is(
  (select public.detalle_orden_compra((select id from dominio.ordenes_compra where numero = 3))->>'numero'),
  '3', 'el detalle trae el número'
);
select is(
  (select public.detalle_orden_compra((select id from dominio.ordenes_compra where numero = 3))->'proveedor'),
  'null'::jsonb, 'el detalle de una orden sin proveedor trae proveedor nulo'
);
select is(
  (select public.detalle_orden_compra((select id from dominio.ordenes_compra where numero = 2))->>'pedido_por_nombre'),
  'Ana Admin', 'el detalle trae «pedido por»'
);
select is(
  (select jsonb_array_length(public.detalle_orden_compra((select id from dominio.ordenes_compra where numero = 1))->'lineas')),
  2, 'el detalle trae las líneas'
);
select ok(
  (select public.detalle_orden_compra((select id from dominio.ordenes_compra where numero = 1)))::text !~ '@',
  'el detalle no trae ningún correo'
);
select is(
  private.nombre_miembro_orden('d2000000-0000-0000-0000-000000000001'),
  null, 'el nombre de una persona de otra organización no se revela'
);

-- Aislamiento y alcance.
select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select is((select count(*)::int from public.listar_ordenes_compra()), 0, 'quien no accede a la empresa A no ve sus órdenes en el listado');
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is((select count(*)::int from public.listar_ordenes_compra()), 5, 'con Stock en lectura sí se listan las órdenes');
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select array_agg(numero) from public.listar_ordenes_compra()), array[1], 'otra organización solo ve sus órdenes');

-- ============================================================================
-- Disparador de número y privilegios
-- ============================================================================

reset role;
insert into dominio.ordenes_compra (id, organizacion_id, empresa_id, fecha) values
  ('0a000000-0000-0000-0000-000000000099', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-00000000000a', current_date);
select is(
  (select numero from dominio.ordenes_compra where id = '0a000000-0000-0000-0000-000000000099'),
  6, 'una fila insertada directo recibe el siguiente número de su organización'
);
select throws_ok(
  $$insert into dominio.ordenes_compra (organizacion_id, empresa_id, fecha, numero)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-00000000000a', current_date, 1)$$,
  '23505', null, 'un número repetido en la organización se rechaza'
);

select ok(not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f)
from unnest(array[
  'public.crear_orden_compra(uuid, uuid, date, text, jsonb, uuid)',
  'public.definir_proveedor_orden_compra(uuid, uuid)',
  'public.listar_personas_orden_compra(uuid)',
  'public.buscar_productos_orden_compra(text)',
  'public.productos_en_reposicion_de_proveedor(uuid)',
  'public.listar_ordenes_compra(text, uuid, uuid, integer, integer)',
  'public.detalle_orden_compra(uuid)',
  'private.nombre_miembro_orden(uuid)'
]) f;
select ok(has_function_privilege('authenticated', f, 'execute'), 'authenticated ejecuta ' || f)
from unnest(array[
  'public.crear_orden_compra(uuid, uuid, date, text, jsonb, uuid)',
  'public.definir_proveedor_orden_compra(uuid, uuid)',
  'public.listar_personas_orden_compra(uuid)',
  'public.buscar_productos_orden_compra(text)',
  'public.productos_en_reposicion_de_proveedor(uuid)',
  'public.listar_ordenes_compra(text, uuid, uuid, integer, integer)',
  'public.detalle_orden_compra(uuid)',
  'private.nombre_miembro_orden(uuid)'
]) f;
select ok(not has_function_privilege('authenticated', 'private.asignar_numero_orden_compra()', 'execute'),
  'el disparador del número no se ejecuta desde la app');

select * from finish();
rollback;
