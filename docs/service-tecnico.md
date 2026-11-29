---
owner: tecnico
sources:
  - specs/20261020-100000-service-alta-estados-y-permisos
  - specs/20261022-100000-service-listado-items-e-impresion
  - specs/20261028-100000-service-cobro-y-avisos
  - specs/20261028-100000-service-seguimiento-y-reportes
  - specs/20270323-100000-service-ideas-futuras-v2
  - design/pantallas/ServicioModelos.dc.html
  - supabase/migrations/20261020100700_service_funcionalidad.sql
  - supabase/migrations/20261020140000_reparaciones_lectura_por_tienda.sql
---

# Service técnico

Épica MSF-182 · spec en `specs/20261020-100000-service-alta-estados-y-permisos/`. Este documento crece con cada
historia; hoy cubre **F-SVC-01 · Modelos de equipo y estados de reparación configurables** (MSF-254) y
**F-SVC-02 · Alta y edición de reparación** (MSF-283).

## Índice y cierre de la épica (MSF-182)

- Datos y RLS: [Modelo de datos (F-SVC-01)](#modelo-de-datos-f-svc-01), [(F-SVC-02)](#modelo-de-datos-f-svc-02).
- RPC: catálogos, reparaciones y estado/entrega/anulación (secciones arriba). Permisos y rol Técnico: `docs/permisos-por-rol.md`.
- **Revisión de seguridad (T046)**: las cuatro tablas (`modelos_equipo`, `estados_reparacion`, `reparaciones`, `reparacion_historial`) están en `dominio` con RLS por organización y nivel de `service_tecnico`; roles y actividad son solo datos en `public`. Toda RPC lleva `revoke … from public, anon` y `grant execute … to authenticated`; las `security definer` fijan `search_path = ''`. Los costos no tienen `select` directo y salen enmascarados sin `ver_costos`. El rol Técnico es solo datos (matriz fija). Evidencia: `supabase/tests/database/rls_en_toda_tabla.test.sql` (recorre `public` + `dominio` y falla sin RLS), `service_catalogos.test.sql`, `service_reparaciones.test.sql` y `service_estado_entrega.test.sql` (RPC, grants y máscara de costos), y las migraciones `supabase/migrations/20261020*` de Service técnico.
- **Diferencias con el prototipo** (F-SVC-01): sin «Disponible en», sin «Avisar al cliente» ni «Imprimir orden». El listado con KPIs, los ítems y la impresión del remito se entregaron después, en la épica MSF-199 (ver la sección de cierre más abajo).
- **Contradicciones prototipo↔requisitos**: el switch «Activo» de Estados y la edición de modelos no están dibujados en el prototipo y se agregan por pedido de la spec (US1).

## Índice y cierre de la épica MSF-199 (listado, ítems e impresión)

Spec: `specs/20261022-100000-service-listado-items-e-impresion/`. Guías: [Ítems y costos](service-items.md) (F-SVC-06), [Listado con filtros](service-listado.md) (F-SVC-04) e [Impresión de orden y remito](service-impresion.md) (F-SVC-07). Épica MSF-124: [Fotos y adjuntos](service-adjuntos.md) (F-SVC-20) [Reingreso por garantía](service-garantia.md) (F-SVC-21) y [Consulta de estado por el cliente con enlace](service-seguimiento.md) (F-SVC-22).

- **Revisión de seguridad (T031)**: `dominio.reparacion_items` (esquema `dominio`: entidad de negocio del taller) tiene RLS por organización, nivel `service_tecnico` y tienda accesible, sin `insert/update/delete` ni acceso de `anon`; sus FK compuestas impiden apuntar a reparaciones o productos de otra organización. `agregar_item_reparacion`, `quitar_item_reparacion` y `listar_reparaciones` son `security definer` con `search_path = ''`, `revoke … from public, anon` y `grant execute … to authenticated`; `listar_reparaciones` reaplica a mano el límite de la RLS de `reparaciones` (organización, `lectura`+ y `empresas_accesibles()`) y no devuelve costos. `ganancia_estimada` sale `null` sin `ver_costos` y los documentos imprimibles nunca leen costos ni ganancia. Los cambios de columnas de `reparaciones` (`total_mano_obra`, `total_repuestos`) también viven en `dominio`; la actividad es solo datos en `public`. Evidencia: `service_items.test.sql`, `service_listado.test.sql` y `rls_en_toda_tabla.test.sql`.
- **Recorrido completo (SC-007)**: E2E `apps/web/e2e/service-recorrido.e2e.ts` (alta, ítems, estados, entrega, remito sin costos y listado). Se omite sin `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`; se corre con `pnpm dev:supabase` y las variables del stack local (ver `docs/e2e-app.md`).
- **Diferencias con el prototipo**: «Avisar al cliente» queda fuera de alcance; la impresión es una vista A4 propia de Service (sin PDF de servidor).
- **Contradicciones prototipo↔requisitos**: el listado filtra por período sobre la *entrega prevista* e incluye en «mes» las reparaciones sin fecha, decisión de la spec que el prototipo no dibuja.

## Índice y cierre de la épica MSF-124 (adjuntos, garantía, seguimiento y reportes)

Spec: `specs/20261028-100000-service-seguimiento-y-reportes/`. Guías: [Fotos y adjuntos](service-adjuntos.md) (F-SVC-20), [Reingreso por garantía](service-garantia.md) (F-SVC-21), [Consulta de estado por el cliente con enlace](service-seguimiento.md) (F-SVC-22) y [Reportes y exportación](service-reportes.md) (F-SVC-23).

- **Revisión de seguridad (T056, FR-090)** — hecha con los criterios de `authz-security` (autorización, aislamiento por organización, escalada) e `infra-security` (bucket, Edge Function, grants), leyendo las migraciones `20270219130100…160400` y sus pgTAP:
  - **RLS de las tres tablas nuevas**: `dominio.reparacion_adjuntos` (policy `select` por organización, nivel de `service_tecnico` y tienda accesible; sin grants de escritura), `dominio.reparacion_enlaces_consulta` y `public.consultas_publicas_intentos` (RLS habilitada **sin políticas ni grants** para `anon`/`authenticated`: solo las tocan funciones `security definer`). `dominio` vs `public` según el Principio VII: los adjuntos y los enlaces son datos del taller; el contador de intentos es transversal a un endpoint público y no lleva `organizacion_id`. `rls_en_toda_tabla` recorre ambos esquemas.
  - **Bucket privado**: `reparacion-adjuntos` se crea con `public = false`, tope de 5 MiB y MIME `jpeg/png/webp`; las policies de `storage.objects` (select/insert/delete) limitan por organización y el conteo por reparación usa una función `security definer` (`20270219140600`). Los archivos se leen con URL firmada de 5 minutos.
  - **Edge Function pública sin sesión**: `consultar-estado-reparacion` tiene `verify_jwt = false` a propósito (la página pública no tiene sesión); la service-role vive solo en el servidor. Antes de tocar datos cuenta la consulta por IP hasheada y corta con 429 (30 consultas por ventana de 600 s); un token inexistente, mal formado o de otra reparación responde el mismo 404 uniforme.
  - **Token del enlace**: 192 bits generados en la base, único por reparación, sin RPC para `anon`; `obtener_enlace_consulta` exige `edicion` y tienda accesible.
  - **Lista blanca**: `private.estado_publico_reparacion` arma el JSON campo por campo (nunca `select *`) y el handler lo filtra de nuevo; no sale cliente, contacto, serie, falla, técnico, importes ni adjuntos.
  - **Vistas sin costos**: `analitica.service_reparaciones` y `analitica.service_reparacion_items` exponen totales al cliente, nunca costos ni ganancia, solo `select` para `superset_analitica` (`revoke all … from public, anon, authenticated`).
  - **`anon` sin ejecución**: toda RPC nueva lleva `revoke … from public, anon`; las que atiende la Edge Function (`registrar_consulta_publica`, `obtener_estado_publico_reparacion`) se conceden **solo a `service_role`**, y las de la app a `authenticated`. Todas las `security definer` fijan `search_path = ''`.
  - **Tablero y reportes (FR-062, FR-064)**: el acceso restringido se resuelve en la pestaña («Acceso restringido» sin `lectura`, y 403 sin pedir token).
  - **Límite conocido**: el contador es por IP hasheada (no por tienda ni por token) y purga de forma acotada (100 filas por llamada) las ventanas vencidas; la IP real depende de las cabeceras del proxy del despliegue (ver `service-seguimiento.md`).
  - Evidencia: `service_adjuntos.test.sql`, `service_garantia.test.sql`, `service_enlace_consulta.test.sql`, `service_analitica.test.sql`, `service_reportes_acceso.test.sql`, `rls_en_toda_tabla.test.sql` y el test del handler de la Edge Function.

## Índice y cierre de la épica MSF-232 (cobro, avisos y ficha del cliente)

Spec: `specs/20261028-100000-service-cobro-y-avisos/`. Guías: [Cobro con comprobante de Ventas](service-cobro.md) (F-SVC-13), [Avisos al cliente por correo](service-avisos.md) (F-SVC-14) y [Reparaciones en la ficha del cliente](service-cliente-reparaciones.md) (F-SVC-15).

- **Revisión de seguridad (T033)**: `dominio.reparacion_avisos` (esquema `dominio`: entidad de negocio del taller) tiene RLS por organización, nivel `service_tecnico` y tienda accesible, sin escritura directa ni acceso de `anon`. Las columnas nuevas de `comprobantes_venta` (`origen_tipo`, `origen_id`) y `comprobantes_venta_lineas` (`sin_stock`) siguen en `dominio`. Las RPC nuevas son `security definer` con `search_path = ''`, `revoke … from public, anon` y `grant execute … to authenticated`; las funciones del flow están en `private` y solo las ejecuta `kestra_orquestacion`. El índice único parcial de `(organizacion_id, origen_tipo, origen_id)` más `for update` hacen idempotente y seguro ante concurrencia a `generar_comprobante_reparacion`. El correo escapa los valores y no lleva importes. Evidencia: `service_cobro.test.sql`, `service_cobro_stock.test.sql`, `service_avisos.test.sql`, `service_cliente_reparaciones.test.sql`, `reparaciones-aviso-correo.test.mjs` y `rls_en_toda_tabla.test.sql`.
- **Recorrido completo (SC-009)**: E2E `apps/web/e2e/service-cobro-avisos.e2e.ts` (reparación de dos ítems, comprobante, cobro, aviso y pestaña del cliente). Se omite sin `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`; con `E2E_CORREO_KESTRA=1` (Kestra y Mailpit levantados) también espera el correo recibido. El estado «Cobrado» se marca desde Node porque el disparo desde cobros aún no tiene pantalla (F-VTA-10, FR-026).
- **Diferencias con el prototipo**: `ServicioReparacion.dc.html` trae el botón «Avisar al cliente» y el mensaje «Aviso enviado al cliente» (se respetan); `ClienteFicha.dc.html` no dibuja la pestaña «Reparaciones». Sin artboard, y por pedido de la spec: el botón «Generar comprobante» y la tarjeta «Comprobante asociado», la casilla «Avisar al cliente» al cambiar el estado, el historial de avisos con «Reenviar», el aviso «El cliente no tiene correo», la pestaña «Reparaciones» con su estado vacío y el correo mismo.
- **Contradicciones prototipo↔requisitos**: la ficha del cliente era una sola página sin pestañas y la épica pide la nueva; se agregan «Datos» (todo el contenido actual) y «Reparaciones» (*Decisiones abiertas* 5, nombre «Datos» propuesto). La alícuota del comprobante de Service es provisoria (*Decisiones abiertas* 1).

## Modelo de datos (F-SVC-02)

Esquema (Constitución, Principio VII): `dominio.reparaciones` es la entidad central del negocio del taller y
`dominio.reparacion_historial` su bitácora; las dos van a **`dominio`**, no a `public`. Las RPC viven en `public`
(contrato de la app) y las ayudas internas en `private`.

| Tabla | Columnas | Reglas |
|-------|----------|--------|
| `dominio.reparaciones` | `id`, `organizacion_id` (de la sesión), `empresa_id` (Tienda), `numero`, `cliente_id`, `contacto`, `modelo_id`, `estado_id`, `numero_serie` (opcional), `accesorios`, `falla`, `costo_mano_obra`, `costo_repuestos` (ARS sin IVA, ≥ 0), `tecnico_id`, `ingreso_en`, `entrega_prevista`, `entrega_real`, `entregado_por`, `anulada_en`, `anulada_motivo`, `creado_en`, `updated_at` | `unique (empresa_id, numero)`: la serie es **por empresa**. FK compuestas `(cliente_id, organizacion_id)`, `(modelo_id, organizacion_id)` y `(estado_id, organizacion_id)` contra Clientes, Modelos y Estados: no se puede cruzar organización. `unique (id, organizacion_id)` habilita la FK del historial. `entrega_prevista >= ingreso_en`; la anulación se guarda completa (fecha y motivo juntos). Sin `delete`: se anula (F-SVC-03). |
| `dominio.reparacion_historial` | `id`, `organizacion_id`, `reparacion_id`, `tipo` (`alta`/`estado`/`entrega`/`anulacion`), `estado_anterior_id`, `estado_nuevo_id`, `nota`, `usuario_id`, `creado_en` | Solo lectura para la app: no hay grants de `insert`/`update`/`delete`. Lo escriben las RPC `security definer` en la misma transacción que la operación. FK compuestas por organización. |

**RLS**: las dos tablas filtran por `organizacion_id = private.organizacion_id()` y por nivel de `service_tecnico`
(`private.nivel_seccion` en `lectura`/`edicion`) para `select`. `anon` no tiene privilegios. `reparaciones` **no**
tiene políticas ni grants de escritura: todas las escrituras pasan por RPC. Los **costos internos no tienen `select`
directo** (grant por columna sin `costo_mano_obra` ni `costo_repuestos`): solo los devuelve `obtener_reparacion`,
enmascarados en `null` sin la acción `ver_costos` (FR-021).

Disparadores `before insert or update`: validan que la tienda y el técnico sean de la organización, normalizan
textos, redondean importes a dos decimales, mantienen `updated_at` solo ante un cambio real (bloqueo optimista) y
rechazan cargar costos sin `ver_costos` (`42501`). Sin sesión (migraciones, sembrados) el control de costos no
aplica.

## Modelo de datos (F-SVC-01)
Esquema (Constitución, Principio VII): las dos tablas son entidades de negocio del producto → **`dominio`**.
Ambas son **por organización** (no por empresa), con RLS, sin `delete` y sin acceso de `anon`.

| Tabla | Columnas | Reglas |
|-------|----------|--------|
| `dominio.modelos_equipo` | `id`, `organizacion_id` (de la sesión), `equipo`, `modelo`, `mano_obra_base` (ARS, sin IVA, `numeric(12,2)` ≥ 0), `activo`, `creado_en`, `updated_at` | Equipo + modelo únicos por organización sin distinguir mayúsculas ni tildes (incluye inactivos): índice `modelos_equipo_org_equipo_modelo_key`. `unique (id, organizacion_id)` para la FK compuesta de F-SVC-02. |
| `dominio.estados_reparacion` | `id`, `organizacion_id`, `nombre`, `descripcion` («Qué significa»), `orden`, `avisa_cliente`, `cierra`, `tono`, `activo`, `creado_en`, `updated_at` | Nombre único por organización sin distinguir mayúsculas ni tildes: índice `estados_reparacion_org_nombre_key`. `orden` no es único a propósito (permite el intercambio atómico). `orden` es **orientativo**: el `grant insert` lo incluye porque `crear_estado_reparacion` es `security invoker`, así que un insert directo por la API puede duplicarlo sin pasar por el bloqueo de la RPC; `mover` desempata por `id` y el orden mostrado sigue siendo estable. `cierra` y `tono` los fija el sembrado: la API no los escribe. Por la misma razón (`security invoker`) el `grant update` por columna incluye `orden` —`mover_estado_reparacion` lo necesita—: una persona con `edicion` puede escribir `orden`, `nombre` o `activo` directo por la API, saltándose el bloqueo por organización y el `updated_at` de las RPC; queda acotado a su organización por RLS y es un límite conocido (la UI siempre pasa por las RPC). |

`private.clave_texto(text)` (minúsculas, sin espacios de los bordes, sin tildes) arma la clave de comparación; no hay
`unaccent` en el stack.

**RLS**: `organizacion_id = private.organizacion_id()` y nivel de la sección `service_tecnico`
(`private.nivel_seccion`): `select` con `lectura` o `edicion`; `insert`/`update` con `edicion`. Un disparador
`before insert or update` recorta los textos y hace avanzar `updated_at` solo ante un cambio real (bloqueo optimista).

## Sembrado (F-SVC-01)

`private.sembrar_service(organizacion)` (idempotente) crea los **siete modelos** y los **siete estados** del
prototipo (`design/pantallas/ServicioModelos.dc.html`, `ServicioEstados.dc.html`). Corre por disparador al crear una
organización y por relleno de las existentes. No pisa lo que la organización ya editó.

- Modelos: Nintendo Switch Estándar / Lite / OLED, Joystick Pro Controller / Joy-Con (par), PlayStation 4 Slim
  (**inactivo**, como en el prototipo) y PlayStation 5 Estándar.
- Estados (en orden): Recibido, En diagnóstico, Esperando repuesto, En reparación, Listo para entregar, Entregado,
  Sin reparación. Cierran: Entregado y Sin reparación. Avisan al cliente: Recibido, Esperando repuesto, Listo para
  entregar y Sin reparación.
- El **octavo estado** que menciona la épica se define con el cliente y se agrega desde la pantalla, sin migración.

## RPC de catálogos (F-SVC-01; todas `security invoker`; exigen `edicion`; `revoke … from public, anon`, `grant execute … to authenticated`)

| RPC | Qué hace |
|-----|----------|
| `crear_modelo_equipo(equipo, modelo, mano_obra_base)` | Alta. Duplicado → `23505`. |
| `actualizar_modelo_equipo(id, actualizado_en, equipo, modelo, mano_obra_base)` | Edición con bloqueo optimista (conflicto de edición si cambió; código en [errores de negocio](errores-negocio-postgrest.md)). |
| `cambiar_estado_modelo_equipo(id, activo)` | Activa/desactiva; idempotente. |
| `crear_estado_reparacion(nombre, descripcion, avisa_cliente)` | Alta al final del orden (serializada por organización). |
| `actualizar_estado_reparacion(id, actualizado_en, nombre, descripcion, avisa_cliente)` | Edición con bloqueo optimista (mismo código de conflicto). |
| `mover_estado_reparacion(id, 'subir' \| 'bajar')` | Intercambia `orden` con el vecino en una sola sentencia; en un extremo no hace nada. |
| `cambiar_estado_estado_reparacion(id, activo)` | Activa/desactiva; idempotente. |

`avisa_cliente` y `cierra` se guardan y se muestran; además, al cambiar una reparación a un estado con `avisa_cliente`, se avisa sin tocar la casilla «Avisar al cliente» (se puede tildar o destildar; los estados que cierran no avisan; el envío es el de F-SVC-14).

En ambas pantallas, con `edicion`, el botón «Editar» de cada fila abre el mismo diálogo precargado (equipo/modelo/mano de obra; nombre/«Qué significa»/aviso) y guarda con `actualizar_*` y bloqueo optimista por `updated_at`. Límite conocido: desactivar un estado que cierra (p. ej. «Entregado») no tiene guarda en esta épica; el aviso por uso es FR-019 (F-SVC-02).

## RPC de reparaciones (F-SVC-02)

Todas son `security definer` (la tabla no admite escritura directa), fijan la organización desde la sesión, exigen
`edicion` en `service_tecnico` (salvo las de lectura, que aceptan `lectura`) y llevan `revoke … from public, anon` +
`grant execute … to authenticated`. Los errores de validación usan `22023` y llevan el campo afectado en `hint`;
sin permiso `42501`; anulada «estado que no admite la acción». El conflicto de edición y el «no existe» (códigos en [`errores-negocio-postgrest.md`](errores-negocio-postgrest.md)) no llevan el mismo código en todas las funciones (por ejemplo `obtener_reparacion`, `historial_reparacion` y los catálogos de modelos y estados): ver [errores de negocio](errores-negocio-postgrest.md).

| RPC | Qué hace |
|-----|----------|
| `crear_reparacion(empresa, cliente, modelo, contacto, serie, accesorios, falla, costo_mano_obra, costo_repuestos, tecnico, entrega_prevista)` | Valida tienda accesible, cliente no archivado, modelo activo y técnico elegible (todos de la organización). Asigna el **próximo número de la empresa** bajo `pg_advisory_xact_lock`, el **primer estado activo por `orden`** y el **ingreso de hoy** (zona Argentina). Escribe el evento `alta` del historial y la actividad `reparacion.creada`. Devuelve la reparación como JSON con `codigo` `R-0001`. |
| `actualizar_reparacion(id, updated_at, cliente, modelo, contacto, serie, accesorios, falla, costo, costo, tecnico, ingreso, entrega_prevista)` | Bloqueo optimista por `updated_at` («conflicto de edición» si cambió) y `for update` para serializar ediciones. No cambia número, tienda ni estado; rechaza anuladas («estado que no admite la acción»). Valida cliente y modelo obligatorios, importes ≥ 0 y entrega prevista ≥ ingreso. `null` en un costo = sin cambio; un valor exige `ver_costos`. |
| `obtener_reparacion(id)` | Devuelve la reparación con cliente, modelo, estado y tienda. Acepta `lectura`. Solo de tiendas accesibles (si no, error de «no existe»; ver [errores de negocio](errores-negocio-postgrest.md)). Los costos llegan `null` sin `ver_costos`; `puede_ver_costos` le dice a la UI qué mostrar. |
| `tecnicos_de_service()` | Usuarios activos de la organización con `edicion` en Service técnico: solo `user_id` y nombre visible (sin nombre: "Técnico sin nombre", nunca el email). |
| `uso_modelo_equipo(id?)` / `uso_estado_reparacion(id?)` | Cantidad de reparaciones que usan cada modelo/estado (`security invoker`: rige la RLS). Sin id devuelven todos los que tienen uso. |

`private.siguiente_numero_reparacion(empresa)` toma un bloqueo asesor por empresa que se libera al terminar la
transacción y calcula `max(numero) + 1`: dos altas simultáneas se serializan, sin repetidos ni saltos, y el número
no se consume si la transacción falla. `private.codigo_reparacion(numero)` arma `R-0001` solo para presentar; la
base guarda el entero.

## Alta, edición y uso (F-SVC-02)

- **Cliente**: `ClienteSelector` busca con `public.buscar_clientes` (RLS de la organización, sin bajar la lista
  completa). Al elegirlo, **Contacto** se completa con celular, si no teléfono, si no correo, y queda editable
  (FR-014).
- **Alta rápida de cliente** (FR-015): si la persona puede editar Clientes, «Nuevo cliente» abre
  `AltaRapidaClienteDialog`, que reutiliza el alta de la pantalla Clientes (recurso `clientes` de Refine,
  `validarCliente`/`aValores` y `guardar_empresas_de_cliente`), **sin duplicar validaciones**. En `main` todavía no
  existe la RPC de alta mínima de MSF-180 (Decisión abierta 7): cuando llegue, solo cambia el cuerpo de ese
  diálogo. El cliente creado queda elegido en la reparación; los errores se muestran dentro del diálogo.
- **Pantalla** `/service-tecnico/reparaciones/nueva` y `/service-tecnico/reparaciones/:id`: breadcrumb
  «Reparaciones», título `Nueva reparación` o `Reparación R-000N` con cliente · equipo, tarjeta «Cliente y equipo»
  (Tienda, Cliente, Contacto, Consola o equipo, Modelo, N.º de serie, Accesorios, Falla), tarjeta «Costo interno»
  (solo con `ver_costos`) y tarjeta «Técnico y fechas» (Técnico, Ingreso, Entrega prevista, Entrega real de solo
  lectura). «Guardar» crea o edita; el alta navega al detalle recién creado.
- **Tienda**: por defecto la empresa activa; no se puede cambiar al editar (la numeración y la pertenencia quedan
  fijadas en el alta). El selector solo ofrece empresas accesibles (`useEmpresasAccesibles`).
- **Costos**: son internos (ARS, sin IVA). Sin `ver_costos` no se ven ni se editan; la base los enmascara y rechaza
  escrituras (`42501`). No es el «Total al cliente» (MSF-199).
- **Conflicto**: si otra pestaña guardó antes, la RPC devuelve `40001`; la pantalla muestra «Otra persona modificó
  esta reparación…» con «Recargar» y no pisa nada.
- **Anuladas y lectura**: una reparación anulada se muestra marcada y deshabilitada (FR-017); con `lectura` se ve
  pero no se ofrece «Guardar». Las anuladas tampoco admiten edición en la base (`55000`).
- **Pestaña Reparaciones** (FR-018): ofrece «Nueva reparación» y lleva al detalle. La tabla, los KPIs y los filtros
  son de MSF-199; esta historia no los implementa.
- **Uso y desactivación** (FR-019): Modelos y Estados muestran la columna **Reparaciones** con la cantidad de
  reparaciones que los usan. Al desactivar uno en uso se abre un aviso con la cantidad y se pide confirmación; el
  modelo/estado deja de ofrecerse en altas nuevas pero las reparaciones existentes lo conservan.
- **Actividad** (FR-020): `reparacion.creada` y `reparacion.editada` se registran en la misma transacción, con el
  código visible; sin cambio real no hay evento (ver `docs/actividad.md`).

## Estado, historial, entrega y anulación (F-SVC-03)

Esquema (Principio VII): sin tablas nuevas. `dominio.reparaciones` y `dominio.reparacion_historial` siguen en
`dominio` con RLS por organización, tienda accesible y nivel de `service_tecnico`; las RPC viven en `public`.

| RPC (`security definer`, `search_path = ''`) | Qué hace |
|---|---|
| `cambiar_estado_reparacion(p_id, p_estado_id)` | Exige `edicion` y tienda accesible; bloquea la fila (`for update`); el estado debe ser activo y de la organización (`22023`, hint `estado_id`); rechaza anuladas y cerradas por entrega («estado que no admite la acción»); un estado que cierra se rechaza (va por la entrega). **Idempotente**: elegir el estado actual devuelve la reparación sin historial ni actividad nuevos. Escribe el evento `estado`. |
| `registrar_entrega_reparacion(p_id, p_estado_id, p_entrega_real, p_entregado_por)` | Estado con `cierra = true`; `entrega_real` no anterior al ingreso ni futura (hora de Argentina); `entregado_por` obligatorio (hasta 200). Guarda la entrega y cambia el estado en la misma transacción; escribe el evento `entrega` (la nota lleva quién entregó). |
| `anular_reparacion(p_id, p_motivo)` | Motivo obligatorio (hasta 500). Guarda `anulada_en`/`anulada_motivo`, escribe el evento `anulacion`. **Irreversible**: no hay RPC inversa y repetirla da «estado que no admite la acción». |
| `historial_reparacion(p_id)` | Lectura con `lectura` o `edicion` y tienda accesible: tipo, estados **por nombre**, nota, usuario (nombre y apellido; sin ellos «Usuario sin nombre», nunca el email, migración `20261020150000`) y fecha, más reciente primero. |

Todas hacen `revoke … from public, anon` y `grant execute … to authenticated`; sin `edicion` las tres mutaciones dan
`42501` (con `lectura` o `ninguno`). Una reparación anulada queda de **solo lectura**: tampoco se edita
(`actualizar_reparacion` ya la rechaza) ni se cambia de estado ni se entrega. Los eventos del historial usan
`clock_timestamp()` para que su orden sea estable dentro de una transacción.

### Transiciones admitidas

No hay una tabla de transiciones: el orden de los estados define el flujo inicial, pero cualquier estado **activo** de la
organización se puede elegir desde otro (también hacia atrás, para corregir). Las reglas fijas son: un estado que
**cierra** solo se alcanza con la entrega (diálogo de fecha y quién entregó); después de entregar o anular no hay más
cambios; desactivar un estado no altera las reparaciones que ya lo tienen (se muestra «(desactivado)»).

### Pantalla (detalle de la reparación)

- Sección **Estado**: selector con los estados activos y el «Qué significa» del elegido; con nivel `lectura` o
  reparación anulada se muestra solo el texto del estado (sin controles). Cerrada → selector deshabilitado con aviso.
- **Historial de estados** (`components/service/HistorialEstados.tsx`): estado · fecha · usuario, más reciente primero.
- `EntregaDialog` (se abre al elegir un estado que cierra) y `AnularDialog` (botón «Anular», motivo obligatorio, aviso de
  irreversibilidad): errores por campo, foco al primer campo inválido, teclado y lector de pantalla.
- Cliente: `lib/reparaciones.ts` (`cambiarEstadoReparacion`, `registrarEntregaReparacion`, `anularReparacion`,
  `listarHistorial`, `validarEntrega`, `validarMotivoAnulacion`). El conflicto o falta de permiso se mapea a mensajes claros.

### Pruebas

pgTAP `supabase/tests/database/service_estado_entrega.test.sql`, Vitest (`reparacion-estado.test.tsx`,
`lib/reparaciones.test.ts`) y E2E `apps/web/e2e/service-tecnico.e2e.ts` (alta → tres estados → entrega; se omite sin
`SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`, ver `docs/e2e-app.md`).

### Reversión

Migraciones aditivas `20261020120100` a `20261020120400`; la reversión está en el encabezado de cada una
(`drop function` de las RPC y `drop trigger`/`function` de la actividad), en una migración posterior.

## Actividad

Disparadores `security definer` en la misma transacción: `modelo.creado|editado|desactivado|reactivado`,
`estado.creado|editado|desactivado|reactivado|reordenado`, `reparacion.creada` y `reparacion.editada`, con el
nombre o código visible (nunca ids). Sin evento si no hubo cambio real; ni sin sesión (migraciones) ni durante el
sembrado de una organización nueva (`app.sembrando`, aunque la cree una persona con sesión) se registra nada. La
edición de una reparación no registra evento si solo cambian estado, entrega o anulación (eso es de F-SVC-03). Ver
`docs/actividad.md`.

## Pantallas y menú

- Menú **Servicio técnico** con tres entradas: **Reparaciones** (`/service-tecnico/reparaciones`),
  **Modelos** (`/service-tecnico/modelos`) y **Estados de reparación** (`/service-tecnico/estados`). Es visible por
  nivel de `service_tecnico` **y** por la funcionalidad `service-tecnico` de la organización
  (`private.tiene_feature`, vía `useFeatureHabilitada`). `/service-tecnico` y las rutas desconocidas redirigen a
  Reparaciones.
- La pantalla Estados incluye el switch «Activo» (RPC `cambiar_estado_estado_reparacion`); no está en el prototipo, lo pide el Independent Test de US1. Modelos y Estados ejecutan una operación a la vez (guard `ocupado`).
- Rutas `/service-tecnico/reparaciones`, `/service-tecnico/reparaciones/nueva`, `/service-tecnico/reparaciones/:id`,
  `/service-tecnico/modelos` y `/service-tecnico/estados`, protegidas por `RequiereServiceTecnico`
  («Acceso restringido» sin nivel o sin funcionalidad). Recursos `service-tecnico-reparaciones`,
  `service-tecnico-modelos` y `service-tecnico-estados` en `SECCION_POR_RECURSO` y `RECURSOS_CONDICIONADOS_A_FEATURE`.
- **Registrar la funcionalidad no la habilita**: un superadmin la activa por organización desde *Funcionalidades*.
  La migración `20261020100700_service_funcionalidad.sql` (y `supabase/seed.sql` en un reset desde cero) la registra.
  **Runbook de despliegue**: si la base no tenía ningún superadmin al migrar, la migración solo avisa (`raise notice`) y
  no registra nada; tras el primer alta de superadmin hay que registrar `service-tecnico` en *Funcionalidades*
  (o `select public.registrar_feature(...)` como superadmin) y verificar con
  `select 1 from public.features where id = 'service-tecnico'` — si no devuelve fila, el menú no aparece.
- Diferencias con el prototipo (decisiones confirmadas de la spec): sin «Disponible en» (los modelos son de la
  organización) y sin editar un modelo desde la pantalla (el prototipo solo dibuja el alta; la RPC de edición
  existe). La columna *Reparaciones* de Modelos y Estados la agrega F-SVC-02 (FR-019).
- En la reparación quedan fuera de alcance (matriz pantalla↔criterios): ítems de mano de obra y repuestos, Total al
  cliente, «Imprimir orden», «Avisar al cliente» (solo se guarda el indicador de los estados) y el listado con KPIs
  y filtros (MSF-199). El selector de Estado, el historial, la entrega y la anulación son de F-SVC-03.

## Reversión

Todas las migraciones son aditivas y llevan su reversión en el encabezado. Orden inverso de F-SVC-02: actividad
(`20261020110700`) → uso (`20261020110600`) → lectura (`20261020110500`) → edición (`20261020110400`) → historial y
alta (`20261020110300`) → numeración (`20261020110200`) → tabla `dominio.reparaciones` (`20261020110100`). Para
F-SVC-01: actividad → RPC → sembrado → tablas → función `private.clave_texto`. Exportar antes los datos; no se
destruyen columnas ni tablas en el mismo PR que las crea.

## Pruebas

- pgTAP `supabase/tests/database/service_catalogos.test.sql` (SC-001) y
  `supabase/tests/database/service_reparaciones.test.sql` (SC-003: aislamiento, numeración, conflictos, costos,
  uso); `rls_en_toda_tabla` recorre `public` + `dominio`.
- Vitest: `lib/serviceTecnico.test.ts`, `lib/reparaciones.test.ts`, `pages/service-tecnico/*.test.tsx`,
  `components/service/*.test.tsx`, `components/navegacion/SiderPanel.test.tsx` (SC-002, SC-004).

## Secretos (gitleaks)

`pnpm calidad` marca gitleaks como «saltado» en máquinas sin el binario ni Docker (el paquete npm homónimo es un
placeholder). En CI (job `quality`, gitleaks nativo v8.30.1) el escaneo de este PR dio `no leaks found`; este cambio
no agrega secretos ni claves (solo migraciones, UI y docs).

## Lectura por tienda y validaciones del disparador (devolución MSF-283)

- La lectura de `reparaciones` y `reparacion_historial` (política `select`), `obtener_reparacion` y los conteos `uso_*` exigen
  que la tienda esté en `private.empresas_accesibles()`, igual que crear y actualizar: quien accede solo a la tienda A no
  ve las de la tienda B. Los conteos `uso_*` reflejan, por lo tanto, solo las tiendas accesibles de quien consulta.
- `private.validar_reparacion()` revalida la membresía del técnico solo al insertar o si `tecnico_id` cambia, para no trabar
  la edición cuando el técnico asignado fue dado de baja. Rechaza un `ingreso_en` futuro (`22023`, hint `ingreso_en`).
- Migración `20261020140000_reparaciones_lectura_por_tienda.sql` (aditiva; reversión documentada en su cabecera).
- La pantalla muestra «Revisá los campos marcados» y mueve el foco al primer campo con error.

## Repuestos y stock (épica MSF-217)

Los repuestos de una reparación mueven stock real del depósito elegido. Guías: `docs/service-repuestos-stock.md`
(descuento por depósito, F-SVC-10), `docs/service-repuestos-devolucion.md` (devolución al quitar o anular,
F-SVC-11) y `docs/service-repuestos-pendiente.md` (repuesto pendiente de stock, F-SVC-12). Recorrido E2E:
`apps/web/e2e/service-repuestos-stock.e2e.ts` (se omite sin `SUPABASE_URL` / `SUPABASE_SERVICE_ROLE_KEY`).

## Revisión independiente posterior (2026-11-09)

Antes de integrar la épica a `dokploy` se hicieron dos revisiones independientes del diff completo (QA y Code Review técnica + seguridad, con los prompts del SDLC), sobre el código ya integrado. Sin bloqueantes; **se corrigió todo lo que tiene arreglo**:

- **Límite de tasa de la consulta pública**: se dejó de usar `x-real-ip` (falsificable o pisado por un proxy) y una cadena de `x-forwarded-for` más corta que la esperada cae al contador compartido (falla cerrada). La topología Traefik → Kong **sigue sin estar confirmada** en el entorno: hay que probarla en STG antes de promover (`docs/service-seguimiento.md`, «IP»).
- **Reparación anulada en el enlace público**: la respuesta incluye `anulada`, la línea de tiempo no trae el evento de anulación y la página lo dice (FR-044).
- **Reporte «Service técnico»**: backfill idempotente para las organizaciones que ya tienen el módulo (en STG/PROD el tablero quedaba sin asignar); mensaje claro para quien no tiene el rol asignado (`docs/service-reportes.md`).
- **Exportación total**: `reparacion_adjuntos` se exporta y `reparacion_enlaces_consulta` (tokens) se excluye (`docs/exportacion-total.md`).
- **Adjuntos**: el registro compara tipo y tamaño con los metadatos que Storage guardó del objeto; el borrado del objeto reintenta y una subida rechazada limpia los huérfanos viejos de la carpeta (`docs/service-adjuntos.md`).
- **Consistencia**: `obtener_enlace_consulta` y `reingresar_por_garantia` responden «no existe» también para una tienda inaccesible; la purga de intentos usa `for update skip locked`; el importador de Superset ordena y avisa si hay reportes con el mismo nombre; `nginx` agrega `X-Robots-Tag` y `Referrer-Policy` a `/seguimiento/`.
- **Pruebas**: se corrigió un test de pgTAP que elegía el modelo de la organización Dos sin orden, y el archivo `infra/superset/importar-dashboards.test.mjs` (un bloque sin cerrar lo hacía imposible de cargar, y tres de sus pruebas estaban desactualizadas).

**Aceptado a propósito** (decisiones de la spec o de producto, se cambian si el cliente lo pide): el token del enlace se guarda en claro, no vence ni se revoca (*Decisiones abiertas* 4); el tablero compara todas las tiendas de la organización (decisión 6); un reingreso por garantía deja dos eventos de actividad (`reparacion.creada` y `reparacion.reingreso_garantia`).

**No se pudo verificar** (lo valida el CI o hay que hacerlo en STG): los pgTAP y los E2E con sesión; la concurrencia real de la numeración y del tope de 20 (el pgTAP es secuencial y solo comprueba el `for update`); el comportamiento de Traefik/Kong/Storage/Superset en STG/PROD; la revisión visual a 320/768/1440 px (FR-010, manual con `pnpm --filter @platform/web pantallas:capturar`).

## Ideas futuras (épica MSF-118)

Spec: `specs/20270323-100000-service-ideas-futuras-v2/`. Se implementa historia por historia (F-SVC-32, F-SVC-30, F-SVC-31). Guías: [Etiqueta con código QR](service-etiqueta-qr.md) (F-SVC-32, MSF-190: etiqueta imprimible con QR a la reparación, generador de QR propio y su verificación; sin migraciones ni dependencias).

## Funcionalidad no habilitada

La guarda `RequiereServiceTecnico` exige permiso en la sección y la funcionalidad `service-tecnico` habilitada para la organización. Cuando falta la funcionalidad se muestra «Servicio técnico no está habilitado para tu organización», sin hablar del rol ni mandar a pedir acceso a un administrador.

El texto distingue a quien ya es administrador (pedir la activación al soporte de la plataforma), a un superadmin (activarla en Plataforma · Funcionalidades) y al resto (pedirle a un administrador de su organización).

## `obtener_reparacion` fuera del alcance (lote 32 · MSF-638)

Una reparación inexistente, de otra organización o de una tienda a la que la persona no accede responde `PT404` (HTTP 404) con el
mismo mensaje «La reparación no existe»: no hay oráculo de existencia entre organizaciones. Sin la sección `service_tecnico` la
respuesta es `42501` (403) para cualquier id. Migración `20270507180500`; prueba `lote32_obtener_reparacion_404.test.sql`.
