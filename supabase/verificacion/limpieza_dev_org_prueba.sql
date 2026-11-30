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
--   3. CUALQUIER tabla de la cascada tiene filas de esa organización fuera de la lista `tablas_permitidas`. La cascada son las tablas con clave foránea
--      (de una o de VARIAS columnas) a `organizaciones` y TAMBIÉN sus descendientes por `on delete cascade` (las hijas de `dominio.clientes`, que no
--      apuntan directo a la organización): el simulacro las cuenta y las lista como NOTICE con la marca «[hija en cascada]».
--      (por omisión: `dominio.clientes` y las dos tablas de permisos que se siembran solas al crear la organización). El script nombra
--      la tabla; si es un dato auto-sembrado y vacío de sentido de negocio, se agrega a la lista a conciencia:
--      `-v tablas_permitidas='dominio.clientes,permisos_rol,permisos_rol_accion,<otra>'` (las tablas de `public` van sin el prefijo `public.`);
--   4. después de borrar, en alguna tabla de la cascada no desapareció EXACTAMENTE lo que se contó antes (total_antes - filas de la organización): la
--      cascada no alcanzó filas, o se llevó algo ajeno. Limitación declarada: una tabla alcanzable por varias rutas se cuenta por la primera (las directas
--      primero); los descendientes con otro tipo de borrado (`restrict`, `set null`) no son parte de la cascada y, si tienen filas, el `delete` falla.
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

-- Tablas que se llevaría la cascada: (1) las que tienen clave foránea a `organizaciones` (de UNA o de VARIAS columnas, con `conkey`/`confkey`) y (2) sus
-- DESCENDIENTES por claves foráneas `on delete cascade` (p. ej. las hijas de `dominio.clientes`, que no apuntan directo a la organización). `predicado` es la
-- condición «esta fila es de la organización» (`@@` = alias de la tabla, `$1` = id de la organización); para un descendiente es un `exists` contra su padre.
-- Una tabla alcanzable por varias rutas se cuenta por la primera que se encuentra (las directas primero).
create temp table cascada (tabla text not null, columnas text not null, predicado text not null, nivel int not null, expandida boolean not null default false,
                           total_antes bigint, filas_org bigint) on commit drop;

create function pg_temp.descubrir_cascada() returns void language plpgsql as $$
declare
  v_nivel int := 0;
  v_pend record;
  v_hijo record;
begin
  insert into cascada (tabla, columnas, predicado, nivel)
  select distinct on (c.conrelid) c.conrelid::regclass::text,
         (select string_agg(a.attname::text, ',' order by k.n) from unnest(c.conkey) with ordinality k(ck, n) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.ck),
         (select string_agg(case when pa.attname = 'id' then format('@@.%I = $1', a.attname)
                                 else format('@@.%I = (select o.%I from public.organizaciones o where o.id = $1)', a.attname, pa.attname) end, ' and ' order by k.n)
            from unnest(c.conkey, c.confkey) with ordinality k(ck, fk, n)
            join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.ck
            join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = k.fk),
         0
    from pg_constraint c
   where c.contype = 'f' and c.confrelid = 'public.organizaciones'::regclass
   order by c.conrelid, c.oid;
  while v_nivel < 10 loop
    exit when not exists (select 1 from cascada where not expandida and nivel = v_nivel);
    for v_pend in select tabla, predicado from cascada where not expandida and nivel = v_nivel loop
      for v_hijo in
        select c.conrelid::regclass::text as tabla,
               (select string_agg(a.attname::text, ',' order by k.n) from unnest(c.conkey) with ordinality k(ck, n) join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.ck) as columnas,
               (select string_agg(format('p%s.%I = @@.%I', v_nivel, pa.attname, a.attname), ' and ' order by k.n)
                  from unnest(c.conkey, c.confkey) with ordinality k(ck, fk, n)
                  join pg_attribute a on a.attrelid = c.conrelid and a.attnum = k.ck
                  join pg_attribute pa on pa.attrelid = c.confrelid and pa.attnum = k.fk) as uniones
          from pg_constraint c
         where c.contype = 'f' and c.confdeltype = 'c' and c.confrelid = v_pend.tabla::regclass and c.conrelid <> c.confrelid
         order by c.conrelid::regclass::text, c.oid
      loop
        continue when exists (select 1 from cascada where tabla = v_hijo.tabla);
        insert into cascada (tabla, columnas, predicado, nivel)
        values (v_hijo.tabla, v_hijo.columnas,
                format('exists (select 1 from %s p%s where %s and %s)', v_pend.tabla, v_nivel, v_hijo.uniones, replace(v_pend.predicado, '@@', 'p' || v_nivel)),
                v_nivel + 1);
      end loop;
      update cascada set expandida = true where tabla = v_pend.tabla;
    end loop;
    v_nivel := v_nivel + 1;
  end loop;
end $$;

create function pg_temp.verificar_limpieza(p_borrado boolean) returns void language plpgsql as $$
declare
  v_id uuid := current_setting('limpieza.org_id')::uuid;
  v_esperado text := current_setting('limpieza.nombre_esperado');
  v_permitidas text[] := string_to_array(current_setting('limpieza.tablas_permitidas'), ',');
  v_nombre text;
  v_fk record;
  v_filas bigint;
  v_total bigint;
  v_usuarios bigint;
  v_empresas bigint;
  v_ajenas text := '';
begin
  if p_borrado then
    -- Después del delete: de cada tabla de la cascada (directas y descendientes) tienen que haber desaparecido EXACTAMENTE las filas de la organización
    -- (total_ahora = total_antes - filas de la organización): si quedan, la cascada no las alcanzó; si faltan de más, se borró algo ajeno.
    for v_fk in select tabla, total_antes, filas_org from cascada order by nivel, tabla loop
      execute format('select count(*) from %s', v_fk.tabla) into v_total;
      if v_total <> v_fk.total_antes - v_fk.filas_org then
        raise exception 'En % había % filas (% de la organización) y ahora hay %: la cascada no se comportó como se esperaba, se revierte todo.', v_fk.tabla, v_fk.total_antes, v_fk.filas_org, v_total;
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
  -- Todas las tablas de la cascada (con clave foránea de una o varias columnas a organizaciones, y sus descendientes por `on delete cascade`): cuántas filas
  -- de esta organización tiene cada una (se listan todas con filas, también las hijas de dominio.clientes).
  perform pg_temp.descubrir_cascada();
  for v_fk in select tabla, columnas, predicado, nivel from cascada order by nivel, tabla loop
    execute format('select count(*) from %s t where %s', v_fk.tabla, replace(v_fk.predicado, '@@', 't')) using v_id into v_filas;
    execute format('select count(*) from %s', v_fk.tabla) into v_total;
    update cascada set filas_org = v_filas, total_antes = v_total where tabla = v_fk.tabla;
    if v_filas > 0 then
      raise notice '  % (%)%: % filas', v_fk.tabla, v_fk.columnas, case when v_fk.nivel > 0 then ' [hija en cascada]' else '' end, v_filas;
      if regexp_replace(v_fk.tabla, '^public\.', '') <> all (v_permitidas) then
        v_ajenas := v_ajenas || format(' %s(%s)=%s', v_fk.tabla, v_fk.columnas, v_filas);
      end if;
    end if;
  end loop;
  raise notice 'Tablas revisadas en la cascada: %.', (select count(*) from cascada);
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
