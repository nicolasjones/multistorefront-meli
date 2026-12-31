-- F-MLP-08 (MSF-1128): RPC de escritura del control de publicaciones: alta, edición, validaciones, cuenta nueva, referencia única y
-- normalizada, conflicto por `updated_at`, historial, tope de cambios por minuto y stock intacto (RF-MLP-1…7, 8a, 18, 19; CA-MLP-1…6, 24).
begin;

select no_plan();

insert into organizaciones (id, nombre) values
  ('11111111-1111-1111-1111-111111111111', 'Organización A'),
  ('22222222-2222-2222-2222-222222222222', 'Organización B');
insert into auth.users (id, email) values
  ('d1000000-0000-0000-0000-000000000001', 'admin-a@example.com'),
  ('d1000000-0000-0000-0000-000000000002', 'edita-a1@example.com'),
  ('d2000000-0000-0000-0000-000000000001', 'admin-b@example.com');
insert into usuarios_organizacion (user_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administrador'),
  ('d1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'administracion'),
  ('d2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'administrador');
insert into dominio.empresas (id, organizacion_id, nombre, activa) values
  ('e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Tienda A1', true),
  ('e1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Tienda A2', true),
  ('e2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Tienda B', true);
insert into usuarios_empresas (user_id, empresa_id, organizacion_id, rol_id) values
  ('d1000000-0000-0000-0000-000000000002', 'e1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'administracion');
insert into public.permisos_rol (organizacion_id, rol_id, seccion, nivel) values
  ('11111111-1111-1111-1111-111111111111', 'administracion', 'mercado_libre', 'edicion')
  on conflict (organizacion_id, rol_id, seccion) do update set nivel = 'edicion';
insert into public.perfiles_usuario (user_id, nombre, apellido) values
  ('d1000000-0000-0000-0000-000000000001', 'Ana', 'Admin');
insert into dominio.productos (id, organizacion_id, nombre, sku, moneda, precio_lista) values
  ('b1000000-0000-0000-0000-000000000001', '11111111-1111-1111-1111-111111111111', 'Zapato', 'P-1', 'ARS', 10000),
  ('b1000000-0000-0000-0000-000000000002', '11111111-1111-1111-1111-111111111111', 'Aro', 'P-2', 'ARS', 10000),
  ('b2000000-0000-0000-0000-000000000001', '22222222-2222-2222-2222-222222222222', 'Producto ajeno', 'Z-1', 'ARS', 10000);

create function pg_temp.como(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated')::text, true);
  set local role authenticated;
end $$;

-- Huella de TODAS las tablas de stock (se calcula como dueño): una escritura en cualquiera cambia la huella (RF-MLP-6, CA-MLP-6).
create function pg_temp.huella_stock() returns text language plpgsql as $$
declare
  r record;
  v text := '';
  h text;
begin
  for r in select c.relname from pg_class c
            where c.relnamespace = 'dominio'::regnamespace and c.relkind = 'r'
              and c.relname ~ '^(existencias|movimientos_stock|lotes_stock|reservas_stock|cargas_iniciales_stock|ingresos_mercaderia|faltantes_venta)'
            order by c.relname
  loop
    execute format('select coalesce(md5(string_agg(t::text, %L order by t::text)), %L) from dominio.%I t', ',', '', r.relname) into h;
    v := v || r.relname || ':' || h || ';';
  end loop;
  return md5(v);
end $$;

create temp table ids (clave text primary key, id uuid);
grant all on ids to public;
create temp table huellas (clave text primary key, valor text);
grant all on huellas to public;

select cmp_ok((select count(*)::int from pg_class c where c.relnamespace = 'dominio'::regnamespace and c.relkind = 'r'
                and c.relname ~ '^(existencias|movimientos_stock|lotes_stock|reservas_stock|cargas_iniciales_stock|ingresos_mercaderia|faltantes_venta)'),
  '>=', 5, 'la huella de stock cubre varias tablas (la prueba no pasa en vacío)');
insert into huellas values ('antes', pg_temp.huella_stock());

select pg_temp.como('d1000000-0000-0000-0000-000000000001');

-- Alta con lo mínimo (CA-MLP-1): producto y cuenta; acción, cantidad, «Suma stock» y estado toman su valor por omisión.
insert into ids select 'p1', (public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1'
) ->> 'id')::uuid;
select is((select estado from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 'Revisar', 'alta: estado inicial Revisar');
select is((select suma_stock from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), false, 'alta: «Suma stock» No');
select is((select cantidad from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 1, 'alta: cantidad 1');
select is((select accion from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 'Subida', 'alta: acción Subida');
select is((select fecha from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
  (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'alta: la fecha es el día de Buenos Aires, fijado por el servidor');
select is((select cargado_por from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
  'd1000000-0000-0000-0000-000000000001'::uuid, 'alta: el responsable es quien cargó');
select is((select count(*)::int from dominio.cuentas_control_publicaciones where nombre = 'M1' and empresa_id = 'e1000000-0000-0000-0000-000000000001'), 1,
  'alta: la cuenta nueva se crea en el mismo guardado');
select is((select tipo from dominio.historial_control_publicaciones where publicacion_id = (select id from ids where clave = 'p1')), 'registro',
  'alta Subida: historial «registro»');
select is((select persona_id from dominio.historial_control_publicaciones where publicacion_id = (select id from ids where clave = 'p1')),
  'd1000000-0000-0000-0000-000000000001'::uuid, 'el historial registra a quien actuó');

-- Alta Vinculada: historial «vinculo»; la cuenta existente se reutiliza aunque cambie el formato del nombre.
insert into ids select 'p2', (public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000002', p_cuenta_nombre => '  m1 ',
  p_accion => 'Vinculada', p_cantidad => 3, p_suma_stock => true, p_estado => 'Analizar'
) ->> 'id')::uuid;
select is((select count(*)::int from dominio.cuentas_control_publicaciones where empresa_id = 'e1000000-0000-0000-0000-000000000001'), 1, '«m1» es la misma cuenta que «M1»');
select is((select tipo from dominio.historial_control_publicaciones where publicacion_id = (select id from ids where clave = 'p2')), 'vinculo', 'alta Vinculada: historial «vinculo»');
select is((select cantidad from dominio.publicaciones_control where id = (select id from ids where clave = 'p2')), 3, 'alta: cantidad informada');

-- Validaciones (CA-MLP-3).
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1')$$,
  '22023', 'Falta el producto.', 'sin producto');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001')$$,
  '22023', 'Elegí la cuenta', 'sin cuenta');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_cantidad => 0)$$,
  '22023', null, 'cantidad 0');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_cantidad => -2)$$,
  '22023', null, 'cantidad negativa');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_cantidad => 1.5)$$,
  '22023', null, 'cantidad decimal');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_cantidad => 100001)$$,
  '22023', null, 'cantidad sobre 100000');
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_cantidad => 100000)$$,
  'cantidad 100000 se acepta');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_accion => 'Otra')$$,
  '22023', null, 'acción inválida');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_estado => 'Publicada')$$,
  '22023', null, 'estado inválido (no existe «Publicada», S2)');
select throws_ok(format($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => %L)$$, repeat('x', 61)),
  '22023', null, 'nombre de cuenta de más de 60 caracteres');
select throws_ok(format($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_referencia => %L)$$, repeat('x', 301)),
  '22023', null, 'referencia de más de 300 caracteres');

-- Referencia única y normalizada (CA-MLP-4, RF-MLP-4): un enlace y su número cuentan como la misma; sin query, fragmento ni credenciales.
insert into ids select 'p3', (public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1',
  p_referencia => 'https://usuario:clave@articulo.mercadolibre.com.ar/MLA-123456789-zapato-_JM?token=SECRETO#detalle'
) ->> 'id')::uuid;
select is((select referencia from dominio.publicaciones_control where id = (select id from ids where clave = 'p3')), 'MLA123456789', 'un enlace se guarda como MLA + dígitos');
select is((select count(*)::int from dominio.publicaciones_control p where p.referencia ~* '(secreto|clave|usuario|token)'), 0, 'ni el token ni las credenciales del enlace se guardan');
select is((select count(*)::int from dominio.historial_control_publicaciones h where h.cambios::text ~* '(secreto|clave|usuario|token)'), 0, 'tampoco en el historial');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000002', p_cuenta_nombre => 'M1', p_referencia => ' mla123456789 ')$$,
  'PT409', 'Esa publicación ya está registrada', 'el número MLA ya registrado por enlace se rechaza como duplicado');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000002', p_cuenta_nombre => 'M1', p_referencia => 'MLA-123456789')$$,
  'PT409', null, 'MLA-123456789 es la misma referencia');
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000002', p_cuenta_nombre => 'M2', p_referencia => 'MLA123456789')$$,
  'la misma referencia en otra cuenta se acepta');
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000002', p_producto => 'b1000000-0000-0000-0000-000000000002', p_cuenta_nombre => 'M1', p_referencia => 'MLA123456789')$$,
  'la misma referencia en otra empresa se acepta');
insert into ids select 'p4', (public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1',
  p_referencia => 'https://Ejemplo.com/Ruta/Larga/?a=1&b=2'
) ->> 'id')::uuid;
select is((select referencia from dominio.publicaciones_control where id = (select id from ids where clave = 'p4')), 'ejemplo.com/ruta/larga',
  'un enlace sin número MLA se guarda como host + ruta en minúsculas');
insert into ids select 'p5', (public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_referencia => '  ab 12  '
) ->> 'id')::uuid;
select is((select referencia from dominio.publicaciones_control where id = (select id from ids where clave = 'p5')), 'AB 12', 'un texto que no es enlace se guarda recortado y en mayúsculas');

-- Dos altas con la misma referencia dentro de una misma transacción: la segunda choca (RF-MLP-8a; la clave natural de la importación es de la fase 4).
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M3', p_referencia => 'MLA777')$$,
  'primera alta de la tanda');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M3', p_referencia => 'MLA777')$$,
  'PT409', null, 'segunda alta de la misma tanda con la misma referencia: duplicado');

-- Edición (CA-MLP-2): fecha y responsable no cambian; el historial deja cambio de estado o edición.
select is((select hubo_cambios from jsonb_to_record(public.guardar_publicacion_control(
    p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => (select id from ids where clave = 'p1'),
    p_actualizado => (select updated_at from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
    p_cantidad => 5)) as x(hubo_cambios boolean)),
  true, 'una edición con cambios informa hubo_cambios');
select is((select cantidad from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 5, 'la edición cambia la cantidad');
select is((select estado from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 'Revisar', 'lo no informado conserva su valor');
select is((select tipo from dominio.historial_control_publicaciones where publicacion_id = (select id from ids where clave = 'p1') order by created_at desc, id limit 1),
  'edicion', 'solo cambió la cantidad: historial «edicion»');
select is((select cambios -> 'cantidad' from dominio.historial_control_publicaciones where publicacion_id = (select id from ids where clave = 'p1') order by created_at desc, id limit 1),
  '{"antes": 1, "despues": 5}'::jsonb, 'el historial guarda antes y después');
select public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => (select id from ids where clave = 'p1'),
  p_actualizado => (select updated_at from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
  p_estado => 'Publicar', p_cantidad => 6, p_suma_stock => true);
select is((select tipo from dominio.historial_control_publicaciones where publicacion_id = (select id from ids where clave = 'p1') order by created_at desc, id limit 1),
  'cambio_estado', 'cambió el estado (aunque cambien otros campos): historial «cambio_estado»');
select is((select estado_nuevo from dominio.historial_control_publicaciones where publicacion_id = (select id from ids where clave = 'p1') order by created_at desc, id limit 1),
  'Publicar', 'el historial guarda el estado nuevo');
select is((select fecha from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
  (now() at time zone 'America/Argentina/Buenos_Aires')::date, 'la edición conserva la fecha original');
select is((select cargado_por from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
  'd1000000-0000-0000-0000-000000000001'::uuid, 'la edición conserva el responsable original');

-- Conflicto por updated_at (CA-MLP-5).
select throws_ok(format($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => %L, p_actualizado => '2020-01-01', p_cantidad => 9)$$, (select id from ids where clave = 'p1')),
  'PT412', null, 'edición con versión vieja: PT412');
select throws_ok(format($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => %L, p_cantidad => 9)$$, (select id from ids where clave = 'p1')),
  'PT412', null, 'edición sin versión: PT412');
select is((select cantidad from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), 6, 'el conflicto no pisa lo guardado');

-- Edición sin cambios: no escribe, no deja historial y conserva updated_at (CA-MLP-24, RF-MLP-19).
insert into huellas select 'hist_antes', count(*)::text from dominio.historial_control_publicaciones;
insert into huellas select 'upd_antes', updated_at::text from dominio.publicaciones_control where id = (select id from ids where clave = 'p1');
select is((select hubo_cambios from jsonb_to_record(public.guardar_publicacion_control(
    p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => (select id from ids where clave = 'p1'),
    p_actualizado => (select updated_at from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')),
    p_cuenta_nombre => 'm1', p_cantidad => 6)) as x(hubo_cambios boolean)),
  false, 'una edición sin cambios informa hubo_cambios = false');
select is((select count(*)::text from dominio.historial_control_publicaciones), (select valor from huellas where clave = 'hist_antes'), 'una edición sin cambios no deja historial');
select is((select updated_at::text from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), (select valor from huellas where clave = 'upd_antes'),
  'una edición sin cambios no renueva updated_at');

-- Cambiar de cuenta (y la referencia sigue siendo única en la nueva); quitar la referencia con nulo.
select throws_ok(format($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => %L, p_actualizado => %L, p_cuenta_nombre => 'M2', p_referencia => 'MLA123456789')$$,
    (select id from ids where clave = 'p3'), (select updated_at from dominio.publicaciones_control where id = (select id from ids where clave = 'p3'))),
  'PT409', null, 'cambiar a una cuenta donde la referencia ya existe: duplicado');
select public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => (select id from ids where clave = 'p3'),
  p_actualizado => (select updated_at from dominio.publicaciones_control where id = (select id from ids where clave = 'p3')),
  p_cuenta_id => (select id from dominio.cuentas_control_publicaciones where nombre = 'M1' and empresa_id = 'e1000000-0000-0000-0000-000000000001'),
  p_referencia => null);
select is((select referencia from dominio.publicaciones_control where id = (select id from ids where clave = 'p3')), null, 'en la edición, referencia nula la limpia');

-- Tope de 200 cuentas por empresa (A2 ya tiene «M1»; se rellenan hasta 199).
reset role;
insert into dominio.cuentas_control_publicaciones (organizacion_id, empresa_id, nombre)
select '11111111-1111-1111-1111-111111111111', 'e1000000-0000-0000-0000-000000000002', 'Relleno ' || g from generate_series(1, 198) g;
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000002', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'La cuenta 200')$$,
  'la cuenta número 200 se crea');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000002', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'La cuenta 201')$$,
  '22023', null, 'la cuenta 201 se rechaza');
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000002', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'la cuenta 200')$$,
  'con el tope alcanzado, una cuenta existente se sigue usando');

-- Sugerencias de cuentas y personas (RF-MLP-5, RF-MLP-8b).
select is((select count(*)::int from public.sugerir_cuentas_control('e1000000-0000-0000-0000-000000000001', 'm')), 3, 'sugiere las cuentas de la empresa que contienen el texto (M1, M2, M3)');
select is((select count(*)::int from public.sugerir_cuentas_control('e1000000-0000-0000-0000-000000000001', 'M1')), 1, 'el texto filtra');
select cmp_ok((select count(*)::int from public.sugerir_cuentas_control('e1000000-0000-0000-0000-000000000002', null, 1000)), '<=', 50, 'sugerir acota el límite a 50');
select is((select nombre from public.personas_control_publicaciones() limit 1), 'Ana Admin', 'personas: nombre visible (nombre y apellido)');

-- Tope de 120 altas o ediciones con cambios por persona y minuto, sobre el historial (RF-MLP-18).
reset role;
insert into dominio.historial_control_publicaciones (organizacion_id, empresa_id, publicacion_id, persona_id, tipo)
select p.organizacion_id, p.empresa_id, p.id, 'd1000000-0000-0000-0000-000000000002', 'edicion'
  from dominio.publicaciones_control p, generate_series(1, 119) g
 where p.id = (select id from ids where clave = 'p1');
select pg_temp.como('d1000000-0000-0000-0000-000000000002');
select lives_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_referencia => 'TOPE-1')$$,
  'con 119 cambios en el minuto, el 120.º se acepta');
select throws_ok($$select public.guardar_publicacion_control(p_empresa => 'e1000000-0000-0000-0000-000000000001', p_producto => 'b1000000-0000-0000-0000-000000000001', p_cuenta_nombre => 'M1', p_referencia => 'TOPE-2')$$,
  '54000', null, 'con 120 cambios en el minuto, el siguiente se rechaza');
reset role;
select is((select count(*)::int from dominio.publicaciones_control where referencia = 'TOPE-2'), 0, 'lo rechazado por el tope no se escribe');
select pg_temp.como('d1000000-0000-0000-0000-000000000001');
-- Ediciones sin cambios y cuentas nuevas no suman al tope: el historial de la persona no crece.
insert into huellas select 'hist_u1', count(*)::text from dominio.historial_control_publicaciones where persona_id = 'd1000000-0000-0000-0000-000000000001';
select public.guardar_publicacion_control(
  p_empresa => 'e1000000-0000-0000-0000-000000000001', p_id => (select id from ids where clave = 'p1'),
  p_actualizado => (select updated_at from dominio.publicaciones_control where id = (select id from ids where clave = 'p1')), p_cantidad => 6);
select is((select count(*)::text from dominio.historial_control_publicaciones where persona_id = 'd1000000-0000-0000-0000-000000000001'), (select valor from huellas where clave = 'hist_u1'),
  'una edición sin cambios no suma al tope (no deja historial)');

-- Stock intacto (RF-MLP-6, CA-MLP-6): todo lo anterior, incluidas altas con «Suma stock» = Sí, no tocó ninguna tabla de stock.
reset role;
select is(pg_temp.huella_stock(), (select valor from huellas where clave = 'antes'), 'ninguna tabla de stock cambió');
select is((select count(*)::int from dominio.publicaciones_control where suma_stock), 2, 'hay publicaciones con «Suma stock» = Sí y aun así el stock no cambió');

select * from finish();
rollback;
