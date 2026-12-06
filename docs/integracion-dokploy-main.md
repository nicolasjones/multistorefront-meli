---
owner: plataforma
sources:
  - scripts/verificar-divergencia-main.mjs
  - scripts/verificar-manual-fuentes.mjs
  - .github/workflows/docs.yml
  - .github/workflows/promover-todo-a-produccion.yml
revisada: 2026-11-29
---

# Integración `dokploy` → `main` (gate de Release, MSF-858 y MSF-590)

Esta guía deja preparado el Release `dokploy` → `main`. **No lo ejecuta ni lo abre el SDLC ni un agente: la promoción a `main` la decide y la hace Nicolás.** Lo que sigue es el plan, la medición automática y el orden de verificación.

## Por qué hay que integrar (y por qué no por épica)

`main` quedó atrás: `dokploy` lleva miles de commits y cientos de migraciones que `main` no tiene, intercaladas entre ítems de trabajo distintos, así que no se libera por épica: es todo `dokploy` o nada. Además la documentación de usuario (`docs/producto/`, `mkdocs.yml`, el sitio `/docs-site/`) se publica desde `main`, que no tiene el código que esa documentación describe (MSF-590). Mientras no se integre, el sitio de documentación y el producto desplegado dicen cosas distintas.

## Medición (solo lectura)

```bash
git fetch origin
node scripts/verificar-divergencia-main.mjs          # resumen y veredicto
node scripts/verificar-divergencia-main.mjs --json   # para pegar en el PR
```

Usa `git rev-list` y `git merge-tree --write-tree` (no modifica ramas ni el árbol de trabajo). Salida 0: `main` solo difiere en documentación y workflows. Salida 1: hay conflicto en código o `main` cambió código que `dokploy` no tiene (parar y revisar a mano). Salida 2: faltan las referencias (hacer `git fetch origin`).

**Medición de referencia (2026-11-29, `origin/main` contra `origin/dokploy`):** `main` tiene 16 commits propios (no los 444 que decía el texto original de MSF-858: #929 ya integró `main` en `dokploy`); `dokploy` tiene 4859 que (cifras de la fecha de medición, 2026-11-29; `dokploy` avanza con cada merge) `main` no tiene; ancestro común `54ea7b1b`. Conflictos al integrar: **20 archivos, ninguno de código**: `.github/workflows/e2e-nocturno.yml` (add/add), `docs/_generated/inventory.{json,md}`, `docs/manifest.json`, `mkdocs.yml`, 6 páginas planas de `docs/` y 9 de `docs/producto/` y `docs/tecnico/`. Esta cifra envejece con cada merge a `dokploy`: volver a medir antes de abrir el PR.

## Plan de integración (en una rama desde `dokploy`, sin tocar `main`)

1. `git fetch origin && git switch -c chore/integrar-main-en-dokploy origin/dokploy`.
2. `git merge origin/main`. **No usar `-X ours` ni `-s ours`**: descartan o mezclan sin revisar contenido de `main`.
3. Conflictos, archivo por archivo:
   - `.github/workflows/e2e-nocturno.yml`: add/add, conservar el de `main` (es el que dispara el cron).
   - `docs/manifest.json` y `docs/_generated/`: no se resuelven a mano. En este merge `--ours` es `dokploy`: `git checkout --ours docs/manifest.json docs/_generated` y regenerar con `node scripts/docs-inventario.mjs && node scripts/docs-manifest.mjs`.
   - Páginas de `docs/` y `docs/producto/`: gana `dokploy` (refleja el código vigente), salvo el manual de Inicio con sus capturas (`docs/producto/img/inicio/`) y los textos que solo existen en `main`, que se contrastan con el código de `dokploy` antes de conservarlos.
   - Páginas que `main` agrega y duplican una de `dokploy` con otro nombre (`docs/tecnico/gastos.md` frente a `docs/gastos.md`, etc.): descartar la de `main`.
4. Comprobaciones locales antes del PR: `node scripts/docs-drift.mjs`, `node scripts/docs-check.mjs`, `node scripts/verificar-manual-fuentes.mjs` y `pnpm docs:wiki:site` (`mkdocs build --strict`).
5. Abrir el PR a `main` con merge commit (nunca squash). `docs.yml` corre en PR hacia `main` y es requisito de `main`: hoy hay deriva y enlaces `../specs/` pendientes (ver `docs/documentacion-cambios.md`, MSF-862); resolverlos en este mismo PR, sin inventar dueños ni fuentes.

## Orden de verificación hacia STG y PRD (lo ejecuta Nicolás)

El cron `migrar-supabase-vps.sh` corre cada migración sin transacción única y ante «ya existe» registra la versión y sigue. Con cientos de migraciones pendientes el riesgo pesa, por eso:

1. **STG primero**: aplicar y verificar las migraciones **antes** de promover el front; vigilar `migraciones.log` hasta `fallas=0`.
2. Recrear el runtime de funciones Edge (las nuevas no se registran hasta recrearlo); `cotizacion-sugerida` necesita salida a `dolarapi.com`.
3. Comparar `\dp dominio.*` en STG/PRD antes de la migración de grants de `service_role` (casi no-op si ya estaban a mano).
4. **PRD después**, con las banderas apagadas (`promociones_precio` y `precios_masivos` nacen en `false`). Encender primero `precios_masivos`; `promociones_precio` solo tras cerrar MSF-834.
5. Dos migraciones existen solo en `main` (`20261020120000_evidencias_e2e`, `20261021160000_service_role_grants`): comprobar que su efecto ya está en `dokploy` antes de integrar.

Detalle del orden STG → PRD y su gate: `docs/deployment.md` (MSF-674) y `docs/control-ci.md`.

## Decisiones tomadas (delegadas)

- **Flujo de sincronización docs/código (MSF-590):** `dokploy` es la fuente de verdad del código y de la documentación; `main` solo recibe `dokploy` mediante el PR de Release. Se descarta mantener dos orígenes de documentación (editar `docs/` en `main` directamente), que fue lo que originó la divergencia. Alternativa descartada: rebasar o hacer `-s ours` para «alinear» ramas, porque oculta contenido.
- **Medición automatizada en lugar de cifras escritas:** las cifras de commits y conflictos de los tickets quedaron viejas en días; el script las recalcula.
- **No se abre el PR a `main` desde este repo:** decide Nicolás cuándo; este lote solo deja guía y medición.
