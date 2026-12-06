---
owner: plataforma
sources:
  - specs/20261003-105444-cicd-staging-produccion
  - specs/20261005-140934-promover-todo-produccion
  - .github/workflows/deploy-infraestructura-vps.yml
  - .github/workflows/migraciones-cloud.yml
  - .github/workflows/publicar-flows-kestra.yml
  - .github/workflows/promover-todo-a-produccion.yml
  - scripts/verificar-staging-exitoso.mjs
  - scripts/preflight-deploy-vps.mjs
  - scripts/preparar-known-hosts-vps.mjs
  - infra/superset/importar-dashboards.mjs
revisada: 2026-11-29
---

# Adoptar CI/CD de staging a producción en un producto derivado

Guía de proceso para traer la capacidad de la spec
`20261003-105444-cicd-staging-produccion` a un producto derivado. Contratos
técnicos en `specs/20261003-105444-cicd-staging-produccion/contracts/`.

## 0. Prerrequisitos

- Un VPS con `sshd` accesible (el mismo que ya usa el producto para Kestra,
  Superset y el proxy reverso — ver `docs/deployment.md`).
- Dos proyectos Supabase cloud distintos, uno de staging y uno de
  producción, cada uno con su propia cadena de conexión Postgres.

## 1. Crear los GitHub Environments (manual, una sola vez por repositorio)

**Actualizado (decisión del coordinador, ver `tasks.md` T027 de esta spec)**:
el gate ya no usa required reviewers — esa regla de protección requiere un
plan de pago de GitHub (Team/Enterprise) para un repositorio privado, y no
estaba disponible. El gate es ahora el propio acto de disparar
`workflow_dispatch` a mano desde la pestaña Actions. Los Environments se
siguen creando igual, porque siguen siendo lo que separa los secrets de
staging de los de producción — solo que ya no llevan ninguna regla de
protección. Crear estos seis Environments en **Settings → Environments**:

**Actualizado otra vez (bug `gate-migraciones-stg-prd`, ver `tasks.md` T030)**:
"el propio acto de disparar `workflow_dispatch`" dejó de ser la única
barrera — causó un incidente real (81 migraciones promovidas de golpe en
un producto derivado sin validación previa). `production` ahora verifica
solo, antes de tocar cualquier secret, que `staging` corrió exitosamente
para el mismo commit o, si ese commit no generó un run de `staging` (el
workflow dispara por `paths`), para un ancestro suyo sin cambios posteriores en esos `paths`
(`scripts/verificar-staging-exitoso.mjs`, usa el
`GITHUB_TOKEN` por defecto del job — no hace falta crear ningún secret
nuevo, solo declarar `permissions: actions: read` en el workflow, ya
incluido en los tres). No hay ningún paso manual adicional que configurar
para esto en el producto derivado.

| Environment | Mecanismo |
|---|---|
| `migraciones-cloud-staging` | CI de migraciones Supabase |
| `migraciones-cloud-production` | CI de migraciones Supabase |
| `deploy-infraestructura-vps-staging` | CI de deploy del VPS |
| `deploy-infraestructura-vps-production` | CI de deploy del VPS |
| `publicar-flows-kestra-staging` | CI de publicación de flows |
| `publicar-flows-kestra-production` | CI de publicación de flows |

Promover a producción es: pestaña **Actions** → el workflow correspondiente
→ **Run workflow**, elegido a propósito por quien tenga permiso de escribir
en el repositorio (GitHub ya requiere al menos permiso `write` para disparar
`workflow_dispatch` — no hace falta nada adicional).

## 2. Migraciones de Supabase cloud

Ver `specs/20261003-105444-cicd-staging-produccion/contracts/cli-migrar-supabase-cloud.md`
y `.github/workflows/migraciones-cloud.yml`.

- Secret por Environment: `SUPABASE_DB_URL` (cadena de conexión Postgres del
  proyecto cloud de ese entorno).
- `staging` dispara en `push` a `supabase/migrations/**`. `production` solo
  por `workflow_dispatch` manual.
- Antes de aplicar nada, `pnpm db:validar:aditivas` rechaza cualquier
  migración destructiva sin Reversión documentada (misma convención ya
  vigente en `supabase/migrations/`).

## 3. Deploy de infraestructura del VPS

Ver `specs/20261003-105444-cicd-staging-produccion/contracts/cli-deploy-vps-ci.md`
y `.github/workflows/deploy-infraestructura-vps.yml`.

**Importante para cualquier servicio nuevo que agregues a `infra/<producto>/compose.yaml`**:
`DOCKER_HOST=ssh` remoto significa que un bind mount con ruta relativa
(`./archivo:/destino`) nunca va a funcionar — el daemon del VPS no tiene el
checkout del runner de CI en su filesystem. Si tu servicio necesita un
archivo propio dentro del contenedor, horneálo en la imagen (`COPY` en el
`Dockerfile` del producto), como ya hace `infra/superset/Dockerfile`. Ver
`research.md` §2 de esta spec para el detalle completo.

- Secrets por Environment: `VPS_SSH_PRIVATE_KEY` (texto plano PEM, sin Base64), `VPS_SSH_USER`,
  `VPS_SSH_HOST`, `VPS_DEPLOY_ENV` y la clave pública del host: el secret `VPS_SSH_KNOWN_HOSTS` (hoy es la única vía que sirve: `infra/vps/` no existe aún; el archivo `infra/vps/known_hosts.<entorno>` que el script también lee es una opción futura, hay que crearlo). El deploy ya no usa `ssh-keyscan`
  (`scripts/preparar-known-hosts-vps.mjs`): sin clave fijada, el job falla en staging/production.
- **`VPS_DEPLOY_ENV` NO es el nombre del entorno** (`staging`/`production`) —
  eso ya está hardcodeado en el workflow. Es el **contenido completo** de lo
  que hoy es el archivo `.env.<entorno>` en el filesystem del VPS: todas las
  variables que `infra/kestra/compose.yaml`, `infra/superset/compose.yaml`,
  `infra/nango/compose.yaml` necesitan,
  una por línea en formato `CLAVE=valor` (dotenv), con valores reales de
  ese entorno — nunca los defaults de `.env.example`, que son solo para
  desarrollo local. El workflow valida que tenga al menos 15 líneas
  `CLAVE=valor` antes de usarlo, y falla con un mensaje claro si no (para no
  confundir "faltan variables" con un error de Docker). Playwright **no**
  entra en esta lista — no es un producto de plataforma compartido, cada
  cliente corre su propia instancia dedicada (ver sección 3 más abajo).
  Variables requeridas (ver `.env.example` para la descripción de cada una). En staging y production el
  despliegue es **estricto**: `scripts/preflight-deploy-vps.mjs` corta antes de tocar Docker, nombrando
  (solo nombres, nunca valores) lo que falte, y `infra/<producto>/compose.estricto.yaml` exige sin valor por
  defecto las 14 credenciales de Kestra, Superset y Nango; además las 5 imágenes de workers
  (`*_IMAGEN`) deben ser `imagen@sha256:<digest>` o un tag igual al SHA del commit. Dev es transicional
  (advierte y continúa). Detalle en `docs/deployment.md`, «Credenciales obligatorias, imágenes
  inmutables y clave de host: modo transicional»:

  | Grupo | Variables |
  |---|---|
  | Kestra | `KESTRA_PORT`, `KESTRA_BASIC_AUTH_USERNAME`, `KESTRA_BASIC_AUTH_PASSWORD`, `KESTRA_DB_PASSWORD`, `KESTRA_PUBLIC_URL`, `KESTRA_ORQUESTACION_DB_URL`, `KESTRA_ORQUESTACION_DB_PASSWORD`, `KESTRA_ORQUESTACION_CONCURRENCIA`, `KESTRA_BACKUPS_DB_URL`, `KESTRA_BACKUPS_PGDUMP_URL`, `KESTRA_BACKUPS_DB_PASSWORD`, `KESTRA_ALERTAS_WEBHOOK_URL`, `SECRET_ORQUESTACION_SSH_PRIVATE_KEY`, `EVIDENCIA_DIR_HOST`, `EVIDENCIA_RETENCION_DIAS`, `EVIDENCIA_VISUAL` |
  | Superset | `SUPERSET_PORT`, `SUPERSET_ADMIN_USERNAME`, `SUPERSET_ADMIN_PASSWORD`, `SUPERSET_ADMIN_EMAIL`, `SUPERSET_DB_PASSWORD`, `SUPERSET_SECRET_KEY`, `SUPERSET_GUEST_TOKEN_USERNAME`, `SUPERSET_GUEST_TOKEN_PASSWORD`, `SUPERSET_GUEST_TOKEN_JWT_SECRET`, `REFINE_ORIGIN`, `SUPABASE_DOCKER_NETWORK`, `WEB_PORT` |
  | Nango | `NANGO_PORT`, `NANGO_DASHBOARD_USERNAME`, `NANGO_DASHBOARD_PASSWORD`, `NANGO_DB_PASSWORD`, `NANGO_ENCRYPTION_KEY`, `NANGO_SERVER_URL`, `NANGO_PUBLIC_SERVER_URL`, `NANGO_SECRET_KEY_DEV` |

  `KESTRA_ORQUESTACION_DB_URL`/`KESTRA_BACKUPS_DB_URL`/`KESTRA_BACKUPS_PGDUMP_URL`
  en particular **no** deben apuntar a `host.docker.internal` (eso es solo
  para desarrollo local) — deben apuntar a la conexión real del proyecto
  Supabase cloud de ese entorno. `REFINE_ORIGIN`/`KESTRA_PUBLIC_URL`/`NANGO_SERVER_URL`
  deben ser los dominios HTTPS reales del entorno, no `localhost`.
- El runner self-hosted necesita `openssh-client` instalado
  (`infra/runner/Dockerfile`).
- `staging` dispara en `push` a los `paths` listados en el contrato de gate.
  `production` solo por `workflow_dispatch` manual.

## 4. Publicación de flows de Kestra

Ver `.github/workflows/publicar-flows-kestra.yml`. Reutiliza
`infra/kestra/desplegar-flow.mjs` sin cambios de código.

- Secrets por Environment: `KESTRA_BASIC_AUTH_USERNAME`,
  `KESTRA_BASIC_AUTH_PASSWORD` y `KESTRA_PUBLIC_URL` (mismo nombre que ya usa
  `.env.example` para el dominio HTTPS de Kestra en ese entorno).
- `staging` dispara en `push` a `infra/kestra/flows/**`. `production` solo
  por `workflow_dispatch` manual.

## 5. Import de dashboards de Superset (versionado y automático)

Ver `specs/20261003-105444-cicd-staging-produccion/contracts/cli-importar-dashboards-superset.md`
y `infra/superset/importar-dashboards.mjs`.

El mecanismo nació manual (spec 20261003) y desde F-REN-01 (MSF-204) importa
también los dashboards versionados: con `--directorio` empaqueta los YAML de
`infra/superset/dashboards/<producto>/` y el workflow
`deploy-infraestructura-vps.yml` lo corre después del deploy cuando cambia
esa carpeta. El modo `--source <paquete.zip>` sigue disponible para un
paquete exportado puntual.

- Secrets por Environment: `SUPERSET_URL`, `SUPERSET_USERNAME`,
  `SUPERSET_PASSWORD` y, para el empaquetado, `SUPERSET_ANALITICA_DB_HOST` /
  `SUPERSET_ANALITICA_DB_PASSWORD` (conexión de solo lectura al esquema
  `analitica`).
- Registro de reportes: además de importar en Superset, el script hace un
  upsert idempotente en `public.reportes` (con `seccion`) leyendo
  `reportes.json` del directorio. Requiere `SUPABASE_URL`,
  `SUPABASE_SERVICE_ROLE_KEY` (solo server-side) y
  `SUPERSET_REPORTE_CREADO_POR`; si hay `reportes.json` y falta alguna, el script
  termina en rojo y nombra las que faltan (para importar solo los dashboards
  a propósito, `--omitir-reportes`).
- Si `SUPERSET_URL` no está configurado en el Environment, el deploy falla (`::error::`, exit 1) tanto en la importación de dashboards como en el
  `superset-init` posterior: ya no se omiten con un aviso (MSF-713).
- El job de staging de `migraciones-cloud.yml` comparte el grupo `migraciones-staging` con `sincronizar-staging.yml` (sin cancelar la corrida en
  curso) y, si falla, abre o actualiza un issue `alerta-ci`; el CLI de Supabase se instala con `scripts/instalar-binario-verificado.sh` (checksum).
- Invocación manual: `pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/rentabilidad --entorno dev|staging|production`.
  Para un paquete ya exportado: `--source <paquete.zip>`.

## 6. Botón único de promoción a producción (spec `20261005-140934-promover-todo-produccion`)

Ver `specs/20261005-140934-promover-todo-produccion/contracts/promover-todo-a-produccion.md`
y `.github/workflows/promover-todo-a-produccion.yml`.

En vez de disparar `migraciones-cloud.yml`, `deploy-infraestructura-vps.yml`
y `publicar-flows-kestra.yml` por separado, `promover-todo-a-produccion.yml`
los invoca a los tres de una vía `workflow_call` (cada uno sigue verificando
su propio staging, sin cambios). Verificado en vivo de punta a punta
(2026-10-05): un solo disparo promovió los 3 a producción real.

- Los 3 jobs reutilizados resuelven los mismos Environments/secrets que ya
  tenían, sin cambios. No hace falta crear ningún secret ni Environment
  nuevo para adoptar esta capacidad.
- Los tres workflows individuales siguen funcionando igual por separado
  (este mecanismo es una conveniencia adicional, no los reemplaza).
- **Todo mecanismo nuevo con su propio split staging→producción debe
  sumar su job acá** — ver la regla de extensión en
  `specs/20261003-105444-cicd-staging-produccion/contracts/workflow-gate.md`.
- **Refine (app web) queda fuera de este mecanismo** porque no se despliega por
  GitHub Actions: se despliega en **Dokploy (VPS2) detrás de Traefik** (dev sale de la
  rama `dokploy`; stg/prd se despliegan desde Dokploy). **No se usa Vercel.**

## 7. Verificación en este producto (F-OPS-02)

Ver `docs/ambientes-verificacion.md`: Environments y secretos, compuerta de
staging, evidencia de la promoción staging → producción y aislamiento entre
ambientes. Supabase es siempre self-hosted; `migraciones-cloud` es solo el
nombre heredado del template.
