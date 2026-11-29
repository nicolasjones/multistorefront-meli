-- Lote 102 (MSF-599, MSF-654 y MSF-655, decimosexta ola): las RPC del aviso al cliente, el enlace de seguimiento, los ítems y adjuntos de
-- una reparación y la imagen del newsletter contestan `PT404` (HTTP 404) cuando el dato no existe y `PT409` (HTTP 409) cuando el estado
-- no admite la acción (antes `P0002` y `55000`, HTTP 500), con el mismo mensaje de negocio de siempre. Los auxiliares de `private` que
-- lanzan el código en nombre de `agregar_item_reparacion`, `registrar_adjunto_reparacion` y de las RPC del newsletter también cambian
-- (`bloquear_reparacion_para_items`, `bloquear_reparacion_para_adjuntos`, `exigir_admin_newsletter`, `armar_bloques_newsletter`).
-- `reintentar_entrega_api` y `guardar_reparto_comision` tienen su afirmación en `api_seguimientos` y `service_comisiones`. Se comprueba
-- también lo que NO cambia: el `55000` de bandera apagada del newsletter, los `22023`, y la firma y los permisos de las funciones.
-- Fixture como postgres; verificaciones como «authenticated» con request.jwt.claims, igual que PostgREST.
begin;

select plan(26);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('e1000000-0000-0000-0000-000000000001', 'administrador@example.com'),
  ('e2000000-0000-0000-0000-000000000001', 'admin-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'San Javucho'),
  ('a2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Empresa Dos');
insert into dominio.clientes (id, organizacion_id, numero, nombre, tipo, correo) values
  ('c5000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 10, 'Ana Pérez', 'minorista', 'ana@example.com');

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
grant execute on function pg_temp.como(uuid) to public;

create temp table datos as
  select (select id from dominio.modelos_equipo where organizacion_id = '11111111-1111-1111-1111-111111111111' and equipo = 'Nintendo Switch' and modelo = 'Estándar') as modelo_uno;
grant select on datos to public;
create temp table reps (clave text primary key, id uuid);
grant select, insert on reps to public;

select pg_temp.como('e1000000-0000-0000-0000-000000000001');
insert into reps (clave, id)
select c, (public.crear_reparacion('a1000000-0000-0000-0000-000000000001', 'c5000000-0000-0000-0000-000000000001', (select modelo_uno from datos))->>'id')::uuid
from unnest(array['viva', 'anulada']) c;
select public.anular_reparacion((select id from reps where clave = 'anulada'), 'Se canceló');

-- ============================================================================
-- Aviso al cliente y avisos de una reparación
-- ============================================================================
select throws_ok($$select public.avisar_cliente_reparacion('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'La reparación no existe', 'avisar_cliente_reparacion: una reparación inexistente responde 404');
select throws_ok(format($$select public.avisar_cliente_reparacion(%L)$$, (select id from reps where clave = 'anulada')),
  'PT409', 'La reparación está anulada: no se puede avisar al cliente', 'avisar_cliente_reparacion: una reparación anulada responde 409');
select throws_ok($$select public.avisar_cliente_whatsapp('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'La reparación no existe', 'avisar_cliente_whatsapp: una reparación inexistente responde 404');
select throws_ok(format($$select public.avisar_cliente_whatsapp(%L)$$, (select id from reps where clave = 'anulada')),
  'PT409', 'La reparación está anulada: no se puede avisar al cliente', 'avisar_cliente_whatsapp: una reparación anulada responde 409');
select throws_ok($$select * from public.avisos_de_reparacion('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'La reparación no existe', 'avisos_de_reparacion: una reparación inexistente responde 404');
select throws_ok(format($$select public.avisar_cliente_reparacion(%L, '99999999-9999-9999-9999-999999999999')$$, (select id from reps where clave = 'viva')),
  '22023', 'El estado no existe', 'avisar_cliente_reparacion: un estado inexistente sigue con 22023');

-- ============================================================================
-- Enlace de seguimiento
-- ============================================================================
select throws_ok($$select public.obtener_enlace_consulta('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'La reparación no existe', 'obtener_enlace_consulta: una reparación inexistente responde 404');
select throws_ok($$select public.regenerar_enlace_consulta('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'La reparación no existe', 'regenerar_enlace_consulta: una reparación inexistente responde 404');

-- ============================================================================
-- Ítems y adjuntos de una reparación (auxiliares bloquear_reparacion_para_items y bloquear_reparacion_para_adjuntos)
-- ============================================================================
select throws_ok($$select public.quitar_item_reparacion('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'El ítem no existe', 'quitar_item_reparacion: un ítem inexistente responde 404');
select throws_ok($$select public.agregar_item_reparacion('99999999-9999-9999-9999-999999999999', 'mano_obra', 'Mano de obra', null, 1, 100)$$,
  'PT404', 'La reparación no existe', 'agregar_item_reparacion: una reparación inexistente responde 404 (auxiliar)');
select throws_ok(format($$select public.agregar_item_reparacion(%L, 'mano_obra', 'Mano de obra', null, 1, 100)$$, (select id from reps where clave = 'anulada')),
  'PT409', 'La reparación está anulada: los ítems son de solo lectura', 'agregar_item_reparacion: una reparación anulada responde 409 (auxiliar)');
select throws_ok($$select public.quitar_adjunto_reparacion('99999999-9999-9999-9999-999999999999')$$,
  'PT404', 'El adjunto no existe', 'quitar_adjunto_reparacion: un adjunto inexistente responde 404');
select throws_ok($$select public.registrar_adjunto_reparacion('99999999-9999-9999-9999-999999999999', 'x/y/z.png', 'z.png', 'image/png', 10)$$,
  'PT404', 'La reparación no existe', 'registrar_adjunto_reparacion: una reparación inexistente responde 404 (auxiliar)');
select throws_ok(format($$select public.registrar_adjunto_reparacion(%L, 'x/y/z.png', 'z.png', 'image/png', 10)$$, (select id from reps where clave = 'anulada')),
  'PT409', 'La reparación está anulada: los adjuntos son de solo lectura', 'registrar_adjunto_reparacion: una reparación anulada responde 409 (auxiliar)');

-- ============================================================================
-- Newsletter (auxiliar exigir_admin_newsletter) e imagen del newsletter
-- ============================================================================
select throws_ok($$select public.guardar_newsletter_configuracion('a2000000-0000-0000-0000-000000000001', true)$$,
  'PT404', 'La tienda no existe', 'guardar_newsletter_configuracion: la tienda de otra organización responde 404');
select throws_ok($$select public.vista_previa_newsletter('a2000000-0000-0000-0000-000000000001', 'Hola', true, true)$$,
  'PT404', 'La tienda no existe', 'vista_previa_newsletter: la tienda de otra organización responde 404');
select throws_ok($$select public.solicitar_prueba_newsletter('a2000000-0000-0000-0000-000000000001', 'X', 'Hola', false, false)$$,
  'PT404', 'La tienda no existe', 'solicitar_prueba_newsletter: la tienda de otra organización responde 404');
select throws_ok($$select public.productos_para_imagenes_newsletter('a2000000-0000-0000-0000-000000000001', true, true)$$,
  'PT404', 'La tienda no existe', 'productos_para_imagenes_newsletter: la tienda de otra organización responde 404');
select throws_ok($$select public.guardar_newsletter_configuracion(null, true)$$,
  'PT404', 'La tienda no existe', 'guardar_newsletter_configuracion: sin tienda responde 404 (rechazo del cuerpo)');
select throws_ok($$select public.productos_para_imagenes_newsletter(null, true, true)$$,
  'PT404', 'La tienda no existe', 'productos_para_imagenes_newsletter: sin tienda responde 404 (rechazo del cuerpo)');
select throws_ok($$select public.registrar_imagen_newsletter('a2000000-0000-0000-0000-000000000001', gen_random_uuid(), gen_random_uuid(), 'https://x.example/a.webp')$$,
  'PT404', 'La tienda no existe', 'registrar_imagen_newsletter: la tienda de otra organización responde 404');
select throws_ok($$select public.registrar_imagen_newsletter('a1000000-0000-0000-0000-000000000001', '99999999-9999-9999-9999-999999999999', gen_random_uuid(), 'https://x.example/a.webp')$$,
  'PT404', 'El producto no existe', 'registrar_imagen_newsletter: un producto inexistente responde 404');

-- ============================================================================
-- Lo que NO cambia
-- ============================================================================
select throws_ok($$select public.guardar_newsletter_configuracion('a1000000-0000-0000-0000-000000000001', true)$$,
  '55000', 'El newsletter no está habilitado en este entorno', 'guardar_newsletter_configuracion: con la bandera apagada sigue con 55000');
reset role;
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'public' and p.proname in ('avisar_cliente_reparacion', 'avisar_cliente_whatsapp', 'avisos_de_reparacion',
              'obtener_enlace_consulta', 'regenerar_enlace_consulta', 'quitar_item_reparacion', 'quitar_adjunto_reparacion',
              'registrar_imagen_newsletter', 'reintentar_entrega_api', 'guardar_reparto_comision')
              and p.prosecdef and p.proconfig = array['search_path=""'] and has_function_privilege('authenticated', p.oid, 'execute')
              and not has_function_privilege('anon', p.oid, 'execute')), 10,
  'las diez RPC conservan security definer, search_path vacío, EXECUTE para authenticated y ninguno para anon');
select is((select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
            where n.nspname = 'private' and p.proname in ('bloquear_reparacion_para_items', 'bloquear_reparacion_para_adjuntos', 'exigir_admin_newsletter', 'armar_bloques_newsletter')
              and p.prosecdef and not has_function_privilege('authenticated', p.oid, 'execute') and not has_function_privilege('anon', p.oid, 'execute')), 4,
  'los cuatro auxiliares de private siguen sin EXECUTE para authenticated ni anon');
select is(
  (select count(*)::int from pg_proc p join pg_namespace n on n.oid = p.pronamespace
    where n.nspname in ('public', 'private')
      and p.proname in ('avisar_cliente_reparacion', 'avisar_cliente_whatsapp', 'avisos_de_reparacion', 'obtener_enlace_consulta',
        'regenerar_enlace_consulta', 'quitar_item_reparacion', 'quitar_adjunto_reparacion', 'registrar_imagen_newsletter',
        'guardar_newsletter', 'guardar_newsletter_configuracion', 'solicitar_prueba_newsletter', 'vista_previa_newsletter',
        'productos_para_imagenes_newsletter', 'bloquear_reparacion_para_items', 'bloquear_reparacion_para_adjuntos',
        'exigir_admin_newsletter', 'armar_bloques_newsletter')
      and (p.prosrc ~ 'errcode\s*=\s*''P0002'''
           or (p.prosrc ~ 'errcode\s*=\s*''55000''' and p.proname !~ 'newsletter'))), 0,
  'ninguna de las funciones migradas conserva P0002, ni 55000 salvo el de bandera apagada del newsletter');

select * from finish();
rollback;
