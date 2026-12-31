---
owner: tecnico
sources:
  - specs/20261023-120000-consultas-bandeja-y-aviso
  - specs/20261024-140000-consultas-seguimiento-y-whatsapp
  - infra/kestra/flows-retirados.txt
  - apps/web/src/lib/responderConsulta.ts
  - apps/web/src/lib/respuestasRapidas.ts
  - apps/web/src/lib/textoInicialConsulta.ts
  - apps/web/src/lib/presupuestoDesdePedido.ts
---

# Consultas: bandeja y aviso (MSF-122)

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [versión técnica](tecnico/consultas.md) · [guía de uso](producto/consultas.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Cada consulta que un visitante envía desde una tienda queda registrada en el panel, el equipo la atiende
desde una bandeja y el aviso de la consulta nueva sale por correo a las personas de la organización,
según sus preferencias («Avisos por correo», sin enlace a la consulta). Spec:
`specs/20261023-120000-consultas-bandeja-y-aviso/spec.md`
(contrato en `contracts/consultas.md`).

La bandeja es **solo un registro**: la respuesta al visitante se da fuera del sistema (correo o WhatsApp) y el
panel no envía nada al visitante. El formulario de la tienda, el botón de WhatsApp y el anti-spam son de
Tiendas online (MSF-212).

## Modelo (Principio VII: todo en `dominio`)

| Objeto | Esquema | Para qué |
|---|---|---|
| `dominio.consultas` | `dominio` | Lo que preguntó un visitante a una empresa (entidad de negocio). |
| `dominio.consultas_configuracion` | `dominio` | Dirección de avisos de la empresa (una fila por empresa). |
| `dominio.consulta_items` | `dominio` | Líneas de una consulta de origen `pedido` (lista de pedido de la tienda, MSF-176 B1): producto, SKU, cantidad y precio de referencia. Sin escritura desde la API. |
| `public.consulta_items_bandeja` (vista `security_invoker`) | `public` | Lectura de esos ítems para el panel; hereda la RLS de la tabla. |
| `publico.crear_consulta_publica` | `publico` | Único punto de alta de la bandeja; solo `service_role` y la RPC de la tienda (`publico.enviar_consulta_contacto`, que aplica el anti-spam). `anon` y `authenticated` no la ejecutan. |
| `public.consultas_bandeja` (vista `security_invoker`), `actualizar_consulta`, `contar_consultas_nuevas`, `responsables_consultas`, `guardar_correo_avisos_consultas` | `public` | Lectura y ejecución desde el panel; no guardan datos. |
| `dominio.intereses_whatsapp` | `dominio` | Un registro por cada toque en «Consultar por WhatsApp» de un producto (F-CON-02; hoy solo el sembrado demo la alimenta; ver MSF-657). Sin datos personales. |
| `publico.registrar_interes_whatsapp` | `publico` | Alta del interés; solo `service_role` (MSF-657: ya no es pública; la tienda usa `registrar_consulta_whatsapp`). |
| `public.interes_whatsapp_por_producto` (vista `security_invoker`) | `public` | Lectura agrupada por empresa y producto; no guarda datos. |

## Estados

Tres estados de base en toda organización: **Nueva**, **En curso** y **Resuelta** («En curso» es la propuesta de la spec, Decisión
abierta 1); no se desactivan ni se renombran. El Administrador puede sumar otros en la lista de estados (F-CFG-01,
[`listas-configurables.md`](./listas-configurables.md)) y una consulta puede quedar en cualquier estado activo de su organización
(MSF-595). Todo cambio es manual: asignar o anotar no cambia el estado. Se puede volver de cualquiera a
cualquiera (reabrir). Una consulta que quedó en un estado que luego se desactivó sigue mostrándose en él.

## Permisos

- Sección `consultas` (matriz por rol, resuelta por la empresa activa): `edicion` asigna, anota y cambia el
  estado; `lectura` ve la bandeja y el detalle sin cambiar nada; `ninguno` no ve el menú y la ruta muestra
  «Acceso restringido».
- Las filas se ven solo si la empresa es accesible para la persona (`private.empresas_accesibles()`) y es de su
  organización.
- La dirección de avisos se edita en la ficha de la empresa, pestaña **General**, con `empresas`=`edicion`;
  sin ese nivel el campo es de solo lectura y la RPC responde `42501`.
- Cada cambio relevante queda en `registro_actividad` (`consulta.estado_cambiado`, `consulta.asignada`,
  `consulta.nota_actualizada`).

## RPC pública

`publico.crear_consulta_publica(host, origen, nombre, contacto, mensaje, producto_id)`:

- La empresa sale **solo del host** (`dominio.tiendas`, normalizado); no recibe `empresa_id`.
- Host desconocido, inválido o de empresa desactivada → el mismo error `P0002` genérico, resuelto **antes** de
  validar los datos para que no se pueda sondear qué dominios existen.
- Datos inválidos → `22023` con el campo en `DETAIL`: origen ∈ {`formulario`, `whatsapp`} (el origen `pedido` NO entra por acá: lo crea `private.crear_consulta_pedido`); nombre de 1 a 120;
  contacto correo o teléfono (7 a 15 dígitos), hasta 200; mensaje obligatorio salvo `whatsapp`, hasta 2000;
  `producto_id` de la misma organización.
- Ejecutable por `anon` y `authenticated`. Vive en `publico`, no en `public`, por eso no entra a la lista de
  RPC de `anon` del pgTAP de `docs/acceso-ingreso.md`.
- **Sin anti-spam propio**: el campo trampa y el límite por IP son de la tienda (MSF-212).

## Pedidos de la tienda (B1, MSF-176)

Desde la tienda, un visitante puede enviar una **lista de pedido** (productos y cantidades, sin pagar): llega como una consulta de origen **«Pedido»** con sus ítems. Es la historia B1 de
[`tienda-compra-y-cuentas.md`](./tienda-compra-y-cuentas.md) y está detrás de la bandera `tienda_pedidos` (apagada por defecto; solo dev).

- **Alta**: solo por `publico.enviar_lista_pedido` (límite de 5 envíos por hora por visitante, compartido con el formulario y WhatsApp; idempotente por clave). Crea **una** consulta
  (`origen = 'pedido'`, `mensaje` = la nota, opcional) y sus `dominio.consulta_items` en una transacción. Con cuenta web activa la consulta lleva el `cliente_id` del cliente y los datos de su ficha.
- **Bandeja**: el origen «Pedido» y «Pedido de n productos» en la columna Producto. **Detalle**: bloque «Pedido» (Producto · SKU · Cantidad · Precio de **referencia** · Subtotal de referencia y el total de referencia; los precios
  los calculó el servidor al enviar, tal como los vio la persona, y **no son firmes**), «Nota de la persona» y, con cuenta activa, el cliente (Nº y nombre). Todo se muestra como texto, nunca como HTML.
  «Responder» arma el texto inicial con los ítems y los enlaces `mailto:`/`wa.me` van codificados.
- **Aviso por correo**: el mismo aviso de consulta nueva (cola de plataforma, respeta preferencias y agrupación); para un pedido suma el resumen de los ítems (hasta 10 líneas y «y N más»). El asunto no
  lleva datos del visitante.
- **Crear presupuesto (MSF-941, D-14)**: botón en el detalle de un pedido (solo con edición de `ventas`; la base valida de nuevo). Sin migración: `apps/web/src/lib/presupuestoDesdePedido.ts` llama a `crear_comprobante` (tipo `presupuesto`, cliente de la consulta o Consumidor final, canal `tienda_online`, sin validez; el cliente «Consumidor final» se busca filtrando por la organización) y a `guardar_lineas_comprobante` con `producto_id` y `cantidad` de cada ítem, **sin `precio_manual` ni depósito**: el precio, la escala, el IVA y el depósito los resuelve la base como en cualquier presupuesto (el precio de referencia del pedido no se copia). Los ítems sin producto (borrado después) se omiten y se avisa cuántos. Limitación conocida: son dos llamadas, no una transacción; si falla la segunda, el presupuesto ya existe vacío y la pantalla lo dice («Se creó el presupuesto N° X pero no se pudieron cargar los productos…») y lleva a su ficha para completarlo a mano, sin invitar a reintentar. Las líneas omitidas se avisan en la ficha del presupuesto (estado de la ruta). No cambia el estado de la consulta ni envía nada.
- **Permisos**: igual que cualquier consulta (sección `consultas`, empresa accesible); las líneas tienen la misma RLS. `anon` no lee ni escribe nada.

### Retención de los pedidos (D-20)

**Los pedidos no se borran solos** (ni sus ítems), pero sus datos personales **se anonimizan a los 24 meses sin actividad** (ver «[Retención](#retencion)»); esta épica no inventa otro plazo legal. Qué se guarda: nombre, contacto (correo o teléfono), nota e ítems;
**nunca** dirección, DNI, CUIT ni la IP (el cupo de envíos guarda solo un hash por empresa y se poda a 24 h). Quién lo ve: quien tiene la sección `consultas` ≥ lectura en esa empresa; el aviso por correo llega
a esas mismas personas.

Cómo borrar a mano (no hay una pantalla para borrar consultas): una persona con acceso administrativo a la base ejecuta `delete from dominio.consultas where id = '<consulta>'` (los ítems se van en cascada
por la FK) o, para todo un visitante, borra las consultas con ese contacto. Si se borra un **cliente**, sus pedidos **no se borran**: `cliente_id` queda en `null` (`on delete set null`) pero el nombre y el contacto
de la consulta siguen; hay que borrarlos aparte. La baja de la organización se lleva todo en cascada.

**Seguimiento trazado**: el plazo (24 meses) y la anonimización de consultas ya están («Retención») y la supresión a pedido del titular también («Supresión a pedido del titular»); el vaciado por plazo de la nota de los presupuestos de la tienda también (**MSF-944**, historia 3: «Retención de la nota de los presupuestos de la tienda»). El manual de usuario está en `docs/producto/` (`consultas.md`, `tiendas-online.md`, `ventas-comprobantes.md`, `actividad.md`).

## Interés por WhatsApp (F-CON-02, MSF-226)

Cuenta cuántas veces se tocó «Consultar por WhatsApp» en cada producto (diseño original; hoy la tienda registra el contacto con `registrar_consulta_whatsapp` y solo el sembrado del dataset demo alimenta esta tabla, MSF-657). Spec:
`specs/20261024-140000-consultas-seguimiento-y-whatsapp/spec.md`
(contrato en `contracts/consultas-seguimiento.md`).

- **Sin datos personales**: `dominio.intereses_whatsapp` guarda solo `organizacion_id`, `empresa_id`, `producto_id` y `created_at`. No hay nombre, teléfono, correo, IP ni mensaje; cada fila es un toque (hoy solo el sembrado demo la alimenta; ver MSF-657).
- **RPC** `publico.registrar_interes_whatsapp(host, producto_id)`: la empresa sale solo del host (`dominio.tiendas`); host desconocido o empresa desactivada → el mismo `P0002` genérico, resuelto antes de validar el producto; producto nulo, inexistente o de otra organización → `22023` con `producto_id` en `DETAIL`. Desde `20270507150100` (MSF-657) solo `service_role`: `anon` y `authenticated` no la ejecutan. Sin cuota ni límite propio: por eso ya no es pública; las RPC públicas de la tienda (`enviar_consulta_contacto`, `registrar_consulta_whatsapp`) sí aplican la cuota.
- **Vista** `public.interes_whatsapp_por_producto` (`security_invoker`): `organizacion_id`, `empresa_id`, `empresa_nombre`, `producto_id`, `producto_nombre`, `sku`, `total`, `ultimo_interes_at`. Aplica la RLS de la tabla; `anon` sin acceso. Es el contrato de lectura para F-REP-04 (productos más consultados).
- **Permisos**: se ve con `consultas` ≥ `lectura` y empresa accesible; nadie inserta, edita ni borra desde la app (sin políticas de escritura). En el panel, el botón `Interés por WhatsApp` de Consultas abre un diálogo (`InteresWhatsappDialog`) con `Producto`, `Tienda` (solo en «Todas mis empresas»), `Veces` y `Último interés`, ordenado de mayor a menor; al cambiar de empresa se recarga y el diálogo abierto se cierra con aviso (Principio VIII).
- **Contrato para F-TDA-14** (histórico): la tienda iba a llamar a la RPC con su host y el `producto_id`; no manda empresa ni organización. Desde MSF-657 no la llama: usa `registrar_consulta_whatsapp` y la RPC del interés es interna (solo `service_role`).
- **Pruebas**: pgTAP `supabase/tests/database/interes_whatsapp.test.sql`, Vitest `pages/consultas/InteresWhatsappDialog.test.tsx`. El E2E de la RPC previsto en el diseño original no se implementó y quedó superado por MSF-657 (la RPC es interna).
- **Reversión**: migraciones aditivas `20261214100000`…`20261214100200`; en una migración posterior, de la más nueva a la más vieja: `drop view public.interes_whatsapp_por_producto`, `drop function publico.registrar_interes_whatsapp(text, uuid)` y `drop table dominio.intereses_whatsapp` (exportar antes los datos).

## Responder desde el panel (F-CON-04, MSF-244)

El botón `Responder por <correo|WhatsApp>` del detalle **no envía nada**: abre el cliente externo y registra en la base que la consulta quedó atendida.

- **Canal** por el formato del contacto (`apps/web/src/lib/responderConsulta.ts`, `enlaceRespuesta`): correo → `mailto:<correo codificado>?subject=…&body=…`; teléfono → `https://wa.me/<dígitos internacionales>?text=…` (misma `normalizarNumero` que la ficha, MSF-696: un teléfono local argentino lleva `549`; sin código de área o ambiguo no ofrece enlace). Todo valor va codificado y el enlace se abre en pestaña nueva (`noopener,noreferrer`) en el mismo gesto del clic.
- **Texto inicial**: `armarTextoInicial` (`apps/web/src/lib/textoInicialConsulta.ts`) con una plantilla fija (nombre, tienda y producto si lo hay). Es el único punto que reemplaza F-CON-06: con una respuesta rápida elegida, el cuerpo es su texto con las variables resueltas (ver «Respuestas rápidas»).
- **Registro**: llama a `public.actualizar_consulta` (MSF-122, sin migración nueva): `nueva` pasa a `en_curso` (`en_curso` y `resuelta` conservan el estado; no se reabre), el responsable es quien responde **solo si no había**, y se mandan la nota y el `updated_at` vigentes. La actividad la registra la propia RPC.
- **Lo que está en el formulario** (MSF-698): el registro manda el estado, el responsable y la nota **que la persona tiene en el formulario en ese momento**, no la foto leída al abrir el detalle: responder no descarta lo recién editado ni vuelve a escribir la nota vieja. El «Reintentar» del aviso manda lo mismo.
- **Sello vigente** (MSF-698): el detalle se relee cuando cambia una consulta, así que su `updated_at` no queda viejo y la acción siguiente no choca con el control de concurrencia (lo que obligaba a recargar y a perder lo pendiente).
- **Permisos**: con `consultas` = edición responde y registra; con lectura el botón queda deshabilitado («Necesitás permiso de edición»). La base lo impone (`actualizar_consulta` exige edición).
- **Fallos**: si el registro falla (`40001`, `42501`, red) la app externa ya se abrió; el detalle muestra el error con `Reintentar` (solo registra, no reabre la app) o `Recargar` ante un conflicto. Un reintento tras éxito es idempotente.
- **Aviso de éxito**: dice cómo quedó la consulta («Consulta En curso a tu nombre»), nunca que el mensaje salió.
- **Pruebas**: Vitest `apps/web/src/pages/consultas/responder.test.tsx`, pgTAP `supabase/tests/database/consultas_responder.test.sql`, E2E `apps/web/e2e/consultas-responder.e2e.ts`.
- **Reversión**: sin migración ni datos nuevos; basta revertir el merge de la historia.

## Respuestas rápidas (F-CON-06, MSF-274)

Textos frecuentes **por empresa** que arman el texto inicial de `Responder por…`. Siguen sin enviar nada.

- **Modelo** (migraciones `20270201200000` y `20270201200100`): `dominio.respuestas_rapidas` (esquema `dominio`: contenido de negocio sin datos personales; `titulo` ≤ 80, `texto` ≤ 1000, FK compuesta a `dominio.empresas`, `unique (id, organizacion_id)`). La vista `public.respuestas_rapidas_lista` es `security_invoker`; `guardar_respuesta_rapida(p_id, p_empresa_id, p_titulo, p_texto)` y `eliminar_respuesta_rapida(p_id)` son `security definer`, exigen `consultas` = edición y empresa accesible, y devuelven `42501` igual para lo inexistente, ajeno o sin acceso, y `22023` ante título o texto inválidos. Al editar no se mueve la empresa.
- **Permisos y RLS**: select con `consultas` ≥ `lectura` + organización + empresa accesible; sin políticas de escritura; `revoke all … from public, anon, authenticated` + `grant select`; RPC con `revoke … from public, anon` + `grant … to authenticated`; `anon` sin privilegios.
- **Actividad**: `respuesta_rapida.creada|editada|eliminada` con el título y la empresa, nunca el texto.
- **Variables** (`resolverVariables`, `apps/web/src/lib/respuestasRapidas.ts`): `{nombre}`, `{tienda}`, `{producto}`. Una sola pasada (el valor no se vuelve a expandir); sin valor queda vacía, sin llaves, sin espacios dobles ni espacio antes de la puntuación; una variable desconocida queda tal cual.
- **UI**: botón `Respuestas rápidas` en el encabezado de Consultas (`RespuestasRapidasDialog`): lista de la empresa activa, crear, editar y eliminar (con confirmación), ayuda de variables y estados compartidos. Con `lectura` se ve sin cambiar; con «todas las empresas» pide elegir una tienda. En el detalle, `Respuesta rápida` ofrece solo las de la empresa de la consulta; sin elección queda la plantilla de F-CON-04.
- **Empresa activa (Principio VIII)**: al cambiar la empresa se cierra el diálogo con aviso y el hook descarta lo cargado (ámbito organización + empresa); el selector del detalle lee por la empresa de la consulta.
- **Pruebas**: pgTAP `supabase/tests/database/respuestas_rapidas.test.sql`; Vitest `lib/respuestasRapidas.test.ts`, `pages/consultas/RespuestasRapidasDialog.test.tsx`, `responder.test.tsx` y `list.test.tsx`; E2E `apps/web/e2e/consultas-respuestas-rapidas.e2e.ts`.
- **Reversión** (migración posterior, exportando antes los textos): `drop view public.respuestas_rapidas_lista`, `drop function public.guardar_respuesta_rapida(uuid, uuid, text, text)` y `public.eliminar_respuesta_rapida(uuid)`, y `drop table dominio.respuestas_rapidas`. Para deshacer la historia en Git: `git revert -m 1 <merge del PR>`.

## Aviso por correo

> **MSF-853 (gate)**: el camino directo del aviso (la Edge Function `enviar-aviso-consulta`, el flow de
> Kestra `avisos-consultas`, la tabla `dominio.consultas_avisos` y sus tres RPC) se eliminó: desde
> MSF-562 el alta ya no encolaba ahí y la revisión de los E2E confirmó que no sale correo SMTP de «nueva
> consulta» por esa vía. El aviso vigente es el de plataforma (abajo) y la dirección de avisos por empresa
> (`consultas_configuracion`) ya no alimenta ningún aviso: la ficha de la empresa lo advierte.
>
> El retiro también tiene que llegar a los entornos: el flow publicado se borra con
> `infra/kestra/flows-retirados.txt` (lo hace el CI de publicación) y la Edge Function desplegada y sus
> secretos se bajan con el runbook de [`deployment.md`](./deployment.md) («Retiro de un flow y de su Edge
> Function»). Antes de aplicar la migración hay que confirmar que la cola vieja no quedó con avisos sin
> enviar: la migración aborta sola si encuentra alguno.

El aviso de consulta nueva sale por la cola de plataforma ([`avisos-por-correo.md`](./avisos-por-correo.md)):

1. El alta de la consulta dispara `consultas_encolar_aviso` sobre `dominio.consultas`, que llama a
   `private.encolar_aviso_consulta()` y emite con `private.emitir_aviso('consulta_nueva', …, empresa)`.
2. Se encola en `public.avisos_pendientes` para cada persona de la organización con acceso a la sección
   `consultas` y a la empresa de la consulta, respetando la preferencia de cada una («Avisos por correo»)
   y agrupando en una ventana de 15 minutos. Un fallo al emitir se registra (`RAISE WARNING`) y no frena
   el alta.
3. El flow de Kestra `enviar-avisos` reclama los grupos vencidos y manda un correo por grupo (texto
   escapado, sin enlace: el equipo entra al panel).

Reversión (migración posterior): recrear la tabla y las tres RPC con el cuerpo de `20261205200100` y
`20261205200200`, `private.correo_avisos_consulta` con el de `20261205200000`, volver a excluir la tabla
en `private.exclusiones_exportacion_total()` y reponer la Edge Function y el flow (Git:
`git revert -m 1 <merge del PR>`).

## Variables

| Variable | Dónde | Para qué |
|---|---|---|
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_TLS`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | `supabase/functions/.env.example` (secretos de la función) | Proveedor de correo transaccional; el mismo que `solicitar-acceso` (Mailpit en local). Qué proveedor y dominio (SPF/DKIM) es la Decisión abierta 3, sin definir. |
| `PANEL_URL` | `supabase/functions/.env.example` | Base pública del panel para los enlaces de los correos de avisos. |

El aviso de consulta nueva ya no usa SMTP propio: lo manda el flow `enviar-avisos` de Kestra con
`KESTRA_SMTP_*` (`infra/kestra/.env.example`), igual que el resto de los avisos por correo.

No se guarda ningún secreto en Git y la service-role key nunca llega al navegador.

## Revisión de seguridad (FR-015)

Hecha sobre las migraciones `20261205100000`…`20261205200200` y `20270306140000` (MSF-853):

- **RLS en las 2 tablas**: `enable row level security` y política `select` por organización, empresa
  accesible y nivel de sección; sin políticas de escritura (alta solo por la RPC pública, cambios solo por RPC
  `security definer`). `revoke all … from public, anon, authenticated` y `grant select` solo a `authenticated`.
  La prueba `rls_en_toda_tabla` recorre `public` + `dominio`.
- **`anon`** no ejecuta `publico.crear_consulta_publica` (migración `20261212100100`: saltearía el límite de 5 por hora); la tienda entra por `publico.enviar_consulta_contacto`; las RPC del panel llevan
  `revoke … from public, anon` + `grant … to authenticated`; las funciones de
  `private` no se exponen.
- **Validación de entrada** en el servidor (largos, formato de contacto, origen, producto de la misma
  organización); el texto del visitante se muestra como texto plano en el panel (React lo escapa).
- **Sin enumeración de dominios**: mismo `P0002` para host desconocido y empresa desactivada, resuelto antes de
  validar datos.
- **El aviso sale por la cola de plataforma**: `private.emitir_aviso` es `security definer` con
  `search_path = ''` y solo lo llaman funciones internas; el destino lo decide la base (preferencia, sección y
  acceso a la empresa), nunca el pedido. Ver [`avisos-por-correo.md`](./avisos-por-correo.md).
- **Interés por WhatsApp (MSF-130, FR-015)**: `dominio.intereses_whatsapp` con RLS por organización, empresa accesible y `consultas` ≥ `lectura`, sin políticas de escritura y con `revoke all … from public, anon, authenticated` + `grant select` a `authenticated`; la vista es `security_invoker` y `anon` no la lee; `anon` no ejecuta ninguna función de interés: `publico.registrar_interes_whatsapp` es solo `service_role` desde MSF-657 (`search_path = ''`, empresa solo por dominio, mismo `P0002` para dominio desconocido y empresa desactivada); no guarda datos personales. Esquemas: tabla en `dominio`, RPC en `publico`, vista en `public` (sin datos). Los enlaces de `Responder por` van codificados (`encodeURIComponent`, `wa.me` solo con dígitos). Comprobado por pgTAP (`interes_whatsapp.test.sql`, `consultas_responder.test.sql`, `rls_en_toda_tabla`).
- **Esquemas contra el Principio VII**: las dos tablas son entidades de negocio y viven en `dominio`; ninguna
  tabla en `public`.
- **Riesgos aceptados**: (1) `publico.registrar_interes_whatsapp` no tiene límite de frecuencia ni idempotencia, y por eso desde MSF-657 ya no es pública (solo `service_role`); las RPC públicas de la tienda (`enviar_consulta_contacto`, `registrar_consulta_whatsapp`) aplican la cuota anti-spam; (2) entrega «al menos una vez» (posible
  duplicado); (3) los datos personales del visitante se anonimizan a los 24 meses sin actividad (ver «Retención»).

## Retención

**Plazo: 24 meses desde la última actividad** de la consulta (`updated_at`: cada cambio de estado, responsable o nota la mueve). Pasado el plazo
se **anonimizan** sus datos personales; no se borra la consulta.

- **Qué se anonimiza**: `nombre` y `contacto` pasan a «[anonimizado]»; `mensaje` pasa a «[anonimizado]» en las de formulario (la base exige un
  mensaje) y queda vacío en las de WhatsApp y de pedido. Además se borra la **nota interna** (puede traer datos de la persona) y se cortan los
  vínculos `cliente_id` y `contacto_id`, porque con ellos la persona seguiría identificable.
- **Qué se conserva**: id, organización, tienda, **origen**, **producto**, estado, responsable (personal del equipo), **fechas** (`created_at`) y los ítems
  del pedido (`dominio.consulta_items`: producto y cantidad, sin datos de la persona). Los reportes y agregados (consultas por producto, por origen, por mes)
  no cambian. El trigger de normalización mueve `updated_at` al anonimizar; `created_at` no se toca.
- **Decisión de producto: se pierde el historial en la ficha del cliente.** Cortar `cliente_id` hace que la ficha de un cliente que sigue activo deje de
  mostrar la consulta anonimizada, y la nota interna (que puede traer información de negocio además de datos de la persona) se borra entera. Es
  deliberado: es la forma conservadora de que la persona no quede identificable; los agregados no cambian. Si producto quiere otra cosa, es un cambio de la función, no de la interfaz.
- **El plazo mide la última actividad, no el alta.** Se cuenta desde `updated_at`, que solo avanza con un cambio real de estado, responsable o nota: una
  consulta de hace 40 meses que se editó hace 2 se conserva entera hasta pasados otros 24 meses sin cambios (lo fija el pgTAP). Una consulta que el equipo
  sigue tocando no se anonimiza. Es decisión de producto (lote 39); medir desde `created_at` sería otra política (más corta) y no está decidida.
- **Columnas personales revisadas** (lote 44): `dominio.consultas` guarda como dato personal solo `nombre`, `contacto`, `mensaje`, `nota_interna`, `cliente_id` y
  `contacto_id`, y las seis se tratan arriba; `responsable_id` es personal del equipo y `empresa_id`/`producto_id` no identifican a la persona. Las tablas
  hijas no guardan datos de la persona: `consulta_items` (producto y cantidad) y `consultas_avisos` (estado y error del envío al equipo).
- **Quién la ejecuta**: el flow mensual de Kestra `anonimizar-consultas` (`infra/kestra/flows/anonimizar-consultas.yml`, día 1 de cada mes a las 05:30,
  con `timeout`, reintentos, `concurrency` en 1 y aviso si falla). Solo habla con la base (rol `kestra_orquestacion`); no usa workers ni salida a internet.
- **La función**: `private.anonimizar_consultas_antiguas(p_meses int default 24)`: `security definer`, `search_path = ''`, sin acceso para `public`, `anon` ni
  `authenticated` (`execute` solo para `service_role` y `kestra_orquestacion`). `p_meses` debe ser **12 o más** (`22023`; nulo también), para que un valor mal
  puesto no anonimice de más. Anonimiza lo que supera el plazo estrictamente (24 meses justos no alcanzan) y todavía no está anonimizado, así que es **idempotente**:
  una segunda corrida devuelve 0. Una corrida mensual usa el índice parcial `presupuestos_tienda_nota_creado_en_idx` (solo filas con nota). Devuelve la cantidad y deja, por organización, un evento de Actividad `sistema.consultas_anonimizadas` («Anonimizó N consultas sin
  actividad en los últimos 24 meses»), sin datos personales: es el log de la ejecución.
- **Cómo ejecutarla a mano** (una persona con acceso administrativo a la base, con un rol de servicio): `select private.anonimizar_consultas_antiguas();` (24 meses) o
  `select private.anonimizar_consultas_antiguas(36);`. Desde Kestra: ejecutar el flow `anonimizar-consultas` (entrada `meses`, con 24 por defecto: Kestra 1.3.35 exige `required: true` en un input con valor por defecto, así que el flow la declara así y, si no se indica nada, se usa 24).
- **Pruebas**: pgTAP `anonimizar_consultas_antiguas.test.sql` (23, 24 y 25 meses, el límite de fecha, ya anonimizadas, parámetro inválido, privilegios, log sin datos
  personales) y `pnpm test:kestra:anonimizar-consultas`.
- **Reversión** (migración posterior; lo ya anonimizado **no se recupera**): `drop function private.anonimizar_consultas_antiguas(integer)`, borrar la fila
  `sistema.consultas_anonimizadas` de `public.tipos_evento_actividad` y retirar el flow (`infra/kestra/flows-retirados.txt`).

Los **pedidos de la tienda** (que suman los ítems y, con cuenta, el vínculo al cliente) están en esta misma tabla y siguen el mismo plazo; ver «[Retención de los pedidos](#retencion-de-los-pedidos-d-20)».
La **supresión a pedido del titular** está en la sección siguiente. El vaciado por plazo de la nota de los presupuestos de la tienda está en «[Retención de la nota de los presupuestos de la tienda](#retencion-de-la-nota-de-los-presupuestos-de-la-tienda)».

## Retención de la nota de los presupuestos de la tienda

**Decisión tomada (delegada, lote 117, MSF-944 historia 3):** la nota que escribe la persona al pedir un presupuesto desde la tienda se **vacía a los 24 meses** (mismo plazo que las consultas),
contados desde el alta del presupuesto (`dominio.presupuestos_tienda.creado_en`: la nota se escribe al enviar y no se edita, así que no existe otra «última actividad»). *Alternativas
descartadas*: borrar los presupuestos (rompe el vínculo con el comprobante de venta) y un plazo más corto (la decisión de producto vigente es 24 meses).

- **La función**: `private.vaciar_notas_presupuestos_tienda_antiguos(p_meses int default 24)` (migración `20270603000000`): `security definer`, `search_path = ''`, sin acceso para `public`, `anon` ni
  `authenticated` (`execute` solo para `service_role` y `kestra_orquestacion`). `p_meses` debe ser **12 o más** (`22023`). Vacía solo la columna `nota` de lo que supera el plazo estrictamente (`creado_en` estrictamente anterior a `now() - p_meses meses`, con `now()` como `timestamptz` en el instante de la corrida: 24 meses justos no alcanzan) y todavía tiene nota:
  es **idempotente** (una segunda corrida devuelve 0). **No borra filas y no toca el comprobante de venta** ni ninguna otra columna. Devuelve la cantidad y deja, por organización, un evento de Actividad
  `sistema.notas_presupuestos_vaciadas` con la cantidad y sin datos personales.
- **Quién la ejecuta**: la segunda tarea del flow mensual `anonimizar-consultas` (después de la anonimización de consultas; mismo rol, mismo plazo, mismo aviso si falla). A mano: `select private.vaciar_notas_presupuestos_tienda_antiguos();`.
- **Pruebas**: pgTAP `vaciar_notas_presupuestos_tienda_antiguos.test.sql` (23, 24 y 25 meses, límite exacto, sin nota, idempotencia, parámetro inválido, privilegios, aislamiento por organización, comprobantes intactos, log sin datos personales) y `pnpm test:kestra:anonimizar-consultas`.
- **Reversión** (migración posterior; lo ya vaciado no se recupera): `drop function private.vaciar_notas_presupuestos_tienda_antiguos(integer)`, borrar la fila `sistema.notas_presupuestos_vaciadas` de `public.tipos_evento_actividad` y quitar la segunda tarea del flow.

## Reversión

Las migraciones son aditivas o llevan su camino de reversión en el encabezado; la reversión va en una
migración posterior, de las más nuevas a las más viejas:

1. Aviso (MSF-853): recrear `dominio.consultas_avisos`, las tres RPC `public.avisos_consulta_pendientes`,
   `tomar_aviso_consulta` y `cerrar_aviso_consulta`, y `private.correo_avisos_consulta`; volver a excluir la
   tabla en `private.exclusiones_exportacion_total()`; reponer la Edge Function `enviar-aviso-consulta` y el flow
   de Kestra `avisos-consultas`.
2. Dirección de avisos: `drop function public.guardar_correo_avisos_consultas` y
   `private.correo_avisos_consulta`, y `drop table dominio.consultas_configuracion`.
3. Bandeja: `drop view public.consultas_bandeja`, `drop function` de `contar_consultas_nuevas`,
   `responsables_consultas`, `actualizar_consulta`, `private.responsables_posibles` y los auxiliares de
   nombres, `drop function publico.crear_consulta_publica(text, text, text, text, text, uuid)` y, al final,
   `drop table dominio.consultas` (borra las consultas registradas: exportar antes si importan).

Para deshacer el cierre completo en Git: `git revert -m 1 <merge del PR>`.

## Verificación

- pgTAP: `supabase/tests/database/consultas.test.sql`, `consultas_aviso.test.sql` (dirección de avisos y el
  gate de MSF-853: el camino directo ya no existe), `avisos_consulta_nueva.test.sql` (el aviso vigente sale por
  `private.emitir_aviso`), `interes_whatsapp.test.sql`, `consultas_responder.test.sql` y `rls_en_toda_tabla`.
- Vitest: `pages/consultas`, `components/consultas`, `pages/empresas/CorreoAvisosConsultas.test.tsx`.
- E2E de cierre (SC-004, SC-008): `apps/web/e2e/consultas-recorrido.e2e.ts`. Con `pnpm dev:supabase` y la web
  servida:

  ```bash
  SUPABASE_URL=... SUPABASE_SERVICE_ROLE_KEY=... \
    pnpm --filter @platform/web test:e2e consultas-recorrido
  ```

  Envía una consulta como `anon`, mide que la bandeja la muestra en menos de 5 s, comprueba que el aviso
  quedó encolado para la persona de la organización (`public.avisos_pendientes`), abre el detalle, asigna,
  anota y resuelve como Administrador, comprueba Lectura (solo ver) y
  Mostrador (Acceso restringido), y que otra organización no la ve. Siembra y limpia con la API admin y se omite
  sin `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY`, y aborta si `SUPABASE_URL` no es un host local (crea usuarios con
  contraseña conocida). La limpieza borra la organización y el `on delete cascade` arrastra empresas, tiendas,
  consultas y configuración.

## Bandeja con carga infinita e imagen del producto

La bandeja de consultas carga por tandas de 25 desde `consultas_bandeja` al llegar al final del scroll («Cargar más» para teclado), sin paginación numerada. Buscar, cambiar estado, fechas, tienda o guardar una consulta reinicia desde la primera tanda; el contador total se mantiene. La columna «Producto» muestra la imagen principal como miniatura con zoom cuando la consulta tiene `producto_id`, y lo mismo el diálogo «Interés por WhatsApp». Ver [`listados.md`](./listados.md).

## Privilegios de `publico.crear_consulta_publica` y `publico.registrar_interes_whatsapp` (MSF-653, MSF-657)

Desde el lote 99 la migración `20270529000000` reafirma ese ACL con una función reaplicable (`private.reafirmar_acl_rpc_internas_de_publico`); ver `docs/higiene-base-datos.md`.

El código de las migraciones ya revoca `publico.crear_consulta_publica` a `public`, `anon` y `authenticated` (`20261212120800`) y ninguna migración posterior la vuelve a otorgar; el pgTAP `consultas.test.sql` fija que `anon` y `authenticated` no la ejecutan y que `service_role` sí. Que el DEV la muestre ejecutable por `anon` es **deriva del entorno** (la migración figura aplicada pero el ACL real no coincide, síntoma de «aplicada-manual» de MSF-647): se corrige reaplicando el `revoke` en el DEV y verificando el ACL de las funciones de `publico` después de cada despliegue; no hay nada que cambiar en el código. `publico.registrar_interes_whatsapp` recibe el mismo tratamiento desde `20270507150100`.

Único llamador real de `publico.registrar_interes_whatsapp` fuera de las pruebas: el sembrado del dataset demo (`scripts/demo-dataset/modulos/07-tiendas.mjs`, paso 7), que desde MSF-657 la invoca con la service-role key en vez de la anon key.

## «Interés por WhatsApp» y «Productos más consultados» (lote 38)

Leen las **consultas de origen WhatsApp** (`dominio.consultas`, cada toque en «Consultar por WhatsApp» entra a la bandeja con su producto), no una tabla aparte. `public.interes_whatsapp_por_producto` (RLS: sección `consultas` y empresa accesible), `analitica.consultas_producto_mas_consultado` (Superset) y `public.consultas_reportes_conteo` agregan por empresa y producto solo `origen = 'whatsapp'` con producto. `dominio.intereses_whatsapp` queda en la base solo para el sembrado demo (que escribe también las consultas) hasta retirarla en otro lote; la aplicación ya no la lee.

## Supresión a pedido del titular

**Decisión tomada (delegada, lote 105, MSF-944 historia 2):** la supresión es un **procedimiento del equipo técnico**, no una pantalla ni una RPC de la
API: el pedido llega al negocio, el negocio verifica a la persona y el equipo técnico lo ejecuta. **Anonimiza, no borra** la fila, con la misma marca
«[anonimizado]» y el mismo criterio que la retención de 24 meses. *Alternativas descartadas*: borrar las consultas (pierde los agregados de los reportes y
es más agresivo que la retención ya vigente) y una pantalla del panel (superficie nueva, prototipo y permisos para una operación de baja frecuencia que
el negocio no pidió como función del panel; si se pide, es una historia nueva que reutiliza la función).

- **La función**: `private.suprimir_titular_tienda(p_organizacion uuid, p_contacto text, p_simular boolean default false)` (migración `20270527000000`): `security definer`, `search_path = ''`,
  sin acceso para `public`, `anon` ni `authenticated` (`execute` solo para `service_role`, `kestra_orquestacion` y `workers_orquestacion`). Devuelve un `jsonb` con las cantidades
  (`consultas`, `items`, `presupuestos`, `avisos_borrados`, `avisos_limpiados`, `clientes_alcanzados`, `simulacion`). Una organización nula, un contacto vacío o un contacto que no es un
  correo (con «@») ni un teléfono de al menos 8 dígitos responden `22023` y no tocan nada.
- **Procedimiento (el borrado es irreversible)**: 1) correr **primero la simulación**, `select private.suprimir_titular_tienda('<organizacion>', 'persona@correo.com', true);`, que no modifica nada; 2) verificar
  las cantidades y que `clientes_alcanzados` sea 1 (si es mayor, hay fichas que comparten correo o teléfono: confirmar que son de la misma persona o ejecutar con otro contacto); 3) ejecutar sin
  el tercer parámetro; 4) anotar en el ticket del pedido quién lo ejecutó y cuándo (el evento de Actividad no tiene actor: sale como «Sistema»).
- **A quién alcanza**: el contacto pasado (correo, sin distinguir mayúsculas ni espacios; o teléfono, por dígitos o por su número internacional) más los datos de su
  ficha de cliente y de su cuenta web **en esa organización**: así se suprime también la consulta que la persona escribió por otro medio. Nunca toca otra organización.
- **Qué hace**: las consultas del titular quedan con `nombre` y `contacto` «[anonimizado]», `mensaje` «[anonimizado]» (formulario) o vacío (WhatsApp y pedido), sin
  nota interna y sin los vínculos `cliente_id` y `contacto_id`; se **borran los ítems** de sus pedidos; se **vacía la nota** de sus presupuestos de la tienda
  (el comprobante de venta no se toca: un comprobante se anula, no se borra); en la cola de avisos de esa organización se **borran los avisos pendientes o fallidos**
  con su contacto y los demás **pierden** las claves `Nombre`, `Contacto`, `Mensaje`, `Pedido` y `Cliente`.
- **Registro**: un evento de Actividad `tienda.titular_suprimido` con **cantidades** («Suprimió los datos personales de N consulta(s), M presupuesto(s) y K aviso(s) de la tienda a
  pedido del titular»), nunca datos de la persona; solo si se suprimió algo (consultas, presupuestos o avisos) y no es una simulación. Es **idempotente**: repetirla devuelve `consultas = 0` (y 0 en el resto de las cantidades) y no deja otro evento.
- **Por qué los ítems se borran aquí y se conservan en la retención**: la retención de 24 meses anonimiza y **conserva** los ítems (producto y cantidad) para que los reportes de
  «productos pedidos» no cambien; en la supresión a pedido del titular los ítems **se borran** porque son la copia de lo que esa persona pidió, y el pedido de una persona
  identificable, aunque sin su nombre, sigue siendo suyo. El costo es que los agregados de productos pedidos bajan por esos ítems.
- **Qué NO suprime** (límites conocidos, para que nadie entienda «supresión total»):
  - **La ficha del cliente y la cuenta web no se suprimen** con esta función (se usan solo para encontrar los contactos de la persona); se procesan aparte (por ejemplo `anonimizar_contacto` y la baja de la cuenta).
  - **El correo de la persona en otros módulos**: suscripciones de newsletter (`dominio.newsletter_suscriptores`), destinatarios de campañas de correo (`dominio.campana_correo_destinatarios`), contactos
    (`dominio.contactos`) y el cliente (`dominio.clientes`) quedan fuera de alcance.
  - **Avisos en estado `enviando`** (reclamados por el envío) no se borran: solo pierden las claves personales; conviene ejecutar cuando no hay envíos en vuelo. Los avisos que no traen `Contacto` no se reconocen.
- **Cómo se reconoce a la persona (y sus riesgos)**: el correo se compara sin distinguir mayúsculas ni espacios y **sin normalizar** puntos ni alias (`ana.perez@gmail.com` y `anaperez@gmail.com`, o `+etiqueta`, son
  contactos distintos: hay que pasar cada variante); un correo con error de tipeo en la consulta no coincide. El teléfono se compara por dígitos o por su número internacional, y solo contra valores
  guardados formados por dígitos y signos de teléfono (un texto como «Llamar 5491155550001» no coincide). **Fichas que comparten teléfono o correo** se tratan como la misma persona y se les suprimen
  también sus datos: por eso existe la simulación (`clientes_alcanzados`). La cola de avisos se reconoce por el contacto del aviso (no hay una columna que la ate a la consulta). Lo ya suprimido no se recupera.
- **Pruebas**: pgTAP `suprimir_titular_tienda.test.sql` (privilegios, entradas inválidas y mínimo del teléfono, simulación, correo y teléfono, ficha que amplía el alcance, ítems, nota del presupuesto con el
  comprobante intacto, cola de avisos, aislamiento por organización y por titular en consultas, presupuestos y avisos, evento sin datos personales e idempotencia).
- **Reversión** (migración posterior): `drop function private.suprimir_titular_tienda(uuid, text, boolean)`, `drop function private.coincide_contacto(text, text)` y borrar la fila
  `tienda.titular_suprimido` de `public.tipos_evento_actividad`.

## Reportes de error de la tienda (MSF-1092, MSF-1093)

Las consultas admiten el origen `error` («Error reportado»): un visitante avisa de un fallo desde la ficha o el carrito (con la bandera `tienda_reportar_error` encendida). Nombre y contacto son opcionales en esos reportes; sin contacto la bandeja muestra «Sin contacto» y no ofrece «Responder por». La retención de 24 meses y la supresión de titular los cubren. Ver [Tienda: contacto](tienda-contacto.md).

**Bandeja (MSF-1093).** El reporte entra a la bandeja actual, sin pantalla nueva: origen «Error reportado», estado `nueva`, sin responsable y con el producto si lo hay. Ve y gestiona los reportes quien ya ve esa consulta (sección `consultas` y tienda accesible); la lista sigue a la empresa activa y, al cambiarla, se cierra el diálogo abierto y se recarga desde la primera tanda. La descripción se pinta siempre como texto (React la escapa): ni `<script>` ni `javascript:` se interpretan. Pruebas: `pages/consultas/list.test.tsx` (bloque «reportes de error de la tienda») y `e2e/tienda-reportar-error.e2e.ts` (job `e2e-tienda`).
