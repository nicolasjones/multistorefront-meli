# Feature Specification: Control de publicaciones de Mercado Libre (F-MLP-08…11)

**Épica**: MSF-1127 (Cliente · Mercado Libre · Control de publicaciones) · **Spec**: `control-de-publicaciones` · **Historias**: MSF-1128 `F-MLP-08` Registrar y editar publicaciones · MSF-1129 `F-MLP-09` Historial de cambios y responsable · MSF-1130 `F-MLP-10` Productividad por persona y rango de fechas · MSF-1131 `F-MLP-11` Importar el Excel actual y exportar el registro · **Prioridad**: P1
**Alcance de entrega**: `refine` y `supabase` (sin `kestra`, `superset` ni `workers`: todo es carga manual y SQL calculado al leer).
**Estado**: spec redactada, **sin implementar**. No hay migraciones, RPC ni pantallas en este PR.
**Fuente**: ticket MSF-1127, `design/GUIA-pedidos-cliente.md`, prototipo `design/pantallas/MLControlPublicaciones.dc.html` (dibujado, sin aprobación expresa) y su inventario, `MLPublicaciones.dc.html` (botón de entrada), constitución (Principios VII y VIII) y el código de `dokploy`. Decisiones y alternativas descartadas: [`decisiones.md`](./decisiones.md).

## Objetivo

Que el equipo deje de llevar el Excel: **registra** cada publicación subida o vinculada, **ve el historial** de quién hizo qué y **mide cuánto hizo cada persona** en un rango de fechas. Funciona con carga manual, sin esperar la integración con Mercado Libre; el número o enlace de la publicación permite enlazar después lo ya cargado.

## Qué ya existe (verificado en `dokploy`)

| Pieza | Estado |
|---|---|
| Sección de permisos `mercado_libre` (`apps/web/src/lib/permisos.ts`, matriz de `20261013130002`: solo Administrador con edición) | **Existe** |
| Prototipo `MLControlPublicaciones` y botón «Control de publicaciones» en `MLPublicaciones` | **Existe** (diseño) |
| Tablas, RPC o pantallas de cuentas, publicaciones o sincronización de Mercado Libre | **No existen**: todo lo de esta épica es nuevo |
| Productos con SKU único por organización (`productos_org_sku_uidx`), `MiniaturaProducto`, `FiltroEmpresa`, `SelectorEmpresas`, carga infinita, patrón de exportación a `.xlsx` (`exportarClientes.ts`) y `read-excel-file` | **Existen** y se reutilizan |

Las cuatro historias están **por hacer**.

## Decisiones delegadas y supuestos a confirmar

Detalle y alternativas en `decisiones.md`. Los marcados **(confirmar)** los resuelve el dueño; si no responde, rige lo escrito.

| # | Decisión | Estado |
|---|---|---|
| S1 | **«Suma stock» es una marca sí/no y no modifica el stock** (ninguna RPC de esta épica toca el stock). | Supuesto del ticket · **(confirmar)** |
| S2 | **Estados = los 4 del prototipo** (Revisar, Analizar, Publicar, Sumar); **no** se agrega «Publicada». «Pendientes de publicar» = estado Publicar. Agregar «Publicada» es cambiar un `check` y un chip. | **(confirmar)**: sin ese estado no se mide lo ya publicado |
| S3 | **Cuentas**: no hay cuentas conectadas que leer. Un catálogo mínimo por empresa se alimenta al escribir un nombre nuevo; M1/M2 son de ejemplo. | **(confirmar)** los nombres reales |
| S4 | **«Código web» es el del producto** (`dominio.productos.codigo_web`, MSF-1106): tabla, diálogo, búsqueda y exportación (D4). | Resuelto 2027-01-01 |
| S5 | **Quién ve y carga**: sección `mercado_libre`; `lectura` ve (incluida la productividad de todas las personas de sus empresas) y exporta, `edicion` registra, edita e importa. | **(confirmar)**: que ver la productividad de todos sea parte de `lectura` |
| S6 | **Formato del Excel a importar**: el de la exportación (ida y vuelta), con plantilla descargable; no se conoce el Excel real del cliente. | **(confirmar)** |
| S7 | Fecha de alta y responsable los pone el servidor (día de Buenos Aires y usuario que carga). | Supuesto del ticket |

## Modelo de datos (DER)

Tablas nuevas, todas en `dominio` (datos de negocio de la empresa; Principio VII verificado objeto por objeto; no hay nada de plataforma). No se altera ninguna tabla existente.

| Tabla | Estado | Cambio |
|---|---|---|
| `dominio.cuentas_control_publicaciones` | nueva | Cuenta de Mercado Libre por empresa (nombre normalizado único) |
| `dominio.publicaciones_control` | nueva | Una publicación subida o vinculada: producto, cuenta, acción, cantidad, marca «suma stock», estado, referencia, fecha y responsable |
| `dominio.bitacora_control_publicaciones` | nueva | Eventos inmutables de cada publicación (registró, vinculó, editó, cambió el estado, importó) |
| `dominio.empresas` | existente | Dueña de cuentas y publicaciones |
| `dominio.productos` | existente | Producto publicado (SKU único por organización) |
| `public.organizaciones` | existente | Organización dueña de los datos |
| `public.perfiles_usuario` | existente | Persona que carga y edita (solo nombre y apellido para mostrar; el correo nunca sale) |

```mermaid
erDiagram
  organizaciones ||--o{ cuentas_control_publicaciones : "tiene"
  empresas ||--o{ cuentas_control_publicaciones : "opera"
  empresas ||--o{ publicaciones_control : "publica"
  cuentas_control_publicaciones ||--o{ publicaciones_control : "en la cuenta"
  productos ||--o{ publicaciones_control : "se publica"
  perfiles_usuario ||--o{ publicaciones_control : "cargó"
  publicaciones_control ||--o{ bitacora_control_publicaciones : "registra"
  perfiles_usuario ||--o{ bitacora_control_publicaciones : "hizo"

  cuentas_control_publicaciones {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid empresa_id FK "nueva"
    text nombre "nueva: 1 a 60 caracteres"
    text nombre_normalizado "nueva: lower(btrim), único por empresa"
    timestamptz created_at "nueva"
  }
  publicaciones_control {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid empresa_id FK "nueva"
    uuid cuenta_id FK "nueva: FK compuesta (empresa_id, cuenta_id) a la cuenta de la misma empresa"
    uuid producto_id FK "nueva"
    text accion "nueva: subida o vinculada"
    integer cantidad "nueva: entero mayor que 0"
    boolean suma_stock "nueva: marca, no toca el stock"
    text estado "nueva: Revisar, Analizar, Publicar o Sumar"
    text referencia "nueva: N.º o enlace normalizado, opcional"
    date fecha "nueva: día de Buenos Aires del alta (o el del Excel al importar)"
    uuid cargado_por FK "nueva: auth.users(id), on delete restrict; las bajas son suspensiones, no borrados"
    timestamptz created_at "nueva"
    timestamptz updated_at "nueva: bloqueo optimista"
  }
  bitacora_control_publicaciones {
    uuid id PK "nueva"
    uuid organizacion_id FK "nueva"
    uuid empresa_id FK "nueva"
    uuid publicacion_id FK "nueva"
    uuid persona_id FK "nueva: quien actuó; auth.users(id), on delete restrict"
    text tipo "nueva: registro, vinculo, edicion, cambio_estado o importacion"
    text estado_nuevo "nueva: solo en cambio_estado"
    jsonb cambios "nueva: campo a {antes, despues}, sin datos personales"
    timestamptz created_at "nueva"
  }
  empresas { uuid id PK }
  productos { uuid id PK }
  organizaciones { uuid id PK }
  perfiles_usuario { uuid user_id PK "nombre y apellido para mostrar; la FK de las tablas es a auth.users(id), que no es de dominio" }
```

Coherencia entre filas: `(organizacion_id, empresa_id)` referencia a `dominio.empresas`; `(empresa_id, cuenta_id)` a la cuenta de **la misma empresa** (la cuenta lleva `unique (empresa_id, id)`); `historial (publicacion_id, empresa_id)` a la publicación (que lleva `unique (id, empresa_id)`); `(producto_id, organizacion_id)` a `dominio.productos` como defensa en profundidad; el producto se valida en la RPC contra la organización del contexto (error indistinguible de «no existe», RF-MLP-16). `historial.publicacion_id` no tiene `on delete cascade` y `publicaciones_control` no admite `DELETE` (D9).

Índices de uso: `publicaciones_control (organizacion_id, empresa_id, fecha desc, id)`, único parcial `(empresa_id, cuenta_id, referencia) where referencia is not null`; `historial (organizacion_id, empresa_id, created_at desc, id)` y `historial (persona_id, tipo, created_at desc)` (sostiene los topes por persona; ambos en la migración de la fase 1); para la productividad `(organizacion_id, empresa_id, cargado_por, fecha)` (se crea en la migración de la fase 3, no antes). No hay tabla de contadores: los topes de uso se calculan sobre el propio historial (RF-MLP-13 y RF-MLP-18).

## User Scenarios & Testing *(mandatory)*

### US1 · Registrar y editar publicaciones (F-MLP-08, MSF-1128) — P1

Una persona con `edicion` en Mercado Libre registra una publicación con «+ Registrar publicación» y la edita después.

1. **Alta**: producto (buscador por nombre, SKU o código web), código web del producto, cantidad (por omisión 1), N.º o enlace (opcional), acción (Subida/Vinculada), cuenta, «Suma stock» (por omisión No) y estado (por omisión Revisar). Al guardar aparece arriba del listado con la fecha de hoy y la persona que cargó.
2. **Edición** con «Editar»: mismos campos; fecha y responsable no cambian.
3. **Validación**: sin producto, «Falta el producto.»; cantidad entera ≥ 1; cuenta obligatoria; referencia duplicada en la misma cuenta → «Esa publicación ya está registrada».
4. **Conflicto**: si alguien más editó la fila mientras se editaba, se avisa y se recarga (no se pisa).

### US2 · Historial de cambios y responsable (F-MLP-09, MSF-1129) — P1

La pestaña «Historial» lista **Cuándo, Persona, Qué hizo, Publicación** de todo lo registrado, más reciente primero, con carga infinita. «Qué hizo»: «Registró la publicación» (acción Subida), «Vinculó la publicación» (Vinculada), «Editó la publicación», «Cambió el estado a «X»» (cuando el estado cambió, aunque también cambien otros campos) e «Importó la publicación». Los filtros Persona, Cuenta, Período y Desde–hasta son los de la pantalla.

### US3 · Productividad por persona y rango de fechas (F-MLP-10, MSF-1130) — P1

La pestaña «Productividad» muestra por persona: **Cargadas, Subidas, Vinculadas, Pendientes de publicar** (estado Publicar), **Unidades** (suma de cantidades) y **Comparación** (barra = parte de las cargadas de esa persona sobre el total filtrado), con los filtros Persona, Cuenta, Período y Desde–hasta (no el de Estado). Solo aparecen personas con publicaciones en el filtro.

### US4 · Importar el Excel actual y exportar el registro (F-MLP-11, MSF-1131) — P1

1. **Exportar**: descarga en `.xlsx` lo que se ve en Registro (filtros incluidos) con las columnas Fecha, Producto, SKU, Código web, Acción, Cuenta, Cantidad, Suma stock, Estado, N.º o enlace y Cargó.
2. **Importar Excel**: se elige el `.xlsx`, se muestra una **vista previa** (filas válidas, filas con error y su motivo, duplicados) y recién al confirmar se carga lo válido. Las filas importadas conservan la fecha del Excel, se registran a nombre de la persona indicada en «Cargó» y dejan «Importó la publicación» en el historial. Al terminar cada importación se emite un evento `publicacion_control.importada` en Actividad con solo los conteos (cargadas, ya existían, con error). Se puede descargar la plantilla.

## Requirements *(mandatory)*

- **RF-MLP-1** El alta y la edición se hacen por RPC `security definer` (`public.guardar_publicacion_control`), con `search_path = ''`, nivel `edicion` en `mercado_libre`, empresa accesible (`private.empresas_accesibles()`) y bloqueo optimista por `updated_at`.
- **RF-MLP-2** `fecha` (día de Buenos Aires) y `cargado_por` (`auth.uid()`) los fija el servidor; el cliente no puede enviarlos (salvo la importación, RF-MLP-14).
- **RF-MLP-3** Cantidad entera ≥ 1 y ≤ 100000; acción ∈ {Subida, Vinculada}; estado ∈ {Revisar, Analizar, Publicar, Sumar}; nombre de cuenta de 1 a 60 caracteres; referencia de hasta 300 caracteres. Se valida en la base (`check`) y en el formulario.
- **RF-MLP-4** La referencia se normaliza: si es una URL se descartan usuario, contraseña, query y fragmento antes de todo (nunca se guardan credenciales ni tokens del enlace; un enlace con una `@` después de `?` o `#` es ambiguo y se rechaza con «La referencia no es válida: quitá lo que sigue a «?» o «#»»); de ella se extrae `MLA` + dígitos y, si no los trae, se guarda solo `host + ruta` en minúsculas; si no es URL, texto recortado en mayúsculas y es única por (empresa, cuenta) si existe.
- **RF-MLP-5** Una cuenta nueva escrita en el diálogo se crea en el mismo guardado (normalizada, única por empresa, tope de 200 por empresa); las existentes se sugieren con `public.sugerir_cuentas_control`. La importación también crea las cuentas nuevas del Excel: la vista previa informa «se crearán N cuentas» y las filas que superen el tope quedan como error «Cuenta no válida». No hay pantalla de cuentas.
- **RF-MLP-6** «Suma stock» es solo una marca: ninguna RPC de esta épica lee ni escribe tablas de stock.
- **RF-MLP-7** Cada alta, cada edición **con cambios** y cada fila importada inserta en el mismo guardado una fila de historial (tipo, persona, estado nuevo, `cambios` con antes/después de los campos modificados). La tabla de historial no tiene `UPDATE` ni `DELETE` para ningún rol y no se escribe fuera de las RPC.
- **RF-MLP-8** `public.listar_publicaciones_control` (cursor `fecha desc, created_at desc, id desc`, entero o ninguno; filtros persona, cuenta, estado, período, desde–hasta, empresa, texto sobre producto, SKU, código web y referencia; la tanda y la exportación devuelven `producto_codigo_web`) y `public.contar_publicaciones_control` (total) exigen `lectura`.
- **RF-MLP-8a** La clave natural de la importación y la referencia única se comprueban dentro de la tanda con `pg_advisory_xact_lock` por (empresa, cuenta); la referencia además está protegida por el índice único parcial.
- **RF-MLP-8b** Toda RPC de listado acota `p_limite` a 200 (a 1000 la exportación). `public.personas_control_publicaciones` devuelve, para las opciones del filtro «Persona», solo nombre visible y id de las personas con publicaciones en las empresas accesibles (sin correo, sin el resto de la organización). Ninguna RPC de esta épica devuelve correos; pgTAP lo verifica.
- **RF-MLP-9** `public.listar_historial_control` (mismo cursor y filtros, sin estado) exige `lectura`.
- **RF-MLP-10** `public.productividad_control` devuelve por persona las seis medidas del US3 con los mismos filtros; el cálculo es SQL al leer, sin tabla de totales.
- **RF-MLP-11** El período «Hoy» y «Últimos 7 días» se calculan con la fecha de Buenos Aires; elegir Desde–hasta limpia el período rápido (como el prototipo).
- **RF-MLP-12** `public.exportar_publicaciones_control` devuelve lotes (≤ 1000) del listado filtrado para armar el `.xlsx` en el navegador y **cada lote** deja un evento `publicacion_control.exportada` en Actividad con el **conteo** de sus filas y sin nombres de producto ni referencias (el cursor lo manda el cliente: un evento atado al primer lote se eludía con un cursor forjado).
- **RF-MLP-13** La importación: el navegador lee el `.xlsx` (máx. 5 MB y extensión `.xlsx`, comprobados antes de parsear, y 2000 filas, contadas apenas leída la hoja y antes de enviar nada al servidor; más se rechaza con aviso) y arma la vista previa llamando a `public.validar_importacion_control` (sin escribir); al confirmar, `public.importar_publicaciones_control` carga en tandas de ≤ 200 filas, atómicas por tanda, idempotentes: una fila con referencia ya registrada (misma cuenta) y una fila **sin** referencia con la misma clave natural (empresa, cuenta, producto, fecha, acción, cantidad, responsable) figuran como «ya existe» y no se cargan. Tope por persona: 2000 filas importadas cada 10 minutos, calculado sobre el historial (`tipo = importacion`); superado, se informa «Superaste el límite de importación; reintentá en unos minutos». **El servidor revalida cada fila** y aplica los mismos límites (≤ 2000 filas por llamada a `validar`, ≤ 200 por tanda, textos acotados): nunca confía en lo que parseó el navegador. **La importación se hace para una sola empresa**: con «Todas mis empresas» hay que elegirla con `SelectorEmpresas` de selección única antes de cargar el archivo (el Excel no trae columna Empresa).
- **RF-MLP-14** En la importación el producto se resuelve por SKU exacto (único por organización) o, sin SKU, por nombre exacto (ambiguo o inexistente = error de fila); «Cargó» se resuelve **solo en el servidor**, por correo o nombre exacto, contra personas de la organización de quien importa **con acceso a la empresa** (vacío = quien importa; sin coincidencia o ambiguo = el mismo error genérico «Persona no válida», sin revelar si existe). Atribuir filas a otra persona es un acto de quien tiene `edicion` en `mercado_libre`, y **el historial siempre registra a quien importó** (`persona_id`) además del responsable de la fila; la fecha del Excel no puede ser futura. Los textos del Excel se tratan como datos (se lee el valor, nunca la fórmula; se valida tipo y largo: referencia ≤ 300, cuenta ≤ 60). Al **exportar**, toda celda de texto que empiece con `=`, `+`, `-` o `@` se escribe con un apóstrofo previo.
- **RF-MLP-18** **Autorización común de toda RPC** (`guardar_publicacion_control`, `sugerir_cuentas_control` y `personas_control_publicaciones` con `lectura`; `listar_*`, `contar_*`, `productividad_control`, `exportar_*`, `validar_*`, `importar_*`): `security definer`, `set search_path = ''`; la organización sale siempre del contexto de la persona, nunca de un parámetro; `p_empresa_id` debe estar en `private.empresas_accesibles()` (con «Todas mis empresas» se acota a esas empresas, no a toda la organización); nivel `edicion` en `mercado_libre` para escribir e importar y `lectura` para leer y exportar (`42501` si falta). Toda persona con `lectura` puede exportar el volumen completo de las empresas que ve (no se usa la acción `exportar` de `permisos_rol_accion`; S5 a confirmar). Topes por llamada en `validar` y `exportar` (sin tabla de contadores): riesgo aceptado para personas autenticadas con permiso. `guardar_publicacion_control` admite como máximo 120 altas o ediciones **con cambios** por persona y minuto, calculado sobre el historial (los conteos no son atómicos entre llamadas concurrentes: tolerancia aceptada). **Límite aceptado y declarado**: las ediciones sin cambios y las cuentas nuevas no dejan historial y no cuentan para ese tope; el abuso queda acotado por el permiso `edicion` (hoy solo Administrador), el tope de 200 cuentas por empresa y la ausencia de efectos de una edición vacía.
- **RF-MLP-19** Garantías técnicas: el historial lleva un trigger `before update or delete` que lanza excepción (inmutable también para el dueño de las funciones); `organizacion_id`, `empresa_id`, `cargado_por`, `fecha` y `created_at` no se pueden cambiar en la edición (trigger en la tabla principal; mover una fila de empresa no existe); una edición sin cambios no genera historial; `historial.cambios` guarda solo una lista cerrada de campos (acción, cantidad, suma stock, estado, referencia, cuenta, producto) con tope de tamaño; `cargado_por` e `historial.persona_id` referencian `auth.users` con `on delete restrict`: una persona se da de baja suspendiéndola (`usuarios_organizacion`), nunca borrándola; la exportación total solo lee, no restaura, así que no choca con el trigger. Tope de 200 cuentas por empresa y nombre único por (empresa, `nombre_normalizado`). Los eventos de Actividad nuevos (`publicacion_control.exportada|importada`, solo con conteos) se declaran en el seed de `registro_inalterable.test.sql`.
- **RF-MLP-20** Registro, Historial, Productividad y la exportación muestran el **nombre visible** (`perfiles_usuario`: nombre y apellido) y nunca el correo; la productividad solo de las empresas accesibles de quien mira. La referencia se guarda sin parámetros de consulta ni credenciales del enlace y se muestra como texto (nunca como `href`).
- **RF-MLP-15** Las RPC llevan `revoke … from public, anon` y `grant execute … to authenticated`. Las tablas nuevas nacen sin privilegios para `anon`, con RLS por organización y empresa accesible, `select` para `authenticated` con `lectura`, **sin escritura directa**, y `grant … to service_role` (trampa T1). Las tres tablas entran a la exportación total (trampa T4).
- **RF-MLP-16** Un error de otra organización o empresa no accesible devuelve el mismo error que un recurso inexistente (sin enumerar).
- **RF-MLP-17** **Empresa activa** (Principio VIII): ver «Matriz pantalla↔criterios».

## Criterios de aceptación

| ID | Criterio | Historia |
|---|---|---|
| CA-MLP-1 | Registrar con producto, cuenta y datos por omisión crea la fila arriba del listado con fecha de hoy y la persona que cargó; el estado inicial es Revisar y «Suma stock» No | US1 |
| CA-MLP-2 | Editar cambia solo los campos editables; fecha y responsable originales se conservan | US1 |
| CA-MLP-3 | Sin producto: «Falta el producto.»; cantidad 0, negativa o decimal: error de campo; sin cuenta: error de campo | US1 |
| CA-MLP-4 | La misma referencia en la misma cuenta se rechaza con «Esa publicación ya está registrada»; en otra cuenta se acepta; un enlace y su número `MLA…` cuentan como la misma referencia; un enlace con `?token=…` o `usuario:clave@` se guarda sin esas partes; uno con `@` después de `?` o `#` se rechaza pidiendo quitar esa parte | US1 |
| CA-MLP-5 | Dos personas editan la misma fila: la segunda recibe el aviso de conflicto y no pisa a la primera | US1 |
| CA-MLP-6 | Con «Suma stock» = Sí el stock del producto no cambia (prueba sobre las tablas de stock) | US1 |
| CA-MLP-7 | Una persona con solo `lectura` ve todo pero no tiene «+ Registrar publicación», «Editar» ni «Importar Excel» y la RPC de escritura responde `42501`; sin `lectura` no ve el menú ni abre la ruta (la entrada es el menú Canales → Control de publicaciones; el botón de `MLPublicaciones` queda para cuando exista esa pantalla) | US1 |
| CA-MLP-8 | Cada alta genera «Registró la publicación» o «Vinculó la publicación» con la persona y la hora; cada edición, «Editó la publicación» o «Cambió el estado a «X»» | US2 |
| CA-MLP-9 | El historial filtra por Persona, Cuenta, Período y Desde–hasta y carga por tandas hasta el final de la lista | US2 |
| CA-MLP-10 | Nadie puede modificar ni borrar una fila de historial, ni con la API directa (sin `UPDATE`/`DELETE`) | US2 |
| CA-MLP-11 | La productividad de cada persona coincide con el conteo del Registro filtrado igual (Cargadas, Subidas, Vinculadas, Pendientes de publicar, Unidades) | US3 |
| CA-MLP-12 | Cambiar Persona, Cuenta, Período o Desde–hasta recalcula la tabla; con rango sin datos se muestra «Sin publicaciones en el período» | US3 |
| CA-MLP-13 | La barra de Comparación suma 100 % entre las personas mostradas | US3 |
| CA-MLP-14 | Exportar descarga las filas filtradas (no la página visible) con las columnas indicadas y registra el evento sin datos de producto | US4 |
| CA-MLP-15 | Una celda exportada que empiece con `=`, `+`, `-` o `@` sale neutralizada | US4 |
| CA-MLP-16 | Importar un `.xlsx` válido muestra la vista previa y, al confirmar, crea las filas con la fecha del Excel, a nombre de la persona indicada y con «Importó la publicación» en el historial | US4 |
| CA-MLP-17 | Volver a importar el mismo archivo no duplica nada: las filas con referencia ya registrada, y las sin referencia con la misma clave natural, figuran como «ya existe» y no se cargan | US4 |
| CA-MLP-18 | Una fila con producto inexistente o ambiguo, persona sin coincidencia, cantidad inválida o fecha futura queda como error con su motivo y no impide cargar las demás | US4 |
| CA-MLP-19 | Un archivo de más de 5 MB, más de 2000 filas o que no sea `.xlsx` se rechaza antes de enviar nada a la base | US4 |
| CA-MLP-20 | Con la empresa de la barra superior cambiada, ninguna fila, total ni opción de filtro es de la anterior (ver matriz) | todas |
| CA-MLP-23 | La importación con «Todas mis empresas» exige elegir una sola empresa y carga todo en ella | US4 |
| CA-MLP-24 | Una cuenta o un producto de otra empresa u organización enviado a la RPC se rechaza con el mismo error que «no existe»; mover una fila de empresa no es posible; una edición sin cambios no deja historial | US1 |
| CA-MLP-22 | Importar con «Cargó» de una persona inexistente, de otra organización o sin acceso a la empresa devuelve el mismo error «Persona no válida»; el historial de esas filas muestra a quien importó | US4 |
| CA-MLP-21 | Aislamiento: una persona de otra organización o sin acceso a la empresa no lee ni escribe nada y recibe el mismo error que ante un id inexistente | todas |

## Verificación por requisito

| Requisito / criterio | Prueba |
|---|---|
| RF-MLP-1…6, CA-MLP-1…7 | pgTAP `publicaciones_control_rpc.test.sql` (alta, edición, validaciones, conflicto, referencia, stock intacto) y Vitest del diálogo |
| RF-MLP-7, CA-MLP-8…10 | pgTAP `publicaciones_control_historial.test.sql` (inmutabilidad con `throws_ok` sobre `UPDATE`/`DELETE`) |
| RF-MLP-8…11, CA-MLP-9, 11…13 | pgTAP `publicaciones_control_consulta.test.sql` y Vitest de las pestañas |
| RF-MLP-12…14, CA-MLP-14…19 | pgTAP `publicaciones_control_importacion.test.sql` y Vitest (`exportarPublicacionesControl`, `importarPublicacionesControl`) |
| RF-MLP-15, 16, CA-MLP-21 | pgTAP `publicaciones_control_seguridad.test.sql` (dos organizaciones, dos empresas, `anon`, `search_path`) + `privilegios_anon_endurecidos` y `rls_en_toda_tabla` verdes |
| RF-MLP-17, CA-MLP-20 | Vitest «cambiar de empresa» con la pantalla y el diálogo abiertos |
| RF-MLP-8a | pgTAP `publicaciones_control_rpc.test.sql` (clave natural y referencia repetidas dentro de una misma tanda) y `_importacion.test.sql` (dos tandas concurrentes sobre la misma cuenta no duplican) |
| RF-MLP-18, 19, CA-MLP-24 | pgTAP `publicaciones_control_seguridad.test.sql` (T005: autorización común, FK compuestas con cuenta de otra empresa y producto de otra organización) y `_historial.test.sql` (T012: un `throws_ok` por cada columna protegida —`organizacion_id`, `empresa_id`, `cargado_por`, `fecha`, `created_at`—, edición sin cambios); el tope de 120 altas con cambios por minuto y que las ediciones sin cambios y las cuentas nuevas no cuentan van en `_rpc.test.sql` (T001) |
| CA-MLP-22, 23 | pgTAP `publicaciones_control_importacion.test.sql` y Vitest de la importación |
| RF-MLP-8b, 20 | pgTAP `publicaciones_control_seguridad.test.sql`: ninguna respuesta contiene el correo |
| Recorrido completo | E2E `apps/web/e2e/control-publicaciones.e2e.ts`: registrar, editar, ver el historial y la productividad |

## Fidelidad con el prototipo (2027-01-01)

- **RF-MLP-21** El «Código web» del producto se ve en la tabla y el diálogo, se busca y se exporta. Se cambia desde el diálogo solo con edición en Productos; si esa escritura falla, la publicación queda guardada y se avisa.
- **RF-MLP-22** «Importar Excel», «Exportar» y «+ Registrar publicación» están en las tres vistas (según permiso); el filtro Persona se mantiene entre ellas. «Exportar» baja el Registro con los filtros a la vista.
- **Alcance de datos**: sin tablas nuevas ni alteradas; se usa la columna existente `dominio.productos.codigo_web`.

| ID | Criterio | Historia |
|---|---|---|
| CA-MLP-25 | La tabla, la búsqueda y el `.xlsx` incluyen el código web; el diálogo lo muestra y solo lo escribe si cambió y hay permiso de Productos | US1, US4 |
| CA-MLP-26 | Las tres acciones están en las tres vistas y el filtro Persona no se pierde al cambiar de vista | todas |

## Matriz pantalla↔criterios

`pnpm prototipo:inventario` se corrió sobre `MLControlPublicaciones.dc.html`. El inventario no recoge lo que la maqueta genera por código; se suman a mano las pestañas y los filtros (guía).

| Ítem del prototipo | Dueño | Nota |
|---|---|---|
| Título «Control de publicaciones» y breadcrumb Canales / Mercado Libre / Control de publicaciones; entrada desde el botón «Control de publicaciones» de `MLPublicaciones` | CA-MLP-7 | Subtítulo «Quién subió o vinculó cada publicación. Carga manual.»; el texto «datos de ejemplo» de la maqueta no va. **Desvío:** la pantalla `MLPublicaciones` no existe todavía en el panel, así que la entrada es el menú Canales; el botón se agrega cuando se construya esa pantalla |
| Pestañas Registro, Historial, Productividad | CA-MLP-8…13 | Generadas por código |
| Filtros Persona, Cuenta, Período (Hoy / Últimos 7 días / Todo), Desde–hasta | CA-MLP-9, 12 | Persona y Cuenta salen de los datos reales; Período y Desde–hasta como el prototipo |
| Filtro Estado (solo en Registro) | CA-MLP-1 | |
| Buscador «Buscar producto, código web o publicación» | RF-MLP-8, CA-MLP-25 | También encuentra por SKU |
| Tabla Registro: Fecha, Producto, Código web, Acción, Cuenta, Cant., Suma stock, Estado, Cargó, Editar | CA-MLP-1…2, 25 | La referencia se ve bajo el producto, como el prototipo; cuenta y estado como chips; **adiciones declaradas**: miniatura chica con zoom (`MiniaturaProducto`, regla del repo) y SKU |
| Tabla Historial: Cuándo, Persona, Qué hizo, Publicación | CA-MLP-8 | |
| Tabla Productividad: Persona, Cargadas, Subidas, Vinculadas, Pendientes de publicar, Unidades, Comparación | CA-MLP-11…13 | |
| Botón «+ Registrar publicación» y diálogo (Producto, Código web, Cantidad, N.º o enlace; Acción, Cuenta, ¿Suma stock?, Estado; «La fecha y quién carga se guardan solos.»; «Cancelar», «Guardar») | CA-MLP-1…5, 25 | Título «Registrar publicación» / «Editar publicación»; «Otra cuenta» y el selector de tienda son adiciones declaradas |
| Botón «Editar» por fila | CA-MLP-2, 5 | |
| Botón «Exportar» | CA-MLP-14, 15 | |
| Botón «Importar Excel» | CA-MLP-16…19, 23 | Con vista previa antes de cargar (texto del prototipo); la plantilla es **adición declarada** |
| Aviso de guardado | CA-MLP-1 | Patrón compartido de notificaciones |
| Estados de lista (cargando, vacío, error con reintentar, fin de lista), «Cargar más» accesible | CA-MLP-9 | Carga infinita (regla del repo), sin paginación; el total sigue visible. **Excepción declarada:** la Productividad es un agregado de una fila por persona (no una lista de registros), se ve completa y no usa carga infinita; su tamaño lo acota la cantidad de personas |
| **Empresa activa** | CA-MLP-20, RF-MLP-17 | Cada cuenta y publicación es de **una empresa**. Con una empresa activa, listados, historial, productividad, filtros de cuenta y persona, y la importación/exportación se acotan a ella. Con «Todas mis empresas» se suma la columna «Empresa» (adición declarada: el prototipo no dibuja empresa; se usa `FiltroEmpresa`, no `Chip` ni `Select` propios) y el diálogo exige elegir la empresa con `SelectorEmpresas` de selección única (el componente compartido ya admite selección única con `unica`: no hace falta extenderlo). La importación exige la misma elección. Al cambiar la empresa se invalidan y recargan **todas** las consultas (Registro, Historial, Productividad, conteo, opciones de Persona y Cuenta), se reencuadra la carga por tandas, se descartan filtros de Persona/Cuenta que ya no existen y **el diálogo y la vista previa de importación se cierran con aviso**: nada se guarda en la empresa anterior. |

No se absorbe en otra pantalla: ninguna existente administra publicaciones de Mercado Libre. **Ayuda y manual**: entrada de ayuda de la pantalla y mapeo en `manualPorDestino.ts`, y capturas del manual (`pnpm docs:capturas`).

## Flujos

1. **Registrar**: Registro → «+ Registrar publicación» → elegir producto, completar → Guardar → `guardar_publicacion_control` crea fila e historial → el listado se recarga arriba.
2. **Importar**: «Importar Excel» → elegir archivo → lectura local y `validar_importacion_control` → vista previa → «Cargar N filas» → `importar_publicaciones_control` por tandas → resumen (cargadas, ya existían, con error).

## Riesgos y desvíos declarados

- **El Excel real no se conoce** (S6): el formato de importación es propio; un cambio de mapeo no toca el modelo.
- **Sin «Publicada» no se mide lo publicado** (S2): se entrega lo del prototipo y se pregunta.
- **Prototipo sin aprobación expresa**: si cambia, se ajusta la UI, no el modelo.
- **Contradicción prototipo/requisitos**: ninguna; las diferencias (columna Empresa, miniatura, SKU, plantilla) están listadas arriba y se anotan en el PR de implementación.
- **Migraciones aditivas**; reversión: `drop` de las tres tablas y las RPC en una migración posterior, exportando antes los datos.

## Fuera de alcance

Integración con Mercado Libre (sincronizar, leer cuentas, publicar), modificar el stock con «Suma stock», anular o borrar registros, estado «Publicada», pantalla de cuentas, metas o ranking de productividad, notificaciones y reportes en Superset.
