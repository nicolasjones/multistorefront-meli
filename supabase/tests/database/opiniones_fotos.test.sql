-- MSF-1091 · F-OPI-22 (MSF-1094). CA-301…CA-307: fotos en las opiniones de la tienda.
--   * Tabla `dominio.opiniones_fotos`: RLS sin acceso de API, `service_role`, cascadas sin huérfanos, `orden` 1–3 único, exportación total.
--   * RPC de la cuenta (reservar / confirmar / quitar): `sin_acceso` idéntico, máximo 3 con la fila de la opinión bloqueada, la opinión
--     vuelve a `pendiente` solo al CONFIRMAR o al quitar una confirmada (la reserva y su liberación no cambian el estado), reservas
--     vencidas, tres fallos seguidos no bloquean, cupo `foto|<cuenta>`.
--   * Ruta y firma (solo `service_role`): `anon`/otra cuenta/otra tienda no obtienen ruta; nada sin confirmar ni sin aceptar sale a un tercero.
--   * Lecturas (ficha y «Mis opiniones»): `fotos` con `foto_id` y `orden`, sin rutas.
--   * Barrido (`rutas_fotos_vigentes`) y Administrador de la organización; `storage.objects` sin políticas de escritura.
--   * Catálogo de `anon`: ninguna de las funciones nuevas es ejecutable por `anon`.
begin;

select plan(120);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into auth.users (id, email) values
  ('f5000000-0000-0000-0000-000000000001', 'cli-a@example.com'),
  ('f5000000-0000-0000-0000-000000000002', 'cli-b@example.com'),
  ('f5000000-0000-0000-0000-000000000003', 'suspendida@example.com'),
  ('f5000000-0000-0000-0000-000000000005', 'panel@example.com'),
  ('f5000000-0000-0000-0000-000000000006', 'cli-x@example.com'),
  ('f5000000-0000-0000-0000-000000000007', 'cli-a2@example.com'),
  ('f5000000-0000-0000-0000-000000000008', 'panel-dos@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id, estado) values
  ('f5000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'administrador', 'activo'),
  ('f5000000-0000-0000-0000-000000000008', '22222222-2222-2222-2222-222222222222', 'administrador', 'activo');
insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A', true),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B', true),
  ('e1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Tienda pausada', false),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda X', true);
insert into dominio.tiendas (organizacion_id, empresa_id, dominio) values
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'fot-a.ejemplo.com'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'fot-b.ejemplo.com'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000003', 'fot-p.ejemplo.com'),
  ('22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'fot-x.ejemplo.com');
-- P1 y P2 visibles en A (P1 también en B); P5 de otra organización.
insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista, moneda, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Alfa', 'SKU-ALFA', 1000, 'ARS', true),
  ('a1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Beta', 'SKU-BETA', 2000, 'ARS', true),
  ('a2000000-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'Otra organización', 'SKU-OTR', 500, 'ARS', true);
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('a1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('a2000000-0000-0000-0000-000000000005', 'e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222');
insert into dominio.existencias (producto_id, organizacion_id, cantidad)
select p.id, p.organizacion_id, 7 from dominio.productos p
on conflict (producto_id) do update set cantidad = excluded.cantidad;

insert into dominio.clientes (id, organizacion_id, numero, nombre, correo, tipo) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 910, 'Valeria Sánchez', 'v@example.com', 'minorista'),
  ('c1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 911, 'Bruno Díaz', 'b@example.com', 'minorista'),
  ('c1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 912, 'Suspendida Ejemplo', 'su@example.com', 'minorista'),
  ('c1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 914, 'Carla Gómez', 'c@example.com', 'minorista'),
  ('c2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 910, 'Xavier Otro', 'x@example.com', 'minorista');
insert into clientes_empresas (cliente_id, empresa_id, organizacion_id) values
  ('c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('c1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('c1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('c1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('c2000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222');
insert into cuentas_cliente (id, organizacion_id, cliente_id, empresa_id, auth_user_id, estado) values
  ('ca000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000001', 'activa'),
  ('ca000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000002', 'f5000000-0000-0000-0000-000000000002', 'activa'),
  ('ca000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000003', 'suspendida'),
  ('ca000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'c1000000-0000-0000-0000-000000000005', 'e1000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000007', 'activa'),
  ('ca000000-0000-0000-0000-000000000009', '22222222-2222-2222-2222-222222222222', 'c2000000-0000-0000-0000-000000000001', 'e2000000-0000-0000-0000-000000000001', 'f5000000-0000-0000-0000-000000000006', 'activa');

-- Opiniones (O1 aceptada de A; O2 pendiente y O3 rechazada de A2; O4 pendiente de la cuenta de la tienda B; O5 de otra organización).
insert into dominio.opiniones_producto (id, organizacion_id, empresa_id, cuenta_cliente_id, producto_id, puntuacion, comentario, estado, motivo_rechazo, moderada_por, moderada_en) values
  ('0c000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000001', 5, 'Excelente producto, muy recomendable', 'aceptada', null, 'f5000000-0000-0000-0000-000000000005', now()),
  ('0c000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000001', 4, 'Cumple con lo que promete', 'pendiente', null, null, null),
  ('0c000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000005', 'a1000000-0000-0000-0000-000000000002', 2, 'No me gustó cómo viene armado', 'rechazada', 'No cumple las pautas', 'f5000000-0000-0000-0000-000000000005', now()),
  ('0c000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'ca000000-0000-0000-0000-000000000002', 'a1000000-0000-0000-0000-000000000001', 3, 'Está bien para el precio que tiene', 'pendiente', null, null, null),
  ('0c000000-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'ca000000-0000-0000-0000-000000000009', 'a2000000-0000-0000-0000-000000000005', 5, 'Muy buena calidad de materiales', 'pendiente', null, null, null);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
end $$;
create function pg_temp.servicio() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'service_role')::text, true);
  set local role service_role;
end $$;
create function pg_temp.ip(n integer) returns void language sql as $$
  select set_config('request.headers', json_build_object('x-forwarded-for', '10.9.0.' || n)::text, true);
$$;
create temp table res (k text primary key, v jsonb);
grant all on res to public;
select pg_temp.ip(1);

-- ---------------------------------------------------------------------------
-- Tabla, acceso y exportación (CA-307)
-- ---------------------------------------------------------------------------
select ok(to_regclass('dominio.opiniones_fotos') is not null, 'la tabla dominio.opiniones_fotos existe');
select ok((select relrowsecurity from pg_class where oid = 'dominio.opiniones_fotos'::regclass), 'RLS activada');
select is(has_table_privilege('anon', 'dominio.opiniones_fotos', 'select')
          or has_table_privilege('authenticated', 'dominio.opiniones_fotos', 'select')
          or has_table_privilege('anon', 'dominio.opiniones_fotos', 'insert')
          or has_table_privilege('authenticated', 'dominio.opiniones_fotos', 'insert')
          or has_table_privilege('authenticated', 'dominio.opiniones_fotos', 'update')
          or has_table_privilege('authenticated', 'dominio.opiniones_fotos', 'delete'), false,
          'anon y authenticated no tienen privilegios sobre la tabla');
select is(has_table_privilege('service_role', 'dominio.opiniones_fotos', 'select')
          and has_table_privilege('service_role', 'dominio.opiniones_fotos', 'insert')
          and has_table_privilege('service_role', 'dominio.opiniones_fotos', 'update')
          and has_table_privilege('service_role', 'dominio.opiniones_fotos', 'delete'), true,
          'service_role opera la tabla');
select is((select count(*)::int from pg_policy where polrelid = 'dominio.opiniones_fotos'::regclass and polname <> 'opiniones_fotos_denegar_todo'),
  0, 'sin políticas de acceso (solo la que deniega todo)');
select is((select count(*)::int from private.conjuntos_exportacion_total() c where c.esquema = 'dominio' and c.tabla = 'opiniones_fotos'),
  1, 'la tabla entra en la exportación total');
select is((select count(*)::int from private.exportacion_total_columnas d
            where d.esquema = 'dominio' and d.tabla = 'opiniones_fotos' and d.exportar),
  (select count(*)::int from information_schema.columns c where c.table_schema = 'dominio' and c.table_name = 'opiniones_fotos'),
  'toda columna de la tabla tiene decisión de exportación (ninguna lleva la ruta)');

-- Bucket privado y políticas de storage
select is((select row(public, file_size_limit, allowed_mime_types)::text from storage.buckets where id = 'opiniones-fotos'),
  row(false, 5242880::bigint, array['image/jpeg', 'image/png', 'image/webp']::text[])::text, 'bucket privado de 5 MB, solo JPG, PNG y WebP');
select is((select count(*)::int from pg_policy p
            where p.polrelid = 'storage.objects'::regclass
              and p.polcmd in ('a', 'w', 'd', '*')
              and coalesce(pg_get_expr(p.polqual, p.polrelid), '') || coalesce(pg_get_expr(p.polwithcheck, p.polrelid), '') like '%opiniones-fotos%'),
  0, 'ninguna política de insert, update ni delete sobre el bucket para anon ni authenticated');
select is((select count(*)::int from pg_policy p
            where p.polrelid = 'storage.objects'::regclass and p.polcmd = 'r' and p.polname = 'opiniones_fotos_select'
              and p.polroles = array['authenticated'::regrole::oid]),
  1, 'una sola política de lectura del bucket, solo para authenticated');

-- Privilegios de las funciones
select is((select bool_or(has_function_privilege('anon', f, 'execute')) from unnest(array[
    'publico.reservar_foto_opinion_por_dominio(text, uuid)',
    'publico.confirmar_foto_opinion_por_dominio(text, uuid, text)',
    'publico.quitar_foto_opinion_por_dominio(text, uuid)',
    'public.ruta_foto_opinion(uuid)',
    'public.foto_opinion_para_firmar(text, uuid, uuid)',
    'public.limite_foto_visitante(text)',
    'public.rutas_fotos_vigentes(uuid)',
    'public.organizacion_del_administrador(uuid)']) f),
  false, 'anon no ejecuta ninguna función nueva (el catálogo de anon no cambia)');
select is((select bool_and(has_function_privilege('authenticated', f, 'execute')) from unnest(array[
    'publico.reservar_foto_opinion_por_dominio(text, uuid)',
    'publico.confirmar_foto_opinion_por_dominio(text, uuid, text)',
    'publico.quitar_foto_opinion_por_dominio(text, uuid)']) f),
  true, 'authenticated ejecuta las tres RPC de la cuenta');
select is((select bool_or(has_function_privilege('authenticated', f, 'execute')) from unnest(array[
    'public.ruta_foto_opinion(uuid)',
    'public.foto_opinion_para_firmar(text, uuid, uuid)',
    'public.limite_foto_visitante(text)',
    'public.rutas_fotos_vigentes(uuid)',
    'public.organizacion_del_administrador(uuid)']) f),
  false, 'authenticated no ejecuta las funciones de ruta, firma y barrido');
select is((select bool_and(has_function_privilege('service_role', f, 'execute')) from unnest(array[
    'public.ruta_foto_opinion(uuid)',
    'public.foto_opinion_para_firmar(text, uuid, uuid)',
    'public.limite_foto_visitante(text)',
    'public.rutas_fotos_vigentes(uuid)',
    'public.organizacion_del_administrador(uuid)']) f),
  true, 'service_role ejecuta las cinco de la Edge Function');
select is((select bool_and(p.prosecdef and p.proconfig = array['search_path=""'])
             from pg_proc p
            where (p.pronamespace = 'publico'::regnamespace
                   and p.proname in ('reservar_foto_opinion_por_dominio', 'confirmar_foto_opinion_por_dominio', 'quitar_foto_opinion_por_dominio'))
               or (p.pronamespace = 'public'::regnamespace
                   and p.proname in ('ruta_foto_opinion', 'foto_opinion_para_firmar', 'limite_foto_visitante', 'rutas_fotos_vigentes', 'organizacion_del_administrador'))),
  true, 'las ocho son security definer con search_path vacío');

-- ---------------------------------------------------------------------------
-- Bandera apagada: nada se reserva ni gasta cupo (CA-306)
-- ---------------------------------------------------------------------------
select is((select activa from public.banderas_plataforma where clave = 'tienda_opiniones'), false, 'la bandera nace apagada');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'bandera apagada: sin_acceso');
reset role;
select is((select count(*)::int from dominio.opiniones_fotos) + (select count(*)::int from public.limite_pedidos_publicos),
  0, 'bandera apagada: no reservó nada ni gastó cupo');

update public.banderas_plataforma set activa = true where clave = 'tienda_opiniones';

-- ---------------------------------------------------------------------------
-- sin_acceso idéntico para quien no es la cuenta autora (CA-302)
-- ---------------------------------------------------------------------------
select pg_temp.como('f5000000-0000-0000-0000-000000000002');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'la cuenta de la tienda B no reserva en la tienda A');
select pg_temp.como('f5000000-0000-0000-0000-000000000003');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'cuenta suspendida');
select pg_temp.como('f5000000-0000-0000-0000-000000000005');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'usuario del panel');
select pg_temp.como('f5000000-0000-0000-0000-000000000006');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'cuenta de otra organización');
select pg_temp.anonimo();
select throws_ok($$ select publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001') $$,
  '42501', null, 'anon no puede ejecutar la RPC (sin sesión no hay cuenta)');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.reservar_foto_opinion_por_dominio('desconocido.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'host desconocido');
select is(publico.reservar_foto_opinion_por_dominio('fot-p.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'tienda pausada');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000004'),
  '{"estado":"sin_acceso"}'::jsonb, 'la opinión de otra cuenta de otra tienda: el mismo sin_acceso');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000005'),
  '{"estado":"sin_acceso"}'::jsonb, 'la opinión de otra organización: el mismo sin_acceso');
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"sin_acceso"}'::jsonb, 'la opinión de otra cuenta de la misma tienda: el mismo sin_acceso');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', 'ffffffff-ffff-ffff-ffff-ffffffffffff'),
  '{"estado":"sin_acceso"}'::jsonb, 'opinión inexistente: el mismo sin_acceso');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', null), '{"estado":"invalido"}'::jsonb, 'sin opinión: invalido');
reset role;
select is((select count(*)::int from dominio.opiniones_fotos), 0, 'ninguna de esas llamadas dejó una reserva');

-- ---------------------------------------------------------------------------
-- Reservar: orden, máximo de 3 y la reserva no cambia el estado (CA-303)
-- ---------------------------------------------------------------------------
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
insert into res select 'f1', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001');
insert into res select 'f2', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001');
insert into res select 'f3', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001');
select is((select v ->> 'estado' from res where k = 'f1'), 'ok', 'la cuenta autora reserva');
select is((select array_agg(kk order by kk) from res r, jsonb_object_keys(r.v) kk where r.k = 'f1'), array['estado', 'foto_id', 'orden'],
  'la respuesta trae solo estado, foto_id y orden (ninguna ruta)');
select is((select array_agg((v ->> 'orden')::int order by k) from res where k in ('f1', 'f2', 'f3')), array[1, 2, 3], 'los órdenes son 1, 2 y 3');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001'),
  '{"estado":"tope"}'::jsonb, 'una cuarta reserva: tope');
reset role;
select is((select count(*)::int from dominio.opiniones_fotos where opinion_id = '0c000000-0000-0000-0000-000000000001'), 3, 'el tope no dejó una cuarta fila');
select is((select estado from dominio.opiniones_producto where id = '0c000000-0000-0000-0000-000000000001'), 'aceptada',
  'reservar no cambia el estado de la opinión');
select is((select count(*)::int from dominio.opiniones_fotos where confirmada_en is not null or extension is not null), 0,
  'las reservas no están confirmadas ni tienen extensión');
select throws_ok($$ insert into dominio.opiniones_fotos (opinion_id, organizacion_id, empresa_id, orden)
  values ('0c000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 1) $$,
  '23505', null, 'el orden es único por opinión (dos subidas paralelas no pueden tomar el mismo lugar)');
select throws_ok($$ insert into dominio.opiniones_fotos (opinion_id, organizacion_id, empresa_id, orden)
  values ('0c000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 4) $$,
  '23514', null, 'el orden no pasa de 3');
select throws_ok($$ insert into dominio.opiniones_fotos (opinion_id, organizacion_id, empresa_id, orden)
  values ('0c000000-0000-0000-0000-000000000002', '22222222-2222-2222-2222-222222222222', 'e1000000-0000-0000-0000-000000000001', 1) $$,
  '23503', null, 'la FK compuesta impide mezclar organizaciones');

-- ---------------------------------------------------------------------------
-- Una reserva no tiene firma ni ruta pública (CA-304)
-- ---------------------------------------------------------------------------
select pg_temp.servicio();
select is(public.ruta_foto_opinion((select (v ->> 'foto_id')::uuid from res where k = 'f1')),
  '11111111-1111-1111-1111-111111111111/e1000000-0000-0000-0000-000000000001/0c000000-0000-0000-0000-000000000001/' || (select v ->> 'foto_id' from res where k = 'f1'),
  'la ruta de una reserva es el prefijo sin extensión');
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'f5000000-0000-0000-0000-000000000001'),
  null, 'una reserva no se firma ni para su dueña');
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', null, null), null, 'sin foto: null');
reset role;

-- ---------------------------------------------------------------------------
-- Confirmar: la foto cuenta y la opinión vuelve a pendiente (CA-303)
-- ---------------------------------------------------------------------------
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.confirmar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'gif'),
  '{"estado":"invalido"}'::jsonb, 'una extensión que no es jpg, png ni webp: invalido');
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
select is(publico.confirmar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'jpg'),
  '{"estado":"sin_acceso"}'::jsonb, 'otra cuenta no confirma una foto ajena');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.confirmar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'jpg'),
  '{"estado":"invalido"}'::jsonb, 'confirmar sin que el archivo exista en el bucket: invalido');
reset role;
select is((select confirmada_en is null and extension is null from dominio.opiniones_fotos where id = (select (v ->> 'foto_id')::uuid from res where k = 'f1')), true,
  'y la reserva sigue sin confirmar');
-- El archivo lo crea la función de borde (service_role); acá se simula con la ruta <org>/<empresa>/<opinión>/<foto>.jpg.
insert into storage.objects (bucket_id, name)
select 'opiniones-fotos', f.organizacion_id::text || '/' || f.empresa_id::text || '/' || f.opinion_id::text || '/' || f.id::text || '.jpg'
  from dominio.opiniones_fotos f where f.id = (select (v ->> 'foto_id')::uuid from res where k = 'f1');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.confirmar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'jpg'),
  '{"estado":"ok"}'::jsonb, 'la cuenta autora confirma con la extensión detectada y el archivo presente');
reset role;
select is((select row(estado, moderada_por, moderada_en)::text from dominio.opiniones_producto where id = '0c000000-0000-0000-0000-000000000001'),
  row('pendiente', null::uuid, null::timestamptz)::text, 'confirmar devuelve la opinión a pendiente y limpia la moderación');
select is((select row(extension, confirmada_en is not null)::text from dominio.opiniones_fotos where id = (select (v ->> 'foto_id')::uuid from res where k = 'f1')),
  row('jpg', true)::text, 'la foto queda confirmada con su extensión');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.confirmar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'jpg'),
  '{"estado":"ok"}'::jsonb, 'confirmar otra vez es idempotente');
reset role;

-- ---------------------------------------------------------------------------
-- Ruta y firma: solo con la opinión aceptada en esa tienda, o para su dueña (CA-304, CA-305, CA-306)
-- ---------------------------------------------------------------------------
select pg_temp.servicio();
select is(public.ruta_foto_opinion((select (v ->> 'foto_id')::uuid from res where k = 'f1')),
  '11111111-1111-1111-1111-111111111111/e1000000-0000-0000-0000-000000000001/0c000000-0000-0000-0000-000000000001/' || (select v ->> 'foto_id' from res where k = 'f1') || '.jpg',
  'la ruta de una confirmada lleva la extensión');
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), null), null,
  'pendiente: un visitante sin sesión no obtiene ruta');
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'f5000000-0000-0000-0000-000000000007'), null,
  'pendiente: otra cuenta no obtiene ruta');
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'f5000000-0000-0000-0000-000000000001'),
  public.ruta_foto_opinion((select (v ->> 'foto_id')::uuid from res where k = 'f1')), 'pendiente: su dueña sí');
select is(public.foto_opinion_para_firmar('fot-b.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'f5000000-0000-0000-0000-000000000001'), null,
  'pendiente: ni su dueña la obtiene con el host de otra tienda');
reset role;

update dominio.opiniones_producto set estado = 'aceptada', moderada_por = 'f5000000-0000-0000-0000-000000000005', moderada_en = now()
 where id = '0c000000-0000-0000-0000-000000000001';
select pg_temp.servicio();
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), null),
  public.ruta_foto_opinion((select (v ->> 'foto_id')::uuid from res where k = 'f1')), 'aceptada: cualquier visitante de esa tienda obtiene la ruta');
select is(public.foto_opinion_para_firmar('fot-b.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), null), null,
  'aceptada: el host de otra tienda no la obtiene');
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f2'), null), null,
  'aceptada: una foto reservada sin confirmar no se firma');
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', 'ffffffff-ffff-ffff-ffff-ffffffffffff', null), null, 'una foto inexistente: el mismo null');
reset role;
update public.banderas_plataforma set activa = false where clave = 'tienda_opiniones';
select pg_temp.servicio();
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'f5000000-0000-0000-0000-000000000001'), null,
  'bandera apagada: no se sirve ninguna foto, ni a su dueña');
reset role;
update public.banderas_plataforma set activa = true where clave = 'tienda_opiniones';
update dominio.opiniones_producto set estado = 'rechazada', motivo_rechazo = 'No cumple las pautas'
 where id = '0c000000-0000-0000-0000-000000000001';
select pg_temp.servicio();
select is(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), null), null,
  'rechazada: el visitante deja de obtener la ruta');
select isnt(public.foto_opinion_para_firmar('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1'), 'f5000000-0000-0000-0000-000000000001'), null,
  'rechazada: su dueña sigue viendo su foto');
reset role;
update dominio.opiniones_producto set estado = 'aceptada', motivo_rechazo = null where id = '0c000000-0000-0000-0000-000000000001';

-- ---------------------------------------------------------------------------
-- Lecturas: fotos con foto_id y orden, sin rutas, solo confirmadas (CA-304, CA-305)
-- ---------------------------------------------------------------------------
-- Una foto confirmada de una opinión PENDIENTE (O2): su dueña la ve en «Mis opiniones», la ficha no.
insert into dominio.opiniones_fotos (id, opinion_id, organizacion_id, empresa_id, orden, extension, confirmada_en) values
  ('f2000000-0000-0000-0000-000000000001', '0c000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 1, 'png', now()),
  ('f2000000-0000-0000-0000-000000000002', '0c000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 2, null, null);
select pg_temp.ip(2);
select pg_temp.anonimo();
insert into res select 'ficha', publico.opiniones_producto_por_dominio('fot-a.ejemplo.com', 'a1000000-0000-0000-0000-000000000001');
reset role;
select is((select f -> 'fotos' from res r, jsonb_array_elements(r.v -> 'filas') f where r.k = 'ficha' and f ->> 'id' = '0c000000-0000-0000-0000-000000000001'),
  jsonb_build_array(jsonb_build_object('foto_id', (select v ->> 'foto_id' from res where k = 'f1'), 'orden', 1)),
  'la ficha trae solo la foto confirmada de la opinión aceptada (las reservas no salen)');
select is((select count(*)::int from res r, jsonb_array_elements(r.v -> 'filas') f where r.k = 'ficha'), 1,
  'la opinión pendiente (y su foto) no sale en la ficha');
select is(position('11111111-1111-1111-1111-111111111111' in (select v::text from res where k = 'ficha')), 0, 'la ficha no devuelve rutas ni la organización');
select is((select array_agg(x order by x) from res r, jsonb_array_elements(r.v -> 'filas') f, jsonb_object_keys(f) x where r.k = 'ficha'),
  array['comentario', 'es_mia', 'fecha', 'fotos', 'id', 'nombre_pila', 'puntuacion'], 'lista blanca de la ficha con fotos');
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
insert into res select 'mis', publico.mis_opiniones_por_dominio('fot-a.ejemplo.com');
reset role;
select is((select f -> 'fotos' from res r, jsonb_array_elements(r.v -> 'filas') f where r.k = 'mis' and f ->> 'id' = '0c000000-0000-0000-0000-000000000002'),
  jsonb_build_array(jsonb_build_object('foto_id', 'f2000000-0000-0000-0000-000000000001', 'orden', 1)),
  'Mis opiniones: la dueña ve sus fotos confirmadas aunque la opinión esté pendiente (la reserva no)');
select is((select f -> 'fotos' from res r, jsonb_array_elements(r.v -> 'filas') f where r.k = 'mis' and f ->> 'id' = '0c000000-0000-0000-0000-000000000003'),
  '[]'::jsonb, 'una opinión sin fotos trae la lista vacía');
select is(position('11111111-1111-1111-1111-111111111111' in (select v::text from res where k = 'mis')), 0, 'Mis opiniones no devuelve rutas');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is((select count(*)::int from jsonb_array_elements(publico.mis_opiniones_por_dominio('fot-a.ejemplo.com') -> 'filas') f
            where f ->> 'id' = '0c000000-0000-0000-0000-000000000002'), 0, 'otra cuenta no ve ni la opinión ni las fotos de la dueña');
reset role;

-- ---------------------------------------------------------------------------
-- Quitar: idempotente; solo una foto confirmada devuelve la opinión a pendiente (CA-302, CA-303)
-- ---------------------------------------------------------------------------
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
select is(publico.quitar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1')),
  '{"estado":"ok","borrada":false}'::jsonb, 'quitar la foto de otra cuenta responde ok con borrada=false (no distingue ajena de inexistente y no toca el archivo)');
reset role;
select is((select count(*)::int from dominio.opiniones_fotos where id = (select (v ->> 'foto_id')::uuid from res where k = 'f1')), 1,
  'la foto ajena no se borró');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.quitar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f2')),
  '{"estado":"ok","borrada":true}'::jsonb, 'quitar una reserva (fallo de subida): ok y borrada');
select is(publico.quitar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f2')),
  '{"estado":"ok","borrada":false}'::jsonb, 'quitar otra vez: idempotente, ya no hay fila que borrar');
reset role;
select is((select estado from dominio.opiniones_producto where id = '0c000000-0000-0000-0000-000000000001'), 'aceptada',
  'liberar una reserva no cambia el estado de la opinión');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is(publico.quitar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'f1')),
  '{"estado":"ok","borrada":true}'::jsonb, 'quitar una foto confirmada: ok y borrada');
reset role;
select is((select estado from dominio.opiniones_producto where id = '0c000000-0000-0000-0000-000000000001'), 'pendiente',
  'quitar una foto confirmada devuelve la opinión a pendiente');
select is((select count(*)::int from dominio.opiniones_fotos where opinion_id = '0c000000-0000-0000-0000-000000000001'), 1,
  'queda la tercera reserva');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
insert into res select 'f4', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001');
select is((select (v ->> 'orden')::int from res where k = 'f4'), 1, 'la nueva reserva toma el primer orden libre');

-- Reservas vencidas: no cuentan ni ocupan lugar (CA-303)
reset role;
update dominio.opiniones_fotos set reservada_en = now() - interval '11 minutes' where id = (select (v ->> 'foto_id')::uuid from res where k = 'f3');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
insert into res select 'f5', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001');
reset role;
select is((select count(*)::int from dominio.opiniones_fotos where id = (select (v ->> 'foto_id')::uuid from res where k = 'f3')), 0,
  'la reserva siguiente libera la vencida');
select is((select (v ->> 'orden')::int from res where k = 'f5'), 2, 'y su lugar queda disponible');

-- Tres subidas fallidas seguidas no bloquean (opinión rechazada O3)
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
insert into res select 'g1', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000003');
insert into res select 'g2', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000003');
insert into res select 'g3', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000003');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000003'), '{"estado":"tope"}'::jsonb,
  'tres reservas vigentes ocupan los tres lugares');
select is((select count(*)::int from res r where r.k in ('g1', 'g2', 'g3')
            and publico.quitar_foto_opinion_por_dominio('fot-a.ejemplo.com', (r.v ->> 'foto_id')::uuid) ->> 'estado' = 'ok'), 3,
  'las tres subidas fallan y liberan su reserva');
insert into res select 'g4', publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000003');
select is((select v ->> 'estado' from res where k = 'g4'), 'ok', 'después de tres fallos la persona puede volver a intentar');
reset role;
select is((select estado from dominio.opiniones_producto where id = '0c000000-0000-0000-0000-000000000003'), 'rechazada',
  'reservar y liberar no cambiaron el estado de la opinión rechazada');
update dominio.opiniones_fotos set reservada_en = now() - interval '11 minutes' where id = (select (v ->> 'foto_id')::uuid from res where k = 'g4');
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
select is(publico.confirmar_foto_opinion_por_dominio('fot-a.ejemplo.com', (select (v ->> 'foto_id')::uuid from res where k = 'g4'), 'webp'),
  '{"estado":"invalido"}'::jsonb, 'una reserva vencida ya no se confirma');
reset role;
select is((select estado from dominio.opiniones_producto where id = '0c000000-0000-0000-0000-000000000003'), 'rechazada',
  'y no cambia el estado de la opinión');

-- ---------------------------------------------------------------------------
-- Cupo por cuenta: 20 por minuto (CA-307)
-- ---------------------------------------------------------------------------
delete from public.limite_pedidos_publicos;
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
select is((select count(*)::int from generate_series(1, 20) n
            where publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000003') ->> 'estado' <> 'limite'), 20,
  'las primeras 20 llamadas del minuto no superan el cupo');
select is(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000003') ->> 'estado', 'limite', 'la 21.ª responde limite');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select isnt(publico.reservar_foto_opinion_por_dominio('fot-a.ejemplo.com', '0c000000-0000-0000-0000-000000000001') ->> 'estado', 'limite',
  'el cupo es por cuenta: otra cuenta no lo comparte');
reset role;

-- ---------------------------------------------------------------------------
-- Cupo de firmas por visitante: 60 por minuto, sin visitante falla cerrada (CA-307)
-- ---------------------------------------------------------------------------
delete from public.limite_pedidos_publicos;
select pg_temp.servicio();
select is((select count(*)::int from generate_series(1, 60) n where public.limite_foto_visitante('visitante-uno')), 60, 'las primeras 60 firmas están dentro del cupo');
select is(public.limite_foto_visitante('visitante-uno'), false, 'la 61.ª supera el cupo');
select is(public.limite_foto_visitante('visitante-dos'), true, 'otro visitante tiene su propio cupo');
select is(public.limite_foto_visitante(null), false, 'sin visitante identificable: falla cerrada');
select is(public.limite_foto_visitante('   '), false, 'visitante vacío: falla cerrada');
reset role;

-- ---------------------------------------------------------------------------
-- Barrido: rutas con fila vigente y Administrador de la organización (D15, CA-307)
-- ---------------------------------------------------------------------------
insert into dominio.opiniones_fotos (id, opinion_id, organizacion_id, empresa_id, orden, extension, confirmada_en) values
  ('f2000000-0000-0000-0000-000000000009', '0c000000-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 1, 'webp', now());
insert into dominio.opiniones_fotos (id, opinion_id, organizacion_id, empresa_id, orden, reservada_en) values
  ('f2000000-0000-0000-0000-00000000000a', '0c000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 1, now() - interval '30 minutes');
select pg_temp.servicio();
select is((select count(*)::int from public.rutas_fotos_vigentes('11111111-1111-1111-1111-111111111111')
            where rutas_fotos_vigentes = '11111111-1111-1111-1111-111111111111/e1000000-0000-0000-0000-000000000001/0c000000-0000-0000-0000-000000000002/f2000000-0000-0000-0000-000000000001.png'),
  1, 'una foto confirmada figura con su extensión');
select is((select count(*)::int from public.rutas_fotos_vigentes('11111111-1111-1111-1111-111111111111')
            where rutas_fotos_vigentes like '%/f2000000-0000-0000-0000-000000000002.%'),
  3, 'una reserva vigente figura con las tres extensiones posibles');
select is((select count(*)::int from public.rutas_fotos_vigentes('11111111-1111-1111-1111-111111111111') where rutas_fotos_vigentes like '22222222-%'),
  0, 'el alcance de una organización no incluye archivos de otra');
select is((select count(*)::int from public.rutas_fotos_vigentes(null) where rutas_fotos_vigentes like '22222222-%'),
  1, 'el alcance global (service_role) incluye todas las organizaciones');
select is((select count(*)::int from public.rutas_fotos_vigentes(null) where rutas_fotos_vigentes like '%/f2000000-0000-0000-0000-00000000000a.%'),
  0, 'una reserva vencida no figura como vigente');
reset role;
select is((select count(*)::int from dominio.opiniones_fotos where id = 'f2000000-0000-0000-0000-00000000000a'), 0, 'y el barrido borra su fila');

select pg_temp.servicio();
select is(public.organizacion_del_administrador('f5000000-0000-0000-0000-000000000005'), '11111111-1111-1111-1111-111111111111'::uuid, 'el Administrador de la organización Uno');
select is(public.organizacion_del_administrador('f5000000-0000-0000-0000-000000000008'), '22222222-2222-2222-2222-222222222222'::uuid, 'el de la organización Dos tiene la suya');
select is(public.organizacion_del_administrador('f5000000-0000-0000-0000-000000000001'), null, 'una cuenta web no es Administrador');
select is(public.organizacion_del_administrador(null), null, 'sin usuario: null');
reset role;
update usuarios_organizacion set estado = 'suspendido' where user_id = 'f5000000-0000-0000-0000-000000000008';
select pg_temp.servicio();
select is(public.organizacion_del_administrador('f5000000-0000-0000-0000-000000000008'), null, 'un Administrador suspendido ya no lo es');
reset role;
update usuarios_organizacion set estado = 'activo' where user_id = 'f5000000-0000-0000-0000-000000000008';

-- ---------------------------------------------------------------------------
-- storage.objects: solo el Administrador de la organización lee; nadie escribe (D8)
-- ---------------------------------------------------------------------------
insert into storage.objects (bucket_id, name) values
  ('opiniones-fotos', '11111111-1111-1111-1111-111111111111/e1000000-0000-0000-0000-000000000001/0c000000-0000-0000-0000-000000000002/f2000000-0000-0000-0000-000000000001.png'),
  ('opiniones-fotos', '22222222-2222-2222-2222-222222222222/e2000000-0000-0000-0000-000000000001/0c000000-0000-0000-0000-000000000005/f2000000-0000-0000-0000-000000000009.webp');
select pg_temp.como('f5000000-0000-0000-0000-000000000005');
-- Son 2: el de la confirmación simulada más arriba (Organización Uno; storage bloquea el borrado directo) y el de la prueba de acá.
select is((select count(*)::int from storage.objects where bucket_id = 'opiniones-fotos'), 2, 'el Administrador lee solo los archivos de su organización');
select pg_temp.como('f5000000-0000-0000-0000-000000000008');
select is((select count(*)::int from storage.objects where bucket_id = 'opiniones-fotos' and name like '11111111-%'), 0, 'el Administrador de otra organización no lista los de la Uno');
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
select is((select count(*)::int from storage.objects where bucket_id = 'opiniones-fotos'), 0, 'una cuenta de la tienda no lista ningún archivo');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('opiniones-fotos', '11111111-1111-1111-1111-111111111111/x/y/z.png') $$,
  '42501', null, 'una cuenta web no escribe en el bucket');
select pg_temp.como('f5000000-0000-0000-0000-000000000005');
select throws_ok($$ insert into storage.objects (bucket_id, name) values ('opiniones-fotos', '11111111-1111-1111-1111-111111111111/x/y/z.png') $$,
  '42501', null, 'ni siquiera el Administrador escribe en el bucket (solo la Edge Function con service_role)');
select pg_temp.anonimo();
select is((select count(*)::int from storage.objects where bucket_id = 'opiniones-fotos'), 0, 'anon no lista ningún archivo');
reset role;

-- ---------------------------------------------------------------------------
-- Editar el texto conserva las fotos; borrar la opinión borra sus filas (CA-303, CA-307)
-- ---------------------------------------------------------------------------
delete from public.limite_pedidos_publicos;
select pg_temp.como('f5000000-0000-0000-0000-000000000001');
insert into res select 'edit', publico.guardar_opinion_por_dominio('fot-a.ejemplo.com', 'a1000000-0000-0000-0000-000000000001', 4, 'Texto corregido de la opinión con foto');
reset role;
select is((select v ->> 'estado' from res where k = 'edit'), 'ok', 'editar el texto de la opinión funciona');
select is((select count(*)::int from dominio.opiniones_fotos where opinion_id = '0c000000-0000-0000-0000-000000000001'), 3,
  'editar el texto conserva las fotos y las reservas de la opinión');
select pg_temp.como('f5000000-0000-0000-0000-000000000007');
select is(publico.borrar_opinion_por_dominio('fot-a.ejemplo.com', 'a1000000-0000-0000-0000-000000000001'), '{"estado":"ok"}'::jsonb, 'la dueña borra su opinión');
reset role;
select is((select count(*)::int from dominio.opiniones_fotos where opinion_id = '0c000000-0000-0000-0000-000000000002'), 0,
  'borrar la opinión borra sus filas de fotos (sin huérfanos en la tabla)');
delete from public.cuentas_cliente where id = 'ca000000-0000-0000-0000-000000000005';
select is((select count(*)::int from dominio.opiniones_fotos where opinion_id = '0c000000-0000-0000-0000-000000000003'), 0,
  'borrar la cuenta borra las fotos de sus opiniones (cascada)');
delete from dominio.productos where id = 'a2000000-0000-0000-0000-000000000005';
select is((select count(*)::int from dominio.opiniones_fotos where opinion_id = '0c000000-0000-0000-0000-000000000005'), 0,
  'borrar el producto borra las fotos de sus opiniones (cascada)');

select * from finish();
rollback;
