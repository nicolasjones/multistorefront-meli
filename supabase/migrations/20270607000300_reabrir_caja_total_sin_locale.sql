-- F-VTA-33 (MSF-349, hallazgos bajos de la revisión de #1267): `reabrir_caja` registra el total anterior en el evento
-- `caja.reabierta` sin depender de la máscara `to_char`:
--   · `to_char(..., 'FM999999999990.00')` desborda (imprime `#`) con totales de más de 12 enteros y su separador depende de la
--     configuración de `lc_numeric` del servidor;
--   · `round(total, 2)::text` no desborda y siempre usa punto decimal (independiente del locale): mismo texto que antes (`800.00`).
-- El resto de la función es idéntico a 20270607000100 (inmutable). Migración aditiva (`create or replace`, sin cambio de firma).
-- Reversión: volver a crear `public.reabrir_caja(uuid, text)` con el cuerpo de 20270607000100_cierres_caja_rpc.sql (usa `to_char`).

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
           to_char(v_cierre.fecha, 'DD/MM/YYYY'), v_motivo, round(v_total_anterior, 2)::text, v_lineas_anteriores),
    v_cierre.empresa_id
  );

  return v_cierre;
end;
$$;

revoke execute on function public.reabrir_caja(uuid, text) from public, anon;
grant execute on function public.reabrir_caja(uuid, text) to authenticated;
