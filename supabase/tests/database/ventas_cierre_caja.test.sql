-- F-VTA-33 (MSF-349, épica MSF-193, spec 20261027-100000-ventas-mejoras, FR-020…FR-026, SC-003):
-- cierre de caja diario.
--
-- Cubre: tablas en `dominio` con RLS y sin escritura directa; el resumen por forma de pago y cuenta;
-- el cierre idempotente; el cobro de una fecha cerrada rechazado (inserción directa, modificación y
-- `registrar_cobro` de MSF-195); reabrir habilita y volver a cerrar rehace el resumen; solo el
-- Administrador cierra y reabre; eventos de actividad; aislamiento por organización y empresa;
-- `anon` sin acceso.
--
-- El fixture corre como postgres (RLS no aplica) y las verificaciones como «authenticated» vía
-- request.jwt.claims, igual que PostgREST.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'mostrador-uno@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'mostrador', 'activo'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'Mundo JC'),
  ('a2000000-0000-0000-0000-00000000000c', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');

-- El mostrador trabaja solo en San Javucho.
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'mostrador');

insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Cliente Uno', 'minorista');

insert into dominio.formas_pago (id, organizacion_id, empresa_id, nombre, tipo, exige_cuenta_cobro, genera_deuda, activo) values
  ('b1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'Efectivo', 'efectivo', false, false, true),
  ('b1000000-0000-0000-0000-00000000000b', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'Transferencia', 'transferencia', true, false, true),
  ('b1000000-0000-0000-0000-00000000000d', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'Efectivo', 'efectivo', false, false, true);

insert into dominio.cuentas_cobro (id, organizacion_id, nombre, titular, banco, activa) values
  ('e1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'Banco Uno', 'Titular Uno', 'Galicia', true);
insert into dominio.cuentas_cobro_empresas (cuenta_id, empresa_id, organizacion_id) values
  ('e1000000-0000-0000-0000-00000000000a', 'a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111');

insert into dominio.comprobantes_venta
  (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva, confirmado_en) values
  ('f1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000001', (current_date - 3), 'confirmada', 5000, 5000, now()),
  ('f1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'c1000000-0000-0000-0000-000000000001', 'factura', '0001-00000002', (current_date - 3), 'confirmada', 5000, 5000, now());

-- Cobros de hoy-3 (fechas relativas al reloj de la base) en San Javucho: efectivo 100 + 200 y transferencia 500 a Banco Uno; y uno
-- de Mundo JC (otra tienda, mismo día). Se insertan como postgres, con la fecha del cobro fija.
insert into dominio.cobros_comprobante
  (organizacion_id, empresa_id, comprobante_id, importe, forma_pago_id, cuenta_cobro_id, origen, registrado_por, registrado_por_nombre, registrado_en)
values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000001', 100, 'b1000000-0000-0000-0000-00000000000a', null, 'manual', 'd1000000-0000-0000-0000-000000000002', 'Mostrador Uno', ((current_date - 3)::text || ' 12:00:00+00')::timestamptz),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000001', 200, 'b1000000-0000-0000-0000-00000000000a', null, 'manual', 'd1000000-0000-0000-0000-000000000002', 'Mostrador Uno', ((current_date - 3)::text || ' 13:00:00+00')::timestamptz),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000001', 500, 'b1000000-0000-0000-0000-00000000000b', 'e1000000-0000-0000-0000-00000000000a', 'manual', 'd1000000-0000-0000-0000-000000000002', 'Mostrador Uno', ((current_date - 3)::text || ' 14:00:00+00')::timestamptz),
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b', 'f1000000-0000-0000-0000-000000000002', 900, 'b1000000-0000-0000-0000-00000000000d', null, 'manual', 'd1000000-0000-0000-0000-000000000001', 'Admin Uno', ((current_date - 3)::text || ' 12:00:00+00')::timestamptz);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- ============================================================================
-- Esquema y RLS (FR-020)
-- ============================================================================

select ok(
  (select count(*) = 2 from pg_class c join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'dominio' and c.relname in ('cierres_caja', 'cierres_caja_detalle') and c.relrowsecurity),
  'cierres_caja y cierres_caja_detalle viven en «dominio» y tienen RLS activada'
);
select is(
  (select count(*)::int from pg_policies
    where schemaname = 'dominio' and tablename in ('cierres_caja', 'cierres_caja_detalle') and cmd <> 'SELECT'),
  0, 'las tablas del cierre no tienen políticas de escritura'
);
select ok(
  not has_table_privilege('anon', 'dominio.cierres_caja', 'select')
  and not has_table_privilege('anon', 'dominio.cierres_caja_detalle', 'select'),
  'anon no tiene privilegios sobre las tablas del cierre'
);
select ok(
  not has_table_privilege('authenticated', 'dominio.cierres_caja', 'insert')
  and not has_table_privilege('authenticated', 'dominio.cierres_caja_detalle', 'insert'),
  'authenticated no escribe directo en las tablas del cierre'
);
select ok(
  not has_function_privilege('anon', 'public.cerrar_caja(uuid, date)', 'execute')
  and not has_function_privilege('anon', 'public.reabrir_caja(uuid, text)', 'execute')
  and not has_function_privilege('anon', 'public.listar_cierres_caja(uuid, integer, integer)', 'execute'),
  'anon no ejecuta las RPC del cierre de caja'
);
select ok(
  not has_function_privilege('authenticated', 'private.caja_cerrada(uuid, date)', 'execute'),
  'authenticated no ejecuta private.caja_cerrada'
);

-- ============================================================================
-- Permisos: solo el Administrador cierra y reabre (FR-025)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok(
  $$select public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (current_date - 3))$$,
  '42501', null, 'el mostrador no puede cerrar la caja'
);

select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (current_date - 3))$$,
  'PT404', null, 'el administrador de otra organización no cierra la caja de una tienda ajena (no existe para él)'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  $$select public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', current_date + 1)$$,
  '22023', null, 'no se cierra la caja de un día futuro'
);

-- ============================================================================
-- Cierre y resumen (FR-021)
-- ============================================================================

select is(
  (select estado from public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (current_date - 3))),
  'cerrada', 'el administrador cierra la caja del día'
);

reset role;
select is(
  (select count(*)::int from dominio.cierres_caja_detalle d
     join dominio.cierres_caja c on c.id = d.cierre_id
    where c.fecha = (current_date - 3) and c.empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  2, 'el resumen tiene una fila por forma de pago y cuenta'
);
select is(
  (select d.total from dominio.cierres_caja_detalle d
    where d.forma_pago_id = 'b1000000-0000-0000-0000-00000000000a' and d.cuenta_cobro_id is null),
  300.00::numeric, 'efectivo suma 100 + 200 y no mezcla el cobro de otra tienda'
);
select is(
  (select d.total from dominio.cierres_caja_detalle d
    where d.forma_pago_id = 'b1000000-0000-0000-0000-00000000000b'
      and d.cuenta_cobro_id = 'e1000000-0000-0000-0000-00000000000a'),
  500.00::numeric, 'la transferencia queda separada por cuenta de cobro'
);
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'caja.cerrada'),
  1, 'cerrar registra el evento caja.cerrada'
);

-- Idempotente: un segundo cierre del mismo día devuelve el existente.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select id from public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (current_date - 3))),
  (select id from dominio.cierres_caja where fecha = (current_date - 3) and empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  'cerrar dos veces devuelve el mismo cierre'
);
reset role;
select is(
  (select count(*)::int from dominio.cierres_caja where fecha = (current_date - 3) and empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  1, 'un solo cierre por empresa y fecha'
);
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'caja.cerrada'),
  1, 'el segundo cierre no duplica el evento'
);

-- ============================================================================
-- Bloqueo de cobros de una fecha cerrada (FR-022, CA-VTA-33-1)
-- ============================================================================

select throws_ok(
  $$insert into dominio.cobros_comprobante
      (organizacion_id, empresa_id, comprobante_id, importe, forma_pago_id, origen, registrado_por, registrado_por_nombre, registrado_en)
    values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a',
            'f1000000-0000-0000-0000-000000000001', 50, 'b1000000-0000-0000-0000-00000000000a', 'manual',
            'd1000000-0000-0000-0000-000000000002', 'Mostrador Uno', ((current_date - 3)::text || ' 18:00:00+00')::timestamptz)$$,
  'PT409', null, 'no se registra un cobro en una fecha cerrada'
);
select throws_ok(
  $$update dominio.cobros_comprobante set aprobado_por = 'd1000000-0000-0000-0000-000000000001',
           aprobado_por_nombre = 'Admin Uno', aprobado_en = now()
     where importe = 500 and registrado_en::date = (current_date - 3)$$,
  'PT409', null, 'no se modifica un cobro de una fecha cerrada'
);
-- Otra tienda, mismo día: no está cerrada.
select lives_ok(
  $$update dominio.cobros_comprobante set aprobado_por = 'd1000000-0000-0000-0000-000000000001',
           aprobado_por_nombre = 'Admin Uno', aprobado_en = now()
     where importe = 900$$,
  'el cobro de otra tienda del mismo día sigue modificable'
);

-- Vía la RPC de MSF-195: se cierra HOY y registrar_cobro (que cobra con la hora actual) se rechaza.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (now() at time zone 'America/Argentina/Buenos_Aires')::date)$$,
  'se cierra la caja de hoy'
);
select throws_ok(
  $$select public.registrar_cobro('f1000000-0000-0000-0000-000000000001', 50, 'b1000000-0000-0000-0000-00000000000a')$$,
  'PT409', null, 'registrar_cobro (MSF-195) se rechaza con la caja de hoy cerrada'
);
select lives_ok(
  $$select public.registrar_cobro('f1000000-0000-0000-0000-000000000002', 50, 'b1000000-0000-0000-0000-00000000000d')$$,
  'registrar_cobro sigue funcionando en la tienda con la caja abierta'
);

-- ============================================================================
-- Reabrir (FR-023)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select throws_ok(
  format($$select public.reabrir_caja(%L, 'x')$$, '00000000-0000-0000-0000-000000000000'),
  '42501', null, 'el mostrador no puede reabrir la caja'
);

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok(
  format($$select public.reabrir_caja(%L, '   ')$$, (select id from public.listar_cierres_caja() where fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date)),
  '22023', null, 'reabrir exige un motivo no vacío'
);
select throws_ok(
  format($$select public.reabrir_caja(%L, %L)$$, (select id from public.listar_cierres_caja() where fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date), repeat('x', 301)),
  '22023', null, 'el motivo admite hasta 300 caracteres'
);
select is(
  (select estado from public.reabrir_caja((select id from public.listar_cierres_caja() where fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date), 'Cobro mal cargado')),
  'reabierta', 'el administrador reabre la caja con motivo'
);
select is(
  (select estado from public.reabrir_caja((select id from public.listar_cierres_caja() where fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date), null)),
  'reabierta', 'reabrir es idempotente (una caja ya reabierta no pide motivo)'
);
select lives_ok(
  $$select public.registrar_cobro('f1000000-0000-0000-0000-000000000001', 50, 'b1000000-0000-0000-0000-00000000000a')$$,
  'con la caja reabierta se vuelve a registrar el cobro'
);

reset role;
select is(
  (select count(*)::int from public.registro_actividad where tipo = 'caja.reabierta'),
  1, 'reabrir registra el evento caja.reabierta (una vez)'
);
select isnt(
  (select reabierto_por from dominio.cierres_caja where fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date), null,
  'reabrir registra quién y cuándo'
);
select is(
  (select reabierto_motivo from dominio.cierres_caja where fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date),
  'Cobro mal cargado', 'el motivo queda en el cierre'
);
select ok(
  (select detalle like '%Cobro mal cargado%' from public.registro_actividad where tipo = 'caja.reabierta'),
  'el motivo queda en el registro de actividad'
);

-- Volver a cerrar rehace el resumen con el cobro nuevo.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select estado from public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (now() at time zone 'America/Argentina/Buenos_Aires')::date)),
  'cerrada', 'se vuelve a cerrar la caja reabierta'
);
reset role;
select is(
  (select sum(d.total) from dominio.cierres_caja_detalle d join dominio.cierres_caja c on c.id = d.cierre_id
    where c.fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date and c.empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  50.00::numeric, 'el nuevo resumen incluye el cobro registrado con la caja reabierta'
);
select is(
  (select count(*)::int from dominio.cierres_caja where fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date and empresa_id = 'a1000000-0000-0000-0000-00000000000a'),
  1, 'reabrir y cerrar reutiliza el mismo cierre'
);

-- ============================================================================
-- Lectura y aislamiento (FR-024, FR-025)
-- ============================================================================

select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select cmp_ok(
  (select count(*)::int from public.listar_cierres_caja()), '>=', 2,
  'el administrador lista los cierres de su organización'
);
select is(
  (select count(*)::int from public.listar_cierres_caja('a1000000-0000-0000-0000-00000000000b')),
  0, 'filtrar por una tienda sin cierres no devuelve filas'
);
select is(
  (select jsonb_array_length(detalle) from public.listar_cierres_caja() where fecha = (current_date - 3)),
  2, 'el listado trae el detalle por forma de pago y cuenta'
);

-- El mostrador (solo San Javucho) puede leer, no escribir.
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select cmp_ok(
  (select count(*)::int from public.listar_cierres_caja()), '>=', 2,
  'ventas puede leer los cierres de su tienda'
);

-- Otra organización no ve nada.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select is(
  (select count(*)::int from public.listar_cierres_caja()),
  0, 'otra organización no ve los cierres'
);
select is(
  (select count(*)::int from dominio.cierres_caja),
  0, 'la RLS oculta los cierres a otra organización'
);

-- Día de caja en la zona de la organización (Buenos Aires, UTC-3 por defecto): un cobro de las 22:30
-- locales del 05/01 es del 06/01 en UTC, pero pertenece al cierre del 05/01.
reset role;
insert into dominio.cobros_comprobante
  (organizacion_id, empresa_id, comprobante_id, importe, forma_pago_id, origen, registrado_por, registrado_por_nombre, registrado_en)
values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b',
        'f1000000-0000-0000-0000-000000000002', 77, 'b1000000-0000-0000-0000-00000000000d', 'manual',
        'd1000000-0000-0000-0000-000000000001', 'Admin Uno', ((current_date - 2)::text || ' 01:30:00+00')::timestamptz);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
-- Se cierra en una sentencia aparte: el join con el detalle en la misma sentencia usa la instantánea
-- previa a que la función lo inserte y no vería filas.
select public.cerrar_caja('a1000000-0000-0000-0000-00000000000b', (current_date - 3));
select is(
  (select sum(d.total) from dominio.cierres_caja_detalle d
     join dominio.cierres_caja c on c.id = d.cierre_id
    where c.empresa_id = 'a1000000-0000-0000-0000-00000000000b' and c.fecha = (current_date - 3)),
  977::numeric, 'el cobro de las 22:30 locales entra al cierre del día local'
);
reset role;
select throws_ok(
  $$insert into dominio.cobros_comprobante
      (organizacion_id, empresa_id, comprobante_id, importe, forma_pago_id, origen, registrado_por, registrado_por_nombre, registrado_en)
    values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000b',
            'f1000000-0000-0000-0000-000000000002', 5, 'b1000000-0000-0000-0000-00000000000d', 'manual',
            'd1000000-0000-0000-0000-000000000001', 'Admin Uno', ((current_date - 2)::text || ' 02:00:00+00')::timestamptz)$$,
  'PT409', null, 'un cobro de las 23:00 locales cae en el día local cerrado'
);

-- ============================================================================
-- Seguimiento de las revisiones (lote 125): mutantes y bordes
-- ============================================================================

-- (a) Re-cerrar un día que YA tenía detalle rehace el resumen (sin el `delete` el total se duplicaría).
--     Día local D-3 de San Javucho: cerrado arriba con 800 (100 + 200 + 500).
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.reabrir_caja(
  (select id from public.listar_cierres_caja('a1000000-0000-0000-0000-00000000000a') where fecha = (current_date - 3)), 'Falta un cobro');
-- El evento de reapertura conserva el total y las líneas del resumen que se borró (800 = 300 efectivo + 500 transferencia, 2 líneas).
reset role;
select ok(
  (select detalle like '%Falta un cobro%total anterior: 800.00 en 2 formas de pago o cuentas%' from public.registro_actividad where tipo = 'caja.reabierta' and detalle like '%Falta un cobro%'),
  'caja.reabierta registra el total y la cantidad de líneas anteriores'
);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
-- Una caja reabierta no deja detalle ni total «vigentes»: ni el listado ni el SELECT directo (ni la exportación) los devuelven.
select is(
  (select total from public.listar_cierres_caja('a1000000-0000-0000-0000-00000000000a') where fecha = (current_date - 3)),
  0::numeric, 'una caja reabierta lista total 0 (el anterior ya no es vigente)'
);
select is(
  (select jsonb_array_length(detalle) from public.listar_cierres_caja('a1000000-0000-0000-0000-00000000000a') where fecha = (current_date - 3)),
  0, 'una caja reabierta lista el detalle vacío'
);
reset role;
select is(
  (select count(*)::int from dominio.cierres_caja_detalle d join dominio.cierres_caja c on c.id = d.cierre_id
    where c.empresa_id = 'a1000000-0000-0000-0000-00000000000a' and c.fecha = (current_date - 3)),
  0, 'y el SELECT directo tampoco ve el detalle viejo de la caja reabierta'
);
insert into dominio.cobros_comprobante
  (organizacion_id, empresa_id, comprobante_id, importe, forma_pago_id, cuenta_cobro_id, origen, registrado_por, registrado_por_nombre, registrado_en)
values ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'f1000000-0000-0000-0000-000000000001',
        25, 'b1000000-0000-0000-0000-00000000000a', null, 'manual', 'd1000000-0000-0000-0000-000000000002', 'Mostrador Uno',
        ((current_date - 3)::text || ' 15:00:00+00')::timestamptz);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (current_date - 3));
reset role;
select is(
  (select sum(d.total) from dominio.cierres_caja_detalle d join dominio.cierres_caja c on c.id = d.cierre_id
    where c.empresa_id = 'a1000000-0000-0000-0000-00000000000a' and c.fecha = (current_date - 3)),
  825.00::numeric, 're-cerrar un día con detalle previo rehace el resumen (800 + 25, sin duplicar)'
);

-- (b) Cambio de día de un cobro: sacarlo de un día cerrado o meterlo en uno cerrado se rechaza.
select throws_ok(
  $$update dominio.cobros_comprobante set registrado_en = ((current_date - 1)::text || ' 12:00:00+00')::timestamptz
     where importe = 25 and empresa_id = 'a1000000-0000-0000-0000-00000000000a'$$,
  'PT409', null, 'no se mueve un cobro DESDE un día cerrado a otro día'
);
select throws_ok(
  $$update dominio.cobros_comprobante set registrado_en = ((current_date - 3)::text || ' 16:00:00+00')::timestamptz
     where importe = 900$$,
  'PT409', null, 'no se mueve un cobro HACIA un día cerrado'
);

-- (c) RLS entre tiendas de la misma organización: el mostrador (solo San Javucho) no ve el cierre de Mundo JC.
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is(
  (select count(*)::int from public.listar_cierres_caja() where empresa_id = 'a1000000-0000-0000-0000-00000000000b'),
  0, 'un usuario sin acceso a la tienda B no ve sus cierres (listado)'
);
select is(
  (select count(*)::int from dominio.cierres_caja where empresa_id = 'a1000000-0000-0000-0000-00000000000b'),
  0, 'un usuario sin acceso a la tienda B no ve sus cierres (tabla)'
);
select is(
  (select count(*)::int from dominio.cierres_caja_detalle d join dominio.cierres_caja c on c.id = d.cierre_id
    where c.empresa_id = 'a1000000-0000-0000-0000-00000000000b'),
  0, 'ni el detalle de la tienda B'
);
select cmp_ok(
  (select count(*)::int from dominio.cierres_caja where empresa_id = 'a1000000-0000-0000-0000-00000000000a'), '>=', 1,
  'y sí ve los de su tienda'
);

-- (d) DELETE de un cobro de un día cerrado: bloqueado, también para service_role; el de un día abierto, no.
reset role;
select throws_ok(
  $$delete from dominio.cobros_comprobante where importe = 100 and empresa_id = 'a1000000-0000-0000-0000-00000000000a'$$,
  'PT409', null, 'no se borra un cobro de un día cerrado'
);
set local role service_role;
select throws_ok(
  $$delete from dominio.cobros_comprobante where importe = 100 and empresa_id = 'a1000000-0000-0000-0000-00000000000a'$$,
  'PT409', null, 'service_role tampoco borra un cobro de un día cerrado'
);
reset role;
select lives_ok(
  $$delete from dominio.cobros_comprobante where importe = 900 and empresa_id = 'a1000000-0000-0000-0000-00000000000b' and false$$,
  'el borrado sin filas no falla'
);

-- (e) Candado: cerrar y escribir cobros toman el mismo candado transaccional (la carrera se serializa).
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select public.reabrir_caja(
  (select id from public.listar_cierres_caja('a1000000-0000-0000-0000-00000000000a') where fecha = (current_date - 3)), 'Candado');
select public.cerrar_caja('a1000000-0000-0000-0000-00000000000a', (current_date - 3));
reset role;
select ok(
  exists (
    select 1 from pg_locks
     where locktype = 'advisory' and pid = pg_backend_pid() and granted
       and ((classid::bigint << 32) | objid::bigint) = hashtextextended('a1000000-0000-0000-0000-00000000000a|' || (current_date - 3)::text, 0)),
  'cerrar_caja toma el candado transaccional de la empresa y el día'
);

-- Un disparador AJENO (profundidad 2, organización viva) que borra un cobro de un día cerrado se rechaza: solo la baja de la
-- organización (más abajo) se deja pasar.
create temp table disparador_ajeno (x int);
create function pg_temp.borrar_cobro_ajeno() returns trigger language plpgsql as $$
begin
  delete from dominio.cobros_comprobante where importe = 100 and empresa_id = 'a1000000-0000-0000-0000-00000000000a';
  return new;
end $$;
create trigger disparador_ajeno_borra after insert on disparador_ajeno
  for each row execute function pg_temp.borrar_cobro_ajeno();
select throws_ok(
  $$insert into disparador_ajeno values (1)$$,
  'PT409', null, 'un disparador ajeno no puede borrar un cobro de un día cerrado (profundidad 2 con la organización viva)'
);

-- Verificación del candado con DOS sesiones (no se puede en pgTAP de una sola sesión): QA lo probó a mano (la alta de un cobro
-- quedó bloqueada 3,2 s mientras otra sesión sostenía el candado de `cerrar_caja`); el script supabase/verificacion/verificar_candado_caja.sh
-- lo repite contra una base real.

-- (f) «Hoy» lo decide la base: `cerrar_caja(empresa, null)` cierra el día de la organización y devuelve la fecha.
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select is(
  (select fecha from public.cerrar_caja('a1000000-0000-0000-0000-00000000000b', null)),
  (select (now() at time zone 'America/Argentina/Buenos_Aires')::date),
  'cerrar_caja(empresa, null) devuelve la fecha de hoy en la zona de la organización'
);
reset role;
select is(
  (select fecha from dominio.cierres_caja where empresa_id = 'a1000000-0000-0000-0000-00000000000b' and fecha > current_date - 3 order by fecha desc limit 1),
  private.hoy_caja('11111111-1111-1111-1111-111111111111'),
  'cerrar_caja sin fecha cierra el hoy de la zona de la organización'
);

-- (h) Hallazgos de #1267 (migración 20270607000300): el total anterior del evento `caja.reabierta` no desborda (con la máscara
--     `to_char` de 12 enteros un total de 13 cifras salía como `#`) y no depende de `lc_numeric`.
reset role;
insert into dominio.cierres_caja (id, organizacion_id, empresa_id, fecha, estado, cerrado_por, cerrado_en)
values ('c1000000-0000-0000-0000-0000000000aa', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a',
        current_date - 20, 'cerrada', 'd1000000-0000-0000-0000-000000000001', now());
insert into dominio.cierres_caja_detalle (organizacion_id, cierre_id, forma_pago_id, total)
select '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-0000000000aa', 'b1000000-0000-0000-0000-00000000000a', 999999999999.99
  from generate_series(1, 3);
select set_config('lc_numeric', 'es_AR.UTF-8', true);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok(
  $$select public.reabrir_caja('c1000000-0000-0000-0000-0000000000aa', 'Total de 13 cifras')$$,
  'se reabre una caja con un total de 13 cifras'
);
reset role;
select ok(
  (select detalle like '%total anterior: 2999999999999.97 en 3 formas%' from public.registro_actividad
    where tipo = 'caja.reabierta' and detalle like '%Total de 13 cifras%'),
  'caja.reabierta registra el total anterior completo, con punto decimal y sin desbordar (independiente del locale)'
);

-- (g) Baja de la organización con un día cerrado: el borrado en cascada de los cobros no lo bloquea el disparador.
select lives_ok(
  $$delete from public.organizaciones where id = '11111111-1111-1111-1111-111111111111'$$,
  'se puede dar de baja una organización con días cerrados (cascada)'
);

select * from finish();

rollback;
