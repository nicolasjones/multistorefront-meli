-- F-PRE-23 (MSF-1080, épica MSF-1078, spec descuento-por-total): la guarda de precios desactualizados reconoce el descuento por total.
-- Cubre CA-PRE-23-10 y RF-PRE-23-9 (D12): `private.lineas_con_promocion_desactualizada` (la que usa `confirmar_comprobante`):
--   · sin cambios devuelve 0; un tramo distinto del guardado responde PT412 (`precios_cambiaron`, detalle `descuento_total`) aun con las banderas
--     de promociones y listas apagadas; un tramo que desaparece también;
--   · bajar el «Descuento máximo» del producto por debajo del % guardado responde PT412 (detalle `descuento_maximo`); subirlo NO;
--   · una factura que nace de un presupuesto (`origen_presupuesto_id`) no se controla; «empresa no encontrada» devuelve 0;
--   · con la bandera apagada no hay chequeo; un borrador guardado antes (snapshot nulo) con un tramo ahora alcanzable recibe PT412 una vez;
--   · sin falsos positivos: con promociones y listas encendidas, una línea que rige por tramo no se marca como «promoción desactualizada».
-- Cada bloque fija la bandera `descuento_total` explícitamente.
begin;

select plan(20);

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');
insert into auth.users (id, email) values ('f1000000-0000-0000-0000-000000000002', 'operador@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador');

insert into dominio.descuento_total_config (empresa_id, organizacion_id, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', true);
insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 100000, 3),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 100000, 8);

-- Productos de lista 50000 con IVA 21 %: 10 (tienda A), 15 (tienda B, para el tope), 16 (tienda A, con promoción de 49000).
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista)
select ('b1000000-0000-0000-0000-' || lpad(n::text, 12, '0'))::uuid, '11111111-1111-1111-1111-111111111111', 'Producto ' || n, 'GD-' || n, 'ARS', 50000
  from generate_series(10, 16) n;
update dominio.productos
   set alicuota_iva_id = (select a.id from dominio.alicuotas_iva a
                           where a.organizacion_id = '11111111-1111-1111-1111-111111111111' and a.nombre = '21 %')
 where organizacion_id = '11111111-1111-1111-1111-111111111111';
insert into dominio.promociones_precio (organizacion_id, empresa_id, producto_id, precio_promocional, desde, hasta) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000016', 49000, now() - interval '1 day', now() + interval '1 day');

insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, descuento) values
  ('c5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente', 'minorista', 0);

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

create function pg_temp.bandera(p_clave text, p_activa boolean) returns void language plpgsql as $$
begin
  reset role;
  update public.banderas_plataforma set activa = p_activa where clave = p_clave;
end $$;

create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;

create function pg_temp.crear(p_clave text, p_tipo text, p_empresa integer) returns void language plpgsql as $$
declare v_c dominio.comprobantes_venta;
begin
  v_c := public.crear_comprobante(p_tipo, ('a1000000-0000-0000-0000-' || lpad(p_empresa::text, 12, '0'))::uuid,
                                  'c5000000-0000-0000-0000-000000000001', 'mostrador', '2027-03-01');
  insert into comps (clave, id) values (p_clave, v_c.id);
end $$;
create function pg_temp.id_de(p_clave text) returns uuid language sql as $$ select id from comps where clave = p_clave $$;
create function pg_temp.upd(p_clave text) returns timestamptz language sql security definer as $$
  select updated_at from dominio.comprobantes_venta where id = (select id from comps where clave = p_clave) $$;
create function pg_temp.guardar(p_clave text, p_n integer, p_cant integer) returns void language plpgsql as $$
begin
  perform public.guardar_lineas_comprobante((select id from comps where clave = p_clave),
    jsonb_build_array(jsonb_build_object('producto_id', 'b1000000-0000-0000-0000-' || lpad(p_n::text, 12, '0'), 'cantidad', p_cant)),
    pg_temp.upd(p_clave));
end $$;
grant execute on function pg_temp.id_de(text), pg_temp.upd(text) to public;

-- «sqlstate:hint:detail» del error que lanza una sentencia; «sin error» si no lanza.
create function pg_temp.err(p_sql text) returns text language plpgsql as $$
declare v_hint text; v_detail text;
begin
  execute p_sql;
  return 'sin error';
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint, v_detail = pg_exception_detail;
  return sqlstate || ':' || coalesce(v_hint, '') || ':' || coalesce(v_detail, '');
end $$;

-- Lo que devuelve la guarda para un comprobante (como el dueño: la función private no la ejecuta ningún rol de la API).
create function pg_temp.guarda(p_clave text) returns text language plpgsql as $$
begin
  reset role;
  return pg_temp.err(format($q$select private.lineas_con_promocion_desactualizada(%L)$q$, pg_temp.id_de(p_clave)));
end $$;

-- Las dos banderas de la guarda apagadas de entrada: el chequeo del total va antes de esas salidas.
select pg_temp.bandera('promociones_precio', false);
select pg_temp.bandera('listas_precios', false);
select pg_temp.bandera('descuento_total', true);

select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.crear('f1', 'factura', 1);
select pg_temp.crear('f2', 'factura', 2);
select pg_temp.crear('f3', 'factura', 1);
select pg_temp.crear('pr', 'presupuesto', 1);
select pg_temp.crear('f4', 'factura', 1);
select pg_temp.guardar('f1', 10, 2);
select pg_temp.guardar('f2', 15, 2);
select pg_temp.guardar('f3', 10, 2);

-- ============================================================================
-- Sin cambios y cambio de tramo (con las banderas de promociones y listas apagadas)
-- ============================================================================

select is(pg_temp.guarda('f1'), 'sin error', 'sin cambios: la guarda no rechaza (con las banderas de promociones y listas apagadas)');
select is((select pg_temp.err($q$select 1$q$)), 'sin error', 'el helper distingue un éxito');

select pg_temp.bandera('descuento_total', true);
update dominio.descuento_total_tramos set descuento_pct = 4
 where empresa_id = 'a1000000-0000-0000-0000-000000000001' and desde = 100000;
select is(pg_temp.guarda('f1'), 'PT412:precios_cambiaron:descuento_total',
  'el % del tramo cambió (3 → 4): PT412 precios_cambiaron con detalle descuento_total, aun con promociones y listas apagadas');

update dominio.descuento_total_tramos set descuento_pct = 3
 where empresa_id = 'a1000000-0000-0000-0000-000000000001' and desde = 100000;
select is(pg_temp.guarda('f1'), 'sin error', 'con el tramo otra vez igual al guardado la guarda vuelve a pasar');

update dominio.descuento_total_tramos set desde = 110000
 where empresa_id = 'a1000000-0000-0000-0000-000000000001' and desde = 100000;
select is(pg_temp.guarda('f1'), 'PT412:precios_cambiaron:descuento_total',
  'el «Compra desde» del tramo cambió (100000 → 110000) aunque el total lo siga alcanzando: PT412');
update dominio.descuento_total_tramos set desde = 100000
 where empresa_id = 'a1000000-0000-0000-0000-000000000001' and desde = 110000;

delete from dominio.descuento_total_tramos where empresa_id = 'a1000000-0000-0000-0000-000000000001';
select is(pg_temp.guarda('f1'), 'PT412:precios_cambiaron:descuento_total',
  'el tramo guardado ya no existe (la tienda quedó sin tramos): PT412');
insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 100000, 3);
select is(pg_temp.guarda('f1'), 'sin error', 'restituido el tramo la guarda pasa');

-- ============================================================================
-- Tope del producto: bajarlo rechaza, subirlo no (D12)
-- ============================================================================

select is(pg_temp.guarda('f2'), 'sin error', 'tienda B (tramo del 8 %) guardada sin cambios: la guarda pasa');
update dominio.productos set descuento_maximo = 5 where id = 'b1000000-0000-0000-0000-000000000015';
select is(pg_temp.guarda('f2'), 'PT412:precios_cambiaron:descuento_maximo',
  'bajar el máximo del producto a 5 % con un 8 % guardado: PT412 con detalle descuento_maximo');
update dominio.productos set descuento_maximo = 20 where id = 'b1000000-0000-0000-0000-000000000015';
select is(pg_temp.guarda('f2'), 'sin error', 'subir el máximo (20 %) no da PT412');
update dominio.productos set descuento_maximo = 8 where id = 'b1000000-0000-0000-0000-000000000015';
select is(pg_temp.guarda('f2'), 'sin error', 'un máximo igual al % guardado tampoco rechaza (solo si el guardado lo supera)');
update dominio.productos set descuento_maximo = null where id = 'b1000000-0000-0000-0000-000000000015';

-- ============================================================================
-- Salidas: origen presupuesto, empresa no encontrada y bandera apagada
-- ============================================================================

reset role;
update dominio.comprobantes_venta set origen_presupuesto_id = (select id from comps where clave = 'pr') where id = (select id from comps where clave = 'f3');
update dominio.descuento_total_tramos set descuento_pct = 4
 where empresa_id = 'a1000000-0000-0000-0000-000000000001' and desde = 100000;
select is(pg_temp.guarda('f3'), 'sin error', 'una factura que nace de un presupuesto no se controla aunque el tramo haya cambiado (sale antes)');
select is(pg_temp.guarda('f1'), 'PT412:precios_cambiaron:descuento_total', 'la que no nace de un presupuesto sí se controla');
select is(pg_temp.err($q$select private.lineas_con_promocion_desactualizada(gen_random_uuid())$q$), 'sin error',
  'comprobante inexistente («empresa no encontrada»): la guarda devuelve 0 y no lanza');
select is((select private.lineas_con_promocion_desactualizada(gen_random_uuid())), 0, 'y ese 0 es el resultado');

select pg_temp.bandera('descuento_total', false);
select is(pg_temp.guarda('f1'), 'sin error', 'con la bandera apagada no hay chequeo aunque el tramo haya cambiado (la bandera manda)');
update dominio.descuento_total_tramos set descuento_pct = 3
 where empresa_id = 'a1000000-0000-0000-0000-000000000001' and desde = 100000;

-- ============================================================================
-- Borrador guardado con la bandera apagada (snapshot nulo) y bandera encendida después
-- ============================================================================

select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.guardar('f4', 10, 2);
select is(pg_temp.guarda('f4'), 'sin error', 'guardado con la bandera apagada y la guarda apagada: 0');
select pg_temp.bandera('descuento_total', true);
select is(pg_temp.guarda('f4'), 'PT412:precios_cambiaron:descuento_total',
  'se enciende la bandera y el borrador (snapshot nulo) ya alcanza un tramo: PT412 una vez, se resuelve re-guardando');
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.guardar('f4', 10, 2);
select is(pg_temp.guarda('f4'), 'sin error', 're-guardar las líneas lo deja al día');

-- ============================================================================
-- Sin falsos positivos con tramo ganador y promociones encendidas (el mismo total llega al motor)
-- ============================================================================

select pg_temp.bandera('promociones_precio', true);
select pg_temp.bandera('listas_precios', true);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.crear('f5', 'factura', 1);
select pg_temp.guardar('f5', 16, 2);
select is(pg_temp.guarda('f5'), 'sin error',
  'una línea que rige por tramo (48500) con una promoción vigente de 49000 no se marca como promoción desactualizada (sin falso positivo)');

select * from finish();
rollback;
