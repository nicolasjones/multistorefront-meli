-- MSF-1074 · F-PRE-20: recálculo y simulación con vista previa. Cubre CA-PRE-20-1/2: la vista previa no escribe; un producto a mano cambia
-- su costo y no su precio; 0 % lista solo los desactualizados; una fila «no se puede calcular» no bloquea al resto; aplicar es todo o nada,
-- idempotente por clave, con huella de insumos (40001), historial con origen y lote; tope de 5.000; permisos (sin `rentabilidad`, otra
-- organización) y catálogo de privilegios.
begin;

select plan(64);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno'),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Dos');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d2000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');
update public.banderas_plataforma set activa = true where clave = 'precios_masivos';
insert into dominio.cotizacion_inicial (organizacion_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 1000),
  ('22222222-2222-2222-2222-222222222222', 2000);
insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786'),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor ajeno', '33555555550');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1510);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001', null);
insert into dominio.categorias (id, organizacion_id, nombre, padre_id) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Con margen', null);

-- P1 calculado en USD (margen de la categoría) · P2 a mano en USD · P3 calculado en pesos (margen propio) · P4 sin costo.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id, categoria_id) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'P1 calculado USD', 'SIM-1', 'USD', 1, 'b1000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'P2 a mano USD', 'SIM-2', 'USD', 99, 'b1000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'P3 calculado ARS', 'SIM-3', 'ARS', 1, null, null),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'P4 sin costo', 'SIM-4', 'ARS', 50, null, null);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 10),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 1000);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.simular(p_pct numeric, p_tipo text default 'todos', p_id uuid default null) returns jsonb language sql as $$
  select jsonb_build_object('alcance', p_tipo, 'cambio_costo_pct', p_pct)
         || case when p_id is null then '{}'::jsonb else jsonb_build_object('alcance_id', p_id) end
$$;

-- Lo que reenvía la pantalla al confirmar: los parámetros más las versiones y las huellas de la vista previa.
create function pg_temp.con_vista(p_params jsonb, p_vista jsonb) returns jsonb language sql as $$
  select p_params || jsonb_build_object(
    'versiones', (select coalesce(jsonb_object_agg(f->>'producto_id', f->'actualizado'), '{}'::jsonb) from jsonb_array_elements(p_vista->'filas') f),
    'huellas', (select coalesce(jsonb_object_agg(f->>'producto_id', f->'huella'), '{}'::jsonb) from jsonb_array_elements(p_vista->'filas') f where f->>'huella' is not null))
$$;

create function pg_temp.aplicar_sim(p_params jsonb, p_clave uuid) returns jsonb language sql as $$
  select public.aplicar_actualizacion_precios('simulacion',
    pg_temp.con_vista(p_params, public.previsualizar_actualizacion_precios('simulacion', p_params)), p_clave)
$$;

create function pg_temp.fila(p_vista jsonb, p_sku text) returns jsonb language sql as $$
  select f from jsonb_array_elements(p_vista->'filas') f where f->>'sku' = p_sku
$$;

-- Catálogo de privilegios ---------------------------------------------------------------------------------------------------------
select is(has_function_privilege('authenticated', 'private.calcular_simulacion_precios(uuid,jsonb)', 'EXECUTE'), false, 'authenticated no ejecuta el cálculo de la simulación');
select is(has_function_privilege('anon', 'public.aplicar_actualizacion_precios(text,jsonb,uuid,boolean)', 'EXECUTE'), false, 'anon no aplica');
select is(has_function_privilege('anon', 'public.previsualizar_actualizacion_precios(text,jsonb)', 'EXECUTE'), false, 'anon no previsualiza');

-- Preparación: P1 y P3 calculados, P2 a mano ---------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 50)$$, 'margen de la categoría 50 %');
select lives_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000001', '{"modo":"calculado"}'::jsonb)$$, 'P1 calculado con el margen de la categoría');
select lives_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000003', '{"modo":"calculado","margen_pct":20}'::jsonb)$$, 'P3 calculado en pesos con margen propio');
select lives_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000002', '{"modo":"mano"}'::jsonb)$$, 'P2 a mano');
select is((select precio_lista from dominio.productos where sku = 'SIM-1'), 15.00::numeric, 'P1: 10 × 1,5 = 15 US$');
select is((select precio_lista from dominio.productos where sku = 'SIM-3'), 1200.00::numeric, 'P3: 1000 × 1,2 = 1200');

-- Vista previa de +10 % (CA-PRE-20-1): no escribe -----------------------------------------------------------------------------------
select set_config('t.vista', public.previsualizar_actualizacion_precios('simulacion', pg_temp.simular(10))::text, true);
select is((current_setting('t.vista')::jsonb ->> 'afectados')::int, 3, 'afecta a los tres productos con costo (P4 no tiene costo)');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-1') ->> 'lista_despues', '16.50', 'P1 calculado: precio nuevo 16,50');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-1') ->> 'costo_despues', '11.00', 'P1: costo nuevo 11');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-3') ->> 'lista_despues', '1320.00', 'P3 en pesos: precio nuevo 1320');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-2') ->> 'lista_despues', '99.00', 'P2 a mano: el precio nuevo es el de hoy (CA-PRE-20-2)');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-2') ->> 'modo', 'mano', 'P2 figura como a mano');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-1') ->> 'proveedor_nombre', 'Proveedor Blue', 'la fila trae el proveedor');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-4'), null::jsonb, 'un producto sin costo no entra en la simulación');
select is((select precio_lista from dominio.productos where sku = 'SIM-1'), 15.00::numeric, 'la vista previa no cambió el precio');
select is((select costo from dominio.producto_costos where producto_id = 'a1000000-0000-0000-0000-000000000001'), 10.00::numeric, 'la vista previa no cambió el costo');
select is((select count(*)::int from dominio.precio_costo_historial where origen in ('simulacion', 'recalculo')), 0, 'la vista previa no deja historial');

-- Alcance por proveedor y por categoría ---------------------------------------------------------------------------------------------
select is(jsonb_array_length(public.previsualizar_actualizacion_precios('simulacion', pg_temp.simular(10, 'proveedor', 'b1000000-0000-0000-0000-000000000001'))->'filas'), 2, 'alcance por proveedor: P1 y P2');
select is(jsonb_array_length(public.previsualizar_actualizacion_precios('simulacion', pg_temp.simular(10, 'categoria', 'ca000000-0000-0000-0000-000000000001'))->'filas'), 2, 'alcance por categoría: P1 y P2');
select throws_ok($$select public.previsualizar_actualizacion_precios('simulacion', '{"alcance":"proveedor","alcance_id":"b2000000-0000-0000-0000-000000000001","cambio_costo_pct":5}'::jsonb)$$, '22023', null, 'un proveedor de otra organización no existe');
select throws_ok($$select public.previsualizar_actualizacion_precios('simulacion', '{"alcance":"todos","cambio_costo_pct":-100}'::jsonb)$$, '22023', null, '−100 % se rechaza');
select throws_ok($$select public.previsualizar_actualizacion_precios('simulacion', '{"alcance":"todos"}'::jsonb)$$, '22023', null, 'sin porcentaje se rechaza');
select is(jsonb_array_length(public.previsualizar_actualizacion_precios('simulacion', pg_temp.simular(0))->'filas'), 0, '0 %: no hay calculados desactualizados');

-- Aplicar +10 % ----------------------------------------------------------------------------------------------------------------------
select is((pg_temp.aplicar_sim(pg_temp.simular(10), '10000000-0000-0000-0000-000000000001') ->> 'aplicados')::int, 3, 'aplica a los tres');
select is((select precio_lista from dominio.productos where sku = 'SIM-1'), 16.50::numeric, 'P1 calculado: precio 16,50');
select is((select costo from dominio.producto_costos where producto_id = 'a1000000-0000-0000-0000-000000000001'), 11.00::numeric, 'P1: costo 11');
select is((select precio_lista from dominio.productos where sku = 'SIM-2'), 99.00::numeric, 'P2 a mano: el precio no se movió (CA-PRE-20-2)');
select is((select costo from dominio.producto_costos where producto_id = 'a1000000-0000-0000-0000-000000000002'), 11.00::numeric, 'P2 a mano: el costo sí cambió');
select is((select precio_lista from dominio.productos where sku = 'SIM-3'), 1320.00::numeric, 'P3 en pesos: precio 1320');
select is((select precio_calculado from dominio.producto_precio_calculo where producto_id = 'a1000000-0000-0000-0000-000000000001'), 16.50::numeric, 'el snapshot de P1 guarda el precio calculado');
select is((select costo_usado from dominio.producto_precio_calculo where producto_id = 'a1000000-0000-0000-0000-000000000001'), 11.00::numeric, 'el snapshot de P1 guarda el costo usado');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'simulacion' and producto_id = 'a1000000-0000-0000-0000-000000000001'), 2, 'P1: historial de costo y de precio con origen simulación');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'simulacion' and producto_id = 'a1000000-0000-0000-0000-000000000002'), 1, 'P2 a mano: solo el costo en el historial');
select is((select count(*)::int from dominio.precio_costo_historial h where h.origen = 'simulacion' and h.lote_id is not null and h.usuario_id = 'd1000000-0000-0000-0000-000000000001'), 5, 'todas las filas llevan el lote y quién aplicó');
select is((pg_temp.aplicar_sim(pg_temp.simular(10), '10000000-0000-0000-0000-000000000001') ->> 'repetido')::boolean, true, 'repetir la clave devuelve el lote ya aplicado');
select is((select precio_lista from dominio.productos where sku = 'SIM-1'), 16.50::numeric, 'repetir la clave no vuelve a aplicar');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'simulacion'), 5, 'repetir la clave no duplica el historial');
select is((select modo from dominio.actualizaciones_precio where clave = '10000000-0000-0000-0000-000000000001'), 'simulacion', 'el lote queda con modo simulación');
select is((select count(*)::int from public.registro_actividad where tipo = 'precios.actualizacion_masiva' and detalle ~ '[0-9]+[,.][0-9]{2}'), 0, 'el evento del lote no lleva importes');

-- Recálculo (0 %): cambia el margen de la categoría -------------------------------------------------------------------------------
select lives_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 60)$$, 'el margen de la categoría sube a 60 %');
select is((select precio_lista from dominio.productos where sku = 'SIM-1'), 16.50::numeric, 'cambiar el margen de la categoría no reescribe el precio (R4)');
select set_config('t.vista', public.previsualizar_actualizacion_precios('simulacion', pg_temp.simular(0))::text, true);
select is(jsonb_array_length(current_setting('t.vista')::jsonb->'filas'), 1, '0 %: solo P1 está desactualizado');
select is(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-1') ->> 'lista_despues', '17.60', 'P1 recalculado: 11 × 1,6');
select is((pg_temp.aplicar_sim(pg_temp.simular(0), '10000000-0000-0000-0000-000000000002') ->> 'aplicados')::int, 1, 'el recálculo aplica a uno');
select is((select precio_lista from dominio.productos where sku = 'SIM-1'), 17.60::numeric, 'P1 quedó en 17,60');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'recalculo' and campo = 'precio' and valor_anterior = 16.50 and valor_nuevo = 17.60), 1, 'historial de precio con origen recálculo');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'recalculo' and campo = 'costo'), 0, 'el recálculo no toca el costo');
select throws_ok($$select pg_temp.aplicar_sim(pg_temp.simular(0), '10000000-0000-0000-0000-000000000003')$$, '22023', null, 'sin desactualizados no hay nada que aplicar');

-- Conflicto: cambian los insumos entre la vista previa y la confirmación (huella) ------------------------------------------------------
select set_config('t.vista', public.previsualizar_actualizacion_precios('simulacion', pg_temp.simular(5))::text, true);
select lives_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 70)$$, 'el margen cambia después de la vista previa');
select throws_ok($$select public.aplicar_actualizacion_precios('simulacion',
  pg_temp.con_vista(pg_temp.simular(5), current_setting('t.vista')::jsonb), '10000000-0000-0000-0000-000000000004')$$,
  '40001', null, 'la huella distinta rechaza todo con 40001');
select is((select costo from dominio.producto_costos where producto_id = 'a1000000-0000-0000-0000-000000000002'), 11.00::numeric, 'el conflicto no aplicó nada');

-- Fila que no se puede calcular: no bloquea al resto ---------------------------------------------------------------------------------
select lives_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', null)$$, 'se quita el margen de la categoría');
select set_config('t.vista', public.previsualizar_actualizacion_precios('simulacion', pg_temp.simular(5))::text, true);
select isnt(pg_temp.fila(current_setting('t.vista')::jsonb, 'SIM-1') ->> 'no_calculable', null, 'P1 sin margen: «no se puede calcular» con su motivo');
select is((current_setting('t.vista')::jsonb ->> 'no_calculables')::int, 1, 'la vista previa cuenta una fila que no se puede calcular');
select is((pg_temp.aplicar_sim(pg_temp.simular(5), '10000000-0000-0000-0000-000000000005') ->> 'aplicados')::int, 2, 'se aplican las demás y P1 no se toca');
select is((select precio_lista from dominio.productos where sku = 'SIM-1'), 17.60::numeric, 'P1 no calculable conserva su precio');
select is((select costo from dominio.producto_costos where producto_id = 'a1000000-0000-0000-0000-000000000001'), 11.00::numeric, 'P1 no calculable conserva su costo');

-- Permisos ---------------------------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select public.previsualizar_actualizacion_precios('simulacion', '{"alcance":"todos","cambio_costo_pct":5}'::jsonb)$$, '42501', null, 'sin rentabilidad no se simula');
select throws_ok($$select public.aplicar_actualizacion_precios('simulacion', '{"alcance":"todos","cambio_costo_pct":5,"versiones":{}}'::jsonb, '10000000-0000-0000-0000-000000000006')$$, '42501', null, 'sin rentabilidad no se aplica');

-- Otra organización: el tope de 5.000 y el aislamiento ------------------------------------------------------------------------------
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
reset role;
insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista)
select '22222222-2222-2222-2222-222222222222', 'Masivo ' || g, 'TOPE-' || g, 'ARS', 10 from generate_series(1, 5001) g;
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select throws_ok($$select public.previsualizar_actualizacion_precios('simulacion', '{"alcance":"todos","cambio_costo_pct":5}'::jsonb)$$, '54000', null, 'más de 5.000 productos: se pide acotar el alcance');
select is((select count(*)::int from dominio.precio_costo_historial), 0, 'la otra organización no ve el historial de la primera');

select * from finish();
rollback;
