---
owner: tecnico
sources:
  - specs/20261028-100000-correo-masivo-a-clientes
  - infra/kestra/flows/correo-masivo.yml
  - supabase/functions/baja-correo-masivo
  - apps/web/src/pages/baja-correo.tsx
  - apps/web/src/pages/clientes/correo-masivo/nueva.tsx
  - apps/web/src/pages/clientes/correo-masivo/vista-previa.tsx
  - apps/web/src/pages/clientes/correo-masivo/historial.tsx
  - apps/web/src/pages/clientes/correo-masivo/detalle.tsx
  - supabase/migrations/20270201200119_clientes_acepta_correo_masivo.sql
  - supabase/migrations/20270201200120_campanas_correo.sql
  - supabase/migrations/20270201200121_campanas_correo_crear.sql
  - supabase/migrations/20270201200122_campanas_correo_lote.sql
  - supabase/migrations/20270201200123_campanas_correo_historial.sql
---

# Correo masivo a clientes: datos, RPC, flow y baja (MSF-155)

**Épica:** MSF-155 — Clientes y proveedores · Correo masivo a clientes. **Historias:** F-CLI-11 (MSF-357),
F-CLI-12 (MSF-370), F-CLI-13 (MSF-376). **Alcance de entrega:** `refine` + `supabase` + `kestra` (sin `superset`
ni `workers`). **Spec:** `specs/20261028-100000-correo-masivo-a-clientes/` (`spec.md`, `plan.md`, `tasks.md`,
`contracts/correo-masivo.md`). Guía de producto: [Correo masivo](../producto/correo-masivo-a-clientes.md).
La guía de la rama de la épica es `docs/correo-masivo.md`.

> **Estado:** la épica ya está integrada en la rama `dokploy`. Las tareas de `tasks.md` nombran migraciones
> `20270114…`; las reales (renumeradas al unificar versiones de migración) son `20270201200119…20270201200123` (abajo).

## Datos

Migraciones aditivas, cada una con su reversión en el encabezado:

| Migración | Objeto | Esquema | Justificación (Principio VII) |
|---|---|---|---|
| `20270201200119_clientes_acepta_correo_masivo` | `dominio.clientes.acepta_correo_masivo boolean not null default false` | `public` | Dato genérico del cliente; los existentes quedan sin consentimiento. |
| `20270201200120_campanas_correo` | `dominio.campanas_correo` | `dominio` | Hecho del negocio: campaña, asunto y mensaje. |
| idem | `dominio.campana_correo_destinatarios` | `dominio` | Foto de destinatarios al crear y estado (`pendiente`, `enviado`, `fallido`, `omitido`). |
| idem | `dominio.correo_masivo_pruebas` | `dominio` | Pedidos de prueba al autor; no son campaña; sin acceso por API. |
| `20270201200123_campanas_correo_historial` | `campana_correo_destinatarios.baja_en` | `dominio` | Atribuye la baja a la campaña del enlace. |

```mermaid
erDiagram
  clientes ||--o{ campana_correo_destinatarios : "foto al crear"
  campanas_correo ||--o{ campana_correo_destinatarios : tiene
  campanas_correo { uuid id string asunto string mensaje uuid empresa_id uuid clave }
  campana_correo_destinatarios { uuid cliente_id string correo string estado string token_hashes timestamptz baja_en }
  correo_masivo_pruebas { uuid id uuid autor string asunto }
```

RLS por organización y sección `clientes`; `authenticated` no escribe (todo por RPC). `token_hashes` y el
vencimiento del reclamo quedan fuera del `grant select` por columna. El token en claro nunca se guarda
(solo su SHA-256). La entrada resumida está en [Datos](datos.md).

## RPC

| Función | Esquema / rol | Notas |
|---|---|---|
| `listar_destinatarios_correo_masivo`, `resumen_destinatarios_correo_masivo` | `public`, invoker, `authenticated` | Exigen **edición** en `clientes` (`42501` con lectura). Filtro común: `private.clientes_para_correo_masivo`. Resumen: `elegibles` / `sin_correo` / `no_aceptan`. |
| `crear_campana_correo(p_clave, …)` | `public`, definer | Idempotente por clave; rechaza sin elegibles (`22023`, hint `sin_destinatarios`); actividad `campana_correo.crear`. |
| `solicitar_prueba_correo_masivo` | `public`, definer | Máx. 5 por hora y persona; no cuenta contra el cupo. |
| `listar_campanas_correo`, `detalle_campana_correo` | `public`, definer | Acceso `lectura`/`edicion`; devuelve totales y `baja`; nunca hashes; otra organización → `PT404` (antes «no existe» (códigos en [`errores-negocio-postgrest.md`](../errores-negocio-postgrest.md))) en `detalle_campana_correo`; página ≤ 100. |
| `dar_de_baja_correo_masivo(p_token_hash)` | `public`, solo `service_role` | Apaga `acepta_correo_masivo`, pasa a `omitido` los pendientes, actividad `campana_correo.baja` solo la primera vez. Vive en `public` porque supabase-js solo llama esquemas expuestos. |
| `private.reclamar_lote_correo_masivo`, `private.cerrar_envio_correo_masivo` | `private`, `kestra_orquestacion` | Ver flow. |

`anon` no ejecuta ninguna (pgTAP de superficie de `anon`; ver `docs/acceso-ingreso.md`).

## Flow de envío

`infra/kestra/flows/correo-masivo.yml` (+ `correo-masivo.test.mjs`, `pnpm test:kestra:correo-masivo`) corre cada
minuto: pruebas primero (fuera del cupo); re-verificación de cada destinatario (FR-020); cupo diario por
organización desde las 00:00 hora de la base; reclamo con vencimiento (900 s) y enlace de baja nuevo por
destinatario (se acumulan los hashes). SMTP de Kestra `KESTRA_SMTP_*` (el de `enviar-avisos`). Fallos: 4
reintentos con espera creciente, luego `fallido` con motivo fijo «No se pudo enviar el correo». Entrega **al menos
una vez**. Variables en `infra/kestra/.env.example`: `CORREO_MASIVO_LOTE` (50), `CORREO_MASIVO_LIMITE_DIARIO`
(500), `CORREO_MASIVO_URL_BAJA`. Una sola corrida a la vez (`concurrency` límite 1, `CANCEL`), `timeout` por tarea
(`PT1M` reclamo y cierres, `PT2M` envío) y aviso al soporte si el flow falla (`errors` → subflow `aviso-fallo-flujo`, solo
con la tarea que falló).

## Baja

Página pública `/baja-correo/:token` (`apps/web/src/pages/baja-correo.tsx`) → Edge Function anónima
`supabase/functions/baja-correo-masivo` (`{ token }`): calcula el SHA-256 y llama a la RPC con service-role (solo
en servidor). Responde siempre `{ ok: true }` (400 si el token tiene forma inválida, 500 sin detalle).

## Pantallas y rutas

`/clientes/correo-masivo` (`nueva.tsx`, `vista-previa.tsx`), `/clientes/correo-masivo/historial` y `…/:id`
(`historial.tsx`, `detalle.tsx`), `DialogoCorreoSeleccionados` en el listado, interruptor en
`FormularioCliente` y bloque «Comunicaciones» de la ficha. Empresa activa (Principio VIII): recarga y reencuadre
en las tres pantallas; diálogos abiertos se cierran con aviso.
Las tres listas **acumulan** sus tandas (25, 25 y 50) con un **«Cargar más»** al pie; ver
[Listados: carga infinita e imagen de producto](listados.md).

## Pruebas

pgTAP `correo_masivo_destinatarios`, `correo_masivo_campanas`, `correo_masivo_lote`, `correo_masivo_historial`
(`pnpm test:db`); `pnpm test:kestra:correo-masivo`; `pnpm test:edge:baja-correo-masivo`; Vitest `nueva`,
`vista-previa`, `empresa-activa`, `historial`, `historial.empresa-activa`, `detalle`, `baja-correo`,
`DialogoCorreoSeleccionados`, `list.correo-masivo`, `lib/correoMasivo`. Sin E2E Playwright (pendiente).

## Seguridad (cierre T041)

Revisión `authz-security` + `crypto-secrets` sin hallazgos críticos ni altos. Riesgos bajos aceptados: la Edge
Function anónima sin límite de frecuencia propio (conviene limitar en el borde) y token en la ruta, mitigado
porque la baja exige un POST de confirmación.

## Reversión

Migraciones posteriores (nunca en el mismo PR): borrar las funciones de baja, historial, lote, creación y
destinatarios; `drop table` de las tres tablas de `dominio` (exportar antes el historial si hace falta); luego
`alter table dominio.clientes drop column acepta_correo_masivo`. El flow y la Edge Function se retiran aparte.
