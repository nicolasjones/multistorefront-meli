-- F-PRE-31 (épica MSF-1087): margen mínimo por producto y por empresa. Cubre la columna y sus privilegios, el núcleo de cálculo
-- (ganancia mínima SOBRE EL COSTO: bajo el mínimo ⇔ neto < costo × (1 + mínimo/100) redondeado a 2 decimales), el aviso previo,
-- los eventos de Actividad escritos por los disparadores diferidos (con y sin confirmar, sin importes), que un fallo al registrar no
-- revierte el guardado, la visibilidad de esos eventos (solo con `rentabilidad`) y las firmas de las RPC modificadas.
-- Convenciones: `set constraints all immediate` antes de leer los eventos diferidos; las marcas de sesión se reinician con
-- `set_config(..., true)` antes de probar una escritura directa; cada escenario usa su propio producto.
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

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno'),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda Dos'),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Ajena');

insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'consulta');

insert into dominio.cotizacion_inicial (organizacion_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 1000),
  ('22222222-2222-2222-2222-222222222222', 2000);

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1500);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001', null);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Cantidad de eventos de un tipo cuyo detalle contiene un texto (se lee sin RLS: es del test, no de la persona).
create function pg_temp.n(p_tipo text, p_texto text default '') returns int language sql security definer as $$
  select count(*)::int from public.registro_actividad r
   where r.organizacion_id = '11111111-1111-1111-1111-111111111111' and r.tipo = p_tipo and r.detalle like '%' || p_texto || '%'
$$;

-- Productos de los escenarios (ARS: neto = precio de lista; sin mínimo de producto, rige el de la empresa).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Borde', 'BORDE', 'ARS', 130),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Bajo', 'BAJO', 'ARS', 129.99),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Costo cero', 'CERO', 'ARS', 1),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Sin costo', 'SINCOSTO', 'ARS', 1),
  ('a1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Pisa', 'PISA', 'ARS', 130),
  ('a1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'Dolar proveedor', 'USDPROV', 'USD', 1),
  ('a1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'Dolar general', 'USDGEN', 'USD', 1),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 'AJENO', 'ARS', 1);
update dominio.productos set proveedor_id = 'b1000000-0000-0000-0000-000000000001' where id = 'a1000000-0000-0000-0000-000000000006';
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 100),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 100),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 0),
  ('a1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 100),
  ('a1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 1),
  ('a1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 1),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 1);

-- ============================================================================
-- Columnas, restricción y privilegios
-- ============================================================================

select is(
  (select count(*)::int from information_schema.columns
    where table_schema = 'dominio' and table_name in ('productos', 'precios_empresa') and column_name = 'margen_minimo'),
  2, 'la columna margen_minimo existe en productos y en precios_empresa');
select throws_ok(
  $$update dominio.productos set margen_minimo = -1 where id = 'a1000000-0000-0000-0000-000000000001'$$,
  '23514', null, 'un margen mínimo negativo viola la restricción de productos');
select is(has_column_privilege('anon', 'dominio.productos', 'margen_minimo', 'select'), false, 'anon no lee margen_minimo del producto');
select is(has_column_privilege('anon', 'dominio.productos', 'margen_minimo', 'update'), false, 'anon no escribe margen_minimo del producto');
select is(has_column_privilege('anon', 'dominio.precios_empresa', 'margen_minimo', 'select'), false, 'anon no lee margen_minimo de la empresa');

-- ============================================================================
-- Núcleo de cálculo (private.evaluar_margen): solo service_role
-- ============================================================================

reset role;
select is(
  (select count(*)::int from unnest(array[
      'private.margen_calculo(uuid, uuid, uuid[], jsonb, jsonb)', 'private.evaluar_margen(uuid, uuid, uuid)'
    ]) f (firma) where has_function_privilege('anon', f.firma, 'execute') or has_function_privilege('authenticated', f.firma, 'execute')),
  0, 'el núcleo de cálculo no lo ejecuta ni anon ni authenticated');
select is(has_function_privilege('service_role', 'private.evaluar_margen(uuid, uuid, uuid)', 'execute'), true, 'service_role sí ejecuta el núcleo');

-- Mínimo de la empresa: 30 % sobre el costo. Costo 100 → el neto mínimo es 130,00.
insert into dominio.precios_empresa (empresa_id, organizacion_id, margen_minimo) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 30)
on conflict (empresa_id) do update set margen_minimo = 30;

select is((select bajo_minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001')),
  false, 'neto 130,00 con costo 100 y mínimo 30 %: no está bajo el mínimo');
select is((select bajo_minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001')),
  true, 'neto 129,99: bajo el mínimo');
select is(coalesce((select bajo_minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001')), false),
  false, 'costo 0: no se evalúa');
select is(coalesce((select bajo_minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001')), false),
  false, 'sin costo: no se evalúa');
select is(coalesce((select bajo_minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002')), false),
  false, 'sin mínimo en la empresa: no se evalúa');

-- El mínimo del producto pisa al de la empresa.
update dominio.productos set margen_minimo = 10 where id = 'a1000000-0000-0000-0000-000000000005';
select is((select bajo_minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001')),
  false, 'el mínimo del producto (10 %) pisa al de la empresa (30 %)');
select is((select minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001')),
  10.00::numeric, 'y el mínimo efectivo es el del producto');

-- Dólar: costo y precio se convierten con el mismo dólar efectivo (el del proveedor, 1.500, o el General, 1.000).
update dominio.productos set margen_minimo = 0 where id in ('a1000000-0000-0000-0000-000000000006', 'a1000000-0000-0000-0000-000000000007');
select is((select costo_ars from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000006', 'e1000000-0000-0000-0000-000000000001')),
  1500.00::numeric, 'costo en USD con el dólar del proveedor');
select is((select costo_ars from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000007', 'e1000000-0000-0000-0000-000000000001')),
  1000.00::numeric, 'costo en USD sin proveedor con el General');
select is((select bajo_minimo from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000006', 'e1000000-0000-0000-0000-000000000001')),
  false, 'misma conversión en precio y costo: con mínimo 0 % igualar el costo no es estar bajo el mínimo');

-- Otra organización o empresa ajena: sin filas.
select is((select count(*)::int from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a2000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001')),
  0, 'un producto de otra organización no se evalúa');
select is((select count(*)::int from private.evaluar_margen('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-000000000001')),
  0, 'una empresa de otra organización no se evalúa');

-- ============================================================================
-- RPC de aviso (solo lectura) y compuerta de rentabilidad
-- ============================================================================

select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('previsualizar_margen_minimo', 'previsualizar_margen_minimo_regla')),
  2, 'una sola firma de cada RPC de aviso (sin sobrecargas ambiguas)');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('previsualizar_margen_minimo', 'previsualizar_margen_minimo_regla')
      and has_function_privilege('anon', p.oid, 'execute')),
  0, 'anon no ejecuta las RPC de aviso');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select count(*)::int from public.previsualizar_margen_minimo('a1000000-0000-0000-0000-000000000002')),
  1, 'aviso de un producto bajo el mínimo: una empresa');
select is(
  (select empresa_nombre from public.previsualizar_margen_minimo('a1000000-0000-0000-0000-000000000002')),
  'Tienda Uno', 'la empresa avisada es la que tiene el mínimo');
select is(
  (select count(*)::int from public.previsualizar_margen_minimo('a1000000-0000-0000-0000-000000000002', 130)),
  0, 'con un precio propuesto de 130,00 ya no hay aviso');
select is(
  (select count(*)::int from public.previsualizar_margen_minimo(null, 129.99, 100, 'ARS')),
  1, 'alta con precio 129,99 y costo 100: aviso');
select is(public.previsualizar_margen_minimo_regla('e1000000-0000-0000-0000-000000000001', null, null, 30), 1,
  'la regla con el mínimo actual deja un producto bajo el mínimo (Bajo)');
select is(public.previsualizar_margen_minimo_regla('e1000000-0000-0000-0000-000000000001', null, null, null), 0,
  'quitar el mínimo no deja productos bajo el mínimo');
select throws_ok($$select public.previsualizar_margen_minimo_regla('e2000000-0000-0000-0000-000000000001', null, null, 30)$$,
  'PT404', null, 'la empresa de otra organización responde como inexistente');
select throws_ok($$select * from public.previsualizar_margen_minimo('a2000000-0000-0000-0000-000000000001')$$,
  'PT404', null, 'el producto de otra organización responde como inexistente');

-- Sin rentabilidad (operador): 42501.
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.previsualizar_margen_minimo('a1000000-0000-0000-0000-000000000002')$$,
  '42501', null, 'sin rentabilidad no se puede previsualizar el margen');
select throws_ok($$select public.previsualizar_margen_minimo_regla('e1000000-0000-0000-0000-000000000001', null, null, 30)$$,
  '42501', null, 'ni el de una regla');
select is((select count(*)::int from private.margen_de_sesion('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001')),
  0, 'la función de sesión no devuelve nada sin rentabilidad');

-- ============================================================================
-- Eventos de Actividad (disparadores diferidos)
-- ============================================================================

reset role;
select is(
  (select count(*)::int from public.tipos_evento_actividad where tipo in ('producto.precio_bajo_minimo', 'precios.bajo_minimo_lote') and not sensible),
  2, 'los dos tipos están en el catálogo y no son sensibles');

-- Una escritura directa sin la marca de la RPC no registra nada.
select set_config('margen.registrar', 'off', true);
update dominio.productos set precio_lista = 100 where id = 'a1000000-0000-0000-0000-000000000001';
set constraints all immediate;
select is(pg_temp.n('producto.precio_bajo_minimo'), 0, 'un update directo sin la marca de la RPC no registra el evento');
update dominio.productos set precio_lista = 130 where id = 'a1000000-0000-0000-0000-000000000001';

-- Guardar bajo el mínimo SIN confirmar el aviso: queda el evento y lo dice.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000001', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
      'Borde', null, 'BORDE', '{}', 'ARS', 129.99, 100)$$,
  'se puede guardar un precio bajo el mínimo: el guardado nunca se bloquea');
reset role;
set constraints all immediate;
select is(pg_temp.n('producto.precio_bajo_minimo', 'sin confirmar'), 1, 'el evento queda registrado y dice que no se confirmó el aviso');
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'producto.precio_bajo_minimo' and detalle ~ '[0-9]+[.,][0-9]{2}\s*(ARS|\$)'),
  0, 'el detalle no lleva importes de precio ni de costo');

-- Guardar bajo el mínimo CONFIRMANDO el aviso.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000002', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000002'),
      'Bajo', null, 'BAJO', '{}', 'ARS', 120, 100, p_confirmo_bajo_minimo => true)$$,
  'guardar confirmando el aviso');
reset role;
set constraints all immediate;
select is(pg_temp.n('producto.precio_bajo_minimo', 'la persona confirmó'), 1, 'el evento dice que la persona confirmó el aviso');

-- Guardar solo el nombre no registra (no cambió precio, costo ni mínimo).
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000002', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000002'),
      'Bajo renombrado', null, 'BAJO', '{}', 'ARS', 120, 100)$$,
  'guardar solo el nombre');
reset role;
set constraints all immediate;
select is(pg_temp.n('producto.precio_bajo_minimo'), 2, 'cambiar solo el nombre no agrega eventos');

-- Una persona sin rentabilidad no ve el evento (D31) ni en la lectura ni en la exportación.
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.registro_actividad where tipo = 'producto.precio_bajo_minimo'), 0,
  'sin rentabilidad el evento no se ve en Actividad');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select cmp_ok((select count(*)::int from public.registro_actividad where tipo = 'producto.precio_bajo_minimo'), '>=', 1,
  'con rentabilidad el evento se ve');

-- Un fallo al registrar NO revierte el guardado: un disparador de prueba hace fallar el registro de este tipo.
reset role;
create function pg_temp.falla_registro() returns trigger language plpgsql as $$
begin
  if new.tipo = 'producto.precio_bajo_minimo' then raise exception 'falla simulada'; end if;
  return new;
end $$;
create trigger zz_falla_registro before insert on public.registro_actividad
  for each row execute function pg_temp.falla_registro();
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000005', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000005'),
      'Pisa', null, 'PISA', '{}', 'ARS', 50, 100)$$,
  'el guardado sigue aunque el registro del evento falle');
reset role;
set constraints all immediate;
select is((select precio_lista from dominio.productos where id = 'a1000000-0000-0000-0000-000000000005'), 50.00::numeric,
  'el precio quedó guardado');
drop trigger zz_falla_registro on public.registro_actividad;

-- ============================================================================
-- Guardado del mínimo por RPC: validación y compatibilidad con quien no lo manda
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000003', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
      'Costo cero', null, 'CERO', '{}', 'ARS', 1, 0, p_margen_minimo => -5, p_cambiar_margen_minimo => true)$$,
  '22023', null, 'un mínimo negativo se rechaza');
select lives_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000003', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
      'Costo cero', null, 'CERO', '{}', 'ARS', 1, 0, p_margen_minimo => 12.5, p_cambiar_margen_minimo => true)$$,
  'se guarda un mínimo válido');
select is((select margen_minimo from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'), 12.50::numeric, 'queda guardado');
select lives_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000003', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
      'Costo cero 2', null, 'CERO', '{}', 'ARS', 1, 0)$$,
  'un llamador que no manda el mínimo');
select is((select margen_minimo from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'), 12.50::numeric,
  'no borra el mínimo guardado');
select lives_ok(
  $$select public.actualizar_producto(
      'a1000000-0000-0000-0000-000000000003', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'),
      'Costo cero 2', null, 'CERO', '{}', 'ARS', 1, 0, p_margen_minimo => null, p_cambiar_margen_minimo => true)$$,
  'cambiar con valor nulo');
select is((select margen_minimo from dominio.productos where id = 'a1000000-0000-0000-0000-000000000003'), null,
  'quita el mínimo del producto');

-- La regla de la empresa: valida, guarda y mueve updated_at.
select throws_ok(
  $$select public.guardar_regla_precio_empresa('e1000000-0000-0000-0000-000000000002', 'central', 0, null, null, -1, true)$$,
  '23514', null, 'un mínimo negativo de la empresa se rechaza');
select lives_ok(
  $$select public.guardar_regla_precio_empresa('e1000000-0000-0000-0000-000000000002', 'central', 0, null, null, 20, true)$$,
  'se guarda el mínimo de la empresa');
select is((select margen_minimo from dominio.precios_empresa where empresa_id = 'e1000000-0000-0000-0000-000000000002'), 20.00::numeric,
  'queda guardado en precios_empresa');

-- La RPC de precio propio y la masiva conservan una sola firma y el anon cerrado.
reset role;
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('crear_producto', 'actualizar_producto', 'guardar_regla_precio_empresa',
      'fijar_precio_propio', 'aplicar_actualizacion_precios')),
  5, 'una sola firma de cada una de las cinco RPC modificadas');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('crear_producto', 'actualizar_producto', 'guardar_regla_precio_empresa',
      'fijar_precio_propio', 'aplicar_actualizacion_precios', 'previsualizar_actualizacion_precios', 'exportar_actividad')
      and has_function_privilege('anon', p.oid, 'execute')),
  0, 'anon no ejecuta ninguna de ellas');

-- ============================================================================
-- Vista previa masiva: clave bajo_minimo
-- ============================================================================

-- La bandera `precios_masivos` nace apagada (lo hace cada pgTAP que la usa): este caso la enciende y la deja como estaba al terminar la transacción.
delete from public.banderas_plataforma where clave = 'precios_masivos';
insert into public.banderas_plataforma (clave, activa, descripcion) values ('precios_masivos', true, 'Actualización masiva de precios');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select ok(
  (public.previsualizar_actualizacion_precios('porcentaje', '{"cambia":"precio_lista","alcance":"todos","porcentaje":-50}'::jsonb)) ? 'bajo_minimo',
  'la vista previa masiva trae la clave bajo_minimo');
select cmp_ok(
  (public.previsualizar_actualizacion_precios('porcentaje', '{"cambia":"precio_lista","alcance":"todos","porcentaje":-50}'::jsonb)->>'bajo_minimo')::int,
  '>=', 1, 'bajar el precio a la mitad deja productos bajo el mínimo');

-- ============================================================================
-- Aviso al fijar un precio propio
-- ============================================================================

reset role;
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'previsualizar_margen_minimo_precio_propio'),
  1, 'una sola firma de la RPC de aviso del precio propio');
select is(has_function_privilege('anon', 'public.previsualizar_margen_minimo_precio_propio(uuid, uuid, text, numeric)', 'execute'), false,
  'anon no ejecuta el aviso del precio propio');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select count(*)::int from public.previsualizar_margen_minimo_precio_propio(
    'a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', 'ARS', 100)),
  1, 'un precio propio bajo (100 con costo 100 y mínimo 30 %) queda bajo el mínimo');
select is(
  (select empresa_nombre from public.previsualizar_margen_minimo_precio_propio(
    'a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', 'ARS', 100)),
  'Tienda Uno', 'y avisa por la empresa indicada');
select is(
  (select count(*)::int from public.previsualizar_margen_minimo_precio_propio(
    'a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', 'ARS', 200)),
  0, 'un precio propio alto no avisa');
select throws_ok(
  $$select * from public.previsualizar_margen_minimo_precio_propio('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', 'ARS', 0)$$,
  '22023', null, 'un importe en cero se rechaza');
select throws_ok(
  $$select * from public.previsualizar_margen_minimo_precio_propio('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', 'EUR', 10)$$,
  '22023', null, 'una moneda inválida se rechaza');
select throws_ok(
  $$select * from public.previsualizar_margen_minimo_precio_propio('a1000000-0000-0000-0000-000000000002', 'e2000000-0000-0000-0000-000000000001', 'ARS', 100)$$,
  'PT404', null, 'una empresa de otra organización responde como inexistente');
select throws_ok(
  $$select * from public.previsualizar_margen_minimo_precio_propio('a2000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'ARS', 100)$$,
  'PT404', null, 'un producto de otra organización responde como inexistente');
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok(
  $$select * from public.previsualizar_margen_minimo_precio_propio('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', 'ARS', 100)$$,
  '42501', null, 'sin rentabilidad no se puede previsualizar el precio propio');

-- ============================================================================
-- Lectura de los eventos sin rentabilidad (D31): listado, detalle, opciones y exportación
-- ============================================================================

reset role;
-- Eventos de control sembrados a mano (uno de cada tipo del margen y uno común) en la empresa del operador.
insert into registro_actividad (id, organizacion_id, empresa_id, actor_id, actor_nombre, tipo, detalle, creado_en) values
  ('a0000000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001',
    'd1000000-0000-0000-0000-000000000001', 'Ana Admin', 'producto.precio_bajo_minimo', 'Control: producto bajo el mínimo', now()),
  ('a0000000-0000-0000-0000-0000000000a2', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001',
    'd1000000-0000-0000-0000-000000000001', 'Ana Admin', 'precios.bajo_minimo_lote', 'Control: lote bajo el mínimo', now()),
  ('a0000000-0000-0000-0000-0000000000a3', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001',
    'd1000000-0000-0000-0000-000000000001', 'Ana Admin', 'producto.creado', 'Control: evento común', now());

-- El operador lee Actividad y puede exportar, pero no tiene rentabilidad.
update public.permisos_rol set nivel = 'edicion'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'actividad';
select pg_temp.como('d1000000-0000-0000-0000-000000000002');

select is(
  (select count(*)::int from public.listar_actividad(p_texto => 'Control')), 1,
  'listar_actividad sin rentabilidad: solo el evento común');
select is(
  (select count(*)::int from public.listar_actividad(p_tipo => 'producto.precio_bajo_minimo')
     union all select count(*)::int from public.listar_actividad(p_tipo => 'precios.bajo_minimo_lote') order by 1 desc limit 1),
  0, 'y el filtro por cualquiera de los dos tipos no trae nada');
select is(
  (select count(*)::int from public.obtener_detalle_actividad('a0000000-0000-0000-0000-0000000000a1')), 0,
  'obtener_detalle_actividad no devuelve el evento del producto');
select is(
  (select count(*)::int from public.obtener_detalle_actividad('a0000000-0000-0000-0000-0000000000a2')), 0,
  'ni el de lote');
select is(
  (select count(*)::int from public.obtener_detalle_actividad('a0000000-0000-0000-0000-0000000000a3')), 1,
  'pero sí el evento común');
select is(
  (public.opciones_actividad() -> 'tipos') ? 'producto.precio_bajo_minimo', false,
  'opciones_actividad no ofrece el tipo del producto');
select is(
  (public.opciones_actividad() -> 'tipos') ? 'precios.bajo_minimo_lote', false,
  'ni el de lote');

-- Exportación (acción `exportar`): ni las filas ni el total traen los dos eventos.
select lives_ok($$select set_config('t.exp', public.exportar_actividad(p_con_total => true)::text, true)$$,
  'el operador con la acción exportar exporta');
select is(
  (select count(*)::int from jsonb_array_elements(current_setting('t.exp')::jsonb -> 'filas') f
    where f ->> 'tipo' in ('producto.precio_bajo_minimo', 'precios.bajo_minimo_lote')),
  0, 'el CSV no trae los eventos del margen');
select is(
  (current_setting('t.exp')::jsonb ->> 'total')::int,
  (select count(*)::int from public.listar_actividad(p_tamano => 100) l where l.tipo not in ('producto.precio_bajo_minimo', 'precios.bajo_minimo_lote')),
  'el total de la exportación no cuenta los eventos del margen y coincide con el listado');

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select cmp_ok(
  jsonb_array_length(public.exportar_actividad(p_tipo => 'producto.precio_bajo_minimo') -> 'filas'), '>=', 1,
  'con rentabilidad la exportación sí los trae');

-- ============================================================================
-- Evento de lote con empresas = edición pero sin productos = edición
-- ============================================================================

reset role;
insert into permisos_rol (organizacion_id, rol_id, seccion, nivel)
values ('11111111-1111-1111-1111-111111111111', 'consulta', 'empresas', 'edicion')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = 'edicion';
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select lives_ok(
  $$select public.guardar_regla_precio_empresa('e1000000-0000-0000-0000-000000000001', 'central', 0,
      (select updated_at from dominio.precios_empresa where empresa_id = 'e1000000-0000-0000-0000-000000000001'), null, 40, true)$$,
  'quien edita empresas sin editar productos guarda un mínimo más alto');
reset role;
set constraints all immediate;
select cmp_ok(
  (select count(*)::int from public.registro_actividad where tipo = 'precios.bajo_minimo_lote' and detalle not like 'Control:%'
     and empresa_id = 'e1000000-0000-0000-0000-000000000001'),
  '>=', 1, 'el cambio de la regla deja el evento de lote aunque la persona no edite productos');

-- ============================================================================
-- Catálogo de seguridad (SC-015): nada de public/publico expone el mínimo
-- ============================================================================

reset role;
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'publico' and p.prosrc ilike '%margen_minimo%'),
  0, 'ninguna función de publico (tienda) referencia margen_minimo');
select is(
  (select count(*)::int from pg_views v where v.schemaname = 'publico' and v.definition ilike '%margen_minimo%'),
  0, 'ninguna vista de publico referencia margen_minimo');
select is(
  (select count(*)::int from private.exportacion_total_columnas where tabla in ('productos', 'precios_empresa') and columna = 'margen_minimo'),
  2, 'la exportación total incluye las dos columnas');

select * from finish();
rollback;
