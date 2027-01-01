-- MSF-1143 · F-NOT-04 (decisión 19): tras la supresión a pedido del titular, ni `datos` ni `destino` de los avisos de la
-- campana lo identifican. El destino de un aviso de consulta es solo el id de una consulta ya anonimizada.
begin;

select plan(7);

insert into organizaciones (id, nombre) values ('11111111-1111-1111-1111-111111111111', 'Organización Uno');
insert into auth.users (id, email) values ('a1000000-0000-0000-0000-000000000001', 'admin@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-00000000000a', '11111111-1111-1111-1111-111111111111', 'San Javucho');

insert into dominio.consultas (id, organizacion_id, empresa_id, origen, nombre, contacto, mensaje) values
  ('e0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-00000000000a',
   'formulario', 'Ana Pérez', 'ana@example.com', 'Hola, quiero un joystick');

select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'), 1, 'la consulta generó su aviso en la campana');
select ok((select datos ? 'Contacto' and datos ? 'Nombre' from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'),
  'antes de suprimir, el aviso trae el nombre y el contacto del titular');

-- El aviso ya se mostró (no está pendiente en la cola): la supresión lo limpia en vez de borrarlo.
update public.avisos_pendientes set estado = 'enviado' where tipo_aviso = 'consulta_nueva';
select private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', 'ana@example.com');

select is((select nombre from dominio.consultas where id = 'e0000000-0000-0000-0000-000000000001'), '[anonimizado]', 'la consulta quedó anonimizada');
select ok((select not (datos ?| array['Nombre', 'Contacto', 'Mensaje', 'Pedido', 'Cliente']) from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'),
  'el aviso ya no trae nombre, contacto, mensaje, pedido ni cliente');
select ok((select destino ~ '^/consultas\?consulta=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'),
  'el destino es solo el id de la consulta');
select ok((select (datos::text || coalesce(destino, '')) !~* 'ana@|pérez|joystick' from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'),
  'ni los datos ni el destino contienen el correo, el nombre ni el mensaje del titular');
select is((select empresa_id from public.avisos_pendientes where tipo_aviso = 'consulta_nueva'), 'a1000000-0000-0000-0000-00000000000a'::uuid,
  'la empresa del aviso (dato de la tienda, no del titular) se conserva');

select * from finish();
rollback;
