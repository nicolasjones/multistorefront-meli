---
owner: tecnico
sources: []
---

# Revisión página por página del drift de documentación (lote 119, MSF-991 punto 2 / MSF-862)

Segunda mitad (por nombre de archivo, de la N a la Z) de las páginas de `docs/` que `pnpm docs:drift` marcaba por cambio en sus `sources:`, más las del manual de usuario `docs/producto/` que figuraban en ese listado. La primera mitad (A a M) la revisa el lote 118.

**Decisión tomada (delegada):** no se regeneran los hashes en bloque (sería marcar como revisado sin revisar). Cada página se leyó contra el diff de sus fuentes desde el commit de su hash (`git diff <sourceAt> HEAD -- <sources>`) y contra el código vigente; solo después se regeneró el hash de esa página. Alternativa descartada: ejecutar el generador del manifest sobre todo el árbol y aceptar el resultado.

Criterio de veredicto:

- **sigue vigente**: el cambio de las fuentes no altera nada de lo que la página afirma (renombres de código de error, formateo de importes, casillas de `tasks.md`, logs, tests, refactors internos).
- **corregida**: la página decía algo que ya no es cierto o le faltaba algo que el código ya hace; se corrigió contra el código y las migraciones vigentes. En docs técnicas se retiraron los códigos de error por función y se remite a `docs/errores-negocio-postgrest.md`.

Resumen: 105 páginas revisadas (51 corregidas, 54 siguen vigentes).

Cinco páginas que no figuraban en el listado de drift se corrigieron por lo hallado al revisar: `docs/producto/ingreso-de-mercaderia.md`, `docs/producto/ventas-despacho-y-faltantes.md` y `docs/producto/ventas-listado-estados-y-anulacion.md` (la entrada del menú de Ventas pasó de «Faltantes» a «Faltantes de despacho»), y `docs/producto/opiniones.md` (la tienda pública ya muestra y recibe opiniones, tras la bandera) y `docs/tecnico/ventas-listado-estados-y-anulacion.md` (código de error de `emitir_nota_credito`, migrada a PT409).

## Registro

| Página | Veredicto | Evidencia |
|---|---|---|
| `docs/clientes.md` | corregida | (drift nuevo tras integrar dokploy, página de la mitad A-M) exportarClientes.ts acepta PT412 desde la ola 17 (exportar_clientes_lote); las dos menciones de 40001 se reemplazaron por «conflicto de versión» con remisión a errores-negocio-postgrest.md |
| `docs/notificaciones-en-panel.md` | corregida | marcar_notificaciones_leidas pasó a (p_ids, p_todas) en 20270516000200; CampanitaNotificaciones envía p_todas:true; la página no lo decía |
| `docs/operar-sistema.md` | sigue vigente | package.json solo agrega scripts; comandos citados existen; horas de flows y topes PG coinciden con infra/kestra/flows y workers/CONTRATO.md |
| `docs/pagos-conciliacion.md` | corregida | fuentes solo cambian fechaDeMarca/guard de migraciones: contenido verdadero; se retiraron los códigos de error por función (regla) y se remite a errores-negocio-postgrest.md |
| `docs/producto/README.md` | corregida | destinosPanel.ts agrega la entrada Servicio técnico > Comisiones (/service-tecnico/comisiones); la fila del menú no la mencionaba; se agregó y se enlazaron las guías de Service |
| `docs/producto/asistente.md` | corregida | chat-ia-responder pasó al cupo persistente de 30/hora (cupo-ia.ts LIMITE_CUPO_POR_HORA) y a columnas autorizadas por fuente (columnasParaSelect); la guía no lo decía |
| `docs/producto/capacidades.md` | corregida | destinosPanel agrega Servicio técnico > Comisiones; el resumen del área no lo mencionaba (template-capabilities.json solo sube versiones); se agregó con enlace a service-comisiones.md |
| `docs/producto/catalogo-alta-y-edicion.md` | corregida | edit.tsx suma ProveedoresDelProducto y productos.ts el rechazo por Rentabilidad/costo+proveedor; FormularioProducto bloquea Guardar mientras optimiza fotos; spec 15 MB ya estaba en la guía; se agregaron ambos |
| `docs/producto/catalogo-costo-y-disponibilidad.md` | corregida | list.tsx/productosListado.ts agregan filtro Stock bajo (solo con acceso a Stock) y el costo sale del proveedor principal; se agregaron ambas notas; formato de dos decimales sigue igual |
| `docs/producto/catalogo-listado-y-categorias.md` | corregida | list.tsx real: Precio en pesos siempre, Costo/Margen solo con Rentabilidad, Stock = etiqueta de disponibilidad; la guía decía «—» en Precio/Margen/Stock |
| `docs/producto/catalogo-productos.md` | corregida | edit.tsx agrega la sección Proveedores del producto (ProveedoresDelProducto); la sección Editar no la describía; resto (Stock bajo, columnas, precio) coincide con list.tsx |
| `docs/producto/catalogo-variantes-y-relacionados.md` | sigue vigente | solo cambia el formateo de precio (formatoImporte, dos decimales) y el mapeo de códigos de error PT404/PT412; textos al usuario iguales |
| `docs/producto/contactos.md` | sigue vigente | ficha.tsx y VincularComprobanteDialog solo cambian el formateo de importes (formatearImporte); la guía no cita formato |
| `docs/producto/correo-masivo-a-clientes.md` | corregida | el prototipo y list.tsx suman «Marcar aceptación» masivo en Clientes; la regla de aceptación solo hablaba de marcar de a uno; se agregó con enlace a clientes.md |
| `docs/producto/ingreso-de-mercaderia.md` | corregida | (fuera del drift) destinosPanel renombró la entrada «Faltantes» a «Faltantes de despacho»; la guía decía «Ventas → Faltantes» |
| `docs/producto/inicio-y-alertas.md` | corregida | inicio/: nuevas alertas cobros_pendientes y faltantes (inicio.ts, migración 20270325000000), interruptor Modo oscuro (ModoOscuroInicio) y bloques Resumen/Salidas con carga independiente (BloquesGestion); se agregaron |
| `docs/producto/migracion-inicial-de-datos.md` | corregida | entidades/clientes.ts suma la columna opcional acepta_correo; la lista de columnas de Clientes no la tenía; agregada |
| `docs/producto/newsletter.md` | corregida | DialogoNuevaCampana prepara copias de imágenes (prepararImagenesNewsletter) al enviar; no estaba descrito; agregado |
| `docs/producto/notificaciones.md` | sigue vigente | CampanitaNotificaciones solo cambia el parámetro interno de «Marcar todas» (p_todas); lo visible por la persona no cambió |
| `docs/producto/opiniones.md` | corregida | (fuera del drift, pedido por la revisión) la ficha monta OpinionesProducto, existen FormularioOpinion y «Mis opiniones» y las migraciones 20270419000000/100: la frase «todavía no se ven en la tienda pública» era falsa; la bandera tienda_opiniones sigue apagada por defecto |
| `docs/producto/precios-e-iva.md` | corregida | listas-de-precios.tsx suma ListasPorTipoCliente y las listas ya cambian el precio de venta (ver listas-de-precios.md); la guía decía que solo se guardaban/asignaban y que no había listas mayoristas; reescrito |
| `docs/producto/precios-masivos.md` | sigue vigente | precios-masivos.tsx solo cambia el formateo del importe (formatearNumeroImporte, dos decimales); sin cambio de comportamiento |
| `docs/producto/ranking-avanzado-de-clientes.md` | sigue vigente | el único cambio de la fuente (Clientes.dc.html, prototipo) agrega «Marcar aceptación» en el listado de Clientes: no toca el ranking |
| `docs/producto/ranking-de-clientes.md` | sigue vigente | periodosRanking.ts solo agrega fechaDeMarca/guarda de fecha inválida (corrección interna) y el prototipo agrega «Marcar aceptación»; el ranking descrito no cambió |
| `docs/producto/service-cobro-y-avisos.md` | corregida | reparacion.tsx: agrega RepartoComision, remonta la pantalla por :id y conserva la casilla Avisar si se cancela la entrega; la guía no lo decía; agregado (códigos de error solo se remapearon) |
| `docs/producto/service-listado-items-impresion.md` | corregida | reparacion.tsx suma la sección RepartoComision y remonta la ficha por :id; la ficha no mencionaba la comisión; agregado con enlace a service-comisiones.md |
| `docs/producto/service-repuestos-y-stock.md` | sigue vigente | reparacionItems.ts solo remapea códigos de estado de error; mensajes al usuario iguales |
| `docs/producto/service-seguimiento-y-reportes.md` | sigue vigente | los cambios de reparacion.tsx (casilla de aviso, comisión, remontado por :id) no tocan el enlace público ni los reportes; el botón «Enlace de seguimiento» sigue solo con edición |
| `docs/producto/sistema-de-diseno.md` | corregida | temaPanel.ts exporta temaPanelOscuro (modo oscuro del tablero de Inicio); la guía decía «modo oscuro: no incluido»; ajustado |
| `docs/producto/tienda-seo-legal-y-estados.md` | sigue vigente | cambios solo de rendimiento (precarga del chunk de ruta) y de registro de errores en tienda-seo; sin efecto visible descrito en la guía |
| `docs/producto/usuarios-y-roles.md` | corregida | roles/list.tsx suma la acción «Ver comisiones» (solo Servicio técnico; migración 20270515000000: Administración y Administrador); cuerpo y texto alternativo de la captura actualizados a cuatro acciones; la imagen 06-acciones-sensibles.png se regeneró (lote 124) y muestra las cuatro |
| `docs/producto/ventas-catalogos.md` | sigue vigente | refactor de tipos en configuracion/ (tipos.ts) y corrección interna de día local en Transportes; sin cambio de pantalla descrito |
| `docs/producto/ventas-comprobantes.md` | sigue vigente | comprobante.tsx/presupuestos.tsx agregan Facturar, vínculo presupuesto<->factura y Revertir cobro: la guía ya describe Facturar, Convertido, «nació del presupuesto» y Ver factura (y cobros-y-conciliacion la reversión) |
| `docs/producto/ventas-despacho-y-faltantes.md` | corregida | (fuera del drift) mismo renombre del menú a «Faltantes de despacho» (4 menciones) |
| `docs/producto/ventas-listado-estados-y-anulacion.md` | corregida | (fuera del drift) mismo renombre del menú a «Faltantes de despacho» |
| `docs/producto/ventas-mostrador.md` | corregida | mostrador.tsx agrega la marca «Lista: …» por línea, el aviso de cambio de la lista al cobrar y el aviso de promociones activadas/desactivadas con la venta abierta (avisoBanderaPromociones.ts); la guía no los describía; agregados |
| `docs/prototipos.md` | corregida | capturar-pantallas.mjs agrega PANTALLAS_VIEWPORTS (varios anchos, sufijo -<ancho>); comandos prototipo:check/inventario, matriz:check y estilos:check siguen en package.json; se agregó la variable |
| `docs/pruebas.md` | corregida | validate.yml/quality.yml: pool de runners por variable y binarios verificados ya estaban en la nota del lote 99; faltaba el paso nuevo «todos los specs cargan» (playwright test --list); agregado |
| `docs/registrar-funcionalidad-desde-migracion.md` | sigue vigente | solo cambian specs/009 (código de error de habilitar_feature P0002->PT404 y que deshabilitar es idempotente); la página no habla de esas funciones |
| `docs/reportes-inventario.md` | sigue vigente | ReporteEmbebido.tsx solo corrige una fuga de intervalo al desmontar (cleanup); el comportamiento documentado no cambia |
| `docs/revision-seguridad-analitica-avanzada.md` | corregida | enviar-resumen-semanal/handler.ts reemplazó mensajeDeError (saneo por regex) por registrarErrorDeBase/textoDeError (solo nombre y código); la revisión describía el saneo; actualizado |
| `docs/revision-seguridad-gastos.md` | corregida | los cambios de fuente son tests (guardia de registro_actividad más estricta; PT412): contenido verdadero; solo se retiró el código de error por función |
| `docs/revision-seguridad-listas-de-precios.md` | corregida | listas_precios.test.sql (lote 93/110) enumera funciones lectoras nuevas (asignación masiva/por tipo, exportación, analítica) fuera del alcance de la revisión: se declaró; se retiraron los códigos de error por función |
| `docs/revision-seguridad-lote-108.md` | sigue vigente | deploy-infraestructura-vps.yml solo cambia runs-on a la variable CI_RUNS_ON_DEPLOY; los controles descritos (falla sin SUPERSET_URL) siguen |
| `docs/seguridad-inicio-tablero.md` | corregida | pages/inicio/ModoOscuroInicio.tsx usa localStorage (preferencia visual); la revisión afirmaba que no había localStorage en las líneas agregadas; se agregó la actualización posterior |
| `docs/service-adjuntos.md` | sigue vigente | el único cambio es un comentario de pgTAP (código de error 55000->PT409); la página ya remite a errores-negocio-postgrest.md |
| `docs/service-cliente-reparaciones.md` | sigue vigente | reparacionesDeCliente.ts sin cambios; solo cambiaron spec/tasks (casilla de aviso y checkboxes), ajenos a la RPC documentada |
| `docs/service-etiqueta-qr.md` | sigue vigente | las fuentes solo suman tests unitarios del generador QR (galois/plantillas/svg) y spec/tasks; sin cambio de código ni de comportamiento |
| `docs/service-impresion.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas marcadas); contenido de la página sin afectar |
| `docs/service-listado.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas marcadas); contenido de la página sin afectar |
| `docs/service-reportes.md` | corregida | emitir-acceso-reporte/handler.ts agrega registrarFallo (paso que falló en cada 503, sin datos sensibles); la página describía el 503 pero no el registro; agregado |
| `docs/service-repuestos-pendiente.md` | sigue vigente | reparacionItems.ts solo remapea códigos de error (esCodigoDeEstado/PT404); tasks.md/contrato solo notas; la página no cambia |
| `docs/service-repuestos-stock.md` | sigue vigente | únicos cambios: tasks.md (casillas) y una nota de códigos en el contrato; contenido vigente |
| `docs/servidor-mcp.md` | corregida | CONTRATO.md del MCP: el vencimiento de ejecuciones pasó a iniciar_ejecucion_mcp (SQL) y hay índice único por feature_id (lote 89); la página decía solo que vencen a 10 min; precisado |
| `docs/sistema-de-diseno.md` | corregida | temaPanel.ts exporta temaPanelOscuro (coloresOscuros.ts) y ModoOscuroInicio lo aplica al tablero de Inicio (MSF-849); la página decía modo oscuro «no incluido»; ahora dice que existe solo para Inicio y que el resto del panel sigue claro (el global sigue por implementar) |
| `docs/skills.md` | sigue vigente | AGENTS.md solo amplía la regla de tasks.md (marcas por side-car MSF-914); la página solo remite a AGENTS.md para el enrutamiento de skills |
| `docs/solicitar-acceso.md` | sigue vigente | handler.ts solo cambia el registro de errores (textoDeError) y .env.example placeholders/limites de otras funciones; flujo y textos de la pantalla sin cambio |
| `docs/stock-avisos-reposicion.md` | corregida | fuente infra/kestra entera (57 archivos); lo que afecta a la página: avisos-reposicion-stock.yml suma el bloque errors que avisa a soporte (MSF-709); variables AVISOS_REPOSICION_* del .env.example siguen; agregada la nota |
| `docs/stock-carga-excel.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); sin cambio de código ni contrato |
| `docs/stock-depositos.md` | sigue vigente | depositos.ts solo reparte los ids en lotes de peticiones (MSF-716), mismo resultado; resto tasks.md |
| `docs/stock-exportacion.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); sin cambio de código ni contrato |
| `docs/stock-faltantes.md` | corregida | enviar-aviso-faltante/handler.ts quitó el saneo por regex (mensajeDeError) y registra solo nombre y código (log-seguro.ts), y a la base va un código; la página describía el saneo a 300 caracteres; reescrito |
| `docs/stock-lotes-e-inventario.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); sin cambio de código ni contrato |
| `docs/stock-lotes.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); sin cambio de código ni contrato |
| `docs/stock-mas-vendidos.md` | corregida | migración 20270507260200 (notas de crédito restan) ya estaba descrita; se retiraron los códigos 22023/42501 por función y se remite a errores-negocio-postgrest.md |
| `docs/stock-reservas.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); sin cambio de código ni contrato |
| `docs/stock-toma-inventario.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); sin cambio de código ni contrato |
| `docs/stock-traslados.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); sin cambio de código ni contrato |
| `docs/system-design/README.md` | sigue vigente | el mapa de documentos y las decisiones de diseño coinciden con los archivos de docs/system-design y con el código (RLS, comprobantes internos, historial solo lectura); la fuente (specs, 610 archivos) solo suma specs nuevas y tasks.md |
| `docs/system-design/permisos.md` | sigue vigente | el único cambio es en docs/tecnico/permisos-por-empresa.md (error PT404 y evento de empresa activa fuera de Actividad); el modelo de roles por tienda y su enforcement no cambió |
| `docs/system-design/roadmap.md` | corregida | la sección Etapa 2 listaba como futuro lo ya construido (pages/rentabilidad, gastos, roles, ventas-motos; newsletter y opiniones construidos pero apagados por bandera, opiniones con lectura en la ficha y formulario del cliente); Mercado Libre sigue pendiente: lo único existente es la columna «Mercado Libre» «Sin configurar» de pages/empresas/list.tsx |
| `docs/system-design/stock.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas [x] y evidencias); el diseño descrito no cambia |
| `docs/tecnico/notificaciones-ayuda-y-exportacion-total.md` | corregida | exportar-organizacion.yml (2 órdenes, un intento de 55 min) y MODO=vencimiento con flow diario exportar-organizacion-vencimiento: la página decía que el vencimiento solo corría al exportar; destinos del menú; se retiraron los códigos de error por función |
| `docs/tecnico/onboarding.md` | corregida | cobertura-e2e.mjs/armar-video-evidencia.mjs: el manifiesto suma items_sin_descripcion e historias_ambiguas y los videos sin criterios se marcan; comandos citados existen; agregado el párrafo |
| `docs/tecnico/operacion.md` | corregida | validate.yml suma 19 líneas (specs E2E cargan, camino crítico de la tienda, scripts dev) y el pool CI_RUNS_ON_PR; la descripción de Validate no los citaba; se agregaron los dos relevantes |
| `docs/tecnico/organizaciones-nuevas.md` | corregida | crear-organizacion/handler.ts: respuestas genéricas, reversión que también borra al usuario invitado y log seguro; App.tsx reordenado (ref de línea 183->187); el diálogo de motivo ya estaba documentado; actualizado |
| `docs/tecnico/perfil-y-permisos.md` | corregida | perfil.tsx distingue el error de la foto (ImagenDemasiadoGrandeError vs falla genérica); solicitar-acceso solo cambia el log seguro; se agregó el mensaje |
| `docs/tecnico/precios-e-iva.md` | sigue vigente | las fuentes cambiadas (App.tsx: ruta de Comisiones; FormularioProducto: bloqueo al optimizar fotos) no tocan precios/IVA |
| `docs/tecnico/ranking-avanzado-de-clientes.md` | sigue vigente | los cambios son el listado de Clientes (Marcar aceptación, Asignar lista) y utilidades de fecha (fechaDeMarca, hoyEnOrganizacion con fecha inválida); la página cubre el ranking, que no cambió |
| `docs/tecnico/ranking-de-clientes.md` | sigue vigente | ídem: list.tsx suma acciones masivas fuera del ranking y show.tsx un campo de la ficha; periodosRanking.ts solo agrega guardas; el ranking y su Excel no cambiaron |
| `docs/tecnico/rentabilidad.md` | sigue vigente | ReporteEmbebido.tsx solo evita crear un intervalo tras desmontar; sin cambio funcional descrito |
| `docs/tecnico/reportes-inventario.md` | sigue vigente | destinosPanel solo suma Comisiones y renombra Faltantes (no citados), ReporteEmbebido/emitir-acceso-reporte solo cambian limpieza de intervalo y log; la página no cambia |
| `docs/tecnico/runbooks/supabase-caido.md` | sigue vigente | los cambios en infra/ y workflows no alteran los pasos del runbook; las notas de CI siguen ciertas (3 shards en validate.yml, enlace a db-restore.md existe) |
| `docs/tecnico/sandbox.md` | sigue vigente | validate.yml solo agrega pasos de CI; comandos y credenciales del sandbox (demo:seed, superadmin local, puerto 4300) verificados en package.json/seed.sql |
| `docs/tecnico/service-comisiones.md` | sigue vigente | el cambio de fuente (relleno como private.rellenar_reparto_comision(), tres filas nuevas de exportación) ya está descrito en la receta de la página |
| `docs/tecnico/stock-carga-exportacion-y-avisos.md` | corregida | enviar-aviso-faltante/enviar-resumen-reposicion ya no sanean por regex: guardan un código y loguean nombre+código (log-seguro.ts); cerrar_aviso_faltante tiene p_tanda (20270306120000); reescritas esas líneas |
| `docs/tecnico/stock-depositos-y-reservas.md` | sigue vigente | App.tsx solo suma la ruta de Comisiones y NoIndexarPanel; useExistenciasRealtime pasa a useLayoutEffect (ref del callback); sin cambio descrito |
| `docs/tecnico/stock-unico-y-alertas.md` | sigue vigente | solo useExistenciasRealtime pasa a useLayoutEffect para la ref del callback; comportamiento igual |
| `docs/tecnico/tienda-seo-legal-y-estados.md` | corregida | tiendaEstado/Legal/Relacionados/Seo ahora usan lib/supabaseTienda.ts (fetch anónimo sin supabase-js, MSF-1002) y EnrutadorTienda precarga el chunk; la página no lo decía; agregado |
| `docs/tecnico/ventas-avisos-de-faltantes.md` | corregida | faltantes.tsx se retitula «Faltantes de despacho» con enlace a Faltantes de stock; flow suma recoverMissedSchedules NONE; token.ts suma esEntornoLocalExplicito; actualizado y retirados los códigos de error por función |
| `docs/tecnico/ventas-cierre-caja.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas); la página ya declara que cierre-caja.tsx, cerrar_caja y sus migraciones no están en el árbol (verificado: tampoco hoy) |
| `docs/tecnico/ventas-comprobantes.md` | corregida | (fuera del drift, pedido de la revisión) facturar_presupuesto responde PT404 desde la ola 11 y conserva 55000 solo para la inconsistencia «figura como facturado pero no encontramos su factura»; reemplazados los códigos por la expresión neutra y la remisión a errores-negocio-postgrest.md (docs/ventas-comprobantes.md:203 y tecnico:205 ya los había corregido #1257) |
| `docs/tecnico/ventas-historial-consulta.md` | corregida | importar.tsx suma «Descargar plantilla CSV» (historial.ts), el flow suma recoverMissedSchedules NONE y el worker topes PG (MSF-871); no estaban; agregados |
| `docs/tecnico/ventas-impresion.md` | sigue vigente | ventasImpresion.ts solo unifica la lista de estados vivos (ESTADOS_FACTURA_VIVA) y remapea PT404; la página no describe esos estados y docs/ventas-impresion.md ya los cita |
| `docs/tecnico/ventas-listado-estados-y-anulacion.md` | corregida | (fuera del drift, barrido tras la ola 17) emitir_nota_credito responde PT409 (migración 20270507450000) y la línea 223 nombraba 55000; reemplazada por la expresión neutra y la remisión a errores-negocio-postgrest.md |
| `docs/tecnico/ventas-precios-especiales.md` | sigue vigente | los cambios en clientes.ts/FormularioCliente (condición de IVA, validación de documento) no tocan el Descuento (%) que documenta la página; ventasLineas.ts un cambio menor |
| `docs/tecnico/ventas-rma-devoluciones.md` | sigue vigente | rma.ts solo remapea códigos de error (esCodigoDeConflicto/Estado, PT404); mensajes al usuario iguales; resto tasks.md |
| `docs/tiendas-online.md` | sigue vigente | el único cambio de las fuentes son nuevos/ajustados specs E2E en apps/web/e2e (newsletter, usuarios, organización, listas); especificación, Dockerfile y glitchtip sin cambio |
| `docs/usuarios-y-empresas.md` | sigue vigente | invitar-miembro/handler.ts solo cambia cómo busca la cuenta (RPC indexada cuenta_auth_por_correo, MSF-732) y el log seguro; el contrato de la invitación que describe la página no cambia |
| `docs/ventas-despacho.md` | sigue vigente | las fuentes cambiadas son prototipos de design/pantallas (Actividad, Consultas, Producto*, Stores) que la página no cita (cita VentasComprobante); EnvioTransporte/ventasDespacho/migraciones sin cambio |
| `docs/ventas-impresion.md` | corregida | comprobantes-documentos/correo suman recoverMissedSchedules NONE y comprobantes-pdf suma topes PG (MSF-871); la página describía el sondeo pero no esto; agregado |
| `docs/ventas-listado-comprobantes.md` | corregida | exportar-comprobantes.yml suma recoverMissedSchedules NONE y el worker topes PG; agregado a la descripción del flow |
| `docs/ventas-listado-estados.md` | corregida | ídem exportar-comprobantes (recoverMissedSchedules NONE y topes PG del worker); agregado |
| `docs/ventas-mostrador.md` | sigue vigente | la única fuente cambiada es tasks.md de la spec (casillas) |
| `docs/verificacion-salida-correo.md` | sigue vigente | solicitar-acceso solo cambia el log seguro (textoDeError/errorDeBase) y su test; el contrato {resultado,nuevo,enviado} y los códigos de salida del guion no cambian |

## Hallazgos fuera del alcance de este lote

- `docs/system-design/modo-oscuro.md` (primera mitad, lote 118) dice que el modo oscuro queda por implementar en la app real; hoy existe para el tablero de Inicio (`ModoOscuroInicio`).
- La captura `docs/producto/img/usuarios-y-roles/06-acciones-sensibles.png` muestra tres acciones sensibles y ahora son cuatro (Ver comisiones): regenerada en el lote 124 con `pnpm docs:capturas 10-primeros-pasos` (build local de la rama contra el Supabase DEV con el dataset demo; ahora muestra las cuatro). Las capturas de Inicio en modo claro y oscuro (320/768/1440, MSF-849) están en `docs/producto/img/inicio-y-alertas/`.
- Códigos de error: se revisaron las páginas completas tocadas (`seguridad-inicio-tablero`, `tecnico/perfil-y-permisos`, `tecnico/stock-carga-exportacion-y-avisos`, `stock-faltantes`, `ventas-impresion`, `producto/service-cobro-y-avisos`) contra la última migración de cada función. Los códigos que quedan (`42501`, `22023`, `23514` y el `P0002` de `private.empresa_de_cotizacion`) corresponden a funciones no migradas a la convención PT4xx (el único código viejo, `P0002`, sigue vigente en su última migración, 20270213100004), por lo que se dejaron.
- Barrido tras la ola 17 (`20270602000000`: `guardar_variantes_producto` con PT412 y `detail = stock`, `private.saldo_comprobante` con PT404, `private.exportar_clientes_lote` con PT412): en la mitad N→Z no hay páginas que nombren esos códigos para esas funciones (variantes y clientes caen en la mitad A→M); el único código viejo falso hallado en la mitad fue el de `emitir_nota_credito` (ya registrado).
- Mecanismo de «revisada»: el lote 118 marca cada página con `revisada: 2026-11-29` en el frontmatter; este lote no agrega ese campo. Decisión tomada (delegada): el hash de `docs/manifest.json` (regenerado solo página por página, con `sourceAt` conservado o recalculado) más este registro dejan la misma constancia verificable que el campo, sin tocar el frontmatter de 100 páginas; ambos mecanismos son equivalentes. Alternativa descartada: agregar el campo.
- Las demás páginas de `docs/producto/` (hasta 73) no figuran en el listado de drift: sus fuentes no cambiaron desde su hash, por lo que su contenido se mantiene verificado por el control; se revisaron solo por búsqueda dirigida de etiquetas de menú y funciones renombradas.
