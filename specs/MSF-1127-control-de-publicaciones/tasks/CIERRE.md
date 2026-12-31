# Marcas de CIERRE (MSF-1127 · Control de publicaciones)

Las tareas de **esta** fase, con su evidencia. Viven en un archivo propio para no tocar el `tasks.md` compartido (MSF-914); `pnpm tareas:consolidar` las vuelca.

- [x] T030 [CIERRE] Documentación: `docs/control-publicaciones.md`, `docs/producto/…`, `permisos-por-rol.md`, `actividad.md` y `mkdocs.yml` — Evidencia: `pnpm docs:check` en verde. Desvío: las capturas del manual (`pnpm docs:capturas`, MSF-644) no se rehicieron porque necesitan el stack local con el dataset demo y el nodo no tiene Docker; declarado en el PR y seguimiento trazado con `sdlc pendiente` en MSF-1127.
- [x] T031 [CIERRE] Revisión de seguridad integral (RLS, `anon`, `security definer`, grants, importación y exportación) — Evidencia: sección «Revisión de seguridad integral» en `docs/control-publicaciones.md`; las tres revisiones independientes de cada historia quedaron APROBADAS.
- [x] T032 [CIERRE] `docs/roadmap-template.md`: fila de Control de publicaciones en «Backlog entregado» — Evidencia: diff del PR.
- [x] T033 [CIERRE] Seguimientos trazados de lo confirmable por el dueño (S1–S6) — Evidencia: `sdlc pendiente` en MSF-1127 con la lista completa y su recomendación (ver el PR).
