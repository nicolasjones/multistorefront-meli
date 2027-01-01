# Marcas de F-PRE-29 (vista «Descuentos por cantidad»)

Historia MSF-1136, su propio PR (una historia, un PR). Las marcas viven acá (MSF-914): `tasks.md` no se toca en este PR y se consolida en el cierre.

- [x] T022 pgTAP `supabase/tests/database/escalas_listado.test.sql` (31 aserciones, escrito antes de la migración; no hay Docker en el nodo: se ejecuta en el job `database` del CI): una fila por producto, orden sin distinguir mayúsculas, valores propios, filtro, buscador (nombre, código, sin comodines) combinado con el filtro, cursor, tope de `p_limite`, conteos, `lectura`, sin organización, `anon`, aislamiento entre organizaciones, sin costo ni margen, `security definer` con `search_path` vacío e índice.
- [x] T023 Migración `20270703000100_escalas_listado.sql`: `listar_escalas_productos`, `contar_escalas_productos` e índice parcial `producto_escalas_propias_idx`. Evidencia: pgTAP en el CI. Límite declarado: no se midió `EXPLAIN` con ~50.000 productos (no hay base local en el nodo); el listado usa el índice `productos_org_nombre_idx` y el filtro un `exists` sobre el índice parcial. Queda como seguimiento medirlo en dev.
- [x] T024 Vista `VistaDescuentosPorCantidad` (cuarta vista del selector de `pages/productos/list.tsx`, independiente de Stock), `hooks/useEscalasListado.ts`, `lib/escalasListado.ts`, ventana de edición que reutiliza `listar_escalas_producto`/`guardar_escalas_producto`. Vitest de la vista (casillas propio/general/sin escala, «Cargar más», error con reintentar, ventana: guardar, quitar, validación, 40001, solo lectura, «Ver ficha», buscador con espera y filtro hacia el hook) y del hook (cursor, reinicio al buscar/filtrar, tanda corta, error de «más», última petición gana, conteo independiente). Guardar actualiza la fila en su lugar sin reiniciar la lista.
- [x] T025 Fila «Empresa activa: no aplica» (ya en la matriz de `spec.md`) y Vitest que cambia la empresa activa (barra que la lee) con la vista y la ventana abiertas: no cierra, no recarga, conserva lo escrito y los hooks siguen pidiendo lo mismo; el test de `lib` fija que la RPC no recibe empresa.
- [x] T026 E2E `apps/web/e2e/descuentos-por-cantidad.e2e.ts`: vista → casilla → valores propios → filtro → venta de 5 u. a $ 800. No se corrió acá (sin stack local); corre en el job `e2e-tienda`/E2E del CI. Desvío: el cambio del general con aviso queda cubierto por F-PRE-28 (pgTAP y Vitest), no se repite en el E2E.
- [x] T027 Guards de la fase: ver el comentario del PR.

Límites declarados:
- Las columnas son los conceptos del catálogo (50 a lo sumo por organización en la práctica); no se pagina por columnas.
- El listado no filtra por empresa ni por estado activo del producto: muestra todo el catálogo de la organización, como el prototipo.
