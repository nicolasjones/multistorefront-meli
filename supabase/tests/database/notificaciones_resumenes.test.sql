-- MSF-1143 · F-NOT-04 (RF-NOT-04-4, -6, -8; CA-NOT-04-7, -8, -10, -13): resúmenes en la campana, retención y ventana de 90 días.
-- El fixture corre como postgres; las lecturas de la campana, como authenticated.
begin;

select plan(45);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');

insert into auth.users (id, email) values
  ('a1000000-0000-0000-0000-000000000001', 'admin-a@example.com'),
  ('a1000000-0000-0000-0000-000000000002', 'admin-b@example.com'),
  ('a1000000-0000-0000-0000-000000000003', 'operador@example.com'),
  ('a1000000-0000-0000-0000-000000000004', 'consulta@example.com'),
  ('a2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');

insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'operador', 'activo'),
  ('a1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'consulta', 'activo'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');

-- El operador edita Stock (recibe el resumen de reposición); la persona de consulta solo lo lee (no lo recibe).
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'operador', 'stock', 'edicion'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'stock', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'operador', 'usuarios_permisos', 'ninguno'),
  ('11111111-1111-1111-1111-111111111111', 'consulta', 'usuarios_permisos', 'ninguno')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;

-- La persona administradora B apagó el resumen semanal.
insert into public.preferencias_aviso (user_id, tipo_aviso, activo) values
  ('a1000000-0000-0000-0000-000000000002', 'resumen_semanal', false);

-- ============================================================================
-- Resumen semanal (CA-NOT-04-7)
-- ============================================================================
insert into dominio.resumen_semanal_envios (id, organizacion_id, semana_desde, semana_hasta, estado) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', '2026-06-01', '2026-06-07', 'pendiente');

select is(public.cerrar_resumen_semanal('e1000000-0000-0000-0000-000000000001', true), 'enviado', 'el cierre como enviado sigue devolviendo enviado');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_semanal' and clave_episodio = 'resumen:e1000000-0000-0000-0000-000000000001'), 1,
  'el resumen semanal crea una sola notificación: la del administrador que no lo apagó');
select is((select user_id from public.avisos_pendientes where tipo_aviso = 'resumen_semanal'), 'a1000000-0000-0000-0000-000000000001'::uuid,
  'y es quien lo recibe por correo');
select is((select datos from public.avisos_pendientes where tipo_aviso = 'resumen_semanal'), '{"Semana": "01/06 al 07/06"}'::jsonb,
  'con el dato de la semana y sin nombres');
select is((select estado || ' ' || destino from public.avisos_pendientes where tipo_aviso = 'resumen_semanal'), 'solo_campana /',
  'estado solo_campana y lleva a Inicio');
select is((select count(*)::int from public.avisos_pendientes where user_id in ('a1000000-0000-0000-0000-000000000003', 'a2000000-0000-0000-0000-000000000001') and tipo_aviso = 'resumen_semanal'), 0,
  'ni el operador ni la persona de otra organización la reciben');

select is(public.cerrar_resumen_semanal('e1000000-0000-0000-0000-000000000001', true), null, 'un cierre repetido no hace nada');
update dominio.resumen_semanal_envios set estado = 'pendiente' where id = 'e1000000-0000-0000-0000-000000000001';
select is(public.cerrar_resumen_semanal('e1000000-0000-0000-0000-000000000001', true), 'enviado', 'un reintento del cierre vuelve a cerrar');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_semanal'), 1, 'pero no duplica la notificación (idempotente por resumen)');

-- Un resumen pausado con el correo ya en camino también notifica; uno fallido no.
insert into dominio.resumen_semanal_envios (id, organizacion_id, semana_desde, semana_hasta, estado) values
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', '2026-06-08', '2026-06-14', 'pausado'),
  ('e1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', '2026-06-15', '2026-06-21', 'pendiente');
select is(public.cerrar_resumen_semanal('e1000000-0000-0000-0000-000000000002', true), 'enviado', 'el pausado con envío realizado se cierra');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_semanal'), 2, 'y también notifica');
select is(public.cerrar_resumen_semanal('e1000000-0000-0000-0000-000000000003', false, 'falló el servicio'), 'fallido', 'un resumen fallido se registra');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_semanal'), 2, 'y no crea ninguna notificación');

-- ============================================================================
-- Resumen de reposición (CA-NOT-04-8)
-- ============================================================================
insert into dominio.stock_avisos_reposicion (id, organizacion_id, estado, productos, sin_stock, stock_bajo) values
  ('e2000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'pendiente',
   '[{"producto_id": "b1000000-0000-0000-0000-0000000000ff", "estado": "sin_stock"}, {"producto_id": "b1000000-0000-0000-0000-0000000000fe", "estado": "stock_bajo"}]'::jsonb, 1, 1);

select is(public.cerrar_resumen_reposicion('e2000000-0000-0000-0000-000000000001', true), 'enviado', 'el cierre de la reposición sigue devolviendo enviado');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_reposicion'), 3,
  'la notificación llega a quienes editan Stock (dos administradores y el operador)');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_reposicion' and user_id = 'a1000000-0000-0000-0000-000000000004'), 0,
  'no a quien solo lee Stock');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_reposicion' and user_id = 'a2000000-0000-0000-0000-000000000001'), 0,
  'ni a otra organización');
select is((select datos from public.avisos_pendientes where tipo_aviso = 'resumen_reposicion' limit 1), '{"Productos": 2}'::jsonb, 'dice cuántos productos trae');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_reposicion' and destino = '/stock' and estado = 'solo_campana'), 3, 'todas llevan a /stock y son solo_campana');

update dominio.stock_avisos_reposicion set estado = 'pendiente' where id = 'e2000000-0000-0000-0000-000000000001';
select is(public.cerrar_resumen_reposicion('e2000000-0000-0000-0000-000000000001', true), 'enviado', 'un reintento del cierre cierra de nuevo');
select is((select count(*)::int from public.avisos_pendientes where tipo_aviso = 'resumen_reposicion'), 3, 'sin duplicar la notificación');

-- ============================================================================
-- RF-NOT-04-8: un fallo al notificar no impide cerrar el resumen
-- ============================================================================
insert into dominio.resumen_semanal_envios (id, organizacion_id, semana_desde, semana_hasta, estado) values
  ('e1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', '2026-06-22', '2026-06-28', 'pendiente');
create function public.zz_falla_avisos() returns trigger language plpgsql as $$
begin
  raise exception 'falla simulada al avisar';
end $$;
create trigger zz_falla_avisos before insert on public.avisos_pendientes
  for each row when (new.tipo_aviso = 'resumen_semanal') execute function public.zz_falla_avisos();
select is(public.cerrar_resumen_semanal('e1000000-0000-0000-0000-000000000004', true), 'enviado', 'el cierre sale bien aunque falle la notificación');
select is((select estado from dominio.resumen_semanal_envios where id = 'e1000000-0000-0000-0000-000000000004'), 'enviado', 'y el resumen queda enviado');
drop trigger zz_falla_avisos on public.avisos_pendientes;
drop function public.zz_falla_avisos();

-- Lo mismo para la reposición.
insert into dominio.stock_avisos_reposicion (id, organizacion_id, estado, productos) values
  ('e2000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'pendiente', '[]'::jsonb);
create function public.zz_falla_repo() returns trigger language plpgsql as $$
begin
  raise exception 'falla simulada al avisar';
end $$;
create trigger zz_falla_repo before insert on public.avisos_pendientes
  for each row when (new.tipo_aviso = 'resumen_reposicion') execute function public.zz_falla_repo();
select is(public.cerrar_resumen_reposicion('e2000000-0000-0000-0000-000000000002', true), 'enviado', 'el cierre de la reposición sale bien aunque falle la notificación');
select is((select estado from dominio.stock_avisos_reposicion where id = 'e2000000-0000-0000-0000-000000000002'), 'enviado', 'y el resumen queda enviado');
drop trigger zz_falla_repo on public.avisos_pendientes;
drop function public.zz_falla_repo();

-- ============================================================================
-- Retención: el barrido de su organización borra lo solo_campana de más de 90 días (CA-NOT-04-10)
-- ============================================================================
delete from public.avisos_pendientes;
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, estado, creado_en) values
  ('b0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'resumen_semanal', gen_random_uuid(), 'solo_campana', now() - interval '100 days'),
  ('b0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana', now() - interval '100 days'),
  ('b0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana', now() - interval '1 day'),
  ('b0000000-0000-0000-0000-000000000004', '22222222-2222-2222-2222-222222222222', 'a2000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana', now() - interval '100 days'),
  ('b0000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), 'enviado', now() - interval '100 days');

select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.avisos_pendientes where id in ('b0000000-0000-0000-0000-000000000001', 'b0000000-0000-0000-0000-000000000002')), 0,
  'se borran las filas solo_campana de más de 90 días (de una alerta y del resumen semanal)');
select is((select count(*)::int from public.avisos_pendientes where id = 'b0000000-0000-0000-0000-000000000003'), 1, 'lo reciente se conserva');
select is((select count(*)::int from public.avisos_pendientes where id = 'b0000000-0000-0000-0000-000000000004'), 1, 'lo de otra organización no se toca');
select is((select count(*)::int from public.avisos_pendientes where id = 'b0000000-0000-0000-0000-000000000005'), 1, 'la cola de correo tampoco');

-- ============================================================================
-- La campana lista lo de los últimos 90 días; el conteo suma todo tipo
-- ============================================================================
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, estado, creado_en) values
  ('b0000000-0000-0000-0000-000000000006', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(), 'solo_campana', now() - interval '91 days'),
  ('b0000000-0000-0000-0000-000000000007', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'resumen_reposicion', gen_random_uuid(), 'solo_campana', now() - interval '2 days');
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((public.listar_notificaciones(50) ->> 'total')::int, 2, 'la lista trae solo lo de los últimos 90 días (no el de 91 ni la cola vieja)');
select is(public.contar_notificaciones_sin_leer(), 2, 'y el conteo de sin leer coincide, con alertas y resúmenes incluidos');
reset role;

-- El dólar sin cargar solo se lista y cuenta con edición de la cotización, aunque el aviso ya exista (bajaron el permiso).
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'operador', 'cotizacion_dolar', 'edicion')
on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, estado) values
  ('b0000000-0000-0000-0000-000000000008', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000003', 'alerta_dolar_sin_cargar', gen_random_uuid(), 'solo_campana');
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.contar_notificaciones_sin_leer(), 1, 'con edición de la cotización el aviso del dólar cuenta');
reset role;
update public.permisos_rol set nivel = 'lectura'
 where organizacion_id = '11111111-1111-1111-1111-111111111111' and rol_id = 'operador' and seccion = 'cotizacion_dolar';
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000003', 'role', 'authenticated')::text, true);
set local role authenticated;
select is(public.contar_notificaciones_sin_leer(), 0, 'con solo lectura el aviso del dólar ya no cuenta');
select is((public.listar_notificaciones(50) ->> 'total')::int, 0, 'ni se lista');
reset role;

-- El episodio abierto de una alerta que sigue viva no se borra por viejo ni se vuelve a notificar como nuevo.
insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace)
  values ('11111111-1111-1111-1111-111111111111', null, 'sin_stock', 'stock', 3, '/stock');
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, datos, estado, creado_en, clave_episodio, leido_en) values
  ('b0000000-0000-0000-0000-000000000009', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_sin_stock', gen_random_uuid(),
   '{"Cantidad": 3}', 'solo_campana', now() - interval '120 days', 'alerta:sin_stock:org', now() - interval '100 days');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000001' and clave_episodio = 'alerta:sin_stock:org'), 1,
  'el aviso viejo de una alerta viva se conserva y no nace otro');
select set_config('request.jwt.claims', json_build_object('sub', 'a1000000-0000-0000-0000-000000000001', 'role', 'authenticated')::text, true);
set local role authenticated;
select is((select count(*)::int from jsonb_array_elements(public.listar_notificaciones(50) -> 'items') i where i ->> 'id' = 'b0000000-0000-0000-0000-000000000009'), 1,
  'y la campana lo sigue listando');
reset role;

-- Un recálculo idéntico no reescribe el aviso sin leer; un cambio real sí.
create temp table antes as
  select ctid::text as fila_antes, datos from public.avisos_pendientes
   where user_id = 'a1000000-0000-0000-0000-000000000002' and tipo_aviso = 'alerta_sin_stock';
select is((select count(*)::int from antes), 1, 'la segunda persona administradora tiene su aviso de la alerta viva');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select a.ctid::text from public.avisos_pendientes a where a.user_id = 'a1000000-0000-0000-0000-000000000002' and a.tipo_aviso = 'alerta_sin_stock'),
  (select fila_antes from antes), 'un recálculo sin cambios no reescribe la fila');
update dominio.alertas_inicio set cantidad = 4 where organizacion_id = '11111111-1111-1111-1111-111111111111' and tipo = 'sin_stock';
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select datos from public.avisos_pendientes where user_id = 'a1000000-0000-0000-0000-000000000002' and tipo_aviso = 'alerta_sin_stock'),
  '{"Cantidad": 4}'::jsonb, 'un cambio de cantidad sí la actualiza');

-- Purga de los avisos descartados de alertas: solo los de más de 90 días, de su organización y con marca de descarte.
insert into public.avisos_pendientes (id, organizacion_id, user_id, tipo_aviso, grupo_id, estado, descartado_en, creado_en) values
  ('b0000000-0000-0000-0000-0000000000a1', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_faltantes', gen_random_uuid(), 'descartado', now() - interval '100 days', now() - interval '101 days'),
  ('b0000000-0000-0000-0000-0000000000a2', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'alerta_faltantes', gen_random_uuid(), 'descartado', now() - interval '1 day', now() - interval '2 days'),
  ('b0000000-0000-0000-0000-0000000000a3', '11111111-1111-1111-1111-111111111111', 'a1000000-0000-0000-0000-000000000001', 'consulta_nueva', gen_random_uuid(), 'descartado', null, now() - interval '101 days'),
  ('b0000000-0000-0000-0000-0000000000a4', '22222222-2222-2222-2222-222222222222', 'a2000000-0000-0000-0000-000000000001', 'alerta_faltantes', gen_random_uuid(), 'descartado', now() - interval '100 days', now() - interval '101 days');
select private.avisar_alertas_inicio('11111111-1111-1111-1111-111111111111');
select is((select count(*)::int from public.avisos_pendientes where id = 'b0000000-0000-0000-0000-0000000000a1'), 0, 'se purga el descartado de una alerta de más de 90 días');
select is((select count(*)::int from public.avisos_pendientes where id in ('b0000000-0000-0000-0000-0000000000a2', 'b0000000-0000-0000-0000-0000000000a3')), 2,
  'se conservan el descartado reciente y el de la cola de correo (sin marca de descarte)');
select is((select count(*)::int from public.avisos_pendientes where id = 'b0000000-0000-0000-0000-0000000000a4'), 1, 'y no se toca el de otra organización');

-- La campana no exige correo: una persona administradora sin correo recibe el resumen, aunque el correo no le llegue.
insert into auth.users (id) values ('a1000000-0000-0000-0000-000000000005');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('a1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo');
select is((select count(*)::int from private.usuarios_resumen_semanal('11111111-1111-1111-1111-111111111111') u(user_id) where u.user_id = 'a1000000-0000-0000-0000-000000000005'), 1,
  'la persona sin correo figura entre quienes reciben el resumen en la campana');
select is(coalesce(array_length(private.destinatarios_resumen_semanal('11111111-1111-1111-1111-111111111111'), 1), 0), 1,
  'pero el correo sigue yendo solo a quien tiene correo y no lo apagó');
select is(has_function_privilege('anon', 'private.usuarios_resumen_semanal(uuid)', 'execute')
       or has_function_privilege('authenticated', 'private.usuarios_resumen_semanal(uuid)', 'execute')
       or has_function_privilege('anon', 'private.usuarios_resumen_reposicion(uuid)', 'execute')
       or has_function_privilege('authenticated', 'private.usuarios_resumen_reposicion(uuid)', 'execute'), false,
  'las funciones de personas de los resúmenes no las ejecuta la app');

select * from finish();
rollback;
