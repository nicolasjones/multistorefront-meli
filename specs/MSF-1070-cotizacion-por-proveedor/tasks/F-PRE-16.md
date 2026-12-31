# Marcas de F-PRE-16 (tipos de dólar, moneda y dólar de cada proveedor)

Fase 1 de MSF-1070: revisada y aprobada (QA, código y seguridad) en el PR de la fase.

- [x] T001
- [x] T002 Migraciones `20270614000100_tipos_dolar.sql` (tabla, RLS, grants, filas en `private.exportacion_total_columnas`, eventos, RPC).
- [x] T003
- [x] T004 Migración `20270614000200_cotizaciones_tipo_dolar.sql`.
- [x] T005
- [x] T006 Migración `20270614000300_proveedor_moneda_dolar.sql`.
- [x] T007
- [x] T008
- [x] T009
- [x] T010
- [x] T011 Ayuda, `docs/cotizacion-por-proveedor.md` y validaciones de la fase. Desvío: capturas diferidas a T017 y T030 (no hay Docker en el nodo).

Seguimiento: las capturas del manual de la fase 1 se rehacen en T017 y T030 (tareas de las fases 2 y 3 de `tasks.md`).
