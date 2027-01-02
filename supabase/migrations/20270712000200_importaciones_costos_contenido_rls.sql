-- MSF-1074 · F-PRE-21 · RLS en `private.importaciones_costos_contenido` (higiene de seguridad: toda tabla con RLS activa).
-- Solo la leen y escriben las funciones `security definer` de precios masivos; `authenticated` y `anon` no tienen privilegios.
-- Migración aditiva. Reversión: `alter table private.importaciones_costos_contenido disable row level security`.

alter table private.importaciones_costos_contenido enable row level security;
revoke all on private.importaciones_costos_contenido from public, anon, authenticated;

-- MSF-918: toda tabla con RLS lleva al menos una política explícita. Esta la deniega a todo rol de la API; las funciones `security definer`
-- (dueño de la tabla) la leen y escriben igual.
drop policy if exists importaciones_costos_contenido_denegar on private.importaciones_costos_contenido;
create policy importaciones_costos_contenido_denegar on private.importaciones_costos_contenido
  for all to authenticated, anon using (false) with check (false);
