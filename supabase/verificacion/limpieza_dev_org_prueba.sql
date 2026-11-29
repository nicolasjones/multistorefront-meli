-- MSF-671 (lote 109): borra la organización de prueba `Org T019` del DEV compartido. Solo para el DEV.
-- La creó `supabase/verificacion/clientes_explain.sql` / `clientes_plan_indices.test.sql` corridos contra el DEV (5001 clientes, 0 usuarios, 0 empresas).
-- SEGURO POR OMISIÓN: todo corre en una transacción y termina en ROLLBACK salvo que pases `-v confirmar=1`. Corré primero sin confirmar
-- y mirá los conteos; recién después con `-v confirmar=1`.
--
--   docker exec -i supabase_db_multistorefront-meli-supabase-dev psql -U postgres -v ON_ERROR_STOP=1 < supabase/verificacion/limpieza_dev_org_prueba.sql
--   docker exec -i supabase_db_multistorefront-meli-supabase-dev psql -U postgres -v ON_ERROR_STOP=1 -v confirmar=1 < supabase/verificacion/limpieza_dev_org_prueba.sql
--
-- Condiciones que aborta (la transacción no se confirma): la organización no existe o no se llama `Org T…`; tiene usuarios o empresas; después de
-- borrar queda algún cliente suyo (la cascada no los alcanzó). Con `-v org_id=<uuid>` se limpia otra organización `Org T…` con el mismo criterio.
-- Reversión: no hay (es un borrado de datos de prueba); antes de confirmar, `pg_dump` del DEV o una copia restaurada, si hace falta.
\set ON_ERROR_STOP on
\if :{?confirmar}
\else
  \set confirmar 0
\endif
\if :{?org_id}
\else
  \set org_id '19a0c000-0000-4000-8000-000000005019'
\endif

begin;
select set_config('limpieza.org_id', :'org_id', true);

do $$
declare
  v_id uuid := current_setting('limpieza.org_id')::uuid;
  v_nombre text;
  v_usuarios bigint;
  v_empresas bigint;
  v_clientes bigint;
begin
  select nombre into v_nombre from public.organizaciones where id = v_id;
  if v_nombre is null then
    raise exception 'La organización % no existe: nada que limpiar.', v_id;
  end if;
  if v_nombre not like 'Org T%' then
    raise exception 'La organización % se llama «%»: este script solo borra organizaciones de prueba «Org T…».', v_id, v_nombre;
  end if;
  select count(*) into v_usuarios from public.usuarios_organizacion where organizacion_id = v_id;
  select count(*) into v_empresas from dominio.empresas where organizacion_id = v_id;
  select count(*) into v_clientes from public.clientes where organizacion_id = v_id;
  if v_usuarios <> 0 or v_empresas <> 0 then
    raise exception 'La organización % («%») tiene % usuarios y % empresas: no es de prueba vacía, no se borra.', v_id, v_nombre, v_usuarios, v_empresas;
  end if;
  raise notice 'Se borrará «%» (%): % clientes, 0 usuarios, 0 empresas.', v_nombre, v_id, v_clientes;
end $$;

delete from public.organizaciones where id = current_setting('limpieza.org_id')::uuid and nombre like 'Org T%' returning id, nombre;

do $$
declare v_restan bigint;
begin
  select count(*) into v_restan from public.clientes where organizacion_id = current_setting('limpieza.org_id')::uuid;
  if v_restan <> 0 then
    raise exception 'Quedaron % clientes de la organización borrada: la cascada no los alcanzó, se revierte todo.', v_restan;
  end if;
end $$;

\if :confirmar
  commit;
  \echo 'CONFIRMADO: organización de prueba borrada.'
\else
  rollback;
  \echo 'ROLLBACK (simulacro): no se cambió nada. Repetí con -v confirmar=1 para confirmar.'
\endif
