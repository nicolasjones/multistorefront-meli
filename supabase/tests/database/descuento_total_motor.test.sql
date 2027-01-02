-- F-PRE-23 (MSF-1080, épica MSF-1078, spec descuento-por-total): el motor de precio aplica el descuento por total de la compra.
-- Cubre CA-PRE-23-1…5, CA-PRE-23-8, CA-PRE-23-9, CA-PRE-23-11, CA-PRE-23-13, CA-DT-1 y CA-DT-2 (columnas y exportación):
--   · la bandera `descuento_total` nace apagada y con ella apagada (o con la tienda apagada, sin tramos, sin total o sin tramo alcanzado)
--     el motor responde EXACTAMENTE igual que sin total (paridad fila a fila);
--   · tramo que rige y borde (el borde entra), tope del producto (3 % con rige 8 %, máximo 0 %), nada se redistribuye, USD;
--   · rige el menor sin sumar (empate con el descuento personal, escala mayor, tramo mayor que la escala, promoción estrictamente menor);
--   · total de la compra con IVA mixto, exentos y redondeo del IVA por línea;
--   · `guardar_lineas_comprobante` en dos pasadas: snapshot del encabezado y de las líneas (D10), líneas con precio manual que no suman,
--     total o % inyectado en el `jsonb` que se ignora, recálculo al cruzar de tramo, bandera apagada = todo nulo;
--   · `obtener_comprobante` devuelve las claves nuevas; `copiar_presupuesto` recalcula con el tramo vigente desde F-PRE-25 (antes no lo aplicaba, D37);
--   · exportación total de las cinco columnas y `authenticated` sin `select` sobre las dos columnas de la línea.
-- Cada bloque fija la bandera `descuento_total` explícitamente y no confía en el valor por defecto (salvo el primero, que lo verifica).
-- El fixture corre como postgres (RLS no aplica); las verificaciones de las RPC, como el operador de la tienda.
begin;

select plan(87);

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');

insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000002', 'operador@example.com'),
  ('f1000000-0000-0000-0000-000000000004', 'mostrador@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('f1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'operador', 'activo');

-- A: dos tramos · B: un tramo del 8 % · C: tramos con el interruptor apagado · D: encendida sin tramos · E: sin configuración.
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Tienda C'),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Tienda D'),
  ('a1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Tienda E');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'mostrador');
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1200);

insert into dominio.descuento_total_config (empresa_id, organizacion_id, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', true),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', false),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', true);
insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 100000, 3),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 250000, 5),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 100000, 8),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003', 100000, 10);

-- Productos (regla de la tienda «central» sin ajuste: el neto es el precio de lista, sin redondeo a la decena):
--   1 lista 1000 (21 %) · 2 lista 1000 exento · 3 lista 1000 con máximo 3 % · 4 lista 1000 con máximo 0 % · 5 lista 1000 con escalas Mini (2 u., 5 %) y Pack (5 u., 10 %)
--   6 lista 1000 con promoción de 900 en A · 7 lista 1000 con promoción de 960 en A · 8 USD 2 (21 %) · 10 lista 50000 (21 %) · 11 lista 100000 exento
--   12 lista 99999,99 exento · 13 lista 33,33 (21 %) · 14 lista 1000 sin máximo (21 %)
--   15 lista 17000 con escala Pack (5 u., 10 %) · 16 lista 60000 con promoción de 40000 en A · 17 lista 1000 con precio propio de 60000 en la tienda B
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('b1000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Producto ' || n, 'DT-' || n,
       case when n = 8 then 'USD' else 'ARS' end,
       case n when 8 then 2 when 10 then 50000 when 11 then 100000 when 12 then 99999.99 when 13 then 33.33 when 15 then 17000 when 16 then 60000 else 1000 end
  from generate_series(1, 17) n;
update dominio.productos
   set alicuota_iva_id = (select a.id from dominio.alicuotas_iva a
                           where a.organizacion_id = '11111111-1111-1111-1111-111111111111'
                             and a.nombre = case when sku in ('DT-2', 'DT-11', 'DT-12') then 'Exento' else '21 %' end)
 where organizacion_id = '11111111-1111-1111-1111-111111111111';
update dominio.productos set descuento_maximo = 3 where id = 'b1000000-0000-0000-0000-000000000003';
update dominio.productos set descuento_maximo = 0 where id = 'b1000000-0000-0000-0000-000000000004';

insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Mini', 2, 5),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Pack', 5, 10);
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id) values
  ('b1000000-0000-0000-0000-000000000005', 'c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000005', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000015', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111');
insert into dominio.precios_propios_empresa (producto_id, empresa_id, organizacion_id, moneda, importe) values
  ('b1000000-0000-0000-0000-000000000017', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'ARS', 60000);

insert into dominio.promociones_precio (organizacion_id, empresa_id, producto_id, precio_promocional, desde, hasta) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000006', 900, now() - interval '1 day', now() + interval '1 day'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000007', 960, now() - interval '1 day', now() + interval '1 day'),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000016', 40000, now() - interval '1 day', now() + interval '1 day');
update public.banderas_plataforma set activa = true where clave = 'promociones_precio';

insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, descuento) values
  ('c5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente', 'minorista', 0),
  ('c5000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 11, 'Cliente 50 %', 'minorista', 50);

-- Depósito principal para las tiendas A y B (la RPC de líneas exige un depósito desde el que la tienda venda).
create temp table datos as
  select (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto) as principal;
grant select on datos to public;
insert into dominio.depositos_empresas (deposito_id, empresa_id, organizacion_id)
select principal, e.id, '11111111-1111-1111-1111-111111111111' from datos, dominio.empresas e
 where e.id in ('a1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002')
on conflict do nothing;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.bandera(p_activa boolean) returns void language plpgsql as $$
begin
  reset role;
  update public.banderas_plataforma set activa = p_activa where clave = 'descuento_total';
end $$;

-- Motor de línea como el dueño (las funciones private no las ejecuta ningún rol de la API): producto n, tienda n, cantidad, total y descuento personal.
create function pg_temp.m(p_n integer, p_emp integer, p_cant integer, p_total numeric, p_desc numeric default 0)
returns table (neto numeric, pct numeric, lista numeric, desc_ap numeric, ref numeric, esc text, lista_id uuid, promo uuid)
language sql as $$
  select r.neto_unitario, r.total_descuento_pct, r.precio_lista_unitario, r.descuento_aplicado, r.precio_referencia, r.escala_concepto,
         r.lista_precio_id, r.promocion_id
    from private.precio_linea_venta_calculo(
           ('b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid,
           ('a1000000-0000-0000-0000-' || lpad(p_emp::text, 12, '0'))::uuid,
           'minorista', p_cant, p_desc, now(), true, null, p_total) r
$$;

-- El mismo motor con la firma de antes (sin total): la referencia de la paridad.
create function pg_temp.m_sin_total(p_n integer, p_emp integer, p_cant integer, p_desc numeric default 0)
returns table (neto numeric, pct numeric, lista numeric, desc_ap numeric, ref numeric, esc text, lista_id uuid, promo uuid)
language sql as $$
  select r.neto_unitario, r.total_descuento_pct, r.precio_lista_unitario, r.descuento_aplicado, r.precio_referencia, r.escala_concepto,
         r.lista_precio_id, r.promocion_id
    from private.precio_linea_venta_calculo(
           ('b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid,
           ('a1000000-0000-0000-0000-' || lpad(p_emp::text, 12, '0'))::uuid,
           'minorista', p_cant, p_desc, now(), true, null) r
$$;

-- ============================================================================
-- Esquema, bandera apagada por defecto y exportación total
-- ============================================================================

select is((select activa from public.banderas_plataforma where clave = 'descuento_total'), false,
  'la bandera descuento_total nace apagada (ninguna migración la enciende)');
select is((select count(*)::int from information_schema.columns
            where table_schema = 'dominio'
              and ((table_name = 'comprobantes_venta' and column_name in ('total_referencia_con_iva', 'total_tramo_desde', 'total_tramo_pct'))
                or (table_name = 'comprobantes_venta_lineas' and column_name in ('total_descuento_pct', 'precio_lista_unitario')))),
  5, 'las cinco columnas del snapshot viven en «dominio» (Principio VII)');
select is((select count(*)::int from information_schema.columns
            where table_schema = 'dominio'
              and ((table_name = 'comprobantes_venta' and column_name in ('total_referencia_con_iva', 'total_tramo_desde', 'total_tramo_pct'))
                or (table_name = 'comprobantes_venta_lineas' and column_name in ('total_descuento_pct', 'precio_lista_unitario')))
              and is_nullable = 'YES'),
  5, 'las cinco columnas son nulables (lo ya guardado queda intacto)');
select is((select count(*)::int from private.exportacion_total_columnas
            where esquema = 'dominio' and exportar
              and ((tabla = 'comprobantes_venta' and columna in ('total_referencia_con_iva', 'total_tramo_desde', 'total_tramo_pct'))
                or (tabla = 'comprobantes_venta_lineas' and columna in ('total_descuento_pct', 'precio_lista_unitario')))),
  5, 'las cinco columnas figuran en la exportación total');
select is(has_column_privilege('authenticated', 'dominio.comprobantes_venta_lineas', 'total_descuento_pct', 'select'), false,
  'authenticated no tiene select sobre total_descuento_pct (se lee por obtener_comprobante)');
select is(has_column_privilege('authenticated', 'dominio.comprobantes_venta_lineas', 'precio_lista_unitario', 'select'), false,
  'authenticated no tiene select sobre precio_lista_unitario');
select is(has_column_privilege('authenticated', 'dominio.comprobantes_venta_lineas', 'costo_unitario', 'select')
       or has_column_privilege('authenticated', 'dominio.comprobantes_venta_lineas', 'cotizacion', 'select'), false,
  'y sigue sin select sobre costo_unitario ni cotizacion');

-- ============================================================================
-- Paridad: sin bandera, con la tienda apagada, sin tramos, sin total o sin tramo alcanzado el motor responde igual que sin total
-- ============================================================================

select pg_temp.bandera(false);
select is((select to_jsonb(a) from pg_temp.m(1, 1, 1, 260000) a), (select to_jsonb(b) from pg_temp.m_sin_total(1, 1, 1) b),
  'bandera apagada: con total 260000 el motor responde idéntico a sin total');
select is((select pct from pg_temp.m(1, 1, 1, 260000)), null::numeric, 'bandera apagada: ninguna línea recibe total_descuento_pct');
select is((select lista from pg_temp.m(1, 1, 1, 260000)), null::numeric, 'bandera apagada: precio_lista_unitario queda nulo');

select pg_temp.bandera(true);
select is((select to_jsonb(a) from pg_temp.m(1, 3, 1, 260000) a), (select to_jsonb(b) from pg_temp.m_sin_total(1, 3, 1) b),
  'bandera encendida y tienda apagada: idéntico a sin total');
select is((select to_jsonb(a) from pg_temp.m(1, 4, 1, 260000) a), (select to_jsonb(b) from pg_temp.m_sin_total(1, 4, 1) b),
  'tienda encendida sin tramos: idéntico a sin total');
select is((select to_jsonb(a) from pg_temp.m(1, 5, 1, 260000) a), (select to_jsonb(b) from pg_temp.m_sin_total(1, 5, 1) b),
  'tienda sin configuración: idéntico a sin total');
select is((select to_jsonb(a) from pg_temp.m(1, 1, 1, null) a), (select to_jsonb(b) from pg_temp.m_sin_total(1, 1, 1) b),
  'total nulo: idéntico a sin total (también la tienda y el presupuesto de la tienda, que no pasan total)');
select is((select neto from pg_temp.m(1, 1, 1, 99999.99)), 1000::numeric, 'sin tramo alcanzado (99 999,99): precio de lista');
select is((select pct from pg_temp.m(1, 1, 1, 99999.99)), null::numeric, 'sin tramo alcanzado: total_descuento_pct nulo');
select is((select lista from pg_temp.m(1, 1, 1, 99999.99)), 1000::numeric, 'tienda encendida con tramos: el precio de lista se informa aunque no se alcance el tramo');

-- ============================================================================
-- Tramo que rige y borde (CA-PRE-23-1)
-- ============================================================================

select is((select neto from pg_temp.m(1, 1, 1, 260000)), 950::numeric, 'total 260000 con tramos 100000/3 % y 250000/5 %: rige 5 % (950)');
select is((select pct from pg_temp.m(1, 1, 1, 260000)), 5::numeric, 'y la línea guarda total_descuento_pct = 5');
select is((select neto from pg_temp.m(1, 1, 1, 100000)), 970::numeric, 'total 100000 exacto: el borde entra, 3 % (970)');
select is((select neto from pg_temp.m(1, 1, 1, 250000)), 950::numeric, 'total 250000 exacto: 5 %');
select is((select neto from pg_temp.m(1, 1, 1, 300000)), 950::numeric, 'total 300000: sigue en 5 % (el de mayor «Compra desde» alcanzado)');
select ok((select desc_ap = 0 and lista_id is null and esc is null and promo is null from pg_temp.m(1, 1, 1, 260000)),
  'cuando rige el tramo: descuento_aplicado 0, sin lista, sin escala y sin promoción (D7)');
select is((select lista from pg_temp.m(1, 1, 1, 260000)), 1000::numeric, 'precio_lista_unitario = precio de la tienda sin descuentos');
select is((select neto from pg_temp.m(8, 1, 1, 260000)), 2280::numeric, 'USD: 2 × 1200 = 2400 menos 5 % = 2280 (misma cadena que la escala)');

-- ============================================================================
-- Tope del producto y no redistribuir (CA-PRE-23-2, CA-PRE-23-9)
-- ============================================================================

select is((select neto from pg_temp.m(3, 2, 1, 150000)), 970::numeric, 'máximo 3 % con tramo 8 %: cobra 970');
select is((select pct from pg_temp.m(3, 2, 1, 150000)), 3::numeric, 'y la línea congela el % ya topado (3)');
select is((select neto from pg_temp.m(4, 2, 1, 150000)), 1000::numeric, 'máximo 0 %: el producto sale del tramo');
select is((select pct from pg_temp.m(4, 2, 1, 150000)), null::numeric, 'máximo 0 %: sin marca de total');
select is((select neto from pg_temp.m(14, 2, 1, 150000)), 920::numeric, 'otro producto sin máximo recibe el 8 % completo: nada se redistribuye');

-- ============================================================================
-- Rige el menor, sin sumar (D7)
-- ============================================================================

select is((select neto from pg_temp.m(14, 2, 1, 150000, 8)), 920::numeric, 'empate con el descuento personal del 8 %: el precio es el mismo');
select is((select pct from pg_temp.m(14, 2, 1, 150000, 8)), null::numeric, 'en un empate rige el precio normal: sin marca de total');
select is((select desc_ap from pg_temp.m(14, 2, 1, 150000, 8)), 8::numeric, 'y el descuento personal sigue siendo el que rige');
select is((select neto from pg_temp.m(14, 2, 1, 150000, 3)), 920::numeric, 'descuento personal del 3 % contra tramo del 8 %: rige el tramo (menor), sin sumar');
select is((select desc_ap from pg_temp.m(14, 2, 1, 150000, 3)), 0::numeric, 'cuando rige el tramo el descuento personal no se suma');
select is((select neto from pg_temp.m(5, 1, 5, 260000)), 900::numeric, 'escala del 10 % contra tramo del 5 %: rige la escala (900)');
select is((select pct from pg_temp.m(5, 1, 5, 260000)), null::numeric, 'y la marca de total no se guarda');
select is((select neto from pg_temp.m(5, 2, 2, 150000)), 920::numeric, 'escala del 5 % contra tramo del 8 %: rige el tramo (920)');
select is((select esc from pg_temp.m(5, 2, 2, 150000)), null::text, 'cuando rige el tramo el snapshot de la escala queda nulo');
select is((select neto from pg_temp.m(6, 1, 1, 260000)), 900::numeric, 'promoción de 900 contra tramo de 950: gana la promoción (estrictamente menor)');
select is((select ref from pg_temp.m(6, 1, 1, 260000)), 950::numeric, 'y el precio de referencia es el del tramo');
select is((select pct from pg_temp.m(6, 1, 1, 260000)), null::numeric, 'y total_descuento_pct queda nulo');
select is((select neto from pg_temp.m(7, 1, 1, 260000)), 950::numeric, 'promoción de 960 contra tramo de 950: rige el tramo (la promoción no es menor)');

-- ============================================================================
-- Total de la compra con IVA (D4): IVA mixto, exentos y redondeo por línea
-- ============================================================================

select is(private.total_referencia_comprobante('a1000000-0000-0000-0000-000000000001',
            array['b1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000002']::uuid[], array[2, 1]),
  3420::numeric, 'IVA mixto: 2 × 1000 con 21 % (2420) más 1 × 1000 exento (1000) = 3420');
select is(private.total_referencia_comprobante('a1000000-0000-0000-0000-000000000001',
            array['b1000000-0000-0000-0000-000000000013']::uuid[], array[3]),
  120.99::numeric, 'el IVA se redondea por línea: 3 × 33,33 = 99,99 más 21,00 = 120,99');
select is(private.total_referencia_comprobante('a1000000-0000-0000-0000-000000000001', array[]::uuid[], array[]::integer[]),
  0::numeric, 'sin líneas elegibles el total es 0');
select is(private.total_referencia_comprobante('a1000000-0000-0000-0000-000000000001',
            array['b1000000-0000-0000-0000-000000000011']::uuid[], array[1]), 100000::numeric, 'una línea exenta de 100000,00 da un total de 100000,00');
select is(private.total_referencia_comprobante('a1000000-0000-0000-0000-000000000001',
            array['b1000000-0000-0000-0000-000000000012']::uuid[], array[1]), 99999.99::numeric, 'una línea exenta de 99999,99 da un total de 99999,99');
select is((select count(*)::int from private.tramo_descuento_total('a1000000-0000-0000-0000-000000000001', 99999.99)), 0,
  'el total de 99 999,99 no alcanza el primer tramo');
select is((select desde from private.tramo_descuento_total('a1000000-0000-0000-0000-000000000001', 100000.00)), 100000::numeric,
  'el total de 100 000,00 alcanza el primer tramo');

-- ============================================================================
-- guardar_lineas_comprobante en dos pasadas: snapshot, manuales, inyección y recálculo (CA-PRE-23-1, 3, 5, 8, 11)
-- ============================================================================

create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;

create function pg_temp.crear(p_clave text, p_tipo text, p_empresa integer) returns void language plpgsql as $$
declare v_c dominio.comprobantes_venta;
begin
  v_c := public.crear_comprobante(p_tipo, ('a1000000-0000-0000-0000-' || lpad(p_empresa::text, 12, '0'))::uuid,
                                  'c5000000-0000-0000-0000-000000000001', 'mostrador', '2027-03-01');
  insert into comps (clave, id) values (p_clave, v_c.id);
end $$;

create function pg_temp.crear_cli(p_clave text, p_tipo text, p_empresa integer, p_cliente uuid) returns void language plpgsql as $$
declare v_c dominio.comprobantes_venta;
begin
  v_c := public.crear_comprobante(p_tipo, ('a1000000-0000-0000-0000-' || lpad(p_empresa::text, 12, '0'))::uuid, p_cliente, 'mostrador', '2027-03-01');
  insert into comps (clave, id) values (p_clave, v_c.id);
end $$;

create function pg_temp.id_de(p_clave text) returns uuid language sql as $$ select id from comps where clave = p_clave $$;
create function pg_temp.upd(p_clave text) returns timestamptz language sql security definer as $$
  select updated_at from dominio.comprobantes_venta where id = (select id from comps where clave = p_clave) $$;
create function pg_temp.guardar(p_clave text, p_lineas jsonb) returns void language plpgsql as $$
begin
  perform public.guardar_lineas_comprobante((select id from comps where clave = p_clave), p_lineas, pg_temp.upd(p_clave));
end $$;
create function pg_temp.l(p_n integer, p_cant integer, p_manual numeric default null) returns jsonb language sql as $$
  select jsonb_strip_nulls(jsonb_build_object(
    'producto_id', 'b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'), 'cantidad', p_cant, 'precio_manual', p_manual));
$$;
-- Lectura sin RLS de lo guardado (security definer).
create function pg_temp.enc(p_clave text) returns text language sql security definer as $$
  select coalesce(c.total_referencia_con_iva::text, '-') || '|' || coalesce(c.total_tramo_desde::text, '-') || '|' || coalesce(c.total_tramo_pct::text, '-')
         || '|' || c.total_sin_iva::text
    from dominio.comprobantes_venta c where c.id = (select id from comps where clave = p_clave) $$;
create function pg_temp.lin(p_clave text, p_orden integer) returns text language sql security definer as $$
  select l.precio_unitario::text || '|' || coalesce(l.total_descuento_pct::text, '-') || '|' || coalesce(l.precio_lista_unitario::text, '-')
         || '|' || l.precio_manual::text
    from dominio.comprobantes_venta_lineas l
   where l.comprobante_id = (select id from comps where clave = p_clave) and l.orden = p_orden $$;
grant execute on function pg_temp.id_de(text), pg_temp.upd(text), pg_temp.enc(text), pg_temp.lin(text, integer) to public;

select pg_temp.bandera(true);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.crear('p1', 'presupuesto', 1);
select pg_temp.crear('p2', 'presupuesto', 1);
select pg_temp.crear('p3', 'presupuesto', 1);
select pg_temp.crear('p4', 'presupuesto', 1);
select pg_temp.crear('p5', 'presupuesto', 1);
select pg_temp.crear('p6', 'presupuesto', 1);
select pg_temp.crear('p7', 'presupuesto', 1);

-- Un total que alcanza el tramo del 3 %: 2 × 50000 con 21 % = 121000.
select pg_temp.guardar('p1', jsonb_build_array(pg_temp.l(10, 2)));
select is(pg_temp.enc('p1'), '121000.00|100000.00|3.00|97000.00', 'encabezado: total 121000, tramo 100000 al 3 % y total sin IVA con el descuento (2 × 48500)');
select is(pg_temp.lin('p1', 1), '48500.00|3.00|50000.00|false', 'línea: 50000 con 3 % = 48500, marca del tramo y precio de lista');

-- Una línea con precio manual no suma al total ni cambia de precio.
select pg_temp.guardar('p2', jsonb_build_array(pg_temp.l(10, 2), pg_temp.l(1, 1, 5)));
select is(pg_temp.enc('p2'), '121000.00|100000.00|3.00|97005.00', 'con una línea de precio manual el total sigue siendo 121000 (la manual no suma)');
select is(pg_temp.lin('p2', 2), '5.00|-|-|true', 'la línea manual conserva su precio y no guarda marca ni precio de lista');

-- Bajo el primer tramo: el encabezado guarda el total y el tramo nulo.
select pg_temp.guardar('p3', jsonb_build_array(pg_temp.l(1, 1)));
select is(pg_temp.enc('p3'), '1210.00|-|-|1000.00', 'sin tramo alcanzado: se guarda el total y el tramo queda nulo');
select is(pg_temp.lin('p3', 1), '1000.00|-|1000.00|false', 'y la línea cobra la lista, con su precio de lista y sin marca');

-- Sin líneas elegibles (solo una con precio manual): total 0 y tramo nulo.
select pg_temp.guardar('p4', jsonb_build_array(pg_temp.l(1, 1, 50)));
select is(pg_temp.enc('p4'), '0.00|-|-|50.00', 'sin líneas elegibles con la tienda encendida: total 0 y tramo nulo');

-- Un total, un % o un tramo dentro del jsonb se ignora (D23).
select pg_temp.guardar('p5', jsonb_build_array(pg_temp.l(1, 1) || '{"total_referencia": 999999, "total_descuento_pct": 50, "total_tramo_pct": 50, "precio_lista_unitario": 1}'::jsonb));
select is(pg_temp.enc('p5'), '1210.00|-|-|1000.00', 'un total inyectado en el payload se ignora');
select is(pg_temp.lin('p5', 1), '1000.00|-|1000.00|false', 'un % inyectado en el payload se ignora');

-- Recalcular al cruzar de tramo (CA-PRE-23-8).
select pg_temp.guardar('p6', jsonb_build_array(pg_temp.l(10, 1)));
select is(pg_temp.lin('p6', 1), '50000.00|-|50000.00|false', 'una unidad (60500) no llega al primer tramo');
select pg_temp.guardar('p6', jsonb_build_array(pg_temp.l(10, 2)));
select is(pg_temp.lin('p6', 1), '48500.00|3.00|50000.00|false', 'al subir la cantidad cruza el tramo y la línea se recalcula');
select pg_temp.guardar('p6', jsonb_build_array(pg_temp.l(10, 5)));
select is(pg_temp.enc('p6'), '302500.00|250000.00|5.00|237500.00', 'con cinco unidades (302500) rige el tramo de 250000 al 5 %');

-- Borde exacto de 100000,00 con una línea exenta y uno por debajo (99999,99), ambos con el IVA en 0.
select pg_temp.guardar('p7', jsonb_build_array(pg_temp.l(11, 1)));
select is(pg_temp.enc('p7'), '100000.00|100000.00|3.00|97000.00', 'total de 100000,00 exacto: rige el 3 %');
select pg_temp.guardar('p7', jsonb_build_array(pg_temp.l(12, 1)));
select is(pg_temp.enc('p7'), '99999.99|-|-|99999.99', 'total de 99999,99: ningún tramo');

-- Bandera apagada: todo nulo y el precio de antes.
select pg_temp.bandera(false);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.guardar('p1', jsonb_build_array(pg_temp.l(10, 2)));
select is(pg_temp.enc('p1'), '-|-|-|100000.00', 'bandera apagada: el encabezado queda nulo y el total es el de antes');
select is(pg_temp.lin('p1', 1), '50000.00|-|-|false', 'bandera apagada: la línea cobra la lista y no guarda marca ni precio de lista');

-- ============================================================================
-- obtener_comprobante y copiar_presupuesto (D37)
-- ============================================================================

select pg_temp.bandera(true);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.guardar('p1', jsonb_build_array(pg_temp.l(10, 2)));
select is((public.obtener_comprobante(pg_temp.id_de('p1')) ->> 'total_referencia_con_iva')::numeric, 121000::numeric,
  'obtener_comprobante devuelve el total de referencia');
select is((public.obtener_comprobante(pg_temp.id_de('p1')) ->> 'total_tramo_pct')::numeric, 3::numeric, 'obtener_comprobante devuelve el % del tramo');
select is((public.obtener_comprobante(pg_temp.id_de('p1')) ->> 'total_tramo_desde')::numeric, 100000::numeric, 'obtener_comprobante devuelve el «Compra desde» del tramo');
select is((public.obtener_comprobante(pg_temp.id_de('p1')) -> 'lineas' -> 0 ->> 'total_descuento_pct')::numeric, 3::numeric, 'obtener_comprobante devuelve el % del tramo en la línea');
select is((public.obtener_comprobante(pg_temp.id_de('p1')) -> 'lineas' -> 0 ->> 'precio_lista_unitario')::numeric, 50000::numeric,
  'obtener_comprobante devuelve el precio de lista de la línea');
select is((public.obtener_comprobante(pg_temp.id_de('p3')) ->> 'total_tramo_pct'), null::text,
  'un presupuesto sin tramo devuelve el % nulo (la pantalla no muestra la marca)');
select ok((public.obtener_comprobante(pg_temp.id_de('p1')) -> 'lineas' -> 0) ? 'precio_unitario'
      and (public.obtener_comprobante(pg_temp.id_de('p1')) -> 'lineas' -> 0) ? 'escala_concepto',
  'las claves que ya existían siguen en la respuesta');

create temp table copia (id uuid);
grant select, insert on copia to public;
insert into copia select (public.copiar_presupuesto(pg_temp.id_de('p1'))).id;
-- Desde F-PRE-25 la copia recalcula con los tramos vigentes y guarda el snapshot (lo cubre descuento_total_documentos.test.sql).
select is((select l.precio_unitario from dominio.comprobantes_venta_lineas l where l.comprobante_id = (select id from copia) and l.orden = 1),
  48500::numeric, 'copiar_presupuesto aplica el tramo vigente (3 %) con la bandera encendida (F-PRE-25)');

-- ============================================================================
-- Rol sin editar_precio, y total sin lista, descuento personal, escala, promoción ni sin_stock (CA-PRE-23-3, 5 y 11; T011)
-- ============================================================================

-- «mostrador» (sin editar_precio) no fija un precio manual nuevo: falla ANTES de contarse y no deja nada guardado (CA-PRE-23-3).
select pg_temp.bandera(true);
select pg_temp.como('f1000000-0000-0000-0000-000000000004');
select pg_temp.crear('m1', 'factura', 1);
select throws_ok(
  format($$select public.guardar_lineas_comprobante(%L, %L::jsonb, %L)$$, pg_temp.id_de('m1'),
    jsonb_build_array(pg_temp.l(10, 2), pg_temp.l(1, 1, 5))::text, pg_temp.upd('m1')),
  '42501', 'Tu rol no puede editar precios', 'un rol sin editar_precio no fija un precio manual con el descuento por total encendido');
select is(pg_temp.enc('m1'), '-|-|-|0.00', 'el rechazo no dejó total, tramo ni líneas guardados: el precio manual no autorizado falla antes de contarse');
select pg_temp.guardar('m1', jsonb_build_array(pg_temp.l(10, 2)));
select is(pg_temp.enc('m1'), '121000.00|100000.00|3.00|97000.00', 'el mismo rol sin editar_precio sí recibe el tramo en las líneas de catálogo');

-- El total ignora el descuento personal del cliente: 2 × 50000 × 1,21 = 121000 llega al 3 % aunque el cliente pague 25000 por unidad (60500 no llegaría).
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.crear_cli('d1', 'presupuesto', 1, 'c5000000-0000-0000-0000-000000000002');
select pg_temp.guardar('d1', jsonb_build_array(pg_temp.l(10, 2)));
select is(pg_temp.enc('d1'), '121000.00|100000.00|3.00|50000.00',
  'el total ignora el descuento personal del cliente (121000, tramo del 3 %) y rige el menor: 25000 por unidad, no se suman');

-- El total ignora la escala: 5 × 17000 × 1,21 = 102850 llega al 3 % (con la escala del 10 % serían 92565 y no llegaría); la línea cobra la escala (15300).
select pg_temp.crear('e1', 'presupuesto', 1);
select pg_temp.guardar('e1', jsonb_build_array(pg_temp.l(15, 5)));
select is(pg_temp.enc('e1'), '102850.00|100000.00|3.00|76500.00',
  'el total ignora la escala por cantidad (102850, tramo del 3 %) y la línea cobra la escala, que es menor que el tramo');

-- El total ignora la promoción: 2 × 60000 × 1,21 = 145200 llega al 3 % (con la promoción de 40000 serían 96800 y no llegaría); la línea cobra la promoción.
select pg_temp.crear('r1', 'presupuesto', 1);
select pg_temp.guardar('r1', jsonb_build_array(pg_temp.l(16, 2)));
select is(pg_temp.enc('r1'), '145200.00|100000.00|3.00|80000.00',
  'el total ignora la promoción (145200, tramo del 3 %) y la línea cobra la promoción, que es menor que el tramo');

-- El total usa el precio propio de la tienda (2 × 60000 × 1,21 = 145200 llega al 8 % de la tienda B; con la lista de 1000 serían 2420), pero el precio de
-- la línea sale de neto_escala: el precio de LISTA con la regla de la tienda, igual que la escala, que no mira el precio propio (spec, «Riesgos»).
-- Por eso la línea cobra 1000 × 0,92 = 920 y no 55200; si el precio propio fuera menor que el neto del tramo, el tramo no regiría.
select pg_temp.crear('q1', 'presupuesto', 2);
select pg_temp.guardar('q1', jsonb_build_array(pg_temp.l(17, 2)));
select is(pg_temp.enc('q1'), '145200.00|100000.00|8.00|1840.00',
  'el total usa el precio propio de la tienda (145200, tramo del 8 %) y la línea cobra el neto del tramo sobre la lista (2 × 920), como documenta la spec');

-- Una línea sin_stock no suma al total ni en el guardado ni en la guarda (CA-PRE-23-11).
select pg_temp.crear('ss', 'presupuesto', 1);
select pg_temp.guardar('ss', jsonb_build_array(pg_temp.l(10, 2)));
reset role;
select is(private.total_referencia_comprobante(pg_temp.id_de('ss')), 121000::numeric, 'antes de marcarla sin_stock la línea suma 121000 al total guardado');
update dominio.comprobantes_venta_lineas set sin_stock = true where comprobante_id = pg_temp.id_de('ss');
select is(private.total_referencia_comprobante(pg_temp.id_de('ss')), 0::numeric, 'una línea sin_stock no suma al total de las líneas guardadas');
select throws_ok(format($$select private.lineas_con_promocion_desactualizada(%L)$$, pg_temp.id_de('ss')), 'PT412', null,
  'la guarda no cuenta la línea sin_stock: el total bajó a 0 y el tramo guardado ya no rige');
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.guardar('ss', jsonb_build_array(pg_temp.l(1, 1)));
select is((select c.total_referencia_con_iva from dominio.comprobantes_venta c where c.id = pg_temp.id_de('ss')), 1210::numeric,
  'al re-guardar, la línea sin_stock conservada no suma al total (solo las líneas nuevas: 1210)');
select is((select c.total_tramo_pct from dominio.comprobantes_venta c where c.id = pg_temp.id_de('ss')), null::numeric,
  'y sin la línea sin_stock la compra no llega al primer tramo');

-- La tienda pública y el presupuesto de la tienda llaman al motor con la firma de antes (sin total): el resultado no cambia con la bandera encendida.
select pg_temp.bandera(true);
select is((select neto from pg_temp.m_sin_total(10, 1, 2)), 50000::numeric,
  'con la bandera encendida y tramos cargados, el motor sin total (tienda y presupuesto de la tienda) sigue devolviendo la lista');

select * from finish();
rollback;
