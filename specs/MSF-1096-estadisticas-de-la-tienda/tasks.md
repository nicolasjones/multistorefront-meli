# Tasks: Estadísticas de la tienda (MSF-1096)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Validación**: `pnpm lint`, `pnpm build`, `pnpm infra:config`, `pnpm test`, `pnpm test:db`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII). Se invoca `/speckit-implement` fase por fase.

## Fase 1: F-REP-09 · Instalar y probar Matomo (MSF-1097)

- [ ] T001 [F-REP-09] Test de infraestructura `infra/matomo/matomo.test.mjs`: Compose válido, sin secretos en Git, lista de plugins = núcleo gratuito (SC-EST-03)
- [ ] T002 [F-REP-09] `infra/matomo/` (compose dev/vps/estricto, MariaDB, archivado por cron, `.env.example`), `dev:matomo` y `infra:config` (FR-EST-01, FR-EST-02)
- [ ] T003 [F-REP-09] Provisión de superusuario desde entorno, registro cerrado y privacidad (IP anonimizada, retención 180 días) (FR-EST-02, FR-EST-11)
- [ ] T004 [F-REP-09] Script de datos sintéticos (≥ 3 sitios, ≥ 10.000 acciones, carritos abandonados y pedidos) y medición de consumo (SC-EST-01)
- [ ] T005 [F-REP-09] Prueba del lector de un solo sitio con token de vencimiento corto (SC-EST-12) y de carritos uno por uno y recorridos (SC-EST-04)
- [ ] T006 [F-REP-09] `docs/estadisticas-tienda.md` con (a)–(d), cifras y decisión plan A/B; si es B, actualizar spec/plan/tasks de H3 y H4 en el mismo PR (SC-EST-04)
- [ ] T007 [F-REP-09] Despliegue en el workflow de infraestructura del VPS y agregar `matomo` a los alcances de `CLAUDE.md`/constitución

**Checkpoint F-REP-09 (puerta)**: informe aprobado por el dueño; sin él no empiezan las fases 2–4. PR con las tres revisiones.

## Fase 2: F-TDA-32 · Medir todas las acciones de la tienda (MSF-1098)

- [ ] T008 [F-TDA-32] pgTAP: `matomo_site_id` único/check, `anon` lee por host y no escribe, `guardar_analitica_tienda` no lo pisa, RPC de escritura solo `service_role` (FR-EST-04, FR-EST-05, SC-EST-08)
- [ ] T009 [F-TDA-32] Migración aditiva de columna, `analitica_por_dominio` ampliada (desde su última definición) y RPC de escritura, con reversión en el encabezado; renumerar sobre `origin/dokploy`; `pnpm der:check`
- [ ] T010 [F-TDA-32] Vitest primero: `matomoTienda` (sin consentimiento 0 pedidos, aceptar tarde, revocar, sin id, payloads sin datos personales, bloqueador) (SC-EST-05, SC-EST-07)
- [ ] T011 [F-TDA-32] `lib/matomoTienda.ts`, montaje en `MedicionTienda` sin tocar GA4/Meta (FR-EST-06)
- [ ] T012 [F-TDA-32] Inventario: `lib/tiendaAccionesMedidas.ts` con cada ruta y acción de la tienda y guardián de cobertura (SC-EST-06)
- [ ] T013 [F-TDA-32] `lib/pasosPedido.ts` y medición de la lista, el presupuesto y el pedido por paso, comercio electrónico incluido (FR-EST-07)
- [ ] T014 [F-TDA-32] Llamadas de medición en los componentes del inventario (fichas, catálogo, buscador, contacto, WhatsApp, newsletter, opiniones, cuenta, lista)
- [ ] T015 [F-TDA-32] Función/script de aprovisionamiento del sitio y lector (idempotente, solo `service_role`) (plan §7)
- [ ] T016 [F-TDA-32] Revisar el texto del aviso de cookies (P1) y la regla «función nueva = medición» como Principio X de la constitución
- [ ] T017 [F-TDA-32] E2E: dos tiendas de seed miden a su sitio; sin consentimiento no hay pedidos a Matomo (SC-EST-05, SC-EST-08)
- [ ] T018 [F-TDA-32] Documentación (`docs/estadisticas-tienda.md`, `docs/tiendas-online.md`) y validaciones de la fase

**Checkpoint F-TDA-32**: validaciones verdes y PR con las tres revisiones.

## Fase 3: F-REP-10 · Sección Estadísticas en el panel (MSF-1099)

- [ ] T019 [F-REP-10] Vitest del `handler.ts` de `emitir-acceso-estadisticas`: sin JWT, otra organización, empresa no accesible, sin `reportes`, 503, vencimiento, sin tokens en logs (SC-EST-09, SC-EST-12)
- [ ] T020 [F-REP-10] RPC de resolución empresa→sitio (`security invoker`, filtro de organización/empresa/sección) con pgTAP (FR-EST-08)
- [ ] T021 [F-REP-10] Edge Function `emitir-acceso-estadisticas` y secretos en `supabase/functions/.env.example` (FR-EST-08)
- [ ] T022 [F-REP-10] Vitest de la pantalla: pestañas, período, estados, permisos, «Todas mis empresas» y **cambio de empresa** (SC-EST-10, SC-EST-11, SC-EST-13), axe 320/768/1440
- [ ] T023 [F-REP-10] `EstadisticasTienda.tsx` + `InformeMatomoEmbebido.tsx` con `FiltroEmpresa`, ruta/recurso, `manualPorDestino.ts`, ayuda (FR-EST-09)
- [ ] T024 [F-REP-10] E2E: ver las estadísticas de la tienda propia y no poder pedir otra (SC-EST-09)
- [ ] T025 [F-REP-10] Matriz pantalla↔criterios y fila «Empresa activa» verificadas con `pnpm matriz:check`; documentación, manual y `pnpm docs:capturas`

**Checkpoint F-REP-10**: validaciones verdes y PR con las tres revisiones.

## Fase 4: F-REP-11 · Carritos abandonados (MSF-1100)

- [ ] T026 [F-REP-11] Vitest primero: lista de carritos (productos, valor, último paso, pedido confirmado excluido, «Otro paso», resumen coherente) (SC-EST-14, SC-EST-15)
- [ ] T027 [F-REP-11] Pestaña «Carritos abandonados» según plan A o B; si es B, función de lectura y carga por tandas (FR-EST-10)
- [ ] T028 [F-REP-11] E2E: aceptar cookies, agregar a la lista, cortar en un paso y ver el carrito en el panel (SC-EST-16)
- [ ] T029 [F-REP-11] Documentación, manual, ayuda, `pnpm docs:capturas`, fila de `docs/roadmap-template.md` y validaciones de la fase

**Checkpoint F-REP-11**: validaciones verdes y PR con las tres revisiones.
