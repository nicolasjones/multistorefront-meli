-- F-PRE-18a (MSF-1073, épica MSF-1070, SC-001, US3·1–5, 7): cada familia de SQL convierte con el dólar efectivo del producto.
-- Un producto en USD cuyo proveedor usa el tipo «Blue» se calcula con el valor del tipo; uno sin proveedor, con el General. Cubre el costo y
-- el margen (`productos_precio_costo`), el precio central por empresa (`precios_empresa_neto`), el precio final de la tienda (con y sin
-- escala), el motor de presupuesto (`precio_para_calculo`), el precio propio en USD, el simulador, el impacto del dólar y las vistas de
-- analítica. Que el precio no depende del permiso `cotizacion_dolar` de quien consulta se prueba con un rol sin esa sección.
begin;

select plan(36);

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'operador@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador');
-- El operador no tiene la sección de dólares: su precio tiene que ser igual al del administrador.
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'operador', 'cotizacion_dolar', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = 'ninguno';

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno');
insert into dominio.precios_empresa (empresa_id, organizacion_id, base, ajuste_pct, mostrar_con_iva) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'central', 0, false);

-- General 1000; tipo Blue 1500 para el Proveedor Blue.
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1000);
insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1500);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001');

-- A: USD 10 costo 4, proveedor con Blue · D: USD 10 costo 4, sin proveedor.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Producto A', 'A', 'USD', 10, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 'Producto D', 'D', 'USD', 10, null);
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 4),
  ('a1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 4);
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111')
on conflict do nothing;
insert into dominio.existencias (producto_id, organizacion_id, cantidad, reservado) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 5, 0),
  ('a1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 5, 0)
on conflict (producto_id) do update set cantidad = excluded.cantidad;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Costo y margen (productos_precio_costo)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select precio_central_ars from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000a'), 15000.00, 'US3·1: el producto del proveedor con Blue se calcula a 1.500 (10 × 1.500)');
select is((select costo_ars from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000a'), 6000.00, 'R2: y su costo con el mismo dólar (4 × 1.500)');
select is((select margen from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000a'), 0.6::numeric, 'y el margen sale de los dos');
select is((select precio_central_ars from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000d'), 10000.00, 'US3·1: el producto sin proveedor, con el General (10 × 1.000)');
select is((select costo_ars from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000d'), 4000.00, 'y su costo con el General');
select is(private.precio_central_ars('a1000000-0000-0000-0000-00000000000a'), 15000.00, 'private.precio_central_ars usa el dólar efectivo');

select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select private.nivel_seccion('cotizacion_dolar')), 'ninguno', 'el operador no tiene la sección cotizacion_dolar');
select is((select precio_central_ars from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000a'), 15000.00, 'el precio no depende del permiso de dólares: el operador ve el mismo precio');

-- R3: mover el tipo mueve el precio al instante.
reset role;
update dominio.tipos_dolar set valor = 1600 where id = 'f1000000-0000-0000-0000-000000000001';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is((select precio_central_ars from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000a'), 16000.00, 'R3: al mover el tipo a 1.600 el precio sigue');
select is((select precio_central_ars from public.productos_precio_costo where producto_id = 'a1000000-0000-0000-0000-00000000000d'), 10000.00, 'y el producto sin proveedor no se mueve');

-- ============================================================================
-- Precio central y neto por empresa; simulador
-- ============================================================================

select is((select central_ars from public.precios_empresa_neto where producto_id = 'a1000000-0000-0000-0000-00000000000a' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 16000.00, 'precios_empresa_neto: central con el dólar del proveedor');
select is((select neto_ars from public.precios_empresa_neto where producto_id = 'a1000000-0000-0000-0000-00000000000d' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 10000.00, 'precios_empresa_neto: sin proveedor, con el General');
select is(private.precio_neto_empresa('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001'), 16000.00, 'private.precio_neto_empresa usa el dólar efectivo');
select is(
  (select central_ars from public.previsualizar_precios_empresa('e1000000-0000-0000-0000-000000000001', 'central', 0) where producto_id = 'a1000000-0000-0000-0000-00000000000a'),
  16000.00, 'el simulador de precios por empresa muestra el central con el dólar del proveedor'
);
select is(
  (select central_ars from public.previsualizar_precios_empresa('e1000000-0000-0000-0000-000000000001', 'central', 0) where producto_id = 'a1000000-0000-0000-0000-00000000000d'),
  10000.00, 'y el del producto sin proveedor con el General'
);

-- ============================================================================
-- Tienda (con y sin sesión) y motor de presupuesto
-- ============================================================================

reset role;
select set_config('request.jwt.claims', '{}', true);
select is(private.precio_final_publico('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001'), 16000::numeric, 'US3·5: la tienda sin sesión usa el dólar del proveedor');
select is(private.precio_final_publico('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001'), 10000::numeric, 'y el General para el que no tiene proveedor');
select is(private.precio_final_publico_escala('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', 'x1'), 16000::numeric, 'la escala x1 también');
select is((select neto from private.precio_para_calculo('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', 'x1')), 16000::numeric, 'el motor de presupuesto (precio_para_calculo) usa el dólar del proveedor');
select is((select neto from private.precio_para_calculo('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001', 'x1')), 10000::numeric, 'y el General para el producto sin proveedor');
select set_config('request.jwt.claims', json_build_object('sub', 'd1000000-0000-0000-0000-000000000002', 'role', 'authenticated')::text, true);
select is(private.precio_final_publico('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001'), 16000::numeric, 'con la sesión de un operador sin la sección de dólares el precio de la tienda es el mismo');

-- ============================================================================
-- Impacto del dólar: «Nuevo» cambia solo lo que depende del General
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select (m -> 'por_empresa' -> 0 ->> 'hoy')::numeric
     from jsonb_array_elements(public.previsualizar_impacto_dolar(2000) -> 'muestra') m where m ->> 'producto' = 'Producto A'),
  16000::numeric, 'el impacto del dólar: «hoy» del producto del proveedor con el tipo'
);
select is(
  (select (m -> 'por_empresa' -> 0 ->> 'nuevo')::numeric
     from jsonb_array_elements(public.previsualizar_impacto_dolar(2000) -> 'muestra') m where m ->> 'producto' = 'Producto A'),
  16000::numeric, 'y «nuevo» no cambia: su dólar no es el General'
);
select is(
  (select (m -> 'por_empresa' -> 0 ->> 'hoy')::numeric
     from jsonb_array_elements(public.previsualizar_impacto_dolar(2000) -> 'muestra') m where m ->> 'producto' = 'Producto D'),
  10000::numeric, '«hoy» del producto sin proveedor con el General'
);
select is(
  (select (m -> 'por_empresa' -> 0 ->> 'nuevo')::numeric
     from jsonb_array_elements(public.previsualizar_impacto_dolar(2000) -> 'muestra') m where m ->> 'producto' = 'Producto D'),
  20000::numeric, 'y «nuevo» con el General hipotético de 2.000'
);

-- ============================================================================
-- Analítica (Superset) con el dólar efectivo
-- ============================================================================

reset role;
select is((select costo_ars from analitica.inventario_productos_stock where producto_id = 'a1000000-0000-0000-0000-00000000000a'), 6400.00, 'inventario: el costo en pesos con el dólar del proveedor (4 × 1.600)');
select is((select valor_ars from analitica.inventario_productos_stock where producto_id = 'a1000000-0000-0000-0000-00000000000a'), 32000.00, 'y el valor del stock (5 × 6.400)');
select is((select costo_ars from analitica.inventario_productos_stock where producto_id = 'a1000000-0000-0000-0000-00000000000d'), 4000.00, 'el producto sin proveedor, con el General');
select is((select precio_neto from analitica.margen_producto_canal where producto_id = 'a1000000-0000-0000-0000-00000000000a' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 16000.00, 'margen por canal: el neto con el dólar del proveedor');
select is((select costo from analitica.margen_producto_canal where producto_id = 'a1000000-0000-0000-0000-00000000000a' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 6400.00, 'y el costo con el mismo dólar (R2)');
select is((select margen from analitica.margen_producto_canal where producto_id = 'a1000000-0000-0000-0000-00000000000d' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 6000.00, 'el margen del producto sin proveedor, con el General (10.000 − 4.000)');

-- ============================================================================
-- Precio propio de la empresa en USD: usa el dólar efectivo del producto
-- ============================================================================

insert into dominio.precios_propios_empresa (producto_id, empresa_id, organizacion_id, moneda, importe) values
  ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 20);
select set_config('request.jwt.claims', '{}', true);
select is(private.precio_final_publico('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001'), 32000::numeric, 'un precio propio en USD usa el dólar del proveedor (20 × 1.600)');

-- ============================================================================
-- Margen histórico de Superset: la cotización cercana del tipo del proveedor
-- ============================================================================

reset role;
insert into dominio.cotizaciones (organizacion_id, valor, cargada_por_nombre, cargada_en, recalculo_aplicado) values
  ('11111111-1111-1111-1111-111111111111', 1000, 'Sistema', now() - interval '10 days', true);
insert into dominio.cotizaciones (organizacion_id, valor, valor_anterior, cargada_por_nombre, cargada_en, tipo_dolar_id, tipo_dolar_nombre, productos_alcanzados) values
  ('11111111-1111-1111-1111-111111111111', 1400, 1300, 'Sistema', now() - interval '10 days', 'f1000000-0000-0000-0000-000000000001', 'Blue', 1),
  ('11111111-1111-1111-1111-111111111111', 1600, 1400, 'Sistema', now() - interval '1 day', 'f1000000-0000-0000-0000-000000000001', 'Blue', 1);
-- Historia determinista: costo de A y D desde hace 12 días y desde hace 3 (las fechas del disparador se reemplazan).
delete from dominio.producto_costos_historial where organizacion_id = '11111111-1111-1111-1111-111111111111';
insert into dominio.producto_costos_historial (organizacion_id, producto_id, costo, vigente_desde) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 4, now() - interval '12 days'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 4, now() - interval '3 days'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000d', 4, now() - interval '12 days');
select is(
  (select array_agg(cotizacion order by fecha) from analitica.margen_historico_producto_canal
    where producto_id = 'a1000000-0000-0000-0000-00000000000a'),
  array[1400, 1400, 1600]::numeric[], 'histórico: un producto con el tipo Blue toma en cada fecha la carga del tipo más cercana'
);
select is(
  (select cotizacion from analitica.margen_historico_producto_canal
    where producto_id = 'a1000000-0000-0000-0000-00000000000d' order by fecha limit 1),
  analitica.cotizacion_cercana('11111111-1111-1111-1111-111111111111', (select min(fecha) from analitica.margen_historico_producto_canal
    where producto_id = 'a1000000-0000-0000-0000-00000000000d')),
  'un producto sin proveedor toma el General más cercano (analitica.cotizacion_cercana)'
);
select ok(
  (select definition from pg_views where schemaname = 'analitica' and viewname = 'margen_historico_producto_canal') !~ 'cotizacion_cercana_producto'
  and (select definition from pg_views where schemaname = 'analitica' and viewname = 'margen_historico_producto_canal') ~ 'proveedor_moneda_dolar',
  'la vista une la asignación del proveedor como tabla, sin una función por fila'
);
select ok(
  not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
               where n.nspname = 'analitica' and p.proname = 'cotizacion_cercana_producto'),
  'no queda una función de cotización por producto en analitica'
);

select * from finish();
rollback;
