# Feature Specification: Calidad de la tienda — reportar error y fotos en opiniones (MSF-1091)

**Épica**: MSF-1091 «[Cliente] Tienda · Reportar error y fotos en opiniones» · **Slug de negocio**: `calidad-de-la-tienda` · **Prioridad**: P1 · **Pedido por**: Cliente (WhatsApp 19/12, aprobada por Nicolás el 29-12-2026)
**Alcance de entrega**: `refine` y `supabase` (migraciones + una Edge Function; sin `kestra`, `superset` ni `workers`).
**Decisiones y descartes**: `decisiones.md` (D1–D14). Lo marcado *(supuesto a confirmar)* es recomendación del redactor, no decisión del dueño.
**Fuente**: ticket MSF-1091 y sus historias MSF-1092…MSF-1095, `design/pantallas/Opiniones.dc.html` (+ inventario), spec `20270328-100000-opiniones-de-productos` y `docs/tienda-opiniones.md`, `docs/tienda-contacto.md`, código vigente de `dokploy`.

## Objetivo

Al terminar, en la tienda se puede **reportar un error** de un producto (llega a Consultas) y las **opiniones admiten fotos reales**, que se publican **solo si el Administrador las aprueba**, con los datos de compra del cliente a la vista para decidir y la posibilidad de eliminar la opinión.

## Qué ya existe (verificado en el código)

| Pieza | Estado |
|---|---|
| Opiniones: tabla `dominio.opiniones_producto`, moderación (`public.listar_opiniones`, `public.moderar_opinion`), RPC de la tienda, pantalla `pages/opiniones`, bloque en la ficha y «Mis opiniones»; bandera `tienda_opiniones` apagada | **Hecha** (MSF-467); esta épica solo agrega lo que falta |
| Opinar sin haber comprado (D3 de MSF-467), solo con cuenta web activa | **Hecha**; se conserva |
| Consultas: `dominio.consultas` (`origen` ∈ formulario/whatsapp/pedido), bandeja, estados, responsable, avisos, `publico.crear_consulta_publica` | **Hecha**; se suma el origen `error` |
| Límite por visitante (HMAC) `private.visitante_publico` + `private.registrar_pedido_publico` (por minuto) | **Hecha**; se reutiliza |
| Bucket privado con política de Administrador (`reparacion-adjuntos`) | **Patrón existente**; se copia para `opiniones-fotos` |
| Reportar error, foto en opiniones, datos de compra en la moderación, eliminar opinión | **Por hacer** |

## Historias de usuario

### US1 · F-TDA-28 · Reportar un error desde la ficha y el carrito (P1, M) — MSF-1092

Un visitante (con o sin cuenta) informa un fallo que ve en la tienda.

**Criterios**
- **CA-101** Con la bandera `tienda_reportar_error` encendida, la ficha del producto y el carrito muestran una acción «Reportar un error»; apagada, ambas pantallas son idénticas a las de hoy y la RPC responde `sin_acceso` sin tocar datos.
- **CA-102** El formulario pide descripción (obligatoria, 10–1.000 caracteres) y ofrece nombre y contacto opcionales; muestra errores por campo y confirmación al enviar.
- **CA-103** Desde la ficha el reporte lleva el producto; desde el carrito, el producto de la línea elegida o ninguno.
- **CA-104** La tienda sale solo del host: la RPC no recibe empresa ni organización; host desconocido, tienda pausada o desactivada dan el mismo error genérico, resuelto antes de validar datos.
- **CA-105** Descripción, nombre (≤ 100) y contacto (≤ 200) con enlaces, caracteres de control o marcas de dirección responden `invalido` (mismas reglas que opiniones); `pagina` fuera de `ficha`/`carrito` también; un producto que no es visible en esa tienda se ignora (no se guarda `producto_id` ajeno).
- **CA-106** Más de 3 envíos por minuto por visitante, o más de 200 reportes guardados en las últimas 24 h en la tienda, responden `limite` con la espera; sin IP, falla cerrada. El tope diario se cuenta sobre las filas `origen = 'error'` de `dominio.consultas` de esa empresa (los envíos inválidos no cuentan para él); el cupo por minuto sí se gasta con envíos inválidos y no comparte contador con pedidos ni presupuestos.
- **CA-108** El formulario muestra estados de envío, error con «Reintentar» y confirmación; la descripción se pinta siempre como texto (nunca HTML) en la bandeja (test con `<script>` y `javascript:`).
- **CA-109** La RPC nueva es una **ampliación declarada** del catálogo de `anon` (hoy `crear_consulta_publica` es solo `service_role`): escribe directo en `dominio.consultas`, y el test de catálogo de `anon` la lista de forma explícita.
- **CA-107** Escenario: dos tiendas de una organización; un reporte desde la tienda A nunca aparece en la bandeja de la tienda B.

### US2 · F-CON-13 · Recibir los reportes en Consultas (P1, S) — MSF-1093

**Criterios**
- **CA-201** El reporte queda en `dominio.consultas` con `origen = 'error'`, estado `nueva`, sin responsable, y aparece en la bandeja actual con origen «Error reportado» y su producto (si lo hay), sin pantalla nueva.
- **CA-202** Sin nombre ni contacto, la bandeja y el diálogo muestran «Sin contacto» y no ofrecen «Responder por …»; el resto de las acciones (estado, responsable, nota) funciona igual.
- **CA-203** Toleran nombre y contacto nulos, con test, **antes** de permitirlos (Fase 1): avisos, «Responder por», exportación total, analítica, IA, la anonimización por retención (`private.anonimizar_consultas_antiguas`: una consulta `error` conserva `mensaje` como `[anonimizado]` y no aborta el lote) y la supresión de titular.
- **CA-206** Los `check` de `dominio.consultas` quedan: `origen in ('formulario','whatsapp','pedido','error')`; `consultas_mensaje_requerido` sigue exigiendo mensaje para `error`; `nombre`/`contacto` nulos solo con `origen = 'error'` (un `insert` de otro origen con nulos falla); `pagina` solo `ficha`/`carrito`.
- **CA-204** Empresa activa: la bandeja filtra por la empresa activa; al cambiarla se recargan lista y contadores y se cierra el diálogo abierto (ya vigente; se prueba para el origen nuevo).
- **CA-205** Permisos: ve y gestiona reportes quien ya ve esa consulta (sección `consultas` y tienda accesible); nadie más.

### US3 · F-OPI-22 · Fotos en las opiniones (P1, M) — MSF-1094

**Criterios**
- **CA-301** En el formulario «Tu opinión» (ficha y «Mis opiniones») la persona adjunta hasta 3 fotos JPG/PNG/WebP de hasta 5 MB cada una, con vista previa y quitar; más de 3, otro tipo o más tamaño se rechazan con aviso por campo. El tipo se valida por contenido, no por extensión.
- **CA-302** Solo la cuenta autora (activa, de esa tienda) sube, lista y borra sus fotos; otra cuenta, otra tienda o sesión del panel recibe `sin_acceso` idéntico al resto.
- **CA-303** Agregar o quitar una foto de una opinión aceptada o rechazada la devuelve a `pendiente`; en «Mis opiniones» la persona ve el aviso «se publicará cuando la revisemos» y **sus propias fotos pendientes** (lectura autenticada con su JWT, solo la dueña). Subida con error parcial: estado por foto, «Reintentar» y la opinión sigue guardada. La foto reservada **no cuenta ni cambia el estado de la opinión hasta confirmarse** (después de validar y subir el archivo); un fallo libera la reserva y las vencidas (10 min) no ocupan lugar.
- **CA-304** Una foto de opinión **pendiente, rechazada o sin confirmar** no es accesible públicamente: **ninguna RPC devuelve rutas a un navegador** (reserva, confirmación, listas y `eliminar_opinion` devuelven a lo sumo `foto_id` y orden; la ruta la obtiene solo la Edge Function con `service_role`) y la Edge Function responde el mismo 404 que para una foto inexistente, de otra tienda o con la bandera apagada.
- **CA-305** Con la opinión **aceptada**, la ficha muestra miniaturas chicas con zoom al pasar el mouse (`MiniaturaProducto`) servidas por URL firmada de 60 segundos; al rechazar o volver a pendiente dejan de firmarse (una URL ya emitida vive hasta 60 s: límite aceptado).
- **CA-306** Con la bandera `tienda_opiniones` apagada no se sube ni se sirve ninguna foto.
- **CA-307** Cupo de 20 subidas por minuto por cuenta y de 60 firmas por minuto por visitante; máximo 3 fotos aun con subidas paralelas; el servidor fija nombre y `Content-Type`, rechaza SVG, GIF y RIFF que no es WebP (en JPEG trunca todo lo posterior al primer EOI; PNG y WebP rechazan la cola) y quita los metadatos (se descartan APPn y comentarios salvo JFIF mínimo y Adobe, con un APP1 mínimo con la Orientation y sin ICC); la firma sin IP falla cerrada; las fotos cuentan en la exportación total y los archivos huérfanos (opinión, cuenta o producto eliminados) los borra el barrido: `service_role` global o Administrador limitado a su organización, nunca `anon`, y solo archivos sin fila vigente.

### US4 · F-OPI-23 · Aprobar con los datos de compra y eliminar (P1, M) — MSF-1095

Pantalla `Opiniones` del panel (prototipo `Opiniones.dc.html`).

**Criterios**
- **CA-401** Cada opinión muestra sus fotos (miniatura de tamaño fijo; el clic abre la vista grande del prototipo), también las pendientes, solo para el Administrador (política de `storage.objects` por organización y rol vigente; otro Administrador de otra organización no las lista ni descarga).
- **CA-402** Cada opinión muestra el recuadro del cliente: nombre completo, correo y N.º de cliente, y «Compró este producto: N unidades en M compras · visible solo en el panel» con una fila por compra (fecha, cantidad, comprobante con enlace, canal si el comprobante lo registra; hasta las 20 más recientes y «y N compras más» si hay más, con los totales exactos), o el aviso «No registra compras de este producto».
- **CA-403** Las compras son las líneas de comprobantes `factura` confirmados (no `borrador`) y no anulados (`anulado_en is null`) del mismo cliente y producto en la organización (cualquier tienda); no cuentan presupuestos; las notas de crédito restan del total; nunca incluyen otro cliente ni otra organización, no llegan a la tienda, y `listar_opiniones` sigue exigiendo Administrador dentro de la función.
- **CA-404** Aceptar y Rechazar conservan su comportamiento actual (motivo opcional al rechazar, bloqueo optimista, bandera); aceptar publica también las fotos.
- **CA-405** «Eliminar» abre el diálogo «Eliminar opinión — Se eliminan la opinión y sus fotos. No se puede deshacer.» con Cancelar y Eliminar; al confirmar se borran fila, fotos y archivos y se muestra «Opinión y fotos eliminadas». Solo Administrador (`42501` para otro rol); conflicto de edición simultánea responde `PT412`.
- **CA-406** La eliminación deja el evento de Actividad `opinion.eliminada` (producto y puntuación; nunca texto ni motivo).
- **CA-407** Empresa activa: ver sección siguiente.

## Empresa activa (Principio VIII)

- **Opiniones (panel)**: con una empresa activa filtra por esa tienda; con «Todas mis empresas» lista todas y muestra la tienda en cada opinión (como hoy, con `FiltroEmpresa`). Al cambiar la empresa se invalidan lista, contadores y compras, se reinicia la tanda, se descartan selecciones y **se cierran** los diálogos de rechazar y eliminar con aviso; nunca se borra ni modera con datos de la empresa anterior.
- **Tienda pública (reportar y fotos)**: Empresa activa: no aplica; la tienda sale del host, no de la sesión del panel.
- **Consultas**: ver CA-204.

## Fuera de alcance

- Foto o captura adjunta en el reporte de error; respuesta automática al visitante; destinatario aparte («desarrollador»).
- Pantalla propia de «Reportar error», de su bandeja y del campo de foto de la tienda (el ticket pide no especificarlas): se reproduce con los componentes del template y se anota la diferencia en el PR cuando haya diseño.
- Exigir compra para opinar, marca pública de «compra verificada», respuesta del comercio a la opinión, encender banderas fuera de dev.

## Supuestos a confirmar por el dueño

1. Tope de 3 envíos por minuto para reportes y de 3 fotos por opinión (D2, D7).
2. Nombre y contacto opcionales en el reporte (D3, D4).
3. Reportes sin foto (D3).
4. «Desarrollador» = Consultas, sin destinatario aparte; sin aviso nuevo a quien opina con cuenta creada solo (D13).
5. Las notas de crédito restan del total de unidades (no se listan) y el canal sale de `comprobantes_venta.canal` (existente, nulable).

## Modelo de datos (DER)

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.consultas` | alterada | `origen` suma `error`; `pagina` nueva; `nombre` y `contacto` nulables solo para `origen = 'error'` |
| `dominio.opiniones_fotos` | nueva | Foto de una opinión: ruta en el bucket privado `opiniones-fotos`, orden, confirmación de subida |
| `dominio.opiniones_producto` | existente | Sin cambio de columnas; las fotos cuelgan de ella |
| `public.cuentas_cliente` | existente | Autora de la opinión y de sus fotos |
| `public.clientes` | existente | Nombre, correo y N.º que ve el Administrador |
| `dominio.empresas` | existente | Tienda dueña |
| `dominio.productos` | existente | Producto opinado o reportado |
| `dominio.comprobantes_venta` | existente | Compras del cliente (solo lectura: tipo, estado, `anulado_en`, `canal`) |
| `dominio.comprobantes_venta_lineas` | existente | Producto y cantidad de cada compra (solo lectura) |
| `public.organizaciones` | existente | Dueña de todo |
| `public.registro_actividad` | existente | Evento `opinion.eliminada` |
| `public.tipos_evento_actividad` | existente | Fila nueva `opinion.eliminada` |
| `public.banderas_plataforma` | existente | Fila nueva `tienda_reportar_error` |
| `public.limite_pedidos_publicos` | existente | Contador por visitante o cuenta (sin relación): reportes, subidas y firmas |

```mermaid
erDiagram
  organizaciones ||--o{ consultas : "recibe"
  empresas ||--o{ consultas : "tienda"
  productos ||--o{ consultas : "producto del reporte"
  organizaciones ||--o{ opiniones_producto : "es dueña"
  opiniones_producto ||--o{ opiniones_fotos : "tiene"
  cuentas_cliente ||--o{ opiniones_producto : "escribe"
  clientes ||--o{ cuentas_cliente : "cuenta web"
  productos ||--o{ opiniones_producto : "recibe"
  empresas ||--o{ opiniones_producto : "tienda"
  clientes ||--o{ comprobantes_venta : "compra"
  comprobantes_venta ||--o{ comprobantes_venta_lineas : "líneas"
  productos ||--o{ comprobantes_venta_lineas : "vendido"
  organizaciones ||--o{ registro_actividad : "actividad"
  tipos_evento_actividad ||--o{ registro_actividad : "tipo"
  banderas_plataforma ||--o{ consultas : "gobierna origen error"

  consultas {
    uuid id PK
    uuid organizacion_id FK
    uuid empresa_id FK
    text origen "alterada: suma error"
    text nombre "alterada: nulable si origen error"
    text contacto "alterada: nulable si origen error"
    text pagina "nueva: ficha o carrito"
    uuid producto_id FK
  }
  opiniones_fotos {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid empresa_id FK "nueva"
    uuid opinion_id FK "nueva: FK compuesta (opinion_id, organizacion_id, empresa_id), cascade"
    text ruta "nueva: ruta en el bucket"
    smallint orden "nueva: 1 a 3"
    timestamptz confirmada_en "nueva: nula hasta subir y validar el archivo"
    timestamptz creada_en "nueva"
  }
  opiniones_producto {
    uuid id PK
    uuid cuenta_cliente_id FK
    uuid producto_id FK
    text estado
  }
  cuentas_cliente {
    uuid id PK
    uuid cliente_id FK
  }
  clientes {
    uuid id PK
    text nombre
  }
  comprobantes_venta {
    uuid id PK
    uuid cliente_id FK
    text numero
    date fecha
    text estado
    text tipo
    text canal
    timestamptz anulado_en
  }
  comprobantes_venta_lineas {
    uuid id PK
    uuid comprobante_id FK
    uuid producto_id FK
    integer cantidad
  }
  tipos_evento_actividad { text tipo PK }
  organizaciones { uuid id PK }
  empresas { uuid id PK }
  productos { uuid id PK }
  registro_actividad { uuid id PK }
  banderas_plataforma { text clave PK }
  limite_pedidos_publicos { text visitante PK }
```

Esquemas (Principio VII): `dominio.opiniones_fotos` → `dominio` (contenido del negocio); bandera y tipo de evento → `public` (plataforma); RPC de la tienda → `publico`; RPC del panel → `public`; helpers → `private`; bucket y políticas → `storage`.

## Matriz pantalla↔criterios

| Ítem del prototipo / inventario | Criterio o decisión |
|---|---|
| `Opiniones.dc.html` · botón «Aceptar» | CA-404 |
| · botón «Rechazar» y campo «Motivo (opcional)» | CA-404 (ya existente) |
| · botón «Eliminar» y diálogo «Eliminar opinión» (Cancelar / Eliminar) | CA-405, CA-406 |
| · miniaturas de fotos y vista grande | CA-401 |
| · recuadro del cliente y compras / «No registra compras de este producto» | CA-402, CA-403 |
| · filtro Tienda (indicador de empresa) y contadores KPI | Empresa activa (sección), CA-407 |
| · pestañas Pendientes / Aceptadas / Rechazadas / Todas | Sin cambios (MSF-467) |
| `Consultas.dc.html` · columna «Origen» | CA-201 (valor «Error reportado») |
| · botón «Responder por ·» | CA-202 |
| · diálogo «Consulta de ·» | CA-201, CA-202 |
| Reportar error (ficha y carrito), campo de foto de la tienda | **Sin pantalla**: CA-101…CA-103 y CA-301 con componentes del template; diferencia anotada en el PR |
| Empresa activa | Sección «Empresa activa»; CA-204, CA-407; test que cambia de empresa |
