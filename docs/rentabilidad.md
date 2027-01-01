---
owner: datos
sources:
  - specs/20261023-170000-rentabilidad-margen
  - specs/20261024-130000-rentabilidad-comparativos-e-historia
  - specs/20270201-100000-rentabilidad-real-y-reportes-de-ventas
  - infra/superset/dashboards/rentabilidad
  - apps/web/src/pages/rentabilidad
  - supabase/tests/database/analitica_margen_cotizacion_vigente.test.sql
  - supabase/tests/database/rentabilidad_aislamiento.test.sql
  - supabase/tests/database/rentabilidad_comparativo.test.sql
  - supabase/tests/database/rentabilidad_comparativo_aislamiento.test.sql
  - supabase/tests/database/rentabilidad_consolidado.test.sql
  - supabase/tests/database/rentabilidad_historia.test.sql
  - supabase/tests/database/rentabilidad_historia_aislamiento.test.sql
  - supabase/tests/database/rentabilidad_margen.test.sql
  - supabase/tests/database/rentabilidad_permisos.test.sql
  - supabase/tests/database/rentabilidad_por_producto.test.sql
  - supabase/tests/database/rentabilidad_superficie.test.sql
  - supabase/tests/database/rentabilidad_ventas_real.test.sql
  - supabase/tests/database/rentabilidad_ventas_real_aislamiento.test.sql
  - supabase/tests/database/margen_costos_fijos_paridad.test.sql
---

# Rentabilidad (margen por producto y canal)

> **Guía de referencia de ingeniería.** Existe una versión reorganizada: [versión técnica](tecnico/rentabilidad.md) · [guía de uso](producto/rentabilidad.md). Esta página conserva el detalle de contratos, RPC, migraciones y decisiones que las otras versiones pueden no repetir; ante una diferencia, verificá contra el código y la spec.

Épica MSF-120 · spec `rentabilidad-margen` (`specs/20261023-170000-rentabilidad-margen/spec.md`) ·
historias F-REN-01 (MSF-204), F-REN-02 (MSF-221) y F-REN-03 (MSF-242) · cierre MSF-553.
Alcance de entrega: `refine`, `supabase` y `superset` (sin `kestra` ni `workers`: el cálculo es SQL y
el tablero lo sirve Superset). Todos los supuestos de negocio están **a confirmar con el cliente**.

## Qué hace

La pantalla `/rentabilidad` (menú «Análisis») muestra, para cada producto y cada tienda, cuánto se gana
sobre el precio sin IVA. Tiene estas pestañas: **Resumen** (tarjetas por empresa y Consolidado, aviso de
productos en riesgo, «Cómo se calcula»), **Por producto** (tabla con filtros) y **Comparativo** (ruta
`/rentabilidad/comparativo`, F-REN-06: el margen del mismo producto lado a lado en cada empresa, con la
diferencia en pp y mejor/peor; solo productos con margen en 2 o más empresas, sin depender de la empresa
activa de la barra superior; sin `lectura` en `rentabilidad` o ante un 403 del token muestra el acceso restringido; en pantallas angostas la tabla se desplaza dentro de su propio recuadro y cada celda de «Margen % por empresa» se lee «Empresa: valor»)
e **Historia** (ruta `/rentabilidad/historia`, F-REN-07: se elige un producto y se ve cómo evolucionó su margen en
cada empresa, con la cotización del dólar más cercana a cada fecha y el costo vigente ese día; mismos estados y
acceso que Comparativo), **Ventas reales** (ruta `/rentabilidad/ventas-reales`, F-REN-09: margen de lo efectivamente
vendido en un período, ver «Ventas reales» más abajo) y **Costos adicionales**. La pestaña «Por publicación
de ML» no existe todavía: se oculta hasta que la organización tenga Mercado Libre activo.

Las tarjetas y la tabla son tableros de Superset embebidos; las pestañas, el aviso, el diálogo del umbral,
el acceso restringido y el error con reintento son de Refine (`apps/web/src/pages/rentabilidad/`).

## Fórmula

```text
precio_neto = precio de la tienda sin IVA (private.precio_neto_empresa)
costo       = costo del producto en pesos (private.a_pesos_producto: dólar del proveedor o, si no tiene, el General vigente)
comision    = 0                       (las tiendas no cobran en línea)
margen      = precio_neto − costo − comision
margen_pct  = margen / precio_neto
estado      = negativo  si margen_pct < 0
              bajo      si margen_pct < umbral
              ok        en otro caso
```

- Se calcula **al leer** (vistas), no se guarda ningún importe: cambia el costo, la cotización o la regla de
  precio y el margen cambia solo.
- **Sin fila** si falta el costo, el precio neto no es positivo o falta la cotización en un producto en USD (no se inventa). Un producto en pesos sin cotizaciones cargadas conserva su historia.
- Solo productos y empresas activos.

## Rendimiento de las vistas

`analitica.margen_producto_canal` calcula el margen con joins (no con una llamada a funciones por fila) y no guarda
importes. Con ~4.600 filas producto × tienda responde en ~70 ms y el consolidado en ~130 ms; la versión con funciones por
fila tardaba segundos y `rentabilidad_conteo_margen()` superaba el `statement_timeout` de 8 s del rol `authenticated`
(la pantalla respondía 500). La regla de cálculo es la misma de `private.precio_neto_empresa`, `private.a_pesos` y
`analitica.costos_adicionales_de`: si cambia alguna, hay que cambiar la vista (migración `20270205100000`).
Las vistas de `analitica` no llaman a funciones de `private`: el permiso de ejecutar una función se comprueba contra quien
consulta (el rol de solo lectura de Superset), no contra el dueño de la vista, y ese rol no puede ejecutarlas. La regla de precio
de la tienda está escrita dentro de `margen_producto_canal` y de `margen_historico_producto_canal` (migraciones
`20270205100000` y `20270205100001`).

## Gráficos del Resumen

Además de las tarjetas por empresa y el consolidado, el tablero «Rentabilidad · Resumen» muestra cuatro gráficos de Superset sobre
`analitica.margen_producto_canal` (se versionan en `infra/superset/dashboards/rentabilidad/`):

- **Margen % por tienda** (barras): margen ponderado de cada tienda, un color por tienda.
- **Productos por estado de margen** (dona): OK en verde, Bajo en ámbar y Negativo en rojo (colores fijados con `label_colors`
  del tablero, los mismos de la tabla «Por producto»).
- **Top 10 productos por margen ($ por unidad)** (barras horizontales).
- **10 productos con peor margen %** (barras horizontales): el eje se acota en -100 % para que un valor extremo no aplaste el resto.

Los colores salen de la paleta `supersetColors` de Superset; los estados usan la paleta del proyecto (`#2E7D32`, `#B36B00`, `#C62828`).

## Umbral de margen bajo

- Por organización, en `dominio.rentabilidad_config` (fracción: `0,10` = 10 %). Sin fila rige **10 %**.
- Lo cambia **solo quien tiene `edicion` en `rentabilidad`** (hoy el Administrador) desde el diálogo
  «Umbral de margen bajo» del Resumen: `guardar_umbral_margen_bajo` valida `0 < umbral ≤ 1` con hasta 2
  decimales en %, usa bloqueo optimista por `updated_at` (`PT412`, antes `40001`, si otra persona lo cambió) y deja el evento
  `rentabilidad.umbral_actualizado` en Actividad.
- Al guardar se recargan el tablero y el aviso.

## Ponderación del consolidado

Una unidad de cada producto: **Σ márgenes ÷ Σ precios netos** sobre las filas producto × tienda. «Productos
con margen calculado» cuenta productos **distintos**; un producto con margen negativo en una tienda cuenta
como negativo aunque en otra sea bajo. Ponderar por stock o ventas reales queda fuera de esta épica
(MSF-192 lo retoma).

## Contrato `analitica.*`

Esquema `analitica`: **solo vistas** (sin tablas) y dos funciones de apoyo `security definer`. Cada vista
expone `organizacion_id`: es la columna por la que el guest token filtra (`rls`). Contrato completo en
`contracts/analitica-margen.md` (`specs/20261023-170000-rentabilidad-margen/contracts/analitica-margen.md`).

| Objeto | Qué es | Consumidores |
| --- | --- | --- |
| `analitica.margen_producto_canal` | una fila por producto y tienda (`precio_neto`, `costo`, `comision`, `margen`, `margen_pct`, `estado`) | tablero «Por producto»; MSF-156, MSF-127, MSF-128, MSF-192, MSF-265 |
| `analitica.rentabilidad_resumen_empresa` | una fila por empresa con margen | tarjetas del Resumen |
| `analitica.rentabilidad_consolidado` | una fila por organización (ponderado, conteos, umbral) | tarjeta Consolidado |
| `public.leer_umbral_margen_bajo()` / `guardar_umbral_margen_bajo(...)` | RPC `security invoker` | diálogo del umbral |
| `public.rentabilidad_conteo_margen()` | RPC `security definer` con control de sección y organización adentro | aviso y estado vacío |

## Historia: costo y dólar de cada fecha (F-REN-07, MSF-280)

Decisión de Nicolás (AGE-1102, 24/10): la historia del costo **no** se reconstruye desde Actividad (que sigue
registrando «Cambió el costo de X» sin importes); tiene su propia tabla, `dominio.producto_costos_historial`
(append-only: `id`, `organizacion_id`, `producto_id`, `costo`, `vigente_desde`). La alimenta un disparador
`security definer` sobre `dominio.producto_costos` en cada alta o cambio **real** de costo (catálogo, proveedores
e ingreso de mercadería por igual; guardar el mismo costo no agrega fila) y una siembra inicial con el costo
vigente al lanzar. **Antes de esa fecha no hay costo registrado, así que no hay margen histórico** (no se inventa).

| Objeto | Qué es |
| --- | --- |
| `analitica.costo_en_fecha(producto, organización, fecha)` | último costo con `vigente_desde ≤ fecha`; `null` si no hay |
| `analitica.cotizacion_cercana(organización, fecha)` | carga de `dominio.cotizaciones` más cercana en el tiempo; a igual distancia, la anterior; `null` si no hay |
| `analitica.cotizacion_cercana(organización, fecha, empresa)` | (MSF-352) lo mismo entre las cargas APLICADAS (`recalculo_aplicado`) generales y las de esa empresa; la usa la historia por empresa. Los cambios de alcance no son un punto de la historia |
| `analitica.cotizacion_para(organización, empresa)` | (MSF-352) cotización aplicada que usa la tienda para esa empresa según el alcance; la usa el margen actual y su alerta `margen_negativo` |
| `analitica.margen_historico_producto_canal` | una fila por producto × empresa × fecha (cambios de costo y cargas de cotización): `cotizacion`, `precio_neto`, `costo`, `margen`, `margen_pct` |

El precio es el neto de la tienda **vigente hoy** en su moneda (no se reconstruyen precios de lista históricos),
convertido —igual que el costo— con la cotización más cercana a cada fecha: un producto en ARS no se mueve con el
dólar (solo con un cambio de costo); uno en USD sí. Sin costo registrado hasta la fecha, sin neto positivo o sin
ninguna cotización (solo en productos en USD), esa fecha no tiene fila. Los importes del historial solo los ve quien tiene `rentabilidad`
(la tabla tiene RLS por organización y sección; las vistas y funciones son solo del rol `superset_analitica`).
Contrato: `contracts/analitica-comparativos-historia.md` (`specs/20261024-130000-rentabilidad-comparativos-e-historia/contracts/analitica-comparativos-historia.md`).
Reversión (migración posterior): `drop view analitica.margen_historico_producto_canal;`, las dos funciones,
`drop trigger producto_costos_historial on dominio.producto_costos;`, `drop function private.registrar_costo_historial();`
y `drop table dominio.producto_costos_historial;` (exportar antes), más borrar la fila de `reportes`.

## Esquemas (Principio VII)

| Objeto | Esquema | Por qué |
| --- | --- | --- |
| `rentabilidad_config` | `dominio` | regla de negocio de la organización |
| vistas y funciones de apoyo | `analitica` | contrato de lectura para Superset y otras épicas, sin tablas |
| RPC | `public` | superficie de ejecución, no almacena datos |
| `reportes.seccion` | `public` | plataforma (catálogo de reportes) |
| `producto_costos_historial` | `dominio` | dato de negocio del producto (historia del costo); RLS por organización y `rentabilidad` |
| `comprobantes_venta_lineas.costo_unitario` / `.cotizacion` | `dominio` | dato de la venta (qué costaba y con qué dólar); misma tabla y RLS de `ventas`, columnas ocultas a quien no tiene `rentabilidad` |
| `analitica.rentabilidad_ventas_real` | `analitica` | vista de lectura para Superset, sin tablas |

## Permisos

| Rol | Sección `rentabilidad` | Ve la pantalla y el token | Edita el umbral |
| --- | --- | --- | --- |
| Administrador | edición | sí | sí |
| Administración | lectura | sí | no (el botón no existe) |
| Operador, Consulta, Mostrador y demás | ninguno | `AccesoRestringido`, sin pedir token | no |

- La ruta exige `lectura` y **no se oculta solo en el menú**; ante un 403 del token se muestra lo mismo.
- `emitir-acceso-reporte` solo emite token si el reporte tiene `reportes.seccion` y la persona tiene esa
  sección (`resolver_organizacion_reporte` devuelve `null` si no → 403 sin token). La cláusula `rls` del
  token es siempre `organizacion_id = '<org>'`.
- La pantalla **no depende de la empresa activa** de la barra superior: compara todas las empresas de la
  organización (Principio VIII, no aplica; ver la matriz de la spec).

## Seguridad de la superficie (revisión de cierre, T031)

Revisada contra RLS, grants, `anon`, esquema `analitica`, rol de Superset, token por sección y esquema de
cada objeto. Guardas en pgTAP: `rentabilidad_superficie.test.sql` (invariantes), más
`rentabilidad_permisos`, `rentabilidad_aislamiento`, `rentabilidad_margen`, `rentabilidad_consolidado`,
`rentabilidad_por_producto` y `rls_en_toda_tabla`.

- **`dominio.rentabilidad_config`**: RLS por organización y por sección; sin `DELETE`; `anon` sin privilegios;
  `authenticated` solo `select` y escritura por columna.
- **`analitica`**: `revoke all` a `public`, `anon` y `authenticated`; solo el rol `superset_analitica` (sin login
  por defecto, sin superusuario, sin escritura) usa el esquema y lee las vistas.
- **Funciones `security definer`**: todas con `set search_path = ''`; las de `analitica` solo las ejecuta el rol
  de Superset; `rentabilidad_conteo_margen` valida sección y organización antes de leer.
- **Hallazgos aceptados** (sin cambio de código; la mitigación es la guarda pgTAP):
  - Las vistas corren con los permisos de su dueño, así que **no rige RLS dentro de Superset**: el aislamiento
    entre organizaciones depende de la cláusula `rls` del guest token. Por eso la guarda exige `organizacion_id`
    en toda vista de `analitica` y SC-003 prueba dos organizaciones.
  - `alter default privileges … grant select on tables to superset_analitica` hace que una vista futura de
    `analitica` quede legible por Superset: toda vista nueva debe exponer `organizacion_id` (la guarda lo verifica).
  - `analitica.neto_empresa` y `analitica.a_pesos` aceptan ids de cualquier organización; solo las ejecuta el
    rol de Superset, con el mismo alcance que las vistas.

### Revisión de cierre de MSF-127 (T022, FR-016)

Superficie nueva: `analitica.margen_comparativo_producto`, `analitica.margen_historico_producto_canal`,
`analitica.costo_en_fecha`, `analitica.cotizacion_cercana`, `dominio.producto_costos_historial` y el disparador
`private.registrar_costo_historial`. Revisada en las migraciones `20270111100000`–`20270111110100`:

- **Vistas y funciones de `analitica`**: `revoke all`/`revoke execute` a `public`, `anon` y `authenticated`; solo
  `superset_analitica` (select / execute). Las dos funciones son `security definer` con `search_path = ''`.
- **`dominio.producto_costos_historial`** (esquema `dominio`, dato de negocio; Principio VII): RLS por organización y
  nivel `lectura`/`edicion` en `rentabilidad`; sin políticas de escritura; `anon` sin privilegios; solo escribe el
  disparador (`security definer`, `search_path = ''`, sin ejecución para nadie más).
- **Secreto de costos**: los importes del historial no salen por Actividad ni por vistas legibles por `authenticated`;
  los RPC de costo no cambiaron de firma.
- **Token por sección**: los dos tableros se registran con `seccion = 'rentabilidad'`; sin ella no hay token (403).
- **Guardas**: `rentabilidad_superficie` (toda vista de `analitica` expone `organizacion_id`), `rentabilidad_comparativo*`,
  `rentabilidad_historia*` y `rls_en_toda_tabla`. Sin hallazgos nuevos ni cambios de código.

## Importación de tableros

Los tableros viven como YAML en `infra/superset/dashboards/rentabilidad/` (nunca solo en la UI).

```bash
pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/rentabilidad --entorno staging|production
```

Empaqueta, importa en Superset y registra los reportes en `public.reportes` (con `seccion = 'rentabilidad'`)
desde `reportes.json`, de forma idempotente. Variables (solo en `.env`/secrets, nunca en Git):
`SUPERSET_ANALITICA_DB_HOST`, `SUPERSET_ANALITICA_DB_PASSWORD`, y para el registro `SUPABASE_URL`,
`SUPABASE_SERVICE_ROLE_KEY` (solo server-side) y `SUPERSET_REPORTE_CREADO_POR`. El rol `superset_analitica` lo
crea la migración `20261130100300` como `nologin`: el operador le asigna login y contraseña por entorno.
Detalle del tablero «Por producto» y sus límites en [`operar-superset.md`](./operar-superset.md).

### «El tablero de Rentabilidad todavía no está disponible: falta importarlo en este entorno» (MSF-625)

No depende de una configuración por organización: el catálogo `public.reportes` es de la plataforma. La pantalla muestra
ese mensaje cuando no hay una fila de `public.reportes` con el nombre del tablero (p. ej. `Rentabilidad · Comparativo`) en
ese entorno, es decir, cuando no se corrió `pnpm superset:importar-dashboards` para Rentabilidad (o el registro falló). Se
resuelve corriendo ese comando en el entorno; una organización nueva o la del dataset demo no necesita nada más. El aviso
ya nombra la causa y la acción («falta importarlo en este entorno. Pedile al administrador de la plataforma que importe los
tableros y volvé a intentar») y sale del componente compartido `EstadoTableroNoDisponible`, que usan las cinco pantallas de
Rentabilidad, «Después de costos fijos» y los tableros de Ventas e Inventario.

## Después de costos fijos (F-GAS-03, MSF-469)

Pestaña **«Después de costos fijos»** (`/rentabilidad/costos-fijos`), detrás de la bandera `margen_costos_fijos` (apagada por defecto): reparte los gastos fijos de cada tienda (módulo [Gastos](gastos.md)) en proporción a las ventas netas del mes y muestra el margen que queda. **Lo existente no cambia**: las vistas, funciones, RPC, tableros y correos de Rentabilidad devuelven exactamente lo mismo con la bandera apagada y encendida (`margen_costos_fijos_paridad.test.sql`); la medida nueva se construye sobre `analitica.margen_real_categoria` sin redefinirla. Detalle, fórmula y reversión en [Gastos](gastos.md#margen-despues-de-costos-fijos-fase-3-f-gas-03).

## Reversión

Las migraciones son aditivas; el camino de vuelta va en el encabezado de cada una y se aplica en **una
migración posterior**, nunca en el PR que las crea: quitar las tres vistas y el esquema `analitica`, las tres
RPC, `dominio.rentabilidad_config` (exportar antes los datos) y `public.reportes.seccion`, y restaurar
`resolver_organizacion_reporte` de la spec 007. Para deshacer la épica completa: `git revert -m 1` del merge.

## Pruebas

pgTAP (`supabase/tests/database/rentabilidad_*.test.sql`), Vitest (`apps/web/src/pages/rentabilidad/`,
`lib/rentabilidad`) y E2E con los tres roles (`apps/web/e2e/rentabilidad-roles.e2e.ts`, ver
[`e2e-app.md`](./e2e-app.md)).

## Preguntas abiertas (a confirmar con el cliente)

1. ¿Administración debe ver los tableros? Hoy sí (la matriz le da `lectura`; la épica decía «solo Administrador»).
2. ¿El rol Consulta ve costos? Hoy no (`ninguno`).
3. ¿Ponderar el consolidado por stock o ventas reales? Hoy una unidad de cada producto (MSF-192).
4. El Roadmap a diciembre manda «Rentabilidad y reportes avanzados» a enero; el doc del componente la deja P0
   en el Hito 4: Nicolás decide y alinea.
5. El token filtra por organización, no por las empresas acotadas de una persona (permisos por empresa).
6. Selector «Mayor/Menor margen primero» y buscador de texto libre de F-REN-03: **límite permanente de Superset**
   (decisión en **MSF-896**, antes MSF-555); hoy orden fijo por menor margen y lista con búsqueda.

## Costos adicionales del canal (F-REN-08, MSF-209)

Pestaña **Costos adicionales** (`/rentabilidad/costos`). El Administrador define, por empresa (tienda), los costos reales
de vender que el margen debe descontar. El catálogo es **libre**: cada costo tiene un nombre (único entre los activos de la
empresa), un tipo —**porcentaje sobre el neto sin IVA** (0–100) o **monto en pesos por unidad**— y un valor ≥ 0.

- **Dónde vive** (Principio VII): `dominio.costos_adicionales_canal` (regla de negocio de cada tienda) con RLS por
  organización, empresa accesible y sección `rentabilidad`. No hay políticas de escritura: se escribe solo con las RPC
  `public.guardar_costo_adicional` y `public.dar_baja_costo_adicional` (`security definer`, exigen `edicion`;
  `anon` sin ejecución). `public.listar_costos_adicionales` pide `lectura`. La baja es `activo = false`.
- **Cómo descuenta**: `analitica.margen_producto_canal` suma la columna `costos_adicionales` (por unidad) y
  `margen = neto − costo − costos_adicionales`. Sin costos activos los valores son idénticos a los de MSF-120; con ellos
  se recalculan `margen_pct`, `estado` y todo lo que lee la vista (Resumen, Por producto, Comparativo, Historia). Es un cambio
  `BREAKING` de semántica de `margen` (ver `specs/20270201-100000-rentabilidad-real-y-reportes-de-ventas/contracts/`).
- **Permisos**: botones de alta, edición y baja solo con `edicion` (Administrador); Administración (`lectura`) los ve sin
  botones; sin `lectura` la ruta muestra acceso restringido.
- **Empresa activa** (Principio VIII): la lista sigue a la empresa de la barra superior (o «Todas las tiendas»); al cambiarla
  se recarga y un diálogo abierto se cierra con aviso sin guardar. El alta con varias empresas marcadas en «Aplica a» crea
  un costo por empresa; la edición no cambia de empresa.
- **Reversión**: la tabla y las RPC son aditivas (`drop function` y `drop table` en una migración posterior, exportando
  antes los datos); la vista se restituye con su definición de `20261130100200` y se borra `analitica.costos_adicionales_de`.

## Ventas reales (F-REN-09, MSF-223)

Pestaña **Ventas reales** (`/rentabilidad/ventas-reales`). Mide cuánto se ganó con lo **efectivamente vendido** en un
período, con el precio, el costo y la cotización de cada venta, no con la lista. Es un tablero de Superset embebido
(`Rentabilidad · Ventas reales`, slug `rentabilidad-ventas-reales`, sección `rentabilidad`, rol por defecto
`administracion`): rango «Desde / Hasta», totales (vendido, costo, costos adicionales, margen, margen % y estado según el
umbral), desglose por empresa y por producto, vacío «Sin ventas en este período». Compara **todas** las empresas: no sigue
a la empresa activa de la barra superior (Principio VIII, no aplica; ver la matriz de la spec). No hay Mercado Libre.

- **Captura** (Principio VII, todo en `dominio`): `dominio.comprobantes_venta_lineas` suma `costo_unitario` (pesos por
  unidad) y `cotizacion` (dólar vigente), nulables. `public.confirmar_comprobante(uuid)` (misma firma y grants) los guarda
  en cada línea al confirmar, una sola vez: un cambio posterior de costo o de cotización no altera lo ya guardado. Un
  trigger copia el costo de la línea original a las líneas de una nota de crédito de «Devolución de productos» (la RPC
  `emitir_nota_credito` no cambia); las notas por importe no tienen líneas y no mueven el margen real.
- **Sin histórico**: las ventas confirmadas antes de esta migración **no** tienen costo guardado y quedan fuera (no se
  inventa costo); el tablero lo aclara en su nota. Una línea cuyo producto no tenía costo (o USD sin cotización) tampoco entra.
- **Secreto del costo**: el costo guardado es de la sección `rentabilidad`. Se revocó el `select` de tabla de `authenticated`
  sobre las líneas y se concedió columna por columna **sin** `costo_unitario` ni `cotizacion`; la vista no se concede a
  `anon` ni `authenticated` (solo al rol `superset_analitica`, con el `rls` del guest token por `organizacion_id`).
- **Vista** `analitica.rentabilidad_ventas_real` (empresa × producto × fecha): usa `analitica.comprobante_cuenta_como_facturado`
  y `analitica.signo_comprobante` (sin reimplementarlos: factura y nota de crédito; no borrador, anulada ni presupuesto).
  `vendido` = Σ signo × neto sin IVA; `costo` = Σ signo × cantidad × costo guardado; `costos_adicionales` = los **vigentes al
  consultar** (% sobre el neto vendido + monto por unidad vendida, `analitica.costos_adicionales_de`); `margen` = vendido −
  costo − costos adicionales; `margen_pct` = margen / vendido (nulo si el neto no es positivo). Los productos dados de baja y
  las empresas pausadas con ventas hechas **sí** cuentan.
- **Reversión** (todo aditivo; en una migración posterior, nunca en el PR que lo crea): `drop view
  analitica.rentabilidad_ventas_real`; restituir `confirmar_comprobante` con su definición de `20261204140000`;
  `drop trigger comprobantes_venta_lineas_costo_nota` y `drop function private.copiar_costo_linea_nota()`; devolver el
  `select` de tabla a `authenticated` y `drop column costo_unitario, cotizacion` (exportar antes si interesa). La pestaña se
  quita sacando la ruta y la entrada de `PESTANAS_RENTABILIDAD`.
- **Pruebas**: pgTAP `rentabilidad_ventas_real.test.sql` (captura, idempotencia, vista, notas, exclusiones, privilegios) y
  `rentabilidad_ventas_real_aislamiento.test.sql` (dos organizaciones, roles sin `rentabilidad`); Vitest `VentasReales.test.tsx`
  y `tableroVentasReales.contrato.test.ts`; `infra/superset/importar-dashboards.test.mjs` (YAML y reporte).

## Revisión de seguridad de la superficie nueva (cierre de MSF-192, FR-015)

Revisada contra las migraciones `20270202201000`–`20270202201007` y sus pruebas pgTAP:

- **Esquemas (Principio VII)**: `dominio.costos_adicionales_canal` (dominio del producto) con RLS por organización y sección
  `rentabilidad`; sin políticas de escritura (solo las RPC `security definer` con `search_path = ''`). Las vistas y funciones de
  lectura viven en `analitica`, cerrado a `anon` y `authenticated`: solo las lee `superset_analitica`.
- **`anon`**: sin privilegios en la tabla; las RPC (`listar/guardar/dar_baja_costo_adicional`, `consultas_reportes_conteo`)
  llevan `revoke ... from public, anon` y `grant ... to authenticated` explícitos.
- **Costo y margen**: solo con `rentabilidad`. `costo_unitario` y `cotizacion` quedan fuera del `select` por columna de
  `authenticated`; las RPC exigen `lectura`/`edicion` de `rentabilidad`; el token de Superset es por sección y el `rls` del
  guest token filtra por `organizacion_id` (y empresas accesibles).
- **Aislamiento**: pruebas `*_aislamiento.test.sql` con dos organizaciones y roles sin la sección; `rls_en_toda_tabla` recorre `public` + `dominio`.
- **Sin hallazgos abiertos.** Límite conocido: el 403 del guest token es de Superset y se prueba en su importador, no en pgTAP.

## Cotización del margen actual (MSF-352)

`analitica.margen_producto_canal` convierte el precio (propio en USD incluido) y el costo en USD con la **cotización aplicada de la empresa** (`analitica.cotizacion_para`), la misma que usa la tienda; antes usaba la cotización inicial y mostraba márgenes falsos (p. ej. inicial 1.000, aplicada 1.500, precio propio $ 14.000 y costo USD 10: margen real −7,14 %, no +28,6 %). La historia usa `cotizacion_cercana(org, fecha, empresa)` y no aplica el precio propio. `productos_precio_costo` y la valorización de inventario usan la cotización general (no tienen empresa). Pruebas: `analitica_margen_cotizacion_vigente.test.sql`.

Rentabilidad de productos suma la ganancia sobre el costo, el mínimo de margen y la marca «Bajo el mínimo» (columna «Ganancia s/ costo» y filtro «Mínimo de margen» en el tablero «Por producto»; vista `analitica.margen_producto_canal`). Detalle en [Protección de margen](proteccion-margen.md).
