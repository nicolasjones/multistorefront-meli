-- F-PRE-24 (MSF-1081, épica MSF-1078, spec descuento-por-total): combinar el descuento por total con los otros descuentos; rige el menor, sin sumar.
-- Cubre CA-PRE-24-1…6 con el motor real (`private.precio_linea_venta_calculo`) y con `guardar_lineas_comprobante` / `obtener_comprobante`:
--   · MATRIZ EXHAUSTIVA contra un oráculo escrito aparte: 6 «precios normales del cliente» (lista 1000, descuento personal 5 % y 10 %, lista −5 %,
--     lista −20 %, lista −5 % con descuento personal 10 %) × 8 productos (sin escala / con escala del 10 % × promoción ausente o de 930, 920, 900 y 850) ×
--     cantidad 1 y 5 × con y sin total de la compra = 192 combinaciones; cada una con su ganador (normal, personal, lista, escala, total o promoción) y su precio;
--   · cada combinación guarda el snapshot SOLO del que rigió (D7, CA-PRE-24-5);
--   · los números de CA-PRE-24-2 (10 % cantidad vs 5 % total; 10 % con máximo 8 % vs 5 % total; sin escala 5 % total) y CA-PRE-24-4 (empate sobre $ 100 000);
--   · el máximo del producto frena escala y tramo pero no la lista, el descuento personal ni una promoción publicada (RF-PRE-24-4, CA-PRE-24-3);
--   · el precio propio menor que el tramo no se encarece;
--   · lo guardado y devuelto por `obtener_comprobante` alcanza para el ahorro de CA-PRE-24-6 (precio de lista de la tienda − precio cobrado) × cantidad.
-- Cada bloque fija la bandera `descuento_total` explícitamente, en los dos sentidos. El fixture corre como postgres; las RPC, como el operador de la tienda.
begin;

select no_plan();

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');
insert into auth.users (id, email) values ('f1000000-0000-0000-0000-000000000002', 'operador@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo');

-- Tienda 1: un tramo del 8 % desde 100000 · Tienda 2: un tramo del 5 % desde 100000.
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador');
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1200);

insert into dominio.descuento_total_config (empresa_id, organizacion_id, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', true);
insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 100000, 8),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 100000, 5);

-- Productos (regla de la tienda «central» sin ajuste: el neto es el precio de lista). Todos con IVA del 21 %.
--   1 lista 1000 sin nada · 2 con escala Pack (5 u., 10 %) · 3 promoción 930 · 4 promoción 920 · 5 promoción 900 · 6 promoción 850
--   7 escala Pack y promoción 900 · 8 escala Pack y promoción 850 (las promociones, en la tienda 1)
--   9 lista 100000 · 10 lista 100000 con escala Ocho (2 u., 8 %) · 11 máximo 3 % · 12 máximo 0 % · 13 máximo 8 % con escala Pack
--   14 máximo 3 % con promoción 960 · 15 máximo 0 % con promoción 900 · 16 con precio propio de 900 en la tienda 2
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('b1000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Producto ' || n, 'CB-' || n, 'ARS',
       case when n in (9, 10) then 100000 else 1000 end
  from generate_series(1, 16) n;
update dominio.productos
   set alicuota_iva_id = (select a.id from dominio.alicuotas_iva a
                           where a.organizacion_id = '11111111-1111-1111-1111-111111111111' and a.nombre = '21 %')
 where organizacion_id = '11111111-1111-1111-1111-111111111111';
update dominio.productos set descuento_maximo = 3 where id in ('b1000000-0000-0000-0000-000000000011', 'b1000000-0000-0000-0000-000000000014');
update dominio.productos set descuento_maximo = 0 where id in ('b1000000-0000-0000-0000-000000000012', 'b1000000-0000-0000-0000-000000000015');
update dominio.productos set descuento_maximo = 8 where id = 'b1000000-0000-0000-0000-000000000013';

insert into dominio.conceptos_escala (id, organizacion_id, nombre, unidades, descuento_pct) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Pack', 5, 10),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Ocho', 2, 8);
insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id)
select ('b1000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid,
       case when n = 10 then 'c1000000-0000-0000-0000-000000000002' else 'c1000000-0000-0000-0000-000000000001' end::uuid,
       '11111111-1111-1111-1111-111111111111'
  from unnest(array[2, 7, 8, 10, 13]) n;
insert into dominio.precios_propios_empresa (producto_id, empresa_id, organizacion_id, moneda, importe) values
  ('b1000000-0000-0000-0000-000000000016', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'ARS', 900);

insert into dominio.promociones_precio (organizacion_id, empresa_id, producto_id, precio_promocional, desde, hasta)
select '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001',
       ('b1000000-0000-0000-0000-' || lpad(v.n::text, 12, '0'))::uuid, v.precio, now() - interval '1 day', now() + interval '1 day'
  from (values (3, 930), (4, 920), (5, 900), (6, 850), (7, 900), (8, 850), (14, 960), (15, 900)) v(n, precio);

update public.banderas_plataforma set activa = true where clave in ('promociones_precio', 'listas_precios');

-- Listas: −5 %, −20 % y −8 % (el mismo 8 % del tramo).
insert into dominio.listas_precios (id, organizacion_id, nombre, ajuste_pct) values
  ('d1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Lista 5', -5),
  ('d1000000-0000-0000-0000-000000000020', '11111111-1111-1111-1111-111111111111', 'Lista 20', -20),
  ('d1000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 'Lista 8', -8);
-- Clientes (k): 1 sin nada · 2 descuento personal 5 % · 3 personal 10 % · 4 lista −5 % · 5 lista −20 % · 6 lista −5 % con personal 10 % · 7 lista −8 %.
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, descuento)
select ('c5000000-0000-0000-0000-' || lpad(k::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 10 + k, 'Cliente ' || k, 'minorista',
       case k when 2 then 5 when 3 then 10 when 6 then 10 else 0 end
  from generate_series(1, 7) k;
update dominio.clientes set lista_precio_id = 'd1000000-0000-0000-0000-000000000005'
 where id in ('c5000000-0000-0000-0000-000000000004', 'c5000000-0000-0000-0000-000000000006');
update dominio.clientes set lista_precio_id = 'd1000000-0000-0000-0000-000000000020' where id = 'c5000000-0000-0000-0000-000000000005';
update dominio.clientes set lista_precio_id = 'd1000000-0000-0000-0000-000000000008' where id = 'c5000000-0000-0000-0000-000000000007';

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

-- Motor de línea como el dueño: producto n, tienda, cliente k, cantidad y total. Devuelve quién rigió y todo el snapshot.
create function pg_temp.motor(p_n integer, p_emp integer, p_k integer, p_cant integer, p_total numeric)
returns table (quien text, precio numeric, ref numeric, pct numeric, esc_pct numeric, lista_id uuid, desc_ap numeric, promo uuid, lista_unit numeric, concepto text)
language sql as $$
  select case when r.promocion_id is not null then 'promo'
              when r.total_descuento_pct is not null then 'total'
              when r.escala_concepto is not null then 'escala'
              when r.lista_precio_id is not null then 'lista'
              when r.descuento_aplicado > 0 then 'personal'
              else 'normal' end,
         r.neto_unitario, r.precio_referencia, r.total_descuento_pct, r.escala_descuento_pct, r.lista_precio_id, r.descuento_aplicado,
         r.promocion_id, r.precio_lista_unitario, r.escala_concepto
    from dominio.clientes c
   cross join lateral private.precio_linea_venta_calculo(
           ('b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'))::uuid,
           ('a1000000-0000-0000-0000-' || lpad(p_emp::text, 12, '0'))::uuid,
           c.tipo, p_cant, coalesce(c.descuento, 0), now(), true, c.id, p_total) r
   where c.id = ('c5000000-0000-0000-0000-' || lpad(p_k::text, 12, '0'))::uuid
$$;

-- ORÁCULO de la matriz (no mira el motor): el precio normal del cliente, y después cada candidato gana solo si es ESTRICTAMENTE menor que el mejor hasta
-- ahí, en el orden escala (Pack: 10 % de 1000 = 900, desde 5 unidades) → total (8 % de 1000 = 920) → promoción.
create function pg_temp.oraculo(p_k integer, p_cant integer, p_escala boolean, p_total boolean, p_promo numeric)
returns table (quien text, precio numeric) language plpgsql as $$
declare
  v_precio numeric;
  v_quien text;
begin
  select v.n, v.l into v_precio, v_quien
    from (values (1, 1000::numeric, 'normal'), (2, 950::numeric, 'personal'), (3, 900::numeric, 'personal'),
                 (4, 950::numeric, 'lista'), (5, 800::numeric, 'lista'), (6, 950::numeric, 'lista')) v(k, n, l)
   where v.k = p_k;
  if p_escala and p_cant >= 5 and 900 < v_precio then v_precio := 900; v_quien := 'escala'; end if;
  if p_total and 920 < v_precio then v_precio := 920; v_quien := 'total'; end if;
  if p_promo is not null and p_promo < v_precio then v_precio := p_promo; v_quien := 'promo'; end if;
  return query select v_quien, v_precio;
end $$;

-- Cuenta las combinaciones donde el motor y el oráculo discrepan en quién rigió o en el precio. p_activa = la bandera descuento_total.
create function pg_temp.desajustes(p_activa boolean) returns integer language sql as $$
  select count(*)::int
    from generate_series(1, 6) k
   cross join generate_series(1, 8) p
   cross join (values (1), (5)) q(cant)
   cross join (values (false), (true)) t(con_total)
   cross join lateral pg_temp.motor(p, 1, k, q.cant, case when t.con_total then 150000 end) m
   cross join lateral pg_temp.oraculo(k, q.cant, p in (2, 7, 8), t.con_total and p_activa,
                                      (array[null, null, 930, 920, 900, 850, 900, 850])[p]) o
   where m.quien is distinct from o.quien or m.precio is distinct from o.precio
$$;

create function pg_temp.combinaciones() returns integer language sql as $$
  select count(*)::int
    from generate_series(1, 6) k cross join generate_series(1, 8) p cross join (values (1), (5)) q(cant) cross join (values (false), (true)) t(con_total)
$$;

-- Invariante del snapshot exclusivo (D7, CA-PRE-24-5): a lo sumo uno de promoción, escala o tramo; si rige escala o tramo, sin lista y sin descuento personal;
-- si rige la promoción, sin marca de tramo ni de escala; el % del tramo solo existe cuando rigió el tramo.
create function pg_temp.snapshots_invalidos() returns integer language sql as $$
  select count(*)::int
    from generate_series(1, 6) k
   cross join generate_series(1, 8) p
   cross join (values (1), (5)) q(cant)
   cross join lateral pg_temp.motor(p, 1, k, q.cant, 150000) m
   where ((m.promo is not null)::int + (m.pct is not null)::int + (m.concepto is not null)::int) > 1
      or ((m.pct is not null or m.concepto is not null) and (m.lista_id is not null or m.desc_ap <> 0))
      or (m.promo is not null and m.desc_ap <> 0)
      or (m.pct is not null and m.quien <> 'total')
      or (m.lista_unit is distinct from 1000::numeric)
$$;

-- ============================================================================
-- Matriz exhaustiva (RF-PRE-24-1, 24-2, 24-3) con la bandera encendida y apagada
-- ============================================================================

select pg_temp.bandera(true);
select is(pg_temp.combinaciones(), 192, 'la matriz cubre 6 precios normales × 8 productos × 2 cantidades × con y sin total = 192 combinaciones');
select is(pg_temp.desajustes(true), 0, 'bandera encendida: en las 192 combinaciones rige el menor y el motor coincide con el oráculo (quién rigió y precio)');
select is(pg_temp.snapshots_invalidos(), 0, 'bandera encendida: en todas las combinaciones con total el snapshot guarda solo lo que rigió (CA-PRE-24-5)');

select pg_temp.bandera(false);
select is(pg_temp.desajustes(false), 0, 'bandera apagada: pasar el total no cambia nada; el motor coincide con el oráculo sin tramo en las 192 combinaciones');
select is((select count(*)::int from generate_series(1, 6) k cross join generate_series(1, 8) p
            cross join lateral pg_temp.motor(p, 1, k, 5, 150000) m where m.quien = 'total' or m.pct is not null or m.lista_unit is not null),
  0, 'bandera apagada: ninguna línea recibe marca de tramo ni precio de lista de la tienda');
select pg_temp.bandera(true);

-- ============================================================================
-- Números de la spec (CA-PRE-24-1, 24-2, 24-3, 24-4), tienda 1 (tramo del 8 %) con un total de 150000
-- ============================================================================

-- CA-PRE-24-1: lista −20 % contra tramo 8 %: paga la lista; sin lista paga el tramo; nunca los dos sumados.
select is((select precio from pg_temp.motor(1, 1, 5, 1, 150000)), 800::numeric, 'cliente con lista −20 % y tramo 8 %: paga la lista (800)');
select is((select quien from pg_temp.motor(1, 1, 5, 1, 150000)), 'lista', 'y rige la lista, sin marca de tramo');
select is((select pct from pg_temp.motor(1, 1, 5, 1, 150000)), null::numeric, 'la línea no guarda el % del tramo cuando rige la lista');
select is((select precio from pg_temp.motor(1, 1, 1, 1, 150000)), 920::numeric, 'cliente sin lista ante el mismo total: paga el tramo (920)');
select is((select pct from pg_temp.motor(1, 1, 1, 1, 150000)), 8::numeric, 'y la línea guarda el 8 % del tramo');
select is((select precio from pg_temp.motor(1, 1, 4, 1, 150000)), 920::numeric, 'lista −5 % (950) contra tramo 8 % (920): rige el tramo, no 874 (no se suman)');
select ok((select lista_id is null and desc_ap = 0 and ref is null from pg_temp.motor(1, 1, 4, 1, 150000)), 'cuando rige el tramo se limpian la lista y el descuento aplicado (RF-PRE-24-2)');
select is((select precio from pg_temp.motor(1, 1, 6, 1, 150000)), 920::numeric, 'lista −5 % con descuento personal 10 %: el personal no rige con lista; el tramo (920) gana a la lista (950)');
select is((select precio from pg_temp.motor(1, 1, 3, 1, 150000)), 900::numeric, 'descuento personal 10 % (900) contra tramo 8 % (920): rige el personal');
select is((select desc_ap from pg_temp.motor(1, 1, 3, 1, 150000)), 10::numeric, 'y conserva su 10 % como descuento aplicado');

-- CA-PRE-24-4: empate de precio sobre $ 100 000 (neto 92 000): gana el precio normal del cliente y luego la escala; el tramo queda para el final.
select is((select precio from pg_temp.motor(9, 1, 7, 1, 150000)), 92000::numeric, 'lista −8 % sobre 100000 (92000) y tramo 8 % (92000): el precio es el mismo');
select is((select quien from pg_temp.motor(9, 1, 7, 1, 150000)), 'lista', 'en el empate rige la lista');
select is((select pct from pg_temp.motor(9, 1, 7, 1, 150000)), null::numeric, 'y no hay marca «Por monto»');
select is((select lista_id is not null from pg_temp.motor(9, 1, 7, 1, 150000)), true, 'y la línea conserva la lista que fijó el precio');
select is((select precio from pg_temp.motor(10, 1, 1, 2, 150000)), 92000::numeric, 'escala −8 % sobre 100000 (92000) y tramo 8 % (92000): el precio es el mismo');
select is((select quien from pg_temp.motor(10, 1, 1, 2, 150000)), 'escala', 'en el empate rige la escala');
select is((select pct from pg_temp.motor(10, 1, 1, 2, 150000)), null::numeric, 'y la línea no guarda el % del tramo');

-- CA-PRE-24-2 (tienda 2, tramo del 5 %): el mayor descuento rige y el snapshot guarda solo el que rigió.
select is((select precio from pg_temp.motor(2, 2, 1, 5, 150000)), 900::numeric, '10 % por cantidad y 5 % por total: rige 10 % (900)');
select ok((select esc_pct = 10 and pct is null and concepto = 'Pack' from pg_temp.motor(2, 2, 1, 5, 150000)), 'y guarda solo la escala del 10 %, sin marca del tramo');
select is((select precio from pg_temp.motor(13, 2, 1, 5, 150000)), 920::numeric, '10 % por cantidad con máximo 8 % y 5 % por total: rige 8 % (920)');
select ok((select esc_pct = 8 and pct is null and quien = 'escala' from pg_temp.motor(13, 2, 1, 5, 150000)), 'y la escala guarda el 8 % ya topado');
select is((select precio from pg_temp.motor(1, 2, 1, 1, 150000)), 950::numeric, 'sin escala y 5 % por total: rige el 5 % (950)');
select ok((select pct = 5 and esc_pct is null and concepto is null and desc_ap = 0 and lista_id is null from pg_temp.motor(1, 2, 1, 1, 150000)),
  'y guarda solo el tramo: escala, lista y descuento aplicado en nulo o 0 (CA-PRE-24-5)');
select is((select precio from pg_temp.motor(16, 2, 1, 1, 150000)), 900::numeric, 'precio propio de la tienda de 900 y tramo 5 % (950): el tramo no encarece');
select is((select pct from pg_temp.motor(16, 2, 1, 1, 150000)), null::numeric, 'y no lleva marca de tramo');

-- RF-PRE-24-4 y CA-PRE-24-3: el máximo frena escala y tramo, no la lista ni una promoción; la promoción solo gana si es estrictamente menor.
select is((select precio from pg_temp.motor(11, 1, 1, 1, 150000)), 970::numeric, 'máximo 3 % con tramo 8 %: el tramo se frena en el 3 % (970)');
select is((select pct from pg_temp.motor(11, 1, 1, 1, 150000)), 3::numeric, 'y la línea guarda el 3 % ya topado');
select is((select precio from pg_temp.motor(11, 1, 5, 1, 150000)), 800::numeric, 'el máximo del producto NO frena la lista −20 % (800)');
select is((select precio from pg_temp.motor(11, 1, 3, 1, 150000)), 900::numeric, 'ni el descuento personal 10 % (900)');
select is((select precio from pg_temp.motor(12, 1, 5, 1, 150000)), 800::numeric, 'máximo 0 %: la lista −20 % igual rige (800)');
select is((select precio from pg_temp.motor(12, 1, 1, 1, 150000)), 1000::numeric, 'máximo 0 % sin lista: el producto sale del tramo (1000)');
select is((select precio from pg_temp.motor(15, 1, 1, 1, 150000)), 900::numeric, 'máximo 0 % con promoción publicada de 900: la promoción rige, el máximo no la encarece');
select is((select ref from pg_temp.motor(15, 1, 1, 1, 150000)), 1000::numeric, 'y la referencia (precio tachado) es el precio normal sin tramo');
select is((select precio from pg_temp.motor(14, 1, 1, 1, 150000)), 960::numeric, 'máximo 3 % (tramo 970) con promoción de 960: gana la promoción, estrictamente menor');
select ok((select ref = 970 and pct is null and promo is not null from pg_temp.motor(14, 1, 1, 1, 150000)), 'la referencia es el precio del tramo y total_descuento_pct queda nulo (CA-PRE-24-3)');
select is((select quien from pg_temp.motor(4, 1, 1, 1, 150000)), 'total', 'promoción igual al tramo (920): no rige, gana el tramo');
select is((select quien from pg_temp.motor(5, 1, 3, 1, 150000)), 'personal', 'promoción igual al descuento personal (900): no rige, gana el precio normal del cliente');

-- ============================================================================
-- Lo guardado y devuelto alcanza para el ahorro (CA-PRE-24-5, 24-6)
-- ============================================================================

create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;
create function pg_temp.crear(p_clave text, p_empresa integer, p_cliente integer) returns void language plpgsql as $$
declare v_c dominio.comprobantes_venta;
begin
  v_c := public.crear_comprobante('presupuesto', ('a1000000-0000-0000-0000-' || lpad(p_empresa::text, 12, '0'))::uuid,
                                  ('c5000000-0000-0000-0000-' || lpad(p_cliente::text, 12, '0'))::uuid, 'mostrador', '2027-03-01');
  insert into comps (clave, id) values (p_clave, v_c.id);
end $$;
create function pg_temp.id_de(p_clave text) returns uuid language sql as $$ select id from comps where clave = p_clave $$;
create function pg_temp.upd(p_clave text) returns timestamptz language sql security definer as $$
  select updated_at from dominio.comprobantes_venta where id = (select id from comps where clave = p_clave) $$;
create function pg_temp.guardar(p_clave text, p_lineas jsonb) returns void language plpgsql as $$
begin
  perform public.guardar_lineas_comprobante((select id from comps where clave = p_clave), p_lineas, pg_temp.upd(p_clave));
end $$;
create function pg_temp.l(p_n integer, p_cant integer) returns jsonb language sql as $$
  select jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'), 'cantidad', p_cant);
$$;
grant execute on function pg_temp.id_de(text), pg_temp.upd(text) to public;

-- Lo que la pantalla suma: (precio de lista de la tienda − precio cobrado) × cantidad de las líneas con precio de lista.
create function pg_temp.ahorro(p_clave text) returns numeric language sql as $$
  select coalesce(sum(((x.l ->> 'precio_lista_unitario')::numeric - (x.l ->> 'precio_unitario')::numeric) * (x.l ->> 'cantidad')::numeric), 0)
    from jsonb_array_elements(public.obtener_comprobante((select id from comps where clave = p_clave)) -> 'lineas') as x(l)
   where x.l ->> 'precio_lista_unitario' is not null
$$;
create function pg_temp.campo(p_clave text, p_orden integer, p_clave_json text) returns numeric language sql as $$
  select (public.obtener_comprobante((select id from comps where clave = p_clave)) -> 'lineas' -> (p_orden - 1) ->> p_clave_json)::numeric
$$;

select pg_temp.bandera(true);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');

-- Cliente sin lista: tramo (producto 9), escala (producto 2, cinco unidades) y promoción (producto 6) en el mismo comprobante.
-- Total de la compra: 121000 + 6050 + 1210 = 128260, alcanza el tramo del 8 %.
select pg_temp.crear('g1', 1, 1);
select pg_temp.guardar('g1', jsonb_build_array(pg_temp.l(9, 1), pg_temp.l(2, 5), pg_temp.l(6, 1)));
select is((public.obtener_comprobante(pg_temp.id_de('g1')) ->> 'total_referencia_con_iva')::numeric, 128260::numeric, 'el total de la compra es el de las tres líneas con IVA antes de descuentos (128260)');
select is((public.obtener_comprobante(pg_temp.id_de('g1')) ->> 'total_tramo_pct')::numeric, 8::numeric, 'y alcanza el tramo del 8 %');
select is(pg_temp.campo('g1', 1, 'precio_unitario'), 92000::numeric, 'línea 1: rige el tramo (92000)');
select is(pg_temp.campo('g1', 1, 'total_descuento_pct'), 8::numeric, 'línea 1: guarda el 8 % del tramo');
select is(pg_temp.campo('g1', 2, 'precio_unitario'), 900::numeric, 'línea 2: rige la escala del 10 % (900) sobre el tramo (920)');
select is(pg_temp.campo('g1', 2, 'total_descuento_pct'), null::numeric, 'línea 2: no guarda el % del tramo');
select is(pg_temp.campo('g1', 2, 'escala_descuento_pct'), 10::numeric, 'línea 2: guarda solo la escala del 10 %');
select is(pg_temp.campo('g1', 3, 'precio_unitario'), 850::numeric, 'línea 3: rige la promoción (850) por ser estrictamente menor que el tramo (920)');
select is(pg_temp.campo('g1', 3, 'precio_referencia'), 920::numeric, 'línea 3: la referencia es el precio que hubiera regido (920)');
select is(pg_temp.campo('g1', 3, 'total_descuento_pct'), null::numeric, 'línea 3: total_descuento_pct queda nulo');
select is(pg_temp.campo('g1', 1, 'precio_lista_unitario'), 100000::numeric, 'cada línea guarda el precio de lista de la tienda (100000)');
select is(pg_temp.campo('g1', 3, 'precio_lista_unitario'), 1000::numeric, 'también la que cobra una promoción (1000)');
select is(pg_temp.ahorro('g1'), 8650::numeric, 'CA-PRE-24-6: el ahorro suma tramo (8000), escala (5 × 100) y promoción (150) = 8650');

-- Cliente con lista −20 %: la lista (80000) gana al tramo (92000) y el ahorro se mide contra el precio de lista de la tienda.
select pg_temp.crear('g2', 1, 5);
select pg_temp.guardar('g2', jsonb_build_array(pg_temp.l(9, 1)));
select is(pg_temp.campo('g2', 1, 'precio_unitario'), 80000::numeric, 'cliente con lista −20 % ante el mismo tipo de total: paga la lista (80000)');
select is(pg_temp.campo('g2', 1, 'total_descuento_pct'), null::numeric, 'y la línea no guarda el % del tramo');
select is(pg_temp.campo('g2', 1, 'lista_ajuste_pct'), -20::numeric, 'y conserva la lista que fijó el precio');
select is(pg_temp.ahorro('g2'), 20000::numeric, 'el ahorro de la lista se mide contra el precio de lista de la tienda (20000)');
select is((public.obtener_comprobante(pg_temp.id_de('g2')) ->> 'total_referencia_con_iva')::numeric, 121000::numeric,
  'el total de la compra se calcula sobre el precio de lista de la tienda, no sobre el de la lista del cliente');

-- La misma compra con un cliente sin lista paga el tramo: cambiar de cliente no suma nada.
select pg_temp.crear('g3', 1, 1);
select pg_temp.guardar('g3', jsonb_build_array(pg_temp.l(9, 1)));
select is(pg_temp.campo('g3', 1, 'precio_unitario'), 92000::numeric, 'cliente sin lista ante el mismo total: paga el tramo (92000)');
select is(pg_temp.ahorro('g3'), 8000::numeric, 'y su ahorro es el del tramo (8000)');

-- Bandera apagada: no hay precio de lista guardado, así que no hay ahorro que mostrar.
select pg_temp.bandera(false);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.guardar('g3', jsonb_build_array(pg_temp.l(9, 1)));
select is(pg_temp.campo('g3', 1, 'precio_unitario'), 100000::numeric, 'bandera apagada: la línea cobra la lista de la tienda');
select is(pg_temp.ahorro('g3'), 0::numeric, 'bandera apagada: sin precio de lista guardado el ahorro es 0 y la pantalla no lo muestra');
select is((public.obtener_comprobante(pg_temp.id_de('g3')) ->> 'total_referencia_con_iva'), null::text, 'bandera apagada: el comprobante no guarda total de referencia');

select * from finish();
rollback;
