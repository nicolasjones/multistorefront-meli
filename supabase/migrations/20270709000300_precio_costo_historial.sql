-- MSF-1074 · F-PRE-19 · Registro inalterable de cambios de costo y precio, con origen y usuario (D11).
--
-- Esquemas (Principio VII): `dominio.precio_costo_historial` es dato de negocio (`dominio`). Solo lo escriben las RPC `security definer`
-- (origen y usuario conocidos). Cubre los cambios que hace esta épica (ficha con cálculo; F-PRE-20 y F-PRE-21 suman recálculo, simulación y Excel); no registra los cambios de costo de otros caminos (ver decisiones). Append-only: sin insert/update/delete para `authenticated`; triggers de inmutabilidad.
--
-- Migración aditiva. Reversión: `drop table dominio.precio_costo_historial` y `delete from private.exportacion_total_columnas where
-- tabla = 'precio_costo_historial'` (exportar antes: revertir pierde el historial).

create table if not exists dominio.precio_costo_historial (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  producto_id uuid not null,
  proveedor_id uuid,
  campo text not null check (campo in ('costo', 'precio')),
  valor_anterior numeric(14,2),
  valor_nuevo numeric(14,2) not null,
  origen text not null check (origen in ('ficha', 'simulacion', 'recalculo', 'excel')),
  lote_id uuid,
  usuario_id uuid,
  creado_en timestamptz not null default clock_timestamp(),
  foreign key (producto_id, organizacion_id) references dominio.productos (id, organizacion_id)
);
comment on table dominio.precio_costo_historial is
  'MSF-1074: cambios de costo y precio con origen y usuario. Append-only. proveedor_id y usuario_id sin FK dura: el dato se conserva.';

create index if not exists precio_costo_historial_producto_idx on dominio.precio_costo_historial (producto_id, organizacion_id);
create index if not exists precio_costo_historial_org_fecha_idx on dominio.precio_costo_historial (organizacion_id, creado_en desc, id);
create index if not exists precio_costo_historial_proveedor_idx on dominio.precio_costo_historial (organizacion_id, proveedor_id, creado_en desc);

create function private.bloquear_alteracion_precio_costo_historial()
returns trigger
language plpgsql security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' and not exists (select 1 from public.organizaciones o where o.id = old.organizacion_id) then
    return old;
  end if;
  raise exception 'El historial de costos y precios es inalterable: no se puede %', lower(tg_op) using errcode = '42501';
end;
$$;
revoke execute on function private.bloquear_alteracion_precio_costo_historial() from public, anon, authenticated;

create trigger precio_costo_historial_inalterable
  before update or delete on dominio.precio_costo_historial
  for each row execute function private.bloquear_alteracion_precio_costo_historial();

alter table dominio.precio_costo_historial enable row level security;
create policy precio_costo_historial_select on dominio.precio_costo_historial
  for select to authenticated
  using (organizacion_id = (select private.organizacion_id())
         and (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion'));
revoke all on dominio.precio_costo_historial from public, anon, authenticated;
grant select on dominio.precio_costo_historial to authenticated;
-- Inalterable: service_role solo lee (como las demás tablas de historial de solo agregar).
grant select on dominio.precio_costo_historial to service_role;

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', 'precio_costo_historial', c, true, null
  from unnest(array['id', 'organizacion_id', 'producto_id', 'proveedor_id', 'campo', 'valor_anterior', 'valor_nuevo', 'origen', 'lote_id',
                    'usuario_id', 'creado_en']) c
on conflict do nothing;

