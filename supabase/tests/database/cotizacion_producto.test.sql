-- F-PRE-18a (MSF-1073, épica MSF-1070): el dólar efectivo de un producto (R1) y sus funciones (`private.cotizacion_producto`,
-- `private.a_pesos_producto`, `private.dolares_proveedores`, `analitica.dolares_proveedores`, `private.neto_precio_propio_producto`).
-- Cubre los casos de R1 (tipo, valor propio, General, proveedor en pesos, sin proveedor, producto en pesos), el General por empresa y un
-- General hipotético, que cambiar un tipo cambia el resultado al instante (R3), y los cuatro perfiles de seguridad: una persona de otra
-- organización, una sesión sin organización (cliente de tienda), `anon` y la vía `definer` sin sesión. Que el resultado no dependa del
-- permiso `cotizacion_dolar` de quien consulta se prueba con el rol de depósito (sin esa sección).
begin;

select plan(54);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'deposito@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com'),
  ('d3000000-0000-0000-0000-000000000001', 'cliente@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'deposito'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno');

-- General de la organización Uno: 1000. La organización Dos: 2000.
insert into dominio.cotizacion_inicial (organizacion_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 1000),
  ('22222222-2222-2222-2222-222222222222', 2000);

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Blue', '20123456786'),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Proveedor Propio', '30701234568'),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Proveedor en pesos', '33555555550'),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Proveedor Ajeno', '30700000040');

insert into dominio.tipos_dolar (id, organizacion_id, nombre, valor) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Blue', 1500),
  ('f2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', 2500);

insert into dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 'tipo', 'f1000000-0000-0000-0000-000000000001', null),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'USD', 'propio', null, 1200),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'ARS', 'general', null, null),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'USD', 'tipo', 'f2000000-0000-0000-0000-000000000001', null);

-- A: USD con el proveedor del tipo Blue · B: USD con valor propio · C: USD con proveedor en pesos · D: USD sin proveedor ·
-- E: ARS con el proveedor del tipo Blue · G: USD de la organización Dos con su tipo.
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, proveedor_id) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Producto A', 'A', 'USD', 10, 'b1000000-0000-0000-0000-000000000001'),
  ('a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Producto B', 'B', 'USD', 10, 'b1000000-0000-0000-0000-000000000002'),
  ('a1000000-0000-0000-0000-00000000000c', '11111111-1111-1111-1111-111111111111', 'Producto C', 'C', 'USD', 10, 'b1000000-0000-0000-0000-000000000003'),
  ('a1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 'Producto D', 'D', 'USD', 10, null),
  ('a1000000-0000-0000-0000-00000000000e', '11111111-1111-1111-1111-111111111111', 'Producto E', 'E', 'ARS', 5000, 'b1000000-0000-0000-0000-000000000001'),
  ('a2000000-0000-0000-0000-00000000000a', '22222222-2222-2222-2222-222222222222', 'Producto G', 'G', 'USD', 10, 'b2000000-0000-0000-0000-000000000001');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Privilegios y definición de las funciones nuevas
-- ============================================================================

select is(
  (select count(*)::int from unnest(array[
      'private.cotizacion_producto(uuid, uuid)', 'private.cotizacion_producto(uuid, uuid, numeric)',
      'private.a_pesos_producto(numeric, text, uuid, uuid)', 'private.dolares_proveedores()'
    ]) f (firma) where has_function_privilege('anon', f.firma, 'execute') or has_function_privilege('public', f.firma, 'execute')),
  0, 'anon y public no ejecutan ninguna función nueva del dólar efectivo'
);
select is(
  (select count(*)::int from unnest(array[
      'private.cotizacion_producto(uuid, uuid)', 'private.cotizacion_producto(uuid, uuid, numeric)',
      'private.a_pesos_producto(numeric, text, uuid, uuid)', 'private.dolares_proveedores()'
    ]) f (firma) where not has_function_privilege('authenticated', f.firma, 'execute')),
  0, 'authenticated ejecuta las funciones que usan las vistas del panel (grant explícito)'
);
select is(
  (select count(*)::int from unnest(array[
      'private.neto_precio_propio_producto(text, numeric, uuid, uuid)', 'analitica.dolares_proveedores()'
    ]) f (firma) where has_function_privilege('anon', f.firma, 'execute') or has_function_privilege('authenticated', f.firma, 'execute')),
  0, 'el neto del precio propio y el envoltorio de analítica no los ejecuta ni anon ni authenticated'
);
select is(
  has_function_privilege('superset_analitica', 'analitica.dolares_proveedores()', 'execute'), true,
  'el rol de Superset ejecuta analitica.dolares_proveedores'
);
select is(
  (select count(*)::int from pg_proc p
     where p.oid in ('private.cotizacion_producto(uuid, uuid)'::regprocedure, 'private.cotizacion_producto(uuid, uuid, numeric)'::regprocedure,
                     'private.dolares_proveedores()'::regprocedure, 'analitica.dolares_proveedores()'::regprocedure)
       and p.prosecdef and p.proconfig @> array['search_path=""']),
  4, 'las funciones que leen las tablas de dólares son SECURITY DEFINER con search_path vacío'
);

-- ============================================================================
-- R1: el dólar efectivo de cada producto (como administrador de la organización Uno)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', null), 1500.0000, 'R1: producto en USD con proveedor en dólares y un tipo: el valor del tipo');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000b', null), 1200.0000, 'R1: con valor propio: el valor propio');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000c', null), 1000.0000, 'R1: proveedor en pesos: el General');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000d', null), 1000.0000, 'R1: sin proveedor: el General');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000e', null), 1000.0000, 'R1: producto en pesos: no usa el dólar del proveedor (queda el General)');

select is(private.a_pesos_producto(10, 'USD', 'a1000000-0000-0000-0000-00000000000a', null), 15000.00, 'a_pesos_producto: USD × el dólar del tipo');
select is(private.a_pesos_producto(10, 'USD', 'a1000000-0000-0000-0000-00000000000b', null), 12000.00, 'a_pesos_producto: USD × el valor propio');
select is(private.a_pesos_producto(10, 'USD', 'a1000000-0000-0000-0000-00000000000c', null), 10000.00, 'a_pesos_producto: proveedor en pesos usa el General');
select is(private.a_pesos_producto(5000, 'ARS', 'a1000000-0000-0000-0000-00000000000e', null), 5000.00, 'a_pesos_producto: un importe en pesos no se convierte');
select is(private.a_pesos_producto(null, 'USD', 'a1000000-0000-0000-0000-00000000000a', null), null, 'a_pesos_producto: sin importe, null');
select is(private.a_pesos_producto(10, 'EUR', 'a1000000-0000-0000-0000-00000000000a', null), null, 'a_pesos_producto: una moneda desconocida no se convierte');

-- General hipotético (vistas previas): solo lo usan los productos cuyo dólar es el General.
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', null, 2000), 1500.0000, 'un General hipotético no cambia a un producto con dólar de proveedor');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000d', null, 2000), 2000::numeric, 'un General hipotético sí cambia a un producto que usa el General');

-- ============================================================================
-- R3: cambiar un tipo cambia el resultado al instante; el General por empresa
-- ============================================================================

reset role;
update dominio.tipos_dolar set valor = 1600 where id = 'f1000000-0000-0000-0000-000000000001';
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', null), 1600.0000, 'R3: al mover el tipo, el producto lo sigue sin reescribir nada');

reset role;
insert into dominio.cotizacion_configuracion (organizacion_id, alcance) values ('11111111-1111-1111-1111-111111111111', 'empresa')
on conflict (organizacion_id) do update set alcance = 'empresa';
insert into dominio.cotizacion_aplicada (organizacion_id, empresa_id, valor) values
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 1100);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001'), 1100.0000, 'con alcance por empresa, el General de la empresa para quien no tiene dólar de proveedor');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001'), 1600.0000, 'y un dólar de proveedor es el mismo en todas las empresas');
select is(private.a_pesos_producto(10, 'USD', 'a1000000-0000-0000-0000-00000000000c', 'e1000000-0000-0000-0000-000000000001'), 11000.00, 'el proveedor en pesos sigue al General de cada empresa');

-- Precio propio de empresa en USD: usa el dólar efectivo del producto.
reset role;
insert into dominio.precios_propios_empresa (producto_id, empresa_id, organizacion_id, moneda, importe) values
  ('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 20),
  ('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'USD', 20);
select is(
  (select neto_ars from private.precio_propio_empresa('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001')),
  32000.00, 'precio propio en USD de un producto con dólar de proveedor: 20 × 1.600'
);
select is(
  (select neto_ars from private.precio_propio_empresa('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001')),
  22000.00, 'precio propio en USD de un producto sin proveedor: 20 × el General de la empresa (1.100)'
);
select is(
  (select neto_ars from private.precio_propio_empresa('a1000000-0000-0000-0000-00000000000d', 'e1000000-0000-0000-0000-000000000001', 3000)),
  60000.00, 'con un General hipotético (vistas previas) el precio propio sin proveedor lo usa'
);
select is(
  (select neto_ars from private.precio_propio_empresa('a1000000-0000-0000-0000-00000000000a', 'e1000000-0000-0000-0000-000000000001', 3000)),
  32000.00, 'y el de un producto con dólar de proveedor no cambia'
);
select is(private.neto_precio_propio_producto('USD', 20, 'a1000000-0000-0000-0000-00000000000b', 'e1000000-0000-0000-0000-000000000001'), 24000.00, 'neto_precio_propio_producto: USD × el valor propio (20 × 1.200)');
select is(private.neto_precio_propio_producto('ARS', 20, 'a1000000-0000-0000-0000-00000000000b', 'e1000000-0000-0000-0000-000000000001'), 20::numeric, 'neto_precio_propio_producto: en pesos tal cual');

-- ============================================================================
-- Las asignaciones como tabla: sin una llamada por fila
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select jsonb_object_agg(proveedor_id, tasa) from private.dolares_proveedores()),
  '{"b1000000-0000-0000-0000-000000000001": 1600.0000, "b1000000-0000-0000-0000-000000000002": 1200.0000}'::jsonb,
  'dolares_proveedores: solo los proveedores en dólares con un tipo o un valor propio, de la organización de la sesión'
);

-- ============================================================================
-- Seguridad: el resultado no depende del permiso de quien consulta
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select ok((select private.nivel_seccion('cotizacion_dolar')) not in ('lectura', 'edicion'), 'el rol de depósito no tiene la sección cotizacion_dolar');
select is((select count(*)::int from dominio.proveedor_moneda_dolar), 0, 'y no lee las asignaciones por la RLS');
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', null), 1600.0000, 'pero el dólar efectivo del producto es el mismo (el precio no depende del rol)');
select is((select count(*)::int from private.dolares_proveedores()), 2, 'dolares_proveedores devuelve las asignaciones de la organización aunque el rol no las lea: el dólar es parte del precio');

-- ============================================================================
-- Otra organización: no ve ni mezcla asignaciones; la tienda no depende de la sesión
-- ============================================================================

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(private.cotizacion_producto('a2000000-0000-0000-0000-00000000000a', null), 2500.0000, 'la organización Dos ve su propio dólar efectivo');
select is(
  (select jsonb_object_agg(proveedor_id, tasa) from private.dolares_proveedores()),
  '{"b2000000-0000-0000-0000-000000000001": 2500.0000}'::jsonb,
  'dolares_proveedores no mezcla organizaciones'
);
select is((select count(*)::int from dominio.proveedor_moneda_dolar where organizacion_id = '11111111-1111-1111-1111-111111111111'), 0, 'la RLS no deja leer las asignaciones de otra organización');
-- La tienda pública calcula con cualquier sesión (una persona de otra organización mirando una tienda ajena): el dólar efectivo sale de la
-- fila del producto, no de la sesión, y un producto inexistente da null igual que cualquier otro que no se pueda calcular.
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', null), 1600.0000, 'con la sesión de otra organización, el dólar efectivo del producto es el suyo (la tienda no se rompe)');
select is(private.a_pesos_producto(10, 'USD', 'a1000000-0000-0000-0000-00000000000a', null), 16000.00, 'y la conversión también');
select is(private.cotizacion_producto('a9999999-0000-0000-0000-000000000000', null), null, 'un producto inexistente da null, sin error que revele nada');
select is(pg_get_function_result('private.cotizacion_producto(uuid,uuid,numeric)'::regprocedure), 'numeric', 'cotizacion_producto devuelve solo un número (sin filas ni mensajes con datos del producto)');
select is(pg_get_function_result('private.cotizacion_producto(uuid,uuid)'::regprocedure), 'numeric', 'la variante de dos argumentos también devuelve solo un número');
select is(
  (select count(*)::int from unnest(array['private.cotizacion_producto(uuid,uuid,numeric)', 'private.cotizacion_producto(uuid,uuid)', 'private.a_pesos_producto(numeric,text,uuid,uuid)']) f
    where has_function_privilege('anon', f, 'EXECUTE')),
  0, 'anon no ejecuta ninguna función del punto único del dólar efectivo'
);
select is(private.cotizacion_producto(null, null), null, 'un producto nulo da null, sin error');

-- ============================================================================
-- Cliente de tienda (sesión sin organización): no ve asignaciones
-- ============================================================================

select pg_temp.como('d3000000-0000-0000-0000-000000000001');
select is((select private.organizacion_id()), null, 'el cliente de tienda no tiene organización de panel');
select is((select count(*)::int from dominio.proveedor_moneda_dolar), 0, 'el cliente no lee las asignaciones');
select is((select count(*)::int from dominio.tipos_dolar), 0, 'ni los tipos de dólar');
select is((select count(*)::int from private.dolares_proveedores()), 0, 'dolares_proveedores no le devuelve filas');

-- ============================================================================
-- anon y la vía definer sin sesión
-- ============================================================================

reset role;
set local role anon;
select throws_ok($$select private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', null)$$, '42501', null, 'anon no ejecuta cotizacion_producto');
select throws_ok($$select private.a_pesos_producto(10, 'USD', 'a1000000-0000-0000-0000-00000000000a', null)$$, '42501', null, 'anon no ejecuta a_pesos_producto');
select throws_ok($$select * from private.dolares_proveedores()$$, '42501', null, 'anon no ejecuta dolares_proveedores');
reset role;

-- Sin sesión (la tienda entra por funciones definer): el precio con el dólar del proveedor, sin depender de ningún permiso.
select is(private.cotizacion_producto('a1000000-0000-0000-0000-00000000000a', null), 1600.0000, 'vía definer sin sesión: el dólar efectivo del producto');
select is((select count(*)::int from private.dolares_proveedores()), 0, 'sin sesión, dolares_proveedores no devuelve filas (el listado es del panel)');
select is((select count(*)::int from analitica.dolares_proveedores()), 3, 'analitica.dolares_proveedores devuelve las asignaciones de todas las organizaciones para Superset');

-- ============================================================================
-- Integridad: ningún tipo o asignación apunta a otra organización (las FK compuestas ya lo exigen)
-- ============================================================================

select is(
  (select count(*)::int from dominio.proveedor_moneda_dolar a
     join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id <> a.organizacion_id),
  0, 'ninguna asignación apunta a un tipo de otra organización'
);

select * from finish();
rollback;
