---
owner: tecnico
sources:
  - specs/20261024-120000-avisos-y-listas-configurables
  - infra/kestra/flows/enviar-avisos.yml
  - supabase/migrations/20261210120000_avisos_catalogo.sql
  - supabase/migrations/20261210120100_avisos_preferencias.sql
  - supabase/migrations/20261210120200_avisos_listar_preferencias.sql
  - supabase/migrations/20261210120300_avisos_cola.sql
  - supabase/migrations/20261210120400_avisos_agrupacion.sql
  - supabase/migrations/20261210120500_avisos_reclamar.sql
  - supabase/migrations/20261210120600_avisos_resultado.sql
  - supabase/migrations/20261210130300_consultas_aviso_emitir.sql
  - supabase/migrations/20270507130100_aviso_presupuesto_tienda.sql
  - supabase/migrations/20270707000000_avisos_destino.sql
  - supabase/migrations/20270707000100_avisos_destino_funciones.sql
  - supabase/tests/database/tipos_aviso_regla.test.sql
  - supabase/migrations/20270716000000_aviso_llego_pedido.sql
  - supabase/tests/database/aviso_llego_pedido.test.sql
revisada: 2026-11-29
---

# Avisos por correo configurables

Épica MSF-189 · historia F-NOT-01 (MSF-319). Spec: `specs/20261024-120000-avisos-y-listas-configurables/`.

Cada persona elige qué avisos recibe por correo; los avisos repetidos de un mismo tipo llegan agrupados en un solo correo.

## Piezas

| Pieza | Dónde | Esquema |
|---|---|---|
| Catálogo de tipos (`tipos_aviso`, siembra `consulta_nueva`) | `20261210120000_avisos_catalogo.sql` | `public` |
| Preferencias por usuario (`preferencias_aviso`) + `guardar_preferencia_aviso` | `20261210120100_avisos_preferencias.sql` | `public` |
| `listar_preferencias_aviso()` | `20261210120200_avisos_listar_preferencias.sql` | `public` |
| Cola `avisos_pendientes`, `private.nivel_seccion_de_usuario`, `private.emitir_aviso` | `20261210120300_avisos_cola.sql` | `public` / `private` |
| Agrupación (ventana de 15 min) | `20261210120400_avisos_agrupacion.sql` | `private` |
| Reclamo `private.reclamar_avisos_listos` | `20261210120500_avisos_reclamar.sql` | `private` |
| Resultado `marcar_aviso_enviado` / `registrar_fallo_aviso` + permisos del rol de Kestra | `20261210120600_avisos_resultado.sql` | `private` |
| Aviso de consulta nueva con alcance por empresa (`private.empresas_accesibles_de_usuario`, `emitir_aviso` extendido) | `20261210130300_consultas_aviso_emitir.sql` | `private` |
| Flow de envío | `infra/kestra/flows/enviar-avisos.yml` | Kestra |
| Pantalla «Avisos por correo» | `/cuenta/avisos` (menú de la cuenta) | `apps/web` |

## Cómo funciona

1. Un componente (p. ej. Consultas) llama `private.emitir_aviso(tipo, organizacion, datos, empresa?, destino?, user?)` desde una función `security definer`. No es ejecutable por `authenticated` ni `anon`.
   Consultas lo hace desde `private.encolar_aviso_consulta()` (disparador de `dominio.consultas`, migración `20261210130300`) con el tipo `consulta_nueva`, datos legibles (Empresa, Origen, Nombre, Contacto, Producto, Mensaje) y la empresa de la consulta; si emitir falla, se registra y la consulta se guarda igual.
   Ventas lo hace con el tipo `presupuesto_tienda_nuevo` (sección `ventas`, MSF-940, migración `20270507130100`): `publico.crear_presupuesto_tienda` llama a `private.emitir_aviso_presupuesto_tienda` al final del alta, con Empresa, Presupuesto, Cliente y Total (sin correo, teléfono ni nota) y la empresa del presupuesto; un fallo del aviso no frena el presupuesto (detalle en `tienda-compra-y-cuentas.md`).
   Compras lo hace con el tipo `orden_compra_recibida` («Llegó tu pedido», sección `stock`, MSF-1104, migración `20270716000000`): `private.recibir_orden_compra` avisa a «Pedido por» al pasar la orden a `recibida`, con `user` = esa persona (único destinatario posible, pasando por los mismos filtros), Orden, Proveedor y fecha (sin costos ni observaciones) y el destino `/stock/ordenes-compra?orden=<id>`; un fallo del aviso no frena la recepción (detalle en `ordenes-compra.md`).
2. Los destinatarios son los usuarios activos de la organización, con correo, con acceso a la sección del tipo (`private.nivel_seccion_de_usuario`) y con la preferencia encendida (sin fila = encendido). Si el aviso trae `empresa`, además tiene que acceder a esa empresa (`private.empresas_accesibles_de_usuario`): una persona con la sección pero sin la empresa no recibe los datos del visitante.
3. Se encola en `avisos_pendientes`. El primer aviso abre una ventana de 15 minutos (`private.ventana_agrupacion_aviso()`); los siguientes del mismo destinatario y tipo se suman al mismo grupo.
4. El flow `enviar-avisos` corre cada minuto: `reclamar_avisos_listos` toma los grupos vencidos (`for update skip locked`, reclamo de 10 minutos), vuelve a verificar preferencia, actividad y acceso (si ya no corresponde, descarta) y envía un correo por grupo con SMTP genérico (`KESTRA_SMTP_*`).
5. Éxito: `marcar_aviso_enviado` (idempotente). Falla: `registrar_fallo_aviso` reprograma con espera de 1, 2, 4 y 8 minutos; al quinto intento queda `fallido` con el error (hasta 500 caracteres).

## Seguridad

- `avisos_pendientes` tiene RLS sin políticas y sin privilegios para `anon` ni `authenticated`; solo funciones `security definer`.
- Kestra usa el rol de servicio existente `kestra_orquestacion`, con `EXECUTE` solo sobre las tres funciones de avisos.
- Los valores del detalle se escapan en el HTML del correo.
- Los correos de seguridad (invitación, recuperación de contraseña) salen por Supabase Auth: no son tipos del catálogo y no se pueden apagar.

## Registrar un tipo nuevo

Otro componente agrega su tipo con una migración: `insert into public.tipos_aviso (clave, nombre, seccion, canal, destino_base) values (...)`; `seccion` es la sección de permisos que lo habilita, `canal` dice cómo sale (`cola_correo`: la fila es el correo y la campana; `correo_propio`: el correo sale por otra vía y la fila solo alimenta la campana; `solo_campana`: no hay correo) y `destino_base` es la ruta interna de la **pantalla de esa sección** a la que lleva la campana cuando el aviso no trae destino propio.

**Regla para todo aviso nuevo (MSF-1141):** un aviso aparece en la campana con su destino. El tipo declara `canal`, `seccion` y `destino_base`, y cada aviso se emite con `private.emitir_aviso(..., p_empresa, p_destino)`, pasando como `destino` la ruta del contenido puntual (p. ej. `/consultas?consulta=<id>`, `/ventas/comprobantes/<id>`). El `destino` es una ruta interna con formato cerrado (un `check` de la base lo impone: empieza con `/`, sin `//`, `:`, `\`, `.` ni espacios; máximo 200) y el cliente lo revalida contra una lista de pantallas antes de navegar (`apps/web/src/components/navegacion/destinoNotificacion.ts`). El pgTAP `tipos_aviso_regla.test.sql` hace fallar el CI si un tipo no declara canal y destino base de su sección (si la sección es nueva, se suma su fila a la tabla de correspondencia del test). Los avisos que **no tienen correo** (alertas de Inicio, resumen de reposición) se emiten con `private.emitir_notificacion` y un tipo de canal `solo_campana`; el resumen semanal es `correo_propio` (el correo sale por su propia Edge Function y su fila solo alimenta la campana). `emitir_aviso` rechaza estos canales y `emitir_notificacion` rechaza `cola_correo`; el test `apps/web/src/higieneAvisos.test.ts` hace cumplir que no haya otra vía de escritura. Detalle en [`notificaciones-en-panel.md`](notificaciones-en-panel.md). Ya entra por esta regla «llegó tu pedido» (MSF-1104, destino base `/stock/ordenes-compra`); pendiente: el reporte de error (MSF-1091, ya entra como consulta).

## Operación

- Revisar la cola: `select estado, count(*) from public.avisos_pendientes group by 1;` (como superusuario).
- Un grupo `fallido` conserva el error en `avisos_pendientes.error`.
- Garantía de entrega: al-menos-una-vez. Si el correo sale y `marcar_enviado` falla, el reclamo vence (10 min) y el grupo se reenvía: puede llegar un correo repetido en ese fallo poco frecuente.
- El reclamo toma el mismo candado que la emisión (destinatario + tipo): un aviso emitido durante el reclamo nunca se marca enviado sin salir en el correo.
- La ventana de 15 minutos es una propuesta a confirmar con el cliente; se cambia en `private.ventana_agrupacion_aviso()`.

## Reversión

Migración posterior que haga `drop` de las funciones de `private` de avisos, de `public.listar_preferencias_aviso` y `public.guardar_preferencia_aviso`, y luego de `avisos_pendientes`, `preferencias_aviso` y `tipos_aviso`. Desactivar el flow `enviar-avisos` en Kestra.

## Verificación de cierre (MSF-189, MSF-561)

Checklist de seguridad (FR-017, FR-019), cubierto por `supabase/tests/database/avisos_listas_grants_seguridad.test.sql` y `rls_en_toda_tabla.test.sql`:

- RLS activo en `tipos_aviso`, `preferencias_aviso`, `avisos_pendientes` (todas `public`, plataforma) y `estados_consulta` (`dominio`, entidad del producto); esquemas re-verificados contra el Principio VII.
- Toda RPC de `public` nueva: `revoke … from public, anon` y `grant … to authenticated`; las de `private` no se conceden a la app.
- Las funciones `security definer` (`emitir_aviso`, reclamo, resultado) fijan `search_path = ''`.
- Kestra (`kestra_orquestacion`) solo ejecuta reclamo y resultado; no toca tablas ni emite avisos.
- El flow `enviar-avisos` corre una sola vez a la vez (`concurrency` límite 1, `CANCEL`), con `timeout` en cada tarea de base y
  de correo, y un fallo del flow avisa al soporte por el subflow `aviso-fallo-flujo` (solo informa la tarea que falló).
- El HTML del correo escapa los valores del detalle (`infra/kestra/flows/enviar-avisos.yml`, `pnpm test:kestra:copias`).
- Recorrido SC-007 (apagado = sin correo, encendido = tres consultas en un correo): `avisos_recorrido_sc007.test.sql`.

## Aviso de consulta nueva (FR-012)

MSF-562 conectó el aviso de consulta nueva a `emitir_aviso` con alcance por empresa: el disparador de `dominio.consultas` ya no encola en `dominio.consultas_avisos`; emite `consulta_nueva` con la empresa de la consulta y solo llega a quienes acceden a ella.

MSF-853 (gate) eliminó el camino directo que quedó sin uso: la Edge Function `enviar-aviso-consulta`, el flow de Kestra `avisos-consultas`, la tabla `dominio.consultas_avisos` y sus tres RPC (`avisos_consulta_pendientes`, `tomar_aviso_consulta`, `cerrar_aviso_consulta`). La revisión de los E2E confirmó que por esa vía no sale correo SMTP de «nueva consulta». Como consecuencia, la dirección de avisos por empresa (`dominio.consultas_configuracion`, que edita la ficha de la empresa) ya no alimenta ningún aviso: el aviso sale solo por la cola de plataforma, según las preferencias de cada persona.

## Relación con el correo masivo a clientes

Los avisos de esta guía son internos (hacia el equipo) y cada persona los enciende o apaga. El correo masivo a clientes
(MSF-155) es otra cosa: lo redacta el equipo, sale en lotes con cupo diario por el flow `correo-masivo` y cada cliente
puede darse de baja. No usa `avisos_pendientes` ni estas preferencias. Ver [`correo-masivo.md`](./correo-masivo.md).

## Resumen semanal por correo (F-REP-08, MSF-265)

El resumen semanal para los administradores **no usa la cola `avisos_pendientes` ni el flow `enviar-avisos`**: es un correo por organización (no por persona) con contenido propio, que sigue el patrón del resumen de reposición (Kestra → Edge Function `enviar-resumen-semanal` → RPC de `service_role` → SMTP). Sí reutiliza de MSF-189 el catálogo `tipos_aviso` (tipo `resumen_semanal`, sección `usuarios_permisos`) y `preferencias_aviso` para la **baja personal** desde `/cuenta/avisos`: sin fila de preferencia = recibe el resumen. La pausa de toda la organización se hace en «Mi organización». Detalle en [Resumen semanal por correo](resumen-semanal-correo.md).
