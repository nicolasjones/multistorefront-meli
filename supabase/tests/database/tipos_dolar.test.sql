-- F-PRE-16 (MSF-1071, épica MSF-1070) · FR-001, FR-012, SC-001: tipos de dólar de la organización.
-- Cubre: alta (recorte, valor inicial, evento), validaciones (nombre vacío, repetido, «General»/«Propio», valor
-- fuera de 1–1.000.000), edición solo del nombre, desactivar/reactivar/eliminar con las reglas de D9 (proveedores que
-- lo usan, historial), permisos por rol (incluida una persona acotada por empresa), aislamiento entre dos
-- organizaciones, `anon` sin ejecución, `service_role` y borrado de una organización con tipos e historial.
begin;

select plan(77);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos'),
  ('33333333-3333-3333-3333-333333333333', 'Organización Tres');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'deposito@example.com'),
  ('d1000000-0000-0000-0000-000000000004', 'acotado@example.com'),
  ('d1000000-0000-0000-0000-000000000005', 'acotado-lee@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

-- cotizacion_dolar: administrador = edición; operador = lectura; deposito = ninguno.
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'deposito'),
  ('d1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

-- Personas con rol por empresa: `cotizacion_dolar` es una sección compartida (rige el mejor rol de sus empresas).
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno');
insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'consulta');

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786'),
  ('b3000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Proveedor Tres', '30701234568');

-- Un tipo de la organización Dos (para el aislamiento) y uno de la Tres (para el borrado de la organización).
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 900),
  ('f3000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'De la Tres', 800);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id) values
  ('b3000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'USD', 'tipo', 'f3000000-0000-0000-0000-000000000001');
insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, tipo_dolar_id, tipo_dolar_nombre) values
  ('33333333-3333-3333-3333-333333333333', 800, 'Alguien', 'f3000000-0000-0000-0000-000000000001', 'De la Tres');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Privilegios y estructura
-- ============================================================================

select ok((select relrowsecurity from pg_class where oid = 'dominio.tipos_dolar'::regclass), 'tipos_dolar tiene RLS');
select is(has_table_privilege('anon', 'dominio.tipos_dolar', 'select'), false, 'anon no lee los tipos de dólar');
select is(
  has_table_privilege('authenticated', 'dominio.tipos_dolar', 'insert')
    or has_table_privilege('authenticated', 'dominio.tipos_dolar', 'update')
    or has_table_privilege('authenticated', 'dominio.tipos_dolar', 'delete'),
  false, 'authenticated no escribe la tabla: solo las RPC'
);
select ok(
  has_table_privilege('service_role', 'dominio.tipos_dolar', 'select') and has_table_privilege('service_role', 'dominio.tipos_dolar', 'insert')
  and has_table_privilege('service_role', 'dominio.tipos_dolar', 'update') and has_table_privilege('service_role', 'dominio.tipos_dolar', 'delete'),
  'service_role opera la tabla (grant explícito de la migración)'
);
select ok(
  not has_function_privilege('anon', 'public.guardar_tipo_dolar(uuid, text, numeric)', 'execute')
  and has_function_privilege('authenticated', 'public.guardar_tipo_dolar(uuid, text, numeric)', 'execute'),
  'guardar_tipo_dolar: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.cambiar_estado_tipo_dolar(uuid, boolean)', 'execute')
  and has_function_privilege('authenticated', 'public.cambiar_estado_tipo_dolar(uuid, boolean)', 'execute'),
  'cambiar_estado_tipo_dolar: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.eliminar_tipo_dolar(uuid)', 'execute')
  and has_function_privilege('authenticated', 'public.eliminar_tipo_dolar(uuid)', 'execute'),
  'eliminar_tipo_dolar: authenticated sí, anon no'
);
select ok(
  not has_function_privilege('anon', 'public.listar_tipos_dolar()', 'execute')
  and has_function_privilege('authenticated', 'public.listar_tipos_dolar()', 'execute'),
  'listar_tipos_dolar: authenticated sí, anon no'
);
select is(
  (select count(*)::int from public.tipos_evento_actividad
    where tipo in ('tipo_dolar.creado', 'tipo_dolar.desactivado', 'tipo_dolar.reactivado', 'tipo_dolar.eliminado') and not sensible),
  4, 'los cuatro eventos de los tipos están en el catálogo y no son sensibles'
);
select ok(
  (select prosrc from pg_proc where oid = 'public.cambiar_estado_tipo_dolar(uuid, boolean)'::regprocedure) ~* 'for update'
  and (select prosrc from pg_proc where oid = 'public.eliminar_tipo_dolar(uuid)'::regprocedure) ~* 'for update',
  'desactivar y eliminar bloquean la fila del tipo (contra la carrera con asignar)'
);

-- ============================================================================
-- Alta
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select lives_ok($$select public.guardar_tipo_dolar(null, '  Blue  ', 1510)$$, 'administrador: crea un tipo de dólar');
select is((select nombre from dominio.tipos_dolar where lower(nombre) = 'blue'), 'Blue', 'el nombre se guarda recortado');
select is((select valor from dominio.tipos_dolar where nombre = 'Blue'), 1510.0000::numeric, 'guarda el valor inicial');
select is(
  (select organizacion_id from dominio.tipos_dolar where nombre = 'Blue'),
  '11111111-1111-1111-1111-111111111111'::uuid, 'la organización sale de la sesión'
);
select is((select activo from dominio.tipos_dolar where nombre = 'Blue'), true, 'nace activo');
select is(
  (select creado_por from dominio.tipos_dolar where nombre = 'Blue'),
  'd1000000-0000-0000-0000-000000000001'::uuid, 'la persona que lo creó la fija la base'
);
select is(
  public.guardar_tipo_dolar(null, 'Mínimo', 1) is not null and public.guardar_tipo_dolar(null, 'Máximo', 1000000) is not null,
  true, 'acepta los extremos del rango (1 y 1.000.000) y devuelve el id'
);
reset role;
select is(
  (select count(*)::int from registro_actividad where tipo = 'tipo_dolar.creado' and detalle like 'Creó el tipo de dólar Blue%'),
  1, 'registra tipo_dolar.creado'
);
select is(
  (select count(*)::int from dominio.cotizaciones where tipo_dolar_id is not null and organizacion_id = '11111111-1111-1111-1111-111111111111'),
  0, 'crear un tipo no escribe el historial: ese registro empieza con la primera carga de su valor'
);

-- ============================================================================
-- Validaciones (R4)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select throws_ok($$select public.guardar_tipo_dolar(null, 'blue', 1600)$$, '22023', 'Ya existe un tipo de dólar con ese nombre.', 'rechaza un nombre repetido sin distinguir mayúsculas');
select throws_ok($$select public.guardar_tipo_dolar(null, '   ', 1600)$$, '22023', 'Escribí un nombre para el tipo de dólar.', 'rechaza un nombre vacío');
select throws_ok($$select public.guardar_tipo_dolar(null, null, 1600)$$, '22023', 'Escribí un nombre para el tipo de dólar.', 'rechaza un nombre nulo');
select throws_ok($$select public.guardar_tipo_dolar(null, 'General', 1600)$$, '22023', null, 'rechaza «General»');
select throws_ok($$select public.guardar_tipo_dolar(null, ' propio ', 1600)$$, '22023', null, 'rechaza «Propio» (sin distinguir mayúsculas ni espacios)');
select throws_ok($$select public.guardar_tipo_dolar(null, repeat('x', 61), 1600)$$, '22023', null, 'rechaza un nombre de más de 60 caracteres');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Cero', 0)$$, '22023', 'La cotización debe estar entre 1 y 1.000.000.', 'rechaza el valor cero');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Negativo', -5)$$, '22023', null, 'rechaza un valor negativo');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Bajo', 0.5)$$, '22023', null, 'rechaza un valor menor que 1');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Alto', 1000000.01)$$, '22023', null, 'rechaza un valor mayor que 1.000.000');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Nulo', null)$$, '22023', null, 'rechaza un valor nulo');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Nan', 'NaN'::numeric)$$, '22023', null, 'rechaza NaN');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Decimales', 1510.12345)$$, '22023', null, 'rechaza más de 4 decimales');
select is(
  (select count(*)::int from dominio.tipos_dolar where organizacion_id = '11111111-1111-1111-1111-111111111111'),
  3, 'ningún intento inválido creó un tipo (quedan Blue, Mínimo y Máximo)'
);

-- ============================================================================
-- Edición: solo el nombre
-- ============================================================================

select lives_ok(
  $$select public.guardar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Blue'), 'Blue oficial', null)$$,
  'renombra un tipo (sin valor)'
);
select is((select valor from dominio.tipos_dolar where nombre = 'Blue oficial'), 1510.0000::numeric, 'renombrar no toca el valor');
select lives_ok(
  $$select public.guardar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Blue oficial'), 'BLUE OFICIAL', 1510)$$,
  'cambiar solo las mayúsculas del propio nombre no es un repetido (y mandar el mismo valor está bien)'
);
select throws_ok(
  $$select public.guardar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'BLUE OFICIAL'), 'Mínimo', null)$$,
  '22023', 'Ya existe un tipo de dólar con ese nombre.', 'no se puede renombrar al nombre de otro tipo'
);
select throws_ok(
  $$select public.guardar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'BLUE OFICIAL'), 'BLUE OFICIAL', 1600)$$,
  '22023', null, 'el valor de un tipo existente no se cambia por acá (se carga con «Guardar cotizaciones»)'
);
select is((select valor from dominio.tipos_dolar where nombre = 'BLUE OFICIAL'), 1510.0000::numeric, 'el valor no se pisó');
select throws_ok(
  $$select public.guardar_tipo_dolar('f2000000-0000-0000-0000-000000000001', 'Robado', null)$$,
  'PT404', null, 'un tipo de otra organización no se puede editar (no existe para esta sesión)'
);
select throws_ok(
  $$select public.guardar_tipo_dolar('00000000-0000-0000-0000-00000000dead', 'Fantasma', null)$$,
  'PT404', null, 'un tipo inexistente responde no encontrado'
);
select is((select nombre from dominio.tipos_dolar where id = 'f2000000-0000-0000-0000-000000000001'), null, 'la sesión no ve el tipo de la otra organización');

-- ============================================================================
-- Desactivar, reactivar y eliminar
-- ============================================================================

select lives_ok($$select public.guardar_tipo_dolar(null, 'Oficial', 1450)$$, 'crea Oficial');
select lives_ok($$select public.guardar_tipo_dolar(null, 'Efímero', 200)$$, 'crea Efímero');
reset role;
-- Un proveedor usa BLUE OFICIAL; Oficial tiene una carga en el historial.
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo',
   (select id from dominio.tipos_dolar where nombre = 'BLUE OFICIAL'));
insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, tipo_dolar_id, tipo_dolar_nombre)
select organizacion_id, valor, 'Alguien', id, nombre from dominio.tipos_dolar where nombre = 'Oficial';

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select throws_ok(
  $$select public.cambiar_estado_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'BLUE OFICIAL'), false)$$,
  '22023', 'No se puede desactivar «BLUE OFICIAL»: 1 proveedor(es) lo usan. Primero cambiales el dólar.',
  'no se desactiva un tipo que usa un proveedor'
);
select is((select activo from dominio.tipos_dolar where nombre = 'BLUE OFICIAL'), true, 'sigue activo');
select throws_ok(
  $$select public.eliminar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'BLUE OFICIAL'))$$,
  '22023', 'No se puede eliminar «BLUE OFICIAL»: 1 proveedor(es) lo usan.', 'no se elimina un tipo que usa un proveedor'
);
select throws_ok(
  $$select public.eliminar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'))$$,
  '22023', '«Oficial» tiene historial: se puede desactivar, no eliminar.', 'un tipo con historial se desactiva, no se elimina'
);
select lives_ok(
  $$select public.cambiar_estado_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'), false)$$,
  'desactiva un tipo sin proveedores aunque tenga historial'
);
select is((select activo from dominio.tipos_dolar where nombre = 'Oficial'), false, 'queda desactivado');
select lives_ok(
  $$select public.cambiar_estado_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'), false)$$,
  'repetir el estado no falla (idempotente)'
);
select throws_ok(
  $$select public.cambiar_estado_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'), null)$$,
  '22023', null, 'el estado es obligatorio'
);
select lives_ok(
  $$select public.cambiar_estado_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'), true)$$,
  'reactiva el tipo'
);
select lives_ok(
  $$select public.eliminar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Efímero'))$$,
  'elimina un tipo sin proveedores ni historial'
);
select is((select count(*)::int from dominio.tipos_dolar where nombre = 'Efímero'), 0, 'desaparece');
reset role;
select is(
  (select count(*)::int from registro_actividad where tipo = 'tipo_dolar.desactivado' and detalle = 'Desactivó el tipo de dólar Oficial'),
  1, 'un solo evento tipo_dolar.desactivado (la repetición idempotente no duplica)'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'tipo_dolar.reactivado' and detalle = 'Reactivó el tipo de dólar Oficial'),
  1, 'registra tipo_dolar.reactivado'
);
select is(
  (select count(*)::int from registro_actividad where tipo = 'tipo_dolar.eliminado' and detalle = 'Eliminó el tipo de dólar Efímero'),
  1, 'registra tipo_dolar.eliminado'
);
select is(
  (select count(*)::int from registro_actividad where tipo like 'tipo_dolar.%' and detalle ~ 'cuit|20123456786'),
  0, 'los eventos no llevan datos del proveedor'
);

-- ============================================================================
-- Listado
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(
  (select jsonb_agg(to_jsonb(l) - 'id' order by l.nombre) from public.listar_tipos_dolar() l where l.nombre in ('BLUE OFICIAL', 'Oficial')),
  '[{"nombre": "BLUE OFICIAL", "valor": 1510.0000, "activo": true, "proveedores_usan": 1, "tiene_historial": false},
    {"nombre": "Oficial", "valor": 1450.0000, "activo": true, "proveedores_usan": 0, "tiene_historial": true}]'::jsonb,
  'lista cada tipo con cuántos proveedores lo usan y si tiene historial'
);
select is(
  (select count(*)::int from public.listar_tipos_dolar()), 4, 'lista solo los tipos de la organización (Blue, Mínimo, Máximo y Oficial)'
);

-- ============================================================================
-- Permisos
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is((select count(*)::int from public.listar_tipos_dolar()), 4, 'operador (lectura): ve los tipos');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Intruso', 1000)$$, '42501', null, 'operador (lectura): no crea tipos');
select throws_ok(
  $$select public.cambiar_estado_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'), false)$$,
  '42501', null, 'operador (lectura): no desactiva'
);
select throws_ok(
  $$select public.eliminar_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'))$$,
  '42501', null, 'operador (lectura): no elimina'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000003');

select throws_ok($$select * from public.listar_tipos_dolar()$$, '42501', null, 'depósito (sin acceso): no lista');
select is((select count(*)::int from dominio.tipos_dolar), 0, 'depósito (sin acceso): la RLS no le muestra filas');
select throws_ok($$select public.guardar_tipo_dolar(null, 'Intruso', 1000)$$, '42501', null, 'depósito: no crea tipos');

select pg_temp.como('d1000000-0000-0000-0000-000000000004');

select lives_ok(
  $$select public.guardar_tipo_dolar(null, 'Desde una tienda', 1300)$$,
  'quien tiene rol de edición en una tienda edita los tipos de toda la organización (sección compartida)'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000005');

select throws_ok(
  $$select public.guardar_tipo_dolar(null, 'Solo lectura', 1300)$$,
  '42501', null, 'quien solo tiene lectura en su tienda no escribe'
);

-- ============================================================================
-- Aislamiento entre organizaciones
-- ============================================================================

select pg_temp.como('d2000000-0000-0000-0000-000000000001');

select is((select jsonb_agg(l.nombre) from public.listar_tipos_dolar() l), '["Ajeno"]'::jsonb, 'la organización Dos solo ve sus tipos');
select lives_ok(
  $$select public.guardar_tipo_dolar(null, 'Blue', 1500)$$,
  'el nombre «Blue» se puede repetir en otra organización'
);
select throws_ok(
  $$select public.cambiar_estado_tipo_dolar((select id from dominio.tipos_dolar where nombre = 'Oficial'), false)$$,
  'PT404', null, 'no se desactiva un tipo de otra organización'
);

-- ============================================================================
-- anon
-- ============================================================================

reset role;
set local role anon;
select throws_ok($$select public.guardar_tipo_dolar(null, 'Anon', 1000)$$, '42501', null, 'anon no ejecuta guardar_tipo_dolar');
select throws_ok($$select * from public.listar_tipos_dolar()$$, '42501', null, 'anon no ejecuta listar_tipos_dolar');
reset role;

-- ============================================================================
-- Borrado de una organización con tipos, asignaciones e historial
-- ============================================================================

select lives_ok(
  $$delete from public.organizaciones where id = '33333333-3333-3333-3333-333333333333'$$,
  'se puede borrar una organización con tipos, asignaciones e historial de un tipo'
);
select is(
  (select (select count(*) from dominio.tipos_dolar where organizacion_id = '33333333-3333-3333-3333-333333333333')
        + (select count(*) from dominio.proveedor_moneda_dolar where organizacion_id = '33333333-3333-3333-3333-333333333333')
        + (select count(*) from dominio.cotizaciones where organizacion_id = '33333333-3333-3333-3333-333333333333'))::int,
  0, 'todo cae con la organización'
);

select * from finish();
rollback;
