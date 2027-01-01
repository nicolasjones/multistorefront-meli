-- MSF-1142 · F-NOT-03 (CA-NOT-03-11, RF-NOT-04-7): la regla de todo aviso nuevo.
-- Todo tipo del catálogo declara un canal válido y un destino base con el formato cerrado cuyo primer segmento es de SU sección.
-- La tabla de correspondencia sección → primer segmento permitido se declara acá: un tipo de una sección nueva hace fallar el
-- CI hasta que se agregue su fila (y con ella la decisión de a qué pantalla lleva). Sin datos de fixture: lee el catálogo migrado.
begin;

select plan(5);

create temp table correspondencia (seccion text primary key, primer_segmento text not null) on commit drop;
insert into correspondencia (seccion, primer_segmento) values
  ('consultas', 'consultas'),
  ('ventas', 'ventas'),
  -- El resumen semanal es de Usuarios y permisos y lleva a Inicio (decisión 12 de MSF-1141).
  ('usuarios_permisos', ''),
  ('stock', 'stock'),
  ('cotizacion_dolar', 'cotizacion'),
  ('rentabilidad', 'rentabilidad');

select is(
  (select coalesce(string_agg(t.clave, ', ' order by t.clave), '') from public.tipos_aviso t where t.canal is null
     or t.canal not in ('cola_correo', 'correo_propio', 'solo_campana')),
  '', 'todo tipo de aviso declara un canal válido');

select is(
  (select coalesce(string_agg(t.clave, ', ' order by t.clave), '') from public.tipos_aviso t where t.destino_base is null),
  '', 'todo tipo de aviso declara su destino base');

select is(
  (select coalesce(string_agg(t.clave, ', ' order by t.clave), '') from public.tipos_aviso t
    where t.destino_base is not null
      and t.destino_base !~ '^/([A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*)?(\?[A-Za-z0-9_-]+=[A-Za-z0-9_-]+(&[A-Za-z0-9_-]+=[A-Za-z0-9_-]+)*)?$'),
  '', 'todo destino base cumple el formato cerrado');

select is(
  (select coalesce(string_agg(t.clave, ', ' order by t.clave), '') from public.tipos_aviso t
    where not exists (select 1 from correspondencia c where c.seccion = t.seccion)),
  '', 'toda sección de un tipo de aviso figura en la tabla de correspondencia de este test');

select is(
  (select coalesce(string_agg(t.clave, ', ' order by t.clave), '') from public.tipos_aviso t
     join correspondencia c on c.seccion = t.seccion
    where t.destino_base is not null
      and split_part(ltrim(split_part(t.destino_base, '?', 1), '/'), '/', 1) <> c.primer_segmento),
  '', 'el destino base de cada tipo es de la pantalla de su sección');

select * from finish();
rollback;
