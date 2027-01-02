-- MSF-1122 · F-VTA-48 (MSF-1123): `dominio.envios_moto_items`, la mercadería de un envío en moto.
--
-- Esquema (Principio VII): tabla nueva → `dominio`, igual que `envios_moto` (dominio del despacho de ventas). Nada de plataforma.
--
-- Una fila por producto y sentido: `lleva` (lo que sale con la moto) o `trae` (lo que la moto trae del cliente). `resultado`
-- nulo = abierto; los valores válidos dependen del sentido. Los movimientos de stock se guardan por id (`movimiento_salida_id`
-- al registrar un Cambio, `movimiento_entrada_id` al volver o venir en buen estado); los llenan las historias F-VTA-49 y F-VTA-50.
-- Acceso: RLS de lectura por organización y empresa del envío (`ventas` en ella); SIN políticas de escritura ni `delete` (escriben
-- las RPC `security definer`); `anon` sin privilegios; `service_role` conserva el patrón de las tablas operativas (trampa T1).
--
-- Migración aditiva. Reversión (migración posterior; exportar antes):
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla = 'envios_moto_items';
--   drop table if exists dominio.envios_moto_items;

create table if not exists dominio.envios_moto_items (
  id uuid primary key default gen_random_uuid(),
  organizacion_id uuid not null default private.organizacion_id()
    references public.organizaciones (id) on delete cascade,
  envio_id uuid not null,
  sentido text not null check (sentido in ('lleva', 'trae')),
  producto_id uuid not null,
  cantidad integer not null check (cantidad between 1 and 999),
  resultado text,
  cerrado_en timestamptz,
  -- Sin FK, como el resto del historial: una baja de usuario no borra el cierre.
  cerrado_por uuid,
  -- FK simple a propósito: `movimientos_stock` no tiene clave única `(id, organizacion_id)` y crearla tomaría un lock de
  -- escritura sobre la tabla más caliente del stock. Los ids los escriben solo las RPC `security definer` de F-VTA-49/50,
  -- que los obtienen de un movimiento creado en la misma transacción y organización.
  movimiento_salida_id uuid references dominio.movimientos_stock (id),
  movimiento_entrada_id uuid references dominio.movimientos_stock (id),
  created_at timestamptz not null default now(),
  foreign key (envio_id, organizacion_id) references dominio.envios_moto (id, organizacion_id),
  foreign key (producto_id, organizacion_id) references dominio.productos (id, organizacion_id),
  constraint envios_moto_items_resultado_ck check (
    resultado is null
    or (sentido = 'lleva' and resultado in ('entregado', 'volvio', 'no_aparecio'))
    or (sentido = 'trae' and resultado in ('buen_estado', 'fallado'))
  ),
  constraint envios_moto_items_cierre_ck check ((resultado is null) = (cerrado_en is null)),
  constraint envios_moto_items_salida_ck check (movimiento_salida_id is null or sentido = 'lleva')
);

comment on table dominio.envios_moto_items is
  'Mercadería de un envío en moto (MSF-1122): lo que lleva y lo que trae, con su resultado y el movimiento de stock que generó. Sin escritura directa ni borrado; escriben las RPC de envíos en moto.';
comment on column dominio.envios_moto_items.resultado is
  'Nulo = abierto. lleva: entregado, volvio o no_aparecio. trae: buen_estado o fallado. Un cierre no se reabre.';

-- Un índice por cada clave foránea (MSF-918): las compuestas llevan la organización, y los movimientos de stock, el suyo.
create index if not exists envios_moto_items_envio_idx on dominio.envios_moto_items (envio_id, organizacion_id);
create index if not exists envios_moto_items_producto_idx on dominio.envios_moto_items (producto_id, organizacion_id);
create index if not exists envios_moto_items_org_idx on dominio.envios_moto_items (organizacion_id);
create index if not exists envios_moto_items_mov_salida_idx on dominio.envios_moto_items (movimiento_salida_id);
create index if not exists envios_moto_items_mov_entrada_idx on dominio.envios_moto_items (movimiento_entrada_id);

alter table dominio.envios_moto_items enable row level security;

drop policy if exists envios_moto_items_select on dominio.envios_moto_items;
create policy envios_moto_items_select on dominio.envios_moto_items
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and exists (
      select 1
        from dominio.envios_moto e
       where e.id = envios_moto_items.envio_id
         and e.organizacion_id = envios_moto_items.organizacion_id
         and e.empresa_id in (select private.empresas_accesibles())
         and (select private.nivel_ventas_en_empresa(e.empresa_id)) in ('lectura', 'edicion')
    )
  );

grant usage on schema dominio to authenticated;
revoke all on dominio.envios_moto_items from public, anon, authenticated;
grant select on dominio.envios_moto_items to authenticated;
grant select, insert, update, delete on dominio.envios_moto_items to service_role;

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', 'envios_moto_items', a.attname::text, true, null
  from pg_catalog.pg_attribute a
 where a.attrelid = 'dominio.envios_moto_items'::regclass
   and a.attnum > 0
   and not a.attisdropped
on conflict do nothing;
