-- MSF-944 (US3, lote 117): `private.vaciar_notas_presupuestos_tienda_antiguos`. Plazo 24 meses desde `creado_en`; vacía solo la nota,
-- no borra la fila ni toca el comprobante. Casos: 23/24/25 meses, límite exacto, sin nota, idempotencia, parámetro inválido,
-- privilegios, aislamiento por organización y evento sin datos personales.
begin;

select plan(23);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a2000000-0000-0000-0000-00000000000c', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo) values
  ('c5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Ana Pérez', 'minorista'),
  ('c6000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 10, 'Gaby Díaz', 'minorista');
insert into auth.users (id, email) values
  ('f3000000-0000-0000-0000-000000000001', 'ana@example.com'),
  ('f3000000-0000-0000-0000-000000000009', 'gaby@example.com');
insert into public.cuentas_cliente (id, organizacion_id, cliente_id, empresa_id, auth_user_id) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'c5000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-00000000000a', 'f3000000-0000-0000-0000-000000000001'),
  ('ca000000-0000-0000-0000-000000000009', '22222222-2222-2222-2222-222222222222', 'c6000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-00000000000c', 'f3000000-0000-0000-0000-000000000009');

-- Presupuestos p1..p7 en la org Uno, p9 en la org Dos. creado_en explícito.
--   p1: 23 meses · p2: 24 meses exactos (no) · p3: 24 meses y 1 segundo · p4: 30 meses · p5: 30 meses sin nota · p6: reciente · p9: 30 meses de la otra org
insert into dominio.comprobantes_venta (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva)
select ('d100000' || n || '-0000-0000-0000-000000000001')::uuid, case when n = 9 then '22222222-2222-2222-2222-222222222222' else '11111111-1111-1111-1111-111111111111' end::uuid,
       case when n = 9 then 'a2000000-0000-0000-0000-00000000000c' else 'a1000000-0000-0000-0000-00000000000a' end::uuid,
       case when n = 9 then 'c6000000-0000-0000-0000-000000000001' else 'c5000000-0000-0000-0000-000000000001' end::uuid,
       'presupuesto', 'P-' || n, current_date, 'borrador', 1000, 1210
  from unnest(array[1,2,3,4,5,6,9]) n;
insert into dominio.presupuestos_tienda (id, organizacion_id, empresa_id, cuenta_cliente_id, cliente_id, comprobante_id, clave_envio, nota, creado_en)
select ('90000000-0000-0000-0000-00000000000' || n)::uuid,
       case when n = 9 then '22222222-2222-2222-2222-222222222222' else '11111111-1111-1111-1111-111111111111' end::uuid,
       case when n = 9 then 'a2000000-0000-0000-0000-00000000000c' else 'a1000000-0000-0000-0000-00000000000a' end::uuid,
       case when n = 9 then 'ca000000-0000-0000-0000-000000000009' else 'ca000000-0000-0000-0000-000000000001' end::uuid,
       case when n = 9 then 'c6000000-0000-0000-0000-000000000001' else 'c5000000-0000-0000-0000-000000000001' end::uuid,
       ('d100000' || n || '-0000-0000-0000-000000000001')::uuid, gen_random_uuid(),
       case when n = 5 then null else 'Nota ' || n end,
       case n when 1 then now() - interval '23 months' when 2 then now() - interval '24 months'
              when 3 then now() - interval '24 months' - interval '1 second' when 6 then now() else now() - interval '30 months' end
  from unnest(array[1,2,3,4,5,6,9]) n;

select is(has_function_privilege('anon', 'private.vaciar_notas_presupuestos_tienda_antiguos(integer)', 'execute'), false, 'anon no ejecuta');
select is(has_function_privilege('authenticated', 'private.vaciar_notas_presupuestos_tienda_antiguos(integer)', 'execute'), false, 'authenticated no ejecuta');
select is(has_function_privilege('service_role', 'private.vaciar_notas_presupuestos_tienda_antiguos(integer)', 'execute'), true, 'service_role ejecuta');
select is((select count(*)::int from pg_indexes where schemaname = 'dominio' and indexname = 'presupuestos_tienda_nota_creado_en_idx'), 1, 'existe el índice parcial por creado_en');
select throws_ok($$select private.vaciar_notas_presupuestos_tienda_antiguos(11)$$, '22023', null, 'menos de 12 meses se rechaza');
select throws_ok($$select private.vaciar_notas_presupuestos_tienda_antiguos(null)$$, '22023', null, 'el plazo nulo se rechaza');
select is((select count(*)::int from dominio.presupuestos_tienda where nota is null), 1, 'las pruebas de parámetro no tocaron nada');

select is(private.vaciar_notas_presupuestos_tienda_antiguos(24), 3, 'vacía p3 (24 meses y 1 segundo), p4 y p9');
select is((select nota from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000001'), 'Nota 1', 'a 23 meses se conserva');
select is((select nota from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000002'), 'Nota 2', 'a 24 meses justos se conserva (estricto)');
select is((select nota is null from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000003'), true, 'a 24 meses y 1 segundo se vacía');
select is((select nota is null from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000004'), true, 'a 30 meses se vacía');
select is((select nota from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000006'), 'Nota 6', 'el reciente se conserva');
select is((select nota is null from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000009'), true, 'la otra organización también vence por su propio plazo');

select is((select count(*)::int from dominio.presupuestos_tienda), 7, 'no se borra ninguna fila');
select is((select count(*)::int from dominio.comprobantes_venta where estado = 'borrador' and total_con_iva = 1210), 7, 'los comprobantes no se tocan');
select is((select count(*)::int from dominio.presupuestos_tienda where comprobante_id is not null and cliente_id is not null), 7, 'se conservan los vínculos');

select is((select count(*)::int from public.registro_actividad where tipo = 'sistema.notas_presupuestos_vaciadas'), 2, 'un evento por organización con algo vaciado');
select is((select detalle from public.registro_actividad where tipo = 'sistema.notas_presupuestos_vaciadas' and organizacion_id = '11111111-1111-1111-1111-111111111111'),
  'Vació la nota de 2 presupuestos de la tienda con más de 24 meses', 'el evento cuenta solo la organización (p5 no tenía nota)');
select is((select count(*)::int from public.registro_actividad where tipo = 'sistema.notas_presupuestos_vaciadas' and detalle ~* '@|ana|gaby|nota [0-9]'), 0, 'el log no trae datos personales');

select is(private.vaciar_notas_presupuestos_tienda_antiguos(24), 0, 'una segunda corrida no toca nada');
select is((select count(*)::int from public.registro_actividad where tipo = 'sistema.notas_presupuestos_vaciadas'), 2, 'y no deja otro evento');
select is(private.vaciar_notas_presupuestos_tienda_antiguos(12), 2, 'con 12 meses caen las de 23 y 24 meses');

select * from finish();
rollback;
