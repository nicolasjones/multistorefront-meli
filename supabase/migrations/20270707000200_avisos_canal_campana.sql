-- MSF-1143 (F-NOT-04, épica MSF-1141): todo lo que genera una alerta aparece en la campana.
--
-- Esquema (Principio VII): `public.avisos_pendientes` y `public.tipos_aviso` son de plataforma; no hay tablas nuevas.
--   · avisos_pendientes.clave_episodio: identifica el «episodio» de una alerta o un resumen para una persona
--     (`alerta:<tipo>:<empresa|org>`, `resumen:<id>`). Un índice único parcial impide dos avisos abiertos del mismo episodio.
--   · avisos_pendientes.descartado_en: cuándo se descartó el aviso de una alerta que desapareció (base de la amortiguación
--     de 6 horas: si la alerta reaparece antes, se reabre el mismo aviso en vez de crear otro).
--   · avisos_pendientes.estado admite `solo_campana`: la fila alimenta la campana y el flow de correo nunca la reclama
--     (`reclamar_avisos_listos` solo toca `pendiente` y `enviando`).
--   · tipos_aviso: 8 tipos nuevos (las 7 alertas de Inicio y el resumen de reposición), todos con canal, sección y destino base.
--
-- Migración aditiva. Reversión (migración posterior): borrar las filas de avisos_pendientes de los tipos nuevos y las de
-- estado `solo_campana`; `delete from public.tipos_aviso where clave in (…los 8 tipos…)`; volver al check de estado original
-- (`pendiente`, `enviando`, `enviado`, `descartado`, `fallido`); `drop index avisos_pendientes_episodio_uq`; y solo en una
-- migración aparte, `alter table public.avisos_pendientes drop column clave_episodio, drop column descartado_en`.

alter table public.avisos_pendientes
  add column if not exists clave_episodio text,
  add column if not exists descartado_en timestamptz;

comment on column public.avisos_pendientes.clave_episodio is
  'MSF-1143: episodio abierto de una alerta (alerta:<tipo>:<empresa|org>) o de un resumen (resumen:<id>) para esta persona. Nulo: sin episodio (avisos de correo o episodio cerrado). Único por persona entre los no nulos.';
comment on column public.avisos_pendientes.descartado_en is
  'MSF-1143: cuándo el barrido descartó el aviso porque su alerta desapareció. Si la alerta reaparece dentro de las 6 horas se reabre este aviso.';

-- Un solo aviso abierto por persona y episodio: dos recálculos simultáneos no duplican.
create unique index if not exists avisos_pendientes_episodio_uq
  on public.avisos_pendientes (user_id, clave_episodio)
  where clave_episodio is not null;

-- El estado `solo_campana` se suma al check existente (más ancho: las filas actuales lo cumplen).
do $$
declare r record;
begin
  for r in
    select c.conname from pg_constraint c
     where c.conrelid = 'public.avisos_pendientes'::regclass and c.contype = 'c'
       and pg_get_constraintdef(c.oid) like '%estado%pendiente%enviando%'
  loop
    execute format('alter table public.avisos_pendientes drop constraint %I', r.conname);
  end loop;
end $$;

alter table public.avisos_pendientes
  add constraint avisos_pendientes_estado_check
  check (estado in ('pendiente', 'enviando', 'enviado', 'descartado', 'fallido', 'solo_campana'));

-- Las alertas se recalculan con cada cambio: el barrido de cada organización ubica sus avisos por fecha.
create index if not exists avisos_pendientes_solo_campana_idx
  on public.avisos_pendientes (organizacion_id, creado_en)
  where estado = 'solo_campana';

-- Catálogo: sección y destino base de cada alerta son los de la alerta de Inicio que la origina
-- (dominio.alertas_inicio.seccion / enlace); el resumen de reposición lleva a Stock.
insert into public.tipos_aviso (clave, nombre, seccion, canal, destino_base) values
  ('alerta_sin_stock', 'Productos sin stock', 'stock', 'solo_campana', '/stock'),
  ('alerta_stock_bajo', 'Productos con stock bajo', 'stock', 'solo_campana', '/stock'),
  ('alerta_consultas_sin_atender', 'Consultas sin atender', 'consultas', 'solo_campana', '/consultas'),
  ('alerta_dolar_sin_cargar', 'Dólar sin cargar hoy', 'cotizacion_dolar', 'solo_campana', '/cotizacion'),
  ('alerta_margen_negativo', 'Productos con margen negativo', 'rentabilidad', 'solo_campana', '/rentabilidad/productos'),
  ('alerta_cobros_pendientes', 'Cobros pendientes', 'ventas', 'solo_campana', '/ventas/comprobantes'),
  ('alerta_faltantes', 'Faltantes sin resolver', 'stock', 'solo_campana', '/stock/faltantes'),
  ('resumen_reposicion', 'Resumen de reposición de stock', 'stock', 'solo_campana', '/stock')
on conflict (clave) do nothing;
