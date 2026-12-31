# Feature Specification: Tienda · Estadísticas

**Épica**: MSF-1096 · **Spec**: `estadisticas-de-la-tienda` · **Prioridad**: P1 · **Pedido por**: Cliente (WhatsApp del 22/12; aprobada por Nicolás el 30-dic)
**Historias**: F-REP-09 (MSF-1097) · F-TDA-32 (MSF-1098) · F-REP-10 (MSF-1099) · F-REP-11 (MSF-1100) — todas en alcance.
**Alcance de entrega**: `refine`, `supabase` y `matomo` (producto nuevo de infraestructura; ver D13). Sin `kestra`, `superset` ni `workers`.
**Fuentes**: ticket MSF-1096, `design/GUIA-pedidos-cliente.md`, código de la tienda (`MedicionTienda`, `analiticaTienda`, `listaPedido`). Decisiones y alternativas en `decisiones.md` (D1–D13). Esta spec **traduce**; no agrega alcance. No lleva prototipo: se incrustan los informes de Matomo tal como vienen.
**Dependencia blanda**: los pasos del pedido son los de MSF-1083 (sin spec todavía; ver S2). No bloquea: se parte del flujo vigente.

## Objetivo

Al terminar, cada comercio ve en Reportes → «Estadísticas de la tienda» cómo se mueven los visitantes de **su** tienda: navegación, productos y carritos abandonados, medidos con Matomo (código abierto, en nuestro servidor).

## Qué ya existe (verificado en el código)

- **Medición con consentimiento ya resuelta para GA4/Meta**: `MedicionTienda` (`apps/web/src/pages/tienda-publica/layout/MedicionTienda.tsx`) carga scripts solo si `consentimientoCookies` es «aceptadas»; `lib/analiticaTienda.ts` registra visita y 4 eventos (`vista_producto`, `busqueda`, `clic_whatsapp`, `envio_contacto`) sin datos del visitante. Matomo se suma ahí; GA queda como está.
- **Ids por tienda**: `dominio.tienda_analitica` (PK `empresa_id`, `ga4_id`, `meta_pixel_id`; migración `20270212200002`) y `publico.analitica_por_dominio(host)` (anon, lista blanca, `null` si host desconocido o empresa desactivada). Una tienda por empresa (`dominio.tiendas`, `tiendas_empresa_uk`).
- **Carrito**: «Mi lista» vive en el navegador (`lib/listaPedido.ts`, solo `productoId` y `cantidad`; sin servidor). El pedido se envía por `FormularioPedido` → `ConfirmacionPedido`. No hay carrito en el servidor: por eso los carritos abandonados solo pueden salir de la medición.
- **Incrustar reportes**: `emitir-acceso-reporte` + `ReporteEmbebido.tsx` (Superset, token de invitado corto, autorización por RPC como la persona) y la galería `reportes/Tableros.tsx`. Es el patrón a imitar; Matomo no usa Superset.
- **No existe**: ninguna referencia a Matomo (`grep` en repo: solo `design/GUIA-pedidos-cliente.md`), ni `infra/matomo/`, ni pantalla «Estadísticas».
- **Estado de las historias**: las cuatro **por hacer**.

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.tienda_analitica` | alterada | Columna `matomo_site_id` (entero, único, nulable) |
| `dominio.tiendas` | existente | Una tienda por empresa; da el dominio que se mide |
| `dominio.empresas` | existente | Empresa dueña de la tienda y de su sitio Matomo |
| `public.organizaciones` | existente | Organización dueña de todo |

```mermaid
erDiagram
  organizaciones ||--o{ empresas : "tiene"
  empresas ||--o| tiendas : "una tienda"
  empresas ||--o| tienda_analitica : "ids de medición"
  tienda_analitica {
    uuid empresa_id
    uuid organizacion_id
    text ga4_id
    text meta_pixel_id
    integer matomo_site_id "nueva: sitio de Matomo de la tienda, único, nulo = sin medición"
  }
```

**Esquema (Principio VII, re-verificado):** es un dato de la tienda de una empresa → junto a sus ids de medición, en `dominio`; no hay tablas nuevas. Matomo guarda sus propios datos en su MariaDB (producto aparte, no en Supabase). **Reversión:** la columna es aditiva y nulable; para deshacer basta `drop column` en una migración posterior (no se destruye en el mismo PR). La tabla ya figura en la exportación total (`organizacion_id`); la columna nueva no cambia el conjunto (T4/T6 sin efecto).

## User Scenarios & Testing

### Historia 1 — Instalar y probar Matomo (F-REP-09, P1)

Como dueño de la plataforma quiero Matomo instalado y probado, para decidir con datos si cumple lo que pidió el cliente antes de construir sobre él.

1. **Levantar.** `pnpm dev:matomo` levanta Matomo con su base y el archivado programado; el sitio de prueba registra una visita enviada a `matomo.php`.
2. **Solo yo entro.** Matomo no tiene registro abierto ni usuarios de comercios; el único usuario con contraseña es el superusuario del dueño. La clave sale de variables de entorno (no de Git).
3. **Solo gratuito.** La lista de plugins activos es la del núcleo; un test falla si aparece uno del Marketplace pago.
4. **Informe de viabilidad.** Con datos sintéticos (≥ 3 sitios, ≥ 10.000 acciones) queda por escrito en `docs/estadisticas-tienda.md`: (a) si el registro de visitas lista cada carrito abandonado con sus productos y su último paso, (b) si páginas de entrada/salida y Transiciones responden «dónde frenan», (c) consumo de CPU/RAM/disco por 10.000 acciones y por mes proyectado, (d) si se puede emitir una credencial de solo lectura de un sitio con vencimiento corto. **Resultado (a)/(b)/(d) negativo → se activa el plan B de `plan.md` y se avisa al dueño.** Es la puerta de las demás historias.

### Historia 2 — Medir todas las acciones de la tienda (F-TDA-32, P1)

Como comercio quiero que se mida todo lo que hacen los visitantes de mi tienda, para que las estadísticas reflejen el comportamiento real.

1. **Inventario.** Existe un catálogo cerrado `ACCIONES_MEDIDAS` con cada ruta y acción de la tienda (home, catálogo y filtros, categoría, ficha, galería y ampliación, compartir, relacionados, buscador, contacto, WhatsApp, newsletter, opiniones, ingreso/cuenta/historial/favoritos, «Mi lista» —agregar, cambiar cantidad, quitar, vaciar—, presupuesto y pedido por paso, páginas de contenido/legales, 404) y su evento de Matomo o el motivo de «sin medición».
2. **Con consentimiento.** Sin aceptar cookies no se descarga nada de Matomo ni sale ningún pedido a su dominio; aceptar con la página abierta empieza a medir; revocar lo apaga y borra sus cookies.
3. **Sin datos personales.** Ningún evento lleva el texto buscado, el contenido de formularios, correo, teléfono ni nombre. La IP se anonimiza y «No rastrear» se respeta.
4. **Una tienda, un sitio.** Cada tienda envía solo a su `matomo_site_id`; sin id (nulo) la tienda no mide y no avisa nada al visitante.
5. **Función nueva = medición nueva.** Un test falla si aparece una ruta o acción de la tienda fuera del catálogo; la regla queda en la constitución (Principio X).
6. **Sin romper la tienda.** Un fallo de carga de Matomo (bloqueador de anuncios, caída) no afecta la navegación ni se muestra.

### Historia 3 — Sección Estadísticas en el panel (F-REP-10, P1)

Como persona con acceso a Reportes quiero ver las estadísticas de mi tienda dentro del panel, para no entrar a otra herramienta.

1. **Entrada.** Reportes → «Estadísticas de la tienda» (menú, ruta propia, carga diferida) con tres pestañas: **Navegación** (visitas, recorridos, páginas más vistas, entradas y salidas, Transiciones), **Productos** (más vistos, tendencia en el tiempo, demanda por categoría) y **Carritos abandonados** (Historia 4).
2. **Período.** Selector de período (Hoy, 7 días, 30 días, rango) que gobierna las tres pestañas.
3. **Aislamiento.** Solo se ve la tienda de la empresa activa; un identificador de otra tienda o de otra organización no se puede pedir (mismo error que «no existe»).
4. **Permisos.** Sin lectura de `reportes` o sin empresa accesible: «Acceso restringido» y el servidor no emite acceso; se ve la pestaña, no la herramienta ajena.
5. **Estados.** Cargando, sin medición todavía (tienda sin `matomo_site_id`: «Todavía no se mide esta tienda»), sin datos en el período, error con «Reintentar» y servicio no disponible (503, como Tableros).
6. **Solo estadísticas.** El panel no ofrece menús, configuración ni exportación de Matomo; no se puede navegar fuera del informe incrustado.
7. **Aviso de alcance.** Una línea explica que se cuentan las visitas que aceptaron las cookies.

### Historia 4 — Carritos abandonados (F-REP-11, P1)

Como comercio quiero ver qué carritos quedaron abiertos, qué productos tenían y en qué paso se cortaron, para saber dónde se pierde el pedido.

1. **Lista uno por uno.** La pestaña lista cada carrito abandonado del período: fecha y hora del último movimiento, productos con cantidades, valor de lista y **último paso alcanzado** (nombre del catálogo de pasos).
2. **Definición.** Carrito abandonado = la lista tuvo al menos un producto y no se confirmó un pedido en esa visita; un pedido confirmado nunca figura como abandonado.
3. **Resumen.** Sobre la lista: cantidad de carritos abandonados, valor total en lista y pedidos confirmados del período.
4. **Sin identidad.** Cada fila es anónima (no hay cliente, correo ni IP visibles); ver S1.
5. **Pasos.** Los pasos son los del pedido (S2); un paso no reconocido se muestra «Otro paso» sin romper la lista.
6. **Carga por tandas** (regla del repo) si la lista se dibuja en el panel (plan B); en el plan A rige el registro de visitas de Matomo.

## Requirements

- **FR-EST-01** `infra/matomo/compose.yaml` (producto aislado, comandos `dev:matomo` y variantes `vps`/`estricto` como Superset), con archivado por cron y sin archivado desde el navegador; secretos solo en `.env.example` (sin valores).
- **FR-EST-02** Solo el superusuario entra a la interfaz de Matomo; sin registro; las credenciales de lectura por tienda no tienen contraseña utilizable.
- **FR-EST-03** Solo núcleo gratuito; test de lista de plugins.
- **FR-EST-04** `dominio.tienda_analitica.matomo_site_id` (entero, único, nulable). El alta del sitio en Matomo y la escritura del id las hace solo `service_role` (RPC/función de servidor con chequeo de permiso); `anon` no puede escribirlo y `guardar_analitica_tienda` no lo pisa.
- **FR-EST-05** `publico.analitica_por_dominio` devuelve además `matomo_site_id` (lista blanca; `null` idéntico para host desconocido o desactivada) y la URL de Matomo viene de configuración pública del front.
- **FR-EST-06** `lib/matomoTienda.ts` carga el tracker solo con consentimiento y expone `registrarAccionTienda` sobre `ACCIONES_MEDIDAS`; los eventos existentes de GA4/Meta se mantienen.
- **FR-EST-07** El catálogo de pasos del pedido `PASOS_PEDIDO` es único y compartido por la medición y por la pantalla.
- **FR-EST-08** Edge Function `emitir-acceso-estadisticas`: valida el JWT, resuelve la empresa activa y el sitio **por RPC como la persona** (sección `reportes` + empresa accesible), emite una credencial de solo lectura de ese sitio con vencimiento ≤ 15 min y responde 403/404 indistinguibles para lo ajeno y 503 `estadisticas_no_disponible` si Matomo falla. Nunca registra tokens.
- **FR-EST-09** Pantalla «Estadísticas de la tienda» con pestañas, período y estados (Historia 3); el navegador no recibe credenciales de más de un sitio ni la del superusuario.
- **FR-EST-10** Pestaña «Carritos abandonados» según Historia 4 (plan A: registro de visitas segmentado; plan B: tabla propia desde la API de Matomo, ver `plan.md`).
- **FR-EST-11** Privacidad: IP anonimizada, «No rastrear», registros crudos 180 días (S3), sin `userId` (S1).
- **FR-EST-12** Documentación: `docs/estadisticas-tienda.md`, manual y ayuda en el panel, capturas (`pnpm docs:capturas`), entrada en `manualPorDestino.ts`, fila del roadmap.

## Criterios de aceptación

| ID | Criterio | Historia |
|---|---|---|
| SC-EST-01 | `pnpm dev:matomo` levanta y una visita sintética aparece en el informe | H1 |
| SC-EST-02 | Sin superusuario no hay acceso a la interfaz; no hay registro ni usuarios de comercios | H1 |
| SC-EST-03 | Test de plugins: ninguno fuera del núcleo gratuito | H1 |
| SC-EST-04 | `docs/estadisticas-tienda.md` trae (a)–(d) con cifras y la decisión plan A/B | H1 |
| SC-EST-05 | Sin consentimiento: 0 pedidos de red al dominio de Matomo; con consentimiento, carga y visita; revocar apaga y borra cookies | H2 |
| SC-EST-06 | Guardián: cada ruta/acción de la tienda está en `ACCIONES_MEDIDAS` o con motivo; agregar una sin catálogo rompe el test | H2 |
| SC-EST-07 | Ningún evento contiene texto buscado, correo, teléfono ni nombre (test sobre cada payload) | H2 |
| SC-EST-08 | Dos tiendas de seed envían a su propio sitio; id nulo = sin medición | H2 |
| SC-EST-09 | Función con persona de otra organización o empresa no accesible: respuesta idéntica a «no existe», sin credencial | H3 |
| SC-EST-10 | Sin `reportes` o sin empresa: «Acceso restringido», sin pedir acceso | H3 |
| SC-EST-11 | Estados: cargando, sin medición, sin datos, error con reintentar, 503 | H3 |
| SC-EST-12 | La credencial vence ≤ 15 min y solo lee su sitio (prueba contra Matomo: otro sitio → rechazo) | H3 |
| SC-EST-13 | Cambiar de empresa recarga el informe de la nueva tienda y no deja datos de la anterior | H3 |
| SC-EST-14 | Un carrito con 2 productos que se cortó en «datos» aparece con sus productos y ese paso; uno confirmado no aparece | H4 |
| SC-EST-15 | Resumen coincide con la lista en el mismo período | H4 |
| SC-EST-16 | E2E: visitar, agregar a la lista, cortar y ver el carrito en el panel | H4 |

## Empresa activa (Principio VIII)

- **Una empresa:** el informe es el de su tienda. **«Todas mis empresas»:** se muestra «Elegí una tienda» con `FiltroEmpresa` (solo empresas con tienda, sin «Todas las tiendas»; D9) y no se pide acceso hasta elegir.
- **Cambio de empresa:** se invalida el acceso emitido y todas las consultas, se vuelve a pedir la credencial de la nueva tienda, se reinicia la pestaña a Navegación con el mismo período, y el iframe anterior se desmonta antes de mostrar el nuevo. Nunca se muestra una tienda con el nombre de otra.
- No hay diálogos de escritura en esta pantalla.

## Matriz pantalla↔criterios

No hay `.dc.html` (el ticket: «No lleva prototipo»); `pnpm prototipo:inventario` no aplica. Los ítems salen del pedido.

| Ítem | Dueño | Nota |
|---|---|---|
| Entrada de menú Reportes → «Estadísticas de la tienda» y título | SC-EST-10 | Mismo patrón que Tableros |
| Pestañas Navegación / Productos / Carritos abandonados | SC-EST-14, 15 | Informes de Matomo tal como vienen; sin inventar gráficos |
| Selector de período | SC-EST-13 | Gobierna las tres pestañas |
| Selector de tienda (`FiltroEmpresa`) | SC-EST-13 | Solo con «Todas mis empresas» |
| Estados (cargando, sin medición, sin datos, error, 503) | SC-EST-11 | |
| Aviso de cookies aceptadas | H3-7 | Texto fijo |
| Lista de carritos: fecha, productos, valor, último paso | SC-EST-14 | Sin cliente, correo ni IP |
| **Empresa activa** | SC-EST-13 | Test que cambia de empresa; «Todas mis empresas» pide elegir una |
| Menús, configuración y exportación de Matomo | **Fuera de alcance** | No se ofrecen (H3-6) |

## Supuestos a confirmar y pendientes del dueño

- **S1** No identificar al cliente con cuenta (ni número de cliente) en esta épica; el ticket lo deja sin decidir. Recomendación: no, hasta resolver el aviso legal.
- **S2** Pasos del pedido = flujo vigente (lista → datos → confirmación) hasta que MSF-1083 los defina; ajustar es tocar `PASOS_PEDIDO`.
- **S3** Retención de registros crudos 180 días y reportes sin vencimiento.
- **P1** (dueño) Si el consentimiento de cookies alcanza para Matomo con el texto vigente del aviso de cookies; si no, se actualiza el texto legal (tarea de H2 lo deja listo).
- **P2** (dueño) Si «Google Analytics en paralelo» se mantiene o se retira al estar Matomo; esta épica no lo toca.

## Fuera de alcance

Embudos, mapas de calor, grabaciones y roll-up de varias tiendas (planes pagos); identificar clientes; exportar desde el panel; tableros de Superset con datos de Matomo; servidor de carrito.
