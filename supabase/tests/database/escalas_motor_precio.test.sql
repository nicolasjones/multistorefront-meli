-- F-PRE-27 (descuentos por cantidad): el motor del precio de línea aplica la escala por cantidad.
-- Cubre: escala de mayores unidades efectivas ≤ cantidad (CA-DQ-2), consumidor sin tipo (CA-PRE-27-1), regla y redondeo de cada tienda,
-- dólares, descuento personal que no se suma, lista del cliente (CA-DQ-1: la escala no encarece), promoción estrictamente menor, piso de
-- $ 0,01 (CA-DQ-7), tabla heredada de precios fijos ya sin efecto, snapshot de la escala y privilegios de las funciones privadas.
begin;

select plan(41);

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');

-- A: regla central +30 % (redondeo 10); B: central sin ajuste.
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B');
insert into dominio.precios_empresa (empresa_id, organizacion_id, base, ajuste_pct, redondeo_pesos) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'central_ajuste', 30, 10),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'central', 0, 10);
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1200);

-- Productos: 1 lista 1000 con Pack/Caja/Bulto · 2 lista 1234,56 con Caja · 3 en USD (2) con Caja · 4 sin escalas · 5 lista 1 con Pack 99,9 %
--   6 lista 1000 con precio fijo heredado x5 = 500 (ya no rige) · 7 lista 1000 con Caja y promoción de 950
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('b1000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Producto ' || n, 'EM-' || n,
       case when n = 3 then 'USD' else 'ARS' end,
       case n when 2 then 1234.56 when 3 then 2 when 5 then 1 else 1000 end
  from generate_series(1, 7) n;

insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Pack', 5, 5),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Caja', 10, 10),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Bulto', 50, 20);
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct) values
  ('b1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', null, null),
  ('b1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', null, null),
  ('b1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', null, null),
  ('b1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', null, null),
  ('b1000000-0000-0000-0000-000000000003', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', null, null),
  ('b1000000-0000-0000-0000-000000000005', 'c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 2, 99.9),
  ('b1000000-0000-0000-0000-000000000007', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', null, null);
insert into dominio.producto_precios_escala (producto_id, organizacion_id, escala, precio) values
  ('b1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'x5', 500);

-- Clientes: 1 minorista sin lista · 2 mayorista con descuento personal de 10 % · 3 minorista con la lista Revendedores (−20 %)
insert into dominio.listas_precios (id, organizacion_id, nombre, ajuste_pct) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Revendedores', -20);
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, descuento) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 101, 'Cliente 1', 'minorista', 0),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 102, 'Cliente 2', 'mayorista', 10),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 103, 'Cliente 3', 'minorista', 0);
update dominio.clientes set lista_precio_id = 'd1000000-0000-0000-0000-000000000001' where id = 'c1000000-0000-0000-0000-000000000003';

-- Promociones vigentes en la tienda B: producto 1 a 850 (gana a la escala de 900) y producto 7 a 950 (no gana).
insert into dominio.promociones_precio (organizacion_id, empresa_id, producto_id, precio_promocional, desde, hasta) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000001', 850, now() - interval '1 day', now() + interval '1 day'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 'b1000000-0000-0000-0000-000000000007', 950, now() - interval '1 day', now() + interval '1 day');

create function pg_temp.lin(p_n integer, p_tienda text, p_tipo text, p_cant integer, p_cliente integer default null, p_desc numeric default 0)
returns table (escala_usada text, neto_unitario numeric, precio_referencia numeric, promocion_id uuid, descuento_aplicado numeric,
               alicuota_id uuid, alicuota_porcentaje numeric, alicuota_exenta boolean, lista_precio_id uuid, lista_ajuste_pct numeric,
               escala_concepto text, escala_unidades integer, escala_descuento_pct numeric,
               total_descuento_pct numeric, precio_lista_unitario numeric)
language sql as $$
  select * from private.precio_linea_venta_calculo(
    ('b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid,
    case p_tienda when 'A' then 'a1000000-0000-0000-0000-000000000001'::uuid else 'a1000000-0000-0000-0000-000000000002'::uuid end,
    p_tipo, p_cant, p_desc, now(), true,
    case when p_cliente is null then null else ('c1000000-0000-0000-0000-' || lpad(p_cliente::text, 12, '0'))::uuid end)
$$;

-- ============================================================================
-- Escala que rige por cantidad (CA-DQ-2) y consumidor sin tipo (CA-PRE-27-1)
-- ============================================================================

select is((select neto_unitario from pg_temp.lin(1, 'B', null, 4)), 1000::numeric, 'cantidad 4 con escalas desde 5 y 10: sin descuento');
select is((select escala_concepto from pg_temp.lin(1, 'B', null, 4)), null, 'y sin snapshot de escala');
select is((select neto_unitario from pg_temp.lin(1, 'B', null, 5)), 950::numeric, 'cantidad 5: Pack −5 %');
select is((select escala_concepto || '/' || escala_unidades || '/' || escala_descuento_pct from pg_temp.lin(1, 'B', null, 5)), 'Pack/5/5.000000000', 'el snapshot lleva concepto, unidades y % efectivos');
select is((select neto_unitario from pg_temp.lin(1, 'B', null, 12)), 900::numeric, 'cantidad 12: rige la de 10 unidades aunque Pack esté antes en la lista');
select is((select escala_concepto from pg_temp.lin(1, 'B', null, 12)), 'Caja', 'la escala aplicada es Caja');
select is((select neto_unitario from pg_temp.lin(1, 'B', null, 50)), 800::numeric, 'cantidad 50: Bulto −20 %');
select is((select neto_unitario from pg_temp.lin(1, 'B', 'mayorista', 10)), (select neto_unitario from pg_temp.lin(1, 'B', null, 10)), 'el tipo de cliente ya no elige la escala: consumidor y mayorista pagan lo mismo');
select is((select neto_unitario from pg_temp.lin(1, 'B', null, 10)), 900::numeric, 'vender 10 unidades a un consumidor sin tipo descuenta 10 % (CA-PRE-27-1)');
select is((select escala_usada from pg_temp.lin(1, 'B', 'mayorista', 50)), 'x1', 'la columna heredada de escala queda en x1');

-- ============================================================================
-- Cadena de la tienda: regla, redondeo y moneda (D6)
-- ============================================================================

select is((select neto_unitario from pg_temp.lin(1, 'A', null, 10)), 1170::numeric, 'tienda A (+30 %): 1000 × 0,90 = 900 → 1170; el normal (1300) pierde');
select is((select neto_unitario from pg_temp.lin(2, 'B', null, 10)), 1111.10::numeric, 'tienda B conserva los centavos: 1234,56 × 0,90 = 1111,10');
select is((select neto_unitario from pg_temp.lin(2, 'A', null, 10)), 1440::numeric, 'tienda A redondea a 10: 1111,104 × 1,30 = 1444,44 → 1440');
select is((select neto_unitario from pg_temp.lin(3, 'B', null, 10)), 2160::numeric, 'USD: 2 USD × 0,90 × 1200 = 2160');
select is((select neto_unitario from pg_temp.lin(4, 'B', 'mayorista', 60)), 1000::numeric, 'paridad: un producto sin escalas da el precio de lista, cualquiera sea la cantidad');

-- ============================================================================
-- Descuento personal, lista del cliente y promoción (D7)
-- ============================================================================

select is((select neto_unitario from pg_temp.lin(1, 'B', 'mayorista', 1, 2, 10)), 900::numeric, 'sin escala que alcance rige el descuento personal (10 %)');
select is((select neto_unitario from pg_temp.lin(1, 'B', 'mayorista', 10, 2, 10)), 900::numeric, 'descuento personal 900 y escala 900: la escala no es estrictamente menor y no rige');
select is((select descuento_aplicado from pg_temp.lin(1, 'B', 'mayorista', 10, 2, 10)), 10::numeric, 'queda el descuento personal');
select is((select escala_concepto from pg_temp.lin(1, 'B', 'mayorista', 10, 2, 10)), null, 'y sin snapshot de escala');
select is((select neto_unitario from pg_temp.lin(1, 'B', 'mayorista', 50, 2, 10)), 800::numeric, 'cantidad 50: la escala (800) es menor que el descuento personal (900) y gana');
select is((select descuento_aplicado from pg_temp.lin(1, 'B', 'mayorista', 50, 2, 10)), 0::numeric, 'cuando gana la escala el descuento personal no se suma');
select is((select neto_unitario from pg_temp.lin(5, 'B', null, 1)), 1::numeric, 'sin cantidad que alcance, precio de lista de 1');

update public.banderas_plataforma set activa = true where clave = 'listas_precios';
select is((select neto_unitario from pg_temp.lin(1, 'B', 'minorista', 10, 3)), 800::numeric, 'CA-DQ-1: lista del −20 % compra 10 con escala del −10 %: paga 800 (la lista, no más caro)');
select isnt((select lista_precio_id from pg_temp.lin(1, 'B', 'minorista', 10, 3)), null, 'y la línea conserva la lista que fijó el precio');
select is((select escala_concepto from pg_temp.lin(1, 'B', 'minorista', 10, 3)), null, 'sin snapshot de escala');
select is((select neto_unitario from pg_temp.lin(1, 'B', 'minorista', 10, 1)), 900::numeric, 'el cliente sin lista paga el de la escala');
select is((select neto_unitario from pg_temp.lin(1, 'B', 'minorista', 50, 3)), 800::numeric, 'lista 800 y escala 800: no hay mejora, rige la lista');
select is((select lista_precio_id from pg_temp.lin(1, 'B', 'minorista', 50, 3)), 'd1000000-0000-0000-0000-000000000001'::uuid, 'con la lista rigiendo, queda su id');
select is((select lista_precio_id from pg_temp.lin(1, 'B', 'minorista', 10, 1)), null, 'cuando gana la escala la lista queda en nulo');
update public.banderas_plataforma set activa = false where clave = 'listas_precios';

update public.banderas_plataforma set activa = true where clave = 'promociones_precio';
select is((select neto_unitario from pg_temp.lin(1, 'B', null, 10)), 850::numeric, 'una promoción de 850 gana a la escala de 900');
select is((select precio_referencia from pg_temp.lin(1, 'B', null, 10)), 900::numeric, 'y su referencia es el precio con escala');
select is((select escala_concepto from pg_temp.lin(1, 'B', null, 10)), null, 'sin snapshot de escala cuando gana la promoción');
select is((select neto_unitario from pg_temp.lin(7, 'B', null, 10)), 900::numeric, 'una promoción de 950 no gana a la escala de 900');
select is((select escala_concepto from pg_temp.lin(7, 'B', null, 10)), 'Caja', 'y la línea conserva la escala');
update public.banderas_plataforma set activa = false where clave = 'promociones_precio';

-- ============================================================================
-- Piso de $ 0,01 (CA-DQ-7), tabla heredada y edición del concepto
-- ============================================================================

select is((select neto_unitario from pg_temp.lin(5, 'B', null, 2)), 1::numeric, 'un % que deja el neto en menos de $ 0,01: la escala no se aplica y rige el normal');
select is((select escala_concepto from pg_temp.lin(5, 'B', null, 2)), null, 'y no hay snapshot');
select is((select neto_unitario from pg_temp.lin(6, 'B', 'mayorista', 5)), 1000::numeric, 'el precio fijo heredado x5 de un mayorista ya no rige');

update dominio.conceptos_escala set descuento_pct = 50 where id = 'c1000000-0000-0000-0000-000000000002';
select is((select neto_unitario from pg_temp.lin(1, 'B', null, 10)), 500::numeric, 'editar el general cambia el precio de las ventas futuras');

-- ============================================================================
-- Privilegios: ningún rol de la API ejecuta el motor
-- ============================================================================

select is(
  (select count(*)::int from unnest(array[
      'private.escala_por_cantidad(uuid, integer)', 'private.descuento_escala_aplicable(uuid, integer)', 'private.neto_escala(uuid, uuid, numeric)',
      'private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)',
      'private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)']) f
    cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f::regprocedure, 'execute')),
  0, 'ni anon, ni authenticated ni service_role ejecutan las funciones del motor'
);

-- MSF-1088: el «Descuento máximo» del producto topa el % de la escala (la Caja es del 10 %; con máximo 5 % rige el 5 %).
update dominio.productos set descuento_maximo = 5 where id = 'b1000000-0000-0000-0000-000000000001';
select is((select neto_unitario from pg_temp.lin(1, 'B', null, 12)), 950::numeric, 'descuento máximo 5 %: la Caja (10 %) se frena en 5 % y la línea cobra 950');
select is((select escala_descuento_pct from pg_temp.lin(1, 'B', null, 12)), 5::numeric, 'y la línea congela el % ya topado (5)');

select * from finish();
rollback;
