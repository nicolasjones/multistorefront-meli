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
2. **Solo yo entro.** Matomo no tiene registro abierto, acceso anónimo ni usuarios de comercios; el único usuario con **acceso interactivo** es el superusuario del dueño (los lectores por sitio tienen una contraseña aleatoria solo de servidor, derivada y nunca usable en el login, que además queda restringido por IP), con segundo factor, `trusted_hosts` acotado y protección de fuerza bruta. El proxy publica solo `matomo.php`, `matomo.js` y los módulos de informes incrustados y de API; el login y la administración quedan restringidos a la IP del dueño. Las claves salen de variables de entorno (no de Git).
3. **Puertos, copias y privacidad de servidor.** Solo el proxy publica puertos (MariaDB no, trampa de Docker/ufw); la base tiene copia de seguridad con retención; la configuración activa IP anonimizada, «No rastrear» respetado y purga de registros crudos a 180 días (verificado por el test de infraestructura, no solo por el cliente).
4. **Solo gratuito.** La lista de plugins activos es la del núcleo; un test falla si aparece uno del Marketplace pago.
5. **Informe de viabilidad.** Con datos sintéticos (≥ 3 sitios, ≥ 10.000 acciones) queda por escrito en `docs/estadisticas-tienda.md`: (a) si el registro de visitas lista cada carrito abandonado con sus productos y su último paso, (b) si páginas de entrada/salida y Transiciones responden «dónde frenan», (c) consumo de CPU/RAM/disco por 10.000 acciones y por mes proyectado, (d) si se puede emitir una credencial de solo lectura de **un** sitio con vencimiento corto **sin que quien la emite sea superusuario** y sin que el token quede en logs de Matomo ni del proxy. **Resultado (a)/(b)/(d) negativo → se activa el plan B de `plan.md` y se avisa al dueño.** Es la puerta de las demás historias.

### Historia 2 — Medir todas las acciones de la tienda (F-TDA-32, P1)

Como comercio quiero que se mida todo lo que hacen los visitantes de mi tienda, para que las estadísticas reflejen el comportamiento real.

1. **Inventario.** Existe un catálogo cerrado `ACCIONES_MEDIDAS` con cada ruta y acción de la tienda (home, catálogo y filtros, categoría, ficha, galería y ampliación, compartir, relacionados, buscador, contacto, WhatsApp, newsletter, opiniones, ingreso/cuenta/historial/favoritos, «Mi lista» —agregar, cambiar cantidad, quitar, vaciar—, presupuesto y pedido por paso, páginas de contenido/legales, 404) y su evento de Matomo o el motivo de «sin medición».
2. **Con consentimiento.** Sin aceptar cookies no se descarga nada de Matomo ni sale ningún pedido a su dominio; aceptar con la página abierta empieza a medir; revocar lo apaga y borra sus cookies.
3. **Sin datos personales.** Ningún evento ni vista de página lleva el texto buscado, el contenido de formularios, correo, teléfono ni nombre. Las vistas se envían con la **ruta normalizada** (`setCustomUrl` sin query string ni fragmento; el título es el del catálogo, no el de la página) y sin referrer con datos; el id de pedido de Matomo es aleatorio, no se guarda ni se cruza con el pedido real. La IP se anonimiza y «No rastrear» se respeta en el servidor.
4. **Una tienda, un sitio.** Cada tienda envía solo a su `matomo_site_id`; sin id (nulo) la tienda no mide y no avisa nada al visitante.
5. **Función nueva = medición nueva.** Un test falla si aparece una ruta o acción de la tienda fuera del catálogo; la regla se crea como Principio X de la constitución (hoy llega al IX).
6. **Sin romper la tienda.** Un fallo de carga de Matomo (bloqueador de anuncios, caída) no afecta la navegación ni se muestra.

### Historia 3 — Sección Estadísticas en el panel (F-REP-10, P1)

Como persona con acceso a Reportes quiero ver las estadísticas de mi tienda dentro del panel, para no entrar a otra herramienta.

1. **Entrada.** Reportes → «Estadísticas de la tienda» (menú, ruta propia, carga diferida) con tres pestañas: **Navegación** (visitas, recorridos, páginas más vistas, entradas y salidas, Transiciones), **Productos** (más vistos, tendencia en el tiempo, demanda por categoría) y **Carritos abandonados** (Historia 4).
2. **Período.** Selector de período (Hoy, 7 días, 30 días, rango) que gobierna las tres pestañas.
3. **Aislamiento.** Solo se ve la tienda de la empresa activa; un identificador de otra tienda o de otra organización no se puede pedir: respuesta **idéntica** (mismo código, cuerpo y forma de tiempo, sin `idSite`, empresa ni organización) a la de una empresa inexistente.
4. **Permisos.** Sin lectura de `reportes`: 403 (se chequea primero, igual para toda empresa, así no enumera) y la pantalla muestra «Acceso restringido»; con `reportes` pero empresa ajena o inexistente: 404 idéntico (punto 3).
5. **Estados.** Cargando, sin medición todavía (tienda sin `matomo_site_id`: «Todavía no se mide esta tienda»), sin datos en el período, error con «Reintentar» y servicio no disponible (503, como Tableros).
6. **Solo estadísticas.** El panel no ofrece menús, configuración ni exportación de Matomo; no se puede navegar fuera del informe incrustado: el iframe lleva `sandbox` mínimo y `referrerpolicy=no-referrer`, el panel acota `frame-src` a Matomo, Matomo acota `frame-ancestors` al origen del panel, y el token no llega a logs, historial ni `Referer`. Matomo vive en un **origen distinto** del panel (subdominio propio), único caso en que `allow-same-origin` es seguro. El `frame-src` se **aplica de verdad**: el panel envía una cabecera `Content-Security-Policy: frame-src …` aparte de la política en modo reporte, y un test verifica que no es `-Report-Only`.
7. **Aviso de alcance.** Una línea explica que se cuentan las visitas que aceptaron las cookies.

### Historia 4 — Carritos abandonados (F-REP-11, P1)

Como comercio quiero ver qué carritos quedaron abiertos, qué productos tenían y en qué paso se cortaron, para saber dónde se pierde el pedido.

1. **Lista uno por uno.** La pestaña lista cada carrito abandonado del período: fecha y hora del último movimiento, productos con cantidades, valor de lista y **último paso alcanzado** (nombre del catálogo de pasos).
2. **Definición.** Carrito abandonado = la lista tuvo al menos un producto y no se confirmó un pedido en esa visita; un pedido confirmado nunca figura como abandonado.
3. **Resumen.** Sobre la lista: cantidad de carritos abandonados, valor total en lista y pedidos confirmados del período.
4. **Sin identidad.** Cada fila es anónima: no hay cliente, correo ni nombre. Matomo conserva la IP **anonimizada (2 bytes)**, el id de visita aleatorio y país/dispositivo; en el plan A esos campos pueden verse en el registro de visitas (se aceptan como no identificatorios; si el informe de H1 muestra que se pueden ocultar sin costo, se ocultan) y en el plan B no se muestran. Ver S1.
5. **Pasos.** Los pasos son los del pedido (S2); un paso no reconocido se muestra «Otro paso» sin romper la lista.
6. **Carga por tandas** (regla del repo) en el plan B. **Excepción justificada en el plan A:** la lista es el registro de visitas incrustado, que pagina Matomo y no se puede reemplazar por el patrón del panel (ver plan §6).
7. **Texto hostil.** En el plan B nombres de producto, URLs y referrers (controlados por quien envía visitas) se dibujan solo como texto: sin HTML ni `href` derivados.

## Requirements

- **FR-EST-01** `infra/matomo/compose.yaml` (producto aislado, comandos `dev:matomo` y variantes `vps`/`estricto` como Superset), con archivado por cron y sin archivado desde el navegador; secretos solo en `.env.example` (sin valores).
- **FR-EST-02** Solo el superusuario entra a la interfaz de Matomo; sin registro. Cada lector de sitio tiene una contraseña aleatoria **derivada en el servidor** (HMAC de un secreto maestro con el id del sitio): una por sitio, nunca compartida, nunca enviada al navegador y inútil en el login porque este está restringido por IP; rotar = cambiar el maestro y volver a correr el aprovisionamiento.
- **FR-EST-03** Solo núcleo gratuito; test de lista de plugins.
- **FR-EST-04** `dominio.tienda_analitica.matomo_site_id` (entero, único, nulable). El alta del sitio en Matomo y la escritura del id las hace solo `service_role` (RPC con `revoke … from public, anon, authenticated` y `grant … to service_role`, sin chequeo de permiso de persona: la corre el equipo técnico con el script de aprovisionamiento); `anon` y `authenticated` no pueden escribirlo y `guardar_analitica_tienda` no lo pisa.
- **FR-EST-05** `publico.analitica_por_dominio` devuelve además `matomo_site_id` (lista blanca; `null` idéntico para host desconocido o desactivada) y la URL de Matomo viene de una variable pública del front (`VITE_MATOMO_URL`, solo en `.env.example`), con el CSP (`script-src`, `connect-src`, `img-src`) de la tienda ajustado a ese dominio.
- **FR-EST-06** `lib/matomoTienda.ts` carga el tracker solo con consentimiento y expone `registrarAccionTienda` sobre `ACCIONES_MEDIDAS`; los eventos existentes de GA4/Meta se mantienen.
- **FR-EST-07** `PASOS_PEDIDO` es único y compartido por la medición y la pantalla: `lista` (se abre «Mi lista», `PantallaLista`), `datos` (se muestra `FormularioPedido`) y `confirmacion` (se muestra `ConfirmacionPedido`, que además registra el pedido de Matomo). Se envía como evento «Pedido › paso › {nombre}» y se ve tal cual en el registro de visitas; el «último paso» de un carrito es el último evento de paso de su visita. Un nombre fuera del catálogo se muestra «Otro paso».
- **FR-EST-08** Edge Function `emitir-acceso-estadisticas`: valida el JWT, resuelve la empresa activa y el sitio **por RPC como la persona** (sección `reportes` + empresa accesible), emite una credencial de solo lectura de ese sitio con vencimiento ≤ 15 min y responde 403/404 indistinguibles para lo ajeno y 503 `estadisticas_no_disponible` si Matomo falla. Nunca registra tokens.
- **FR-EST-09** Pantalla «Estadísticas de la tienda» con pestañas, período y estados (Historia 3); el navegador no recibe credenciales de más de un sitio ni la del superusuario.
- **FR-EST-10** Pestaña «Carritos abandonados» según Historia 4 (plan A: registro de visitas segmentado; plan B: tabla propia desde la API de Matomo, ver `plan.md`).
- **FR-EST-11** Privacidad: IP anonimizada, «No rastrear», registros crudos 180 días (S3), sin `userId` (S1).
- **FR-EST-13** Incrustado: Matomo en origen distinto del panel; `sandbox` mínimo, `referrerpolicy=no-referrer`; `frame-src` del panel **aplicado** (cabecera `Content-Security-Policy: frame-src`, no solo en reporte) y `frame-ancestors` de Matomo acotado al panel; el proxy de Matomo no registra la query string ni la IP completa.
- **FR-EST-14** Superficie de Matomo: solo el proxy publica puertos; el proxy expone únicamente tracker y módulos incrustados/API, y limita por IP el login y la administración; 2FA del superusuario, `trusted_hosts`, sin acceso anónimo. La API pública solo admite una lista cerrada de métodos de lectura y exige `token_auth` válido de ese sitio: `UsersManager`, `SitesManager`, `CoreAdminHome` y similares no son alcanzables desde afuera. Los logs de acceso del proxy no guardan la IP completa (anonimizada) ni la query string, con retención ≤ 30 días. La copia de seguridad de la base va cifrada, a un destino fuera del servidor, con retención ≤ 180 días (no sobrevive a la purga de crudos).
- **FR-EST-15** Tracker público acotado: `exclude_unknown_urls` y lista de URL por sitio, límite de frecuencia en el proxy y prueba con carga hostil (nombres de producto con HTML) que no se ejecuta ni se enlaza.
- **FR-EST-16** URLs sin datos personales: `setCustomUrl` con ruta normalizada, título del catálogo, sin referrer con parámetros; `trackEcommerceOrder` con id aleatorio no persistido y sin datos del cliente.
- **FR-EST-17** Secretos: la credencial de **superusuario** de Matomo solo existe en el script de aprovisionamiento (corrido por el equipo técnico, nunca en una Edge Function ni en el navegador); la emisión usa, según el resultado de H1, (plan A) la contraseña derivada del lector de **ese** sitio para crear su token de lectura con vencimiento, sin ser superusuario (el secreto maestro vive solo en la función de emisión y en el script de aprovisionamiento) o (plan B) un usuario lector sin administración; ningún secreto se registra en logs; rotación documentada.
- **FR-EST-12** Documentación: `docs/estadisticas-tienda.md`, manual y ayuda en el panel, capturas (`pnpm docs:capturas`), entrada en `manualPorDestino.ts`, fila del roadmap.

## Criterios de aceptación

| ID | Criterio | Historia |
|---|---|---|
| SC-EST-01 | `pnpm dev:matomo` levanta y una visita sintética aparece en el informe | H1 |
| SC-EST-02 | Con curl al proxy: login y administración rechazados desde una IP ajena, API sin token o con token de otro sitio rechazada, métodos de administración inalcanzables, registro y acceso anónimo cerrados, MariaDB sin puerto publicado, `.env.example` sin valores | H1 |
| SC-EST-03 | Test de plugins: ninguno fuera del núcleo gratuito | H1 |
| SC-EST-04 | `docs/estadisticas-tienda.md` trae (a)–(d) con cifras y la decisión plan A/B | H1 |
| SC-EST-05 | Sin consentimiento: 0 pedidos de red al dominio de Matomo; con consentimiento, carga y visita; revocar apaga y borra cookies | H2 |
| SC-EST-06 | Guardián: cada ruta/acción de la tienda está en `ACCIONES_MEDIDAS` o con motivo; agregar una sin catálogo rompe el test | H2 |
| SC-EST-07 | Ningún evento ni `trackPageView` contiene texto buscado, query string, correo, teléfono ni nombre; `trackEcommerceOrder` sin datos del cliente (test sobre cada payload) | H2 |
| SC-EST-08 | Dos tiendas de seed envían a su propio sitio; id nulo = sin medición | H2 |
| SC-EST-09 | Persona de otra organización o empresa no accesible: respuesta byte a byte igual a «no existe», sin credencial; sin `reportes`: 403 igual para cualquier empresa | H3 |
| SC-EST-10 | Sin `reportes` o sin empresa: «Acceso restringido», sin pedir acceso | H3 |
| SC-EST-11 | Estados: cargando, sin medición, sin datos, error con reintentar, 503 | H3 |
| SC-EST-12 | La credencial vence ≤ 15 min y solo lee su sitio (prueba contra Matomo: otro sitio → rechazo) | H3 |
| SC-EST-13 | Cambiar de empresa recarga el informe de la nueva tienda y no deja datos de la anterior | H3 |
| SC-EST-14 | Un carrito con 2 productos que se cortó en «datos» aparece con sus productos y ese paso; uno confirmado no aparece | H4 |
| SC-EST-15 | Resumen coincide con la lista en el mismo período | H4 |
| SC-EST-17 | El iframe lleva `sandbox` y `referrerpolicy`; las cabeceras de Matomo acotan `frame-ancestors`; el panel envía `frame-src` en una CSP aplicada (no `Report-Only`); los logs de Matomo y del proxy no contienen `token_auth` ni IP completa | H3 |
| SC-EST-18 | Privacidad en servidor: IP anonimizada, DNT, purga a 180 días, 2FA y `trusted_hosts` verificados por el test de infraestructura; la credencial de emisión no es superusuario; logs del proxy ≤ 30 días sin IP completa; copias ≤ 180 días cifradas | H1 |
| SC-EST-19 | `anon` solo ejecuta las RPC de acceso (el pgTAP vigente sigue verde); las RPC nuevas con su `revoke`/`grant` explícitos; `analitica_por_dominio` devuelve `null` idéntico con la clave nueva | H2/H3 |
| SC-EST-20 | Carga hostil en el tracker (HTML en nombre de producto) se muestra como texto y no se ejecuta | H4 |
| SC-EST-21 | Cambiar el período recarga las tres pestañas con el mismo rango y el período elegido sobrevive al cambio de empresa | H3 |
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
| Selector de período | SC-EST-21 | Gobierna las tres pestañas |
| Selector de tienda (`FiltroEmpresa`) | SC-EST-13 | Solo con «Todas mis empresas»; exige extender el componente compartido (sin píldora «Todas», solo empresas con tienda) |
| Estados (cargando, sin medición, sin datos, error, 503) | SC-EST-11 | |
| Aviso de cookies aceptadas | H3-7 (escenario 7, sin SC propio: texto fijo, lo cubre T022) | Texto fijo |
| Lista de carritos: fecha, productos, valor, último paso | SC-EST-14 | Sin cliente, correo ni IP |
| **Empresa activa** | SC-EST-13 | Test que cambia de empresa; «Todas mis empresas» pide elegir una |
| Menús, configuración y exportación de Matomo | **Fuera de alcance** | No se ofrecen (H3-6) |

## Supuestos a confirmar y pendientes del dueño

- **S1** No identificar al cliente con cuenta (ni número de cliente) en esta épica; el ticket lo deja sin decidir. Recomendación: no, hasta resolver el aviso legal.
- **S2** Pasos del pedido = flujo vigente (lista → datos → confirmación) hasta que MSF-1083 los defina; ajustar es tocar `PASOS_PEDIDO`.
- **S3** Retención de registros crudos 180 días y reportes sin vencimiento.
- **P1** (dueño) Si el consentimiento de cookies alcanza para Matomo con el texto vigente del aviso de cookies. **Mientras no se resuelva, no se aprovisiona ningún sitio en producción** (`matomo_site_id` queda nulo y la tienda no mide): es una puerta de despliegue, no solo una tarea.
- **P2** (dueño) Si «Google Analytics en paralelo» se mantiene o se retira al estar Matomo; esta épica no lo toca.

## Fuera de alcance

Embudos, mapas de calor, grabaciones y roll-up de varias tiendas (planes pagos); identificar clientes; exportar desde el panel; tableros de Superset con datos de Matomo; servidor de carrito.
