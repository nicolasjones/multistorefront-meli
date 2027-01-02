---
owner: tecnico
sources:
  - specs/20261023-120000-consultas-bandeja-y-aviso
  - specs/20261024-140000-consultas-seguimiento-y-whatsapp
  - specs/20261202-100000-tienda-whatsapp-y-contacto/contracts/tienda-contacto.md
  - supabase/migrations/20261205100000_consultas.sql
  - supabase/migrations/20261205100100_crear_consulta_publica.sql
  - supabase/migrations/20261205100200_actualizar_consulta.sql
  - supabase/migrations/20261205100300_consultas_bandeja.sql
  - supabase/migrations/20261205100500_consultas_devolucion_revisor.sql
  - supabase/migrations/20261205200000_consultas_configuracion.sql
  - supabase/migrations/20261210130300_consultas_aviso_emitir.sql
  - supabase/migrations/20261212120800_crear_consulta_publica_solo_interna.sql
  - supabase/migrations/20261214100000_intereses_whatsapp.sql
  - supabase/migrations/20261214100100_registrar_interes_whatsapp.sql
  - supabase/migrations/20261214100200_interes_whatsapp_por_producto.sql
  - supabase/migrations/20270306140000_avisos_consulta_camino_directo.sql
  - infra/kestra/flows/enviar-avisos.yml
  - infra/kestra/flows-retirados.txt
  - apps/web/src/pages/consultas/list.tsx
  - apps/web/src/lib/consultas.ts
---

# Consultas: modelo, RPC y aviso

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../consultas.md).

**Épicas:** MSF-122 (bandeja y aviso) · **MSF-130** (interés por WhatsApp y respuesta desde el panel).
**Specs:** `20261023-120000-consultas-bandeja-y-aviso` (rama
`epic/MSF-122-consultas-y-ventas-consultas-bandeja-y-a`, pendiente de merge a `main` en este repositorio) y
`20261024-140000-consultas-seguimiento-y-whatsapp` (rama
`epic/MSF-130-consultas-y-ventas-consultas-seguimiento`, pendiente de merge).

La bandeja es un registro: el panel no responde al visitante. El alta entra solo por una RPC pública que
resuelve la empresa por el dominio de la tienda; la edición va por RPC con permisos y bloqueo optimista. El
aviso por correo se emite en la misma transacción y lo envía el flow `enviar-avisos` de Kestra, con
preferencias por usuario, agrupación y reintentos (MSF-189).

**MSF-130** agrega dos objetos aditivos al mismo dominio: el registro del **interés por WhatsApp** (F-CON-02,
tabla en `dominio`, RPC en `publico` y vista en `public`) y la **respuesta desde el panel** (F-CON-04), que no
migra nada: reusa `public.actualizar_consulta` de MSF-122.

## Modelo

Todo es entidad de negocio y vive en `dominio` (Principio VII). `public` solo expone la vista y las RPC del
panel; `publico` aloja la RPC del interés, interna desde MSF-657 (solo `service_role`); las RPC públicas de la tienda son otras.

| Objeto | Esquema | Para qué | Migración |
|---|---|---|---|
| `dominio.consultas` | `dominio` | Lo que preguntó un visitante a una empresa. | `20261205100000_consultas.sql` |
| `dominio.consultas_configuracion` | `dominio` | Dirección de avisos de la empresa (una fila por empresa); ya no alimenta ningún aviso (ver «Aviso por correo»). | `20261205200000_consultas_configuracion.sql` |
| `dominio.consultas_avisos` (retirada) | `dominio` | Cola del aviso directo por correo; se eliminó junto con sus tres RPC (el aviso vigente usa `public.avisos_pendientes`). | creada en `20261205200100_consultas_avisos.sql`, borrada en `20270306140000_avisos_consulta_camino_directo.sql` |
| `publico.crear_consulta_publica` | `publico` | Único punto de alta; la llama la tienda como `anon`. | `20261205100100_crear_consulta_publica.sql` |
| `public.consultas_bandeja` + RPC del panel | `public` | Lectura y edición desde el panel; no guardan datos. | `20261205100200`, `20261205100300`, `20261205100500` |
| `dominio.intereses_whatsapp` | `dominio` | Un registro por cada toque en «Consultar por WhatsApp» de un producto de una tienda (diseño original; desde MSF-657 solo el sembrado demo lo alimenta). **Sin datos personales.** | `20261214100000_intereses_whatsapp.sql` |
| `publico.registrar_interes_whatsapp` | `publico` | Alta del interés; solo `service_role` desde `20270507150100` (MSF-657). | `20261214100100_registrar_interes_whatsapp.sql` |
| `public.interes_whatsapp_por_producto` (vista `security_invoker`) | `public` | Lectura agrupada por empresa y producto; no guarda datos. | `20261214100200_interes_whatsapp_por_producto.sql` |

Migraciones aditivas; la reversión va en una migración posterior (ver [Reversión](#reversion)). La cola
`dominio.consultas_avisos` y sus tres RPC se retiraron en `20270306140000_avisos_consulta_camino_directo.sql`.

```mermaid
erDiagram
  EMPRESAS ||--o{ CONSULTAS : "recibe"
  PRODUCTOS ||--o{ CONSULTAS : "interés (opcional)"
  EMPRESAS ||--o| CONSULTAS_CONFIGURACION : "dirección de avisos"

  CONSULTAS {
    uuid id PK
    uuid organizacion_id FK
    uuid empresa_id FK "FK compuesta (empresa_id, organizacion_id)"
    text origen "formulario|whatsapp"
    text nombre
    text contacto "correo o teléfono (dato personal)"
    text mensaje "nullable; obligatorio salvo whatsapp"
    uuid producto_id FK "nullable"
    text estado "nueva|en_curso|resuelta"
    uuid responsable_id FK "nullable"
    text nota_interna "nullable"
    timestamptz created_at
    timestamptz updated_at "bloqueo optimista"
  }
  CONSULTAS_CONFIGURACION {
    uuid empresa_id PK
    uuid organizacion_id FK
    text correo_avisos "nullable: usa empresas.correo"
    timestamptz updated_at
  }
```

Detalle del grafo y de las tablas existentes: [Datos y DER](datos.md).

## Permisos y RLS

- `dominio.consultas`: lectura con `organizacion_id = private.organizacion_id()`,
  `empresa_id in private.empresas_accesibles()` y `private.nivel_seccion('consultas')` en `lectura` o
  `edicion`. **Sin políticas de escritura**: el alta es solo la RPC pública y la edición solo
  `public.actualizar_consulta`.
- `dominio.consultas_configuracion`: lectura con `consultas` o `empresas` en `lectura`/`edicion`; escritura
  solo por `public.guardar_correo_avisos_consultas` con `empresas = edicion`.
- `anon` no tiene privilegios sobre las tablas. **Desde MSF-212** ya no ejecuta
  `publico.crear_consulta_publica` de forma directa (ver la sección «RPC pública»): el único camino
  público del alta es `publico.enviar_consulta_contacto`, que aplica el límite de envíos.

Fuente: `supabase/migrations/20261205100000_consultas.sql` y `20261205200000_consultas_configuracion.sql`. Las
políticas se prueban en `supabase/tests/database/consultas.test.sql`, `consultas_aviso.test.sql` (dirección de
avisos y retiro del camino directo) y `rls_en_toda_tabla`.

## RPC pública

```ts
publico.crear_consulta_publica(
  host: text,
  origen: text,
  nombre: text,
  contacto: text,
  mensaje: text default null,
  producto_id: uuid default null
): uuid
```

- La empresa sale **solo del host** (`dominio.tiendas`, normalizado). No recibe `empresa_id`.
- Host desconocido, inválido o de empresa desactivada → mismo error `P0002` genérico, resuelto **antes** de
  validar los datos para no permitir sondear dominios.
- Datos inválidos → `22023` con el campo en `DETAIL`: `origen` ∈ {`formulario`, `whatsapp`}; nombre de 1 a
  120; contacto correo o teléfono (7 a 15 dígitos), hasta 200; mensaje obligatorio salvo `whatsapp`, hasta
  2000; `producto_id` de la misma organización.
- Crea la consulta en estado `nueva`, devuelve su id y encola el aviso.
- **Permisos:** hasta MSF-212 era ejecutable por `anon` y `authenticated`. La migración
  `20261212120800_crear_consulta_publica_solo_interna.sql` (rama de MSF-212) le revoca la ejecución a
  `public`, `anon` y `authenticated` y la deja en `service_role` y el propietario: mientras estuvo
  abierta, `anon` podía llamarla por PostgREST y saltearse el límite de 5 envíos por hora. Ahora la
  invoca `private.entregar_a_bandeja` desde `publico.enviar_consulta_contacto` (que es `security
  definer`). Detalle: [Tienda pública: WhatsApp y contacto](tienda-whatsapp-y-contacto.md).
- La protección anti-spam (límite de **5 envíos por hora por visitante y empresa**, validación por
  campo e idempotencia) es de la tienda (MSF-212), no de esta RPC.

Contrato completo: `specs/20261023-120000-consultas-bandeja-y-aviso/contracts/consultas.md` (rama de la
épica) y
`specs/20261202-100000-tienda-whatsapp-y-contacto/contracts/tienda-contacto.md` (MSF-212, rama de la
épica).

## RPC del panel

| RPC | Contrato |
|---|---|
| `public.actualizar_consulta(p_id, p_estado, p_responsable_id, p_nota_interna, p_updated_at)` | Exige `consultas = edicion` y empresa accesible. Valida el responsable (usuario activo con acceso a la empresa y a la sección), acepta cualquier estado activo de la organización (`dominio.estados_consulta`: la clave guardada en `consultas.estado`, MSF-595) o el que la consulta ya tiene aunque se haya desactivado, aplica bloqueo optimista por `updated_at` (`PT412`; ver [`errores-negocio-postgrest.md`](../errores-negocio-postgrest.md)), es idempotente y registra `consulta.estado_cambiado`, `consulta.asignada` y `consulta.nota_actualizada` en `registro_actividad` solo si el valor cambió. Cambia solo estado, responsable y nota. |
| `public.contar_consultas_nuevas(p_empresa_id uuid default null)` | Contador de nuevas para el menú; respeta RLS. |
| `public.responsables_consultas(p_empresa_id uuid)` | Personas asignables a consultas de una empresa. |
| `public.consultas_bandeja` (vista `security_invoker`) | Filas de la bandeja con empresa, producto, responsable y nota; la paginación, la búsqueda y los filtros los arma el cliente sobre PostgREST. |
| `public.guardar_correo_avisos_consultas(p_empresa_id, p_correo, p_updated_at default null)` | Exige `empresas = edicion`; valida formato; `null` vuelve a usar `dominio.empresas.correo`; bloqueo optimista («conflicto de edición»); evento de actividad. |

Errores que traduce la UI: «conflicto de edición», `42501` sin permiso, `22023` dato inválido. Fuente:
`apps/web/src/lib/consultas.ts` y las migraciones `20261205100200`, `20261205100300` y
`20261205100500`.

## Interés por WhatsApp (F-CON-02, MSF-130)

Cuenta cuántas veces se tocó «Consultar por WhatsApp» en cada producto (diseño original; hoy solo el sembrado del dataset demo alimenta la tabla, MSF-657). **Sin datos
personales**: cada fila es un toque, no una persona (hoy solo el sembrado demo la alimenta; ver MSF-657).

### Modelo

| Objeto | Esquema | Para qué |
|---|---|---|
| `dominio.intereses_whatsapp` | `dominio` | `id`, `organizacion_id`, `empresa_id`, `producto_id`, `created_at`. FK compuestas a `dominio.empresas` y `dominio.productos` (`on delete cascade`). |
| `publico.registrar_interes_whatsapp(host text, producto_id uuid) → void` | `publico` | Alta del interés. Solo `service_role` (MSF-657). `security definer`, `search_path = ''`. |
| `public.interes_whatsapp_por_producto` | `public` (vista) | Lectura agrupada por empresa y producto. `security_invoker`. |

- **Sin datos personales:** ni nombre, ni teléfono, ni correo, ni IP, ni mensaje. La RPC **no los recibe**:
  sus dos argumentos son el `host` y el `producto_id`.
- **La empresa sale solo del dominio** (`dominio.tiendas` normalizado, empresa activa): el cliente nunca manda
  `empresa_id` ni `organizacion_id`.
- **Errores**: dominio desconocido o empresa desactivada → el **mismo** `P0002` genérico
  (`'tienda no disponible'`), resuelto **antes** de validar el producto para que no se pueda sondear qué
  dominios existen; producto nulo, inexistente o de otra organización → `22023` con `producto_id` en `DETAIL`.
- **Sin anti-spam propio:** cada toque suma y la función no tiene límite propio: por eso desde MSF-657 ya no es pública; las RPC públicas de la tienda sí aplican cuota.
- **[ERD interactivo (Archify)](../diagrams/msf-130-erd.html)** — columnas, PK/FK y cardinalidad de la tabla
  y de la vista.

```ts
publico.registrar_interes_whatsapp(host: text, producto_id: uuid): void  -- solo service_role (MSF-657)
```

Permisos: desde `20270507150100` (MSF-657) `revoke execute … from public, anon, authenticated` + `grant execute … to service_role` (antes: `grant … to anon, authenticated`; se cerró porque no tenía cuota ni idempotencia y la tienda usa `registrar_consulta_whatsapp`). Es interna: solo la llama el sembrado del dataset demo. Vive en `publico`, así que
**no** entra a la lista de RPC de `public` permitidas a `anon` (detalle: [Acceso y organización](acceso.md#superficie-de-anon)).

### Vista de lectura

```ts
public.interes_whatsapp_por_producto
// organizacion_id, empresa_id, empresa_nombre, producto_id, producto_nombre, sku, total, ultimo_interes_at
```

`security_invoker`: aplica la RLS de `dominio.intereses_whatsapp`, de `dominio.empresas` y de
`dominio.productos` del usuario que consulta. `revoke all … from public, anon, authenticated` +
`grant select … to authenticated`. Es el **contrato de lectura** de la pantalla de Consultas y del futuro
reporte de productos más consultados (F-REP-04).

### RLS

`dominio.intereses_whatsapp` tiene `enable row level security` y **una sola política de `select`** para
`authenticated`:

```sql
organizacion_id = (select private.organizacion_id())
and empresa_id in (select private.empresas_accesibles())
and (select private.nivel_seccion('consultas')) in ('lectura', 'edicion')
```

**Sin políticas de escritura** (nadie inserta, edita ni borra desde la app: el alta es solo la RPC) y
`revoke all on dominio.intereses_whatsapp from public, anon, authenticated` + `grant select … to authenticated`.
Índices: `(organizacion_id)`, `(empresa_id, producto_id, created_at desc)` y `(producto_id)`.

### Frontend

- `apps/web/src/lib/interesWhatsapp.ts`: `listarInteresWhatsapp(empresaId)` lee la vista filtrando por empresa
  (`null` = «Todas mis empresas») y ordena por `total` descendente, `ultimo_interes_at` descendente y
  `producto_nombre` para que el orden sea estable; `formatearUltimoInteres` muestra `dd/mm/aaaa` en hora de
  Argentina.
- `apps/web/src/pages/consultas/InteresWhatsappDialog.tsx`: diálogo con las columnas **Producto** (nombre y
  `sku`), **Tienda** (solo con «Todas mis empresas»), **Veces** y **Último interés**; estados compartidos de
  carga, vacío y error con reintento. `BotonInteresWhatsapp` (mismo archivo) muestra el botón solo con
  `consultas` ≥ lectura.
- **Empresa activa (Principio VIII):** el diálogo guarda la empresa con la que se abrió; si la empresa activa
  cambia mientras está abierto, descarta lo cargado y **se cierra con aviso**
  (`«Cambiaste de empresa: cerramos el interés por WhatsApp…»`). Al reabrir, nunca asoman filas de la
  empresa anterior.

> Diseño original; hoy ningún visitante dispara la función: es interna (solo `service_role`, MSF-657) y solo el sembrado demo la usa.

```mermaid
sequenceDiagram
  actor V as Sembrado demo (service_role) - diseño original: visitante
  participant T as Llamador interno - diseño original: tienda
  participant R as publico.registrar_interes_whatsapp
  participant DB as dominio.intereses_whatsapp
  actor A as Administración (panel)
  participant W as public.interes_whatsapp_por_producto
  V->>T: toca «Consultar por WhatsApp»
  T->>R: host + producto_id (sin datos personales)
  R->>R: resuelve la empresa por el dominio
  alt dominio desconocido o empresa desactivada
    R-->>T: P0002 genérico (no se guarda nada)
  else producto inválido
    R-->>T: 22023 con producto_id en DETAIL
  else válido
    R->>DB: suma un interés (organización, empresa, producto, fecha)
    R-->>T: ok
  end
  A->>W: Consultas › Interés por WhatsApp
  W->>DB: lee por empresa y producto (RLS)
  W-->>A: producto, tienda, veces, último interés
```

### Reversión

Migraciones aditivas `20261214100000`…`20261214100200` (la primera es re-aplicable: `create table if not exists`
y `drop policy if exists` antes de `create policy`). En una migración posterior, de la más nueva a la más
vieja: `drop view public.interes_whatsapp_por_producto`, `drop function
publico.registrar_interes_whatsapp(text, uuid)` y `drop table dominio.intereses_whatsapp` (exportar antes los
datos si importan).

### Pruebas

- pgTAP `supabase/tests/database/interes_whatsapp.test.sql` (41 aserciones): la fila **no tiene columnas
  personales**, el mismo `P0002` para dominio desconocido y empresa desactivada, producto de otra organización,
  aislamiento entre **dos organizaciones** y entre empresas sin acceso, permisos por nivel de la sección
  `consultas`, insert/update/delete directos rechazados, `anon` sin privilegios sobre la tabla ni la vista y
  `anon` y `authenticated` **sin** `execute` sobre la RPC (desde MSF-657 solo `service_role` la ejecuta).
- Vitest `apps/web/src/pages/consultas/InteresWhatsappDialog.test.tsx`: lista y orden, vacío con explicación,
  error con reintento, columna **Tienda** según la empresa activa, cambio de empresa con el diálogo abierto
  (avisa y cierra), respuesta tardía de una lectura vieja, teclado (Escape y botón Cerrar) y visibilidad del
  botón según el nivel de `consultas`.
- **Pendiente:** el E2E que llama a la RPC como lo hace la tienda (spec, T009) no está escrito; hoy la RPC
  está cubierta por pgTAP como `anon` y el diálogo por Vitest. Dueño: responsable de plataforma (cierre de la
  épica).

## Responder desde el panel (F-CON-04, MSF-130)

El botón «Responder por …» del detalle **no envía nada**: arma el enlace al cliente externo y registra en la
base que la consulta quedó atendida. **Sin migración**: reusa `public.actualizar_consulta` de MSF-122.

### Canal y enlace

`apps/web/src/lib/responderConsulta.ts`, función `enlaceRespuesta`:

- El canal sale del **formato del contacto**: si tiene `@` → correo; si son dígitos → WhatsApp.
- Correo: `mailto:<correo codificado>?subject=<asunto codificado>&body=<cuerpo codificado>`. El correo va
  codificado entero, así un `?bcc=…` queda como texto del destinatario.
- Teléfono: `https://wa.me/<solo dígitos>?text=<cuerpo codificado>`, con **7 a 15 dígitos** (el rango que ya
  valida MSF-122). No se asume código de país: los dígitos van tal cual.
- Un contacto que no es ni correo ni teléfono **no ofrece enlace** (el botón no se muestra).
- El enlace se abre en pestaña nueva (`window.open(href, '_blank', 'noopener,noreferrer')`) **en el mismo gesto
  del clic**, para que el navegador no lo bloquee; recién después se registra la respuesta.

### Texto inicial

`apps/web/src/lib/textoInicialConsulta.ts`, función `armarTextoInicial`: plantilla fija con saludo por el
nombre, nombre de la tienda y, si la consulta tiene producto, su nombre.

```ts
asunto: 'Tu consulta en San Javucho'
cuerpo:  'Hola Ana Pérez, te escribimos de San Javucho por tu consulta por Funda. '
```

Es el **único punto** que arma el mensaje. Desde **F-CON-06** (MSF-144 · contactos y respuestas rápidas)
acepta una respuesta rápida opcional: su cuerpo es el texto con las variables resueltas; sin selección,
queda la plantilla fija. El asunto no cambia y el botón y el enlace siguen iguales. Detalle:
[Contactos y respuestas rápidas](contactos.md#respuestas-rapidas).

### Registro en la base

`registrarRespuesta` (mismo archivo) llama a `public.actualizar_consulta` con:

- `p_estado` = `en_curso` **solo si** la consulta estaba `nueva`; si estaba `en_curso` o `resuelta` conserva
  el actual (**no reabre** una resuelta).
- `p_responsable_id` = el usuario actual **solo si no había** responsable: no pisa al que ya estaba.
- `p_nota_interna` y `p_updated_at` vigentes.

La actividad (`consulta.estado_cambiado`, `consulta.asignada`) la registra la propia RPC. Un reintento tras un
éxito no genera conflicto: `actualizar_consulta` es idempotente.

### Permisos y fallos

- Con `consultas` = `edicion` responde y registra. Con `lectura` el botón queda **deshabilitado** con la ayuda
  «Necesitás permiso de edición»; la base lo impone igual (`actualizar_consulta` exige `edicion` y responde
  `42501`).
- Si el registro falla (`40001` conflicto, `42501` permiso, error de red) **la aplicación externa ya se
  abrió**: el detalle muestra el error con **Reintentar** (registra otra vez, sin reabrir la aplicación) o
  **Recargar** ante un conflicto (trae los datos de la otra persona). El formulario se monta con el
  `updated_at` vigente, así que tras «Recargar» arranca con los datos nuevos.
- El **aviso de éxito dice cómo quedó la consulta** (`«Consulta En curso a tu nombre · Ana»`), nunca que el
  mensaje salió: el panel no envía mensajes ni puede saber si salieron.

### Pruebas

- Vitest `apps/web/src/pages/consultas/responder.test.tsx`: texto con y sin producto, enlace de correo y de
  WhatsApp codificados, parámetros de `actualizar_consulta` (nueva → en curso, no pisa responsable, no reabre
  una resuelta), error con reintento, solo lectura deshabilitado.
- pgTAP `supabase/tests/database/consultas_responder.test.sql` (13 aserciones): la llamada exacta que hace el
  panel, el aislamiento entre dos organizaciones y los permisos por rol.
- E2E `apps/web/e2e/consultas-responder.e2e.ts`: una consulta de WhatsApp y una de correo abren el enlace
  correcto, quedan En curso con el responsable y el rol de solo lectura ve el botón deshabilitado.

## Respuestas rápidas y libreta de contactos (MSF-144)

La bandeja y el detalle suman dos capacidades de la épica MSF-144:

- **Respuestas rápidas** (`apps/web/src/pages/consultas/RespuestasRapidasDialog.tsx`): botón en el
  encabezado de Consultas; lista, crea, edita y elimina textos de la empresa activa. El detalle ofrece el
  selector **Respuesta rápida** solo con las respuestas de la empresa de la consulta y solo con
  `consultas = edicion`. La sustitución de `{nombre}`, `{tienda}` y `{producto}` vive en
  `apps/web/src/lib/respuestasRapidas.ts` (`resolverVariables`); `armarTextoInicial` la aplica antes de
  abrir WhatsApp o el correo. El panel sigue sin enviar nada.
- **Libreta de contactos** (`pages/consultas/ContactoConsulta.tsx`): el detalle muestra **Crear contacto**
  con nombre y contacto precargados, o el enlace **Contacto en la libreta** cuando la consulta ya está
  vinculada. `consultas_bandeja` suma `contacto_id` al final.

Modelo, RPC, permisos, anonimización y pruebas: [Contactos y respuestas rápidas](contactos.md).

## Revisión de seguridad (MSF-130)

- **RLS en la tabla nueva**: `enable row level security`, una sola política de `select` por organización,
  empresa accesible y `consultas` ≥ lectura; **sin políticas de escritura**; `revoke all … from public, anon,
  authenticated` + `grant select … to authenticated`.
- **`anon`**: sin privilegios sobre la tabla ni sobre la vista; no ejecuta ninguna función de interés: `publico.registrar_interes_whatsapp` (`security definer`, `search_path = ''`) es solo `service_role` desde MSF-657 y vive en `publico`, por lo que no altera la lista de RPC de `public` permitidas a `anon`.
- **Sin datos personales**: la RPC no los recibe ni los guarda; no hay IP, nombre, teléfono, correo ni
  mensaje. No hay forma de deduplicar toques sin identificar a la persona: cada toque cuenta (hoy solo el sembrado demo la alimenta; ver MSF-657).
- **Sin enumeración de dominios**: mismo `P0002` para dominio desconocido y empresa desactivada, resuelto
  antes de validar el producto.
- **Enlaces codificados**: `encodeURIComponent` en el `mailto:` (correo, asunto y cuerpo) y en el `text` de
  `wa.me`; el teléfono se reduce a dígitos. Un nombre con acentos, `&` o saltos de línea no rompe el enlace.
- **Esquemas contra el Principio VII**: la tabla es una entidad de negocio y vive en `dominio`; la RPC en
  `publico` (superficie de la tienda) y la vista en `public` (no almacena datos). `publico` sigue **sin
  tablas**.

## Pantalla y empresa activa

- Menú: **Canales → Consultas** (`/consultas`, sección `consultas`), primero del grupo, con contador de
  nuevas (`apps/web/src/components/navegacion/destinosPanel.ts`, `InsigniaConsultasNuevas.tsx`).
- Lista: búsqueda, chips de estado, filtro de fecha y chips de tienda; tabla con `Estado`, `Cuándo`,
  `Empresa`, `Contacto`, `Producto` y `Origen`; pie «N consultas»; carga por tandas de 25 con
  **«Cargar más»** al pie y miniatura del producto en su columna
  (`apps/web/src/pages/consultas/list.tsx`, `apps/web/src/lib/consultas.ts`; regla de listados en
  [Listados: carga infinita e imagen de producto](listados.md)).
- Detalle: `apps/web/src/components/consultas/DetalleConsulta.tsx`; abre por fila o por
  `/consultas?consulta=<id>`. Desde MSF-130 el botón «Responder por …» elige el canal por el formato del
  contacto y registra la respuesta (ver «Responder desde el panel»).
  El mensaje del visitante se muestra en un bloque propio (`display: block`) debajo de la etiqueta «Mensaje», para que no se superponga con ella.
- Diálogo del conteo: `apps/web/src/pages/consultas/InteresWhatsappDialog.tsx` (botón «Interés por
  WhatsApp» en el encabezado de la pantalla, visible con `consultas` ≥ lectura).
- Encabezado: botón **Respuestas rápidas** (`RespuestasRapidasDialog.tsx`) y, en cada fila, el detalle
  con **Crear contacto** o el contacto vinculado (`ContactoConsulta.tsx`).
- **Empresa activa:** la barra superior manda. Con una empresa concreta, los chips de tienda quedan
  seleccionados y bloqueados; con «Todas mis empresas» filtran entre las accesibles. Al cambiarla se
  invalidan y recargan lista, contador y responsables, se reencuadra la carga por tandas, se descarta la selección
  y se cierra el detalle abierto (salvo el que la campana acaba de abrir al activar la empresa de un aviso: la marca de `lib/aperturaDeAviso` es de un solo uso, vale unos segundos y solo para esa empresa; un segundo cambio a mano lo cierra). El diálogo de interés por WhatsApp hace lo propio: al cambiar la empresa con
  el diálogo abierto, descarta lo cargado y se cierra con aviso. Test: `apps/web/src/pages/consultas/list.test.tsx`,
  `apps/web/src/hooks/useConsultas.test.tsx` y `apps/web/src/pages/consultas/InteresWhatsappDialog.test.tsx`.

## Aviso por correo

> **Desde MSF-189 / MSF-562:** el alta ya no encola en `dominio.consultas_avisos` ni se envía directo. El
> disparador `consultas_encolar_aviso` llama a `private.emitir_aviso('consulta_nueva', organizacion, datos,
> empresa)` y el flow `enviar-avisos` envía el correo respetando la preferencia de cada persona, la
> agrupación de 15 minutos y el acceso a la empresa de la consulta. Un fallo al emitir se registra con
> `RAISE WARNING` y **no frena el alta**. La dirección `consultas_configuracion.correo_avisos` no se usa en
> el camino nuevo. Detalle: [Avisos y listas](avisos-y-listas.md).

1. El disparador `AFTER INSERT` de `dominio.consultas` (`private.encolar_aviso_consulta`, migración
   `20261210130300_consultas_aviso_emitir.sql`) llama a `private.emitir_aviso` con tipo `consulta_nueva`, la
   organización, los datos legibles y la empresa de la consulta.
2. `emitir_aviso` resuelve los destinatarios (miembros activos con correo, con acceso a `consultas`, con la
   preferencia encendida y con acceso a esa empresa) y encola en `public.avisos_pendientes`, agrupando por
   destinatario y tipo en una ventana de 15 minutos.
3. El flow `enviar-avisos` (`infra/kestra/flows/enviar-avisos.yml`) corre cada minuto, reclama los grupos
   vencidos, re-verifica preferencia y acceso, y envía **un correo por grupo** por SMTP genérico
   (`KESTRA_SMTP_*`). El detalle incluye Empresa, Origen, Nombre, Contacto, Producto y Mensaje.
4. Reintentos: `registrar_fallo_aviso` reprograma con espera de 1, 2, 4 y 8 minutos; al quinto intento queda
   `fallido` con el error. Un reclamo vence a los 10 minutos: si Kestra se cae a mitad de un envío, el grupo
   vuelve a estar disponible. Garantía **al menos una vez** (puede duplicarse en esa falla poco frecuente).
5. El camino anterior (la tabla `dominio.consultas_avisos`, sus tres RPC, el flow `avisos-consultas` y la
   Edge Function `enviar-aviso-consulta`) se **eliminó**: la migración `20270306140000_avisos_consulta_camino_directo.sql`
   borra la tabla y las RPC (y aborta si quedara un aviso `pendiente` o `fallido`), y el flow figura en
   `infra/kestra/flows-retirados.txt`. La guía [Consultas](../consultas.md#aviso-por-correo) lo detalla.
6. El flow `enviar-avisos` corre con `concurrency` de 1 (una corrida a la vez), `timeout` por tarea y un bloque
   `errors:` que avisa al soporte con el subflow `aviso-fallo-flujo` (solo informa la tarea que falló, no el
   mensaje del error): `infra/kestra/flows/enviar-avisos.yml`.

```mermaid
sequenceDiagram
  actor V as Visitante
  participant T as Tienda (MSF-212)
  participant E as publico.enviar_consulta_contacto
  participant A as private.entregar_a_bandeja
  participant DB as Supabase (publico.crear_consulta_publica)
  participant Q as public.avisos_pendientes
  participant K as Kestra (enviar-avisos)
  participant M as SMTP
  V->>T: envía formulario / abre WhatsApp
  T->>E: enviar_consulta_contacto(host, …, clave_envio)
  E->>E: valida, aplica límite e idempotencia
  E->>A: entrega (origen, nombre, contacto, mensaje, producto)
  A->>DB: crear_consulta_publica(host, …)
  DB->>DB: resuelve empresa por dominio y valida
  DB->>Q: emitir_aviso (misma transacción)
  DB-->>T: id de la consulta
  K->>Q: reclamar_avisos_listos(50) cada minuto
  K->>M: un correo por grupo (15 min)
  K->>Q: marcar enviado / registrar fallo
```

## Operación

El envío nuevo usa las variables de `infra/kestra/.env.example`: `KESTRA_SMTP_HOST`, `KESTRA_SMTP_PORT`,
`KESTRA_SMTP_TRANSPORTE`, `KESTRA_SMTP_USERNAME`, `KESTRA_SMTP_PASSWORD`, `KESTRA_SMTP_FROM`,
`KESTRA_ORQUESTACION_DB_URL` y `KESTRA_ORQUESTACION_DB_PASSWORD`. Sin secretos en Git. Qué proveedor y
dominio (SPF/DKIM) es una decisión operativa todavía abierta. Detalle:
[Avisos y listas](avisos-y-listas.md#operacion).

La cola vigente (`public.avisos_pendientes`) se opera como se describe en [Avisos y listas](avisos-y-listas.md#operacion).
Las variables de la Edge Function retirada (`AVISOS_CONSULTAS_TOKEN` y el barrido de Kestra) ya no existen en los `.env.example`.

## Retención

Las consultas se **anonimizan a los 24 meses sin actividad** (`private.anonimizar_consultas_antiguas`, flow mensual de Kestra) y el equipo
técnico puede **suprimir a pedido del titular** (`private.suprimir_titular_tienda`, MSF-944 historia 2, lote 105): anonimiza sus consultas, borra los ítems de
sus pedidos, vacía la nota de sus presupuestos de la tienda y limpia las copias de sus avisos. Detalle, límites y reversión en
[Consultas](../consultas.md#retencion) y [Supresión a pedido del titular](../consultas.md#supresion-a-pedido-del-titular). La nota de los presupuestos de la tienda se vacía a los 24 meses desde el alta (`private.vaciar_notas_presupuestos_tienda_antiguos`, MSF-944 historia 3, lote 117; segunda tarea del mismo flow; no borra filas ni toca el comprobante; ver [Consultas](../consultas.md#retencion-de-la-nota-de-los-presupuestos-de-la-tienda)). Pruebas: pgTAP
`anonimizar_consultas_antiguas.test.sql`, `suprimir_titular_tienda.test.sql` y `vaciar_notas_presupuestos_tienda_antiguos.test.sql`.

Los intereses por WhatsApp (MSF-130) **no guardan datos personales**, pero sus filas tampoco tienen política
de vencimiento: cada toque queda para siempre hasta que se defina la retención.

Los **contactos** (MSF-144) guardan datos personales y tampoco tienen expiración automática: el plazo de
conservación sigue sin definir y la baja es manual por **Anonimizar**. Ver
[Contactos y respuestas rápidas](contactos.md#decisiones-abiertas-y-limites).

Los **pedidos de la tienda** (MSF-176) traen datos personales (nombre, contacto y nota) y **tampoco se purgan
solos**: no hay plazo de conservación definido y la supresión por titular tampoco existe como función. El
seguimiento está trazado como **MSF-944**. Ver
[Pedidos de la tienda (B1 · MSF-176)](#pedidos-de-la-tienda-b1-msf-176).

## Pedidos de la tienda (B1 · MSF-176)

La historia B1 de la épica **MSF-176** agrega un tercer origen de consulta: el **pedido**, que manda un
visitante de la tienda con varios productos y cantidades, **sin pagar**. El detalle completo de la épica está
en [Tienda online: lista de pedido, presupuesto y «Mi cuenta»](../tienda-compra-y-cuentas.md).

| Objeto | Esquema | Qué es | Migración |
|---|---|---|---|
| `dominio.consulta_items` | `dominio` | Las líneas del pedido: `descripcion` y `sku` copiados del producto, `cantidad` (1 a 9.999) y `precio_referencia` **calculado por el servidor**. RLS por organización, empresa accesible y `consultas` ≥ lectura; `select` solo para `authenticated`, sin escritura y `anon` sin privilegios. FK compuestas con la consulta (misma empresa y organización) y con el producto (`on delete set null`: la línea conserva descripción y SKU). | `20270321100000_consulta_items.sql` |
| `dominio.consultas` | `dominio` (alterada) | `origen` suma `pedido`; `cliente_id` nullable (FK compuesta a `public.clientes`, `on delete set null`) que fija **solo el servidor** cuando hay cuenta activa; `consultas_mensaje_requerido` exime a `pedido` (la nota es opcional). | `20270321100000_consulta_items.sql` |
| `dominio.tienda_envios` | `dominio` (alterada) | `origen` suma `pedido` y `presupuesto`: el cupo por visitante es el mismo del formulario y de WhatsApp. | `20270321100000_consulta_items.sql` |
| `public.consulta_items_bandeja` | `public` (vista `security_invoker`) | Lectura de los ítems para el panel; hereda la RLS de `dominio.consulta_items`. | `20270321100000_consulta_items.sql` |
| `public.consultas_bandeja` | `public` (alterada) | Suma `cliente_id`, `items_cantidad`, `cliente_numero` y `cliente_nombre` (las dos últimas con helpers `private` acotados a la organización). | `20270321100000_consulta_items.sql` |
| `private.validar_items_pedido`, `private.precio_referencia_pedido` | `private` | Validación y precio de referencia de la lista; sin `execute` de API. | `20270321100100_validar_items_pedido.sql` |
| `publico.lista_pedido_por_dominio` | `publico` | Revalida la lista y devuelve líneas con precio de referencia y los `no_disponibles`; `anon` y `authenticated`. | `20270321100200_lista_pedido_rpc.sql` |
| `private.crear_consulta_pedido` | `private` | **Único** insertor de un pedido (consulta + ítems, todo o nada). Sin `execute` de API: `publico.crear_consulta_publica` sigue sin privilegios para `anon` ni `authenticated`. | `20270321100400_enviar_lista_pedido.sql` |
| `publico.enviar_lista_pedido` | `publico` | Alta del pedido; `anon` y `authenticated`. | `20270321100400_enviar_lista_pedido.sql` |

- **El aviso por correo lo emite `private.crear_consulta_pedido`** (`20270321100300_consultas_aviso_pedido.sql`),
  no el disparador: los ítems se insertan **después** de la consulta. El aviso lleva el resumen de hasta 10
  líneas (`cantidad × descripción (SKU)`) y **el asunto no lleva datos del visitante**.
- **Cupo**: el envío comparte el límite de 5 por hora por empresa y hash de IP con el formulario y con
  WhatsApp (`private.registrar_envio_tienda`), más un cupo propio de llamadas por minuto; la idempotencia es
  por `clave_envio` y si la entrega falla no se gasta cupo.
- **Precios**: el `precio_referencia` lo calcula el servidor (el que ve la persona en la tienda, sin el
  descuento de la ficha del cliente, que sí aparece en la cotización del presupuesto).
- **Empresa activa**: la bandeja filtra por la empresa activa o «Todas mis empresas» y muestra su columna
  «Empresa»; al cambiar la empresa activa con un pedido abierto, el diálogo se cierra con el aviso de hoy y la
  lista se recarga entera.
- **Pruebas**: `supabase/tests/database/tienda_lista_pedido.test.sql` (envíos, precios, cupos, XSS literal,
  aislamiento entre organizaciones), `consultas.test.sql` (origen `pedido`) y `tienda_capacidades.test.sql`
  (lista cerrada de `anon`).
- **Cómo se quitan los datos personales**: en el panel **no hay ninguna acción para borrar una consulta** (la
  única mutación es `public.actualizar_consulta`). Para una consulta vinculada a un contacto de la libreta
  está **Anonimizar** (`public.anonimizar_contacto`): reemplaza nombre, contacto y mensaje y borra la nota
  interna; los ítems del pedido quedan porque son datos de producto, no de la persona. Sin contacto vinculado,
  el borrado hay que pedirlo al equipo técnico (se hace sobre la base de datos).

## Reversión

Las migraciones son aditivas; la reversión va en una migración posterior, de la más nueva a la más vieja:

1. Aviso: `drop trigger consultas_encolar_aviso on dominio.consultas` y `drop function
   private.encolar_aviso_consulta`. (La cola `dominio.consultas_avisos`, sus tres RPC, el flow `avisos-consultas`
   y la función `enviar-aviso-consulta` ya no existen: ver `20270306140000_avisos_consulta_camino_directo.sql`.)
2. Dirección de avisos: `drop function public.guardar_correo_avisos_consultas` y
   `private.correo_avisos_consulta`, y `drop table dominio.consultas_configuracion`.
3. Interés por WhatsApp (MSF-130): `drop view public.interes_whatsapp_por_producto`, `drop function
   publico.registrar_interes_whatsapp(text, uuid)` y `drop table dominio.intereses_whatsapp` (exportar antes
   los datos si importan).
4. Bandeja: `drop view public.consultas_bandeja`, `drop function` de `contar_consultas_nuevas`,
   `responsables_consultas`, `actualizar_consulta`, `private.responsables_posibles` y los auxiliares de
   nombres, `drop function publico.crear_consulta_publica(text, text, text, text, text, uuid)` y, al final,
   `drop table dominio.consultas` (borra las consultas registradas: exportar antes si importan).

La respuesta desde el panel (F-CON-04) **no tiene migración ni datos propios**: para deshacerla basta
revertir el merge de la historia.

Para deshacer el cierre completo en Git: `git revert -m 1 <merge del PR>`.

## Verificación

- pgTAP: `supabase/tests/database/consultas.test.sql`, `consultas_aviso.test.sql`,
  `interes_whatsapp.test.sql` (41 aserciones), `consultas_responder.test.sql` (13 aserciones) y
  `rls_en_toda_tabla` (aislamiento entre dos organizaciones, tres niveles de permiso, alta solo por RPC,
  validaciones, conflicto de edición, actividad y `anon`).
- Vitest: `apps/web/src/pages/consultas/list.test.tsx`, `components/consultas/DetalleConsulta.test.tsx`,
  `hooks/useConsultas.test.tsx`, `pages/consultas/InteresWhatsappDialog.test.tsx`,
  `pages/consultas/responder.test.tsx`, `pages/empresas/CorreoAvisosConsultas.test.tsx`.
- E2E: `apps/web/e2e/consultas-recorrido.e2e.ts` — envía una consulta como `anon`, comprueba que
  aparece en la bandeja en menos de 5 s, comprueba que la base emitió el aviso (lo lee con
  `listar_notificaciones`, no por correo), abre el enlace, asigna, anota y resuelve con los tres roles, y verifica que otra organización no la ve. Se omite sin
  `SUPABASE_URL`/`SUPABASE_SERVICE_ROLE_KEY` y aborta si `SUPABASE_URL` no es un host local.

**Origen `error` (MSF-1092).** `lib/consultas.ts` suma el origen `error` («Error reportado») y tipa `nombre`/`contacto` como nulables: un reporte de la tienda puede venir sin ninguno. La lista y el detalle muestran «Reporte de error» y «Sin contacto», `enlaceRespuesta` devuelve `null` sin contacto (no hay «Responder por») y `textoInicialConsulta`, `respuestasRapidas` y `repartirContacto` toleran el nulo. Esquema y límites: [Tienda: contacto](../tienda-contacto.md).
