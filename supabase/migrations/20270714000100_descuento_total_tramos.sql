-- F-PRE-22 (MSF-1079, épica MSF-1078, spec descuento-por-total), fase 1: tramos de descuento por total de la compra, por tienda.
--
-- Cada tienda (empresa) tiene un interruptor y una lista de tramos «Compra desde $ X, descuento Y %». Esta migración crea las dos
-- tablas y las dos RPC con las que la pantalla «Configuración de ventas → Descuentos por monto» las lee y las guarda. NO cambia
-- ningún precio: el motor de precios todavía no lee los tramos (lo hace F-PRE-23, detrás de la bandera `descuento_total`, que esa
-- migración crea apagada). Una tienda nueva arranca apagada y sin tramos; la migración no carga montos ni porcentajes.
--
-- Esquema (Principio VII), objeto por objeto:
--   dominio.descuento_total_config   dominio  NUEVA. Interruptor por tienda y versión de su configuración. Regla de negocio del
--                                             producto por tienda, no dato de plataforma. Sin fila = apagada.
--   dominio.descuento_total_tramos   dominio  NUEVA. Tramos de cada tienda: «Compra desde» y «Descuento».
--   public.obtener_descuento_total / public.guardar_descuento_total   public  RPC (superficie de ejecución; no almacenan datos).
--                                             SECURITY DEFINER con search_path vacío; toman organización y persona de la SESIÓN.
--
-- Reglas: D2 (tramo: «Compra desde» mayor que 0 y menor que 1 000 000 000 000 con hasta 2 decimales; descuento mayor que 0 y menor
-- que 100 con hasta 2 decimales; sin repetir «Compra desde»; hasta 20; un total más alto no puede tener menos descuento), D3 (edita
-- solo el Administrador CON `ventas` = edición en la tienda; ven quienes tengan `ventas` ≥ lectura), D22 (versión = `updated_at` de
-- la configuración; sin fila = versión nula; el guardado bloquea la fila), D24 (las tablas se escriben solo por la RPC), D33 (carga
-- malformada = 22023 sin escribir), D18 (evento de Actividad sin importes ni porcentajes).
--
-- Códigos de error: 42501 sin permiso (mismo mensaje ante una tienda ajena o inexistente); 22023 regla de negocio o carga malformada,
-- con `hint` (carga_invalida, demasiados_tramos, desde_invalido, descuento_invalido, tramo_repetido, descuento_decreciente);
-- 40001 la versión no es la vigente o hubo un choque de clave entre dos guardados (nunca 23505).
--
-- Migración aditiva. Reversión (migración posterior, exportando antes los datos; nada se destruye en el PR que lo crea):
--   delete from public.tipos_evento_actividad where tipo = 'descuento_total.guardado';
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla in ('descuento_total_config', 'descuento_total_tramos');
--   drop function public.guardar_descuento_total(uuid, boolean, jsonb, timestamptz);
--   drop function public.obtener_descuento_total(uuid);
--   drop table dominio.descuento_total_tramos;
--   drop table dominio.descuento_total_config;

-- ============================================================================
-- Tablas
-- ============================================================================

create table dominio.descuento_total_config (
  empresa_id uuid primary key,
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  activo boolean not null default false,
  created_at timestamptz not null default now(),
  -- Versión de la configuración (D22): se mueve con cualquier cambio de interruptor o de tramos.
  updated_at timestamptz not null default now(),
  constraint descuento_total_config_empresa_fk foreign key (empresa_id, organizacion_id)
    references dominio.empresas (id, organizacion_id) on delete cascade
);

comment on table dominio.descuento_total_config is
  'F-PRE-22: interruptor del descuento por total de la compra de cada tienda y versión de su configuración (updated_at). Sin fila = apagada. Se escribe solo por guardar_descuento_total.';
comment on column dominio.descuento_total_config.updated_at is
  'Versión de la configuración: se mueve con cualquier cambio del interruptor o de los tramos (control de conflicto, D22).';

create table dominio.descuento_total_tramos (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  empresa_id uuid not null,
  desde numeric(14, 2) not null check (desde > 0 and desde < 1000000000000),
  descuento_pct numeric(5, 2) not null check (descuento_pct > 0 and descuento_pct < 100),
  created_at timestamptz not null default now(),
  constraint descuento_total_tramos_empresa_fk foreign key (empresa_id, organizacion_id)
    references dominio.empresas (id, organizacion_id) on delete cascade,
  constraint descuento_total_tramos_empresa_desde_key unique (empresa_id, desde)
);

comment on table dominio.descuento_total_tramos is
  'F-PRE-22: tramos del descuento por total de la compra de cada tienda («Compra desde» y «Descuento»). Se escribe solo por guardar_descuento_total.';
comment on column dominio.descuento_total_tramos.desde is
  'Total de la compra con IVA, antes de descuentos, desde el cual rige el tramo (el borde entra).';

-- Respaldo de las FK y de la política de lectura por organización (el único por (empresa_id, desde) ya cubre la tienda).
create index if not exists descuento_total_config_org_idx on dominio.descuento_total_config (organizacion_id);
create index if not exists descuento_total_tramos_org_idx on dominio.descuento_total_tramos (organizacion_id);
-- Cubren la FK compuesta a `empresas (id, organizacion_id)` (regla de MSF-918: toda clave foránea tiene índice que la cubra).
create index if not exists descuento_total_config_empresa_org_idx on dominio.descuento_total_config (empresa_id, organizacion_id);
create index if not exists descuento_total_tramos_empresa_org_idx on dominio.descuento_total_tramos (empresa_id, organizacion_id);

-- ============================================================================
-- RLS y grants: solo lectura para authenticated (D24); la escritura es de la RPC
-- ============================================================================

alter table dominio.descuento_total_config enable row level security;
alter table dominio.descuento_total_tramos enable row level security;

create policy descuento_total_config_select on dominio.descuento_total_config
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and (select private.nivel_ventas_en_empresa(empresa_id)) in ('lectura', 'edicion')
  );

create policy descuento_total_tramos_select on dominio.descuento_total_tramos
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and (select private.nivel_ventas_en_empresa(empresa_id)) in ('lectura', 'edicion')
  );

grant usage on schema dominio to authenticated;

revoke all on dominio.descuento_total_config from public, anon, authenticated;
revoke all on dominio.descuento_total_tramos from public, anon, authenticated;
grant select on dominio.descuento_total_config to authenticated;
grant select on dominio.descuento_total_tramos to authenticated;
-- service_role (API admin) opera las tablas como toda tabla operativa de dominio.
grant select, insert, update, delete on dominio.descuento_total_config to service_role;
grant select, insert, update, delete on dominio.descuento_total_tramos to service_role;

-- Exportación total de la organización (MSF-817): decisión por columna; son datos de negocio sin secretos.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text, true, null
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname in ('descuento_total_config', 'descuento_total_tramos')
on conflict do nothing;

-- Evento de Actividad (D18): no sensible; el detalle lleva la tienda, el interruptor y la cantidad de tramos, nunca importes ni porcentajes.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('descuento_total.guardado', false, 'Descuento por total de la compra guardado')
on conflict (tipo) do nothing;

-- ============================================================================
-- RPC
-- ============================================================================

-- Devuelve { activo, actualizado_en, tramos: [ { desde, descuento_pct } ] } ordenados por «Compra desde». Tienda sin fila = apagada,
-- sin tramos y versión nula. Con `ventas` ≥ lectura en la tienda; una tienda ajena o inexistente responde igual que sin permiso.
create or replace function public.obtener_descuento_total(p_empresa uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_config record;
begin
  if v_organizacion is null or p_empresa is null
     or (select private.nivel_ventas_en_empresa(p_empresa)) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el descuento por total' using errcode = '42501';
  end if;

  select c.activo, c.updated_at into v_config
    from dominio.descuento_total_config c
   where c.empresa_id = p_empresa and c.organizacion_id = v_organizacion;

  return jsonb_build_object(
    'activo', coalesce(v_config.activo, false),
    'actualizado_en', v_config.updated_at,
    'tramos', coalesce((
      select jsonb_agg(jsonb_build_object('desde', t.desde, 'descuento_pct', t.descuento_pct) order by t.desde)
        from dominio.descuento_total_tramos t
       where t.empresa_id = p_empresa and t.organizacion_id = v_organizacion
    ), '[]'::jsonb)
  );
end;
$$;

comment on function public.obtener_descuento_total(uuid) is
  'F-PRE-22: interruptor, versión (actualizado_en, nula si la tienda no tiene fila) y tramos ordenados de una tienda. Con ventas >= lectura en la tienda; 42501 ante una tienda ajena o inexistente.';

revoke execute on function public.obtener_descuento_total(uuid) from public, anon;
grant execute on function public.obtener_descuento_total(uuid) to authenticated;

-- p_tramos: arreglo json de { desde, descuento_pct } (ambos números). Guarda la lista completa y el interruptor de una vez, con
-- control de conflicto por `p_actualizado_en` (la versión que devolvió obtener_descuento_total; nula si la tienda no tenía fila).
-- Solo el Administrador con `ventas` = edición en la tienda. Devuelve lo mismo que obtener_descuento_total (con la versión nueva).
create or replace function public.guardar_descuento_total(
  p_empresa uuid,
  p_activo boolean,
  p_tramos jsonb,
  p_actualizado_en timestamptz
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_item jsonb;
  v_desde numeric;
  v_pct numeric;
  v_vistos numeric[] := '{}';
  v_creada uuid;
  v_version timestamptz;
  v_activo_actual boolean;
  v_cantidad integer;
  v_lista_actual jsonb;
  v_lista_nueva jsonb;
begin
  -- Carga malformada (D33): se corta antes de mirar permisos; no revela nada de ninguna tienda.
  if p_empresa is null or p_activo is null or p_tramos is null then
    raise exception 'Faltan datos para guardar el descuento por total.' using errcode = '22023', hint = 'carga_invalida';
  end if;

  if v_organizacion is null or v_usuario is null
     or not (select private.es_administrador_de(v_organizacion))
     or (select private.nivel_ventas_en_empresa(p_empresa)) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar el descuento por total' using errcode = '42501';
  end if;

  if jsonb_typeof(p_tramos) <> 'array' then
    raise exception 'Los tramos tienen que ser una lista.' using errcode = '22023', hint = 'carga_invalida';
  end if;
  v_cantidad := jsonb_array_length(p_tramos);
  if v_cantidad > 20 then
    raise exception 'Una tienda admite hasta 20 tramos.' using errcode = '22023', hint = 'demasiados_tramos';
  end if;

  -- Validación de la lista completa (todo o nada).
  for v_item in select value from jsonb_array_elements(p_tramos) loop
    if jsonb_typeof(v_item) <> 'object'
       or (select count(*) from jsonb_object_keys(v_item)) <> 2
       or not (v_item ? 'desde' and v_item ? 'descuento_pct')
       or jsonb_typeof(v_item -> 'desde') <> 'number'
       or jsonb_typeof(v_item -> 'descuento_pct') <> 'number' then
      raise exception 'Cada tramo tiene que traer solo «desde» y «descuento_pct», con números.' using errcode = '22023', hint = 'carga_invalida';
    end if;

    v_desde := (v_item ->> 'desde')::numeric;
    v_pct := (v_item ->> 'descuento_pct')::numeric;

    if v_desde <= 0 or v_desde >= 1000000000000 or v_desde <> round(v_desde, 2) then
      raise exception '«Compra desde» tiene que ser mayor que 0 y menor que 1 000 000 000 000, con hasta 2 decimales.'
        using errcode = '22023', hint = 'desde_invalido';
    end if;
    if v_pct <= 0 or v_pct >= 100 or v_pct <> round(v_pct, 2) then
      raise exception 'El descuento tiene que ser mayor que 0 y menor que 100, con hasta 2 decimales.'
        using errcode = '22023', hint = 'descuento_invalido';
    end if;
    if v_desde = any (v_vistos) then
      raise exception 'Ya hay un tramo que empieza en ese total.' using errcode = '22023', hint = 'tramo_repetido';
    end if;
    v_vistos := v_vistos || v_desde;
  end loop;

  -- Un total más alto no puede tener menos descuento (D2).
  if exists (
    select 1
      from (select t.descuento_pct as pct, lag(t.descuento_pct) over (order by t.desde) as previo
              from jsonb_to_recordset(p_tramos) as t(desde numeric, descuento_pct numeric)) x
     where x.previo is not null and x.pct < x.previo
  ) then
    raise exception 'Un total más alto no puede tener menos descuento.' using errcode = '22023', hint = 'descuento_decreciente';
  end if;

  -- Serializa los guardados de la tienda, también el primero (D22): se crea la fila si falta y se la bloquea.
  insert into dominio.descuento_total_config (empresa_id, organizacion_id, activo)
  values (p_empresa, v_organizacion, false)
  on conflict (empresa_id) do nothing
  returning empresa_id into v_creada;

  select c.updated_at, c.activo into v_version, v_activo_actual
    from dominio.descuento_total_config c
   where c.empresa_id = p_empresa and c.organizacion_id = v_organizacion
     for update;

  if v_creada is not null then
    -- La fila la creó esta llamada: la tienda no tenía configuración, así que la versión que vio la persona es nula.
    if p_actualizado_en is not null then
      raise exception 'Otra persona cambió los tramos: volvé a abrirlos.' using errcode = '40001', hint = 'conflicto';
    end if;
  elsif p_actualizado_en is distinct from v_version then
    raise exception 'Otra persona cambió los tramos: volvé a abrirlos.' using errcode = '40001', hint = 'conflicto';
  end if;

  select coalesce(jsonb_agg(jsonb_build_array(t.desde, t.descuento_pct) order by t.desde), '[]'::jsonb) into v_lista_actual
    from dominio.descuento_total_tramos t
   where t.empresa_id = p_empresa and t.organizacion_id = v_organizacion;
  select coalesce(jsonb_agg(jsonb_build_array(t.desde, t.descuento_pct) order by t.desde), '[]'::jsonb) into v_lista_nueva
    from jsonb_to_recordset(p_tramos) as t(desde numeric(14, 2), descuento_pct numeric(5, 2));

  -- Mismo contenido que el vigente: éxito sin cambios, sin mover la versión ni dejar historial.
  if v_activo_actual = p_activo and v_lista_actual = v_lista_nueva then
    return public.obtener_descuento_total(p_empresa);
  end if;

  begin
    delete from dominio.descuento_total_tramos where empresa_id = p_empresa and organizacion_id = v_organizacion;
    insert into dominio.descuento_total_tramos (organizacion_id, empresa_id, desde, descuento_pct)
    select v_organizacion, p_empresa, t.desde, t.descuento_pct
      from jsonb_to_recordset(p_tramos) as t(desde numeric(14, 2), descuento_pct numeric(5, 2));
  exception when unique_violation then
    -- Un choque de clave que escapó a las validaciones es un conflicto entre dos guardados, nunca un 23505 crudo.
    raise exception 'Otra persona cambió los tramos: volvé a abrirlos.' using errcode = '40001', hint = 'conflicto';
  end;

  -- clock_timestamp(): dos cambios en la misma transacción no repiten la versión.
  update dominio.descuento_total_config
     set activo = p_activo,
         updated_at = greatest(clock_timestamp(), v_version + interval '1 microsecond')
   where empresa_id = p_empresa and organizacion_id = v_organizacion;

  perform private.insertar_actividad(
    v_organizacion, v_usuario, 'descuento_total.guardado',
    format('Guardó el descuento por total de la compra (%s, %s tramos)', case when p_activo then 'activado' else 'apagado' end, v_cantidad),
    p_empresa
  );

  return public.obtener_descuento_total(p_empresa);
end;
$$;

comment on function public.guardar_descuento_total(uuid, boolean, jsonb, timestamptz) is
  'F-PRE-22: guarda el interruptor y la lista completa de tramos de una tienda (arreglo de {desde, descuento_pct}). Exige la versión que devolvió obtener_descuento_total (nula si la tienda no tenía fila): 40001 si cambió. 22023 reglas o carga malformada, 42501 sin ser Administrador con ventas = edicion en la tienda (igual ante una tienda ajena o inexistente). Hasta 20 tramos.';

revoke execute on function public.guardar_descuento_total(uuid, boolean, jsonb, timestamptz) from public, anon;
grant execute on function public.guardar_descuento_total(uuid, boolean, jsonb, timestamptz) to authenticated;
