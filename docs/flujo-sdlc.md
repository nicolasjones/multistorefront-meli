---
owner: plataforma
sources:
  - .claude/agents
  - scripts/merge-con-revisiones.sh
---

# Flujo SDLC agéntico (spec → implementación → revisión → merge)

MSF trabaja igual que UDS: tres skills globales llevan un ticket del tracker hasta el merge, y el repo aporta las compuertas.

**Qué está versionado y qué no.** En el repo: `.claude/agents/revisor-*`, `scripts/merge-con-revisiones.sh` y sus tests y esta página. **Fuera del repo** (por máquina, no se versionan): las skills `especificar-epica`, `desarrollar-epica` y `cambio-menor` en `~/.claude/skills`, el comando `sdlc` (`/opt/sdlc-agentico`) y su configuración en `~/.sdlc/`. Si faltan en un equipo, el flujo agéntico no arranca, pero las compuertas del repo siguen valiendo.

| Fase | Skill | Dispara en | Termina en |
|---|---|---|---|
| Especificar una épica | `especificar-epica` | `Ready For Spec` | spec, plan y tasks mergeados (`Spec Review`) |
| Desarrollar una épica | `desarrollar-epica` | `Spec Approved` | mergeada y verificada en dev (`Review In DEV`) |
| Cambio chico (error, tarea, historia suelta) | `cambio-menor` | `Ready For Spec` | mergeado y verificado en dev |

Las skills no conocen ids del tracker: todo pasa por el comando `sdlc` (`sdlc ticket`, `progreso`, `estado`, `finalizar`, `bloquear`; `sdlc disparar` lo usa el receptor, no el agente). La configuración de MSF vive en `~/.sdlc/project-msf.json` (rama base `dokploy`, columnas, carriles y `scripts.validar`/`scripts.merge`) y está registrada en `~/.sdlc/proyectos.json`.

## Dónde corre

- Las corridas de MSF se ejecutan en el nodo `vps3` (el mismo que UDS), con la configuración en `~/.sdlc/project-msf.json` de ese nodo.
- El webhook de MSF en ItsAPlan apunta al receptor de `sdlc` (evento `issue.state_changed`); el receptor entrega `sdlc disparar MSF <CLAVE> <columna>` a `vps3`. La URL del webhook es secreta y no se documenta.
- El flujo anterior (el orquestador previo a `sdlc`) quedó apagado para MSF; es un hecho operativo del nodo, no verificable desde el repo.

## Compuertas del repo

- **Validar antes de empujar:** `pnpm prepush` (`scripts.validar`).
- **Revisiones:** tres agentes independientes sobre el SHA final (con `disallowedTools` que les niega todo `gh`, `curl` y `wget` —en vez de enumerar flags de `gh api`, que siempre dejaba una variante— y `git push|commit|remote`, también con prefijos u opciones entre medio. Límite declarado: es una lista de patrones sobre `Bash`, no una garantía; un revisor sigue pudiendo ejecutar código arbitrario (p. ej. `node`, `python` o `bash -c`) y no se probó en ejecución cómo el cliente aplica los patrones. La lista es defensa en profundidad, no la barrera: mientras un revisor corra con el token de `gh` de quien lo invoca (OWNER), una variante que el patrón no vea (`true;gh …`, `/usr/bin/gh …`, `$(gh …)`) podría publicar una aprobación que el script cuenta como válida. Barrera real: invocar a los revisores **sin credenciales de `gh`** (sin `GH_TOKEN`/`GITHUB_TOKEN`, con `GH_CONFIG_DIR` vacío); se comprueba con `GH_CONFIG_DIR=$(mktemp -d) env -u GH_TOKEN -u GITHUB_TOKEN gh auth status`, que debe fallar. La regla activa de `dokploy` (`dokploy-integracion-protegida`) exige checks de estado y no una aprobación humana, así que no cubre esto; límite aceptado por el dueño el 2026-12-29), `.claude/agents/revisor-qa.md`, `revisor-codigo.md` y `revisor-seguridad.md` (solo lectura; cada uno cierra con `VEREDICTO …`). Quien los invocó publica un comentario por revisión cuya primera línea es exactamente `REVISIÓN QA|CÓDIGO|SEGURIDAD · APROBADO · SHA: <sha12>`. Tras cada push se revisa de nuevo.
- **Merge:** únicamente `bash scripts/merge-con-revisiones.sh <N>` (`scripts.merge`). Falla cerrado si falta algo: tres comentarios de OWNER/MEMBER/COLLABORATOR sin editar, `validacion` en `pass`, PR no borrador, `CLEAN`, apuntando a `dokploy` y sin atraso respecto de ella, ninguna tarea `[ ]` en los `tasks.md`, y —en ramas `epic/MSF-N-<slug>`— `specs/MSF-N-*/` con `spec.md`, `plan.md` y `tasks.md` de al menos 200 bytes. Mergea con merge commit y `--match-head-commit`, nunca squash ni rebase. Las ramas de cambio menor (`fix|chore|docs|feat|refactor|test|ci/<slug>`) no exigen carpeta de spec, pero sí las tres revisiones.
- **`--solo-docs`:** un PR solo de `docs/**/*.md` o `specs/**/*.md` se exime de las revisiones de QA y de código, **no de la de seguridad** (la documentación se publica); siguen exigidos CI, PR limpio, spec/plan/tasks y que ningún archivo sea un enlace simbólico. `CLAUDE.md`, `AGENTS.md`, `.specify/`, `.claude/`, `.agents/`, `.github/` y `scripts/` quedan fuera.
- Variables del script: `GH_REPO` (por defecto `nicolasjones/multistorefront-meli`), `CHECKS_REQUERIDOS` (siempre incluye `validacion`) y `BASE_REQUERIDA` (por defecto `dokploy`).

Límite conocido: es una compuerta de disciplina, no de seguridad; con un único usuario con permisos, quien comenta puede ser quien escribió el código. La protección real exige una regla de rama en GitHub.

## Pruebas

`scripts/merge-con-revisiones.test.mjs` (con `gh` simulado en `scripts/comandos-falsos.mjs`) y `scripts/agentes-revisores.test.mjs`. Corren en el CI dentro de `pnpm test:tooling` (job `test:ci:scripts`).
