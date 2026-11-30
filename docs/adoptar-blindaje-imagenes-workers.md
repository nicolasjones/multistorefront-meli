---
owner: plataforma
sources:
  - specs/017-blindaje-imagenes-workers
  - workers/Dockerfile
  - workers/egress-allowlists.json
  - workers/CONTRATO.md
  - .github/workflows/worker-images.yml
  - .github/worker-vulnerability-exceptions.json
  - scripts/validar-egress-workers.mjs
  - scripts/validar-scan-worker.mjs
  - scripts/preflight-deploy-vps.mjs
revisada: 2026-11-29
---

# Adoptar el blindaje de imágenes de workers en un producto derivado

Guía de proceso para traer la capacidad de la spec 017 a un producto que ya
tiene workers propios en producción — el caso más probable, ya que esta
spec nació de generalizar exactamente esa situación real. Contrato técnico:
`specs/017-blindaje-imagenes-workers/contracts/{worker-image,worker-runtime}.md`.

## 0. Prerrequisitos

El producto conserva la convención de workers de `workers/README.md` (spec
012): un worker por sistema externo, contrato de entrada/salida, marcador
`CREDENCIAL_INVALIDA:<conexion_id>`. Si el fork ya tiene workers reales
publicándose por su cuenta, van a colisionar varios archivos — no es un
error, es lo esperado; resolverlo es el resto de esta guía.

## 1. Comparar antes de migrar

En el fork, relevar antes de mergear `git merge upstream/main`:

- ¿Hay un `Dockerfile` por worker (`workers/<nombre>/Dockerfile`), o ya uno
  único parametrizado por `ARG WORKER`? Si es por worker, esta spec los
  reemplaza a todos por `workers/Dockerfile` — mapear qué tenía cada uno de
  distinto (base image, pasos de build) antes de borrarlos.
- ¿El workflow de CI (`.github/workflows/worker-images.yml`) ya escanea
  vulnerabilidades y firma SBOM/provenance, o solo hace `docker build` +
  `push`? Si es lo segundo, el de esta spec lo reemplaza entero.
- ¿`workers/egress-allowlists.json` ya existe con dominios reales? La
  versión original de esta spec traía `workers: {}` vacío; en este producto ya
  declara una red `worker-egress-<sistema>` por worker (con `solo_supabase` y
  `domains`) — el fork **no debe perder sus entradas reales** al mergear (ver
  regla de reconciliación abajo).
- ¿`.github/worker-vulnerability-exceptions.json` ya tiene excepciones
  reales vigentes? Mismo cuidado que la allowlist.

## 2. Migrar

1. Los siguientes archivos deberían traerse **sin conflicto** si el fork no
   los tenía todavía, o **idénticos** si ya adoptó esta misma spec de otra
   fuente: `workers/CONTRATO.md`, `scripts/descubrir-workers.mjs` (+ test),
   `scripts/smoke-imagenes-workers.mjs`, `scripts/validar-auditoria-workers.mjs`,
   `scripts/validar-idempotencia-workers.mjs`, `infra/kestra/validar-workers-runtime.mjs`,
   `infra/kestra/fixtures/worker-runtime/`.
2. `scripts/validar-egress-workers.mjs` y `scripts/validar-scan-worker.mjs`
   leen su configuración de `workers/egress-allowlists.json` y
   `.github/worker-vulnerability-exceptions.json` respectivamente — no
   tienen nombres de sistema hardcodeados. Si el fork tenía una versión
   anterior con nombres de proveedores hardcodeados dentro del script en
   vez de en el JSON, esa es la señal de que hay que migrar la
   configuración al JSON, no al revés.
3. Ejecutar `pnpm test:workers:discover`, `pnpm test:workers:scan`,
   `pnpm test:workers:idempotency`, `pnpm test:workers:audit` y, con al
   menos un worker real, `pnpm workers:discover`.

## 3. Reglas de reconciliación

Estos archivos casi seguro generan conflicto de "ambos lados agregaron el
mismo archivo con contenido distinto" si el fork ya tenía su propia versión
— resolución en cada caso:

- **`workers/Dockerfile`**: quedarse con el de la spec 017 (parametrizado
  por `ARG WORKER`); portar cualquier paso de build específico de un
  worker real como un `RUN` condicional o, si no aplica a todos, evaluar si
  ese worker necesita su propio stage — no bifurcar el Dockerfile único sin
  necesidad real.
- **`.github/workflows/worker-images.yml`**: quedarse con el de la spec
  017; si el fork ya tenía un `--build-arg` propio (por ejemplo, para
  parametrizar la URL del repositorio en el label OCI), volver a agregarlo
  sobre la versión nueva.
- **`workers/egress-allowlists.json`** y
  **`.github/worker-vulnerability-exceptions.json`**: **nunca** quedarse
  con la versión vacía de la spec 017 si el fork ya tenía entradas reales
  — fusionar a mano, el objeto `workers`/`exceptions` es aditivo por
  clave.
- **`infra/kestra/flows/plantilla-generico.yml` /
  `plantilla-dedicado.yml`**: estos SÍ tienen ancestro común (specs
  013/014) — si el fork ya aplicó el mismo endurecimiento de runtime
  (`--read-only`, `--cap-drop=ALL`, allowlist de red) de forma
  independiente, el merge debería resolver limpio solo si el contenido
  quedó idéntico; si el fork lo hizo distinto (otro orden de flags, otra
  variable de entorno), es un conflicto de contenido real a resolver a
  mano, no automático.

## `workflow_dispatch` en `worker-images.yml` (1.0.4, 2026-10-05)

El workflow solo corría con push a `main` sobre rutas de `workers/**` —
sin forma de reintentar la publicación sin un commit real a esas rutas.
Encontrado en un fork de producto: el runner se queda sin `buildx`
disponible en la ventana entre que se mergea un fix al Dockerfile del
runner (por ejemplo, agregar `docker-buildx-plugin`) y que la imagen
real del runner se reconstruye con ese cambio — las corridas por push
en esa ventana fallan con "BuildKit/buildx es obligatorio para
provenance y SBOM" y quedan sin forma de reintentar. Se agregó
`workflow_dispatch: {}` al trigger para poder republicar manualmente en
cuanto el runner tenga `buildx` disponible, sin depender de un cambio
real a `workers/**`.

**Primera corrida real del gate encontró 17 vulnerabilidades reales
(2026-10-05)**: con buildx, scout, `--format gitlab` y el login a
Docker Hub ya resueltos (ver `docs/adoptar-runners-locales.md`), el
gate corrió de verdad por primera vez contra el worker `afip-sdk` y
bloqueó la publicación — correctamente. Triage:

- **7 de `openssl` de Alpine** (2 CRITICAL + 5 HIGH, fix en
  `3.5.8-r0`): el dígest pineado de `node:24-alpine` en
  `workers/Dockerfile` quedó desactualizado apenas se publicó —
  bastaba bumpearlo a un dígest más reciente de la misma tag mayor.
- **10 de 5 paquetes npm** (`tar`, `undici`, `ip-address`,
  `brace-expansion`, `http-cache-semantics`): ninguno es una
  dependencia real de ningún worker — son el árbol de dependencias
  que trae empaquetado el propio `npm` dentro de la imagen base de
  Node (`/usr/local/lib/node_modules/npm`), nunca usado en runtime (el
  contenedor solo ejecuta `node dist/index.js`, nunca `npm`/`npx`/
  `corepack`). Se borra `npm`/`npx` de la etapa `runtime` del
  Dockerfile: 0 vulnerabilidades, 185→41 paquetes, imagen más chica.
  Mismo fix aplica a todo worker futuro sin tocar nada por worker.
- De paso, `org.opencontainers.image.vendor` corregido de
  `Agenmatica` a `nicolasjones` (mismo error de repo canónico ya
  encontrado antes en `REPO_URL`, ver
  `feedback_canonico_nicolasjones_no_agenmatica` en memoria).

## Referencia inmutable de la imagen al desplegar

Al terminar la publicación, `worker-images.yml` verifica que `:latest` y `:<SHA>` apunten al mismo digest y escribe en el resumen del job cada
imagen como `imagen@sha256:<digest>`. El servidor hace `docker image inspect || docker pull`, así que un tag mutable como `:latest` nunca
se actualiza si la imagen ya está: las variables `*_IMAGEN` del `.env` del ambiente deben ser `imagen@sha256:<digest>` o un tag igual al SHA del
commit, y los flows de despacho rechazan una imagen mutable antes del pull (salvo `local/*`, desarrollo). El preflight del deploy
(`scripts/preflight-deploy-vps.mjs`) lo exige en staging y production. Detalle en `docs/deployment.md`, «Credenciales obligatorias, imágenes
inmutables y clave de host: modo transicional».

Además, el job de publicación usa un `DOCKER_CONFIG` temporal (credenciales de ghcr.io y Docker Hub) que se borra al terminar, también si falla,
junto con las imágenes locales `:$SHA`/`:test`; el workflow ya no pide el permiso `id-token: write` (provenance y SBOM siguen con `--provenance=true`
y `--sbom=true`). Los topes de Postgres de cada worker (`WORKER_PG_STATEMENT_TIMEOUT_MS`, `WORKER_PG_CONNECT_TIMEOUT_MS`, `WORKER_PG_IDLE_TIMEOUT_MS`)
están en `workers/CONTRATO.md`, «Topes de Postgres».

## 4. Mapeo de este producto

_(Completar al adoptar: qué tenía este fork de distinto y cómo se
resolvió cada conflicto real.)_

- Dockerfiles por worker antes de esta spec: —
- Workflow de CI anterior (¿escaneaba vulnerabilidades?): —
- Entradas reales de `egress-allowlists.json`/`worker-vulnerability-exceptions.json`
  antes de mergear: —
- Diferencias encontradas en `plantilla-generico.yml`/`plantilla-dedicado.yml`
  y cómo se resolvieron: —
