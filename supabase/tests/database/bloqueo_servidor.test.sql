-- MSF-470 · T022 (F-ACC-01, FR-003): bloqueo de intentos aplicado en el servidor
-- por el Auth Hook «password verification attempt».
begin;

select plan(53);

insert into auth.users (id, email) values
  ('b1000000-0000-0000-0000-000000000001', 'hook-uno@example.com'),
  ('b1000000-0000-0000-0000-000000000002', 'hook-dos@example.com'),
  ('b1000000-0000-0000-0000-000000000003', 'hook-tres@example.com'),
  ('b1000000-0000-0000-0000-000000000004', 'hook-cuatro@example.com'),
  ('b1000000-0000-0000-0000-000000000005', repeat('a', 249) || '@x.com'),
  ('b1000000-0000-0000-0000-000000000006', 'hook-seis@example.com');

-- Privilegios: solo GoTrue ejecuta el hook
select is(has_function_privilege('supabase_auth_admin',
  'public.verificar_intento_acceso(jsonb)', 'execute'), true,
  'supabase_auth_admin ejecuta el hook');
select is(has_function_privilege('anon',
  'public.verificar_intento_acceso(jsonb)', 'execute'), false,
  'anon no ejecuta el hook');
select is(has_function_privilege('authenticated',
  'public.verificar_intento_acceso(jsonb)', 'execute'), false,
  'authenticated no ejecuta el hook');

-- Contraseña inválida: continúa (GoTrue devuelve su error normal) y cuenta
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":false}'::jsonb) ->> 'decision',
  'continue', 'un fallo no rechaza todavía');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-uno@example.com')), 1,
  'el hook cuenta el fallo del usuario existente');

-- MSF-478/473: el cliente cuenta en SU contador, aparte del del hook: reportar el mismo
-- intento no toca la fila del hook (y no la revela)
select public.registrar_fallo_acceso('hook-uno@example.com');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-uno@example.com')), 1,
  'registrar_fallo_acceso no toca el contador del hook');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso_cliente('hook-uno@example.com')), 1,
  'el cliente cuenta el fallo en su propio contador');

-- Un correo que no pasa por el hook sigue contando desde el cliente
select public.registrar_fallo_acceso('inexistente-hook@example.com');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso_cliente('inexistente-hook@example.com')), 1,
  'el cliente sigue contando correos inexistentes');

-- 5 fallos directos al hook (llamado directo a /token) bloquean
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":false}'::jsonb)
from generate_series(1, 4);
select isnt(public.bloqueo_acceso_hasta('hook-uno@example.com'), null::timestamptz,
  '5 fallos pasando solo por el hook bloquean el correo');

-- Bloqueado: rechaza aunque la contraseña sea correcta
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":true}'::jsonb) ->> 'decision',
  'reject', 'bloqueado rechaza aunque la contraseña sea válida');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-uno@example.com')), 5,
  'un intento rechazado no reabre ni reinicia el contador');

-- Sin bloqueo: una contraseña válida limpia el contador
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000002","valid":false}'::jsonb);
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000002","valid":true}'::jsonb) ->> 'decision',
  'continue', 'sin bloqueo y contraseña válida continúa');
select is((select count(*) from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-dos@example.com')), 0::bigint,
  'una contraseña válida limpia el contador');

-- Purga desde el hook aunque nadie falle: una fila vieja se elimina
insert into public.intentos_acceso (correo_hash, fallos, ultimo_fallo)
values (private.hash_correo_acceso('vieja-hook@example.com'), 1, now() - interval '30 minutes');
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000002","valid":true}'::jsonb);
select is((select count(*) from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('vieja-hook@example.com')), 0::bigint,
  'el hook purga intentos viejos aunque el ingreso sea exitoso');

-- Usuario desconocido: no hay contador que aplicar
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-0000000000ff","valid":false}'::jsonb) ->> 'decision',
  'continue', 'un usuario desconocido no rompe el hook');

-- HMAC: el hash ya no es el sha256 sin clave del correo
select isnt(private.hash_correo_acceso('hook-uno@example.com'),
  encode(extensions.digest('hook-uno@example.com', 'sha256'), 'hex'),
  'el hash del correo usa HMAC con secreto, no sha256 sin clave');
select is(private.hash_correo_acceso('  HOOK-Uno@Example.com '),
  private.hash_correo_acceso('hook-uno@example.com'),
  'el hash normaliza mayúsculas y espacios');

-- Bloqueado: una contraseña inválida también se rechaza, con el mismo mensaje que una
-- válida (la respuesta no depende de la contraseña) y sin sumar fallos
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":false}'::jsonb) ->> 'decision',
  'reject', 'bloqueado con contraseña inválida también rechaza');
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":false}'::jsonb) ->> 'message',
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":true}'::jsonb) ->> 'message',
  'bloqueado: el mensaje es el mismo con contraseña válida e inválida');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-uno@example.com')), 5,
  'un intento inválido estando bloqueado no incrementa el contador');

-- Bloqueo vencido: ya no rechaza y el conteo reinicia
insert into public.intentos_acceso (correo_hash, fallos, ultimo_fallo, bloqueado_hasta)
values (private.hash_correo_acceso('hook-tres@example.com'), 5,
  now() - interval '1 minute', now() - interval '1 minute');
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000003","valid":false}'::jsonb) ->> 'decision',
  'continue', 'un bloqueo vencido no rechaza');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-tres@example.com')), 1,
  'tras un bloqueo vencido el conteo reinicia en 1');

-- Contadores independientes (ya no hay ventana de doble conteo): el hook y el cliente
-- cuentan cada uno lo suyo, sea cual sea el momento de los reportes
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000004","valid":false}'::jsonb);
select public.registrar_fallo_acceso('hook-cuatro@example.com');
select public.registrar_fallo_acceso('hook-cuatro@example.com');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso_cliente('hook-cuatro@example.com')), 2,
  'el contador del cliente cuenta cada fallo reportado');
select is((select fallos from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-cuatro@example.com')), 1,
  'el contador del hook no se mueve con los reportes del cliente');

-- Correo de más de 254 caracteres: sin contador, no rompe el hook
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000005","valid":false}'::jsonb) ->> 'decision',
  'continue', 'un correo de más de 254 caracteres continúa sin contador');

-- limpiar_intentos_acceso sigue funcionando con el hash HMAC
select public.registrar_fallo_acceso('hook-dos@example.com');
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000002","valid":false}'::jsonb);
select set_config('request.jwt.claims', '{"email":"hook-dos@example.com"}', true);
select public.limpiar_intentos_acceso();
select is((select count(*) from public.intentos_acceso
  where correo_hash in (private.hash_correo_acceso('hook-dos@example.com'),
    private.hash_correo_acceso_cliente('hook-dos@example.com'))), 0::bigint,
  'limpiar_intentos_acceso borra los dos contadores (hook y cliente) con el hash HMAC');

-- El hook responde con la decisión esperada (corre como postgres, igual que en el CI)
create temp table resultado_hook (decision text);
insert into resultado_hook
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000002","valid":false}'::jsonb) ->> 'decision';
insert into resultado_hook
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000002","valid":true}'::jsonb) ->> 'decision';
select is((select count(*) from resultado_hook where decision = 'continue'), 2::bigint,
  'el hook responde ''continue'' con contraseña inválida y válida');

-- MSF-478/473: 5 fallos pasando solo por el hook (llamados directos a /token) bloquean el
-- correo EXISTENTE; lo que ve anon no lo delata: el cliente no ve el bloqueo del hook
select public.verificar_intento_acceso(
  '{"user_id":"b1000000-0000-0000-0000-000000000006","valid":false}'::jsonb)
from generate_series(1, 5);
select is((select bloqueado_hasta > now() from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-seis@example.com')), true,
  'el 5.º fallo contado por el hook bloquea el correo');
set local role anon;
select is(public.bloqueo_acceso_cliente('hook-seis@example.com'), null::timestamptz,
  'anon no ve el bloqueo del hook de un correo existente');
select is(public.registrar_fallo_acceso('hook-seis@example.com'), null::timestamptz,
  'registrar_fallo_acceso no devuelve el bloqueo del hook (primer fallo del cliente: null)');
-- Misma respuesta para el correo existente (bloqueado por el hook) y el inexistente
select is(public.bloqueo_acceso_cliente('hook-seis@example.com'),
  public.bloqueo_acceso_cliente('no-existe-nunca-seis@example.com'),
  'bloqueo_acceso_cliente responde igual para un correo existente bloqueado y uno inexistente');
select is(public.registrar_fallo_acceso('no-existe-nunca-seis@example.com'),
  public.registrar_fallo_acceso('hook-seis@example.com'),
  'registrar_fallo_acceso responde igual para un correo existente bloqueado y uno inexistente');
reset role;

-- El rechazo del hook usa el mensaje genérico de GoTrue: no delata el bloqueo
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":true}'::jsonb) ->> 'message',
  'Invalid login credentials',
  'el rechazo del hook usa el mensaje de credenciales inválidas de GoTrue');

-- Flujo legítimo: 5 fallos reportados por el cliente bloquean SU contador (el panel y la
-- tienda muestran «Demasiados intentos»); el 6.º ve el bloqueo vigente sin contar otro
set local role anon;
select is(public.bloqueo_acceso_cliente('legitimo@example.com'), null::timestamptz,
  'sin fallos el cliente no está bloqueado');
select lives_ok(
  $$select public.registrar_fallo_acceso('legitimo@example.com') from generate_series(1, 4)$$,
  '4 fallos del cliente no bloquean');
select ok(public.registrar_fallo_acceso(' LEGITIMO@example.com ') > now() + interval '14 minutes',
  'el 5.º fallo del cliente (correo normalizado) bloquea ~15 minutos');
select ok(public.bloqueo_acceso_cliente('legitimo@example.com') > now(),
  'bloqueo_acceso_cliente ve el bloqueo del cliente');
select is(public.bloqueo_acceso_cliente(null), null::timestamptz, 'bloqueo_acceso_cliente(null) devuelve null');
select is(public.bloqueo_acceso_cliente(repeat('a', 255) || '@example.com'), null::timestamptz,
  'un correo de más de 254 caracteres no se hashea');
reset role;

-- Desbloqueo tras 15 min: con bloqueado_hasta vencido una contraseña válida ingresa y limpia
update public.intentos_acceso
set bloqueado_hasta = now() - interval '1 second', ultimo_fallo = now() - interval '15 minutes'
where correo_hash = private.hash_correo_acceso('hook-uno@example.com');
select is(
  public.verificar_intento_acceso(
    '{"user_id":"b1000000-0000-0000-0000-000000000001","valid":true}'::jsonb) ->> 'decision',
  'continue', 'pasados los 15 minutos una contraseña válida vuelve a ingresar');
select is((select count(*) from public.intentos_acceso
  where correo_hash = private.hash_correo_acceso('hook-uno@example.com')), 0::bigint,
  'el ingreso válido tras el desbloqueo reinicia el contador');

-- anon y authenticated ejecutan las RPC de acceso (dependen de private.hash_correo_acceso)
set local role anon;
select lives_ok($$select public.bloqueo_acceso_cliente('hook-dos@example.com')$$,
  'anon ejecuta bloqueo_acceso_cliente con el hash en private');
select throws_ok($$select public.bloqueo_acceso_hasta('hook-uno@example.com')$$, '42501', null,
  'anon NO ejecuta bloqueo_acceso_hasta (cierra el oráculo de enumeración)');
select lives_ok($$select public.registrar_fallo_acceso('rol-anon@example.com')$$,
  'anon ejecuta registrar_fallo_acceso con el hash en private');
reset role;
select set_config('request.jwt.claims', '{"email":"hook-dos@example.com"}', true);
set local role authenticated;
select lives_ok($$select public.bloqueo_acceso_cliente('hook-dos@example.com')$$,
  'authenticated ejecuta bloqueo_acceso_cliente');
select throws_ok($$select public.bloqueo_acceso_hasta('hook-dos@example.com')$$, '42501', null,
  'authenticated NO ejecuta bloqueo_acceso_hasta');
select lives_ok($$select public.limpiar_intentos_acceso()$$,
  'authenticated ejecuta limpiar_intentos_acceso');
reset role;
select is(has_function_privilege('anon', 'private.hash_correo_acceso(text)', 'execute'), false,
  'anon no ejecuta private.hash_correo_acceso directamente');
select is(has_function_privilege('anon', 'private.hash_correo_acceso_cliente(text)', 'execute'), false,
  'anon no ejecuta private.hash_correo_acceso_cliente directamente');
select is(
  (select array_agg(r order by r) from unnest(array['anon', 'authenticated', 'public']) r
   where has_function_privilege(r, 'public.bloqueo_acceso_hasta(text)', 'execute')),
  null::text[],
  'ni anon, ni authenticated, ni PUBLIC ejecutan bloqueo_acceso_hasta');

-- Sin el secreto de Vault falla cerrado, no vuelve a un hash sin clave
delete from vault.secrets where name = 'acceso_hmac';
select throws_ok(
  $$select public.bloqueo_acceso_cliente('hook-uno@example.com')$$,
  'P0001', 'falta el secreto acceso_hmac en Vault',
  'sin el secreto el contador del cliente falla cerrado');
select throws_ok(
  $$select private.hash_correo_acceso('hook-uno@example.com')$$,
  'P0001', 'falta el secreto acceso_hmac en Vault',
  'sin el secreto acceso_hmac el hash falla cerrado');
select throws_ok(
  $$select public.verificar_intento_acceso('{"user_id":"b1000000-0000-0000-0000-000000000001","valid":true}'::jsonb)$$,
  'P0001', 'falta el secreto acceso_hmac en Vault',
  'sin el secreto el hook falla y GoTrue rechaza el ingreso');

select * from finish();
rollback;
