-- Lote 108 (MSF-670): ninguna rutina de la extensión `vector` es ejecutable por `anon` ni por PUBLIC (se publicaban ~118 como
-- `/rpc/...` en `public`), pero `authenticated` y `service_role` las conservan para no romper la búsqueda documental.
-- Recorre el catálogo en vez de listar funciones: una actualización de la extensión que las recree con el EXECUTE por defecto
-- hace fallar este test. Si `vector` no está instalada, las pruebas pasan en vacío (sin la extensión no hay superficie).
--
-- LÍMITE (descubierto en el CI): en la imagen de Supabase las rutinas de `vector` pertenecen a `supabase_admin` y `postgres` (el rol que
-- migra y que corre este test) no es miembro de ese rol, así que la migración NO puede revocar (REVOKE sin ser dueño solo avisa). En ese
-- caso las pruebas 2 y 3 se saltan con la razón y la corrección la aplica quien sí es dueño (runbook de docs/revision-seguridad-lote-108.md).
-- Donde el rol que corre sí alcanza al dueño (base descartable con superusuario, o un entorno con `supabase_admin`), se exigen por completo.
begin;

select plan(9);


create temp table rutinas_vector on commit drop as
select p.oid as oid
  from pg_depend d
  join pg_extension e on e.oid = d.refobjid and d.refclassid = 'pg_extension'::regclass and e.extname = 'vector'
  join pg_proc p on d.classid = 'pg_proc'::regclass and d.objid = p.oid
 where d.deptype = 'e';


select diag('dueños de las rutinas de vector: ' || coalesce((select string_agg(distinct pg_get_userbyid(p.proowner)::text, ', ') from rutinas_vector r join pg_proc p on p.oid = r.oid), 'ninguno') || '; rol actual: ' || current_user);

select ok(
  not exists (select 1 from pg_extension where extname = 'vector') or (select count(*) from rutinas_vector) > 20,
  'el recorrido encuentra las rutinas de vector (no pasa en vacío cuando la extensión está instalada)'
);

create temp table alcance on commit drop as
select coalesce(bool_and(p.proowner = (select oid from pg_roles where rolname = current_user) or pg_has_role(current_user, p.proowner, 'usage')), true) as alcanza
  from rutinas_vector r join pg_proc p on p.oid = r.oid;

select case when (select alcanza from alcance) then
  is((select count(*) from rutinas_vector where has_function_privilege('anon', oid, 'execute'))::int, 0, 'anon no ejecuta ninguna rutina de la extensión vector')
else
  skip('el rol que migra no es dueño de las rutinas de vector (las debe revocar supabase_admin; ver docs/revision-seguridad-lote-108.md)', 1)
end;

select case when (select alcanza from alcance) then
  is((select count(*) from rutinas_vector r join pg_proc p on p.oid = r.oid
       where exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))::int, 0,
     'PUBLIC no tiene EXECUTE sobre ninguna rutina de la extensión vector (anon no lo hereda)')
else
  skip('el rol que migra no es dueño de las rutinas de vector (ver prueba anterior)', 1)
end;

select is(
  (select count(*) from rutinas_vector where not has_function_privilege('authenticated', oid, 'execute'))::int, 0,
  'authenticated conserva EXECUTE sobre las rutinas de vector'
);

select is(
  (select count(*) from rutinas_vector where not has_function_privilege('service_role', oid, 'execute'))::int, 0,
  'service_role conserva EXECUTE sobre las rutinas de vector'
);

-- Después de revocar, la búsqueda documental sigue funcionando: una SECURITY DEFINER del dueño que usa el tipo, el operador y la función de
-- distancia de vector (como private.buscar_fragmentos) y un insert con cast `::vector(3)` hechos por authenticated y service_role.
-- Estas pruebas corren SIEMPRE (también donde las anteriores se saltan): sin la migración o con ella, nada de vector se rompe.
create function private.t108_distancia() returns float8
language sql security definer set search_path = ''
as $f$ select ((('[1,2,3]'::public.vector(3)) operator(public.<=>) ('[1,2,4]'::public.vector(3)))::float8 + public.cosine_distance('[1,2,3]'::public.vector(3), '[1,2,4]'::public.vector(3))::float8) $f$;
grant usage on schema private to authenticated, service_role;
grant execute on function private.t108_distancia() to authenticated, service_role;
create table public.t108_v (e public.vector(3));
grant insert, select on public.t108_v to authenticated, service_role;

set local role authenticated;
select lives_ok($$select private.t108_distancia()$$, 'authenticated ejecuta una SECURITY DEFINER que usa operadores y funciones de vector');
select lives_ok($$insert into public.t108_v values ('[1,2,3]'::public.vector(3))$$, 'authenticated inserta con cast ::vector(3)');
reset role;
set local role service_role;
select lives_ok($$select private.t108_distancia()$$, 'service_role ejecuta una SECURITY DEFINER que usa operadores y funciones de vector');
select lives_ok($$insert into public.t108_v values ('[1,2,3]'::public.vector(3))$$, 'service_role inserta con cast ::vector(3)');
reset role;

select * from finish();
rollback;
