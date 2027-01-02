---
owner: tecnico
sources:
  - scripts/preflight-deploy-vps.mjs
  - scripts/deploy-vps.mjs
  - scripts/preparar-known-hosts-vps.mjs
  - scripts/verificar-staging-exitoso.mjs
  - infra/kestra/compose.estricto.yaml
  - infra/superset/compose.estricto.yaml
  - infra/nango/compose.estricto.yaml
  - .github/workflows/deploy-infraestructura-vps.yml
  - .github/workflows/migraciones-cloud.yml
  - .github/workflows/publicar-flows-kestra.yml
  - .github/workflows/promover-todo-a-produccion.yml
  - .github/workflows/worker-images.yml
  - .github/workflows/validate.yml
revisada: 2026-11-29
---

# Entornos y despliegue

## Desarrollo

Todo corre en la máquina, separado por producto: Refine, Supabase CLI, Kestra
y Superset. Es el entorno diario y no genera costo cloud adicional.

```powershell
pnpm dev:refine
pnpm dev:supabase
pnpm dev:kestra
pnpm dev:superset
pnpm dev:nango
```

## Entornos (Dokploy en VPS2, detrás de Traefik)

- **dev**: `https://dev.212-90-120-53.sslip.io` — se despliega al pushear a la rama `dokploy`.
- **stg**: `https://stg.212-90-120-53.sslip.io`.
- **prd**: `https://prd.212-90-120-53.sslip.io`.

La app web (Refine) y los servicios (Kestra, Superset, Nango, Supabase) corren en Dokploy (VPS2),
detrás de **Traefik**. **No se usa Vercel.**

Staging valida migraciones, permisos, workflows y conexión entre componentes sin tocar datos reales.

**Salida a internet:** el runtime Edge de cada entorno necesita salir a `dolarapi.com` (función `cotizacion-sugerida`, MSF-373). Sin esa salida la cotización sugerida muestra siempre «No pudimos consultar la cotización sugerida» y la carga manual sigue funcionando. La fuente es DolarApi (`https://dolarapi.com/v1/dolares/oficial`, dólar oficial, precio de venta; URL fija en `supabase/functions/cotizacion-sugerida/handler.ts`), con tiempo máximo de 5 s y sin redirecciones. Una función Edge nueva no queda registrada en el runtime de dev hasta recrear el stack (`Function not found`).

### Banderas de plataforma (MSF-363)

La migración `20270228300000_banderas_plataforma.sql` crea `public.banderas_plataforma` con dos banderas **apagadas por defecto** en cada entorno: `promociones_precio` y `precios_masivos`. Efecto del despliegue: hasta encenderlas, la tienda pública muestra el precio normal (sin precio tachado), la pantalla Promociones queda en modo solo-anular y «Actualizar precios» no aparece. Las promociones ya guardadas no se pierden: al encender la bandera vuelven a regir las que estén en su rango de fechas.

Las enciende el equipo técnico **a mano, por SQL, entorno por entorno**; **no** las enciende una migración ni el despliegue:

```sql
update public.banderas_plataforma set activa = true where clave in ('promociones_precio', 'precios_masivos');
```

Rige al instante (sin redesplegar). Para apagar de nuevo: el mismo `update` con `activa = false`. Después de encender, verificar en la tienda del entorno (precio tachado en una promoción vigente) y en Productos (botón «Actualizar precios»). Detalle en [`promociones-precio.md`](./promociones-precio.md) y [`precios-masivos.md`](./precios-masivos.md).

**`tienda_pedidos` (MSF-176, tienda compra y cuentas).** La migración `20270320100000_tienda_capacidad.sql` suma la bandera `tienda_pedidos`, **apagada por defecto en todo entorno**. Gobierna «Mi cuenta», favoritos, lista de pedido y presupuesto desde la tienda; apagada, las RPC de la épica responden un error genérico sin tocar datos y la tienda no dibuja nada de eso. **Solo se enciende en dev** (D-24) y **con el script**, no a mano: `node scripts/tienda-pedidos-dev.mjs encender|apagar|estado --entorno dev`, que se niega (mensaje en castellano y salida distinta de 0) si no recibe `--entorno dev` o si la conexión no es la de dev (`SUPABASE_DB_URL` con host de dev, un host declarado en `TIENDA_PEDIDOS_DEV_DB_HOSTS` o el contenedor `supabase_db_multistorefront-meli-supabase-dev`). Defensas: de la URL solo acepta `sslmode` y `connect_timeout` (rechaza `host`, `hostaddr`, `service`, `port`, `dbname`, `options`, varios hosts, `%` y varias `@`); borra del entorno del proceso `PGHOST`, `PGHOSTADDR`, `PGSERVICE`, `PGSERVICEFILE`, `PGPASSFILE`, `PGPORT`, `PGDATABASE`, `PGUSER`, `PGOPTIONS`, `PGSSLMODE`, `PGTARGETSESSIONATTRS`, `PGSYSCONFDIR`, `DOCKER_HOST` y `DOCKER_CONTEXT`; y, por URL **y por contenedor**, comprueba antes de escribir (consulta de solo lectura) que la base es dev: existe una organización «… (demo)» con el id fijo del seed (`0f5eed00-0000-4000-8000-000000000001` o `…0002`) o con uno declarado en `TIENDA_PEDIDOS_DEV_ORG_IDS`. **Staging y producción no se encienden en esta épica**: hacerlo requiere una decisión nueva con demanda medida. Detalle en [`tienda-compra-y-cuentas.md`](./tienda-compra-y-cuentas.md).

**`listas_precios` (F-PRE-14 y F-CLI-21).** La migración `20270340000000_listas_precios.sql` suma la bandera `listas_precios`, **apagada por defecto en todo entorno**. Apagada, «Guardar lista» y «Asignar» responden `55000`; archivar, restaurar y quitar la lista siguen permitidos. Desde las Fases 3 y 4 (`20270348000000` a `20270348000300`) la bandera también gobierna el **motor de precio**: **apagada, el precio es idéntico al de antes; encendida, un cliente con lista paga el precio de su lista** en el mostrador, los comprobantes y la tienda con cuenta web (precedencia en [Precios](precios.md#como-se-calcula-el-precio-con-una-lista-fases-3-y-4)). Apagarla es la reversión inmediata, sin migrar. **Decisión (MSF-977): se enciende en dev, solo en dev, con `pnpm listas:precios:dev encender --entorno dev` (script que se niega a operar fuera de dev); staging y producción no se encienden hasta que Nicolás lo decida, entorno por entorno.** Nota de activación: los borradores guardados antes de encender la bandera reciben un `40001` («El precio de la lista cambió: revisá el total y confirmá de nuevo») en su primera confirmación **solo si el cliente tiene lista asignada**; volver a guardar las líneas lo resuelve. Lo mismo al apagarla con borradores que ya tenían lista. Encender: `update public.banderas_plataforma set activa = true where clave = 'listas_precios';` (por SQL, el equipo técnico, dev → stg → prd). Ver [Precios](precios.md#listas-de-precios-f-pre-14-y-f-cli-21) y la guía de cierre [Listas de precios](listas-de-precios.md) (procedimiento de encendido paso a paso; la Fase 5 no encendió la bandera en ningún entorno).

**`margen_costos_fijos` (F-GAS-03).** Las migraciones `20270421000000` y `20270421000100` suman la bandera `margen_costos_fijos`, **apagada por defecto en todo entorno**, y las vistas de `analitica` de la medida «margen después de costos fijos». Apagada, la pestaña «Después de costos fijos» no se muestra y las vistas nuevas no devuelven filas; **ninguna cifra existente cambia** con la bandera apagada ni encendida. Antes de encender: aplicar las migraciones, importar el tablero (`pnpm superset:importar-dashboards`) y medir el `EXPLAIN` con datos reales. Encender: `update public.banderas_plataforma set activa = true where clave = 'margen_costos_fijos';` (por SQL, el equipo técnico, dev → stg → prd). Reversión inmediata, sin migrar: `activa = false`. Ver [Gastos](gastos.md#margen-despues-de-costos-fijos-fase-3-f-gas-03).

**`descuento_total` (MSF-1078, F-PRE-22 a F-PRE-25).** La migración `20270717000000_descuento_total_motor.sql` crea la bandera `descuento_total`, **apagada por defecto en todo entorno**, y **ninguna migración de la épica la enciende** (tampoco `20270718020000_descuento_total_documentos.sql`, la de F-PRE-25). La enciende el equipo técnico **a mano, por SQL, entorno por entorno** (con el rol `postgres` o la `service_role`; ningún rol de la aplicación puede cambiarla desde el panel), en este orden y verificando cada entorno antes del siguiente: **desarrollo → staging → producción**.

```sql
-- Encender (rige al instante, sin redesplegar)
update public.banderas_plataforma set activa = true where clave = 'descuento_total';
-- Apagar (vuelta inmediata al precio de antes, sin migrar ni tocar datos)
update public.banderas_plataforma set activa = false where clave = 'descuento_total';
```

Antes de encender: al menos una tienda con el interruptor «Activado» y sus tramos cargados en Ventas → Configuración de ventas → «Descuentos por monto» (sin tramos o con la tienda apagada no cambia ningún precio). Después de encender, verificar en el entorno: vender con un total que alcance un tramo (la línea dice «Por monto −N %» y la frase del total), copiar el presupuesto, facturarlo y emitir una nota de crédito parcial. **Qué pasa con lo ya guardado:** los comprobantes y presupuestos guardados no se tocan (ni al encender ni al apagar ni al editar los tramos). Al **encender**, solo los **borradores de factura sin origen de presupuesto** guardados antes reciben **una vez** un `PT412` («Los precios cambiaron…») en su primera confirmación, y solo si la tienda tiene tramos y el total alcanza uno: basta volver a guardar las líneas. Los presupuestos no se confirman, y una factura nacida de un presupuesto sale de la guarda por su origen. Al **apagar** no hay rechazo: la guarda no actúa con la bandera apagada y lo guardado conserva su precio con el tramo; la bandera apagada solo deja de aplicar tramos en los cálculos nuevos. Al encender o apagar con ventas abiertas, avisar a los cajeros. Detalle del motor, la copia, la factura y la nota de crédito en [Precios](precios.md).

**Gate de `promociones_precio` (MSF-816):** desde que el mostrador y los comprobantes cobran la promoción, encender la bandera cambia el precio cobrado además del mostrado. Orden **dev → stg → prd**, cada entorno verificado antes del siguiente. Estado al 2026-11-14: dev **encendida** (desde 2026-11-13), stg y prd **apagadas**. **No encender `promociones_precio` en PRD antes de que la épica esté en dev y verificada** (promoción cobrada en mostrador y comprobante, nota de crédito, vencimiento a mitad de venta, bandera apagada idéntica). Al encender o apagar con ventas abiertas, avisar a los cajeros (S6 = MSF-937).

### Avisos de faltantes (MSF-161)

Despliegue de la épica de avisos de `/ventas/faltantes` en un entorno. **Orden**: (1) migraciones (hasta `20270306130000`), (2) secretos, (3) Edge Function `enviar-aviso-faltante` y las que comparten `_shared/` (`enviar-correo-proveedor`, `enviar-resumen-reposicion`, `solicitar-acceso`), (4) flow `avisos-faltantes` de Kestra, (5) panel. Una Edge Function nueva con la base sin migrar responde 503 `base_no_migrada` sin tomar nada.

Secretos por entorno (nunca en Git; plantillas en `supabase/functions/.env.example` e `infra/kestra/.env.example`):

| Dónde | Variable | stg / prd |
|---|---|---|
| Edge Functions | `SMTP_HOST`, `SMTP_FROM`, `SMTP_USER`, `SMTP_PASS` | datos reales del relay (hoy dev usa un buzón de pruebas sin credenciales) |
| Edge Functions | `SMTP_PORT` | `465` (vacío = 465). 587/STARTTLS **no** funciona con la librería actual |
| Edge Functions | `SMTP_TLS` | `true` (obligatoria; con otro valor o ausente la función responde 503 `configuracion_smtp` y no envía) |
| Edge Functions | `SMTP_PERMITIR_INSEGURO` | **no definir**: solo local/dev con buzón de pruebas |
| Edge Functions | `SMTP_SONDEO` | opcional (`false` lo desactiva) |
| Edge Functions | `AVISOS_FALTANTES_TOKEN` | secreto real, el mismo que Kestra |
| Kestra | `AVISOS_FALTANTES_URL`, `AVISOS_FALTANTES_APIKEY`, `SECRET_AVISOS_FALTANTES_TOKEN` | URL alcanzable desde Kestra, clave anon, token **en base64** (decodificado = `AVISOS_FALTANTES_TOKEN`) |

El flow `infra/kestra/flows/avisos-faltantes.yml` se publica con el workflow de publicación de flows (staging por push, producción por `workflow_dispatch`, ver *Publicación de flows de Kestra*). Si un entorno no tiene el secreto o el flow, los avisos quedan «En cola» sin salir. Verificación posterior: avisar un faltante de prueba y comprobar que pasa a «Avisado» y que llega un solo correo con las tildes y el «·» bien. Si se toca `_shared/correo.ts` o `_shared/smtp.ts`, correr antes `smtp-real.deno.ts` (ver `docs/ventas-faltantes-avisos.md`).

### Relay SMTP del servidor (MSF-532)

El correo de negocio sale por el SMTP de Supabase Auth (`GOTRUE_SMTP_*`) y el de las Edge Functions
(`SMTP_*`): sin relay configurado en el VPS **no sale correo**. Para que el mensaje llegue a una casilla
externa hacen falta además los registros DNS **SPF** y **DKIM** del remitente (entregabilidad, no sólo
salida).

Estado al 2026-11-14: **pendiente** en stg y prd (el repo no registra un relay configurado y no hay
entrega verificada).
Dueño: infraestructura/Nicolás. La corrida de verificación y su registro están en
[Verificación de salida del correo](verificacion-salida-correo.md) y quedan trazados como **MSF-532**
(Tarea `seguimiento` a crear en el tracker).

## Producción

- `apps/web`: app web (Refine) en Dokploy (VPS2), detrás de Traefik. La imagen sirve
  `apps/web/nginx.conf`: el `index.html` va con `Cache-Control: no-cache` (el navegador
  revalida y baja el bundle nuevo en cada deploy) y los assets con hash, con cache
  inmutable de 1 año. Como el HTML referencia el hash del bundle, no hace falta invalidar
  nada a mano (evita el «no aparece la pantalla nueva» hasta un Ctrl+Shift+R).
  También proxea `/robots.txt` y `/sitemap.xml` a la Edge Function `tienda-seo` (F-TDA-21): la
  URL de Supabase y la clave pública se toman de los `ARG VITE_SUPABASE_URL` /
  `VITE_SUPABASE_PUBLISHABLE_KEY` del build de la imagen (ver `docs/tiendas-online.md`); el build falla si alguno queda vacío.
  **Son OBLIGATORIOS**: `apps/web/Dockerfile` solo lo construye Dokploy (ningún compose ni workflow del repo lo hace; `infra/refine/compose.yaml`
  es de desarrollo con Vite y los workflows construyen solo imágenes de workers), así que en la aplicación de Dokploy de `apps/web` y en
  cada preview hay que definir los *build args* `VITE_SUPABASE_URL` y `VITE_SUPABASE_PUBLISHABLE_KEY` (además de `VITE_PANEL_HOSTS`).
  Esas rutas van con caché de nginx (5 min, clave por host) y límite de pedidos por IP + host (20 r/s, ráfaga 100) y por IP (100 r/s, ráfaga 200); como nginx queda
  detrás de Traefik, la IP real se toma de `X-Forwarded-For` desde los rangos privados de la red del proxy. Requisito: Traefik debe pasar
  `X-Forwarded-For` con la IP del cliente (el repo no define su `trustedIPs`/`forwardedHeaders`); con Cloudflare u otro proxy delante hay
  que sumar sus rangos a `set_real_ip_from` y usar `real_ip_header CF-Connecting-IP`.
- `supabase/`: proyecto Supabase Cloud de producción mediante migraciones.
- `infra/kestra/compose.yaml`: Kestra en el VPS, detrás de HTTPS/reverse proxy.
- `infra/superset/compose.yaml`: Superset en el VPS, detrás de HTTPS/reverse proxy.
- `infra/playwright/compose.yaml`: solo para desarrollo local
  (`pnpm dev:playwright`). **No** es un producto de plataforma compartido
  como Kestra/Superset/Nango — cada cliente corre su propia instancia
  dedicada de Playwright (decisión tomada y documentada en el producto
  derivado), así que `scripts/deploy-vps.mjs` no lo despliega al VPS
  central. `docs/architecture.md` ya dejaba esto como pregunta abierta;
  tratarlo como compartido en el mecanismo de CI de
  `20261003-105444-cicd-staging-produccion` chocó en T025 contra una
  instancia dedicada real ya corriendo en el mismo puerto.
- `infra/nango/compose.yaml` + `infra/nango/compose.vps.yaml`: Nango
  self-hosted en el VPS, incluido en `scripts/deploy-vps.mjs`, detrás de
  HTTPS/reverse proxy propio del producto derivado — el callback OAuth
  (`NANGO_SERVER_URL`/`NANGO_PUBLIC_SERVER_URL`) necesita ese dominio; el
  template no provee el reverse proxy en sí (spec
  `20260930-153545-conexiones-oauth-nango`,
  [guía de adopción](./adoptar-conexiones-oauth.md)).
- Los workers se agregan como su propio Compose cuando exista un caso concreto.

`scripts/deploy-vps.mjs` corre `docker compose pull --ignore-buildable` seguido de
`docker compose build` por producto antes de `up -d`: un servicio con `image:` se baja
del registro, uno con `build:` (como `superset-init`) se compila desde su Dockerfile —
sin esto, el deploy fallaba al toparse con el primer producto que no tiene de dónde
bajarse. El script usa `fileURLToPath(import.meta.url)` en vez de `import.meta.dirname`
porque corre contra el Node preinstalado del VPS, no necesariamente ≥20.11.

No se promueven bases copiando datos. Se promueven código, migraciones y
configuración; las credenciales son distintas en cada entorno.

## Servidores de organización

Supabase, Kestra, Refine y Superset siguen siendo instancias centrales
compartidas; cada worker de integración se ejecuta, en cambio, en el
servidor aislado de su organización. El alta de ese servidor es un
procedimiento manual: hoy no requiere ni justifica una herramienta de
aprovisionamiento propia.

1. Preparar el VPS de la organización con Docker y `sshd`. Crear un usuario
   de despacho acotado para Kestra, restringido a la operación del worker;
   no usar una cuenta administrativa general del VPS.
2. Registrar desde la pantalla de superadmin
   `apps/web/src/pages/servidores/create.tsx` la organización, host, puerto
   SSH, usuario y credencial SSH de ese usuario. La llamada
   `private.aprovisionar_servidor_organizacion` crea el rol de base de datos
   `worker_*` limitado a esa organización y guarda tanto la credencial SSH
   como la de base en Supabase Vault.
3. Copiar y almacenar de forma segura la contraseña del rol de base de datos
   que la pantalla muestra una sola vez. No se puede volver a obtener en texto
   plano: queda cifrada en Vault y solo se usa durante el despacho.
4. Verificar el alta con el flujo de prueba de
   `specs/013-orquestacion-multi-organizacion/quickstart.md`: Kestra debe
   conectar por SSH, descargar la imagen del worker desde GHCR y ejecutarla
   en ese VPS, no en la infraestructura central.

### Continuidad tras restaurar un backup

Si se restaura una copia de la base compartida en un proyecto Supabase distinto,
las credenciales cifradas de Vault no son recuperables. La respuesta operativa
aceptada es reconectar cada sistema externo y volver a aprovisionar cada
servidor de organización para generar sus nuevas credenciales SSH y de base.
No se debe intentar copiar ni reconstruir claves de cifrado desde el backup.

Las **suscripciones a avisos de la API pública** (`public.api_suscripciones`) también guardan su secreto de firma en
Vault: tras un restore en otra instancia quedan con un secreto ilegible y los avisos no se pueden firmar. La salida es
**rotar el secreto de cada suscripción** (Administración → API → Suscripciones a avisos → *Rotar secreto*, o
`public.rotar_secreto_suscripcion_api`), que crea un secreto nuevo en el Vault de la instancia nueva, y entregárselo a
cada cliente. El secreto ilegible que queda como «anterior» se ignora y se purga a las 24 horas.

## CI

`.github/workflows/validate.yml` corre por defecto en un runner self-hosted (no en
`ubuntu-latest`), para no depender de la cuota de minutos de GitHub Actions; el `runs-on` sale de las variables de repo `CI_RUNS_ON_PR`
(PR) y `CI_RUNS_ON_PESADO` (jobs pesados), con self-hosted como valor por defecto (`docs/control-ci.md`).
Vive en `infra/runner/` (`pnpm dev:runner` / `pnpm dev:down:runner`), como
cualquier otro producto — un contenedor Docker, no un proceso nativo del
sistema operativo.

La imagen (`infra/runner/Dockerfile`) es genérica: no tiene nada específico
de este proyecto adentro, solo Node/pnpm/Docker CLI/el runner de GitHub. Lo
que ata un contenedor a un repo puntual son las variables de entorno
(`RUNNER_REPO`, `RUNNER_NAME`, `RUNNER_LABELS` en `infra/runner/compose.yaml`
y `GH_RUNNER_PAT` en `.env`) — para reutilizarlo en otro proyecto, se copia
la carpeta tal cual y solo cambia `RUNNER_REPO`.

Desde el lote 99 (MSF-703/704) los jobs ya **no** corren con el socket de Docker del host: un supervisor (el único que ve el PAT) lanza un contenedor nuevo por job,
que corre como usuario no root, con su propio daemon de Docker (runtime sysbox) y se destruye al terminar; hay un pool de PR (`infra/runner/compose.yaml`) y otro de deploy
(`infra/runner/compose.deploy.yaml`). Diseño, runbook para recrearlos y acciones pendientes: `docs/endurecimiento-infra.md`.

Detalle a tener en cuenta: dentro del contenedor del runner, `127.0.0.1` es el contenedor mismo, no el host. El stack de Supabase de los
jobs corre en el daemon interno y publica sus puertos en el propio contenedor, así que `host.docker.internal` se resuelve al loopback del
contenedor (`extra_hosts` del Compose) y `pnpm test:db:ci` conecta por ahí.

### Réplicas, memoria, red y store de pnpm del runner

Spec: `specs/20260925-221701-optimizar-runners-locales/` (research con la
medición y el análisis de concurrencia). Variables en `.env` (todas opcionales,
con default en `infra/runner/compose.yaml`; contrato en
`specs/20260925-221701-optimizar-runners-locales/contracts/variables-runner.md`):

- `RUNNER_REPLICAS` (default `3`, son las «ranuras» del supervisor): cuántos jobs de este repo corren a la vez.
  Cada corrida de Validate usa tres runners (application, infrastructure,
  database) más uno para `Verificar alcance de plataforma`. Conviene bajarla a
  `1` o `2` cuando hay varios agentes activos con sus stacks (Supabase, Kestra)
  levantados, cuando `docker stats` muestra la memoria del host cerca del
  límite, o cuando la red es un Wi-Fi compartido y lento. Con menos réplicas
  los jobs esperan en cola y el CI de un PR tarda más, pero no se cae. `0` no
  levanta runners de este repo (útil para liberar la máquina sin borrar
  nada). Un valor no numérico o negativo hace fallar `docker compose`.
- `RUNNER_MEMORY_LIMIT` (default `6g`): tope de memoria de cada réplica. Cubre
  lo que corre dentro del runner (pnpm, `tsc`, `vite build`, `vitest`,
  `pg_prove`) y el stack de Supabase del CI, que ahora corre en el daemon interno del contenedor. Si un job lo supera, el step falla con código 137
  (OOM); subirlo en `.env` y recrear.
- `RUNNER_CPU_LIMIT` (default `2`, `0` = sin tope): tope de CPU por réplica.
  Evita que un job (vitest es multi-núcleo) se coma la máquina y deje sin CPU a
  los otros runners, a los stacks de Supabase y a los agentes. Ver
  `docs/control-ci.md`.
- `RUNNER_PIDS_LIMIT` (default `4096`, `-1` = sin tope): tope de procesos por
  réplica (`deploy.resources.limits.pids`). `init: true` cosecha los zombis, pero no frena un
  fork-bomb ni un chrome-headless que no cierra sus hijos; con el tope, el
  contenedor falla (`fork: retry: Resource temporarily unavailable`) sin agotar
  los PIDs del host. Surte efecto al **recrear** los runners
  (`docker compose up -d --force-recreate`), no con solo mergear el cambio.
- `RUNNER_PNPM_NETWORK_CONCURRENCY` (default `16`): descargas simultáneas de
  cada `pnpm install` en el runner (pnpm usaría 64 en una máquina de 12
  núcleos). El runner fija además `pnpm_config_fetch_retries=5` para
  reintentar cortes como `ECONNRESET`, y `pnpm_config_fetch_timeout=600000`
  (10 min por descarga): el binario opcional `@supabase/cli-linux-x64` pesa
  57 MB y con el timeout de 60 s nunca terminaba de bajar en un Wi-Fi lento,
  así que cada install lo reintentaba sin llegar a guardarlo.
- `RUNNER_JOBS_NETWORK_PR` / `RUNNER_JOBS_SUBNET_PR` (y `_DEPLOY`): red dedicada de los jobs de cada pool (por defecto `platform-runner-jobs-pr` 172.29.250.0/24 y `platform-runner-jobs-deploy` 172.29.251.0/24); el supervisor la crea y el firewall la aísla (`docs/endurecimiento-infra.md`).

**Store propio por contenedor.** El runner exporta `pnpm_config_store_dir=/home/runner/.pnpm-store` y `pnpm_config_cache_dir=/home/runner/.cache/pnpm`,
dentro del contenedor: ya no hay volumen compartido entre réplicas, productos ni con el pool de deploy (MSF-704), así que el código de un PR no puede
dejar paquetes que ejecute luego un job de deploy. El costo es descargar de nuevo al recrear el contenedor. `pnpm store prune` ya no necesita coordinarse con otros runners.

**Recrear los runners corta los jobs en curso.** Antes de `pnpm dev:runner`
tras cambiar alguna de estas variables, verificar que ninguno esté ocupado:

```bash
gh api repos/<owner>/<repo>/actions/runners \
  -q '.runners[] | select(.status=="online") | "\(.name) busy=\(.busy)"'
```

Adopción en productos derivados: `docs/adoptar-runners-locales.md`.

### Stack de Supabase propio del CI

Como el runner comparte el Docker del host con los stacks de desarrollo (el
del template y los de cada producto derivado), el job `database` **nunca**
usa el `project_id` ni los puertos de `supabase/config.toml`. Antes se
reutilizaba el stack de desarrollo del template (5434) y `db:reset:ci` lo
borraba en cada PR, también en los PR del producto que copió el workflow (ver
`.specify/bugs/ci-supabase-desarrollo-compartido/`).

- `pnpm db:ci:preparar` (`scripts/supabase-ci.mjs preparar`) genera
  `.supabase-ci/supabase/` (ignorado por Git) con una copia de `supabase/` y un
  `config.toml` reescrito: `project_id = "ci-<repo>"` (o `ci-rN-<repo>` para la ranura `N`) y cada
  puerto `p` convertido en `20000 + ranura*6000 + p % 10000`. En el template queda
  `ci-automation-platform-template` con la base en 25434; en
  estudio-contable-automation (desarrollo en 6434), `ci-estudio-contable-automation`
  con la base en 26434. Como los stacks de desarrollo ya usan puertos
  distintos entre sí, los del CI tampoco chocan. Se genera un archivo aparte
  porque `config.toml` no admite `env()` en los puertos (excepción FR-006 de
  la spec 015). Migraciones y seed quedan desactivados en ese `start`: los
  aplica `db:reset:ci`.
- `supabase start --workdir "$SUPABASE_CI_WORKDIR" -x …` levanta sólo lo que
  usan los pgTAP (Postgres, Auth y Storage; sin Kong ni PostgREST, que
  además no podrían validar `dominio` antes de que `db:reset:ci` aplique las
  migraciones, y cuyo health-check por `127.0.0.1` no llega desde el runner). Para inicializar
  el stack, el CLI se conecta a `127.0.0.1:<puerto>`, que dentro del runner es
  el propio contenedor. Por eso, mientras dura el `start`, corre
  `scripts/supabase-ci.mjs puente`, que reenvía sólo el puerto derivado del CI
  hacia `host.docker.internal`. El CI anterior nunca lo necesitó porque no
  levantaba nada: encontraba el stack de desarrollo ya corriendo.
- `pnpm db:reset:ci` y `pnpm test:db:ci` pasan primero por la guarda
  `scripts/supabase-ci.mjs verificar`. La guarda aborta si falta
  `SUPABASE_DB_PORT` o `SUPABASE_CI_PROJECT_ID` (no hay puerto por defecto),
  si el project_id o el puerto son de desarrollo o no son los derivados para la
  **ranura declarada** (`SUPABASE_CI_RANURA`), o si el contenedor que publica ese
  puerto no es exactamente `supabase_db_ci-<repo>` (o `supabase_db_ci-rN-<repo>`).
- **Ranuras del stack (S3a, FEAT-134):** varias corridas del job `database` del
  mismo repo pueden convivir sin pisarse. Antes había **una sola** pila y un
  `concurrency: group: supabase-ci-<repo>`; al entrar una tercera corrida, GitHub
  **cancelaba** la pendiente (BUG-179) y la historia quedaba frenada. Ahora el
  job **no** usa `concurrency`: antes de levantar el stack, `scripts/supabase-ci.mjs
  reclamar` reserva una **ranura** (`ci-rN-<repo>` + su rango de puertos) con un
  `mkdir` atómico en `/pnpm/.ci-locks` — el volumen pnpm que ya comparten todas las
  réplicas del runner. Si no hay ranura libre (hasta 5; `SUPABASE_CI_RANURAS`), el
  job **espera** (`SUPABASE_CI_LOCK_MIN`, 20 min) en vez de que lo cancelen; al
  terminar (siempre), `liberar` la suelta. Un lock huérfano (job que murió sin
  liberar) se recicla a los `SUPABASE_CI_LOCK_TTL_MIN` (75 min; el job tiene
  `timeout-minutes: 40`).
- El stack del CI **se mantiene entre corridas** (por ranura) para que el arranque
  sea rápido. No guarda datos de nadie: cada corrida lo resetea. Como
  un `start` sobre un stack ya levantado no relee `config.toml`, después de
  cambiar esa configuración hay que bajarlo a mano:
  `supabase stop --project-id ci-<repo> --no-backup` (o `ci-rN-<repo>`).
- Adopción en productos derivados: `docs/adoptar-ci-base-aislada.md`.

### Deploy de infraestructura del VPS (staging → producción)

`.github/workflows/deploy-infraestructura-vps.yml` (spec
`20261003-105444-cicd-staging-produccion`) corre `pnpm deploy:vps -- <entorno>`
sin que nadie se conecte por SSH a mano. El job controla el Docker remoto
del VPS con `DOCKER_HOST=ssh://usuario@host`, usando una clave SSH (secret
`VPS_SSH_PRIVATE_KEY`, mismo patrón que `SECRET_ORQUESTACION_SSH_PRIVATE_KEY`
de la spec 014) cargada en un `ssh-agent` efímero del job. El archivo
`.env.<entorno>` que `scripts/deploy-vps.mjs` sigue exigiendo (sin cambios
de código) se sintetiza en el workspace del job desde el secret
`VPS_DEPLOY_ENV` — nunca vuelve a persistir en el filesystem del VPS. Mismo
gate que el resto de esta spec: `staging` dispara en cada push relevante;
`production` solo corre si alguien lo dispara a mano desde Actions
(`workflow_dispatch`) — alternativa sin costo a required reviewers, que
necesita un plan de pago no disponible aquí (ver tasks.md T027).
`infra/runner/Dockerfile` agrega `openssh-client` para poder usar
`DOCKER_HOST=ssh://...`. Detalle de diseño en
`specs/20261003-105444-cicd-staging-produccion/research.md` §1-2 y
`contracts/cli-deploy-vps-ci.md`.

### Import de dashboards de Superset (versionados, automático en el deploy)

`infra/superset/importar-dashboards.mjs` importa los dashboards versionados
bajo `infra/superset/dashboards/<producto>/` contra la instancia de Superset
de un entorno, autenticando vía la API REST de Superset (login + CSRF token).
Dos modos:

- `--directorio infra/superset/dashboards/rentabilidad`: empaqueta los YAML
  con `infra/superset/empaquetar-dashboards.mjs` (sustituye el host de la
  base y excluye `reportes.json`) y los importa. Es el modo que usa el
  despliegue de infraestructura (`deploy-infraestructura-vps.yml`) en cada
  push que toca `infra/superset/dashboards/**`, después de `pnpm deploy:vps`.
- `--source <paquete.zip>`: mantiene el contrato manual de la spec
  `20261003-105444-cicd-staging-produccion` para un paquete ya exportado.

El import registra además, de forma idempotente, los reportes de
`reportes.json` en `public.reportes` con su `seccion` (p. ej.
`rentabilidad`), siempre que el Environment defina `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY` y `SUPERSET_REPORTE_CREADO_POR` (UUID de un
usuario existente). La service-role key se usa solo server-side en este
script; nunca en el navegador. Si faltan, los dashboards igual se importan y
el log avisa que no se registraron reportes. Las contraseñas de las bases
viajan en el campo `passwords` del import desde
`SUPERSET_ANALITICA_DB_PASSWORD`; no se versionan. El rol `superset_analitica`
nace `nologin` y sin contraseña en la migración; `pnpm db:migrar:cloud` lo
habilita (`alter role ... with login password`) con esa misma variable, que
debe existir también como secret de los Environments `migraciones-cloud-*`, y
falla si falta. Si `psql` falla o no está en el runner después de `db push`, las
migraciones ya quedaron aplicadas y el rol sigue `nologin`: se reintenta
`pnpm db:migrar:cloud` completo (es idempotente). El paquete que se importa a
Superset lleva una carpeta raíz `dashboard_export_<producto>/` (Superset descarta
el primer componente de cada ruta). El deploy falla si falta
`SUPERSET_URL`, tanto en producción como en staging (MSF-713; antes staging solo avisaba), y lo mismo vale para el `superset-init` posterior a la importación. `reportes.json` de rentabilidad queda
vacío hasta que F-REN-02/F-REN-03 agreguen sus dashboards.

Ver `docs/adoptar-cicd-staging-produccion.md` y
`specs/20261023-170000-rentabilidad-margen/contracts/analitica-margen.md`.

### Publicación de flows de Kestra (staging → producción)

`.github/workflows/publicar-flows-kestra.yml` (spec
`20261003-105444-cicd-staging-produccion`) publica todos los flows de
`infra/kestra/flows/*.yml` contra el Kestra de cada entorno corriendo
`infra/kestra/desplegar-flow.mjs` sin ningún cambio de código — ya aceptaba
credenciales y URL por variable de entorno o flag. `id` y `namespace` se
leen del propio YAML de cada flow. Mismo gate que el resto de esta spec:
`staging` por push, `production` solo por `workflow_dispatch` manual.
Secrets por Environment: `KESTRA_BASIC_AUTH_USERNAME`,
`KESTRA_BASIC_AUTH_PASSWORD`, `KESTRA_PUBLIC_URL`.

### Retiro de un flow y de su Edge Function (MSF-853)

Publicar no borra nada: un flow que sale del repo sigue disparando en los
entornos donde ya estaba publicado, y si la función que llama ya no existe
falla en cada corrida. Por eso el repo lleva la lista de flows retirados:

- `infra/kestra/flows-retirados.txt`: una línea por flow, `<namespace>/<id>`
  (los comentarios y las líneas vacías se ignoran). El mismo workflow de
  publicación borra los de la lista en cada entorno después de publicar
  (`infra/kestra/desplegar-flow.mjs --retirar`); borrar uno que ya no está
  no falla (404 = «ya no estaba»). La línea se queda: es el registro de que ese
  flow no debe volver a existir.
- A mano, en un entorno (con `KESTRA_BASIC_AUTH_USERNAME` y
  `KESTRA_BASIC_AUTH_PASSWORD` exportadas, o con `--username`/`--password`):
  `pnpm kestra:deploy-flow -- --borrar --namespace <ns> --flow-id <id>
  --kestra-url <url>`.

La Edge Function que ese flow llamaba se baja **aparte y por entorno** (las
funciones se despliegan a mano con el CLI de cada entorno; no hay CI que las
borre):

```bash
# en el workdir del CLI del entorno (/root/supabase-stg, /root/supabase-prd)
supabase functions delete <nombre-de-la-funcion> --project-ref <ref-del-entorno>
supabase secrets delete <secreto-de-la-funcion> --project-ref <ref-del-entorno>  # si quedó
```

Y hay que sacar del `infra/kestra/.env` del entorno las variables que solo
usaba ese flow, y volver a desplegar Kestra (`pnpm deploy:vps -- <entorno>`):
`infra/kestra/compose.yaml` ya no las pasa.

**Orden**: primero el flow y la función, después la migración que borra lo que
usaban. Al revés, el flow queda llamando RPC inexistentes (502/404) y falla en
cada corrida.

**Obligatorio en dev, stg y prd, ANTES de que la migración llegue al entorno.**
La migración (`20270306140000`, MSF-853) borra las tres RPC que el flow
`platform.consultas/avisos-consultas` llama cada minuto. Cuándo llega a cada
entorno:

- **dev**: el cron de migraciones aplica `supabase/migrations/**` apenas se
  mergea a `dokploy`. `--retirar` solo corre en `main` vía
  `publicar-flows-kestra.yml`, así que **nada retira el flow de dev**: hay que
  hacerlo a mano antes del merge a `dokploy` (ver abajo).
- **stg**: el flow se retira cuando el push a `main` corre
  `publicar-flows-kestra.yml`, y las migraciones cloud corren en el mismo push
  (`migraciones-cloud.yml`): no hay orden garantizado entre ambos workflows.
  Retiralo a mano antes de mergear a `main`.
- **prd**: ídem, con el flow retirado a mano (o el paso de producción de
  `publicar-flows-kestra.yml`) antes de disparar el job de producción de
  `migraciones-cloud.yml`.

Retiro a mano del flow (sin secretos en el comando; las credenciales van por
entorno desde el `infra/kestra/.env` del VPS del entorno):

```bash
# dev (Kestra local del VPS1 en 127.0.0.1:9082; en stg/prd, la KESTRA_PUBLIC_URL del entorno)
export KESTRA_BASIC_AUTH_USERNAME=... KESTRA_BASIC_AUTH_PASSWORD=...   # leerlas de infra/kestra/.env, no pegarlas en el historial
pnpm kestra:deploy-flow -- --borrar --namespace platform.consultas --flow-id avisos-consultas \
  --kestra-url http://127.0.0.1:9082
# equivalente, con el manifiesto del repo:
node infra/kestra/desplegar-flow.mjs --retirar --manifiesto infra/kestra/flows-retirados.txt \
  --kestra-url http://127.0.0.1:9082
```

Es idempotente (404 = «ya no estaba»). La Edge Function `enviar-aviso-consulta`
se baja aparte con el CLI del entorno (ver arriba); en dev, al no haber CI que
la borre, queda registrada pero ya nadie la llama.

**Si no se hace**: la migración se aplica igual (no depende del flow) y el
entorno queda funcionando, pero el flow viejo sigue publicado y dispara cada
minuto contra RPC inexistentes: una ejecución fallida por minuto en Kestra
(ruido de alertas, sin pérdida de datos, porque el alta de consultas ya no
encola en esa cola) hasta que se retire. Es reversible: retirar el flow en
cualquier momento corta el ruido.

Antes de aplicar una migración que borra una cola de avisos, mirá que no
quede nada sin enviar (`select estado, count(*) from <cola> group by 1;`). Si
quedara algo, ese aviso nunca sale: la cola que lo custodiaba es la que se
borra. MSF-853: la migración `20270306140000` aborta sola si encuentra avisos
`pendiente` o `fallido`; hay que resolverlos a mano y volver a aplicar.

### Migraciones cloud (staging → producción)

**Hook de bloqueo de intentos (migración `20261014100000`, MSF-470) — ACTIVADO (2026-10-15):** en los
entornos self-hosted (STG y PROD, VPS2) el hook no se activa por migración: se habilita en la config de
GoTrue del entorno (`GOTRUE_HOOK_PASSWORD_VERIFICATION_ATTEMPT_ENABLED=true` y
`GOTRUE_HOOK_PASSWORD_VERIFICATION_ATTEMPT_URI=pg-functions://postgres/public/verificar_intento_acceso`) y se
verifica con el checklist de `docs/tecnico/acceso.md` («Activación por entorno (checklist)»). **Verificado en STG y PROD**
(5 intentos fallidos + 6.º correcto → rechazo; el cuerpo era «Demasiados intentos…» y desde `20270606000000` es el de credenciales inválidas de GoTrue). Persistido en el `supabase/config.toml` del
workdir del Supabase CLI de cada entorno (`/root/supabase-stg`, `/root/supabase-prd`).

`.github/workflows/migraciones-cloud.yml` (spec
`20261003-105444-cicd-staging-produccion`) aplica `supabase/migrations/**`
contra el proyecto Supabase cloud de cada entorno con `scripts/migrar-supabase-cloud.mjs`
(`supabase db push --db-url`). Ya no es un paso manual: push a `main` dispara
el job `staging` automáticamente; el job `production` corre bajo el GitHub
Environment `migraciones-cloud-production` solo cuando alguien lo dispara a
mano desde la pestaña Actions (`workflow_dispatch`) — alternativa sin costo
a required reviewers, que necesita un plan de pago no disponible aquí (ver
tasks.md T027 de la spec).
`SUPABASE_DB_URL` es un secret por Environment — una cadena de conexión
acotada al proyecto, no un access token de cuenta. El script separa la contraseña de la URL y la pasa por `PGPASSWORD` (no por `argv`, visible en `ps`); `redactError` también enmascara esa contraseña si algún mensaje la imprime suelta. Antes de aplicar nada,
`scripts/validar-migraciones-aditivas.mjs` rechaza cualquier migración
destructiva (`DROP TABLE`/`COLUMN`, `TRUNCATE`) que no documente su
Reversión — misma convención ya vigente en `supabase/migrations/` (un
comentario de encabezado con la palabra "Reversión" y los pasos para
deshacerla), ignora los `DROP` que ya viven comentados como esa
instrucción. No flaguea `ALTER TABLE ... DROP CONSTRAINT/DEFAULT/NOT NULL`
(redefinir un constraint no destruye datos) — corregido tras un falso
positivo real contra `20261003183000_esperando_aprobacion_ia.sql` durante
la validación end-to-end de esta capacidad. Detalle de diseño y
alternativas descartadas en
`specs/20261003-105444-cicd-staging-produccion/research.md`.

### Migraciones self-hosted (DEV)

En DEV la base es self-hosted y el cron `migrar-supabase-vps.sh` (orquestador, cada 10 min)
aplica las pendientes de la rama `dokploy` y las registra en
`supabase_migrations.schema_migrations`. Reglas (BUG-229/BUG-231):

- **Una versión es inmutable**: si el contenido de una versión ya publicada cambia, el
  registro y el archivo discrepan y la migración NO se aplica (pasó con `20261019120000`,
  que dejó la app sin `dominio.tiendas`). Para corregir se usa una versión nueva y mayor.
- **El DDL es idempotente**: `ADD COLUMN IF NOT EXISTS`, `DROP ... IF EXISTS`,
  `CREATE INDEX IF NOT EXISTS`, para que una aplicación parcial no trabe el reintento.
- **La cola no se frena en silencio**: el aplicador sigue ante un error "ya existe" y deja
  el estado en `runs/migraciones-estado.json`; el watchdog alerta si la racha de fallas
  reales es ≥ 2.
- **Chequeo en CI**: `pnpm migraciones:check` (corre dentro de `docs:check`) bloquea
  versiones duplicadas, reusadas o editadas, y DDL no idempotente en migraciones nuevas.

- **Higiene de la base viva**: `node scripts/verificar-higiene-base.mjs --docker <contenedor> --versiones` (solo lectura) detecta
  deriva entre el repo y el DEV (migraciones huérfanas, FK sin índice, RLS sin política, `search_path` de funciones definer);
  el runbook de reconciliación está en [higiene-base-datos.md](higiene-base-datos.md).

## Promoción simple

### Verificación previa de promoción: secreto `visitante_hmac` (DEV → STG → PRD)

`private.hmac_visitante` (usado por `visitante_hash` y `visitante_publico`) exige el secreto `visitante_hmac` de Vault. Lo
crea la migración `20270323100200` (`private.inicializar_visitante_hmac()`); si falta en el entorno destino (Vault sin
habilitar, migración corrida con un rol que no ve Vault, secreto borrado), **toda la búsqueda y los pedidos públicos de la
tienda fallan**. Antes de promover a STG o PRD, y después de aplicar las migraciones, verificar con un `SELECT` que no
expone el valor:

```sql
select count(*) = 1 as secreto_visitante_hmac_presente
  from vault.secrets
 where name = 'visitante_hmac';
```

Debe devolver `true`. Si devuelve `false`, no promover: ejecutar `select private.inicializar_visitante_hmac();` con el rol
`postgres` (crea el secreto si falta y es idempotente) y repetir la verificación. Nunca seleccionar `decrypted_secret`
ni copiar el valor entre entornos: cada entorno tiene el suyo. Sin cabecera `x-forwarded-for`, la búsqueda y los envíos
comparten el marcador «sin-ip» (migración `20270347000300`).

### Reglas vigentes que no son defectos

- Fusionar clientes (`fusionar_clientes`) descarta la lista de precios del cliente absorbido: es una decisión de diseño
  documentada en [clientes.md](clientes.md), no una pérdida a corregir.

### Orden de la promoción STG → PRD y gate (MSF-674)

**Decisión:** STG va **un paso adelante** de PRD. Antes de disparar «Promover todo a producción» hay que **sincronizar STG con
`dokploy`** (el workflow manual «Sincronizar STG con dokploy» para las migraciones, ver [`promocion-stg.md`](./promocion-stg.md); y el push a `main` que corre los jobs `staging` de migraciones, infraestructura y flows) y esperar a que terminen en verde.
El gate de cada mecanismo (`scripts/verificar-staging-exitoso.mjs`) autoriza la promoción de un SHA si hay un run de `staging`
exitoso para ese SHA **o** si el último run exitoso es ancestro y desde entonces no cambió ningún archivo de `on.push.paths` del
workflow (un commit que no toca ese mecanismo nunca genera run de staging y no debe bloquear). Si hay cambios relevantes sin pasar por
staging, el gate rechaza y nombra los archivos: volver a sincronizar STG. Detalle en `docs/control-ci.md`, «MSF-674».

### Clave de host del VPS (MSF-706)

El deploy por `DOCKER_HOST=ssh://` verifica la clave del host con `StrictHostKeyChecking=yes` contra una clave **fijada**; ya no se usa
`ssh-keyscan`. Para dejarla lista (una vez por entorno, **acción de Nicolás**):

1. Obtener la clave pública del host por un canal de confianza (consola del proveedor, o `ssh-keygen -lf /etc/ssh/ssh_host_ed25519_key.pub`
   en el propio VPS y comparar la huella). Con la clave ya verificada: `ssh-keyscan -t ed25519 <host>` desde una máquina de confianza
   **y comparar la huella** con la del paso anterior.
2. Guardar la línea (`<host> ssh-ed25519 AAAA…`) en el secret `VPS_SSH_KNOWN_HOSTS` del Environment, **o** versionarla (la carpeta `infra/vps/` ya existe) en
   `infra/vps/known_hosts.staging` / `infra/vps/known_hosts.production` (las claves públicas de host no son secretas).
3. Sin clave fijada el paso «Iniciar ssh-agent» falla con el mensaje de instrucciones. Si el VPS se reinstala y cambia la clave, el
   deploy falla a propósito: actualizar el secret/archivo tras verificar el cambio.

### Credenciales obligatorias, imágenes inmutables y clave de host: modo transicional (MSF-705, MSF-706, MSF-712)

Tres controles (más el rechazo de valores por defecto ya definidos, MSF-649) hacen que el despliegue **falle cerrado** si faltan valores que solo se cargan a mano:

1. **Credenciales (MSF-705).** `infra/<producto>/compose.estricto.yaml` exige las 17 credenciales de Kestra, Superset y Nango (las 3 últimas de Kestra: `KESTRA_BACKUPS_PGDUMP_URL` y el par S3 de los respaldos) (`${VAR:?}`).
2. **Imágenes de workers inmutables (MSF-712).** Las 5 `*_IMAGEN` (`HISTORIAL_IMPORTADOR_IMAGEN`, `IMPORTAR_PRODUCTOS_IMAGEN`,
   `EXPORTAR_COMPROBANTES_IMAGEN`, `EXPORTAR_ORGANIZACION_IMAGEN`, `COMPROBANTES_PDF_IMAGEN`) deben ser `imagen@sha256:<64 hex>` o un tag igual al
   SHA del commit (un tag mutable como `:latest` nunca se actualiza: el despacho hace `docker image inspect || docker pull`). `worker-images.yml`
   deja las referencias en el resumen del job; cada flow de despacho rechaza una imagen mutable antes del pull (salvo `local/*`, desarrollo).
3. **Clave de host (MSF-706).** Ver la sección anterior.

**Qué dispara realmente staging y production (verificado en los workflows).** Los tres mecanismos con gate STG→PRD disparan **solo** por push a
`main` (staging) o a mano (production); ninguno corre en push a `dokploy`:

| Workflow | `on:` | job `staging` | job `production` |
|---|---|---|---|
| `deploy-infraestructura-vps.yml` | `push` a `main` con `paths` (`:51-62`), `workflow_dispatch`, `workflow_call` | `:71-72`, `if: github.event_name == 'push'` | `:159-160`, `workflow_dispatch` o `workflow_call` |
| `migraciones-cloud.yml` | `push` a `main` (`:44`) | `:58-59` | `:83-84` |
| `publicar-flows-kestra.yml` | `push` a `main` (`:40`) | `:53-54` | `:84-85` |
| `promover-todo-a-produccion.yml` | solo `workflow_dispatch` (`:50-51`), llama a los tres | no tiene | los tres `production` |

Consecuencia: el despliegue de DEV (Dokploy, rama `dokploy`) no pasa por estos jobs y no se rompe por faltantes de claves. Pero este PR toca
`infra/*/compose*.yaml` y los scripts de deploy, que están en los `paths` del deploy de infraestructura: **el primer push a `main` que los
incluya correrá `staging` y fallará (cerrado) hasta que se carguen las claves de host (`VPS_SSH_KNOWN_HOSTS`), las 14 credenciales y las 5
`*_IMAGEN`** (pendiente de Nicolás; el mensaje del job lista cada una por nombre). No hay que esperar a un `production` para verlo.

**Checklist del primer despliegue (cosas que no se pudieron ejecutar sin un Kestra/VPS reales):**

- [ ] `purgar-almacenamiento-kestra`: ejecutarlo a mano una vez con `dias=7` y comprobar en la UI que el cálculo de fecha (`now() | dateAdd(...)`)
  y la expresión `matches` funcionan; con `dias=0` o `08` debe fallar en la tarea `validar_plazo` sin purgar nada.
- [ ] `verificar-restauracion`: ejecutarlo a mano con una copia real y confirmar que `gosu` arranca el Postgres descartable y que ningún error
  esperado nuevo (propio de la base real) hace falsos rojos; si aparece, agregarlo a `PATRON_ESPERADOS`.
- [ ] `alerta-ausencia-respaldos`: ejecutarlo a mano con copias recientes (debe pasar) y, en un entorno de prueba, con el destino vacío (debe avisar).

**Modo por entorno.** `staging` y `production` son **siempre estrictos**: el preflight (`scripts/preflight-deploy-vps.mjs`) corta el despliegue
antes de tocar Docker con la lista de variables que faltan (solo NOMBRES, nunca valores) y se usa `compose.estricto.yaml`. `VPS_ESTRICTO=0` no
los relaja. `dev` es **transicional**: el preflight imprime una advertencia fuerte (`::warning::MODO TRANSICIONAL (dev)`) con la lista exacta de lo
que falta y el despliegue **continúa** sin `compose.estricto.yaml` (con los valores por defecto locales y, para SSH, `StrictHostKeyChecking=accept-new`
si no hay clave fijada). Siguen bloqueando siempre, también en dev, las variables que ya eran obligatorias antes (`CORREO_MASIVO_URL_BAJA`).
El arranque local documentado (`pnpm dev:kestra`, etc.) no cambia.

**Pasar dev a modo estricto (acción de Nicolás, paso a paso):**

1. Correr un deploy de dev y leer la advertencia: lista exactamente qué falta.
2. Cargar en el `.env.dev` (secret `VPS_DEPLOY_ENV` del Environment de dev) las 14 credenciales (valores nuevos y aleatorios, nunca los
   `change-me-local`) y las 5 `*_IMAGEN` con las referencias del resumen del último `worker-images.yml`.
3. Cargar la clave de host: secret `VPS_SSH_KNOWN_HOSTS` (o `infra/vps/known_hosts.dev`) (ver «Clave de host del VPS»).
4. Volver a correr el deploy de dev: no debe quedar ninguna advertencia.
5. Definir `VPS_ESTRICTO=1` como variable de entorno del job de deploy de dev **o** como línea `VPS_ESTRICTO=1` en el `.env.dev` (el preflight lee las dos; la del proceso manda; el paso de clave de host solo lee la del proceso) y repetir: ahora dev bloquea igual que staging.
6. Antes de promover a staging/production, comprobar que sus `VPS_DEPLOY_ENV` ya traen lo mismo (ahí el bloqueo es inmediato).

### Flujo

```text
rama de feature → Preview → staging (si hace falta) → main/producción
```

Para cambios sólo visuales se puede omitir el staging completo. Para cambios de
datos, permisos o automatizaciones, staging es obligatorio.

En el VPS, `pnpm deploy:vps -- staging` o `pnpm deploy:vps -- production` despliega Kestra y
Superset como proyectos Docker separados (`platform-<entorno>-kestra` y
`platform-<entorno>-superset`). `scripts/deploy-vps.mjs` acepta el entorno
con o sin el separador `--` (pnpm 11.19.0 y 12.3.4 confirmados reenviándolo
literal al script en vez de eliminarlo, a diferencia de la convención
documentada de npm/pnpm run) — hallazgo real de la validación end-to-end de
`20261003-105444-cicd-staging-produccion`. También fija `--project-directory
infra/<producto>` al invocar `docker compose` por producto (buena práctica
defensiva, aunque no fue la causa real de lo siguiente).

**Bind mounts relativos no funcionan con `DOCKER_HOST=ssh` remoto.**
`scripts/deploy-vps.mjs` controla el Docker del VPS desde el runner de CI
vía `DOCKER_HOST=ssh://...` — el cliente local solo envía al daemon remoto
la ruta ya resuelta de cualquier bind mount; el daemon la usa contra SU
PROPIO filesystem. Un bind mount con ruta relativa (`./superset_config.py`
en `infra/superset/compose.yaml`) resuelve, del lado del cliente, a una
ruta que existe en el checkout del runner pero no en el VPS — Docker crea
ahí un directorio vacío en vez de fallar, y el contenedor arranca con
`IsADirectoryError`. El `build` de una imagen no tiene este problema (el
contexto se transmite completo al daemon remoto). Por eso
`infra/superset/Dockerfile` ahora hornea (`COPY`) sus tres archivos de
configuración en vez de bind-montearlos — cualquier producto futuro que
agregue un bind mount relativo a su `compose.yaml` necesita el mismo
patrón, no bind-mount. Detalle completo y alternativas descartadas en
`specs/20261003-105444-cicd-staging-produccion/research.md` §2.

## CI más rápido (`validate.yml`)

- **Jobs condicionales por diff** (job `changes`): si el PR **no toca código** (sólo `docs/`, `specs/`,
  archivos `.md` o `.github/`), el CI **pesado** (`build`, `test:ia`, `test:auth`, e2e y `database`) queda
  **`skipped`** —el orquestador lo trata como OK—; `docs:check` y `lint` **sí** corren siempre. El job
  `infrastructure` (`infra:config`) corre **sólo si el diff toca `infra/` o `scripts/`**.
- **Clon superficial**: el job `web` (3 réplicas, la suite más larga) clona con `fetch-depth: 1` — no usa git.
  Los jobs que corren scripts con `git` (`application` → `docs:check`, `database`, `infrastructure`) y `changes`
  mantienen `fetch-depth: 0` (necesitan el merge-base/historial).
- **Suite web SHARDEADA** (job `web`): `pnpm --filter @platform/web test -- --shard=i/3` en **3 jobs en paralelo**
  (la suite web es ~80% del tiempo del CI: ~6 min → ~2 min). `test:edge:invitar-miembro` corre sólo en el shard 1.
  Con `fail-fast: true`: si un shard falla, **cancela los hermanos** (feedback rápido; igual se re-corre al corregir).
- **Runners**: `RUNNER_REPLICAS` (default `3`) en `infra/runner/compose.yaml` define cuántos jobs corren en
  paralelo en este repo.
- **Admisión y control** (`docs/control-ci.md`): con la variable de repo `CI_LANES` el job `changes` reserva
  un carril por PR y lo libera al terminar (los PRs de más esperan, con fail-open); `CI_PAUSED` es el kill
  switch y `CI_LOAD_MAX` el cortacircuitos por carga del host. Para integrar sin romper `dokploy`, un
  **merge queue** (disparador `merge_group`) prueba el PR sobre el base actualizado; se activa con un
  ruleset de rama (`merge_queue` + `required_status_checks`) — ver `docs/control-ci.md`.
- **Filtro `web`** (job `changes`): si el diff SÓLO toca dirs que no afectan a la app web (`supabase/`,
  `infra/`, `scripts/`, `apps/api/`, `docs/`, `specs/`, `.specify/`, `.github/`, `mkdocs.yml` o `*.md` de la raíz —
  MSF-687: un PR de solo documentación ya no dispara la suite web ni el e2e), los jobs **`web`** (suite shardeada) y el
  **e2e** se **saltean**. Es **conservador**: `web` es `true` por defecto y sólo se apaga cuando TODOS los
  archivos caen en esos dirs (cualquier archivo de raíz o desconocido lo vuelve a prender). `apps/web` depende
  de `@platform/ia`, por eso `packages/**` cuenta como `web`.
- **e2e y suite web SÓLO al integrar la épica** (`e2e`, output del job `changes`): un PR de **historia** o el
  **cierre** apuntan a la rama de la **épica** (`epic/<KEY>-…`), así que `e2e` es `false` y la **suite `web`**
  (job `web`) más el **Playwright e2e** se **saltean** — se validan al integrar la épica (PR `epic/* → dokploy`,
  o un push a `main`/`staging`, donde `e2e` es `true`; el push a `dokploy` **no** dispara `Validate`, ver «Decisión pendiente» en `docs/control-ci.md`). El `build` (type-check) **sí** sigue corriendo
  por historia. Cualquier base que **no** sea `epic/*` corre e2e (conservador). Motivo: la suite `web` es el
  **long pole** del CI (~10 min); correrla por historia consume runners y serializa el resto (era la espera
  dominante, ver `reports/ci-serie.md` del orquestador).
- **E2E de la tienda pública** (job `e2e-tienda`): corre todos los `apps/web/e2e/tienda-*.e2e.ts` y `service-etiqueta-qr.e2e.ts` (F-SVC-32) con **el mismo disparo que
  el e2e** (`web == 'true'` y `e2e == 'true'`: un PR a `epic/*` no lo corre; sí un PR a `dokploy` o un push), en paralelo con
  `application` y `web`. Arranca **no bloqueante** (`continue-on-error: ${{ vars.E2E_TIENDA_BLOQUEA != 'true' }}`: el fallo
  llega como `success` a `validacion`/`liberar`) y se pasa a requerido poniendo `E2E_TIENDA_BLOQUEA=true` tras ~10 corridas verdes;
  `CI_E2E_TIENDA=false` lo apaga. Necesita API de Supabase (auth + kong +
  postgrest + storage), que `database` no levanta (`-x kong,postgrest`), así que arma su propio stack en una **ranura** del CI
  (`scripts/supabase-ci.mjs reclamar`/`liberar`, la misma reserva que `database`: hasta 5 en paralelo, sin tocar los stacks
  de desarrollo), lo baja con `supabase stop --no-backup` al terminar y lo alcanza por `host.docker.internal`. Sin Edge
  Runtime (docker-fuera-de-docker no puede montar `supabase/functions`): `E2E_SIN_EDGE=1` omite `robots.txt`/`sitemap.xml`
  de `tienda-seo`; una guarda (`pnpm e2e:omitidos:check`) falla si hay más de un test omitido. Espera a lo sumo 10 min una ranura,
  su timeout es 55 min y el TTL de ranuras es 75 min en este job y en `database` (el que reclama recicla las vencidas). Tiempo agregado: corre en paralelo, así que el camino crítico sólo crece si dura más que el job `web`
  (estimado 15-20 min: stack 2-3, migraciones 1-2, specs ~10-15 con `--workers=1`). **PRs de forks**: los jobs que corren código
  del PR en el runner self-hosted (`application`, `web`, `e2e-tienda`, `infrastructure`, `database`, y el carril/`liberar`) se saltean si
  `head.repo.full_name != github.repository`, y `validacion` falla para ese PR en vez de dar verde con todo `skipped`;
  `merge_group` y `push` no se ven afectados. Detalle, límites y receta local en
  `docs/e2e-app.md` (sección «E2E de la tienda pública en el CI»).
- **Supabase CLI**: en `database` se reusa el binario `supabase` del runner si ya está en la versión esperada
  (evita la descarga en cada corrida); si no, se descarga con `scripts/instalar-binario-verificado.sh`, que verifica el SHA256 antes de extraer.
- **Cache de Playwright**: los browsers (`~/.cache/ms-playwright`) se cachean (clave por `pnpm-lock.yaml`); el
  `playwright install --with-deps` es de lo más lento y el binario no cambia entre runs.
- **Store de pnpm**: los jobs que instalan dependencias (`chequeos`, `application`, `e2e-visible-sesion`, `web`, `e2e-tienda`, `database`)
  configuran `cache: pnpm` (en un runner hosted cada job parte de una VM limpia); en un runner self-hosted cada contenedor tiene su propio store, sin
  volumen compartido (MSF-704). Ver `docs/ci-self-hosted-storage.md`.

## Newsletter de la tienda: bandera, flows de Kestra y encendido (MSF-468)

La bandera `newsletter` (`public.banderas_plataforma`) nace **apagada**; se enciende por SQL dev → stg → prd, nunca por migración, y cada
tienda lo activa con su propio interruptor (`dominio.newsletter_configuracion.activo`, apagado por defecto). El flow `newsletter-confirmaciones`
solo envía el correo de confirmación de las suscripciones (no envía newsletters) y usa `NEWSLETTER_CONFIRMACION_LOTE` (20) en `infra/kestra/.env`.
Detalle y reversión en `docs/newsletter.md`.

**Pasos manuales (Fases 3 a 5, antes de encender la bandera en un entorno)**: (1) publicar los dos flows en ese Kestra con `infra/kestra/desplegar-flow.mjs`
(`newsletter-confirmaciones` y el `correo-masivo` actualizado: sin el segundo, un newsletter saldría con la plantilla de clientes); (2) comprobar que el
SMTP de Kestra (`KESTRA_SMTP_*`) está configurado; (3) encender: `update public.banderas_plataforma set activa = true where clave = 'newsletter';` y activar
el interruptor de una tienda de prueba desde `Contactos → Newsletter`; (4) probar una suscripción, la confirmación, una prueba y un envío a un suscriptor
propio; (5) verificar en ese Kestra que `kestra.templating.recursive-rendering` esté en `false` (queda fijado en `infra/kestra/compose.yaml`; no se pudo comprobar contra un Kestra real: pendiente explícito de T034). El reclamo del lote no entrega nada del newsletter con la bandera apagada, y el correo masivo a clientes no cambia.
