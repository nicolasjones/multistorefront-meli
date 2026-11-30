---
owner: tecnico
sources: []
---

# Revisión página por página de la deriva de documentación (MSF-991, MSF-862) · primera mitad

Revisión hecha el 2026-11-29 (lote 118, con una segunda ronda por la revisión de exactitud) de las páginas que `node scripts/docs-drift.mjs` marcaba como desactualizadas, **de la A a la M por nombre de
archivo** (incluye `docs/system-design/` y `docs/tecnico/`; `docs/producto/` y de la N a la Z las revisa otro agente en paralelo). Decisión tomada (delegada): **no se
regeneraron los hashes en bloque** (eso marcaría como revisado lo que nadie contrastó); cada página se leyó contra el diff de sus fuentes desde el commit de
su hash (`sourceAt` del manifest) y contra el código vigente. Si seguía siendo verdadera se dejó el texto y se marcó con `revisada: 2026-11-29` en su
frontmatter; si no, se corrigió contra el código y las migraciones vigentes y se marcó igual. Alternativa descartada: regenerar `docs/manifest.json` entero.

Cómo se regenera el hash de una sola página: se edita la página (aquí, el campo `revisada` del frontmatter), se la commitea y se corre
`node scripts/docs-manifest.mjs`; el script conserva el hash de las páginas cuyo contenido no cambió y recalcula `sourceHash` y `sourceAt` solo de las
que cambiaron.

Resultado: **66 páginas revisadas** (28 corregidas, 38 sigue vigente). Quedan sin revisar en esta mitad: 0.

| Página | Veredicto | Evidencia |
|---|---|---|
| `acceso-soporte.md` | corregida | El flow cierre-accesos-soporte.yml sumó recoverMissedSchedules: NONE; se agregó a la página. |
| `administracion-organizacion.md` | corregida | organizacion/edit.tsx ahora optimiza el logo (WebP 1024 px) y acepta originales de hasta 15 MB; el tope de 1 MB rige sobre el resultado. |
| `adoptar-blindaje-imagenes-workers.md` | corregida | worker-images.yml usa DOCKER_CONFIG temporal y sin id-token; workers/CONTRATO.md suma los topes de Postgres; se agregó. |
| `adoptar-ci-base-aislada.md` | sigue vigente | validate.yml cambió runs-on, pasos docs/infra y suites; el job database descrito (reclamar/liberar, timeout 40, TTL 75) no cambió. |
| `adoptar-cicd-staging-produccion.md` | corregida | deploy-infraestructura-vps.yml ahora falla sin SUPERSET_URL (MSF-713); migraciones-cloud.yml suma concurrencia y alerta-ci; se agregó. |
| `adoptar-ciclo-ejecuciones.md` | corregida | workers/CONTRATO.md sumó los topes de Postgres (MSF-871); se agregó la referencia en la sección 3.5. |
| `adoptar-conexiones-oauth.md` | sigue vigente | Solo cambia la inyección de dependencias (crearAdmin) del handler y una fila de data-model; la guía no describe esos detalles. |
| `adoptar-kit-panel-operable.md` | sigue vigente | destinosPanel.ts sumó la entrada Comisiones y renombró una etiqueta; la guía solo remite al archivo como patrón. |
| `adoptar-tooling-typescript.md` | sigue vigente | package.json sumó scripts nuevos y entrypoint del runner se reescribió; los scripts migrados que lista la tabla siguen existiendo. |
| `alta-de-organizaciones.md` | sigue vigente | crear-organizacion/handler.ts solo cambió el formato de logs de error (log-seguro); la página no documenta logs. |
| `ambientes-verificacion.md` | sigue vigente | Cambios en validación de --host de known-hosts y runs-on/alerta de migraciones-cloud; la página describe secrets y nombres de Environments, que no cambiaron. |
| `analitica-avanzada.md` | sigue vigente | Las tablas resumen_semanal_* pasaron a dominio (spec) pero la página no las nombra; ReporteEmbebido y emitir-acceso-reporte solo suman logs/cleanup. |
| `asistente-catalogo.md` | sigue vigente | Solo cambió la redacción de la verificación de FR-022 en la spec; los permisos descritos (feature + nivel_seccion) siguen igual. |
| `avisos-por-correo.md` | sigue vigente | enviar-avisos.yml sumó recoverMissedSchedules: NONE y tasks.md solo marcó tareas; el comportamiento descrito no cambia. |
| `ayuda-en-panel.md` | sigue vigente | Los cambios son contenidos de ayuda y una entrada nueva en destinosPanel/manualPorDestino; la página documenta el mecanismo (archivos y mapeo), que no cambió. |
| `busqueda-global.md` | sigue vigente | Solo cambió tasks.md de la spec (marcas [x]); la RPC y la UI descritas no se tocaron. |
| `capturas-documentacion.md` | sigue vigente | capturar-pantallas.mjs ahora rechaza PANTALLAS_VIEWPORTS inválido; el uso documentado (320,768,1440) sigue válido. |
| `catalogo-exportacion.md` | sigue vigente | Cambios: marcas de tasks.md y columna/filtro ML retirados del prototipo Productos.dc.html; la página no los menciona. |
| `catalogo-importacion.md` | corregida | La migración citada 20270121121307 no existe: private.reconciliar_importaciones_fallidas está en 20270206100005_importacion_cierre_fallida.sql; se corrigió. Los topes de Postgres del worker no alteran el flujo. |
| `catalogo.md` | corregida | No existe código de Mercado Libre en supabase/apps/workers/infra (solo comentarios) y el lote 105 retiró el filtro ML; la línea que decía que ML sigue operando por producto se reescribió. Segunda ronda: mover_productos_categoria responde PT404; se cambió P0002 por «no existe» (línea de Authz). |
| `ci-self-hosted-storage.md` | sigue vigente | validate.yml mantiene exactamente 6 jobs con cache: pnpm y usa CI_RUNS_ON_PESADO; compose.yaml del runner solo endurece el supervisor, sin volumen compartido de store. |
| `cobros-por-comprobante.md` | sigue vigente | verificar-migraciones.mjs sumó chequeos de reversión y fecha válida; la página solo cita el guard de versión/orden, que sigue. |
| `configuracion-dolar-y-precio-propio.md` | corregida | La cotización se muestra con formatearCotizacion (hasta 4 decimales, formatearImporteHasta) y no con el formato de 2 decimales; se aclaró en la página. |
| `contactos.md` | corregida | `40001` de actualizar_contacto es hoy PT412 (migración 20270507450000, docs/errores-negocio-postgrest.md); se reemplazó por «conflicto de edición» con remisión. |
| `contrarreembolsos-transporte.md` | sigue vigente | Igual que cobros-por-comprobante: el guard de orden de versión descrito sigue; se sumaron chequeos que la página no describe. |
| `correo-masivo.md` | corregida | correo-masivo.yml sumó recoverMissedSchedules: NONE; se agregó a la sección de robustez del flow. Segunda ronda: detalle_campana_correo responde PT404; se cambió «responde P0002» por «no existe». |
| `cotizacion-configuracion.md` | sigue vigente | Solo cambió el contrato de la spec con una nota sobre PT404/PT412; la página no cita códigos. |
| `cotizacion-historial.md` | sigue vigente | Solo cambió tasks.md de la spec (marcas [x]). |
| `cotizacion-recalculo.md` | corregida | previsualizar/confirmar_cotizacion responden PT404 (pgTAP cotizacion_recalculo.test.sql); se reemplazó P0002 por el error `sin_cotizacion_pendiente`. |
| `crear-producto-derivado.md` | sigue vigente | Los nombres/variables que lista (name:, RUNNER_REPO/RUNNER_NAME, red de Superset, compose.deploy.yaml) existen tal cual en infra/runner y infra/superset; los cambios son endurecimiento y notas de solo desarrollo del mcp-server. |
| `dataset-demo.md` | corregida | 90-consultas.sql y 99-fechas.sql ahora siembran cada toque de WhatsApp también como consulta (MSF-993); se agregó a la fila 07. Segunda ronda: sobraba un paréntesis de cierre. |
| `deployment.md` | corregida | SUPERSET_URL faltante ahora falla también en staging (MSF-713); validate.yml usa cache: pnpm en 6 jobs y CI_RUNS_ON_*; el CLI de Supabase se instala con instalar-binario-verificado.sh; tres pasajes reescritos. |
| `documentacion-cambios.md` | sigue vigente | docs.yml solo cambió runs-on y validate.yml suma pasos ajenos a la guarda; lo que la página describe de docs-check/drift no cambió. No se tocó el párrafo del conteo de deriva (lo reconcilia el PR de integración). |
| `documentos-ia.md` | corregida | indexar-documento y preguntar-documentos ahora exponen Retry-After por CORS (Access-Control-Expose-Headers); se agregó. |
| `empresa-activa.md` | corregida | Las migraciones citadas (20261024100400/500) no existen: las definiciones vigentes son 20261205100400_responsables_rol_por_empresa.sql y 20261205100500_consultas_devolucion_revisor.sql (private.responsables_posibles por rol en la empresa); se corrigieron las citas. |
| `funciones-edge-endurecimiento.md` | corregida | invitar-miembro ya usa public.cuenta_auth_por_correo (migración 20270531000000, lote 109) y no listUsers: el pendiente quedó tachado; baja-correo-masivo avisa una vez por instancia si x-forwarded-for no trae lo esperado. El resto (logs, Retry-After por CORS, cupos) ya estaba documentado. |
| `guard-migraciones.md` | corregida | verificar-migraciones.mjs suma el chequeo de Reversión (MSF-900) y de versión con fecha válida (MSF-589) sobre migraciones nuevas; se agregó una sección y la remisión a docs/verificar-migraciones.md. |
| `historial-ventas.md` | sigue vigente | El flow suma recoverMissedSchedules: NONE y el worker topes de Postgres; ninguno altera lo descrito. |
| `importaciones.md` | sigue vigente | workers/CONTRATO.md solo suma la sección de topes de Postgres; el flujo de importaciones no cambió. |
| `integracion-dokploy-main.md` | sigue vigente | verificar-manual-fuentes.mjs ahora rechaza fuentes con '..' y docs.yml cambia runs-on; el procedimiento y la mención de deriva pendiente siguen siendo ciertos. |
| `iva-precio-final.md` | sigue vigente | iva.ts solo suma PT404 al mapeo de errores y limpia un comentario; el cálculo al centavo descrito no cambió. |
| `monitoreo.md` | sigue vigente | Los tres flows de monitoreo solo suman recoverMissedSchedules: NONE; frecuencias y alertas descritas no cambian. |
| `system-design/arquitectura.md` | sigue vigente | Solo cambió el arranque del Superset local (cuenta admin vía script); la página no describe ese arranque. |
| `system-design/infra.md` | sigue vigente | deploy-vps.mjs ahora rechaza valores por defecto públicos y deployment.md amplió sus fuentes; la página describe la topología (Supabase self-hosted en VPS con Dokploy, Kestra, Superset, Nango), que no cambió. |
| `system-design/modo-oscuro.md` | corregida | Decía que el modo oscuro «queda por implementar»; existe para el tablero de Inicio (pages/inicio/ModoOscuroInicio.tsx, tema/temaPanel.ts `temaPanelOscuro`, tema/coloresOscuros.ts, MSF-849) y el global sigue pendiente; se aclaró. |
| `tecnico/adr.md` | sigue vigente | mkdocs.yml solo agregó entradas de menú y docs-check.mjs cambió el parseo del menú; la lista de ADR y su estado no cambiaron. |
| `tecnico/arquitectura.md` | sigue vigente | Cambios de package.json (scripts, fflate a dependencies), runs-on y pasos de CI; la página describe componentes (Refine, Supabase, Kestra, Superset, workers, CI/CD self-hosted + Dokploy) que siguen. |
| `tecnico/auditoria-y-soporte.md` | corregida | cierre-accesos-soporte.yml sumó recoverMissedSchedules: NONE; se agregó junto a la descripción de la concurrencia. |
| `tecnico/biblioteca.md` | corregida | mkdocs.yml agregó service-comisiones (producto y técnico), gates-vitalidad y cierre-de-tareas, que el índice no enlazaba; se agregaron los cuatro enlaces (los archivos existen). |
| `tecnico/catalogo-costo-y-disponibilidad.md` | sigue vigente | Las fuentes son specs/ y supabase/migrations completos; todos los archivos, migraciones y objetos que cita existen, el merge a485805f sigue sin estar en main y el comportamiento del formulario (disponibilidad calculada) coincide con FormularioProducto. |
| `tecnico/catalogo-productividad.md` | corregida | La página decía que pnpm docs:capturas no existe; existe (package.json, MSF-644), pero ninguna spec de e2e/capturas cubre estas pantallas ni existe docs/producto/img/catalogo-productividad; se reescribió el pendiente. Segunda ronda: P0002 de producto o categoría inexistente reemplazado por «no existe» con remisión a errores-negocio-postgrest.md. |
| `tecnico/cierre-de-tareas.md` | sigue vigente | consolidar-marcas-tasks.mjs solo normaliza el id a mayúsculas y validate.yml suma pasos ajenos; el procedimiento descrito no cambia. |
| `tecnico/contactos.md` | corregida | Dos líneas con 40001 de actualizar_contacto, hoy PT412 (20270507450000); se reemplazó por «conflicto de edición» con remisión a errores-negocio-postgrest.md. |
| `tecnico/cotizacion-sugerida-y-mayoristas.md` | sigue vigente | La página ya dice que F-PRE-14 se descartó y se retomó (cambió solo la redacción en la spec); handler.ts suma manejarSinCaida (502) y logs seguros, coherente con lo documentado. |
| `tecnico/dolar-y-recalculo.md` | corregida | previsualizar/confirmar_cotizacion responden PT404 (pgTAP cotizacion_recalculo.test.sql) y la página decía P0002; se quitó el código por función y se remitió a docs/errores-negocio-postgrest.md. Nota: puede solaparse con el lote 119. Segunda ronda: se quitó la mención al código viejo. |
| `tecnico/empresas.md` | corregida | La política empresas_update ahora exige nivel_seccion('empresas')=edicion (20270507240000) y authenticated no lee cuit/correo/whatsapp (20270507210400, empresa_datos); la página las describía solo 'por organización'; se aclaró. |
| `tecnico/flujos.md` | sigue vigente | Solo cambiaron spec.md del listado de catálogo (retiro del filtro ML) y tasks.md de newsletter, que la página solo enlaza. |
| `tecnico/importaciones-y-monitoreo.md` | sigue vigente | Los tres flows de monitoreo solo suman recoverMissedSchedules: NONE; nada de lo descrito cambia. |
| `tecnico/inicio-tablero.md` | corregida | El modo oscuro de Inicio se resolvió en MSF-849 (ModoOscuroInicio, temaPanelOscuro) y la página lo daba por pendiente en dos filas; se actualizó. |
| `tecnico/inicio-y-alertas.md` | corregida | alertas-inicio.yml suma recoverMissedSchedules: NONE y _shared/token.ts rechaza tokens débiles salvo bandera local; se agregaron ambos datos a la descripción del flow. |
| `tecnico/listados.md` | sigue vigente | Los cambios en las pantallas son de texto, formato de importes y refs en useLayoutEffect; la página ya registra la única excepción (stock/ordenes-compra con TablePagination, verificado), que useListadoLocal no lo usa ninguna pantalla y que la épica no está en main. |
| `tecnico/mejoras-de-clientes-y-proveedores.md` | sigue vigente | clientes/list.tsx suma el botón y diálogo «Asignar lista de precios» (épica de listas) y proveedores/show.tsx cambió con condiciones de compra; lo documentado (etiquetas, contactos) sigue igual. |
| `tecnico/runbooks/ci-trabado.md` | sigue vigente | Los comandos (ci:estado, ci:limpiar, ci:gate), ci-janitor cada 6 h, RUNNER_REPLICAS (RUNNER_SLOTS) y CI_PAUSED existen; la nota de lote 99 ya cubre runs-on por variables. |
| `tecnico/runbooks/cola-eventos.md` | corregida | entregar-webhooks-api.yml suma recoverMissedSchedules: NONE; se agregó junto a la descripción del flow. |
| `tecnico/runbooks/db-restore.md` | sigue vigente | Solo cambió validate.yml con pasos ajenos; el procedimiento de restore y reaplicar privilegios no depende de ello. |
| `tecnico/runbooks/deploy-fallido.md` | corregida | El workflow ahora falla sin SUPERSET_URL (MSF-713) y el preflight rechaza valores por defecto públicos; se agregaron ambos a los pasos. |
