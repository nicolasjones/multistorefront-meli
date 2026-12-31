---
owner: plataforma
sources:
  - .github/workflows/sincronizar-staging.yml
  - scripts/sincronizar-staging.mjs
  - scripts/verificar-staging-exitoso.mjs
  - .github/workflows/migraciones-cloud.yml
---

# STG un paso adelante de PRD: cómo validar la promoción (MSF-924)

## El problema (medido el 2026-11-13)

El modelo documentado es correcto: DEV (`dokploy`) es la frontera, STG valida y PRD se promueve a mano. Lo que fallaba es la arista
anterior: STG solo se alimentaba del push a `main` (job `staging` de «Migraciones cloud»), y `main` casi no recibe código de negocio.
Resultado: STG y PRD quedaron en las mismas 122 migraciones, y la promoción de ~561 migraciones habría sido un salto ciego que
ningún ambiente anterior había ejercitado.

## Estado remedido (2026-12-30)

La arista `dokploy` → `main` ya se recorrió (Release, MSF-858): `main` tiene hoy 857 migraciones y `dokploy` 859; las únicas dos que
faltan en `main` son `20270608000000_categorias_tres_niveles.sql` y `20270608000100_reabrir_caja_total_sin_locale.sql`. Las 41 migraciones
de comprobantes/cobro ya están en `main`. 

`git rev-list --left-right --count origin/main...origin/dokploy` dio `9 77` el 2026-12-30: `main` tiene 9 commits que `dokploy` aún no tiene (merges de PR y marcas de tareas) y `dokploy` 77 que `main` no tiene; la cifra crece con cada merge. El salto de ~561 migraciones
del hallazgo original ya no existe: lo que queda por promover es la diferencia entre `main` y `dokploy` más lo que STG y PRD todavía no aplicaron.
Recontar STG y PRD antes de promover: `select count(*), max(version) from supabase_migrations.schema_migrations` en cada base (no se ejecutó desde este cambio).

## Decisión tomada (delegada)

1. **STG valida contra `dokploy`** (el código real que se quiere promover), no contra `main`. Antes de promover a PRD, STG se
   sincroniza con `dokploy` y se valida ahí.
2. **La sincronización es un paso explícito y manual**, no un trigger automático: el workflow `Sincronizar STG con dokploy`
   (`workflow_dispatch`). Tiene dos modos: `plan` (por omisión, no escribe: `supabase db push --dry-run`) y `aplicar` (exige escribir
   `STAGING` como confirmación).
3. **El gate de PRD no cambia** (`scripts/verificar-staging-exitoso.mjs`, MSF-674): sigue exigiendo que `staging` haya corrido
   verde sobre `main`. Quien promueve primero valida en STG con este workflow y después lleva `dokploy` a `main` (decisión de
   Release, MSF-858) para que el gate tenga su run.

**Alternativa descartada:** disparar el job `staging` de «Migraciones cloud» en cada push a `dokploy`. Aplicaría migraciones a la
base de STG con cada merge (decenas por día, varias aún sin pasar revisión de datos) y STG dejaría de ser un ambiente estable en
el que probar la promoción. También se descartó un trigger programado: aplicar sin que una persona mire el `plan` antes convierte a
STG en otra copia de DEV.

## Procedimiento (todo lo ejecuta una persona)

Requisitos previos, una sola vez (el workflow falla cerrado si falta alguno):

```bash
R=nicolasjones/multistorefront-meli
# a) El Environment acepta SOLO las ramas dokploy y main (verificarlo; el resultado esperado es exactamente ["dokploy","main"]):
! gh api repos/$R/environments/migraciones-cloud-staging/deployment-branch-policies --jq '[.branch_policies[].name] | sort'
#    Si falta alguna, crearla (422 si ya existía): gh api -X POST repos/$R/environments/migraciones-cloud-staging/deployment-branch-policies -f name=dokploy -f type=branch
# b) El host:puerto REAL de la base de STG (el que ya usa SUPABASE_DB_URL de ese Environment). El script se niega a correr si la URL apunta a otro host,
#    de modo que un secret mal cargado (p. ej. el de PRD) no se aplica por error:
! gh variable set STG_DB_HOST_ESPERADO --env migraciones-cloud-staging --body "<host>:<puerto>"
# c) SUPABASE_DB_URL y SUPERSET_ANALITICA_DB_PASSWORD cargados en ese Environment (este último solo se pasa en modo aplicar).
```

Además, el job `staging` de «Migraciones cloud» y este workflow comparten el grupo de concurrencia `migraciones-staging`: nunca corren a la vez
contra la base de STG.

**Límite de la concurrencia (decisión tomada, delegada).** GitHub Actions admite, por grupo, UNA corrida en curso y UNA pendiente (con `cancel-in-progress: false` no
cancela la que corre, pero si llega una tercera **descarta la pendiente**: aparece como cancelada). No existe una cola más larga. Consecuencias y por qué se acepta: (1) la corrida
descartada no se pierde de verdad: «Migraciones cloud» y `sincronizar-staging` aplican TODAS las migraciones pendientes, así que la corrida que sí corre después lleva también
lo de la descartada; (2) si la descartada era la que validaba un SHA concreto, el gate stg→prd (`verificar-staging-exitoso`) falla cerrado hasta que exista un run exitoso posterior:
relanzá el workflow (`gh workflow run migraciones-cloud.yml --ref main` o `sincronizar-staging.yml`). Alternativa descartada: `cancel-in-progress: true` (cortaría una migración
a mitad de aplicarse).

```bash
R=nicolasjones/multistorefront-meli
# 1. Plan (no escribe): cuántas migraciones aplicaría STG desde dokploy. Mirá el resumen del job.
gh workflow run sincronizar-staging.yml --repo $R --ref dokploy -f modo=plan
gh run list --repo $R --workflow sincronizar-staging.yml --limit 1
# 2. Aplicar en STG (escribe): solo después de leer el plan.
gh workflow run sincronizar-staging.yml --repo $R --ref dokploy -f modo=aplicar -f confirmo=STAGING
# 3. Verificar lo aplicado (ver «Qué se valida en STG»).
```

## Qué se valida en STG

- **Migraciones:** el job aplica todas en orden; un fallo (dato previo que viola un `not null`, función sin `search_path`, etc.)
  aparece acá y no en PRD. Si falla, se corrige en `dokploy` con una migración nueva (nunca se edita una ya mergeada) y se repite.
- **Idempotencia:** volver a correr `plan` después de `aplicar` tiene que decir «STG está al día».
- **Contraste con PRD:** `select count(*) from supabase_migrations.schema_migrations` en STG y PRD; STG debe tener todas las de PRD
  más las nuevas (PRD no se toca hasta que STG pase).
- **Humo funcional:** las comprobaciones de «Verificación previa de promoción» de `docs/deployment.md` (por ejemplo el secreto
  `visitante_hmac`) corridas contra STG.

## Qué NO hace este cambio

- No ejecutó nada contra STG ni PRD: el workflow existe en el repo y se corre con `! gh workflow run …` (arriba).
- No lleva `dokploy` a `main`: es la decisión de Release (MSF-858, ya ejecutada una vez; ver «Estado remedido»). Repetirla antes de cada promoción
  mantiene corta la diferencia y evita otro salto ciego.
- El job de infraestructura y el de flows de Kestra de STG siguen alimentándose del push a `main`; si se quiere validar también
  esos dos contra `dokploy`, se replica este patrón (queda como seguimiento, no se mezcla en este cambio).
