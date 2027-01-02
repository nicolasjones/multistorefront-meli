-- MSF-1142 · F-NOT-03 (RF-NOT-03-1, RF-NOT-03-3): cada aviso guarda a qué contenido lleva.
--
-- Esquema (Principio VII): plataforma → `public` (catálogo y cola de avisos). No hay tablas nuevas.
--   public.avisos_pendientes  alterada: `destino` (ruta interna del contenido) y `empresa_id` (empresa del contenido).
--   public.tipos_aviso        alterada: `canal` (cola_correo | correo_propio | solo_campana) y `destino_base` (ruta de respaldo).
--
-- `destino` es una ruta interna con formato cerrado (nunca una URL): empieza con `/`, solo letras, números, `_` y `-` por
-- segmento y, opcional, una query `?clave=valor&…` con los mismos caracteres; máximo 200; sin `//`, `:`, `\`, `.` ni espacios.
-- `destino_base` queda opcional en el esquema (una migración de otra rama que inserte un tipo no rompe el orden); la regla
-- «todo tipo declara canal y destino base de su sección» la hace cumplir el pgTAP `tipos_aviso_regla.test.sql`.
--
-- Migración aditiva.
-- Reversión: en una migración posterior (antes recrear las funciones con sus cuerpos previos):
--   drop index public.avisos_pendientes_empresa_idx;
--   alter table public.avisos_pendientes drop column destino, drop column empresa_id;
--   alter table public.tipos_aviso drop column canal, drop column destino_base;

alter table public.avisos_pendientes
  add column if not exists destino text,
  add column if not exists empresa_id uuid references dominio.empresas (id) on delete set null;

alter table public.avisos_pendientes
  add constraint avisos_pendientes_destino_ck check (
    destino is null
    or (
      length(destino) <= 200
      and destino ~ '^/([A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*)?(\?[A-Za-z0-9_-]+=[A-Za-z0-9_-]+(&[A-Za-z0-9_-]+=[A-Za-z0-9_-]+)*)?$'
    )
  );

comment on column public.avisos_pendientes.destino is
  'MSF-1142: ruta interna del panel a la que lleva el aviso (formato cerrado, nunca una URL). Nulo: se usa tipos_aviso.destino_base.';
comment on column public.avisos_pendientes.empresa_id is
  'MSF-1142: empresa del contenido del aviso. La campana oculta el aviso a quien ya no accede a esa empresa y el toque la activa.';

create index if not exists avisos_pendientes_empresa_idx
  on public.avisos_pendientes (empresa_id);

alter table public.tipos_aviso
  add column if not exists canal text not null default 'cola_correo'
    check (canal in ('cola_correo', 'correo_propio', 'solo_campana')),
  add column if not exists destino_base text;

alter table public.tipos_aviso
  add constraint tipos_aviso_destino_base_ck check (
    destino_base is null
    or (
      length(destino_base) <= 200
      and destino_base ~ '^/([A-Za-z0-9_-]+(/[A-Za-z0-9_-]+)*)?(\?[A-Za-z0-9_-]+=[A-Za-z0-9_-]+(&[A-Za-z0-9_-]+=[A-Za-z0-9_-]+)*)?$'
    )
  );

comment on column public.tipos_aviso.canal is
  'MSF-1142: cola_correo (la fila es el correo y la campana), correo_propio (el correo sale por otra vía; la fila solo alimenta la campana) o solo_campana (no hay correo).';
comment on column public.tipos_aviso.destino_base is
  'MSF-1142: ruta interna de respaldo para los avisos del tipo sin destino propio. Debe ser de la sección del tipo (lo verifica un pgTAP).';

update public.tipos_aviso set canal = 'cola_correo', destino_base = '/consultas' where clave = 'consulta_nueva';
update public.tipos_aviso set canal = 'cola_correo', destino_base = '/ventas/presupuestos' where clave = 'presupuesto_tienda_nuevo';
update public.tipos_aviso set canal = 'correo_propio', destino_base = '/' where clave = 'resumen_semanal';
