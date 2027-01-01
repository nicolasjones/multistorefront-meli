-- MSF-1106 · F-CAT-19 y F-CAT-20: `public.listar_productos_por_categoria` y `public.contar_productos_por_categoria`.
-- Cubre CA-CAT-19-1 (22 unidades y 5 tomadas → 22 / 5 / 17), CA-CAT-19-3 (sin código web), CA-CAT-20-1 (filtro «Stock bajo» y
-- contadores), CA-CAT-20-2 (orden por más vendidos) y los cinco órdenes, la rama completa de una categoría, «Sin categoría»,
-- tienda y «Todas», categoría oculta en una tienda, vendidos 30 días netos de notas de crédito, aislamiento entre organizaciones,
-- valores inválidos, permiso de Stock y `anon` cerrado.
begin;

select plan(45);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('a1000000-0000-0000-0000-000000000002', 'sin-stock@example.com'),
  ('a2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into public.roles_organizacion (id, descripcion) values
  ('vendedor_cat', 'Rol sin acceso a Stock.');
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'vendedor_cat', 'stock', 'ninguno'),
  ('11111111-1111-1111-1111-111111111111', 'vendedor_cat', 'productos', 'lectura')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'vendedor_cat', 'activo'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno'),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda Dos'),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Empresa Ajena');

insert into dominio.categorias (id, organizacion_id, nombre, padre_id) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Raíz', null),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Hija', 'c1000000-0000-0000-0000-000000000001'),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Nieta', 'c1000000-0000-0000-0000-000000000002'),
  ('c1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Solo tienda dos', null),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Raíz ajena', null);

-- La categoría «Solo tienda dos» está oculta en la Tienda Uno.
insert into dominio.categorias_tienda (empresa_id, categoria_id, organizacion_id, visible) values
  ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', false);

insert into dominio.productos (id, organizacion_id, nombre, sku, codigo_web, moneda, precio_lista, categoria_id, activo) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Auricular', 'AUR-1', 'W-1', 'ARS', 1000, 'c1000000-0000-0000-0000-000000000003', true),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Cable', 'CAB-1', null, 'ARS', 1000, 'c1000000-0000-0000-0000-000000000002', true),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Mouse', 'MOU-1', null, 'ARS', 1000, 'c1000000-0000-0000-0000-000000000002', false),
  ('b1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Teclado', 'TEC-1', null, 'ARS', 1000, 'c1000000-0000-0000-0000-000000000001', true),
  ('b1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Silla', 'SIL-1', null, 'ARS', 1000, null, true),
  ('b1000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'Monitor', 'MON-1', null, 'ARS', 1000, 'c1000000-0000-0000-0000-000000000004', true),
  ('b1000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'Alfombra', 'ALF-1', null, 'ARS', 1000, 'c1000000-0000-0000-0000-000000000001', true),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 'AJE-1', null, 'ARS', 1000, 'c2000000-0000-0000-0000-000000000001', true);

-- Todos están en la Tienda Uno salvo el Monitor (solo Tienda Dos); la Alfombra está en las dos.
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('b1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000006', 'e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000007', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('b1000000-0000-0000-0000-000000000007', 'e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('b2000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222');

-- El disparador `productos_crear_existencias` ya crea la fila: se fija cantidad, reservado y mínimo.
update dominio.existencias e
   set cantidad = v.cantidad, reservado = v.reservado, minimo = v.minimo
  from (values
    ('b1000000-0000-0000-0000-000000000001'::uuid, 22, 5, 0),
    ('b1000000-0000-0000-0000-000000000002'::uuid, 3, 0, 5),
    ('b1000000-0000-0000-0000-000000000003'::uuid, 10, 0, 2),
    ('b1000000-0000-0000-0000-000000000004'::uuid, 0, 0, 0),
    ('b1000000-0000-0000-0000-000000000005'::uuid, 8, 0, 0),
    ('b1000000-0000-0000-0000-000000000006'::uuid, 4, 0, 0),
    ('b1000000-0000-0000-0000-000000000007'::uuid, 2, 0, 5)
  ) v(producto_id, cantidad, reservado, minimo)
 where e.producto_id = v.producto_id;

-- Ventas del Auricular: factura de 6 hace 10 días, nota de crédito de 2 hace 5 días (neto 4) y una factura de 100 hace 40 días (fuera).
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c1000000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111', 10, 'Cliente Uno', 'minorista');
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, comprobante_origen_id, nc_tipo)
select v.id::uuid, '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001',
       'c1000000-0000-0000-0000-0000000000a1', v.tipo, v.numero,
       (now() at time zone 'America/Argentina/Buenos_Aires')::date - v.dias, 'confirmada', 1000, 1210,
       case when v.tipo = 'nota_credito' then 'f1000000-0000-0000-0000-000000000001'::uuid end,
       case when v.tipo = 'nota_credito' then 'devolucion_productos' end
  from (values
    ('f1000000-0000-0000-0000-000000000001', 'factura',      '0001-00000001', 10),
    ('f1000000-0000-0000-0000-000000000002', 'nota_credito', '0001-00000002', 5),
    ('f1000000-0000-0000-0000-000000000003', 'factura',      '0001-00000003', 40)
  ) as v(id, tipo, numero, dias);
insert into dominio.comprobantes_venta_lineas
  (organizacion_id, comprobante_id, orden, producto_id, descripcion, cantidad, precio_unitario, escala, deposito_id, a_pedido, subtotal_sin_iva, iva)
select '11111111-1111-1111-1111-111111111111', v.comprobante::uuid, 1, 'b1000000-0000-0000-0000-000000000001', 'Auricular', v.cantidad, 100, 'x1', d.id, false, v.cantidad * 100, 0
  from (values
    ('f1000000-0000-0000-0000-000000000001', 6),
    ('f1000000-0000-0000-0000-000000000002', 2),
    ('f1000000-0000-0000-0000-000000000003', 100)
  ) as v(comprobante, cantidad)
  join dominio.depositos d on d.organizacion_id = '11111111-1111-1111-1111-111111111111' and d.por_defecto;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

select pg_temp.como('a1000000-0000-0000-0000-000000000001');

-- CA-CAT-19-1: 22 unidades y 5 tomadas → 22 / 5 / 17, y la rama completa (Raíz → Hija → Nieta).
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001')),
  5, 'la categoría raíz trae los productos de toda su rama en la tienda');
select is(
  (select stock::text || '/' || tomado::text || '/' || disponible::text
     from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003')),
  '22/5/17', 'CA-CAT-19-1: stock 22, tomado 5 y disponible 17');
select is(
  (select vendidos_30d from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003')),
  4::bigint, 'vendidos 30 días: 6 de la factura menos 2 de la nota de crédito; la venta de hace 40 días no cuenta');
select is(
  (select codigo_web from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003')),
  'W-1', 'devuelve el código web');
select is(
  (select codigo_web from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', false, 'todos', 'Cable')),
  null, 'CA-CAT-19-3: un producto sin código web devuelve nulo');

-- Contadores y filtros (CA-CAT-20-1).
select is(
  (select total::text || '/' || inactivos::text || '/' || stock_bajo::text
     from public.contar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001')),
  '5/1/3', 'contadores de la rama: 5 productos, 1 inactivo y 3 con stock bajo (incluye el sin stock; el inactivo no cuenta)');
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'stock_bajo')),
  3, 'CA-CAT-20-1: el filtro «Stock bajo» trae los 2 con stock bajo y el que no tiene stock');
select is(
  (select string_agg(nombre, ',' order by nombre) from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'stock_bajo')),
  'Alfombra,Cable,Teclado', '«Stock bajo»: Teclado (0 disponibles) está junto a los que bajaron del mínimo');
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'inactivos_stock_bajo')),
  0, '«Inactivos» y «Stock bajo» a la vez: un inactivo no cuenta como stock bajo');
select is(
  (select nombre from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'inactivos')),
  'Mouse', 'el filtro «Inactivos» trae el inactivo');

-- Órdenes.
select is(
  (select nombre from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'vendidos', 'desc') limit 1),
  'Auricular', 'CA-CAT-20-2: por más vendidos va primero el de más ventas');
select is(
  (select nombre from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'stock', 'asc') limit 1),
  'Teclado', 'orden por stock ascendente: primero el de 0');
select is(
  (select nombre from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'stock', 'desc') limit 1),
  'Auricular', 'orden por stock descendente: primero el de 17 disponibles');
-- Con 20 tomadas el Auricular queda en 2 disponibles (22 de stock real): el orden es por disponible y no por stock real.
reset role;
update dominio.existencias set reservado = 20 where producto_id = 'b1000000-0000-0000-0000-000000000001';
select pg_temp.como('a1000000-0000-0000-0000-000000000001');
select is(
  (select string_agg(nombre, ',') from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'stock', 'asc')),
  'Teclado,Alfombra,Auricular,Cable,Mouse', 'orden «Stock»: por disponible ascendente (0, 2, 2, 3, 10)');
reset role;
update dominio.existencias set reservado = 5 where producto_id = 'b1000000-0000-0000-0000-000000000001';
select pg_temp.como('a1000000-0000-0000-0000-000000000001');
select is(
  (select categoria from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000003')),
  'Nieta', 'devuelve el nombre de la categoría propia del producto');
select is(
  (select categoria from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', null, true)),
  null, 'sin categoría devuelve nulo');
select is(
  (select nombre from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'producto', 'asc') limit 1),
  'Alfombra', 'orden por producto ascendente');
select is(
  (select sku from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'sku', 'desc') limit 1),
  'TEC-1', 'orden por SKU descendente');
select is(
  (select nombre from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'estado', 'asc') limit 1),
  'Mouse', 'orden por estado ascendente: primero el inactivo');

-- Búsqueda, paginación, «Sin categoría».
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', 'w-1')),
  1, 'la búsqueda alcanza el código web');
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', null, false, 'todos', '%')),
  0, 'el comodín «%» se escapa y no coincide con todo');
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', false, 'todos', null, 'producto', 'asc', 2, 2)),
  2, 'desde y límite paginan (5 filas: desde 2, 2 filas)');
select is(
  (select nombre from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', null, true)),
  'Silla', '«Sin categoría» trae los productos sin categoría');

-- Tienda y «Todas».
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000004')),
  0, 'una categoría oculta en la tienda no devuelve productos');
select is(
  (select count(*)::int from public.listar_productos_por_categoria('e1000000-0000-0000-0000-000000000002', 'c1000000-0000-0000-0000-000000000004')),
  1, 'la misma categoría visible en la otra tienda devuelve su producto');
select is(
  (select total from public.contar_productos_por_categoria(null, null, false, null)),
  7::bigint, '«Todas» cuenta los productos de las empresas accesibles de la organización (nunca los de otra)');
select is(
  (select count(*)::int from public.listar_productos_por_categoria(null, 'c1000000-0000-0000-0000-000000000004')),
  1, '«Todas»: la categoría visible en alguna tienda accesible aparece');

-- Chips: visibles en la tienda y con productos (propios o de subcategorías). «Solo tienda dos» está oculta en la Tienda Uno.
select is(
  (select string_agg(coalesce(c.nombre, '(sin)'), ',' order by c.nombre nulls last)
     from public.categorias_con_productos('e1000000-0000-0000-0000-000000000001') x left join dominio.categorias c on c.id = x.categoria_id),
  'Hija,Nieta,Raíz,(sin)', 'Tienda Uno: la rama con productos y «Sin categoría»; no la oculta');
select is(
  (select string_agg(coalesce(c.nombre, '(sin)'), ',' order by c.nombre nulls last)
     from public.categorias_con_productos('e1000000-0000-0000-0000-000000000002') x left join dominio.categorias c on c.id = x.categoria_id),
  'Raíz,Solo tienda dos', 'Tienda Dos: solo las que tienen productos suyos (Alfombra y Monitor)');
select is(
  (select count(*)::int from public.categorias_con_productos()),
  5, '«Todas»: la unión de las tiendas accesibles (Raíz, Hija, Nieta, Solo tienda dos y sin categoría)');
reset role;
insert into dominio.categorias_tienda (empresa_id, categoria_id, organizacion_id, visible) values
  ('e1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', false);
select pg_temp.como('a1000000-0000-0000-0000-000000000001');
select is(
  (select string_agg(coalesce(c.nombre, '(sin)'), ',' order by c.nombre nulls last)
     from public.categorias_con_productos('e1000000-0000-0000-0000-000000000001') x left join dominio.categorias c on c.id = x.categoria_id),
  'Raíz,(sin)', 'ocultar una categoría oculta también sus subcategorías');
reset role;
delete from dominio.categorias_tienda where categoria_id = 'c1000000-0000-0000-0000-000000000002';
select pg_temp.como('a1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select * from public.categorias_con_productos('e2000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'chips: una tienda de otra organización se rechaza');

-- Seguridad y valores inválidos.
select throws_ok(
  $$select * from public.listar_productos_por_categoria('e2000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'una tienda de otra organización se rechaza');
select throws_ok(
  $$select * from public.listar_productos_por_categoria(null, 'c2000000-0000-0000-0000-000000000001')$$,
  '42501', null, 'una categoría de otra organización se rechaza');
select throws_ok(
  $$select * from public.listar_productos_por_categoria(null, null, false, 'otro')$$,
  '22023', null, 'filtro inválido');
select throws_ok(
  $$select * from public.listar_productos_por_categoria(null, null, false, 'todos', null, 'precio')$$,
  '22023', null, 'orden inválido');
select throws_ok(
  $$select * from public.listar_productos_por_categoria(null, null, false, 'todos', null, 'producto', 'asc', 0, 201)$$,
  '22023', null, 'límite de más de 200 se rechaza');

select pg_temp.como('a1000000-0000-0000-0000-000000000002');
select throws_ok(
  $$select * from public.listar_productos_por_categoria()$$,
  '42501', null, 'sin acceso a Stock se rechaza');

select pg_temp.como('a2000000-0000-0000-0000-000000000001');
select is(
  (select nombre from public.listar_productos_por_categoria()),
  'Ajeno', 'otra organización solo ve sus productos');

reset role;
select is(
  has_function_privilege('authenticated', 'public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer)', 'execute'),
  true, 'authenticated ejecuta el listado recreado');
select is(
  has_function_privilege('authenticated', 'public.contar_productos_por_categoria(uuid, uuid, boolean, text)', 'execute'),
  true, 'authenticated ejecuta los contadores');
select is(
  has_function_privilege('anon', 'public.listar_productos_por_categoria(uuid, uuid, boolean, text, text, text, text, integer, integer)', 'execute'),
  false, 'anon no ejecuta el listado');
select is(
  has_function_privilege('anon', 'public.contar_productos_por_categoria(uuid, uuid, boolean, text)', 'execute'),
  false, 'anon no ejecuta los contadores');

select is(
  has_function_privilege('anon', 'public.categorias_con_productos(uuid)', 'execute'),
  false, 'anon no ejecuta los chips');
select is(
  has_function_privilege('authenticated', 'public.categorias_con_productos(uuid)', 'execute'),
  true, 'authenticated ejecuta los chips');

select * from finish();
rollback;
