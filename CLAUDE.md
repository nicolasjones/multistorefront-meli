# Instrucciones para Claude Code

Este repositorio usa GitHub Spec Kit. Antes de implementar una funcionalidad,
revisa `.specify/memory/constitution.md` y los artefactos de la funcionalidad en
`specs/`. No inventes requisitos de negocio: conviértelos primero en una spec.

## Comandos de validación

- `pnpm lint`
- `pnpm build`
- `pnpm infra:config`
- `pnpm test` (requiere `pnpm dev:supabase` corriendo para los tests de base de datos)

## Reglas del proyecto

- Mantén el frontend en `apps/web` y los procesos aislados en `workers/`.
- Toda modificación de base de datos debe ser una migración en `supabase/migrations`.
- Activa RLS en toda tabla expuesta y nunca uses la service-role key en el navegador.
- No guardes secretos en Git; actualiza únicamente los archivos `.env.example`.
- Conserva desarrollo local reproducible y despliegues independientes por producto.
- Nunca uses un Compose raíz: cada producto tiene su archivo en `infra/<producto>/compose.yaml`.
- Toda spec debe declarar su alcance de entrega: `refine`, `supabase`, `kestra`, `superset` y/o `workers`.
- Para desarrollo Docker usa los comandos `dev:<producto>`; para Refine fuera de Docker usa `dev:refine:host`.
- Los commits siempre llevan título claro y en castellano; lo mismo para nombres de rama y slugs de specs de Spec Kit.
- **DER en specs:** toda spec que crea, altera o referencia tablas lleva `## Modelo de datos (DER)` con **todas** las tablas del grafo afectado, una leyenda `| Tabla | Estado | Cambio |` (`nueva`/`alterada`/`existente`) y un `erDiagram` de Mermaid. Las columnas nuevas o alteradas se marcan con un comentario `"nueva: …"` / `"alterada: …"`; las existentes sin cambios no. Si no hay cambios de esquema, la sección dice "Sin cambios de esquema". Verificación: `pnpm der:check`.
- **El prototipo manda la UI.** Las pantallas viven en `design/pantallas/*.dc.html` y son la fuente de verdad visual: no se inventa ni se "mejora" lo visible. Antes de implementar UI, corré `pnpm prototipo:inventario` (checklist determinista de tablas, campos, botones, tabs y diálogos) y mapeá cada ítem a un criterio de aceptación o declaralo fuera de alcance en la sección `## Matriz pantalla↔criterios` del `spec.md`. El CI corre `pnpm prototipo:check` (falla si un `.dc.html` no tiene su `.inventory.json` al día) y `pnpm matriz:check` (una spec nueva con UI sin matriz = inválida). Para la revisión lado a lado: `pnpm --filter @platform/web pantallas:capturar`. Detalle en `docs/prototipos.md`. Incluí en el inventario los indicadores de empresa (selector, columna, filtro o textos como el de Clientes).
- **Empresa activa en pantallas y pop-ups.** Toda pantalla o diálogo que lea o escriba datos de empresa debe declarar en la spec cómo se comporta con la empresa activa (una empresa y, si el prototipo lo ofrece, «Todas mis empresas»): qué filtra, qué columnas muestra, qué pasa con la selección y con los diálogos abiertos al cambiarla. Al cambiar la empresa hay que invalidar y recargar **todas** las consultas de datos de la pantalla (no sólo permisos), reencuadrar paginación y descartar selecciones inválidas; un diálogo abierto se cierra con aviso o se reabre acotado, nunca guarda datos de la empresa anterior. Si la pantalla no es de empresa, escribí «Empresa activa: no aplica» y el motivo. Agregá la fila «Empresa activa» a `## Matriz pantalla↔criterios` (el CI falla si falta) y un test que cambie de empresa. Referencia: Clientes con la barra superior; se repitió en Productos, Servicios, Modelos y pop-ups (Principio VIII de la constitución).
- **Empresas/tiendas en la UI: un solo patrón.** Los filtros de empresa de una pantalla usan `FiltroEmpresa` (píldoras `ToggleButtonGroup`: «Todas las tiendas» + una por empresa), como Cuentas de cobro. La selección múltiple de empresas en formularios y diálogos usa `SelectorEmpresas` (casillas), como «Disponible en» de Cuentas de cobro. No se agregan `Chip`, `Select` ni listas propias para elegir empresas; si falta un caso, se extiende el componente compartido y se prueba. `pnpm ui:empresas:check` corre en CI y falla si reaparece una variante.
- **Listados: carga infinita con lazy loading, sin paginación.** Todo listado del panel (tablas y tarjetas) carga por tandas desde el servidor a medida que la persona llega al final (`IntersectionObserver`) y las suma a lo ya mostrado; no se agrega `TablePagination` ni páginas numeradas en pantallas nuevas, y los listados existentes se migran de forma gradual. Buscar, filtrar u ordenar reinicia la lista desde el principio; el contador total sigue visible; hay un «Cargar más» accesible por teclado como alternativa al scroll, y los estados de carga, error (con reintentar) y fin de lista usan los patrones compartidos. Una excepción (p. ej. totales por página o una exportación que depende de la página) se justifica en la spec y su plan.
- **Imágenes en listados: miniatura chica con zoom al pasar el mouse.** La miniatura no se agranda para no romper el ancho de la fila; la vista ampliada es la de `MiniaturaProducto` (popper flotante al pasar el mouse). No se crean miniaturas ni zooms propios por pantalla.
- Habilitar una capacidad o herramienta sin un caso de uso de negocio todavía (una extensión de Postgres, una imagen Docker) no necesita spec — la funcionalidad real que la use, sí.
- Lo que se entrega es código versionado en git. Evitá herramientas cuya licencia restrinja el uso comercial de lo que se opera como propio (por eso Kestra —Apache 2.0— en vez de n8n —Sustainable Use License—). Los dashboards de Superset se exportan a YAML y se commitean, nunca quedan solo en la UI.
- El CI corre por defecto en runners self-hosted (`infra/runner/`). Los jobs pesados (`application`, `web`, `e2e-tienda`, `database`) pasan a runners estándar de GitHub (`ubuntu-latest`, gratis porque el repo es público) con la variable de repo `CI_RUNS_ON_PESADO=["ubuntu-latest"]`: ver `docs/control-ci.md`. Si el repo pasara a privado, ese uso se cobra por minuto: volver a self-hosted borrando la variable.
- Toda spec nueva abre su Pull Request contra `main` al crear la rama, no al terminar — el PR no es revisión por pares (un solo agente opera el repo), es el gate de CI/Preview y el punto de reversión. El cierre es el merge de ese PR con merge commit (`--no-ff`), nunca squash ni rebase, para poder deshacer la spec completa con un único `git revert -m 1`; la rama no se borra al mergear hasta confirmar que el cierre quedó estable.
- `anon` solo ejecuta las RPC de acceso (`bloqueo_acceso_cliente`, `registrar_fallo_acceso`; `bloqueo_acceso_hasta` está cerrada a `anon` desde MSF-478, migración `20270606000000`): la migración `20261013120001` revoca el resto y un test pgTAP falla si otra función de `public` queda ejecutable por `anon`. Toda RPC de `public` que deba llamarse desde la app lleva `grant execute on function ... to authenticated` explícito y `revoke ... from public, anon` en su migración. Las tablas y secuencias nuevas de `public` nacen sin privilegios para `anon` (migración `20261013130000`). Ver `docs/acceso-ingreso.md`.
- Las migraciones de Supabase son aditivas o llevan su camino de reversión explícito documentado en la spec — no se destruye una columna o tabla en el mismo PR que la crea.
- `/speckit-implement` en specs con varias fases o historias de usuario se invoca fase por fase (o historia por historia), usando el filtro de tareas del propio comando, con `/clear` entre una fase y la siguiente — no la spec completa en una sola corrida. `tasks.md` ya trae un "Checkpoint" al final de cada fase para cortar ahí.
- No encadenes `/speckit-analyze` ni `/speckit-converge` de forma rutinaria después de cada implement: releen todos los artefactos completos en cada corrida. Solo cuando haya una sospecha concreta de gap, no como paso automático.
- Las notas de desvío que se agregan a `tasks.md` (lo que se apartó del plan) van cortas, con referencia al commit (`ver commit <hash>`) en vez de repetir el párrafo entero — esa razón ya vive en el mensaje de commit y no hace falta cargarla dos veces.
- **Regla absoluta: ninguna tarea de `tasks.md` queda `[ ]`.** Toda tarea se **hace** (con su evidencia) o se **cierra explícitamente** con `[x]` + nota `Desvío: <motivo>` y un **seguimiento trazado** (Tarea `seguimiento` en el tracker) cuando la deuda es real. **Cómo se verifica (MSF-914):** las marcas de una historia las escribe el orquestador en su side-car `specs/<slug>/tasks/<HISTORIA>.md` (no edita el `tasks.md`, que es la spec compartida); `pnpm tareas:consolidar` las vuelca al `tasks.md` y `pnpm tareas:check` —gate del CI— falla si queda una `[ ]` de una historia ya cerrada **o** si una tarea `[ ]` tiene una nota `Desvío:` (la deuda trazada se cierra como `[x]`, nunca se deja abierta). La deuda se traza; una tarea que no se puede hacer no se deja abierta.
- `docs/roadmap-template.md` es exploratorio y no se actualiza solo: al cerrar una spec (merge de su PR), actualizá ahí la fila o sección correspondiente (estado, link a la spec, mover de un horizonte a "Backlog entregado" si aplica) como parte del cierre. Es un paso manual con criterio, no una automatización — no armes un script o hook que lo reescriba solo.

- Esquemas (constitución, Principio VII): cada tabla nueva o alterada se ubica por su naturaleza — genérico/plataforma en `public`, dominio del producto en `dominio` — y se re-verifica en spec, plan, tareas, implementación y revisión de PR; nunca se asume un esquema por defecto.
- **Todo aviso nuevo llega a la campana con su destino (MSF-1141).** Un tipo nuevo de `tipos_aviso` declara `canal` (`cola_correo`, `correo_propio` o `solo_campana`), `seccion` y `destino_base` (ruta interna de la pantalla de su sección); se emite solo con `private.emitir_aviso` (correo) o `private.emitir_notificacion` (campana), nunca con un `insert` propio en `avisos_pendientes` (la única excepción es `private.avisar_alertas_inicio`, que mantiene los episodios de las alertas de Inicio). Lo hacen cumplir `tipos_aviso_regla.test.sql` y `apps/web/src/higieneAvisos.test.ts`. Ver `docs/notificaciones-en-panel.md`.
- Una pantalla de gestión de personas por producto: antes de crear una pantalla nueva, revisá si una existente (p. ej. Miembros) puede absorberla.

## Documentación obligatoria

Todo cambio de plataforma, worker, Kestra, Supabase, CI o tooling propio debe
incluir en el mismo cambio una actualización de `specs/`, `docs/`, `AGENTS.md`,
`CLAUDE.md` o la constitución. El workflow ejecuta `pnpm docs:check`; una
implementación sin documentación equivalente debe fallar.

**Capturas del manual (MSF-644).** Todo PR que cambia una pantalla del panel rehace las capturas del manual de
usuario que esa pantalla ilustra (`docs/producto/img/<página>/`) con `pnpm docs:capturas` (acepta el nombre de un spec,
p. ej. `pnpm docs:capturas 20-ventas`), o declara en la descripción del PR por qué no corresponde. Necesita el stack
local con el dataset demo; ver `docs/dataset-demo.md` y `docs/documentacion-cambios.md`.

- En `mkdocs.yml`, entrecomillá sólo la etiqueta del nav cuando lleve `:`
  (`- "Stock: lotes": producto/stock.md`), nunca la entrada entera
  (`- "Stock: lotes: producto/stock.md"`): MkDocs lee esta última como título y
  no como página. Los links del sitio deben resolver dentro de `docs/`, aunque
  el archivo exista en el repo. `scripts/docs-check.mjs` rechaza ambos casos;
  las páginas de `exclude_docs` no se revisan porque se leen en GitHub.

## Trampas conocidas del repo

Cada una fue un fallo real de CI (2026-11-15). Detalle de los checks en `docs/pruebas.md` («Checks de trampas conocidas»).

- Tabla nueva `dominio.<x>` sin `grant ... to service_role` en su migración: check `verificar-trampas-conocidas.mjs` (T1).
- `:'variable'` de psql dentro de `$$ ... $$` en un pgTAP (no se interpola; usar `format('%L', ...)`): check `verificar-trampas-conocidas.mjs` (T2).
- Nombre de `describe`/`it`/`test` con código `MSF-<n>`: cubierto por el guardián `apps/web/src/higieneReferenciasInternas.test.ts`.
- Tabla nueva con `organizacion_id` fuera de `conjuntos_exportacion_total()`/`exclusiones_exportacion_total()`: check `verificar-trampas-conocidas.mjs` (T4).
- Migración que redefine `private.conjuntos_exportacion_total()` y pierde filas de la versión vigente (dos ramas en paralelo se pisan): check `verificar-trampas-conocidas.mjs` (T6). Parte siempre de la última migración que la define (en `origin/dokploy`) y conserva toda su lista; si quitás una fila a propósito, declaralo con `-- exportacion-total: se quita <esquema>.<tabla> (motivo)`. Integración: al mergear cualquier rama que toque esa función, las demás pendientes deben rebasar su migración sobre la nueva versión (copiar la lista completa vigente y sumar solo sus filas, renumerando si hace falta) antes de su propio merge. `pnpm prepush` exige la rama rebasada/integrada con `origin/dokploy` (el check lee las migraciones del árbol local); en CI el checkout es el merge ref con `fetch-depth: 0`. Sin `origin/dokploy`, el check falla en CI y solo avisa en local.
- Pantalla en `apps/web/src/pages` con valores sueltos de estilo (`borderRadius` numérico, colores hex, `height`/`fontSize` fijos): `pnpm estilos:check` (`verificar-estilos-sueltos.mjs`) rompe el job `application`; `pnpm prepush` lo corre cuando el diff toca `apps/web/src/pages`. Radio aceptado: `(tema) => \`${tema.shape.borderRadius}px\``.
- E2E que escribe con la service key en una tabla sin grant a `service_role`: check `verificar-trampas-conocidas.mjs` (T5).
- `current_date` (UTC del CI) como fecha de ingreso/operación en un pgTAP: entre 00:00 y 03:00 UTC la app (que valida con la fecha de Buenos Aires) la rechaza como futura; usar `(now() at time zone 'America/Argentina/Buenos_Aires')::date`: check `verificar-trampas-conocidas.mjs` (T7: cubre `insert into reparaciones`, `update reparaciones set ingreso_en = …` y `crear_reparacion(… p_ingreso => …)`; recorre el SQL respetando literales `'…'`, comentarios y bloques `$$ … $$`).
- Migración con versión menor o igual a la máxima de `origin/dokploy`: check `verificar-migraciones.mjs --estricto`.
- Un tipo nuevo de evento de Actividad debe declararse en el seed de `registro_inalterable.test.sql` (y marcarse no sensible si corresponde): sin check, criterio humano.
- Pantalla nueva sin entrada de ayuda (`ayuda/contenidos/…`, `ayuda-cobertura`, `manual.test`) ni mapeo en `manualPorDestino.ts`: cubierto por tests de Vitest.
- `ALTER TABLE` en un test tras escrituras con claves diferibles falla con «pending trigger events»: usar `set constraints all immediate`; sin check, criterio humano.
- Los jobs E2E con sesión comparten el stack `ci-multistorefront-meli`: dos corridas manuales simultáneas se pisan; sin check, criterio humano.
- Título de commit de más de 100 caracteres: lo rechaza commitlint en CI; sin check local.
- Cada merge a `dokploy` deja conflictos en `docs/roadmap-template.md`, `package.json` y `docs/manifest.json` de los demás PR: resolver conservando ambos lados y regenerar con `pnpm docs:wiki:inventario` y `node scripts/docs-manifest.mjs`; sin check, criterio humano.
- Cada merge a `dokploy` sube la versión máxima de migraciones: todo PR en vuelo con migraciones por debajo de la máxima falla `verificar-migraciones --estricto`; antes de mergear, comparar con `origin/dokploy` y renumerar con `git mv` a una ventana libre (al 2026-11-15 la siguiente libre es `20270350…`); cada merge además deja conflicto en `docs/manifest.json` e `docs/_generated/inventory.*`: regenerar con `node scripts/docs-manifest.mjs` y `node scripts/docs-inventario.mjs`; un PR por vez y serializar; sin check, criterio humano.
- Ningún PR de código se mergea sin tres revisiones independientes (QA, código y seguridad, agentes `.claude/agents/revisor-*`) sobre el SHA final, y solo con `scripts/merge-con-revisiones.sh <N>` (exige los tres comentarios `REVISIÓN QA|CÓDIGO|SEGURIDAD · APROBADO · SHA: <sha12>`, `validacion` en verde, PR limpio y al día con `dokploy`, sin tareas `[ ]` y, en ramas `epic/MSF-N-…`, spec/plan/tasks). Flujo completo y skills `especificar-epica`, `desarrollar-epica` y `cambio-menor` en `docs/flujo-sdlc.md`.
- Docker publica puertos saltándose ufw (infra, no repo): sin check, criterio humano.

## Uso selectivo de skills

- Carga una skill solo si la tarea coincide con su descripción; el catálogo no es un checklist ni se carga completo. Las skills orientan el trabajo, pero no reemplazan estas instrucciones ni autorizan cambios fuera del pedido.
- Para una funcionalidad nueva, usa el flujo GitHub Spec Kit ya versionado (`speckit-*`). No reemplazarlo por una skill genérica de desarrollo guiado por especificación. `speckit-analyze` y `speckit-converge` se usan únicamente ante una sospecha concreta de inconsistencia, como indica la regla anterior.
- Para una idea aún exploratoria, usa el pipeline oficial `speckit-assess-*` y solo abre `speckit-specify` si la decisión es go. Para un comportamiento roto, usa `speckit-bug-assess` → `speckit-bug-fix` → `speckit-bug-test`; ninguna de las dos rutas es un paso automático para una funcionalidad normal.
- Para UI: `frontend-design` al construir o rediseñar pantallas; `web-design-guidelines` al revisar interfaz y experiencia; `user-research-analysis` al sintetizar entrevistas, encuestas o evidencia de usuarios; `accessibility-compliance` al implementar requisitos WCAG; y `accessibility-testing` al validar accesibilidad. Para rendimiento React, usa `vercel-react-best-practices`.
- Para Supabase, usa `supabase` y, cuando corresponda a consultas, esquemas o rendimiento de Postgres, `supabase-postgres-best-practices`.
- Usa `refine-frontend` para pantallas, rutas, recursos o configuración de Refine; `mui-refine` para theme y componentes Material UI; `kestra-orquestacion` para flows, despacho y operación de Kestra; y `superset-analitica` para dashboards, embebido y permisos analíticos de Superset.
- Para revisiones, usa solo la skill especializada que aplique: `code-review` (diff/PR), `authz-security` (autorización/RLS), `crypto-secrets` (secretos y criptografía), `ci-cd-security` (workflows), `infra-security` (IaC/Docker), `supply-chain-security` (dependencias), `skill-security` (skills de terceros) o `repo-security-posture` (postura integral).
- Usa `arquitectura-plataforma` para decisiones transversales entre productos, frontend, workers, Supabase y Kestra; y `eficiencia-contexto` para investigaciones, planes o revisiones amplias que puedan consumir contexto innecesariamente.
- Usa `pruebas-plataforma` al crear, revisar o ejecutar pruebas. Para una suite Playwright E2E, tests inestables o su CI, carga además `playwright-best-practices`; no actives ninguna de las dos para una modificación documental.
- **Skills de ECC curadas (instaladas en el nodo de ejecución, `~/.claude/skills`)**: `tdd-workflow` (TDD estricto), `api-design` (contratos de API), `database-migrations` (migraciones Postgres/Supabase), `react-patterns` (patrones de React), `security-review` (checklist de seguridad) y `docker-patterns` (Docker de infraestructura). Carga la que corresponda a la tarea; no son un checklist.
- **Subagentes de ECC (instalados en el nodo de ejecución, `~/.claude/agents`)**: `code-reviewer`, `security-reviewer` y `architect`. Cuando la tarea sea una revisión de código o un diseño transversal, delegá en el subagente que corresponda en vez de improvisar el criterio; el resto del análisis hacelo vos.

## graphify

This project has a knowledge graph at graphify-out/ with god nodes, community structure, and cross-file relationships.

When the user types `/graphify`, use the installed graphify skill or instructions before doing anything else.

Rules:
- For codebase questions, first run `graphify query "<question>"` when graphify-out/graph.json exists. Use `graphify path "<A>" "<B>"` for relationships and `graphify explain "<concept>"` for focused concepts. These return a scoped subgraph, usually much smaller than GRAPH_REPORT.md or raw grep output.
- Dirty graphify-out/ files are expected after hooks or incremental updates; dirty graph files are not a reason to skip graphify. Only skip graphify if the task is about stale or incorrect graph output, or the user explicitly says not to use it.
- If graphify-out/wiki/index.md exists, use it for broad navigation instead of raw source browsing.
- Read graphify-out/GRAPH_REPORT.md only for broad architecture review or when query/path/explain do not surface enough context.
- After modifying code, run `graphify update .` to keep the graph current (AST-only, no API cost).
- Run `pnpm grafo:init` once per clone/worktree to generate the graph locally (extraction + clustering + the post-commit hook); it costs no tokens and nothing under `graphify-out/` is ever committed.
