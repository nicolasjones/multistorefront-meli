-- F-VTA-33 (MSF-349, spec 20261027-100000-ventas-mejoras, FR-022): una caja cerrada no admite
-- registrar, modificar ni borrar cobros de ese día.
--
-- Esquema (Principio VII): solo un disparador sobre `dominio.cobros_comprobante` (MSF-195, existente). No altera columnas ni políticas de esa tabla. Bloquea toda escritura, venga de la RPC que venga
-- (registrar_cobro, conciliación, contrarreembolsos) y también el DELETE directo (`service_role` podría desfasar el
-- resumen congelado borrando un cobro de un día cerrado). El disparador corre igual para `service_role`.
--
-- Borrado en cascada: la única cascada que alcanza a los cobros es la baja de la organización (`organizacion_id ... on
-- delete cascade`; las demás claves foráneas no cascadan). Ese DELETE se deja pasar solo si viene anidado
-- (`pg_trigger_depth() > 1`) Y la organización ya no existe: de lo contrario ninguna organización con un día cerrado se podría dar de
-- baja, pero un disparador ajeno que borre un cobro de un día cerrado (profundidad 2 con la organización viva) sí se rechaza.
--
-- Migración aditiva. Reversión:
--   drop trigger cobros_comprobante_caja_cerrada on dominio.cobros_comprobante;
--   drop function private.bloquear_cobro_caja_cerrada();

create or replace function private.bloquear_cobro_caja_cerrada()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_fila dominio.cobros_comprobante;
begin
  -- Cascada desde el borrado de la organización o de la empresa: no es una escritura de negocio.
  if tg_op = 'DELETE' and pg_trigger_depth() > 1
     and not exists (select 1 from public.organizaciones o where o.id = old.organizacion_id) then
    return old;
  end if;

  v_fila := case when tg_op = 'DELETE' then old else new end;
  -- Mismo candado que cerrar_caja: un cobro no se cuela entre el resumen y el cierre.
  perform private.candado_caja(v_fila.empresa_id, private.dia_caja(v_fila.organizacion_id, v_fila.registrado_en));
  if private.caja_cerrada(v_fila.empresa_id, private.dia_caja(v_fila.organizacion_id, v_fila.registrado_en)) then
    raise exception 'La caja de ese día está cerrada; reabrila para registrar o modificar cobros'
      using errcode = 'PT409';
  end if;
  if tg_op = 'UPDATE' and private.dia_caja(old.organizacion_id, old.registrado_en) <> private.dia_caja(new.organizacion_id, new.registrado_en) then
    perform private.candado_caja(old.empresa_id, private.dia_caja(old.organizacion_id, old.registrado_en));
    if private.caja_cerrada(old.empresa_id, private.dia_caja(old.organizacion_id, old.registrado_en)) then
      raise exception 'La caja de ese día está cerrada; reabrila para registrar o modificar cobros'
        using errcode = 'PT409';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;

revoke execute on function private.bloquear_cobro_caja_cerrada() from public, anon, authenticated;

drop trigger if exists cobros_comprobante_caja_cerrada on dominio.cobros_comprobante;
create trigger cobros_comprobante_caja_cerrada
  before insert or update or delete on dominio.cobros_comprobante
  for each row execute function private.bloquear_cobro_caja_cerrada();

-- Sin índice nuevo: el resumen de `cerrar_caja` (organización, empresa y rango de `registrado_en`) lo sirve el índice
-- existente `cobros_comprobante_org_empresa_idx (organizacion_id, empresa_id, registrado_en desc)` (verificado con EXPLAIN sobre
-- 200 000 filas: el plan es un Bitmap Index Scan sobre ese índice; un índice ascendente idéntico no cambia el plan).
