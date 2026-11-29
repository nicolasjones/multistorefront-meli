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

Requisito previo, una sola vez: el Environment `migraciones-cloud-staging` debe aceptar la rama `dokploy` además de `main`
(política de ramas del Environment; ver `docs/endurecimiento-infra.md`, acción 5, si ya está mergeada) y tener `SUPABASE_DB_URL`
y `SUPERSET_ANALITICA_DB_PASSWORD` cargados.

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
- No lleva `dokploy` a `main` (35 conflictos en documentación y 3.309 commits, MSF-858): es la decisión de Release y está en
  `docs/documentacion-cambios.md`.
- El job de infraestructura y el de flows de Kestra de STG siguen alimentándose del push a `main`; si se quiere validar también
  esos dos contra `dokploy`, se replica este patrón (queda como seguimiento, no se mezcla en este cambio).
