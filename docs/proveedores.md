---
owner: tecnico
sources:
  - specs/20261018-170000-empresas-accesibles-y-filtro
  - specs/20261018-190000-proveedores-y-productos
  - apps/web/src/components/proveedores/ProveedorFormDialog.tsx
  - apps/web/src/lib/cuit.ts
  - apps/web/src/pages/proveedores/list.tsx
  - apps/web/src/pages/proveedores/show.tsx
  - supabase/migrations/20261018190001_proveedores_tabla.sql
  - supabase/migrations/20261018190100_proveedores_rpc.sql
  - supabase/migrations/20270508000000_registro_de_envios_de_correo_a_proveedores.sql
  - supabase/migrations/20270512000000_proveedores_condiciones_compra.sql
  - supabase/migrations/20270512000100_productos_proveedores.sql
  - apps/web/src/lib/condicionesCompra.ts
  - apps/web/src/lib/productosProveedores.ts
  - apps/web/src/components/proveedores/CondicionesDeCompra.tsx
  - apps/web/src/components/productos/ProveedoresDelProducto.tsx
  - supabase/functions/enviar-correo-proveedor/handler.ts
  - supabase/functions/enviar-correo-proveedor/index.ts
---

# Proveedores

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [versión técnica](tecnico/proveedores.md) · [guía de uso](producto/proveedores.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Épica MSF-205 (spec `specs/20261018-190000-proveedores-y-productos/`). Cubre el alta y edición con CUIT
(F-PRV-01, MSF-336), el listado y la búsqueda (F-PRV-02, MSF-351) y la relación con los productos (F-PRV-03,
MSF-367). Permisos: `docs/permisos-por-rol.md`; eventos: `docs/actividad.md`; catálogo: `docs/catalogo.md`.

## Fuera de alcance (seguimientos)

El prototipo muestra y esta épica **no** entrega: condiciones de compra, «Compra para», «Enviar correo a proveedor»,
importar/exportar proveedores, N.º correlativo, Último ingreso y Costo en la ficha (MSF-219/MSF-179), código de
barras y varios proveedores por producto. Entregados después como seguimientos: «Compra para» (MSF-524), el
importador (F-MIG-02), el N.º correlativo (MSF-527), «Exportar» (MSF-526), las condiciones de compra (MSF-523) y varios proveedores por producto (MSF-530), descritos más abajo. «Desactivar» reemplaza a «Eliminar» del prototipo. Cada punto tiene su
seguimiento en el tracker (T029): condiciones de compra MSF-523, «Compra para» MSF-524, «Enviar correo» MSF-525,
importar/exportar MSF-526, N.º correlativo MSF-527, Último ingreso y Costo MSF-528, código de barras MSF-529 y
varios proveedores por producto MSF-530.

## Varios contactos por proveedor (F-PRV-08, MSF-449)

- **Tabla** `dominio.proveedores_contactos` (esquema `dominio`: es parte de la entidad de negocio «proveedor»): `nombre`
  obligatorio, `rol`, `correo`, `telefono`, `principal`. RLS por organización y `nivel_seccion('proveedores')`
  (`lectura`/`edicion` leen); **sin grants de escritura ni `DELETE`** directos; `anon` sin acceso. FK compuesta
  `(proveedor_id, organizacion_id)`.
- **Un solo principal por proveedor**, garantizado por el índice único parcial `proveedores_contactos_un_principal_idx`.
- **RPC** (`security definer`, `revoke … from public, anon`, `grant … to authenticated`):
  `listar_contactos_proveedor(p_proveedor_id)` (lectura/edición), `agregar_contacto_proveedor(...)` y
  `marcar_contacto_principal(p_contacto_id)` (edición). Ambas escrituras bloquean la fila del proveedor (`for update`):
  dos altas simultáneas como principal se serializan y queda una sola. Marcar un principal desmarca al anterior y
  **copia nombre, correo y teléfono** a `persona_contacto`, `correo` y `telefono` de la ficha, en la misma transacción
  (esa copia también deja el evento `proveedor.editado` del disparador existente).
- **Ficha**: sección «Contactos» (`ListaContactos`) con «Agregar contacto» y «Marcar como principal», ocultas sin
  edición. En «Editar proveedor», con principal, «Persona de contacto», «Correo» y «Teléfono» son de solo lectura con la
  leyenda «Se toma del contacto principal»; sin principal se editan como antes.
- **Actividad**: `proveedor.contacto_agregado` y `proveedor.contacto_principal_cambiado` (ver `docs/actividad.md`).
- **Reversión** (migración posterior, exportando antes los datos): `drop` de las tres RPC, de
  `private.aplicar_contacto_principal`, de `private.registrar_actividad_contacto_proveedor` y de la tabla.
- Pruebas: pgTAP `proveedores_contactos` (CA-PRV-08-1, concurrencia, RLS, grants, `anon`) y Vitest `ListaContactos` /
  `ProveedorFormDialog`.

## Revisión de seguridad de cierre (T028)

Revisión de `20261018190000`–`190700`: esquemas verificados (`proveedores` y `productos` en `dominio`; `proveedores_basico`
y las RPC en `public`); RLS por organización y `nivel_seccion('proveedores')` en select/insert/update, sin `DELETE`;
grants por columna sin `organizacion_id`; RPC `security invoker` con `revoke … from public, anon` y `grant … to
authenticated`; disparadores `security definer` con `search_path = ''` y sin `execute` para clientes; la vista
`proveedores_basico` (única no-invoker) filtra por organización y nivel y no expone CUIT ni contacto.
Diferencias con el prototipo: Desactivar en vez de Eliminar y lo listado arriba. Cambio de contrato de las RPC de
producto (SC-007): ver «Relación con los productos».
Validación final: las pruebas pgTAP (RLS, grants, `search_path` de los disparadores) y `pnpm test` corren en el CI de
las historias F-PRV-01/02/03; en esta historia (solo documentación) se corrieron `pnpm lint`, `pnpm docs:check` y
`pnpm matriz:check`, verdes.

## Modelo

- Tabla `dominio.proveedores` (Principio VII: entidad de negocio del producto → esquema `dominio`).
  Columnas: `razon_social`, `cuit`, `persona_contacto`, `correo`, `telefono`, `direccion`, `observaciones`,
  `activo`, `creado_en`, `updated_at`. El proveedor pertenece a la **organización** (la sección es compartida
  entre empresas).
- Migraciones: `20261018190001_proveedores_tabla.sql` (tabla, CUIT, RLS, grants),
  `20261018190100_proveedores_rpc.sql` (RPC) y `20261018190200_proveedores_actividad.sql` (actividad).

## CUIT

La base lo normaliza y valida con el disparador `private.normalizar_proveedor` (no solo el formulario):
acepta guiones, puntos y espacios, se guarda **solo con dígitos**, exige 11 dígitos con dígito verificador
módulo 11 (resto 1 = inválido) y es **único por organización, también entre desactivados**
(`unique (organizacion_id, cuit)`). En pantalla se muestra `XX-XXXXXXXX-X`. El espejo del frontend es
`apps/web/src/lib/cuit.ts`; ambos comparten vectores (`cuit.test.ts` y `supabase/tests/database/proveedores.test.sql`).

## Permisos

Sección `proveedores` de la matriz de roles: **Administrador** y **Administración** editan; con `lectura` se ve
la ficha sin acciones; el resto (Depósito, Operador, Mostrador, Consulta) tiene `ninguno` y la base no les
entrega filas (CUIT ni contacto). Sin política ni grant `DELETE`: **se desactiva, no se borra**. `anon` no
tiene privilegios. El llamador no fija `organizacion_id` (sale de la sesión), `creado_en` ni `updated_at`.

## RPC (`security invoker`, rige RLS)

| RPC | Qué hace |
|-----|----------|
| `public.crear_proveedor(...)` | Alta; exige `edicion`; devuelve el proveedor. |
| `public.actualizar_proveedor(p_id, p_actualizado_en, ...)` | Edición con **bloqueo optimista** por `updated_at`: si cambió, se rechaza como conflicto de edición y no se pisa nada (código en [errores de negocio](errores-negocio-postgrest.md)). |
| `public.cambiar_estado_proveedor(p_id, p_activo)` | Desactiva/reactiva; idempotente. |
| `public.guardar_empresas_de_proveedor(p_proveedor_id, p_empresa_ids)` | «Compra para» (MSF-524): reemplaza atómicamente las tiendas del proveedor; `security definer`, exige `edicion` en Proveedores, valida proveedor y tiendas de la organización, normaliza repetidos y devuelve cuántas quedaron. `anon` sin ejecución. |
| `public.exportar_proveedores(p_texto, p_estado, p_empresa_id, p_despues_de, p_limite)` | Exportación del listado por lotes (MSF-526): `security definer`, exige la acción `exportar` en Proveedores (`private.puede_accion`), acota a la organización de la sesión, mismos filtros que el listado, keyset `(lower(razon_social), id)`, lote máximo de 1000 y tope de 50000 filas por exportación (`54000`); un cursor inexistente o ajeno da `PT412` (antes «conflicto de edición»). Cada llamada con filas registra `proveedores.exportados`. `anon` sin ejecución. |
| `public.listar_proveedores(p_busqueda, p_estado, p_pagina, p_tamano, p_empresa_id)` | Listado paginado (F-PRV-02), con el `numero` de cada proveedor: razón social parcial sin mayúsculas ni tildes, o CUIT con/sin guiones (solo si el texto es numérico); `p_estado` = `activos` (por defecto) / `inactivos` / `todos`; orden por razón social e `id`; 25 por página, tope 200; devuelve `empresas` (jsonb `[{id, nombre}]`, «Compra para») y `total_filas`; `p_empresa_id` (opcional) deja los proveedores que compran para esa tienda **y los que no tienen ninguna tienda asignada** (transversales; se muestran en el filtro de cualquier tienda de la organización). Sin `lectura`/`edicion` la RLS no entrega filas. Índices GIN `pg_trgm` en `dominio`. |

Errores que reconoce la app: `23505` (CUIT repetido), `42501` (sin permiso), `22023` (dato inválido), el conflicto de edición y «no existe»
(el proveedor no existe o es de otra organización); los códigos de esos dos están en [errores de negocio](errores-negocio-postgrest.md).

## Pantallas

- Listado `/proveedores` (`apps/web/src/pages/proveedores/list.tsx`, hook `useListarProveedores`): tabla
  N.º, Razón social, CUIT (con guiones), Correo y Teléfono; buscador «Buscar por razón social o CUIT» (con espera
  de 300 ms, búsqueda en el servidor); filtro Estado (Activos / Inactivos / Todos; los inactivos llevan la
  etiqueta «Inactivo»); filtro Tienda que **sigue la empresa activa** de la barra superior
  (`useFiltroPorEmpresaActiva`, US5 de `specs/20261018-170000-empresas-accesibles-y-filtro/`): arranca en ella,
  la acompaña al cambiarla y permite fijar otra tienda o «Todas» sin tocar la activa persistida; al filtrar
  por una tienda también se muestran los proveedores **sin «Compra para»** (transversales, con «—» en la
  columna), para que un alta sin tiendas no desaparezca del listado; paginación de
  25 conservando búsqueda y estado; **Nuevo proveedor** (solo con
  `edicion`) y **Ver ficha**; estados «Sin resultados», vacío inicial, carga y error con «Reintentar»;
  tarjetas en pantallas angostas. Entrada de menú **Proveedores** (icono camión) junto a Clientes, visible con
  `lectura` o `edicion`; la ruta directa sin permiso lleva a «Acceso restringido».
- Ficha `/proveedores/show/:id` (`apps/web/src/pages/proveedores/show.tsx`): datos, estado,
  **Editar** y **Desactivar/Reactivar** con confirmación; acciones ocultas sin `edicion`. El botón «Proveedores» vuelve al listado.
- Diálogo Nuevo/Editar (`apps/web/src/components/proveedores/ProveedorFormDialog.tsx`), reutilizado por el
  listado de F-PRV-02 para «Nuevo proveedor».
- El prototipo muestra «Eliminar proveedor»: el documento manda y se implementa **Desactivar/Reactivar**.
  Condiciones de compra quedan fuera de alcance (ver la matriz de la spec).

## «Compra para» (MSF-524, seguimiento de MSF-205)

Dato **informativo**: las tiendas (empresas) para las que se le compra a un proveedor. No restringe el ingreso de
mercadería (si algún día debe hacerlo, es otra historia en MSF-219).

- Tabla `dominio.proveedores_empresas (proveedor_id, empresa_id, organizacion_id)`, PK compuesta, esquema `dominio`
  (Principio VII: es una relación del negocio). RLS de lectura por organización y sección `proveedores`; sin grants
  de escritura: solo escribe `guardar_empresas_de_proveedor`. Un disparador valida que proveedor y tienda sean de la
  misma organización. Los proveedores existentes quedan sin tiendas marcadas; un alta nueva también (hay que elegir).
- Diálogo Nuevo/Editar: casillas «Compra para» (una por tienda), con el mismo patrón de
  `SelectorEmpresas` que «Disponible en» de Cuentas de cobro. Se guardan después del proveedor; si fallan, el aviso
  dice que el proveedor sí se guardó y ofrece «Reintentar»: el reintento **vuelve a guardar el formulario
  completo** sobre el mismo proveedor —no lo duplica— con lo que la persona editó después del fallo, y usando el
  `updated_at` que devolvió el guardado anterior (si no, el reintento chocaría con el bloqueo optimista). Si no se
  tocan las tiendas, no se llama a la RPC. (MSF-698)
- Listado: columna «Compra para» (chips) y filtro «Tienda» (servidor, `p_empresa_id`). Ficha: dato «Compra para».
- Reversión (migración posterior): ver el encabezado de `20261019120000_proveedores_empresas.sql`.

## Enviar correo a proveedor (MSF-525)

- Botón **Enviar correo** en la ficha y en cada fila del listado (solo con `edicion` en Proveedores y si el
  proveedor tiene correo) que abre `EnviarCorreoProveedorDialog` (`Para` solo lectura, `Asunto`, `Mensaje`;
  asunto hasta 200 y mensaje hasta 5000 caracteres) y confirma con «Correo enviado al proveedor».
- Edge Function `supabase/functions/enviar-correo-proveedor`: exige sesión, nivel `edicion` en `proveedores`
  (`permisos_actuales()`) y lee el proveedor con la sesión de quien llama (RLS acota a su organización). El
  destinatario **no viaja desde el navegador**: es siempre `dominio.proveedores.correo`. Aun así el asunto y el
  mensaje son libres y el correo lo edita cualquier usuario con `edicion`, por lo que la función **no es un relay
  cerrado** y se acota así: valida que el proveedor esté activo y que el correo sea una única dirección válida;
  limita a **20 envíos por hora y usuario** (`CORREO_PROVEEDOR_LIMITE_HORA`, de 1 a 1000) con un cupo **persistente y
  atómico** en la base (`public.consumir_cupo_ia` del lote 90 con la funcionalidad `correo-proveedor`: no se reinicia al
  reciclarse la instancia ni se esquiva repartiendo pedidos entre instancias); si se supera responde **429** con
  `Retry-After` y, si el cupo no se puede verificar, **503** sin enviar. El cupo se consume solo con un pedido
  válido y antes de enviar (un fallo de SMTP no lo devuelve). Cada envío, exitoso o fallido, queda registrado en
  `private.correo_proveedor_envios` (usuario, proveedor, fecha y resultado `enviado`/`fallido`; **sin asunto, cuerpo ni
  dirección**) por `public.registrar_envio_correo_proveedor` (solo `service_role`). El registro es de mejor esfuerzo: si
  falla, el correo igual sale y el fallo se anota en el log sin detalle. Envía por el SMTP de `_shared/correo.ts`
  (`SMTP_*` solo en la función). Los datos del proveedor se leen con la sesión de quien llama; la clave de servicio se
  usa únicamente para esas dos RPC. Pruebas: `pnpm test:edge:enviar-correo-proveedor` y pgTAP
  `lote91_registro_envios_correo_proveedor.test.sql`.
- Migración `20270508000000_registro_de_envios_de_correo_a_proveedores.sql` (aplicarla **antes** que la función; su
  encabezado trae la reversión). Sin pantalla para consultar el historial (lo lee soporte con `service_role`), sin
  purga ni retención automática y sin tope por organización (el tope es por usuario): ver pendientes en
  `funciones-edge-endurecimiento.md`. Fuera de alcance: remitente por organización.

## Relación con los productos (F-PRV-03, MSF-367)

- `dominio.productos` gana `proveedor_id` (FK compuesta `(proveedor_id, organizacion_id)`, `on delete restrict`) y
  `codigo_proveedor` (hasta 80); no hay código sin proveedor, y quitar el proveedor borra el código. Un proveedor
  **nuevo** asignado debe estar activo; si se desactiva después, la asignación se conserva
  (`20261018190400_productos_proveedor.sql`).
- Vista `public.proveedores_basico` (`id`, `razon_social`, `activo`) para el selector: **no es `security_invoker`
  a propósito** (el Operador no lee la tabla) y filtra por organización y nivel; no expone CUIT ni contacto
  (`20261018190500_proveedores_basico.sql`).
- **Cambio de contrato** (`20261018190600_productos_proveedor_rpc.sql`): `crear_producto` y `actualizar_producto`
  reciben `p_proveedor_id` y `p_codigo_proveedor` opcionales al final. `actualizar_producto` suma `p_cambiar_proveedor`
  (default `false`): sin él, el proveedor y el código **no cambian** (los llamadores con la firma anterior no pierden
  datos); con `true` se reemplazan (nulo = sin proveedor) y el formulario lo envía siempre. El cambio avanza `updated_at` y
  deja `producto.editado`. Contrato para MSF-219 y reposición: `productos.proveedor_id` / `codigo_proveedor`.
- `public.productos_de_proveedor(p_proveedor_id, p_pagina, p_tamano)` (`20261018190700_…`): exige `proveedores` y
  `productos`; orden por nombre, tope 100, `total_filas`. La ficha lo muestra en la sección **Productos**
  (`ProductosDelProveedor.tsx`), con carga y error aislados; «Ver producto» abre la edición del producto.
- **Costo en la ficha** (MSF-528, `20261019120000_productos_de_proveedor_costo.sql`): la RPC suma `moneda` y `costo`
  (de `dominio.producto_costos`); `costo` es `null` sin Rentabilidad en lectura/edición o sin costo cargado. La columna
  **Costo** (moneda del producto, `—` si es null) solo se muestra con Rentabilidad. Cambia el `returns table`: drop +
  create; reversión = drop y recrear la versión de `20261018190700`. **Último ingreso** sigue fuera: depende de
  MSF-219 (no existe tabla de ingresos); se agregará a esta RPC con ese ingreso.
- Reversión: restaurar las RPC de `20261017120200`/`20261017120400`, luego `drop function productos_de_proveedor`,
  `drop view proveedores_basico` y quitar las dos columnas (migración posterior, exportando antes los datos).

## Importación desde el panel actual (F-MIG-02, MSF-313)

El listado suma «Importar» (solo Administrador) que abre el asistente de migración
(`/migracion/importar/proveedores`). `dominio.proveedores.id_externo` guarda el identificador del
panel actual (nullable, único por organización) y concilia la carga: reimportar actualiza, no duplica.
Los vínculos con productos se cargan con `/migracion/importar/vinculos_proveedor_producto`.
Detalle y reglas en [migracion-datos.md](migracion-datos.md).

## N.º correlativo (MSF-527)

`dominio.proveedores.numero` es un entero por organización (1, 2, 3…), único (`proveedores_org_numero_uq`). Lo asigna el
disparador `proveedores_asignar_numero` al insertar, con un lock advisory por organización: dos altas simultáneas no
repiten número y también rige para las altas sin sesión (importador, migración). No se edita (`authenticated` no tiene
grant de la columna) y, como no se borran proveedores, un número no se reutiliza. Los proveedores que ya existían al
aplicar la migración se numeraron una sola vez, por organización, en orden de alta (`creado_en`) y, ante empate, por `id`.
El listado lo muestra en la columna «N.º».

## Exportar (MSF-526)

El listado suma «Exportar» (componente `ExportarProveedores`) para quien tiene la acción `exportar` en Proveedores
(`usePuedeAccion('proveedores', 'exportar')`; la base lo vuelve a exigir). Descarga un `.xlsx` con todo lo que coincide con la
búsqueda, el estado y la tienda del listado (no solo lo cargado), con las columnas N.º, Razón social, CUIT, Compra para,
Correo, Teléfono y Estado; las celdas que empiezan con `= + - @` se neutralizan como en la exportación de clientes. Se pide por
lotes a `exportar_proveedores` con confirmación, progreso y cancelación.

## Condiciones de compra (MSF-523, seguimiento de MSF-205)

La ficha del proveedor suma la sección **Condiciones de compra**: plazo de pago (días, 0 = contado, hasta 365), mínimo de compra,
moneda (ARS o USD) y notas (hasta 1000 caracteres). Todo es opcional; el mínimo exige moneda. **Sin historial** (decisión de producto): se
guarda el valor vigente.

- **Tabla** `dominio.proveedores_condiciones_compra` (`20270512000000_proveedores_condiciones_compra.sql`): una fila por proveedor (clave
  `proveedor_id`, FK compuesta con la organización). RLS por organización y `nivel_seccion('proveedores')` (lectura o edición leen);
  escritura solo por RPC; sin `DELETE` directo; `anon` sin acceso. No se agregan columnas a `dominio.proveedores`: no se tocan sus
  lecturas, exportaciones ni grants por columna.
- **RPC** `obtener_condiciones_compra_proveedor(p_proveedor_id)` (cero filas si todavía no hay) y
  `guardar_condiciones_compra_proveedor(p_proveedor_id, p_plazo_pago_dias, p_minimo_compra, p_moneda, p_notas, p_actualizado)`: la segunda
  exige edición en Proveedores y controla la concurrencia por `updated_at` (la persona manda el que vio al abrir; si cambió, error de
  conflicto). Repetir lo mismo no escribe. Códigos de error: ver [Errores de negocio de las RPC](errores-negocio-postgrest.md).
- **Pantalla**: `CondicionesDeCompra.tsx` (se carga aparte del resto de la ficha), diálogo «Editar condiciones de compra» solo con edición
  en Proveedores.
- Reversión: ver el comentario de la migración (drop de las dos funciones y de la tabla, exportando antes los datos).

## Varios proveedores por producto (MSF-530, seguimiento de MSF-205)

Un producto puede tener **varios proveedores con uno principal**; cada vínculo guarda su **código del proveedor** y su **costo**. Las tres
decisiones que el análisis dejaba abiertas (detalle en `.specify/bugs/msf-530/fix.md`):

1. **Principal opcional**: a lo sumo uno marcado por producto (índice único parcial). Quitar el principal no promueve a otro.
2. **Atributos por vínculo: código y costo.** El plazo de pago es del proveedor (MSF-523), no del producto.
3. **Sin rediseño del prototipo**: el selector «Proveedor» y el código del formulario siguen siendo el principal; el resto se administra en
   la sección **Proveedores del producto** de la edición (`ProveedoresDelProducto.tsx`), fuera de la matriz del prototipo.

- **Tabla** `dominio.productos_proveedores` (`20270512000100_productos_proveedores.sql`): `producto_id`, `proveedor_id`, `codigo_proveedor`,
  `costo`, `principal`; único por producto y proveedor; FK compuestas por organización. RLS por organización y sección `productos`;
  `authenticated` **no** lee la columna `costo` (se lee solo por `listar_proveedores_de_producto`, que la entrega a quien ve Rentabilidad);
  escritura solo por RPC. Rellena desde `productos.proveedor_id` (el proveedor existente queda principal, con su costo actual).
- **Compatibilidad**: `productos.proveedor_id` y `codigo_proveedor` pasan a ser el **espejo del principal** (reportes, exportaciones y las
  firmas de `crear_producto`/`actualizar_producto` no cambian). Lo que entra por esas columnas se refleja en la tabla con la semántica de
  siempre: elegir otro proveedor **reemplaza** al principal anterior y vaciarlo quita el principal; para conservar al anterior como
  secundario se usa «Marcar como principal».
- **Costo efectivo del producto = el del principal**, con sincronía simétrica en alta, cambio y borrado y en los dos sentidos (marca de
  sesión `catalogo.sincronizando_proveedores` contra bucles): el costo del vínculo principal se copia a `producto_costos` (vaciarlo vacía
  el del producto) y un cambio o borrado del costo del producto llega al vínculo principal. Un vínculo sin costo que pasa a principal
  **hereda** el costo vigente del producto. Cambiar el costo efectivo por esta vía exige **edición en Rentabilidad**, igual que la edición
  directa: sin ese permiso, marcar como principal (o elegir por el campo «Proveedor») un proveedor cuyo costo difiere del del producto se
  rechaza con un error de estado (`PT409`) y no cambia nada. Orden de bloqueo fijo: producto, su costo y sus vínculos.
- **Camino viejo**: elegir otro proveedor por el campo «Proveedor» **reemplaza al principal anterior borrando su vínculo, con su código y
  su costo**; quitar el proveedor quita el principal. **Sin edición en Rentabilidad no se borra**: el principal anterior queda como
  secundario (no se pierde su costo). Si la misma llamada de `actualizar_producto` trae un costo nuevo y un proveedor cuyo vínculo tiene
  otro costo, se rechaza (`22023`, `details = 'costo_y_proveedor'`) en vez de elegir uno en silencio. Los bloqueos de las RPC son
  `for no key update` (no chocan con el `key share` de las claves foráneas).
- **RPC**: `listar_proveedores_de_producto`, `asignar_proveedor_producto` (agrega o actualiza código y costo; `p_principal` lo marca),
  `quitar_proveedor_producto`, `marcar_proveedor_principal`. Exigen edición en Productos (el costo, edición en Rentabilidad). Un proveedor
  desactivado no se asigna nuevo ni se marca principal. `productos_de_proveedor` lista ahora todos los productos donde el proveedor figura
  (principal o no) con el costo del vínculo y pasó a `security definer` (valida permisos y organización adentro).
- Las dos tablas entran a la exportación total (`20270512000600_exportacion_total_lote93.sql`).
- Reversión: ver el comentario de la migración (no se borran las columnas viejas).

## Actividad

`proveedor.creado|editado|desactivado|reactivado` en `public.registro_actividad` (ver `docs/actividad.md`).
`proveedores.exportados` registra cada exportación (primer lote: total y filtros, sin el texto buscado; lotes siguientes: su continuación).

## Reversión

Migraciones aditivas. Para volver atrás, en una migración **posterior** (no en el mismo PR; exportar antes los
datos): quitar los disparadores de actividad y `proveedores_normalizar`, las tres RPC, `public.exportar_proveedores`, `public.listar_proveedores` y sus dos índices (`proveedores_razon_social_trgm_idx`, `proveedores_cuit_trgm_idx`), las funciones
`private.registrar_actividad_proveedor*`, `private.normalizar_proveedor` y `private.cuit_valido`, el disparador `proveedores_asignar_numero` con su índice y la columna `numero`, y la tabla
`dominio.proveedores`. El encabezado de cada migración lista los pasos exactos.

## Listados con carga infinita

El listado de proveedores y la sección «Productos» de la ficha cargan por tandas (25 y 10) al llegar al final del scroll, con «Cargar más» como alternativa por teclado; no hay paginación numerada. Siguen pidiendo «la página N» a `listar_proveedores` y `productos_de_proveedor`; el contador total, la búsqueda y los filtros se conservan y cambiarlos (o guardar un proveedor nuevo) vuelve a la primera tanda. En «Productos» cada fila muestra la imagen principal como miniatura con zoom al pasar el mouse. Ver [`listados.md`](./listados.md).
