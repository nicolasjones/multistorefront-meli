---
owner: tecnico
sources:
  - specs/20261030-100000-inicio-y-alertas
  - apps/web/e2e/inicio.e2e.ts
  - apps/web/src/lib/inicio.ts
  - apps/web/src/pages/inicio/index.tsx
  - apps/web/src/pages/inicio/AccesosDirectos.tsx
  - apps/web/src/pages/inicio/AlertasInicio.tsx
  - apps/web/src/pages/inicio/TarjetaConsultas.tsx
  - apps/web/src/pages/inicio/TarjetaDolar.tsx
  - apps/web/src/pages/inicio/TarjetaEmpresas.tsx
  - apps/web/src/pages/inicio/TarjetaStock.tsx
  - apps/web/src/components/navegacion/busqueda-global.test.tsx
  - supabase/functions/recalcular-alertas-inicio/handler.ts
  - supabase/functions/_shared/token.ts
  - infra/kestra/flows/alertas-inicio.yml
  - supabase/migrations/20270201200127_alertas_inicio_tabla.sql
  - supabase/migrations/20270201200140_busqueda_global_productos.sql
  - supabase/migrations/20270203120000_busqueda_sin_tildes_columna_calculada.sql
  - supabase/migrations/20270213100007_alertas_inicio_respeta_aviso.sql
  - supabase/migrations/20270325000000_alertas_inicio_cobros_y_faltantes.sql
  - supabase/tests/database/alertas_inicio.test.sql
  - supabase/tests/database/alertas_inicio_cobros_faltantes.test.sql
  - supabase/tests/database/busqueda_global.test.sql
revisada: 2026-11-29
---

# Inicio y alertas: pantalla, recálculo y búsqueda global

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../inicio-y-alertas.md).

**Épica:** MSF-156 · **Spec:** `specs/20261030-100000-inicio-y-alertas/` (`spec.md`, `plan.md`, `tasks.md`, `contracts/inicio-y-alertas.md`) · **Rama:** `epic/MSF-156-inicio-rentabilidad-y-reportes-inicio-y-` · **Historias:** F-INI-01 (MSF-344, PR #521), F-INI-02 (MSF-361, PR #523), F-INI-03 (MSF-374, PR #520), E2E de cierre (MSF-578, PR #561).

> Detalle de implementación, tablas de origen y variables: `docs/inicio-y-alertas.md` y `docs/busqueda-global.md` (viven en `dokploy` y llegan a `main` con la promoción; este documento no los duplica, resume lo que hay que saber para operar y probar). Producto: [Inicio, alertas y búsqueda](../producto/inicio-y-alertas.md).
>
> **Tablero de Inicio (MSF-824):** esta página cubre la pantalla base de la épica MSF-156. La ampliación de la misma pantalla —filtros, indicadores de ventas y stock, gráfico, bloques de gestión, listado «Movimientos por producto» y la carga del dólar con impacto— está en [Inicio: tablero de ventas y stock, listado por producto y carga del dólar (MSF-824)](inicio-tablero.md).

## Decisiones

- **D-3:** Inicio es una pantalla de Refine con consultas en vivo, no un tablero de Superset (la fila del roadmap quedó alineada).
- **D-1:** «estado de las empresas» = nombre de cada empresa accesible y marca de la activa.
- **D-2:** el recálculo de alertas corre cada 15 minutos.
- **D-4:** la búsqueda global cubre solo productos (nombre o SKU).
- **Regla única de permisos:** un elemento de Inicio, una alerta o un resultado aparece solo con lectura sobre su sección de origen; un acceso directo exige edición. La autorización real es RLS / `private.nivel_seccion`.

## Frontend (`apps/web/src/`)

| Pieza | Archivo |
|---|---|
| Pantalla (ruta `/`, reemplaza la portada del template) | `pages/inicio/index.tsx`, lecturas en `lib/inicio.ts` |
| Tarjetas | `pages/inicio/TarjetaEmpresas.tsx`, `TarjetaStock.tsx`, `TarjetaConsultas.tsx`, `TarjetaDolar.tsx` |
| Accesos y alertas | `pages/inicio/AccesosDirectos.tsx`, `AlertasInicio.tsx` |
| Búsqueda global | `BusquedaGlobal` dentro de `EncabezadoPanel` (barra superior) |

Fuentes de las tarjetas: `perfiles_usuario`, `empresas_para_selector()`, `public.stock_estados`, `public.consultas_bandeja` (estado `nueva`, empresa activa), `estado_cotizacion()` y `cotizacion_del_dia()`. Carga y error son por tarjeta. La grilla de tarjetas usa `minmax(0, 1fr)` desde el ancho mínimo (con `1fr` a secas una columna no baja de su contenido y a 320 y 768 px el tablero se recortaba a la derecha; las tablas anchas se desplazan dentro de su propio recuadro y no ensanchan la página). Al cambiar de empresa Inicio se remonta y recarga todo (Principio VIII). Sin tarjetas de Mercado Libre hasta que existan esas épicas (FR-009, FR-027).

## Datos (migraciones aditivas `20270201200127`–`20270201200140`, más `20270203120000` (búsqueda sin tildes), `20270213100007` (alertas respetan el aviso) y `20270325000000` (cobros pendientes y faltantes))

| Objeto | Esquema | Función | Reversión |
|---|---|---|---|
| `alertas_inicio` | `dominio` | una fila por alerta; RLS por organización, sección ≥ lectura y empresa accesible; sin escritura desde la app | `drop table` (migración posterior) |
| `alertas_inicio_calculos` | `dominio` | último cálculo por organización (`calculada_en`, cantidad) | `drop table` |
| `recalcular_alertas_inicio(uuid)` | `public` | reemplaza el conjunto de la organización bajo `pg_advisory_xact_lock`; solo `service_role` | `drop function` |
| `alertas_inicio_visibles` | `public` | vista `security_invoker` que lee la app | `drop view` |
| `alertas_inicio_calculo` | `public` | fecha del último cálculo (aviso de demora) | `drop view` |
| `buscar_productos_global(p_q text, p_limite int default 8)` | `public` | `security invoker`; mínimo 2 caracteres (`22023`), tope 20; `pg_trgm` para el nombre | `drop function public.buscar_productos_global(text, integer)` |

Tipos de alerta (lista cerrada por `check`): `sin_stock`, `stock_bajo`, `consultas_sin_atender`, `dolar_sin_cargar`, `margen_negativo` (este último solo si existe `analitica.margen_producto_canal`). `20270708000300_margen_minimo_reportes_alerta.sql` suma `margen_bajo_minimo` (sección `rentabilidad`, enlace `/productos?bajo_minimo=1`, por empresa, calculada con `private.margen_calculo`). Desde `20270325000000_alertas_inicio_cobros_y_faltantes.sql` se suman `cobros_pendientes` (sección ventas, enlace `/ventas/comprobantes`: facturas confirmadas con saldo neto mayor a cero, es decir total menos cobros y notas de crédito, por empresa) y `faltantes` (sección stock, enlace `/stock/faltantes`: faltantes avisados y todavía sin resolver, por empresa); ninguno tiene umbral y la migración amplía los `check` de `dominio.alertas_inicio` y redefine `recalcular_alertas_inicio`. En la pantalla, `AlertasInicio.tsx` oculta `dolar_sin_cargar` a quien no tiene edición sobre `cotizacion_dolar` (la base no filtra por edición). El enlace sale de un mapa fijo por tipo, nunca de texto libre (FR-025). `pg_trgm` se habilita en la migración de la búsqueda (T017).

## Recálculo

`infra/kestra/flows/alertas-inicio.yml` (cada 15 minutos) → Edge Function `supabase/functions/recalcular-alertas-inicio` (`POST {"barrer": true}`, cabecera `x-aviso-token`, validada con `tokenValido` de `supabase/functions/_shared/token.ts`: compara los SHA-256 en tiempo constante, sin cortar por longitud, y falla cerrado si falta el esperado o el recibido; rechaza con 503 un token de menos de 32 caracteres o que empiece con `change-me`, salvo la bandera local `AVISOS_PERMITIR_TOKEN_DEBIL` que solo vale con marca de entorno local y sin señal productiva, ver [Funciones Edge: endurecimiento](../funciones-edge-endurecimiento.md); responde 403 sin autenticación) → `recalcular_alertas_inicio` por organización. Idempotente; si una organización falla, la función sigue con las demás y responde 502 para que Kestra reintente. El flow corre de a una ejecución (`concurrency: limit 1, behavior CANCEL`), no reproduce las corridas perdidas tras una caída de Kestra (`recoverMissedSchedules: NONE`; la siguiente retoma lo pendiente), la petición tiene `timeout: PT5M` con 2 intentos separados por un minuto, y si falla avisa al soporte por el subflow `platform.alertas/aviso-fallo-flujo`.

Variables (solo ejemplos en `.env.example`): `ALERTAS_INICIO_URL`, `ALERTAS_INICIO_APIKEY`, `SECRET_ALERTAS_INICIO_TOKEN` (base64, en `infra/kestra/.env`) y `ALERTAS_INICIO_TOKEN` (decodificado, secretos de la función).

## Guía de prueba

**Prerrequisitos:** stack local (`pnpm dev:supabase`) y web servida, o DEV; una organización con dos empresas, datos de `pnpm demo:dataset`, y usuarios con rol Administrador, Consulta y Mostrador.

**A mano:**
1. Entrá como Administrador a `/`: se ven saludo, accesos, Tus empresas, Stock hoy, Consultas nuevas, Dólar y «Qué hacer hoy».
2. Entrá como Consulta: sin accesos directos. Como Mostrador: sin la tarjeta de Consultas.
3. Cambiá la empresa activa en la barra superior: todas las tarjetas y alertas recargan, sin datos de la anterior.
4. Sin cotización de hoy: la tarjeta Dólar avisa y ofrece «Cargar ahora» solo con edición.
5. Con `calculada_en` de hace más de una hora, la tarjeta de alertas muestra el aviso de demora.
6. En la barra superior escribí 1 letra (no busca), luego 2 o más: aparecen productos; elegir uno abre `/productos/:id/edit`; un texto sin coincidencias muestra «No encontramos productos».

**Base de datos:** `supabase/tests/database/alertas_inicio.test.sql` (RLS, idempotencia, filtrado por rol, `anon` sin acceso, sin alertas de Mercado Libre) y `busqueda_global.test.sql` (por rol, `anon` sin ejecución, límites).

**Automatizado:** Vitest en `apps/web/src/pages/inicio/__tests__/` y `components/navegacion/busqueda-global.test.tsx`; `pnpm test:edge:recalcular-alertas-inicio`; `pnpm test:kestra:alertas-inicio`; E2E `apps/web/e2e/inicio.e2e.ts` con los rótulos `[MSF-578:T024]` (tres roles; cambio de empresa que recarga Inicio). Cubren SC-001, SC-002 y SC-003.

## Fuera de alcance y pendientes

| Tema | Estado / dueño |
|---|---|
| Tarjetas y alertas de Mercado Libre / precios en revisión | Fuera de alcance: se programan con las épicas de Mercado Libre. |
| Alerta `margen_negativo` | Se activa cuando exista la vista de rentabilidad (MSF-120). |
| Gráficos de ventas en Inicio | Entregados por la épica **MSF-824** (gráfico «Ventas y stock en el tiempo»): ver [Inicio · tablero (MSF-824)](inicio-tablero.md). |
| Capturas del manual de usuario | TODO (dueño: Documentador / equipo de diseño): el manual de Inicio ya documenta el tablero de MSF-824, pero faltan las capturas; `pnpm docs:capturas` no existe en este repo y el código de MSF-824 todavía no está en `main`. Ver [Inicio · tablero (MSF-824)](inicio-tablero.md#desvios-y-pendientes). |
| Documentos `docs/inicio-y-alertas.md` y `docs/busqueda-global.md` | Ya están en `dokploy`; llegan a `main` con la próxima promoción. Enlazarlos al nav entonces. |

## Reversión

Migración posterior que quite las tablas, vistas y funciones de la tabla de datos (exportar antes `alertas_inicio_calculos` si se quiere conservar el historial); en frontend, volver la ruta `/` a la portada del template y quitar `BusquedaGlobal`; desactivar el flow de Kestra. El cierre es un merge commit: `git revert -m 1 <hash>` deshace la épica completa.
