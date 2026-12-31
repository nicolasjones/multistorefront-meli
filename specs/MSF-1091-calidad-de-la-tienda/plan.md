# Plan: Calidad de la tienda (MSF-1091)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Historias**: F-TDA-28 (MSF-1092), F-CON-13 (MSF-1093), F-OPI-22 (MSF-1094), F-OPI-23 (MSF-1095). Orden de fases: 1 → 2 (reportes) y 3 → 4 (fotos y moderación); las dos ramas son independientes salvo `docs/`.

## Enfoque

Todo es aditivo y detrás de banderas apagadas (`tienda_reportar_error`, `tienda_opiniones`). No se toca la ficha pública `publico.producto_por_dominio`. Reversión funcional: apagar la bandera; los datos se conservan.

## Esquemas (Principio VII; re-verificado objeto por objeto)

| Objeto | Esquema |
|---|---|
| `dominio.opiniones_fotos` (nueva) | `dominio` |
| `dominio.consultas` (alterada) | `dominio` |
| `publico.reportar_error_por_dominio`, RPC de fotos de la tienda | `publico` (sin tablas) |
| `public.eliminar_opinion`; extensión de `public.listar_opiniones` | `public` |
| Helpers de validación y compras (`private.compras_de_opinion`) | `private`, sin `execute` para la API |
| Bucket `opiniones-fotos` y sus políticas | `storage` |
| Bandera y tipo de evento | `public` (filas) |

## Migraciones (numeración sobre la máxima de `origin/dokploy`, hoy `20270609000000`; MSF-1070 y MSF-1087 reservan `20270609…`/`20270610…`; se re-verifica y renumera al implementar con `verificar-migraciones --estricto`)

| Migración | Contenido |
|---|---|
| `20270611000000_consultas_origen_error.sql` | `check` de `origen` suma `error`; columna `pagina`; `nombre` y `contacto` nulables con `check` (`origen = 'error' or` no vacíos); `consultas_mensaje_requerido` y `private.normalizar_consulta` adaptados; fila `tienda_reportar_error` en `banderas_plataforma`. Reversión: restaurar los `check` solo si no quedan filas `error` |
| `20270611000100_reportar_error_rpc.sql` | `publico.reportar_error_por_dominio(host, descripcion, pagina, producto_id, nombre, contacto)` (`security definer`, `search_path = ''`, orden bandera → host → límite → validar → escribir, `grant` solo a `anon` y `authenticated`, `revoke` del resto); reutiliza `private.validar_texto_opinion`. Si `anon` ya tiene la RPC de consultas pública, se declara en el test de catálogo de `anon` |
| `20270611000200_opiniones_fotos.sql` | Tabla `dominio.opiniones_fotos` con FK compuestas `(opinion_id, organizacion_id, empresa_id)` en cascada, `unique (opinion_id, orden)`, RLS sin políticas, `grant … to service_role` (T1), fila en `conjuntos_exportacion_total()` partiendo de la última versión vigente (T4/T6); bucket privado `opiniones-fotos` (5 MB, JPG/PNG/WebP) y política `select` para el Administrador de la organización; **sin** política de `insert/delete` para `authenticated` (todo pasa por la Edge Function) |
| `20270611000300_opiniones_fotos_rpc.sql` | RPC de la cuenta web `publico.registrar_foto_opinion_por_dominio` / `quitar_foto_opinion_por_dominio` (las llama solo la Edge Function con `service_role`, o bien se validan dentro con `cuenta_de_tienda`; ver T-F3-03), que vuelven la opinión a `pendiente`; `publico.mis_opiniones_por_dominio` y la lista aceptada devuelven solo `foto_id` y orden (nunca la ruta) |
| `20270611000400_opiniones_eliminar_y_compras.sql` | `public.eliminar_opinion(p_id, p_actualizada_en_esperada)` (solo Administrador, bloqueo optimista, devuelve las rutas a borrar del bucket); extiende `public.listar_opiniones` con `fotos` y `compras` por fila vía `private.compras_de_opinion` (filtro explícito `organizacion_id`, comprobantes no anulados); tipo `opinion.eliminada` (no sensible); `drop function` de la firma vigente de `listar_opiniones` antes de recrearla (PGRST203) |

## Edge Function `opinion-foto` (Supabase)

Una sola función con tres acciones: **subir** (multipart; valida cuenta con `cuenta_de_tienda`, dueña, bandera, cupo, tipo por **firma de bytes**, tamaño y cantidad ≤ 3), **borrar** y **firmar lectura** (solo si la opinión está `aceptada` y la foto es de la tienda del host; URL de 5 minutos). La eliminación por el Administrador borra los archivos con la lista que devuelve `eliminar_opinion`; un barrido de huérfanos en la misma función cubre el borrado en cascada por cuenta o producto. `service_role` solo vive en la función, nunca en el navegador.

## Web (`apps/web`)

- Tienda: `pages/tienda-publica/ficha/ReportarError.tsx` (botón y diálogo; reutiliza validación de `contacto/validacion.ts`), el mismo componente en el carrito; `lib/tiendaReportarError.ts`. `pages/tienda-publica/opiniones`: campo de fotos en el formulario, miniaturas con `MiniaturaProducto` (ficha y «Mis opiniones»), `lib/tiendaOpinionesFotos.ts`.
- Panel: `pages/opiniones/list.tsx` y `lib/opiniones.ts` (validación por fila de `fotos` y `compras`, descarte si no cumple), componente de recuadro del cliente, diálogo «Eliminar opinión». `pages/consultas`: etiqueta «Error reportado» y manejo de contacto nulo.
- Ayuda y manual: entradas de ayuda y `manualPorDestino.ts` si corresponde; `docs/tienda-opiniones.md`, `docs/tienda-contacto.md`, capturas con `pnpm docs:capturas`.

## Seguridad y pruebas por riesgo

- pgTAP: aislamiento entre tiendas y organizaciones, `anon`/cuenta web/otro rol en cada RPC (catálogo de `anon`), bandera apagada, límites, tipos de archivo, foto de opinión no aceptada inaccesible, compras de otro cliente/organización, anulados excluidos, concurrencia (`PT412`), cascada sin huérfanos.
- Vitest por función de cliente y componente (cambio de empresa activa incluido); E2E de reportar error, de subir foto y de aprobar y eliminar.
- La revisión de seguridad prioriza la Edge Function (subida de archivos no confiables, URL firmadas, enumeración) y que ninguna ruta de foto salga en una RPC pública.
