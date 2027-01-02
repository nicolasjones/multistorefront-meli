-- F-STK-22 (MSF-1105, épica MSF-1101, spec specs/MSF-1101-compras-y-reposicion): ingreso de mercadería por Excel.
--
-- «Subir Excel» lee el `.xlsx` en el navegador y le pide al servidor que resuelva los SKU contra el catálogo:
--   * `public.resolver_skus_ingreso(p_filas jsonb)`: solo lectura. `p_filas` = `[{fila, sku, cantidad}]` (hasta 500).
--     Devuelve `{validas: [{fila, producto_id, sku, nombre, cantidad}], rechazadas: [{fila, sku, motivo}]}`.
--     Motivos (en este orden de precedencia): «SKU vacío», «SKU repetido» (desde la segunda aparición, sin distinguir
--     mayúsculas), «SKU no existe», «Producto inactivo», «Cantidad inválida» (entero de 1 a 999.999).
--     Las filas reconocidas solo cargan el formulario: el stock sube recién al registrar el ingreso
--     (`registrar_ingreso_mercaderia`, que sigue disparando los faltantes de MSF-270).
--
-- Esquemas (Principio VII): ninguna tabla nueva ni alterada. `public.resolver_skus_ingreso` es RPC de la API (plataforma);
-- lee `dominio.productos` (existente, solo lectura) filtrando por la organización de la sesión.
--
-- Seguridad: `security definer` con `search_path = ''`; la organización sale de `private.organizacion_id()` (nunca de un
-- argumento) y exige Stock en `edicion`, como el resto del ingreso. El servidor valida que `p_filas` sea un arreglo, el tope
-- de 500 filas, el tipo de cada `sku` (texto) y `cantidad` (número o texto) y su largo (`sku` hasta 100 caracteres, `cantidad`
-- hasta 20), con `22023`, antes de cualquier procesamiento; el navegador no envía un SKU largo y cambia una cantidad larga por un valor inválido. Un SKU de otra organización no
-- resuelve. No devuelve costos ni precios. `anon` no ejecuta nada.
--
-- Migración aditiva. Reversión (migración posterior documentada):
--   drop function public.resolver_skus_ingreso(jsonb);

create function public.resolver_skus_ingreso(p_filas jsonb)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_resultado jsonb;
begin
  if v_organizacion is null or (select private.nivel_seccion('stock')) <> 'edicion' then
    raise exception 'Tu rol no puede registrar ingresos de mercadería' using errcode = '42501';
  end if;

  if p_filas is null or jsonb_typeof(p_filas) <> 'array' then
    raise exception 'La planilla debe ser una lista de filas' using errcode = '22023';
  end if;
  if jsonb_array_length(p_filas) > 500 then
    raise exception 'La planilla admite hasta 500 filas' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_filas) e(v) where jsonb_typeof(e.v) <> 'object') then
    raise exception 'Cada fila de la planilla debe ser un objeto con sku y cantidad' using errcode = '22023';
  end if;
  if exists (select 1 from jsonb_array_elements(p_filas) e(v) where jsonb_typeof(e.v -> 'sku') not in ('string', 'null'))
     or exists (select 1 from jsonb_array_elements(p_filas) e(v) where jsonb_typeof(e.v -> 'cantidad') not in ('string', 'number', 'null')) then
    raise exception 'El sku debe ser texto y la cantidad, un número' using errcode = '22023';
  end if;
  -- Largo acotado antes de btrim/lower/row_number/regex: el navegador ya no envía filas más largas.
  if exists (select 1 from jsonb_array_elements(p_filas) e(v) where length(e.v ->> 'sku') > 100)
     or exists (select 1 from jsonb_array_elements(p_filas) e(v) where length(e.v ->> 'cantidad') > 20) then
    raise exception 'El sku admite hasta 100 caracteres y la cantidad, hasta 20' using errcode = '22023';
  end if;

  with entrada as (
    select
      e.n as orden,
      coalesce(case when jsonb_typeof(e.v -> 'fila') = 'number' and (e.v ->> 'fila') ~ '^[0-9]{1,9}$' then (e.v ->> 'fila')::integer end, e.n::integer) as fila,
      btrim(coalesce(e.v ->> 'sku', '')) as sku,
      btrim(coalesce(e.v ->> 'cantidad', '')) as cantidad
    from jsonb_array_elements(p_filas) with ordinality e(v, n)
  ),
  base as (
    select
      en.*,
      p.id as producto_id,
      p.sku as producto_sku,
      p.nombre as producto_nombre,
      p.activo as producto_activo,
      row_number() over (partition by lower(en.sku) order by en.orden) as aparicion
    from entrada en
    -- `productos_org_sku_uidx` (20261017120300) es único por (organización, lower(btrim(sku))): el join trae a lo sumo un
    -- producto por fila, así que el `row_number() over (partition by lower(en.sku))` de arriba numera las apariciones del SKU
    -- de la planilla y no se multiplica por el join.
    left join dominio.productos p
      on en.sku <> ''
     and p.organizacion_id = v_organizacion
     and lower(btrim(p.sku)) = lower(en.sku)
  ),
  calc as (
    select
      b.*,
      case
        when b.sku = '' then 'SKU vacío'
        when b.aparicion > 1 then 'SKU repetido'
        when b.producto_id is null then 'SKU no existe'
        when not b.producto_activo then 'Producto inactivo'
        when b.cantidad !~ '^[0-9]{1,6}$' then 'Cantidad inválida'
        when b.cantidad::integer < 1 then 'Cantidad inválida'
        else null
      end as motivo
    from base b
  )
  select jsonb_build_object(
    'validas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'fila', c.fila, 'producto_id', c.producto_id, 'sku', c.producto_sku,
               'nombre', c.producto_nombre, 'cantidad', c.cantidad::integer) order by c.orden)
        from calc c where c.motivo is null
    ), '[]'::jsonb),
    'rechazadas', coalesce((
      select jsonb_agg(jsonb_build_object('fila', c.fila, 'sku', left(c.sku, 100), 'motivo', c.motivo) order by c.orden)
        from calc c where c.motivo is not null
    ), '[]'::jsonb)
  ) into v_resultado;

  return v_resultado;
end;
$$;

comment on function public.resolver_skus_ingreso(jsonb) is
  'F-STK-22: resuelve los SKU de una planilla de ingreso contra el catálogo de la organización (solo lectura, Stock en edición); devuelve las filas reconocidas y las rechazadas con su motivo.';

revoke execute on function public.resolver_skus_ingreso(jsonb) from public, anon;
grant execute on function public.resolver_skus_ingreso(jsonb) to authenticated;
