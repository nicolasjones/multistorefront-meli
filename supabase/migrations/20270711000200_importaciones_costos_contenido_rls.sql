-- MSF-1074 · F-PRE-21 · RLS en `private.importaciones_costos_contenido` (higiene de seguridad: toda tabla con RLS activa).
-- Sin políticas: solo la leen y escriben las funciones `security definer` de precios masivos; `authenticated` y `anon` no tienen privilegios.
-- Migración aditiva. Reversión: `alter table private.importaciones_costos_contenido disable row level security`.

alter table private.importaciones_costos_contenido enable row level security;
revoke all on private.importaciones_costos_contenido from public, anon, authenticated;
