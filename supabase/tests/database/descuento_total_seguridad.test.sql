-- F-PRE-23 (MSF-1080, épica MSF-1078, spec descuento-por-total): seguridad del descuento por total.
-- Cubre CA-DT-1 y CA-DT-2 (motor, `obtener_comprobante`, `guardar_lineas_comprobante`), RF-PRE-23-10 y RF-PRE-23-13:
--   · catálogo: ninguna función con un parámetro `p_total_referencia` es ejecutable por un rol de la API; las funciones `private` nuevas y
--     las recreadas (9 argumentos) no tienen `execute` para `anon`, `authenticated` ni `service_role` y tienen `search_path = ''`;
--   · las firmas públicas de líneas, copia, factura y nota de crédito NO ganan parámetros de total, % ni tramo;
--   · el motor de la tienda y lo que sirve el esquema `publico` no devuelven datos del descuento por total;
--   · aislamiento: otra organización y una tienda sin acceso no ven ni guardan comprobantes; `lectura` ve y no guarda; `anon` no ejecuta;
--   · `authenticated` no lee las columnas nuevas de la línea ni directamente.
-- Cada bloque fija la bandera `descuento_total` explícitamente.
begin;

select plan(25);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000002', 'operador-a@example.com'),
  ('f1000000-0000-0000-0000-000000000003', 'consulta-a@example.com'),
  ('f1000000-0000-0000-0000-000000000005', 'operador-b@example.com'),
  ('f2000000-0000-0000-0000-000000000002', 'operador-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('f1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('f1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('f2000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'operador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('f1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f1000000-0000-0000-0000-000000000003', 'a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('f1000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('f2000000-0000-0000-0000-000000000002', 'a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'operador');

insert into dominio.descuento_total_config (empresa_id, organizacion_id, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', true);
insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 1000, 5),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000002', 1000, 5);

insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto uno', 'DS-1', 'ARS', 1000);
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

create function pg_temp.bandera(p_activa boolean) returns void language plpgsql as $$
begin
  reset role;
  update public.banderas_plataforma set activa = p_activa where clave = 'descuento_total';
end $$;

create temp table comps (clave text primary key, id uuid);
grant select, insert, update on comps to public;
create function pg_temp.crear(p_clave text, p_empresa integer) returns void language plpgsql as $$
declare v_c dominio.comprobantes_venta;
begin
  v_c := public.crear_comprobante('presupuesto', ('a1000000-0000-0000-0000-' || lpad(p_empresa::text, 12, '0'))::uuid,
                                  'c5000000-0000-0000-0000-000000000001', 'mostrador', '2027-03-01');
  insert into comps (clave, id) values (p_clave, v_c.id);
end $$;
create function pg_temp.id_de(p_clave text) returns uuid language sql as $$ select id from comps where clave = p_clave $$;
create function pg_temp.upd(p_clave text) returns timestamptz language sql security definer as $$
  select updated_at from dominio.comprobantes_venta where id = (select id from comps where clave = p_clave) $$;
grant execute on function pg_temp.id_de(text), pg_temp.upd(text) to public;

select pg_temp.bandera(true);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select pg_temp.crear('cA', 1);
select public.guardar_lineas_comprobante(pg_temp.id_de('cA'),
  '[{"producto_id": "b1000000-0000-0000-0000-000000000001", "cantidad": 2}]'::jsonb, pg_temp.upd('cA'));
select pg_temp.como('f1000000-0000-0000-0000-000000000005');
select pg_temp.crear('cB', 2);
reset role;

-- ============================================================================
-- Catálogo (CA-DT-1): ninguna función con p_total_referencia es ejecutable por la API
-- ============================================================================

select is((select count(*)::int from pg_proc p
            where 'p_total_referencia' = any (p.proargnames)),
  2, 'solo existen dos funciones con un parámetro p_total_referencia (el motor y su envoltorio)');
select is((select count(*)::int from pg_proc p cross join unnest(array['anon', 'authenticated', 'service_role']) r
            where 'p_total_referencia' = any (p.proargnames) and has_function_privilege(r, p.oid, 'execute')),
  0, 'ninguna función con un parámetro p_total_referencia es ejecutable por anon, authenticated ni service_role');
select is((select count(*)::int from unnest(array[
      'private.descuento_total_activo(uuid)', 'private.tramo_descuento_total(uuid, numeric)', 'private.descuento_total_aplicable(uuid, numeric)',
      'private.total_referencia_comprobante(uuid, uuid[], integer[])', 'private.total_referencia_comprobante(uuid)',
      'private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)',
      'private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)']) f
    cross join unnest(array['anon', 'authenticated', 'service_role']) r
   where has_function_privilege(r, f::regprocedure, 'execute')),
  0, 'las funciones private nuevas y las recreadas no tienen execute para ningún rol de la API (D25, D35)');
select is((select count(*)::int from pg_proc p
            where p.oid = any (array[
      'private.descuento_total_activo(uuid)'::regprocedure, 'private.tramo_descuento_total(uuid, numeric)'::regprocedure,
      'private.descuento_total_aplicable(uuid, numeric)'::regprocedure, 'private.total_referencia_comprobante(uuid, uuid[], integer[])'::regprocedure,
      'private.total_referencia_comprobante(uuid)'::regprocedure,
      'private.precio_linea_venta_calculo(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)'::regprocedure,
      'private.precio_linea_venta(uuid, uuid, text, integer, numeric, timestamptz, boolean, uuid, numeric)'::regprocedure])
              and p.proconfig @> array['search_path=""']),
  7, 'las siete funciones tienen search_path vacío');
select is((select count(*)::int from pg_proc p
            where p.pronamespace = 'private'::regnamespace and p.proname in ('precio_linea_venta', 'precio_linea_venta_calculo')),
  2, 'no quedan sobrecargas viejas del motor (una sola firma por función)');
select is((select count(*)::int from pg_proc p
            where p.pronamespace = 'public'::regnamespace
              and p.proname in ('guardar_lineas_comprobante', 'copiar_presupuesto', 'obtener_comprobante', 'facturar_presupuesto', 'emitir_nota_credito')
              and exists (select 1 from unnest(coalesce(p.proargnames, array[]::text[])) a where a ~ '^p_(total|tramo|pct)')),
  0, 'las firmas públicas de líneas, copia, factura y nota de crédito no ganan parámetros de total, % ni tramo (D23)');
select is((select pg_get_function_arguments(p.oid) from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.proname = 'guardar_lineas_comprobante'),
  'p_id uuid, p_lineas jsonb, p_actualizado_en timestamp with time zone', 'guardar_lineas_comprobante conserva su firma de tres parámetros');
select is((select count(*)::int from pg_proc p
            where p.pronamespace = 'publico'::regnamespace
              and pg_get_function_result(p.oid) ~ 'total_descuento_pct|precio_lista_unitario|total_tramo|total_referencia'),
  0, 'ninguna función del esquema publico devuelve datos del descuento por total');
select is((select count(*)::int from pg_proc p
            where p.proname = 'motor_presupuesto_tienda'
              and pg_get_function_result(p.oid) ~ 'total_descuento_pct|precio_lista_unitario|total_tramo|total_referencia'),
  0, 'el motor del presupuesto de la tienda no devuelve datos del descuento por total (D16)');
select is((select count(*)::int from pg_proc p
            where p.pronamespace = 'public'::regnamespace and p.prosecdef
              and p.proname in ('guardar_lineas_comprobante', 'obtener_comprobante')
              and p.proconfig @> array['search_path=""']),
  2, 'guardar_lineas_comprobante y obtener_comprobante son security definer con search_path vacío');
select is(has_function_privilege('anon', 'public.guardar_lineas_comprobante(uuid, jsonb, timestamptz)', 'execute'), false, 'anon no ejecuta guardar_lineas_comprobante');
select is(has_function_privilege('anon', 'public.obtener_comprobante(uuid)', 'execute'), false, 'anon no ejecuta obtener_comprobante');

-- ============================================================================
-- Columnas de la línea: solo por obtener_comprobante (D34)
-- ============================================================================

select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select throws_ok($$select total_descuento_pct from dominio.comprobantes_venta_lineas$$, '42501', null,
  'authenticated no lee total_descuento_pct directamente');
select throws_ok($$select precio_lista_unitario from dominio.comprobantes_venta_lineas$$, '42501', null,
  'authenticated no lee precio_lista_unitario directamente');
select throws_ok($$select * from private.precio_linea_venta_calculo('b1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 'minorista', 1, 0, now(), true, null, 5000)$$,
  '42501', null, 'authenticated no ejecuta el motor con un total inyectado');
select is((public.obtener_comprobante(pg_temp.id_de('cA')) -> 'lineas' -> 0 ->> 'total_descuento_pct')::numeric, 5::numeric,
  'la lectura sí llega por obtener_comprobante');

-- ============================================================================
-- Aislamiento entre organizaciones, entre tiendas sin acceso y por nivel
-- ============================================================================

select pg_temp.como('f2000000-0000-0000-0000-000000000002');
select throws_ok(format($$select public.obtener_comprobante(%L)$$, pg_temp.id_de('cA')), 'PT404', null,
  'otra organización no lee el comprobante (responde como inexistente)');
select throws_ok(format($$select public.guardar_lineas_comprobante(%L, '[]'::jsonb, now())$$, pg_temp.id_de('cA')), 'PT404', null,
  'otra organización no guarda las líneas (responde como inexistente)');

select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select throws_ok(format($$select public.obtener_comprobante(%L)$$, pg_temp.id_de('cB')), '42501', null,
  'una tienda sin acceso no lee el comprobante');
select throws_ok(format($$select public.guardar_lineas_comprobante(%L, '[]'::jsonb, now())$$, pg_temp.id_de('cB')), '42501', null,
  'una tienda sin acceso no guarda las líneas');

select pg_temp.como('f1000000-0000-0000-0000-000000000003');
select is((public.obtener_comprobante(pg_temp.id_de('cA')) ->> 'total_tramo_pct')::numeric, 5::numeric, 'lectura ve el tramo del comprobante');
select throws_ok(format($$select public.guardar_lineas_comprobante(%L, '[]'::jsonb, now())$$, pg_temp.id_de('cA')), '42501', null,
  'lectura no guarda las líneas');

select pg_temp.como('f1000000-0000-0000-0000-000000000005');
select is((public.obtener_comprobante(pg_temp.id_de('cB')) ->> 'total_referencia_con_iva'), null::text,
  'un comprobante sin líneas de la tienda B no trae total de referencia (no mezcla datos de la tienda A)');

-- Con la bandera apagada el mismo comprobante guardado de nuevo no deja rastro del descuento.
select pg_temp.bandera(false);
select pg_temp.como('f1000000-0000-0000-0000-000000000002');
select public.guardar_lineas_comprobante(pg_temp.id_de('cA'),
  '[{"producto_id": "b1000000-0000-0000-0000-000000000001", "cantidad": 2}]'::jsonb, pg_temp.upd('cA'));
select is((public.obtener_comprobante(pg_temp.id_de('cA')) ->> 'total_tramo_pct'), null::text, 'bandera apagada: obtener_comprobante devuelve el tramo nulo');
select is((public.obtener_comprobante(pg_temp.id_de('cA')) -> 'lineas' -> 0 ->> 'total_descuento_pct'), null::text, 'bandera apagada: la línea no trae marca de total');

select * from finish();
rollback;
