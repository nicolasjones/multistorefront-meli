# Tasks: Calidad de la tienda (MSF-1091)

**Spec**: [`spec.md`](./spec.md) · **Plan**: [`plan.md`](./plan.md)
**Validación por fase**: `pnpm test:db`, `pnpm lint`, `pnpm build`, `pnpm test:web`, `pnpm der:check`, `pnpm docs:check`, `pnpm prepush`. Esquema re-verificado (Principio VII). Cada fase se implementa por separado con `/clear` entre una y otra.

## Fase 1 · F-TDA-28 · Reportar un error desde la ficha y el carrito (MSF-1092)

- [ ] T001 [F-TDA-28] pgTAP `consultas_origen_error.test.sql`: `check`s, nombre/contacto nulables solo con `origen = 'error'`, bandera apagada → `sin_acceso`, host genérico, aislamiento entre tiendas, límite (3/min, sin IP), texto inválido, producto ajeno ignorado, catálogo de `anon` (CA-101…CA-107)
- [ ] T002 [F-TDA-28] Migraciones `20270611000000` y `20270611000100` (consultas + RPC + bandera), renumeradas sobre `origin/dokploy`; reversión en el encabezado
- [ ] T003 [P] [F-TDA-28] Vitest de `tiendaReportarError.ts` y del formulario (validación por campo, errores, `limite`, confirmación, ficha y carrito, bandera apagada = sin botón)
- [ ] T004 [F-TDA-28] Componente `ReportarError` en la ficha y el carrito, `lib/tiendaReportarError.ts`; `pnpm prototipo:inventario` y matriz
- [ ] T005 [F-TDA-28] E2E Playwright: visitante reporta desde la ficha y el carrito con la bandera encendida
- [ ] T006 [F-TDA-28] Documentación (`docs/tienda-contacto.md`, ayuda, manual) y fila de `docs/roadmap-template.md`

**Checkpoint F1**: validaciones verdes y PR con las tres revisiones.

## Fase 2 · F-CON-13 · Recibir los reportes en Consultas (MSF-1093)

- [ ] T007 [F-CON-13] Auditar con `grep` cada consumidor de `consultas.nombre`/`contacto` (avisos, «Responder por», exportación, analítica, IA) y listar en el PR cuáles toleran nulo (CA-203)
- [ ] T008 [F-CON-13] Vitest y pgTAP primero: bandeja con origen `error`, «Sin contacto», sin «Responder por», permisos por sección y tienda, cambio de empresa activa (CA-201, CA-202, CA-204, CA-205)
- [ ] T009 [F-CON-13] Etiqueta «Error reportado» y manejo de contacto nulo en `pages/consultas` y en los consumidores auditados
- [ ] T010 [F-CON-13] E2E: el reporte de la Fase 1 aparece en la bandeja del Administrador y no en otra tienda
- [ ] T011 [F-CON-13] Documentación (`docs/consultas.md`, ayuda, manual) y capturas `pnpm docs:capturas`

**Checkpoint F2**: validaciones verdes y PR con las tres revisiones.

## Fase 3 · F-OPI-22 · Fotos en las opiniones (MSF-1094)

- [ ] T012 [F-OPI-22] pgTAP `opiniones_fotos.test.sql`: tabla, cascadas sin huérfanos, aislamiento, exportación total, cuenta ajena/suspendida/panel → `sin_acceso`, tope de 3, vuelta a `pendiente`, ninguna RPC pública devuelve rutas (CA-302…CA-307)
- [ ] T013 [F-OPI-22] Migraciones `20270611000200` y `20270611000300` (tabla, bucket, política del Administrador, RPC), renumeradas; `conjuntos_exportacion_total()` desde la última versión vigente
- [ ] T014 [P] [F-OPI-22] Vitest primero de la Edge Function `opinion-foto` (firma de bytes, tamaño, tipo, cantidad, cuenta, bandera, cupo, URL solo con opinión aceptada) y de `lib/tiendaOpinionesFotos.ts`
- [ ] T015 [F-OPI-22] Edge Function `opinion-foto` (subir, borrar, firmar lectura, barrido de huérfanos); `service_role` solo en la función
- [ ] T016 [F-OPI-22] Campo de fotos en el formulario y en «Mis opiniones», miniaturas con `MiniaturaProducto` en la ficha; Vitest de componentes y a11y
- [ ] T017 [F-OPI-22] E2E: subir foto → pendiente no visible por URL → aceptada visible → rechazada deja de servirse
- [ ] T018 [F-OPI-22] Documentación (`docs/tienda-opiniones.md`, `docs/seguridad-tienda-opiniones.md`, ayuda, manual)

**Checkpoint F3**: validaciones verdes y PR con las tres revisiones.

## Fase 4 · F-OPI-23 · Aprobar con los datos de compra y eliminar (MSF-1095)

- [ ] T019 [F-OPI-23] pgTAP `opiniones_eliminar_y_compras.test.sql`: `eliminar_opinion` (solo Administrador, `PT412`, idempotencia, rutas devueltas, evento `opinion.eliminada` sin texto), compras (mismo cliente y producto, anulados excluidos, otra organización o cliente nunca, lectura por Administrador), `listar_opiniones` con `fotos` y `compras` (CA-401…CA-406)
- [ ] T020 [F-OPI-23] Verificar qué comprobantes registran canal; si no hay dato, omitirlo y anotar la diferencia en el PR (supuesto 5)
- [ ] T021 [F-OPI-23] Migración `20270611000400` (`eliminar_opinion`, `private.compras_de_opinion`, extensión de `listar_opiniones` con `drop` de la firma vigente, tipo de evento), renumerada
- [ ] T022 [P] [F-OPI-23] Vitest primero de `lib/opiniones.ts` (validación por fila de fotos y compras) y de la pantalla: recuadro del cliente, «No registra compras», diálogo de eliminar, cierre de diálogos al **cambiar de empresa activa**
- [ ] T023 [F-OPI-23] Pantalla `Opiniones`: fotos, recuadro del cliente, compras con enlace al comprobante, «Eliminar» y su diálogo; `pnpm prototipo:inventario` y matriz
- [ ] T024 [F-OPI-23] E2E: Administrador ve compras y fotos, acepta, elimina y los archivos desaparecen
- [ ] T025 [F-OPI-23] Documentación, ayuda y manual, capturas `pnpm docs:capturas opiniones`, fila de `docs/roadmap-template.md` y cierre de la épica (aviso al dueño de los supuestos)

**Checkpoint F4**: validaciones verdes y PR con las tres revisiones.
