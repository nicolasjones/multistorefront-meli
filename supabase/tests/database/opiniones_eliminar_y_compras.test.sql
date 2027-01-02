-- MSF-1091 · F-OPI-23 (MSF-1095) · Aprobar con los datos de compra y eliminar (CA-401…CA-406, D10, D11, D12, D15).
--   * `listar_opiniones` trae cliente (nombre, correo, N.º), fotos confirmadas (solo foto_id y orden, sin rutas) y compras del producto.
--   * Compras: facturas no anuladas del mismo cliente y producto; el presupuesto no cuenta; la nota de crédito resta; otro cliente no se mezcla.
--   * `eliminar_opinion`: solo Administrador (42501), otra organización no encuentra nada, bloqueo optimista (PT412), idempotente,
--     borra las fotos por cascada, no devuelve rutas y deja el evento `opinion.eliminada` sin texto.
begin;

select plan(50);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('f6000000-0000-0000-0000-000000000001', 'cli-a@example.com'),
  ('f6000000-0000-0000-0000-000000000002', 'cli-b@example.com'),
  ('f6000000-0000-0000-0000-000000000003', 'admin-uno@example.com'),
  ('f6000000-0000-0000-0000-000000000004', 'miembro-uno@example.com'),
  ('f6000000-0000-0000-0000-000000000005', 'admin-dos@example.com'),
  ('f6000000-0000-0000-0000-000000000006', 'cli-c@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f6000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('f6000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'miembro', 'activo'),
  ('f6000000-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A', true),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda X', true);
insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista, moneda, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Alfa', 'SKU-ALFA', 1000, 'ARS', true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Beta', 'SKU-BETA', 1000, 'ARS', true);
insert into dominio.depositos (id, organizacion_id, nombre, por_defecto) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Central', false);
insert into dominio.clientes (id, organizacion_id, numero, nombre, correo, tipo) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 910, 'Valeria Sánchez', 'v@example.com', 'minorista'),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 911, 'Bruno Díaz', 'b@example.com', 'minorista'),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 912, 'Carla Gómez', 'c@example.com', 'minorista');
insert into clientes_empresas (cliente_id, empresa_id, organizacion_id) values
  ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('c1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('c1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111');
insert into cuentas_cliente (id, organizacion_id, cliente_id, empresa_id, auth_user_id, estado) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000001', 'activa'),
  ('ca000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', 'f6000000-0000-0000-0000-000000000002', 'activa'),
  ('ca000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', 'f6000000-0000-0000-0000-000000000006', 'activa');

-- O1 (Valeria, Alfa, pendiente, con fotos), O2 (Bruno, Alfa, tienda B), O3 (Carla, Alfa, sin compras).
insert into dominio.opiniones_producto (id, organizacion_id, empresa_id, cuenta_cliente_id, producto_id, puntuacion, comentario, estado, creada_en, actualizada_en) values
  ('01000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 5, 'Me encantó, lo recomiendo', 'pendiente', '2027-03-10 10:00+00', '2027-03-10 10:00+00'),
  ('01000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'ca000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 4, 'Cumple lo que promete', 'pendiente', '2027-03-11 10:00+00', '2027-03-11 10:00+00'),
  ('01000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', 3, 'Regular, sin más', 'pendiente', '2027-03-12 10:00+00', '2027-03-12 10:00+00');

-- Fotos de O1: dos confirmadas y una reservada sin confirmar (no debe salir).
insert into dominio.opiniones_fotos (id, opinion_id, organizacion_id, empresa_id, orden, extension, reservada_en, confirmada_en) values
  ('f0000000-0000-0000-0000-000000000001', '01000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 1, 'jpg', now(), now()),
  ('f0000000-0000-0000-0000-000000000002', '01000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 2, 'png', now(), now()),
  ('f0000000-0000-0000-0000-000000000003', '01000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 3, null, now(), null);

-- Comprobantes de Valeria: F-0001 (5 u. de Alfa + 9 u. de Beta, Tienda A, mostrador), F-0002 (3 u., Tienda B, sin canal),
-- F-ANU anulada (10 u.), F-BOR en borrador (20 u.), P-0001 presupuesto (7 u.) y NC-0001 (nota de crédito de 2 u. sobre F-0001).
-- NC-0002 devuelve 12 u. de Beta sobre F-0001 (que tenía 9): el total no baja de cero. Bruno: F-0003 (4 u.).
insert into dominio.comprobantes_venta (id, organizacion_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, empresa_id, canal, confirmado_en, anulado_en) values
  ('e0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'factura', 'F-0001', '2027-01-10', 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000001', 'mostrador', now(), null),
  ('e0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'factura', 'F-0002', '2027-02-01', 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000002', null, now(), null),
  ('e0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'factura', 'F-ANU', '2027-02-05', 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000001', 'mostrador', now(), now()),
  ('e0000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'presupuesto', 'P-0001', '2027-02-06', 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000001', 'mostrador', now(), null),
  ('e0000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000002', 'factura', 'F-0003', '2027-02-07', 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000002', 'tienda_online', now(), null),
  ('e0000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'factura', 'F-BOR', '2027-02-09', 'borrador', 0, 0, 'e1000000-0000-0000-0000-000000000001', 'mostrador', null, null);
insert into dominio.comprobantes_venta (id, organizacion_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, empresa_id, canal, confirmado_en, comprobante_origen_id, nc_tipo) values
  ('e0000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'nota_credito', 'NC-0001', '2027-02-08', 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000001', 'mostrador', now(), 'e0000000-0000-0000-0000-000000000001', 'devolucion_productos'),
  ('e0000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'nota_credito', 'NC-0002', '2027-02-10', 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000001', 'mostrador', now(), 'e0000000-0000-0000-0000-000000000001', 'devolucion_productos');
insert into dominio.comprobantes_venta_lineas
  (organizacion_id, comprobante_id, orden, producto_id, descripcion, codigo, cantidad, precio_unitario, escala, deposito_id, subtotal_sin_iva, iva, costo_unitario)
values
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000001', 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 5, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 5000, 1050, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000001', 2, 'a1000000-0000-0000-0000-000000000002', 'Beta', 'B', 9, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 9000, 1890, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000002', 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 3, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 3000, 630, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000003', 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 10, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 10000, 2100, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000004', 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 7, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 7000, 1470, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000005', 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 2, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 2000, 420, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000006', 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 4, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 4000, 840, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000008', 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 20, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 20000, 4200, 400),
  ('11111111-1111-1111-1111-111111111111', 'e0000000-0000-0000-0000-000000000007', 1, 'a1000000-0000-0000-0000-000000000002', 'Beta', 'B', 12, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 12000, 2520, 400);

-- Diego: 22 facturas de 1 u. de Alfa (el tope de la lista es 20).
insert into dominio.clientes (id, organizacion_id, numero, nombre, correo, tipo) values
  ('c1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 913, 'Diego Mayorista', 'd@example.com', 'mayorista');
insert into dominio.comprobantes_venta (organizacion_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, empresa_id, canal, confirmado_en)
select '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000004', 'factura', 'G-' || lpad(i::text, 4, '0'),
       date '2027-03-01' + i, 'confirmada', 0, 0, 'e1000000-0000-0000-0000-000000000001', 'mostrador', now()
  from generate_series(1, 22) as i;
insert into dominio.comprobantes_venta_lineas
  (organizacion_id, comprobante_id, orden, producto_id, descripcion, codigo, cantidad, precio_unitario, escala, deposito_id, subtotal_sin_iva, iva, costo_unitario)
select '11111111-1111-1111-1111-111111111111', c.id, 1, 'a1000000-0000-0000-0000-000000000001', 'Alfa', 'A', 1, 1000, 'x1', 'd1000000-0000-0000-0000-000000000001', 1000, 210, 400
  from dominio.comprobantes_venta c where c.cliente_id = 'c1000000-0000-0000-0000-000000000004';

update public.banderas_plataforma set activa = true where clave = 'tienda_opiniones';

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create temp table res (k text primary key, v jsonb);
grant all on res to public;

-- Privilegios y catálogo (CA-405, CA-406)
select is(has_function_privilege('anon', 'public.eliminar_opinion(uuid, timestamptz)', 'execute'), false, 'anon no elimina');
select is(has_function_privilege('authenticated', 'public.eliminar_opinion(uuid, timestamptz)', 'execute'), true, 'authenticated ejecuta eliminar_opinion');
select is(
  has_function_privilege('anon', 'private.compras_de_opinion(uuid, uuid, uuid)', 'execute')
  or has_function_privilege('authenticated', 'private.compras_de_opinion(uuid, uuid, uuid)', 'execute'),
  false, 'compras_de_opinion no es ejecutable por la API');
select is((select sensible from public.tipos_evento_actividad where tipo = 'opinion.eliminada'), false, 'opinion.eliminada existe y no es sensible');

-- Solo el Administrador (CA-405)
select pg_temp.como('f6000000-0000-0000-0000-000000000004');
select throws_ok($$select public.listar_opiniones('todas')$$, '42501', null, 'un miembro no lista');
select throws_ok($$select public.eliminar_opinion('01000000-0000-0000-0000-000000000001', '2027-03-10 10:00+00')$$, '42501', null, 'un miembro no elimina');
select pg_temp.como('f6000000-0000-0000-0000-000000000001');
select throws_ok($$select public.eliminar_opinion('01000000-0000-0000-0000-000000000001', '2027-03-10 10:00+00')$$, '42501', null, 'una cuenta web de cliente no elimina');
select pg_temp.como('f6000000-0000-0000-0000-000000000005');
select is(public.eliminar_opinion('01000000-0000-0000-0000-000000000001', '2027-03-10 10:00+00')->>'estado', 'no_encontrada', 'el administrador de otra organización no elimina opiniones ajenas');
select is(jsonb_array_length(public.listar_opiniones('todas')->'filas'), 0, 'ni ve opiniones, fotos ni compras ajenas');
reset role;
select is((select count(*)::int from dominio.opiniones_producto), 3, 'las denegaciones no borraron nada');

-- Datos del cliente, fotos y compras (CA-401, CA-402, CA-403)
select pg_temp.como('f6000000-0000-0000-0000-000000000003');
insert into res select 'o1', f from jsonb_array_elements(public.listar_opiniones('todas')->'filas') f where f->>'id' = '01000000-0000-0000-0000-000000000001';
insert into res select 'o2', f from jsonb_array_elements(public.listar_opiniones('todas')->'filas') f where f->>'id' = '01000000-0000-0000-0000-000000000002';
insert into res select 'o3', f from jsonb_array_elements(public.listar_opiniones('todas')->'filas') f where f->>'id' = '01000000-0000-0000-0000-000000000003';
select is((select v->>'cliente_correo' from res where k = 'o1'), 'v@example.com', 'trae el correo del cliente');
select is((select v->>'cliente_numero' from res where k = 'o1'), '910', 'trae el N.º de cliente');
select is((select v->'compras'->>'unidades' from res where k = 'o1'), '6', 'unidades netas: 5 + 3 de facturas − 2 de la nota de crédito');
select is((select v->'compras'->>'compras' from res where k = 'o1'), '2', 'cuenta dos compras (sin anulada ni presupuesto)');
select is(jsonb_array_length((select v->'compras'->'filas' from res where k = 'o1')), 2, 'una fila por compra');
select is((select v->'compras'->'filas'->0->>'comprobante_numero' from res where k = 'o1'), 'F-0002', 'la más reciente primero');
select is((select v->'compras'->'filas'->0->'canal' from res where k = 'o1'), 'null'::jsonb, 'canal nulo se informa como nulo');
select is((select v->'compras'->'filas'->1->>'canal' from res where k = 'o1'), 'mostrador', 'canal del comprobante');
select is((select v->'compras'->'filas'->1->>'cantidad' from res where k = 'o1'), '5', 'cantidad solo del producto de la opinión (no las 9 de Beta)');
select is((select v->'compras'->'filas'->1->>'comprobante_id' from res where k = 'o1'), 'e0000000-0000-0000-0000-000000000001', 'trae el id del comprobante para el enlace');
select is((select v->'compras'->'filas' @> '[{"comprobante_numero":"F-ANU"}]'::jsonb from res where k = 'o1'), false, 'la factura anulada no cuenta');
select is((select v->'compras'->'filas' @> '[{"comprobante_numero":"P-0001"}]'::jsonb from res where k = 'o1'), false, 'el presupuesto no cuenta');
select is((select v->'compras'->'filas' @> '[{"comprobante_numero":"F-BOR"}]'::jsonb from res where k = 'o1'), false, 'la factura en borrador no es una compra');
select is((select v->'compras'->>'omitidas' from res where k = 'o1'), '0', 'con pocas compras no se omite ninguna');
reset role;
select is(private.compras_de_opinion('11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000002')->>'unidades', '0', 'una nota de crédito mayor que lo comprado no deja el total por debajo de cero');
insert into res select 'tope', private.compras_de_opinion('11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000004', 'a1000000-0000-0000-0000-000000000001');
select is((select jsonb_array_length(v->'filas') from res where k = 'tope'), 20, 'la lista se acota a las 20 compras más recientes');
select is((select v->>'omitidas' from res where k = 'tope'), '2', 'omitidas dice cuántas quedaron fuera');
select is((select v->>'compras' from res where k = 'tope'), '22', 'el total de compras es exacto, no el de la lista');
select is((select v->'filas'->0->>'comprobante_numero' from res where k = 'tope'), 'G-0022', 'la primera fila es la compra más reciente');
select is((select v->>'unidades' from res where k = 'tope'), '22', 'las unidades son exactas, no las de la lista');
select pg_temp.como('f6000000-0000-0000-0000-000000000003');
select is((select v->'compras'->'filas' @> '[{"comprobante_numero":"NC-0001"}]'::jsonb from res where k = 'o1'), false, 'la nota de crédito no se lista (solo resta)');
select is((select v->'compras'->>'unidades' from res where k = 'o2'), '4', 'otro cliente: solo sus propias compras');
select is((select v->'compras'->'filas'->0->>'canal' from res where k = 'o2'), 'tienda_online', 'canal de la tienda online');
select is((select v->'compras' from res where k = 'o3'), '{"unidades":0,"compras":0,"omitidas":0,"filas":[]}'::jsonb, 'sin compras: cero y lista vacía');
select is(jsonb_array_length((select v->'fotos' from res where k = 'o1')), 2, 'solo las fotos confirmadas (la reservada no sale)');
select is((select v->'fotos' @> '[{"foto_id":"f0000000-0000-0000-0000-000000000003"}]'::jsonb from res where k = 'o1'), false, 'la foto reservada no aparece');
select is((select array_agg(k order by k) from jsonb_object_keys((select v->'fotos'->0 from res where k = 'o1')) k), array['foto_id', 'orden'], 'cada foto trae solo foto_id y orden');
select is(jsonb_array_length((select v->'fotos' from res where k = 'o3')), 0, 'sin fotos: lista vacía');
select is(public.listar_opiniones('todas')::text ~ '(opiniones-fotos|\.jpg|\.png|11111111-1111-1111-1111-111111111111/)', false, 'ninguna respuesta lleva rutas de archivos');

-- Eliminar (CA-405, CA-406)
select throws_ok($$select public.eliminar_opinion('01000000-0000-0000-0000-000000000001', '2027-03-01 00:00+00')$$, 'PT412', null, 'fecha vieja: conflicto de edición');
select throws_ok($$select public.eliminar_opinion('01000000-0000-0000-0000-000000000001', null)$$, '22023', null, 'sin fecha esperada: inválido');
reset role;
select is((select count(*)::int from dominio.opiniones_producto where id = '01000000-0000-0000-0000-000000000001'), 1, 'el conflicto no borra la opinión');
select pg_temp.como('f6000000-0000-0000-0000-000000000003');
select is(public.eliminar_opinion('01000000-0000-0000-0000-000000000001', '2027-03-10 10:00+00'), '{"estado":"ok"}'::jsonb, 'elimina y no devuelve rutas');
reset role;
select is((select count(*)::int from dominio.opiniones_producto where id = '01000000-0000-0000-0000-000000000001'), 0, 'la opinión ya no existe');
select is((select count(*)::int from dominio.opiniones_fotos where opinion_id = '01000000-0000-0000-0000-000000000001'), 0, 'las fotos caen por la cascada (también la reservada)');
select pg_temp.como('f6000000-0000-0000-0000-000000000003');
select is(public.eliminar_opinion('01000000-0000-0000-0000-000000000001', '2027-03-10 10:00+00')->>'estado', 'no_encontrada', 'repetir es idempotente');
reset role;
select is((select count(*)::int from public.registro_actividad where tipo = 'opinion.eliminada'), 1, 'un solo evento (repetir no duplica)');
select is((select count(*)::int from public.registro_actividad where tipo = 'opinion.eliminada' and (detalle like '%recomiendo%' or detalle like '%encantó%')), 0, 'el evento no lleva el texto de la opinión');
select alike((select detalle from public.registro_actividad where tipo = 'opinion.eliminada' limit 1), '%5 estrellas sobre «Alfa» eliminada', 'el evento lleva producto y puntuación');
select pg_temp.como('f6000000-0000-0000-0000-000000000003');
select is(public.listar_opiniones('todas')->'contadores'->>'pendientes', '2', 'el contador baja');

select * from finish();
rollback;
