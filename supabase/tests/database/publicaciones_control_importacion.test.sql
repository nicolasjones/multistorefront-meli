-- F-MLP-11 (MSF-1131): exportar, validar e importar el Excel del control de publicaciones (RF-MLP-12 a 14, 18, 19, CA-MLP-14 a 18, 22, 23).
-- Producto por SKU o nombre exacto, ambiguo e inexistente, «Persona no válida» (inexistente, otra organización, sin acceso a la empresa),
-- fecha futura, cantidad inválida, cuentas nuevas y su tope, duplicados con y sin referencia (y dentro del archivo), idempotencia, historial
-- a nombre de quien importó, topes de filas y por persona, permisos, anon y eventos de Actividad solo con conteos.
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización A'),
  ('22222222-2222-2222-2222-222222222222', 'Organización B');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'ana-a@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'beto-a@example.com'),
  ('d1000000-0000-0000-0000-000000000004', 'dani-a@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'otra-b@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'operador'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');
insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A1', true),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda A2', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda B', true);
-- Beto y Dani solo ven la tienda A1; Ana (Administrador) ve todas.
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d1000000-0000-0000-0000-000000000004', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'operador');
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'administracion', 'mercado_libre', 'lectura'),
  ('11111111-1111-1111-1111-111111111111', 'operador', 'mercado_libre', 'edicion')
  on conflict (organizacion_id, rol_id, seccion) do update set nivel = excluded.nivel;
insert into public.perfiles_usuario (user_id, nombre, apellido) values
  ('d1000000-0000-0000-0000-000000000001', 'Ana', 'Admin'),
  ('d1000000-0000-0000-0000-000000000002', 'Beto', 'Lector'),
  ('d1000000-0000-0000-0000-000000000004', 'Dani', 'Operador'),
  ('d2000000-0000-0000-0000-000000000001', 'Otra', 'Persona');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Zapato', 'P-1', 'ARS', 10000),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Bota', 'P-2', 'ARS', 10000),
  ('b1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Doble', null, 'ARS', 10000),
  ('b1000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'Doble', null, 'ARS', 10000),
  ('b1000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'Sandalia', null, 'ARS', 10000),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'Z-1', 'ARS', 10000);
insert into dominio.cuentas_control_publicaciones (id, organizacion_id, empresa_id, nombre) values
  ('c1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'M1');

create temp table hoy as select (now() at time zone 'America/Argentina/Buenos_Aires')::date as d;
grant select on hoy to public;

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;
-- Resultado de la fila n de una vista previa: «resultado|motivo».
create function pg_temp.res(p_vista jsonb, p_n integer) returns text language sql as $$
  select r->>'resultado' || '|' || coalesce(r->>'motivo', '')
    from jsonb_array_elements(p_vista->'filas') r where (r->>'indice')::int = p_n $$;
create function pg_temp.fila(p_fecha date, p_extra jsonb) returns jsonb language sql as $$
  select jsonb_build_object('fecha', p_fecha::text, 'sku', 'P-1', 'cuenta', 'M1', 'cantidad', '2') || p_extra $$;

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- ============================================================================
-- Vista previa (CA-MLP-16, 18, 22, 23)
-- ============================================================================

create temp table vista as
select public.validar_importacion_control('e1000000-0000-0000-0000-000000000001', jsonb_build_array(
  pg_temp.fila((select d from hoy) - 1, '{}'::jsonb),                                                       -- 1 válida por SKU, cuenta existente
  pg_temp.fila((select d from hoy) - 1, '{"sku": "", "producto": "Bota", "cuenta": "M9"}'::jsonb),           -- 2 válida por nombre, cuenta nueva
  pg_temp.fila((select d from hoy) - 1, '{"sku": "", "producto": "Doble"}'::jsonb),                          -- 3 producto ambiguo
  pg_temp.fila((select d from hoy) - 1, '{"sku": "NOPE"}'::jsonb),                                          -- 4 producto inexistente
  pg_temp.fila((select d from hoy) - 1, '{"cargo": "nadie@example.com"}'::jsonb),                           -- 5 persona inexistente
  pg_temp.fila((select d from hoy) + 1, '{}'::jsonb),                                                       -- 6 fecha futura
  pg_temp.fila((select d from hoy) - 1, '{"cantidad": "0"}'::jsonb),                                        -- 7 cantidad inválida
  pg_temp.fila((select d from hoy) - 1, '{"cargo": "otra-b@example.com"}'::jsonb),                          -- 8 persona de otra organización
  pg_temp.fila((select d from hoy) - 1, '{"cargo": "Beto Lector"}'::jsonb),                                 -- 9 persona por nombre, con acceso a A1
  pg_temp.fila((select d from hoy) - 1, '{"cuenta": "M9", "sku": "", "producto": "Sandalia"}'::jsonb),      -- 10 otra fila con la cuenta nueva
  pg_temp.fila((select d from hoy) - 1, '{"estado": "Raro"}'::jsonb),                                       -- 11 estado inválido
  pg_temp.fila((select d from hoy) - 1, '{"referencia": "https://x.com/a?b=1@c"}'::jsonb)                   -- 12 referencia ambigua
)) as v;
grant select on vista to public;

select is(pg_temp.res((select v from vista), 1), 'valida|', 'producto por SKU exacto: válida');
select is(pg_temp.res((select v from vista), 2), 'valida|', 'sin SKU, producto por nombre exacto: válida');
select is(pg_temp.res((select v from vista), 3), 'error|Producto ambiguo', 'nombre repetido: ambiguo');
select is(pg_temp.res((select v from vista), 4), 'error|Producto no encontrado', 'SKU inexistente');
select is(pg_temp.res((select v from vista), 5), 'error|Persona no válida', '«Cargó» inexistente: Persona no válida');
select is(pg_temp.res((select v from vista), 6), 'error|La fecha no puede ser futura', 'fecha futura');
select is(pg_temp.res((select v from vista), 7), 'error|Cantidad no válida', 'cantidad 0');
select is(pg_temp.res((select v from vista), 8), 'error|Persona no válida', '«Cargó» de otra organización: el mismo error');
select is(pg_temp.res((select v from vista), 9), 'valida|', '«Cargó» por nombre exacto de alguien con acceso a la empresa');
select is(pg_temp.res((select v from vista), 11), 'error|Estado no válido', 'estado fuera del catálogo');
select is(pg_temp.res((select v from vista), 12), 'error|Referencia no válida', 'referencia ambigua');
select is((select (v->>'cuentas_nuevas')::int from vista), 1, 'se crearía una sola cuenta nueva (M9), aunque dos filas la usen');
select is((select (v->>'validas')::int from vista), 4, 'cuatro filas válidas');
select is((select count(*)::int from dominio.publicaciones_control), 0, 'validar no escribe nada');
select is((select count(*)::int from dominio.cuentas_control_publicaciones where nombre = 'M9'), 0, 'ni crea cuentas');

-- «Persona no válida» también para quien no tiene acceso a la empresa elegida.
select is(pg_temp.res(public.validar_importacion_control('e1000000-0000-0000-0000-000000000002',
  jsonb_build_array(pg_temp.fila((select d from hoy), '{"cargo": "dani-a@example.com"}'::jsonb))), 1),
  'error|Persona no válida', '«Cargó» sin acceso a la empresa elegida: Persona no válida');

-- Topes de filas y forma.
select throws_ok($$select public.validar_importacion_control('e1000000-0000-0000-0000-000000000001', (select jsonb_agg('{}'::jsonb) from generate_series(1, 2001)))$$,
  '22023', null, 'validar admite hasta 2000 filas');
select throws_ok($$select public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000001', (select jsonb_agg('{}'::jsonb) from generate_series(1, 201)))$$,
  '22023', null, 'importar admite hasta 200 filas por tanda');
select throws_ok($$select public.validar_importacion_control('e1000000-0000-0000-0000-000000000001', '{"a": 1}'::jsonb)$$, '22023', null, 'las filas deben ser un arreglo');
select throws_ok($$select public.validar_importacion_control('e2000000-0000-0000-0000-000000000001', '[]'::jsonb)$$, 'PT404', null, 'empresa de otra organización: PT404');

-- ============================================================================
-- Importar (CA-MLP-16, 17, 22)
-- ============================================================================

create temp table cargada as
select public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000001', jsonb_build_array(
  pg_temp.fila((select d from hoy) - 3, '{"referencia": "MLA-100"}'::jsonb),
  pg_temp.fila((select d from hoy) - 3, '{"sku": "P-2", "cuenta": "M9", "cargo": "Beto Lector", "suma_stock": "Sí", "estado": "publicar", "accion": "vinculada"}'::jsonb),
  pg_temp.fila((select d from hoy) - 3, '{"sku": "NOPE"}'::jsonb),
  pg_temp.fila((select d from hoy) - 3, '{"referencia": "mla100"}'::jsonb),                       -- repetida dentro del archivo
  pg_temp.fila((select d from hoy) - 3, '{"sku": "P-2", "cuenta": "M9", "cargo": "Beto Lector", "suma_stock": "Sí", "estado": "publicar", "accion": "vinculada"}'::jsonb)  -- sin referencia: misma clave natural que la 2
)) as r;
grant select on cargada to public;

select is((select r from cargada), '{"cargadas": 2, "ya_existian": 2, "con_error": 1, "errores": [{"indice": 3, "motivo": "Producto no encontrado"}]}'::jsonb,
  'carga lo válido, cuenta lo repetido como «ya existe» y deja el error de la fila 3 sin frenar las demás');
select is((select count(*)::int from dominio.publicaciones_control), 2, 'dos publicaciones creadas');
select is((select count(*)::int from dominio.cuentas_control_publicaciones where nombre = 'M9'), 1, 'la cuenta nueva se creó una sola vez');
select is((select fecha from dominio.publicaciones_control where referencia = 'MLA100'), (select d from hoy) - 3, 'conserva la fecha del Excel');
select is((select cargado_por from dominio.publicaciones_control where referencia = 'MLA100'), 'd1000000-0000-0000-0000-000000000001'::uuid, '«Cargó» vacío: quien importa');
select is((select p.cargado_por from dominio.publicaciones_control p where p.referencia is null), 'd1000000-0000-0000-0000-000000000002'::uuid, 'a nombre de la persona indicada');
select is((select p.accion || '|' || p.estado || '|' || p.suma_stock from dominio.publicaciones_control p where p.referencia is null), 'Vinculada|Publicar|true', 'acción, estado y «Suma stock» normalizados');
select is((select count(*)::int from dominio.bitacora_control_publicaciones where tipo = 'importacion' and persona_id = 'd1000000-0000-0000-0000-000000000001'), 2,
  'el historial registra a quien importó en las dos filas, incluida la atribuida a Beto');
select is((select que_hizo from public.listar_historial_control(p_persona => 'd1000000-0000-0000-0000-000000000001', p_limite => 1)), 'Importó la publicación', 'el historial dice «Importó la publicación»');

-- Idempotencia: el mismo archivo otra vez no duplica nada.
select is((select (public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000001', jsonb_build_array(
  pg_temp.fila((select d from hoy) - 3, '{"referencia": "MLA-100"}'::jsonb),
  pg_temp.fila((select d from hoy) - 3, '{"sku": "P-2", "cuenta": "M9", "cargo": "Beto Lector", "suma_stock": "Sí", "estado": "publicar", "accion": "vinculada"}'::jsonb)
))->>'cargadas')::int), 0, 'volver a importar no carga nada');
select is((select count(*)::int from dominio.publicaciones_control), 2, 'y no duplica');

-- Una publicación cargada a mano antes también figura «ya existe» por su referencia.
select public.guardar_publicacion_control('e1000000-0000-0000-0000-000000000001', 'b1000000-0000-0000-0000-000000000001', 'c1000000-0000-0000-0000-000000000001', null, 'Subida', 1, false, 'Revisar', 'MLA-555');
select is(pg_temp.res(public.validar_importacion_control('e1000000-0000-0000-0000-000000000001',
  jsonb_build_array(pg_temp.fila((select d from hoy), '{"referencia": "MLA555"}'::jsonb))), 1), 'existe|Ya existe', 'referencia ya registrada a mano: ya existe');

-- Tope de 200 cuentas por empresa (CA: «Cuenta no válida» en las filas que lo superen).
reset role;
insert into dominio.cuentas_control_publicaciones (organizacion_id, empresa_id, nombre)
select '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'C' || g from generate_series(1, 199) g;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
create temp table tope as
select public.validar_importacion_control('e1000000-0000-0000-0000-000000000002', jsonb_build_array(
  pg_temp.fila((select d from hoy), '{"cuenta": "Nueva1"}'::jsonb), pg_temp.fila((select d from hoy), '{"cuenta": "Nueva2"}'::jsonb))) as v;
grant select on tope to public;
select is(pg_temp.res((select v from tope), 1), 'valida|', 'la cuenta 200 todavía entra');
select is(pg_temp.res((select v from tope), 2), 'error|Cuenta no válida', 'la 201 queda como error de fila');

-- Tope por persona: 2000 filas cada 10 minutos, sobre el historial.
reset role;
insert into dominio.bitacora_control_publicaciones (organizacion_id, empresa_id, publicacion_id, persona_id, tipo, cambios, created_at)
select '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001',
       (select id from dominio.publicaciones_control where referencia = 'MLA100'), 'd1000000-0000-0000-0000-000000000001', 'importacion', '{}'::jsonb, clock_timestamp()
  from generate_series(1, 1999);
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select throws_ok($$select public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000001', jsonb_build_array(
  pg_temp.fila((select d from hoy), '{"referencia": "MLA-701"}'::jsonb), pg_temp.fila((select d from hoy), '{"referencia": "MLA-702"}'::jsonb)))$$,
  '54000', 'Superaste el límite de importación; reintentá en unos minutos', 'pasado el tope por persona se rechaza la tanda');
select is((select count(*)::int from dominio.publicaciones_control where referencia in ('MLA701', 'MLA702')), 0, 'y no carga nada');

-- ============================================================================
-- Exportar (CA-MLP-14)
-- ============================================================================

select is((select count(*)::int from public.exportar_publicaciones_control()), 3, 'exporta todo lo filtrado (no la página visible)');
select is((select count(*)::int from public.exportar_publicaciones_control(p_persona => 'd1000000-0000-0000-0000-000000000002')), 1, 'respeta los filtros');
select is((select count(*)::int from public.registro_actividad where tipo = 'publicacion_control.exportada'), 2, 'cada exportación deja un evento');
select ok(exists (select 1 from public.registro_actividad where tipo = 'publicacion_control.exportada' and detalle = 'Exportó 1 publicación del control de publicaciones a Excel'),
  'el evento lleva solo el conteo');
select is((select count(*)::int from public.registro_actividad where tipo like 'publicacion_control.%' and (detalle ilike '%Zapato%' or detalle ilike '%MLA%')), 0, 'ningún evento lleva nombres de producto ni referencias');
-- Cada lote deja su evento con el conteo de sus filas; un cursor forjado no evade la auditoría.
create temp table lote as select * from public.exportar_publicaciones_control(p_limite => 1);
grant select on lote to public;
select is((select count(*)::int from public.registro_actividad where tipo = 'publicacion_control.exportada'), 3, 'el primer lote declara una exportación más');
select is((select count(*)::int from public.exportar_publicaciones_control(p_cursor_fecha => (select fecha from lote), p_cursor_id => (select id from lote), p_cursor_creado => (select created_at from lote))), 2, 'el cursor sigue donde terminó el lote');
select is((select count(*)::int from public.registro_actividad where tipo = 'publicacion_control.exportada'), 4, 'el lote siguiente también deja su evento');
select ok(exists (select 1 from public.registro_actividad where tipo = 'publicacion_control.exportada' and detalle = 'Exportó 2 publicaciones del control de publicaciones a Excel'),
  'con el conteo de las filas de ese lote');
select is((select count(*)::int from public.exportar_publicaciones_control(p_cursor_fecha => 'infinity'::date, p_cursor_id => 'ffffffff-ffff-ffff-ffff-ffffffffffff', p_cursor_creado => 'infinity'::timestamptz)), 3,
  'un cursor forjado devuelve todo el Registro…');
select is((select count(*)::int from public.registro_actividad where tipo = 'publicacion_control.exportada'), 5, '…pero deja su evento: no hay forma de exportar sin auditoría');
select throws_ok($$select * from public.exportar_publicaciones_control(p_cursor_fecha => current_date)$$, '22023', null, 'cursor a medias: 22023');

-- Eventos de importación: solo conteos.
select is((select count(*)::int from public.registro_actividad where tipo = 'publicacion_control.importada'), 2, 'una tanda, un evento de importación (la rechazada por el tope no llega a escribir)');
select ok(exists (select 1 from public.registro_actividad where tipo = 'publicacion_control.importada' and detalle = 'Importó publicaciones del control desde Excel: 2 cargadas, 2 ya existían, 1 con error'),
  'el evento de importación lleva solo conteos');
select is((select count(*)::int from public.tipos_evento_actividad where tipo in ('publicacion_control.exportada', 'publicacion_control.importada') and not sensible), 2, 'los dos tipos están en el catálogo y no son sensibles');

-- ============================================================================
-- Permisos y aislamiento
-- ============================================================================

-- Beto: solo lectura. Puede exportar lo que ve (A1), no validar ni importar.
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select is((select count(*)::int from public.exportar_publicaciones_control()), 3, 'con lectura exporta lo de las empresas que ve');
select throws_ok($$select public.validar_importacion_control('e1000000-0000-0000-0000-000000000001', '[]'::jsonb)$$, '42501', null, 'con lectura no hay vista previa de importación');
select throws_ok($$select public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000001', '[]'::jsonb)$$, '42501', null, 'con lectura no se importa');

-- Dani: edición solo en A1: importa ahí, pero la empresa A2 contesta como inexistente.
select pg_temp.como('d1000000-0000-0000-0000-000000000004');
select throws_ok($$select public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000002', '[]'::jsonb)$$, 'PT404', null, 'empresa sin acceso: PT404');
select is((select (public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000001', jsonb_build_array(
  pg_temp.fila((select d from hoy), '{"referencia": "MLA-800"}'::jsonb)))->>'cargadas')::int), 1, 'con edición en la empresa importa');
select is((select count(*)::int from dominio.bitacora_control_publicaciones where tipo = 'importacion' and persona_id = 'd1000000-0000-0000-0000-000000000004'), 1, 'y el historial lo registra a su nombre');

-- Otra organización: no ve ni importa en las empresas de A.
select pg_temp.como('d2000000-0000-0000-0000-000000000001');
select throws_ok($$select public.importar_publicaciones_control('e1000000-0000-0000-0000-000000000001', '[]'::jsonb)$$, 'PT404', null, 'otra organización: PT404 en importar');
select is((select count(*)::int from public.exportar_publicaciones_control()), 0, 'otra organización: nada que exportar de A');

-- Anónimo.
reset role;
set local role anon;
select throws_ok($$select * from public.exportar_publicaciones_control()$$, '42501', null, 'anon no exporta');
select throws_ok($$select public.validar_importacion_control(null, '[]'::jsonb)$$, '42501', null, 'anon no valida');
select throws_ok($$select public.importar_publicaciones_control(null, '[]'::jsonb)$$, '42501', null, 'anon no importa');
reset role;

select * from finish();
rollback;
