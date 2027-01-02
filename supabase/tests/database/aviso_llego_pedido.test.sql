-- F-PRV-12 (MSF-1104, épica MSF-1101): aviso «Llegó tu pedido» al pasar una orden de compra a `recibida`.
-- Cubre un aviso por orden (por ingreso y por «Marcar como recibida»), quien recibe no se avisa a sí mismo, «Pedido por» sin
-- acceso (Stock, empresa o cuenta suspendida) o sin correo, tipo apagado, órdenes anuladas, reintentos, agrupación, `datos` sin
-- costos ni observaciones, la falla del encolado que no rompe la recepción, el sexto parámetro (destinatario único) de `emitir_aviso`
-- (otra organización, inactiva o ajena = 0 filas), la regla de canal, el listado de «Avisos por correo» y la campanita, la
-- persona avisada que ve el formulario de ingreso, los privilegios y `anon`.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d1000000-0000-0000-0000-000000000004', 'sin-correo@example.com'),
  ('d1000000-0000-0000-0000-000000000005', 'operador-dos@example.com'),
  ('d1000000-0000-0000-0000-000000000006', 'suspendido@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

-- Una persona sin correo registrado no recibe avisos (campanita y correo comparten cola).
update auth.users set email = null where id = 'd1000000-0000-0000-0000-000000000004';

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into public.perfiles_usuario (user_id, nombre, apellido) values
  ('d1000000-0000-0000-0000-000000000002', 'Olga', 'Operadora');

insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Tienda A', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Dos', true);

-- Las personas no administradoras ven solo la tienda A.
insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000006', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador');

insert into public.usuario_empresa_activa (user_id, empresa_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-00000000000a');

-- Permisos fijados para que el resultado no dependa de la matriz inicial: Stock en edición para el operador y en lectura
-- para quien solo consulta (después se le quita).
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'operador', 'stock', 'edicion'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'stock', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'consultas', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

insert into dominio.depositos_empresas (deposito_id, empresa_id, organizacion_id)
select d.id, 'e1000000-0000-0000-0000-00000000000a', d.organizacion_id
  from dominio.depositos d
 where d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto
on conflict do nothing;

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit, activo) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786', true);

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto Uno', 'P-1', 'ARS', 50, true);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.como_anon() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
end $$;

-- La fecha de la app es la de Buenos Aires: entre 00:00 y 03:00 UTC `current_date` ya es el día siguiente.
create function pg_temp.hoy() returns date language sql stable as $$
  select (now() at time zone 'America/Argentina/Buenos_Aires')::date $$;

-- Ids de las órdenes por su marca (observaciones), visibles para todos los roles de la prueba.
create temp table ord (clave text primary key, id uuid not null);
grant select on ord to public;

create function pg_temp.orden(p_clave text) returns uuid language sql stable as $$
  select id from ord where clave = p_clave $$;

create function pg_temp.lineas() returns jsonb language sql as $$
  select jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001'::uuid, 'cantidad', 1)) $$;

create function pg_temp.avisos(p_user uuid) returns integer language sql stable security definer as $$
  select count(*)::int from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida' and user_id = p_user $$;

-- ============================================================================
-- Tipo de aviso: regla de canal, sección y destino (MSF-1141)
-- ============================================================================

select is(
  (select nombre || ' | ' || seccion || ' | ' || canal || ' | ' || destino_base from public.tipos_aviso where clave = 'orden_compra_recibida'),
  'Llegó tu pedido | stock | cola_correo | /stock/ordenes-compra',
  'el tipo declara nombre, sección, canal de cola de correo y destino base'
);
select throws_ok(
  $$select private.emitir_notificacion('orden_compra_recibida', '11111111-1111-1111-1111-111111111111', '{}'::jsonb, '/stock/ordenes-compra', null, 'x')$$,
  '22023', null, 'emitir_notificacion rechaza un tipo de cola de correo'
);
select is(
  (select count(*)::int from pg_proc where proname = 'emitir_aviso' and pronamespace = 'private'::regnamespace),
  1, 'una única firma de emitir_aviso (la de 5 parámetros ya no existe)'
);
select is(
  to_regprocedure('private.emitir_aviso(text, uuid, jsonb, uuid, text)'),
  null, 'la firma anterior de emitir_aviso se eliminó'
);
select ok(
  not has_function_privilege('authenticated', 'private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid)', 'execute')
  and not has_function_privilege('anon', 'private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid)', 'execute'),
  'emitir_aviso no es ejecutable desde la app'
);
select ok(
  not has_function_privilege('authenticated', 'private.recibir_orden_compra(uuid, date, uuid, uuid)', 'execute'),
  'la transición a recibida sigue sin ejecutarse desde la app'
);
select ok(
  not has_function_privilege('anon', 'public.persona_avisada_orden_compra(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.persona_avisada_orden_compra(uuid)', 'execute'),
  'persona_avisada_orden_compra: authenticated sí, anon no'
);

-- ============================================================================
-- emitir_aviso con destinatario único (p_user_id) y regresión de los demás tipos
-- ============================================================================

select is(
  private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 1}'::jsonb, null, null, 'd1000000-0000-0000-0000-000000000001'),
  1, 'con p_user_id el único destinatario es esa persona'
);
select is(
  private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 2}'::jsonb, null, null, 'd2000000-0000-0000-0000-000000000001'),
  0, 'una persona de otra organización = 0 filas'
);
select is(
  private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 3}'::jsonb, null, null, 'd9000000-0000-0000-0000-000000000009'),
  0, 'una persona inexistente = 0 filas'
);
select is(
  private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 4}'::jsonb, null, null, 'd1000000-0000-0000-0000-000000000004'),
  0, 'una persona sin correo = 0 filas'
);
select is(
  private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 5}'::jsonb, 'e1000000-0000-0000-0000-00000000000a', null, 'd1000000-0000-0000-0000-000000000003'),
  0, 'una persona sin acceso a la sección del tipo = 0 filas (consulta no tiene Consultas)'
);
select cmp_ok(
  private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{"n": 6}'::jsonb), '>=', 1,
  'sin p_user_id (3 argumentos) los demás tipos siguen emitiendo como antes'
);
select throws_ok(
  $$select private.emitir_aviso('consulta_nueva', '11111111-1111-1111-1111-111111111111', '{}'::jsonb, 'e2000000-0000-0000-0000-000000000001', null, 'd1000000-0000-0000-0000-000000000001')$$,
  '22023', null, 'una empresa de otra organización sigue rechazándose'
);
delete from public.avisos_pendientes;

-- ============================================================================
-- Órdenes de la prueba (las crea el administrador, con «Pedido por» explícito)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- A1: sin proveedor, pedida por Olga, se marca recibida a mano. Las observaciones no deben salir en el aviso.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A1 secreto-observaciones',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000002')$$, 'A1 creada');
-- A2: con proveedor, pedida por Olga, llega por un ingreso.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000001', pg_temp.hoy(), 'A2',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000002')$$, 'A2 creada');
-- A3: la pidió quien la va a recibir.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A3',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000001')$$, 'A3 creada');
-- A4: la pidió Olga y la recibe ella misma.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A4',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000002')$$, 'A4 creada');
-- A5: la pidió quien después pierde el acceso a Stock.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A5',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000003')$$, 'A5 creada');
-- A6: la pidió una persona sin correo.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A6',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000004')$$, 'A6 creada');
-- A7: se anula.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A7',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000002')$$, 'A7 creada');
-- A8: la pidió quien después pierde el acceso a la tienda.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A8',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000005')$$, 'A8 creada');
-- A9: la pidió quien después queda suspendido.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A9',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000006')$$, 'A9 creada');
-- A10: la pidió Olga y llega cuando apagó el tipo.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A10',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000002')$$, 'A10 creada');
-- A11: la pidió Olga y llega con el encolado roto.
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, pg_temp.hoy(), 'A11',
      pg_temp.lineas(), 'd1000000-0000-0000-0000-000000000002')$$, 'A11 creada');

reset role;
insert into ord (clave, id) select split_part(observaciones, ' ', 1), id from dominio.ordenes_compra;

-- Los accesos se quitan después de crear las órdenes (al crearlas se validan).
update public.permisos_rol set nivel = 'ninguno'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'consulta' and seccion = 'stock';
delete from public.usuarios_empresas where user_id = 'd1000000-0000-0000-0000-000000000005';
update usuarios_organizacion set estado = 'suspendido' where user_id = 'd1000000-0000-0000-0000-000000000006';

select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida'), 0, 'crear órdenes no avisa a nadie');

-- ============================================================================
-- «Marcar como recibida» (A1) y CA-PRV-12-1
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('A1'), 'recibida', null, null)$$,
  'A1 se marca como recibida por otra persona'
);
select is(pg_temp.avisos('d1000000-0000-0000-0000-000000000002'), 1, 'Olga recibe un aviso de la orden A1');
select is(pg_temp.avisos('d1000000-0000-0000-0000-000000000001'), 0, 'quien recibió no se avisa a sí mismo');

reset role;
select is(
  (select datos from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida' and destino like '%' || pg_temp.orden('A1')::text),
  (select jsonb_build_object('Orden', o.numero, 'Proveedor', 'sin proveedor', 'Recibida el', to_char(o.fecha_recepcion, 'DD/MM/YYYY'))
     from dominio.ordenes_compra o where o.id = pg_temp.orden('A1')),
  'datos: solo número, proveedor (o «sin proveedor») y fecha, sin costos ni observaciones'
);
select is(
  (select count(*)::int from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida' and datos::text ~* 'secreto|costo|precio'),
  0, 'el aviso no lleva observaciones ni costos'
);
select is(
  (select destino || ' ' || empresa_id::text || ' ' || estado from public.avisos_pendientes
    where tipo_aviso = 'orden_compra_recibida' and destino like '%' || pg_temp.orden('A1')::text),
  '/stock/ordenes-compra?orden=' || pg_temp.orden('A1')::text || ' e1000000-0000-0000-0000-00000000000a pendiente',
  'lleva a la orden, guarda la empresa de la orden y sale por la cola de correo'
);

-- CA-PRV-12-4: repetir la recepción no vuelve a avisar.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('A1'), 'recibida', null, null)$$,
  'repetir «Marcar como recibida» es idempotente'
);
select is(pg_temp.avisos('d1000000-0000-0000-0000-000000000002'), 1, 'un solo aviso por orden tras el reintento');

-- ============================================================================
-- Ingreso con orden (A2) y agrupación
-- ============================================================================

select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => pg_temp.hoy(), p_comprobante => 'R-12-1', p_lineas => pg_temp.lineas(),
      p_orden_compra => pg_temp.orden('A2'))$$,
  'A2 se recibe por un ingreso de mercadería'
);
select is(pg_temp.avisos('d1000000-0000-0000-0000-000000000002'), 2, 'el ingreso con orden también avisa a Olga');
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => pg_temp.hoy(), p_comprobante => 'R-12-2', p_lineas => pg_temp.lineas(),
      p_orden_compra => pg_temp.orden('A2'))$$,
  '22023', null, 'repetir el ingreso de una orden ya recibida se rechaza'
);
select is(pg_temp.avisos('d1000000-0000-0000-0000-000000000002'), 2, 'y no suma otro aviso');

reset role;
select is(
  (select datos ->> 'Proveedor' from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida' and destino like '%' || pg_temp.orden('A2')::text),
  'Proveedor Uno', 'el aviso del ingreso lleva el proveedor de la orden'
);
select is(
  (select count(distinct grupo_id)::int from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida' and user_id = 'd1000000-0000-0000-0000-000000000002'),
  1, 'dos órdenes dentro de la ventana se agrupan en un solo aviso'
);

-- ============================================================================
-- Sin aviso: quien pidió recibe, sin acceso, sin correo, anulada
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A3'), 'recibida', null, null)$$, 'A3: la recibe quien la pidió');
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A4'), 'recibida', null, null)$$, 'A4: la recibe Olga, que la pidió');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A5'), 'recibida', null, null)$$, 'A5: se recibe aunque quien pidió perdió Stock');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A6'), 'recibida', null, null)$$, 'A6: se recibe aunque quien pidió no tiene correo');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A7'), 'anulada', null, 'Ya no hace falta')$$, 'A7: se anula');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A8'), 'recibida', null, null)$$, 'A8: se recibe aunque quien pidió perdió la tienda');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A9'), 'recibida', null, null)$$, 'A9: se recibe aunque quien pidió está suspendida');

reset role;
select is(
  (select count(*)::int from public.avisos_pendientes where tipo_aviso = 'orden_compra_recibida'),
  2, 'solo quedan los avisos de A1 y A2: nadie más recibió nada'
);
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('A5')), 'recibida', 'A5 quedó recibida');
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('A7')), 'anulada', 'A7 anulada: sin aviso');

-- ============================================================================
-- Tipo apagado (CA-PRV-12-2) y falla del encolado (CA-PRV-12-5)
-- ============================================================================

insert into public.preferencias_aviso (user_id, tipo_aviso, activo)
values ('d1000000-0000-0000-0000-000000000002', 'orden_compra_recibida', false);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A10'), 'recibida', null, null)$$, 'A10: se recibe con el tipo apagado');
reset role;
select is(pg_temp.avisos('d1000000-0000-0000-0000-000000000002'), 2, 'con el tipo apagado no se encola aviso nuevo');
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('A10')), 'recibida', 'y la orden quedó recibida');

delete from public.preferencias_aviso where tipo_aviso = 'orden_compra_recibida';

-- Se reemplaza el emisor por uno que falla (dentro de esta transacción, que se deshace al final).
drop function private.emitir_aviso(text, uuid, jsonb, uuid, text, uuid);
create function private.emitir_aviso(p_tipo text, p_organizacion uuid, p_datos jsonb, p_empresa uuid default null, p_destino text default null, p_user_id uuid default null)
returns integer language plpgsql security definer set search_path = '' as $$
begin
  raise exception 'falla provocada del aviso';
end $$;

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.cambiar_estado_orden_compra(pg_temp.orden('A11'), 'recibida', null, null)$$, 'A11: con el encolado roto la recepción igual se hace');
reset role;
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('A11')), 'recibida', 'A11 quedó recibida');
select is(pg_temp.avisos('d1000000-0000-0000-0000-000000000002'), 2, 'y el fallo no dejó filas a medias');

-- ============================================================================
-- Avisos por correo y campanita (RF-PRV-12-4)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is(
  (select count(*)::int from public.listar_preferencias_aviso() l where l.tipo = 'orden_compra_recibida' and l.nombre = 'Llegó tu pedido' and l.activo),
  1, 'el tipo aparece en «Avisos por correo» con su nombre y activo por omisión'
);
select is(
  (select (i ->> 'tipo_nombre') || ' | ' || (i ->> 'destino') from jsonb_array_elements(public.listar_notificaciones() -> 'items') i
    where i ->> 'destino' = '/stock/ordenes-compra?orden=' || pg_temp.orden('A1')::text),
  'Llegó tu pedido | /stock/ordenes-compra?orden=' || pg_temp.orden('A1')::text,
  'la campanita de Olga muestra «Llegó tu pedido» y lleva a la orden'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_notificaciones() -> 'items') i where i ->> 'tipo_nombre' = 'Llegó tu pedido'),
  2, 'y las dos órdenes recibidas'
);

-- ============================================================================
-- ¿A quién se le avisó? (mensaje del ingreso)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(public.persona_avisada_orden_compra(pg_temp.orden('A1')), 'Olga Operadora', 'A1: se avisó a Olga Operadora');
select is(public.persona_avisada_orden_compra(pg_temp.orden('A3')), null, 'A3: no se avisó a nadie (la pidió quien recibió)');
select is(public.persona_avisada_orden_compra(pg_temp.orden('A7')), null, 'A7 anulada: no se avisó a nadie');
select is(public.persona_avisada_orden_compra('d9000000-0000-0000-0000-000000000009'), null, 'una orden inexistente responde null');

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(public.persona_avisada_orden_compra(pg_temp.orden('A1')), null, 'otra organización no averigua a quién se avisó');

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  $$select public.persona_avisada_orden_compra(pg_temp.orden('A1'))$$,
  '42501', null, 'quien perdió todo acceso a Stock no consulta la persona avisada'
);

select pg_temp.como_anon();
select throws_ok(
  $$select public.persona_avisada_orden_compra('d9000000-0000-0000-0000-000000000009')$$,
  '42501', null, 'anon no consulta la persona avisada'
);

select * from finish();
rollback;
