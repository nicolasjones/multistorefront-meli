-- MSF-1074 · F-PRE-20: recálculo y simulación con vista previa (modo `costo` de «Actualizar precios»).
-- Cubre CA-PRE-20-1/2, a mano intacto en precio, alcance por proveedor y categoría, 0 % = desactualizados, «no se puede calcular» sin abortar,
-- huella de insumos y bloqueo por updated_at (PT412, el 40001 de la spec), idempotencia, tope 54000 (1.500 en la vista previa, 200 por tanda al aplicar con `ids`), margen mínimo, bandera 55000, permisos (`rentabilidad`,
-- `productos`), el modo precio que sigue como hoy, dos organizaciones, historial con origen y lote, y el rendimiento con 50.000 productos.
begin;

select plan(106);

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
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Ajena');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'consulta');
update public.banderas_plataforma set activa = true where clave = 'precios_masivos';
insert into dominio.cotizacion_inicial (organizacion_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 1000),
  ('22222222-2222-2222-2222-222222222222', 2000);
insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786'),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor en pesos', '33555555550'),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor ajeno', '20111111112');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1510);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001', null);
insert into dominio.categorias (id, organizacion_id, nombre, padre_id) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Abuelo', null),
  ('ca000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Padre', 'ca000000-0000-0000-0000-000000000001'),
  ('ca000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Hijo', 'ca000000-0000-0000-0000-000000000002');
insert into dominio.categoria_margenes (categoria_id, organizacion_id, margen_pct) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 30);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Versiones que reenvía la pantalla: updated_at y huella de insumos de cada fila de la vista previa.
create function pg_temp.versiones(p_vista jsonb) returns jsonb language sql as $$
  select coalesce(jsonb_object_agg(f->>'producto_id', jsonb_build_object('u', f->'actualizado', 'h', f->'huella')), '{}'::jsonb)
    from jsonb_array_elements(p_vista->'filas') f where f->>'producto_id' is not null
$$;
create function pg_temp.aplicar_costo(p_parametros jsonb, p_clave uuid) returns jsonb language sql as $$
  select public.aplicar_actualizacion_precios('costo',
    p_parametros || jsonb_build_object('versiones', pg_temp.versiones(public.previsualizar_actualizacion_precios('costo', p_parametros))), p_clave)
$$;
create function pg_temp.fila(p_vista jsonb, p_sku text) returns jsonb language sql as $$
  select f from jsonb_array_elements(p_vista->'filas') f where f->>'sku' = p_sku
$$;

-- Catálogo de privilegios ---------------------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('calcular_actualizacion_costos', 'huella_precio_insumos', 'precio_desactualizado')
              and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))),
          0, 'las funciones nuevas de private no se ejecutan por authenticated ni anon');
select is(has_function_privilege('anon', 'public.previsualizar_actualizacion_precios(text,jsonb)', 'EXECUTE'), false, 'anon no ejecuta la vista previa');
select is(has_function_privilege('anon', 'public.aplicar_actualizacion_precios(text,jsonb,uuid,boolean)', 'EXECUTE'), false, 'anon no ejecuta aplicar');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname = 'aplicar_actualizacion_precios'), 1, 'aplicar_actualizacion_precios tiene una sola sobrecarga');

-- Productos: dos calculados con dólar (CALC-1 con margen propio, CALC-3 con margen heredado de «Abuelo»), uno calculado en pesos, un a mano en
-- pesos y otro a mano en USD (un precio que se mueve con el dólar, D7).
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.crear_producto('Calculado USD', null, 'CALC-1', '{}', 'USD', 19.30, 13.31, 'b1000000-0000-0000-0000-000000000001', null, null, null, null, null, false,
  '{"modo":"calculado","margen_pct":45,"gastos_adicionales":1510}'::jsonb)$$, 'alta de un producto calculado en dólares (con gastos en pesos: su precio depende del dólar)');
select lives_ok($$select public.crear_producto('Calculado pesos', null, 'CALC-2', '{}', 'ARS', 1, 1000, 'b1000000-0000-0000-0000-000000000003', null, null, null, null, null, false,
  '{"modo":"calculado","margen_pct":50}'::jsonb)$$, 'alta de un producto calculado en pesos');
select lives_ok($$select public.crear_producto('Calculado hijo', null, 'CALC-3', '{}', 'USD', 1, 20, 'b1000000-0000-0000-0000-000000000001', null, null, null, null, null, false,
  '{"modo":"calculado","margen_pct":30,"gastos_adicionales":1510}'::jsonb)$$, 'alta de un calculado que después hereda el margen');
select lives_ok($$select public.crear_producto('Mano pesos', null, 'MANO-1', '{}', 'ARS', 900, 500, 'b1000000-0000-0000-0000-000000000003')$$, 'alta de un producto a mano en pesos');
select lives_ok($$select public.crear_producto('Mano dólares', null, 'MANO-2', '{}', 'USD', 30, 10, 'b1000000-0000-0000-0000-000000000001')$$, 'alta de un producto a mano en dólares');
select lives_ok($$select public.crear_producto('Sin costo', null, 'SINCOSTO', '{}', 'ARS', 70)$$, 'alta de un producto sin costo');
reset role;
update dominio.producto_precio_calculo set margen_pct = null where producto_id = (select id from dominio.productos where sku = 'CALC-3');
update dominio.productos set categoria_id = 'ca000000-0000-0000-0000-000000000003' where sku = 'CALC-3';
update dominio.productos set creado_en = now() - interval '1 day';
-- Un producto inactivo y uno de la otra organización, ambos con costo.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, activo) values
  ('a1000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 'Inactivo', 'INACT', 'ARS', 5, false),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 'AJENO-1', 'ARS', 100, true);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 1),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 50);
update dominio.productos set proveedor_id = 'b2000000-0000-0000-0000-000000000001' where sku = 'AJENO-1';
insert into dominio.producto_precio_calculo (producto_id, organizacion_id, modo, margen_pct)
values ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'calculado', 100);
select is((select precio_lista from dominio.productos where sku = 'CALC-3'), 27.30, 'el calculado hijo vale (20 + 1) × 1,30 = 27,30 con el margen del Abuelo (punto de partida)');

-- Vista previa (CA-PRE-20-1): no escribe ------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb)->>'afectados')::int, 5,
  'simular +10 % sobre todos afecta a los cinco productos con costo (no el inactivo, el sin costo ni el ajeno)');
select is((pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb), 'CALC-1')->>'lista_despues')::numeric, 22.68,
  'el calculado en dólares muestra el precio nuevo que da el cálculo del servidor (costo 14,64 más gastos)');
select is((pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb), 'CALC-2')->>'lista_despues')::numeric, 1650.00, 'el calculado en pesos: 1.100 × 1,5 = 1.650');
select is(pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb), 'MANO-1')->>'modo', 'mano', 'el producto a mano se marca «mano»');
select is((pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb), 'MANO-1')->>'lista_despues')::numeric, 900.00,
  'CA-PRE-20-2: el precio nuevo de un producto a mano es el de hoy');
select is((pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb), 'MANO-1')->>'costo_despues')::numeric, 550.00, 'pero su costo sí cambia');
select is(pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb), 'CALC-1')->>'proveedor_nombre', 'Proveedor Blue', 'la fila trae el proveedor');
select is(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb) #>> '{filas,0,sku}', 'CALC-3', 'las filas salen por nombre de producto');
reset role;
select is((select count(*)::int from dominio.precio_costo_historial where origen in ('simulacion', 'recalculo')) + (select count(*)::int from dominio.actualizaciones_precio), 0,
  'CA-PRE-20-1: simular sin aplicar no escribe historial ni lotes');
select is((select costo from dominio.producto_costos c join dominio.productos p on p.id = c.producto_id where p.sku = 'MANO-1'), 500.00, 'ni cambia costos');

-- Alcance --------------------------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"proveedor":"b1000000-0000-0000-0000-000000000003"}'::jsonb)->>'afectados')::int, 2,
  'alcance por proveedor: los dos productos del proveedor en pesos');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"categoria":"ca000000-0000-0000-0000-000000000001"}'::jsonb)->>'afectados')::int, 1,
  'alcance por categoría: incluye a los descendientes hasta el tercer nivel');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"proveedor":"b1000000-0000-0000-0000-000000000003","categoria":"ca000000-0000-0000-0000-000000000001"}'::jsonb)$$,
  '22023', null, 'un proveedor y una categoría a la vez se rechazan');
select throws_like($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"proveedor":"b2000000-0000-0000-0000-000000000001"}'::jsonb)$$,
  'El proveedor elegido no existe', 'un proveedor de otra organización da el mismo motivo que uno inexistente');
select throws_like($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"proveedor":"b9999999-9999-9999-9999-999999999999"}'::jsonb)$$,
  'El proveedor elegido no existe', 'un proveedor inexistente');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"proveedor":"no-es-un-uuid"}'::jsonb)$$, '22023', null, 'un proveedor que no es un uuid');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"categoria":"ca900000-0000-0000-0000-000000000009"}'::jsonb)$$, '22023', null, 'una categoría inexistente');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":-100}'::jsonb)$$, '22023', null, '-100 % se rechaza');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":"10"}'::jsonb)$$, '22023', null, 'un porcentaje que no es número');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{}'::jsonb)$$, '22023', null, 'sin porcentaje');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"proveedor":5}'::jsonb)$$, '22023', null, 'un alcance que no es texto');

-- Aplicar (CA-PRE-20-2) ------------------------------------------------------------------------------------------------------------
select is((pg_temp.aplicar_costo('{"porcentaje":5}'::jsonb, '30000000-0000-4000-8000-000000000001')->>'aplicados')::int, 5, 'aplicar +5 % sobre todos cambia los cinco');
reset role;
select is((select precio_lista from dominio.productos where sku = 'MANO-1'), 900.00, 'CA-PRE-20-2: el producto a mano en pesos conserva su precio');
select is((select precio_lista from dominio.productos where sku = 'MANO-2'), 30.00, 'CA-PRE-20-2: el producto a mano en dólares conserva su precio');
select is((select costo from dominio.producto_costos c join dominio.productos p on p.id = c.producto_id where p.sku = 'MANO-1'), 525.00, 'pero su costo cambió');
select is((select precio_lista from dominio.productos where sku = 'CALC-2'), 1575.00, 'el calculado recibe el precio nuevo: 1.050 × 1,5');
select is((select costo_usado from dominio.producto_precio_calculo c join dominio.productos p on p.id = c.producto_id where p.sku = 'CALC-2'), 1050.00, 'el snapshot del cálculo guarda el costo usado');
select is((select precio_calculado from dominio.producto_precio_calculo c join dominio.productos p on p.id = c.producto_id where p.sku = 'CALC-1'),
  (select precio_lista from dominio.productos where sku = 'CALC-1'), 'y el precio calculado del snapshot coincide con el precio guardado');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'simulacion' and campo = 'costo'), 5, 'el historial suma una fila de costo por producto, con origen simulación');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'simulacion' and campo = 'precio'), 3, 'y una de precio solo por los tres calculados');
select is((select count(*)::int from dominio.precio_costo_historial h join dominio.actualizaciones_precio a on a.id = h.lote_id where h.origen = 'simulacion'), 8, 'todas llevan el lote');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'simulacion' and usuario_id = 'd1000000-0000-0000-0000-000000000001'), 8, 'y el usuario');
select is((select modo from dominio.actualizaciones_precio), 'costo', 'el lote queda con modo costo');
select is((select parametros::text ~ '[0-9]{3}' from dominio.actualizaciones_precio), false, 'el lote no guarda importes de costo');
select is((select count(*)::int from public.registro_actividad where tipo = 'precios.actualizacion_masiva' and detalle ~ '[0-9]+[.,][0-9]'), 0, 'la Actividad no lleva importes');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(pg_temp.aplicar_costo('{"porcentaje":5}'::jsonb, '30000000-0000-4000-8000-000000000001')->>'repetido', 'true', 'repetir la misma clave no aplica dos veces');
reset role;
select is((select costo from dominio.producto_costos c join dominio.productos p on p.id = c.producto_id where p.sku = 'MANO-1'), 525.00, 'la clave repetida no cambió el costo otra vez');

-- 0 % = desactualizados (R4) -------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":0}'::jsonb)->>'afectados')::int, 0, 'con 0 % y todo al día no hay nada para recalcular');
reset role;
update dominio.tipos_dolar set valor = 1600 where id = 'f1000000-0000-0000-0000-000000000001';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":0}'::jsonb)->>'afectados')::int, 2,
  'al subir el dólar, 0 % lista solo los calculados en dólares (el calculado en pesos y los a mano no)');
select is(pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":0}'::jsonb), 'MANO-2'), null, 'un producto a mano en dólares no aparece en el recálculo');
select is(pg_temp.aplicar_costo('{"porcentaje":0}'::jsonb, '30000000-0000-4000-8000-000000000002')->>'aplicados', '2', 'aplicar el recálculo');
reset role;
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'recalculo' and campo = 'precio'), 2, 'el recálculo deja una fila de precio por producto con origen recalculo');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'recalculo' and campo = 'costo'), 0, 'y ninguna de costo: no cambió');
select is((select precio_calculado from dominio.producto_precio_calculo c join dominio.productos p on p.id = c.producto_id where p.sku = 'CALC-1'),
  (select precio_lista from dominio.productos where sku = 'CALC-1'), 'el snapshot quedó al día');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":0}'::jsonb)->>'afectados')::int, 0, 'recalcular dos veces no encuentra nada más (idempotente)');

-- «No se puede calcular» sin abortar ---------------------------------------------------------------------------------------------
reset role;
update dominio.tipos_dolar set valor = 1700 where id = 'f1000000-0000-0000-0000-000000000001';
delete from dominio.categoria_margenes where categoria_id = 'ca000000-0000-0000-0000-000000000001';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":0}'::jsonb), 'CALC-3')->>'no_calculable', 'Cargá un margen en el producto o en su categoría',
  'un calculado sin margen aparece con el motivo');
select is((pg_temp.fila(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":0}'::jsonb), 'CALC-3')->>'cambia')::boolean, false, 'y no se aplica');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":0}'::jsonb)->>'no_calculables')::int, 1, 'la vista previa cuenta las filas que no se pueden calcular');
select is(pg_temp.aplicar_costo('{"porcentaje":0}'::jsonb, '30000000-0000-4000-8000-000000000003')->>'aplicados', '1', 'la fila que no se puede calcular no aborta el lote: se aplica el otro');
reset role;
select is((select precio_lista from dominio.productos where sku = 'CALC-3'), 28.53, 'el que no se pudo calcular conserva su precio');
select is((select costo from dominio.producto_costos c join dominio.productos p on p.id = c.producto_id where p.sku = 'CALC-3'), 21.00, 'y su costo (tampoco cambió con 0 %: 20 × 1,05 de la simulación anterior)');

-- Conflictos: huella de insumos y updated_at -------------------------------------------------------------------------------------
create temp table vista_guardada (v jsonb);
grant all on vista_guardada to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
insert into vista_guardada select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb);
reset role;
update dominio.tipos_dolar set valor = 1800 where id = 'f1000000-0000-0000-0000-000000000001';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb || jsonb_build_object('versiones', pg_temp.versiones((select v from vista_guardada))), '30000000-0000-4000-8000-000000000004')$$,
  'PT412', null, 'si cambió el dólar desde la vista previa se rechaza todo (huella de insumos)');
reset role;
select is((select count(*)::int from dominio.actualizaciones_precio), 3, 'el conflicto no dejó un lote (tres lotes aplicados antes)');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
delete from vista_guardada;
insert into vista_guardada select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb);
reset role;
update dominio.productos set nombre = 'Mano pesos editado' where sku = 'MANO-1';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb || jsonb_build_object('versiones', pg_temp.versiones((select v from vista_guardada))), '30000000-0000-4000-8000-000000000005')$$,
  'PT412', null, 'un producto a mano editado desde la vista previa también es conflicto (updated_at)');
delete from vista_guardada;
insert into vista_guardada select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb);
reset role;
update dominio.producto_costos set costo = costo + 1 where producto_id = (select id from dominio.productos where sku = 'CALC-2');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb || jsonb_build_object('versiones', pg_temp.versiones((select v from vista_guardada))), '30000000-0000-4000-8000-000000000006')$$,
  'PT412', null, 'un costo que cambió desde la vista previa es conflicto');
select throws_ok($$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb, '30000000-0000-4000-8000-000000000007')$$, '22023', null, 'aplicar sin vista previa previa');
-- El modo precio sigue como hoy: updated_at cambiado = conflicto.
create temp table vista_precio (v jsonb);
grant all on vista_precio to authenticated;
insert into vista_precio select public.previsualizar_actualizacion_precios('porcentaje', '{"cambia":"precio_lista","alcance":"todos","porcentaje":2}'::jsonb);
reset role;
update dominio.productos set nombre = 'Mano dólares editado' where sku = 'MANO-2';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.aplicar_actualizacion_precios('porcentaje', '{"cambia":"precio_lista","alcance":"todos","porcentaje":2}'::jsonb
      || jsonb_build_object('versiones', (select coalesce(jsonb_object_agg(f->>'producto_id', f->'actualizado'), '{}'::jsonb) from jsonb_array_elements((select v from vista_precio)->'filas') f where f->>'producto_id' is not null)),
    '30000000-0000-4000-8000-000000000008')$$,
  'PT412', null, 'modo precio: un producto con updated_at cambiado es conflicto, como hoy');

-- Permisos ----------------------------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb)$$, '42501', null, 'sin rentabilidad no se simula (42501)');
select throws_ok($$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":10,"versiones":{}}'::jsonb, '30000000-0000-4000-8000-000000000009')$$, '42501', null, 'ni se aplica');
select is(public.previsualizar_actualizacion_precios('porcentaje', '{"cambia":"precio_lista","alcance":"todos","porcentaje":10}'::jsonb)->'filas'->0
            ?| array['costo_antes', 'costo_despues', 'modo', 'huella', 'proveedor_nombre', 'no_calculable'],
          false, 'el modo precio sin rentabilidad no devuelve ningún dato de costo, margen ni modo');
select is((public.previsualizar_actualizacion_precios('porcentaje', '{"cambia":"precio_lista","alcance":"todos","porcentaje":10}'::jsonb)->'filas'->0->>'omitido') is distinct from 'Precio calculado: cambiá el costo o el margen',
          true, 'y el motivo de un calculado salteado es neutro, sin revelar el modo');
reset role;
update public.permisos_rol set nivel = 'lectura'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'rentabilidad';
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb)->>'afectados')::int, 4, 'con rentabilidad en lectura sí se simula (el que no se puede calcular no cuenta)');
select throws_ok($$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":10,"versiones":{}}'::jsonb, '30000000-0000-4000-8000-000000000010')$$, '42501', null, 'pero aplicar exige edición de rentabilidad');
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb)$$, '42501', null, 'con productos solo en lectura no se simula');
reset role;
update public.permisos_rol set nivel = 'ninguno'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'rentabilidad';
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select jsonb_agg(f->>'sku') from jsonb_array_elements(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb)->'filas') f), '["AJENO-1"]'::jsonb,
  'dos organizaciones: cada una ve solo sus productos');
select throws_like($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10,"proveedor":"b1000000-0000-0000-0000-000000000001"}'::jsonb)$$,
  'El proveedor elegido no existe', 'y no alcanza al proveedor de la otra');

-- Margen mínimo (MSF-1089) también en el modo costo: la vista previa cuenta los productos que quedarían bajo el mínimo y aplicar deja un evento
-- de lote por empresa, sin un evento por producto.
reset role;
update dominio.productos set margen_minimo = 70 where sku = 'MANO-1';
create function pg_temp.eventos_lote() returns integer language sql as $$
  select count(*)::int from public.registro_actividad where tipo = 'precios.bajo_minimo_lote'
$$;
set constraints all immediate;
select set_config('t.lotes_antes', pg_temp.eventos_lote()::text, true);
select set_config('t.por_producto_antes', (select count(*)::text from public.registro_actividad where tipo = 'producto.precio_bajo_minimo'), true);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select cmp_ok((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":30}'::jsonb)->>'bajo_minimo')::int, '>=', 1,
  'la simulación cuenta los productos que quedarían bajo el margen mínimo');
select is((public.previsualizar_actualizacion_precios('costo', '{"porcentaje":30,"proveedor":"b1000000-0000-0000-0000-000000000001"}'::jsonb)->>'bajo_minimo')::int, 0,
  'y no cuenta los que quedan fuera del alcance');
select lives_ok($$select pg_temp.aplicar_costo('{"porcentaje":30}'::jsonb, '30000000-0000-4000-8000-000000000012')$$, 'se aplica igual: el aviso no bloquea');
reset role;
set constraints all immediate;
select cmp_ok(pg_temp.eventos_lote() - current_setting('t.lotes_antes')::int, '>=', 1, 'aplicar deja un evento de lote por empresa bajo el mínimo');
select is((select count(*)::int from public.registro_actividad where tipo = 'producto.precio_bajo_minimo') - current_setting('t.por_producto_antes')::int, 0,
  'y ninguno por producto (los disparadores por fila se omiten en el lote)');

-- Versión mal formada: conflicto, no un error de conversión sin control.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb || jsonb_build_object('versiones',
      (select jsonb_object_agg(f->>'producto_id', jsonb_build_object('u', 'no-es-una-fecha', 'h', f->'huella'))
         from jsonb_array_elements(public.previsualizar_actualizacion_precios('costo', '{"porcentaje":3}'::jsonb)->'filas') f where (f->>'cambia')::boolean)),
    '30000000-0000-4000-8000-000000000013')$$,
  'PT412', null, 'una versión que no es una fecha se trata como conflicto');
select throws_ok($$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":3,"versiones":{"a":"x"}}'::jsonb, '30000000-0000-4000-8000-000000000014')$$,
  'PT412', null, 'y una versión que no es un objeto también');
reset role;


-- Bandera ---------------------------------------------------------------------------------------------------------------------------
reset role;
update public.banderas_plataforma set activa = false where clave = 'precios_masivos';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.previsualizar_actualizacion_precios('costo', '{"porcentaje":10}'::jsonb)$$, '55000', null, 'con la bandera apagada la simulación responde 55000');
select throws_ok($$select public.aplicar_actualizacion_precios('costo', '{"porcentaje":10,"versiones":{}}'::jsonb, '30000000-0000-4000-8000-000000000011')$$, '55000', null, 'y aplicar también');
reset role;
update public.banderas_plataforma set activa = true where clave = 'precios_masivos';

-- Rendimiento y tope con 50.000 productos -----------------------------------------------------------------------------------------
-- Se siembra con las claves foráneas y los disparadores suspendidos (la vista previa no depende de ellos).
set local session_replication_role = replica;
insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista)
select '11111111-1111-1111-1111-111111111111', 'Masivo ' || n, 'MAS-' || n, 'ARS', 100 from generate_series(1, 50000) n;
insert into dominio.producto_costos (producto_id, organizacion_id, costo)
select p.id, p.organizacion_id, 50 from dominio.productos p where p.sku like 'MAS-%';
set local session_replication_role = origin;
-- Estadísticas al día como en producción (autovacuum): sin ellas, tras cientos de archivos en la misma base el plan puede degradarse y la medición deja de reflejar el producto.
analyze dominio.productos, dominio.producto_costos, dominio.producto_precio_calculo, dominio.proveedores, dominio.precio_costo_historial, dominio.actualizaciones_precio;
create temp table tiempos (etapa text, segundos numeric);
grant all on tiempos to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
create function pg_temp.medir(p_etapa text, p_params jsonb) returns text language plpgsql as $$
declare v_t timestamptz := clock_timestamp(); v_estado text := 'ok';
begin
  begin
    perform public.previsualizar_actualizacion_precios('costo', p_params);
  exception when others then v_estado := sqlstate;
  end;
  insert into tiempos values (p_etapa, extract(epoch from clock_timestamp() - v_t));
  return v_estado;
end $$;
grant execute on function pg_temp.medir(text, jsonb) to authenticated;
select is(pg_temp.medir('tope', '{"porcentaje":5}'::jsonb), '54000', 'más de 1.500 productos en el alcance: el tope rechaza con 54000');
select is(pg_temp.medir('recalculo', '{"porcentaje":0}'::jsonb), 'ok', 'el recálculo con 0 % de un catálogo de 50.000 productos se resuelve');
select cmp_ok((select segundos from tiempos where etapa = 'tope'), '<', 5::numeric, 'el tope responde sin calcular nada (menos de 5 s)');
select cmp_ok((select segundos from tiempos where etapa = 'recalculo'), '<', 8::numeric, 'el recálculo de un catálogo grande solo recorre los calculados (menos de 8 s)');

-- Tandas: la vista previa admite hasta 1.500 productos y aplicar, 200 por llamada (`ids`); la pantalla aplica en tandas con claves derivadas.
-- Se siembran 5.100 productos de un proveedor (600 calculados) para el tope de la vista previa y 600 calculados para las tandas.
reset role;
insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Proveedor grande', '30711111111');
set local session_replication_role = replica;
with nuevos as (
  insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id)
  select '11111111-1111-1111-1111-111111111111', 'Tope ' || n, 'TOPE-' || n, 'USD', 50, 'b1000000-0000-0000-0000-000000000001'
    from generate_series(1, 1600) n
  returning id
)
insert into dominio.producto_costos (producto_id, organizacion_id, costo)
select id, '11111111-1111-1111-1111-111111111111', 20 from nuevos;
with nuevos as (
  insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id)
  select '11111111-1111-1111-1111-111111111111', 'Cerca ' || n, 'CERCA-' || n, 'ARS', 50, 'b1000000-0000-0000-0000-000000000003'
    from generate_series(1, 600) n
  returning id
)
insert into dominio.producto_costos (producto_id, organizacion_id, costo)
select id, '11111111-1111-1111-1111-111111111111', 20 from nuevos;
insert into dominio.producto_precio_calculo (producto_id, organizacion_id, modo, margen_pct, gastos_adicionales)
select p.id, p.organizacion_id, 'calculado', 40, 100 from dominio.productos p where p.sku like 'CERCA-%';
with nuevos as (
  insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id, margen_minimo)
  select '11111111-1111-1111-1111-111111111111', 'Grande ' || n, 'GRANDE-' || n, 'ARS', 50, 'b1000000-0000-0000-0000-000000000004', 20
    from generate_series(1, 1500) n
  returning id
)
insert into dominio.producto_costos (producto_id, organizacion_id, costo)
select id, '11111111-1111-1111-1111-111111111111', 20 from nuevos;
insert into dominio.producto_precio_calculo (producto_id, organizacion_id, modo, margen_pct, gastos_adicionales)
select p.id, p.organizacion_id, 'calculado', 40, 100 from dominio.productos p where p.sku like 'GRANDE-%';
set local session_replication_role = origin;
-- Estadísticas al día como en producción (autovacuum): sin ellas, tras cientos de archivos en la misma base el plan puede degradarse y la medición deja de reflejar el producto.
analyze dominio.productos, dominio.producto_costos, dominio.producto_precio_calculo, dominio.proveedores, dominio.precio_costo_historial, dominio.actualizaciones_precio;
create function pg_temp.medir_llamada(p_etapa text, p_aplicar boolean, p_params jsonb) returns text language plpgsql as $$
declare v_t timestamptz := clock_timestamp(); v_estado text := 'ok';
begin
  begin
    if p_aplicar then
      perform public.aplicar_actualizacion_precios('costo', p_params, gen_random_uuid());
    else
      perform public.previsualizar_actualizacion_precios('costo', p_params);
    end if;
  exception when others then v_estado := sqlstate;
  end;
  insert into tiempos values (p_etapa, extract(epoch from clock_timestamp() - v_t));
  return v_estado;
end $$;
grant execute on function pg_temp.medir_llamada(text, boolean, jsonb) to authenticated;
create function pg_temp.tanda(p_desde integer, p_hasta integer) returns jsonb language sql as $$
  select coalesce(jsonb_agg(p.id order by p.id), '[]'::jsonb) from (
    select id from dominio.productos where sku like 'CERCA-%' order by id offset p_desde limit (p_hasta - p_desde)) p
$$;
grant execute on function pg_temp.tanda(integer, integer) to authenticated;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(pg_temp.medir('tope-proveedor', '{"porcentaje":5,"proveedor":"b1000000-0000-0000-0000-000000000001"}'::jsonb), '54000', 'más de 1.500 productos de un proveedor: la vista previa rechaza con 54000');
select is(pg_temp.medir_llamada('vista-tope', false, '{"porcentaje":5,"proveedor":"b1000000-0000-0000-0000-000000000003"}'::jsonb), 'ok', 'la vista previa de 600 productos se resuelve');
select is(pg_temp.medir_llamada('aplicar-sin-tanda', true, '{"porcentaje":5,"proveedor":"b1000000-0000-0000-0000-000000000003","versiones":{}}'::jsonb), '54000', 'aplicar 600 de una vez se rechaza: hay que aplicar por tandas de 200');
select is(pg_temp.medir_llamada('ids-mal', true, jsonb_build_object('porcentaje', 5, 'ids', 'x', 'versiones', '{}'::jsonb)), '22023', 'ids que no es un arreglo: 22023');
select is(pg_temp.medir_llamada('ids-mal2', true, jsonb_build_object('porcentaje', 5, 'ids', jsonb_build_array('no-es-uuid'), 'versiones', '{}'::jsonb)), '22023', 'ids con un valor que no es uuid: 22023');
select is(pg_temp.medir_llamada('ids-muchos', true, jsonb_build_object('porcentaje', 5, 'ids', (select jsonb_agg(gen_random_uuid()) from generate_series(1, 201)), 'versiones', '{}'::jsonb)), '54000', 'más de 200 ids: 54000');
set local statement_timeout = '8s';
select is(pg_temp.medir_llamada('vista-tope-max', false, '{"porcentaje":5,"proveedor":"b1000000-0000-0000-0000-000000000004"}'::jsonb), 'ok', 'la vista previa de 1.500 calculados con margen mínimo se resuelve bajo el statement_timeout real (8 s)');
select cmp_ok((select segundos from tiempos where etapa = 'vista-tope-max'), '<', 8::numeric, 'y tarda menos de 8 s');
reset statement_timeout;
select cmp_ok((select segundos from tiempos where etapa = 'vista-tope'), '<', 8::numeric, 'la vista previa de 600 productos entra en el tiempo máximo de una consulta (menos de 8 s)');

-- La tanda de 200 calculados (peor caso por llamada) entra en los 8 s del rol authenticated, con el `statement_timeout` real y sin cota holgada:
-- ~0,9 s en local y ~3,5 s en el runner del CI (más de 4 veces más lento). Los 600 «Cerca» quedan con un margen mínimo que su precio no alcanza,
-- así que cada tanda escribe también el evento de lote de margen mínimo (`private.registrar_bajo_minimo_lote` sobre sus 200 ids, ~0,03 s en local)
-- dentro de la misma llamada medida, con más de 50.000 productos en la organización.
reset role;
set local session_replication_role = replica;
update dominio.productos set margen_minimo = 5000 where sku like 'CERCA-%';
set local session_replication_role = origin;
analyze dominio.productos;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
set local statement_timeout = '8s';
create temp table tanda1 as select pg_temp.tanda(0, 200) as ids;
create temp table vista1 as
  select public.previsualizar_actualizacion_precios('costo',
    jsonb_build_object('porcentaje', 5, 'proveedor', 'b1000000-0000-0000-0000-000000000003', 'ids', (select ids from tanda1))) as v;
grant select on tanda1, vista1 to authenticated;
select is((select (v->>'afectados')::int from vista1), 200, 'la vista previa de una tanda trae solo sus 200 productos');
create function pg_temp.aplicar_tanda(p_clave uuid) returns jsonb language sql as $$
  select public.aplicar_actualizacion_precios('costo',
    jsonb_build_object('porcentaje', 5, 'proveedor', 'b1000000-0000-0000-0000-000000000003', 'ids', (select ids from tanda1),
                       'versiones', pg_temp.versiones((select v from vista1))), p_clave)
$$;
grant execute on function pg_temp.aplicar_tanda(uuid) to authenticated;
select lives_ok($$select pg_temp.aplicar_tanda('30000000-0000-4000-8000-0000000000b1')$$, 'aplicar 200 calculados en una llamada entra en 8 s (statement_timeout real del rol)');
select is((select (pg_temp.aplicar_tanda('30000000-0000-4000-8000-0000000000b1')->>'repetido')::boolean), true, 'repetir la tanda con su misma clave no aplica dos veces');
reset statement_timeout;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
create temp table tanda2 as select pg_temp.tanda(200, 400) as ids;
create temp table vista2 as
  select public.previsualizar_actualizacion_precios('costo',
    jsonb_build_object('porcentaje', 5, 'proveedor', 'b1000000-0000-0000-0000-000000000003', 'ids', (select ids from tanda2))) as v;
grant select on tanda2, vista2 to authenticated;
select is((select (v->>'afectados')::int from vista2), 200, 'la segunda tanda trae otros 200 productos');
select lives_ok($$select public.aplicar_actualizacion_precios('costo',
    jsonb_build_object('porcentaje', 5, 'proveedor', 'b1000000-0000-0000-0000-000000000003', 'ids', (select ids from tanda2),
                       'versiones', pg_temp.versiones((select v from vista2))), '30000000-0000-4000-8000-0000000000b2')$$, 'la segunda tanda se aplica con otra clave');
reset role;
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'simulacion' and campo = 'costo' and producto_id in (select id from dominio.productos where sku like 'CERCA-%')), 400,
  'el historial registró los cambios de costo de las dos tandas');
select is((select count(distinct lote_id)::int from dominio.precio_costo_historial where origen = 'simulacion' and campo = 'costo' and producto_id in (select id from dominio.productos where sku like 'CERCA-%')), 2,
  'cada tanda es un lote');

select * from finish();
rollback;
