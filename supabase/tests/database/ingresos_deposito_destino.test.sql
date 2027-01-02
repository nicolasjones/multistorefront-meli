-- MSF-1108: el ingreso de mercadería entra al depósito de destino elegido; sin elegirlo, al depósito por defecto; el
-- historial muestra ese depósito, la anulación lo respeta y queda una sola firma cerrada a `anon`.
begin;

select plan(15);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador');

insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno', true);

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit, activo) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786', true);

insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto Uno', 'P-1', 50);

insert into dominio.depositos (id, organizacion_id, nombre, activo) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Local mostrador', true),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Cerrado', false),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Ajeno', true);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

create function pg_temp.ingresar(p_comprobante text, p_cantidad integer, p_clave uuid, p_deposito uuid)
returns dominio.ingresos_mercaderia language sql as $$
  select public.registrar_ingreso_mercaderia(
    'e1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001',
    (now() at time zone 'America/Argentina/Buenos_Aires')::date, p_comprobante,
    jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', p_cantidad)),
    false, p_clave, null, p_deposito);
$$;

create function pg_temp.en_deposito(p_nombre text) returns integer language sql as $$
  select coalesce((select x.cantidad from dominio.existencias_deposito x
                     join dominio.depositos d on d.id = x.deposito_id
                    where x.producto_id = 'a1000000-0000-0000-0000-000000000001' and d.nombre = p_nombre), 0);
$$;

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

select lives_ok(
  $$select pg_temp.ingresar('D-1', 5, '10000000-0000-4000-8000-000000000001', 'b1000000-0000-0000-0000-000000000001')$$,
  'registra en el depósito elegido'
);
select is(pg_temp.en_deposito('Local mostrador'), 5, 'el stock entra al depósito elegido');
select is(pg_temp.en_deposito('Depósito principal'), 0, 'y no al depósito por defecto');

select lives_ok(
  $$select pg_temp.ingresar('D-2', 2, '10000000-0000-4000-8000-000000000002', null)$$,
  'sin depósito también registra'
);
select is(pg_temp.en_deposito('Depósito principal'), 2, 'sin depósito entra al depósito por defecto');

select is(
  (select array_agg(comprobante || ':' || destino order by comprobante) from public.listar_ingresos_mercaderia()),
  array['D-1:Local mostrador', 'D-2:Depósito principal'], 'el historial muestra el destino real de cada ingreso'
);

select lives_ok(
  $$select pg_temp.ingresar('D-1', 5, '10000000-0000-4000-8000-000000000001', 'b1000000-0000-0000-0000-000000000001')$$,
  'un reintento con el mismo depósito devuelve el ingreso'
);
select is(pg_temp.en_deposito('Local mostrador'), 5, 'el reintento no duplica el stock');
select throws_ok(
  $$select pg_temp.ingresar('D-1', 5, '10000000-0000-4000-8000-000000000001', (select id from dominio.depositos where nombre = 'Depósito principal'))$$,
  '23505', null, 'un reintento con otro depósito no se da por bueno'
);

select throws_ok(
  $$select pg_temp.ingresar('D-3', 1, null, 'b1000000-0000-0000-0000-000000000002')$$,
  '22023', null, 'un depósito inactivo se rechaza'
);
select throws_ok(
  $$select pg_temp.ingresar('D-4', 1, null, 'b2000000-0000-0000-0000-000000000001')$$,
  '22023', null, 'un depósito de otra organización se rechaza'
);

select lives_ok(
  $$select public.anular_ingreso_mercaderia((select id from dominio.ingresos_mercaderia where comprobante = 'D-1'), 'Error de carga')$$,
  'se anula el ingreso'
);
select is(pg_temp.en_deposito('Local mostrador'), 0, 'la anulación descuenta del depósito donde entró');

reset role;
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname = 'registrar_ingreso_mercaderia'),
  1, 'queda una sola firma de registrar'
);
select is(
  has_function_privilege('anon', 'public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid)', 'execute'),
  false, 'anon no registra'
);

select * from finish();
rollback;
