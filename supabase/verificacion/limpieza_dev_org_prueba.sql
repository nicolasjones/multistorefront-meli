-- MSF-671 (lote 109): borra la organización de prueba `Org T019` del DEV compartido. Solo para el DEV.
-- La creó `supabase/verificacion/clientes_explain.sql` / `clientes_plan_indices.test.sql` corridos contra el DEV (5001 clientes, 0 usuarios, 0 empresas).
-- SEGURO POR OMISIÓN: todo corre en una transacción y termina en ROLLBACK salvo que pases `-v confirmar=1`. Corré primero sin confirmar y leé los
-- conteos por tabla (salen como NOTICE); recién después con `-v confirmar=1`.
--
--   docker exec -i supabase_db_multistorefront-meli-supabase-dev psql -U postgres -v ON_ERROR_STOP=1 < supabase/verificacion/limpieza_dev_org_prueba.sql
--   docker exec -i supabase_db_multistorefront-meli-supabase-dev psql -U postgres -v ON_ERROR_STOP=1 -v confirmar=1 < supabase/verificacion/limpieza_dev_org_prueba.sql
--
-- Por qué tantas guardas: TODAS las claves foráneas a `organizaciones` son `on delete cascade`, así que borrar una organización se lleva sus comprobantes,
-- pedidos, productos, cobros, etc. Antes de borrar, el script aborta (no se confirma nada) si:
--   1. la organización no se llama EXACTAMENTE como `nombre_esperado` (por omisión `Org T019`; con otro `-v org_id=<uuid>` hay que pasar también
--      `-v nombre_esperado='Org T0NN'`: es la marca explícita de que sabés qué estás borrando) o ese nombre no tiene el formato de las
--      organizaciones de prueba del repo, `^Org T[0-9]+$` (los dos scripts de medición siembran `Org T019`);
--   2. tiene usuarios o empresas;
--   3. CUALQUIER tabla con clave foránea a `organizaciones` tiene filas de esa organización fuera de la lista `tablas_permitidas`
--      (por omisión: `dominio.clientes` y las dos tablas de permisos que se siembran solas al crear la organización). El script nombra
--      la tabla; si es un dato auto-sembrado y vacío de sentido de negocio, se agrega a la lista a conciencia:
--      `-v tablas_permitidas='dominio.clientes,permisos_rol,permisos_rol_accion,<otra>'` (las tablas de `public` van sin el prefijo `public.`);
--   4. después de borrar quedan filas de esas tablas (la cascada no alcanzó).
-- Si la organización ya no existe, termina sin error («nada que limpiar»): se puede repetir.
-- Reversión: no hay (es un borrado de datos de prueba); si hace falta, `pg_dump` del DEV o una copia restaurada antes de confirmar.
\set ON_ERROR_STOP on
\if :{?confirmar}
\else
  \set confirmar 0
\endif
\if :{?org_id}
  \if :{?nombre_esperado}
  \else
    \set nombre_esperado ''
  \endif
\else
  \set org_id '19a0c000-0000-4000-8000-000000005019'
  \if :{?nombre_esperado}
  \else
    \set nombre_esperado 'Org T019'
  \endif
\endif
\if :{?tablas_permitidas}
\else
  \set tablas_permitidas 'dominio.clientes,permisos_rol,permisos_rol_accion'
\endif

begin;
select set_config('limpieza.org_id', :'org_id', true),
       set_config('limpieza.nombre_esperado', :'nombre_esperado', true),
       set_config('limpieza.tablas_permitidas', :'tablas_permitidas', true);

create function pg_temp.verificar_limpieza(p_borrado boolean) returns void language plpgsql as $$
declare
  v_id uuid := current_setting('limpieza.org_id')::uuid;
  v_esperado text := current_setting('limpieza.nombre_esperado');
  v_permitidas text[] := string_to_array(current_setting('limpieza.tablas_permitidas'), ',');
  v_nombre text;
  v_fk record;
  v_filas bigint;
  v_usuarios bigint;
  v_empresas bigint;
  v_ajenas text := '';
begin
  if p_borrado then
    -- Después del delete: no puede quedar ninguna fila de esa organización en ninguna tabla con clave foránea a organizaciones.
    for v_fk in
      select c.conrelid::regclass::text as tabla, a.attname::text as columna
        from pg_constraint c
        join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
       where c.contype = 'f' and c.confrelid = 'public.organizaciones'::regclass and array_length(c.conkey, 1) = 1
    loop
      execute format('select count(*) from %s where %I = $1', v_fk.tabla, v_fk.columna) using v_id into v_filas;
      if v_filas > 0 then
        raise exception 'Quedan % filas de la organización borrada en % (%): la cascada no las alcanzó, se revierte todo.', v_filas, v_fk.tabla, v_fk.columna;
      end if;
    end loop;
    return;
  end if;
  select nombre into v_nombre from public.organizaciones where id = v_id;
  if v_nombre is null then
    raise notice 'La organización % no existe: nada que limpiar.', v_id;
    return;
  end if;
  if v_esperado = '' or v_nombre is distinct from v_esperado then
    raise exception 'La organización % se llama «%» y nombre_esperado es «%»: pasá -v nombre_esperado con el nombre exacto.', v_id, v_nombre, v_esperado;
  end if;
  if v_nombre !~ '^Org T[0-9]+$' then
    raise exception 'La organización % se llama «%»: no tiene el formato de las organizaciones de prueba (^Org T[0-9]+$).', v_id, v_nombre;
  end if;
  select count(*) into v_usuarios from public.usuarios_organizacion where organizacion_id = v_id;
  select count(*) into v_empresas from dominio.empresas where organizacion_id = v_id;
  if v_usuarios <> 0 or v_empresas <> 0 then
    raise exception 'La organización % («%») tiene % usuarios y % empresas: no es de prueba vacía.', v_id, v_nombre, v_usuarios, v_empresas;
  end if;
  -- Todas las tablas con clave foránea (de una columna) a organizaciones: cuántas filas de esta organización tiene cada una.
  for v_fk in
    select c.conrelid::regclass::text as tabla, a.attname::text as columna
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
     where c.contype = 'f' and c.confrelid = 'public.organizaciones'::regclass and array_length(c.conkey, 1) = 1
     order by 1, 2
  loop
    execute format('select count(*) from %s where %I = $1', v_fk.tabla, v_fk.columna) using v_id into v_filas;
    if v_filas > 0 then
      raise notice '  % (%): % filas', v_fk.tabla, v_fk.columna, v_filas;
      if regexp_replace(v_fk.tabla, '^public\.', '') <> all (v_permitidas) then
        v_ajenas := v_ajenas || format(' %s(%s)=%s', v_fk.tabla, v_fk.columna, v_filas);
      end if;
    end if;
  end loop;
  if v_ajenas <> '' then
    raise exception 'La organización % («%») tiene datos en tablas fuera de tablas_permitidas:%. No es de prueba vacía: no se borra.', v_id, v_nombre, v_ajenas;
  end if;
  raise notice 'Se borrará «%» (%): solo tiene datos en las tablas permitidas.', v_nombre, v_id;
end $$;

select pg_temp.verificar_limpieza(false);

delete from public.organizaciones where id = current_setting('limpieza.org_id')::uuid and nombre = current_setting('limpieza.nombre_esperado') returning id, nombre;

select pg_temp.verificar_limpieza(true);

\if :confirmar
  commit;
  \echo 'CONFIRMADO (o nada que limpiar): organización de prueba borrada.'
\else
  rollback;
  \echo 'ROLLBACK (simulacro): no se cambió nada. Repetí con -v confirmar=1 para confirmar.'
\endif
