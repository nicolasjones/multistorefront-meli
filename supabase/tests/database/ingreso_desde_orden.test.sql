-- F-PRV-11 (MSF-1103, épica MSF-1101): ingreso de mercadería desde una orden de compra.
-- Cubre el vínculo ingreso -> orden (todo o nada en una transacción), la orden que toma el proveedor del ingreso o conserva
-- el suyo, la fecha anterior a la de la orden, la orden recibida/anulada/ajena/de otra empresa u organización, el proveedor
-- inactivo o de otra organización, «a nombre de» distinto de la empresa de la orden, la recepción repetida (por ingreso y
-- por «Marcar como recibida»), los selectores `listar_ordenes_para_ingreso` y `lineas_orden_para_ingreso`, el enlace
-- orden <-> ingreso en el listado, el detalle y el historial, la firma única de `registrar_ingreso_mercaderia` y `anon`.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into public.perfiles_usuario (user_id, nombre, apellido) values
  ('d1000000-0000-0000-0000-000000000002', 'Olga', 'Operadora');

insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Tienda A', true),
  ('e1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Tienda B', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Dos', true);

-- El operador y la persona de consulta solo ven la tienda A; el administrador ve todas.
insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'consulta');

insert into public.usuario_empresa_activa (user_id, empresa_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-00000000000a');

insert into dominio.depositos_empresas (deposito_id, empresa_id, organizacion_id)
select d.id, 'e1000000-0000-0000-0000-00000000000a', d.organizacion_id
  from dominio.depositos d
 where d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto
on conflict do nothing;

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit, activo) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786', true),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Proveedor Inactivo', '30701234568', false),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor Tres', '30500010912', true),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor Dos', '33555555550', true);

insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto Uno', 'P-1', 50, true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Producto Dos', 'P-2', 40, true),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Producto Tres', 'P-3', 30, true),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto Org Dos', 'P-2O', 20, true);

update dominio.existencias set cantidad = 5, minimo = 0 where producto_id = 'a1000000-0000-0000-0000-000000000001';
update dominio.existencias set cantidad = 0, minimo = 0 where producto_id = 'a1000000-0000-0000-0000-000000000002';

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

-- Ids de las órdenes por su marca (observaciones), visibles para todos los roles de la prueba.
create temp table ord (clave text primary key, id uuid not null);
grant select on ord to public;

create function pg_temp.orden(p_clave text) returns uuid language sql stable as $$
  select id from ord where clave = p_clave $$;

create function pg_temp.lineas(p_a uuid, p_cant_a integer, p_b uuid default null, p_cant_b integer default null)
returns jsonb language sql as $$
  select jsonb_agg(x) from (
    select jsonb_build_object('producto_id', p_a, 'cantidad', p_cant_a) as x
    union all
    select jsonb_build_object('producto_id', p_b, 'cantidad', p_cant_b) where p_b is not null
  ) t $$;

-- ============================================================================
-- Esquema, exportación, actividad y privilegios
-- ============================================================================

select col_type_is('dominio', 'ingresos_mercaderia', 'orden_compra_id', 'uuid', 'el ingreso tiene orden_compra_id uuid');
select is(
  (select count(*)::int from pg_indexes where schemaname = 'dominio' and indexname = 'ingresos_mercaderia_orden_compra_uq'),
  1, 'una orden se recibe una sola vez (índice único)'
);
select is(
  (select count(*)::int from private.exportacion_total_columnas
    where tabla = 'ingresos_mercaderia' and columna = 'orden_compra_id' and exportar),
  1, 'orden_compra_id sale en la exportación total'
);
select is(
  (select sensible from public.tipos_evento_actividad where tipo = 'orden_compra.recibida'),
  false, 'orden_compra.recibida está en el catálogo de actividad y no es sensible'
);
select is(
  to_regprocedure('public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid)'),
  null, 'la firma de 9 parámetros de registrar_ingreso_mercaderia ya no existe'
);
select isnt(
  to_regprocedure('public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid)'),
  null, 'existe una única firma de registrar_ingreso_mercaderia, con la orden al final'
);
select is(
  (select count(*)::int from pg_proc where proname = 'registrar_ingreso_mercaderia' and pronamespace = 'public'::regnamespace),
  1, 'no quedan sobrecargas de registrar_ingreso_mercaderia'
);
select ok(
  not has_function_privilege('authenticated', 'private.recibir_orden_compra(uuid, date, uuid, uuid)', 'execute'),
  'la transición a recibida no se ejecuta desde la app'
);
select ok(
  not has_function_privilege('anon', f, 'execute'), 'anon no ejecuta ' || f
) from unnest(array[
  'public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid)',
  'public.listar_ordenes_para_ingreso(uuid)',
  'public.lineas_orden_para_ingreso(uuid)',
  'public.cambiar_estado_orden_compra(uuid, text, date, text)',
  'public.listar_ordenes_compra(text, uuid, uuid, integer, integer)',
  'public.detalle_orden_compra(uuid)',
  'public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid)',
  'private.recibir_orden_compra(uuid, date, uuid, uuid)'
]) f;
select ok(
  has_function_privilege('authenticated', f, 'execute'), 'authenticated ejecuta ' || f
) from unnest(array[
  'public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid)',
  'public.listar_ordenes_para_ingreso(uuid)',
  'public.lineas_orden_para_ingreso(uuid)',
  'public.cambiar_estado_orden_compra(uuid, text, date, text)',
  'public.listar_ordenes_compra(text, uuid, uuid, integer, integer)',
  'public.detalle_orden_compra(uuid)',
  'public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid)'
]) f;
select is(
  (select count(*)::int from pg_trigger t
    where t.tgrelid = 'dominio.ingresos_mercaderia_lineas'::regclass
      and t.tgname = 'ingresos_mercaderia_lineas_marcar_faltantes' and not t.tgisinternal),
  1, 'el disparador de faltantes (MSF-270) sigue colgado de las líneas del ingreso'
);
select is(
  (select p.prosrc !~* 'faltantes' from pg_proc p
    where p.proname = 'registrar_ingreso_mercaderia' and p.pronamespace = 'public'::regnamespace),
  true, 'registrar_ingreso_mercaderia no menciona faltantes: el ingreso con orden usa el mismo camino'
);

-- ============================================================================
-- Órdenes de la prueba (las crea la persona que opera la tienda A)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date - 3, 'O1',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 10, 'a1000000-0000-0000-0000-000000000002', 4))$$,
  'O1: orden sin proveedor, de hace tres días, con dos productos');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000001', current_date, 'O2',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 2))$$,
  'O2: orden con proveedor');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'O3',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1))$$,
  'O3: orden sin proveedor de hoy');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'O4',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1))$$,
  'O4: orden que se va a recibir a mano');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'O5',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1))$$,
  'O5: orden que se va a anular');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'O8',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000002', 1))$$,
  'O8: orden de la tienda A para un ingreso a nombre de la tienda B');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'O10',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1, 'a1000000-0000-0000-0000-000000000003', 2))$$,
  'O10: orden con un producto que después se da de baja');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000a', null, current_date, 'O11',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1))$$,
  'O11: orden que se marca como recibida sin ingreso');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.crear_orden_compra('e1000000-0000-0000-0000-00000000000b', null, current_date, 'O6',
      pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1))$$,
  'O6: orden de la tienda B (fuera del alcance del operador)');

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.crear_orden_compra('e2000000-0000-0000-0000-000000000001', null, current_date, 'O7',
      pg_temp.lineas('a2000000-0000-0000-0000-000000000001', 1))$$,
  'O7: orden de otra organización');

reset role;
insert into ord (clave, id) select observaciones, id from dominio.ordenes_compra;
update dominio.productos set activo = false where id = 'a1000000-0000-0000-0000-000000000003';

-- ============================================================================
-- Marcar como recibida / anular (antes de armar el selector)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select lives_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('O4'), 'recibida', null, null)$$,
  '«Marcar como recibida» sigue andando sin proveedor ni ingreso'
);
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('O4')), 'recibida', 'O4 queda recibida');
select is((select fecha_recepcion from dominio.ordenes_compra where id = pg_temp.orden('O4')), current_date, 'O4 guarda la fecha de hoy');
select is((select proveedor_id from dominio.ordenes_compra where id = pg_temp.orden('O4')), null, 'O4 sigue sin proveedor');
select lives_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('O5'), 'anulada', null, 'Ya no hace falta')$$,
  'O5 se anula con motivo'
);
select throws_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('O3'), 'recibida', current_date - 1, null)$$,
  '22023', 'La fecha de recepción no puede ser futura ni anterior a la de la orden',
  '«Marcar como recibida» con fecha anterior a la de la orden se rechaza'
);
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('O3')), 'emitida', 'O3 sigue emitida');

-- ============================================================================
-- Selector «Traer de una orden…»
-- ============================================================================

select is(
  (select count(*)::int from public.listar_ordenes_para_ingreso()),
  6, 'el operador ve sus órdenes emitidas (O1, O2, O3, O8, O10, O11)'
);
select is(
  (select count(*)::int from public.listar_ordenes_para_ingreso()
    where orden_id in (pg_temp.orden('O4'), pg_temp.orden('O5'), pg_temp.orden('O6'), pg_temp.orden('O7'))),
  0, 'no aparecen la recibida, la anulada, la de otra tienda sin acceso ni la de otra organización'
);
select is(
  (select numero from public.listar_ordenes_para_ingreso() where orden_id = pg_temp.orden('O1')),
  (select numero from dominio.ordenes_compra where id = pg_temp.orden('O1')),
  'el selector trae el número de la orden'
);
select is(
  (select pedido_por_nombre || '|' || lineas::text || '|' || coalesce(proveedor, 'sin')
     from public.listar_ordenes_para_ingreso() where orden_id = pg_temp.orden('O1')),
  'Olga Operadora|2|sin', 'O1: pedida por Olga, dos líneas y sin proveedor'
);
select is(
  (select proveedor from public.listar_ordenes_para_ingreso() where orden_id = pg_temp.orden('O2')),
  'Proveedor Uno', 'O2: trae el proveedor de la orden'
);
select is(
  (select count(*)::int from public.listar_ordenes_para_ingreso('e1000000-0000-0000-0000-00000000000b')),
  0, 'filtrar por una tienda sin acceso no trae nada'
);
select is(
  (select count(*)::int from public.listar_ordenes_para_ingreso('e1000000-0000-0000-0000-00000000000a')),
  6, 'filtrar por la tienda A trae las seis'
);

select is(
  (public.lineas_orden_para_ingreso(pg_temp.orden('O1')) -> 'lineas') #>> '{0,cantidad}',
  '4', 'las líneas de O1 vienen ordenadas por nombre y traen la cantidad pedida (Producto Dos, 4)'
);
select is(
  jsonb_array_length(public.lineas_orden_para_ingreso(pg_temp.orden('O1')) -> 'lineas'),
  2, 'O1 trae sus dos productos'
);
select is(
  public.lineas_orden_para_ingreso(pg_temp.orden('O1')) ->> 'proveedor_id',
  null, 'O1 no trae proveedor'
);
select is(
  public.lineas_orden_para_ingreso(pg_temp.orden('O2')) ->> 'proveedor',
  'Proveedor Uno', 'O2 trae el nombre de su proveedor'
);
select ok(
  public.lineas_orden_para_ingreso(pg_temp.orden('O1'))::text !~* 'costo',
  'las líneas de la orden no traen costos'
);
select is(
  jsonb_array_length(public.lineas_orden_para_ingreso(pg_temp.orden('O10')) -> 'lineas'),
  1, 'O10: solo el producto activo pasa al ingreso'
);
select is(
  jsonb_array_length(public.lineas_orden_para_ingreso(pg_temp.orden('O10')) -> 'omitidos'),
  1, 'O10: el producto inactivo se informa aparte'
);
select throws_ok(
  $$select public.lineas_orden_para_ingreso(pg_temp.orden('O6'))$$,
  '42501', null, 'una orden de una tienda sin acceso no se abre'
);
select throws_ok(
  $$select public.lineas_orden_para_ingreso(pg_temp.orden('O7'))$$,
  '42501', null, 'una orden de otra organización no se abre'
);
select throws_ok(
  $$select public.lineas_orden_para_ingreso(pg_temp.orden('O4'))$$,
  '22023', null, 'una orden ya recibida no se trae'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select is(
  (select count(*)::int from public.listar_ordenes_para_ingreso()),
  0, 'quien solo consulta no ve el selector (exige edición en Stock)'
);
select throws_ok(
  $$select public.lineas_orden_para_ingreso(pg_temp.orden('O1'))$$,
  '42501', null, 'quien solo consulta no abre las líneas para ingresar'
);
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O3'))$$,
  '42501', null, 'quien solo consulta no registra el ingreso'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select count(*)::int from public.listar_ordenes_para_ingreso('e1000000-0000-0000-0000-00000000000b')),
  1, 'el administrador ve la orden de la tienda B (O6)'
);

-- ============================================================================
-- Registrar el ingreso desde una orden
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

-- RF-PRV-11-5a: fecha anterior a la de la orden = rechazo completo.
select throws_like(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date - 1, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O3'))$$,
  'La fecha del ingreso no puede ser anterior a la de la orden %',
  'fecha del ingreso anterior a la de la orden: rechazo con mensaje claro'
);
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('O3')), 'emitida', 'O3 no cambió');
select is((select count(*)::int from dominio.ingresos_mercaderia), 0, 'no se registró ningún ingreso');
select is((select cantidad from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000001'), 5, 'el stock no se movió');

-- Proveedor inactivo o de otra organización: rechazo y la orden sigue como estaba.
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000002',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O3'))$$,
  '22023', null, 'un proveedor inactivo se rechaza (la orden sin proveedor no lo toma)'
);
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f2000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O3'))$$,
  '22023', null, 'un proveedor de otra organización se rechaza'
);
select is(
  (select estado || '|' || coalesce(proveedor_id::text, 'sin') from dominio.ordenes_compra where id = pg_temp.orden('O3')),
  'emitida|sin', 'O3 sigue emitida y sin proveedor'
);

-- Todo o nada: una línea inválida deja la orden emitida y el stock intacto.
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date,
      p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000002', 1, 'a2000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O8'))$$,
  '22023', null, 'una línea de otra organización rechaza todo el ingreso'
);
select is(
  (select estado from dominio.ordenes_compra where id = pg_temp.orden('O8')) || '|' ||
  (select count(*)::text from dominio.ingresos_mercaderia) || '|' ||
  (select cantidad::text from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000002'),
  'emitida|0|0', 'O8 sigue emitida, sin ingresos y sin stock nuevo'
);

-- Orden recibida, anulada, de otra tienda sin acceso y de otra organización.
select throws_like(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O4'))$$,
  'La orden % ya no está pendiente de recibir%', 'una orden ya recibida rechaza el ingreso'
);
select throws_like(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O5'))$$,
  'La orden % ya no está pendiente de recibir%', 'una orden anulada rechaza el ingreso'
);
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O6'))$$,
  '42501', null, 'una orden de una tienda fuera de mi alcance se rechaza (CA-PRV-11-4)'
);
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O7'))$$,
  '42501', null, 'una orden de otra organización se rechaza (CA-PRV-11-4)'
);
select is((select count(*)::int from dominio.ingresos_mercaderia), 0, 'ninguno de los rechazos dejó un ingreso');

-- CA-PRV-11-2 y CA-PRV-11-8: O1 sin proveedor, se recibe con otra cantidad y toma el proveedor del ingreso.
select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date - 1, p_comprobante => 'R-1',
      p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 8, 'a1000000-0000-0000-0000-000000000002', 4),
      p_clave_idempotencia => '10000000-0000-4000-8000-000000000001', p_orden_compra => pg_temp.orden('O1'))$$,
  'el ingreso desde O1 se registra con cantidades distintas a las pedidas'
);
select is(
  (select estado || '|' || fecha_recepcion::text || '|' || proveedor_id::text from dominio.ordenes_compra where id = pg_temp.orden('O1')),
  'recibida|' || (current_date - 1)::text || '|f1000000-0000-0000-0000-000000000001',
  'O1 queda recibida con la fecha del ingreso y toma el proveedor del ingreso'
);
select is(
  (select orden_compra_id from dominio.ingresos_mercaderia where comprobante = 'R-1'),
  pg_temp.orden('O1'), 'el ingreso queda vinculado a la orden'
);
select is(
  (select cantidad from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  13, 'el stock sube por lo ingresado (5 + 8), no por lo pedido'
);
select is(
  (select cantidad from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000002'),
  4, 'el segundo producto también'
);

-- Reintento con la misma clave: no recibe dos veces ni mueve stock.
select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date - 1, p_comprobante => 'R-1',
      p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 8, 'a1000000-0000-0000-0000-000000000002', 4),
      p_clave_idempotencia => '10000000-0000-4000-8000-000000000001', p_orden_compra => pg_temp.orden('O1'))$$,
  'repetir el mismo envío (misma clave) devuelve el ingreso ya creado'
);
select is(
  (select cantidad from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  13, 'el reintento no mueve stock'
);

-- Doble recepción: por otro ingreso y por «Marcar como recibida».
select throws_like(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 3),
      p_orden_compra => pg_temp.orden('O1'))$$,
  'La orden % ya no está pendiente de recibir%', 'un segundo ingreso de la misma orden se rechaza'
);
select is(
  (select cantidad from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000001'),
  13, 'el segundo ingreso no movió stock'
);
select lives_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('O1'), 'recibida', null, null)$$,
  '«Marcar como recibida» sobre una orden ya recibida es idempotente'
);
select is(
  (select fecha_recepcion from dominio.ordenes_compra where id = pg_temp.orden('O1')),
  current_date - 1, 'y no cambia la fecha de recepción del ingreso'
);
select throws_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('O1'), 'anulada', null, 'Quiero anularla')$$,
  '22023', null, 'una orden recibida por un ingreso no se anula'
);

-- CA-PRV-11-8 (conservar): O2 ya tenía proveedor; el ingreso usa otro y la orden conserva el suyo.
select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000003',
      p_fecha => current_date, p_comprobante => 'R-2',
      p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 2), p_orden_compra => pg_temp.orden('O2'))$$,
  'el ingreso desde O2 se registra con otro proveedor'
);
select is(
  (select proveedor_id from dominio.ordenes_compra where id = pg_temp.orden('O2')),
  'f1000000-0000-0000-0000-000000000001'::uuid, 'O2 conserva su proveedor'
);
select is(
  (select proveedor_id from dominio.ingresos_mercaderia where comprobante = 'R-2'),
  'f1000000-0000-0000-0000-000000000003'::uuid, 'el ingreso queda con el proveedor elegido'
);

-- O10: solo el producto activo entra al ingreso.
select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O10'))$$,
  'O10 se recibe con el producto activo'
);
select is((select estado from dominio.ordenes_compra where id = pg_temp.orden('O10')), 'recibida', 'O10 queda recibida');

-- El ingreso sin orden funciona como siempre.
select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'S-1', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000002', 1))$$,
  'un ingreso sin orden se registra como antes'
);
select is(
  (select orden_compra_id from dominio.ingresos_mercaderia where comprobante = 'S-1'),
  null, 'y no queda vinculado a ninguna orden'
);

-- Fecha futura: rechazo completo.
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date + 1, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000002', 1),
      p_orden_compra => pg_temp.orden('O8'))$$,
  '22023', null, 'una fecha futura se rechaza también con orden'
);

-- CA-PRV-11-7: orden de la tienda A, ingreso «a nombre de» la tienda B (lo hace quien ve las dos).
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000b', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-8',
      p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000002', 1), p_orden_compra => pg_temp.orden('O8'))$$,
  'la orden de la tienda A se recibe en un ingreso a nombre de la tienda B'
);
select is(
  (select i.empresa_id::text || '|' || o.estado
     from dominio.ingresos_mercaderia i join dominio.ordenes_compra o on o.id = i.orden_compra_id
    where i.comprobante = 'R-8'),
  'e1000000-0000-0000-0000-00000000000b|recibida', 'el ingreso conserva la tienda B y la orden queda recibida'
);

-- Otra organización no recibe una orden ajena.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e2000000-0000-0000-0000-000000000001', p_proveedor => 'f2000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a2000000-0000-0000-0000-000000000001', 1),
      p_orden_compra => pg_temp.orden('O11'))$$,
  '42501', null, 'otra organización no puede recibir una orden que no es suya'
);

-- ============================================================================
-- «Marcar como recibida» usa la misma transición y deja Actividad
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select lives_ok(
  $$select public.cambiar_estado_orden_compra(pg_temp.orden('O11'), 'recibida', current_date, null)$$,
  'O11 se marca como recibida'
);

reset role;
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'orden_compra.recibida'),
  6, 'cada transición a recibida deja un evento (O4, O1, O2, O10, O8 y O11) y los rechazos ninguno'
);
select is(
  (select count(*)::int from public.registro_actividad
    where tipo = 'orden_compra.recibida' and detalle = 'Recibió la orden ' ||
      (select numero::text from dominio.ordenes_compra where id = pg_temp.orden('O1'))),
  1, 'el detalle lleva solo el número de la orden'
);
select throws_ok(
  $$insert into dominio.ingresos_mercaderia (organizacion_id, empresa_id, proveedor_id, fecha, orden_compra_id)
    values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-00000000000a',
            'f1000000-0000-0000-0000-000000000001', current_date, pg_temp.orden('O1'))$$,
  '23505', null, 'aunque algo saltee la función, el índice impide recibir la orden dos veces'
);

-- ============================================================================
-- Enlace orden <-> ingreso
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is(
  (select ingreso_id::text || '|' || ingreso_fecha::text from public.listar_ordenes_compra()
    where orden_id = pg_temp.orden('O1')),
  (select id::text || '|' || fecha::text from dominio.ingresos_mercaderia where comprobante = 'R-1'),
  'el listado de órdenes trae el ingreso que recibió la orden'
);
select is(
  (select ingreso_id from public.listar_ordenes_compra() where orden_id = pg_temp.orden('O3')),
  null, 'una orden sin recibir no trae ingreso'
);
select is(
  (select ingreso_id from public.listar_ordenes_compra() where orden_id = pg_temp.orden('O11')),
  null, 'una orden recibida a mano tampoco'
);
select is(
  public.detalle_orden_compra(pg_temp.orden('O1')) ->> 'ingreso_id',
  (select id::text from dominio.ingresos_mercaderia where comprobante = 'R-1'),
  'el detalle de la orden trae su ingreso'
);
select is(
  public.detalle_orden_compra(pg_temp.orden('O1')) ->> 'ingreso_fecha',
  (current_date - 1)::text, 'y la fecha del ingreso'
);
select is(
  public.detalle_orden_compra(pg_temp.orden('O3')) ->> 'ingreso_id',
  null, 'el detalle de una orden sin ingreso no inventa uno'
);
select is(
  (select orden_numero from public.listar_ingresos_mercaderia() where comprobante = 'R-1' limit 1),
  (select numero from dominio.ordenes_compra where id = pg_temp.orden('O1')),
  'el historial de ingresos trae el número de la orden'
);
select is(
  (select orden_compra_id from public.listar_ingresos_mercaderia() where comprobante = 'R-1' limit 1),
  pg_temp.orden('O1'), 'y su id para enlazar'
);
select is(
  (select orden_numero from public.listar_ingresos_mercaderia() where comprobante = 'S-1' limit 1),
  null, 'un ingreso sin orden no trae número'
);

-- ============================================================================
-- anon
-- ============================================================================

select pg_temp.como_anon();
select throws_ok(
  $$select public.listar_ordenes_para_ingreso()$$,
  '42501', null, 'anon no lista órdenes para ingresar'
);
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      p_empresa => 'e1000000-0000-0000-0000-00000000000a', p_proveedor => 'f1000000-0000-0000-0000-000000000001',
      p_fecha => current_date, p_comprobante => 'R-T', p_lineas => pg_temp.lineas('a1000000-0000-0000-0000-000000000001', 1))$$,
  '42501', null, 'anon no registra ingresos'
);

select * from finish();
rollback;
