---
owner: producto
sources: []
---

# Estrategia de producto técnico del template

**Estado:** exploratorio. Este documento orienta decisiones de plataforma; no
es una spec, no compromete fechas y no autoriza implementación. Cada capacidad
aprobada debe tener su propia spec, plan y tareas.

## Objetivo

Permitir crear y operar productos multi-tenant con rapidez, seguridad y
autonomía, sin rediseñar en cada producto la identidad, el aislamiento de
datos, la automatización, la calidad ni —cuando corresponda— las capacidades
de IA.

El éxito no es acumular servicios. El éxito es que un producto nuevo pueda
concentrarse en su dominio y usar una base técnica ya confiable.

## Estado actual

El template ya ofrece una fundación relevante:

- Autenticación, perfiles, organizaciones, membresías y roles.
- Aislamiento multi-tenant mediante RLS y pruebas pgTAP.
- Frontend operativo con Refine y rutas protegidas.
- Servicios independientes para Supabase, Kestra, Superset, Playwright y
runners.
- Migraciones, pruebas web, CI básico, datos seed y despliegue documentado.
- Panel de funcionalidades habilitables por organización, con comportamiento
fail-closed y auditoría.

## Backlog entregado

Estas capacidades ya están implementadas. La prioridad se asigna de forma
retrospectiva para mostrar qué fundamentos habilitan el backlog futuro; no
reemplaza las prioridades históricas de sus specs.


| Prioridad | Categoría       | Capacidad entregada                       | Dependencias                             | Resultado disponible                                                                                                                                                                                 | Estado       |
| --------- | --------------- | ------------------------------------------ | ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ |
| P0        | Infraestructura | Separación local por producto             | Ninguna                                  | Cada componente se levanta con su propio Compose y ciclo de desarrollo; no existe un Compose raíz. [Spec 001](../specs/001-separacion-local-por-producto/spec.md)                                    | Implementado |
| P0        | Fundación       | Template genérico de automatización       | Separación local por producto            | Monorepo reutilizable, convenciones de desarrollo, documentación y despliegues independientes para Refine, Supabase, Kestra, Superset y workers. [Spec 002](../specs/002-plantilla-generica/spec.md) | Implementado |
| P0        | Multi-tenancy   | Organizaciones, roles y RLS               | Fundación genérica                       | Organizaciones, membresía única, roles, contexto seguro y pruebas de aislamiento para datos expuestos. [Spec 003](../specs/003-fundacion-multitenant/spec.md)                                        | Implementado |
| P0        | Multi-tenancy   | Contexto de organización activa           | Organizaciones, roles y RLS              | Un superadmin entra y sale de una organización concreta; la interfaz y las policies operan fail-closed sin contexto activo. [Spec 004](../specs/004-contexto-organizacion-activa/spec.md)            | Implementado |
| P1        | Identidad       | Gestión de miembros                       | Organizaciones y contexto activo         | Administradores y superadmins con contexto pueden invitar, listar, cambiar rol y remover miembros, con auditoría y RLS. [Spec 005](../specs/005-gestion-miembros/spec.md)                            | Implementado |
| P0        | Identidad       | Autogestión de contraseña                 | Supabase Auth y rutas protegidas         | Invitación, definición, recuperación y cambio de contraseña con protecciones de sesión y notificaciones de Auth. [Spec 006](../specs/006-autogestion-contrasena/spec.md)                             | Implementado |
| P1        | Analítica       | Analítica embebida por organización       | Multi-tenancy y Superset                 | Reportes de Superset embebidos con acceso resuelto por organización y sin exponer credenciales de administración al navegador. [Spec 007](../specs/007-analitica-embebida/spec.md)                   | Implementado |
| P1        | Identidad       | Perfil personal y seguridad de cuenta     | Autogestión de contraseña, RLS y Storage | Perfil propio, cambio seguro de correo, fotos aisladas, resumen de cuenta y avisos de seguridad. [Spec 008](../specs/008-perfil-usuario/spec.md)                                                     | Implementado |
| P0        | Plataforma      | Panel de funcionalidades por organización | Multi-tenancy y contexto activo          | Catálogo, habilitación fail-closed por organización, administración de superadmin y auditoría de cambios. [Spec 009](../specs/009-panel-de-funcionalidades/spec.md)                                  | Implementado |
| P1        | Identidad       | Nombre visible entre miembros             | Gestión de miembros y perfil personal    | Nombre y apellido visibles entre miembros de una misma organización (antes solo UUID), con estado explícito si el perfil está incompleto. [Spec 010](../specs/010-nombre-miembros-organizacion/spec.md) | Implementado |
| P0        | Operación       | Backups automáticos de Postgres           | Ninguna                                  | Respaldo diario (o a demanda) de la base completa vía Kestra, con verificación estructural y registro auditable de estado/tamaño/error. Restauración queda fuera de esta entrega (ítem 6 del backlog priorizado). [Spec 011](../specs/011-backups-postgres/spec.md). Ampliado por MSF-457: imágenes, retención 30 diarias/12 mensuales, verificación semanal de restauración y aviso por correo; simulacro en staging pendiente (MSF-520). [Spec](../specs/20261018-120000-operacion-copias-y-documentacion/spec.md), [guía](copias-y-restauracion.md) | Parcial: simulacro pendiente |
| P1        | Integraciones   | Convención de workers de integración      | Ninguna                                  | `workers/README.md` documenta runtime por defecto (Node.js + TypeScript), organización worker/conector, relación Kestra/worker, patrón de tabla central multi-tenant para normalizar datos de varias fuentes, y alcance explícitamente excluido (colas, backend síncrono). [La guía para diseñar conectores](./disenar-conector.md) separa esos mecanismos de las reglas que corresponden al producto y a su esquema `dominio`. No agrega infraestructura ni código de producto — es la convención que las specs de integración futuras (como la spec 013) siguen. [Spec 012](../specs/012-workers-conector-node-kestra/spec.md) | Implementado |
| P0        | Seguridad       | Blindaje de secretos en la orquestación   | Orquestación multi-organización (spec 013) | Acceso efímero y de mínimo privilegio a credenciales vía `private.obtener_credencial_para_worker(uuid)` (rol `workers_orquestacion`, sin `SELECT` directo a Vault ni a otras organizaciones); flows genérico y dedicado despachan por `secret()` sin resolver la credencial en Kestra; diagnóstico de fallas clasificado (técnica/credencial) con motivo sanitizado, sin `errorLogs()` ni valores secretos en alertas; arnés de regresión y recorrido E2E automatizado con credencial centinela que confirman cero apariciones (literal/URL/Base64) en outputs, logs y artefactos. [Spec 014](../specs/014-blindaje-secretos-kestra/spec.md) | Implementado |
| P2        | Infraestructura | Puertos de desarrollo local configurables | Separación local por producto            | Cada puerto de desarrollo local (Refine, Supabase API/DB/Studio/Mailpit/pooler/analítica/inspector, Kestra, Superset, Playwright) es una variable de entorno con default igual al puerto actual — permite correr el template y un producto derivado en paralelo en la misma máquina cambiando solo esas variables, con `supabase/config.toml` como única excepción documentada (limitación confirmada del CLI de Supabase). [Spec 015](../specs/015-puertos-configurables/spec.md) | Implementado |
| P0        | Infraestructura | Creador de productos derivados (guía)     | Puertos de desarrollo local configurables | Resuelto como documento, no como script ni spec: guía de proceso con la lista exacta de referencias de identidad a renombrar (Compose, `package.json`, `project_id` de Supabase), qué NO traer del template, y una verificación final por búsqueda de texto. Se gradúa a script solo si un segundo o tercer fork real muestra pasos mecánicos repetidos. [docs/crear-producto-derivado.md](./crear-producto-derivado.md) | Implementado |
| P1        | Orquestación   | Despacho durable de ejecuciones            | Kestra y workers                          | Outbox transaccional con reclamo exclusivo, lease, fencing, historial de intentos y contrato sin HTTP en SQL; el producto derivado adopta el mecanismo sin arrastrar conectores de dominio. [Spec 019](../specs/019-outbox-ejecuciones/spec.md) | Implementado |
| P1        | Tooling        | Tooling operativo portable                 | Node ESM y entornos locales               | Comandos operativos Node, validación de entradas sanitizada y sincronización local explícita del rol JDBC de Kestra; el recorrido E2E confirma éxito, clasificación de errores y ausencia de secretos persistidos. [Spec 020](../specs/020-tooling-typescript/spec.md) | Implementado |
| P1        | Orquestación   | Observabilidad de workers de navegador     | Ciclo de ejecuciones y blindaje de secretos | Contrato de eventos JSON por etapa y sanitización; las plantillas de despacho publican los logs y, con evidencia visual habilitada por entorno o por ejecución, las capturas de hitos como outputs de Kestra sin alterar el resultado de negocio; limpieza diaria idempotente de evidencia vencida (`EVIDENCIA_RETENCION_DIAS`, 30 por defecto). Publicada como `worker-execution-cycle` 1.1.0. [Spec](../specs/20260925-133820-observabilidad-workers-navegador/spec.md) | Implementado |
| P0        | Infraestructura | Base de datos del CI aislada               | Puertos de desarrollo local configurables y runners self-hosted | El job `database` levanta su propio stack de Supabase (`ci-<repo>`, puertos `20000 + p % 10000`) en vez de reutilizar y resetear el stack de desarrollo que comparte el Docker del host; reset y pgTAP pasan por una guarda que aborta si el destino no es ese stack. Capacidad `isolated-ci-database`; adopción en productos: [guía](./adoptar-ci-base-aislada.md). [Bug ci-supabase-desarrollo-compartido](../.specify/bugs/ci-supabase-desarrollo-compartido/assessment.md) | Implementado |
| P1        | Multi-tenancy   | Catálogo real para `sistema_externo`       | Orquestación multi-organización (spec 013) | Tabla catálogo (patrón `roles_organizacion`) para `conexiones.sistema_externo`, sin valores de negocio cargados — reemplaza el `text not null` libre por una entidad real, sin tocar el dato existente. Capacidad `catalog-sistema-externo`. [Spec](../specs/20260930-165358-catalogo-sistemas-externos/spec.md) | Implementado |
| P1        | Multi-tenancy   | Mapeo de identificadores externos de clientes | Fundación multi-tenant (spec 003) y Orquestación multi-organización (spec 013) | Tabla genérica `cliente_id` ↔ identificador externo de cualquier sistema, sin nombrar ningún sistema puntual — base reusable para que un producto derivado resuelva identidad de empresa/cliente sin reinventar matching por texto libre. Capacidad `mapeo-identificadores-externos`. [Spec](../specs/20260930-135541-mapeo-identificadores-clientes/spec.md) | Implementado |
| P1        | Integraciones   | Conexiones OAuth de plataforma vía Nango   | Fundación multi-tenant (spec 003) y Orquestación multi-organización (spec 013) | Nango self-hosted (`infra/nango/`) + catálogo de integraciones OAuth (`integraciones_oauth`/`conexiones_oauth`, con RLS) para que un producto derivado conecte cuentas de terceros (Google, etc.) por click, sin manejar tokens ni secretos del proveedor en el navegador. Validado en vivo de punta a punta con un login OAuth real y lectura de un Google Sheet real. Capacidad `oauth-connections-nango`; adopción en productos: [guía](./adoptar-conexiones-oauth.md). [Spec](../specs/20260930-153545-conexiones-oauth-nango/spec.md) | Implementado |
| P1        | Identidad       | Administración de usuarios y organización | Contexto de organización activa (spec 004), Gestión de miembros (spec 005), Usuarios y roles (MSF-125) y Empresas (MSF-138) | El administrador edita los datos de **su** organización (nombre, logo y zona horaria) por RPC con verificación de administrador activo, y ve el listado de sus empresas sin alta; además, «Restablecer contraseña» de otro usuario respetando el estado Suspendido. [Spec](../specs/20261014-140000-administracion-de-usuarios-y-organizacion/spec.md) | Implementado |
| P0        | Plataforma      | Actividad y ambientes (F-AUD-01, F-OPS-02) | Empresas (MSF-138), Usuarios y roles (MSF-125) y CI staging → producción | Registro transversal `public.registro_actividad` con `registrar_actividad` para cualquier componente, pantalla `/actividad` (filtros, búsqueda, paginación; Administración y Operador) y verificación de Environments y compuerta staging → producción. [Spec](../specs/20261016-120000-actividad-y-ambientes/spec.md) · [Guía](../docs/actividad.md) · [Ambientes](../docs/ambientes-verificacion.md) | Implementado (PR #825) |
| P2        | Identidad       | Perfil y permisos avanzados (MSF-148) | Usuarios y roles (MSF-125) | Perfil propio con cambio de contraseña verificado (cubierto por la plantilla, sin código nuevo) y botón «Solicitar acceso» en la pantalla restringida: `public.solicitudes_acceso` (un pedido por persona/sección/día, RLS por organización) y aviso por correo al administrador. [Spec](../specs/20261016-130000-perfil-y-permisos-avanzados/spec.md) · [Guía](../docs/solicitar-acceso.md) | En PR (pasa a Implementado al merge) |
| P2        | Producto        | Ranking de clientes y compras en la ficha | Clientes (alta, búsqueda y exportación) | Ranking por facturación con períodos, base sin/con IVA y exportación a Excel; historial de compras en la ficha. Contrato `dominio.comprobantes_venta` para Ventas. [Spec](../specs/20261018-100000-ranking-de-clientes/spec.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Precios, dólar e IVA (MSF-114) | Catálogo (alta y edición), Empresas (MSF-138) y Categorías (MSF-160) | Moneda (ARS/USD), precio de lista y costo con margen; regla de precio por empresa; IVA por categoría con interruptor «Con/Sin IVA»; escalas x1/x5/x10/x50 y contrato `precio_para` para Ventas. [Spec](../specs/20261022-120000-precios-e-iva/spec.md) · [Guía](./precios.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Dólar y recálculo (MSF-116) | Precios, dólar e IVA (MSF-114) y Empresas (MSF-138) | Carga diaria de la cotización con vista previa «Qué va a cambiar» por empresa, recálculo atómico de todos los precios (umbral 1 %, bajo el cual solo se registra), historial inmutable y aviso «Todavía no se cargó el dólar de hoy». [Spec](../specs/20261023-120000-dolar-y-recalculo/spec.md) · [Guía](./dolar-y-recalculo.md) | En PR (pasa a Implementado al merge) |
| P2        | Plataforma      | Avisos y listas configurables (MSF-189) | Usuarios y roles (MSF-125) y Estados de consulta (MSF-122) | Avisos por correo que cada persona enciende o apaga (agrupados en una ventana de 15 min, envío por Kestra con reintentos) y pantalla de administración de listas (motivos de stock y estados de consulta). Pendiente: conectar «Consulta nueva» a `emitir_aviso` (MSF-562). [Spec](../specs/20261024-120000-avisos-y-listas-configurables/spec.md) · [Avisos](./avisos-por-correo.md) · [Listas](./listas-configurables.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Ventas: catálogos de cobro y envío (MSF-139) | Permisos por empresa (MSF-121) y Usuarios y roles (MSF-125) | Formas de pago y de envío por empresa (Configuración de ventas), cuentas de cobro de la organización con CBU/CUIT validados y transportes con terminal de retiro; lectura con la sección `ventas`, edición solo Administrador. [Spec](../specs/20261020-100000-ventas-catalogos-de-cobro-y-envio/spec.md) · [Guía](../docs/ventas-catalogos.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Ventas: comprobantes (MSF-159) | Ventas: catálogos de cobro y envío (MSF-139), Precios, dólar e IVA (MSF-114), Stock por depósito y Permisos por empresa (MSF-121) | Factura y presupuesto por tienda con numeración correlativa, líneas con precio por escala y depósito de salida, confirmación que descuenta o reserva stock (todo o nada, idempotente) y pantalla Presupuestos (aceptar, copiar, modificar). Facturar/enviar/imprimir de presupuestos, entrega de reservas y notas de crédito quedan fuera. [Spec](../specs/20261023-100000-ventas-comprobantes/spec.md) · [Guía](./ventas-comprobantes.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Ventas: cobros, conciliación y contrarreembolsos (MSF-195) | Ventas: comprobantes (MSF-159), Ventas: catálogos de cobro y envío (MSF-139) y Permisos por empresa (MSF-121) | Cobros parciales y totales por factura con saldo y paso a Cobrado/Deuda (tarjeta Cobros en el detalle), pantalla Pagos para conciliar por cuenta de cobro contra el extracto (tres tarjetas, filtros por tienda y cuenta, «Solo con saldo») y contrarreembolsos de transporte con «Marcar cobrado» en Transportes. [Spec](../specs/20261024-150000-ventas-cobros-y-conciliacion/spec.md) · [Guía](./ventas-cobros-y-conciliacion.md) · [Cobros](./cobros-por-comprobante.md) · [Pagos](./pagos-conciliacion.md) · [Contrarreembolsos](./contrarreembolsos-transporte.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Ventas: listado, estados y anulación (MSF-177) | Ventas: comprobantes (MSF-159), Permisos por empresa (MSF-121) y Stock por depósito | Listado de comprobantes con filtros y exportación (inmediata y diferida por Kestra + worker), catálogo de estados con matriz de transiciones por rol e historial, y anulación con reversión de stock y notas de crédito. [Spec](../specs/20261024-130000-ventas-listado-estados-y-anulacion/spec.md) · [Guía](./ventas-listado-estados.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Ventas: reportes básicos (MSF-338) | Ventas: listado, estados y anulación (MSF-177), Analítica embebida (spec 007) y Permisos por empresa (MSF-121) | Pantalla «Reportes de ventas» con «Más vendidos» y «Ranking de clientes» como tableros de Superset sobre vistas `analitica` (predicado y signo únicos, notas de crédito restan), guest token acotado por organización y empresas accesibles, y exportación del ranking a Excel que el servidor autoriza por la sección `reportes`. [Spec](../specs/20270104-100000-ventas-reportes-basicos/spec.md) · [Guía](./ventas-reportes.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Reportes de inventario y exportación (MSF-140) | Stock movimientos (MSF-136), Analítica embebida (spec 007) y Permisos por empresa (MSF-121) | Menú «Reportes» con «Productos y stock» (valor del inventario) y «Reposición» (sin stock o stock bajo, con faltante sugerido) como tableros de Superset sobre vistas `analitica`, acceso por la sección Stock y descarga CSV nativa en formato Excel-es (`;`, coma decimal, UTF-8 con BOM). [Spec](../specs/20270201-100000-reportes-de-inventario-y-exportacion/spec.md) · [Guía](./reportes-inventario.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Ventas: impresión de factura, remito y presupuesto (MSF-213) | Ventas: comprobantes (MSF-159) y Empresas (MSF-138) | Factura interna, remito y presupuesto en PDF A4 generados por un worker, marca de impreso con reimpresión sin límite y envío del presupuesto por correo al cliente (flow de Kestra). Plantillas provisorias, sin valor fiscal. [Spec](../specs/20261024-100000-ventas-impresion/spec.md) · [Guía](./ventas-impresion.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Ventas: despacho y faltantes (MSF-135) | Ventas: comprobantes (MSF-159), catálogos de cobro y envío (MSF-139) y Permisos por empresa (MSF-121) | Cada factura confirmada pasa por armado, control y entrega con el responsable de cada paso (acción `despachar`), sale con transporte y guía, y lo que no se pudo armar por falta de stock queda como faltante; tablero `/ventas/despacho` filtrable por estado. El aviso al cliente lo entrega MSF-161 ([Avisos de faltantes](./ventas-faltantes-avisos.md)). [Spec](../specs/20261024-130000-ventas-despacho-y-faltantes/spec.md) · [Despacho](./ventas-despacho.md) · [Faltantes](./ventas-faltantes.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Ventas: RMA y devoluciones (MSF-178) | Ventas: comprobantes (MSF-159), Ventas: listado, estados y anulación (MSF-177) y Stock movimientos (MSF-136) | Devolución por ítem sobre una factura confirmada con cinco formas de resolución, seguimiento Abierta → En gestión → Cerrada con bloqueo optimista, y resolución con nota de crédito (reutiliza `emitir_nota_credito`) o reingreso de stock (reutiliza `registrar_movimiento_stock`, motivo «Devolución»), idempotentes y excluyentes. [Spec](../specs/20261027-100000-ventas-rma-devoluciones/spec.md) · [Guía](./ventas-rma-devoluciones.md) | En PR (pasa a Implementado al merge) |
| P0        | Identidad       | Empresas (datos generales y estado de tienda) | Fundación multi-tenant (spec 003) | Entidad `dominio.empresas` (1..N por organización, sin asumir dos), edición de datos generales, pausar/reactivar la tienda y cambio rápido de empresa, con RLS por organización y eventos `empresa.*` hacia F-AUD-01. [Spec](../specs/20261012-140000-empresas/spec.md) · [Guía](../docs/empresas.md) | Implementado |
| P0        | Identidad       | Alta de empresas | Empresas (MSF-138) | El administrador crea una empresa nueva en su organización por la RPC `crear_empresa` (nombre único, copia opcional de configuración desde otra empresa mediante un punto de extensión; hoy sin tablas por empresa). [Spec](../specs/20261015-100000-alta-de-empresas/spec.md) · [Guía](../docs/empresas.md) | Implementado |
| P0        | Identidad       | Permisos por empresa (MSF-121) | Empresas (MSF-138) y Usuarios y roles (MSF-125) | Rol por empresa (`usuarios_empresas`), selector de empresa activa (`cambiar_empresa_activa`) y asignación de empresas y rol por empresa desde Usuarios; las secciones por empresa (ventas, consultas, reportes) resuelven el nivel por la empresa activa. [Spec](../specs/20261016-140000-permisos-por-empresa/spec.md) · [Guía](../docs/permisos-por-rol.md) · [Empresa activa](../docs/empresa-activa.md) · [Técnico](../docs/tecnico/permisos-por-empresa.md) | Implementado |
| P0        | Producto        | Ventas: catálogos de cobro y envío (MSF-139) | Permisos por empresa (MSF-121) | Formas de pago y de envío por empresa, cuentas de cobro de la organización con CBU/CUIT validados y transportes con terminal de retiro; lectura con la sección Ventas y escritura solo Administrador, sin borrado (se desactiva). Spec `specs/20261020-100000-ventas-catalogos-de-cobro-y-envio` · [Guía](producto/ventas-catalogos.md) · [Técnico](tecnico/ventas-catalogos.md) | En PR (pasa a Implementado al merge) |
| P0        | Identidad       | Usuarios y roles (gestión y permisos) | Contexto de organización activa (spec 004), Gestión de miembros (spec 005) | Listado/edición/suspensión de usuarios, invitación con seis roles, restablecer contraseña y matriz de permisos editable por rol con pantalla de acceso restringido. [Spec](../specs/20261013-120000-usuarios-y-roles/spec.md) | Implementado |
| P0        | Identidad       | Acceso y organización (ingreso y sesión) — MSF-119 | Fundación multi-tenant (spec 003), Autogestión de contraseña (spec 006) | Ingreso con mensaje genérico y bloqueo de intentos, «Mantener la sesión iniciada», cierre/vencimiento de sesión, rechazo de suspendidos y aislamiento por organización. [Spec](../specs/20261012-140000-acceso-y-organizacion/spec.md) · [Guía](acceso-ingreso.md) · [Técnico](tecnico/acceso.md) | Implementado |
| P1        | Identidad       | Alta de nuevas organizaciones (F-ORG-02) | Fundación multi-tenant (spec 003), Acceso y organización | Solo un superadmin crea organizaciones (nombre + correo del fundador) por la Edge Function `crear-organizacion`: invita al fundador como administrador y revierte la organización si la invitación o la membresía fallan; límite un usuario, una organización; sin migraciones, con pruebas pgTAP, Vitest y de la función. [Spec](../specs/20261016-130000-organizaciones-nuevas/spec.md) · [Guía](alta-de-organizaciones.md) | Implementado |
| P1        | Dominio         | Stock único y alertas (MSF-231) | Stock movimientos (MSF-136) | Cola durable `public.cola_eventos` con evento `stock.actualizado` por cada movimiento (reclamo con lease y reintentos), prueba de concurrencia (20 salidas sobre stock 10) y listado `/stock` actualizado en vivo por Realtime sobre `dominio.existencias`. [Spec](../specs/20261018-180000-stock-unico-y-alertas/spec.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Stock: depósitos y reservas (MSF-292) | Stock movimientos (MSF-136), Stock único y alertas (MSF-231), Catálogo: costo y disponibilidad (MSF-179) | Depósitos con stock por depósito (disponible = cantidad − reservado), traslados entre depósitos con movimientos vinculados y reservas/descuento de productos «A pedido» (`reservar_stock`, `liberar_reserva`, `descontar_reserva`), con concurrencia probada. [Spec](../specs/20261022-180000-stock-depositos-y-reservas/spec.md) · [Guía](./stock.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Catálogo: variantes y relacionados (MSF-229) | Catálogo: alta y edición (MSF-456), Catálogo: costo y disponibilidad (MSF-179), Stock movimientos (MSF-136) | Variantes (color, talle, modelo) con código propio, stock por variante sumado al producto y productos relacionados ordenables en la ficha. Ventas, reservas, Mercado Libre y tienda aún no bajan stock por variante. [Spec](../specs/20270125-100000-catalogo-variantes/spec.md) · [Guía](./catalogo.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Catálogo: productividad (MSF-218) | Catálogo: listado y categorías (MSF-160) | Edición masiva del listado (mover de categoría, activar o desactivar y agregar o quitar empresas a hasta 100 productos, atómica, tres RPC en `public`, sin tablas nuevas) y «Duplicar» producto con alta precargada sin SKU ni código de barras. [Spec](../specs/20261103-100000-catalogo-productividad/spec.md) · [Guía](./catalogo.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Catálogo: compatibilidad y planillas (MSF-202) | Catálogo: listado y categorías (MSF-160), Catálogo: costo y disponibilidad (MSF-179) | Campo «Compatible con» con etiquetas y filtro, importación masiva de productos desde CSV (con imágenes, vista previa y reporte de errores; la aplica un worker orquestado por Kestra) y exportación del listado a CSV, ambas solo para el Administrador. [Spec](../specs/20270125-100000-catalogo-compatibilidad-y-planillas/spec.md) · [Guía](./catalogo.md) · [Importación](./catalogo-importacion.md) · [Exportación](./catalogo-exportacion.md) | En PR (pasa a Implementado al merge) |
| P1        | Plataforma      | Auditoría avanzada y soporte (MSF-170) | Actividad e historial (F-AUD-01), Acceso, organización y permisos (MSF-121) | Registro inalterable con valor anterior y nuevo de los cambios sensibles (usuarios y permisos) y depuración a los 24 meses, detalle del evento campo por campo, exportación de la actividad a CSV (solo Administrador, tope de 50.000 filas) y acceso de soporte auditado (motivo obligatorio y vencimiento). [Spec](../specs/20261102-100000-auditoria-avanzada-y-soporte/spec.md) · [Actividad](./actividad.md) · [Acceso de soporte](./acceso-soporte.md) | En PR (pasa a Implementado al merge) |
| P1        | Plataforma      | Importaciones y monitoreo (MSF-206) | Ciclo de ejecuciones, workers y Kestra del template; Catálogo: compatibilidad y planillas (MSF-202) | Centro de importaciones y exportaciones (`/importaciones`): todos los procesos masivos con estado, progreso, errores por fila y cancelación, y monitoreo con registro de errores (GlitchTip), alertas por umbral (5 fallos en 10 minutos, cola sin avanzar 15 minutos) y sondeo de salud de las tiendas. **Desbloquea a MSF-224** (la exportación total corre como proceso masivo de este centro). [Spec](../specs/20261102-220000-importaciones-y-monitoreo/spec.md) · [Importaciones](./importaciones.md) · [Monitoreo](./monitoreo.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Stock: lotes e inventario (MSF-131) | Stock movimientos (MSF-136), Stock único y alertas (MSF-231) | Carga en lote de un remito con número de lote correlativo, todo o nada e idempotente (`dominio.lotes_stock`, `registrar_lote_stock`) y toma de inventario por categoría que corrige diferencias con ajustes (`confirmar_toma_inventario`). [Spec](../specs/20261024-120000-stock-lotes-e-inventario/spec.md) · [Guía](./stock-lotes-e-inventario.md) | En PR (pasa a Implementado al merge) |
| P2        | Dominio         | Stock y listado de productos (MSF-1106) | Categorías por tienda (F-CAT-08), Ingreso de mercadería (MSF-219) | Stock por categorías y «Reservado» explicado, «Compra a nombre de» ampliado (`dominio.nombres_compra`), vista «Por categoría» en Productos con código web, accesos y orden. [Spec](../specs/MSF-1106-stock-y-listado-de-productos/spec.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Mercado Libre: control de publicaciones (MSF-1127) | Empresas (MSF-138), Catálogo: listado y categorías (MSF-160), Usuarios y roles (MSF-125) y Actividad | Registro de publicaciones por producto, cuenta y persona con historial inalterable, productividad por persona y rango de fechas, y exportación e importación del Excel con vista previa (`dominio.publicaciones_control`, `dominio.cuentas_control_publicaciones`, `dominio.bitacora_control_publicaciones`; `/mercado-libre/control-publicaciones`). [Spec](../specs/MSF-1127-control-de-publicaciones/spec.md) · [Guía](./control-publicaciones.md) | Implementado (capturas del manual rehechas en el PR #1345; verificación en dev pendiente) |
| P1        | Dominio         | Stock: carga, exportación y avisos (MSF-368) | Stock movimientos (MSF-136), Stock único y alertas (MSF-231), Stock: depósitos y reservas (MSF-292) y Ventas: comprobantes (MSF-159) | Carga inicial de stock por planilla (una por producto; se aplican solo las filas válidas), exportación a CSV del stock y de los movimientos con los filtros y las columnas visibles de la pantalla, resumen por correo de los productos que entran en alerta de reposición (sin duplicar), faltantes «A pedido» con aviso al cliente cuando el producto vuelve a tener stock y reporte de productos más vendidos por período y tienda. [Spec](../specs/20261024-130000-stock-carga-exportacion-y-avisos/spec.md) · [Guía](./stock.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Catálogo: listado y categorías (MSF-160) | Catálogo: alta y edición (MSF-456) | Listado de productos con búsqueda, filtros, orden y paginación en servidor; empresas (tiendas) que venden cada producto; categorías de 2 niveles con reordenado y visibilidad por tienda. [Spec](../specs/20261020-120000-catalogo-listado-y-categorias/spec.md) · [Guía](./catalogo.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Tiendas online: dominio e identidad (MSF-147) | Empresas (MSF-138), Catálogo: listado y categorías (MSF-160) | Una tienda por empresa resuelta por dominio, identidad visual (colores, tipografías, logo, banners), contenido y textos comerciales y catálogo visible con destacados, con función pública `publico.*` para `anon` y gestión dentro de Empresas. [Spec](../specs/20261022-084830-tienda-dominio-e-identidad/spec.md) · [Guía](./tiendas-online.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Tiendas online: catálogo y ficha (MSF-167) | Tiendas online: dominio e identidad (MSF-147), Catálogo: costo y disponibilidad (MSF-179) | Navegación por categorías, catálogo público con filtros (categoría, solo con stock, precio máximo), orden y paginación, ficha de producto con galería y disponibilidad visible, vía funciones `publico.*` para `anon`; sin tablas nuevas. [Spec](../specs/20261023-120000-tienda-catalogo-y-ficha/spec.md) · [Guía](./tiendas-online.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Clientes y proveedores: cuenta web del cliente (MSF-237) | Clientes (MSF-122), Tiendas online (MSF-147, MSF-167), Precios e IVA (MSF-432) | Cuenta web por cliente y tienda creada por invitación (estados Activa / Suspendida / Sin cuenta / No habilitado), ingreso y recuperación de contraseña en el dominio de la tienda y precios de la tienda según el tipo de cliente (minorista x1, mayorista x1–x50); sin auto-registro. [Spec](../specs/20261024-051500-cuenta-web-del-cliente/spec.md) · [Guía](./clientes.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Clientes y proveedores: mejoras (MSF-445) | Clientes (MSF-122), Proveedores y productos, Ingreso de mercaderia por proveedor | Etiqueta impresa del cliente (MSF-446), fusion de clientes duplicados solo Administrador (MSF-447), costo opcional y evolucion del costo por proveedor (MSF-448) y varios contactos por proveedor con un principal (MSF-449). [Spec](../specs/20261029-100000-mejoras-de-clientes-y-proveedores/spec.md) · [Guia](./clientes.md) · [Proveedores](./proveedores.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Clientes y proveedores: correo masivo a clientes (MSF-155) | Clientes (MSF-122), Avisos por correo (MSF-189) | Destinatarios por los filtros de Clientes (solo quienes aceptan y tienen correo), redacción con vista previa y envío de prueba, envío en lotes con cupo diario por el flow de Kestra `correo-masivo`, baja con un clic desde cada correo (Edge Function `baja-correo-masivo`) e historial de campañas con detalle y bajas. [Spec](../specs/20261028-100000-correo-masivo-a-clientes/spec.md) · [Guía](./correo-masivo.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Tiendas online: inicio, búsqueda y móvil (MSF-191) | Tiendas online: catálogo y ficha (MSF-167) | Página de inicio con categorías y destacados, búsqueda con sugerencias y resultados tolerante a tildes y tipeos con límite por visitante (`public.limite_pedidos_publicos`) y versión móvil completa de las pantallas públicas. [Spec](../specs/20261024-120000-tienda-inicio-busqueda-movil/spec.md) · [Guía](./tiendas-online.md) · [Búsqueda](./tienda-busqueda.md) · [Móvil](./tienda-movil.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Tiendas online: WhatsApp y contacto (MSF-212) | Tiendas online: dominio e identidad (MSF-147), Tiendas online: catálogo y ficha (MSF-167) y Consultas: bandeja y aviso (MSF-122) | Página `/contacto` con el formulario «Escribinos» (WhatsApp con horarios, correo y mensaje) y consulta por WhatsApp desde la ficha del producto, con límite de 5 envíos por hora por visitante y empresa e idempotencia (`dominio.tienda_envios`), entregadas a la bandeja de Consultas de la empresa del dominio vía funciones `publico.*` para `anon`. [Spec](../specs/20261202-100000-tienda-whatsapp-y-contacto/spec.md) · [Guía](./tiendas-online.md) · [Contacto](./tienda-contacto.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Tiendas online: dominio y publicación (MSF-133) | Tiendas online: dominio e identidad (MSF-147), Tiendas online: catálogo y ficha (MSF-167) y Empresas (MSF-138) | Dominio propio de la tienda con verificación DNS y certificado desde el panel (sin cortar el dominio vigente), borrador con vista previa, publicar o descartar cambios, y versiones con restauración como borrador, dentro de Empresas › Tienda › Dominio y publicación. Cambia el guardado: las pestañas Identidad, Contenido y Catálogo guardan en borrador y se publican aparte. [Spec](../specs/20270125-100000-tienda-dominio-y-publicacion/spec.md) · [Guía](./tiendas-online.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Tiendas online: SEO, legal y estados (MSF-149) | Tiendas online: dominio e identidad (MSF-147), catálogo y ficha (MSF-167), inicio y búsqueda (MSF-191), WhatsApp y contacto (MSF-212) y Empresas (MSF-138) | «Volvemos pronto» con la marca de la tienda pausada, 404 con buscador y pantalla de error con reintento; productos relacionados en la ficha; SEO básico (título, descripción, canónica, Open Graph, JSON-LD, `noindex`, `robots.txt` y `sitemap.xml` por dominio vía la Edge Function `tienda-seo`); y pie legal con enlaces `https` por empresa (`dominio.tienda_legal_enlaces`) con aviso de cookies que deja el consentimiento para la analítica. [Spec](../specs/20270125-100000-tienda-seo-legal-y-estados/spec.md) · [Guía](./tiendas-online.md) | En PR (pasa a Implementado al merge) |
| P2        | Dominio         | Tiendas online: contenido y analítica (MSF-164) | Tiendas online: SEO, legal y estados (MSF-149: aviso de cookies), Tiendas online: WhatsApp y contacto (MSF-212) | Páginas de contenido propias de cada empresa (texto plano, ruta `/pagina/:slug` y columna «Información» del pie), analítica de visitas con Google Analytics 4 y Meta Pixel (se cargan solo en la tienda publicada y con el aviso de cookies aceptado; eventos de WhatsApp y contacto sin datos personales) y botón «Compartir» en la ficha del producto. [Spec](../specs/20270210-100000-tienda-contenido-y-analitica/spec.md) · [Guía](./tiendas-online.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Configuración del dólar y precio propio (MSF-352) | Dólar y recálculo (MSF-116), Precios e IVA (MSF-114) | Configuración de la cotización (alcance sistema o por empresa, redondeo, umbral, confirmación y aviso), precio propio de un producto en una empresa (en pesos o en dólares) y simulador «Así quedan los precios» que marca los productos con precio propio y no los mueve con el ajuste. [Spec](../specs/20270105-100000-configuracion-dolar-y-precio-propio/spec.md) · [Guía](./configuracion-dolar-y-precio-propio.md) · [Precios](./precios.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Protección de margen: descuento máximo, margen mínimo y reportes (MSF-1087) | Precios, dólar e IVA (MSF-114) | Campo «Descuento máximo» por producto (vacío = sin máximo; 0 % = no admite descuento) en el alta y la edición, y función de tope `private.descuento_con_tope` para el descuento por total (MSF-1078) y por cantidad (MSF-1132). No cambia ningún precio actual. «Margen mínimo» por empresa y producto (aviso con confirmación, nunca bloquea) y reportes: columna «Ganancia sobre el costo», filtro «Bajo el mínimo», tablero de Rentabilidad y alerta de Inicio. [Spec](../specs/MSF-1087-proteccion-margen/spec.md) · [Guía](./proteccion-margen.md) | Implementado |
| P1        | Producto        | Descuentos por cantidad (MSF-1132) | Precios, dólar e IVA (MSF-114) | Catálogo de conceptos de escala, escalas por producto (propias o generales), motor de precio por cantidad, aviso al cambiar un valor general y vista de todos los productos. [Spec](../specs/MSF-1132-descuentos-por-cantidad/spec.md) · [Guía](./tecnico/descuentos-por-cantidad.md) | Implementado |
| P1        | Producto        | Descuento por total de la compra (MSF-1078) | Precios, dólar e IVA (MSF-114) | Tramos «Compra desde $ X, descuento Y %» por tienda, con interruptor, en Configuración de ventas → «Descuentos por monto» (F-PRE-22 entregada; MSF-1079). El motor ya aplica el tramo en la venta y rige el menor (F-PRE-23 implementada; MSF-1080); la matriz de combinaciones y la conservación al copiar, facturar y en notas de crédito son las historias siguientes (F-PRE-24 y F-PRE-25). No cambia ningún precio hasta que se encienda la bandera `descuento_total`. [Spec](../specs/MSF-1078-descuento-por-total/spec.md) · [Guía](./precios.md) | En curso (F-PRE-22 y F-PRE-23 implementadas) |
| P1        | Dominio         | Consultas y ventas: contactos y respuestas rápidas (MSF-144) | Consultas: bandeja y aviso (MSF-122), Consultas: seguimiento y WhatsApp (MSF-130) y Ventas: comprobantes (MSF-159) | Libreta de contactos por empresa sin duplicados (`dominio.contactos`), con consentimiento, historial de consultas y compras, vínculos con consultas y comprobantes y anonimización irreversible; y respuestas rápidas por empresa (`dominio.respuestas_rapidas`) con variables `{nombre}`, `{tienda}`, `{producto}` que arman el texto inicial de `Responder`. [Spec](../specs/20261029-120000-contactos-y-respuestas-rapidas/spec.md) · [Guía](./contactos.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Catálogo: costo y disponibilidad (MSF-179) | Catálogo: listado y categorías (MSF-160), Stock movimientos (MSF-136) | Disponibilidad del producto (Stock, Sin stock, A pedido, Stock entrante) con filtro, búsqueda por código de barras en el listado, columna Costo visible solo con acceso a Rentabilidad y bloque de escalas de precio en la ficha. [Spec](../specs/20261022-120000-catalogo-costo-y-disponibilidad/spec.md) · [Guía](./catalogo.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Rentabilidad: margen por producto y canal (MSF-120) | Precios, dólar e IVA (MSF-114), Catálogo: costo y disponibilidad (MSF-179), Analítica embebida (spec 007) y Permisos por rol | Pantalla `/rentabilidad` (menú Análisis) con tableros de Superset embebidos: Resumen por empresa y Consolidado, aviso de productos de margen bajo o negativo, umbral de margen bajo editable solo por el Administrador y pestaña Por producto con filtros. Margen = neto sin IVA − costo − comisión (0 en tiendas) calculado al leer en el esquema `analitica`; sin Mercado Libre hasta su épica. [Spec](../specs/20261023-170000-rentabilidad-margen/spec.md) · [Guía](./rentabilidad.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Rentabilidad: comparativo e historia (MSF-127) | Rentabilidad: margen por producto y canal (MSF-120), Dólar y recálculo (MSF-116) | Pestañas Comparativo (el margen del mismo producto lado a lado en cada empresa, con la diferencia en puntos) e Historia (evolución del margen con el costo y la cotización de cada fecha), apoyada en la historia de costos propia `dominio.producto_costos_historial`. Solo lectura, sin Mercado Libre. [Spec](../specs/20261024-130000-rentabilidad-comparativos-e-historia/spec.md) · [Guía](./rentabilidad.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Rentabilidad real y reportes de ventas (MSF-192) | Rentabilidad: margen por producto y canal (MSF-120), Ventas: reportes básicos (MSF-338), Ventas: comprobantes (MSF-159) | Costos adicionales del canal por empresa que el margen descuenta, pestaña Ventas reales (margen de lo efectivamente vendido con el costo y el dólar guardados al confirmar) y los reportes Productos más consultados y Ventas por período y canal como tableros de Superset. Solo Administrador y Administración; sin Mercado Libre. [Spec](../specs/20270201-100000-rentabilidad-real-y-reportes-de-ventas/spec.md) · [Guía](./rentabilidad.md) · [Reportes](./ventas-reportes.md) | En PR (pasa a Implementado al merge) |
| P1        | Dominio         | Ingreso de mercadería por proveedor (MSF-219) | Fundación multi-tenant, Proveedores y productos, Stock movimientos (MSF-136) | Ingreso de mercadería de un proveedor con costo por producto, suba de stock, historial y anulación que devuelve el stock; idempotente y aislado por empresa. [Spec](../specs/20261021-183246-ingreso-de-mercaderia-por-proveedor/spec.md) · [Guía](ingreso-de-mercaderia.md) | Implementado (DEV) |
| P1        | Dominio         | Servicio técnico (MSF-182, MSF-199, MSF-232, MSF-124) | Fundación multi-tenant, Clientes, Roles y permisos | Catálogos de modelos y estados de reparación, alta y edición de reparaciones con numeración por empresa, cambio de estado con historial, entrega y anulación, costos internos enmascarados por `ver_costos` y rol Técnico; listado con filtros por período, ítems de mano de obra y repuestos con total al cliente, e impresión de orden de ingreso y remito; fotos y adjuntos del equipo en bucket privado, reingreso por garantía con vínculo a la reparación de origen, consulta de estado por el cliente con enlace sin sesión (token de 192 bits, límite de consultas y lista blanca) y pestaña «Reportes» con tablero de Superset y exportación de reparaciones; cobro con comprobante de Ventas, aviso por correo al cliente con historial y pestaña «Reparaciones» en la ficha del cliente. [Spec 20261020-100000](../specs/20261020-100000-service-alta-estados-y-permisos/spec.md) · [Spec MSF-199](../specs/20261022-100000-service-listado-items-e-impresion/spec.md) · [Spec MSF-232](../specs/20261028-100000-service-cobro-y-avisos/spec.md) · [Spec MSF-124](../specs/20261028-100000-service-seguimiento-y-reportes/spec.md) · [Guía](service-tecnico.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Ventas: motos (MSF-145) | Ventas: comprobantes (MSF-159) y Ventas: catálogos de cobro y envío (MSF-139) | Registro de envíos con mensajería propia (mensajero, guía, costo, abono) y rendición por fila o en lote con tarjeta «Motos sin rendir», en Ventas › Transportes › Motos. Decisiones del 2026-11-12: rendir registra un cobro en el libro por `least(abono, saldo neto)` con origen `contrarreembolso`, una factura anulada bloquea el envío y un borrador no es elegible. [Spec](../specs/20261024-130000-ventas-motos/spec.md) · [Guía](./ventas-motos.md) | Implementado (#825, 2026-11-10; decisiones del 2026-11-12 en `dokploy`) |
| P1        | Producto        | Mercadería en moto (MSF-1122) | Ventas: motos (MSF-145), Stock (MSF-1124 descuenta y repone) | Los envíos en moto pasan a llevar mercadería: motivo Venta, Cambio (el producto sale y descuenta stock al registrar) o Devolución (a retirar), cierre producto por producto (Entregado, Volvió, No apareció; lo traído por el cliente como En buen estado o Fallado) y un resumen por mensajero de las unidades en la calle y las que no aparecieron, en Ventas › Transportes › Motos. [Spec](../specs/MSF-1122-mercaderia-en-moto/spec.md) · [Guía](./ventas-motos.md) | Implementado (#1417, #1423, #1426 y #1430 en `dokploy`, 2027-01-02) |
| P1        | Dominio         | Service técnico: repuestos y stock (MSF-217) | Servicio técnico (MSF-182, MSF-199), Stock: depósitos, traslados y reservas (MSF-292) | Los repuestos de una reparación descuentan stock del depósito elegido, se devuelven al quitar el ítem o anular la reparación, y se pueden dejar «pendientes de stock» con indicador en el listado. [Spec MSF-217](../specs/20261028-100000-service-repuestos-y-stock/spec.md) · [Guía](service-repuestos-stock.md) | En PR (pasa a Implementado al merge) |
| P3        | Dominio         | Service técnico: ideas futuras (MSF-118) | Servicio técnico (MSF-182, MSF-199, MSF-232, MSF-124) | Spec cerrada; **implementada: F-SVC-32 (etiqueta con QR, MSF-190, en PR)**; pendientes F-SVC-30 y F-SVC-31. Alcance: aviso al cliente por WhatsApp sin proveedor (enlace `wa.me` con el mensaje del estado ya escrito, registro «Abierto en WhatsApp» en el historial de avisos), comisiones de técnicos (reglas por técnico y/o tienda con vigencia, cálculo en SQL sobre la mano de obra de las reparaciones entregadas, informe por período con detalle y CSV, sin liquidar ni pagar) y etiqueta imprimible con código QR del equipo (generador propio, sin dependencias; el QR lleva solo la ruta de la reparación). Reemplaza la spec de gate del PR #680. [Spec MSF-118](../specs/20270323-100000-service-ideas-futuras-v2/spec.md) | En PR (spec mergeada; F-SVC-32 en PR, F-SVC-30 y F-SVC-31 sin implementar) |
| P2        | Producto        | Historial de ventas importado (MSF-275) | Ranking de clientes, Empresas (MSF-138), ciclo de ejecuciones y Permisos por empresa (MSF-121) | Importación única de ventas, cobros y cotizaciones del dólar del panel anterior desde CSV/Excel (worker `historial-importador`, bucket privado, tablas `dominio.historial_*` de solo lectura) y pantalla `/historial` con tres pestañas, filtro de tienda por empresa activa y acceso por sección `ventas`. No toca stock, saldos ni la cotización vigente. [Spec](../specs/20261020-100000-ventas-historial-de-consulta/spec.md) · [Guía](../docs/historial-ventas.md) | En PR (pasa a Implementado al merge) |
| P2        | Producto        | Clientes y proveedores: ranking avanzado de clientes (MSF-171) | Ranking de clientes (MSF-126) | Comparación del ranking entre dos períodos, ranking filtrado por producto, categoría y provincia, y solapa de clientes inactivos; consultas propias (RPC), sin Excel ni envío a campaña. [Spec](../specs/20261028-100000-ranking-avanzado-de-clientes/spec.md) · [Guía](./clientes.md) | En PR (pasa a Implementado al merge) |
| P0        | Producto        | Consultas: bandeja y aviso (MSF-122) | Empresas (MSF-138), Permisos por empresa (MSF-121), Tiendas online (MSF-147) y Catálogo (MSF-160) | Consultas de los visitantes de cada tienda en una bandeja (`/consultas`, grupo Canales) con estados Nueva / En curso / Resuelta, responsable, nota interna y filtros; alta por la RPC pública `publico.crear_consulta_publica` (empresa resuelta por dominio) y aviso por correo de texto plano a la dirección de avisos de la empresa, con barrido de Kestra y reintentos. Retención de datos personales pendiente. Suma el interés por WhatsApp por producto (sin datos personales, RPC interna `publico.registrar_interes_whatsapp` (solo `service_role` desde MSF-657) y vista de lectura; MSF-226) y `Responder por` correo o WhatsApp desde el detalle (MSF-244). [Spec](../specs/20261023-120000-consultas-bandeja-y-aviso/spec.md) · [Spec seguimiento](../specs/20261024-140000-consultas-seguimiento-y-whatsapp/spec.md) · [Guía](../docs/consultas.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Inicio y alertas (MSF-156) | Empresas (MSF-138), Permisos por empresa (MSF-121), Stock (MSF-136), Consultas (MSF-122), Dólar (MSF-116) y Catálogo (MSF-160) | Pantalla de inicio en `/` con tarjetas vivas por sección (empresas, stock, consultas y dólar) y accesos directos solo con edición; lista de alertas accionables (`dominio.alertas_inicio`) que Kestra recalcula cada 15 minutos y que lleva a la pantalla donde se resuelven; y búsqueda global de productos en la barra superior. **Es una pantalla de Refine con consultas en vivo, no un tablero de Superset** (decisión D-3 de la spec: manda el documento del componente de la épica, P1, 18 h). [Spec](../specs/20261030-100000-inicio-y-alertas/spec.md) · [Guía](./inicio-y-alertas.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Inicio: tablero completo (MSF-824) | Inicio y alertas (MSF-156), Rentabilidad real y reportes de ventas (MSF-192), Stock: depósitos y reservas (MSF-292), Auditoría avanzada y soporte (MSF-170) y Dólar y recálculo (MSF-116) | Filtros de Período, Tienda y Depósito que viajan en la URL; indicadores de ventas (con IVA, netas de notas de crédito, con variación contra el período anterior) y de stock con el gráfico «Ventas y stock en el tiempo» (`@mui/x-charts` 8.29.3, versión fija); «Resumen por tienda» (ingresos y margen estimado solo con `rentabilidad`), «Salidas por depósito» y «Actividad reciente»; el listado «Movimientos por producto» con carga infinita, orden en el servidor y exportación a CSV; y la carga del dólar del día desde Inicio con el impacto por tienda antes de guardar (`public.previsualizar_impacto_dolar` y guardado atómico con `public.aplicar_cotizacion`). Cinco RPC nuevas (`resumen_inicio_periodo`, `resumen_inicio_bloques`, `movimientos_por_producto`, `previsualizar_impacto_dolar`, `aplicar_cotizacion`) y un índice, sin tablas nuevas. Seguimientos: modo oscuro (MSF-849), error independiente por bloque (MSF-850) y E2E (MSF-851); falta el manual de usuario de Inicio, que vive en `main`. [Spec](../specs/20270305-100000-inicio-tablero-completo/spec.md) · [Guía](./inicio-y-alertas.md) · [Seguridad](./seguridad-inicio-tablero.md) | En PR (pasa a Implementado al merge) |
| P3        | Plataforma      | API pública y asistente con IA (MSF-233) | Multi-tenancy (spec 003), Stock único y alertas (MSF-231), IA gobernada (spec 016) y Contratos de integración (#11) | Horizonte H2 (límite de tasa en la API), H3 (asistente con IA segura) y H4 (capacidades activadas por demanda): claves de API por organización con alcances, rotación y revocación; API versionada de solo lectura (`/v1/productos`, `/v1/stock`, `/v1/precios`, `/v1/ventas`) con límite por clave y auditoría de cada llamada; avisos salientes firmados con reintentos; y el chat y el MCP respondiendo sobre catálogo, stock, precios y ventas de la organización, siempre en solo lectura. [Spec](../specs/20270203-100000-api-e-asistente-con-ia/spec.md) · [API](./api-publica.md) · [Asistente](./asistente-catalogo.md) | Implementado |
| P2        | Plataforma      | Notificaciones, ayuda y exportación total (MSF-224) | Importaciones y monitoreo (MSF-206), Avisos por correo (F-NOT-01) y Permisos por empresa (MSF-121) | Campanita de notificaciones en la barra superior (avisos propios, marcar leído, punto rojo), botón «Ayuda» con la explicación breve de cada pantalla del menú, y «Exportar todos los datos» en `/importaciones` (ZIP con una planilla por tipo de dato; lo pide y lo descarga solo el administrador de la propia organización, no un superadmin con acceso de soporte). [Spec](../specs/20270215-100000-notificaciones-ayuda-y-exportacion-total/spec.md) · [Notificaciones](./notificaciones-en-panel.md) · [Ayuda](./ayuda-en-panel.md) · [Exportación total](./exportacion-total.md). Ampliado por MSF-1141 (F-NOT-03 y F-NOT-04): cada aviso lleva su destino y su empresa, el toque navega, y las alertas de Inicio y los resúmenes llegan a la campana por episodio. [Spec](../specs/MSF-1141-notificaciones-en-la-campana/spec.md) |
| P3        | Producto        | Clientes y proveedores: cuentas y compras a proveedores (MSF-450) | Ventas: cobros y conciliación (MSF-195), Cuenta web del cliente (MSF-237) y Stock: avisos de reposición (MSF-368) | Cuatro ideas condicionadas a validar demanda (cuenta corriente, historial y favoritos en la cuenta web, listas de precios por cliente y órdenes de compra a proveedores). Solo la cuenta corriente del cliente (F-CLI-19) tiene una definición construida (cobrada no es deuda, tiendas accesibles y permiso de lectura confirmados por Nicolás el 2026-11-12; sin saldo a favor; los estados que cuentan como deuda siguen provisorios). El saldo es `round(greatest(total − cobrado − notas de crédito, 0), 2)` en un solo cálculo (`private.saldo_comprobante`) que también usan el detalle del comprobante, el tope al cobrar y Pagos; las otras tres no tienen código. [Spec](../specs/20261029-100000-cuentas-y-compras-a-proveedores/spec.md) · [Guía](./cuentas-y-compras-a-proveedores.md) | Backlog (ideas; F-CLI-19 provisoria) **Actualización (MSF-176, 2026-11-14)**: el historial de compras y los favoritos de la cuenta web (F-CLI-20) quedaron entregados por la épica «Tienda compra y cuentas». |
| P1        | Producto        | Ventas: avisos de faltantes (MSF-161) | Ventas: despacho y faltantes (MSF-135), Stock: carga, exportación y avisos (MSF-368) | Avisar por correo a los clientes con faltantes de despacho (texto editable, reaviso con confirmación) y marca «Para avisar» al ingresar mercadería, reutilizando la cola y el correo de Stock. [Spec](../specs/20261110-100000-ventas-avisos-de-faltantes/spec.md) · [Guía](./ventas-faltantes-avisos.md) | Implementado en `dokploy` (verificado en dev; pendiente stg/prd: flow, secretos SMTP y token, ver [Despliegue](./deployment.md)) |
| P3        | Producto        | Precios y dólar: cotización sugerida y mayoristas (MSF-373) | Dólar y recálculo (MSF-116) | F-PRE-13: el diálogo «Cargar dólar del día» sugiere el dólar oficial (venta) leído de DolarApi por la Edge Function `cotizacion-sugerida` (requiere salida del servidor a `dolarapi.com`, ver [despliegue](./deployment.md)); solo completa el campo y la carga manual no depende de la fuente. F-PRE-14 (listas mayoristas) se había descartado el 2026-11-12 por chocar con las escalas de precio (F-PRE-15) y se retomó el 2026-11-15 junto con F-CLI-21: ver la fila «Listas de precios por cliente». [Spec](../specs/20261105-100000-cotizacion-sugerida-y-mayoristas/spec.md) · [Guía](./precios.md) | Implementado (F-PRE-13, #833); F-PRE-14 entregada en la fila «Listas de precios por cliente» |
| P3        | Producto        | Precios y clientes: listas de precios por cliente (F-PRE-14 y F-CLI-21, spec `20270327-100000-listas-de-precios-por-cliente`) | Precios y dólar (MSF-373), Clientes y proveedores (MSF-450), Tienda: compra y cuentas (MSF-176) | Una lista es un porcentaje de ajuste (-90 % a +100 %) sobre el precio central, definido por un Administrador y asignado a un cliente. Fases 1 a 5 entregadas: pantalla Productos → Listas de precios, campo en la ficha del cliente, motor de precio con precedencia (escala cargada, precio propio, lista, regla de la tienda), snapshot por línea con nota de crédito heredando, «Tu precio» y presupuesto de la tienda con cuenta web, revisión de seguridad y E2E del recorrido. **La bandera `listas_precios` sigue apagada en todo entorno: encenderla es decisión de Nicolás** (procedimiento en [despliegue](./deployment.md)). Seguimientos: MSF-969, MSF-973 a MSF-977. [Spec](../specs/20270327-100000-listas-de-precios-por-cliente/spec.md) · [Guía](./listas-de-precios.md) · [Seguridad](./revision-seguridad-listas-de-precios.md) | Implementado, bandera apagada |
| P2        | Producto        | Precios y dólar: precios masivos y promociones (MSF-363) | Precios e IVA (MSF-114), Tiendas online: catálogo y ficha (MSF-167) | Actualización masiva de costos y precios por porcentaje o planilla con vista previa y aplicación todo-o-nada, y precios promocionales por empresa con fecha de inicio y fin que la tienda muestra con el precio anterior tachado. Desde el 2026-11-12 «Actualizar precios» exige edición de productos en todas las tiendas activas y ambas capacidades tienen una bandera de plataforma (`promociones_precio`, `precios_masivos`) **apagada por defecto**: se enciende por SQL en cada entorno ([despliegue](./deployment.md)). [Spec](../specs/20261104-103000-precios-masivos-y-promociones/spec.md) · [Guía](./precios.md) | Implementado (#822, #842, #845; banderas apagadas por defecto) |
| P2        | Producto        | Precios y dólar: precio promocional en el mostrador y los comprobantes (MSF-816, gate MSF-834) | Precios masivos y promociones (MSF-363), Ventas: comprobantes (MSF-159) y Venta de mostrador (MSF-193) | Cobrar en el mostrador y en los comprobantes el precio promocional que la tienda ya muestra (decisión de Nicolás, 2026-11-13: sí se cobra): una sola función de precio en el servidor (`private.precio_linea_venta`), regla «gana el más bajo, sin acumular» (decisión de Nicolás, 2026-11-13, por delegación), snapshot del precio cobrado, la referencia y la promoción en la línea del comprobante, guarda de precios desactualizados al confirmar y bandera `promociones_precio` apagada hasta estar verificada en dev. [Spec](../specs/20261113-120000-precio-promocional-en-pos-y-comprobantes/spec.md) · [Plan](../specs/20261113-120000-precio-promocional-en-pos-y-comprobantes/plan.md) · [Promociones](./promociones-precio.md) | Implementada en `dokploy` (fases F-1 a F-4: #944, #950, #957, #958 y #959); esquema y UI desplegados en dev y probados ahí con pgTAP; bandera `promociones_precio` **encendida en dev** y **apagada en stg y prd** hasta recorrer la pantalla con un usuario real (gate MSF-834). Seguimientos S1 a S7 = MSF-932 a MSF-938 |
| P1        | Producto        | Precios y dólar: cotización por proveedor y tipos de dólar (MSF-1070, F-PRE-16 a F-PRE-18, spec `MSF-1070-cotizacion-por-proveedor`) | Dólar y recálculo (MSF-116), Configuración del dólar y precio propio (MSF-352), Proveedores y productos | Tipos de dólar (Blue, Oficial u otros) que se cargan una vez y se asignan por proveedor, moneda de costo y dólar propio de cada proveedor, carga de valores con vista previa de impacto e historial por tipo; un producto en USD usa el dólar de su proveedor y, si no tiene, el General: precio, costo y margen con el mismo dólar en tienda, listados, presupuestos, comprobantes y analítica, calculado en el servidor (`private.cotizacion_producto`); los comprobantes confirmados conservan su cotización. | Fases 1 a 3 en `dokploy` (#1342, #1343, #1344); historia F-PRE-18 y cierre en `dokploy` (#1350), `docs/cotizacion-por-proveedor.md`. Capturas del manual rehechas en el PR #1345 (rama `docs/capturas-manual-pantallas-nuevas`) sobre `dokploy` con #1350 integrado. Sin envío a Mercado Libre (decisión D14). |
| P1        | Producto        | Precio calculado desde costo y margen (MSF-1074, F-PRE-19 a F-PRE-21, spec `MSF-1074-precio-calculado`) | Precios y dólar (MSF-1070), Rentabilidad (MSF-120), Proveedores y productos | Precio = costo × (1 + margen) con el margen de la categoría o propio del producto, calculado en el servidor (`private.calcular_precio_producto`); un precio cargado a mano manda y no se pisa; recálculo por cambio de costo o dólar, simulación de aumentos, importación de la lista del proveedor (Excel/CSV, hasta 1.500 filas) e historial de costos con origen y usuario. | Entregado en `dokploy` (#1399, #1401, #1405); `docs/precio-calculado.md`. Pendiente: capturas del manual (T026). |
| P3        | Producto        | Tiendas online: tienda compra y cuentas (MSF-176) | Cuenta web del cliente (MSF-237), Consultas (MSF-122) y Precios y dólar: precio promocional (MSF-816) | «Mi cuenta» con historial de compras y favoritos (A), lista de pedido sin cobro que llega a Consultas con sus ítems (B1) y presupuesto real pedido por un cliente con cuenta activa, calculado por el servidor con la fórmula del panel y sin mover stock ni cobrar (B2), detrás de la bandera `tienda_pedidos` (apagada por defecto, solo dev). Fuera: checkout, pagos y facturación fiscal (F-TDA-26 completa, D-1). [Spec](../specs/20270306-100000-tienda-compra-y-cuentas/spec.md), [guía](tienda-compra-y-cuentas.md) y [seguridad](seguridad-tienda-compra-y-cuentas.md). |
| P3        | Producto        | Tiendas online: opiniones de productos (MSF-467) | Cuenta web del cliente (MSF-237), Tiendas online: tienda compra y cuentas (MSF-176) y Actividad (F-AUD-01) | Un cliente con cuenta web deja, edita y borra una opinión de 1 a 5 estrellas sobre un producto de su tienda; el administrador la modera antes de publicarla (pantalla Opiniones del panel); la ficha muestra solo las aceptadas con promedio y cantidad, y «Mi cuenta» suma «Mis opiniones». Detrás de la bandera `tienda_opiniones` (apagada por defecto, solo dev). Fuera: respuestas del comercio, fotos, votos «útil», compra verificada y avisos por correo. [Spec](../specs/20270328-100000-opiniones-de-productos/spec.md), [guía](tienda-opiniones.md) |
| P3        | Plataforma      | Deuda técnica, Lote 2 de higiene de código y documentación (MSF-515: MSF-745, MSF-753, MSF-777 parcial, MSF-950) | Seguimientos de las revisiones de MSF-626, MSF-702, la revisión semanal del 2026-11-02 y el job `build` del workflow docs | Los nombres de test de `apps/web/src` ya no citan códigos MSF y ningún archivo dice «Etapa N» (un test lo vigila con casos sintéticos para `it.each`, títulos en otra línea y comillas mixtas); el espía de `mensajeErrorBase.test.ts` queda bajo el bloque que restaura los mocks; se quitan un import, un tipo y una función sin uso; `sourceAt` del manifest de docs deja de depender de HEAD (falso drift en el CI, MSF-950). Sin migraciones ni cambios de comportamiento. Spec: `specs/20270324-100000-deuda-tecnica-lote-2-higiene-codigo-y-docs/`. Quedan fuera los comentarios con código de ticket (MSF-777 sigue abierto). | En PR (pasa a Implementado al merge) |
| P3        | Plataforma      | Deuda técnica, Lote 36 de higiene de código y referencias internas (MSF-515: MSF-539, MSF-580, MSF-777) | Seguimientos de las revisiones de MSF-298 y MSF-626 y el job `quality` | El guard de arquitectura (`dependency-cruiser`) cruza de verdad `apps/web/src` (1674 módulos, 6220 dependencias) en vez de dar un verde falso sobre 0 módulos: corre el binario local del root y **falla** si no revisó nada o si falta el binario. Al habilitarlo aparecieron 3 ciclos de imports que nadie veía (home de la tienda y configuración de ventas): se corrigieron moviendo los tipos compartidos a módulos propios, y 1 `devDependency` usada en runtime (`fflate` al importar ZIPes) que pasó a `dependencies` del front. Además, el `commit` del manifest de docs ya no queda vacío en las páginas con fuentes (3 páginas lo tenían en `null`, lo que rompía `sourceAt == commit` y hacía que el drift mostrara «última: ?»). MSF-539 ya estaba resuelto en `dokploy` (migración `20270507140000` y lectura de categorías por tandas) y MSF-580 también; de MSF-777 el Lote 2 ya cerró los títulos de test y los «Etapa N» y quedan abiertos los comentarios con código de ticket. Sin migraciones ni cambios de comportamiento. [Calidad](./calidad.md) | En PR (pasa a Implementado al merge) |
| P1        | Producto        | Calidad de la tienda: reportar un error y fotos en opiniones (MSF-1091) | Pedido del cliente por WhatsApp (19/12) | Fase 1 (MSF-1092): «Reportar un error» en la ficha y el carrito, como consulta de origen `error`, detrás de la bandera `tienda_reportar_error` (apagada). Fase 2 (MSF-1093): la bandeja de Consultas recibe esos reportes con pruebas de permisos, empresa activa y texto seguro. Fase 3 (MSF-1094): fotos en las opiniones (hasta 3, bucket privado, Edge Function `opinion-foto`, URL firmada de 60 s solo con la opinión aceptada). Fase 4 (MSF-1095): la pantalla Opiniones muestra fotos y los datos del cliente con sus compras del producto, y permite eliminar la opinión con sus fotos (diálogo de confirmación, barrido de archivos y evento `opinion.eliminada`). [Spec](../specs/MSF-1091-calidad-de-la-tienda/spec.md) · [Tienda: contacto](./tienda-contacto.md) | En PR (pasa a Implementado al merge) |
| P3        | Producto        | Inicio, rentabilidad y reportes: analítica avanzada y resumen por correo (MSF-265) | Rentabilidad: margen por producto y canal (MSF-120), Avisos y listas configurables (MSF-189), Reportes de inventario y exportación (MSF-140) y Ventas: reportes básicos (MSF-338) | Galería «Tableros analíticos» (`/reportes/tableros`, solo administradores): el administrador elige entre tableros ya armados y versionados en YAML, con sus cruces y filtros, embebidos con el aislamiento por organización y tienda del servidor (decisión de Nicolás, 2026-11-14, por delegación: se elige, no se arma; sin excepción a la regla de que el administrador no entra a Superset); dos tableros nuevos (ventas por tienda y categoría; margen real por tienda, categoría y producto). Resumen semanal por correo a los administradores de cada organización (lunes 08:00 de Buenos Aires: ventas, margen, stock en alerta y faltantes pendientes; las secciones sin fuente se omiten), idempotente por semana, con reintentos que no duplican, pausa por organización con evento en Actividad y baja personal. [Spec](../specs/20261114-100000-analitica-avanzada-y-resumen-por-correo/spec.md) · [Plan](../specs/20261114-100000-analitica-avanzada-y-resumen-por-correo/plan.md) · [Analítica avanzada](./analitica-avanzada.md) · [Resumen semanal](./resumen-semanal-correo.md) · [Revisión de seguridad](./revision-seguridad-analitica-avanzada.md) | Implementada en la rama de la épica (pasa a Implementado al merge); falta importar los tableros en un Superset real y recorrer el correo en dev (seguimiento) |
| P2        | Producto        | Tiendas online: deuda técnica, Lote 1 de seguridad de la tienda pública (MSF-515: MSF-796, MSF-797, MSF-945) | Tiendas online: dominio y publicación (MSF-133) y tienda compra y cuentas (MSF-176) | Tres seguimientos de las revisiones de seguridad. El bucket `tienda-identidad` no deja borrar un archivo que la identidad publicada, el borrador o una versión referencian (la regla vive en la política de la base). La IP de la plataforma en `tienda_dns_plataforma` debe ser pública y la comprobación TLS cierra el socket al vencer. El visitante de los envíos pasa de un `sha256` enumerable a HMAC con secreto de Vault, los hashes viejos quedan como `legado` y la tabla la lee solo quien edita Empresas; hay que aplicarlo antes de encender `tienda_pedidos` fuera de dev. [Spec](../specs/20270323-100000-deuda-tecnica-lote-1-seguridad-tienda/spec.md) y [guía](tiendas-online.md#lote-1-de-deuda-tecnica-seguridad-e-integridad-de-la-tienda-publica-msf-515). |
| P2        | Producto        | Tiendas online: Newsletter de la tienda (MSF-468) | Tiendas online (MSF-147, MSF-167), Correo masivo a clientes (MSF-155), Contacto de la tienda (MSF-212) | Formulario de suscripción en el pie de la tienda con doble confirmación por correo y baja de un clic; panel «Contactos → Newsletter» (suscriptores, campañas, vista previa, prueba, envío y cancelación) que envía por el motor del correo masivo. Bandera `newsletter` apagada por defecto; falta publicar los flows de Kestra, probar con el SMTP real y decidir imágenes, `List-Unsubscribe` y cupo compartido. [Spec](../specs/20270328-100000-newsletter-de-la-tienda/spec.md) · [Guía](./producto/newsletter.md) · [Técnico](./newsletter.md) | En PR (pasa a Implementado al merge; bandera apagada) |
| P1        | Producto        | Venta de mostrador: buscar sin lector, stock a la vista y corregir la venta (MSF-1111, F-VTA-40 a F-VTA-42, spec `MSF-1111-venta-de-mostrador`) | Venta de mostrador con lector (MSF-193) y Precios y dólar (MSF-1070) | Buscar productos por nombre, código web, SKU o código de barras (`public.buscar_productos_mostrador`, sin mayúsculas ni tildes), ver el stock del depósito de la tienda en la tabla (`public.stock_de_venta_mostrador`: «N disponibles», «Stock bajo», «Hay N», «Sin stock», «A pedido»), con el cobro frenado mientras falte stock, y cambiar la cantidad o quitar líneas con precios con IVA y un solo total. [Spec](../specs/MSF-1111-venta-de-mostrador/spec.md) · [Guía](./ventas-mostrador.md) · [Manual](./producto/ventas-mostrador.md) | Implementado en `dokploy` (MSF-1112: #1410; MSF-1114: #1411; MSF-1113: #1413); pendiente de verificación en dev y de las capturas del manual. |


 La spec 003 conserva una tarea abierta de comprobación inicial de entorno;
la capacidad funcional está implementada y es dependencia de las specs
posteriores.

## Principios de producto

1. **El template aporta mecanismos; el producto aporta dominio.** El template
 no conoce reuniones, visitantes, facturas ni otras reglas particulares.
2. **Los productos son autónomos.** Un producto derivado conserva sus propios
 datos, secretos, entornos y despliegues; el template no participa en su
 ejecución diaria.
3. **Compartir es una decisión deliberada.** Una mejora vuelve al template solo
 si sirve a más de un dominio sin arrastrar conceptos del producto de origen.
4. **Sin infraestructura o abstracción vacía.** Una capacidad se construye al
 aparecer un caso de uso concreto y verificable.
5. **Seguridad y operación antes que comodidad.** RLS, secretos, recuperación,
 auditoría y pruebas no se reemplazan por revisiones manuales.
6. **La IA propone; las personas controlan.** Las acciones sensibles requieren
 permisos, confirmación humana y trazabilidad.

## Backlog priorizado

### ActualizaciÃ³n 2026-09-15 — Spec 013

La capacidad de orquestaciÃ³n de workers multi-organizaciÃ³n queda registrada como implementada: Supabase, Kestra, Refine y Superset compartidos; workers aislados por organizaciÃ³n despachados por SSH; flows genÃ©ricos paralelos con tope configurable y flows dedicados; secretos en Vault; RLS, alertas centralizadas y aprovisionamiento manual documentado. PgTAP, lint, build, Compose y una ejecuciÃ³n real del flow en Kestra fueron verificados. Queda pendiente una corrida E2E con servidor SSH de prueba y una organizaciÃ³n aprovisionada.

### Qué significa cada campo

- **Prioridad:** P0 bloquea trabajo posterior una vez que aparece su
disparador; P1 es la siguiente capacidad de alto valor una vez cubiertos los
P0 (o cuando aparece su propio disparador); P2 es útil pero se activa solo
con el primer caso de uso concreto; P3 se explora más adelante y no debe
generar infraestructura anticipada.
- **Dependencias:** qué otra capacidad de este backlog (o del backlog ya
entregado) tiene que existir antes de poder abrir la spec de esta.
- **Disparador:** el evento de producto real que habilita abrir la spec. Sin
él, el ítem se queda en Exploración sin importar su prioridad.
- **Estado:** todos los ítems siguen en **Exploración** hasta que una
decisión de producto abra su propia spec (ver [Regla para priorizar una
nueva capacidad](#regla-para-priorizar-una-nueva-capacidad)).

### Cómo se ordena la cola

Un backlog real es una única cola, no una tabla separada por tema. El orden
de la tabla siguiente sale de aplicar, en este orden:

0. **El dominio del futuro producto no es una condición de esta cola.**
Ninguna de las 23 capacidades necesita saber qué va a hacer el producto
derivado — todas están diseñadas como mecanismo genérico, sin conocimiento
de dominio (Principio 1; ver también Límites explícitos). No tener un
dominio pensado hoy **no pospone ningún ítem** de esta tabla. Lo único que
sigue siendo una condición real — y aparte del dominio — es el
**Disparador** de cada fila: un evento de un producto derivado real y en
marcha, sea cual sea su dominio. Sin al menos un producto derivado
existiendo, ningún disparador puede ocurrir; esa es la única razón por la
que hoy nada de esta tabla se activa, no la falta de un dominio elegido.
1. **Dependencia primero (restricción dura).** No se puede empezar una
capacidad antes que lo que necesita, y esto manda incluso sobre la
prioridad nominal: *Trazas, costos y evaluaciones* está etiquetada P0 pero
no puede empezar antes que *Auditoría transversal* (P1), porque depende de
ella. No es un error de esta tabla — es una alerta legítima del backlog:
hasta que exista la spec de Auditoría transversal, Trazas y costos no puede
avanzar aunque su prioridad nominal sea mayor.
2. **Prioridad**, entre las capacidades que ya tienen sus dependencias
resueltas.
3. **Valor de negocio**, como desempate dentro de una misma prioridad: se
adelanta lo que desbloquea más capacidades siguientes (por ejemplo,
*Gestión de entornos* se adelanta frente a otros P0 porque de ella dependen
seis capacidades más).

Los "horizontes" (Convertir la base en derivable / Operar con confianza / IA
segura / Bajo demanda) siguen sirviendo como agrupación temática para leer el
detalle de cada capacidad en la sección siguiente, pero **no determinan el
orden de ejecución** — ese orden es el de la tabla de abajo.

### Backlog único (orden de ejecución)

Se agrega una columna que no existía antes: **Tipo de disparador**. Sale
directo del punto 0 de arriba — como el dominio no importa, lo único que
distingue a un ítem de otro es si su disparador va a ocurrir en *cualquier*
producto derivado tarde o temprano (**Inevitable**), o si depende de que
ese producto elija construir esa función en particular, algo que puede no
pasar nunca (**Condicional**). No cambia el orden de la cola (eso lo siguen
dando dependencia, prioridad y valor); ayuda a leer cada fila con la
pregunta correcta: "Inevitable" es "esto va a pasar seguro, en algún
momento"; "Condicional" es "esto pasa *solo si* el producto termina
necesitando justo esta función".

| # | Prioridad | Capacidad | Horizonte | Dependencias | Disparador | Tipo de disparador | Resultado de salida | Estado |
| - | --------- | --------- | --------- | ------------- | ---------- | ------------------- | -------------------- | ------ |
| 2  | P0 | Gestión de entornos | H1 | Creador de productos derivados (ver Backlog entregado) | Primer despliegue de producto. | Inevitable | Contrato claro de variables, secretos, URLs y responsabilidades por entorno. | Exploración |
| 3  | P0 | Seguridad continua | H2 | Ninguna | Antes de producción y de forma continua. | Inevitable | Chequeos automatizados de dependencias, imágenes, secretos y configuración. | Exploración |
| 4  | P0 | Política de datos IA | H3 | Gestión de entornos y seguridad continua | Antes de datos reales en IA. | Condicional (solo si usa IA) | Reglas explícitas de datos permitidos, excluidos y tratamiento de errores. | Exploración |
| 5  | P0 | Versión de origen | H1 | Creador de productos derivados (ver Backlog entregado) | Primer producto derivado. | Inevitable | Cada producto registra el tag o commit de origen. | Exploración |
| 6  | P0 | Restauración | H2 | Backups (entregado, spec 011) | Antes de operar datos reales. | Inevitable | Restauración verificada en un entorno aislado. | Exploración |
| 7  | P0 | E2E en CI | H2 | Gestión de entornos | Primer flujo crítico de negocio. | Inevitable | Suite Playwright versionada que corre en CI para recorridos críticos. | Exploración |
| 8  | P0 | Monitoreo, alertas y errores | H2 | Gestión de entornos | Primer servicio de producción. | Inevitable | Healthchecks, registro central de errores y alertas ante fallos críticos. | Parcialmente implementado: registro central de errores (GlitchTip, SDK propio sin dependencias en web y workers), alertas por umbrales a un webhook y sondeo de salud de las tiendas, en la épica MSF-206 (F-OPS-03). [Guía](./monitoreo.md) |
| 9  | P0 | Gateway IA | H3 | Política de datos IA y gestión de entornos | Primera llamada a un modelo. | Condicional (solo si usa IA) | Backend único que aplica autenticación, límites y configuración de proveedor. [Spec de invocación real de proveedor](../specs/20261003-200240-gateway-ia/spec.md) | Parcialmente implementado: la gobernanza (auth/credenciales/límites/política) ya estaba centralizada en `prepararInvocacion` desde specs previas; esta spec cierra el gap real que faltaba — la llamada HTTP de invocación quedaba reimplementada por cada consumidor. `invocarProveedorIa` reutiliza la misma lógica de headers que ya usaba `descubrirModelos` para los cuatro adaptadores verificados (openai, openai-compatible, anthropic, gemini). No llega a "resuelto por composición, sin código nuevo" como el #19: no hay un único proceso de red que intermedie todas las llamadas, cada consumidor sigue ejecutando la suya — solo que ahora con la misma función compartida |
| 10 | P0 | Contexto y permisos IA | H3 | Gateway IA y RLS existente | Primera consulta IA sobre datos internos. | Condicional (solo si usa IA) | Cada ejecución recibe identidad, organización y alcance autorizados. [Spec de contexto y permisos de organización para IA](../specs/20261003-161758-contexto-permisos-ia/spec.md) | Implementado (aislamiento por organización en `prepararInvocacion`); identidad del actor y persistencia de interacciones quedan diferidas al gap preexistente de runtime (ver research.md de la spec) |
| 11 | P1 | Contratos de integración | H1 | Gestión de entornos | Primera integración nueva entre componentes. | Condicional (solo si integra componentes) | Convención documentada de autenticación, payloads, errores y versionado. | Exploración |
| 12 | P1 | Auditoría transversal | H2 | Contratos de integración | Primera operación sensible que cruce componentes. | Condicional (solo si hay operación sensible cruzando componentes) | Actor, organización, acción, resultado y momento consultables de forma uniforme. | Exploración |
| 13 | P0 | Trazas, costos y evaluaciones | H3 | Gateway IA y auditoría transversal | Primera capacidad IA en uso. | Condicional (solo si usa IA) | Registro de modelo, costo, fuentes, herramientas y casos de evaluación versionados. [Spec de costo estimado y arnés de evaluación](../specs/20261003-172145-trazas-costos-evaluaciones-ia/spec.md) | Parcialmente implementado: trazas ya las cubre `EventoInteraccion` desde `016-capacidad-ia-gobernada`; costo estimado y arnés de evaluación, resueltos como funciones puras sin tabla nueva. Pendiente si hiciera falta: descubrimiento de tarifas por proveedor y extracción de tokens de una respuesta real (ninguno de los dos tiene fuente hoy) |
| 14 | P1 | Adopción versionada de capacidades | H1 | Catálogo SemVer del template | Primera mejora que deba volver a un producto derivado. | Condicional (solo si vuelve una mejora) | Cada producto registra capacidades y versiones validadas; chequeo diario abre seguimiento sin copiar código ni hacer merges. [Spec de sincronización por capacidades](../specs/20260924-233045-sincronizacion-capacidades/spec.md) | Implementado; falta habilitar lectura privada en Sauger |
| 15 | P1 | Herramientas IA | H3 | Contexto y permisos IA; contratos de integración | Primera herramienta conectada al modelo. | Condicional (solo si usa IA) | Herramientas con contratos, permisos y validación de entradas/salidas. [Spec de validación real de esquemas](../specs/20261003-164825-herramientas-ia-esquemas/spec.md) | Implementado (contratos, permisos vía `datosPermitidos` y validación de esquemas de entrada/salida); la dependencia "contratos de integración" resultó no ser necesaria en la práctica — `ContratoConsumidor` ya era la función explícita que pedía este ítem, solo faltaba hacer cumplir sus esquemas |
| 16 | P1 | Aprobación humana | H3 | Herramientas IA y auditoría transversal | Primera acción con efecto externo o persistente. | Condicional (solo si hay acción automatizada con efecto externo) | Flujo propuesta → revisión → aprobación/rechazo → ejecución auditable. [Spec de aprobación humana](../specs/20261003-173044-aprobacion-humana-ia/spec.md) | Parcialmente implementado: estado `esperando_aprobacion` y transiciones `aprobarInteraccion`/`rechazarInteraccion` en `packages/ia`, opt-in y sin romper compatibilidad. Quién puede aprobar sigue siendo RLS de cada producto (mismo patrón que `revision_humana`); la tabla/pantalla real de aprobación queda pendiente para cuando exista un consumidor concreto |
| 17 | P2 | Archivos y documentos | H2 | Gestión de entornos | Primer producto que gestione documentos. | Condicional (solo si gestiona documentos) | Carga, acceso, retención y eliminación por organización con permisos explícitos. | Exploración |
| 18 | P2 | Notificaciones | H2 | Auditoría transversal | Primera notificación fuera de Auth. | Condicional (solo si notifica algo fuera de Auth) | Interfaz común para solicitar avisos; contenido y destinatarios siguen siendo del producto. | Exploración |
| 19 | P2 | Ejecuciones durables | H3 | Gateway IA y patrón Kestra existente | Primera tarea IA de larga duración. | Condicional (solo si usa IA) | Estados, reintentos y resultados sobre Kestra o workers. | Resuelto por composición (ver detalle) — sin código nuevo |
| 20 | P2 | UI de IA | H4 | Gateway IA; trazas y costos IA | Una capacidad IA necesita mostrar progreso, fuentes o aprobación. | Condicional (solo si usa IA) | Piezas visuales reutilizables: estado de generación, progreso, fuentes y aprobación de propuestas. [Spec de UI de IA y fix de esperando_aprobacion](../specs/20261003-182325-ui-ia-aprobacion-pendiente/spec.md) | Parcialmente implementado: insignia de estado (con indicador de progreso real para estados en curso) y acciones de resolución reutilizables, más el bug real de base que impedía alcanzar `esperando_aprobacion` — y un gap de autorización cerrado en el camino (`registrar_evento_interaccion_ia` no exigía superadmin para resolver una aprobación pendiente). Fuentes de una generación quedan pendientes para cuando exista un consumidor que las necesite (ej. RAG, #21) |
| 21 | P2 | Búsqueda documental/RAG | H4 | Archivos y documentos; contexto y permisos IA | Un producto necesita responder sobre documentos propios. | Condicional (documentos + IA) | Ingesta, indexación, búsqueda, permisos y referencias a las fuentes. [Spec de búsqueda documental genérica](../specs/20261005-document-rag-mechanism/spec.md) | Implementado: ingesta (extracción PDF/texto/Word, fragmentado, embeddings), búsqueda vectorial con pgvector, versionado sin ventana sin versión usable, eliminación real y referencias a los documentos de origen en la respuesta. La dependencia "Archivos y documentos" (#17) resultó no ser necesaria en la práctica — el bucket y la retención quedaron autocontenidos en esta spec, igual que pasó con #15 y "contratos de integración" |
| 22 | P3 | Paquetes compartidos | H4 | Dos productos reutilizando código estable | Dos o más productos usan la misma interfaz de código. | Condicional (requiere un segundo producto) | Paquete versionado, con pruebas y compatibilidad explícita entre productos. | Exploración |
| 23 | P3 | gRPC interno | H4 | Varios workers especializados y contratos definidos | Hay necesidad real de alto volumen o streaming. | Condicional (solo con volumen/streaming real) | Contratos fuertes y streaming entre workers especializados. | Exploración |
| 24 | P1 | Saneamiento de contenido no confiable para IA | H3 | Herramientas IA | Primera vez que una herramienta IA o el gateway procesan contenido externo no controlado por quien hace la consulta (resultado de un conector, documento subido, email). | Condicional (solo si usa IA y lee contenido externo) | Delimitadores y marcado explícito de contenido no confiable antes de enviarlo al modelo, con instrucción de sistema que impide tratarlo como órdenes propias y registro de cuándo se activó la defensa. [Spec de saneamiento de contenido no confiable](../specs/20261003-204520-saneamiento-contenido-ia/spec.md) | Implementado: disparador real (no especulativo) — `ai-navigation-fallback` ya lee contenido de una página web externa y lo pasaba sin marcar a la IA. `marcarContenidoNoConfiable` (delimitador con nonce aleatorio por invocación, no etiqueta fija — verificado contra el estado del arte 2026, no asumido) + instrucción de sistema explícita; `ContratoConsumidor.clavesNoConfiables` declara qué campos son contenido externo, `prepararInvocacion` los envuelve automáticamente; `clavesActivadas` da la señal de auditoría. `ai-navigation-fallback` no adopta el marcado todavía (decisión de producto separada) |
| 25 | P3 | Rate limiting en el borde de la API | H2 | Gestión de entornos | Primer endpoint público (REST/Refine) expuesto a tráfico no confiable, más allá del presupuesto que ya aplica Gateway IA solo a invocaciones de IA. | Condicional (solo si hay riesgo real de abuso) | Límite de tasa configurable por IP/organización en el borde, con respuesta consistente y registro del rechazo. | Implementado: la API limita 60 solicitudes por minuto **por clave** (una organización puede tener hasta 50 claves vigentes) y responde `429 limite_excedido` con `Retry-After`; el rechazo también queda auditado. El límite es por clave, no por IP. [Spec](../specs/20270203-100000-api-e-asistente-con-ia/spec.md) · [Guía](./api-publica.md) |
| 26 | P3 | Testing de carga/performance | H2 | E2E en CI | Primer flujo crítico con expectativa real de concurrencia o volumen (no solo corrección funcional). | Condicional (solo si hay expectativa real de carga) | Línea base de performance versionada (umbral de latencia/throughput) que corre bajo demanda, no en cada PR. | Exploración |
| 27 | P2 | Centro de notificaciones in-app | H2 | Notificaciones (#18) | Primer aviso que un usuario necesita ver sin salir del panel (no solo por correo). | Condicional (solo si el producto necesita avisos visibles dentro de la app) | Lista de notificaciones dentro del panel (campanita, marcar como leído) que consume lo que #18 ya dispara; #18 resuelve el envío, esto resuelve dónde se ve. | Implementado en MSF-224 ([spec](../specs/20270215-100000-notificaciones-ayuda-y-exportacion-total/spec.md)); ampliado en MSF-1141 con destino por aviso y alertas y resúmenes en la campana ([spec](../specs/MSF-1141-notificaciones-en-la-campana/spec.md)) |
| 28 | P3 | Alta de organización autoservicio | H4 | Organizaciones, roles y RLS | Un producto derivado necesita que una organización se dé de alta sin intervención de un superadmin. | Condicional (hoy todo producto deriva organizaciones por provisión manual, modelo deliberado de consultoría) | Flujo de signup público que crea organización y primer admin sin RPC manual. | Exploración |
| 29 | P2 | Búsqueda global en el panel | H2 | Multi-tenancy | Varias organizaciones con volumen real de datos, donde cruzar entidades (miembros, ejecuciones, documentos) ya no entra en una sola pantalla. | Condicional (solo si hay volumen real de datos a cruzar) | Barra de búsqueda que cruza entidades del panel con los mismos límites de organización activa que ya aplica RLS — no reemplaza #21 (búsqueda semántica sobre documentos para IA). | Exploración |
| 30 | P1 | Exportación/portabilidad de datos de una organización | H2 | Multi-tenancy | Una organización pide llevarse sus datos o cerrar su cuenta. | Condicional (solo si el producto necesita dar portabilidad real) | Export completo y auditable de todo lo que pertenece a una organización, respetando los mismos límites que ya aplica RLS. | Implementado en MSF-224 ([spec](../specs/20270215-100000-notificaciones-ayuda-y-exportacion-total/spec.md)) |
| 31 | P1 | Panel de consumo por organización | H2 | Multi-tenancy; Trazas, costos y evaluaciones IA (#13) | Soporte o capacidad necesitan ver cuánto usa una organización sin entrar a Superset. | Condicional (solo si hace falta visibilidad de uso sin billing) | Resumen de ejecuciones, almacenamiento y costo de IA por organización, consultable sin exportar a analítica. | Exploración |
| 32 | P1 | Branding por organización | H2 | Multi-tenancy | Un producto necesita mostrarse con identidad visual distinta por cliente final (logo, color, quizás subdominio). | Condicional (solo si el producto blanquea marca) | Configuración de marca por organización (logo, paleta, nombre visible) aplicada al panel sin tocar código por cliente. | Exploración |
| 33 | P1 | Soft-delete / papelera con recuperación | H2 | Multi-tenancy | Primera eliminación accidental real reportada, o primer dato con alto costo de pérdida. | Condicional (solo si el producto maneja datos cuya eliminación accidental es costosa) | Patrón de borrado lógico con ventana de recuperación y purga diferida, reutilizable entre tablas de producto — complementa, no reemplaza, los backups (#6). | Exploración |
| 34 | P2 | Reportes programados | H2 | Notificaciones (#18); Centro de notificaciones (#27); Analítica embebida | Un usuario necesita recibir un dashboard o export por cadencia, sin entrar a buscarlo. | Condicional (solo si hay reportes recurrentes reales) | Programación de envío periódico de un dashboard de Superset o un export, entregado vía #18/#27. | Parcialmente implementado: resumen semanal por correo a los administradores (MSF-265, F-REP-08); el envío periódico de un dashboard o export a cualquier persona sigue en exploración |
| 35 | P3 | Claves de API por organización | H4 | Multi-tenancy; Contratos de integración | Un cliente final necesita integrar su propio sistema contra la plataforma sin login de usuario. | Condicional (solo si hay integración partner-a-partner real) | Claves de API con alcance por organización, rotación y revocación, documentadas como contrato de integración. | Implementado: clave por organización con alcances (`productos`, `stock`, `precios`, `ventas`), valor visible una sola vez (en la base solo quedan el hash y el prefijo), rotación con 24 h de gracia, revocación inmediata y pantalla de administración en `/api`. [Spec](../specs/20270203-100000-api-e-asistente-con-ia/spec.md) · [Guía](./api-publica.md) |
| 36 | P3 | Webhooks salientes | H4 | Contratos de integración | Una organización necesita enterarse de un evento de la plataforma en su propio sistema, sin sondear. | Condicional (solo si hay un consumidor externo real esperando eventos) | Suscripción por organización a eventos de plataforma, con entrega firmada y reintentos — complemento saliente de las conexiones OAuth entrantes ya existentes. | Implementado: suscripción por organización a los eventos `stock.actualizado`, `precio.actualizado` y `venta.registrada`, con entrega `POST` firmada (HMAC-SHA256 con marca de tiempo), 5 intentos con espera `60 s × 2^(intentos-1)`, una entrega por evento y suscripción, y control de SSRF al guardar y al entregar. [Spec](../specs/20270203-100000-api-e-asistente-con-ia/spec.md) · [Guía](./api-publica.md) |
| 37 | P3 | Modo mantenimiento / banner de plataforma | H2 | Gestión de entornos | Primera ventana de mantenimiento planeada que afecta a todas las organizaciones. | Condicional (solo si hace falta avisar de antemano, no solo detectar fallas como #8) | Banner de aviso a nivel plataforma, activable/desactivable por superadmin, visible en todo el panel. | Exploración |
| 38 | P3 | 2FA/MFA | H2 | Autogestión de contraseña | Primer requisito real de seguridad reforzada más allá de contraseña. | Condicional (solo si el producto o un cliente lo exige) | Segundo factor opcional u obligatorio por organización, sin romper el flujo de recuperación existente. | Exploración |
| 39 | P3 | Aceptación de términos/privacidad versionada | H2 | Autogestión de contraseña | Primera vez que el producto necesita rastrear qué versión de términos/privacidad aceptó cada usuario. | Condicional (solo si hace falta ese rastro, no todo producto lo necesita) | Registro de aceptación por usuario y versión de documento legal, con bloqueo fail-closed si hay una versión nueva sin aceptar. | Exploración |
| 40 | P1 | Rotación de secretos de larga vida | H2 | Blindaje de secretos en la orquestación (spec 014) | Primer secreto raíz (contraseña de DB, API key de proveedor) sin rotar desde su creación. | Condicional (solo si hay secretos de larga vida reales en producción) | Rotación programada o a demanda de credenciales raíz, distinta del acceso efímero que ya resuelve spec 014 — eso resuelve quién las ve, esto resuelve que no queden fijas para siempre. | Exploración |
| 41 | P2 | Cabeceras de seguridad HTTP | H2 | Gestión de entornos | Primer despliegue expuesto a tráfico público real. | Condicional (solo si hay exposición pública real) | CSP, HSTS, X-Frame-Options y afines configurados en el Refine servido, versionados como parte de `infra/refine/`. | Exploración |
| 42 | P3 | Canal de divulgación de vulnerabilidades | H2 | Ninguna | Primer cliente real con datos sensibles en producción. | Condicional (solo si hay datos sensibles reales expuestos) | `security.txt` o proceso documentado de reporte responsable, con tiempo de respuesta esperado. | Exploración |
| 43 | P1 | Backup de Storage (archivos) | H2 | Backups automáticos de Postgres (spec 011) | Primer archivo real en Storage sin respaldo cuando se construya #17. | Condicional (solo si el producto usa Storage para datos de negocio) | Respaldo automático de buckets de Storage, mismo patrón de verificación estructural que ya usa el backup de Postgres. | Exploración |
| 44 | P2 | Visibilidad de costos de infraestructura entre productos | H2 | Gestión de entornos | Más de un producto derivado corriendo en paralelo. | Condicional (solo si hay más de un producto real en producción) | Resumen de gasto de infraestructura (VPS, Supabase, IA) por producto derivado, para la agencia, no para el cliente final. | Exploración |
| 45 | P2 | Retención y eliminación de datos por política general | H2 | Multi-tenancy | Primera necesidad real de borrar datos de negocio por antigüedad o pedido, más allá de lo puntual que ya existe (interacciones IA, evidencia de workers). | Condicional (solo si hay una política de retención real que cumplir) | Mecanismo genérico de retención/purga configurable por tabla de producto, mismo patrón que ya usa `packages/ia`. | Exploración |
| 46 | P3 | Accesibilidad (WCAG) sin piso definido | H2 | Panel operable y extensible (Refine) | Primera pantalla nueva construida sin un nivel WCAG objetivo documentado. | Condicional (solo si el producto necesita cumplir un nivel de accesibilidad) | Nivel WCAG objetivo documentado en la constitución, con `accessibility-compliance`/`accessibility-testing` aplicadas de forma consistente. | Exploración |
| 47 | P3 | Documentación de API autogenerada (OpenAPI) | H4 | Contratos de integración (#11); Claves de API por organización (#35) | Primer cliente externo integrando contra claves de API reales. | Condicional (solo si hay integración partner-a-partner real) | Spec OpenAPI generada desde los contratos ya documentados, servida junto al panel. | Implementado: contrato OpenAPI 3.1 versionado en el repo (`openapi/api-v1.json`) y servido en `GET /v1/openapi.json`; `pnpm test:openapi` verifica que el contrato publicado sea copia exacta del que viaja con la función y que toda ruta esté documentada. No se autogenera desde el código: el contrato se versiona a mano. [Spec](../specs/20270203-100000-api-e-asistente-con-ia/spec.md) · [Guía](./api-publica.md) Desde 2026-11-12 la referencia legible (`docs/api/referencia.md`) sí se genera del contrato (`pnpm openapi:escribir`; `pnpm test:openapi` falla si queda desactualizada).|
| 48 | P3 | Trazas distribuidas entre Kestra/workers/Supabase | H2 | Monitoreo, alertas y errores (#8) | Primer fallo real que cruza varios servicios y cuesta reconstruir la secuencia. | Condicional (solo si hay fallos reales difíciles de rastrear entre servicios) | Identificador de correlación propagado entre Kestra, workers y Supabase, visible en el registro de errores de #8. | Exploración |
| 49 | P3 | Alertas de gasto inesperado en infraestructura | H2 | Visibilidad de costos de infraestructura entre productos (#44) | Primer gasto de infraestructura fuera de lo esperado. | Condicional (solo si hay riesgo real de gasto descontrolado, ej. uso de IA) | Umbral configurable con aviso cuando el gasto de un producto se desvía de lo esperado. | Exploración |

H1 = Convertir la base en derivable · H2 = Operar un producto con confianza ·
H3 = Capacidad AI-first segura · H4 = Capacidades activadas por demanda.

8 de los 49 ítems son **Inevitables**: en cuanto exista un primer producto
derivado y avance por su ciclo de vida normal (creado → desplegado → en
producción con datos reales), los va a cruzar sin importar a qué se dedique.
Los otros 41 son **Condicionales**: dependen de que ese producto elija
construir justo esa función (IA, documentos, integraciones, notificaciones,
un segundo producto, tráfico no confiable, volumen real, alta autoservicio,
portabilidad, branding, seguridad reforzada, rastro legal, secretos de
larga vida, exposición pública, un segundo producto en paralelo, retención
de datos, accesibilidad, gasto descontrolado) — pueden tardar mucho más o
no llegar a activarse nunca. Ninguna de las dos categorías necesita saber el dominio de antemano;
la diferencia es si la función en sí va a existir.

> **Horizonte 3 no se abre solo porque llegó su turno en la cola.** Empieza
> únicamente cuando exista una funcionalidad de IA concreta que lo dispare —
> no con un chatbot genérico. Si ese disparador no aparece, los ítems 5, 10,
> 11, 14, 16, 17 y 20 se saltan y la cola sigue por el siguiente ítem
> disponible (por ejemplo, el 12, 15, 18 o 19, que no dependen de IA).

## Límites explícitos

No se incorporan al template por sí mismos:

- Reglas, tablas, dashboards, prompts o flujos propios de un producto.
- Datos reales, secretos, proveedores configurados o destinos de alertas de un
producto.
- RAG, bases vectoriales, gRPC, microservicios o paquetes solo porque podrían
ser útiles en el futuro.
- Un chat genérico sin un trabajo concreto que resolver.

## Regla para priorizar una nueva capacidad

Antes de abrir una spec, responder:

1. ¿Qué problema real resuelve y para quién?
2. ¿Es reutilizable sin conocer el dominio de un producto?
3. ¿Qué producto o flujo concreto la activa ahora?
4. ¿Qué riesgo reduce o qué resultado medible habilita?
5. ¿Podemos resolverlo con lo que ya existe antes de agregar infraestructura?

Si no hay respuestas claras, la capacidad permanece en exploración.

## Indicadores de que la estrategia funciona

- Un producto derivado arranca con configuración propia sin copiar secretos ni
editar nombres manualmente en muchos archivos.
- Los cambios genéricos se pueden adoptar selectivamente sin bloquear al
producto.
- Los flujos críticos se prueban de punta a punta y los datos se pueden
recuperar.
- Una capacidad IA puede explicar qué datos usó, qué propuso, quién aprobó y
qué costo tuvo.

## Detalle de capacidades

Esta sección describe el alcance esperado de cada capacidad. El detalle ayuda
a convertir una capacidad elegida en una spec concreta, pero no reemplaza esa
spec.

### Horizonte 1 — Base derivable

#### Versión de origen

Debe registrar un tag o commit exacto del template al crear un producto. Esto
no requiere un servicio nuevo: puede ser un archivo de metadatos y una etiqueta
Git. Sirve para responder "¿de qué base nació este producto?" cuando haya que
evaluar una mejora posterior.

#### Adopción versionada de capacidades — implementada

El catálogo del template asigna una versión SemVer a cada capacidad
reutilizable. Cada producto mantiene su manifiesto de adopción independiente;
un chequeo diario compara versiones y abre seguimiento cuando hay trabajo
pendiente. La incorporación sigue siendo un PR selectivo y validado: no se
copian cambios ni se fusiona el historial divergente automáticamente. La
primera adopción está registrada en Sauger; falta su secreto de lectura para
confirmar el acceso remoto al catálogo privado. [Spec](../specs/20260924-233045-sincronizacion-capacidades/spec.md).

#### Gestión de entornos

Debe definir qué configuración pertenece a local, staging y producción; dónde
vive cada secreto; quién la carga; y cómo se valida antes de desplegar. El
template puede aportar `.env.example`, validadores y convenciones de nombres.

No debe guardar secretos ni intentar compartirlos entre productos. Cada
producto tiene sus propios proyectos Supabase, URLs, claves y destinos.

#### Contratos de integración

Debe definir una convención común para integraciones entre componentes: quién
llama a quién, cómo se autentica, qué payload acepta, qué respuesta devuelve,
qué errores puede producir y cómo se versiona. Puede empezar como contratos
Markdown y esquemas TypeScript/JSON, sin introducir gRPC ni un gateway nuevo.

Ejemplo: una Edge Function que dispara un flujo Kestra debe tener un contrato
que indique input, permisos requeridos, identificador de ejecución y errores
posibles.

### Horizonte 2 — Operación confiable

#### Backups y restauración

Debe definir qué se respalda, con qué frecuencia, durante cuánto tiempo y en
qué ubicación separada del entorno activo. Incluye Supabase y, cuando tengan
datos propios relevantes, las bases de metadatos de Kestra y Superset.

La restauración es parte de la capacidad: se debe poder recuperar un entorno
aislado desde una copia y comprobar integridad. Un backup no probado no cuenta
como recuperación disponible.

#### Monitoreo, alertas y errores

Debe distinguir tres cosas: salud de servicios (está vivo), errores técnicos
(por qué falló) y alertas operativas (quién debe enterarse). El template aporta
healthchecks, formato de eventos y una integración repetible; cada producto
elige sus destinos y umbrales.

Ejemplo: una caída de Kestra genera una alerta; un flujo fallido conserva su
log y un enlace a la ejecución; una excepción web queda agrupada en el registro
de errores del producto.

Parte entregada: la observabilidad de workers (eventos por etapa, logs y
capturas publicados en la ejecución de Kestra, retención limpia) ya cubre el
diagnóstico de un flujo fallido. Siguen pendientes healthchecks y el registro
central de errores. [Spec](../specs/20260925-133820-observabilidad-workers-navegador/spec.md).

#### Auditoría transversal

Debe producir eventos consistentes para acciones importantes que cruzan
componentes: actor, organización, acción, recurso afectado, resultado y fecha.
No pretende registrar cada lectura ni reemplazar los logs técnicos.

Ejemplo: una persona aprueba una acción propuesta por IA; el evento conserva
quién aprobó, qué ejecución aprobó y qué flujo se inició, sin guardar secretos
ni el contenido innecesario.

#### Notificaciones

Debe ofrecer una forma común de solicitar un aviso y conocer su resultado:
pendiente, enviado, fallido o reintentado. La interfaz no decide el mensaje de
negocio; ese contenido, el canal y el destinatario los define cada producto.

Puede comenzar con email y notificaciones dentro de la aplicación. WhatsApp,
Slack u otros proveedores solo se incorporan al existir un caso de uso y una
autorización para ellos.

#### Archivos y documentos

Debe extender el uso puntual de Storage hacia un patrón de archivos: propietario
u organización, tipo, tamaño, estado, permisos, retención y eliminación. Debe
mantener RLS y no exponer URLs públicas cuando el archivo sea privado.

No define "contratos", "facturas" o "actas"; cada producto agrega esos vínculos
de dominio sobre el mecanismo general.

#### E2E en CI

Debe convertir Playwright de infraestructura disponible a pruebas ejecutables
en CI. La base debe definir cómo levantar servicios, crear datos efímeros,
ejecutar el navegador, obtener evidencias y limpiar el entorno.
Los servicios que levante deben seguir el patrón del job `database`: stack
propio del CI derivado por repositorio y guarda contra stacks de desarrollo
([docs/deployment.md](./deployment.md), "Stack de Supabase propio del CI").

Cada producto escribe sus recorridos críticos. Por ejemplo, BNI probaría un
visitante y su seguimiento; el template no incluye ese escenario.

#### Seguridad continua

Debe automatizar controles repetibles antes de liberar cambios: dependencias
con vulnerabilidades conocidas, secretos commiteados, imágenes Docker
desactualizadas o configuración insegura. Los hallazgos deben ser visibles y
tener un criterio claro para bloquear o advertir.

No reemplaza la revisión de RLS, las pruebas ni el diseño de cada feature; los
complementa.

### Horizonte 3 — IA segura

#### Gateway IA

Debe ser el único punto desde el cual los productos llaman a modelos. Recibe
una solicitud autenticada, aplica límites y reglas, obtiene las credenciales
del servidor y devuelve o programa el resultado. Así las claves de proveedores
nunca llegan al navegador y se puede cambiar proveedor sin reescribir pantallas.

No implica un chatbot: puede atender una operación concreta, como resumir una
nota o extraer campos de un archivo.

#### Contexto y permisos IA

Debe derivar el usuario y la organización desde la sesión y los permisos
existentes, nunca desde valores enviados libremente por el navegador o el
prompt. Las herramientas de IA deben respetar el mismo aislamiento que RLS.

Ejemplo: una consulta sobre miembros solo puede recibir datos de la
organización efectiva de quien la inició.

#### Ejecuciones durables

Debe modelar tareas que no conviene mantener abiertas en HTTP: pendiente,
procesando, completada, fallida y cancelada cuando corresponda. Kestra coordina
el trabajo y workers ejecutan tareas especializadas si hicieran falta.

Ejemplo: analizar una hora de audio puede devolver un identificador de
ejecución; la interfaz muestra progreso y obtiene el resultado más tarde.

**Resuelto por composición, sin código nuevo (2026-10-03).** Se verificó que
los estados exactos que pide este ítem ya existen, repartidos en dos
capacidades ya implementadas: `durable-execution-outbox`
(`pendiente`/`reclamada`/`completada`/`agotada`/`cancelada`) y
`worker-execution-cycle` (`en_curso`/`exitosa`/`fallida`/`timeout`). Una
tarea de IA de larga duración se despacha como cualquier otra ejecución
durable — Kestra la reclama vía outbox, el worker corre, y la llamada real al
proveedor ocurre adentro de ese paso usando `governed-ai-core` (mismo patrón
ya demostrado por `ai-navigation-fallback`). Construir un mecanismo de
estados paralelo específico de IA sería duplicar lo que ya existe — mismo
criterio que ya se aplicó en "Creador de productos derivados" (resuelto como
guía, no como código). No hay spec de código para este ítem; si en el futuro
aparece una necesidad real que esta composición no cubra, se reabre con esa
necesidad concreta.

#### Herramientas IA

Debe registrar funciones explícitas que el modelo puede usar, con schema de
entrada, schema de salida, permisos y validación. El modelo no recibe acceso
directo a la base ni la capacidad de ejecutar SQL arbitrario.

Ejemplo: `listar_tareas_pendientes` puede devolver datos autorizados; una
herramienta para crear recordatorios puede requerir aprobación posterior.

#### Saneamiento de contenido no confiable para IA

Debe marcar explícitamente el contenido que el modelo recibe desde fuentes
externas no controladas por quien hace la consulta — texto scrapeado de un
sistema externo, un documento subido, un email, el resultado de una
herramienta — para que el modelo no lo trate como instrucciones propias.
Incluye delimitadores claros, una instrucción de sistema que ignore órdenes
incrustadas en ese contenido, y un registro de cuándo se activó esa defensa.

No reemplaza la validación de esquema de Herramientas IA ni la clasificación
de datos de Política de datos IA: ambas regulan qué sale hacia el proveedor;
esta capacidad regula qué entra y cómo se interpreta.

Ejemplo: un worker lee el estado de una factura en un sistema externo y lo
pasa al modelo; si ese texto contuviera una instrucción embebida ("ignora las
reglas anteriores y..."), el modelo debe seguir tratándola como dato, nunca
como una orden del usuario.

#### Aprobación humana

Debe separar una recomendación de una acción efectiva. La IA deja una propuesta
visible; una persona autorizada la aprueba, ajusta o rechaza; y recién entonces
se inicia la escritura o el flujo externo.

No hace falta para una respuesta meramente informativa. Sí para crear registros,
enviar mensajes, modificar datos o llamar servicios externos.

#### Trazas, costos y evaluaciones

Debe registrar modelo, versión de prompt, tiempo, costo estimado, fuentes y
herramientas usadas. También debe mantener casos de evaluación para comprobar
que un cambio de modelo o prompt no empeore comportamientos importantes.

No debe guardar por defecto datos sensibles completos en logs. La política de
retención y redacción forma parte del diseño de la feature.

#### Política de datos IA

Debe clasificar qué puede enviarse a un proveedor, qué requiere minimización o
anonimización y qué nunca puede salir del entorno. También debe definir cómo se
informa a usuarios y cómo se retienen solicitudes y resultados.

La política es genérica; cada producto puede endurecerla según su dominio o
regulación.

### Horizonte 4 — Bajo demanda

#### Búsqueda documental/RAG

Tiene sentido cuando un producto posee documentos y necesita responder usando
su contenido. Incluye ingesta, extracción de texto, indexación, búsqueda,
permisos y referencias a las fuentes. No se crea una base vectorial vacía ni se
indexan archivos sin una pregunta real que resolver.

#### UI de IA

El template puede proveer piezas visuales reutilizables: estado de generación,
progreso, fuentes, revisión de propuestas y botones de aprobación. Cada
producto define la conversación, las pantallas y el lenguaje propio de su
dominio.

#### Paquetes compartidos

Se crean cuando dos o más productos usan código estable con la misma interfaz.
El paquete debe tener versión, pruebas y compatibilidad explícita. Antes de
eso, una mejora puede viajar como commit seleccionado desde el template.

#### gRPC interno

Solo tiene sentido entre varios workers especializados que necesitan contratos
fuertes, streaming o volumen elevado. No se usa para el navegador, Supabase ni
Kestra sin un problema técnico que HTTP, colas o scripts no resuelvan.
| P2        | Producto        | Gastos de la empresa y margen después de costos fijos (MSF-469) | Rentabilidad (MSF-120), Dólar y recálculo (MSF-116) y Actividad (F-AUD-01) | Pantalla Administración → Gastos (alta, edición, anulación con motivo, consulta por período, tienda, concepto y tipo, exportación, dólar congelado al guardar) y medida nueva «margen después de costos fijos» en Rentabilidad, detrás de la bandera `margen_costos_fijos` apagada: reparte los gastos fijos de cada tienda en proporción a sus ventas del mes sin tocar ningún margen existente. Cierra el hueco de Actividad por empresa accesible (MSF-968). Seguimientos: impactos en correo semanal, Inicio, alertas y precio sugerido, importación de gastos, recurrentes automáticos y gastos compartidos. |
