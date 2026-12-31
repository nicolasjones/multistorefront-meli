-- F-PRE-17 (MSF-1072, épica MSF-1070) · FR-004, FR-005, FR-006, FR-010, SC-001: carga de cotizaciones por tipo con vista previa e historial.
-- Cubre: guardado atómico de varios tipos, bloqueo optimista (`valor_esperado`), confirmación por `confirmacion_pct` exigida en el
-- servidor, un tipo desactivado no se edita, `cargada_por` y `productos_alcanzados` fijados por la base, el evento de Actividad,
-- la vista previa sin escritura, el filtro del historial por tipo con búsqueda por nombre (con comodines escapados) y variación por
-- serie calculada antes de paginar, `previsualizar_dolar_proveedor` con los costos en `null` sin `rentabilidad`, permisos,
-- aislamiento entre organizaciones y `anon`.
begin;

select plan(93);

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

-- Matriz: operador = cotización en lectura; consulta = cotización en edición y proveedores en lectura (por ajuste), sin rentabilidad;
-- administración = cotización y proveedores en edición y rentabilidad en lectura; depósito = sin cotización.
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'cotizacion_dolar', 'edicion'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'proveedores', 'lectura')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

-- El General de la organización Uno vale 1000 (cotización inicial); la confirmación por variación es la de fábrica (15 %).
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1000);

-- Historial del General (dos cargas) para comprobar que el listado por defecto no cambia.
insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, cargada_en) values
  ('11111111-1111-1111-1111-111111111111', 990, 'Sistema', now() - interval '3 days'),
  ('11111111-1111-1111-1111-111111111111', 1000, 'Sistema', now() - interval '2 days');

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786'),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Proveedor Dos', '30701234568'),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor Tres', '33555555550'),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor Ajeno', '30700000040');

insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor, activo) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1100, true),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Oficial', 1050, true),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Caro', 1300, true),
  ('f1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Apagado', 1000, false),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 900, true);

-- Proveedor Uno (2 productos en USD y 1 en ARS) y Proveedor Dos (sin productos) usan Blue; Proveedor Tres usa Oficial (sin productos).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joystick', 'JOY-1', 'USD', 20, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Teclado', 'TEC-1', 'USD', 30, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Cable', 'CAB-1', 'ARS', 1000, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Mouse', 'MOU-1', 'USD', 10, null),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 'AJE-1', 'USD', 10, 'b2000000-0000-0000-0000-000000000001');

insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 15);

insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001'),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001'),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000002');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Privilegios y conversión pura
-- ============================================================================

select ok(
  not has_function_privilege('anon', 'public.guardar_cotizaciones_tipos(jsonb, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.guardar_cotizaciones_tipos(jsonb, boolean)', 'execute'),
  'guardar_cotizaciones_tipos: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.previsualizar_cotizaciones_tipos(jsonb)', 'execute')
  and has_function_privilege('authenticated', 'public.previsualizar_cotizaciones_tipos(jsonb)', 'execute'),
  'previsualizar_cotizaciones_tipos: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.previsualizar_dolar_proveedor(uuid, text, text, uuid, numeric, integer)', 'execute')
  and has_function_privilege('authenticated', 'public.previsualizar_dolar_proveedor(uuid, text, text, uuid, numeric, integer)', 'execute'),
  'previsualizar_dolar_proveedor: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.listar_cotizaciones(integer, text, uuid, text, text)', 'execute')
  and has_function_privilege('authenticated', 'public.listar_cotizaciones(integer, text, uuid, text, text)', 'execute'),
  'listar_cotizaciones (cinco parámetros): authenticated sí, anon no'
);
select is(
  (select count(*)::int from pg_proc where pronamespace = 'public'::regnamespace and proname = 'listar_cotizaciones'),
  1, 'listar_cotizaciones tiene una sola firma (la de tres parámetros se reemplazó)'
);
select is(
  (select count(*)::int from public.tipos_evento_actividad where tipo = 'tipo_dolar.valor_actualizado' and not sensible),
  1, 'el evento tipo_dolar.valor_actualizado está en el catálogo y no es sensible'
);
select is(private.a_pesos_con_tasa(10, 'USD', 1500), 15000.00::numeric, 'a_pesos_con_tasa: USD por la tasa');
select is(private.a_pesos_con_tasa(10, 'ARS', 1500), 10::numeric, 'a_pesos_con_tasa: ARS tal cual');
select is(private.a_pesos_con_tasa(10, 'USD', null), null::numeric, 'a_pesos_con_tasa: sin tasa, nulo');
select is(private.a_pesos_con_tasa(10, 'EUR', 1500), null::numeric, 'a_pesos_con_tasa: moneda desconocida, nulo');

-- ============================================================================
-- Vista previa de los tipos (sin escribir)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  (public.previsualizar_cotizaciones_tipos(
    '[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200, "valor_esperado": 1100}]'::jsonb
  ) -> 'filas' -> 0) - 'tipo_dolar_id',
  '{"nombre": "Blue", "valor_anterior": 1100.0000, "valor": 1200, "variacion_pct": 9.0909, "inusual": false, "conflicto": false,
    "activo": true, "proveedores": 2, "productos": 2}'::jsonb,
  'la vista previa de Blue: variación 9,0909 %, 2 proveedores y 2 productos en USD alcanzados'
);
select is(
  (public.previsualizar_cotizaciones_tipos(
    '[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000003", "valor": 2000}]'::jsonb
  ) ->> 'requiere_confirmacion')::boolean,
  true, 'una variación mayor a confirmacion_pct (Caro, 53,8 %) exige confirmación'
);
select is(
  (public.previsualizar_cotizaciones_tipos(
    '[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200, "valor_esperado": 1000}]'::jsonb
  ) -> 'filas' -> 0 ->> 'conflicto')::boolean,
  true, 'la vista previa marca el conflicto cuando el valor esperado ya no es el vigente'
);
select is(
  (select count(*)::int from dominio.cotizaciones where tipo_dolar_id is not null),
  0, 'la vista previa no escribe en el historial'
);
select is(
  (select valor from dominio.tipos_dolar where id = 'f1000000-0000-0000-0000-000000000001'),
  1100.0000::numeric, 'ni cambia el valor del tipo'
);
select throws_ok($$select public.previsualizar_cotizaciones_tipos('[]'::jsonb)$$, '22023', null, 'sin cambios se rechaza');
select throws_ok($$select public.previsualizar_cotizaciones_tipos('{"valor": 1}'::jsonb)$$, '22023', null, 'un objeto que no es arreglo se rechaza');
select throws_ok(
  $$select public.previsualizar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 0}]'::jsonb)$$,
  '22023', null, 'un valor en cero se rechaza'
);
select throws_ok(
  $$select public.previsualizar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": "1200"}]'::jsonb)$$,
  '22023', null, 'un valor que no es número se rechaza'
);
select throws_ok(
  $$select public.previsualizar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200.12345}]'::jsonb)$$,
  '22023', null, 'más de cuatro decimales se rechaza'
);
select throws_ok(
  $$select public.previsualizar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200}, {"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1300}]'::jsonb)$$,
  '22023', null, 'un tipo repetido en el mismo guardado se rechaza'
);
select throws_ok(
  $$select public.previsualizar_cotizaciones_tipos('[{"tipo_dolar_id": "f2000000-0000-0000-0000-000000000001", "valor": 1200}]'::jsonb)$$,
  'PT404', null, 'un tipo de otra organización no existe'
);

-- ============================================================================
-- Guardar: rechazos que no escriben nada
-- ============================================================================

select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200}]'::jsonb)$$,
  '22023', null, 'sin valor_esperado no se guarda (el bloqueo optimista es obligatorio)'
);
select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200, "valor_esperado": 1000}]'::jsonb)$$,
  '22023', null, 'conflicto: otra persona cambió el tipo (el valor esperado no es el vigente)'
);
select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000004", "valor": 1010, "valor_esperado": 1000}]'::jsonb)$$,
  '22023', null, 'un tipo desactivado no se edita'
);
select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1300, "valor_esperado": 1100}]'::jsonb)$$,
  '22023', null, 'de 1100 a 1300 (18 %) exige confirmar en el servidor'
);
select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f2000000-0000-0000-0000-000000000001", "valor": 950, "valor_esperado": 900}]'::jsonb)$$,
  'PT404', null, 'no se guarda el valor de un tipo de otra organización'
);
-- Atómico: el segundo tipo falla por conflicto, el primero (válido) no se guarda.
select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[
      {"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1110, "valor_esperado": 1100},
      {"tipo_dolar_id": "f1000000-0000-0000-0000-000000000002", "valor": 1060, "valor_esperado": 999}]'::jsonb)$$,
  '22023', null, 'un conflicto en uno de los tipos cancela todo el guardado'
);
select is(
  (select valor from dominio.tipos_dolar where id = 'f1000000-0000-0000-0000-000000000001'),
  1100.0000::numeric, 'atómico: el tipo válido tampoco se guardó'
);
select is(
  (select count(*)::int from dominio.cotizaciones where tipo_dolar_id is not null),
  0, 'ningún rechazo escribió en el historial'
);

-- ============================================================================
-- Guardar: varios tipos en una transacción
-- ============================================================================

select is(
  (public.guardar_cotizaciones_tipos('[
      {"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200, "valor_esperado": 1100},
      {"tipo_dolar_id": "f1000000-0000-0000-0000-000000000002", "valor": 1100, "valor_esperado": 1050}]'::jsonb)
    - 'filas'),
  '{"guardados": 2, "sin_cambios": 0}'::jsonb,
  'guarda dos tipos a la vez (9,1 % y 4,8 %: sin confirmar)'
);
select is(
  (select jsonb_object_agg(nombre, valor) from dominio.tipos_dolar where organizacion_id = '11111111-1111-1111-1111-111111111111' and activo),
  '{"Blue": 1200.0000, "Oficial": 1100.0000, "Caro": 1300.0000}'::jsonb,
  'los valores vigentes de los tipos quedaron actualizados'
);
reset role;
select is(
  (select valor::text || '|' || valor_anterior::text || '|' || variacion_pct::text || '|' || productos_alcanzados::text || '|' || tipo_dolar_nombre
     from dominio.cotizaciones where tipo_dolar_id = 'f1000000-0000-0000-0000-000000000001'),
  '1200.0000|1100.0000|9.0909|2|Blue',
  'historial de Blue: valor, valor anterior, variación y los 2 productos en USD alcanzados'
);
select is(
  (select productos_alcanzados from dominio.cotizaciones where tipo_dolar_id = 'f1000000-0000-0000-0000-000000000002'),
  0, 'historial de Oficial: su proveedor no tiene productos en USD'
);
select is(
  (select count(*)::int from dominio.cotizaciones
    where tipo_dolar_id is not null and cargada_por = 'd1000000-0000-0000-0000-000000000001'
      and btrim(cargada_por_nombre) <> '' and proveedor_id is null and empresa_id is null
      and recalculo_aplicado = false and precios_recalculados = 0),
  2, 'quien cargó lo fija la base; sin proveedor ni empresa ni recálculo'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'tipo_dolar.valor_actualizado' and detalle ~ 'Blue|Oficial'),
  2, 'un evento tipo_dolar.valor_actualizado por tipo cambiado'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'tipo_dolar.valor_actualizado' and detalle ~ '20123456786|Proveedor|Costo|costo'),
  0, 'los eventos no llevan CUIT, proveedores ni costos'
);
select is(
  private.cotizacion_para('11111111-1111-1111-1111-111111111111', null), 1000::numeric,
  'cargar un tipo no cambia la cotización que rige los precios (cotizacion_para)'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200, "valor_esperado": 1200}]'::jsonb) - 'filas',
  '{"guardados": 0, "sin_cambios": 1}'::jsonb, 'sin cambio de valor no se guarda nada'
);
select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1200, "valor_esperado": 1100}]'::jsonb)$$,
  '22023', null, 'repetir el guardado viejo (valor esperado desactualizado) es un conflicto'
);
select lives_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000003", "valor": 1500, "valor_esperado": 1300}]'::jsonb, true)$$,
  'con p_confirmar = true se aplica una variación mayor al 15 % (Caro, 15,4 %)'
);
select lives_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1250, "valor_esperado": 1200}]'::jsonb)$$,
  'una segunda carga de Blue (4,2 %)'
);
select lives_ok(
  $$select public.asignar_dolar_proveedor('b1000000-0000-0000-0000-000000000003', 'USD', 'propio', null, 1130)$$,
  'un valor propio de Proveedor Tres (2,7 % contra Oficial) entra en el historial'
);

-- ============================================================================
-- Historial: filtro por tipo, búsqueda y variación por serie
-- ============================================================================

select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(10, null, null) -> 'filas') f),
  2, 'sin filtro el historial es el del General de siempre (2 cargas), sin tipos ni valores propios'
);
select is(
  (select jsonb_agg(f ->> 'tipo') from jsonb_array_elements(public.listar_cotizaciones(10, null, null, 'general') -> 'filas') f),
  '["General", "General"]'::jsonb, '«general» es lo mismo que sin filtro'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos') -> 'filas') f),
  7, '«todos»: 2 del General, 4 de tipos (Blue dos veces, Oficial, Caro) y 1 valor propio'
);
select is(
  (select jsonb_agg(f ->> 'tipo') from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'propio') -> 'filas') f),
  '["Propio"]'::jsonb, '«propio» muestra solo los valores propios'
);
select is(
  (public.listar_cotizaciones(20, null, null, 'propio') -> 'filas' -> 0 ->> 'proveedor_nombre'),
  'Proveedor Tres', 'el valor propio lleva el nombre del proveedor'
);
select is(
  (select jsonb_agg(f -> 'variacion_pct') from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'f1000000-0000-0000-0000-000000000001') -> 'filas') f),
  '[4.1667, 9.0909]'::jsonb,
  'filtrando por Blue: 4,17 % contra su carga anterior y 9,09 % la primera (contra el valor que tenía al crearlo)'
);
select is(
  (select jsonb_agg(f ->> 'tipo') from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'f1000000-0000-0000-0000-000000000001') -> 'filas') f),
  '["Blue", "Blue"]'::jsonb, 'el filtro por un tipo no trae otros'
);
select is(
  (public.listar_cotizaciones(2, null, null, 'todos') -> 'filas' -> 1 ->> 'variacion_pct')::numeric,
  4.1667::numeric,
  'la variación se calcula antes de paginar: la carga más nueva de Blue conoce a la anterior aunque esté en otra tanda'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos', 'blu') -> 'filas') f),
  2, 'buscar «blu» encuentra las dos cargas de Blue (sin distinguir mayúsculas)'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos', 'general') -> 'filas') f),
  2, 'buscar «general» encuentra solo las cargas del General'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos', 'tres') -> 'filas') f),
  1, 'buscar el nombre del proveedor encuentra su valor propio'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos', '%') -> 'filas') f),
  0, 'los comodines de la búsqueda se escapan: «%» no es «todo»'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos', '_') -> 'filas') f),
  0, 'ni «_» es «cualquier letra»'
);
select throws_ok($$select public.listar_cotizaciones(10, null, null, 'no-es-un-tipo')$$, '22023', null, 'un tipo inválido en el filtro se rechaza');
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'f2000000-0000-0000-0000-000000000001') -> 'filas') f),
  0, 'filtrar por un tipo de otra organización no devuelve nada'
);
-- Tandas: «Cargar más» con el cursor trae el resto sin repetir.
select is(
  (select count(distinct f ->> 'id')::int from (
     select jsonb_array_elements(public.listar_cotizaciones(3, null, null, 'todos') -> 'filas') f
     union all
     select jsonb_array_elements(public.listar_cotizaciones(3, public.listar_cotizaciones(3, null, null, 'todos') ->> 'siguiente_cursor', null, 'todos') -> 'filas')
   ) t),
  6, 'dos tandas de 3 suman 6 filas distintas'
);

-- ============================================================================
-- Historial con alcance «una por empresa»: sin empresa, «todos» deja afuera al General
-- ============================================================================

reset role;
insert into dominio.cotizacion_configuracion (organizacion_id, alcance) values ('11111111-1111-1111-1111-111111111111', 'empresa')
on conflict (organizacion_id) do update set alcance = 'empresa';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos') -> 'filas') f where f ->> 'tipo' = 'General'),
  0, 'con alcance por empresa y sin empresa, «todos» muestra solo tipos y valores propios'
);
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos') -> 'filas') f),
  5, 'tipos y valores propios son de la organización: no dependen de la empresa'
);
select throws_ok($$select public.listar_cotizaciones(10, null, null)$$, '22023', null, 'el General sin empresa sigue pidiendo elegir una');
select throws_ok($$select public.listar_cotizaciones(10, null, null, 'general')$$, '22023', null, 'el filtro «general» sin empresa también pide elegir una (la pantalla lo deshabilita)');
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'propio') -> 'filas')),
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos') -> 'filas') f where f ->> 'tipo' = 'Propio'),
  'sin empresa, «propio» y «todos» no fallan y coinciden en los valores propios'
);

reset role;
update dominio.cotizacion_configuracion set alcance = 'sistema' where organizacion_id = '11111111-1111-1111-1111-111111111111';

-- ============================================================================
-- Vista previa del dólar de un proveedor
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1500) - 'filas',
  '{"ver_costos": true, "dolar_hoy": 1250.0000, "dolar_nuevo": 1500, "productos_total": 2}'::jsonb,
  'la vista previa compara el dólar de hoy (Blue, 1250) con el elegido (propio, 1500) sobre los 2 productos en USD'
);
select is(
  (public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1500) -> 'filas' -> 0) - 'producto_id',
  '{"producto": "Joystick", "costo_usd": 10.00, "costo_hoy": 12500.00, "costo_nuevo": 15000.00, "venta_hoy": 25000.00, "venta_nueva": 30000.00}'::jsonb,
  'Joystick: costo US$ 10 y venta US$ 20 a 1250 y a 1500'
);
select is(
  (public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'ARS', 'general') ->> 'dolar_nuevo')::numeric,
  1000::numeric, 'en pesos el dólar nuevo es el General (D5)'
);
select is(
  (public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000002') ->> 'dolar_nuevo')::numeric,
  1100::numeric, 'con un tipo, el dólar nuevo es su valor'
);
select is(
  jsonb_array_length(public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general', null, null, 1) -> 'filas'),
  1, 'el límite acota la muestra'
);
select is(
  (select count(*)::int from dominio.cotizaciones where proveedor_id is not null),
  1, 'la vista previa no escribe (solo está el valor propio de la asignación anterior)'
);
select throws_ok(
  $$select public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 0)$$,
  '22023', 'Cargá un valor propio mayor que cero.', 'un valor propio inválido se rechaza con el mensaje de la maqueta'
);
select throws_ok(
  $$select public.previsualizar_dolar_proveedor('b2000000-0000-0000-0000-000000000001', 'USD', 'general')$$,
  'PT404', null, 'un proveedor de otra organización no existe'
);
select throws_ok(
  $$select public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'tipo', 'f2000000-0000-0000-0000-000000000001')$$,
  'PT404', null, 'un tipo de otra organización no existe'
);

-- Sin `rentabilidad` los costos salen nulos en el servidor (consulta: cotización en edición, proveedores en lectura).
select pg_temp.como('d1000000-0000-0000-0000-000000000004');
select is(
  (public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1500) -> 'filas' -> 0) - 'producto_id',
  '{"producto": "Joystick", "costo_usd": null, "costo_hoy": null, "costo_nuevo": null, "venta_hoy": 25000.00, "venta_nueva": 30000.00}'::jsonb,
  'sin rentabilidad: los costos son null y la venta se ve'
);
select is(
  (public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1500) ->> 'ver_costos')::boolean,
  false, 'ver_costos es falso sin rentabilidad'
);
-- Con `rentabilidad` en lectura (administración) los ve.
select pg_temp.como('d1000000-0000-0000-0000-000000000005');
select is(
  (public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'propio', null, 1500) -> 'filas' -> 0 ->> 'costo_nuevo')::numeric,
  15000.00::numeric, 'con rentabilidad en lectura (administración) se ven los costos'
);

-- ============================================================================
-- Permisos
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1260, "valor_esperado": 1250}]'::jsonb)$$, '42501', null, 'operador (cotización en lectura): no guarda');
select throws_ok($$select public.previsualizar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1260}]'::jsonb)$$, '42501', null, 'operador: no previsualiza');
select throws_ok($$select public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general')$$, '42501', null, 'operador: no previsualiza el dólar de un proveedor');
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos') -> 'filas') f),
  7, 'operador: lee el historial completo con lectura'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok($$select public.listar_cotizaciones(10, null, null, 'todos')$$, '42501', null, 'depósito (sin cotización): no lee el historial');
select throws_ok($$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1260, "valor_esperado": 1250}]'::jsonb)$$, '42501', null, 'depósito: no guarda');

-- ============================================================================
-- Aislamiento entre organizaciones y anon
-- ============================================================================

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(
  (select count(*)::int from jsonb_array_elements(public.listar_cotizaciones(20, null, null, 'todos') -> 'filas') f),
  0, 'la organización Dos no ve el historial de la Uno'
);
select throws_ok(
  $$select public.guardar_cotizaciones_tipos('[{"tipo_dolar_id": "f1000000-0000-0000-0000-000000000001", "valor": 1260, "valor_esperado": 1250}]'::jsonb)$$,
  'PT404', null, 'la organización Dos no puede cambiar un tipo de la Uno'
);
select is(
  (select valor from dominio.tipos_dolar where id = 'f1000000-0000-0000-0000-000000000001'),
  null::numeric, 'y RLS no le deja ni verlo'
);

reset role;
set local role anon;
select throws_ok($$select public.guardar_cotizaciones_tipos('[]'::jsonb)$$, '42501', null, 'anon no guarda');
select throws_ok($$select public.listar_cotizaciones(10, null, null, 'todos')$$, '42501', null, 'anon no lista');
select throws_ok($$select public.previsualizar_cotizaciones_tipos('[]'::jsonb)$$, '42501', null, 'anon no previsualiza');
select throws_ok($$select public.previsualizar_dolar_proveedor('b1000000-0000-0000-0000-000000000001', 'USD', 'general')$$, '42501', null, 'anon no previsualiza el dólar de un proveedor');

reset role;
-- ============================================================================
-- Vista previa y guardado cuentan el mismo alcance aunque quien edita no lea productos
-- ============================================================================

reset role;
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'productos', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = 'ninguno';
select set_config('prueba.blue', (select valor::text from dominio.tipos_dolar where id = 'f1000000-0000-0000-0000-000000000001'), true);
select pg_temp.como('d1000000-0000-0000-0000-000000000004');

select is(
  (select f ->> 'productos' from jsonb_array_elements(public.previsualizar_cotizaciones_tipos(
     jsonb_build_array(jsonb_build_object('tipo_dolar_id', 'f1000000-0000-0000-0000-000000000001', 'valor', round(current_setting('prueba.blue')::numeric * 1.01, 2), 'valor_esperado', current_setting('prueba.blue')::numeric))) -> 'filas') f),
  '2', 'sin lectura de productos la vista previa igual cuenta los 2 productos en USD que alcanza Blue'
);
select is(
  (select f ->> 'proveedores' from jsonb_array_elements(public.previsualizar_cotizaciones_tipos(
     jsonb_build_array(jsonb_build_object('tipo_dolar_id', 'f1000000-0000-0000-0000-000000000001', 'valor', round(current_setting('prueba.blue')::numeric * 1.01, 2), 'valor_esperado', current_setting('prueba.blue')::numeric))) -> 'filas') f),
  '2', 'y los 2 proveedores que lo usan'
);
select lives_ok($q$select public.guardar_cotizaciones_tipos(jsonb_build_array(jsonb_build_object('tipo_dolar_id', 'f1000000-0000-0000-0000-000000000001', 'valor', round(current_setting('prueba.blue')::numeric * 1.01, 2), 'valor_esperado', current_setting('prueba.blue')::numeric)))$q$, 'guarda sin lectura de productos');
reset role;
select is(
  (select productos_alcanzados from dominio.cotizaciones where tipo_dolar_id = 'f1000000-0000-0000-0000-000000000001' order by cargada_en desc, id desc limit 1),
  2, 'lo que registra el guardado coincide con lo que mostró la vista previa'
);

select * from finish();
rollback;
