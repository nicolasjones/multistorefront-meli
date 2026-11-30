---
owner: plataforma
sources:
  - scripts/verificar-tracker-vs-repo.mjs
---

# Auditoría del tracker contra el repo (noviembre 2026)

Resultado de los tickets MSF-662 («El tracker no refleja el repo») y MSF-912 (auditoría H14, ítems marcados como entregados que no lo están), de la épica MSF-733. Fecha de la auditoría: 2026-11-29, contra `origin/dokploy`.

## Resumen

| Estado real | Ítems |
| --- | --- |
| ENTREGADO (con evidencia en dokploy) | 57 |
| PARCIAL | 2 |
| NO ENTREGADO CON TRABAJO PENDIENTE | 7 |
| NO VA A PASAR (propuesta de cierre administrativo) | 4 |
| Total auditado ítem por ítem | 70 |

Alcance: los ítems nombrados en MSF-662 y MSF-912 (MSF-232 y sus historias, MSF-349, MSF-344, MSF-361, MSF-168, MSF-789 y sus historias, MSF-841, MSF-845), todos los del tablero con la etiqueta `sin-evidencia` o `cierre-administrativo` (hoy 8 y 44, no los 34 y 9 que citaba el ticket: el tablero cambió) y los ítems que MSF-663 nombra (MSF-523, MSF-527). El verificador marca 132 ítems en Review In DEV o Finalizada sin referencia en dokploy: 7 ya están auditados en la tabla de abajo (MSF-349, 441, 442, 663, 742, 790, 795) y los otros 125 no estaban en el alcance de los tickets, así que quedan sin auditar en la sección «Línea base pendiente».

Hallazgo principal: **MSF-232 ya está en dokploy** (PR #559 y los de sus historias 418, 424, 576, 641, 642, 645). La inconsistencia que describe MSF-662 estaba resuelta; lo que falta es el control automático (esta entrega). Lo único que sigue sin llegar a dokploy de lo nombrado en los tickets es el cierre de caja (MSF-349, F-VTA-33): su código vive en `origin/epic/MSF-193-ventas-mejoras`.

## Método (reproducible)

- Tablero: `GET /projects/MSF/issues/board` (más `/issues/archived`) y `GET /projects/MSF` para columnas y etiquetas.
- Entrega: `git log origin/dokploy -i -E --grep 'MSF-NNN([^0-9]|$)'` (PR mergeado, o commit llegado por una rama de épica ya integrada). Si no hay referencia: `git log --all --grep`, `git branch -r`, PR por `head=` (REST puntual) y búsqueda del código, la migración, la spec o la pantalla por nombre en `origin/dokploy`.
- El mismo control corre solo con `node scripts/verificar-tracker-vs-repo.mjs` (ver [docs/control-ci.md](control-ci.md)).

## Tabla completa

| Ticket | Columna al auditar | Estado real | Evidencia | Acción propuesta |
| --- | --- | --- | --- | --- |
| MSF-168 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #548; a5164c096 feat(MSF-168): vistas analitica de Service y pruebas pgTAP | Ninguna. |
| MSF-200 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #271; 95a8fd760 feat(MSF-200): migraciones de alícuotas de IVA, IVA por categoría y precio final | Ninguna. |
| MSF-232 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #510 #524 #552; 8ce8c84ff docs(MSF-232): spec de cobro, avisos y pestaña de Service en la ficha | Ninguna. |
| MSF-344 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #521; 13a566ece feat(MSF-344): pantalla de inicio con tarjetas por rol y accesos directos | Ninguna. |
| MSF-349 | Review In DEV | NO ENTREGADO CON TRABAJO PENDIENTE | Código, migraciones 20270202201100-02, pgTAP y pantalla solo en origin/epic/MSF-193-ventas-mejoras (PR #512 mergeado a la rama de épica); 13 archivos/1550 líneas no están en dokploy. | Abrir PR de la rama de épica a dokploy (renumerar migraciones). Sigue en Review In DEV: no se mueve (hay rama). |
| MSF-361 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #523; bb2daa15d feat(MSF-361): tabla, recálculo y vistas de alertas de Inicio | Ninguna. |
| MSF-418 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #502; 9d4fb803e feat(MSF-418): migraciones del cobro de reparación con comprobante de Ventas | Ninguna. |
| MSF-424 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #507; 932bf1433 feat(MSF-424): migraciones de avisos al cliente por estado de reparación | Ninguna. |
| MSF-437 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #360; 65731f852 feat(MSF-437): migración y pgTAP del contacto con formulario | Ninguna. |
| MSF-441 | Review In DEV | ENTREGADO | Entregado por MSF-373 (PR #833, c8337d740 «sugiere el dólar oficial de una fuente pública»); useCotizacionSugerida y DialogoCargarDolar en dokploy; docs/precios.md §F-PRE-13. | Quitar la etiqueta sin-evidencia (la evidencia es MSF-373). |
| MSF-442 | Review In DEV | ENTREGADO | Pantalla productos/listas-de-precios, migraciones 20270340000000_listas_precios y siguientes, docs/listas-de-precios.md en dokploy (épica de listas de precios, spec 20270327-100000). | Quitar la etiqueta sin-evidencia; la evidencia es la épica de listas de precios. |
| MSF-473 | Review In DEV | ENTREGADO | Duplicado unificado (MSF-908, 7fb60ac1a: MSF-473 -> MSF-471); el bloqueo server-side está en dokploy (0ac7d1368, migración 20261014100000_bloqueo_acceso_en_servidor.sql). | Ninguna (ya cierre-administrativo). |
| MSF-474 | Review In DEV | ENTREGADO | Duplicado unificado (MSF-908: MSF-474 -> MSF-472); Auth Hook en dokploy (0ac7d1368, supabase/config.toml). | Ninguna (ya cierre-administrativo). |
| MSF-476 | Review In DEV | ENTREGADO | Duplicado de MSF-477 (MSF-908); entrega: 0ac7d1368 «bloqueo de ingreso en el servidor con Auth Hook» y migración 20261014100000 en dokploy. | Ninguna (ya cierre-administrativo). |
| MSF-503 | Review In DEV | NO VA A PASAR | Cero commits; el hallazgo está duplicado dos veces en el texto y solo pide registrar una relación de orden de merge de MSF-282 que ya está escrita en tasks.md. | Proponer cierre administrativo (lo decide Nicolás). |
| MSF-520 | Finalizada | ENTREGADO | Mergeado en dokploy: PR #1054; 756d5e37c Seguimiento MSF-520 citado en el simulacro y estado parcial en el roadmap (MSF-517) | Ninguna. |
| MSF-523 | Review In DEV | ENTREGADO | f9747ff05 «condiciones de compra, proveedores por producto y listas de precios de proveedor» (lote 60, PR #1186, dokploy). | Ninguna. |
| MSF-526 | Review In DEV | ENTREGADO | 656cd661d + merge #1186: importar y «Exportar» (pages/proveedores/list.tsx, probado en list.test.tsx) en dokploy. | Ninguna. |
| MSF-527 | Review In DEV | ENTREGADO | 656cd661d «n.º correlativo y exportar el listado (MSF-527, ...)» y 219bedef6 (PR #1186, dokploy). | Ninguna. |
| MSF-528 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #168; 15f499b45 feat(proveedores): costo de cada producto en la ficha del proveedor (MSF-528) | Ninguna. |
| MSF-529 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #170; d67d614b8 feat(productos): código de barras (EAN-13) del producto (MSF-529) | Ninguna. |
| MSF-530 | Review In DEV | ENTREGADO | f9747ff05 «proveedores por producto» + merge #1186 en dokploy; el fix.md «not-applied» de .specify/bugs/msf-530 quedó superado. | Ninguna. |
| MSF-532 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #999; 043be5993 fix(MSF-532): Verificación externa: correo saliente real por SMTP self-hosted (FR-012b de MSF-148) | Ninguna. |
| MSF-576 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #510; fb7df908e test(MSF-576): E2E del recorrido de cobro y avisos, índice y roadmap | Ninguna. |
| MSF-606 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #634; 3faf8b48f fix(MSF-606): el rol Técnico se puede invitar y asignar por empresa | Ninguna. |
| MSF-641 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #552; 5cc0fa821 docs(MSF-641): causa raíz del descuento por cliente: migraciones de MSF-232 | Ninguna. |
| MSF-642 | Review In DEV | ENTREGADO | Mergeado en dokploy: 5183c22c7 docs(MSF-641): seguimiento MSF-642 con dueño para restaurar el descuento en MSF-232 | Ninguna. |
| MSF-645 | Review In DEV | ENTREGADO | Mergeado en dokploy: 8f2a9ab4d fix(MSF-645): fixture de stock en service_cobro y historial aislado en test de cobros | Ninguna. |
| MSF-662 | Backlog | NO ENTREGADO CON TRABAJO PENDIENTE | Este lote (feat/lote-122-verificar-tracker-vs-repo) agrega scripts/verificar-tracker-vs-repo.mjs; MSF-232 ya está en dokploy (PR #559). | Cerrar al mergear el PR del lote. |
| MSF-663 | Review In DEV | ENTREGADO | Los cuatro seguimientos de proveedores (523, 526, 527, 530) quedaron implementados en el lote 60 (PR #1186, dokploy; f9747ff05, 656cd661d). | Quitar sin-evidencia; el ítem se puede cerrar administrativamente. |
| MSF-740 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #993; ef9bd4bec docs(MSF-673): registra la tarea de seguimiento MSF-740 en el informe de fix | Ninguna. |
| MSF-742 | Review In DEV | NO VA A PASAR | Incidente operativo puntual del 2026-11-01 (2 runners offline); sin commits ni rama. El CI hoy elige runner por variable (CI_RUNS_ON_PR / CI_RUNS_ON_PESADO en validate.yml, lote 99, 6f3f4dc53). | Proponer cierre administrativo (lo decide Nicolás). |
| MSF-749 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #1004; 15d30f90f fix(MSF-749): el guard de migraciones juzga solo las migraciones de la rama | Ninguna. |
| MSF-752 | Finalizada | NO VA A PASAR | PR #675 cerrado sin mergear (duplicado de #581, también cerrado sin mergear); rama fix/bug-MSF-752 sin integrar. Reemplazado por CI_RUNS_ON_PR/CI_RUNS_ON_PESADO (6f3f4dc53, lote 99). | Proponer cierre administrativo; hoy figura Finalizada sin entrega propia (lo decide Nicolás). |
| MSF-768 | Review In DEV | ENTREGADO | La rama fix/bug-MSF-768 no se mergeó (PR #674 cerrado como duplicado), pero el grant select (contacto_id) está en dokploy vía MSF-748 (20270202200500_comprobantes_contacto_id_lectura.sql). | Ninguna. |
| MSF-784 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #688; 323157eaa docs(MSF-784): regla del merge commit en la base como fuente de verdad del deploy a DEV | Ninguna. |
| MSF-785 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #689; 3208e1ff7 docs(MSF-785): evidencia de deploy a DEV de MSF-192 | Ninguna. |
| MSF-789 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #715; 7ee38f8b3 feat(clientes): carga infinita en los listados de Clientes y contactos | Ninguna. |
| MSF-790 | Review In DEV | ENTREGADO | useListadoAcumulado, useImagenesProductos y docs/listados.md presentes en dokploy (PR #690 de la épica MSF-789). | Quitar sin-evidencia. |
| MSF-791 | Review In DEV | ENTREGADO | Mergeado en dokploy: 9b74338e5 feat(ventas): carga infinita y miniatura en devoluciones y faltantes de ventas | Ninguna. |
| MSF-792 | Review In DEV | ENTREGADO | Mergeado en dokploy: d4201efcb feat(stock): carga infinita y miniatura de producto en los listados de Stock | Ninguna. |
| MSF-793 | Review In DEV | ENTREGADO | Mergeado en dokploy: 7ee38f8b3 feat(clientes): carga infinita en los listados de Clientes y contactos | Ninguna. |
| MSF-794 | Review In DEV | ENTREGADO | Mergeado en dokploy: a6b13c830 feat(listados): carga infinita en proveedores, consultas, historial, service y precios | Ninguna. |
| MSF-795 | Review In DEV | ENTREGADO | Los PR de 791-794 y los hooks de 790 están mergeados en dokploy (merge commits). La verificación en dev no es comprobable desde el repo. | Verificar en dev a mano (no se puede desde el repo). |
| MSF-796 | Review In DEV | ENTREGADO | Mergeado en dokploy: adf631106 fix(tienda): impide borrar archivos de identidad referenciados por la base (MSF-796) | Ninguna. |
| MSF-841 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #887 #893 #894; acc9e49b0 feat(MSF-841): agregar tipografías Bricolage Grotesque y DM Sans a la tienda | Ninguna. |
| MSF-843 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #1170; 2fdedfa21 fix(MSF-843): quality imprime completa la salida del check que falla | Ninguna. |
| MSF-845 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #897 #901; 1120b9fee feat(MSF-845): carga infinita en los listados de la tienda pública | Ninguna. |
| MSF-859 | Review In DEV | PARCIAL | El job e2e-tienda existe y es no bloqueante (continue-on-error por vars.E2E_TIENDA_BLOQUEA, validate.yml); falta el paso operativo de poner la variable en true tras ~10 corridas verdes. | Es una variable del repo que fija Nicolás; mantener cierre-administrativo si se decide diferir. |
| MSF-906 | Review In DEV | NO ENTREGADO CON TRABAJO PENDIENTE | Sin commits ni rama. Hoy 54 ítems en estados de entrega conservan etiquetas de señal (escalado, flagged, 🔴, escala-humano). | Movido a Backlog (no hay trabajo hecho); lo cubrirá una limpieza automática de etiquetas. |
| MSF-912 | Backlog | NO ENTREGADO CON TRABAJO PENDIENTE | Este lote entrega la auditoría (docs/auditoria-tracker-vs-repo-2026-11.md) y el verificador; de los ~40 ítems citados, la mayoría hoy sí están en dokploy. | Cerrar al mergear el PR del lote. |
| MSF-932 | Review In DEV | ENTREGADO | Mergeado en dokploy: 69b878a5e test(ventas): paridad tienda-local y contratos de reportes del precio promocional (F-4) | Ninguna. |
| MSF-933 | Review In DEV | ENTREGADO | Mergeado en dokploy: 0e82cc277 fix(ventas): copiar presupuesto aplica el descuento del cliente (MSF-933) (#994) | Ninguna. |
| MSF-935 | Review In DEV | NO VA A PASAR | Sin commits; el ítem es condicional («solo si se decide cambiar la Decisión 6») y la Decisión 6 quedó implementada sin cambiar el PDF (docs/promociones-precio.md). | Proponer cierre administrativo (lo decide Nicolás). |
| MSF-936 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #991; 9806fa116 feat(precios): ignorar promocion no menor al normal y avisar al cargarla | Ninguna. |
| MSF-937 | Review In DEV | ENTREGADO | Procedimiento y aviso en el mostrador (useBanderaPromociones, docs/ventas-comprobantes.md §S6) en dokploy. | Ninguna. |
| MSF-938 | Review In DEV | PARCIAL | Medición hecha (PR #1026, 7daf09a22: el costo de precio_para es la compuerta de permisos); la optimización «abaratar o set-based» no se hizo. | Mantener como seguimiento; decidir si abaratar vale la pena. |
| MSF-940 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #1111; f586e5449 fix(tienda): corrige los hallazgos de la revisión de QA y código de B2 (MSF-176) | Ninguna. |
| MSF-941 | Review In DEV | ENTREGADO | Mergeado en dokploy: 2a80c3c65 feat(consultas): crear presupuesto desde una consulta de pedido (MSF-941) | Ninguna. |
| MSF-942 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #1111; fa03ceec6 feat(ventas): filtro por canal en Presupuestos y aviso por correo de presupuestos de la tienda | Ninguna. |
| MSF-943 | Review In DEV | NO ENTREGADO CON TRABAJO PENDIENTE | Sin commits, rama ni PR; crear_presupuesto_tienda sigue creando presupuestos «sin validez» (migración 20270507300300). | Movido a Backlog (no hay trabajo hecho). |
| MSF-945 | Review In DEV | ENTREGADO | Mergeado en dokploy: dc40db1af fix(tienda): hashea al visitante de los envíos con HMAC y restringe su lectura por sección (MSF-945) | Ninguna. |
| MSF-952 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #1062; 4a93f4212 feat(MSF-952): envío automático de avisos por WhatsApp | Ninguna. |
| MSF-955 | Review In DEV | NO ENTREGADO CON TRABAJO PENDIENTE | Sin commits, rama ni PR; no existe tabla ni pantalla de plantillas de WhatsApp por empresa. | Movido a Backlog (no hay trabajo hecho). |
| MSF-956 | Review In DEV | NO ENTREGADO CON TRABAJO PENDIENTE | Sin commits, rama ni PR; el único escáner del código es el de código de barras del producto, no el de QR de service. | Movido a Backlog (no hay trabajo hecho). |
| MSF-958 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #1108; 859901ff6 feat(promociones): avisa al cargar una promoción bajo el costo (MSF-958) | Ninguna. |
| MSF-961 | Review In DEV | ENTREGADO | Mergeado en dokploy: PR #1107; bb6cdd7ef Merge pull request #1107 from nicolasjones/epic/MSF-515-lote-16-front-e2e | Ninguna. |
| MSF-967 | Review In DEV | ENTREGADO | Mergeado en dokploy: 048cef2ed test(newsletter): fija que solo los confirmados reciben y cuentan como activos | Ninguna. |
| MSF-984 | Review In DEV | ENTREGADO | Corregido en el repo del orquestador (ffd04aff «el release no abre PRs de merge a DEV para épicas desarrollo-manual»), no en multistorefront-meli. | Ninguna. |
| MSF-996 | Finalizada | ENTREGADO | scripts/verificar-migraciones.mjs (+ tests y docs/verificar-migraciones.md) existe hoy en dokploy. | Ninguna; el ítem quedó resuelto. |

## Movimientos hechos en el tracker

Regla aplicada: solo se movió un ítem en Review In DEV o Finalizada con estado real NO ENTREGADO y sin ningún trabajo (ni rama ni PR), y solo a `Backlog`. A esos cuatro además se les quitó la etiqueta `cierre-administrativo` (era lo único que los eximía del verificador; las demás etiquetas no se tocaron). Nunca se movió a una columna que active al poller ni hacia Finalizada; no se borró ni archivó nada. Cada ítem auditado recibió un comentario con el veredicto y la evidencia.

| Ítem | Movimiento |
| --- | --- |
| MSF-906 | Review In DEV -> Backlog |
| MSF-943 | Review In DEV -> Backlog |
| MSF-955 | Review In DEV -> Backlog |
| MSF-956 | Review In DEV -> Backlog |

## Propuestas de cierre administrativo (NO VA A PASAR)

No se cerraron: las decide Nicolás.

- MSF-503 (Review In DEV): Cero commits; el hallazgo está duplicado dos veces en el texto y solo pide registrar una relación de orden de merge de MSF-282 que ya está escrita en tasks.md.
- MSF-742 (Review In DEV): Incidente operativo puntual del 2026-11-01 (2 runners offline); sin commits ni rama. El CI hoy elige runner por variable (CI_RUNS_ON_PR / CI_RUNS_ON_PESADO en validate.yml, lote 99, 6f3f4dc53).
- MSF-752 (Finalizada): PR #675 cerrado sin mergear (duplicado de #581, también cerrado sin mergear); rama fix/bug-MSF-752 sin integrar. Reemplazado por CI_RUNS_ON_PR/CI_RUNS_ON_PESADO (6f3f4dc53, lote 99).
- MSF-935 (Review In DEV): Sin commits; el ítem es condicional («solo si se decide cambiar la Decisión 6») y la Decisión 6 quedó implementada sin cambiar el PDF (docs/promociones-precio.md).

## Decisión tomada (delegada)

- El verificador cuenta como «referenciado» un ítem si su número `MSF-NNN` aparece en un commit de `origin/dokploy`, o si lo está algún descendiente (las épicas se mergean con el número de sus historias). Alternativas descartadas: (a) contar el código `F-XXX-NN` del título: un commit de docs que dice «F-VTA-33 solo está en la rama de la épica» daría por entregado el cierre de caja, que no lo está; (b) expandir rangos como «MSF-648 a 915» de un asunto de commit: taparía ítems no entregados.
- El verificador no se cablea al CI porque el CI no tiene la clave del tracker; queda como comando manual con un job programado sugerido en docs/control-ci.md.
- Los ítems de la línea base no se movieron ni se comentaron: auditarlos uno por uno queda como seguimiento.

## Línea base pendiente

Ítems en Review In DEV o Finalizada sin ninguna referencia en dokploy que no estaban en el alcance de los tickets (125). Son candidatos: muchos son errores corregidos en lotes con un rango de números en el asunto del commit (por ejemplo «MSF-648 a 915» en el lote 99) y otros pueden no estar entregados. Quedan como excepciones aceptadas hasta que se audite cada uno; cualquier ítem NUEVO en esa situación hace fallar el verificador.

| Ítem | Columna | Título |
| --- | --- | --- |
| MSF-227 | Review In DEV | F-VTA-24 · Registro de envíos en moto |
| MSF-243 | Review In DEV | F-VTA-25 · Rendición de motos |
| MSF-257 | Review In DEV | F-VTA-26 · Avisar a clientes con faltantes |
| MSF-270 | Review In DEV | F-VTA-27 · Aviso automático al ingresar mercadería |
| MSF-281 | Review In DEV | F-REP-07 · Analítica avanzada embebida |
| MSF-287 | Review In DEV | F-REP-08 · Resumen programado por correo |
| MSF-290 | Finalizada | F-PRF-01 · Perfil propio |
| MSF-383 | Review In DEV | F-PRV-04 · Registrar ingreso de mercadería |
| MSF-393 | Review In DEV | F-PRV-05 · Historial de ingresos de mercadería |
| MSF-404 | Review In DEV | F-PRV-06 · Anular un ingreso de mercadería |
| MSF-453 | Review In DEV | F-CLI-21 · Listas de precios por cliente |
| MSF-478 | Review In DEV | [Seg. MSF-477] Cerrar oráculo de enumeración de correos en el bloqueo de ingreso |
| MSF-501 | Review In DEV | [Cierre MSF-455] Última fase (T020, T021, T022, T023) |
| MSF-505 | Review In DEV | [Seg. MSF-180] Trasladar public.clientes al esquema dominio (Principio VII) |
| MSF-512 | Review In DEV | [Cierre MSF-162] Última fase (T005, T006, T007) |
| MSF-513 | Review In DEV | [Seg. MSF-502] Hallazgos fuera de alcance (2) |
| MSF-519 | Review In DEV | [Seg. MSF-517] Hallazgos fuera de alcance (2) |
| MSF-533 | Review In DEV | Verificación externa: timeout del plan hosted de Supabase (FR-009 de MSF-119) |
| MSF-574 | Review In DEV | [Cierre MSF-145] Última fase (T019, T020, T021) |
| MSF-580 | Review In DEV | [Revisión] Docs citan scripts/verificar-migraciones.mjs, que no existe (multistorefront-me |
| MSF-584 | Review In DEV | Revisión semanal: hallazgos menores |
| MSF-586 | Review In DEV | [Bug] E2E existentes escriben en `dominio` con la service-role key y fallan (permission de |
| MSF-590 | Review In DEV | [Bug] `main` y `dokploy` divergieron: la documentación de usuario quedó en la rama sin el  |
| MSF-592 | Review In DEV | [Bug] No se puede borrar una organización con ingresos de mercadería (FK RESTRICT y trigge |
| MSF-593 | Review In DEV | [Bug] service_role no puede escribir en `public.clientes` (permission denied for function  |
| MSF-600 | Review In DEV | [Bug] `anular_comprobante` permite anular una factura con cobros parciales registrados |
| MSF-612 | Review In DEV | [Bug] Configuraciones que prometen algo que no hacen o remiten a pantallas inexistentes |
| MSF-624 | Review In DEV | [Bug] Tienda pública: los botones no toman el color de la identidad de la tienda y la tipo |
| MSF-625 | Review In DEV | [Bug] Rentabilidad: «El tablero todavía no está disponible para tu organización» en una or |
| MSF-632 | Review In DEV | Mostrador abre por URL comprobantes de otra tienda: 403 con mensaje engañoso y lectura RES |
| MSF-634 | Review In DEV | Pestañas de Tienda piden empresas con id vacío (400 22P02) por useEmpresa |
| MSF-638 | Review In DEV | obtener_reparacion responde 500 (P0002) fuera del alcance del usuario en vez de 404/403 |
| MSF-640 | Review In DEV | Ficha de empresa con rol Consulta muestra a la vez selector de organización y de empresa c |
| MSF-650 | Review In DEV | [Bug] El Inbucket de PRD y STG es público: cualquiera puede leer los correos de recuperaci |
| MSF-651 | Review In DEV | [Bug] Cualquier miembro de la organización, incluso con rol Consulta, puede escribir y bor |
| MSF-658 | Review In DEV | [Bug] El DEV tiene una migración huérfana y otra registrada con un nombre distinto al de l |
| MSF-659 | Review In DEV | [Bug] Imprimir factura/remito, registrar faltante y guardar envío fallan en el servidor cu |
| MSF-660 | Review In DEV | [Bug] Las notas de crédito no descuentan el saldo de la factura: una factura en Deuda con  |
| MSF-661 | Review In DEV | [Bug] Se puede anular una factura ya Entregada y el stock vuelve al depósito aunque la mer |
| MSF-666 | Review In DEV | [Bug] La migración de clientes no carga la aceptación de correo masivo: la base migrada qu |
| MSF-667 | Review In DEV | [Bug] Un cobro mal cargado no se puede corregir: no existe reverso de cobro y las facturas |
| MSF-668 | Review In DEV | [Bug] Decisiones abiertas sin dueño: no se puede facturar un presupuesto aceptado y los da |
| MSF-669 | Review In DEV | [Bug] Faltan pruebas globales de seguridad en pgTAP: superficie de anon en `publico`, `sea |
| MSF-670 | Review In DEV | [Bug] `anon` y `authenticated` conservan TRUNCATE, TRIGGER y REFERENCES en decenas de tabl |
| MSF-671 | Review In DEV | [Bug] Higiene del DEV: 13 migraciones «aplicada-manual», 357 sin statements, una organizac |
| MSF-676 | Review In DEV | [Bug] El check de arquitectura de `pnpm calidad` ejecuta un paquete placeholder, siempre d |
| MSF-681 | Review In DEV | [Bug] El documento dice que la sesión vence a las 12 h en el servidor, pero solo vence en  |
| MSF-684 | Review In DEV | [Bug] La política de egress de los workers valida 0 workers aunque hay 3: el gate de `work |
| MSF-686 | Review In DEV | [Bug] Pantallas que cargan sin manejar el error y `localStorage` sin try/catch: estados fa |
| MSF-691 | Review In DEV | [Bug] SDLC: PRs abandonados y en conflicto contra `main` (#287, #366, #460, #515, #518) y  |
| MSF-695 | Review In DEV | [Bug] Tienda pública sin metadatos SEO ni título por página: la pestaña dice «web», `lang= |
| MSF-708 | Review In DEV | [Bug] La «verificación de restauración» no prueba el procedimiento real: tolera cualquier  |
| MSF-709 | Review In DEV | [Bug] Respaldos sin timeout ni alerta de ausencia, seis flows sin manejo de errores y el w |
| MSF-710 | Review In DEV | [Bug] Flows que corren cada minuto sin `concurrency` y con reclamos más cortos que el peor |
| MSF-711 | Review In DEV | [Bug] El correo masivo puede salir con el enlace de baja apuntando a `localhost` porque el |
| MSF-714 | Review In DEV | [Bug] Retención de copias por cantidad y no por día, copias de imágenes completas sin tope |
| MSF-729 | Review In DEV | [Bug] El servidor MCP muere con cualquier excepción del handler (dos acciones o vistas por |
| MSF-730 | Review In DEV | [Bug] `chat-ia-responder`: traga errores de persistencia, falla con varias herramientas en |
| MSF-737 | Review In DEV | [seguimiento] RLS de comprobantes/RMA: exigir nivel de Ventas en cada empresa, no solo emp |
| MSF-744 | Review In DEV | [seguimiento] Dos migraciones con versión duplicada 20270121120000 en dokploy bloquean tod |
| MSF-763 | Review In DEV | [seguimiento MSF-164] El watchdog escala como «traba» las épicas con espera real por depen |
| MSF-771 | Review In DEV | [Seguimiento MSF-597] Confirmar si el rol mostrador puede recibir y entregar equipos en Se |
| MSF-772 | Review In DEV | [seguimiento MSF-722] El job `database` está rojo en la base por 3 tests pgTAP ajenos al P |
| MSF-780 | Review In DEV | [seguimiento MSF-232] Evidencia E2E en DEV: reparación con 2 ítems → comprobante en Ventas |
| MSF-781 | Review In DEV | [Cierre MSF-352] Última fase (T038, T039, T040, T041) |
| MSF-787 | Finalizada | [Tests] Cobertura que QA pidió en MSF-722 y quedó sin hacer: `buscarProductosConAviso` y ` |
| MSF-800 | Review In DEV | [Bug] CI `web` rojo en la rama de la épica MSF-445: `show.reparaciones.test.tsx` — "useCon |
| MSF-801 | Review In DEV | [Bug] CI `application`: el paso «avisar el link del visor en el PR» falla con `gh: command |
| MSF-803 | Review In DEV | [seguimiento MSF-279] `database` posiblemente rojo en la base de la épica MSF-149 por 2 te |
| MSF-805 | Review In DEV | [Bug] PR #722 (fix Superset «Historia»): `quality`/commitlint en rojo por header de commit |
| MSF-808 | Review In DEV | [Bug] PR #737 (fix MSF-683): CI `web` shard 2/3 rojo por un `setState` sin guarda de desmo |
| MSF-813 | Review In DEV | [Cierre MSF-164] Última fase (T070, T071, T072) |
| MSF-815 | Review In DEV | [Cierre MSF-363] Última fase (T022, T023, T024) |
| MSF-818 | Review In DEV | [Cierre MSF-450] Última fase (T010, T011, T012) |
| MSF-826 | Review In DEV | Tiendas · El menú superior lista ~190 categorías sin estilo |
| MSF-827 | Review In DEV | Tiendas · Categorías vacías y repetidas en menú y home |
| MSF-829 | Review In DEV | Tiendas · Ficha de producto incompleta (WhatsApp, descripción, imagen, relacionados) |
| MSF-830 | Review In DEV | Tiendas · El catálogo no muestra listado, contador ni «Ordenar por» |
| MSF-831 | Review In DEV | Tiendas · Contacto sin los bloques y mensajes del prototipo |
| MSF-832 | Review In DEV | Tiendas · Mundo JC y San Javucho muestran las mismas categorías y conteos (no se filtran p |
| MSF-833 | Review In DEV | [Bug] PR #831 (MSF-145) bloqueado: conflicto de merge con `main`; el rojo de `application` |
| MSF-842 | Review In DEV | [Bug] PR #876 (fix UI hallazgos E2E): CI `application`/`validacion` rojo — `SOLO_LECTORES` |
| MSF-851 | Review In DEV | Inicio: E2E de los bloques de gestión y de «Movimientos por producto» con los tres roles ( |
| MSF-860 | Review In DEV | [Bug] PR #923 (ci/e2e-de-tienda-en-el-ci): CI `application`/`e2e-tienda`/`validacion` rojo |
| MSF-861 | Review In DEV | [Bug] PR #908 (feat/inicio-fotos-y-tarjetas-arriba): CI `web (2)` rojo — chunk de react-ro |
| MSF-867 | Review In DEV | [Lote L03] Edge functions / IA / MCP sin control de acceso ni de errores (6 bugs consolida |
| MSF-868 | Review In DEV | [Lote L04] Checks del CI que no bloquean lo que deben bloquear (3 bugs consolidados) |
| MSF-876 | Review In DEV | [Lote L15] Service-role escribe en `dominio` (E2E y dataset demo) (3 bugs consolidados) |
| MSF-880 | Review In DEV | [Lote L20] Baja de organización y FK diferidas (3 bugs consolidados) |
| MSF-881 | Review In DEV | [Lote L21] Inicio · tablero: modo oscuro, RPC partida y E2E (3 bugs consolidados) |
| MSF-883 | Review In DEV | [Lote L23] Roles: qué ve y qué puede hacer cada rol (5 bugs consolidados) |
| MSF-884 | Review In DEV | [Lote L24] Textos y copy de pantalla (6 bugs consolidados) |
| MSF-885 | Review In DEV | [Lote L25] Reparaciones: orden de ingreso, estado entregado y aviso al cliente (3 bugs con |
| MSF-886 | Review In DEV | [Lote L26] Productos y configuraciones que prometen lo que no hacen (3 bugs consolidados) |
| MSF-887 | Review In DEV | [Lote L27] Comprobantes: anular con cobros, nota de crédito y devolución (2 bugs consolida |
| MSF-888 | Review In DEV | [Lote L28] Mostrador y pestañas de Tienda por URL (2 bugs consolidados) |
| MSF-889 | Review In DEV | [Lote L29] Consultas: estados configurables e importación del historial (2 bugs consolidad |
| MSF-890 | Review In DEV | [Lote L31] Clientes: schema, IVA, identificador externo y acceso (4 bugs consolidados) |
| MSF-891 | Review In DEV | [Lote L32] Facturación: detalle de factura, repairing 404/403 y layout de Ventas (3 bugs c |
| MSF-892 | Review In DEV | [Lote L33] Empresas: columnas «Sin configurar» y settings de la ficha (2 bugs consolidados |
| MSF-894 | Review In DEV | [Lote L35] Estado real del DEV: migraciones y pruebas de la base (5 bugs consolidados) |
| MSF-896 | Review In DEV | [Lote L37] Redondeo de precios, orden y buscador en Rentabilidad (2 bugs consolidados) |
| MSF-899 | Review In DEV | [Auditoría] 462 de 466 funciones `security definer` usan `search_path = public` en vez de  |
| MSF-902 | Review In DEV | [Auditoría] 37 de los 49 PRs abiertos están en conflicto (`DIRTY`): ninguno mergea y bloqu |
| MSF-905 | Review In DEV | [Auditoría] El ruleset tiene `strict_required_status_checks_policy: false` pero MSF-755 do |
| MSF-913 | Review In DEV | [Auditoría] Cobertura de tests por archivo: 38% (235 de 623 archivos de `apps/web/src`) |
| MSF-915 | Review In DEV | [Auditoría] 683 migraciones aplicadas en DEV vs 291 archivos en el repo: el estado de la b |
| MSF-917 | Review In DEV | [Auditoría] 750 funciones `security definer` con `search_path` no vacío en la base viva (c |
| MSF-918 | Review In DEV | [Auditoría] 137 claves foráneas sin índice + 9 tablas con RLS sin política + 1 vista sin ` |
| MSF-922 | Review In DEV | [Auditoría] Dos tablas sin clave primaria: `dominio.cotizacion_aplicada` y `dominio.cotiza |
| MSF-923 | Review In DEV | [Auditoría] 1 clave foránea `NOT VALID`: la integridad no está garantizada |
| MSF-926 | Review In DEV | [Auditoría] 8 de los 9 workflows sin `timeout-minutes`: un job colgado deja un runner self |
| MSF-927 | Review In DEV | [Auditoría] El nombre del template se ve en la app: «Automation Platform Template» en el l |
| MSF-931 | Review In DEV | Seguimiento CI: pasar el job e2e-tienda a requerido |
| MSF-947 | Review In DEV | [Seguimiento MSF-945] La poda de tienda_envios corre solo por empresa al registrar un enví |
| MSF-964 | Review In DEV | E2E: migrar cuenta-web-cliente al fixture compartido (firma distinta) |
| MSF-965 | Review In DEV | E2E: exportacion-total, importaciones e importaciones-a11y agotan 5 min en la interfaz |
| MSF-972 | Review In DEV | [Bug] `e2e/acceso-publico.e2e.ts` (MSF-119:T020) sigue en rojo por timeout de teardown — y |
| MSF-974 | Review In DEV | Listas de precios: exportar la lista del cliente en la planilla de clientes |
| MSF-976 | Review In DEV | Listas de precios: listas por tienda o por tipo de cliente |
| MSF-981 | Review In DEV | [Bug] Test baja_organizacion_reparaciones_real.test.sql usa current_date: database rojo in |
| MSF-989 | Review In DEV | [seguimiento MSF-856] Dos E2E con sesión fallan en dokploy: avisos-acceso (403 en usuarios |
| MSF-990 | Review In DEV | Costos adicionales por unidad: el monto decimal se muestra redondeado ("$ 13" para 12,5) |
| MSF-992 | Review In DEV | [Seguimiento MSF-861] Mock de Supabase en tests de apps/web no implementa .schema(...) — v |
| MSF-993 | Review In DEV | [Decisión] Interés por WhatsApp: la tabla intereses_whatsapp no la carga nadie en producci |

## Excepciones aceptadas del verificador

Lista que lee `scripts/verificar-tracker-vs-repo.mjs`: los ítems de este bloque no hacen fallar el comando. Para sacar uno, audítalo, dejalo entregado (o con `cierre-administrativo` si no va a pasar) y borralo de la lista. Son 132 números: 7 ya auditados en la tabla (MSF-349, MSF-441, MSF-442, MSF-663, MSF-742, MSF-790, MSF-795) y 125 sin auditar (la línea base).

<!-- excepciones:inicio -->
MSF-227 MSF-243 MSF-257 MSF-270 MSF-281 MSF-287 MSF-290 MSF-349 MSF-383 MSF-393 MSF-404 MSF-441 MSF-442 MSF-453 MSF-478 MSF-501 MSF-505 MSF-512 MSF-513 MSF-519 MSF-533 MSF-574 MSF-580 MSF-584 MSF-586 MSF-590 MSF-592 MSF-593 MSF-600 MSF-612 MSF-624 MSF-625 MSF-632 MSF-634 MSF-638 MSF-640 MSF-650 MSF-651 MSF-658 MSF-659 MSF-660 MSF-661 MSF-663 MSF-666 MSF-667 MSF-668 MSF-669 MSF-670 MSF-671 MSF-676 MSF-681 MSF-684 MSF-686 MSF-691 MSF-695 MSF-708 MSF-709 MSF-710 MSF-711 MSF-714 MSF-729 MSF-730 MSF-737 MSF-742 MSF-744 MSF-763 MSF-771 MSF-772 MSF-780 MSF-781 MSF-787 MSF-790 MSF-795 MSF-800 MSF-801 MSF-803 MSF-805 MSF-808 MSF-813 MSF-815 MSF-818 MSF-826 MSF-827 MSF-829 MSF-830 MSF-831 MSF-832 MSF-833 MSF-842 MSF-851 MSF-860 MSF-861 MSF-867 MSF-868 MSF-876 MSF-880 MSF-881 MSF-883 MSF-884 MSF-885 MSF-886 MSF-887 MSF-888 MSF-889 MSF-890 MSF-891 MSF-892 MSF-894 MSF-896 MSF-899 MSF-902 MSF-905 MSF-913 MSF-915 MSF-917 MSF-918 MSF-922 MSF-923 MSF-926 MSF-927 MSF-931 MSF-947 MSF-964 MSF-965 MSF-972 MSF-974 MSF-976 MSF-981 MSF-989 MSF-990 MSF-992 MSF-993
<!-- excepciones:fin -->

## Ítems NO entregados que la etiqueta `cierre-administrativo` no exime

Lista que lee el verificador: aunque lleven `cierre-administrativo`, si vuelven a Review In DEV o Finalizada sin referencia en dokploy se marcan. Son los que esta auditoría declara NO entregados y con etiqueta de cierre (hoy sin etiqueta y en Backlog).

<!-- noentregados:inicio -->
MSF-906 MSF-943 MSF-955 MSF-956
<!-- noentregados:fin -->
