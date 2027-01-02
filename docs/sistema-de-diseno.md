---
owner: tecnico
sources:
  - specs/20261012-130000-sistema-de-diseno
  - specs/20261017-150000-paridad-visual-prototipo
  - specs/20261017-193000-paridad-pantallas
  - apps/web/src/tema/tokens.ts
  - apps/web/src/tema/temaPanel.ts
  - apps/web/src/tema/temaTienda.ts
  - apps/web/src/tema/ProveedorTemaTienda.tsx
  - apps/web/src/components/navegacion/destinosPanel.ts
  - apps/web/src/components/navegacion/SelectorEmpresa.tsx
  - apps/web/src/components/navegacion/TituloPanel.tsx
  - scripts/verificar-estilos-sueltos.mjs
  - scripts/verificar-ui-empresas.mjs
  - .github/workflows/validate.yml
---

# Sistema de diseño — catálogo de componentes base (MSF-117)

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [guía de uso](producto/sistema-de-diseno.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Épica **MSF-117** (historias DS-01..DS-04 = MSF-420, MSF-426, MSF-431, MSF-435). Versión de producto: [Sistema de diseño](producto/sistema-de-diseno.md).

Spec: `specs/20261012-130000-sistema-de-diseno/` (DS-02, FR-004/005/008) y
`specs/20261017-150000-paridad-visual-prototipo/` (paridad visual con el
prototipo `.dc.html`).
Los valores viven en `apps/web/src/tema/tokens.ts` y se aplican con
`apps/web/src/tema/temaPanel.ts` (extiende el tema MUI/Refine). Las pantallas
no repiten colores, radios ni alturas: usan el componente base o el tema.

## Inventario (T006)

| Prototipo | Componente en el código | Origen |
|---|---|---|
| Botones | `Button` de MUI | Tema (`MuiButton`) |
| Campos | `TextField` de MUI | Tema (`MuiTextField`, `MuiOutlinedInput`) |
| Tarjetas | `TarjetaBase`, `ContenedorSeccion` | `components/base`, `components/pagina` |
| Etiquetas de estado | `EtiquetaEstado` | `components/base` |
| Casilla / switch / alertas / snackbar / menú / tabs / barra / avatar | `Checkbox`, `Switch`, `Alert`, `SnackbarContent`, `Menu`/`MenuItem`, `Tabs`/`Tab`, `LinearProgress`, `Avatar` de MUI | Tema (`MuiCheckbox`, `MuiSwitch`, `MuiAlert`, `MuiSnackbarContent`, `MuiMenu`, `MuiMenuItem`, `MuiTabs`, `MuiTab`, `MuiLinearProgress`, `MuiAvatar`) |
| Miniatura de producto | `MiniaturaProducto` | `components/base` |
| Tablas / listas | `Table*` de MUI | Tema (`MuiTableCell`) |
| Tabla→tarjetas adaptable | `ContenidoAdaptable` | `components/pagina` |
| Estados de página | `EstadoCargaPagina`, `EstadoVacio`, `EstadoExito`, `EstadoError` | `components/estados` |
| Encabezado de página | `EncabezadoPagina` | `components/pagina` |
| Filtro de empresa/tienda | `FiltroEmpresa` | `components/pagina` |
| Selección múltiple de empresas | `SelectorEmpresas` | `components/base` |
| Shell (sider/encabezado/cuenta/empresa) | `SiderPanel`, `EncabezadoPanel`, `MenuCuenta`, `SelectorEmpresa` | `components/navegacion` |

**Navegación:** `SECCIONES_PANEL` (`components/navegacion/destinosPanel.ts`) es la única fuente. El sider
agrupa, en este orden, **Inicio**, **Catálogo**, **Stock**, **Ventas**, **Servicio técnico**, **Contactos**
(Clientes, Correo masivo, Newsletter, Proveedores), **Canales** (Consultas, Contactos, Empresas, Opiniones),
**Análisis**, **Reportes**, **Administración** (Mi organización, Cotización del dólar, Actividad, Usuarios, Roles y
permisos, entre otros) y **Plataforma** (superadmin). Cada destino declara su audiencia y la sección de la
matriz de permisos que lo habilita. **Ejecuciones**, **Analítica** (ver y administrar), **Chat IA**,
**Documentos**, **Conexiones** y **Conexiones OAuth** no se ofrecen en el menú (decisión de producto del
2026-10-21), pero sus rutas, páginas y permisos siguen existiendo en `App.tsx`. Para volver a mostrarlas,
restaurar sus destinos en la sección que corresponda.

**Regla de shell (2026-10-21):** un guard o provider del layout **no debe
desmontar el sider/encabezado durante una revalidación en segundo plano**. Se
conserva el último contexto/permisos y solo se bloquea la **carga inicial**
(sin datos). El acordeón deriva la sección abierta de la ruta actual, así un
remonte del layout no vuelve a Contactos ni hace “desaparecer” la sección que
la persona está usando. Aplica a `SiderPanel`, `ContextoPanelProvider`,
`PermisosPanelProvider` y a los guards que envuelven rutas; los estados de
carga de una pantalla van dentro del contenido, nunca reemplazan el shell.

## Variantes y estados

| Componente | Variantes | Estados cubiertos | Cuándo usarlo |
|---|---|---|---|
| Botón | `contained` (primario), `outlined` (secundario), `color="error"` (peligro); tamaños small 32 px, medium 38 px, large 46 px; esquinas 9 px (8 px el chico) | normal, hover (`#1E3FB8`), foco, deshabilitado, cargando (`loading`/`disabled` + texto) | Toda acción; una sola acción primaria por vista |
| Campo (`TextField`) | tamaño `small` por defecto | normal, hover, foco (borde azul), error (`error` + `helperText`), deshabilitado | Todo ingreso de datos |
| `TarjetaBase` | con o sin título | normal | Agrupar contenido relacionado |
| `EtiquetaEstado` | `neutral`, `primario`, `exito`, `aviso`, `error`, `info`, `contorno` (`.chip.o`) | normal | Mostrar el estado de un registro |
| Casilla / switch | `.cb` (18 px, radio 5, borde `checkBorde`, activo `checkActivo`); `.sw` (40×22, apagado `switchApagado`) | normal, hover, foco, deshabilitado | Selección múltiple / activar-ajustar |
| Alertas | `.al` con tonos `info`/`aviso`/`error`/`exito` (fondo/texto/ícono por tono) | los cuatro | Avisos en el flujo |
| Snackbar / menú / tabs / barra | snackbar oscuro radio 10; menú borde `bordeSuave` radio 10, ítem radio 7 seleccionado `fila.destacada`; tab 14/600 con borde inferior; barra 6/3 | normal, activo/seleccionado | Feedback, navegación secundaria y progreso |
| `MiniaturaProducto` | con imagen / marcador decorativo | normal | Listado de productos |
| `ContenidoAdaptable` | variantes de fila `negativa` (`.neg`) y `destacada` (`.hi`); última fila sin borde | normal | Tabla en `sm+`, tarjetas en `xs` |
| Tabla | encabezado sobre `fondoAlterno`, bordes `bordeSuave` | normal, vacío (usar `EstadoVacio`), cargando (`EstadoCargaPagina`) | Listados de datos |
| Estados de página | carga, vacío, éxito, error (con `reintentar`) | los cuatro | Todo recurso que carga datos |

## Reglas de uso

1. Usar el componente base o el tema; no escribir colores, radios ni alturas sueltos en pantallas.
2. No copiar HTML ni CSS del prototipo: reproducir lo que muestra con estos componentes.
3. Todo listado o recurso asincrónico cubre cargando, vacío y error con los estados de página.
4. Una diferencia con el prototipo se anota en la descripción del PR, no se resuelve con valores sueltos.
5. Si falta un componente, se agrega en `components/base/` con tokens y tests antes de usarlo.
6. Toda elección de empresa/tienda reutiliza `FiltroEmpresa` (filtro de pantalla) o
   `SelectorEmpresas` (selección múltiple en formularios y diálogos); no se duplica con
   `Chip`, `Select` o listas propias.

## Decisiones (DS-02)

- Los colores semánticos `exito`, `aviso` e `info` son tokens nuevos (`#2E7D32`, `#9A5B00`, `#0277BD`): el prototipo solo fija los de DS-01; se tomaron los más cercanos sin inventar identidad. `aviso` se oscureció de `#B26A00` a `#9A5B00` para cumplir contraste AA (≥4.5:1) con texto blanco en `EtiquetaEstado`.
- `components/estados` y `components/pagina` conservan API y tests; se alinean vía el tema (`MuiAlert`, `MuiCard`).
- Tablas: se personaliza vía tema, sin componente propio, para no duplicar `Table` de MUI.
- Prueba de alineación con el prototipo (rama `feat/diseno-alineado-prototipo`): botones con peso 600 y
  chicos de 32 px (`tokens.forma.altoBotonChico`), etiquetas chicas de 24 px, filtros como píldoras
  oscuras al seleccionar y encabezado de tabla transparente en mayúsculas de 12 px. Al aceptarse, el
  valor chico pasó a los tokens (`altoBotonChico: 32`, `radioBotonChico: 8`) y la tabla de variantes de
  arriba quedó actualizada.

## Paridad con el prototipo (`paridad-visual-prototipo`)

La escala del prototipo (`.t1`/`.t2`/`.t3`/`.kpi`/`.b`/`.bl`/`.s`/`.xs`) se
expone como variantes propias de tipografía (`variant="t1"`, etc.), no
remapeando `h1..h6`, para no cambiar el significado de las variantes estándar.

- **Tonos de etiqueta** (`.chip.n/.p/.ok/.w/.e/.i/.o`): fondos/textos en
  `tokens.color.etiqueta`; `EtiquetaEstado` es una píldora de 24 px.
- **Formas/dimensiones**: alturas de botón, casilla, switch, MINIATURA, sider
  (232 px) y encabezado (60 px) en `tokens.forma`; el sider oscuro se aplica
  solo a los drawers anclados a la izquierda (el chat flotante usa la derecha).
- **Alertas**: los cuatro tonos en `tokens.color.alerta` vía `MuiAlert`.
- **Filas de tabla**: `ContenidoAdaptable.varianteFila` pinta `.neg`/`.hi` y la
  última fila pierde el borde inferior.
- **Ancho de las tablas** (MSF-1144, RF-UI-ANCHO-1 a 3): a 1280 px o más ninguna pantalla del panel se desplaza en
  horizontal, y no se quita ninguna columna, dato, pestaña ni acción. Lo resuelven tres palancas, por este orden: el aire
  de las celdas del tema (`MuiTableCell`: 10 px a los lados y encabezados que bajan de renglón, sin `nowrap`), juntar o
  bajar de renglón lo que sigue ancho (las acciones de una fila van en un `Stack` con `flexWrap="wrap"` y `useFlexGap`;
  un texto largo sin espacios, como un correo o una ruta de categoría, lleva `overflowWrap: 'anywhere'`; las pestañas de
  Stock bajan de renglón en vez de esconderse) y, para las tablas de muchas columnas, `compacta` de `ContenidoAdaptable`
  (6 px a los lados). La flecha de un encabezado que no ordena no ocupa lugar: se insinúa al pasar el mouse y en la
  última columna va a la izquierda del texto. La prueba `apps/web/e2e/ancho-pantallas.e2e.ts` mide 22 pantallas a 1280 y
  1440 px (contenedores con desplazamiento horizontal y la página); con `E2E_ANCHO_DEMO=1` lo hace con el dataset de
  demostración, en solo lectura (ver `docs/e2e-app.md`).

### Guardián de valores sueltos (FR-015/FR-016)

`pnpm estilos:check` (`scripts/verificar-estilos-sueltos.mjs`) recorre
`apps/web/src/**` y falla si:

- `apps/web/src/pages/**` usa colores hex/rgba/hsl o `borderRadius`/`height`/
  `minHeight`/`fontSize` con valores literales;
- CUALQUIER archivo de `apps/web/src` (pages, components, lib, tema…) escribe
  `width|height|minWidth|minHeight|maxWidth|maxHeight: 1`. En `sx` de MUI un `1`
  suelto es 100 % del contenedor, no 1 px (un texto «solo para lectores» así
  ensanchaba la página a 320 px). Para ese texto usá `SOLO_LECTORES`
  (`components/base/solo-lectores.ts`) o `'1px'`. Esta regla NO admite el
  comentario de supresión y solo exime la definición del helper y los tests. Corre en el gate liviano de
`.github/workflows/validate.yml` (job `application`) junto a `docs:check` y
`lint`.

Para las reglas de color y dimensión (las de `pages/`) quedan exentos
(allow-list) por ser los dueños de los valores:

- `apps/web/src/tema/**` (tokens y tema),
- `apps/web/src/components/base/**` y `apps/web/src/components/pagina/**`,
- los tests (`*.test.*`, `*.spec.*`) y las declaraciones (`.d.ts`).

Una línea puede acogerse a la excepción con el comentario
`estilos-sueltos: ok: <motivo>` cuando el valor no es del sistema de diseño
(p. ej. una medida de un tercero). No aplica a la regla de `width|height: 1`.

## Paridad de pantallas (`paridad-pantallas`)

Cierra la brecha entre la capa de lenguaje visual (arriba) y el layout de cada
pantalla. Comportamiento, rutas, permisos y datos no cambian; lo que manda es el
prototipo `design/pantallas/*.dc.html`.

- **Encabezado de pantalla** (`EncabezadoPagina`): título `.t1` (`h1`),
  descripción `.bl` y acciones a la derecha; pestañas opcionales debajo
  (`.tabs`). Es composición: no conoce datos ni permisos.
- **Barra de herramientas** (`BarraHerramientas`): la fila del listado con la
  búsqueda, las píldoras de filtro y el contador de resultados, más un texto de
  ayuda opcional. Recibe todo armado.
- **Píldoras de filtro** (`.chip.btn`): `MuiToggleButtonGroup` agrega separación
  y borde propio a cada píldora (no es un control segmentado); al seleccionar
  quedan oscuras (`MuiToggleButton`).
- **Filtro de empresa/tienda** (`FiltroEmpresa`): todas las pantallas usan el
  mismo control —etiqueta «Tienda», «Todas las tiendas» y una píldora por
  empresa—, como Cuentas de cobro. No se usa `Chip`, `Select` ni un
  `Autocomplete` para este filtro.
- **Selección múltiple de empresas** (`SelectorEmpresas`): formularios y
  diálogos usan casillas con el nombre de cada empresa, como «Disponible en» de
  Cuentas de cobro. Un `Switch` se reserva para activar/ajustar un registro, no
  para elegir empresas.
- **Guardián:** `pnpm ui:empresas:check` (CI) falla si una pantalla vuelve a
  usar `Chip`, `Select` o `Autocomplete` para elegir empresas; su test es
  `pnpm test:ui:empresas`.
- **Ingreso**: layout de dos paneles del prototipo (panel de marca oscuro a la
  izquierda, oculto en pantallas angostas, y formulario a la derecha). El error
  de credenciales sigue anunciándose por la notificación de Refine, sin un
  `Alert` propio (decisión con test propio).

Aplicado en los listados de Clientes, Productos, Empresas, Usuarios, Roles y
Actividad, y en la ficha de perfil.

- **Diálogos**: velo oscuro `tokens.color.backdrop`, esquinas de 14 px
  (`forma.radioModal`), sombra alta, título `.t2` y paddings del modal; el botón
  «Cerrar» (X) sale de `TituloDialogo`.
- **Pantallas de acceso**: `MarcoAcceso` + `PanelMarca` reproducen el panel de
  marca oscuro del prototipo en Login, Definir contraseña y Recuperar acceso.
- **Marca del panel**: la barra lateral muestra «GC · Gestión comercial»
  (`TituloPanel`) y el título de la app queda como el prototipo.
- **Pestañas** (`.tabs`/`.tab`): `PestanasPagina` enlaza rutas hermanas ya
  existentes (Usuarios ↔ Roles y permisos), como los `<a href>` del diseño.

### Fuera de alcance (features con otro dueño)

No se muestran controles del prototipo que no tengan dueño de datos: correo
masivo, importar, etiquetas, ranking por facturación, cuenta web, tiendas por
cliente, filtro por tienda, stock, categorías, «Visible en», precio/costo/margen
en el listado de productos, selección múltiple con acciones masivas y
exportación masiva (Mercado Libre, newsletter, destacado).

## Estructura del panel (DS-03)

Encabezado (`EncabezadoPanel`), sider (`SiderPanel`), menú de cuenta
(`MenuCuenta`) y `SelectorEmpresa` usan tokens y tema; permisos y destinos no
cambian (`apps/web/src/components/navegacion/`, T013–T017).

- **Selector de empresa**: en `/empresas/edit/:id` lista las empresas de la
  organización (las filtra RLS), marca la de la ruta y al elegir otra navega a
  la misma sección con su id. Fuera de esas pantallas queda la etiqueta de la
  organización, sin cambio. Hoy solo existe la sección «General»
  (`SelectorEmpresa.tsx`).

## Tema por empresa para tiendas públicas (DS-04)

Mecanismo en `apps/web/src/tema/temaTienda.ts` y `ProveedorTemaTienda.tsx`
(T018–T021); aislado del tema del panel.

- **Contrato** `IdentidadTienda`: `tipografiaTitulos`, `tipografiaTexto`,
  `colorPrimario`, `colorTexto`, `colorFondo` y, opcionales, `colorPrimarioOscuro`, `colorAcento`, `colorBarra`,
  `estiloHeroe` (`oscuro` o `claro`) y `titulosMayusculas`.
- `crearTemaTienda(identidad?)` devuelve un tema MUI claro. Cada campo
  ausente o inválido (color que no sea hex de 3/6 dígitos; tipografía fuera de
  letras/números/espacio/`_`/`-`, máx. 60) cae a `IDENTIDAD_TIENDA_POR_DEFECTO`
  (neutro, distinto del panel), para que una tienda sin configurar no se rompa
  y un valor malicioso no inyecte estilos.
- `ProveedorTemaTienda` es un `ThemeProvider` anidado: solo afecta a su
  subárbol y no altera el tema de `App.tsx`.
- `IDENTIDADES_EJEMPLO` (`mundoJc`: Barlow Condensed/Barlow; `sanJavucho`)
  sirven solo para validar el mecanismo. Los colores de Mundo JC y todos los de
  San Javucho son de ejemplo, no confirmados con el prototipo (T020).

**Fuera de alcance / pendiente:**

- La configuración de la identidad por empresa (Empresa · Identidad visual) y su lectura son de otra épica
  ([Tienda online: dominio, identidad y vidriera](producto/tienda-dominio-e-identidad.md)). El proveedor ya está
  montado: en el layout de la tienda pública (`pages/tienda-publica/layout/IdentidadTiendaContexto.tsx`), en la
  pantalla «Volvemos pronto» (`VolvemosPronto.tsx`) y en la vista previa del panel (`pages/empresas/tienda/VistaPreviaTienda.tsx`).
- Cómo se comparten los tokens si el front público es otro repo: sin definir.
- Modo oscuro: `temaPanelOscuro` existe y hoy solo se aplica al tablero de Inicio (`pages/inicio/ModoOscuroInicio.tsx`); el resto del panel sigue leyendo tokens claros. El atajo ⌘K y el branding por organización: no incluidos (la búsqueda de productos de la barra superior sí existe).

## Importes, fechas y textos compartidos (lote 34)

- **Importes** (`apps/web/src/lib/formatoImporte.ts`): `formatearImporte` es el único formateador de pesos del panel. Entero sin decimales («$ 64.200»), con centavos siempre dos decimales («$ 64.200,50», nunca «$ 64.200,5»), punto de miles también en cuatro dígitos (el `Intl` `es-AR` no agrupa «1500») y «—» si no es un número. Opciones: `centavos: 'siempre'` (comprobantes, gastos), `simbolo` (`US$`) y `menos` (`antes`/`despues`). Los formateadores de `precios`, `promociones`, `formatoHistorial`, `formatoRanking`, `gastos`, `serviceTecnico`, `tiendaCuentaDatos` y `listasPrecios` delegan en él; un formateador nuevo se agrega a este archivo.
- **Fechas de calendario** (`periodosRanking.fechaDeMarca`): una marca `timestamptz` llega en UTC; cortarle los diez primeros caracteres corre un día después de las 21:00 de Buenos Aires. Cobros, pagos, contrarreembolsos y envíos en moto usan `fechaDeMarca`.
- **Chat IA**: el botón flotante solo lo ve quien puede escribir (`puede_escribir`); la base revalida en `ejecutar_accion_chat_ia`. Si el envío falla, el texto vuelve al campo; «Confirmar» se deshabilita mientras corre.
- **Rutas solo para administradores**: `/historial/importar` y `/stock/motivos` usan `RequiereAdministrador` (la autorización real es la RLS/RPC). `/empresas` y `/empresas/edit/:id` exigen la sección `empresas`.
- **Documento base**: `apps/web/index.html` declara `lang="es"`, título «Gestión comercial» y meta description; el panel de marca del ingreso no nombra tiendas ni la plantilla.
- **Textos que no prometen lo que no hacen (MSF-612)**: el campo «Dominio» de la ficha de empresa muestra el dominio vigente real y enlaza a «Dominio y publicación»; «Visible en» de Categorías aclara que la tienda pública se elige en «Catálogo visible»; las filas de «Empresas que lo venden» ya no muestran un «Precio: —» que nunca se completaba (el precio propio se carga al editar el producto).
- **Un solo selector de empresa en la ficha (MSF-640)**: en `/empresas/edit/:id` el encabezado muestra solo el selector de la ruta; no suma el de la empresa activa.
- **Errores de carga (MSF-686)**: `IaList` avisa con «Reintentar» en lugar de verse vacía; `useReportesAsignados` no queda «cargando» si la consulta cae; `vencimientoSesion` tolera `localStorage` bloqueado.
- **Productos (MSF-611)**: «Stock bajo» funciona en el listado (columna `estado_stock` de la vista, solo con acceso a Stock); «Sin vincular a ML» se quitó también del prototipo `Productos` (Mercado Libre fuera de alcance). Precio y Margen ya muestran datos reales y «Cotización →» está habilitado donde existe la pantalla.
- **MSF-609**: se mantiene el criterio actual: envío y responsables se ocultan hasta factura viva y Documentos explica por qué no se imprime; no se dibujan acciones deshabilitadas que el prototipo no tiene.
- **MSF-616**: «Interés por WhatsApp» tiene su botón en Consultas y su diálogo lee las consultas de origen WhatsApp (lote 38). El contador de Consultas del menú sigue a la empresa activa de la barra superior; el «Nuevas (n)» de la bandeja sigue su filtro y la pantalla lo aclara cuando difieren (decisión delegada del lote 105 en `decisiones-2026-11-17.md`).
- **MSF-619**: la fila «Nueva empresa / Crear» del listado se mantiene (la pide el requisito FR-006 de alta de empresas y la dibuja el prototipo `Stores`); el menú Ventas sigue la sección `ventas` y no se arma por rol (decisión delegada del lote 105).
- **Auditoría de `.slice(0, 10)` y fechas (lote 34)**: se distingue una **fecha de calendario** (columna `date`: `fecha` de comprobantes, `ingreso_en` de reparaciones, `fecha`/`valido_hasta` que llegan de RPC de la tienda; se corta o se parte sin pasar por `Date`, es correcto) de una **marca de tiempo** (`timestamptz`: cobros, pagos, contrarreembolsos, envíos en moto; siempre con `fechaDeMarca`, con un test por pantalla que usa una marca de las 23:30 de Argentina). Los nombres de archivo de exportación usan `hoyEnOrganizacion`. `new Date(x).toLocaleDateString(...)` sin zona (perfil, invitaciones, cotización, opiniones) muestra el día en la zona del navegador, que es lo esperado para una marca propia de la persona. `lib/actividad.ts` `restarDias` trabaja en UTC sobre fechas de calendario.
- **Importes (continuación)**: los formateadores `Intl.NumberFormat` de importes con dos decimales fijos (precios masivos, catálogo de la tienda, productos relacionados, detalle de Actividad, costos de proveedor, dólar) se migraron a `formatearNumeroImporte` para agrupar miles de cuatro dígitos.

> Desde el lote 125 (MSF-349) el menú **Ventas** suma la entrada «Cierre de caja» (`/ventas/cierre-caja`, visible con la sección `ventas`); no cambia el resto de las rutas ni del menú. Detalle en [Cierre de caja (técnico)](tecnico/ventas-cierre-caja.md).
