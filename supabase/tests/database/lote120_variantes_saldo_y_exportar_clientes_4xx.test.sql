-- ============================================================================
-- Lote 120 (MSF-599, MSF-654 y MSF-655, decimoséptima ola): tres funciones dejan de contestar HTTP 500.
--   * guardar_variantes_producto: el stock de una variante que cambió mientras editabas pasa de 40001 a PT412 y conserva detail = 'stock';
--   * private.saldo_comprobante: el comprobante inexistente pasa de P0002 a PT404;
--   * exportar_clientes (vía private.exportar_clientes_lote): el cursor de referencia que ya no existe (o es de otra organización)
--     pasa de 40001 a PT412.
-- Cada afirmación comprueba código, mensaje y detail. Se comprueba también el aislamiento entre organizaciones (una organización no ve
-- el producto ni el cursor de la otra), que los dos casos de PT412 de las variantes se distinguen por detail y lo que NO cambia: las
-- exclusiones declaradas (bandera apagada, inconsistencia de facturar_presupuesto, hint precios_cambiaron, invitaciones y verificación
-- de dominio) y los grants.
-- Fixture como postgres; verificaciones como «authenticated» con request.jwt.claims, igual que PostgREST.
-- ============================================================================
begin;

select plan(25);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho');
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Alfa Uno', 'minorista'),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 11, 'Beta Uno', 'minorista'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 10, 'Norte Dos', 'minorista');
insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Remera', '5134a', 20),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto Dos', 'DOS-1', 5);
insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, confirmado_en) values
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000002', '2026-12-01', 'confirmada', 500, 500, now());

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
grant execute on function pg_temp.como(uuid) to public;

-- Ejecuta una sentencia y devuelve «sqlstate|mensaje|detail» (o «sin error»): permite comprobar el detail, que throws_ok no mira.
create function pg_temp.captura(p_sql text) returns text language plpgsql as $$
declare
  e_estado text;
  e_mensaje text;
  e_detalle text;
begin
  execute p_sql;
  return 'sin error';
exception when others then
  get stacked diagnostics e_estado = returned_sqlstate, e_mensaje = message_text, e_detalle = pg_exception_detail;
  return e_estado || '|' || e_mensaje || '|' || coalesce(e_detalle, '');
end $$;
grant execute on function pg_temp.captura(text) to public;

-- ============================================================================
-- guardar_variantes_producto: el stock cambiado responde PT412 con detail = stock
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.guardar_variantes_producto('a1000000-0000-0000-0000-000000000001', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
  '[{"nombre":"Negro","codigo":"5134a-N","activa":true,"stock":0}]'::jsonb)$$, 'fixture: una variante sin stock');

select is(
  pg_temp.captura($$select public.guardar_variantes_producto('a1000000-0000-0000-0000-000000000001', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
    jsonb_build_array(jsonb_build_object('id', (select id from dominio.producto_variantes where producto_id = 'a1000000-0000-0000-0000-000000000001' limit 1),
      'nombre', 'Negro', 'codigo', '5134a-N', 'activa', true, 'stock', 5, 'stock_leido', 3)))$$),
  'PT412|El stock de la variante cambió mientras editabas (ahora hay 0, vos viste 3): recargá la ficha|stock',
  'el stock cambiado responde PT412 con el mismo mensaje y detail = stock');

select throws_ok($$select public.guardar_variantes_producto('a1000000-0000-0000-0000-000000000001', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
  jsonb_build_array(jsonb_build_object('id', (select id from dominio.producto_variantes where producto_id = 'a1000000-0000-0000-0000-000000000001' limit 1),
    'nombre', 'Negro', 'codigo', '5134a-N', 'activa', true, 'stock', 5, 'stock_leido', 3)))$$,
  'PT412', null, 'y el código ya no es el 40001 anterior');

-- El conflicto de edición del producto sigue siendo PT412 y SIN detail: así se distinguen las dos causas.
select is(
  pg_temp.captura($$select public.guardar_variantes_producto('a1000000-0000-0000-0000-000000000001', now() - interval '1 day', '[]'::jsonb)$$),
  'PT412|El producto fue modificado por otra persona|',
  'el producto cambiado responde PT412 sin detail (otra causa que el stock)');

-- Con el stock leído coincidente (0 y 0) no hay conflicto de stock: la guarda no se dispara de más y el conteo se aplica.
select is(
  pg_temp.captura($$select public.guardar_variantes_producto('a1000000-0000-0000-0000-000000000001', (select updated_at from dominio.productos where id = 'a1000000-0000-0000-0000-000000000001'),
    jsonb_build_array(jsonb_build_object('id', (select id from dominio.producto_variantes where producto_id = 'a1000000-0000-0000-0000-000000000001' limit 1),
      'nombre', 'Negro', 'codigo', '5134a-N', 'activa', true, 'stock', 7, 'stock_leido', 0)))$$),
  'sin error', 'con el stock leído coincidente no hay conflicto de stock (el conteo se aplica)');

-- Aislamiento: la otra organización no ve el producto (PT404 antes de llegar al stock; no revela que existe).
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(
  pg_temp.captura($$select public.guardar_variantes_producto('a1000000-0000-0000-0000-000000000001', now(),
    '[{"nombre":"Negro","codigo":"5134a-N","activa":true,"stock":5,"stock_leido":3}]'::jsonb)$$),
  'PT404|El producto no existe|',
  'el producto de otra organización responde PT404 (sin oráculo ni conflicto de stock)');

-- ============================================================================
-- exportar_clientes: el cursor que ya no existe responde PT412
-- ============================================================================
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  pg_temp.captura($$select * from public.exportar_clientes(null, null, false, 'c2000000-0000-0000-0000-000000000001', 10)$$),
  'PT412|El cliente de referencia de la exportación ya no existe: reintentá|',
  'un cursor de otra organización responde PT412 (no se distingue de uno borrado)');
select is(
  pg_temp.captura($$select * from public.exportar_clientes(null, null, false, gen_random_uuid(), 10)$$),
  'PT412|El cliente de referencia de la exportación ya no existe: reintentá|',
  'un cursor inexistente responde PT412 con el mismo mensaje');
select throws_ok($$select * from public.exportar_clientes(null, null, false, 'c2000000-0000-0000-0000-000000000001', 10)$$,
  'PT412', null, 'y el código ya no es el 40001 anterior');
select results_eq($$select nombre from public.exportar_clientes(null, null, false, 'c1000000-0000-0000-0000-000000000001', 10) where nombre <> 'Consumidor final'$$,
  $$values ('Beta Uno'::text)$$, 'un cursor propio y vigente sigue paginando sin error (solo trae lo que viene después)');
select results_eq($$select nombre from public.exportar_clientes() where nombre <> 'Consumidor final' order by nombre$$,
  $$values ('Alfa Uno'::text), ('Beta Uno'::text)$$, 'la primera página no usa cursor y no cambia');

-- ============================================================================
-- private.saldo_comprobante: el comprobante inexistente responde PT404
-- ============================================================================
reset role;
select is(
  pg_temp.captura($$select * from private.saldo_comprobante('99999999-9999-9999-9999-999999999999')$$),
  'PT404|El comprobante no existe|',
  'saldo_comprobante (auxiliar): un comprobante inexistente responde PT404');
select throws_ok($$select * from private.saldo_comprobante('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'El comprobante no existe', 'y el código ya no es P0002');
select results_eq($$select total, cobrado, saldo from private.saldo_comprobante('f1000000-0000-0000-0000-000000000002')$$,
  $$values (500::numeric, 0::numeric, 500::numeric)$$, 'un comprobante existente devuelve su saldo sin error');

-- ============================================================================
-- Lo que NO cambia: las exclusiones declaradas conservan su código y los grants son los de siempre
-- ============================================================================
select ok((select prosrc from pg_proc where oid = 'public.facturar_presupuesto(uuid)'::regprocedure) ~ 'figura como facturado pero no encontramos su factura[^;]*errcode = ''55000''',
  'facturar_presupuesto conserva su 55000 de inconsistencia de datos');
select ok((select prosrc from pg_proc where oid = 'public.confirmar_comprobante(uuid)'::regprocedure) ~ 'errcode = ''40001''',
  'confirmar_comprobante conserva el 40001 con hint precios_cambiaron');
select ok((select prosrc from pg_proc where oid = 'private.lineas_con_promocion_desactualizada(uuid,timestamptz)'::regprocedure) ~ 'errcode = ''40001'', hint = ''precios_cambiaron''',
  'el auxiliar de los precios cambiados conserva 40001 con su hint');
select ok((select prosrc from pg_proc where oid = 'public.guardar_lista_precios(uuid,text,text,numeric,timestamptz)'::regprocedure) ~ 'errcode = ''55000''',
  'la bandera apagada de las listas de precios conserva 55000');
select ok((select prosrc from pg_proc where oid = 'public.aceptar_invitacion()'::regprocedure) ~ 'errcode = ''P0002''',
  'aceptar_invitacion (la consume una Edge Function por código) conserva P0002');
select ok((select prosrc from pg_proc where oid = 'public.registrar_verificacion_dns(uuid,text,text,jsonb,text)'::regprocedure) ~ 'errcode = ''55000''',
  'la verificación de dominio (la consume una Edge Function por código) conserva 55000');
select ok((select prosrc from pg_proc where oid = 'public.iniciar_verificacion_restauracion()'::regprocedure) ~ 'errcode = ''P0002''',
  'iniciar_verificacion_restauracion (la consume Kestra por código) conserva P0002');
select ok((select prosrc from pg_proc where oid = 'public.guardar_variantes_producto(uuid,timestamptz,jsonb)'::regprocedure) !~ 'errcode = ''40001''',
  'guardar_variantes_producto ya no emite 40001');

select is(has_function_privilege('authenticated', 'public.guardar_variantes_producto(uuid,timestamptz,jsonb)', 'execute'), true, 'authenticated sigue ejecutando guardar_variantes_producto');
select is(has_function_privilege('anon', 'public.exportar_clientes(text,text,boolean,uuid,integer,uuid,boolean)', 'execute'), false, 'anon sigue sin ejecutar exportar_clientes');
select is(has_function_privilege('authenticated', 'private.saldo_comprobante(uuid)', 'execute')
       or has_function_privilege('authenticated', 'private.exportar_clientes_lote(text,text,boolean,uuid,integer,uuid,boolean)', 'execute'),
  false, 'los dos auxiliares de private siguen sin ejecutarlos authenticated');

select * from finish();
rollback;
