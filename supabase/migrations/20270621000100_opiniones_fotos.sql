-- MSF-1091 · F-OPI-22 (MSF-1094) · Fotos en las opiniones: tabla, exportación y bucket privado (D7, D8, D9, D15 de decisiones.md).
--
-- Esquemas (Principio VII, re-verificado objeto por objeto):
--   * dominio.opiniones_fotos (tabla nueva) -> `dominio`: contenido de negocio colgado de una opinión de producto de la tienda; no es
--     plataforma. Una fila por foto: `id` es el identificador opaco que viaja al navegador; la ruta del archivo NO se guarda, se
--     deriva (`<organizacion_id>/<empresa_id>/<opinion_id>/<id>.<extension>`) solo dentro de funciones `service_role`.
--   * dominio.opiniones_producto (existente) -> se le AGREGA una restricción única `(id, organizacion_id, empresa_id)` para poder
--     apuntarle con una FK compuesta (patrón del repo para que una fila no mezcle organizaciones ni tiendas). No cambia columnas.
--   * private.exportacion_total_columnas (plataforma) -> una decisión por columna de la tabla nueva: todas salen en el volcado
--     (ninguna es dato personal ni secreto; la ruta no se guarda). NO se redefine `private.conjuntos_exportacion_total()`: desde
--     20270516000100 lee esa tabla de decisiones, así que redefinirla con una lista propia la pisaría (trampas T4/T6).
--   * storage.buckets / storage.objects -> `storage`: infraestructura de plataforma (patrón de `reparacion-adjuntos` y
--     `exportaciones-organizacion`).
--
-- Reserva y confirmación (D9): `confirmada_en` es nulo mientras la foto está reservada (la función de borde todavía no validó ni subió
-- el archivo); `extension` se completa al confirmar. Una reserva sin confirmar de más de 10 minutos no cuenta ni ocupa lugar y la
-- libera la siguiente reserva o el barrido (migración 20270621000200). `orden between 1 and 3` y `unique (opinion_id, orden)`
-- sostienen el máximo de 3 aun ante subidas paralelas (además del bloqueo de la fila de la opinión en la RPC de reserva).
-- La cascada: borrar la opinión (la persona, su cuenta, su producto o su tienda) borra las filas; los archivos huérfanos los borra el
-- barrido (la cascada no toca objetos de storage, D15).
--
-- Acceso a la tabla: RLS activada, SIN privilegios para `public`, `anon` ni `authenticated` y con la política explícita que deniega todo
-- (convención de MSF-918); solo las RPC `security definer` la leen y escriben. `service_role` conserva el patrón de las tablas
-- operativas de `dominio` (siembra, E2E, Edge Function; trampa T1).
--
-- Bucket `opiniones-fotos`: PRIVADO, 5 MB, JPG/PNG/WebP. Política `select` en `storage.objects` solo para el Administrador vigente de la
-- organización del primer segmento de la ruta (el panel ve las fotos pendientes, D8). NINGUNA política `insert`, `update` ni `delete`
-- para `anon` ni `authenticated`: el navegador nunca escribe en el bucket; sube y borra la Edge Function `opinion-foto` con
-- `service_role`, que no pasa por RLS.
--
-- Migración aditiva. Reversión (migración posterior; exportar y vaciar antes el bucket):
--   drop policy if exists opiniones_fotos_select on storage.objects;
--   delete from storage.buckets where id = 'opiniones-fotos';
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla = 'opiniones_fotos';
--   drop table if exists dominio.opiniones_fotos;
--   alter table dominio.opiniones_producto drop constraint if exists opiniones_producto_id_org_empresa_uq;

do $$
begin
  if not exists (
    select 1 from pg_catalog.pg_constraint c
     where c.conrelid = 'dominio.opiniones_producto'::regclass and c.conname = 'opiniones_producto_id_org_empresa_uq'
  ) then
    alter table dominio.opiniones_producto
      add constraint opiniones_producto_id_org_empresa_uq unique (id, organizacion_id, empresa_id);
  end if;
end
$$;

create table if not exists dominio.opiniones_fotos (
  id uuid primary key default gen_random_uuid(),
  opinion_id uuid not null,
  organizacion_id uuid not null,
  empresa_id uuid not null,
  orden smallint not null,
  extension text,
  reservada_en timestamptz not null default now(),
  confirmada_en timestamptz,
  created_at timestamptz not null default now(),
  constraint opiniones_fotos_orden_ck check (orden between 1 and 3),
  constraint opiniones_fotos_extension_ck check (extension is null or extension in ('jpg', 'png', 'webp')),
  constraint opiniones_fotos_confirmacion_ck check ((confirmada_en is null) = (extension is null)),
  constraint opiniones_fotos_opinion_orden_uq unique (opinion_id, orden),
  constraint opiniones_fotos_opinion_fk
    foreign key (opinion_id, organizacion_id, empresa_id)
    references dominio.opiniones_producto (id, organizacion_id, empresa_id) on delete cascade
);

-- Apoyo de la FK compuesta (borrado en cascada de la opinión) y del barrido por organización.
create index if not exists opiniones_fotos_opinion_idx
  on dominio.opiniones_fotos (opinion_id, organizacion_id, empresa_id);
create index if not exists opiniones_fotos_organizacion_idx
  on dominio.opiniones_fotos (organizacion_id, reservada_en);

comment on table dominio.opiniones_fotos is
  'MSF-1094: foto de una opinión de producto (hasta 3). Reservada (confirmada_en nulo) hasta que la Edge Function opinion-foto valida y sube el archivo; después confirmada con su extensión. La ruta no se guarda: <organizacion_id>/<empresa_id>/<opinion_id>/<id>.<extension>. Sin privilegios de API: solo las RPC security definer la leen y escriben; ninguna devuelve la ruta a un navegador.';
comment on column dominio.opiniones_fotos.id is
  'Identificador opaco de la foto (el único dato de la foto que sale a un navegador, junto con orden).';
comment on column dominio.opiniones_fotos.extension is
  'Extensión derivada del tipo detectado por bytes (jpg, png, webp), nunca la que mande el cliente. Nula mientras la foto está reservada.';

alter table dominio.opiniones_fotos enable row level security;

revoke all on dominio.opiniones_fotos from public, anon, authenticated;
grant select, insert, update, delete on dominio.opiniones_fotos to service_role;

drop policy if exists opiniones_fotos_denegar_todo on dominio.opiniones_fotos;
create policy opiniones_fotos_denegar_todo on dominio.opiniones_fotos
  as permissive for all to anon, authenticated using (false) with check (false);

-- Exportación total: una decisión por columna (la prueba de completitud de `exportacion_total.test.sql` la exige).
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text, true, null
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname = 'opiniones_fotos'
on conflict do nothing;

-- Bucket privado: JPG/PNG/WebP (sin SVG ni GIF), 5 MB.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('opiniones-fotos', 'opiniones-fotos', false, 5242880,
        array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do nothing;

-- Solo lectura y solo para el Administrador vigente de la organización del primer segmento de la ruta. Sin políticas de escritura.
drop policy if exists opiniones_fotos_select on storage.objects;
create policy opiniones_fotos_select on storage.objects
  for select to authenticated
  using (
    bucket_id = 'opiniones-fotos'
    and (storage.foldername(name))[1] = (select private.organizacion_id())::text
    and (select private.es_administrador_propio_de((select private.organizacion_id())))
  );
