-- MSF-1091 · F-TDA-28 (MSF-1092). CA-101…CA-109, CA-203, CA-206: reportar un error desde la tienda es una consulta con origen `error`.
-- Cubre los `check` de dominio.consultas, la RPC pública `publico.reportar_error_por_dominio` (bandera, host, validación, producto
-- ajeno, límites por minuto y por día, aislamiento entre tiendas), la retención y la supresión de titular con filas `error`, y
-- que la RPC esté declarada en el catálogo de `anon`.
begin;

select plan(51);

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización Uno'),
  ('22222222-2222-2222-2222-222222222222', 'Organización Dos');
insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A', true),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda B', true),
  ('e1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Tienda pausada', false),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda X', true);
insert into dominio.tiendas (organizacion_id, empresa_id, dominio) values
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'err-a.ejemplo.com'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'err-b.ejemplo.com'),
  ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000003', 'err-p.ejemplo.com'),
  ('22222222-2222-2222-2222-222222222222', 'e2000000-0000-0000-0000-000000000001', 'err-x.ejemplo.com');
-- P1 visible en A y B; P3 oculto en A; P5 de otra organización.
insert into dominio.productos (id, organizacion_id, nombre, sku, precio_lista, moneda, activo) values
  ('a1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Alfa', 'SKU-ALFA', 1000, 'ARS', true),
  ('a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'Oculto en A', 'SKU-OCU', 500, 'ARS', true),
  ('a2000000-0000-0000-0000-000000000005', '22222222-2222-2222-2222-222222222222', 'Otra organización', 'SKU-OTR', 500, 'ARS', true);
insert into dominio.producto_empresa (producto_id, empresa_id, organizacion_id) values
  ('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('a1000000-0000-0000-0000-000000000003', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111'),
  ('a1000000-0000-0000-0000-000000000001', 'e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111'),
  ('a2000000-0000-0000-0000-000000000005', 'e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222');
insert into dominio.productos_tienda (empresa_id, producto_id, organizacion_id, visible, destacado) values
  ('e1000000-0000-0000-0000-000000000001', 'a1000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', false, false);
insert into dominio.existencias (producto_id, organizacion_id, cantidad)
select p.id, p.organizacion_id, 7 from dominio.productos p
on conflict (producto_id) do update set cantidad = excluded.cantidad;

create function pg_temp.anonimo() returns void language plpgsql as $$
begin
  reset role;
  perform set_config('request.jwt.claims', json_build_object('role', 'anon')::text, true);
  set local role anon;
end $$;
create function pg_temp.ip(n integer) returns void language sql as $$
  select set_config('request.headers', json_build_object('x-forwarded-for', '10.9.0.' || n)::text, true);
$$;
create temp table res (k text primary key, v jsonb);
grant all on res to public;

-- ---------------------------------------------------------------------------
-- Los `check` de dominio.consultas (CA-206)
-- ---------------------------------------------------------------------------
select throws_ok(
  $$ insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje)
     values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'formulario', null, 'a@ejemplo.com', 'Hola') $$,
  '23514', null, 'un insert de origen formulario con nombre nulo falla');
select throws_ok(
  $$ insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje)
     values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'pedido', 'Ana', null, null) $$,
  '23514', null, 'un insert de origen pedido con contacto nulo falla');
select throws_ok(
  $$ insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje)
     values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', null, null, null) $$,
  '23514', null, 'un reporte de error exige mensaje');
select throws_ok(
  $$ insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje, pagina)
     values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', null, null, 'Algo falla acá', 'otra') $$,
  '23514', null, '`pagina` solo admite ficha o carrito');
select throws_ok(
  $$ insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje)
     values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', '   ', null, 'Algo falla acá') $$,
  '23514', null, 'un nombre vacío (no nulo) sigue siendo inválido aun en error');
select lives_ok(
  $$ insert into dominio.consultas (organizacion_id, empresa_id, origen, nombre, contacto, mensaje, pagina)
     values ('11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', null, null, 'Algo falla acá', 'ficha') $$,
  'un reporte de error admite nombre y contacto nulos');
delete from dominio.consultas;

-- ---------------------------------------------------------------------------
-- Bandera apagada: sin_acceso y sin tocar datos (CA-101)
-- ---------------------------------------------------------------------------
select is((select activa from public.banderas_plataforma where clave = 'tienda_reportar_error'), false, 'la bandera nace apagada');
select pg_temp.ip(1);
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'La foto no carga en la ficha', 'ficha')->>'estado', 'sin_acceso', 'bandera apagada: sin_acceso');
reset role;
select is((select count(*)::int from dominio.consultas), 0, 'bandera apagada: no guardó nada');
select is((select count(*)::int from public.limite_pedidos_publicos), 0, 'bandera apagada: no gastó cupo');

update public.banderas_plataforma set activa = true where clave = 'tienda_reportar_error';

-- ---------------------------------------------------------------------------
-- Capacidad de la tienda: refleja la bandera sin revelar nada más
select pg_temp.anonimo();
select is(publico.capacidades_reportar_error_por_dominio('err-a.ejemplo.com'), '{"estado":"ok","reportar_error":true}'::jsonb, 'la capacidad refleja la bandera encendida');
select is(publico.capacidades_reportar_error_por_dominio('err-p.ejemplo.com'), '{"estado":"error"}'::jsonb, 'empresa desactivada: error genérico');
select is(publico.capacidades_reportar_error_por_dominio('no-existe.ejemplo.com'), '{"estado":"error"}'::jsonb, 'host desconocido: el mismo error genérico');
reset role;

-- Host: mismo error genérico, resuelto antes de validar (CA-104)
-- ---------------------------------------------------------------------------
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('no-existe.ejemplo.com', 'La foto no carga en la ficha', 'ficha')->>'estado', 'sin_acceso', 'host desconocido: sin_acceso');
select is(publico.reportar_error_por_dominio('err-p.ejemplo.com', 'La foto no carga en la ficha', 'ficha')->>'estado', 'sin_acceso', 'empresa desactivada: sin_acceso');
select is(publico.reportar_error_por_dominio('no-existe.ejemplo.com', 'x', 'zzz')->>'estado', 'sin_acceso', 'host desconocido con datos inválidos: igual sin_acceso (no se sondea)');

-- ---------------------------------------------------------------------------
-- Alta correcta como `anon` (CA-101, CA-103, CA-201)
-- ---------------------------------------------------------------------------
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', '  La foto no carga en la ficha  ', 'ficha',
            'a1000000-0000-0000-0000-000000000001', 'Ana', 'ana@ejemplo.com')->>'estado', 'ok', 'anon reporta desde la ficha: ok');
reset role;
select is((select row(origen, estado, nombre, contacto, mensaje, producto_id, pagina, responsable_id, empresa_id)::text
             from dominio.consultas),
          row('error', 'nueva', 'Ana', 'ana@ejemplo.com', 'La foto no carga en la ficha',
              'a1000000-0000-0000-0000-000000000001'::uuid, 'ficha', null::uuid, 'e1000000-0000-0000-0000-000000000001'::uuid)::text,
          'la fila queda con origen error, estado nueva, sin responsable, de la tienda del host y con el texto recortado');

-- Sin nombre ni contacto; desde el carrito sin producto
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'El total del carrito no coincide', 'carrito')->>'estado', 'ok', 'carrito sin producto, sin nombre ni contacto: ok');
reset role;
select is((select row(nombre, contacto, producto_id, pagina)::text from dominio.consultas where mensaje = 'El total del carrito no coincide'),
          row(null::text, null::text, null::uuid, 'carrito')::text, 'sin nombre ni contacto quedan nulos');

-- Producto no visible o ajeno: se ignora (CA-105)
delete from public.limite_pedidos_publicos;
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Producto ajeno de otra organización', 'ficha', 'a2000000-0000-0000-0000-000000000005')->>'estado', 'ok', 'producto de otra organización: se guarda igual');
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Producto oculto en esta tienda', 'ficha', 'a1000000-0000-0000-0000-000000000003')->>'estado', 'ok', 'producto oculto: se guarda igual');
reset role;
select is((select count(*)::int from dominio.consultas where producto_id is not null and mensaje in ('Producto ajeno de otra organización', 'Producto oculto en esta tienda')),
          0, 'el producto ajeno u oculto no se guarda');

-- ---------------------------------------------------------------------------
-- Validación por campo (CA-105)
-- ---------------------------------------------------------------------------
delete from public.limite_pedidos_publicos;
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'corta', 'ficha'), '{"estado":"invalido","campos":["descripcion"]}'::jsonb, 'descripción de menos de 10 caracteres');
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Mirá https://malo.example/x que falla', 'ficha')->'campos', '["descripcion"]'::jsonb, 'descripción con enlace');
reset role;
select pg_temp.ip(2);
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Falla al cargar el producto', 'otra', null, 'www.malo.com', 'no es un contacto')->'campos',
          '["pagina","nombre","contacto"]'::jsonb, 'pagina, nombre con enlace y contacto inválido, a la vez');
reset role;
select pg_temp.ip(3);
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Falla al cargar el producto', 'ficha', null, repeat('n', 101))->'campos', '["nombre"]'::jsonb, 'nombre de más de 100 caracteres');
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Falla al cargar el producto', 'ficha', null, null, 'http://x/@y.co')->'campos', '["contacto"]'::jsonb, 'un contacto con forma de enlace no pasa por correo');
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Falla al cargar el producto', 'ficha', null, null, '+54 11 5555-1234')->>'estado', 'ok', 'un teléfono es un contacto válido');

-- ---------------------------------------------------------------------------
-- Límite por minuto (3) con clave propia (CA-106)
-- ---------------------------------------------------------------------------
reset role;
delete from public.limite_pedidos_publicos;
select pg_temp.ip(10);
select pg_temp.anonimo();
select is((select count(*)::int from generate_series(1, 3) n
            where publico.reportar_error_por_dominio('err-a.ejemplo.com', 'x', 'ficha')->>'estado' = 'invalido'), 3, 'las 3 primeras, aun inválidas, gastan cupo');
insert into res select 'l4', publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Falla al cargar el producto', 'ficha');
select is((select v->>'estado' from res where k = 'l4'), 'limite', 'la 4.ª del minuto responde limite');
select ok((select (v->>'espera_segundos')::int between 1 and 60 from res where k = 'l4'), 'trae la espera');
reset role;
select is((select count(*)::int from public.limite_pedidos_publicos where visitante like 'error|%'), 1, 'el contador usa la clave propia `error|…`');

-- ---------------------------------------------------------------------------
-- Tope diario por tienda sobre filas guardadas (CA-106) y aislamiento (CA-107)
-- ---------------------------------------------------------------------------
delete from dominio.consultas;
insert into dominio.consultas (organizacion_id, empresa_id, origen, mensaje, pagina)
select '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', 'Reporte masivo ' || n, 'ficha'
  from generate_series(1, 200) n;
delete from public.limite_pedidos_publicos;
select pg_temp.ip(20);
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Falla número doscientos uno', 'ficha')->>'estado', 'limite', 'con 200 reportes en 24 h la tienda A responde limite');
select is(publico.reportar_error_por_dominio('err-b.ejemplo.com', 'Falla en la tienda hermana', 'ficha')->>'estado', 'ok', 'la tienda B no comparte el tope de la A');
reset role;
select is((select count(*)::int from dominio.consultas where empresa_id = 'e1000000-0000-0000-0000-000000000002' and mensaje = 'Falla en la tienda hermana'), 1, 'el reporte de B queda en B');
select is((select count(*)::int from dominio.consultas where empresa_id = 'e1000000-0000-0000-0000-000000000001' and mensaje = 'Falla en la tienda hermana'), 0, 'y no aparece en A');

-- Los envíos inválidos no cuentan para el tope diario (solo las filas guardadas), y el cupo por minuto sí se gasta con ellos (CA-106)
reset role;
delete from dominio.consultas;
insert into dominio.consultas (organizacion_id, empresa_id, origen, mensaje, pagina)
select '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', 'Reporte masivo ' || n, 'ficha'
  from generate_series(1, 199) n;
delete from public.limite_pedidos_publicos;
select pg_temp.ip(30);
select pg_temp.anonimo();
select publico.reportar_error_por_dominio('err-a.ejemplo.com', 'x', 'ficha');
select publico.reportar_error_por_dominio('err-a.ejemplo.com', 'y', 'ficha');
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'El último reporte del día entra', 'ficha')->>'estado', 'ok', 'con 199 guardados, dos inválidos no ocupan el tope: el siguiente válido entra');
reset role;
select pg_temp.ip(31);
select pg_temp.anonimo();
select is(publico.reportar_error_por_dominio('err-a.ejemplo.com', 'Reporte número doscientos uno', 'ficha')->>'estado', 'limite', 'con 200 guardados la tienda responde limite');

-- Sin IP (sin x-forwarded-for): un único cupo compartido, falla cerrada (CA-106)
reset role;
delete from public.limite_pedidos_publicos;
select set_config('request.headers', '{}', true);
select pg_temp.anonimo();
select is((select count(*)::int from generate_series(1, 3) n
            where publico.reportar_error_por_dominio('err-b.ejemplo.com', 'x', 'ficha')->>'estado' = 'invalido'), 3, 'sin IP: las 3 primeras gastan el cupo único');
select is(publico.reportar_error_por_dominio('err-b.ejemplo.com', 'Falla sin cabecera de IP', 'ficha')->>'estado', 'limite', 'sin IP: la 4.ª responde limite (todos los visitantes sin IP comparten el cupo)');
reset role;

-- ---------------------------------------------------------------------------
-- Retención y supresión con filas `error` (CA-203)
-- ---------------------------------------------------------------------------
delete from dominio.consultas;
insert into dominio.consultas (id, organizacion_id, empresa_id, origen, nombre, contacto, mensaje, pagina, created_at, updated_at) values
  ('d0000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', null, null, 'Reporte viejo anónimo', 'ficha', now() - interval '30 months', now() - interval '30 months'),
  ('d0000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', 'Ana', 'ana@ejemplo.com', 'Reporte viejo con datos', 'carrito', now() - interval '30 months', now() - interval '30 months'),
  ('d0000000-0000-0000-0000-000000000003', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', null, null, 'Reporte reciente', 'ficha', now(), now());
select is(private.anonimizar_consultas_antiguas(24), 2, 'la retención anonimiza los dos reportes viejos y no aborta con nulos');
select is((select row(nombre, contacto, mensaje)::text from dominio.consultas where id = 'd0000000-0000-0000-0000-000000000001'),
          row(null::text, null::text, '[anonimizado]')::text, 'sin datos personales: el mensaje se anonimiza y los nulos siguen nulos');
select is((select row(nombre, contacto, mensaje)::text from dominio.consultas where id = 'd0000000-0000-0000-0000-000000000002'),
          row('[anonimizado]', '[anonimizado]', '[anonimizado]')::text, 'con datos: nombre, contacto y mensaje anonimizados');
select is(private.anonimizar_consultas_antiguas(24), 0, 'segunda corrida: idempotente');
select lives_ok($$ select private.emitir_aviso_consulta('d0000000-0000-0000-0000-000000000003') $$, 'el aviso de una consulta error sin nombre ni contacto no falla');

insert into dominio.consultas (id, organizacion_id, empresa_id, origen, nombre, contacto, mensaje, pagina) values
  ('d0000000-0000-0000-0000-000000000004', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', 'Beto', 'beto@ejemplo.com', 'Reporte del titular', 'ficha'),
  ('d0000000-0000-0000-0000-000000000005', '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000001', 'error', null, null, 'Reporte sin contacto', 'ficha');
select is((private.suprimir_titular_tienda('11111111-1111-1111-1111-111111111111', 'beto@ejemplo.com') ->> 'consultas')::int, 1, 'la supresión de titular alcanza su reporte de error');
select is((select row(nombre, contacto, mensaje)::text from dominio.consultas where id = 'd0000000-0000-0000-0000-000000000004'),
          row('[anonimizado]', '[anonimizado]', '[anonimizado]')::text, 'el reporte suprimido conserva mensaje (la base lo exige)');
select is((select mensaje from dominio.consultas where id = 'd0000000-0000-0000-0000-000000000005'), 'Reporte sin contacto', 'un reporte sin contacto no se toca');

-- ---------------------------------------------------------------------------
-- Catálogo de `anon` (CA-109)
-- ---------------------------------------------------------------------------
select ok(has_function_privilege('anon', 'publico.reportar_error_por_dominio(text,text,text,uuid,text,text)', 'execute'), 'anon ejecuta la RPC declarada');
select ok(not has_function_privilege('anon', 'private.limite_reportes_error_por_minuto()', 'execute'), 'anon no ejecuta los helpers privados');

select * from finish();
rollback;
