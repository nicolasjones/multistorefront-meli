-- F-PRE-27 (MSF-1134, épica MSF-1132, spec descuentos-por-cantidad), fase 2, primera migración: las RPC de las escalas de un
-- producto y las columnas de snapshot de la línea de venta. NO cambia ningún precio: el motor sigue sin leer `producto_escalas`
-- (lo hace 20270619000400).
--
-- Esquema (Principio VII), objeto por objeto:
--   public.guardar_escalas_producto / listar_escalas_producto   public   RPC (no almacenan datos). SECURITY DEFINER: verifican
--                                  `edicion` (guardar) o `lectura` (listar) en `productos`, toman la organización y la persona de
--                                  la SESIÓN y responden igual a «producto ajeno» que a «producto inexistente» (PT404).
--   private.version_escalas_producto(producto)                  private  huella del conjunto de escalas de un producto y de los
--                                  valores generales que usa (D21). Sin execute para la API.
--   dominio.comprobantes_venta_lineas  (ALTERADA, aditiva)      dominio  snapshot de la escala aplicada: concepto, unidades y %
--                                  (D14). Nulas en las líneas ya vendidas; la columna heredada `escala` no se toca.
--
-- Reglas: D2 (unidades y % propios nulos = general), D4/D20 (unidades efectivas repetidas se rechazan enteras, 23505, sin escribir),
-- D21 (versión del conjunto: otra edición concurrente da 40001 y no se pisa; guardar el mismo contenido con la versión vigente es
-- éxito sin cambios ni historial), RF-DQ-8 (hasta 50 escalas por producto; un concepto no se repite).
--
-- Códigos de error: 42501 sin `edicion`/`lectura` en productos; 22023 regla de negocio con `hint` (escalas_invalidas,
-- demasiadas_escalas, concepto_repetido, unidades_invalidas, descuento_invalido, version_obligatoria); PT404 producto o concepto
-- inexistente o de otra organización; 23505 unidades efectivas repetidas (`hint = unidades_repetidas`); 40001 la versión no es la vigente.
--
-- Migración aditiva. Reversión (migración posterior; exportar antes los datos):
--   delete from public.tipos_evento_actividad where tipo in ('producto_escalas.guardado', 'producto_escalas.conversion_resumen');
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla = 'comprobantes_venta_lineas' and columna in ('escala_concepto', 'escala_unidades', 'escala_descuento_pct');
--   alter table dominio.comprobantes_venta_lineas drop column escala_concepto, drop column escala_unidades, drop column escala_descuento_pct;
--   drop function public.listar_escalas_producto(uuid);
--   drop function public.guardar_escalas_producto(uuid, text, jsonb);
--   drop function private.version_escalas_producto(uuid);

-- ============================================================================
-- Snapshot de la escala en la línea de venta (D14)
-- ============================================================================

alter table dominio.comprobantes_venta_lineas
  add column if not exists escala_concepto text
    constraint comprobantes_venta_lineas_escala_concepto_largo check (escala_concepto is null or char_length(escala_concepto) <= 60),
  add column if not exists escala_unidades integer
    constraint comprobantes_venta_lineas_escala_unidades_rango check (escala_unidades is null or escala_unidades between 2 and 100000),
  add column if not exists escala_descuento_pct numeric(13, 9)
    constraint comprobantes_venta_lineas_escala_descuento_rango check (escala_descuento_pct is null or (escala_descuento_pct >= 0 and escala_descuento_pct < 100));

comment on column dominio.comprobantes_venta_lineas.escala_concepto is
  'F-PRE-27: nombre del concepto de la escala por cantidad aplicada a la línea (snapshot: editar el concepto no cambia lo vendido). Nulo si no rigió ninguna.';
comment on column dominio.comprobantes_venta_lineas.escala_unidades is
  'F-PRE-27: unidades efectivas de la escala aplicada al vender (snapshot).';
comment on column dominio.comprobantes_venta_lineas.escala_descuento_pct is
  'F-PRE-27: % efectivo de la escala aplicada al vender (snapshot).';

-- Exportación total (MSF-817): decisión por columna de las tres columnas nuevas.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo) values
  ('dominio', 'comprobantes_venta_lineas', 'escala_concepto', true, null),
  ('dominio', 'comprobantes_venta_lineas', 'escala_unidades', true, null),
  ('dominio', 'comprobantes_venta_lineas', 'escala_descuento_pct', true, null)
on conflict do nothing;

-- Eventos de Actividad: no sensibles; el detalle lleva solo conteos, nunca nombres de producto o concepto ni importes.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('producto_escalas.guardado', false, 'Escalas de un producto guardadas'),
  ('producto_escalas.conversion_resumen', false, 'Precios por escala convertidos a descuentos por cantidad')
on conflict (tipo) do nothing;

-- ============================================================================
-- Versión del conjunto de escalas de un producto (D21)
-- ============================================================================

-- Huella de las filas del producto y de los valores generales de los conceptos que usa: cambia si otra persona agrega, quita o
-- cambia una escala, o si cambia el general que la define. El conjunto vacío tiene una huella fija.
create or replace function private.version_escalas_producto(p_producto uuid)
returns text
language sql
stable
security definer
set search_path = ''
as $$
  select md5(coalesce(string_agg(
    format('%s:%s:%s:%s:%s', pe.concepto_id, coalesce(pe.unidades::text, ''), coalesce(pe.descuento_pct::text, ''), c.unidades, c.descuento_pct),
    '|' order by pe.concepto_id), ''))
    from dominio.producto_escalas pe
    join dominio.conceptos_escala c on c.id = pe.concepto_id and c.organizacion_id = pe.organizacion_id
   where pe.producto_id = p_producto;
$$;

revoke execute on function private.version_escalas_producto(uuid) from public, anon, authenticated;

-- ============================================================================
-- RPC
-- ============================================================================

-- p_escalas: arreglo json de { concepto_id, unidades, descuento_pct } (unidades y descuento_pct nulos o ausentes usan el general).
-- Reemplaza todo el conjunto del producto en una transacción; devuelve la versión nueva.
create or replace function public.guardar_escalas_producto(p_producto uuid, p_version text, p_escalas jsonb)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_item jsonb;
  v_concepto uuid;
  v_unidades integer;
  v_pct numeric;
  v_texto text;
  v_conceptos uuid[] := '{}';
  v_vistas integer[] := '{}';
  v_efectiva integer;
  v_general integer;
  v_cantidad integer;
  v_propias integer := 0;
  v_actual text;
  v_nueva text;
  v_creadas jsonb;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar las escalas de los productos' using errcode = '42501';
  end if;
  if p_version is null or btrim(p_version) = '' then
    raise exception 'Falta la versión de las escalas que viste.' using errcode = '22023', hint = 'version_obligatoria';
  end if;
  if p_escalas is null or jsonb_typeof(p_escalas) <> 'array' then
    raise exception 'Las escalas tienen que ser una lista.' using errcode = '22023', hint = 'escalas_invalidas';
  end if;
  v_cantidad := jsonb_array_length(p_escalas);
  if v_cantidad > 50 then
    raise exception 'Un producto admite hasta 50 escalas.' using errcode = '22023', hint = 'demasiadas_escalas';
  end if;

  -- Mismo candado por producto que los disparadores de unidades efectivas: serializa dos guardados del mismo producto.
  if not exists (select 1 from dominio.productos p where p.id = p_producto and p.organizacion_id = v_organizacion) then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(p_producto::text, 0));

  v_actual := private.version_escalas_producto(p_producto);
  if p_version is distinct from v_actual then
    raise exception 'Las escalas cambiaron mientras las editabas: volvé a abrirlas.' using errcode = '40001', hint = 'conflicto';
  end if;

  -- Validación del conjunto nuevo (todo o nada) y unidades efectivas sin repetir.
  for v_item in select value from jsonb_array_elements(p_escalas) loop
    if jsonb_typeof(v_item) <> 'object' then
      raise exception 'Cada escala tiene que ser un objeto.' using errcode = '22023', hint = 'escalas_invalidas';
    end if;
    begin
      v_concepto := nullif(v_item ->> 'concepto_id', '')::uuid;
    exception when invalid_text_representation then
      raise exception 'El concepto no existe' using errcode = 'PT404';
    end;
    if v_concepto is null then
      raise exception 'Elegí el concepto en todas las escalas.' using errcode = '22023', hint = 'escalas_invalidas';
    end if;
    if v_concepto = any (v_conceptos) then
      raise exception 'Un concepto no se puede repetir en un producto.' using errcode = '22023', hint = 'concepto_repetido';
    end if;
    select c.unidades into v_general
      from dominio.conceptos_escala c where c.id = v_concepto and c.organizacion_id = v_organizacion;
    if not found then
      raise exception 'El concepto no existe' using errcode = 'PT404';
    end if;

    v_texto := nullif(v_item ->> 'unidades', '');
    if v_texto is not null then
      if v_texto !~ '^[0-9]{1,9}$' or v_texto::bigint < 2 or v_texto::bigint > 100000 then
        raise exception 'Las unidades tienen que ser 2 o más.' using errcode = '22023', hint = 'unidades_invalidas';
      end if;
      v_unidades := v_texto::integer;
    else
      v_unidades := null;
    end if;

    v_texto := nullif(v_item ->> 'descuento_pct', '');
    if v_texto is not null then
      if v_texto !~ '^[0-9]{1,3}(\.[0-9]{1,9})?$' or v_texto::numeric >= 100 then
        raise exception 'El descuento tiene que ser de 0 a menos de 100 %%, con hasta 9 decimales.' using errcode = '22023', hint = 'descuento_invalido';
      end if;
      v_pct := v_texto::numeric;
    else
      v_pct := null;
    end if;
    if v_unidades is not null or v_pct is not null then
      v_propias := v_propias + 1;
    end if;

    v_efectiva := coalesce(v_unidades, v_general);
    if v_efectiva = any (v_vistas) then
      raise exception 'Dos escalas del producto no pueden empezar en las mismas unidades (%).', v_efectiva
        using errcode = '23505', hint = 'unidades_repetidas';
    end if;
    v_conceptos := v_conceptos || v_concepto;
    v_vistas := v_vistas || v_efectiva;
  end loop;

  -- Mismo contenido que el vigente: éxito sin cambios ni historial (D21).
  if (select coalesce(jsonb_agg(jsonb_build_array(pe.concepto_id, pe.unidades, pe.descuento_pct) order by pe.concepto_id), '[]'::jsonb)
        from dominio.producto_escalas pe where pe.producto_id = p_producto)
     = (select coalesce(jsonb_agg(jsonb_build_array(
                 (e ->> 'concepto_id')::uuid,
                 nullif(e ->> 'unidades', '')::integer,
                 nullif(e ->> 'descuento_pct', '')::numeric(13, 9))
                 order by (e ->> 'concepto_id')::uuid), '[]'::jsonb)
          from jsonb_array_elements(p_escalas) e) then
    return v_actual;
  end if;

  -- Reemplazo del conjunto: se conserva la fecha de alta de las escalas que siguen y se borra e inserta todo, de modo que un
  -- intercambio de unidades entre dos escalas no choque a mitad de camino con el disparador de respaldo.
  select coalesce(jsonb_object_agg(pe.concepto_id::text, pe.created_at), '{}'::jsonb) into v_creadas
    from dominio.producto_escalas pe where pe.producto_id = p_producto;
  delete from dominio.producto_escalas where producto_id = p_producto and organizacion_id = v_organizacion;

  insert into dominio.producto_escalas (producto_id, concepto_id, organizacion_id, unidades, descuento_pct, created_at, updated_at)
  select p_producto, (e ->> 'concepto_id')::uuid, v_organizacion,
         nullif(e ->> 'unidades', '')::integer, nullif(e ->> 'descuento_pct', '')::numeric(13, 9),
         coalesce((v_creadas ->> (e ->> 'concepto_id'))::timestamptz, now()), now()
    from jsonb_array_elements(p_escalas) e;

  v_nueva := private.version_escalas_producto(p_producto);
  perform private.insertar_actividad(
    v_organizacion, v_usuario, 'producto_escalas.guardado',
    format('Guardó las escalas de un producto (%s escalas, %s con valores propios)', v_cantidad, v_propias), null
  );
  return v_nueva;
end;
$$;

comment on function public.guardar_escalas_producto(uuid, text, jsonb) is
  'F-PRE-27: reemplaza las escalas de un producto (arreglo de {concepto_id, unidades, descuento_pct}; nulos usan el general) en una transacción. Exige la versión que devolvió listar_escalas_producto: 40001 si cambió. 23505 con unidades efectivas repetidas, 22023 reglas, PT404 producto o concepto inexistente o ajeno. Hasta 50 escalas. Solo con edición en productos.';

revoke execute on function public.guardar_escalas_producto(uuid, text, jsonb) from public, anon;
grant execute on function public.guardar_escalas_producto(uuid, text, jsonb) to authenticated;

-- Devuelve { version, escalas: [ { concepto_id, concepto, unidades_general, descuento_general, unidades_propias, descuento_propio,
-- unidades, descuento_pct } ] } ordenadas por unidades efectivas. Nunca costo ni margen.
create or replace function public.listar_escalas_producto(p_producto uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  if v_organizacion is null
     or (select private.nivel_seccion('productos')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver los productos' using errcode = '42501';
  end if;
  if not exists (select 1 from dominio.productos p where p.id = p_producto and p.organizacion_id = v_organizacion) then
    raise exception 'El producto no existe' using errcode = 'PT404';
  end if;

  return jsonb_build_object(
    'version', private.version_escalas_producto(p_producto),
    'escalas', coalesce((
      select jsonb_agg(jsonb_build_object(
               'concepto_id', pe.concepto_id,
               'concepto', c.nombre,
               'unidades_general', c.unidades,
               'descuento_general', c.descuento_pct,
               'unidades_propias', pe.unidades,
               'descuento_propio', pe.descuento_pct,
               'unidades', coalesce(pe.unidades, c.unidades),
               'descuento_pct', coalesce(pe.descuento_pct, c.descuento_pct))
             order by coalesce(pe.unidades, c.unidades), pe.concepto_id)
        from dominio.producto_escalas pe
        join dominio.conceptos_escala c on c.id = pe.concepto_id and c.organizacion_id = pe.organizacion_id
       where pe.producto_id = p_producto and pe.organizacion_id = v_organizacion), '[]'::jsonb)
  );
end;
$$;

comment on function public.listar_escalas_producto(uuid) is
  'F-PRE-27: escalas de un producto con sus valores propios, los generales y los efectivos, y la versión del conjunto que exige guardar_escalas_producto. Sin costo ni margen. 42501 sin lectura de productos; PT404 si el producto no existe o es de otra organización.';

revoke execute on function public.listar_escalas_producto(uuid) from public, anon;
grant execute on function public.listar_escalas_producto(uuid) to authenticated;
