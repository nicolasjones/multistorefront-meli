---
owner: plataforma
sources:
  - supabase/migrations/20270613000000_control_publicaciones.sql
  - supabase/migrations/20270613000100_control_publicaciones_rpc.sql
  - supabase/migrations/20270613000200_control_publicaciones_exportacion_total.sql
  - supabase/migrations/20270613000300_control_publicaciones_consulta.sql
  - supabase/migrations/20270613000350_control_publicaciones_historial_consulta.sql
  - supabase/migrations/20270613000355_control_publicaciones_productividad.sql
  - supabase/migrations/20270613000400_control_publicaciones_importacion.sql
  - supabase/migrations/20270702000000_control_publicaciones_codigo_web.sql
  - supabase/migrations/20270702000100_codigo_web_valor_esperado_y_rastro.sql
  - apps/web/src/lib/exportarPublicacionesControl.ts
  - apps/web/src/lib/importarPublicacionesControl.ts
  - apps/web/src/pages/mercado-libre/control-publicaciones
---

# Control de publicaciones de Mercado Libre (MSF-1127)

Registro manual de las publicaciones subidas o vinculadas, sin integración con Mercado Libre. Spec: `specs/MSF-1127-control-de-publicaciones/`. Manual de usuario: [Control de publicaciones](producto/mercado-libre-control-de-publicaciones.md).

## Modelo (esquema `dominio`)

- `cuentas_control_publicaciones`: cuentas de Mercado Libre por empresa (nombre normalizado único, tope de 200 por empresa). No hay pantalla de cuentas: se crean al registrar.
- `publicaciones_control`: una fila por publicación (producto, cuenta, acción, cantidad, «suma stock», estado, referencia normalizada). `fecha` (día de Buenos Aires) y `cargado_por` los fija el servidor y no se pueden cambiar; no admite `DELETE`.
- `bitacora_control_publicaciones`: inmutable (trigger que rechaza `UPDATE` y `DELETE`); una fila por alta y por edición con cambios.

## RPC (esquema `public`, `security definer`, `search_path = ''`)

| Función | Nivel en `mercado_libre` | Uso |
|---|---|---|
| `guardar_publicacion_control` | `edicion` | Alta y edición (bloqueo optimista por `updated_at`, tope de 120 cambios por minuto) |
| `listar_publicaciones_control`, `contar_publicaciones_control` | `lectura` | Registro con cursor `(fecha desc, created_at desc, id desc)` (lo recién cargado queda arriba; un cursor a medias da `22023`) y filtros |
| `listar_historial_control`, `contar_historial_control` | `lectura` | Historial con cursor `(created_at desc, id desc)` (entero o ninguno: a medias da `22023`), filtros de empresa, persona (quien actuó), cuenta, período y Desde–hasta con la fecha de Buenos Aires del evento; devuelve el texto de «Qué hizo» ya armado y el nombre visible, nunca el correo |
| `sugerir_cuentas_control`, `personas_control_publicaciones` | `lectura` | Opciones de los filtros y del diálogo (Persona del Registro: quienes cargaron) |
| `productividad_control` | `lectura` | Por persona (quien cargó): Cargadas, Subidas, Vinculadas, Pendientes de publicar (estado «Publicar»), Unidades (suma de cantidades) y Comparación (cargadas de la persona sobre el total filtrado; la suma de las personas mostradas es 1). Mismos filtros que el Registro salvo estado y búsqueda (empresa, persona, cuenta, período y Desde–hasta sobre la fecha de la publicación); solo personas con publicaciones en el filtro; cálculo en SQL al leer, sin tabla de totales; índice `(organizacion_id, empresa_id, cargado_por, fecha)` |
| `exportar_publicaciones_control` | `lectura` | Lotes de hasta 1000 filas del Registro filtrado igual que `listar_publicaciones_control` (mismo cursor); **cada lote** deja un evento de Actividad `publicacion_control.exportada` con el **conteo** de sus filas (nunca productos ni referencias): el cursor lo manda el cliente, así que atar el evento al primer lote se eludía con un cursor forjado; la suma de los eventos es el total exportado. Las celdas de texto que empiezan con `=`, `+`, `-`, `@`, tab o retorno salen con un apóstrofo previo (lo hace el navegador al armar el archivo; la RPC devuelve el texto tal cual) |
| `validar_importacion_control` | `edicion` | Vista previa de la importación (no escribe; hasta 2000 filas): por fila `valida`, `existe` o `error` con su motivo y cuántas cuentas nuevas se crearían |
| `importar_publicaciones_control` | `edicion` | Carga una tanda (hasta 200 filas), atómica e idempotente, bajo el mismo lock por empresa que `guardar_publicacion_control`; el servidor **revalida cada fila** con el mismo evaluador (`private.evaluar_importacion_control`) que la vista previa. Conserva la fecha del Excel (no futura), deja `Importó la publicación` en el historial a nombre de quien importó y guarda al responsable en la fila. Tope por persona: 2000 filas cada 10 minutos (sobre el historial, serializado por persona con un lock para que tandas en paralelo de varias empresas no lo superen). Un evento `publicacion_control.importada` por tanda, solo con conteos |
| `personas_historial_control` | `lectura` | Opciones del filtro Persona del Historial: quienes actuaron (editaron, cambiaron el estado o importaron), aunque nunca hayan cargado una publicación |

Todas se acotan a las empresas accesibles de la organización; una empresa, producto o cuenta ajenos contestan igual que «no existe» (`PT404`). `anon` no ejecuta ninguna. Ninguna lee ni escribe tablas de stock: «Suma stock» es una marca.

## «Código web» (fidelidad con el prototipo)

El dato es el del producto (`dominio.productos.codigo_web`, MSF-1106). `20270702000000_control_publicaciones_codigo_web.sql` suma `producto_codigo_web` al final de `listar_publicaciones_control` y `exportar_publicaciones_control` (con `drop` y `create`, mismos argumentos) y lo agrega a la búsqueda de las tres consultas. El diálogo lo lee de `dominio.productos` y, solo si cambió y hay edición en Productos, lo guarda con `guardar_codigo_web` después de guardar la publicación; si esa segunda escritura falla, la publicación queda guardada y se avisa. El panel puede publicarse antes que la migración: la columna queda vacía y la búsqueda por código web no encuentra hasta que se aplica.

Reglas de escritura (`20270702000100_codigo_web_valor_esperado_y_rastro.sql`): sin ver la fila del producto (sin permiso de Productos) se muestra el código que trae la publicación, de solo lectura, y nunca se escribe. Antes de escribir se relee y además se envía `p_esperado` a `guardar_codigo_web` (PT412 si otra persona lo cambió; si la función todavía no lo acepta, se reintenta sin él). El cambio hecho desde esta pantalla avanza `updated_at` del producto y deja `producto.editado`; la ficha y el alta del producto (sin `p_esperado`) no suman un segundo evento. El aviso de un código no guardado dice el producto y lo escrito. «Exportar» sin filas no descarga y lo avisa.

## Pantalla

`/mercado-libre/control-publicaciones` (menú Canales). Pestañas (dibujadas como chips) **Registro**, **Historial** y **Productividad**, con «Importar Excel», «Exportar» y «+ Registrar publicación» en las tres, y los mismos filtros de empresa, persona, cuenta, período y Desde–hasta; el Historial y la Productividad no usan estado ni búsqueda y son de solo lectura (el historial lo escriben las RPC de guardado; la productividad se calcula al leer). Registro e Historial cargan por tandas; la Productividad es un agregado con una fila por persona, así que se ve completa (excepción declarada a la carga infinita: no es una lista de registros y su tamaño lo acota la cantidad de personas). La pestaña que no se ve no consulta nada. Al cambiar la empresa activa se recarga todo y el diálogo abierto se cierra con aviso. La referencia se muestra como texto, nunca como enlace.

«Qué hizo»: «Registró la publicación» (acción Subida), «Vinculó la publicación» (Vinculada), «Editó la publicación», «Cambió el estado a «X»» (cuando el estado cambió, aunque cambien otros campos) e «Importó la publicación». Nadie puede modificar ni borrar una fila del historial: la tabla no admite `UPDATE` ni `DELETE` para ningún rol; la única excepción es el borrado en cascada cuando se da de baja la organización entera.

### Importar y exportar (MSF-1131)

**Exportar** baja en `.xlsx` todo lo que filtra el Registro (no la página visible) con las columnas Fecha, Producto, SKU, Código web, Acción, Cuenta, Cantidad, Suma stock, Estado, N.º o enlace y Cargó (desde Historial o Productividad, sin Estado ni búsqueda); cualquier persona con `lectura` exporta lo de las empresas que ve.

**Importar Excel** (solo con `edicion`): el archivo se lee en el navegador (`.xlsx`; extensión y 5 MB se comprueban antes de parsear y las 2000 filas apenas leída la hoja, antes de enviar nada al servidor; las fórmulas se leen como texto y nunca se evalúan; un `.xlsx` muy comprimido igual se descomprime en el navegador de quien lo sube, riesgo acotado a su propia pestaña). Un archivo exportado se puede volver a importar: se quita el apóstrofo que la exportación antepone a los textos que empiezan con `=`, `+`, `-`, `@`, tab o retorno. Se importa para **una sola empresa**: con «Todas las tiendas» hay que elegirla. La vista previa muestra filas válidas, las que ya existen (misma referencia en la cuenta, o misma clave natural cuando no tienen referencia) y las que tienen error con su motivo (producto por SKU o nombre exacto, ambiguo o inexistente; «Persona no válida» —el mismo mensaje si no existe, es de otra organización o no tiene acceso a la empresa—; fecha futura o inválida; cantidad, acción o estado fuera de catálogo; cuenta fuera del tope de 200). «Cargó» se resuelve solo en el servidor, por correo o nombre exacto. Cambiar de empresa con el diálogo abierto lo cierra con aviso y **corta** la carga o la exportación en curso (no sigue en segundo plano ni descarga el archivo de la empresa anterior). Si una tanda posterior falla (por ejemplo por el tope), el diálogo muestra lo ya cargado y la lista se actualiza; volver a importar no duplica.

Límite aceptado y declarado: llamar a `exportar_publicaciones_control` muchas veces escribe un evento de Actividad por llamada, sin tope propio (riesgo acotado a personas autenticadas con permiso de lectura; mismo criterio que los topes por llamada de RF-MLP-18). Hay plantilla descargable (adición declarada; el prototipo no la dibuja).

Los dos eventos de Actividad nuevos están en el catálogo de tipos (no sensibles) y su etiqueta es «Control de publicaciones exportado/importado».

## Revisión de seguridad integral (cierre de la épica)

Resumen de lo verificado por las revisiones independientes de las cuatro historias y por los pgTAP (`publicaciones_control_seguridad`, `…_rpc`, `…_consulta`, `…_historial`, `…_productividad`, `…_importacion`):

- **RLS y `anon`:** las tres tablas (`dominio.publicaciones_control`, `dominio.cuentas_control_publicaciones`, `dominio.bitacora_control_publicaciones`) nacen con RLS y sin privilegios para `anon`; el historial es inmutable (trigger) y las seis columnas protegidas de la publicación (`id`, `organizacion_id`, `empresa_id`, `cargado_por`, `fecha` y `created_at`) no se editan; ni el historial ni las publicaciones se pueden borrar salvo en la cascada de baja de la organización. Ninguna RPC del control es ejecutable por `anon` (`revoke … from public, anon` y `grant execute … to authenticated` en cada migración; el evaluador de la importación es privado y sin grants).
- **`security definer`:** todas con `set search_path = ''`; la organización sale de la sesión, nunca de un parámetro; una empresa de otra organización o sin acceso da el mismo error que «no existe» (`PT404`).
- **Permisos:** `lectura` ve, exporta y ve la productividad de las personas de sus empresas; `edicion` registra, edita e importa (sección `mercado_libre`, ver [permisos por rol](permisos-por-rol.md)).
- **Importación:** el navegador no es de confianza: el servidor revalida cada fila con el mismo evaluador que la vista previa; «Cargó» se resuelve solo en el servidor, entre personas activas de la organización con acceso a la empresa, y devuelve el mismo «Persona no válida» ante inexistente, ambiguo, de otra organización o sin acceso; el historial siempre registra a quien importó. Topes: 2000 filas por vista previa, 200 por tanda, 200 cuentas por empresa y 2000 filas cada 10 minutos por persona (serializado con un lock por persona).
- **Exportación:** la neutralización de celdas con `=`, `+`, `-`, `@`, tab o retorno la hace el navegador al armar el `.xlsx` (`neutralizarFormula`); quien llame a la RPC directamente recibe el texto crudo, igual que el resto de las exportaciones del panel; cada lote deja un evento de Actividad con solo el conteo (un cursor forjado no evade la auditoría).
- **Límites aceptados y declarados:** (1) con `edicion` se puede sondear, por correo o nombre visible exactos, si una persona es miembro activo de la organización con acceso a la empresa, aunque nunca haya cargado una publicación: la columna «Cargó» de la importación se resuelve así (RF-MLP-13) y la vista previa responde «Persona no válida» o válido; el listado de personas del control no expone correos y solo incluye a quienes ya cargaron, así que este camino da más información que ese listado; el alcance es la misma organización y personas con `edicion` en `mercado_libre` (que ya operan sobre esa empresa), y la respuesta nunca devuelve el correo ni datos de la persona; (2) Llamar muchas veces a `exportar_publicaciones_control` escribe un evento por llamada sin tope propio; el riesgo se limita a personas autenticadas con `lectura`. (3) Un `.xlsx` muy comprimido se descomprime en el navegador de quien lo sube antes de rechazarse por filas; el servidor no se ve afectado. (4) `validar_importacion_control` (la vista previa, sin escribir) no tiene tope por persona ni por tiempo: evalúa hasta 2000 filas por llamada y una persona con `edicion` puede repetirla; el costo es de CPU acotado por fila y solo alcanza a personas autenticadas con ese permiso; el tope de 2000 filas cada 10 minutos protege la escritura (`importar_publicaciones_control`, que además evalúa dos veces las filas de cada tanda de hasta 200).

## Pendiente

- Las capturas del manual de usuario (MSF-644, `docs/producto/img/mercado-libre-control-de-publicaciones/`) se rehicieron en el PR #1345 con el dataset demo (módulo 09).
- Verificación en el entorno de desarrollo de las cuatro historias: el entorno no es alcanzable desde el nodo de ejecución. Seguimiento trazado en el tracker.
- Confirmar con el dueño los supuestos S1–S6 de la spec (suma stock, estado «Publicada», cuentas reales, visibilidad de la productividad, formato del Excel real).
