---
owner: plataforma
sources:
  - specs/20270328-100000-opiniones-de-productos
  - supabase/migrations/20270341000000_opiniones_producto.sql
  - supabase/migrations/20270341000100_opiniones_validacion.sql
  - supabase/migrations/20270341000200_opiniones_moderacion_rpc.sql
  - supabase/migrations/20270710000000_opiniones_eliminar_y_compras.sql
  - supabase/migrations/20270419000000_opiniones_cliente_rpc.sql
  - supabase/migrations/20270419000100_opiniones_lectura_publica.sql
  - supabase/migrations/20270419000200_opiniones_fusion_clientes.sql
  - supabase/migrations/20270507000001_opiniones_resumen_indice.sql
  - apps/web/src/pages/opiniones
  - apps/web/src/pages/tienda-publica/opiniones
  - apps/web/src/lib/opiniones.ts
  - apps/web/src/lib/tiendaOpiniones.ts
  - apps/web/src/lib/estadoOpinion.ts
---

# Revisión de seguridad · Opiniones de productos (MSF-467)

Revisión de seguridad de la épica **MSF-467** «Tiendas online · Opiniones» (spec `specs/20270328-100000-opiniones-de-productos/`), hecha en la tarea de cierre **T029**. La guía funcional es [`tienda-opiniones.md`](./tienda-opiniones.md); acá solo va lo que importa para seguridad.

**Revisado**: la implementación completa de las cuatro historias de la épica (F-OPI-01 moderación, F-OPI-02 opinar, F-OPI-03 leer, y el cierre), tal como quedó mergeada en `dokploy` (PR #1044 y PR #1058), contra los requisitos de la spec (RF-OPI-1 a RF-OPI-21, CA-OPI-1 a CA-OPI-13) y sus criterios de éxito (SC-001 a SC-004).

**Veredicto**: **aprobada con dos hallazgos menores (H-1 y H-2), los dos corregidos** en este mismo cierre (`20270507000001_opiniones_resumen_indice.sql` y `apps/web/src/lib/opiniones.ts`). No queda ningún hallazgo abierto de la épica. Los riesgos que no se corrigen están declarados abajo como **aceptados**, con su mitigación.

## Modelo de tenencia y de propiedad (lo primero que hay que tener claro)

| Objeto | Dueño | Identidad de quien opera |
|---|---|---|
| `dominio.opiniones_producto` | La **cuenta web** (`cuenta_cliente_id`), dentro de una **tienda** (`empresa_id`) de una **organización** (`organizacion_id`) | En la tienda: `private.cuenta_de_tienda(host)` (sale de `auth.uid()`; nunca del navegador). En el panel: `private.organizacion_id()` + `private.es_administrador_de(org)`. |
| Las siete RPC de la épica | Superficie del panel (`public`) o de la tienda (`publico`) | Ninguna recibe `cliente_id`, `cuenta_id`, `empresa_id` ni `organizacion_id` del cliente: la única excepción es `listar_opiniones(p_empresa_id)`, que **valida que la tienda sea de la organización de la sesión** (42501 si no). |

La tabla tiene FK compuestas `(cuenta_cliente_id, organizacion_id, empresa_id)` → `public.cuentas_cliente`, `(empresa_id, organizacion_id)` → `dominio.empresas` y `(producto_id, organizacion_id)` → `dominio.productos`, todas `on delete cascade`: **una fila no puede mezclar organizaciones ni apuntar a una tienda distinta de la de su cuenta**.

## Barreras revisadas

| # | Amenaza | Barrera (dónde vive) | Prueba |
|---|---|---|---|
| 1 | Lectura o escritura de la tabla desde el navegador | `dominio.opiniones_producto` tiene **RLS activada sin políticas** y **ningún privilegio** para `anon`, `authenticated` ni `public`: solo escriben y leen las RPC `security definer`. `service_role` conserva el patrón de las tablas operativas de `dominio` (siembra, E2E, workers) | pgTAP `opiniones_privilegios.test.sql`, `opiniones_producto.test.sql`, `rls_en_toda_tabla`, `privilegios_anon_endurecidos` |
| 2 | Escalada de privilegios en la moderación | `public.listar_opiniones` y `public.moderar_opinion` exigen Administrador (`private.es_administrador_de`); para cualquier otro rol responden **42501**. `moderar_opinion` además acota por organización (`o.organizacion_id = v_org`): una opinión de otra organización no se encuentra | pgTAP `opiniones_moderacion.test.sql` (miembro, cuenta web y administrador de otra organización) |
| 3 | IDOR en la moderación | `moderar_opinion` recibe el `id` del navegador pero **carga la fila con el filtro de organización** y la bloquea (`for update`): lo de otra organización responde `no_encontrada`, y lo que cambió desde que la pantalla la mostró responde `conflicto` (`PT412`, antes `40001`) | pgTAP `opiniones_moderacion.test.sql` |
| 4 | Filtración entre tiendas (D8) | La identidad de tienda sale del **host** (`private.cuenta_de_tienda(host)`), nunca del navegador; la lectura pública resuelve la empresa por el host y filtra por `empresa_id` y `organizacion_id`. Cada opinion pertenece a la tienda de su cuenta | pgTAP `opiniones_lectura.test.sql`, `opiniones_cliente.test.sql` (tienda A vs. B) |
| 5 | Que el cliente publique sin moderar (RF-OPI-2) | Ninguna RPC del cliente recibe ni escribe `estado`: `guardar_opinion_por_dominio` nace siempre `pendiente` y editar una aceptada o rechazada la devuelve a `pendiente`. Solo `moderar_opinion` (Administrador) cambia el estado | pgTAP `opiniones_cliente.test.sql`, `opiniones_moderacion.test.sql` |
| 6 | Exposición de datos personales en público (D9) | La RPC de lectura devuelve una **lista blanca** de claves por fila (`id`, `nombre_pila`, `puntuacion`, `comentario`, `fecha`, `es_mia`): nunca apellido, correo, teléfono, estado, motivo ni identificadores. El nombre público es **la primera palabra** del nombre del cliente (≤ 30 caracteres), calculada al leer | pgTAP `opiniones_lectura.test.sql` (claves exactas por fila y ausencia de ids y correos) |
| 7 | Que un usuario vea lo que otro escribió | «Mis opiniones» y el borrado filtran por `cuenta_cliente_id` **y** organización **y** tienda; borrar una opinión ajena no la toca (y responde `ok` para no revelar su existencia) | pgTAP `opiniones_cliente.test.sql` |
| 8 | Texto no confiable (XSS) | El servidor valida el texto (`private.validar_texto_opinion`: 10–1.000 caracteres, sin caracteres de control, sin marcas de dirección o de ancho cero, **sin enlaces**); el front **nunca** lo interpreta como HTML: se pinta como nodo de React (`dangerouslySetInnerHTML` no aparece en la app) | pgTAP `opiniones_validacion.test.sql`; Vitest `OpinionesProducto.test.tsx` (un `<script>` se muestra literal) |
| 9 | Escalada por `security definer` | Las RPC son `security definer` con `search_path = ''`, sin SQL dinámico; los helpers de `private` no tienen `execute` para la API; cada RPC lleva `revoke … from public, anon` y `grant execute` explícito (las de lectura, además, a `anon`) | pgTAP `opiniones_privilegios.test.sql`; `privilegios_anon_endurecidos` |
| 10 | Abuso de cuota (D12) | Límite por visitante con el HMAC ya revisado (`private.visitante_publico` + `private.registrar_pedido_publico`): **10 llamadas por minuto** al escribir y **30** al leer, con claves propias (`opinion|escritura|…`, `opinion|lectura|…`). Las llamadas inválidas también cuentan (el cupo se consume antes de validar) y sin IP la cuota es única y falla cerrada | pgTAP `opiniones_limites.test.sql` |
| 11 | Inundación de opiniones | Topes por cuenta: **50 opiniones** y **10 pendientes** a la vez, contados sobre los productos **visibles hoy**; un lock por cuenta evita que dos altas simultáneas los superen | pgTAP `opiniones_cliente.test.sql` |
| 12 | Que la bandera apagada deje algo visible | Apagada: las RPC del cliente responden `sin_acceso` sin tocar datos, la lectura devuelve lista vacía y el panel solo permite **rechazar** (aceptar → 55000). En la base la comprueba la función, no el front | pgTAP `opiniones_bandera.test.sql`, `opiniones_moderacion.test.sql` |
| 13 | Fuga en la fusión de clientes | `public.fusionar_clientes` (Administrador) reasigna las opiniones a la cuenta que se mantiene **de la misma tienda** antes de dar de baja la otra, y conserva la más reciente cuando chocan; la respuesta de la función no cambia | pgTAP `opiniones_fusion.test.sql` |
| 14 | Enumeración de productos y de tiendas | Producto inexistente, oculto, inactivo, de otra tienda u otra organización responden **todos** `no_encontrado`; el host desconocido, la empresa desactivada y la tienda pausada responden **todos** `error` | pgTAP `opiniones_lectura.test.sql` |
| 15 | Filtrar datos por el motivo de rechazo | El motivo (≤ 200) se valida con las mismas reglas que el comentario (sin enlaces, sin saltos de línea) y solo lo ve el cliente autor y el administrador | pgTAP `opiniones_moderacion.test.sql`; Vitest `list.test.tsx` |
| 16 | Auditoría sin datos sensibles | El evento de Actividad (`opinion.aceptada`, `opinion.rechazada`, `opinion.eliminada`) lleva **producto y puntuación, nunca el texto ni el motivo**, y está declarado como no sensible | pgTAP `opiniones_privilegios.test.sql` |

## Hallazgos menores y su resolución

- **H-1 · El resumen de la ficha hacía un escaneo completo del producto en cada visita** (límites / agotamiento de recursos).
  El promedio y la cantidad se recalculaban en **cada** llamada (también en cada «Cargar más») uniendo además `public.cuentas_cliente` y `dominio.clientes`: esas uniones son redundantes (las FK ya garantizan que la cuenta y el cliente existen), pero obligaban a leer el heap de cada opinión aceptada del producto, y con el cupo de 30 llamadas por minuto por visitante el costo se multiplicaba.
  **Resuelto** en `20270507000001_opiniones_resumen_indice.sql`: el resumen se calcula solo sobre `dominio.opiniones_producto` y se agrega el índice parcial cubriente `opiniones_producto_resumen_idx (empresa_id, organizacion_id, producto_id) include (puntuacion) where estado = 'aceptada'`, para que la agregación sea *index-only*. **El resultado no cambia**: son las mismas aceptadas de ese producto en esa tienda. Vigila: pgTAP `opiniones_resumen.test.sql`.
- **H-2 · El cliente del panel confiaba en la forma de la respuesta** (texto no confiable / disponibilidad).
  `listarOpiniones` se hacía cargo de las filas tal como venían: una fila con un `comentario` que no fuera texto rompía el render de la pantalla de moderación (React no puede pintar un objeto) y una fila con un estado desconocido se pintaba sin etiqueta.
  **Resuelto** en `apps/web/src/lib/opiniones.ts`: la fila se valida antes de mostrarse (id, tienda, cliente, producto y fechas presentes; puntuación entera de 1 a 5; estado conocido; y el comentario y los tres nombres —empresa, cliente y producto— tienen que ser texto, igual que el motivo cuando viene) y, si no cumple, **se descarta** en lugar de romper la pantalla o ofrecerse para moderar. Mismo criterio que el cliente de la tienda (`tiendaOpiniones.ts`). Vigila: Vitest `opiniones.test.ts`.
- **H-3 · Los estados de una opinión tenían dos dueños** (consistencia): el panel (`lib/opiniones.ts`) y la tienda (`lib/tiendaOpiniones.ts`) tenían cada una su lista de estados; si se agregaba un estado y se actualizaba solo una, el panel **descartaba en silencio** (sin error) toda opinión con el estado nuevo.
  **Resuelto** en `apps/web/src/lib/estadoOpinion.ts`: la lista y el tipo viven en un solo módulo (`esEstadoOpinion`) y los dos lados lo usan; un estado nuevo se agrega una sola vez. Vigila: Vitest `opiniones.test.ts` (el panel descarta un estado desconocido) y `tiendaOpiniones.test.ts` (la tienda lo trata como pendiente).

## Riesgos aceptados (no se corrigen; con su mitigación)

- **El filtro de enlaces es una heurística**: no detecta ofuscación («ejemplo punto com», «ejemplo(.)com»), homógrafos cirílicos ni TLD fuera de la lista cerrada. **Mitigación**: la moderación previa es la defensa real (el administrador ve el texto antes de que se publique) y el filtro rechaza además una banda amplia de enlaces «normales». Detalle en [`tienda-opiniones.md`](./tienda-opiniones.md#limitación-del-filtro-de-enlaces).
- **La cuota por visitante es por IP y host**: muchas personas detrás de la misma IP (NAT, oficina, empresa) comparten el cupo de 10 escrituras por minuto, y sin cabecera `x-forwarded-for` todas comparten una sola cuota («sin-ip», falla cerrada). **Mitigación**: es el mismo limitador ya revisado de la tienda (MSF-946) y el cupo es holgado para el uso real.
- **`service_role` conserva privilegios sobre la tabla** (siembra, E2E y workers): puede leer y escribir opiniones sin pasar por la moderación. **Mitigación**: es el patrón de las tablas operativas de `dominio` y `service_role` nunca está en el navegador.
- **La bandera es legible por cualquier usuario autenticado** (`public.banderas_plataforma`): se puede saber qué banderas están encendidas. **Mitigación**: no es información sensible (son interruptores de producto, no secretos) y el front solo usa el valor para decidir si dibuja el bloque; el servidor sigue imponiendo el comportamiento.

## Pendientes que NO son de esta épica

- **Encender la bandera fuera de dev** (staging o producción) requiere una decisión nueva de Nicolás (D11): el script `scripts/tienda-opiniones-dev.mjs` **se niega** a operar fuera de dev a propósito.
- **Las respuestas del comercio** a las opiniones (el ticket las pedía y la decisión del 2026-11-15 solo cubre moderar) siguen **fuera de alcance**: son una columna nueva y una RPC nueva, no un ajuste de seguridad.

## Modelo de amenazas · «Reportar un error» (MSF-1091 · MSF-1092)

`publico.reportar_error_por_dominio` es una **ampliación declarada del catálogo de `anon`** (hoy `crear_consulta_publica` es solo `service_role`): escribe directo en `dominio.consultas`. La lista permitida de `seguridad_global_higiene_base.test.sql` y de `lote42_superficie_global_seguridad.test.sql` la nombra de forma explícita, junto con `capacidades_reportar_error_por_dominio`.

| Amenaza | Mitigación |
|---|---|
| Inundar la bandeja (spam) | Bandera apagada por defecto; 3 por minuto por visitante (HMAC de la IP del proxy de confianza + host, clave propia); tope de 200 reportes guardados por tienda en 24 h; sin IP el cupo es único (falla cerrada) |
| Elegir la tienda de otro | La RPC no recibe empresa ni organización: sale del host; host desconocido o empresa desactivada = el mismo `sin_acceso`, antes de validar datos (no se sondean dominios) |
| Atribuir el reporte a un producto ajeno | `producto_id` se ignora si no es visible en esa tienda (`private.catalogo_tienda_efectivo`) |
| XSS / enlaces de phishing en la descripción | Mismas reglas de texto que opiniones (sin enlaces, control ni marcas de dirección); la bandeja y la tienda pintan siempre como texto |
| Datos personales sin necesidad | Nombre y contacto opcionales; contacto con formato de correo o teléfono (no se acepta una URL); retención y supresión de titular cubren las filas `error` |
| Filtrar errores internos | El `exception when others` registra solo `sqlstate`, nunca `sqlerrm` |
| Exposición de rutas | No hay archivos en el reporte (sin foto) |


## Modelo de amenazas · Fotos en las opiniones (MSF-1091 · MSF-1094)

Las fotos viven en el bucket **privado** `opiniones-fotos` y en `dominio.opiniones_fotos` (RLS sin acceso para `anon`/`authenticated`, solo `service_role`). **Ninguna RPC devuelve rutas a un navegador**: las de la cuenta (`publico.reservar_/confirmar_/quitar_foto_opinion_por_dominio`, solo `authenticated`) devuelven a lo sumo `foto_id` y `orden`; la ruta la obtiene solo la Edge Function `opinion-foto` con `service_role` (`public.ruta_foto_opinion`, `public.foto_opinion_para_firmar`, `public.limite_foto_visitante`, `public.rutas_fotos_vigentes` y `public.organizacion_del_administrador`, todas cerradas a `anon` y `authenticated`).

| Amenaza | Mitigación |
|---|---|
| Ver una foto de una opinión no aprobada | La URL firmada (60 s) solo se emite con la opinión `aceptada` en la tienda del host y la bandera encendida; la dueña ve las suyas con su JWT. Inexistente, de otra tienda, pendiente, rechazada, sin confirmar o bandera apagada responden el mismo 404 sin cuerpo |
| Subir contenido peligroso (SVG, GIF, polyglot, script) | Tipo por **firma de bytes** (JPEG/PNG/WebP): se rechazan SVG, GIF y RIFF que no es WebP; en JPEG se descarta todo lo posterior al primer EOI; PNG y WebP rechazan los datos pegados al final. El servidor fija nombre y `Content-Type`. Los cuerpos de DQT/DHT/DAC/DRI/DNL/SOS/SOF y los datos de entropía se conservan sin inspección de contenido (con el largo fijo validado donde corresponde: DRI y DNL = 4, SOS = 6 + 2·Ns, SOF = 8 + 3·Nf) |
| Filtrar ubicación del autor (EXIF) | La función saca los metadatos antes de guardar. En JPEG usa una lista de permitidos estricta: conserva los segmentos estructurales (SOFn, DHT, DAC, DQT, DRI, DNL, SOS), APP0 JFIF solo de 16 bytes y sin miniatura y APP14 Adobe de largo exacto; descarta todos los demás APPn (**incluido APP2/ICC**), los comentarios y los JPGn (F0-FD), también entre scans, y rechaza el archivo ante cualquier otro marcador reservado o desconocido. Solo reescribe un APP1 mínimo con el tag Orientation (sin GPS, fecha ni miniatura) para que la foto no se vea rotada. En JPEG todo lo posterior al primer EOI real se descarta siempre (segunda imagen MPF, trailers Samsung SEF, Motion Photo con video). En PNG quita `eXIf` y los textos, y en WebP `EXIF` y `XMP `. **Compromiso aceptado:** al descartar el perfil ICC (cuerpo opaco y sin tope), las fotos de gama amplia (p. ej. Display P3) pueden verse algo menos saturadas |
| Agotar almacenamiento o memoria | Máximo 3 por opinión (atómico: bloqueo de la fila y `unique (opinion_id, orden)`), 5 MB con lectura que aborta el flujo, cupo de 20 reservas por minuto por cuenta; las reservas sin confirmar de más de 10 min no ocupan lugar |
| Subir a una opinión ajena o desde otra tienda | `private.cuenta_de_tienda` con `auth.uid()`; cuenta ajena, suspendida, de otra tienda o sesión del panel reciben el mismo `sin_acceso` |
| Escribir en el bucket sin pasar por la función | `storage.objects` no tiene políticas de `insert`/`update`/`delete` para `anon` ni `authenticated`; solo el Administrador de la organización puede listar (`select`) |
| Confirmar una foto sin archivo | `publico.confirmar_foto_opinion_por_dominio` verifica que exista el objeto en `storage.objects` (bucket `opiniones-fotos`, ruta `<organización>/<empresa>/<opinión>/<foto>.<extensión>`) antes de marcarla confirmada; si no existe responde `invalido` y la reserva sigue. Como solo la función de borde puede crear ese objeto, una cuenta no puede confirmar fotos propias sin pasar por la validación de bytes |
| Borrar archivos ajenos con la acción `borrar` | `publico.quitar_foto_opinion_por_dominio` responde `{estado:'ok', borrada:true}` solo si borró una fila de la propia cuenta; para una foto ajena o inexistente responde `ok` con `borrada:false` (sin distinguirlas) y la función de borde borra el objeto únicamente con `borrada === true` |
| Enumerar fotos / abusar de la firma | 60 firmas por minuto por visitante (HMAC de la IP del proxy de confianza); sin IP, falla cerrada (429 sin firmar) |
| Archivos huérfanos (opinión, cuenta o producto eliminados) | Barrido de la función: `service_role` global o Administrador limitado al prefijo de su organización, nunca `anon`; solo borra archivos sin fila vigente. Lista el bucket primero y lee las rutas vigentes después (por igualdad exacta contra un conjunto), así una subida concurrente confirmada entre ambas lecturas no se borra. **Estado en esta fase:** el barrido existe y está probado, pero se invoca a pedido (`service_role` o Administrador); lo dispara la acción «Eliminar» del panel (MSF-1095) y su programación periódica queda como pendiente trazado. Hasta entonces los huérfanos **no** se borran solos |
| Fotos fuera de la exportación o de la supresión | Entran en la exportación total (una fila por columna en `private.exportacion_total_columnas`) y se borran por cascada con la opinión |

**Riesgo aceptado**: `quitar` solo actúa sobre filas de la propia cuenta, de modo que no es un vector de abuso más allá de lo que la cuenta ya puede hacer con sus propias fotos; `confirmar` queda acotado por la verificación del objeto.

**Límite aceptado**: una URL ya firmada sigue viva hasta 60 s después de rechazar la opinión o volverla a pendiente. **No verificado en un runtime real**: la función se probó con `node --test` y dobles; la subida contra Storage y la firma real se validan al servir la función en dev.

> **Lote 106 (MSF-1002):** los módulos de la tienda que este documento describe usan ahora `lib/supabaseTienda.ts` en lugar de `lib/supabase.ts`: un visitante sin sesión resuelve las RPC anónimas y la firma de imágenes con `fetch` directo, y el cliente real de supabase-js se carga solo con sesión o enlace de Auth. El comportamiento y los contratos no cambian; ver [Tienda en celular](tienda-movil.md).

## Modelo de amenazas · Moderación con datos de compra y eliminar (MSF-1091 · MSF-1095)

| Amenaza | Mitigación |
|---|---|
| Que otro rol (o un cliente con cuenta web) liste opiniones, vea datos de compra o elimine | `listar_opiniones` y `eliminar_opinion` son `security definer` con `private.es_administrador_de(organizacion)` dentro de la función (`42501` para otro rol); `anon` y `public` sin `execute` (pgTAP `opiniones_eliminar_y_compras.test.sql`) |
| Ver o eliminar opiniones, fotos o compras de otra organización | Todo filtra por `organizacion_id` de la sesión; el Administrador de otra organización obtiene `no_encontrada` y ninguna fila |
| Mezclar compras de otro cliente u otra organización | `private.compras_de_opinion` filtra por `organizacion_id` + `cliente_id` + `producto_id` del comprobante; sin `execute` para la API (solo la llama `listar_opiniones`) |
| Filtrar datos personales (nombre, correo, compras) fuera del panel | Solo salen por `listar_opiniones`; no entran en el evento de Actividad ni en logs y nunca llegan a la tienda (las RPC de `publico` no los leen) |
| Obtener la ruta de una foto | `listar_opiniones` y `eliminar_opinion` devuelven a lo sumo `foto_id` y `orden` (pgTAP: la respuesta no contiene rutas). El panel lista la carpeta de la opinión en el bucket y firma con la política `select` de `storage.objects` (solo el Administrador de la organización del primer segmento de la ruta) |
| Eliminar una opinión que otra persona acaba de editar | Bloqueo optimista con `actualizada_en` (`PT412`): no se pisa; el panel avisa y recarga |
| Archivos huérfanos tras eliminar | La cascada borra las filas de fotos; los archivos los borra el barrido de `opinion-foto` (Administrador limitado a su organización, solo archivos sin fila vigente), que la pantalla dispara al confirmar. Si el barrido falla queda para el siguiente (riesgo aceptado: el archivo huérfano no es accesible, no tiene fila y nunca se firma) |
| Eliminar o rechazar con los datos de la tienda anterior al cambiar la empresa activa | El diálogo abierto se cierra con aviso y la lista se reinicia (Vitest con cambio de empresa) |
| Texto de la opinión, nombre o correo interpretados como HTML | La pantalla los pinta como texto (React); el cliente del panel descarta filas fuera del contrato (Vitest con `<img onerror>` y `<script>`) |
