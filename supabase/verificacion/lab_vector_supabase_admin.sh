#!/usr/bin/env bash
# Laboratorio reproducible de MSF-670 (lote 108): reproduce la topología de Supabase donde la extensión `vector` es de `supabase_admin`
# (superusuario) y `postgres` es un rol NO superusuario que es dueño de las funciones de la app. Aplica DOS veces la migración
# 20270522000000 con `supabase_admin` (el paso manual del runbook) y comprueba que:
#   - anon deja de ejecutar las rutinas de vector (118 -> 0);
#   - una SECURITY DEFINER de `postgres` que usa operadores/funciones de vector y un insert con cast `::vector(3)` siguen funcionando
#     para authenticated y service_role (antes de este arreglo fallaban con «permission denied for function cosine_distance/vector»).
# Uso: supabase/verificacion/lab_vector_supabase_admin.sh   (requiere docker; imagen pgvector/pgvector:0.8.0-pg15-trixie, ~sin red si ya está)
set -euo pipefail
cd "$(dirname "$0")/../.."
IMAGEN="${IMAGEN_PGVECTOR:-pgvector/pgvector:0.8.0-pg15-trixie}"
C="lab-vector-$$"
trap 'docker rm -f "$C" >/dev/null 2>&1 || true' EXIT
docker run -d --name "$C" -e POSTGRES_USER=supabase_admin -e POSTGRES_PASSWORD=lab "$IMAGEN" >/dev/null
for _ in $(seq 1 40); do docker exec "$C" pg_isready -U supabase_admin -q && break; sleep 1; done
sleep 2
adm() { docker exec -i "$C" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -qAt "$@"; }
adm <<'SQL'
create role anon nologin; create role authenticated nologin; create role service_role nologin;
create role postgres login createrole;           -- NO superusuario, como en Supabase
create schema private authorization postgres; grant usage on schema public to anon, authenticated, service_role, postgres;
grant create on schema public to postgres;
create extension vector;                          -- dueño: supabase_admin
alter schema private owner to postgres;
SQL
adm <<'SQL'
set role postgres;
create function private.buscar() returns float8 language sql security definer set search_path = ''
  as $f$ select (('[1,2,3]'::public.vector(3)) operator(public.<=>) ('[1,2,4]'::public.vector(3)))::float8 + public.cosine_distance('[1,2,3]'::public.vector(3), '[1,2,4]'::public.vector(3))::float8 $f$;
create table public.fragmentos_lab (e public.vector(3));
grant usage on schema private to authenticated, service_role;
grant execute on function private.buscar() to authenticated, service_role;
grant insert on public.fragmentos_lab to authenticated, service_role;
SQL
contar() { adm -c "select count(*) from pg_proc p join pg_depend d on d.objid=p.oid and d.deptype='e' where d.refobjid=(select oid from pg_extension where extname='vector') and has_function_privilege('anon',p.oid,'execute')"; }
antes=$(contar); echo "anon ejecuta ${antes} rutinas de vector (antes)"
for i in 1 2; do docker exec -i "$C" psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -1 -q < supabase/migrations/20270522000000_extension_vector_sin_execute_anon.sql; done
despues=$(contar); echo "anon ejecuta ${despues} rutinas de vector (despues de aplicar dos veces)"
[ "$despues" = "0" ] || { echo "FALLA: anon sigue ejecutando rutinas de vector"; exit 1; }
for rol in authenticated service_role; do
  adm -c "set role $rol; select private.buscar();" >/dev/null || { echo "FALLA: $rol no puede usar la SECURITY DEFINER que usa vector"; exit 1; }
  adm -c "set role $rol; insert into public.fragmentos_lab values ('[1,2,3]'::public.vector(3));" >/dev/null || { echo "FALLA: $rol no puede insertar con cast ::vector(3)"; exit 1; }
  echo "$rol: SECURITY DEFINER con vector e insert con cast OK"
done
if adm -c "set role anon; select '[1,2,3]'::public.vector(3);" >/dev/null 2>&1; then echo "FALLA: anon pudo usar vector"; exit 1; fi
echo "anon: sin acceso a vector (esperado). Laboratorio OK"
