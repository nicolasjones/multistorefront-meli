-- F-PRE-18a (MSF-1073, épica MSF-1070, FR-008, FR-013, SC-003, D10): `public.confirmar_comprobante` guarda en cada línea el dólar efectivo
-- del producto (el de su proveedor o el General de la empresa) y el costo en pesos con ese dólar, calculados en el servidor. Un
-- comprobante confirmado no cambia al mover el tipo, el valor propio o el General, y ningún camino del cliente puede fijar la cotización.
begin;

select plan(28);

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');
insert into auth.users (id, email) values ('f1000000-0000-0000-0000-000000000002', 'operador@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Empresa Uno');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador');
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, archivado_en) values
  ('c5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente Uno', 'minorista', null);

-- General 1000. Proveedor Blue (USD, tipo Blue 1500), Proveedor Propio (USD, valor propio 1200) y Proveedor en pesos.
insert into dominio.cotizacion_inicial (organizacion_id, valor) values ('11111111-1111-1111-1111-111111111111', 1000);
insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786'),
  ('b5000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Proveedor Propio', '30701234568'),
  ('b5000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor en pesos', '33555555550');
insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1500);
insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio) values
  ('b5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f5000000-0000-0000-0000-000000000001', null),
  ('b5000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'USD', 'propio', null, 1200),
  ('b5000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'ARS', 'general', null, null);

-- A: USD costo 10, tipo Blue · B: USD costo 10, valor propio · C: USD costo 10, proveedor en pesos · D: USD costo 10, sin proveedor ·
-- E: ARS costo 200 con el proveedor Blue.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, activo, proveedor_id) values
  ('b1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Producto A', 'PA', 'USD', 2, true, 'b5000000-0000-0000-0000-000000000001'),
  ('b1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Producto B', 'PB', 'USD', 2, true, 'b5000000-0000-0000-0000-000000000002'),
  ('b1000000-0000-0000-0000-00000000000c', '11111111-1111-1111-1111-111111111111', 'Producto C', 'PC', 'USD', 2, true, 'b5000000-0000-0000-0000-000000000003'),
  ('b1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 'Producto D', 'PD', 'USD', 2, true, null),
  ('b1000000-0000-0000-0000-00000000000e', '11111111-1111-1111-1111-111111111111', 'Producto E', 'PE', 'ARS', 500, true, 'b5000000-0000-0000-0000-000000000001');
insert into dominio.producto_costos (producto_id, organizacion_id, costo) values
  ('b1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 10),
  ('b1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 10),
  ('b1000000-0000-0000-0000-00000000000c', '11111111-1111-1111-1111-111111111111', 10),
  ('b1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 10),
  ('b1000000-0000-0000-0000-00000000000e', '11111111-1111-1111-1111-111111111111', 200);

create temp table datos as
  select (select id from dominio.depositos where organizacion_id = '11111111-1111-1111-1111-111111111111' and por_defecto) as principal;
grant select on datos to public;
insert into dominio.depositos_empresas (deposito_id, empresa_id, organizacion_id)
select (select principal from datos), 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'
on conflict do nothing;
insert into dominio.existencias (producto_id, organizacion_id, cantidad, reservado)
select p, '11111111-1111-1111-1111-111111111111', 50, 0
  from unnest(array['b1000000-0000-0000-0000-00000000000a', 'b1000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-00000000000c',
                    'b1000000-0000-0000-0000-00000000000d', 'b1000000-0000-0000-0000-00000000000e']::uuid[]) p
on conflict (producto_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado;
insert into dominio.existencias_deposito (producto_id, deposito_id, organizacion_id, cantidad, reservado)
select p, (select principal from datos), '11111111-1111-1111-1111-111111111111', 50, 0
  from unnest(array['b1000000-0000-0000-0000-00000000000a', 'b1000000-0000-0000-0000-00000000000b', 'b1000000-0000-0000-0000-00000000000c',
                    'b1000000-0000-0000-0000-00000000000d', 'b1000000-0000-0000-0000-00000000000e']::uuid[]) p
on conflict (producto_id, deposito_id) do update set cantidad = excluded.cantidad, reservado = excluded.reservado;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;

-- Una factura con un producto; `p_extra` suma al renglón claves que el cliente NO debería poder fijar.
create function pg_temp.armar(p_clave text, p_producto uuid, p_extra jsonb default '{}'::jsonb) returns void language plpgsql as $$
declare v_c dominio.comprobantes_venta;
begin
  v_c := public.crear_comprobante('factura', 'a1000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', 'mostrador', current_date);
  insert into comps (clave, id) values (p_clave, v_c.id);
  perform public.guardar_lineas_comprobante(v_c.id, jsonb_build_array(
    jsonb_build_object('producto_id', p_producto, 'cantidad', 1, 'deposito_id', (select principal from datos)) || p_extra), v_c.updated_at);
end $$;
create function pg_temp.id_de(p_clave text) returns uuid language sql as $$ select id from comps where clave = p_clave $$;
create function pg_temp.col_linea(p_clave text, p_columna text) returns numeric language plpgsql security definer as $$
declare v numeric;
begin
  execute format('select %I from dominio.comprobantes_venta_lineas where comprobante_id = $1 order by orden limit 1', p_columna)
    into v using (select id from comps where clave = p_clave);
  return v;
end $$;
grant execute on function pg_temp.id_de(text), pg_temp.col_linea(text, text) to public;

-- ============================================================================
-- Cada línea guarda el dólar efectivo de su producto y el costo en pesos con ese dólar (FR-008)
-- ============================================================================

select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.armar('A', 'b1000000-0000-0000-0000-00000000000a');
select pg_temp.armar('B', 'b1000000-0000-0000-0000-00000000000b');
select pg_temp.armar('C', 'b1000000-0000-0000-0000-00000000000c');
select pg_temp.armar('D', 'b1000000-0000-0000-0000-00000000000d');
select pg_temp.armar('E', 'b1000000-0000-0000-0000-00000000000e');

select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('A')), 'confirma la factura del producto con el tipo Blue');
select is(pg_temp.col_linea('A', 'cotizacion'), 1500.0000, 'la línea guarda el dólar del tipo Blue');
select is(pg_temp.col_linea('A', 'costo_unitario'), 15000.00, 'y el costo en pesos con ese dólar (USD 10 × 1.500)');

select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('B')), 'confirma la factura del producto con valor propio');
select is(pg_temp.col_linea('B', 'cotizacion'), 1200.0000, 'la línea guarda el valor propio del proveedor');
select is(pg_temp.col_linea('B', 'costo_unitario'), 12000.00, 'y el costo con él (USD 10 × 1.200)');

select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('C')), 'confirma la factura del producto de un proveedor en pesos');
select is(pg_temp.col_linea('C', 'cotizacion'), 1000.0000, 'un proveedor en pesos usa el General');
select is(pg_temp.col_linea('C', 'costo_unitario'), 10000.00, 'y el costo con el General (USD 10 × 1.000)');

select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('D')), 'confirma la factura del producto sin proveedor');
select is(pg_temp.col_linea('D', 'cotizacion'), 1000.0000, 'sin proveedor usa el General');
select is(pg_temp.col_linea('D', 'costo_unitario'), 10000.00, 'y el costo con el General');

select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('E')), 'confirma la factura de un producto en pesos');
select is(pg_temp.col_linea('E', 'costo_unitario'), 200.00, 'el costo de un producto en pesos no se convierte');
select is(pg_temp.col_linea('E', 'cotizacion'), 1000.0000, 'y su cotización guardada es la vigente de la empresa (sin dólar de proveedor)');

-- ============================================================================
-- Un comprobante confirmado no cambia al mover cualquier dólar (D10, SC-003)
-- ============================================================================

reset role;
update dominio.tipos_dolar set valor = 1800 where id = 'f5000000-0000-0000-0000-000000000001';
update dominio.proveedor_moneda_dolar set valor_propio = 1300 where proveedor_id = 'b5000000-0000-0000-0000-000000000002';
insert into dominio.cotizacion_aplicada (organizacion_id, empresa_id, valor) values ('11111111-1111-1111-1111-111111111111', null, 1100);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');

select is(pg_temp.col_linea('A', 'cotizacion'), 1500.0000, 'al mover el tipo, la línea ya confirmada conserva su dólar');
select is(pg_temp.col_linea('A', 'costo_unitario'), 15000.00, 'y su costo');
select is(pg_temp.col_linea('B', 'cotizacion'), 1200.0000, 'al mover el valor propio, la línea confirmada conserva el suyo');
select is(pg_temp.col_linea('D', 'cotizacion'), 1000.0000, 'al mover el General, la línea confirmada conserva el suyo');
select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('A')), 'reconfirmar es idempotente');
select is(pg_temp.col_linea('A', 'cotizacion'), 1500.0000, 'y no reescribe la cotización guardada');

-- Una factura nueva sí toma el dólar nuevo.
select pg_temp.armar('A2', 'b1000000-0000-0000-0000-00000000000a');
select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('A2')), 'una factura nueva del mismo producto se confirma');
select is(pg_temp.col_linea('A2', 'cotizacion'), 1800.0000, 'y toma el dólar actual del tipo');

-- ============================================================================
-- Nadie del lado del cliente puede fijar la cotización de la línea (FR-013, D10)
-- ============================================================================

select pg_temp.armar('X', 'b1000000-0000-0000-0000-00000000000a', '{"cotizacion": 7, "costo_unitario": 1}'::jsonb);
select lives_ok(format($$select public.confirmar_comprobante(%L)$$, pg_temp.id_de('X')), 'una línea que trae cotizacion y costo_unitario en el JSON se confirma');
select is(pg_temp.col_linea('X', 'cotizacion'), 1800.0000, 'ignora la cotización enviada por el cliente: la calcula el servidor');
select is(pg_temp.col_linea('X', 'costo_unitario'), 18000.00, 'e ignora el costo enviado por el cliente');
select is(
  (select count(*)::int from information_schema.column_privileges
    where table_schema = 'dominio' and table_name = 'comprobantes_venta_lineas' and column_name in ('cotizacion', 'costo_unitario')
      and grantee in ('authenticated', 'anon') and privilege_type in ('INSERT', 'UPDATE')),
  0, 'authenticated y anon no tienen INSERT ni UPDATE sobre cotizacion ni costo_unitario'
);
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('guardar_lineas_comprobante', 'crear_comprobante') and p.prosrc ~* 'cotizacion'),
  0, 'ni guardar_lineas_comprobante ni crear_comprobante leen una cotizacion del cliente'
);

select * from finish();
rollback;
