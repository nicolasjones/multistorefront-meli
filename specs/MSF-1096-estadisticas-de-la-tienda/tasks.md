# Tasks: Estadísticas de la tienda (MSF-1096)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Formato**: tabla `| Tarea | Descripción | Estado |`; al iniciar la implementación pasan a casillas `[ ]` y ninguna queda abierta (regla del repo).
**Validación**: `pnpm lint`, `pnpm build`, `pnpm infra:config`, `pnpm test`, `pnpm test:db`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII). Se invoca `/speckit-implement` fase por fase.

## Fase 1: F-REP-09 · Instalar y probar Matomo (MSF-1097)

| Tarea | Descripción | Estado |
|---|---|---|
| T001 | [F-REP-09] Test de infraestructura `infra/matomo/matomo.test.mjs`: Compose válido, sin secretos en Git, lista de plugins = núcleo gratuito (SC-EST-03) | pendiente |
| T002 | [F-REP-09] `infra/matomo/` (compose dev/vps/estricto, MariaDB, archivado por cron, `.env.example`), `dev:matomo` y `infra:config` (FR-EST-01, FR-EST-02) | pendiente |
| T003 | [F-REP-09] Provisión de superusuario desde entorno, registro cerrado y privacidad (IP anonimizada, retención 180 días) (FR-EST-02, FR-EST-11) | pendiente |
| T004 | [F-REP-09] Script de datos sintéticos (≥ 3 sitios, ≥ 10.000 acciones, carritos abandonados y pedidos) y medición de consumo (SC-EST-01) | pendiente |
| T005 | [F-REP-09] Prueba (incluye: la contraseña de un sitio no abre otro; fijar esquema de derivación) del lector de un solo sitio con token de vencimiento corto **creado sin superusuario**, token ausente de logs de Matomo y proxy (SC-EST-12, SC-EST-18), y de carritos uno por uno y recorridos (SC-EST-04); fijar dónde vive cada secreto (FR-EST-17) | pendiente |
| T006 | [F-REP-09] `docs/estadisticas-tienda.md` con (a)–(d), cifras y decisión plan A/B; si es B, actualizar spec/plan/tasks de H3 y H4 en el mismo PR (SC-EST-04) | pendiente |
| T030 | [F-REP-09] Copia de seguridad de MariaDB con retención y proxy que publica solo tracker/informes y una lista cerrada de métodos de API con `token_auth` válido, limita login y administración por IP y no guarda IP completa ni query string en sus logs (≤ 30 días); copias cifradas fuera del servidor con retención ≤ 180 días; test (curl): sin `ports` en MariaDB, `.env.example` sin valores, 2FA, `trusted_hosts`, sin acceso anónimo, IP anonimizada, DNT y `delete_logs_enable` a 180 días (FR-EST-14, SC-EST-02, SC-EST-18) | pendiente |
| T038 | [F-REP-09] Procedimiento de rotación del superusuario, del secreto maestro (y por tanto de las contraseñas de los lectores) y del lector-servidor, en `docs/estadisticas-tienda.md` (FR-EST-17) | pendiente |
| T031 | [F-REP-09] `exclude_unknown_urls`, límite de frecuencia en el proxy y prueba de carga hostil (FR-EST-15) | pendiente |
| T007 | [F-REP-09] Despliegue en el workflow de infraestructura del VPS y **enmendar** la lista de alcances de `CLAUDE.md`/constitución con `matomo` | pendiente |

**Checkpoint F-REP-09 (puerta)**: informe aprobado por el dueño; sin él no empiezan las fases 2–4. PR con las tres revisiones.

## Fase 2: F-TDA-32 · Medir todas las acciones de la tienda (MSF-1098)

| Tarea | Descripción | Estado |
|---|---|---|
| T008 | [F-TDA-32] (incluye `revoke`/`grant` explícitos de `public.registrar_sitio_estadisticas` y que `anon` no la ejecuta) Actualizar `supabase/tests/database/tienda_analitica.test.sql` (claves exactas) y pgTAP: `matomo_site_id` único/check, `anon` lee por host y no escribe, `guardar_analitica_tienda` no lo pisa, RPC de escritura solo `service_role` (FR-EST-04, FR-EST-05, SC-EST-08, SC-EST-19) | pendiente |
| T009 | [F-TDA-32] Migración aditiva de columna, `analitica_por_dominio` ampliada (desde su última definición) y RPC de escritura, con reversión en el encabezado; renumerar sobre `origin/dokploy`; `pnpm der:check` | pendiente |
| T010 | [F-TDA-32] Actualizar `analiticaTienda.test.ts` («solo los dos IDs») y Vitest primero: `matomoTienda` (vistas con ruta normalizada y sin query, pedido sin datos del cliente; sin consentimiento 0 pedidos, aceptar tarde, revocar, sin id, payloads sin datos personales, bloqueador) (SC-EST-05, SC-EST-07) | pendiente |
| T036 | [F-TDA-32] `VITE_MATOMO_URL` en `.env.example` de `apps/web` y ajuste del CSP de la tienda (`script-src`, `connect-src`, `img-src`) al dominio de Matomo (FR-EST-05) | pendiente |
| T011 | [F-TDA-32] `lib/matomoTienda.ts`, montaje en `MedicionTienda` sin tocar GA4/Meta (FR-EST-06) | pendiente |
| T012 | [F-TDA-32] Inventario: `lib/tiendaAccionesMedidas.ts` con cada ruta y acción de la tienda y guardián de cobertura (SC-EST-06) | pendiente |
| T013 | [F-TDA-32] `lib/pasosPedido.ts` (`lista`, `datos`, `confirmacion` y de dónde se detecta cada uno) y medición de la lista, el presupuesto y el pedido por paso, comercio electrónico incluido (FR-EST-07) | pendiente |
| T014 | [F-TDA-32] Llamadas de medición en los componentes del inventario (fichas, catálogo, buscador, contacto, WhatsApp, newsletter, opiniones, cuenta, lista) | pendiente |
| T032 | [F-TDA-32] Test primero del aprovisionamiento: idempotente, solo `service_role`, no corre en producción mientras P1 siga abierto | pendiente |
| T015 | [F-TDA-32] Script de aprovisionamiento del sitio y lector (contraseña derivada por HMAC del secreto maestro, que también se declara en `supabase/functions/.env.example` para T021) (único lugar con la credencial de superusuario) (plan §7, FR-EST-17); T017 depende de él | pendiente |
| T016 | [F-TDA-32] Puerta de despliegue: sin respuesta del dueño a P1 no se aprovisiona ningún sitio en producción; revisar el texto del aviso de cookies y **crear** el Principio X de la constitución («función nueva = medición») | pendiente |
| T017 | [F-TDA-32] E2E: dos tiendas de seed miden a su sitio; sin consentimiento no hay pedidos a Matomo (SC-EST-05, SC-EST-08) | pendiente |
| T037 | [F-TDA-32] Procedimiento y ejecución del alta en las tiendas existentes al desplegar (script de T015 por tienda, registrado en `docs/estadisticas-tienda.md`), sujeto a la puerta P1 (T016) | pendiente |
| T018 | [F-TDA-32] Documentación (`docs/estadisticas-tienda.md`, `docs/tiendas-online.md`, `docs/tecnico/tienda-contenido-y-analitica.md`) y validaciones de la fase | pendiente |

**Checkpoint F-TDA-32**: validaciones verdes y PR con las tres revisiones.

## Fase 3: F-REP-10 · Sección Estadísticas en el panel (MSF-1099)

| Tarea | Descripción | Estado |
|---|---|---|
| T019 | [F-REP-10] Vitest del `handler.ts` de `emitir-acceso-estadisticas`: sin JWT, otra organización, empresa no accesible, sin `reportes`, 503, vencimiento, sin tokens en logs (SC-EST-09, SC-EST-12) | pendiente |
| T033 | [F-REP-10] pgTAP primero de `public.resolver_sitio_estadisticas`: otra organización, empresa ajena e inexistente (respuesta idéntica), sin `reportes` (403), `anon` sin ejecución (SC-EST-09, SC-EST-19) | pendiente |
| T020 | [F-REP-10] Migración 2 `…_resolver_sitio_estadisticas.sql`: RPC `security invoker`, `revoke … from public, anon`, `grant … to authenticated`, reversión en el encabezado; renumerar sobre `origin/dokploy` (FR-EST-08) | pendiente |
| T021 | [F-REP-10] Edge Function `emitir-acceso-estadisticas` y secretos en `supabase/functions/.env.example` (FR-EST-08) | pendiente |
| T034 | [F-REP-10] Extender `FiltroEmpresa` (sin «Todas las tiendas», solo las empresas que devuelve `resolver_sitio_estadisticas()` sin argumento) con su test primero; `pnpm ui:empresas:check` verde | pendiente |
| T035 | [F-REP-10] (SC-EST-17: logs de Matomo y proxy sin `token_auth`) CSP: cabecera `Content-Security-Policy: frame-src` **aplicada** en `apps/web/nginx.conf` (test: no es `-Report-Only`), `frame-src` del panel y `frame-ancestors`/`Referrer-Policy` de Matomo, `sandbox` y `referrerpolicy` del iframe; test de cabeceras (FR-EST-13, SC-EST-17) | pendiente |
| T039 | [F-REP-11] (plan B) Test del contrato cerrado: `idSite`, `method` o `segment` del cliente se rechazan; solo pestaña, período y página | pendiente |
| T022 | [F-REP-10] Vitest de la pantalla: pestañas, período, estados, permisos, «Todas mis empresas» y **cambio de empresa** (SC-EST-10, SC-EST-11, SC-EST-13, SC-EST-21), aviso de cookies, axe 320/768/1440 | pendiente |
| T023 | [F-REP-10] `EstadisticasTienda.tsx` + `InformeMatomoEmbebido.tsx` con `FiltroEmpresa`, ruta/recurso, `manualPorDestino.ts`, ayuda (FR-EST-09) | pendiente |
| T024 | [F-REP-10] E2E: ver las estadísticas de la tienda propia y no poder pedir otra (SC-EST-09) | pendiente |
| T025 | [F-REP-10] Matriz pantalla↔criterios y fila «Empresa activa» verificadas con `pnpm matriz:check`; documentación, manual y `pnpm docs:capturas` | pendiente |

**Checkpoint F-REP-10**: validaciones verdes y PR con las tres revisiones.

## Fase 4: F-REP-11 · Carritos abandonados (MSF-1100)

| Tarea | Descripción | Estado |
|---|---|---|
| T026 | [F-REP-11] Vitest primero: lista de carritos (texto hostil solo como texto en el plan B; en el plan A lo cubre T031 (SC-EST-20), productos, valor, último paso, pedido confirmado excluido, «Otro paso», resumen coherente) (SC-EST-14, SC-EST-15) | pendiente |
| T027 | [F-REP-11] Pestaña «Carritos abandonados» según plan A o B; si es B, función de lectura y carga por tandas (FR-EST-10) | pendiente |
| T028 | [F-REP-11] E2E: aceptar cookies, agregar a la lista, cortar en un paso y ver el carrito en el panel (SC-EST-16) | pendiente |
| T029 | [F-REP-11] Documentación, manual, ayuda, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` y validaciones de la fase | pendiente |

**Checkpoint F-REP-11**: validaciones verdes y PR con las tres revisiones.
