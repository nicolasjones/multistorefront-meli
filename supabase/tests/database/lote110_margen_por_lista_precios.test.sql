-- MSF-975 (lote 110): `public.margen_por_lista_precios`, margen por lista con el costo_unitario guardado en la línea.
-- Cubre: margen y porcentaje por lista, líneas sin costo informadas aparte, notas de crédito que restan, borradores y otro período fuera,
-- fila sin lista, tiendas fuera de alcance, validaciones (22023), permisos (42501: Ventas sin Rentabilidad y sin Ventas) y `anon`.
begin;

select plan(17);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'ventas-uno@example.com'),
  ('a1000000-0000-0000-0000-000000000002', 'ventas-dos@example.com'),
  ('a1000000-0000-0000-0000-000000000003', 'tecnico@example.com'),
  ('a1000000-0000-0000-0000-000000000004', 'operador@example.com'),
  ('a2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion', 'activo'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administracion', 'activo'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'tecnico', 'activo'),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administracion', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno'),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda Dos'),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');
-- `ventas-uno` (administración) solo ve Tienda Uno; `ventas-dos` (administración) ve las dos; `operador` tiene Ventas pero no Rentabilidad;
-- `tecnico` tiene Ventas en «ninguno».
insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('a1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('a1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'tecnico');

insert into dominio.listas_precios (id, organizacion_id, nombre, ajuste_pct) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Revendedores', -20),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Recargo', 25),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Sin costo guardado', -10),
  ('a2000000-0000-0000-0000-0000000000a1', '22222222-2222-2222-2222-222222222222', 'Lista Dos', -5);
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente Uno', 'minorista');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Auricular', 'AUR-1', 'ARS', 1000);

-- F1 y F2 (Tienda Uno) y NC1 cuentan; F3 es borrador; F4 está en Tienda Dos; F5 es de septiembre (fuera del período).
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva)
values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000001', '2026-10-05', 'confirmada', 1300, 1573),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000002', '2026-10-15', 'confirmada', 400, 484),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000003', '2026-10-20', 'borrador', 999, 999),
  ('f1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000001', 'factura', '0002-00000001', '2026-10-10', 'confirmada', 2500, 3025),
  ('f1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000005', '2026-09-30', 'confirmada', 777, 777);
-- F7 (Tienda Uno): una lista con TODAS sus líneas sin costo guardado (ventas con costo = 0: el margen % es nulo, no una división por cero).
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva)
values
  ('f1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000007', '2026-10-21', 'confirmada', 300, 363);
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, comprobante_origen_id, nc_tipo, nc_concepto)
values
  ('f1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', 'nota_credito', '0001-00000006', '2026-10-25', 'confirmada', 400, 484,
   'f1000000-0000-0000-0000-000000000002', 'devolucion_productos', 'Devolución');

insert into dominio.comprobantes_venta_lineas
  (organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, escala, deposito_id, subtotal_sin_iva, iva,
   lista_precio_id, lista_ajuste_pct, costo_unitario)
select '11111111-1111-1111-1111-111111111111'::uuid, v.comprobante::uuid, v.orden, 'b1000000-0000-0000-0000-000000000001'::uuid, 'Auricular',
       v.cantidad, v.subtotal / v.cantidad, 'x1', d.id, v.subtotal, 0, v.lista::uuid, v.pct, v.costo
  from (values
    ('f1000000-0000-0000-0000-000000000001', 1, 2, 800.00, 'a1000000-0000-0000-0000-000000000001', -20.00, 300.00),
    ('f1000000-0000-0000-0000-000000000001', 2, 1, 500.00, null, null, 200.00),
    ('f1000000-0000-0000-0000-000000000002', 1, 1, 400.00, 'a1000000-0000-0000-0000-000000000001', -20.00, 300.00),
    ('f1000000-0000-0000-0000-000000000002', 2, 1, 100.00, 'a1000000-0000-0000-0000-000000000001', -20.00, null),
    ('f1000000-0000-0000-0000-000000000003', 1, 5, 999.00, 'a1000000-0000-0000-0000-000000000001', -20.00, 300.00),
    ('f1000000-0000-0000-0000-000000000004', 1, 2, 2500.00, 'a1000000-0000-0000-0000-000000000002', 25.00, 1000.00),
    ('f1000000-0000-0000-0000-000000000005', 1, 1, 777.00, 'a1000000-0000-0000-0000-000000000001', -20.00, 300.00),
    ('f1000000-0000-0000-0000-000000000006', 1, 1, 400.00, 'a1000000-0000-0000-0000-000000000001', -20.00, 300.00),
    ('f1000000-0000-0000-0000-000000000007', 1, 1, 300.00, 'a1000000-0000-0000-0000-000000000003', -10.00, null)
  ) as v(comprobante, orden, cantidad, subtotal, lista, pct, costo)
  join dominio.depositos d on d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto;


-- (Mutación: quitar `l.organizacion_id = v_org` o `ls.organizacion_id = v_org` de la función no hace fallar nada: son defensa en profundidad, redundantes con
-- `nivel_ventas_en_empresa(v.empresa_id)` y con la unicidad del id de la lista; ninguna prueba puede aislarlas. Sí se verificó que `vcc > 0` mutado falla.)
-- Otra organización con SUS PROPIAS ventas (si no, «otra organización no ve nada» no prueba el filtro por organización).
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 10, 'Cliente Dos', 'minorista');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Parlante', 'PAR-1', 'ARS', 1000);
insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('a2000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administracion');
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva)
values
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'c2000000-0000-0000-0000-000000000001', 'factura', '0001-00000001', '2026-10-05', 'confirmada', 200, 242);
insert into dominio.comprobantes_venta_lineas
  (organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, escala, deposito_id, subtotal_sin_iva, iva,
   lista_precio_id, lista_ajuste_pct, costo_unitario)
select '22222222-2222-2222-2222-222222222222'::uuid, 'f2000000-0000-0000-0000-000000000001'::uuid, 1, 'b2000000-0000-0000-0000-000000000001'::uuid, 'Parlante',
       1, 200, 'x1', d.id, 200, 0, 'a2000000-0000-0000-0000-0000000000a1'::uuid, -5.00, 50.00
  from dominio.depositos d where d.organizacion_id = '22222222-2222-2222-2222-222222222222' and d.por_defecto;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Tienda Uno sola (administración): Revendedores (F1 + F2 - nota) y la fila sin lista.
select pg_temp.como('a1000000-0000-0000-0000-000000000001');
select results_eq(
  $$select lista_nombre, ventas_con_costo, costo, margen, margen_pct, lineas_sin_costo, ventas_sin_costo
      from public.margen_por_lista_precios('2026-10-01', '2026-10-31')$$,
  $$values ('Revendedores'::text, 800.00::numeric, 600.00::numeric, 200.00::numeric, 25.00::numeric, 1::bigint, 100.00::numeric),
           ('Sin costo guardado'::text, 0.00::numeric, 0.00::numeric, 0.00::numeric, null::numeric, 1::bigint, 300.00::numeric),
           (null::text, 500.00::numeric, 200.00::numeric, 300.00::numeric, 60.00::numeric, 0::bigint, 0.00::numeric)$$,
  'margen por lista con el costo guardado (la nota resta, la línea sin costo va aparte), fila sin lista al final; sin borradores, otras tiendas ni otro período');
select is((select count(*)::int from public.margen_por_lista_precios('2026-10-01', '2026-10-31') where lista_id is null), 1, 'la fila sin lista tiene lista_id nulo');
select is((select count(*)::int from public.margen_por_lista_precios('2026-10-01', '2026-10-31', 'e1000000-0000-0000-0000-000000000002')), 0,
  'una tienda fuera de su alcance devuelve cero filas');
select is((select costo from public.margen_por_lista_precios('2026-09-30', '2026-09-30') where lista_nombre = 'Revendedores'), 300.00::numeric,
  'el período es inclusivo (solo el 30/09)');
select is((select count(*)::int from public.margen_por_lista_precios('2026-10-06', '2026-10-14')), 0, 'sin ventas en el período, cero filas');

-- Las dos tiendas (administración): Recargo primero por ventas.
select pg_temp.como('a1000000-0000-0000-0000-000000000002');
select results_eq(
  $$select lista_nombre, margen, margen_pct from public.margen_por_lista_precios('2026-10-01', '2026-10-31')$$,
  $$values ('Recargo'::text, 500.00::numeric, 20.00::numeric),
           ('Revendedores'::text, 200.00::numeric, 25.00::numeric),
           ('Sin costo guardado'::text, 0.00::numeric, null::numeric),
           (null::text, 300.00::numeric, 60.00::numeric)$$,
  'con las dos tiendas se suma Recargo y las listas se ordenan por ventas');
select is((select count(*)::int from public.margen_por_lista_precios('2026-10-01', '2026-10-31', 'e1000000-0000-0000-0000-000000000002')), 1,
  'filtrando por Tienda Dos: solo Recargo');

-- Validaciones
select throws_ok($$select * from public.margen_por_lista_precios(null, '2026-10-31')$$, '22023', 'Indicá las fechas Desde y Hasta.', 'falta Desde');
select throws_ok($$select * from public.margen_por_lista_precios('2026-10-31', '2026-10-01')$$, '22023', 'Hasta no puede ser anterior a Desde.', 'Hasta anterior a Desde');
select throws_ok($$select * from public.margen_por_lista_precios('2021-10-01', '2026-10-02')$$, '22023', 'El rango máximo es de 5 años.', 'cinco años y un día');

select throws_ok($$select * from public.margen_por_lista_precios('5874897-12-31'::date, '5874897-12-31'::date)$$, '22023', 'Las fechas están fuera del rango admitido.',
  'una fecha en el límite del tipo date no desborda con 22008: da 22023');
select throws_ok($$select * from public.margen_por_lista_precios('0001-01-01'::date, '5874897-12-31'::date)$$, '22023', null, 'un rango enorme se rechaza con 22023');

-- Permisos: el costo es de Rentabilidad
select pg_temp.como('a1000000-0000-0000-0000-000000000004');
select throws_ok($$select * from public.margen_por_lista_precios('2026-10-01', '2026-10-31')$$, '42501', 'Sin permiso para ver el margen por lista de precios.',
  'con Ventas pero sin Rentabilidad no hay margen');
select lives_ok($$select * from public.ventas_por_lista_precios('2026-10-01', '2026-10-31')$$, 'ese mismo rol sí ve las ventas por lista (sin costo)');
select pg_temp.como('a1000000-0000-0000-0000-000000000003');
select throws_ok($$select * from public.margen_por_lista_precios('2026-10-01', '2026-10-31')$$, '42501', 'Sin permiso para ver el margen por lista de precios.',
  'sin Ventas tampoco');

select pg_temp.como('a2000000-0000-0000-0000-000000000001');
select results_eq(
  $$select lista_nombre, ventas_con_costo, costo, margen from public.margen_por_lista_precios('2026-10-01', '2026-10-31')$$,
  $$values ('Lista Dos'::text, 200.00::numeric, 50.00::numeric, 150.00::numeric)$$,
  'otra organización ve solo lo suyo (una fila) y nada de la primera');

reset role;
select set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
set local role anon;
select throws_ok($$select * from public.margen_por_lista_precios('2026-10-01', '2026-10-31')$$, '42501', null, 'anon no ejecuta');

select * from finish();
rollback;
