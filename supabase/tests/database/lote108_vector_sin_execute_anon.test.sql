-- Lote 108 (MSF-670): ninguna rutina de la extensión `vector` es ejecutable por `anon` ni por PUBLIC (se publicaban ~118 como
-- `/rpc/...` en `public`), pero `authenticated` y `service_role` las conservan para no romper la búsqueda documental.
-- Recorre el catálogo en vez de listar funciones: una actualización de la extensión que las recree con el EXECUTE por defecto
-- hace fallar este test. Si `vector` no está instalada, las pruebas pasan en vacío (sin la extensión no hay superficie).
begin;

select plan(5);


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

select is(
  (select count(*) from rutinas_vector where has_function_privilege('anon', oid, 'execute'))::int, 0,
  'anon no ejecuta ninguna rutina de la extensión vector'
);

select is(
  (select count(*) from rutinas_vector r join pg_proc p on p.oid = r.oid
    where exists (select 1 from aclexplode(coalesce(p.proacl, acldefault('f', p.proowner))) a where a.grantee = 0 and a.privilege_type = 'EXECUTE'))::int, 0,
  'PUBLIC no tiene EXECUTE sobre ninguna rutina de la extensión vector (anon no lo hereda)'
);

select is(
  (select count(*) from rutinas_vector where not has_function_privilege('authenticated', oid, 'execute'))::int, 0,
  'authenticated conserva EXECUTE sobre las rutinas de vector'
);

select is(
  (select count(*) from rutinas_vector where not has_function_privilege('service_role', oid, 'execute'))::int, 0,
  'service_role conserva EXECUTE sobre las rutinas de vector'
);

select * from finish();
rollback;
