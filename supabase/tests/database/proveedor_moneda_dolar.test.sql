-- F-PRE-16 (MSF-1071, épica MSF-1070) · FR-002, FR-003, FR-013, SC-001: moneda de costo y dólar de cada proveedor.
-- Cubre: asignación en los tres modos (general, tipo, propio), el valor propio escrito en el historial, coherencia
-- moneda/modo (en pesos no se usa dólar), confirmación por `confirmacion_pct` y por cambio de moneda exigida en el
-- servidor, tipo desactivado o ajeno, claves compuestas entre organizaciones, `cascade` al eliminar un proveedor, un
-- proveedor con valor propio en el historial no se elimina, listado sin CUIT ni contacto que exige `proveedores` y
-- `cotizacion_dolar` y cuenta los productos bajo la RLS de quien lo pide, aislamiento entre organizaciones y `anon`.
begin;

select plan(80);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'deposito@example.com'),
  ('d1000000-0000-0000-0000-000000000004', 'consulta@example.com'),
  ('d1000000-0000-0000-0000-000000000005', 'administracion@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'deposito'),
  ('d1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

-- Matriz: operador = cotización lectura y proveedores ninguno; depósito = proveedores lectura y cotización ninguno (por ajuste);
-- consulta = cotización edición (por ajuste) y proveedores ninguno; administración = ambas en edición.
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'deposito', 'proveedores', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'cotizacion_dolar', 'edicion')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

-- El General de la organización Uno vale 1000 (cotización inicial); la confirmación por variación es la de fábrica (15 %).
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1000);

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit, persona_contacto, correo) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786', 'Ana Pérez', 'ventas@uno.example.com'),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Proveedor Dos', '30701234568', null, null),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor Tres', '33555555550', null, null),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor Ajeno', '30700000040', null, null);

insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor, activo) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1100, true),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Oficial', 1050, true),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Caro', 1300, true),
  ('f1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Apagado', 1000, false),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 900, true);

-- Proveedor Uno: dos productos en USD, uno en ARS. Sin proveedor: uno en USD. Organización Dos: uno en USD.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joystick', 'JOY-1', 'USD', 20, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Teclado', 'TEC-1', 'USD', 30, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Cable', 'CAB-1', 'ARS', 1000, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Mouse', 'MOU-1', 'USD', 10, null),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 'AJE-1', 'USD', 10, 'b2000000-0000-0000-0000-000000000001');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Privilegios y estructura
-- ============================================================================

select ok((select relrowsecurity from pg_class where oid = 'dominio.proveedor_moneda_dolar'::regclass), 'proveedor_moneda_dolar tiene RLS');
select is(has_table_privilege('anon', 'dominio.proveedor_moneda_dolar', 'select'), false, 'anon no lee las asignaciones');
select is(
  has_table_privilege('authenticated', 'dominio.proveedor_moneda_dolar', 'insert')
    or has_table_privilege('authenticated', 'dominio.proveedor_moneda_dolar', 'update')
    or has_table_privilege('authenticated', 'dominio.proveedor_moneda_dolar', 'delete'),
  false, 'authenticated no escribe la tabla: solo la RPC'
);
select ok(
  has_table_privilege('service_role', 'dominio.proveedor_moneda_dolar', 'select') and has_table_privilege('service_role', 'dominio.proveedor_moneda_dolar', 'insert')
  and has_table_privilege('service_role', 'dominio.proveedor_moneda_dolar', 'update') and has_table_privilege('service_role', 'dominio.proveedor_moneda_dolar', 'delete'),
  'service_role opera la tabla (grant explícito de la migración)'
);
select ok(
  not has_function_privilege('anon', 'public.asignar_dolar_proveedor(uuid, text, text, uuid, numeric, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.asignar_dolar_proveedor(uuid, text, text, uuid, numeric, boolean)', 'execute'),
  'asignar_dolar_proveedor: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.listar_proveedores_dolar(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.listar_proveedores_dolar(uuid)', 'execute'),
  'listar_proveedores_dolar: authenticated sí, anon no'
);
select is(
  pg_get_function_result('public.listar_proveedores_dolar(uuid)'::regprocedure),
  'TABLE(proveedor_id uuid, nombre text, moneda_costo text, dolar_modo text, tipo_dolar_id uuid, tipo_dolar_nombre text, valor numeric, productos integer)',
  'el listado devuelve nombre, moneda, dólar, valor y cantidad de productos: ni CUIT ni contacto'
);
select is(
  (select count(*)::int from public.tipos_evento_actividad where tipo = 'proveedor.dolar_asignado' and not sensible),
  1, 'el evento proveedor.dolar_asignado está en el catálogo y no es sensible'
);

-- ============================================================================
-- Integridad de la tabla (como superusuario: sin RLS ni RPC de por medio)
-- ============================================================================

select throws_ok(
  $$insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id)
    values ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f2000000-0000-0000-0000-000000000001')$$,
  '23503', null, 'no se puede apuntar a un tipo de otra organización (clave compuesta)'
);
select throws_ok(
  $$insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo)
    values ('b2000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'general')$$,
  '23503', null, 'no se puede configurar un proveedor de otra organización (clave compuesta)'
);
select throws_ok(
  $$insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo)
    values ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo')$$,
  '23514', null, 'el modo «tipo» exige un tipo'
);
select throws_ok(
  $$insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, valor_propio)
    values ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'ARS', 'propio', 1000)$$,
  '23514', null, 'en pesos no se usa ningún dólar: ni tipo ni valor propio'
);
select throws_ok(
  $$insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, valor_propio)
    values ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'USD', 'propio', 0)$$,
  '23514', null, 'el valor propio está entre 1 y 1.000.000'
);
select throws_ok(
  $$insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio)
    values ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'USD', 'general', 'f1000000-0000-0000-0000-000000000001', null)$$,
  '23514', null, 'el modo «general» no lleva tipo ni valor propio'
);

-- ============================================================================
-- Asignación: tipo, con la confirmación por variación (confirmacion_pct = 15 %)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001')$$,
  'administrador: asigna el tipo Blue (1100) a Proveedor Uno; el General vale 1000: 10 %, sin confirmar'
);
select is(
  (select moneda_costo || '|' || dolar_modo || '|' || tipo_dolar_id::text || '|' || coalesce(valor_propio::text, 'sin valor propio')
     from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  'USD|tipo|f1000000-0000-0000-0000-000000000001|sin valor propio', 'queda USD con el tipo Blue'
);
select is(
  (select organizacion_id from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'la organización sale de la sesión'
);
select is(
  (select jsonb_agg(to_jsonb(l) - 'proveedor_id' order by l.nombre) from public.listar_proveedores_dolar() l where l.nombre = 'Proveedor Uno'),
  '[{"nombre": "Proveedor Uno", "moneda_costo": "USD", "dolar_modo": "tipo", "tipo_dolar_id": "f1000000-0000-0000-0000-000000000001",
     "tipo_dolar_nombre": "Blue", "valor": 1100.0000, "productos": 3}]'::jsonb,
  'el listado muestra el tipo, su valor y los 3 productos del proveedor'
);
select is(
  (select jsonb_agg(to_jsonb(l) - 'proveedor_id' order by l.nombre) from public.listar_proveedores_dolar() l where l.nombre = 'Proveedor Dos'),
  '[{"nombre": "Proveedor Dos", "moneda_costo": "USD", "dolar_modo": "general", "tipo_dolar_id": null,
     "tipo_dolar_nombre": null, "valor": null, "productos": 0}]'::jsonb,
  'un proveedor sin asignación figura en USD con el General (valor nulo: la pantalla muestra el General de la empresa activa que ya tiene cargado)'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001')$$,
  'repetir la misma asignación no falla (idempotente)'
);
reset role;
select is(
  (select count(*)::int from registro_actividad where tipo = 'proveedor.dolar_asignado'),
  1, 'un solo evento proveedor.dolar_asignado (la repetición no duplica)'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'proveedor.dolar_asignado' and detalle ~ '20123456786|ventas@uno|Ana'),
  0, 'el evento no lleva CUIT ni datos de contacto'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000003')$$,
  '22023', null, 'de Blue (1100) a Caro (1300): 18 % > 15 %, exige confirmar'
);
select is(
  (select tipo_dolar_id from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  'f1000000-0000-0000-0000-000000000001'::uuid, 'sin confirmar no se escribió nada'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000003', null, true)$$,
  'con p_confirmar = true se aplica'
);
select is(
  (select tipo_dolar_id from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  'f1000000-0000-0000-0000-000000000003'::uuid, 'queda con Caro'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null)$$,
  '22023', null, 'de Caro (1300) al General (1000): 23 %, exige confirmar'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null, true)$$,
  'confirmado, vuelve al General'
);
select is(
  (select dolar_modo || '|' || coalesce(tipo_dolar_id::text, 'sin tipo') from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  'general|sin tipo', 'el modo general no lleva tipo'
);

-- ============================================================================
-- Asignación: valor propio, que se escribe en el historial
-- ============================================================================

select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1010)$$,
  'asigna un valor propio de 1010 (1 % contra el General)'
);
reset role;
select is(
  (select valor::text || '|' || coalesce(valor_anterior::text, 'primera') || '|' || productos_alcanzados::text || '|' || recalculo_aplicado::text
     from dominio.cotizaciones where proveedor_id = 'b1000000-0000-0000-0000-000000000001' and valor = 1010),
  '1010.0000|primera|2|false',
  'el valor propio queda en el historial: primera carga de su serie, 2 productos en USD alcanzados, sin recálculo'
);
select is(
  (select tipo_dolar_id is null and tipo_dolar_nombre is null and empresa_id is null
          and cargada_por = 'd1000000-0000-0000-0000-000000000001' and btrim(cargada_por_nombre) <> ''
     from dominio.cotizaciones where proveedor_id = 'b1000000-0000-0000-0000-000000000001' and valor = 1010),
  true, 'sin tipo ni empresa; quien cargó lo fija la base'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1020)$$,
  'cambia el valor propio a 1020'
);
reset role;
select is(
  (select valor_anterior::text || '|' || variacion_pct::text from dominio.cotizaciones
    where proveedor_id = 'b1000000-0000-0000-0000-000000000001' and valor = 1020),
  '1010.0000|0.9901', 'la variación se mide contra la carga anterior del mismo proveedor'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1020)$$,
  'repetir el mismo valor propio no falla'
);
reset role;
select is(
  (select count(*)::int from dominio.cotizaciones where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  2, 'y no suma otra fila al historial'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1500)$$,
  '22023', null, 'de 1020 a 1500 propio: 47 %, exige confirmar'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'propio', null, null)$$,
  '22023', 'Cargá un valor propio mayor que cero.', 'el modo propio sin valor se rechaza con el mensaje de la maqueta'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'propio', null, 0)$$,
  '22023', 'Cargá un valor propio mayor que cero.', 'el valor propio cero se rechaza'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'propio', null, 2000000)$$,
  '22023', null, 'el valor propio mayor que 1.000.000 se rechaza'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'propio', null, 1010.12345)$$,
  '22023', null, 'el valor propio admite hasta 4 decimales'
);

-- ============================================================================
-- Moneda de costo: en pesos no se usa dólar; cambiarla no toca los productos
-- ============================================================================

select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'ARS', 'general', null, null)$$,
  '22023', null, 'cambiar de moneda con productos en USD exige confirmar aunque el dólar no varíe'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'ARS', 'general', null, null, true)$$,
  'confirmado, el proveedor pasa a pesos'
);
select is(
  (select moneda_costo || '|' || dolar_modo from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  'ARS|general', 'queda en pesos y sin dólar'
);
select is(
  (select count(*)::int from dominio.productos where proveedor_id = 'b1000000-0000-0000-0000-000000000001' and moneda = 'USD'),
  2, 'la moneda de los productos existentes no cambia (la del producto manda)'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'ARS', 'tipo', 'f1000000-0000-0000-0000-000000000001', 5000)$$,
  'en pesos se ignora el dólar que llegue: el servidor lo fuerza a general'
);
select is(
  (select dolar_modo || '|' || coalesce(tipo_dolar_id::text, 'sin tipo') || '|' || coalesce(valor_propio::text, 'sin valor')
     from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000001'),
  'general|sin tipo|sin valor', 'en pesos no queda ni tipo ni valor propio'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000002', 'ARS', 'general', null, null)$$,
  'un proveedor sin productos en USD pasa a pesos sin confirmar'
);
select is(
  (select jsonb_agg(to_jsonb(l) - 'proveedor_id') from public.listar_proveedores_dolar() l where l.nombre = 'Proveedor Dos'),
  '[{"nombre": "Proveedor Dos", "moneda_costo": "ARS", "dolar_modo": "general", "tipo_dolar_id": null,
     "tipo_dolar_nombre": null, "valor": null, "productos": 0}]'::jsonb,
  'el listado lo muestra en pesos'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000002', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001')$$,
  'y de pesos a dólares con un tipo (10 % contra el General) tampoco confirma si no hay productos en USD'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000002', 'USD', 'propio', null, 1005)$$,
  'de Blue (1100) a un valor propio de 1005'
);

-- ============================================================================
-- Rechazos: tipo desactivado o ajeno, proveedor ajeno, parámetros inválidos
-- ============================================================================

select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000004')$$,
  '22023', null, 'un tipo desactivado no se ofrece al asignar'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'tipo', 'f2000000-0000-0000-0000-000000000001')$$,
  'PT404', null, 'un tipo de otra organización no existe para esta sesión'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b2000000-0000-0000-0000-000000000001', 'USD', 'general', null, null)$$,
  'PT404', null, 'un proveedor de otra organización no existe para esta sesión'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'tipo', null)$$,
  '22023', null, 'el modo «tipo» sin tipo se rechaza'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'otro', null)$$,
  '22023', null, 'un modo desconocido se rechaza'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'EUR', 'general', null)$$,
  '22023', null, 'una moneda desconocida se rechaza'
);
select is(
  (select count(*)::int from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000003'),
  0, 'ningún rechazo dejó una asignación'
);

-- ============================================================================
-- Un proveedor con asignación se puede eliminar; uno con valor propio en el historial, no
-- ============================================================================

select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000002')$$,
  'asigna Oficial a Proveedor Tres (5 % contra el General)'
);
reset role;
select lives_ok(
  $$delete from dominio.proveedores where id = 'b1000000-0000-0000-0000-000000000003'$$,
  'un proveedor con asignación se puede eliminar'
);
select is(
  (select count(*)::int from dominio.proveedor_moneda_dolar where proveedor_id = 'b1000000-0000-0000-0000-000000000003'),
  0, 'su asignación cae con él (cascade)'
);
select throws_ok(
  $$delete from dominio.proveedores where id = 'b1000000-0000-0000-0000-000000000002'$$,
  '23503', null, 'un proveedor con valor propio en el historial no se elimina (se desactiva)'
);

-- ============================================================================
-- Permisos: exige cotizacion_dolar en edición y proveedores en lectura
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select throws_ok($$select * from public.listar_proveedores_dolar()$$, '42501', null, 'operador (cotización en lectura, sin proveedores): no lista');
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null)$$,
  '42501', null, 'operador: no asigna'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');

select throws_ok($$select * from public.listar_proveedores_dolar()$$, '42501', null, 'depósito (proveedores en lectura, sin cotización): no lista');
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null)$$,
  '42501', null, 'depósito: no asigna'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000004');

select throws_ok($$select * from public.listar_proveedores_dolar()$$, '42501', null, 'consulta (cotización en edición, sin proveedores): no lista');
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null)$$,
  '42501', null, 'consulta: no asigna sin acceso a proveedores'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000005');

select is(
  (select count(*)::int from public.listar_proveedores_dolar()), 2, 'administración: lista los dos proveedores que quedan'
);
select is(
  (select count(*)::int from public.listar_proveedores_dolar('e1000000-0000-0000-0000-000000000099')), 2,
  'la empresa activa no filtra: tipos y asignaciones son de la organización'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000002', null, true)$$,
  'administración: asigna (cotización y proveedores en edición)'
);

-- El conteo de productos corre bajo la RLS de quien lista: sin acceso a Productos, ve cero.
reset role;
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'administracion', 'productos', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;
select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select is(
  (select productos from public.listar_proveedores_dolar() where nombre = 'Proveedor Uno'),
  0, 'sin acceso a Productos, el conteo bajo RLS es cero'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select productos from public.listar_proveedores_dolar() where nombre = 'Proveedor Uno'),
  3, 'el administrador cuenta sus 3 productos (y ninguno de otra organización)'
);

-- ============================================================================
-- Aislamiento entre organizaciones y anon
-- ============================================================================

select pg_temp.como('d2000000-0000-0000-0000-000000000001');

select is(
  (select jsonb_agg(l.nombre) from public.listar_proveedores_dolar() l), '["Proveedor Ajeno"]'::jsonb,
  'la organización Dos solo ve sus proveedores'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null)$$,
  'PT404', null, 'la organización Dos no asigna un proveedor de la Uno'
);
select throws_ok(
  $$select public.asignar_dolar_proveedor('b2000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000002')$$,
  'PT404', null, 'ni usa un tipo de la Uno'
);

reset role;
set local role anon;
select throws_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null)$$,
  '42501', null, 'anon no ejecuta asignar_dolar_proveedor'
);
select throws_ok($$select * from public.listar_proveedores_dolar()$$, '42501', null, 'anon no ejecuta listar_proveedores_dolar');
reset role;

-- ============================================================================
-- Eventos de la asignación
-- ============================================================================

select is(
  (select count(*)::int from registro_actividad where tipo = 'proveedor.dolar_asignado' and detalle like '%Proveedor Uno%'),
  7, 'cada cambio real de Proveedor Uno queda en Actividad (y las repeticiones no)'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'proveedor.dolar_asignado' and detalle ~ '20123456786|ventas@uno|Ana'),
  0, 'ningún evento lleva CUIT ni contacto'
);

select * from finish();
rollback;
