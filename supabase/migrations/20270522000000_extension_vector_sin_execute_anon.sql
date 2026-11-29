-- MSF-670 (Lote L01 / MSF-865): la extensión `vector` vive en `public` y sus ~118 funciones (`l2_distance`, `vector_in`, `halfvec_*`…)
-- no son SECURITY DEFINER pero PostgREST las publica como `/rpc/...` y `anon` las ejecuta por el EXECUTE que toda función recibe en
-- PUBLIC. No filtran datos (hay `statement_timeout` de 3 s para anon y no leen tablas), pero son superficie innecesaria para un rol
-- que solo debe ejecutar las RPC de acceso y de la tienda pública.
--
-- Decisión tomada (delegada): NO se mueve `vector` al esquema `extensions` (el advisor «extension in public» lo sugiere). Hay columnas
-- `vector` e índices HNSW en tablas de la app y funciones con `search_path = ''` que escriben `public.vector` y operadores
-- `OPERATOR(public.<=>)`: mover el esquema exige reescribirlas todas y un error rompe la búsqueda documental. Alternativa descartada,
-- reabrir solo si se decide una ventana de migración. En su lugar se aplica el mismo efecto de seguridad que habría tenido moverla:
-- `anon` (y PUBLIC) dejan de ejecutar las funciones de la extensión; `authenticated` y `service_role` las conservan, así que ningún
-- flujo cambia (la búsqueda documental corre dentro de funciones SECURITY DEFINER del propietario).
--
-- Qué hace: para cada rutina que pertenece a la extensión `vector` (dependencia de tipo `e`), revoca EXECUTE a PUBLIC y `anon` y lo
-- concede a TODOS los demás roles que lo necesitan (`postgres` dueño de las SECURITY DEFINER, `authenticated`, `service_role`, los de Auth/Storage/orquestación que existan y los dueños de funciones de la app). Si el rol que migra no es el dueño de alguna rutina (extensión creada por otro rol),
-- esa rutina se omite con un aviso en vez de cortar la migración. Si `vector` no está instalada, no hace nada.
-- LÍMITE (descubierto en el CI): en la imagen de Supabase las rutinas de `vector` pertenecen a `supabase_admin` y `postgres` no es miembro de
-- ese rol, así que desde la migración el `revoke` no se puede hacer (un REVOKE sin ser dueño solo emite un aviso). La migración lo detecta
-- y avisa con un WARNING en vez de fingir que lo hizo. Para aplicarlo de verdad hay que correr ESTE MISMO archivo con el rol dueño:
--   docker exec -i <contenedor-db> psql -U supabase_admin -d postgres -v ON_ERROR_STOP=1 -1 < supabase/migrations/20270522000000_extension_vector_sin_execute_anon.sql
-- (idempotente; ver docs/revision-seguridad-lote-108.md).
-- Reaplicable: revocar lo ya revocado no cambia nada. Sin tablas ni datos.
-- Cubierto por el pgTAP `lote108_vector_sin_execute_anon.test.sql`.
--
-- Una actualización de la extensión (`alter extension vector update`) recrea funciones con el EXECUTE por defecto para PUBLIC: se detecta con la prueba pgTAP y se corrige repitiendo este archivo con el rol dueño.
--
-- Reversión (migración posterior; no recomendada, vuelve a exponer las funciones a anónimos):
--   grant execute on all functions in schema public to anon;   -- o, solo las de la extensión, repitiendo el bucle con `grant`.

do $$
declare
  v_rutina record;
  v_roles text[];
  v_previo text := current_user;
  v_omitidas int := 0;
begin
  -- Quién necesita EXECUTE tras sacarlo de PUBLIC (todos menos `anon`): los roles de la plataforma que existan, los dueños de las rutinas
  -- de la extensión y, sobre todo, los dueños de las funciones de la app (`postgres` es dueño de las SECURITY DEFINER que usan los tipos y
  -- operadores de vector: sin su EXECUTE explícito la búsqueda documental falla con «permission denied for function cosine_distance»).
  select coalesce(array_agg(distinct r.rolname), array[]::text[]) into v_roles
    from pg_roles r
   where r.rolname <> 'anon'
     and (r.rolname in ('postgres', 'authenticated', 'service_role', 'supabase_admin', 'supabase_auth_admin', 'supabase_storage_admin',
                        'supabase_read_only_user', 'dashboard_user', 'kestra_orquestacion', 'workers_orquestacion')
          or r.rolname like 'worker\_%'
          or r.oid in (select p.proowner from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                        where n.nspname in ('public', 'publico', 'private', 'dominio')));

  for v_rutina in
    select p.oid::regprocedure::text as firma, pg_get_userbyid(p.proowner) as duenio
      from pg_depend d
      join pg_extension e on e.oid = d.refobjid and d.refclassid = 'pg_extension'::regclass and e.extname = 'vector'
      join pg_proc p on d.classid = 'pg_proc'::regclass and d.objid = p.oid
     where d.deptype = 'e'
  loop
    -- Revocar sin ser dueño NO falla: solo emite un aviso y no cambia nada. Se comprueba antes, y si el dueño es un rol del que
    -- quien migra es miembro se actúa con su identidad.
    if v_rutina.duenio::text <> current_user and not pg_has_role(current_user, v_rutina.duenio::text, 'usage') then
      v_omitidas := v_omitidas + 1;
      continue;
    end if;
    if v_rutina.duenio::text <> v_previo then
      execute format('set local role %I', v_rutina.duenio);
    end if;
    execute format('revoke execute on routine %s from public, anon', v_rutina.firma);
    -- El dueño de la rutina conserva su EXECUTE (un dueño que solo lo tenía vía PUBLIC lo perdería) y los demás roles necesarios lo reciben.
    execute format('grant execute on routine %s to %s', v_rutina.firma, (select string_agg(quote_ident(x), ', ') from unnest(v_roles || v_rutina.duenio::text) x));
    execute format('set local role %I', v_previo);
  end loop;
  if v_omitidas > 0 then
    raise warning 'MSF-670: % rutina(s) de la extensión vector no pertenecen a un rol del que se sea miembro: revocar a mano con el rol dueño (ver docs/revision-seguridad-lote-108.md)', v_omitidas;
  end if;
end;
$$;
