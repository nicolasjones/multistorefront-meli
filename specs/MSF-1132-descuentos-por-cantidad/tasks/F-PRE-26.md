# Marcas de F-PRE-26 (catálogo de conceptos de escala)

Fase 1 de MSF-1132 (MSF-1133). Las marcas viven acá (MSF-914): `tasks.md` no se toca en este PR y se consolida en el cierre.

- [x] T001 pgTAP `supabase/tests/database/conceptos_escala.test.sql` (61 aserciones, escrito antes de la migración; no hay Docker en el nodo: se ejecuta en el job `database` del CI).
- [x] T002 Migración `20270615000000_conceptos_escala.sql` (numeración por encima de la máxima de `origin/dokploy`, `20270614000400`): las dos tablas, FK compuestas, RLS, grants incluido `service_role`, disparadores de unicidad efectiva, RPC y eventos; seed en `registro_inalterable.test.sql` y `lib/actividad.ts`.
- [x] T003 Sin migración aparte: la exportación total usa `private.exportacion_total_columnas` (MSF-817) y las dos tablas se declaran en la misma migración, como `tipos_dolar`; `conjuntos_exportacion_total()` no se toca. Desvío menor al plan, sin deuda.
- [x] T004 Diálogo «Conceptos…» (`DialogoConceptosEscala`, `ConceptosEscala`, `useConceptosEscala`, `lib/conceptosEscala.ts`) con Vitest, incluido solo `lectura` sin botones.
- [x] T005 Test de cambio de empresa con el diálogo abierto (no se cierra ni pierde lo escrito) en `DialogoConceptosEscala.test.tsx`.
- [x] T006 Guards de la fase: ver el comentario del PR.

Desvíos declarados (sin deuda):
- «Conceptos…» queda como botón bajo la tarjeta heredada de precios fijos y no dentro de la tarjeta de escalas de la maqueta: esa tarjeta nace en F-PRE-27 (T013), que lo reubica.
- Capturas del manual: no se rehacen en esta fase (el nodo no tiene Docker ni el dataset demo); se rehacen en el cierre (T028, `pnpm docs:capturas`). El texto del manual sí se actualizó.
