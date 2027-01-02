-- F-STK-20: ingresos de mercadería a nombre de un nombre de compra (CA-STK-20-1…-4): registrar, listar con filtro,
-- detalle, anulación, historial de costos, ingresos anteriores intactos, firmas únicas y `anon` cerrado.
begin;

select plan(26);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('d1000000-0000-0000-0000-000000000003', 'consulta@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'consulta'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');

insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda Uno', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda Dos', true);

insert into dominio.proveedores (id, organizacion_id, razon_social, cuit, activo) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Proveedor Uno', '20123456786', true);

insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Producto Uno', 'P-1', 50),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Producto Dos', 'P-2', 40);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Un ingreso anterior a la épica: a nombre de una empresa, con la firma de siete argumentos.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.registrar_ingreso_mercaderia(
      'e1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', current_date, 'E-1',
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 4, 'costo_unitario_usd', 10)),
      false, '10000000-0000-4000-8000-000000000001')$$,
  'a nombre de una empresa: sigue funcionando como antes'
);
select is(
  (select empresa_id::text || '|' || coalesce(nombre_compra_id::text, 'sin') from dominio.ingresos_mercaderia where comprobante = 'E-1'),
  'e1000000-0000-0000-0000-000000000001|sin', 'el ingreso con empresa conserva su empresa y no tiene nombre'
);

-- A nombre de «Mercado Libre»
select lives_ok(
  format($$select public.registrar_ingreso_mercaderia(
      null, 'f1000000-0000-0000-0000-000000000001', current_date, 'M-1',
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000002', 'cantidad', 6, 'costo_unitario_usd', 7)),
      false, '10000000-0000-4000-8000-000000000002', %L)$$,
    (select id from dominio.nombres_compra where tipo = 'mercado_libre' and organizacion_id = '11111111-1111-1111-1111-111111111111')),
  'a nombre de Mercado Libre: se registra'
);
select is(
  (select (empresa_id is null)::text || '|' || (nombre_compra_id is not null)::text from dominio.ingresos_mercaderia where comprobante = 'M-1'),
  'true|true', 'guarda el nombre y deja la empresa en nulo'
);
select is((select cantidad from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000002'), 6, 'el stock sube igual (el nombre no separa stock)');
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'ingreso.registrado' and empresa_id is null),
  1, 'el evento ingreso.registrado de un nombre lleva empresa nula'
);

-- Validaciones
select throws_ok(
  $$select public.registrar_ingreso_mercaderia(
      null, 'f1000000-0000-0000-0000-000000000001', current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)), false, null, null)$$,
  '22023', null, 'sin empresa ni nombre se rechaza'
);
select throws_ok(
  format($$select public.registrar_ingreso_mercaderia(
      'e1000000-0000-0000-0000-000000000001', 'f1000000-0000-0000-0000-000000000001', current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)), false, null, %L)$$,
    (select id from dominio.nombres_compra where tipo = 'todas' and organizacion_id = '11111111-1111-1111-1111-111111111111')),
  '22023', null, 'empresa y nombre a la vez se rechaza'
);
select throws_ok(
  format($$select public.registrar_ingreso_mercaderia(
      null, 'f1000000-0000-0000-0000-000000000001', current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)), false, null, %L)$$,
    (select id from dominio.nombres_compra where tipo = 'todas' and organizacion_id = '22222222-2222-2222-2222-222222222222')),
  '22023', null, 'un nombre de otra organización se rechaza'
);
select is((select count(*)::int from dominio.ingresos_mercaderia), 2, 'los rechazos no dejan ingresos');

-- Listado, filtro y detalle
select is(
  (select array_agg(a_nombre order by a_nombre) from public.listar_ingresos_mercaderia()),
  array['Mercado Libre', 'Tienda Uno'], 'el historial muestra «a nombre de» de cada ingreso'
);
select is(
  (select count(*)::int from public.listar_ingresos_mercaderia(p_a_nombre => (select id from dominio.nombres_compra where tipo = 'mercado_libre' and organizacion_id = '11111111-1111-1111-1111-111111111111'))),
  1, 'filtrar por un nombre devuelve solo sus ingresos'
);
select is(
  (select count(*)::int from public.listar_ingresos_mercaderia(p_a_nombre => 'e1000000-0000-0000-0000-000000000001')),
  1, 'filtrar por una empresa devuelve solo sus ingresos'
);
select is(
  (select public.detalle_ingreso_mercaderia((select id from dominio.ingresos_mercaderia where comprobante = 'M-1')) ->> 'a_nombre'),
  'Mercado Libre', 'el detalle trae el nombre'
);

-- Historial de costos: el ingreso a nombre de un nombre cuenta
select is(
  (select count(*)::int from public.historial_costos_producto('a1000000-0000-0000-0000-000000000002')),
  1, 'el historial de costos incluye el ingreso a nombre de un nombre'
);

-- Anulación
select lives_ok(
  $$select public.anular_ingreso_mercaderia((select id from dominio.ingresos_mercaderia where comprobante = 'M-1'), 'Error de carga')$$,
  'se anula un ingreso a nombre de un nombre'
);
select is((select cantidad from dominio.existencias where producto_id = 'a1000000-0000-0000-0000-000000000002'), 0, 'la anulación devuelve el stock');
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'ingreso.anulado' and empresa_id is null),
  1, 'el evento ingreso.anulado lleva empresa nula'
);
select is(
  (select count(*)::int from public.historial_costos_producto('a1000000-0000-0000-0000-000000000002')),
  0, 'anulado, sale del historial de costos'
);

-- Permisos y aislamiento
select pg_temp.como('d1000000-0000-0000-0000-000000000003');
select throws_ok(
  format($$select public.registrar_ingreso_mercaderia(null, 'f1000000-0000-0000-0000-000000000001', current_date, null,
      jsonb_build_array(jsonb_build_object('producto_id', 'a1000000-0000-0000-0000-000000000001', 'cantidad', 1)), false, null, %L)$$,
    (select id from dominio.nombres_compra where tipo = 'todas' and organizacion_id = '11111111-1111-1111-1111-111111111111')),
  '42501', null, 'consulta no registra ingresos'
);
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is((select count(*)::int from public.listar_ingresos_mercaderia()), 0, 'otra organización no ve los ingresos');

reset role;
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public' and p.proname in ('registrar_ingreso_mercaderia', 'listar_ingresos_mercaderia')),
  2, 'una sola firma de registrar y de listar (sin sobrecargas ambiguas)'
);
select is(has_function_privilege('anon', 'public.registrar_ingreso_mercaderia(uuid, uuid, date, text, jsonb, boolean, uuid, uuid, uuid, uuid)', 'execute'), false, 'anon no registra');
select is(has_function_privilege('anon', 'public.listar_ingresos_mercaderia(date, date, uuid, uuid, uuid, uuid, integer, integer, uuid)', 'execute'), false, 'anon no lista');
select is(
  (select count(*)::int from information_schema.columns where table_schema = 'dominio' and table_name = 'archivo_ingresos_mercaderia' and column_name in ('empresa_id', 'nombre_compra_id')),
  0, 'el archivo anterior al sistema no depende de empresa ni de nombre'
);
select throws_ok(
  $$insert into dominio.ingresos_mercaderia (organizacion_id, proveedor_id, fecha) values ('11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', current_date)$$,
  '23514', null, 'el check rechaza un ingreso sin empresa ni nombre'
);

select * from finish();
rollback;
