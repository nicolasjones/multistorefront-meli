-- Reparto de personas y fechas de las publicaciones de Mercado Libre del dataset demo (paso SQL, antes de 99-fechas.sql).
-- Solo el Administrador puede cargar publicaciones por la RPC, así que todas nacen suyas y de hoy: acá se reparten entre tres
-- personas (Administrador, Operador y Depósito, como si cada una las hubiera cargado) y en los últimos 25 días, y el historial
-- (bitácora) acompaña a cada publicación. Determinista (deriva de md5(id)) e idempotente.
--   psql "$DEMO_DB_URL" -v org="San Javucho y Mundo JC (demo)" -v sufijo="" -f sql/92-publicaciones-control.sql
\set ON_ERROR_STOP on
begin;
set local session_replication_role = replica;
with org as (select id from public.organizaciones where nombre = :'org'),
personas as (
  select array_agg(u.id order by x.ord) as ids
    from unnest(array['admin', 'operador', 'deposito']) with ordinality as x(clave, ord)
    join auth.users u on u.email = x.clave || :'sufijo' || '@demo.msf.test'
),
asig as (
  select p.id,
         (select ids[1 + (('x' || substr(md5(p.id::text), 1, 6))::bit(24)::int % 3)] from personas) as persona,
         (('x' || substr(md5(p.id::text), 7, 6))::bit(24)::int % 25) as dias,
         (('x' || substr(md5(p.id::text), 13, 4))::bit(16)::int % 600) as minutos
    from dominio.publicaciones_control p join org on org.id = p.organizacion_id
)
update dominio.publicaciones_control p
   set cargado_por = a.persona,
       fecha = (now() at time zone 'America/Argentina/Buenos_Aires')::date - a.dias,
       created_at = now() - make_interval(days => a.dias, mins => a.minutos),
       updated_at = now() - make_interval(days => a.dias, mins => a.minutos)
  from asig a where a.id = p.id;
update dominio.bitacora_control_publicaciones b
   set persona_id = p.cargado_por,
       created_at = least(p.created_at + case b.tipo when 'registro' then interval '0' when 'vinculo' then interval '0' else interval '3 hours' end,
                          p.created_at + (now() - p.created_at) / 2)
  from dominio.publicaciones_control p
 where p.id = b.publicacion_id and p.empresa_id = b.empresa_id
   and p.organizacion_id = (select id from public.organizaciones where nombre = :'org');
commit;
select 'publicaciones de Mercado Libre repartidas: ' || count(*) from dominio.publicaciones_control p
 join public.organizaciones o on o.id = p.organizacion_id where o.nombre = :'org';
