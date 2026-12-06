---
owner: plataforma
sources:
  - supabase/verificacion/limpieza_dev_org_prueba.sql
  - supabase/verificacion/limpieza_dev_registro_658.sql
  - supabase/verificacion/higiene_base_migraciones.sql
  - scripts/verificar-higiene-base.mjs
  - scripts/verificar-migraciones.mjs
---

# Limpieza del estado real del DEV (MSF-894: MSF-589, 658, 671, 772, 803; MSF-915)

Este documento es el **runbook con comandos exactos** para dejar la base DEV verificada contra el repo. Nada de esto lo ejecuta un
agente ni el CI: son pasos de servidor (VPS2) que corre una persona con `! comando`. Todos los SQL son **simulacros por omisión**
(terminan en `ROLLBACK`) y solo escriben con `-v confirmar=1`.

## Qué ya está en el repo y qué agrega este lote

| Ítem | Estado | Dónde |
|---|---|---|
| MSF-589 (versiones posteriores a la fecha actual) | **Resuelto por criterio**: el guard exige que toda migración nueva use una versión MAYOR que la máxima de la base (`verificar-migraciones.mjs`, regla 3, error en PR a `dokploy`/`main`). Las versiones «del futuro» son el rango reservado por lote, no un defecto | `scripts/verificar-migraciones.mjs` |
| MSF-915 / MSF-658 / MSF-671: diagnóstico de la base viva | Ya existe, solo lectura: `verificar-higiene-base.mjs --versiones` (huérfanas, «aplicada-manual», sin statements, org de prueba). El PR #1238 (lote 99) agrega además `scripts/reconciliar-base.mjs`, que clasifica las 392 de diferencia en «renumeradas» (histórico legítimo) y «sin equivalente» (a revisar); **no se duplica acá** | `docs/higiene-base-datos.md`, PR #1238 |
| MSF-671: organización `Org T019` con 5001 clientes | **Nuevo**: SQL guardado con simulacro | `supabase/verificacion/limpieza_dev_org_prueba.sql` |
| MSF-658: fila `20261019120000` con el nombre de otra migración | **Nuevo**: SQL guardado que alinea solo el nombre, tras comprobar los objetos | `supabase/verificacion/limpieza_dev_registro_658.sql` |
| MSF-772 / MSF-803 (pgTAP rojo ajeno al PR) | Ver «MSF-772 y MSF-803» abajo | CI |

## Decisiones tomadas (delegadas)

- **No se borran filas de `schema_migrations`.** Las «renumeradas» son histórico legítimo (el guard renumera archivos, no filas) y el
  aplicador decide por versión: borrar una fila haría que el cron reejecutara esa migración. Alternativa descartada: «limpiar» el
  registro hasta que cuadre el conteo (683 vs el repo): el conteo no es un objetivo, lo es que cada objeto esperado exista.
- **«Sin statements» (357) no se repara**: el cron `migrar-supabase-vps.sh` registra cada migración con `statements = '{}'` por diseño
  (no usa el CLI). Es informativo.
- **«aplicada-manual» (13) se verifica por objeto, no por registro**: si el objeto existe se deja la fila; si falta, el cron reaplica la
  migración con su nombre real (todas son idempotentes).
- **La organización de prueba se borra**, porque es un artefacto de un script mal apuntado (`clientes_explain.sql` y
  `clientes_plan_indices.test.sql` corridos contra el DEV compartido) con 0 usuarios y 0 empresas. Como todas las claves foráneas a
  `organizaciones` son `on delete cascade`, el SQL es estricto a propósito (la revisión QA del PR #1246 demostró que un filtro laxo borraba
  una organización real con comprobantes y pedidos): el nombre tiene que ser EXACTAMENTE `nombre_esperado` y tener el formato `^Org T[0-9]+$`;
  sin usuarios ni empresas; y **ninguna tabla con clave foránea a `organizaciones` puede tener filas de esa organización** salvo las de
  `tablas_permitidas` (por omisión `dominio.clientes`, `permisos_rol` y `permisos_rol_accion`). El simulacro imprime los conteos por tabla.
  Si nombra una tabla que no esperabas, **no la agregues sin mirar**: es un dato de negocio o un dato auto-sembrado que hay que entender. Para otra
  organización `Org T0NN` hay que pasar también `-v org_id=<uuid> -v nombre_esperado='Org T0NN'`.
  Probado contra Postgres descartable con datos adversariales: org real «Org Tecnologia SRL» (rechazada por formato y, aun con el nombre
  exacto, por sus comprobantes y pedidos), org `Org T021` con comprobantes (rechazada), nombre esperado equivocado (rechazada), y el caso feliz.

## Paso a paso (VPS2: `root@212.90.120.53`, contenedor de la base DEV `supabase_db_multistorefront-meli-supabase-dev`)

Los comandos se corren **desde VPS1** (donde está el repo) y mandan el SQL por stdin: no hace falta copiar nada al servidor.
`cd /root/msf-ui` con la rama de este lote ya mergeada y actualizada (`git pull`).

```bash
DEV_DB=supabase_db_multistorefront-meli-supabase-dev
SSH="ssh root@212.90.120.53"

# 1. Diagnóstico de solo lectura.
#    1a. Resumen del registro (SQL por stdin, no necesita Node en VPS2; la sesión va en read only).
! cd /root/msf-ui && $SSH "docker exec -i $DEV_DB psql -U postgres" < supabase/verificacion/higiene_base_migraciones.sql
#    1b. Clasificación completa contra el repo. Se corre EN VPS2 (necesita Node y un checkout del repo con esta rama; no probado desde acá
#        porque el acceso a VPS2 no está disponible para los agentes). `--versiones` lista huérfanas y pendientes; con el PR #1238
#        mergeado, `reconciliar-base.mjs` separa además las «renumeradas» de las «sin equivalente».
! $SSH "cd <checkout-del-repo-en-VPS2> && node scripts/verificar-higiene-base.mjs --docker $DEV_DB --versiones"
! $SSH "cd <checkout-del-repo-en-VPS2> && node scripts/reconciliar-base.mjs --docker $DEV_DB --salida /root/reconciliacion-dev.txt"

# 2. Organización de prueba Org T019: simulacro y confirmación (el SQL aborta si tiene usuarios/empresas o no se llama «Org T…»).
#        El simulacro lista TODAS las tablas que arrastraría la cascada con filas (también las hijas de dominio.clientes, marcadas «[hija en cascada]»); si alguna fuera de la lista
#        permitida tiene filas, aborta y la nombra. Leé los NOTICE antes de confirmar.
! cd /root/msf-ui && $SSH "docker exec -i $DEV_DB psql -U postgres -v ON_ERROR_STOP=1" < supabase/verificacion/limpieza_dev_org_prueba.sql
! cd /root/msf-ui && $SSH "docker exec -i $DEV_DB psql -U postgres -v ON_ERROR_STOP=1 -v confirmar=1" < supabase/verificacion/limpieza_dev_org_prueba.sql

# 3. MSF-658: alinear el nombre de la fila 20261019120000 (simulacro y confirmación).
! cd /root/msf-ui && $SSH "docker exec -i $DEV_DB psql -U postgres -v ON_ERROR_STOP=1" < supabase/verificacion/limpieza_dev_registro_658.sql
! cd /root/msf-ui && $SSH "docker exec -i $DEV_DB psql -U postgres -v ON_ERROR_STOP=1 -v confirmar=1" < supabase/verificacion/limpieza_dev_registro_658.sql

# 4. «aplicada-manual» (13): verificar objeto por objeto (esperado: los tres devuelven lo indicado).
! $SSH "docker exec -i $DEV_DB psql -U postgres -tAc \"select count(*) from supabase_migrations.schema_migrations where name = 'aplicada-manual'\""
! $SSH "docker exec -i $DEV_DB psql -U postgres -tAc \"select count(*) from information_schema.columns where column_name = 'bloqueo_acceso_hasta'\""   # >= 1
! $SSH "docker exec -i $DEV_DB psql -U postgres -tAc \"select to_regprocedure('public.registrar_fallo_acceso(text)') is not null\""                    # t (ajustá la firma con \\df public.registrar_fallo_acceso)
#    Si falta algún objeto: no tocar la fila; el cron reaplica la migración con su nombre real en la próxima corrida (cada 10 min).

# 5. Repetir el diagnóstico del paso 1: sin organizaciones de prueba y sin huérfanas «sin equivalente».
```

Los dos SQL son **repetibles**: si ya no hay nada que hacer (la organización no existe, la fila ya tiene el nombre del repo) terminan sin error
con un `NOTICE`. Un error real (nombre inesperado, objeto ausente, datos de negocio) sí aborta y no cambia nada.

Esperado tras los pasos: sin `Org T…` vacías, la fila `20261019120000` llamada `productos_codigo_barras`, y las 13 «aplicada-manual»
con su objeto verificado. Qué diferencia de conteo queda (migraciones registradas contra archivos) es esperable: son las «renumeradas».

## MSF-772 y MSF-803

Los dos fueron «job `database` rojo ajeno al PR» en noviembre (3 tests de `contactos`, `envio_transporte` y foto; 2 de
`service_cliente_reparaciones`). Evidencia actual: el job `database` corre en verde sobre los PR a `dokploy` más recientes (por
ejemplo en #1003, run 44855088490, `database` pass 5m46s; y el merge de #1234 a `dokploy` tuvo CI verde). Los tres tests de 772
y los dos de 803 son parte de `pnpm test:db` y por eso quedan cubiertos por ese job: si volvieran a fallar, el job se pone rojo.
**No se encontró defecto vigente que corregir**; si reaparece, abrir un bug nuevo con el log del job.
