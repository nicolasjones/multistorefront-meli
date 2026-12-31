# Marcas de F-PRE-28 (aviso al cambiar un valor general)

Historia MSF-1135, su propio PR (una historia, un PR). Las marcas viven acá (MSF-914): `tasks.md` no se toca en este PR y se consolida en el cierre.

- [x] T018 pgTAP `supabase/tests/database/concepto_cambio_general.test.sql` (46 aserciones, escrito antes de la migración; no hay Docker en el nodo: se ejecuta en el job `database` del CI): conteos por campo que cambia, listado con buscador y cursor, `dejar`, `todos`, `elegidos` con dos ids, choques que rechazan todo en los tres modos, conflicto por `updated_at` y reintento (`40001` sin cambios; mismo contenido con la versión vigente, éxito sin cambios ni evento), tope de 200 ids, ids ajenos o sin valor propio, `lectura` (`42501`), `anon` sin ejecución y eventos solo con conteos. «Cancelar no escribe» es de UI: lo cubre Vitest (T020).
- [x] T019 Migración `20270620000100_concepto_cambio_general.sql`: `contar_impacto_concepto`, `listar_impacto_concepto` (buscador y cursor), `aplicar_cambio_concepto` transaccional y las funciones `private.impacto_concepto` y `private.validar_cambio_concepto`. Evento de Actividad: se reutiliza `concepto_escala.editado` (ya está en el seed de `registro_inalterable.test.sql` y en `lib/actividad.ts`), con conteos; no hay tipo nuevo. `guardar_concepto_escala` no se redefine: sigue permitiendo solo el nombre de un concepto en uso (D19) y el cambio pasa por `aplicar_cambio_concepto`.
- [x] T020 Aviso `AvisoCambioConcepto` (tres opciones, primera marcada, lista «uno por uno» con buscador y carga por tandas, «Tildar todos», «Destildar todos», contador, Cancelar, Aplicar), integrado en `DialogoConceptosEscala` (unidades y % de un concepto en uso ya son editables y su «Aplicar» abre el aviso), `useConceptosEscala` y `lib/conceptosEscala.ts`; Vitest `AvisoCambioConcepto.test.tsx` y `DialogoConceptosEscala.test.tsx`. Empresa activa: no aplica (conceptos de la organización).
- [x] T021 Guards de la fase: ver el comentario del PR.

Desvíos y límites declarados (sin deuda oculta):
- Sin productos con valores propios el aviso no muestra las tres opciones (no hay nada que decidir): solo conteos y «Aplicar». El prototipo las muestra siempre.
- Tope de 5000 productos por concepto (un candado por producto en una transacción; mensaje `concepto_muy_usado`) y de 200 tildados por vez, con aviso en pantalla.
- Carrera con un alta de escala concurrente con exactamente las unidades nuevas: cerrada con el disparador de restricción `producto_escalas_unidades_unicas_final` (revalida después de la clave foránea). No hay prueba de concurrencia en pgTAP: se prueba que el disparador exista con ese momento y esos eventos.
- Tras un conflicto `40001` el diálogo relee el catálogo.
- «Tildar todos» tilda los productos ya cargados, hasta 200 (el tope del servidor); para todos los demás está «Pasarlos todos al valor general».
- «Quedaría» de un producto sin tildar muestra lo que pasa de verdad: el campo que usaba el general toma el nuevo, el propio se conserva (el prototipo lo mostraba igual a «Hoy»).
- La maqueta dice «120 productos» de ejemplo: el conteo sale del servidor.
