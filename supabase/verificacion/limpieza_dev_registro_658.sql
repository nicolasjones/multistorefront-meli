-- MSF-658 (lote 109): alinea el NOMBRE de la fila `20261019120000` del registro de migraciones del DEV con el del repo.
-- Contexto: el guard renumeró archivos pero no filas. En el DEV la versión `20261019120000` figura como `productos_de_proveedor_costo`
-- (es la numeración anterior de esa migración) y el SQL de `productos_codigo_barras` (la `20261019120000` del repo) corrió después bajo
-- `20261022120850`. Los dos efectos existen; solo el nombre de la fila engaña a `supabase migration list` y a los diagnósticos.
-- No borra nada, no toca `20261022120850` (es el histórico de cuándo corrió el SQL de código de barras: el diagnóstico la clasifica
-- como «renumerada» porque el repo tiene un archivo con ese nombre) y NO cambia qué se aplica: el aplicador decide por versión.
-- SEGURO POR OMISIÓN: ROLLBACK salvo `-v confirmar=1`. Aborta si el objeto de la migración no existe (renombrar sin el objeto sería mentir).
--
--   docker exec -i supabase_db_multistorefront-meli-supabase-dev psql -U postgres -v ON_ERROR_STOP=1 < supabase/verificacion/limpieza_dev_registro_658.sql
--   docker exec -i supabase_db_multistorefront-meli-supabase-dev psql -U postgres -v ON_ERROR_STOP=1 -v confirmar=1 < supabase/verificacion/limpieza_dev_registro_658.sql
--
-- Si ya está alineada, termina sin error («nada que hacer»): se puede repetir.
-- Reversión: update supabase_migrations.schema_migrations set name = 'productos_de_proveedor_costo' where version = '20261019120000';
\set ON_ERROR_STOP on
\if :{?confirmar}
\else
  \set confirmar 0
\endif

begin;

do $$
declare v_nombre text;
begin
  select name into v_nombre from supabase_migrations.schema_migrations where version = '20261019120000';
  if v_nombre is null then
    raise notice 'La versión 20261019120000 no está registrada: no hay nada que alinear.';
    return;
  end if;
  if v_nombre = 'productos_codigo_barras' then
    raise notice 'La versión 20261019120000 ya figura como productos_codigo_barras: nada que hacer.';
    return;
  end if;
  if v_nombre <> 'productos_de_proveedor_costo' then
    raise exception 'La versión 20261019120000 figura como «%», no como productos_de_proveedor_costo: revisar a mano antes de tocar.', v_nombre;
  end if;
  -- Efecto de `productos_codigo_barras` (20261019120000 del repo): la columna y el índice único por organización.
  if not exists (select 1 from information_schema.columns where table_schema = 'dominio' and table_name = 'productos' and column_name = 'codigo_barras')
     or to_regclass('dominio.productos_org_codigo_barras_uidx') is null then
    raise exception 'Falta dominio.productos.codigo_barras o su índice: el SQL de productos_codigo_barras no corrió; dejá que el aplicador lo reaplique, no renombres.';
  end if;
  -- Efecto de `productos_de_proveedor_costo` (20261019120001 del repo): la función devuelve `costo`.
  if to_regprocedure('public.productos_de_proveedor(uuid, integer, integer)') is null
     or pg_get_function_result('public.productos_de_proveedor(uuid, integer, integer)'::regprocedure) not like '%costo numeric%' then
    raise exception 'public.productos_de_proveedor no devuelve «costo»: el SQL de productos_de_proveedor_costo no corrió.';
  end if;
  if not exists (select 1 from supabase_migrations.schema_migrations where version = '20261019120001') then
    raise exception 'La versión 20261019120001 (productos_de_proveedor_costo del repo) no está registrada: el aplicador la va a correr; esperá a que lo haga y repetí.';
  end if;
end $$;

update supabase_migrations.schema_migrations
   set name = 'productos_codigo_barras'
 where version = '20261019120000' and name = 'productos_de_proveedor_costo'
returning version, name;

\if :confirmar
  commit;
  \echo 'CONFIRMADO: la fila 20261019120000 ahora se llama productos_codigo_barras.'
\else
  rollback;
  \echo 'ROLLBACK (simulacro): no se cambió nada. Repetí con -v confirmar=1 para confirmar.'
\endif
