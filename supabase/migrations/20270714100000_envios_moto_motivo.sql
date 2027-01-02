-- MSF-1122 · F-VTA-48 (MSF-1123): un envío en moto tiene un MOTIVO (Venta, Cambio o Devolución).
--
-- Esquema (Principio VII), verificado objeto por objeto:
--   dominio.envios_moto   dominio (existente, se altera)  suma `motivo`, `cliente_nombre` y `empresa_id`; `comprobante_id`
--                                       pasa a admitir nulo (solo la Venta lleva comprobante). Sigue siendo dominio del
--                                       despacho de ventas, igual que `comprobantes_venta`.
--   dominio.empresas      dominio (existente)           destino de la FK compuesta `(empresa_id, organizacion_id)`.
--   dominio.comprobantes_venta  dominio (existente)     de ahí se completa `empresa_id` de los envíos ya cargados.
--
-- Reglas del dato:
-- · `motivo` (`venta` por defecto, `cambio`, `devolucion`): los envíos existentes quedan `venta`.
-- · Venta ⇔ hay comprobante y no hay cliente; Cambio y Devolución ⇔ no hay comprobante y sí cliente (texto libre, ≤ 120,
--   sin espacios sobrantes). El cliente libre es dato personal: nunca viaja a `registro_actividad`.
-- · `empresa_id` es la empresa del envío. Antes la heredaba del comprobante; un Cambio o una Devolución no lo tienen.
--   Se completa desde el comprobante en los envíos existentes y un disparador la completa y la valida en cada alta o
--   cambio (si hay comprobante, `empresa_id` es la de ese comprobante): así ninguna escritura directa, de prueba o de
--   otra RPC, puede dejarla incoherente ni omitirla. El orden es: columna nula, `update`, `set not null`.
-- · La política de lectura usa `envios_moto.empresa_id` (empresa accesible y `ventas` en ella), no el comprobante.
--
-- Migración aditiva en datos (no borra ni cambia filas salvo completar `empresa_id`). Reversión (migración posterior,
-- exportando antes los envíos): `drop` del disparador y de las columnas nuevas y de sus `check`, y
-- `alter column comprobante_id set not null` SOLO si no hay filas con motivo distinto de `venta` (si las hay, se borran o se
-- les asigna comprobante a mano antes); recrear la política de `20270223100000_envios_moto_lectura_por_empresa.sql`.

alter table dominio.envios_moto
  add column if not exists motivo text not null default 'venta',
  add column if not exists cliente_nombre text,
  add column if not exists empresa_id uuid;

alter table dominio.envios_moto
  add constraint envios_moto_motivo_ck check (motivo in ('venta', 'cambio', 'devolucion')),
  add constraint envios_moto_cliente_ck check (
    cliente_nombre is null
    or (btrim(cliente_nombre) <> '' and cliente_nombre = btrim(cliente_nombre) and length(cliente_nombre) <= 120)
  );

-- Los envíos ya cargados toman la empresa de su comprobante.
update dominio.envios_moto e
   set empresa_id = c.empresa_id
  from dominio.comprobantes_venta c
 where c.id = e.comprobante_id
   and c.organizacion_id = e.organizacion_id
   and e.empresa_id is null;

alter table dominio.envios_moto alter column empresa_id set not null;
alter table dominio.envios_moto alter column comprobante_id drop not null;

alter table dominio.envios_moto
  add constraint envios_moto_empresa_fk foreign key (empresa_id, organizacion_id)
    references dominio.empresas (id, organizacion_id),
  -- Venta ⇔ comprobante y sin cliente; Cambio y Devolución ⇔ sin comprobante y con cliente.
  add constraint envios_moto_motivo_datos_ck check (
    (motivo = 'venta' and comprobante_id is not null and cliente_nombre is null)
    or (motivo <> 'venta' and comprobante_id is null and cliente_nombre is not null)
  );

comment on column dominio.envios_moto.motivo is
  'Por qué sale la moto: venta (factura enviada), cambio (lleva mercadería) o devolucion (va a retirar). Por defecto venta.';
comment on column dominio.envios_moto.cliente_nombre is
  'Cliente escrito a mano en un Cambio o una Devolución (dato personal: no se copia a registro_actividad). Nulo en una Venta.';
comment on column dominio.envios_moto.empresa_id is
  'Tienda del envío. En una Venta es la de su comprobante (lo garantiza el disparador envios_moto_empresa_coherente).';

-- ============================================================================
-- Disparador: completa y valida `empresa_id` contra el comprobante
-- ============================================================================

create or replace function private.envios_moto_empresa_coherente()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_empresa uuid;
begin
  if new.comprobante_id is null then
    return new;
  end if;

  select c.empresa_id into v_empresa
    from dominio.comprobantes_venta c
   where c.id = new.comprobante_id
     and c.organizacion_id = new.organizacion_id;

  if new.empresa_id is null then
    if v_empresa is null then
      raise exception 'El comprobante del envío no existe' using errcode = '23503';
    end if;
    new.empresa_id := v_empresa;
  elsif v_empresa is not null and v_empresa <> new.empresa_id then
    -- Con empresa explícita y comprobante inexistente no se opina: lo rechaza la FK compuesta.
    raise exception 'La empresa del envío tiene que ser la de su comprobante' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function private.envios_moto_empresa_coherente() from public, anon, authenticated;

comment on function private.envios_moto_empresa_coherente() is
  'Disparador de dominio.envios_moto (MSF-1122): completa empresa_id desde el comprobante si falta y rechaza (23514) una empresa distinta a la del comprobante. Solo lo ejecuta el motor de triggers.';

drop trigger if exists envios_moto_empresa_coherente on dominio.envios_moto;
create trigger envios_moto_empresa_coherente
  before insert or update of empresa_id, comprobante_id on dominio.envios_moto
  for each row execute function private.envios_moto_empresa_coherente();

-- ============================================================================
-- Lectura por la empresa propia del envío
-- ============================================================================

drop policy if exists envios_moto_select on dominio.envios_moto;
create policy envios_moto_select on dominio.envios_moto
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and empresa_id in (select private.empresas_accesibles())
    and (select private.nivel_ventas_en_empresa(empresa_id)) in ('lectura', 'edicion')
  );

-- Cubre la FK compuesta `(empresa_id, organizacion_id)` (MSF-918) y el listado por tienda.
create index if not exists envios_moto_empresa_org_idx
  on dominio.envios_moto (empresa_id, organizacion_id, created_at desc);

-- Exportación total (trampas T4/T6): la lista de tablas sale de la tabla de decisiones por columna; las columnas
-- nuevas se deciden acá y NO se redefine `private.conjuntos_exportacion_total()`.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', 'envios_moto', a.attname::text, true, null
  from pg_catalog.pg_attribute a
 where a.attrelid = 'dominio.envios_moto'::regclass
   and a.attnum > 0
   and not a.attisdropped
   and a.attname::text in ('motivo', 'cliente_nombre', 'empresa_id')
on conflict do nothing;
