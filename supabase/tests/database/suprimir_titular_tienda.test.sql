-- MSF-944 (US2, lote 105): supresión a pedido del titular (`private.suprimir_titular_tienda`).
-- Cubre: privilegios, contacto vacío, supresión por correo y por teléfono (formatos distintos), la ficha del cliente que amplía
-- el alcance (la consulta escrita por otro medio), ítems borrados, nota del presupuesto vacía con el comprobante intacto, cola de
-- avisos (pendiente borrada, enviada sin claves personales), aislamiento por organización, evento de actividad sin datos
-- personales, idempotencia y que otro titular no se toca.
begin;

select plan(48);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a2000000-0000-0000-0000-00000000000c', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');
insert into dominio.categorias (id, organizacion_id, nombre) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joysticks');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista, categoria_id, activo) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Joystick', 'JOY-1', 'ARS', 1000, 'c1000000-0000-0000-0000-000000000001', true);
-- Ana (titular) tiene ficha con correo y celular; Beto es otra persona; Ana también es cliente de la organización Dos.
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, correo, celular) values
  ('c5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Ana Pérez', 'minorista', 'ana@example.com', '+54 9 11 5555-0001'),
  ('c5000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 11, 'Beto Gómez', 'minorista', 'beto@example.com', null),
  ('c6000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 10, 'Ana Pérez', 'minorista', 'ana@example.com', '+54 9 11 5555-0099');

-- c01: Ana por formulario con correo (con nota interna y cliente) · c02: Ana por WhatsApp con otro formato de su celular
-- c03: Ana, pedido con ítems · c04: Beto · c05: Ana en la organización Dos
insert into dominio.consultas (id, organizacion_id, empresa_id, origen, nombre, contacto, mensaje, producto_id, estado, nota_interna, cliente_id) values
  ('e0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'formulario', 'Ana', 'Ana@Example.com ', 'Hola, quiero un joystick', 'b1000000-0000-0000-0000-000000000001', 'nueva', 'Llamarla', null),
  ('e0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'whatsapp', 'Ana P.', '5491155550001', null, 'b1000000-0000-0000-0000-000000000001', 'nueva', null, null),
  ('e0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'pedido', 'Ana', 'otro-correo@example.com', 'Pedido de 1 producto', 'b1000000-0000-0000-0000-000000000001', 'en_curso', null, 'c5000000-0000-0000-0000-000000000001'),
  ('e0000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'formulario', 'Beto', 'beto@example.com', 'Hola', null, 'nueva', 'Nota de Beto', null),
  ('e0000000-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'a2000000-0000-0000-0000-00000000000c', 'formulario', 'Ana', 'ana@example.com', 'Hola Dos', null, 'nueva', null, null),
  ('e0000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'whatsapp', 'Carlos', '5491155550099', null, null, 'nueva', null, null),
  ('e0000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'formulario', 'Dora', 'Llamar 5491155550001', 'Hola', null, 'nueva', null, null);
insert into dominio.consulta_items (organizacion_id, empresa_id, consulta_id, orden, producto_id, descripcion, cantidad) values
  ('11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'e0000000-0000-0000-0000-000000000003', 1, 'b1000000-0000-0000-0000-000000000001', 'Joystick', 2);

-- Cola de avisos: a1 pendiente de Ana, a2 enviado de Ana, a3 pendiente de Beto, a4 pendiente de Ana en la organización Dos.
insert into auth.users (id, email) values
  ('f1000000-0000-0000-0000-000000000001', 'admin-uno@example.com'),
  ('f2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into public.tipos_aviso (clave, nombre, seccion) values ('consulta_nueva', 'Consulta nueva', 'consultas') on conflict (clave) do nothing;
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, datos, estado) values
  ('a0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(),
   '{"Nombre":"Ana","Contacto":"ana@example.com","Mensaje":"Hola","Tienda":"San Javucho"}', 'pendiente'),
  ('a0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(),
   '{"Nombre":"Ana","Contacto":"ana@example.com","Mensaje":"Hola","Tienda":"San Javucho"}', 'enviado'),
  ('a0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(),
   '{"Nombre":"Beto","Contacto":"beto@example.com","Mensaje":"Hola"}', 'pendiente'),
  ('a0000000-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222222', 'f2000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(),
   '{"Nombre":"Ana","Contacto":"ana@example.com","Mensaje":"Hola Dos"}', 'pendiente'),
  ('a0000000-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'f2000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(),
   '{"Nombre":"Ana","Contacto":"ana@example.com","Mensaje":"Hola Dos"}', 'enviado'),
  ('a0000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(),
   '{"Nombre":"Ana","Contacto":"ana@example.com","Mensaje":"Hola"}', 'enviando');

-- Presupuesto de la tienda de Ana con nota (necesita su cuenta web y su comprobante).
insert into auth.users (id, email) values ('f3000000-0000-0000-0000-000000000001', 'ana@example.com');
insert into public.cuentas_cliente (id, organizacion_id, cliente_id, empresa_id, auth_user_id) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'c5000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-00000000000a', 'f3000000-0000-0000-0000-000000000001');
insert into dominio.comprobantes_venta (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000001', 'presupuesto', 'P-1', current_date, 'borrador', 1000, 1210);
insert into dominio.presupuestos_tienda (id, organizacion_id, empresa_id, cuenta_cliente_id, cliente_id, comprobante_id, clave_envio, nota) values
  ('90000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'ca000000-0000-0000-0000-000000000001',
   'c5000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000001', gen_random_uuid(), 'Entregar por la tarde');

-- Presupuesto de Beto (misma organización, otro titular) y de Ana en la organización Dos: deben conservar la nota.
insert into auth.users (id, email) values
  ('f3000000-0000-0000-0000-000000000002', 'beto@example.com'),
  ('f3000000-0000-0000-0000-000000000003', 'ana-dos@example.com');
insert into public.cuentas_cliente (id, organizacion_id, cliente_id, empresa_id, auth_user_id) values
  ('ca000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'c5000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-00000000000a', 'f3000000-0000-0000-0000-000000000002'),
  ('ca000000-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222', 'c6000000-0000-0000-0000-000000000001', 'a2000000-0000-0000-0000-00000000000c', 'f3000000-0000-0000-0000-000000000003');
insert into dominio.comprobantes_venta (id, organizacion_id, empresa_id, cliente_id, tipo, numero, fecha, estado, total_sin_iva, total_con_iva) values
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'c5000000-0000-0000-0000-000000000002', 'presupuesto', 'P-2', current_date, 'borrador', 1000, 1210),
  ('d1000000-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222', 'a2000000-0000-0000-0000-00000000000c', 'c6000000-0000-0000-0000-000000000001', 'presupuesto', 'P-3', current_date, 'borrador', 1000, 1210);
insert into dominio.presupuestos_tienda (id, organizacion_id, empresa_id, cuenta_cliente_id, cliente_id, comprobante_id, clave_envio, nota) values
  ('90000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a', 'ca000000-0000-0000-0000-000000000002',
   'c5000000-0000-0000-0000-000000000002', 'd1000000-0000-0000-0000-000000000002', gen_random_uuid(), 'Nota de Beto'),
  ('90000000-0000-0000-0000-000000000003', '22222222-2222-2222-2222-222222222222', 'a2000000-0000-0000-0000-00000000000c', 'ca000000-0000-0000-0000-000000000003',
   'c6000000-0000-0000-0000-000000000001', 'd1000000-0000-0000-0000-000000000003', gen_random_uuid(), 'Nota de Ana en Dos');

-- Un aviso pendiente de una persona sin consultas: la supresión solo toca avisos y igual deja evento.
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, datos, estado) values
  ('a0000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'f1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(),
   '{"Nombre":"Zoe","Contacto":"zoe@example.com","Mensaje":"Hola"}', 'pendiente');

-- Privilegios y forma
select is(has_function_privilege('anon', 'private.suprimir_titular_tienda(uuid, text, boolean)', 'execute'), false, 'anon no ejecuta la supresión');
select is(has_function_privilege('authenticated', 'private.suprimir_titular_tienda(uuid, text, boolean)', 'execute'), false, 'authenticated no ejecuta la supresión');
select is(has_function_privilege('service_role', 'private.suprimir_titular_tienda(uuid, text, boolean)', 'execute'), true, 'service_role la ejecuta');
select is((select prosecdef and proconfig = array['search_path=""'] from pg_proc where oid = 'private.suprimir_titular_tienda(uuid, text, boolean)'::regprocedure),
  true, 'es security definer con search_path vacío');
select is(has_function_privilege('authenticated', 'private.coincide_contacto(text, text)', 'execute'), false, 'authenticated no ejecuta coincide_contacto');

-- Entradas inválidas: no tocan nada
select throws_ok($$select private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', '   ')$$, '22023', null, 'un contacto vacío se rechaza');
select throws_ok($$select private.suprimir_titular_tienda(null, 'ana@example.com')$$, '22023', null, 'sin organización se rechaza');
select throws_ok($$select private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', '15')$$, '22023', null, 'un teléfono de menos de 8 dígitos se rechaza');
select throws_ok($$select private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', 'abc')$$, '22023', null, 'un contacto que no es correo ni teléfono se rechaza');
select is((select count(*)::int from dominio.consultas where nombre = '[anonimizado]'), 0, 'los rechazos no suprimieron nada');

-- coincide_contacto
select is(private.coincide_contacto(' ANA@example.com', 'ana@example.com'), true, 'el correo coincide sin distinguir mayúsculas ni espacios');
select is(private.coincide_contacto('+54 9 11 5555-0001', '5491155550001'), true, 'el teléfono coincide por dígitos');
select is(private.coincide_contacto('beto@example.com', 'ana@example.com'), false, 'otro correo no coincide');
select is(private.coincide_contacto('ana@example.com', ''), false, 'un contacto vacío no coincide con nada');
select is(private.coincide_contacto('Llamar 5491155550001', '5491155550001'), false, 'un texto con letras no coincide como teléfono (sin sobre-supresión)');
select is(private.coincide_contacto('ana.perez@gmail.com', 'anaperez@gmail.com'), false, 'los puntos y alias de un correo no se normalizan (límite declarado)');

-- Simulación: devuelve lo que se suprimiría y no modifica nada
select is(private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', 'ana@example.com', true),
  '{"items": 1, "consultas": 3, "simulacion": true, "presupuestos": 1, "avisos_borrados": 1, "avisos_limpiados": 2, "clientes_alcanzados": 1}'::jsonb,
  'la simulación cuenta lo que se suprimiría');
select is((select count(*)::int from dominio.consultas where nombre = '[anonimizado]'), 0, 'la simulación no anonimizó nada');
select is((select count(*)::int from public.registro_actividad where tipo = 'tienda.titular_suprimido'), 0, 'la simulación no deja evento');
select is((select nota from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000001'), 'Entregar por la tarde', 'la simulación no toca la nota');

-- Supresión de Ana por correo en la organización Uno: alcanza también su consulta de WhatsApp (por su celular) y su pedido (por su ficha)
select is((private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', 'ANA@example.com') ->> 'consultas')::int, 3, 'suprime las 3 consultas de Ana en la organización Uno');
select is((select nombre || '|' || contacto || '|' || mensaje from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000001'),
  '[anonimizado]|[anonimizado]|[anonimizado]', 'formulario: nombre, contacto y mensaje anonimizados');
select is((select nota_interna is null from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000001'), true, 'se borra la nota interna');
select is((select mensaje is null and contacto = '[anonimizado]' from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000002'), true, 'WhatsApp por otro formato del celular: suprimida y sin mensaje');
select is((select nombre || '|' || (cliente_id is null)::text from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000003'), '[anonimizado]|true', 'el pedido (por la ficha) se suprime y se corta el vínculo con el cliente');
select is((select count(*)::int from dominio.consulta_items where consulta_id = 'e0000000-0000-0000-0000-000000000003'), 0, 'se borran los ítems del pedido');
select is((select count(*)::int from dominio.consultas where id in ('e0000000-0000-0000-0000-000000000001', 'e0000000-0000-0000-0000-000000000002', 'e0000000-0000-0000-0000-000000000003')), 3, 'las filas se conservan (anonimizadas)');
select is((select producto_id from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000001'), 'b1000000-0000-0000-0000-000000000001'::uuid, 'se conserva el producto para los reportes');

-- Presupuesto: nota vacía, comprobante intacto
select is((select nota is null from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000001'), true, 'la nota del presupuesto queda vacía');
select is((select estado || '|' || total_con_iva::text from dominio.comprobantes_venta where id = 'd1000000-0000-0000-0000-000000000001'), 'borrador|1210.00', 'el comprobante no se toca');

-- Cola de avisos, solo de la organización Uno
select is((select count(*)::int from public.avisos_pendientes where id = 'a0000000-0000-0000-0000-000000000001'), 0, 'el aviso pendiente de Ana se borra');
select is((select datos::text from public.avisos_pendientes where id = 'a0000000-0000-0000-0000-000000000002'), '{"Tienda": "San Javucho"}', 'el aviso ya enviado pierde las claves personales');
select is((select datos::text from public.avisos_pendientes where id = 'a0000000-0000-0000-0000-000000000006'), '{}', 'un aviso en estado enviando no se borra: pierde las claves personales (límite declarado)');
select is((select datos ->> 'Contacto' from public.avisos_pendientes where id = 'a0000000-0000-0000-0000-000000000005'), 'ana@example.com', 'el aviso ya enviado de Ana en la organización Dos conserva sus claves');

-- Otros titulares y otra organización: intactos
select is((select nombre || '|' || nota_interna from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000004'), 'Beto|Nota de Beto', 'otro titular no se toca');
select is((select nombre from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000005'), 'Ana', 'la organización Dos no se toca');
select is((select nombre from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000006'), 'Carlos', 'el contacto de la ficha de la otra organización no amplía el alcance');
select is((select nombre from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000007'), 'Dora', 'un contacto con letras que contiene el teléfono no se suprime');
select is((select nota from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000002'), 'Nota de Beto', 'la nota del presupuesto de otro titular de la misma organización no se toca');
select is((select nota from dominio.presupuestos_tienda where id = '90000000-0000-0000-0000-000000000003'), 'Nota de Ana en Dos', 'la nota del presupuesto de la misma persona en otra organización no se toca');
select is((select count(*)::int from public.avisos_pendientes where id in ('a0000000-0000-0000-0000-000000000003', 'a0000000-0000-0000-0000-000000000004')), 2, 'los avisos de Beto y de la organización Dos no se tocan');

-- Actividad: cantidades, sin datos personales; idempotencia
select is((select detalle from public.registro_actividad where tipo = 'tienda.titular_suprimido' and organizacion_id = '11111111-1111-1111-1111-111111111111'),
  'Suprimió los datos personales de 3 consulta(s), 1 presupuesto(s) y 3 aviso(s) de la tienda a pedido del titular', 'el evento cuenta lo suprimido');
select is((select count(*)::int from public.registro_actividad where tipo = 'tienda.titular_suprimido' and detalle ~* '@|ana|5555'), 0, 'el evento no trae datos de la persona');
select is((private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', 'ana@example.com') ->> 'consultas')::int, 0, 'repetir la supresión no toca nada');
select is((select count(*)::int from public.registro_actividad where tipo = 'tienda.titular_suprimido' and detalle like '%3 consulta%'), 1, 'y no deja otro evento');

-- Solo avisos: sin consultas ni presupuestos, el evento se registra igual con las cantidades
select is(private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', 'zoe@example.com'),
  '{"items": 0, "consultas": 0, "simulacion": false, "presupuestos": 0, "avisos_borrados": 1, "avisos_limpiados": 0, "clientes_alcanzados": 0}'::jsonb,
  'una supresión que solo toca avisos devuelve las cantidades');
select is((select count(*)::int from public.avisos_pendientes where id = 'a0000000-0000-0000-0000-000000000007'), 0, 'el aviso pendiente de la persona sin consultas se borra');
select is((select count(*)::int from public.registro_actividad where tipo = 'tienda.titular_suprimido' and detalle = 'Suprimió los datos personales de 0 consulta(s), 0 presupuesto(s) y 1 aviso(s) de la tienda a pedido del titular'), 1, 'si solo se tocaron avisos el evento se registra igual');

select * from finish();
rollback;
