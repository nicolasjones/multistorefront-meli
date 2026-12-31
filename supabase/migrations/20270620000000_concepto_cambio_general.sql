-- F-PRE-28 (MSF-1135, épica MSF-1132, spec descuentos-por-cantidad), fase 3: aviso al cambiar un valor general de un concepto de escala.
-- Hasta acá un concepto en uso solo admitía cambiar el nombre (D19): `guardar_concepto_escala` sigue así y el cambio de unidades o % de un
-- concepto en uso pasa por este camino, con el aviso de RF-PRE-28-1…4.
--
-- Qué hace cada RPC (todas SECURITY DEFINER, `search_path = ''`, organización y persona de la SESIÓN, mismo error para «ajeno» e «inexistente»):
--   · `contar_impacto_concepto(concepto, unidades, %)`   → cuántos productos usan el general y cambian y cuántos tienen valores propios del campo que cambia.
--   · `listar_impacto_concepto(concepto, unidades, %, buscar, después, límite)` → los que tienen valores propios (hoy y cómo quedarían), por tandas de hasta 50.
--   · `aplicar_cambio_concepto(concepto, nombre, unidades, %, updated_at, modo, productos)` → cambia el concepto y, según el modo, deja los valores propios
--     (`dejar`), los pasa todos al general (`todos`) o solo los elegidos (`elegidos`, hasta 200 ids). Transaccional: si algún producto quedaría con unidades
--     repetidas se rechaza TODO (23505, sin escribir); si el concepto cambió desde que se contó, 40001 (D21). Repetir con el `updated_at` ya usado da 40001
--     sin cambios; con el contenido ya aplicado y la versión vigente es éxito sin cambios ni evento (CA-DQ-8).
--   Un producto «tiene valores propios» cuando tiene valor propio en un campo que cambia (unidades si cambian las unidades, % si cambia el %).
--   Pasar al general anula solo el campo que cambia.
--
-- Esquema (Principio VII): sin tablas nuevas. RPC en `public` (superficie de ejecución, sin datos propios) y la función de cálculo en `private`.
-- Permisos (D18): contar y listar enumeran productos, así que exigen `edicion` en `productos` (como aplicar); `anon` sin ejecución.
-- Actividad: se reutiliza `concepto_escala.editado` (solo conteos, nunca nombres).
--
-- Migración aditiva. Reversión (migración posterior):
--   drop trigger producto_escalas_unidades_unicas_final on dominio.producto_escalas;
--   drop function public.aplicar_cambio_concepto(uuid, text, integer, numeric, timestamptz, text, uuid[]);
--   drop function public.listar_impacto_concepto(uuid, integer, numeric, text, uuid, integer);
--   drop function public.contar_impacto_concepto(uuid, integer, numeric);
--   drop function private.impacto_concepto(uuid, uuid, integer, numeric);
--   drop function private.validar_cambio_concepto(integer, numeric);

-- Valida los valores nuevos (mismas reglas que `guardar_concepto_escala`).
create or replace function private.validar_cambio_concepto(p_unidades integer, p_descuento_pct numeric)
returns void
language plpgsql
immutable
security definer
set search_path = ''
as $$
begin
  if p_unidades is null or p_unidades < 2 or p_unidades > 100000 then
    raise exception 'Las unidades deben ser 2 o más (hasta 100.000).' using errcode = '22023', hint = 'unidades_invalidas';
  end if;
  if p_descuento_pct is null or p_descuento_pct::text in ('NaN', 'Infinity', '-Infinity')
     or p_descuento_pct < 0 or p_descuento_pct >= 100 or p_descuento_pct <> round(p_descuento_pct, 9) then
    raise exception 'El descuento debe ser de 0 a menos de 100 %%, con hasta 9 decimales.' using errcode = '22023', hint = 'descuento_invalido';
  end if;
end;
$$;

revoke execute on function private.validar_cambio_concepto(integer, numeric) from public, anon, authenticated, service_role;

-- Una fila por producto que usa el concepto: si tiene valores propios en lo que cambia, lo de hoy y cómo quedaría si pasara al general.
create or replace function private.impacto_concepto(p_organizacion uuid, p_concepto uuid, p_unidades integer, p_descuento_pct numeric)
returns table (
  producto_id uuid, sku text, nombre text, cambia boolean, propio boolean,
  hoy_unidades integer, hoy_unidades_propias boolean, hoy_descuento numeric, hoy_descuento_propio boolean,
  quedaria_unidades integer, quedaria_descuento numeric
)
language sql
stable
security definer
set search_path = ''
as $$
  select pe.producto_id, p.sku::text, p.nombre::text, k.cambia,
         ((k.u and pe.unidades is not null) or (k.d and pe.descuento_pct is not null)),
         coalesce(pe.unidades, c.unidades), pe.unidades is not null,
         coalesce(pe.descuento_pct, c.descuento_pct)::numeric, pe.descuento_pct is not null,
         case when k.u then p_unidades else coalesce(pe.unidades, c.unidades) end,
         (case when k.d then p_descuento_pct else coalesce(pe.descuento_pct, c.descuento_pct) end)::numeric
    from dominio.conceptos_escala c
    join dominio.producto_escalas pe on pe.concepto_id = c.id and pe.organizacion_id = c.organizacion_id
    join dominio.productos p on p.id = pe.producto_id and p.organizacion_id = pe.organizacion_id
    cross join lateral (
      select p_unidades <> c.unidades as u, p_descuento_pct <> c.descuento_pct as d,
             (p_unidades <> c.unidades or p_descuento_pct <> c.descuento_pct) as cambia
    ) k
   where c.id = p_concepto and c.organizacion_id = p_organizacion;
$$;

revoke execute on function private.impacto_concepto(uuid, uuid, integer, numeric) from public, anon, authenticated, service_role;

create or replace function public.contar_impacto_concepto(p_concepto uuid, p_unidades integer, p_descuento_pct numeric)
returns table (usan integer, propios integer, concepto_updated_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_actualizado timestamptz;
begin
  if v_organizacion is null or (select auth.uid()) is null
     or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los conceptos de escala' using errcode = '42501';
  end if;
  perform private.validar_cambio_concepto(p_unidades, p_descuento_pct);

  select c.updated_at into v_actualizado
    from dominio.conceptos_escala c where c.id = p_concepto and c.organizacion_id = v_organizacion;
  if not found then
    raise exception 'El concepto no existe' using errcode = 'PT404';
  end if;

  return query
  select (count(*) filter (where i.cambia and not i.propio))::integer,
         (count(*) filter (where i.cambia and i.propio))::integer,
         v_actualizado
    from private.impacto_concepto(v_organizacion, p_concepto, p_unidades, p_descuento_pct) i;
end;
$$;

comment on function public.contar_impacto_concepto(uuid, integer, numeric) is
  'F-PRE-28: cuántos productos usan el general de un concepto y cambian (usan) y cuántos tienen valores propios del campo que cambia (propios), con el updated_at del concepto para el control de conflicto. Exige edición en productos. 22023 valores inválidos; PT404 el concepto no existe.';

revoke execute on function public.contar_impacto_concepto(uuid, integer, numeric) from public, anon;
grant execute on function public.contar_impacto_concepto(uuid, integer, numeric) to authenticated;

create or replace function public.listar_impacto_concepto(
  p_concepto uuid, p_unidades integer, p_descuento_pct numeric, p_buscar text default null, p_despues uuid default null, p_limite integer default 50)
returns table (
  producto_id uuid, sku text, nombre text,
  hoy_unidades integer, hoy_unidades_propias boolean, hoy_descuento numeric, hoy_descuento_propio boolean,
  quedaria_unidades integer, quedaria_descuento numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_buscar text := lower(left(nullif(btrim(coalesce(p_buscar, '')), ''), 100));
begin
  if v_organizacion is null or (select auth.uid()) is null
     or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los conceptos de escala' using errcode = '42501';
  end if;
  perform private.validar_cambio_concepto(p_unidades, p_descuento_pct);
  if not exists (select 1 from dominio.conceptos_escala c where c.id = p_concepto and c.organizacion_id = v_organizacion) then
    raise exception 'El concepto no existe' using errcode = 'PT404';
  end if;

  -- Tandas de hasta 50 con cursor por id; el buscador compara con `position` (sin comodines) por nombre o código.
  return query
  select i.producto_id, i.sku, i.nombre, i.hoy_unidades, i.hoy_unidades_propias, i.hoy_descuento, i.hoy_descuento_propio,
         i.quedaria_unidades, i.quedaria_descuento
    from private.impacto_concepto(v_organizacion, p_concepto, p_unidades, p_descuento_pct) i
   where i.cambia and i.propio
     and (p_despues is null or i.producto_id > p_despues)
     and (v_buscar is null or position(v_buscar in lower(i.nombre || ' ' || i.sku)) > 0)
   order by i.producto_id
   limit least(greatest(coalesce(p_limite, 50), 1), 50);
end;
$$;

comment on function public.listar_impacto_concepto(uuid, integer, numeric, text, uuid, integer) is
  'F-PRE-28: los productos con valores propios del campo que cambia (hoy y cómo quedarían si pasaran al general), con buscador por nombre o código y cursor por id; tandas de hasta 50. Exige edición en productos. Sin costo ni margen.';

revoke execute on function public.listar_impacto_concepto(uuid, integer, numeric, text, uuid, integer) from public, anon;
grant execute on function public.listar_impacto_concepto(uuid, integer, numeric, text, uuid, integer) to authenticated;

create or replace function public.aplicar_cambio_concepto(
  p_concepto uuid, p_nombre text, p_unidades integer, p_descuento_pct numeric, p_updated_at timestamptz, p_modo text, p_productos uuid[] default null)
returns timestamptz
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_nombre text := btrim(coalesce(p_nombre, ''));
  v_actual dominio.conceptos_escala;
  v_ids uuid[] := '{}';
  v_cambia_u boolean;
  v_cambia_p boolean;
  v_usan integer;
  v_choques integer;
  v_validos integer;
  v_pasados integer := 0;
  v_nuevo timestamptz;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar los conceptos de escala' using errcode = '42501';
  end if;
  if p_modo is null or p_modo not in ('dejar', 'todos', 'elegidos') then
    raise exception 'Elegí qué hacer con los productos que tienen valores propios.' using errcode = '22023', hint = 'modo_invalido';
  end if;
  if v_nombre = '' then
    raise exception 'Escribí un nombre para el concepto.' using errcode = '22023', hint = 'nombre_vacio';
  end if;
  if char_length(v_nombre) > 60 then
    raise exception 'El nombre del concepto admite hasta 60 caracteres.' using errcode = '22023', hint = 'nombre_largo';
  end if;
  perform private.validar_cambio_concepto(p_unidades, p_descuento_pct);
  if p_modo = 'elegidos' then
    if cardinality(coalesce(p_productos, '{}')) > 200 then
      raise exception 'Elegí hasta 200 productos por vez.' using errcode = '22023', hint = 'demasiados_productos';
    end if;
    select coalesce(array_agg(distinct x), '{}') into v_ids from unnest(coalesce(p_productos, '{}')) x where x is not null;
  end if;

  -- Bloquea el concepto (serializa con eliminar y con otra aplicación); la organización de la sesión acota la búsqueda.
  select * into v_actual from dominio.conceptos_escala c where c.id = p_concepto and c.organizacion_id = v_organizacion for update;
  if not found then
    raise exception 'El concepto no existe' using errcode = 'PT404';
  end if;
  if p_updated_at is distinct from v_actual.updated_at then
    raise exception 'El concepto cambió mientras mirabas el aviso: volvé a abrirlo.' using errcode = '40001', hint = 'conflicto';
  end if;

  if exists (
    select 1 from dominio.conceptos_escala c
     where c.organizacion_id = v_organizacion and c.nombre_normalizado = lower(v_nombre) and c.id <> p_concepto
  ) then
    raise exception 'Ya existe un concepto con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
  end if;

  v_cambia_u := p_unidades <> v_actual.unidades;
  v_cambia_p := p_descuento_pct <> v_actual.descuento_pct;
  if v_actual.nombre = v_nombre and not v_cambia_u and not v_cambia_p then
    return v_actual.updated_at;
  end if;

  select count(*)::integer into v_usan from dominio.producto_escalas pe where pe.concepto_id = p_concepto and pe.organizacion_id = v_organizacion;

  -- Tope (solo si cambian unidades o %; renombrar no toma candados): se toma un candado por producto en una sola transacción y la
  -- memoria compartida de candados es finita (max_locks_per_transaction × max_connections, unos 6.400 por defecto): pasado el tope se
  -- rechaza con un mensaje claro en vez de fallar con 53200.
  if (v_cambia_u or v_cambia_p) and v_usan > 5000 then
    raise exception 'Este concepto lo usan % productos: con más de 5000 no se puede cambiar de una vez.', v_usan
      using errcode = '22023', hint = 'concepto_muy_usado';
  end if;

  -- Mismo candado por producto que los disparadores de unidades efectivas (en orden, sin interbloqueo): un producto editado en
  -- paralelo no se cruza con este cambio. Un alta de escala que llega en el mismo instante con exactamente las unidades nuevas valida
  -- contra las unidades confirmadas (las viejas); la revalida el disparador `producto_escalas_unidades_unicas_final` (más abajo), que
  -- corre después de la clave foránea, cuando ya ve el cambio confirmado.
  if v_cambia_u or v_cambia_p then
    perform pg_advisory_xact_lock(hashtextextended(x.producto_id::text, 0))
      from (select distinct pe.producto_id from dominio.producto_escalas pe where pe.concepto_id = p_concepto order by 1) x;
  end if;

  -- Los elegidos tienen que ser productos con valores propios de lo que cambia: lo contrario (ajeno, inexistente o sin valor propio) se rechaza igual.
  if p_modo = 'elegidos' and cardinality(v_ids) > 0 then
    select count(*)::integer into v_validos
      from dominio.producto_escalas pe
     where pe.concepto_id = p_concepto and pe.organizacion_id = v_organizacion and pe.producto_id = any (v_ids)
       and ((v_cambia_u and pe.unidades is not null) or (v_cambia_p and pe.descuento_pct is not null));
    if v_validos <> cardinality(v_ids) then
      raise exception 'Alguno de los productos elegidos ya no tiene valores propios en este concepto.' using errcode = '22023', hint = 'productos_invalidos';
    end if;
  end if;

  -- Choques (D20): con las unidades finales de cada producto según el modo, ninguno puede quedar con dos escalas desde las mismas unidades.
  if v_cambia_u then
    select count(distinct f.producto_id)::integer into v_choques
      from (
        select pe.producto_id,
               case when pe.unidades is null then p_unidades
                    when p_modo = 'todos' or (p_modo = 'elegidos' and pe.producto_id = any (v_ids)) then p_unidades
                    else pe.unidades end as unidades_finales
          from dominio.producto_escalas pe
         where pe.concepto_id = p_concepto and pe.organizacion_id = v_organizacion
      ) f
     where exists (
       select 1
         from dominio.producto_escalas b
         join dominio.conceptos_escala cb on cb.id = b.concepto_id and cb.organizacion_id = b.organizacion_id
        where b.producto_id = f.producto_id and b.concepto_id <> p_concepto
          and coalesce(b.unidades, cb.unidades) = f.unidades_finales
     );
    if v_choques > 0 then
      raise exception 'El cambio dejaría % producto(s) con dos escalas desde las mismas unidades: no se aplicó nada.', v_choques
        using errcode = '23505', hint = 'unidades_repetidas';
    end if;
  end if;

  begin
    update dominio.conceptos_escala
       set nombre = v_nombre, unidades = p_unidades, descuento_pct = p_descuento_pct, updated_at = clock_timestamp()
     where id = p_concepto
     returning updated_at into v_nuevo;
  exception when unique_violation then
    raise exception 'Ya existe un concepto con ese nombre.' using errcode = '22023', hint = 'nombre_repetido';
  end;

  if p_modo in ('todos', 'elegidos') and (v_cambia_u or v_cambia_p) then
    update dominio.producto_escalas pe
       set unidades = case when v_cambia_u then null else pe.unidades end,
           descuento_pct = case when v_cambia_p then null else pe.descuento_pct end,
           updated_at = clock_timestamp()
     where pe.concepto_id = p_concepto and pe.organizacion_id = v_organizacion
       and ((v_cambia_u and pe.unidades is not null) or (v_cambia_p and pe.descuento_pct is not null))
       and (p_modo = 'todos' or pe.producto_id = any (v_ids));
    get diagnostics v_pasados = row_count;
  end if;

  perform private.insertar_actividad(
    v_organizacion, v_usuario, 'concepto_escala.editado',
    format('Editó un concepto de escala (lo usan %s productos; %s pasaron al valor general)', v_usan, v_pasados), null
  );
  return v_nuevo;
end;
$$;

-- Revalida las unidades efectivas DESPUÉS de insertar o cambiar una escala: el disparador `before` de producto_escalas valida contra lo
-- confirmado y, si otra transacción está cambiando las unidades generales del concepto, la clave foránea espera su confirmación y el alta
-- terminaría sin ver el cambio. Un disparador de restricción corre después de esa comprobación (los nombres `RI_ConstraintTrigger_*` se
-- ordenan antes) y vuelve a leer ya confirmado. Reutiliza la misma función y el mismo candado por producto (reentrante).
drop trigger if exists producto_escalas_unidades_unicas_final on dominio.producto_escalas;
create constraint trigger producto_escalas_unidades_unicas_final
  after insert or update of unidades, concepto_id, producto_id on dominio.producto_escalas
  for each row execute function private.validar_unidades_producto_escalas();

comment on function public.aplicar_cambio_concepto(uuid, text, integer, numeric, timestamptz, text, uuid[]) is
  'F-PRE-28: cambia nombre, unidades y % de un concepto y, según el modo (dejar, todos, elegidos hasta 200 ids), pasa los valores propios al general. Todo o nada: unidades repetidas 23505 sin escribir, concepto cambiado 40001, concepto usado por más de 5000 productos 22023 (hint concepto_muy_usado), sin cambios devuelve el updated_at vigente. Exige edición en productos.';

revoke execute on function public.aplicar_cambio_concepto(uuid, text, integer, numeric, timestamptz, text, uuid[]) from public, anon;
grant execute on function public.aplicar_cambio_concepto(uuid, text, integer, numeric, timestamptz, text, uuid[]) to authenticated;
