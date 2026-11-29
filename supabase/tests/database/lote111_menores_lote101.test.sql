-- Lote 111 (menores del PR #1234): reclamo equitativo que escala (M1), exportación total sin PK bigint/numeric (B4) y servidor
-- del vencimiento periódico de ZIP (B2).
begin;

select plan(32);

-- B4: el `siguiente` de la exportación total serializa la clave primaria como JSON y el worker la lee con JSON.parse: una PK bigint o
-- numeric perdería precisión. Hoy ninguna tabla de la lista blanca la tiene; esta aserción obliga a decidirlo antes de sumar una.
select is(
  (select count(*)::int
     from private.conjuntos_exportacion_total() c
     join pg_catalog.pg_constraint pc on pc.contype = 'p' and pc.conrelid = format('%I.%I', c.esquema, c.tabla)::regclass
     cross join lateral unnest(pc.conkey) as k (attnum)
     join pg_catalog.pg_attribute a on a.attrelid = pc.conrelid and a.attnum = k.attnum
    where a.atttypid in ('pg_catalog.int8'::regtype, 'pg_catalog.numeric'::regtype)),
  0, 'ninguna columna de clave primaria de la exportación total es bigint ni numeric (JSON.parse perdería precisión)');
select is(
  (select count(*)::int from private.conjuntos_exportacion_total() c
    where not exists (select 1 from pg_catalog.pg_constraint pc where pc.contype = 'p' and pc.conrelid = format('%I.%I', c.esquema, c.tabla)::regclass)),
  0, 'todo conjunto de la exportación total tiene clave primaria para paginar');

-- M1: índices parciales que sostienen el reclamo sin recorrer todo el backlog.
select ok(exists (select 1 from pg_catalog.pg_indexes where schemaname = 'public' and indexname = 'cola_eventos_pendientes_por_org_idx'),
  'existe el índice parcial por organización de cola_eventos');
select ok(exists (select 1 from pg_catalog.pg_indexes where schemaname = 'public' and indexname = 'api_entregas_pendientes_por_org_idx'),
  'existe el índice parcial por organización de api_entregas');

insert into organizaciones (id, nombre) values
  ('b1000000-0000-4000-8000-000000000001', 'Org A'),
  ('b2000000-0000-4000-8000-000000000002', 'Org B'),
  ('b3000000-0000-4000-8000-000000000003', 'Org C futura'),
  ('b4000000-0000-4000-8000-000000000004', 'Org D'),
  ('b5000000-0000-4000-8000-000000000005', 'Org E'),
  ('b6000000-0000-4000-8000-000000000006', 'Org F');

-- A: 40 pendientes vencidos; B: 2; C: solo reintentos a futuro (no deben estorbar ni entrar); D: 1 ya reclamado (no pendiente).
insert into public.cola_eventos (organizacion_id, tipo, clave_idempotencia, carga, created_at, proximo_intento_en)
select 'b1000000-0000-4000-8000-000000000001', 'zz.escala', 'a' || n, '{}', '2020-01-01'::timestamptz + n * interval '1 second', '2020-01-01'::timestamptz + n * interval '1 second'
  from generate_series(1, 40) n;
insert into public.cola_eventos (organizacion_id, tipo, clave_idempotencia, carga, created_at, proximo_intento_en)
select 'b2000000-0000-4000-8000-000000000002', 'zz.escala', 'b' || n, '{}', '2020-01-01'::timestamptz + (100 + n) * interval '1 second', '2020-01-01'::timestamptz + (100 + n) * interval '1 second'
  from generate_series(1, 2) n;
insert into public.cola_eventos (organizacion_id, tipo, clave_idempotencia, carga, proximo_intento_en)
select 'b3000000-0000-4000-8000-000000000003', 'zz.escala', 'c' || n, '{}', clock_timestamp() + interval '1 day'
  from generate_series(1, 5) n;
insert into public.cola_eventos (organizacion_id, tipo, clave_idempotencia, carga, estado, reclamada_en, vence_en)
values ('b4000000-0000-4000-8000-000000000004', 'zz.escala', 'd1', '{}', 'reclamada', clock_timestamp(), clock_timestamp() + interval '1 hour');

create temp table pg_temp.l1 as select * from private.reclamar_eventos_interno('zz.escala', 6, 300, 3);
select is((select count(*)::int from pg_temp.l1), 6, 'el lote trae el límite pedido');
select is((select count(*)::int from pg_temp.l1 where organizacion_id = 'b2000000-0000-4000-8000-000000000002'), 2,
  'la organización chica recibe sus 2 aunque la grande tenga los más viejos');
select is((select count(*)::int from pg_temp.l1 where organizacion_id = 'b1000000-0000-4000-8000-000000000001'), 4,
  'la grande completa el cupo con las siguientes (no se desperdicia)');
select is((select string_agg(clave_idempotencia, ',' order by clave_idempotencia) from pg_temp.l1 where organizacion_id = 'b1000000-0000-4000-8000-000000000001'),
  'a1,a2,a3,a4', 'FIFO dentro de la organización grande');
select is((select count(*)::int from pg_temp.l1 where organizacion_id in ('b3000000-0000-4000-8000-000000000003', 'b4000000-0000-4000-8000-000000000004')), 0,
  'ni los reintentos a futuro ni lo ya reclamado entran al lote');

-- Un segundo reclamo no repite lo ya reclamado y sigue el orden.
create temp table pg_temp.l2 as select * from private.reclamar_eventos_interno('zz.escala', 5, 300, 3);
select is((select count(*)::int from pg_temp.l2 where evento_id in (select evento_id from pg_temp.l1)), 0, 'el segundo lote no repite eventos del primero');
select is((select string_agg(clave_idempotencia, ',' order by clave_idempotencia) from pg_temp.l2), 'a5,a6,a7,a8,a9', 'el segundo lote sigue con los siguientes de la grande');

-- Entregas: misma equidad, y una suscripción pausada no entrega.
insert into public.api_suscripciones (id, organizacion_id, url, tipos, secreto_vault_id, activa) values
  ('e1000000-0000-4000-8000-000000000001', 'b1000000-0000-4000-8000-000000000001', 'https://a.example/h', array['precio.actualizado'], gen_random_uuid(), true),
  ('e2000000-0000-4000-8000-000000000002', 'b2000000-0000-4000-8000-000000000002', 'https://b.example/h', array['precio.actualizado'], gen_random_uuid(), true),
  ('e3000000-0000-4000-8000-000000000003', 'b3000000-0000-4000-8000-000000000003', 'https://c.example/h', array['precio.actualizado'], gen_random_uuid(), false);
insert into public.api_entregas (organizacion_id, evento_id, suscripcion_id, proximo_intento_en, creada_en)
select e.organizacion_id, e.id, s.id, '2020-01-01'::timestamptz + (row_number() over (order by e.created_at, e.id)) * interval '1 second', e.created_at
  from public.cola_eventos e join public.api_suscripciones s on s.organizacion_id = e.organizacion_id
 where e.tipo = 'zz.escala' and e.organizacion_id in ('b1000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000002');
insert into public.api_entregas (organizacion_id, evento_id, suscripcion_id)
select e.organizacion_id, e.id, 'e3000000-0000-4000-8000-000000000003'
  from public.cola_eventos e where e.organizacion_id = 'b3000000-0000-4000-8000-000000000003' limit 2;

create temp table pg_temp.e1 as select * from private.api_reclamar_entregas(6, 300);
select is((select count(*)::int from pg_temp.e1), 6, 'entregas: el lote trae el límite pedido');
select is((select count(*)::int from pg_temp.e1 where organizacion_id = 'b2000000-0000-4000-8000-000000000002'), 2, 'entregas: la chica recibe sus 2');
select is((select count(*)::int from pg_temp.e1 where organizacion_id = 'b3000000-0000-4000-8000-000000000003'), 0, 'entregas: la suscripción pausada no entrega');
select is((select count(*)::int from pg_temp.e1 where estado = 'reclamada' and intentos = 1), 6, 'entregas: quedan reclamadas con un intento');

-- B2: servidores del vencimiento periódico (QA #1249 d, C+S 2): solo organizaciones con conexión Y servidor aprovisionado, hasta 3 de
-- servidores distintos, las de la solicitud más reciente.
select is((select count(*)::int from private.organizaciones_servidor_vencimiento_exportacion()), 0, 'sin solicitudes de exportación no hay servidor elegido');
insert into sistemas_externos (id, descripcion) values ('historial-ventas', 'Historial de ventas') on conflict (id) do nothing;
insert into public.conexiones (organizacion_id, sistema_externo, credencial_vault_id)
select o, 'historial-ventas', gen_random_uuid()
  from unnest(array['b1000000-0000-4000-8000-000000000001', 'b2000000-0000-4000-8000-000000000002', 'b3000000-0000-4000-8000-000000000003', 'b4000000-0000-4000-8000-000000000004', 'b5000000-0000-4000-8000-000000000005', 'b6000000-0000-4000-8000-000000000006']::uuid[]) o;
-- 6 organizaciones en 5 servidores: srv-1 (b1 y b2: duplicado), srv-2 (b3), srv-3 (b4), srv-4 (b5), srv-5 (b6).
insert into public.procesos_masivos (organizacion_id, tipo, funcionalidad, nombre, creado_en) values
  ('b1000000-0000-4000-8000-000000000001', 'exportacion', 'exportacion_total', 'Exportación total de datos', now() - interval '12 hour'),
  ('b2000000-0000-4000-8000-000000000002', 'exportacion', 'exportacion_total', 'Exportación total de datos', now() - interval '14 hour'),
  ('b4000000-0000-4000-8000-000000000004', 'exportacion', 'exportacion_total', 'Exportación total de datos', now() - interval '1 day'),
  ('b3000000-0000-4000-8000-000000000003', 'exportacion', 'exportacion_total', 'Exportación total de datos', now() - interval '2 day'),
  ('b5000000-0000-4000-8000-000000000005', 'exportacion', 'exportacion_total', 'Exportación total de datos', now() - interval '5 day'),
  ('b6000000-0000-4000-8000-000000000006', 'exportacion', 'exportacion_total', 'Exportación total de datos', now() - interval '6 day');
select is((select count(*)::int from private.organizaciones_servidor_vencimiento_exportacion()), 0,
  'con conexión pero sin servidor aprovisionado no se elige (datos_despacho_conexion fallaría)');
insert into public.servidores_organizacion (organizacion_id, host, usuario_ssh, credencial_ssh_vault_id, rol_db, credencial_db_vault_id) values
  ('b1000000-0000-4000-8000-000000000001', 'srv-1.test', 'ssh', gen_random_uuid(), 'worker_zz1', gen_random_uuid()),
  ('b2000000-0000-4000-8000-000000000002', 'srv-1.test', 'ssh', gen_random_uuid(), 'worker_zz2', gen_random_uuid()),
  ('b3000000-0000-4000-8000-000000000003', 'srv-2.test', 'ssh', gen_random_uuid(), 'worker_zz3', gen_random_uuid()),
  ('b4000000-0000-4000-8000-000000000004', 'srv-3.test', 'ssh', gen_random_uuid(), 'worker_zz4', gen_random_uuid()),
  ('b5000000-0000-4000-8000-000000000005', 'srv-4.test', 'ssh', gen_random_uuid(), 'worker_zz5', gen_random_uuid()),
  ('b6000000-0000-4000-8000-000000000006', 'srv-5.test', 'ssh', gen_random_uuid(), 'worker_zz6', gen_random_uuid());
select results_eq(
  $q$ select o from private.organizaciones_servidor_vencimiento_exportacion() o $q$,
  $q$ values ('b1000000-0000-4000-8000-000000000001'::uuid), ('b4000000-0000-4000-8000-000000000004'), ('b3000000-0000-4000-8000-000000000003') $q$,
  'con 5 servidores devuelve exactamente 3, la solicitud más reciente de cada servidor (b2 duplica el servidor de b1 y no entra aunque sea más nueva que b3)');
select is((select count(*)::int from private.organizaciones_servidor_vencimiento_exportacion()), 3, 'el tope es 3 aunque haya 5 servidores');
select ok(
  has_function_privilege('kestra_orquestacion', 'private.organizaciones_servidor_vencimiento_exportacion()', 'execute')
  and not has_function_privilege('authenticated', 'private.organizaciones_servidor_vencimiento_exportacion()', 'execute')
  and not has_function_privilege('anon', 'private.organizaciones_servidor_vencimiento_exportacion()', 'execute'),
  'solo kestra_orquestacion ejecuta la función de servidores de vencimiento');

-- QA #1249 3: el backoff se respeta DENTRO de la organización: 1 evento vencido y 2 reintentos a futuro solo reclaman el vencido.
insert into public.cola_eventos (organizacion_id, tipo, clave_idempotencia, carga, proximo_intento_en)
select 'b2000000-0000-4000-8000-000000000002', 'zz.backoff', 'f' || n, '{}', clock_timestamp() + interval '1 hour' from generate_series(1, 2) n;
insert into public.cola_eventos (organizacion_id, tipo, clave_idempotencia, carga, proximo_intento_en)
values ('b2000000-0000-4000-8000-000000000002', 'zz.backoff', 'vencido', '{}', clock_timestamp() - interval '1 minute');
select is((select string_agg(clave_idempotencia, ',') from private.reclamar_eventos_interno('zz.backoff', 10, 300, 3)), 'vencido',
  'eventos: los reintentos a futuro de una organización con un evento vencido no se reclaman antes de tiempo');
insert into public.api_entregas (organizacion_id, evento_id, suscripcion_id, proximo_intento_en)
select 'b2000000-0000-4000-8000-000000000002', e.id, 'e2000000-0000-4000-8000-000000000002', case when e.clave_idempotencia = 'vencido' then clock_timestamp() - interval '1 minute' else clock_timestamp() + interval '1 hour' end
  from public.cola_eventos e where e.tipo = 'zz.backoff';
select is((select count(*)::int from private.api_reclamar_entregas(10, 300) where proximo_intento_en > clock_timestamp()), 0,
  'entregas: ninguna con reintento a futuro se reclama');
select is((select count(*)::int from public.api_entregas where organizacion_id = 'b2000000-0000-4000-8000-000000000002' and estado = 'reclamada' and evento_id in (select id from public.cola_eventos where tipo = 'zz.backoff')), 1,
  'entregas: solo la vencida quedó reclamada');

-- C+S M1: `p_todas := null` explícito se trata como false (antes no fallaba ni marcaba).
select set_config('request.jwt.claims', '{"sub":"b9000000-0000-4000-8000-000000000009","role":"authenticated"}', true);
select throws_ok($$ select public.marcar_notificaciones_leidas(null, null) $$, '22023', null, 'p_todas nulo sin ids falla en vez de devolver 0 en silencio');

-- C+S M5 / QA #1249 g: guarda contra columnas excluidas SIN decisión explícita. Si la semilla de `20270516000100` se volviera a correr, cada
-- columna sin decisión recibiría el motivo genérico «credencial, token o secreto». Esta prueba falla si hay un `exportar = false` con ese
-- motivo genérico que NO esté en la lista de excepciones revisadas. Una exclusión legítima nueva pasa con un motivo propio, o se agrega acá
-- con su razón.
select is(
  (select coalesce(string_agg(esquema || '.' || tabla || '.' || columna, ',' order by esquema, tabla, columna), '')
     from private.exportacion_total_columnas
    where not exportar
      and motivo like 'credencial, token o secreto%'
      and (esquema, tabla, columna) not in (
        ('dominio', 'tiendas', 'token_verificacion'),            -- token de verificación de dominio de la tienda
        ('dominio', 'campana_correo_destinatarios', 'token_hashes') -- hashes de tokens de baja/seguimiento de la campaña
      )),
  '', 'ninguna columna excluida tiene el motivo genérico sin estar en la lista de excepciones revisadas');
select ok(exists (select 1 from private.exportacion_total_columnas where not exportar and tabla = 'newsletter_suscriptores' and columna = 'confirmacion_hash' and motivo like 'hash del token%'),
  'confirmacion_hash sigue excluida con su motivo propio');

-- C+S M6: el detector no declara redundante un índice con otra colación.
create table public.zz_col_prueba (t text not null, u int);
create index zz_col_c on public.zz_col_prueba (t collate "C");
create index zz_col_c_u on public.zz_col_prueba (t collate "C", u);
create index zz_col_d on public.zz_col_prueba (t);
create index zz_col_d_u on public.zz_col_prueba (t, u);
select results_eq(
  $q$ select indice, cubierto_por from private.indices_redundantes() where tabla = 'zz_col_prueba' order by 1 $q$,
  $q$ values ('zz_col_c'::text, 'zz_col_c_u'::text), ('zz_col_d', 'zz_col_d_u') $q$,
  'cada índice solo queda cubierto por otro con su misma colación');
select is((select count(*)::int from private.indices_redundantes() where tabla = 'zz_col_prueba' and indice = 'zz_col_c' and cubierto_por = 'zz_col_d_u'), 0,
  'un índice con colación C no queda cubierto por uno de colación por defecto');

-- C+S M4: el flow diario puede ejecutar la telemetría y nadie más.
select ok(has_function_privilege('kestra_orquestacion', 'private.registrar_uso_indices()', 'execute')
  and not has_function_privilege('authenticated', 'private.registrar_uso_indices()', 'execute')
  and not has_function_privilege('anon', 'private.registrar_uso_indices()', 'execute'),
  'solo kestra_orquestacion ejecuta registrar_uso_indices');
select ok(private.registrar_uso_indices() >= 0, 'registrar_uso_indices corre');
select is((select count(*)::int from private.indices_redundantes() where tabla not like 'zz\_%'), 0, 'con el esquema real el detector sigue sin hallar índices redundantes');
select ok(exists (select 1 from pg_catalog.pg_proc where proname = 'marcar_notificaciones_leidas' and pg_get_functiondef(oid) ilike '%coalesce(p_todas, false)%'),
  'marcar_notificaciones_leidas trata p_todas nulo como false');

select * from finish();
rollback;
