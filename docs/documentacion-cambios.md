---
owner: tecnico
sources:
  - scripts/verificar-documentacion-cambios.mjs
  - scripts/verificar-documentacion-cambios.test.mjs
  - scripts/docs-capturas-manual.mjs
  - scripts/docs-capturas-manual.test.mjs
  - scripts/verificar-manual-fuentes.mjs
  - scripts/verificar-divergencia-main.mjs
  - scripts/docs-correspondencia.mjs
  - scripts/docs-correspondencia.test.mjs
  - scripts/docs-lineas.mjs
  - scripts/docs-regex-barrido.test.mjs
  - scripts/docs-yaml.mjs
  - scripts/docs-check.mjs
  - scripts/docs-drift.mjs
  - scripts/docs-enlaces.mjs
  - scripts/docs-inventario.mjs
  - scripts/docs-manifest.mjs
  - .github/workflows/docs.yml
  - .github/workflows/validate.yml
  - apps/web/playwright.capturas.config.ts
revisada: 2026-11-29
---

# Documentación obligatoria de cambios

La documentación es parte del contrato de cada cambio. Cualquier modificación
en `apps/`, `workers/`, `supabase/`, `infra/`, `scripts/`, `packages/` o
`.github/` debe actualizar en el mismo cambio una spec, una guía en `docs/`,
`AGENTS.md`, `CLAUDE.md` o la constitución. En una corrección de bug cuenta también
el registro del flujo oficial en `.specify/bugs/<slug>/` (`assessment.md`,
`fix.md`, `test.md`) y la constitución en `.specify/memory/`; el resto de `.specify/`
(plantillas, scripts, extensiones) no cuenta como documentación.

El control `pnpm docs:check` compara la rama con su base Git y falla si detecta
código o infraestructura sin una actualización documental. En un pull request
el workflow obtiene el historial completo y usa `GITHUB_BASE_REF`; en local se
puede indicar otra base con `DOCUMENTATION_CHECK_BASE`. En `validate.yml` corre en el job `chequeos`
(`pnpm docs:check` y `pnpm test:docs:check`, que prueba el verificador, las trampas conocidas y el YAML del front matter).

La documentación debe registrar la decisión, el contrato afectado, los riesgos,
la validación ejecutada y cualquier limitación pendiente. Los archivos generados
(por ejemplo `docs/schema.html`) no reemplazan la documentación fuente.

## Correspondencia código-doc (MSF-688, MSF-869): estricta en los PR

La regla de arriba se satisface con **cualquier** doc, aunque no tenga relación con el cambio (se elude tocando uno
cualquiera: MSF-688). Por eso `verificar-documentacion-cambios.mjs` hace una segunda verificación, por correspondencia,
que **reutiliza el mapa que ya existe**: el `sources:` del front matter de cada `docs/**/*.md` (el mismo que consumen
`docs-manifest.mjs` y `docs-drift.mjs`; no hay otro mapa que mantener). La lógica pura está en
`scripts/docs-correspondencia.mjs`.

- Para cada archivo cambiado de `apps|workers|supabase|infra|scripts|packages|.github` que figure en el `sources:` de uno o más
  docs (por ruta exacta o dentro de una carpeta listada), esos docs deberían cambiar también. Si ninguno de ellos cambió, el
  archivo se reporta.
- **No generan aviso:** archivos que no están en ningún `sources:`; tests (`*.test.*`, `*.spec.*`, `tests/`, `e2e/`, `fixtures/`),
  snapshots, lockfiles, `*.md`, `.env.example` y `supabase/migrations/` (las cubre `verificar-migraciones`); fuentes que abarcan un
  área entera (`infra/kestra`, `.github/workflows`, una raíz de un solo segmento), porque no identifican un doc concreto; y docs con más de 40 fuentes.
- **Modo aviso (por defecto, local y fuera de un PR):** emite una anotación `::warning file=<doc>::` por doc (agrupa sus archivos) y una
  lista legible por doc en la salida, y **sale con 0**. El control heredado (código relevante sin ningún doc → exit 1) queda idéntico.
- **Modo estricto (activo en el CI de todo PR):** `DOCUMENTACION_CORRESPONDENCIA_ESTRICTA=1 node scripts/verificar-documentacion-cambios.mjs`
  (o `--estricto`) convierte los avisos en `::error` y sale con 1. Desde el lote 96 el job `chequeos` de `validate.yml` lo activa en
  `pull_request` (`github.event_name == 'pull_request'`); en `push`, `workflow_dispatch` y `merge_group` sigue en aviso porque no hay un
  diff de PR que juzgar. Localmente se prueba con `DOCUMENTACION_CORRESPONDENCIA_ESTRICTA=1 pnpm docs:check`.
- **Borrar o renombrar un doc no es documentar (lote 104, afinado en el lote 112).** Antes, `git rm docs/x.md` o `git mv` figuraban en el diff y
  satisfacían la regla heredada y la correspondencia. Ahora solo cuentan los docs con contenido nuevo. **Límite escrito:** un renombre con un
  solo carácter cambiado (R99) ya cuenta como doc tocado; solo el renombre idéntico (R100) se descarta, y juzgar si la edición es sustantiva
  le toca a quien revisa el PR. Excepción, la remoción de una funcionalidad: (1) el doc borrado declaraba en su `sources:` de la base código que el
  cambio también borra; el doc cuenta con las mismas reglas que la correspondencia (más de 40 fuentes no sirve y las fuentes amplias, como
  `scripts` o `infra/kestra`, no cubren nada); y (2) entre el código NO trivial cambiado (sin tests, fixtures, `.md`, migraciones) hay al menos
  tantos borrados como editados. Un borrado + una edición (50 %) pasa; borrar tests de relleno y editar código real no. Bordes que quedan a
  propósito: se puede borrar un archivo real chico que el doc declaraba y editar tantos como se borraron sin documentarlos (editar más archivos que los borrados sí falla; la correspondencia estricta sigue
  exigiendo el doc de lo editado si otro doc lo declara). Límite: solo `docs/*.md` con `sources:` (leídos en el merge-base); borrar una spec no cuenta.
  Por qué no corre en `merge_group`: ver `docs/control-ci.md`.
- **Excepción auditable (`Docs-no-aplica`):** un cambio de código que de verdad no altera nada documentable (renombre interno, formato, una
  dependencia) lo declara con una línea `Docs-no-aplica: <motivo de 15 caracteres o más>` en el mensaje de CUALQUIER commit del PR (se mira
  `git log <base>..HEAD`). En estricto, con esa línea las anotaciones bajan a `::warning` y la salida nombra el motivo; sin ella, o con un
  motivo corto, falla. La marca va al principio de la línea y con esa capitalización. El motivo se filtra contra lo degenerado (3 palabras de 2+ letras y más de una letra distinta; `aaaaaaaaaaaaaaa` no vale), pero no se juzga su contenido (las palabras se separan por cualquier blanco y cuenta toda letra Unicode, también CJK): **quien revisa el PR debe cuestionar el motivo**; un motivo vago es un hallazgo. **No** salta el control heredado (código sin ningún
  doc) ni el aviso de `sources:`: solo evita el exit 1 de la correspondencia, y queda en el historial para que lo revise quien aprueba.
- **Cómo se llegó a un estricto razonable (lote 96).** Medido sobre los últimos 40 merges de `dokploy`: con la regla original fallaban
  14 (35 %); ruido estructural eliminado: los `*.md` (son documentación: `CONTRATO.md` no exige otro doc), los `.env.example` y la fuente
  `infra/kestra` entera (90 archivos de un solo doc: el flow concreto ya figura en el `sources:` de su propio doc). Quedan 12 de 40
  (30 %), todos con un doc propio que de verdad no se tocó (p. ej. `apps/web/src/lib/superadmin.ts` sin tocar `docs/tecnico/auditoria-y-soporte.md`):
  eso es lo que la regla busca, y la salida indica el doc exacto. Los PR de lote ya traen su doc por la regla «documentá en el mismo cambio».
- **Formatos de `sources:` aceptados:** lista en bloque, array en línea (`sources: [a, b]`), escalar (`sources: ruta`), `[]`,
  CRLF, comillas y comentarios finales (`- ruta # nota`). Produce el mismo mapa que `docs-manifest.mjs` para los 313 docs con fuentes.
- **Escape de anotaciones:** los nombres de archivo y de doc vienen del PR, así que se escapan como `@actions/core` (mensaje:
  `%`, CR, LF; propiedad `file=`: además `:` y `,`), y las listas legibles salen como `- nombre` en una sola línea y con los `::`
  neutralizados. Un archivo llamado `q%0A::add-mask::x.mjs` no puede inyectar comandos del runner.
- **Tolerancia a errores:** un `docs/*.md` ilegible, un symlink roto o una carpeta `*.md` se omiten; cualquier excepción dentro de
  la verificación por correspondencia emite `::warning ::no se pudo verificar la correspondencia: …` y sale con 0 (en modo estricto,
  `::error` y 1). El guard heredado corre antes y no depende de esto.
- **Rutas con caracteres no ASCII o especiales:** el diff se lee con `git -c core.quotepath=off diff --name-only -z` y se divide por
  `\0`, así `ñ`, espacios, comillas y saltos de línea llegan exactos (antes git los devolvía entre comillas con escapes octales y
  se descartaban sin aviso). Al imprimirlos pasan por el escape de anotaciones y `lineaLista`.
- **Protección contra ReDoS (tiempo lineal medido):** claves (`sources:`), ítems (`- x`) y comentarios (` # nota`) de `sources:` y
  del nav se parsean a mano, con un índice y sin regex que solapen `\s*` con `.*`/`.+`, en `scripts/docs-lineas.mjs`
  (`claveYValor`, `itemDeLista`, `itemDeListaConEspacio`, `sinComentario`). Esas regex eran cuadráticas porque `.` no casa con
  `\n`, `\r`, U+2028 ni U+2029 pero `\s` sí: con 200 000 blancos y un terminador en el medio de la línea el motor probaba todas las
  particiones (decenas de segundos). El helper lo usan `docs-manifest.mjs` (front matter), `docs-correspondencia.mjs`,
  `docs-yaml.mjs` y `docs-check.mjs` (nav). Las barras finales se quitan con un bucle. Las regex que quedan (rutas de código,
  `^---\n([\s\S]*?)\n---`, `^\[(.*)\]$`, bordes de comillas, escapes de un carácter) hacen un solo recorrido sin retroceso útil.
  No se afirma por inspección: `scripts/docs-regex-barrido.test.mjs` **enumera** con `readdirSync` todos los `scripts/docs-*.mjs`
  (sin tests) más `verificar-documentacion-cambios.mjs`, sin lista fija, así que un script nuevo entra solo. Extrae sus regex
  literales (ignora la línea `#!`) y las ejecuta con 100 000 caracteres hostiles: espacio, tab, NBSP, `-`, `#`, `:`, `x`, `\r`,
  U+2028, U+2029, U+0085, comillas, `[`, `,`, `/`, y también dígitos, letras, `.`, `_`, `=`, `<`, `>` y mezclas alfanuméricas
  (sin ellos no se detectan regex exponenciales como `^(\d+)+$` o `^(a|aa)+$`), combinados como prefijo + repetición +
  terminador (también en el medio) + cola (la cola vacía importa). Además importa los scripts que exportan funciones y llama a cada
  función exportada con las mismas entradas y los mismos prefijos. Cada regex o función corre en un `worker_thread` con
  vigilancia: si no hay progreso en 4 s (regex catastrófica) el worker se termina y el test falla en segundos
  **nombrando archivo:línea**; si una ejecución tarda más de 1 s (se repite 3 veces y vale el mínimo, para absorber el ruido de un
  host cargado) también falla. Una regex sin cuantificadores `*`, `+` ni `{}`, sin `?` y sin alternancia `|` hace trabajo
  proporcional a la entrada y se mide con una batería reducida; `?` repetido (`x?x?…x?xx…x`) y la alternancia sí pueden explotar,
  así que van a la batería completa (probado con `x?`×28 + `x`×28). La clasificación es conservadora: un `+` dentro de una clase
  `[+]` también cuenta como cuantificador, lo que solo manda esa regex a la batería completa. Se imprime la tabla de máximos: el
  máximo observado fue ~0,9 s en un host cargado con 4 workers en paralelo (233 ms en serie) y el tope es 1 s. El test completo
  tarda entre ~60 y ~80 s según la carga del host.
  - **Qué cubre y qué no:** `docs-drift.mjs` no tiene regex (de él solo se cubre la enumeración). `docs-drift.mjs`,
    `docs-inventario.mjs`, `docs-manifest.mjs` y `verificar-documentacion-cambios.mjs` no exportan nada y corren al importarse:
    no se importan (lista `NO_IMPORTAR` del test) y se miden solo por sus regex literales; el manifest además tiene su test de
    proceso en `docs-manifest.test.mjs`.
  - **Defensa: clasificación explícita de cada script.** Todo `scripts/docs-*.mjs` que no sea un test, más
    `verificar-documentacion-cambios.mjs`, debe estar en `IMPORTABLES` (`docs-check`, `docs-correspondencia`, `docs-enlaces`,
    `docs-lineas`, `docs-yaml`: exportan funciones puras) o en `NO_IMPORTAR` (`docs-drift`, `docs-inventario`, `docs-manifest`,
    `verificar-documentacion-cambios`: corren al importarse o no exportan nada). Si un archivo no está en ninguna de las dos, el
    test falla con un mensaje accionable («agregalo a IMPORTABLES si exporta funciones puras sin efectos al importarse, o a
    NO_IMPORTAR si corre al importarse o no exporta») y ese archivo no se importa: un script nuevo (con cualquier sintaxis de export,
    o ninguna) exige una decisión humana en un cambio revisado. El test hace `import()` solo de los archivos de `IMPORTABLES`, nunca
    de los de `NO_IMPORTAR` ni de archivos no clasificados; para los de `NO_IMPORTAR` sigue valiendo el barrido de sus regex
    literales, por texto.
  - **Alcance: lo que el test NO garantiza.** El propio test importa **estáticamente** `docs-correspondencia`, `docs-check` y
    `docs-yaml`, y todo lo que los `IMPORTABLES` importan se carga y **se ejecuta** igual, al cargar el test y antes de cualquier
    comprobación, como cualquier otro código del PR que corre en la CI (el job corre en `pull_request`, sin secretos y sin
    `pull_request_target`). Por eso agregar un efecto a un script listado, o a algo que importe, es un cambio de código que se revisa
    en el diff como cualquier otro, y el test no lo detecta. No hay detección automática de efectos, de imports ni de `export`: un
    análisis estático de JavaScript dentro de un test se descartó porque siempre es evadible. Convención, que es una regla de
    revisión: **un `docs-*.mjs` en `IMPORTABLES` (y lo que importe) no debe tener efectos al importarse** (proteger su main con un
    guard `import.meta.url`).
  - Los tests con archivos temporales del barrido (`leerMapaDocs`, `paginasNav`, `erroresYaml`, `erroresFrontMatter`) repiten la
    medición hasta 3 veces y valen el mínimo, igual que los workers. Los tests de ReDoS de `docs-manifest`, `docs-check`, `docs-yaml` y
    `docs-correspondencia` miden una sola vez con un tope de 5 s (no de 1 s): en un host cargado una sola muestra puede pasar de 1 s sin
    que haya un problema, y una regex cuadrática con 200 000 caracteres tarda decenas de segundos.
  - Mutaciones comprobadas: `^(\d+)+$`, `^(a|aa)+$` y `x?`×28 + `x`×28 hacen fallar el test por tiempo, como literal y las dos
    primeras también como función; `new RegExp('^\\s*-\\s*(.+)$')` en una función exportada y un script nuevo no
    clasificado (con `export{x}`, `export*from`, `export<TAB>function`, BOM o sin export) lo hace fallar sin importarse; volver a cada regex vieja corregida también. Un ítem vacío se descarta
    (antes el manifest podía registrar `''`, que apuntaría a toda la raíz).
- **Tasa de ruido medida (2026-11-25)**, contra los 30 últimos PRs mergeados a `dokploy` (diff `padre1...padre2` de cada merge de
  primer padre): 7 de 30 PRs (23 %) habrían tenido avisos; de 124 archivos relevantes cambiados, 53 (43 %) tenían doc
  correspondiente sin tocar. Dos PRs grandes concentran la mayoría (25 y 5 avisos en `infra/kestra` y workers); el resto trae 3 a
  7. Sin el afinado de fuentes amplias eran 57 archivos y los avisos caían en el runbook `supabase-caido` (que declara `infra`
  y `.github/workflows` enteros). Por eso conviene mantener el modo aviso hasta revisar qué avisos son legítimos.

## Dueños (`owner`) y fuentes (`sources`) de cada página

Cada página de `docs/` declara en su front matter un `owner` y una lista `sources`
(`pnpm docs:wiki:check` falla si falta alguno; `sources: []` es válido solo para páginas
estáticas, como un índice). El validador acepta cualquier texto no vacío como `owner`; la
convención vigente usa cinco valores, según **quién responde por la exactitud de la página**:

| `owner` | Qué páginas |
|---|---|
| `producto` | Guías de uso y funcionales para quien opera el panel (`docs/producto/`, el índice `docs/README.md`, `guia-funcional.md`, `ayuda-en-panel.md`). |
| `tecnico` | Referencia de ingeniería de una funcionalidad: modelo de datos, RPC, RLS, migraciones, decisiones (`docs/tecnico/` y las guías planas `docs/<tema>.md`). Es el valor por defecto. |
| `plataforma` | CI, guardas de migraciones, pruebas, adopción de plantillas, revisiones de seguridad y acceso de soporte auditado. |
| `operacion` | Runbooks y procedimientos de operación: copias y restauración, simulacro, operar y entregar el sistema, pasos manuales en VPS2, monitoreo. |
| `datos` | Analítica y reportes (Superset, tableros y reportes de ventas, inventario, servicio y rentabilidad). |

Las fuentes (`sources`) son rutas que **existen** en el repo y que la propia página cita o
documenta: primero las carpetas `specs/<épica>` mencionadas en el texto, después `infra/`,
`workers/`, `scripts/`, `apps/`, `design/` y, por último, las migraciones o pruebas SQL que la
página nombra. Se usa la ruta más específica (no `specs` entero) para que el *drift* avise solo
cuando cambia algo que la página realmente documenta. Una página sin fuente verificable se
declara estática (`sources: []`); no se inventan fuentes.

Las guías planas `docs/<tema>.md` que tienen una versión reorganizada en `docs/tecnico/<tema>.md`
o `docs/producto/<tema>.md` no se borran: llevan un aviso cruzado con enlaces en ambos sentidos y
figuran en la sección «Guías de referencia» del menú, porque conservan detalle (contratos, RPC,
migraciones) que las versiones reorganizadas no siempre repiten. Los enlaces a `specs/` desde
`docs/` se escriben como ruta entre comillas invertidas, no como enlace Markdown, porque el sitio
solo publica `docs/` (`mkdocs build --strict` aborta con enlaces que salen del árbol). Las anclas
`#...` de MkDocs van sin tildes (`#reversion`, no `#reversión`).

## Control del wiki en `dokploy` y en el Release

`docs.yml` corre solo en PR hacia `main` y en push a `main`. Muchas páginas declaran como fuente un
directorio entero (`specs`, `supabase/migrations`, `apps/web/src`), así que el control de drift
(`node scripts/docs-drift.mjs`) salta con cualquier PR a `dokploy`. Antes del Release (MSF-858): revisar
las páginas que lista el drift y regenerar con `node scripts/docs-inventario.mjs && node scripts/docs-manifest.mjs`
en el PR `dokploy` → `main`. Acotar las fuentes de cada página a su spec o archivo concreto permitiría
volver a correr el control en cada PR.

## Campos del manifest (`docs/manifest.json`) y qué hacer cuando cambia una fuente

Cada página del manifest lleva `pageHash` (el texto de la página), `sourceHash` (las fuentes que la
página declara), `sourceAt` (el commit propio contra el que se calculó ese `sourceHash`) y `commit` (el
commit propio de la página). `sourceAt` y `commit` se calculan con `git log -1 --no-merges`: nunca HEAD,
porque en el CI HEAD es el merge efímero del PR (MSF-950).

- **Si cambia una fuente de una página**, esa página queda vieja (el drift la lista) y hay que
  actualizarla y regenerar el manifest: `node scripts/docs-inventario.mjs && node scripts/docs-manifest.mjs`.
- **`commit` nunca queda vacío** (MSF-895): si el manifest previo no lo traía, se completa con `sourceAt`
  y, si la página no declara fuentes, con el último commit propio de la página. Con eso, en toda página
  con fuentes se cumple `sourceAt == commit` y el drift puede mostrar el commit real en vez de «última: ?».
- **El manifest se regenera después del commit** de los archivos que toca: `sourceAt` es el commit de la
  página, así que regenerarlo antes de commitear dejaría el manifest apuntando al commit anterior.

## Capturas del manual: regla de proceso y estado (MSF-644, MSF-877)

**Regla (MSF-644).** Todo PR que cambia una pantalla rehace las capturas del manual de usuario que esa pantalla
ilustra. El comando es `pnpm docs:capturas` (raíz; delega en `pnpm --filter @platform/web docs:capturas`, que corre
`playwright test -c playwright.capturas.config.ts`, definido en `apps/web/package.json`). Para un solo spec:
`pnpm docs:capturas 20-ventas`. Los specs están en `apps/web/e2e/capturas/` (`10-primeros-pasos`, `20-ventas`,
`30-stock`, `40-catalogo-tiendas`, `50-service-consultas`, `pantallas`) y escriben en `docs/producto/img/<página>/`
(variable `CAPTURAS_DESTINO` para cambiar el destino). Si el PR no puede rehacerlas (p. ej. no hay stack), lo declara en
su descripción y la página queda anotada como pendiente de recaptura.

**Aviso automático (MSF-644).** `verificar-documentacion-cambios.mjs` (`scripts/docs-capturas-manual.mjs`) avisa en el CI cuando el
diff cambia un `.tsx` de `apps/web/src/pages/` y no cambia ninguna imagen (`png`, `jpg`, `jpeg` o `webp`, sin distinguir mayúsculas) de
`docs/producto/img/`.

- **Qué no cuenta como pantalla:** un archivo `.test.*`, `.spec.*` o `.stories.*`, ni los de una carpeta `__tests__/`,
  `__snapshots__/`, `test/`, `tests/` o `e2e/`. Los nombres de pantalla o de imagen con saltos de línea se reconocen igual (ambas regex usan el flag `s`).
- **Borrados:** se ignoran (`--diff-filter=d`): quitar una pantalla no pide capturas y quitar una imagen no cuenta como rehacerla.
  Si ese segundo `git diff` fallara, el script avisa con `::warning` y vuelve a la lista completa, que sí cuenta los borrados.
- **Severidad:** es solo un aviso (`::warning`), porque el script no ve la descripción del PR, que es donde se declara que no
  corresponde rehacer las capturas. Pasa a error con `CAPTURAS_MANUAL_ESTRICTO=1` o `--capturas-estricto`.

**Limitación medida.** No distingue una pantalla de un componente auxiliar que vive en `pages/` (eso exigiría analizar código), ni sabe
qué captura corresponde a qué pantalla. Sobre los últimos 80 merges de `dokploy` (medido el 2026-11-26) el aviso habría saltado en 22
(27 %), todos sin imágenes nuevas; no se separó cuántos eran componentes auxiliares y cuántos pantallas sin recaptura.

**Requisitos.** Stack local de Supabase con el dataset demo (`pnpm demo:dataset -- --reset`, ver `dataset-demo.md`) y la
web servida (`E2E_BASE_URL`) o el build para `vite preview`; variables `SUPABASE_URL` y `SUPABASE_ANON_KEY`. Las
capturas son de solo lectura (no confirman formularios). No corren con `pnpm test:e2e` ni en el CI público (config
aparte a propósito, `apps/web/playwright.capturas.config.ts`).

**Estado (MSF-877, 2026-11-17).** El repo tiene 262 imágenes versionadas bajo `docs/producto/img/`, en 44 carpetas.
La guía de uso es [Capturas del manual de usuario](capturas-documentacion.md). Esta revisión de documentación **no regeneró imágenes**, porque hacerlo exige levantar el stack con el dataset demo.
Las capturas de pantallas cambiadas hoy (Productos con Margen, Empresas, Migración de datos con pestañas, Actividad,
Importaciones) quedan pendientes de recaptura con el comando de arriba.

**Actualización (2026-11-26, MSF-877, MSF-570, MSF-643).** Los hijos de MSF-877 quedaron así: MSF-646 (comando, dataset demo
y specs) está entregado (`pnpm docs:capturas`, `pnpm demo:dataset`, `apps/web/e2e/capturas/`, `dataset-demo.md`); MSF-643:
las páginas del manual declaran `sources` salvo `glosario.md`, que es de términos y queda estática a propósito
(`README`, `capacidades` y `ventas-cierre-caja` ahora enlazan sus fuentes); MSF-862 (wiki reconciliado) lo entregó
c7860a7c y hoy `docs-check` pasa; MSF-570: el spec `40-catalogo-tiendas` suma la captura de «Rentabilidad · Comparativo» a 320,
768 y 1440 px (`09-comparativo-<ancho>.png`), **generadas en el lote 124** (build local de la rama contra el Supabase DEV con el dataset demo; quedan para la
revisión visual lado a lado con el sistema de diseño en STG. MSF-644 se trata en el PR #1226. Además, el comentario de
`playwright.capturas.config.ts` remite a `docs/capturas-documentacion.md`, que ahora existe.

Pendientes por el lote 94 (2026-11-26, MSF-595 y MSF-611): `docs/producto/img/consultas/` (filtro y selector de estados configurados, aclaración de «Nuevas») y las capturas del listado de productos (chip «Stock bajo», sin «Sin vincular a ML»).

Lote 105 (2026-11-29, MSF-944 historia 2, decisiones delegadas de MSF-616, MSF-619, MSF-611 y MSF-720): nueva sección «Supresión a pedido del titular» en `docs/consultas.md` (con su resumen en `docs/tecnico/consultas.md`, `docs/producto/consultas.md` y `docs/tienda-compra-y-cuentas.md`), decisiones delegadas en `docs/decisiones-2026-11-17.md` y `docs/sistema-de-diseno.md`; el prototipo `Productos` ya no dibuja el chip «Sin vincular a ML». Sin capturas nuevas (no hay pantalla nueva).

Lote 117 (2026-11-29, MSF-944 historia 3 y MSF-665): nueva sección «Retención de la nota de los presupuestos de la tienda» en `docs/consultas.md` (con el índice parcial y el borde estricto de 24 meses), el evento nuevo en `docs/actividad.md` y `docs/producto/actividad.md` (con su resumen en `docs/tecnico/consultas.md`, `docs/producto/consultas.md` y `docs/tienda-compra-y-cuentas.md`) y cuatro filas de la tabla de cobertura de `docs/e2e-app.md` (ingreso y cierre de sesión, matriz de permisos, Empresas y Catálogo). Sin capturas nuevas (no hay pantalla nueva).

## Vínculo manual de usuario ↔ pantallas y gate de integración a `main` (lote 107: MSF-643, MSF-877, MSF-590, MSF-858)

- **Guarda `node scripts/verificar-manual-fuentes.mjs`** (también `pnpm manual:fuentes`; corre dentro de `pnpm docs:check` en `validate.yml`, y su test en `pnpm test:docs:check`). Falla si una página de `docs/producto/` (salvo `README.md` y `glosario.md`, estáticas) no declara `owner`, tiene `sources` vacío, cita una fuente inexistente o una raíz amplia (`specs`, `apps/web/src`, `supabase/migrations`), o no tiene ninguna fuente bajo `apps/web/src/` (la pantalla). Una página sin pantalla en esta rama lo declara con `sin_pantalla: <motivo>` en el front matter (hoy: `operacion-copias-y-documentacion`, que no tiene pantallas, y `ventas-cierre-caja`, cuyo código solo existe en `epic/MSF-193-ventas-mejoras`; esta última lleva además un aviso visible para quien lee el manual). La segunda mitad es de no retroceso: toda carpeta de `apps/web/src/pages` debe estar cubierta por una página o figurar con motivo en `scripts/manual-pantallas-exentas.txt` (11 entradas hoy, sin página de manual todavía).
- **MSF-643 (total):** `catalogo-productividad.md` tenía `sources: [specs]` (todo el repo); ahora cita su spec y los componentes de Productos. Las 73 páginas del manual con pantalla quedan vinculadas (más `README` y `glosario`, estáticas a propósito) y la guarda impide volver atrás.
- **Estado de MSF-877 (PARCIAL), por hijo:** MSF-643 total (esta guarda). MSF-646 total y verificado en el repo: existen `pnpm docs:capturas`, `pnpm demo:dataset`, `apps/web/e2e/capturas/*.capturas.ts`, `apps/web/playwright.capturas.config.ts` y `docs/dataset-demo.md`. MSF-644 cubierto por la regla de proceso de `CLAUDE.md` y el aviso de `verificar-documentacion-cambios.mjs` (PR #1226, no de este lote). MSF-862 **parcial**: hoy `docs-check` pasa y `mkdocs build --strict` construye sin errores (solo avisos informativos de enlaces a páginas excluidas y tres anclas), pero siguen las páginas con deriva de `docs-drift` (se contrastan una por una con el código en el PR a `main`, no se pueden «arreglar» sin criterio de quién es dueño de qué: decisión de Nicolás). MSF-570 **parcial**: spec, viewport y guía listos, imágenes sin generar.
- **MSF-570 (parcial):** `pnpm pantallas:capturar` acepta `PANTALLAS_VIEWPORTS=320,768,1440` (archivos con sufijo `-<ancho>`). Las imágenes de «Rentabilidad · Comparativo» siguen **pendientes de generar** (`pnpm docs:capturas 40-catalogo-tiendas`): necesitan el stack con el dataset demo, que este entorno no tiene levantado; la revisión lado a lado en STG es de Nicolás. No se inventó ninguna imagen.
- **MSF-590 y MSF-858:** guía y plan en [Integración dokploy → main](integracion-dokploy-main.md) y medición con `node scripts/verificar-divergencia-main.mjs` (solo lectura). **Decisión tomada (delegada):** `dokploy` es la única fuente de verdad de código y documentación; `main` solo recibe `dokploy` por el PR de Release; alternativa descartada: editar `docs/` directo en `main` o forzar la alineación con `-s ours`. Medición del 2026-11-29 (cifra de esa fecha; dokploy avanza con cada merge): `16 4859` y 20 conflictos, todos de documentación o workflow. El PR a `main` no se abre desde acá.

## Ramas `main` y `dokploy`: estado y reconciliación de la documentación (MSF-590)

**Estado (medido el 2026-11-17 con `git rev-list --left-right --count origin/main...origin/dokploy`).** `main` tiene 16
commits que `dokploy` no tiene y `dokploy` tiene 4186 que `main` no tiene (ancestro común `54ea7b1b`). Los 16 de `main`
son de documentación salvo dos archivos de configuración: manual de Inicio con capturas (`docs/producto/img/inicio/`), alineación de avisos de
faltantes (MSF-161), cierres documentales de MSF-176, MSF-265, MSF-467 y MSF-469, y el workflow
`.github/workflows/e2e-nocturno.yml` (llevado a `main` para que dispare el cron) y un ajuste de `mkdocs.yml`. Entre
las puntas actuales de ambas ramas difieren 272 archivos de `docs/` (`git diff --stat origin/main origin/dokploy -- docs`);
de ellos, 51 son lo que `main` cambió desde el ancestro común (`git diff --stat 54ea7b1b origin/main -- docs`) y el resto
es lo que `dokploy` agregó o cambió desde entonces. La documentación de usuario quedó escrita en `main` sin el código que la respalda, que vive solo en
`dokploy`.

**Procedimiento de reconciliación (sin tocar `main` desde `dokploy`).**

1. La reconciliación ocurre en el PR `dokploy` → `main` (Release), no con cambios directos en `main`.
2. Antes del Release, en una rama desde `dokploy`: `git merge origin/main`. Los conflictos de `docs/` se resuelven a favor
   del contenido de `dokploy` (que refleja el código vigente) salvo los textos y capturas que solo existen en `main`
   (manual de Inicio), que se revisan contra el código de `dokploy` antes de conservarlos.
3. `docs/manifest.json` y `docs/_generated/` no se resuelven a mano: en ese `git merge origin/main` estás parado en la rama que integra (la de `dokploy`), así que
   `--ours` es tu versión y `--theirs` la de `main` (el estado viejo): `git checkout --ours docs/manifest.json docs/_generated`
   y regenerar con
   `node scripts/docs-inventario.mjs && node scripts/docs-manifest.mjs`.
4. Correr `node scripts/docs-drift.mjs` y `node scripts/docs-check.mjs`; revisar las páginas con deriva (MSF-858).
5. Recién entonces abrir el PR a `main`; `docs.yml` corre en PR hacia `main`.

Pendiente: este procedimiento no se ejecutó en este lote (no se tocó `main`); la integración de `origin/main` en `dokploy`
queda para quien prepare el Release.

**Medición del 2026-11-26 (MSF-590, MSF-858, MSF-833; superada por «Estado remedido» de [`promocion-stg.md`](./promocion-stg.md)).** `git rev-list --left-right --count origin/main...origin/dokploy`
da `16 4774`: `main` sigue teniendo los mismos 16 commits (no los 444 ni los 408 que citan MSF-858 y MSF-833, medidos
antes de que #929 integrara `main` en `dokploy`) y `dokploy` lleva 4774 que `main` no tiene. `git merge-tree --write-tree
--name-only origin/dokploy origin/main` marca conflicto en **19 archivos, todos de documentación o del workflow
`e2e-nocturno.yml`** (no 35, y ninguno de código; `e2e-nocturno.yml` es un conflicto add/add): `.github/workflows/e2e-nocturno.yml`, `docs/_generated/inventory.{json,md}`,
`docs/manifest.json`, `docs/actividad.md`, `docs/deployment.md`, `docs/e2e-app.md`, `docs/operar-superset.md`,
`docs/roadmap-template.md`, `docs/system-design/roadmap.md`, `mkdocs.yml`, `docs/producto/{README,consultas,gastos,
tableros-analiticos,ventas-avisos-de-faltantes}.md` y `docs/tecnico/{biblioteca,datos,rentabilidad}.md`.

**Por qué no se integró `main` en este PR.** **Advertencia: en la integración real NO usar `-X ours` ni `-s ours`**
(descartan en silencio contenido de `main`, o lo mezclan sin revisar); resolver archivo por archivo y sin force-push.
`.github/workflows/e2e-nocturno.yml` es un conflicto add/add y se resuelve conservando el de `main`. Solo para medir qué
entraría se probó `git merge origin/main -X ours` (gana `dokploy` en los conflictos) y se abortó; trae
18 archivos nuevos que **duplican** páginas que `dokploy` ya tiene con otro nombre: `docs/tecnico/gastos.md` frente a
`docs/gastos.md`, `docs/tecnico/analitica-avanzada.md` frente a `docs/analitica-avanzada.md`,
`docs/tecnico/tienda-compra-y-cuentas.md` frente a `docs/tienda-compra-y-cuentas.md`,
`docs/tecnico/opiniones-de-clientes.md` frente a `docs/tienda-opiniones.md`, `docs/tecnico/resumen-semanal-correo.md` y los dos
`revision-seguridad-*` frente a sus equivalentes planos, más 9 capturas de Inicio. Además mezcla en las páginas ya existentes
texto escrito contra el código de `main`. Hacerlo sin revisar página por página contradice la regla de no afirmar en la
documentación lo que no se verificó contra el código de `dokploy`. Qué hacer en la integración: aplicar el procedimiento de
arriba, descartar las páginas duplicadas (conservar la de `dokploy`), conservar de `main` solo el manual de Inicio con sus
capturas y el workflow `e2e-nocturno.yml`, y regenerar `docs/manifest.json` y `docs/_generated/`.

**Estado de la deriva de documentación (MSF-991, actualizado 2026-11-29).** Con la integración de las dos mitades de la revisión página por página (A→M: `docs/drift-revision-2026-11.md`; N→Z y manual de usuario: `docs/drift-revision-2026-11-b.md`), `node scripts/docs-drift.mjs --json` lista **0 páginas** con la fuente cambiada (eran 181 el 2026-11-26, 25 de ellas en `docs/producto/`). No se regeneraron hashes en bloque: cada página se contrastó con el diff de sus fuentes y con el código vigente, se corrigió si era falsa y recién entonces se regeneró su hash (el lote A→M además lo deja escrito con `revisada:` en el frontmatter; el N→Z lo deja en su registro; ambos mecanismos son equivalentes). Desde ahora, una fuente que cambie vuelve a marcar su página y el PR que la toca debe revisarla.
`docs.yml` sigue limitado a PR hacia `main` por el drift de fuentes de directorio entero.

**Páginas planas fuera del menú.** `mkdocs.yml` no lista todas las páginas planas de `docs/` (p. ej. `control-ci.md`,
`deployment.md`, `documentacion-cambios.md`, `capturas-documentacion.md` y `decisiones-2026-11-17.md`): el menú solo
muestra las guías de uso y las «Guías de referencia» elegidas, y `docs-check` valida que cada entrada del menú exista y
que los enlaces internos resuelvan, pero no exige que toda página esté en el menú. Esas páginas se publican igual y se
llegan por enlace; por eso `capturas-documentacion.md` se enlaza desde esta página y desde `dataset-demo.md`.

**Límites conocidos del validador de enlaces.** `docs-check` (`scripts/docs-enlaces.mjs`) valida, fuera de los bloques de
código, los enlaces en línea (también anidados, como una imagen dentro de un enlace), los destinos entre `<…>` con
espacios, las definiciones de referencia y las etiquetas HTML `a` (atributo `href`) e `img` (atributo `src`). Falla si un
enlace excede un tope (texto 1500, destino 300, título 1000 y blancos 1000 caracteres; una etiqueta HTML de más de 1000 no falla: simplemente no se analiza, ver abajo) o si un bloque de
código queda sin cerrar. No valida, con ejemplo:

```text
Uso de una referencia:        [texto][x]  y  [x][]   (solo se valida el destino de su definición «[x]: destino»;
                                                       una referencia sin definición se muestra literal)
Otras etiquetas HTML:         <source src=…>  <link href=…>  <video src=…>  srcset=…
Destino con espacios sin <>:  [a](mi archivo.md)
Corchete escapado en texto:   [a\]b](x.md)   (los escapes con barra no se interpretan, igual que antes; así
                              `\[c](y.md)` SÍ se valida aunque no se muestre como enlace)
Etiqueta HTML > 1000 car.:    <img … 1000 caracteres de atributos … src=…>   (no se analiza y no da error)
Destino entre <> en 2 líneas: [x](<a + salto de línea + b>)
Texto y destino en 2 líneas:  [a] + salto de línea + (b.md)   (CommonMark tampoco lo trata como enlace)
Fence con sangría 2-3 sin lista: un fence de nivel superior sangrado 2 o 3 espacios se trata como de un ítem de lista;
                              si su código tiene líneas con menos sangría, se reporta como sin cerrar
Fence sangrado 4 o más:       un fence con 4+ espacios de sangría abre bloque igual (tolerancia para listas anidadas)
Comentario HTML:              <!-- [a](roto.md) -->   SÍ se valida (un comentario no se enmascara)
Paréntesis en el destino:     [a](x(1).md)   extrae «x(1» (el destino termina en el primer «)»)
Fence en bloque HTML:         <div> + línea con ``` o ~~~ sin línea vacía entre medio: no abre fence (se valida de más);
                              si es ambiguo se analiza de las dos formas y se validan los enlaces de ambas
Fence mal anidado:            «- > ```» cerrado por «> ```» (pila de contenedores distinta) o un ítem hermano de la lista:
                              el fence termina, se reporta «bloque de código sin cerrar» y se valida lo que sigue
No se extraen (dokploy tampoco): [x](<a + salto de línea + b>)   <a/href=roto.md>   y en <a href="x" href="roto.md"> solo
                              cuenta el primer href
Tipos de fence:               ~~~ cuenta como fence; un fence de backticks con backtick en la info (``` a`b) no abre
Sangría 4+ y fences en cita:  un fence con 4+ espacios de sangría combinado con fences dentro de citas o listas puede
                              ocultar un enlace sin error (el extractor anterior también lo ocultaba)
Destino con backticks:        [a](`x`.md) y similares: el extractor anterior lo leía con otro prefijo; ambos dan un
                              destino roto, y se reporta el actual
Código con sangría de 4:      un enlace dentro de un bloque con sangría, o dentro de código en línea, SÍ se valida
```

Un bloque con fences mezclados se interpreta como CommonMark: cierra solo con el mismo carácter (backtick o tilde) y una
longitud igual o mayor a la de apertura.

> Lote 99 (MSF-703/704): los workflows eligen su pool de runners por variable de repo (`CI_RUNS_ON_PR`, `CI_RUNS_ON_PESADO`, `CI_RUNS_ON_DEPLOY`), los binarios descargados (gitleaks, Supabase CLI) se instalan en `$RUNNER_TEMP/bin` con SHA256 verificado y release-please y el gate de staging abren un issue `alerta-ci` si fallan. Detalle y runbook: [endurecimiento-infra.md](endurecimiento-infra.md).

> Lote 127 (MSF-1005 y desbordes de Inicio): la grilla de tarjetas de Inicio usa `minmax(0, 1fr)` en el ancho mínimo (antes `1fr` no podía encogerse y el tablero se recortaba a 320 y 768 px); `ReporteEmbebido` suma `anchoMinimo`/`etiqueta` (recuadro con desplazamiento horizontal propio y foco de teclado) que usa el Comparativo, y el dataset `margen_comparativo_producto` separa nombre y valor con «:». **El idioma del panel de filtros de Superset sigue en inglés** (pendiente en MSF-1007: la imagen oficial no trae el language pack `es`, ver `docs/operar-superset.md`); MSF-1005 queda parcial. Se rehicieron las capturas `01-tablero-modo-<claro|oscuro>-320.png` y `-768.png`; las `09-comparativo-<ancho>.png` quedan pendientes. Medición del desborde (`scrollWidth` / `clientWidth` del documento, Chromium contra un build con el Supabase DEV, modo claro; en oscuro es igual):

| Pantalla | Ancho | Antes | Después |
|---|---|---|---|
| Inicio | 320 | 345 / 320 | 320 / 320 |
| Inicio | 768 | 1712 / 768 | 768 / 768 |
| Inicio | 1440 | 1440 / 1440 | 1440 / 1440 |
| Comparativo | 320, 768, 1440 | 320, 768 y 1440 (iguales) | iguales; a 768 el recuadro mide 752 con contenido de 960 |

No se verificó el scroll horizontal anidado dentro del iframe de 960 px con un Superset en castellano ni tras reimportar el dataset. Docs: `docs/producto/rentabilidad.md`, `docs/tecnico/rentabilidad.md`, `docs/operar-superset.md`.
