-- MSF-1106 · F-STK-19: árbol de categorías del stock y listados por rama (`stock_resumen_categorias`, `listar_stock`,
-- `listar_movimientos_resumen`, `listar_mas_vendidos_categoria`, `listar_toma_inventario`).
-- Cubre CA-STK-19-1/-3/-4: sumas por rama, «Sin categoría», visibilidad por tienda y con «Todas», `fuera_de_tienda`,
-- aislamiento entre organizaciones, valores inválidos y `anon` cerrado. El fixture se arma como postgres; las verificaciones
-- corren como `authenticated` (request.jwt.claims, igual que PostgREST).
begin;

select plan(57);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('d1060000-0000-0000-0000-000000000001', 'admin-1106@example.com'),
  ('d1060000-0000-0000-0000-000000000002', 'sin-stock-1106@example.com'),
  ('d2060000-0000-0000-0000-000000000001', 'admin-dos-1106@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('d1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('d2060000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'stock', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno'),
  ('e1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda Dos'),
  ('e2060000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Empresa de otra organización');

insert into dominio.categorias (id, organizacion_id, nombre, padre_id, posicion) values
  ('c1060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Raíz', null, 1),
  ('c1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Hija', 'c1060000-0000-0000-0000-000000000001', 1),
  ('c1060000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Nieta', 'c1060000-0000-0000-0000-000000000002', 1),
  ('c1060000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Otra', null, 2),
  ('c2060000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Raíz ajena', null, 1);
-- En Tienda Dos la categoría «Hija» (y por lo tanto «Nieta») no se usa.
insert into dominio.categorias_tienda (empresa_id, categoria_id, organizacion_id, visible) values
  ('e1060000-0000-0000-0000-000000000002', 'c1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', false);

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, categoria_id) values
  ('a1060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'P1 en raíz', 'P-1', 'ARS', 10, 'c1060000-0000-0000-0000-000000000001'),
  ('a1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'P2 en hija', 'P-2', 'ARS', 10, 'c1060000-0000-0000-0000-000000000002'),
  ('a1060000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'P3 en nieta', 'P-3', 'ARS', 10, 'c1060000-0000-0000-0000-000000000003'),
  ('a1060000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'P4 sin categoría', 'P-4', 'ARS', 10, null),
  ('a1060000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'P5 en otra', 'P_5%', 'ARS', 10, 'c1060000-0000-0000-0000-000000000004'),
  ('a2060000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'P6 de otra organización', 'P-6', 'ARS', 10, 'c2060000-0000-0000-0000-000000000001');
-- Las existencias nacen con el producto: se ajustan las cifras. Mínimo 5.
update dominio.existencias set minimo = 5 where organizacion_id = '11111111-1111-1111-1111-111111111111';
update dominio.existencias set cantidad = 10, reservado = 2 where producto_id = 'a1060000-0000-0000-0000-000000000001'; -- disponible 8
update dominio.existencias set cantidad = 4 where producto_id = 'a1060000-0000-0000-0000-000000000002';                   -- stock bajo
update dominio.existencias set cantidad = 0 where producto_id = 'a1060000-0000-0000-0000-000000000003';                   -- sin stock
update dominio.existencias set cantidad = 20 where producto_id = 'a1060000-0000-0000-0000-000000000004';                  -- disponible
update dominio.existencias set cantidad = 3, reservado = 3 where producto_id = 'a1060000-0000-0000-0000-000000000005';   -- disponible 0
update dominio.existencias set cantidad = 99 where producto_id = 'a2060000-0000-0000-0000-000000000001';

insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id)
select p.id, 'e1060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'
  from dominio.productos p where p.organizacion_id = '11111111-1111-1111-1111-111111111111';
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('a1060000-0000-0000-0000-000000000001', 'e1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('a1060000-0000-0000-0000-000000000002', 'e1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('a1060000-0000-0000-0000-000000000003', 'e1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('a1060000-0000-0000-0000-000000000005', 'e1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select pg_temp.como('d1060000-0000-0000-0000-000000000001');

-- ============================================================================
-- «Todas»: sumas por rama (CA-STK-19-1, -3)
-- ============================================================================
select is(
  (select productos || '|' || stock || '|' || reservado || '|' || disponible || '|' || a_reponer
     from public.stock_resumen_categorias() where categoria_id = 'c1060000-0000-0000-0000-000000000001'),
  '3|14|2|12|2', 'la raíz suma toda su rama: productos, stock, reservado, disponible y a reponer'
);
select is(
  (select productos || '|' || stock || '|' || a_reponer
     from public.stock_resumen_categorias() where categoria_id = 'c1060000-0000-0000-0000-000000000002'),
  '2|4|2', 'la hija suma su propia rama (hija + nieta)'
);
select is(
  (select productos || '|' || stock || '|' || a_reponer
     from public.stock_resumen_categorias() where categoria_id = 'c1060000-0000-0000-0000-000000000003'),
  '1|0|1', 'la nieta suma solo sus productos'
);
select is(
  (select productos || '|' || stock || '|' || reservado || '|' || disponible || '|' || a_reponer
     from public.stock_resumen_categorias() where categoria_id = 'c1060000-0000-0000-0000-000000000004'),
  '1|3|3|0|1', 'una categoría sin subcategorías suma sus productos; lo reservado deja disponible 0 (sin stock)'
);
select is(
  (select productos || '|' || stock from public.stock_resumen_categorias() where categoria_id is null),
  '1|20', '«Sin categoría» es una rama más'
);
select is(
  (select nivel::text from public.stock_resumen_categorias() where categoria_id = 'c1060000-0000-0000-0000-000000000003'),
  '3', 'el nivel de la nieta es 3'
);
select is(
  (select max(fuera_de_tienda) from public.stock_resumen_categorias()),
  0::bigint, 'con «Todas» no hay productos fuera de la tienda'
);
select is(
  (select count(*)::int from public.stock_resumen_categorias() where categoria_id = 'c2060000-0000-0000-0000-000000000001'),
  0, 'la categoría de otra organización no aparece'
);
select is(
  (select sum(productos)::int from public.stock_resumen_categorias() where padre_id is null),
  5, 'la suma de las raíces y «Sin categoría» es el total de productos de la organización (CA-STK-19-3)'
);
select is(
  (select vendidas from public.stock_resumen_categorias() where categoria_id = 'c1060000-0000-0000-0000-000000000001'),
  null::bigint, 'sin período no hay unidades vendidas'
);
select is(
  (select vendidas from public.stock_resumen_categorias(null, null, null, 'todos', date '2026-10-01', date '2026-10-31')
    where categoria_id = 'c1060000-0000-0000-0000-000000000001'),
  0::bigint, 'con período las vendidas son 0 si no hubo ventas'
);

-- ============================================================================
-- Una tienda (CA-STK-19-4): categorías visibles y productos fuera
-- ============================================================================
select is(
  (select count(*)::int from public.stock_resumen_categorias('e1060000-0000-0000-0000-000000000002')
    where categoria_id in ('c1060000-0000-0000-0000-000000000002', 'c1060000-0000-0000-0000-000000000003')),
  0, 'la tienda que no usa «Hija» no ve ni «Hija» ni «Nieta»'
);
select is(
  (select productos || '|' || stock from public.stock_resumen_categorias('e1060000-0000-0000-0000-000000000002')
    where categoria_id = 'c1060000-0000-0000-0000-000000000001'),
  '1|10', 'la raíz de esa tienda suma solo los productos de rama visible'
);
select is(
  (select max(fuera_de_tienda) from public.stock_resumen_categorias('e1060000-0000-0000-0000-000000000002')),
  2::bigint, 'avisa cuántos productos de la tienda quedan fuera (P2 y P3)'
);
select is(
  (select productos from public.stock_resumen_categorias('e1060000-0000-0000-0000-000000000002') where categoria_id is null),
  0::bigint, '«Sin categoría» solo cuenta los productos de la tienda'
);
select is(
  (select productos from public.stock_resumen_categorias('e1060000-0000-0000-0000-000000000001') where categoria_id = 'c1060000-0000-0000-0000-000000000001'),
  3::bigint, 'la tienda que usa todo ve la rama completa'
);

-- Búsqueda (con comodines escapados) y estado
select is(
  (select sum(productos)::int from public.stock_resumen_categorias(null, null, 'P_5%')), 1,
  'la búsqueda trata % y _ como texto: «P_5%» encuentra solo el SKU literal'
);
select is(
  (select sum(productos)::int from public.stock_resumen_categorias(null, null, null, 'alertas') where padre_id is null), 3,
  'el estado «alertas» deja los productos sin stock o con stock bajo'
);

-- ============================================================================
-- Listados por rama
-- ============================================================================
select is(
  (select count(*)::int from public.listar_stock(null, null, null, 'todos', 'c1060000-0000-0000-0000-000000000002', false, 0, 25)), 2,
  'listar_stock de una categoría trae toda su rama'
);
select is(
  (select count(*)::int from public.listar_stock(null, null, null, 'todos', null, true, 0, 25)), 1,
  'listar_stock con «Sin categoría» trae los productos sin categoría'
);
select is(
  (select max(total_filas) from public.listar_stock(null, null, null, 'todos', null, false, 0, 2)), 5::bigint,
  'el total no depende de la tanda'
);
select is(
  (select count(*)::int from public.listar_stock(null, null, null, 'todos', null, false, 0, 2)), 2,
  'la tanda respeta el límite'
);
select is(
  (select ml_cuentas::text || '|' || coalesce(ml_total::text, 'nulo') from public.listar_stock(null, null, null, 'todos', null, true, 0, 25)),
  '[]|nulo', 'Mercado Libre queda preparado sin datos'
);
select is(
  (select count(*)::int from public.listar_movimientos_resumen(null, null, null, 'todos', 'c1060000-0000-0000-0000-000000000001', false, null, null, 0, 25)), 3,
  'listar_movimientos_resumen filtra por rama'
);
select is(
  (select count(*)::int from public.listar_toma_inventario(null, (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto),
     null, 'c1060000-0000-0000-0000-000000000004', false, 0, 50)), 1,
  'listar_toma_inventario filtra por rama y depósito'
);
select is(
  (select count(*)::int from public.listar_mas_vendidos_categoria(null, date '2026-10-01', date '2026-10-31', null, false, 0, 25)), 0,
  'más vendidos por categoría sin ventas devuelve cero filas'
);

-- Solo directos, nombre de categoría y tienda en la lista (tabla en árbol)
select is(
  (select string_agg(sku, ',') from public.listar_stock(p_categoria => 'c1060000-0000-0000-0000-000000000001', p_solo_directos => true)),
  'P-1', 'solo directos no repite los productos de las subcategorías'
);
select is(
  (select categoria from public.listar_stock(p_categoria => 'c1060000-0000-0000-0000-000000000002', p_solo_directos => true)),
  'Hija', 'cada fila trae el nombre de su categoría'
);
select is(
  (select max(total_filas) from public.listar_stock('e1060000-0000-0000-0000-000000000002')), 2::bigint,
  'con una tienda, la lista deja afuera los productos de categorías que no usa'
);
select is(
  (select count(*)::int from public.listar_toma_inventario(null, (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto))),
  5, 'la toma lista todos los productos sin exigir categoría'
);
select is(
  (select count(*)::int from public.listar_movimientos_resumen(p_producto => 'a1060000-0000-0000-0000-000000000001')), 1,
  'el resumen de movimientos se puede acotar a un producto'
);
select is(
  (select sum(productos)::int from public.stock_resumen_categorias(p_periodo_desde => date '2026-10-01', p_periodo_hasta => date '2026-10-31', p_solo_vendidos => true)),
  0, 'con solo vendidos y sin ventas, el árbol no cuenta productos'
);

-- ============================================================================
-- Valores inválidos y aislamiento
-- ============================================================================
select throws_ok($$select * from public.stock_resumen_categorias(null, null, null, 'inventado')$$, '22023', null, 'un estado fuera de la lista cerrada se rechaza');
select throws_ok($$select * from public.stock_resumen_categorias(null, null, null, 'todos', date '2026-10-01', null)$$, '22023', null, 'un período incompleto se rechaza');
select throws_ok($$select * from public.stock_resumen_categorias(null, null, null, 'todos', date '2026-10-31', date '2026-10-01')$$, '22023', null, 'un período invertido se rechaza');
select throws_ok($$select * from public.stock_resumen_categorias(null, null, null, 'todos', date '2020-01-01', date '2026-10-01')$$, '22023', null, 'un período de más de 5 años se rechaza');
select throws_ok($$select * from public.stock_resumen_categorias(null, null, repeat('x', 101))$$, '22023', null, 'una búsqueda de más de 100 caracteres se rechaza');
select throws_ok($$select * from public.stock_resumen_categorias('e2060000-0000-0000-0000-000000000001')$$, '42501', null, 'la tienda de otra organización se rechaza');
select throws_ok($$select * from public.listar_stock(null, 'de000000-0000-0000-0000-000000000000')$$, '42501', null, 'un depósito inexistente o ajeno se rechaza');
select throws_ok($$select * from public.listar_stock(null, null, null, 'todos', 'c2060000-0000-0000-0000-000000000001', false, 0, 25)$$, '42501', null, 'la categoría de otra organización se rechaza');
select throws_ok($$select * from public.listar_stock(null, null, null, 'todos', null, false, 0, 201)$$, '22023', null, 'el límite máximo es 200');

select pg_temp.como('d1060000-0000-0000-0000-000000000002');
select throws_ok($$select * from public.stock_resumen_categorias()$$, '42501', null, 'sin la sección Stock no se ve el árbol');

select pg_temp.como('d2060000-0000-0000-0000-000000000001');
select is(
  (select sum(productos)::int from public.stock_resumen_categorias()), 1,
  'otra organización solo ve sus propios productos'
);

-- anon
reset role;
select is(
  has_function_privilege('anon', 'public.stock_resumen_categorias(uuid, uuid, text, text, date, date, boolean, boolean, uuid)', 'execute')
  or has_function_privilege('anon', 'public.listar_stock(uuid, uuid, text, text, uuid, boolean, integer, integer, boolean)', 'execute')
  or has_function_privilege('anon', 'public.listar_toma_inventario(uuid, uuid, text, uuid, boolean, integer, integer, boolean)', 'execute'),
  false, 'anon no ejecuta ninguna de las RPC nuevas'
);

-- Productos inactivos: la Toma de inventario cuenta solo activos (p_solo_activos); el resto de las pantallas los cuenta.
reset role;
update dominio.productos set activo = false where id = 'a1060000-0000-0000-0000-000000000003';
select pg_temp.como('d1060000-0000-0000-0000-000000000001');
select is(
  (select productos::text from public.stock_resumen_categorias(p_solo_activos => true) where categoria_id = 'c1060000-0000-0000-0000-000000000003'),
  '0', 'con solo activos, la nieta con un producto inactivo no lo cuenta'
);
select is(
  (select productos::text from public.stock_resumen_categorias() where categoria_id = 'c1060000-0000-0000-0000-000000000003'),
  '1', 'sin el parámetro, el producto inactivo sigue contando'
);


-- ============================================================================
-- Con ventas: notas de crédito, neto cero, posición global, vendido sin publicar y permiso de ventas por tienda
-- ============================================================================
reset role;
insert into public.roles_organizacion (id, descripcion) values
  ('vendedor', 'Stock y ventas en lectura.'),
  ('depositero', 'Stock en lectura y sin ventas.');
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'vendedor', 'stock', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'vendedor', 'ventas', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'depositero', 'stock', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'depositero', 'ventas', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;
insert into auth.users (id, email) values ('d1060000-0000-0000-0000-000000000003', 'una-tienda-1106@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1060000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'depositero', 'activo');
insert into public.usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1060000-0000-0000-0000-000000000003', 'e1060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'vendedor'),
  ('d1060000-0000-0000-0000-000000000003', 'e1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'depositero');

-- P7 está publicado solo en Tienda Dos, pero se vendió en Tienda Uno.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, categoria_id) values
  ('a1060000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'P7 sin publicar', 'P-7', 'ARS', 10, 'c1060000-0000-0000-0000-000000000004');
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('a1060000-0000-0000-0000-000000000007', 'e1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111');
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('cc060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente', 'minorista');
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, comprobante_origen_id, nc_tipo)
values
  ('f1060000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1060000-0000-0000-0000-000000000001',
   'cc060000-0000-0000-0000-000000000001', 'factura', '0001-00000001', date '2026-10-05', 'confirmada', 100, 121, null, null),
  ('f1060000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1060000-0000-0000-0000-000000000002',
   'cc060000-0000-0000-0000-000000000001', 'factura', '0001-00000002', date '2026-10-06', 'confirmada', 100, 121, null, null),
  ('f1060000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1060000-0000-0000-0000-000000000001',
   'cc060000-0000-0000-0000-000000000001', 'nota_credito', '0001-00000091', date '2026-10-07', 'confirmada', 40, 48,
   'f1060000-0000-0000-0000-000000000001', 'devolucion_productos');
insert into dominio.comprobantes_venta_lineas
  (organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, escala, deposito_id, a_pedido, subtotal_sin_iva, iva)
select '11111111-1111-1111-1111-111111111111', v.comprobante::uuid, v.orden, v.producto::uuid, 'línea', v.cantidad, 10, 'x1', d.id, false, v.cantidad * 10, 0
  from (values
    ('f1060000-0000-0000-0000-000000000001', 1, 'a1060000-0000-0000-0000-000000000001', 5),
    ('f1060000-0000-0000-0000-000000000001', 2, 'a1060000-0000-0000-0000-000000000002', 3),
    ('f1060000-0000-0000-0000-000000000001', 3, 'a1060000-0000-0000-0000-000000000005', 2),
    ('f1060000-0000-0000-0000-000000000001', 4, 'a1060000-0000-0000-0000-000000000007', 4),
    ('f1060000-0000-0000-0000-000000000002', 1, 'a1060000-0000-0000-0000-000000000001', 10),
    ('f1060000-0000-0000-0000-000000000003', 1, 'a1060000-0000-0000-0000-000000000001', 2),
    ('f1060000-0000-0000-0000-000000000003', 2, 'a1060000-0000-0000-0000-000000000005', 2)
  ) as v(comprobante, orden, producto, cantidad)
  join dominio.depositos d on d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto;

select pg_temp.como('d1060000-0000-0000-0000-000000000001');
select results_eq(
  $$select posicion::int, sku, unidades::int, categoria, stock from public.listar_mas_vendidos_categoria(null, date '2026-10-01', date '2026-10-31') order by posicion$$,
  $$values (1, 'P-1', 13, 'Raíz', 10), (2, 'P-7', 4, 'Otra', 0), (3, 'P-2', 3, 'Hija', 4)$$,
  'más vendidos: unidades netas de notas de crédito, sin las de neto cero, con categoría y stock'
);
select is(
  (select posicion::int || '|' || total_filas::int from public.listar_mas_vendidos_categoria(
     null, date '2026-10-01', date '2026-10-31', 'c1060000-0000-0000-0000-000000000002', false, 0, 25, true)),
  '3|1', 'al abrir una categoría la posición sigue siendo la del ranking completo'
);
select results_eq(
  $$select sku, unidades::int from public.listar_mas_vendidos_categoria('e1060000-0000-0000-0000-000000000001', date '2026-10-01', date '2026-10-31') order by posicion$$,
  $$values ('P-7', 4), ('P-1', 3), ('P-2', 3)$$,
  'en la tienda, lo vendido cuenta aunque el producto no esté publicado en ella'
);
select is(
  (select count(*)::int from public.listar_movimientos_resumen('e1060000-0000-0000-0000-000000000001', null, null, 'todos', null, false,
     date '2026-10-01', date '2026-10-31', 0, 25) where sku = 'P-7'),
  0, 'Movimientos no suma lo vendido sin publicar'
);
select results_eq(
  $$select sku, vendidas::int from public.listar_movimientos_resumen('e1060000-0000-0000-0000-000000000001', null, null, 'todos', null, false,
       date '2026-10-01', date '2026-10-31', 0, 25) where sku in ('P-1', 'P-5') order by sku$$,
  $$values ('P-1', 3), ('P-5', 0)$$,
  'Movimientos descuenta las notas de crédito'
);
select is(
  (select productos || '|' || vendidas || '|' || stock from public.stock_resumen_categorias(
     'e1060000-0000-0000-0000-000000000001', null, null, 'todos', date '2026-10-01', date '2026-10-31', false, true)
    where categoria_id = 'c1060000-0000-0000-0000-000000000004'),
  '1|4|0', 'árbol de más vendidos: cuenta el vendido sin publicar y deja afuera el de neto cero'
);
select is(
  (select productos || '|' || vendidas || '|' || stock from public.stock_resumen_categorias(
     'e1060000-0000-0000-0000-000000000001', null, null, 'todos', date '2026-10-01', date '2026-10-31', false, true)
    where categoria_id = 'c1060000-0000-0000-0000-000000000001'),
  '2|6|14', 'árbol de más vendidos: la rama suma vendidas y stock'
);
select is(
  (select productos || '|' || stock from public.stock_resumen_categorias(
     'e1060000-0000-0000-0000-000000000001', null, null, 'todos', date '2026-10-01', date '2026-10-31')
    where categoria_id = 'c1060000-0000-0000-0000-000000000004'),
  '1|3', 'el árbol de Movimientos solo cuenta lo publicado en la tienda'
);
select is(
  (select sum(productos)::int from public.stock_resumen_categorias(p_producto => 'a1060000-0000-0000-0000-000000000001') where padre_id is null),
  1, 'el árbol se puede acotar a un producto'
);
select lives_ok(
  $$select * from public.listar_mas_vendidos_categoria(null, date '2024-01-01', date '2026-10-31')$$,
  'un período de más de 366 días se acepta'
);
select pg_temp.como('d1060000-0000-0000-0000-000000000003');
select is(
  (select unidades::int from public.listar_mas_vendidos_categoria(null, date '2026-10-01', date '2026-10-31') where sku = 'P-1'),
  3, 'no suman las ventas de la tienda sin permiso de ventas'
);

select * from finish();
rollback;
