---
owner: tecnico
sources:
  - specs/20261005-document-rag-mechanism
  - apps/web/src/lib/documentosIa.ts
  - apps/web/src/pages/ia/documentos.tsx
  - supabase/migrations/20261005000001_rag_busqueda_documental.sql
  - supabase/migrations/20270507150000_activar_version_documento_valida_organizacion.sql
  - supabase/migrations/20270507180400_documentos_escritura_excluye_consulta.sql
  - supabase/migrations/20270507200100_borrar_fragmentos_si_dueno.sql
  - supabase/migrations/20270507900000_cupo_persistente_de_ia_por_usuario_y_hora.sql
  - supabase/functions/preguntar-documentos/handler.ts
  - supabase/functions/indexar-documento/handler.ts
  - supabase/functions/indexar-documento/cupo.ts
  - supabase/functions/indexar-documento/fragmentos.ts
  - supabase/functions/indexar-documento/consultas.ts
revisada: 2026-11-29
---

# Documentos IA (búsqueda documental)

Pantalla **IA › Documentos** (`/ia/documentos`): la organización sube documentos propios y les
pregunta en lenguaje natural; la respuesta cita el documento de origen. Spec:
`specs/20261005-document-rag-mechanism/spec.md`.
El bucket, los permisos y la indexación están en la migración
`20261005000001_rag_busqueda_documental.sql`.

## Qué se sube y con qué reglas (MSF-699)

| Regla | Valor | De dónde sale |
|---|---|---|
| Formatos | `.txt`, `.pdf`, `.docx` | `apps/web/src/lib/documentosIa.ts` (`EXTENSIONES`) |
| Tamaño máximo | 20 MB | el mismo límite del bucket `documentos-rag` (`file_size_limit = 20971520`) |
| MIME | `text/plain`, `application/pdf`, MIME de Word | `allowed_mime_types` del bucket |

El archivo se **valida en el navegador antes de tocar la base**: si el formato no está admitido,
si está vacío o si pesa más de 20 MB, la pantalla lo dice y **no crea el documento ni sube
nada**. El `accept` del selector es solo una sugerencia (el navegador deja elegir cualquier
archivo): la validación real es la del código. El `content-type` con el que se sube es el del
bucket para la extensión del archivo, no el que informa el navegador.

## Sin documentos huérfanos

La subida son tres pasos: crear el documento → subir el objeto a Storage → registrar la versión.
Si algo falla en el medio, se deshace lo que **ese** intento creó:

- Si falla la subida o el registro de la versión, se borra el objeto del bucket y la fila de
  `documentos` que se había creado. No queda un documento sin versión ni un objeto que ninguna
  versión referencia (esa última purga no la puede alcanzar `eliminar_documento`, que solo
  borra los objetos listados en `versiones_documento`).
- Si falla la indexación, la versión ya quedó registrada: se conservan el documento, la versión
  y el objeto. La versión queda en `fallida` con su motivo (es el estado que deja la Edge
  Function `indexar-documento`).
  Desde el lote de endurecimiento, solo los errores permanentes (documento sin texto o con más de 2000 fragmentos)
  dejan la versión `fallida`; un fallo transitorio (proveedor, descarga) la deja `procesando`, y una invocación
  duplicada recibe 409 sin pisar la versión activa. Pasados 15 minutos la pantalla muestra «Se interrumpió el procesamiento»
  con el botón Reintentar (reintento manual; existe `public.liberar_versiones_documento_atascadas`, que marca `fallida` las versiones atascadas, pero no está agendada). Los fragmentos son únicos por `(version_id, orden)`. Un 42501 al activar deja la versión `fallida`. Ver [funciones-edge-endurecimiento.md](funciones-edge-endurecimiento.md).

**Tope de indexaciones (lote 92).** Cada indexación gasta embeddings del proveedor de IA, así que `indexar-documento` limita a **20 indexaciones por
hora y usuario** (`INDEXAR_DOCUMENTO_LIMITE_HORA`, de 1 a 1000; un valor mayor, inválido o no positivo vuelve a 20) con el cupo persistente de la base
(`private.ia_cupo_uso`, funcionalidad `indexar-documento`). El uso se consume después de validar todo (permiso, versión, texto, política y credencial) y
justo antes de pedir los embeddings; un pedido inválido no lo gasta. Con el tope agotado responde 429 con `Retry-After` (expuesto por CORS con `Access-Control-Expose-Headers`, igual que en `preguntar-documentos`, para que el panel lo lea) («Indexaste demasiados
documentos en poco tiempo. Probá de nuevo más tarde.») y, si el cupo no se puede verificar, 503 sin gastar embeddings. En los dos casos la versión queda
`procesando` con el candado liberado, y «Reintentar» funciona pasada la hora; un reintento cuenta como otra indexación si llega a los embeddings.

La limpieza es *best effort*: si no se puede borrar, queda registrado en la consola y el mensaje
que ve el usuario sigue siendo el de la causa real. Nunca se borra un documento que ya existía
antes del intento (solo el que creó esta misma subida).

## Versiones

- «Actualizar» sube una **versión nueva** del mismo documento: la anterior queda `reemplazada` y
  la nueva `activa` (FR-003: la activación es atómica, nunca hay una ventana sin versión usable).
- El **nombre del documento sigue al archivo** que se subió: el servidor elige el parser por la
  extensión de `documentos.nombre`, así que un `.pdf` nuevo sobre un documento que era `.txt`
  se puede indexar. Si falla la actualización del nombre, la versión recién subida se marca `fallida` y no se invoca
  la indexación (no queda en `procesando`); si tampoco se puede marcar, el mensaje avisa que quedó sin procesar y que
  se reintente desde el historial (MSF-750).
- «Actualizar» y «Subir documento» no se mezclan: si se cancela el selector de archivos, la
  siguiente subida por «Subir documento» crea un **documento nuevo**, no una versión del anterior.

## Preguntas: límites antes de gastar crédito

`preguntar-documentos` rechaza o limita la pregunta **antes** de llamar al proveedor de IA (detalle en
`docs/funciones-edge-endurecimiento.md`, «Lote 90»):

| Situación | Respuesta |
|---|---|
| El método no es POST, el cuerpo no es JSON, la pregunta está vacía o pasa de 2000 caracteres, o `prepararInvocacion` rechaza la entrada | 400 |
| La organización no tiene la funcionalidad `busqueda-documental` | 403 (503 si no se pudo verificar) |
| El usuario ya hizo 30 preguntas en la hora (UTC) en curso (`PREGUNTAR_DOCUMENTOS_LIMITE_HORA`) | 429 con `Retry-After`; el contador está en la base (`private.ia_cupo_uso`) y no se reinicia al reciclarse la función |
| El proveedor o los embeddings no responden dentro del tope de la política (máximo 90 s) | 504 |

Los rechazos que ocurren **antes** del cupo no consumen ninguno: sin sesión válida (403), pedido inválido (400: método, cuerpo, pregunta vacía o de más de 2000 caracteres, entrada rechazada por `prepararInvocacion`), funcionalidad
apagada (403) o no verificable (503), política sin configurar (503), credencial que no se resuelve (500) y proveedor no soportado (501). El 429 tampoco suma.
En cambio, el 504 y los errores del proveedor (502) **sí** consumieron el uso: se consume un uso por pregunta justo antes del primer gasto de crédito (el
embedding) y no se reintegra. El cupo es por usuario, no por organización: una organización con N usuarios obtiene 30·N preguntas por hora. El
máximo configurable es 1000 por hora; un valor mayor, inválido o no positivo vuelve a 30.

## Errores que se muestran

| Situación | Qué ve el usuario |
|---|---|
| Falla la RPC que verifica la funcionalidad | «No pudimos verificar la búsqueda documental» con reintentar (no «todavía no está habilitada»: eso es otra cosa) |
| Falla la carga de la lista | «No pudimos cargar los documentos» con reintentar (no «Todavía no hay documentos») |
| El bucket rechaza el archivo | Mensaje en castellano; lo que se había creado se limpia |

## Aislamiento y permisos

- El navegador usa **la sesión del usuario**, nunca una service-role key: las policies de
  `documentos`, `versiones_documento` y del bucket acotan todo a la organización de la sesión
  (`private.organizacion_id()`), y la primera parte de la ruta en Storage es el id de la
  organización.
- La búsqueda documental es una **funcionalidad habilitada por organización**
  (`busqueda-documental`): si no está habilitada, la pantalla lo dice y no lista nada.
- Eliminar un documento purga de verdad: objetos de Storage, versiones y fragmentos indexados
  (`private.eliminar_documento`).

## Pruebas

- `apps/web/src/lib/documentosIa.test.ts`: formatos, tamaño (incluido el límite exacto), MIME.
- `apps/web/src/pages/ia/documentos.test.tsx`: archivo no admitido o muy grande sin tocar la
  base, limpieza del documento y del objeto cuando falla la subida o la versión, versión nueva
  que actualiza el nombre, cancelación del selector de «Actualizar» y errores de la RPC de
  funcionalidad y de la lista.

## Activación de una versión (MSF-652)

`public.activar_version_documento(p_version_id)` (la llama `indexar-documento` con la sesión de quien subió el archivo) valida, desde `20270507150000`: que la versión pertenezca a la organización del llamador (versión inexistente, ya procesada o de otra organización dan el mismo error genérico `22023`), que la funcionalidad `busqueda-documental` esté habilitada y que el llamador sea quien subió la versión o un administrador de la organización (`42501` si no). `anon` no ejecuta la RPC. Prueba: `supabase/tests/database/activar_version_documento_valida_organizacion.test.sql`.

## Escritura de documentos: Consulta no escribe (lote 32 · MSF-651)

Regla: **el rol Consulta no sube, modifica ni borra documentos de la búsqueda documental**; los demás roles (Administrador, Operador,
Mostrador, Depósito, Administración, Técnico) siguen operando como hasta ahora. Desde `20270507180400` las políticas de escritura de
`public.fragmentos_indexados`, `public.documentos`, `public.versiones_documento` y las de insert/delete del bucket `documentos-rag`
exigen `private.puede_gestionar_documentos()` (miembro activo con rol distinto de `consulta`, o superadmin con organización activa);
`private.eliminar_documento` (la RPC `eliminar_documento`) rechaza con `42501` a Consulta. La lectura y la búsqueda no cambian.

La función Edge `indexar-documento` escribe y borra los fragmentos con el **cliente de servicio**, pero solo después de la
autorización que ya hace con el JWT del usuario (funcionalidad, RLS sobre la versión, permiso y reclamo propio) y acotada a esa
versión: relee la versión por RLS y exige que los fragmentos sean de esa versión y de su organización (el handler no cambió de
orden). `service_role` tiene grants explícitos sobre `fragmentos_indexados`. La pantalla distingue «No tenés permiso para subir
documentos» (403/42501/RLS) del error de conexión. Pruebas: `lote32_documentos_escritura_consulta.test.sql`.

**Límite de la pantalla** (MSF-651): el contexto del panel solo distingue `administrador` y `miembro`, no el rol fino (Consulta), así que el botón «Subir documento» sigue visible para Consulta; al intentar subir recibe «No tenés permiso para subir documentos» (probado en `documentos.test.tsx`). Ocultarlo exige exponer el rol fino al cliente (lote de UI). La base manda: la lista blanca de roles escritores (`administrador`, `operador`, `mostrador`, `deposito`, `administracion`, `tecnico`; `consulta` y el heredado `miembro` no escriben) y, en la función Edge, un reclamo que afecta 0 filas por falta de permiso responde el mismo 403 que una versión inexistente o ajena (no un 409 «ocupado»). El borrado de fragmentos con el cliente de servicio no es un `delete` directo: llama a la RPC `public.borrar_fragmentos_si_dueno(version_id, organizacion_id, reclamo)` (migración `20270507200100`; envoltorio de `private.borrar_fragmentos_si_dueno`, `security definer`, `search_path = ''`, solo `service_role`). Esa función comprueba y borra en **una sola transacción**: borra solo si la versión es de esa organización, no está `activa` y no fue retomada por otra invocación (`procesando` con un `motivo_error` distinto del reclamo propio); devuelve `true` si era dueña y `false` si no (no borra nada). El cliente la invoca desde `supabase/functions/indexar-documento/consultas.ts` y `fragmentos.ts` solo tras releer la versión por RLS. Prueba: `supabase/tests/database/borrar_fragmentos_si_dueno.test.sql`.
