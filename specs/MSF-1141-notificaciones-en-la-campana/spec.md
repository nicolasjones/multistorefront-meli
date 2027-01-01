# Spec · MSF-1141 · Notificaciones: todo aparece en la campana y lleva a su contenido

**Épica:** MSF-1141 · **Historias:** F-NOT-03 (MSF-1142), F-NOT-04 (MSF-1143) · **Pedido por:** Nicolás (31-dic).
**Alcance de entrega:** `refine` (`apps/web`) y `supabase` (migraciones, RPC, pgTAP). Sin `kestra`, `superset` ni `workers`: el barrido de alertas y los resúmenes ya corren en Kestra y escriben por RPC existentes; no se toca ningún flow.
**Decisiones y porqués:** [`decisiones.md`](./decisiones.md). **Plan:** [`plan.md`](./plan.md). **Tareas:** [`tasks.md`](./tasks.md).
**Pantalla:** ninguna nueva. La campana (`AdminHeader.dc.html`, botón «Notificaciones») se ve igual; el desplegable nunca estuvo dibujado y F-NOT-02 lo armó con los componentes del template. Esta épica no cambia su aspecto.

## Objetivo

Que tocar una notificación lleve a lo que avisa, y que todo lo que hoy puede generar un aviso a una persona del panel aparezca en la campana.

## Estado de lo que ya existe (verificado en el código)

| Pieza | Estado |
|---|---|
| Campana: `CampanitaNotificaciones`, `ListaNotificaciones`, `useNotificaciones`; RPC `listar_notificaciones`, `contar_notificaciones_sin_leer`, `marcar_notificaciones_leidas(p_ids, p_todas)` — F-NOT-02 (MSF-378) | **Hecha**, pero al tocar solo marca leída (`abrirAviso` no navega) y el aviso no guarda a qué se refiere (`datos` son etiquetas de texto). |
| Cola `public.avisos_pendientes` + catálogo `public.tipos_aviso` + `private.emitir_aviso(tipo, org, datos, empresa)` — F-NOT-01 (MSF-319) | **Hecha.** Tipos hoy: `consulta_nueva` (`emitir_aviso_consulta`), `presupuesto_tienda_nuevo` (`emitir_aviso_presupuesto_tienda`) y `resumen_semanal`. |
| Resumen semanal por correo (MSF-265) | **Parcial respecto del pedido:** existe el tipo `resumen_semanal` en el catálogo (solo para la baja personal), pero el correo sale por su propia vía y **no escribe en `avisos_pendientes`**: hoy no aparece en la campana. |
| Resumen diario de reposición de stock (MSF-394) | **Por hacer respecto del pedido:** correo propio, sin tipo en el catálogo ni fila en la campana. |
| «Qué hacer hoy»: 7 alertas (`sin_stock`, `stock_bajo`, `consultas_sin_atender`, `dolar_sin_cargar`, `margen_negativo`, `cobros_pendientes`, `faltantes`), tabla `dominio.alertas_inicio`, `public.recalcular_alertas_inicio` (Kestra cada 15 min, F-INI-02/MSF-930) | **Hecha** en Inicio; ninguna llega a la campana. |
| Avisos a clientes (reparaciones, faltantes) y a soporte (fallos de flows, copias, API) | Existen y **no** son de la campana (decisión 13). |

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `public.avisos_pendientes` | alterada | Columnas `destino`, `empresa_id`, `clave_episodio`, `descartado_en`; estado nuevo `solo_campana` |
| `public.tipos_aviso` | alterada | Columnas `canal` y `destino_base`; filas nuevas (8 tipos) |
| `public.preferencias_aviso` | existente | Sin cambios: solo se lee (baja personal) |
| `dominio.alertas_inicio` | existente | Sin cambios: fuente de las 7 alertas |
| `dominio.empresas` | existente | Empresa del contenido del aviso |
| `public.usuarios_organizacion` | existente | Destinatarios (activos) |
| `public.organizaciones` | existente | Dueña de todo |

```mermaid
erDiagram
  organizaciones ||--o{ avisos_pendientes : "organización"
  tipos_aviso {
    text clave
    text nombre
    text seccion
    text canal "nueva: cola_correo | correo_propio | solo_campana"
    text destino_base "nueva: ruta interna de respaldo"
  }
  tipos_aviso ||--o{ avisos_pendientes : tipo
  tipos_aviso ||--o{ preferencias_aviso : "baja personal"
  avisos_pendientes {
    uuid id
    uuid user_id
    text estado "alterada: suma solo_campana"
    jsonb datos
    timestamptz leido_en
    text destino "nueva: ruta interna del contenido"
    uuid empresa_id "nueva: empresa del contenido"
    text clave_episodio "nueva: una por persona mientras dure la alerta"
    timestamptz descartado_en "nueva: cuándo se descartó (amortiguación)"
  }
  empresas ||--o{ avisos_pendientes : "contenido de"
  usuarios_organizacion ||--o{ avisos_pendientes : destinatario
  alertas_inicio {
    uuid id
    text tipo
    uuid empresa_id
    int cantidad
  }
  alertas_inicio }o--o{ avisos_pendientes : "origina (por episodio)"
```

Esquema (Principio VII): todo es plataforma (catálogo y cola de avisos) → `public`; no hay tablas nuevas ni en `dominio`. Migraciones aditivas; reversión en [`plan.md`](./plan.md).

## Historias de usuario

### US1 · F-NOT-03 (MSF-1142) — Cada notificación lleva a su contenido (P1)

Como persona del panel quiero tocar una notificación y llegar a lo que avisa, para no tener que buscarlo.

- **RF-NOT-03-1** Cada aviso puede guardar un **destino** (ruta interna con formato cerrado, decisión 1) y la **empresa** del contenido. Cada tipo declara un **destino base** de su sección (decisión 2).
- **RF-NOT-03-2** `listar_notificaciones` devuelve, por aviso, `destino` (el propio o, si no tiene, el base del tipo) y `empresa_id`. No devuelve `grupo_id`, `tipo_aviso` ni más ids que los que lleva el destino. Lista y conteo excluyen los avisos con `empresa_id` de una empresa a la que la persona ya no accede (`private.empresas_accesibles_de_usuario`), además del filtro de sección que ya existe.
- **RF-NOT-03-3** Los emisores actuales pasan el destino puntual: consulta nueva → `/consultas?consulta=<id>`; presupuesto de la tienda → `/ventas/comprobantes/<id del presupuesto>`. Bases: `consulta_nueva` → `/consultas`; `presupuesto_tienda_nuevo` → `/ventas/presupuestos`; `resumen_semanal` → `/` (el contenido del resumen va por correo; la campana lleva a Inicio, donde están las ventas y los faltantes de la semana: decisión 12). Los avisos ya existentes quedan con el destino base (no se reescriben filas). Los tres tipos actuales nacen con `canal` declarado (`cola_correo`, `cola_correo`, `correo_propio`) en esta misma historia.
- **RF-NOT-03-4** Al tocar una notificación: se marca leída, se navega al destino y se cierra el desplegable (decisión 5). Sin destino válido solo se marca leída. Un doble toque no repite la marca ni la navegación.
- **RF-NOT-03-5** Si la notificación lleva empresa, la persona accede a ella y la empresa activa es otra (no «Todas»), se activa esa empresa antes de navegar (decisión 6).
- **RF-NOT-03-6** El cliente revalida el destino (formato, primer segmento conocido y, en la query, solo la clave `consulta`) y navega con el router; un destino inválido no navega (decisión 3).
- **RF-NOT-03-7** Un destino no concede acceso: si la persona ya no tiene la sección, la pantalla de destino muestra su estado de acceso habitual (decisión 4). Un contenido borrado muestra el estado vacío de esa pantalla.
- **RF-NOT-03-8** Accesible: cada aviso sigue siendo un botón operable con teclado y anunciado como hoy («sin leer»); el foco vuelve al botón de la campana si la navegación falla.

### US2 · F-NOT-04 (MSF-1143) — Todo lo que genera una alerta aparece en la campana (P1)

Como persona del panel quiero ver en la campana todo lo que me avisa (alertas de Inicio, resúmenes, consultas, presupuestos), para enterarme en un solo lugar.

- **RF-NOT-04-1** Catálogo (la columna `canal` nace en US1): se suman 8 tipos, cada uno con `canal`, `seccion` y `destino_base`: las 7 alertas (`alerta_sin_stock`, `alerta_stock_bajo`, `alerta_consultas_sin_atender`, `alerta_dolar_sin_cargar`, `alerta_margen_negativo`, `alerta_cobros_pendientes`, `alerta_faltantes`, canal `solo_campana`, sección y destino base de cada alerta de Inicio) y `resumen_reposicion` (`solo_campana`, sección `stock`, destino `/stock`). `resumen_semanal` ya es `correo_propio` desde US1.
- **RF-NOT-04-2** **Alertas por episodio** (decisión 9): al recalcular, por cada alerta viva y cada destinatario sin aviso abierto de esa alerta se crea un aviso (estado `solo_campana`, destino = enlace de la alerta, empresa de la alerta, datos `Cantidad` y `Empresa`); con aviso abierto sin leer se actualiza la cantidad; con aviso abierto leído no se toca (mientras la alerta viva no nace otro); cuando la alerta **desaparece** el aviso sin leer se descarta y el episodio de todo aviso de esa alerta se cierra. **Amortiguación:** si la alerta reaparece antes de 6 horas desde que se **descartó** su aviso (marca `descartado_en`), se reabre ese aviso con los datos actualizados en vez de crear otro (decisión 18).
- **RF-NOT-04-3** **Destinatarios** (decisión 10): exactamente quienes hoy ven esa alerta en Inicio, que es la política de `dominio.alertas_inicio` (`nivel_seccion` ≥ lectura **y** empresa accesible, evaluadas por separado); `dolar_sin_cargar` solo con edición de la cotización. No se exige correo. Un pgTAP compara los destinatarios con las filas que la política de Inicio deja ver a cada persona, incluido un caso con roles distintos por empresa.
- **RF-NOT-04-4** Los resúmenes semanal y de reposición crean una notificación por destinatario al cerrarse como enviados (decisión 12); un reintento del cierre no duplica (idempotente por resumen). El resumen semanal respeta la baja personal.
- **RF-NOT-04-5** Los tipos de canal `solo_campana` no aparecen en «Avisos por correo» ni se encolan en el correo; las filas de estado `solo_campana` (de los canales `solo_campana` y `correo_propio`) nunca las reclama el flow `enviar-avisos` (decisión 7, 8).
- **RF-NOT-04-6** La campana lista lo de los últimos 90 días y el barrido de cada organización borra **sus** filas de **estado** `solo_campana` más viejas (cualquiera sea el canal del tipo, incluido el resumen semanal; decisión 15) y los `descartado` de alertas de más de 90 días; el episodio abierto de una alerta que sigue viva queda fuera de la ventana y del barrido. El conteo de «sin leer» y el punto rojo cuentan todo tipo.
- **RF-NOT-04-7** **Regla para todo aviso nuevo** (decisión 14): tipo en el catálogo con canal, sección y destino base; emisión por las funciones comunes; un test y la documentación lo hacen cumplir. «Llegó tu pedido» (MSF-1101, F-PRV-12) y el reporte de error (MSF-1091) quedan dentro de la regla.
- **RF-NOT-04-8** Un fallo al crear avisos de campana se registra (solo `sqlstate`) y nunca impide recalcular las alertas ni cerrar un resumen.

## Escenarios de aceptación

| ID | Dado | Cuando | Entonces |
|---|---|---|---|
| CA-NOT-03-1 | Aviso de consulta nueva sin leer | Toco la notificación | Se marca leída, se abre Consultas con esa consulta y el desplegable se cierra |
| CA-NOT-03-2 | Aviso de presupuesto de la tienda | La toco | Abre el presupuesto (`/ventas/comprobantes/<id>`) |
| CA-NOT-03-3 | Aviso anterior a esta épica (sin `destino`) | La toco | Va al destino base de su tipo |
| CA-NOT-03-4 | Aviso sin destino propio ni base (o con destino inválido) | La toco | Solo se marca leída; no navega ni falla |
| CA-NOT-03-5 | Consulta de la tienda B y empresa activa A (accedo a ambas) | Toco el aviso | La empresa activa pasa a B y abre la consulta |
| CA-NOT-03-6 | «Todas mis empresas» activo | Toco un aviso de una empresa | No cambia la empresa activa; navega |
| CA-NOT-03-7 | Me sacaron el acceso a Ventas después del aviso | Abro la campana | El aviso de presupuesto ni se lista ni cuenta como sin leer; si abro el enlace a mano, la pantalla niega el acceso |
| CA-NOT-03-8 | Un aviso con `destino` que no cumple el formato | Se intenta crear | La base lo rechaza (`check`) |
| CA-NOT-03-10 | Me sacaron la empresa A después de un aviso de esa empresa | Abro la campana | El aviso de A ni se lista ni cuenta; los de B siguen |
| CA-NOT-03-11 | Se agrega un tipo de aviso sin `canal` o sin destino base de su sección | Corre el CI | El test pgTAP falla |
| CA-NOT-03-9 | Marcar leída falla (red) | Toco el aviso | Igual navega; el contador se corrige al reabrir |
| CA-NOT-04-1 | Se crea la alerta «3 productos sin stock» | Corre el recálculo | Cada persona con acceso a Stock ve un aviso «Productos sin stock · Cantidad: 3» que lleva a `/stock` |
| CA-NOT-04-2 | La alerta sigue viva 2 recálculos y pasa a 5 | Corre el recálculo | Sigue un solo aviso, ahora con 5, si estaba sin leer; si estaba leído no se toca |
| CA-NOT-04-3 | La alerta desaparece y después reaparece | Dos recálculos | El aviso sin leer se descarta; si reaparece dentro de las 6 horas se reabre el mismo, pasadas las 6 horas nace uno nuevo |
| CA-NOT-04-4 | Alerta de faltantes de la empresa A | Recálculo | La reciben exactamente quienes la ven en Inicio (Stock y empresa A); quien solo accede a B no; con roles distintos por empresa el resultado coincide con la política de Inicio |
| CA-NOT-04-5 | `dolar_sin_cargar` | Recálculo | Solo personas con edición de la cotización |
| CA-NOT-04-6 | Persona sin correo registrado | Recálculo | Igual recibe las alertas en la campana |
| CA-NOT-04-7 | Sale el resumen semanal | Se cierra como enviado | Los administradores que no lo apagaron ven la notificación; un reintento no duplica |
| CA-NOT-04-8 | Sale el resumen de reposición | Se cierra como enviado | Quienes reciben el correo ven la notificación que lleva a `/stock` |
| CA-NOT-04-9 | Tipos `solo_campana` | Abro «Avisos por correo» | No figuran |
| CA-NOT-04-10 | Fila de estado `solo_campana` de más de 90 días (de una alerta o del resumen semanal) | Barrido de su organización | Se borra; las de la cola de correo y las de otra organización no se tocan |
| CA-NOT-04-11 | Una alerta que aparece y desaparece en recálculos seguidos | 10 ciclos en 6 horas, y otros 10 ciclos con una alerta que ya vivía hace más de 6 horas | Un solo aviso (se reabre) en cada caso, no diez |
| CA-NOT-04-13 | El cierre de un resumen recibe un `user_id` de otra organización | Se cierra | No se crea aviso para esa persona |
| CA-NOT-04-12 | Otra organización con las mismas alertas | Recálculo | Nadie recibe avisos de una organización ajena |

## Casos límite

Alerta con cantidad 0 no existe (la tabla exige `cantidad > 0`). Persona suspendida: no recibe nada nuevo y lo que tenía ya no lista (filtra la sección). Persona con acceso a la sección por rol pero sin ninguna empresa asignada: no recibe alertas de empresa. Dos recálculos concurrentes: el lock por organización que ya toma el recálculo los serializa y el índice único parcial por persona y `clave_episodio` impide el duplicado. Cambio de rol entre recálculos: pierde el acceso, su aviso sin leer deja de listarse (filtro de sección) y se descarta cuando la alerta desaparece.

## Empresa activa

- **La campana es personal:** no filtra por la empresa activa ni guarda la suya (criterio de F-NOT-02, FR-012). Lo que cambia es el **toque** (RF-NOT-03-5): activa la empresa del contenido si la persona la tiene, salvo con «Todas mis empresas». Al cambiar la empresa desde la barra superior con el desplegable abierto, la lista se recarga (ya ocurre al reabrir) y no se descarta nada: son avisos de la persona, no datos de la empresa anterior.
- **Alertas:** se generan por empresa y solo para quienes acceden a ella; la pantalla de destino (Consultas, Stock, Ventas…) ya recarga todas sus consultas al cambiar la empresa (Principio VIII).

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` revisado para `AdminHeader`: el botón «Notificaciones» es el único ítem y no cambia. El desplegable no está dibujado (F-NOT-02).

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| Botón «Notificaciones» con punto rojo | RF-NOT-04-6 | Sin cambios visuales; el conteo suma los tipos nuevos |
| Desplegable (no dibujado): lista, «Marcar todas como leídas», estados vacío/error/carga | RF-NOT-03-4, RF-NOT-03-8 | Mismo aspecto; el toque ahora navega |
| Avisos de alertas y resúmenes en la lista | RF-NOT-04-1 a RF-NOT-04-4 | Misma fila, sin diseño nuevo |
| «Avisos por correo» (`/cuenta/avisos`) | RF-NOT-04-5, CA-NOT-04-9 | Sin cambio visible: no lista los tipos `solo_campana` |
| **Empresa activa** | Ver sección «Empresa activa» | Test que cambia de empresa al tocar y con «Todas mis empresas» |

## Fuera de alcance

Preferencias para silenciar alertas en la campana; recordatorios diarios de alertas que siguen vivas; notificaciones push o por WhatsApp; avisos a clientes y a soporte (decisión 13); cambiar el diseño de la campana; reescribir los avisos ya existentes; transformar «Qué hacer hoy» (sigue igual).

## Condiciones de entrada

**CE-1** La spec de MSF-1101 (F-PRV-12, aviso «llegó tu pedido») y la de MSF-1091 (reporte de error) no tienen que cambiar para mergear ésta: sus tipos nuevos se cubren con la regla (RF-NOT-04-7). **CE-2** Al implementar F-PRV-12, su migración declara `canal`, `seccion` y `destino_base` (`/stock/ordenes-compra`) del tipo `orden_compra_recibida`; el test de CA-NOT-03-11 lo exige si esa rama se integra después de la nuestra.

## Supuestos a confirmar

Decisiones 6, 8, 9 y 12 de [`decisiones.md`](./decisiones.md). Si no hay respuesta se implementan con la recomendación escrita.
