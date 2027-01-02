-- MSF-1074 · F-PRE-21: importar la lista del proveedor (previsualizar_importacion_costos + modo `excel` de aplicar) e historial de costos y precios.
-- Cubre CA-PRE-21-1/2, motivos de falla por fila (no existe, ajeno, inactivo, moneda, código repetido, costo inválido, fila vacía), a mano con costo sin
-- precio (R3), forma del payload (arreglo de objetos, 1.500 filas, 2 MB, texto largo, 200 por tanda), clave idempotente con otro contenido, conflicto
-- por huella, historial con origen «excel», usuario y lote, filtros, tandas y cursor, append-only, permisos (`rentabilidad`), dos organizaciones y
-- una Actividad sin importes.
begin;

select plan(85);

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

-- Datos propios de esta historia: códigos del proveedor y un código que coincide con dos productos --------------------------------------
reset role;
insert into perfiles_usuario (user_id, nombre, apellido) values ('d1000000-0000-0000-0000-000000000001', 'Ana', 'Administradora');
update dominio.productos set codigo_proveedor = 'PV-1' where sku = 'CALC-1';
update dominio.productos set codigo_proveedor = 'PV-100' where sku = 'MANO-1';
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id, codigo_proveedor) values
  ('a1000000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111', 'Dup A', 'DUP-X', 'ARS', 10, null, null),
  ('a1000000-0000-0000-0000-0000000000a2', '11111111-1111-1111-1111-111111111111', 'Dup B', 'DUP-B', 'ARS', 10, 'b1000000-0000-0000-0000-000000000001', 'DUP-X');

create function pg_temp.archivo() returns jsonb language sql as $$
  select '[{"fila":2,"codigo":"CALC-1","costo":14.64,"moneda":"USD"},
           {"fila":3,"codigo":"PV-100","costo":550},
           {"fila":4,"codigo":"NOEXISTE","costo":1},
           {"fila":5,"codigo":"AJENO-1","costo":1},
           {"fila":6,"codigo":"INACT","costo":1},
           {"fila":7,"codigo":"CALC-2","costo":10,"moneda":"USD"},
           {"fila":8,"codigo":"pv-100","costo":5},
           {"fila":9,"codigo":"","costo":null},
           {"fila":10,"codigo":"MANO-2","costo":-3},
           {"fila":11,"codigo":"DUP-X","costo":3},
           {"fila":12,"codigo":"SINCOSTO","costo":"12"},
           {"fila":13,"codigo":"CALC-3","costo":12.345}]'::jsonb
$$;
create function pg_temp.buenas() returns jsonb language sql as $$
  select '[{"fila":2,"codigo":"CALC-1","costo":14.64,"moneda":"USD"},{"fila":3,"codigo":"PV-100","costo":550},{"fila":14,"codigo":"SINCOSTO","costo":12}]'::jsonb
$$;
create function pg_temp.f(p_vista jsonb, p_fila integer) returns jsonb language sql as $$
  select f from jsonb_array_elements(p_vista->'filas') f where (f->>'fila')::int = p_fila
$$;
create function pg_temp.aplicar_excel(p_filas jsonb, p_clave uuid) returns jsonb language sql as $$
  select public.aplicar_actualizacion_precios('excel',
    jsonb_build_object('filas', p_filas, 'versiones', pg_temp.versiones(public.previsualizar_importacion_costos(p_filas))), p_clave)
$$;

-- Catálogo de privilegios ---------------------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname = 'calcular_importacion_costos'
              and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))),
          0, 'la función nueva de private no se ejecuta por authenticated ni anon');
select is(has_function_privilege('anon', 'public.previsualizar_importacion_costos(jsonb)', 'EXECUTE'), false, 'anon no ejecuta la vista previa de la importación');
select is(has_function_privilege('anon', 'public.listar_historial_precios(uuid,text,jsonb)', 'EXECUTE'), false, 'anon no ejecuta el historial');
select is(has_function_privilege('authenticated', 'public.listar_historial_precios(uuid,text,jsonb)', 'EXECUTE'), true, 'authenticated sí ejecuta el historial');

-- Vista previa: motivos por fila (CA-PRE-21-1) -----------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((public.previsualizar_importacion_costos(pg_temp.archivo())->>'afectados')::int, 2, 'CA-PRE-21-1: las filas correctas que cambian son 2 (el resto se informa, no frena)');
select is((public.previsualizar_importacion_costos(pg_temp.archivo())->>'con_error')::int, 10, 'diez filas fallan, cada una con su motivo');
select is(array[pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 4)->>'error', pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 5)->>'error',
                pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 6)->>'error'],
          array['Producto no encontrado', 'Producto no encontrado', 'Producto no encontrado'],
          'inexistente, de otra organización e inactivo dan el mismo motivo (no se revela qué existe)');
select is((pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 5)->>'producto_id') is null
          and (pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 5)->>'nombre') is null, true, 'la fila de otra organización no devuelve datos del producto ajeno');
select is(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 7)->>'error', 'Moneda distinta de la del producto', 'moneda distinta de la del producto');
select is(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 8)->>'error', 'Código repetido en el archivo', 'código repetido en el archivo (sin importar mayúsculas)');
select is(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 9)->>'error', 'Fila vacía', 'fila vacía');
select alike(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 10)->>'error', 'Costo inválido%', 'costo negativo');
select is(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 11)->>'error', 'Código repetido en varios productos', 'un código que coincide con el SKU de uno y el código del proveedor de otro');
select alike(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 12)->>'error', 'Costo inválido%', 'un costo que no es número (texto «12» o «NaN») se rechaza');
select alike(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 13)->>'error', 'Costo inválido%', 'un costo con más de dos decimales');
select is((pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 2)->>'lista_despues')::numeric, 22.68, 'el calculado muestra el precio nuevo que da el cálculo del servidor');
select is(pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 3)->>'modo', 'mano', 'el producto a mano se marca «mano»');
select is((pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 3)->>'lista_despues')::numeric, 900.00, 'R3: la importación no cambia el precio de un producto a mano');
select is((pg_temp.f(public.previsualizar_importacion_costos(pg_temp.archivo()), 3)->>'costo_despues')::numeric, 550.00, 'pero sí su costo');
select is((public.previsualizar_importacion_costos('[{"fila":2,"codigo":"PV-1","costo":14.64}]'::jsonb)->'filas'->0->>'sku'), 'CALC-1', 'también se busca por el código del proveedor');
reset role;
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'excel') + (select count(*)::int from dominio.actualizaciones_precio), 0,
  'la vista previa no escribe historial ni lotes');

-- Forma del payload ---------------------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.previsualizar_importacion_costos('{"a":1}'::jsonb)$$, '22023', null, 'un payload que no es un arreglo');
select throws_ok($$select public.previsualizar_importacion_costos('[1]'::jsonb)$$, '22023', null, 'un elemento que no es un objeto');
select throws_ok($$select public.previsualizar_importacion_costos((select jsonb_agg(jsonb_build_object('fila', g, 'codigo', 'X' || g, 'costo', 1)) from generate_series(1, 1501) g))$$,
  '54000', null, 'más de 1.500 filas');
select lives_ok($$select public.previsualizar_importacion_costos((select jsonb_agg(jsonb_build_object('fila', g, 'codigo', 'X' || g, 'costo', 1)) from generate_series(1, 1500) g))$$, 'hasta 1.500 filas sí');
select throws_ok($$select public.previsualizar_importacion_costos(jsonb_build_array(jsonb_build_object('fila', 1, 'codigo', 'A', 'costo', 1, 'extra', repeat('a', 2200000))))$$,
  '54000', null, 'más de 2 MB');
select throws_ok($$select public.previsualizar_importacion_costos(jsonb_build_array(jsonb_build_object('fila', 1, 'codigo', repeat('a', 81), 'costo', 1)))$$,
  '22023', null, 'un texto demasiado largo');
select throws_ok($$select public.previsualizar_importacion_costos('[{"fila":1,"codigo":5,"costo":1}]'::jsonb)$$, '22023', null, 'un código que no es texto');

-- Aplicar (CA-PRE-21-2) -------------------------------------------------------------------------------------------------------------------
select is((pg_temp.aplicar_excel(pg_temp.buenas(), '31000000-0000-4000-8000-000000000001')->>'aplicados')::int, 3, 'se aplican las filas correctas');
reset role;
select is((select costo from dominio.producto_costos c join dominio.productos p on p.id = c.producto_id where p.sku = 'MANO-1'), 550.00, 'el costo del producto a mano cambió');
select is((select precio_lista from dominio.productos where sku = 'MANO-1'), 900.00, 'R3: su precio no cambió');
select is((select precio_lista from dominio.productos where sku = 'CALC-1'), 22.68, 'el precio del calculado se recalculó con el costo importado');
select is((select costo from dominio.producto_costos c join dominio.productos p on p.id = c.producto_id where p.sku = 'SINCOSTO'), 12.00, 'un producto sin costo recibe el costo importado');
select is((select count(*)::int from dominio.precio_costo_historial where origen = 'excel'), 4, 'CA-PRE-21-2: el historial suma tres costos y un precio con origen «excel»');
select is((select count(*)::int from dominio.precio_costo_historial h join dominio.actualizaciones_precio a on a.id = h.lote_id
            where h.origen = 'excel' and a.modo = 'excel' and a.cantidad = 3 and h.usuario_id = 'd1000000-0000-0000-0000-000000000001'), 4,
          'cada fila trae el lote y la persona que importó');
select is((select count(*)::int from public.registro_actividad where tipo = 'precios.actualizacion_masiva' and (detalle ~ '[0-9]+[.,][0-9]' or detalle ilike '%costo%=%')), 0, 'la Actividad no lleva importes');
select is((select parametros::text ~ '[0-9]+\.[0-9]' from dominio.actualizaciones_precio where modo = 'excel'), false, 'el lote no guarda importes');

-- Idempotencia y conflictos ----------------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((pg_temp.aplicar_excel(pg_temp.buenas(), '31000000-0000-4000-8000-000000000001')->>'repetido')::boolean, true, 'repetir la clave con el mismo contenido devuelve el mismo resultado');
select is((select count(*)::int from dominio.actualizaciones_precio where modo = 'excel'), 1, 'y no aplica dos veces');
select throws_ok($$select public.aplicar_actualizacion_precios('excel', jsonb_build_object('filas', '[{"fila":2,"codigo":"PV-100","costo":777}]'::jsonb, 'versiones', '{}'::jsonb), '31000000-0000-4000-8000-000000000001')$$,
  'PT412', null, 'la misma clave con otro contenido es un conflicto (nunca devuelve el resultado de otro)');
select set_config('t.ver', pg_temp.versiones(public.previsualizar_importacion_costos('[{"fila":2,"codigo":"PV-100","costo":600}]'::jsonb))::text, true);
reset role;
update dominio.productos set nombre = 'Mano pesos editado' where sku = 'MANO-1';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.aplicar_actualizacion_precios('excel', jsonb_build_object('filas', '[{"fila":2,"codigo":"PV-100","costo":600}]'::jsonb, 'versiones', current_setting('t.ver')::jsonb), '31000000-0000-4000-8000-000000000002')$$,
  'PT412', null, 'un producto editado después de la vista previa es conflicto y no se aplica nada');
select throws_ok($$select public.aplicar_actualizacion_precios('excel', jsonb_build_object('filas', pg_temp.archivo(), 'versiones', '{}'::jsonb), '31000000-0000-4000-8000-000000000003')$$,
  '22023', null, 'aplicar con filas que fallan se rechaza: la pantalla solo manda las correctas');
select throws_ok($$select public.aplicar_actualizacion_precios('excel', jsonb_build_object('filas', (select jsonb_agg(jsonb_build_object('fila', g, 'codigo', 'X' || g, 'costo', 1)) from generate_series(1, 201) g), 'versiones', '{}'::jsonb), '31000000-0000-4000-8000-000000000004')$$,
  '54000', null, 'una llamada a aplicar admite hasta 200 filas (la pantalla aplica por tandas)');
select throws_ok($$select public.aplicar_actualizacion_precios('excel', jsonb_build_object('filas', '[{"fila":2,"codigo":"PV-100","costo":600}]'::jsonb), '31000000-0000-4000-8000-000000000005')$$,
  '22023', null, 'sin vista previa (versiones) no se aplica');

-- Historial (CA-PRE-21-2) ------------------------------------------------------------------------------------------------------------------
select is((public.listar_historial_precios()->'filas'->0->>'origen') is not null, true, 'el historial lista cambios');
select is((select count(*)::int from jsonb_array_elements(public.listar_historial_precios()->'filas') f where f->>'origen' = 'excel'), 4, 'figuran los cambios con origen «excel»');
select is((select f->>'usuario' from jsonb_array_elements(public.listar_historial_precios()->'filas') f where f->>'origen' = 'excel' limit 1), 'Ana Administradora', 'con el nombre de quien importó');
select is((public.listar_historial_precios('b1000000-0000-0000-0000-000000000001')->>'total')::int >= 2, true, 'filtro por proveedor');
select is((select count(*)::int from jsonb_array_elements(public.listar_historial_precios('b1000000-0000-0000-0000-000000000003', 'mano')->'filas') f where f->>'proveedor_nombre' = 'Proveedor en pesos'), 1, 'proveedor y búsqueda combinados');
select is((public.listar_historial_precios(null, 'calculado usd')->>'total')::int >= 2, true, 'búsqueda por nombre sin distinguir mayúsculas');
select is((public.listar_historial_precios(null, '%')->>'total')::int, 0, 'los comodines de la búsqueda se escapan');
select is((public.listar_historial_precios(null, 'zzzz')->>'total')::int, 0, 'una búsqueda sin coincidencias');
select throws_ok($$select public.listar_historial_precios('b2000000-0000-0000-0000-000000000001')$$, '22023', null, 'un proveedor de otra organización da error');
select throws_ok($$select public.listar_historial_precios(null, null, '{"creado_en":"no","id":"x"}'::jsonb)$$, '22023', null, 'un cursor inválido');
select throws_ok($$select public.listar_historial_precios(null, repeat('a', 101))$$, '22023', null, 'una búsqueda demasiado larga');

-- Tandas y cursor ----------------------------------------------------------------------------------------------------------------------------
reset role;
insert into dominio.precio_costo_historial (organizacion_id, producto_id, proveedor_id, campo, valor_anterior, valor_nuevo, origen, usuario_id, creado_en)
select '11111111-1111-1111-1111-111111111111', (select id from dominio.productos where sku = 'MANO-2'), null, 'costo', g, g + 1, 'ficha',
       case when g = 60 then 'dead0000-0000-0000-0000-000000000001'::uuid else 'd1000000-0000-0000-0000-000000000001'::uuid end,
       now() + (g || ' seconds')::interval
  from generate_series(1, 60) g;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(jsonb_array_length(public.listar_historial_precios()->'filas'), 50, 'la primera tanda trae 50 filas');
select is((public.listar_historial_precios()->>'hay_mas')::boolean, true, 'e indica que hay más');
select is((select f->>'usuario' from jsonb_array_elements(public.listar_historial_precios(null, 'mano dólares', null)->'filas') f where (f->>'valor_anterior')::numeric = 60), 'Usuario eliminado', 'quien ya no es miembro figura como «Usuario eliminado»');
select is(jsonb_array_length(public.listar_historial_precios(null, null, (public.listar_historial_precios()->'filas'->49))->'filas')
          = (public.listar_historial_precios()->>'total')::int - 50
          and (public.listar_historial_precios(null, null, (public.listar_historial_precios()->'filas'->49))->>'hay_mas')::boolean = false, true,
          'el cursor (fecha e id de la última fila) trae el resto sin repetir ni saltear');

-- Append-only ------------------------------------------------------------------------------------------------------------------------------
reset role;
select throws_ok($$update dominio.precio_costo_historial set valor_nuevo = 1$$, '42501', null, 'el historial no se modifica');
select throws_ok($$delete from dominio.precio_costo_historial$$, '42501', null, 'ni se borra');

-- Permisos ------------------------------------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select public.previsualizar_importacion_costos('[]'::jsonb)$$, '42501', null, 'sin rentabilidad no se previsualiza la importación (42501)');
select throws_ok($$select public.aplicar_actualizacion_precios('excel', '{"filas":[],"versiones":{}}'::jsonb, '31000000-0000-4000-8000-000000000009')$$, '42501', null, 'ni se aplica');
select throws_ok($$select public.listar_historial_precios()$$, '42501', null, 'ni se abre el historial');
reset role;
update public.permisos_rol set nivel = 'lectura'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'rentabilidad';
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select lives_ok($$select public.previsualizar_importacion_costos('[]'::jsonb)$$, 'con rentabilidad en lectura sí se previsualiza y se lee el historial');
select throws_ok($$select public.aplicar_actualizacion_precios('excel', '{"filas":[],"versiones":{}}'::jsonb, '31000000-0000-4000-8000-000000000010')$$, '42501', null, 'pero aplicar exige edición de rentabilidad');
reset role;
update public.permisos_rol set nivel = 'ninguno'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'rentabilidad';
update public.banderas_plataforma set activa = false where clave = 'precios_masivos';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.previsualizar_importacion_costos('[]'::jsonb)$$, '55000', null, 'con la bandera apagada responde 55000');
reset role;
update public.banderas_plataforma set activa = true where clave = 'precios_masivos';

-- Permisos cruzados, huella del contenido y rendimiento -----------------------------------------------------------------------------------
select is((select count(*)::int from information_schema.role_table_grants where table_schema = 'private' and table_name = 'importaciones_costos_contenido'
            and grantee in ('authenticated', 'anon', 'PUBLIC')), 0, 'la huella del contenido de una importación no es legible por authenticated ni anon');
select is((select (parametros ? 'contenido') from dominio.actualizaciones_precio where modo = 'excel'), false, 'el lote visible con Productos no guarda un hash que permita probar costos');
update public.permisos_rol set nivel = 'edicion'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'rentabilidad';
update public.permisos_rol set nivel = 'lectura'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'productos';
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select public.previsualizar_importacion_costos('[]'::jsonb)$$, '42501', null, 'con Rentabilidad en edición pero Productos en lectura no se importa');
reset role;
update public.permisos_rol set nivel = 'ninguno'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'productos';
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok($$select public.listar_historial_precios()$$, '42501', null, 'con Rentabilidad pero sin Productos tampoco se lee el historial (muestra nombres y SKU)');
reset role;
update public.permisos_rol set nivel = 'edicion'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'productos';
update public.permisos_rol set nivel = 'ninguno'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'rentabilidad';
insert into dominio.productos (organizacion_id, nombre, sku, moneda, precio_lista, codigo_proveedor, proveedor_id)
select '11111111-1111-1111-1111-111111111111', 'Masivo ' || g, 'MAS-' || g, 'ARS', 10, 'CP-' || g, 'b1000000-0000-0000-0000-000000000001' from generate_series(1, 3000) g;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
set local statement_timeout = '8000';
select lives_ok($$select public.previsualizar_importacion_costos((select jsonb_agg(jsonb_build_object('fila', g, 'codigo', case when g % 2 = 0 then 'MAS-' || g else 'cp-' || g end, 'costo', 5)) from generate_series(1, 1500) g))$$,
  'la vista previa de 1.500 filas sobre un catálogo de 3.000 productos entra en el tope de 8 s');
reset statement_timeout;

-- Dos organizaciones ---------------------------------------------------------------------------------------------------------------------------
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(public.previsualizar_importacion_costos('[{"fila":2,"codigo":"CALC-1","costo":1}]'::jsonb)->'filas'->0->>'error', 'Producto no encontrado', 'otra organización no encuentra productos ajenos');
select is((public.listar_historial_precios()->>'total')::int, 0, 'y no ve el historial de la organización uno');

select * from finish();
rollback;
