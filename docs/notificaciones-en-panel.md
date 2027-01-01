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
- **Tocar un aviso lleva a su contenido (MSF-1142 · F-NOT-03):** lo marca leído, navega al `destino` y cierra el desplegable. Un aviso sin destino propio usa el `destino_base` de su tipo (los avisos anteriores a esta función no se reescribieron); sin ninguno, o con un destino que el cliente no reconoce (`validarDestino`: formato, primer segmento de pantalla conocido y, en la query, solo `consulta`), solo se marca leído. Si marcar falla igual navega. Si el aviso lleva `empresa_id`, la persona accede a esa empresa y la activa es otra (no «Todas mis empresas»), se activa esa empresa con `useEmpresaActiva().cambiar` y recién después se navega; si no se puede activar, no se navega y se avisa. Con las empresas todavía sin cargar se leen en el momento. La apertura queda marcada unos segundos (`lib/aperturaDeAviso`) para que Consultas, que cierra su detalle al cambiar la empresa, no cierre el que se acaba de abrir. Un doble toque no repite nada.
- Abrir un aviso lo marca leído; «Marcar todas como leídas» se deshabilita sin pendientes. «Todas» es explícito: el panel envía `p_ids: null, p_todas: true`; llamar la función sin ids y sin `p_todas`, o con ambos, es un error de parámetros (no marca nada; códigos en `docs/errores-negocio-postgrest.md`). Un arreglo de ids vacío marca 0.
- El conteo se refresca al abrir el panel, al volver a la pestaña y cada 60 s solo con la pestaña visible.
- La lista carga por tandas (`IntersectionObserver` + «Cargar más» por teclado) con los estados compartidos.

## Empresa activa

La **lista** es personal: no se filtra por la empresa activa de la barra superior ni guarda la suya (se filtra por las empresas a las que la persona accede). El **toque** sí usa la empresa: activa la del contenido, salvo en «Todas mis empresas», y la pantalla de destino recarga todas sus consultas al cambiar (Principio VIII). `useEmpresaActiva` se relee en todas sus instancias cuando una cambia la empresa (el selector de la barra no queda desactualizado). Test: `CampanitaNotificaciones.destino.test.tsx`.

## Reversión

Migraciones aditivas. Para volver atrás, en una migración posterior: `drop function` de las tres funciones
y luego `drop index public.avisos_pendientes_usuario_creado_idx` y
`alter table public.avisos_pendientes drop column leido_en`. En el front, quitar `CampanitaNotificaciones`
de `EncabezadoPanel`.

Para deshacer el destino (MSF-1142): recrear las cinco funciones con los cuerpos anteriores (ver el encabezado de `20270707000100_avisos_destino_funciones.sql`) y, en una migración posterior, `drop index public.avisos_pendientes_empresa_idx`, `alter table public.avisos_pendientes drop column destino, drop column empresa_id` y `alter table public.tipos_aviso drop column canal, drop column destino_base`.
