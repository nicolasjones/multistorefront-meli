-- MSF-1074 · F-PRE-19: precio calculado desde costo y margen. Cubre CA-PRE-19-1/2/3, margen efectivo (R2), validaciones (R5),
-- invariante de precio_lista (R7), historial append-only, aislamiento entre organizaciones, permisos (con y sin `rentabilidad`) y `anon`.
begin;

select plan(89);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'deposito@example.com'),
  ('d3000000-0000-0000-0000-000000000009', 'sin-org@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'deposito'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno');
insert into dominio.cotizacion_inicial (organizacion_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 1000),
  ('22222222-2222-2222-2222-222222222222', 2000);
insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786'),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor en pesos', '33555555550');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1510);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001', null);
-- Categorías: abuelo > padre > hijo (tres niveles) y una raíz sin margen; una categoría de la otra organización.
insert into dominio.categorias (id, organizacion_id, nombre, padre_id) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Abuelo', null),
  ('ca000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Padre', 'ca000000-0000-0000-0000-000000000001'),
  ('ca000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Hijo', 'ca000000-0000-0000-0000-000000000002'),
  ('ca000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Sin margen', null),
  ('ca000000-0000-0000-0000-000000000009', '22222222-2222-2222-2222-222222222222', 'Ajena', null);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Catálogo de privilegios ---------------------------------------------------------------------------------------------------------
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('calcular_precio_producto', 'margen_efectivo', 'dolar_efectivo_proveedor', 'param_numerico', 'guardar_invariante_precio_calculado')
              and (has_function_privilege('authenticated', p.oid, 'EXECUTE') or has_function_privilege('anon', p.oid, 'EXECUTE'))),
          0, 'las funciones nuevas de private no se ejecutan por authenticated ni anon');
select is(has_function_privilege('anon', 'public.guardar_precio_calculo(uuid,jsonb)', 'EXECUTE'), false, 'anon no ejecuta guardar_precio_calculo');
select is(has_function_privilege('anon', 'public.previsualizar_precio_producto(uuid,jsonb)', 'EXECUTE'), false, 'anon no ejecuta previsualizar_precio_producto');
select is(has_function_privilege('anon', 'public.guardar_margen_categoria(uuid,numeric)', 'EXECUTE'), false, 'anon no ejecuta guardar_margen_categoria');
select is(has_function_privilege('anon', 'public.listar_margenes_categoria()', 'EXECUTE'), false, 'anon no ejecuta listar_margenes_categoria');
select is((select count(*)::int from unnest(array['producto_precio_calculo', 'categoria_margenes', 'precio_costo_historial']) t
            where has_table_privilege('anon', 'dominio.' || t, 'select') or has_table_privilege('authenticated', 'dominio.' || t, 'insert')
               or has_table_privilege('authenticated', 'dominio.' || t, 'update') or has_table_privilege('authenticated', 'dominio.' || t, 'delete')),
          0, 'las tres tablas nuevas no dan select a anon ni escritura a authenticated');
select is((select count(*)::int from unnest(array['producto_precio_calculo', 'categoria_margenes', 'precio_costo_historial']) t
            where not has_table_privilege('service_role', 'dominio.' || t, 'select')), 0, 'service_role lee las tres tablas');
select is((select count(*)::int from private.exportacion_total_columnas where tabla in ('producto_precio_calculo', 'categoria_margenes', 'precio_costo_historial') and exportar),
          27, 'las tres tablas exportan todas sus columnas en la exportación total');

-- Administrador: márgenes ---------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 30)$$, 'carga el margen de una categoría raíz');
select lives_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000002', 40)$$, 'carga el margen de una categoría de segundo nivel');
select throws_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', -1)$$, '22023', null, 'rechaza un margen negativo');
select throws_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 1001)$$, '22023', null, 'rechaza un margen sobre 1000');
select throws_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 'NaN'::numeric)$$, '22023', null, 'rechaza NaN');
select throws_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000009', 10)$$, 'PT404', null, 'una categoría de otra organización no existe');
select is((select count(*)::int from public.listar_margenes_categoria() where margen_pct is not null), 2, 'lista los márgenes cargados');
select is((select count(*)::int from public.registro_actividad where tipo = 'categoria.margen_guardado' and detalle ~ '[0-9]'), 0, 'el evento del margen no lleva importes');

-- Alta de productos con crear_producto ----------------------------------------------------------------------------------------------
-- CA-PRE-19-1: costo US$ 13,31, dólar 1.510 (Blue), margen 45 % -> $ 29.142 (precio en USD = 29.142,25 / 1.510).
select lives_ok($$select public.crear_producto('Calculado USD', null, 'CALC-1', '{}', 'USD', 19.30, 13.31, 'b1000000-0000-0000-0000-000000000001', null, null, null, null, null, false,
  '{"modo":"calculado","margen_pct":45}'::jsonb)$$, 'alta de un producto calculado');
select is((select p.precio_lista from dominio.productos p where sku = 'CALC-1'), 19.30, 'precio_lista en USD = round(29142,25 / 1510, 2)');
select is((select round(p.precio_lista * 1510)::int from dominio.productos p where sku = 'CALC-1'), 29143, 'CA-PRE-19-1: en pesos el precio es $ 29.143 (19,30 USD × 1.510)');
select is((select modo from dominio.producto_precio_calculo c join dominio.productos p on p.id = c.producto_id where p.sku = 'CALC-1'), 'calculado', 'queda en modo calculado');
select is((select c.dolar_usado::int from dominio.producto_precio_calculo c join dominio.productos p on p.id = c.producto_id where p.sku = 'CALC-1'), 1510, 'el snapshot guarda el dólar usado');
select is((select count(*)::int from dominio.precio_costo_historial h join dominio.productos p on p.id = h.producto_id where p.sku = 'CALC-1' and h.origen = 'ficha'), 2, 'el historial suma el costo y el precio con origen ficha');
select is((select h.valor_anterior from dominio.precio_costo_historial h join dominio.productos p on p.id = h.producto_id where p.sku = 'CALC-1' and campo = 'precio'), null, 'el alta deja la fila de precio con anterior nulo aunque el precio enviado ya coincida con el calculado');
select is((select h.usuario_id from dominio.precio_costo_historial h join dominio.productos p on p.id = h.producto_id where p.sku = 'CALC-1' and campo = 'precio'), 'd1000000-0000-0000-0000-000000000001'::uuid, 'el historial guarda el usuario');

-- CA-PRE-19-3: en pesos no interviene el dólar.
select lives_ok($$select public.crear_producto('Calculado ARS', null, 'CALC-2', '{}', 'ARS', 1, 1000, 'b1000000-0000-0000-0000-000000000003', null, null, null, null, null, false,
  '{"modo":"calculado","margen_pct":50,"descuento_compra_pct":10,"gastos_adicionales":100}'::jsonb)$$, 'alta en pesos con descuento y gastos');
select is((select p.precio_lista from dominio.productos p where sku = 'CALC-2'), 1500.00, 'precio = (1000 × 0,9 + 100) × 1,5 = 1.500');
select is((select dolar_usado from dominio.producto_precio_calculo c join dominio.productos p on p.id = c.producto_id where p.sku = 'CALC-2'), null, 'en pesos no hay dólar en el snapshot');

-- Margen efectivo (R2): producto > categoría > antecesores (tres niveles) > nada.
select is((public.previsualizar_precio_producto(null, '{"costo":100,"moneda":"ARS","categoria_id":"ca000000-0000-0000-0000-000000000003"}'::jsonb)->>'margen')::numeric, 40::numeric, 'margen heredado del padre (categoría más cercana con margen)');
select is(public.previsualizar_precio_producto(null, '{"costo":100,"moneda":"ARS","categoria_id":"ca000000-0000-0000-0000-000000000003"}'::jsonb)->>'margen_categoria_nombre', 'Padre', 'dice de qué categoría viene');
select is((public.previsualizar_precio_producto(null, '{"costo":100,"moneda":"ARS","categoria_id":"ca000000-0000-0000-0000-000000000003","margen_pct":10}'::jsonb)->>'precio')::numeric, 110::numeric, 'el margen del producto reemplaza al de la categoría');
select is((public.previsualizar_precio_producto(null, '{"costo":100,"moneda":"ARS","categoria_id":"ca000000-0000-0000-0000-000000000001"}'::jsonb)->>'margen')::numeric, 30::numeric, 'margen propio de la categoría');
select is((public.previsualizar_precio_producto(null, '{"costo":100,"moneda":"ARS","categoria_id":"ca000000-0000-0000-0000-000000000004"}'::jsonb)->>'calculable')::boolean, false, 'sin margen en ninguna categoría: no se puede calcular');
select is(public.previsualizar_precio_producto(null, '{"costo":100,"moneda":"ARS"}'::jsonb)->>'motivo', 'Cargá un margen en el producto o en su categoría', 'el motivo pide cargar un margen');

-- Validaciones (R5) -------------------------------------------------------------------------------------------------------------
select is((public.previsualizar_precio_producto(null, '{"costo":0,"moneda":"ARS","margen_pct":50}'::jsonb)->>'calculable')::boolean, false, 'costo 0 sin gastos: precio no positivo, no se puede calcular');
select is((public.previsualizar_precio_producto(null, '{"costo":0,"moneda":"ARS","margen_pct":50,"gastos_adicionales":10}'::jsonb)->>'precio')::numeric, 15::numeric, 'costo 0 con gastos: precio de solo gastos');
select is((public.previsualizar_precio_producto(null, '{"costo":100,"moneda":"ARS","margen_pct":50,"descuento_compra_pct":100}'::jsonb)->>'calculable')::boolean, false, 'descuento 100 o más: no se puede calcular');
select throws_ok($$select public.previsualizar_precio_producto(null, '{"costo":"NaN","moneda":"ARS","margen_pct":50}'::jsonb)$$, '22023', null, 'un costo no numérico se rechaza');
select is((public.previsualizar_precio_producto(null, '{"costo":99999999999999,"moneda":"ARS","margen_pct":1000}'::jsonb)->>'calculable')::boolean, false, 'desborde de numeric(14,2): no se puede calcular');
select throws_ok($$select public.previsualizar_precio_producto(null, '[]'::jsonb)$$, '22023', null, 'parámetros que no son un objeto');

-- Invariante (R7) ------------------------------------------------------------------------------------------------------------------
select throws_ok($$update dominio.productos set precio_lista = 5 where sku = 'CALC-1'$$, '22023', null, 'un update directo del precio de un calculado se rechaza');
select throws_ok($$update dominio.productos set moneda = 'ARS' where sku = 'CALC-1'$$, '22023', null, 'un update directo de la moneda de un calculado se rechaza');
select lives_ok($$select set_config('precios.calculando', 'on', true)$$, 'una sesión authenticated puede fijar la marca…');
select throws_ok($$update dominio.productos set precio_lista = 5 where sku = 'CALC-1'$$, '22023', null, '…pero igual no puede escribir el precio');
select lives_ok($$update dominio.productos set nombre = 'Calculado USD 2' where sku = 'CALC-1'$$, 'un update que no toca precio ni moneda sí pasa');
select lives_ok($$update dominio.productos set precio_lista = precio_lista where sku = 'CALC-1'$$, 'guardar sin cambiar el precio no falla');
select throws_ok(format($$select public.actualizar_producto(%L, %L, 'X', null, 'CALC-1', '{}', 'USD', 7)$$,
    (select id from dominio.productos where sku = 'CALC-1'), (select updated_at from dominio.productos where sku = 'CALC-1')),
  '22023', null, 'actualizar_producto rechaza otro precio en un calculado');
select throws_ok(format($$select public.actualizar_producto(%L, %L, 'X', null, 'CALC-1', '{}', 'ARS', 19.30)$$,
    (select id from dominio.productos where sku = 'CALC-1'), (select updated_at from dominio.productos where sku = 'CALC-1')),
  '22023', null, 'actualizar_producto rechaza cambiar la moneda de un calculado');

-- El alta ya quedó registrada: desde acá es una edición de un producto existente (creado antes de esta transacción).
reset role;
update dominio.productos set creado_en = now() - interval '1 day' where sku = 'CALC-1';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- actualizar_producto con cálculo: recalcula con el costo nuevo; a mano conserva el precio.
select lives_ok(format($$select public.actualizar_producto(%L, %L, 'Calculado USD 2', null, 'CALC-1', '{}', 'USD', 19.30, 20, 'b1000000-0000-0000-0000-000000000001', null, false, null, false, null, false, false, null, false, null, false, false,
  '{"modo":"calculado","margen_pct":45}'::jsonb)$$,
    (select id from dominio.productos where sku = 'CALC-1'), (select updated_at from dominio.productos where sku = 'CALC-1')), 'actualizar_producto con p_calculo recalcula');
select is((select precio_lista from dominio.productos where sku = 'CALC-1'), 29.00, 'costo 20 × 1,45 = 29,00 (USD)');
select is((select count(*)::int from dominio.precio_costo_historial h join dominio.productos p on p.id = h.producto_id where p.sku = 'CALC-1'), 4, 'el historial suma costo y precio del segundo guardado');
select is((select h.valor_anterior from dominio.precio_costo_historial h join dominio.productos p on p.id = h.producto_id where p.sku = 'CALC-1' and campo = 'precio' order by h.creado_en desc, h.id limit 1), 19.30,
  'una edición registra como anterior el precio que había (no es un alta)');
select lives_ok(format($$select public.guardar_precio_calculo(%L, '{"modo":"calculado","margen_pct":45}'::jsonb)$$, (select id from dominio.productos where sku = 'CALC-1')),
  'guardar de nuevo el mismo cálculo no falla');
select is((select count(*)::int from dominio.precio_costo_historial h join dominio.productos p on p.id = h.producto_id where p.sku = 'CALC-1'), 4,
  'guardar el mismo cálculo otra vez no suma filas al historial');

-- Pasar a mano conserva el último precio; después el precio se escribe a mano.
select lives_ok(format($$select public.actualizar_producto(%L, %L, 'Calculado USD 2', null, 'CALC-1', '{}', 'USD', 25, 20, 'b1000000-0000-0000-0000-000000000001', null, false, null, false, null, false, false, null, false, null, false, false,
  '{"modo":"mano"}'::jsonb)$$,
    (select id from dominio.productos where sku = 'CALC-1'), (select updated_at from dominio.productos where sku = 'CALC-1')), 'pasar a mano con un precio propio');
select is((select precio_lista from dominio.productos where sku = 'CALC-1'), 25.00, 'a mano: el precio es el que se escribió');
select lives_ok($$update dominio.productos set precio_lista = 26 where sku = 'CALC-1'$$, 'un producto a mano acepta el update directo (como hoy)');

-- Existentes a mano: sin fila no pasa nada (D6, CA-PRE-19-2).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Existente USD', 'EXI-1', 'USD', 10),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Existente ARS', 'EXI-2', 'ARS', 1000);
select lives_ok($$update dominio.productos set precio_lista = 11 where sku = 'EXI-1'$$, 'un existente sin fila acepta el update de precio');
select is((select count(*)::int from dominio.producto_precio_calculo where producto_id = 'a1000000-0000-0000-0000-000000000001'), 0, 'un existente sin fila es a mano');

-- Regresiones de los demás escritores y de la auditoría ---------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(format($$select public.actualizar_producto(%L, %L, 'Calculado ARS', null, 'CALC-2', '{}', 'ARS', 1500, null, null, null, false, null, false, null, false, true, null, false, null, false, false,
  '{"modo":"calculado","margen_pct":50}'::jsonb)$$,
    (select id from dominio.productos where sku = 'CALC-2'), (select updated_at from dominio.productos where sku = 'CALC-2')),
  '22023', null, 'no se puede borrar el costo de un producto que queda calculado');
select lives_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000001', '{"modo":"mano","costo":5}'::jsonb)$$,
  'un producto a mano guarda su costo por el cálculo (modo mano)');
select is((select count(*)::int from dominio.precio_costo_historial where producto_id = 'a1000000-0000-0000-0000-000000000001' and campo = 'costo' and origen = 'ficha' and valor_anterior is null and valor_nuevo = 5),
  1, 'ese cambio de costo deja historial con origen ficha');
select throws_ok(format($$select public.actualizar_producto(%L, %L, 'Calculado ARS', null, 'CALC-2', '{}', 'ARS', 1500, null, null, null, false, null, false, null, false, true)$$,
    (select id from dominio.productos where sku = 'CALC-2'), (select updated_at from dominio.productos where sku = 'CALC-2')),
  '22023', null, 'tampoco se puede borrar el costo de un calculado sin mandar p_calculo');
select throws_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000001', '{"modo":"mano","proveedor_id":"99999999-9999-9999-9999-999999999999"}'::jsonb)$$,
  'PT404', null, 'un proveedor que no es de la organización no se acepta');
select throws_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000001', '{"modo":"mano","proveedor_id":"no-es-uuid"}'::jsonb)$$,
  '22023', null, 'un proveedor con formato inválido se rechaza con un mensaje');

-- La bandera `precios_masivos` nace apagada: este bloque la enciende y la deja como estaba al terminar la transacción.
reset role;
delete from public.banderas_plataforma where clave = 'precios_masivos';
insert into public.banderas_plataforma (clave, activa, descripcion) values ('precios_masivos', true, 'Actualización masiva de precios');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
-- F-PRE-10: un producto calculado conserva su precio; la vista previa lo dice y el aplicar no lo toca.
select is((select (f ->> 'lista_despues')::numeric from jsonb_array_elements(public.previsualizar_actualizacion_precios('porcentaje',
    '{"cambia":"precio_lista","alcance":"todos","porcentaje":10}'::jsonb) -> 'filas') f where f ->> 'sku' = 'CALC-2'),
  1500.00, 'la vista previa de precios masivos deja el precio de un calculado sin cambio');
select isnt((select f ->> 'omitido' from jsonb_array_elements(public.previsualizar_actualizacion_precios('porcentaje',
    '{"cambia":"precio_lista","alcance":"todos","porcentaje":10}'::jsonb) -> 'filas') f where f ->> 'sku' = 'CALC-2'),
  null, 'y dice por qué');
select lives_ok($$select public.aplicar_actualizacion_precios('porcentaje',
    '{"cambia":"precio_lista","alcance":"todos","porcentaje":10}'::jsonb || jsonb_build_object('versiones',
      (select jsonb_object_agg(f ->> 'producto_id', f ->> 'actualizado') from jsonb_array_elements(public.previsualizar_actualizacion_precios('porcentaje',
         '{"cambia":"precio_lista","alcance":"todos","porcentaje":10}'::jsonb) -> 'filas') f where f ->> 'producto_id' is not null)),
    gen_random_uuid(), false)$$, 'aplicar la actualización masiva no falla con un calculado en el lote');
select is((select precio_lista from dominio.productos where sku = 'CALC-2'), 1500.00, 'el aplicar no tocó el precio del calculado');

-- R4 / CA-PRE-19-2: ni el dólar ni el margen de una categoría mueven un precio ya guardado.
select lives_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 99)$$, 'se carga un margen de categoría');
reset role;
update dominio.tipos_dolar set valor = 2500;
select is((select precio_lista from dominio.productos where sku = 'EXI-1'), 12.10, 'un existente a mano no cambia con el dólar ni con los márgenes');
select is((select precio_lista from dominio.productos where sku = 'CALC-2'), 1500.00, 'un calculado no cambia hasta que se guarda de nuevo');
select set_config('t.calc2', (select id::text from dominio.productos where sku = 'CALC-2'), false);
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select private.producto_es_calculado(current_setting('t.calc2')::uuid)), false,
  'la marca de calculado de un producto de otra organización no se filtra (devuelve falso)');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- MSF-1089: guardar un calculado bajo el margen mínimo registra el evento.
reset role;
update dominio.productos set margen_minimo = 50 where sku = 'CALC-2';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(format($$select public.actualizar_producto(%L, %L, 'Calculado ARS', null, 'CALC-2', '{}', 'ARS', 1500, 1000, 'b1000000-0000-0000-0000-000000000003', null, false, null, false, null, false, false, null, false, null, false, false,
  '{"modo":"calculado","margen_pct":1}'::jsonb)$$,
    (select id from dominio.productos where sku = 'CALC-2'), (select updated_at from dominio.productos where sku = 'CALC-2')),
  'guardar un calculado bajo el margen mínimo no se bloquea');
reset role;
set constraints all immediate;
select is((select count(*)::int from public.registro_actividad where tipo = 'producto.precio_bajo_minimo' and organizacion_id = '11111111-1111-1111-1111-111111111111'),
  1, 'el aviso de margen mínimo se registra también al guardar con cálculo');

-- Sin rentabilidad --------------------------------------------------------------------------------------------------------------
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok($$select public.previsualizar_precio_producto(null, '{"costo":1,"moneda":"ARS","margen_pct":5}'::jsonb)$$, '42501', null, 'sin rentabilidad no se previsualiza');
select throws_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000001', '{"modo":"mano"}'::jsonb)$$, '42501', null, 'sin rentabilidad no se guarda el cálculo');
select throws_ok($$select public.guardar_margen_categoria('ca000000-0000-0000-0000-000000000001', 5)$$, '42501', null, 'sin rentabilidad no se carga un margen');
select throws_ok($$select public.listar_margenes_categoria()$$, '42501', null, 'sin rentabilidad no se listan los márgenes');
select is((select count(*)::int from dominio.producto_precio_calculo), 0, 'sin rentabilidad la RLS no muestra parámetros');
select is((select count(*)::int from dominio.precio_costo_historial), 0, 'sin rentabilidad la RLS no muestra el historial');

-- Un usuario autenticado sin organización tampoco averigua si un producto es calculado.
select pg_temp.como('d3000000-0000-0000-0000-000000000009');
select is((select private.producto_es_calculado(current_setting('t.calc2')::uuid)), false, 'sin organización la marca de calculado no se filtra');

-- Otra organización -------------------------------------------------------------------------------------------------------------
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from dominio.producto_precio_calculo), 0, 'la otra organización no ve los parámetros');
select is((select count(*)::int from dominio.categoria_margenes), 0, 'la otra organización no ve los márgenes');
select throws_ok($$select public.previsualizar_precio_producto('a1000000-0000-0000-0000-000000000001', '{}'::jsonb)$$, 'PT404', null, 'un producto ajeno no existe');
select throws_ok($$select public.guardar_precio_calculo('a1000000-0000-0000-0000-000000000001', '{"modo":"mano"}'::jsonb)$$, 'PT404', null, 'no guarda el cálculo de un producto ajeno');

-- Historial append-only ----------------------------------------------------------------------------------------------------------
reset role;
select throws_ok($$update dominio.precio_costo_historial set valor_nuevo = 1$$, '42501', null, 'el historial no se actualiza');
select throws_ok($$delete from dominio.precio_costo_historial$$, '42501', null, 'el historial no se borra');
insert into organizaciones (id, nombre) values ('33333333-3333-3333-3333-333333333333', 'Organización Tres');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('a3000000-0000-0000-0000-000000000001', '33333333-3333-3333-3333-333333333333', 'Tres', 'TRES-1', 'ARS', 10);
insert into dominio.precio_costo_historial (organizacion_id, producto_id, campo, valor_nuevo, origen)
values ('33333333-3333-3333-3333-333333333333', 'a3000000-0000-0000-0000-000000000001', 'precio', 10, 'ficha');
select lives_ok($$delete from public.organizaciones where id = '33333333-3333-3333-3333-333333333333'$$, 'borrar la organización arrastra el historial');
select is((select count(*)::int from dominio.precio_costo_historial where organizacion_id = '33333333-3333-3333-3333-333333333333'), 0, 'el historial de la organización borrada desaparece');

select * from finish();
rollback;
