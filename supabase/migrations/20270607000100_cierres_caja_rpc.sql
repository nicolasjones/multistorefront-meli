-- F-VTA-33 (MSF-349, spec 20261027-100000-ventas-mejoras, FR-021, FR-023, FR-025, FR-026):
-- RPC del cierre de caja.
--
-- Esquema (Principio VII): solo funciones; las tablas son `dominio.cierres_caja*` (migración
-- 20270607000000). Las RPC viven en `public` (superficie que llama la app), el helper en `private`.
--
-- · `private.caja_cerrada(empresa, fecha)`: true si hay un cierre `cerrada` de ese día. No la ejecuta
--   `authenticated`: la usa el disparador de cobros (20270607000200).
-- · `public.cerrar_caja(empresa, fecha)`: Administrador. Con fecha nula cierra «hoy» en la zona de la organización
--   (así la pantalla no calcula el día: lo decide la base). Resume los cobros del día por forma de pago y
--   cuenta, guarda cierre + detalle. Idempotente: si ya está cerrada devuelve el cierre existente;
--   si estaba `reabierta`, la vuelve a cerrar rehaciendo el detalle.
-- · `public.reabrir_caja(cierre, motivo)`: Administrador, borra el detalle del cierre (ya no es vigente; el total y la cantidad de líneas
--   anteriores quedan en el evento de actividad), motivo obligatorio (hasta 300 caracteres, queda en el cierre y en
--   el registro de actividad). `cerrada` → `reabierta`; idempotente (reabrir una ya reabierta no pide ni cambia el motivo).
-- · `public.listar_cierres_caja(empresa, página, tamaño)`: lectura de `ventas`.
-- Eventos `caja.cerrada` / `caja.reabierta` en la misma transacción (FR-026).
--
-- Día de caja: el «día» de un cobro y el «hoy» se calculan en la zona horaria de la organización
-- (`public.organizaciones.zona_horaria`, F-ORG-03), no en la de la sesión de la base (UTC en
-- self-hosted). Resumen, disparador de cobros y límite de día futuro usan el mismo helper.
--
-- Concurrencia: cerrar y registrar un cobro del mismo día toman el mismo candado transaccional
-- (`private.candado_caja`), así un cobro no se cuela entre el resumen y el cierre.
--
-- Migración aditiva. Reversión:
--   drop function public.listar_cierres_caja(uuid, integer, integer);
--   drop function public.reabrir_caja(uuid, text);
--   drop function public.cerrar_caja(uuid, date);
--   drop function private.caja_cerrada(uuid, date);
--   drop function private.candado_caja(uuid, date);
--   drop function private.dia_caja(uuid, timestamptz);
--   drop function private.hoy_caja(uuid);

create or replace function private.dia_caja(p_organizacion_id uuid, p_momento timestamptz)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select (p_momento at time zone coalesce(
    (select o.zona_horaria from public.organizaciones o where o.id = p_organizacion_id), 'UTC'))::date;
$$;

revoke execute on function private.dia_caja(uuid, timestamptz) from public, anon, authenticated;

create or replace function private.hoy_caja(p_organizacion_id uuid)
returns date
language sql
stable
security definer
set search_path = ''
as $$
  select private.dia_caja(p_organizacion_id, now());
$$;

revoke execute on function private.hoy_caja(uuid) from public, anon, authenticated;

create or replace function private.candado_caja(p_empresa_id uuid, p_fecha date)
returns void
language sql
set search_path = ''
as $$
  select pg_advisory_xact_lock(hashtextextended(p_empresa_id::text || '|' || p_fecha::text, 0));
$$;

revoke execute on function private.candado_caja(uuid, date) from public, anon, authenticated;

create or replace function private.caja_cerrada(p_empresa_id uuid, p_fecha date)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from dominio.cierres_caja c
     where c.empresa_id = p_empresa_id
       and c.fecha = p_fecha
       and c.estado = 'cerrada'
  );
$$;

revoke execute on function private.caja_cerrada(uuid, date) from public, anon, authenticated;

-- ============================================================================
-- public.cerrar_caja (FR-021)
-- ============================================================================

create or replace function public.cerrar_caja(p_empresa_id uuid, p_fecha date default null)
returns dominio.cierres_caja
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_cierre dominio.cierres_caja;
  v_fecha date;
  v_inicio timestamptz;
  v_fin timestamptz;
  v_zona text;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para cerrar la caja' using errcode = '42501';
  end if;
  if not (select private.es_administrador_de(v_org)) then
    raise exception 'Solo un administrador puede cerrar la caja' using errcode = '42501';
  end if;
  if p_empresa_id is null then
    raise exception 'La tienda es obligatoria' using errcode = '22023';
  end if;
  v_fecha := coalesce(p_fecha, private.hoy_caja(v_org));
  if not exists (
    select 1 from dominio.empresas e
     where e.id = p_empresa_id and e.organizacion_id = v_org
  ) or p_empresa_id not in (select private.empresas_accesibles()) then
    raise exception 'La tienda no existe o no es de tu organización' using errcode = 'PT404';
  end if;
  if v_fecha > private.hoy_caja(v_org) then
    raise exception 'No se puede cerrar la caja de un día futuro' using errcode = '22023';
  end if;

  perform private.candado_caja(p_empresa_id, v_fecha);

  select * into v_cierre
    from dominio.cierres_caja c
   where c.organizacion_id = v_org and c.empresa_id = p_empresa_id and c.fecha = v_fecha
     for update;

  -- Idempotente: un segundo cierre del mismo día devuelve el existente.
  if found and v_cierre.estado = 'cerrada' then
    return v_cierre;
  end if;

  if found then
    update dominio.cierres_caja
       set estado = 'cerrada', cerrado_por = v_actor, cerrado_en = now()
     where id = v_cierre.id
     returning * into v_cierre;
    -- Defensivo y redundante: `reabrir_caja` ya borra el detalle al reabrir, así que acá normalmente no hay nada que borrar;
    -- se deja por si una caja `reabierta` conserva detalle (datos previos) y para que el re-cierre nunca duplique el resumen.
    delete from dominio.cierres_caja_detalle where cierre_id = v_cierre.id;
  else
    insert into dominio.cierres_caja (organizacion_id, empresa_id, fecha, estado, cerrado_por, cerrado_en)
    values (v_org, p_empresa_id, v_fecha, 'cerrada', v_actor, now())
    returning * into v_cierre;
  end if;

  -- El día de caja es un rango [inicio, fin) en la zona de la organización: así el filtro usa el índice por fecha de cobro
  -- (comparar `dia_caja(...) = fecha` fila por fila no lo usa).
  v_zona := coalesce((select o.zona_horaria from public.organizaciones o where o.id = v_org), 'UTC');
  v_inicio := v_fecha::timestamp at time zone v_zona;
  v_fin := (v_fecha + 1)::timestamp at time zone v_zona;

  insert into dominio.cierres_caja_detalle (organizacion_id, cierre_id, forma_pago_id, cuenta_cobro_id, total)
  select v_org, v_cierre.id, cc.forma_pago_id, cc.cuenta_cobro_id, sum(cc.importe)
    from dominio.cobros_comprobante cc
   where cc.organizacion_id = v_org
     and cc.empresa_id = p_empresa_id
     and cc.registrado_en >= v_inicio
     and cc.registrado_en < v_fin
   group by cc.forma_pago_id, cc.cuenta_cobro_id;

  perform private.registrar_actividad(
    'caja.cerrada',
    format('Cerró la caja del %s', to_char(v_fecha, 'DD/MM/YYYY')),
    p_empresa_id
  );

  return v_cierre;
end;
$$;

revoke execute on function public.cerrar_caja(uuid, date) from public, anon;
grant execute on function public.cerrar_caja(uuid, date) to authenticated;

-- ============================================================================
-- public.reabrir_caja (FR-023)
-- ============================================================================

create or replace function public.reabrir_caja(p_cierre_id uuid, p_motivo text)
returns dominio.cierres_caja
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_actor uuid := (select auth.uid());
  v_cierre dominio.cierres_caja;
  v_motivo text := btrim(coalesce(p_motivo, ''));
  v_total_anterior numeric;
  v_lineas_anteriores integer;
begin
  if v_org is null or v_actor is null then
    raise exception 'Necesitás una sesión con organización para reabrir la caja' using errcode = '42501';
  end if;
  if not (select private.es_administrador_de(v_org)) then
    raise exception 'Solo un administrador puede reabrir la caja' using errcode = '42501';
  end if;

  -- Mismo orden de candados que cerrar_caja (advisory primero, fila después): evita el deadlock 40P01.
  select * into v_cierre
    from dominio.cierres_caja c
   where c.id = p_cierre_id and c.organizacion_id = v_org;
  if not found or v_cierre.empresa_id not in (select private.empresas_accesibles()) then
    raise exception 'El cierre no existe' using errcode = 'PT404';
  end if;

  perform private.candado_caja(v_cierre.empresa_id, v_cierre.fecha);

  select * into v_cierre
    from dominio.cierres_caja c
   where c.id = p_cierre_id and c.organizacion_id = v_org
     for update;

  -- Idempotente: ya reabierta devuelve el cierre tal cual.
  if v_cierre.estado <> 'cerrada' then
    return v_cierre;
  end if;

  -- El motivo se exige solo cuando hay algo que reabrir (la reapertura repetida es idempotente y no lo pide).
  if v_motivo = '' then
    raise exception 'Escribí el motivo de la reapertura' using errcode = '22023';
  end if;
  if char_length(v_motivo) > 300 then
    raise exception 'El motivo admite hasta 300 caracteres' using errcode = '22023';
  end if;

  -- El resumen anterior deja de ser vigente: se borra el detalle para que ni el listado, ni el SELECT directo, ni la exportación
  -- total lo muestren «como vigente». Al volver a cerrar se rehace con los cobros de ese momento.
  -- El total y las líneas anteriores se leen ANTES de borrar y quedan en el evento de actividad (el único rastro del resumen).
  select coalesce(sum(d.total), 0), count(*)::integer into v_total_anterior, v_lineas_anteriores
    from dominio.cierres_caja_detalle d where d.cierre_id = v_cierre.id;
  delete from dominio.cierres_caja_detalle where cierre_id = v_cierre.id;

  update dominio.cierres_caja
     set estado = 'reabierta', reabierto_por = v_actor, reabierto_en = now(), reabierto_motivo = v_motivo
   where id = v_cierre.id
   returning * into v_cierre;

  perform private.registrar_actividad(
    'caja.reabierta',
    format('Reabrió la caja del %s: %s (total anterior: %s en %s formas de pago o cuentas)',
           to_char(v_cierre.fecha, 'DD/MM/YYYY'), v_motivo, to_char(v_total_anterior, 'FM999999999990.00'), v_lineas_anteriores),
    v_cierre.empresa_id
  );

  return v_cierre;
end;
$$;

revoke execute on function public.reabrir_caja(uuid, text) from public, anon;
grant execute on function public.reabrir_caja(uuid, text) to authenticated;

-- ============================================================================
-- public.listar_cierres_caja (FR-024, FR-025)
-- ============================================================================

create or replace function public.listar_cierres_caja(
  p_empresa_id uuid default null,
  p_pagina integer default 1,
  p_tamano integer default 10
)
returns table (
  id uuid,
  empresa_id uuid,
  empresa text,
  fecha date,
  estado text,
  total numeric,
  cerrado_por uuid,
  cerrado_en timestamptz,
  reabierto_en timestamptz,
  reabierto_motivo text,
  detalle jsonb,
  filas bigint
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
  v_tamano integer := least(greatest(coalesce(p_tamano, 10), 1), 100);
  v_pagina integer := greatest(coalesce(p_pagina, 1), 1);
begin
  if v_org is null then
    raise exception 'Necesitás una sesión con organización' using errcode = '42501';
  end if;

  -- La RLS de las tablas recorta por organización, empresa accesible y sección `ventas`.
  return query
  select c.id, c.empresa_id, e.nombre::text, c.fecha, c.estado,
         coalesce((select sum(d.total) from dominio.cierres_caja_detalle d where d.cierre_id = c.id), 0)::numeric,
         c.cerrado_por, c.cerrado_en, c.reabierto_en, c.reabierto_motivo,
         coalesce((
           select jsonb_agg(jsonb_build_object(
                    'forma_pago_id', d.forma_pago_id,
                    'forma_pago', f.nombre,
                    'cuenta_cobro_id', d.cuenta_cobro_id,
                    'cuenta_cobro', cu.nombre,
                    'total', d.total)
                  order by f.nombre, cu.nombre nulls first)
             from dominio.cierres_caja_detalle d
             join dominio.formas_pago f on f.id = d.forma_pago_id
             left join dominio.cuentas_cobro cu on cu.id = d.cuenta_cobro_id
            where d.cierre_id = c.id
         ), '[]'::jsonb),
         count(*) over ()
    from dominio.cierres_caja c
    join dominio.empresas e on e.id = c.empresa_id
   where c.organizacion_id = v_org
     and (p_empresa_id is null or c.empresa_id = p_empresa_id)
   order by c.fecha desc, e.nombre, c.id
   limit v_tamano offset (v_pagina - 1) * v_tamano;
end;
$$;

revoke execute on function public.listar_cierres_caja(uuid, integer, integer) from public, anon;
grant execute on function public.listar_cierres_caja(uuid, integer, integer) to authenticated;
