# Plan: Calidad de la tienda (MSF-1091)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historias**: F-TDA-28 (MSF-1092), F-CON-13 (MSF-1093), F-OPI-22 (MSF-1094), F-OPI-23 (MSF-1095). Fases 1→2 (reportes) y 3→4 (fotos y moderación); las dos ramas son independientes salvo `docs/`.

## Enfoque

Aditivo y detrás de banderas apagadas (`tienda_reportar_error`, `tienda_opiniones`). No se toca `publico.producto_por_dominio`. Reversión funcional: apagar la bandera; los datos se conservan. Cada función se redefine partiendo de **su última versión vigente** (se re-verifica con `grep` al implementar).

## Esquemas (Principio VII; re-verificado objeto por objeto)

| Objeto | Esquema |
|---|---|
| `dominio.opiniones_fotos` (nueva), `dominio.consultas` (alterada) | `dominio` |
| `publico.reportar_error_por_dominio` (`anon` y `authenticated`; **ampliación declarada del catálogo de `anon`**), RPC de fotos de la cuenta (solo `authenticated`) | `publico` (sin tablas) |
| `public.eliminar_opinion`, `public.listar_opiniones` (extendida), `public.foto_opinion_para_firmar`, `public.ruta_foto_opinion` y `public.limite_foto_visitante` (estas tres solo `service_role`: `revoke … from public, anon, authenticated`) | `public` |
| `private.compras_de_opinion` y helpers | `private`, sin `execute` para la API |
| Bucket `opiniones-fotos` y políticas | `storage` |
| Bandera y tipo de evento | `public` (filas) |

## Migraciones (sobre la máxima de `origin/dokploy`, hoy `20270609000000`; MSF-1070 y MSF-1087 reservan `20270609…`/`20270610…`; se renumera al implementar con `verificar-migraciones --estricto`)

| Migración | Contenido |
|---|---|
| `20270618000000_consultas_origen_error.sql` | Parte de `20270321100000` y de la versión vigente de `private.normalizar_consulta` (`20270510000000`). `consultas_origen_check` → `('formulario','whatsapp','pedido','error')`; `consultas_mensaje_requerido` sin cambio de regla (la exención sigue siendo `('whatsapp','pedido')`: `error` exige mensaje); `drop not null` en `nombre` y `contacto` y se reemplazan los `check` en línea (`consultas_nombre_check`, `consultas_contacto_check`) por `…_ck` que admiten nulo solo con `origen = 'error'`; columna `pagina` con `check ('ficha','carrito')`; redefine `private.anonimizar_consultas_antiguas` (desde `20270507220300`: `error` conserva `mensaje = '[anonimizado]'`, comparaciones con `is not distinct from`) y la supresión de titular (desde `20270527000000`); fila `tienda_reportar_error`. Reversión: exportar y borrar las filas `error` y recién entonces restaurar los `check` |
| `20270618000100_reportar_error_rpc.sql` | `publico.reportar_error_por_dominio(host, descripcion, pagina, producto_id, nombre, contacto)`: `security definer`, `search_path = ''`, orden bandera → host → límite (visitante `error\|…` 3/min y tope diario por tienda contando `dominio.consultas` `origen = 'error'` de la empresa en 24 h, con índice `(empresa_id, origen, created_at)`) → validar → insert directo; reutiliza `private.validar_texto_opinion`; `grant` a `anon` y `authenticated`, `revoke … from public`; declarada en el test de catálogo de `anon` |
| `20270703000000_opiniones_fotos.sql` | Tabla `dominio.opiniones_fotos` (con `confirmada_en` nulable) con FK compuesta `(opinion_id, organizacion_id, empresa_id)` en cascada, `orden between 1 and 3`, `unique (opinion_id, orden)`, RLS sin políticas, `grant … to service_role` (T1) y **sin redefinir** `conjuntos_exportacion_total()`: las filas van por columna en `private.exportacion_total_columnas` (T4/T6); bucket privado `opiniones-fotos` (5 MB, JPG/PNG/WebP); política `select` en `storage.objects` solo para el Administrador vigente de la organización del primer segmento de la ruta; **ninguna** política `insert/update/delete` para `anon` ni `authenticated` (pgTAP sobre `storage.objects`) |
| `20270703000100_opiniones_fotos_rpc.sql` | RPC `authenticated` `publico.reservar_foto_opinion_por_dominio` (bandera → cuenta con `cuenta_de_tienda` → cupo `foto\|<cuenta>` → bloqueo de la opinión → reserva `orden` → devuelve solo `foto_id` y `orden`; la reserva no cambia el estado), `publico.confirmar_foto_opinion_por_dominio` (**exige que el objeto exista en `storage.objects`**; si no, `invalido` y la reserva sigue; marca `confirmada_en` y vuelve la opinión a `pendiente`) y `publico.quitar_foto_opinion_por_dominio` (libera; **devuelve `borrada`**, true solo si borró una fila de la propia cuenta, y la función de borde borra el archivo solo con `borrada = true`); el máximo de 3 cuenta confirmadas y reservas de menos de 10 min. Solo `service_role`: `public.ruta_foto_opinion`, `public.foto_opinion_para_firmar(host, foto_id, uid)` (solo fotos confirmadas), `public.limite_foto_visitante`, **`public.rutas_fotos_vigentes` y `public.organizacion_del_administrador`** (barrido). Se redefinen con `create or replace` (mismas firmas y grants) `publico.opiniones_producto_por_dominio` (suma `fotos: [{foto_id, orden}]` solo de aceptadas) y `publico.mis_opiniones_por_dominio` (fotos propias, sin ruta). **No** se redefinen `publico.guardar_opinion_por_dominio` ni `borrar_opinion_por_dominio`: editar el texto solo actualiza la fila (las fotos se conservan) y borrar la opinión borra sus filas por la cascada de la FK. Todo retorno nuevo entra al test de catálogo de `anon` |
| `20270710000000_opiniones_eliminar_y_compras.sql` (renumerada sobre `origin/dokploy`; el borrador no es compra y `filas` se acota a las 20 más recientes con `omitidas`) | `public.eliminar_opinion(p_id, p_actualizada_en_esperada)` (Administrador dentro de la función, `PT412`, **sin devolver rutas**); `private.compras_de_opinion` (`factura`, `anulado_en is null`, `nota_credito` resta; filtro `organizacion_id` + `cliente_id`); `create or replace public.listar_opiniones` con **la misma firma** (agrega `fotos` y `compras` al jsonb; sin `drop`; conserva `revoke`/`grant`); tipo `opinion.eliminada` no sensible |

## Edge Function `opinion-foto` (Supabase; tests con el runner de Deno de `supabase/functions/**/*.test.ts`)

Acciones: **subir** y **borrar** (JWT de la cuenta web; reserva por RPC `authenticated`, obtiene la ruta con `public.ruta_foto_opinion`, valida firma de bytes, tope de lectura de 5 MB abortando el flujo, fija nombre y `Content-Type`, quita EXIF, sube con `service_role` solo dentro de la función, **confirma**, y ante cualquier fallo libera la reserva), **firmar** (anónima o con JWT: llama a `public.foto_opinion_para_firmar`, que devuelve la ruta solo si la opinión está `aceptada` en la tienda del host o si el `uid` es la dueña; URL de 60 s; 404 uniforme; `public.limite_foto_visitante` con la IP de `_shared/ip-cliente.ts`) y **barrido** (`service_role` global o Administrador autenticado limitado al prefijo de su organización; solo borra archivos sin fila vigente; también lo dispara «eliminar»). La firma sin IP falla cerrada. El secreto del HMAC y la clave de servicio se leen del entorno (variables nuevas solo en `.env.example`, sin valor) y no se loguean (`_shared/log-seguro.ts`).

## Web (`apps/web`)

- Tienda: `ficha/ReportarError.tsx` (botón y diálogo; reutiliza `contacto/validacion.ts`) en la ficha y el carrito; `lib/tiendaReportarError.ts`; en `pages/tienda-publica/opiniones` el campo de fotos, miniaturas con `MiniaturaProducto` y `lib/tiendaOpinionesFotos.ts`.
- Panel: `pages/opiniones/list.tsx` y `lib/opiniones.ts` (validación por fila de `fotos` y `compras`; descarte si no cumple), recuadro del cliente, diálogo «Eliminar opinión». `pages/consultas`: etiqueta «Error reportado» y contacto nulo.
- Ayuda y manual, `docs/tienda-opiniones.md`, `docs/seguridad-tienda-opiniones.md` (modelo de amenazas de reportes en la Fase 1 y de fotos en la 3), `docs/tienda-contacto.md`, capturas con `pnpm docs:capturas`.

## Pruebas por riesgo

- pgTAP: aislamiento entre tiendas y organizaciones; `anon`/cuenta web/otro rol por RPC (catálogo de `anon` incluye `publico`); bandera apagada; límites; `insert` de otro origen con nulos falla; retención y supresión con filas `error`; fotos: máximo 3 con subidas paralelas, foto no aceptada ni confirmada sin firma y ninguna RPC con ruta para un navegador, cascadas sin huérfanos, `storage.objects` (otra organización no lista); compras (presupuesto, anulado, nota de crédito, otro cliente u organización); `PT412`.
- Deno: firma de bytes, EXIF, SVG/GIF/polyglot, tope de lectura, 404 uniforme, URL de 60 s, barrido sin autorización. Vitest por cliente y componente (cambio de empresa activa; XSS en la descripción). E2E de reportar, subir foto y aprobar/eliminar.
- Seguridad prioriza la Edge Function y que ninguna RPC devuelva rutas a un navegador.
