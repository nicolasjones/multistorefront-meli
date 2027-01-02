---
owner: tecnico
sources:
  - apps/web/src/components/navegacion/CampanitaNotificaciones.tsx
  - apps/web/src/components/navegacion/ListaNotificaciones.tsx
  - apps/web/src/components/navegacion/useNotificaciones.ts
  - apps/web/src/components/navegacion/notificaciones.ts
  - apps/web/e2e/notificaciones.e2e.ts
  - supabase/tests/database/notificaciones_panel.test.sql
  - supabase/migrations/20270217300001_notificaciones_leido.sql
  - supabase/migrations/20270217300002_notificaciones_funciones.sql
  - supabase/migrations/20270217300005_notificaciones_contar_por_tipo.sql
  - supabase/migrations/20270707000000_avisos_destino.sql
  - supabase/migrations/20270707000100_avisos_destino_funciones.sql
  - apps/web/src/components/navegacion/destinoNotificacion.ts
  - supabase/tests/database/notificaciones_destino.test.sql
  - supabase/migrations/20270707000200_avisos_canal_campana.sql
  - supabase/migrations/20270707000300_avisos_alertas_inicio.sql
  - supabase/migrations/20270707000400_avisos_resumenes_campana.sql
  - supabase/migrations/20270707000500_avisos_ventana_y_preferencias.sql
  - supabase/tests/database/notificaciones_canal.test.sql
  - supabase/tests/database/notificaciones_alertas.test.sql
  - supabase/tests/database/notificaciones_resumenes.test.sql
  - supabase/tests/database/notificaciones_supresion_titular.test.sql
  - apps/web/src/higieneAvisos.test.ts
  - supabase/migrations/20270716000000_aviso_llego_pedido.sql
  - supabase/tests/database/aviso_llego_pedido.test.sql
  - apps/web/e2e/aviso-llego-pedido.e2e.ts
---

# Centro de notificaciones en el panel (MSF-378 · F-NOT-02)

La campanita de la barra superior (entre el buscador y el menú de cuenta) muestra los avisos de la persona
que inició sesión. **No hay una tabla paralela**: lee las mismas filas de `public.avisos_pendientes`
(cola de avisos por correo de F-NOT-01, `docs/avisos-por-correo.md`), un aviso por fila y destinatario.
Quien apagó un tipo en «Avisos por correo» tampoco lo ve en la campanita, porque ese aviso nunca se encola
para esa persona.

## Piezas

| Pieza | Dónde |
|---|---|
| Columna `leido_en` + índice `(user_id, creado_en desc)` | `supabase/migrations/20270217300001_notificaciones_leido.sql` |
| `listar_notificaciones`, `contar_notificaciones_sin_leer`, `marcar_notificaciones_leidas` | `supabase/migrations/20270217300002_notificaciones_funciones.sql`; `20270217300005_notificaciones_contar_por_tipo.sql` redefine el conteo para evaluar el permiso una vez por tipo de aviso (igual que la lista), con el mismo contrato; `20270516000200_marcar_notificaciones_parametro_explicito.sql` cambia `marcar_notificaciones_leidas` a `(p_ids uuid[] default null, p_todas boolean default false)` |
| pgTAP | `supabase/tests/database/notificaciones_panel.test.sql` |
| Campanita, lista y hooks | `apps/web/src/components/navegacion/` (`CampanitaNotificaciones`, `ListaNotificaciones`, `useNotificaciones`) |
| E2E | `apps/web/e2e/notificaciones.e2e.ts` |

## Permisos y aislamiento

- Esquema `public` (plataforma). `avisos_pendientes` conserva RLS activada **sin políticas** y sin privilegios
  para `anon` ni `authenticated`: la app solo lee y marca por funciones `security definer`.
- Persona y organización salen de `auth.uid()` y `private.organizacion_id()`; nunca por parámetro.
- Se excluyen los avisos `descartado`, los de tipos cuya sección la persona ya no puede ver
  (`private.nivel_seccion_de_usuario`) y los de una empresa (`empresa_id`) a la que ya no accede (`private.empresas_accesibles_de_usuario`), en la lista y en el conteo.
- `listar_notificaciones` devuelve por aviso `destino` (el propio o el base del tipo) y `empresa_id`; nunca `grupo_id`, `tipo_aviso` ni `user_id`. Un destino no concede acceso: la pantalla de destino vuelve a exigir el de la sección.
- `revoke … from public, anon` y `grant execute … to authenticated` en las tres funciones.
- `p_limite` se acota a 50. La paginación usa cursor compuesto `(creado_en, id)` (`p_antes_de` + `p_antes_id`, desempata avisos con el mismo instante).

## Comportamiento

- Punto rojo solo si hay avisos sin leer; el botón anuncia «Notificaciones, N sin leer».
- **Tocar un aviso lleva a su contenido (MSF-1142 · F-NOT-03):** lo marca leído, navega al `destino` y cierra el desplegable. Un aviso sin destino propio usa el `destino_base` de su tipo (los avisos anteriores a esta función no se reescribieron); sin ninguno, o con un destino que el cliente no reconoce (`validarDestino`: formato, primer segmento de pantalla conocido y, en la query, solo `consulta` y `orden`), solo se marca leído. Si marcar falla igual navega. Si el aviso lleva `empresa_id`, la persona accede a esa empresa y la activa es otra (no «Todas mis empresas»), se activa esa empresa con `useEmpresaActiva().cambiar` y recién después se navega; si no se puede activar, no se navega y se avisa. Con las empresas todavía sin cargar se leen en el momento. La apertura queda marcada unos segundos (`lib/aperturaDeAviso`) para que Consultas, que cierra su detalle al cambiar la empresa, no cierre el que se acaba de abrir. Un doble toque no repite nada.
- Abrir un aviso lo marca leído; «Marcar todas como leídas» se deshabilita sin pendientes. «Todas» es explícito: el panel envía `p_ids: null, p_todas: true`; llamar la función sin ids y sin `p_todas`, o con ambos, es un error de parámetros (no marca nada; códigos en `docs/errores-negocio-postgrest.md`). Un arreglo de ids vacío marca 0.
- El conteo se refresca al abrir el panel, al volver a la pestaña y cada 60 s solo con la pestaña visible.
- La lista carga por tandas (`IntersectionObserver` + «Cargar más» por teclado) con los estados compartidos.

## «Llegó tu pedido» (MSF-1104 · F-PRV-12)

Primer tipo de la regla de MSF-1141 que se suma después de las alertas: `orden_compra_recibida` («Llegó tu pedido»), sección `stock`,
canal `cola_correo`, destino base `/stock/ordenes-compra`. Cuando una orden de compra pasa a `recibida` (por un ingreso o por «Marcar como
recibida»), `private.recibir_orden_compra` emite el aviso **a una sola persona**, «Pedido por», con `private.emitir_aviso(…, p_user_id)`.
Ese sexto parámetro solo reduce los destinatarios: la persona pasa por los mismos filtros de siempre (activa en la organización, con
correo, con acceso a Stock y a la empresa de la orden, tipo encendido). El aviso lleva el destino `/stock/ordenes-compra?orden=<id>` (la
clave `orden` se acepta en `validarDestino`), la empresa de la orden y un `datos` sin costos ni observaciones. Detalle en
[`ordenes-compra.md`](ordenes-compra.md).

## Empresa activa

La **lista** es personal: no se filtra por la empresa activa de la barra superior ni guarda la suya (se filtra por las empresas a las que la persona accede). El **toque** sí usa la empresa: activa la del contenido, salvo en «Todas mis empresas», y la pantalla de destino recarga todas sus consultas al cambiar (Principio VIII). `useEmpresaActiva` se relee en todas sus instancias cuando una cambia la empresa (el selector de la barra no queda desactualizado). Test: `CampanitaNotificaciones.destino.test.tsx`.

## Alertas y resúmenes en la campana (MSF-1143 · F-NOT-04)

Además de los avisos por correo, la campana recibe **sin correo** (estado `solo_campana` en `avisos_pendientes`, que el flow `enviar-avisos` nunca reclama):

- **Las 7 alertas de «Qué hacer hoy»** (`alerta_sin_stock`, `alerta_stock_bajo`, `alerta_consultas_sin_atender`, `alerta_dolar_sin_cargar`, `alerta_margen_negativo`, `alerta_cobros_pendientes`, `alerta_faltantes`), **por episodio**: `public.recalcular_alertas_inicio` llama al final a `private.avisar_alertas_inicio`, que por cada alerta viva y cada persona que la ve en Inicio (sección ≥ lectura y empresa accesible, evaluadas por separado; el dólar solo con edición) deja **un** aviso (`clave_episodio = alerta:<tipo>:<empresa|org>`, índice único por persona). Sin leer, se actualiza la cantidad; leído, no se toca mientras la alerta viva; si la alerta desaparece, el aviso sin leer se descarta (`descartado_en`); si reaparece antes de 6 horas se reabre el mismo (amortiguación), pasadas las 6 horas nace otro. No se exige correo. Desde MSF-1090 se suma la octava, `alerta_margen_bajo_minimo` (sección `rentabilidad`, destino base `/rentabilidad/productos`; cada aviso lleva el enlace de la alerta, `/productos?bajo_minimo=1`).
- **Los resúmenes** semanal (`resumen_semanal`, canal `correo_propio`, respeta la baja personal) y de reposición (`resumen_reposicion`, canal `solo_campana`): `cerrar_resumen_semanal` y `cerrar_resumen_reposicion` notifican a las mismas personas que reciben el correo (aunque no tengan correo registrado) al cerrar como enviado, idempotente por resumen (`resumen:<id>`).
- **Retención:** la campana lista los últimos 90 días y el barrido de cada organización (el mismo `avisar_alertas_inicio`) borra **sus** filas `solo_campana` de más de 90 días y los avisos `descartado` de alertas de más de 90 días. El episodio abierto de una alerta que sigue viva se conserva y se sigue listando aunque sea viejo (si no, volvería como nuevo). El conteo de «sin leer» suma todo tipo.
- **Un fallo al avisar nunca frena** el recálculo de alertas ni el cierre de un resumen: el bloque con `exception` solo registra el `sqlstate`.
- «Avisos por correo» (`listar_preferencias_aviso`) no lista los tipos `solo_campana`: no hay correo que apagar.
- **Regla para todo aviso nuevo:** se emite por `private.emitir_aviso` (cola de correo) o `private.emitir_notificacion` (campana), cada una rechaza el canal que no le corresponde, y el guardián `higieneAvisos.test.ts` falla si otra función escribe en `avisos_pendientes`.
- Supresión de un titular: los avisos de consulta conservan solo el id de la consulta ya anonimizada en `destino` y la supresión limpia su `datos` (test `notificaciones_supresion_titular.test.sql`).

## Reversión

Migraciones aditivas. Para volver atrás, en una migración posterior: `drop function` de las tres funciones
y luego `drop index public.avisos_pendientes_usuario_creado_idx` y
`alter table public.avisos_pendientes drop column leido_en`. En el front, quitar `CampanitaNotificaciones`
de `EncabezadoPanel`.

Para deshacer el destino (MSF-1142): recrear las cinco funciones con los cuerpos anteriores (ver el encabezado de `20270707000100_avisos_destino_funciones.sql`) y, en una migración posterior, `drop index public.avisos_pendientes_empresa_idx`, `alter table public.avisos_pendientes drop column destino, drop column empresa_id` y `alter table public.tipos_aviso drop column canal, drop column destino_base`.

Para deshacer las alertas y resúmenes (MSF-1143): recrear `recalcular_alertas_inicio`, `emitir_aviso`, `cerrar_resumen_semanal`, `cerrar_resumen_reposicion`, `listar_notificaciones`, `contar_notificaciones_sin_leer` y `listar_preferencias_aviso` con los cuerpos anteriores (encabezados de las migraciones `20270707000200` a `20270707000500`), borrar las filas de los ocho tipos nuevos y las de estado `solo_campana`, volver al `check` de estado anterior, `drop function private.avisar_alertas_inicio, private.destinatarios_alertas_inicio, private.emitir_notificacion` y, en una migración posterior, `drop index avisos_pendientes_episodio_uq` y `alter table public.avisos_pendientes drop column clave_episodio, drop column descartado_en`.
