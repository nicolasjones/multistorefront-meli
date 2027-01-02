---
owner: tecnico
sources:
  - apps/web/e2e/rentabilidad-real-reportes-roles.e2e.ts
  - apps/web/e2e/rentabilidad-roles.e2e.ts
  - apps/web/src/App.tsx
  - apps/web/src/components/ReporteEmbebido.tsx
  - apps/web/src/lib/costosAdicionales.ts
  - apps/web/src/lib/rentabilidad.ts
  - apps/web/src/pages/rentabilidad
  - infra/superset/dashboards/rentabilidad
  - infra/superset/importar-dashboards.mjs
  - infra/superset/superset_config.py
  - specs/20261023-170000-rentabilidad-margen
  - specs/20261024-130000-rentabilidad-comparativos-e-historia
  - specs/20270201-100000-rentabilidad-real-y-reportes-de-ventas
  - supabase/functions/emitir-acceso-reporte/handler.ts
  - supabase/migrations/20261022121200_precios_actividad_producto.sql
  - supabase/migrations/20261130100000_rentabilidad_umbral.sql
  - supabase/migrations/20261130100100_rentabilidad_umbral_actividad.sql
  - supabase/migrations/20261130100200_analitica_margen_producto_canal.sql
  - supabase/migrations/20261130100300_analitica_rol_superset.sql
  - supabase/migrations/20261130100400_reportes_seccion.sql
  - supabase/migrations/20261130110000_analitica_rentabilidad_resumen.sql
  - supabase/migrations/20261130110100_rentabilidad_conteo_margen.sql
  - supabase/migrations/20270111100000_analitica_margen_comparativo.sql
  - supabase/migrations/20270111100100_analitica_margen_comparativo_diferencia.sql
  - supabase/migrations/20270111110000_dominio_producto_costos_historial.sql
  - supabase/migrations/20270111110100_analitica_margen_historico.sql
  - supabase/migrations/20270202201000_costos_adicionales_canal.sql
  - supabase/migrations/20270202201001_costos_adicionales_rpc.sql
  - supabase/migrations/20270202201002_analitica_margen_costos_adicionales.sql
  - supabase/migrations/20270202201003_analitica_consultas_producto_mas_consultado.sql
  - supabase/migrations/20270202201004_analitica_ventas_periodo_canal.sql
  - supabase/migrations/20270202201005_comprobante_lineas_costo_cotizacion.sql
  - supabase/migrations/20270202201006_confirmar_comprobante_costo_cotizacion.sql
  - supabase/migrations/20270202201007_analitica_rentabilidad_ventas_real.sql
  - supabase/tests/database/costos_adicionales_aislamiento.test.sql
  - supabase/tests/database/costos_adicionales_canal.test.sql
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
---

# Rentabilidad: datos, RPC y tableros (MSF-120, MSF-127, MSF-192)

> Detalle de ingeniería ampliado (contratos, RPC, migraciones y decisiones): [guía de referencia](../rentabilidad.md).

- **MSF-120** — spec `rentabilidad-margen` · historias F-REN-01 (`0aab690`), F-REN-02 (`730d42d`) y
  F-REN-03 (`1cf16a9`).
- **MSF-127** — spec `rentabilidad-comparativos-e-historia` · historia F-REN-06 (`28f5c82c`, `ac5d548e`,
  `087ec27b`, `4bd94e07`, `af1459e2`) e historia F-REN-07 (`fb03665f`, `a7916e28`, `9e41f6e2`, `64df8502`);
  cierre MSF-569 (`ec852933`).
- **MSF-192** — spec `rentabilidad-real-y-reportes-de-ventas` · F-REN-08 (MSF-209, costos adicionales),
  F-REN-09 (MSF-223, ventas reales), F-REP-04 (MSF-236, productos más consultados) y F-REP-05 (MSF-248,
  ventas por período y canal); cierre MSF-741. Rama
  `epic/MSF-192-inicio-rentabilidad-y-reportes-rentabili`, **pendiente de merge a `main`**.

Alcance de entrega: `refine` + `supabase` + `superset`; sin `kestra` ni `workers` (el cálculo es SQL y el
tablero lo sirve Superset).

La pantalla vive en `apps/web/src/pages/rentabilidad/`; el cálculo, en vistas del esquema `analitica`
(`supabase/migrations/20261130100200_analitica_margen_producto_canal.sql` y
`20261130110000_analitica_rentabilidad_resumen.sql`, más las cuatro de MSF-127 que se detallan abajo); los
tableros, como YAML versionado en `infra/superset/dashboards/rentabilidad/`.

## Piezas

| Capa | Qué hace | Dónde |
|---|---|---|
| Refine | Rutas `/rentabilidad`, `/rentabilidad/productos`, `/rentabilidad/comparativo`, `/rentabilidad/historia`, `/rentabilidad/ventas-reales` y `/rentabilidad/costos`, pestañas, aviso, «Cómo se calcula», diálogo del umbral, diálogo de costos, acceso restringido, error con reintento | `apps/web/src/pages/rentabilidad/`, `apps/web/src/lib/rentabilidad.ts`, `apps/web/src/lib/costosAdicionales.ts`, `apps/web/src/App.tsx` |
| Supabase | Umbral por organización, RPC, cálculo en vistas, rol de lectura de Superset y restricción por sección del token | `supabase/migrations/2026113010*` y `2026113011*` |
| Supabase (MSF-127) | Vistas del comparativo y del histórico, funciones `costo_en_fecha` y `cotizacion_cercana`, tabla `dominio.producto_costos_historial` y su disparador | `supabase/migrations/2027011110*` y `2027011111*` |
| Supabase (MSF-192) | Tabla `dominio.costos_adicionales_canal`, sus RPC, la vista de ventas reales y el costo/cotización guardados en la línea del comprobante | `supabase/migrations/2027020220100*` (`20270202201000`–`20270202201007`) |
| Superset | Cinco tableros embebidos («Resumen», «Por producto», «Comparativo», «Historia» y «Ventas reales») y su registro en `public.reportes` | `infra/superset/dashboards/rentabilidad/` |
| Edge Function | `emitir-acceso-reporte` responde 403 sin token si falta la sección del reporte | `supabase/functions/emitir-acceso-reporte/` |

## Flujo de acceso y cálculo

```mermaid
sequenceDiagram
  actor U as Usuario
  participant R as Refine
  participant E as emitir-acceso-reporte
  participant S as Superset
  participant P as Postgres
  U->>R: Abre /rentabilidad
  R->>R: RequiereAccesoSeccion('rentabilidad') ≥ lectura
  alt Sin sección
    R-->>U: Acceso restringido (no pide token)
  else Con sección
    R->>E: Pide token del reporte
    E->>P: resolver_organizacion_reporte(reporte_id)
    P-->>E: organizacion_id o null (sección + asignación)
    alt Sin acceso
      E-->>R: 403
      R-->>U: Acceso restringido
    else Error de Superset o del montaje
      R-->>U: Error de carga + Reintentar
    else OK
      E->>S: guest token con rls organizacion_id
      S->>P: Lee analitica.* con superset_analitica
      P-->>S: Filas solo de esa organización
      S-->>U: Tablero embebido
    end
  end
```

- La ruta está envuelta en `RequiereAccesoSeccion` (`apps/web/src/App.tsx`): sin `lectura` no se monta la
  pantalla ni se pide token. Un 403 del token también muestra `AccesoRestringido`
  (`apps/web/src/pages/rentabilidad/index.tsx`, `PorProducto.tsx`).
- El error de carga usa `EstadoError` con `Reintentar`, que remonta el tablero y repite la solicitud del
  token (`key` con el número de intento).
- Los tableros **no** dependen de la empresa activa: comparan todas las empresas de la organización. Es la
  excepción declarada al Principio VIII y está cubierta por el test de cambio de empresa.

## Datos y DER

### Objetos afectados

| Objeto | Esquema | Estado | Cambio |
|---|---|---|---|
| `rentabilidad_config` | `dominio` | nueva | `organizacion_id` PK, `umbral_margen_bajo` (0 < valor ≤ 1, default 0,10) y `updated_at`. |
| `margen_producto_canal` | `analitica` | nueva (vista) | Una fila por producto activo × empresa activa con margen calculable. |
| `rentabilidad_resumen_empresa` | `analitica` | nueva (vista) | Agregado por empresa derivado de `margen_producto_canal`. |
| `rentabilidad_consolidado` | `analitica` | nueva (vista) | Agregado por organización, ponderado y con conteos. |
| `margen_comparativo_producto` | `analitica` | nueva (vista, MSF-127) | Una fila por producto × empresa, solo productos con margen en 2 o más empresas, con mejor/peor margen y diferencia en pp. |
| `margen_historico_producto_canal` | `analitica` | nueva (vista, MSF-127) | Una fila por producto × empresa × fecha de la serie (cambio de costo o carga de cotización). |
| `costo_en_fecha` / `cotizacion_cercana` | `analitica` | nuevas (funciones, MSF-127) | Apoyo de la vista histórica: costo vigente en una fecha y cotización más cercana a una fecha. |
| `producto_costos_historial` | `dominio` | nueva (tabla, MSF-127) | Append-only: una fila por alta o cambio real de costo, con `vigente_desde`. |
| `producto_costos_historial` (disparador) | `dominio` | nuevo (MSF-127) | Disparador `after insert or update of costo` sobre `dominio.producto_costos` que escribe la historia. |
| `costos_adicionales_canal` | `dominio` | nueva (tabla, MSF-192) | Costos por empresa que se descuentan del margen: `nombre`, `tipo` (`porcentaje`/`monto`), `valor`, `activo`; único por empresa entre los activos. |
| `costos_adicionales_de` | `analitica` | nueva (función, MSF-192) | Costo adicional por unidad de una empresa: Σ porcentajes × neto / 100 + Σ montos activos. |
| `margen_producto_canal` | `analitica` | alterada (vista, MSF-192) | Suma `costos_adicionales` por unidad y los descuenta de `margen` y `margen_pct`. Sin costos activos da lo mismo que MSF-120. |
| `rentabilidad_ventas_real` | `analitica` | nueva (vista, MSF-192) | Margen de lo efectivamente vendido: costo y cotización guardados en la línea; una fila por empresa × producto × fecha. |
| `comprobantes_venta_lineas.costo_unitario` / `.cotizacion` | `dominio` | alterada (MSF-192) | Columnas `numeric(14,2)` y `numeric(14,4)` nullable que se completan al confirmar el comprobante; ocultas para `authenticated`. |
| `reportes.seccion` | `public` | alterada | Columna nueva, nullable; el reporte declara qué sección exige para emitir el token. |
| `reportes` | `public` | existente | Catálogo de reportes de la spec 007; sin cambios más que la columna anterior. |
| `reportes_organizaciones` | `public` | existente | Asignación reporte ↔ organización que consulta el resolver. |
| `productos` | `dominio` | existente | Fuente de nombre, SKU, moneda, precio de lista y estado activo. |
| `producto_costos` | `dominio` | existente | Fuente del costo; restringido por la sección `rentabilidad` (MSF-179) y disparador de la historia (MSF-127). |
| `cotizaciones` | `dominio` | existente | Historial de cotizaciones (F-PRE-04, MSF-116): `valor` y `cargada_en`; es la serie de fechas del histórico. |
| `precios_empresa` | `dominio` | existente | Regla de precio por empresa (MSF-114); el neto se lee por `public.precios_empresa_neto`. |
| `empresas` | `dominio` | existente | Nombre y estado activo de cada tienda. |
| `organizaciones` | `public` | existente | Dueña de los datos y del umbral. |

Migraciones de MSF-120: `20261130100000` (tabla, RLS y RPC del umbral), `20261130100100` (evento de
Actividad), `20261130100200` (`analitica` y vista base), `20261130110000` (vistas del resumen) y
`20261130110100` (RPC de conteo). `20261130100300` crea el rol de Superset y `20261130100400` agrega
`reportes.seccion`.

Migraciones de MSF-127 (rama `epic/MSF-127-inicio-rentabilidad-y-reportes-rentabili`, pendientes de merge a
`main`): `20270111100000_analitica_margen_comparativo.sql` (vista del comparativo),
`20270111100100_analitica_margen_comparativo_diferencia.sql` (mejor/peor y diferencia en pp),
`20270111110000_dominio_producto_costos_historial.sql` (tabla, disparador y siembra) y
`20270111110100_analitica_margen_historico.sql` (las dos funciones y la vista del histórico). Todas aditivas,
con reversión en el encabezado.

```mermaid
erDiagram
  ORGANIZACIONES ||--o| RENTABILIDAD_CONFIG : "configura"
  ORGANIZACIONES ||--o{ EMPRESAS : "tiene"
  ORGANIZACIONES ||--o{ PRODUCTOS : "tiene"
  ORGANIZACIONES ||--o{ COTIZACIONES : "carga"
  PRODUCTOS ||--o| PRODUCTO_COSTOS : "costo"
  PRODUCTOS ||--o{ PRODUCTO_COSTOS_HISTORIAL : "historia de costo (nueva: MSF-127)"
  PRODUCTOS ||--o{ PRECIOS_EMPRESA : "precio por tienda"
  EMPRESAS ||--o{ PRECIOS_EMPRESA : "regla"
  REPORTES ||--o{ REPORTES_ORGANIZACIONES : "asignado"
  ORGANIZACIONES ||--o{ REPORTES_ORGANIZACIONES : "recibe"

  RENTABILIDAD_CONFIG { uuid organizacion_id PK
    numeric umbral_margen_bajo "nueva: fraccion 0-1, default 0.10"
    timestamptz updated_at }
  ORGANIZACIONES { uuid id PK
    text nombre }
  EMPRESAS { uuid id PK
    uuid organizacion_id FK
    text nombre
    bool activa }
  PRODUCTOS { uuid id PK
    uuid organizacion_id FK
    text nombre
    text sku
    text moneda
    numeric precio_lista
    bool activo }
  PRODUCTO_COSTOS { uuid producto_id PK
    uuid organizacion_id FK
    numeric costo }
  PRODUCTO_COSTOS_HISTORIAL { uuid id PK "nueva: MSF-127"
    uuid organizacion_id FK
    uuid producto_id FK "FK compuesta (producto_id, organizacion_id)"
    numeric costo "nueva: costo vigente (numeric(14,2), >= 0)"
    timestamptz vigente_desde "nueva: desde cuándo rigió ese costo" }
  COTIZACIONES { uuid id PK
    uuid organizacion_id FK
    numeric valor
    timestamptz cargada_en }
  PRECIOS_EMPRESA { uuid empresa_id PK
    uuid organizacion_id FK
    text base
    numeric ajuste_pct }
  REPORTES { uuid id PK
    text nombre
    text superset_dashboard_uuid
    text seccion "alterada: nueva columna nullable" }
  REPORTES_ORGANIZACIONES { uuid reporte_id PK
    uuid organizacion_id PK }
```

Las vistas de `analitica` no son tablas: no guardan datos ni tienen RLS. Cada una expone
`organizacion_id` y el aislamiento lo fuerza la cláusula `rls` del guest token
(`organizacion_id = '<org>'`). El esquema está cerrado para `anon` y `authenticated`; solo lo lee el rol
`superset_analitica` (`20261130100300_analitica_rol_superset.sql`).

```mermaid
flowchart LR
  N["public.precios_empresa_neto<br/>(neto sin IVA por producto y tienda)"] --> M
  K["dominio.producto_costos<br/>+ private.a_pesos"] --> M
  C["dominio.rentabilidad_config<br/>(umbral, 10 % por defecto)"] --> M
  M["analitica.margen_producto_canal<br/>margen y estado"] --> R["analitica.rentabilidad_resumen_empresa"]
  M --> S["analitica.rentabilidad_consolidado"]
  S --> Q["public.rentabilidad_conteo_margen()"]
  M --> X["analitica.margen_comparativo_producto<br/>≥ 2 empresas (MSF-127)"]
  H["dominio.producto_costos_historial<br/>+ dominio.cotizaciones"] --> Y["analitica.margen_historico_producto_canal<br/>margen por fecha (MSF-127)"]
```

## Fórmula y reglas

Fuente: `20261130100200_analitica_margen_producto_canal.sql`.

```text
precio_neto = analitica.neto_empresa(producto, empresa)  -- private.precio_neto_empresa
costo       = analitica.a_pesos(costo, moneda, organizacion) -- private.a_pesos (General); con dólar de proveedor, el dólar efectivo (MSF-1070)
comision    = 0
margen      = precio_neto - costo
margen_pct  = margen / precio_neto
estado      = negativo si margen_pct < 0
              bajo     si margen_pct < umbral
              ok       en otro caso
```

- **Sin fila** si falta `producto_costos`, si el neto no es positivo o si un importe en USD no tiene
  cotización. No se rellena con cero.
- Solo productos activos y empresas activas.
- La vista corre con los permisos de su dueño; las funciones `analitica.neto_empresa` y
  `analitica.a_pesos` son envoltorios `security definer` con `search_path = ''` para que el rol de
  Superset no necesite acceso a `private` ni a las tablas de cotización.
- El consolidado usa **Σ márgenes ÷ Σ precios netos** sobre las filas producto × tienda. Los productos y
  los conteos se calculan por producto distinto, con su peor estado entre tiendas (un negativo gana sobre
  un bajo; los conteos no se superponen).

## RPC y permisos

| RPC / función | Seguridad | Quién | Errores |
|---|---|---|---|
| `public.leer_umbral_margen_bajo()` | `security invoker` | `rentabilidad` ≥ lectura | `42501` sin la sección |
| `public.guardar_umbral_margen_bajo(p_umbral, p_updated_at)` | `security invoker` | `rentabilidad` = `edicion` | `42501` sin permiso, `23514` fuera de rango, `PT412` conflicto (antes `40001`) |
| `public.rentabilidad_conteo_margen()` | `security definer` (justificado) | `rentabilidad` ≥ lectura | `42501` sin la sección |
| `public.resolver_organizacion_reporte(p_reporte_id)` | `security definer` | token de un reporte asignado | `null` → 403 en la Edge Function |
| `emitir-acceso-reporte` | Edge Function | usuario autenticado | 403 sin token, 503 si Superset no responde |

- `rentabilidad_conteo_margen` es `security definer` porque las vistas de `analitica` están cerradas para
  `authenticated`; valida organización activa y sección adentro y filtra por `organizacion_id`. Devuelve
  `con_margen_bajo`, `con_margen_negativo` y `productos_con_margen` (el último distingue el estado vacío de
  «cero bajos»).
- `guardar_umbral_margen_bajo` es idempotente: guardar el mismo valor devuelve el `updated_at` vigente sin
  evento. El bloqueo optimista compara `p_updated_at` con la fila y falla con `PT412` (antes `40001`) si otra persona la
  cambió.
- El evento `rentabilidad.umbral_actualizado` lo escribe el trigger
  `20261130100100_rentabilidad_umbral_actividad.sql` con `private.insertar_actividad`; guarda actor y
  porcentaje anterior/nuevo, y no se emite si el valor no cambió.
- `reportes.seccion` (`20261130100400_reportes_seccion.sql`) hace que `resolver_organizacion_reporte` exija
  `lectura` o `edicion` en esa sección y que el reporte esté asignado a la organización activa. Los reportes
  de Rentabilidad se registran con `seccion = 'rentabilidad'`.

La matriz vigente de la sección `rentabilidad` es Administrador = edición, Administración = lectura y el
resto = ninguno. El detalle de roles vive en [Permisos por rol](../permisos-por-rol.md).

## Comparativo e historia (MSF-127)

Épica **MSF-127**, spec `rentabilidad-comparativos-e-historia`, rama
`epic/MSF-127-inicio-rentabilidad-y-reportes-rentabili` (pendiente de merge a `main`). Dos pestañas nuevas de
`/rentabilidad` que reusan la vista base, el rol de Superset, el guest token por sección y el patrón de
embebido de MSF-120: **no cambia la firma de ningún RPC ni de ninguna función existente**.

### Objetos nuevos

| Objeto | Tipo | Qué es | Archivo |
|---|---|---|---|
| `analitica.margen_comparativo_producto` | vista | Una fila por producto × empresa, **solo** para productos con margen en 2 o más empresas; expone `margen_pct_mejor`, `margen_pct_peor`, `diferencia_pp`, `empresa_mejor` y `empresa_peor`. | `20270111100000_analitica_margen_comparativo.sql` + `20270111100100_analitica_margen_comparativo_diferencia.sql` |
| `analitica.costo_en_fecha(p_producto, p_organizacion, p_fecha)` | función | Último costo de la historia con `vigente_desde ≤ fecha`; `null` si no hay. `security definer`, `search_path = ''`. | `20270111110100_analitica_margen_historico.sql` |
| `analitica.cotizacion_cercana(p_organizacion, p_fecha)` | función | Carga de `dominio.cotizaciones` de menor distancia temporal a la fecha; a igual distancia, la anterior; `null` si no hay cotizaciones. `security definer`, `search_path = ''`. | `20270111110100_analitica_margen_historico.sql` |
| `analitica.margen_historico_producto_canal` | vista | Una fila por producto × empresa × fecha de la serie, con `cotizacion`, `precio_neto`, `costo`, `margen` y `margen_pct` convertidos a pesos. | `20270111110100_analitica_margen_historico.sql` |
| `dominio.producto_costos_historial` | tabla | Append-only: `id`, `organizacion_id`, `producto_id`, `costo`, `vigente_desde`. FK compuesta a `dominio.productos (id, organizacion_id)` con `on delete cascade`. | `20270111110000_dominio_producto_costos_historial.sql` |
| `private.registrar_costo_historial()` + disparador `producto_costos_historial` | trigger | `after insert or update of costo` sobre `dominio.producto_costos`; escribe una fila por alta o **cambio real** de costo. `security definer`, `search_path = ''`. | `20270111110000_dominio_producto_costos_historial.sql` |

El contrato completo está en
`specs/20261024-130000-rentabilidad-comparativos-e-historia/contracts/analitica-comparativos-historia.md`
(spec `rentabilidad-comparativos-e-historia`, épica MSF-127).

**[ERD interactivo (Archify)](../diagrams/msf-127-erd.html)** — la historia de costos nueva, las dos vistas de
`analitica` y las tablas de las que dependen, con columnas, PK/FK y cardinalidad.

### Comparativo: cómo se calcula

La vista deriva de `analitica.margen_producto_canal` y **no duplica ninguna fórmula**: precio neto sin IVA,
costo con `private.a_pesos`, comisión 0, `margen = precio_neto − costo`, `margen_pct = margen / precio_neto`.
Lo único que agrega es la comparación:

```text
empresas_comparadas = count(*) over (partition by organizacion_id, producto_id)
filtro              = empresas_comparadas >= 2
margen_pct_mejor    = max(margen_pct) over (partition by organizacion_id, producto_id)
margen_pct_peor     = min(margen_pct) over (partition by organizacion_id, producto_id)
diferencia_pp       = (margen_pct_mejor - margen_pct_peor) * 100   -- en puntos porcentuales
empresa_mejor       = first_value(empresa_nombre) over (… order by margen_pct desc, empresa_nombre, empresa_id)
empresa_peor        = first_value(empresa_nombre) over (… order by margen_pct, empresa_nombre, empresa_id)
```

- El desempate es **estable por nombre y después por id**: con dos empresas al mismo margen, gana la primera
  por nombre (pgTAP: Alfa antes que Beta).
- `diferencia_pp` es una **fracción multiplicada por 100**: 40 % contra 33,3 % da 6,67 pp.
- El filtro `empresas_comparadas >= 2` se aplica sobre la vista base, que ya excluye los productos sin costo,
  con neto no positivo o sin cotización: **sin fila en la base, sin fila en el comparativo**.

### Historia: cómo se calcula

```mermaid
flowchart TD
  W["Alta o cambio real de costo<br/>(catálogo, proveedor, ingreso de mercadería)"] --> H["Disparador: fila en<br/>dominio.producto_costos_historial<br/>(costo, vigente_desde)"]
  H --> F["Fechas de la serie:<br/>cambios de costo + cargas de cotización"]
  A["dominio.cotizaciones<br/>(cada carga: cargada_en, valor)"] --> F
  F --> D{"¿Hay costo registrado<br/>hasta esa fecha?"}
  D -- "No" --> X["Sin fila en esa fecha"]
  D -- "Sí" --> E["analitica.costo_en_fecha<br/>(último vigente hasta la fecha)"]
  E --> Q["analitica.cotizacion_cercana<br/>(más cercana; a igual distancia, la anterior)"]
  Q --> G["Neto y costo en pesos con esa cotización"]
  G --> M["margen = precio_neto - costo<br/>margen_pct = margen / precio_neto"]
  M --> V["analitica.margen_historico_producto_canal"]
```

- **Fechas de la serie**: la unión de los `vigente_desde` de la historia de costos y los `cargada_en` de
  `dominio.cotizaciones` de la organización.
- **Costo de una fecha**: el último `vigente_desde ≤ fecha` (`costo_en_fecha`); si no hay ninguno, la fecha no
  tiene fila (no se inventa un costo anterior al primer registro).
- **Cotización de una fecha**: la carga de menor distancia temporal; a igual distancia, **la anterior**
  (`cotizacion_cercana` ordena por `abs(epoch(cargada_en - fecha))`, luego `cargada_en`, luego `id`).
- **El precio es el neto de la tienda vigente hoy**, en su moneda, convertido con la cotización de esa fecha
  (`private.aplicar_regla_precio` sobre `p.precio_lista`, con la regla de `dominio.precios_empresa`): la épica
  **no reconstruye precios de lista históricos**.
- **Sin fila** si falta el costo registrado hasta la fecha, si el neto no es positivo, o si el producto está en
  USD y no hay cotización para esa fecha. Un producto **en ARS sin cotizaciones cargadas conserva su
  historia** (la cotización queda nula) — corrigió el commit `64df8502` («la historia de margen no exige
  cotización a productos en pesos»).
- Solo productos activos y empresas activas.

### Historia de costos: por qué es una tabla propia

**Decisión de Nicolás (AGE-1102, 24/10)**: la historia del costo **no** se reconstruye desde Actividad. La
Actividad registra el cambio de costo como `producto.precio_actualizado` «Cambió el costo de \<producto\>»
**sin importes, por diseño** (`20261022121200_precios_actividad_producto.sql`, `docs/actividad.md`), y así se
mantiene. Por eso MSF-127 **no depende** de F-AUD-01 ni del evento `producto.costo_modificado`: la «verificación
previa» de la épica queda resuelta por esta decisión.

- El disparador vive **sobre `dominio.producto_costos`**, así que cubre a todos los escritores del costo
  (RPC de catálogo, proveedores, ingreso de mercadería) sin cambiar ninguna firma.
- Guardar **el mismo costo no agrega fila**: el disparador compara `new.costo is distinct from old.costo`.
- La migración **siembra una fila inicial por cada costo existente** (con `vigente_desde = clock_timestamp()`):
  el punto de partida de la historia. **Antes de esa fecha no hay costo registrado y por lo tanto no hay
  margen histórico.**
- La tabla es **append-only**: no hay políticas de `insert`/`update`/`delete` para `authenticated`; solo la
  escribe el disparador.

### RLS y permisos de la superficie nueva

| Objeto | `anon` | `authenticated` | Rol de Superset |
|---|---|---|---|
| `analitica.margen_comparativo_producto` | sin privilegios | sin privilegios | `select` |
| `analitica.margen_historico_producto_canal` | sin privilegios | sin privilegios | `select` |
| `analitica.costo_en_fecha` / `cotizacion_cercana` | sin `execute` | sin `execute` | `execute` |
| `dominio.producto_costos_historial` | sin privilegios | `select` con `organizacion_id = private.organizacion_id()` y sección `rentabilidad` en (`lectura`, `edicion`); sin escritura | — |

- `revoke all on analitica.<vista> from public, anon, authenticated` y
  `revoke execute on function … from public, anon, authenticated` en cada migración.
- La **RLS de `dominio.producto_costos_historial`** es la única defensa de los importes del historial para
  `authenticated`: nadie sin la sección `rentabilidad` los lee, ni por la tabla, ni por Actividad, ni por un
  tablero.
- Las dos funciones son `security definer` con `set search_path = ''`; el rol `superset_analitica` es el único
  que las ejecuta.
- El aislamiento entre organizaciones de las dos vistas depende de la **cláusula `rls` del guest token**: por
  eso ambas exponen `organizacion_id` (invariante que verifica
  `supabase/tests/database/rentabilidad_superficie.test.sql`).
- Revisión de cierre de MSF-127 (T022, FR-016): sin hallazgos nuevos ni cambios de código.

### Frontend de las dos pestañas

- Rutas: `/rentabilidad/comparativo` (`RentabilidadComparativo`) y `/rentabilidad/historia`
  (`RentabilidadHistoria`), en `apps/web/src/App.tsx`; las pestañas se arman con `PESTANAS_RENTABILIDAD` en
  `apps/web/src/lib/rentabilidad.ts` (`RUTA_COMPARATIVO`, `RUTA_HISTORIA`, `NOMBRE_REPORTE_COMPARATIVO`,
  `NOMBRE_REPORTE_HISTORIA`).
- Las dos reutilizan el mismo patrón que **Por producto**: `ReporteEmbebido`, `EstadoCargaPagina`,
  `EstadoError` con **Reintentar** (cada intento remonta el tablero con un `key` y repite la solicitud del
  token) y `AccesoRestringido` ante un 403 —sin pedir token— y sin la sección `rentabilidad`.
- Cada pestaña muestra una nota informativa propia: «Compará el margen del mismo producto en cada empresa.
  Solo aparecen los productos con margen calculado en dos o más empresas.» y «Elegí un producto para ver cómo
  evolucionó su margen en cada empresa, con la cotización del dólar y el costo de cada fecha.»
- **Ancho del Comparativo (MSF-1005):** `RentabilidadComparativo` monta el tablero con `anchoMinimo` (960 px) y `etiqueta`; `ReporteEmbebido` lo envuelve en un recuadro `role="region"` con `tabIndex=0`, `overflow-x: auto` y `min-width: 0`, de modo que a 320/768 px la tabla del iframe se desplaza dentro del recuadro y no ensancha la página (sin `anchoMinimo` el componente se comporta como antes, p. ej. en Analítica). Las celdas de «Margen % por empresa» se arman en el dataset `margen_comparativo_producto` con `<span>nombre:</span> <b>valor</b>`: el sanitizador de Handlebars de Superset descarta los `style`, así que el separador es texto y no un `flex`. El idioma del panel de filtros del iframe sigue en inglés (pendiente, MSF-1007).
- **No dependen de la empresa activa**: comparan todas las empresas de la organización (Principio VIII, no
  aplica). El test de cambio de empresa comprueba que el tablero no se altera.

### Tableros y datasets de MSF-127

| Tablero | Slug | Dataset | Gráficos | Filtros nativos |
|---|---|---|---|---|
| **Rentabilidad · Comparativo** | `rentabilidad-comparativo` | `margen_comparativo_producto` (virtual, agrupa el margen % de cada empresa en `margenes_html`) | tabla Handlebars con Producto, Margen % por empresa, Diferencia, Mejor margen, Peor margen y el contador «N productos» | `Buscar producto o SKU` (`producto_busqueda`) y `Orden por diferencia` (`orden_etiqueta`) |
| **Rentabilidad · Historia** | `rentabilidad-historia` | `margen_historico_producto_canal` | serie `echarts_timeseries_line` de margen % por empresa a lo largo de la fecha, y tabla de apoyo (Fecha, Empresa, Cotización, Costo, Neto, Margen, Margen %) | `Producto` (`producto_etiqueta`, selección única) |

- El **orden por diferencia** se resuelve sin Jinja: el dataset repite cada producto con `orden_etiqueta`
  («Mayor diferencia primero» / «Menor diferencia primero») y su `posicion`; el filtro nativo elige el
  conjunto y la tabla ordena por `posicion`. No hace falta activar `ENABLE_TEMPLATE_PROCESSING`.
- El filtro **Producto** del tablero «Historia» es de **una sola opción** (`multiSelect: false`) y su valor
  vacío está permitido (`enableEmptyFilter: true` en
  `infra/superset/dashboards/rentabilidad/dashboards/Rentabilidad_Historia_5.yaml`): con el filtro vacío el
  tablero muestra el motivo de negocio, no series mezcladas.
- Los **estados vacíos** los dibuja Superset: «Sin resultados. No hay productos con margen en dos o más
  empresas. Cambiá el filtro o la búsqueda.» (Comparativo) y «Sin historia para este producto…» (Historia),
  con el motivo de negocio y sin identificadores técnicos.
- Los dos tableros se registran en `infra/superset/dashboards/rentabilidad/reportes.json` con
  `seccion = 'rentabilidad'` y rol por defecto `administracion`; el importador es idempotente
  (`pnpm test:superset:importar-dashboards`).
- El importador (`infra/superset/importar-dashboards.mjs`) **falla** si hay `reportes.json` y faltan `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` o `SUPERSET_REPORTE_CREADO_POR`: los dashboards se importan pero los reportes no se registran. Para importar solo los dashboards a propósito (por ejemplo con un Superset local sin Supabase) se usa `--omitir-reportes`.
- El guest token del tablero embebido vence a los 600 segundos por defecto (`GUEST_TOKEN_JWT_EXP_SECONDS`, configurable con `SUPERSET_GUEST_TOKEN_JWT_EXP_SECONDS` en `infra/superset/superset_config.py`). `apps/web/src/components/ReporteEmbebido.tsx` usa el token ya emitido en la primera llamada y, cuando el SDK renueva, pide uno nuevo a `emitir-acceso-reporte` (que vuelve a validar el acceso de la persona).
- Detalle operativo: [Operar Superset](../operar-superset.md#tableros-de-rentabilidad-msf-120).

## Rentabilidad real y reportes (MSF-192)

Épica **MSF-192**, spec `rentabilidad-real-y-reportes-de-ventas`, rama
`epic/MSF-192-inicio-rentabilidad-y-reportes-rentabili` (pendiente de merge a `main`). Suma dos pestañas a
`/rentabilidad` —**Ventas reales** y **Costos adicionales**— y dos pestañas a `/ventas/reportes` —**Productos
más consultados** y **Ventas por período y canal**—. Migraciones `20270202201000`–`20270202201007`, todas
aditivas, con la reversión en el encabezado de cada una.

### Objetos y migraciones

| Objeto | Tipo | Qué hace | Migración |
|---|---|---|---|
| `dominio.costos_adicionales_canal` | tabla nueva | Costo adicional de una empresa: `nombre` (≤ 80), `tipo` (`porcentaje`/`monto`), `valor numeric(14,4) ≥ 0`, `activo`; porcentaje ≤ 100 y único por empresa entre los activos (sin distinguir mayúsculas ni espacios de borde). | `20270202201000_costos_adicionales_canal.sql` |
| `public.listar_costos_adicionales(uuid)` | RPC nueva | Costos activos de las empresas accesibles, o de una (`p_empresa_id`). | `20270202201001_costos_adicionales_rpc.sql` |
| `public.guardar_costo_adicional(uuid, uuid, text, text, numeric)` | RPC nueva | Alta (`p_id` null) o edición de un costo; valida nombre, tipo, valor, empresa accesible y nombre único; escribe Actividad. | `20270202201001_costos_adicionales_rpc.sql` |
| `public.dar_baja_costo_adicional(uuid)` | RPC nueva | Baja lógica (`activo = false`), idempotente; escribe Actividad. | `20270202201001_costos_adicionales_rpc.sql` |
| `analitica.costos_adicionales_de(uuid, numeric)` | función nueva | Costo adicional **por unidad**: Σ `porcentaje × neto / 100` + Σ `monto` de los costos activos. `security definer`, `search_path = ''`, solo `superset_analitica`. | `20270202201002_analitica_margen_costos_adicionales.sql` |
| `analitica.margen_producto_canal` | vista alterada | Suma `costos_adicionales` y los descuenta de `margen` y `margen_pct`; `estado` sale del margen resultante. | `20270202201002_analitica_margen_costos_adicionales.sql` |
| `dominio.comprobantes_venta_lineas.costo_unitario` / `.cotizacion` | columnas nuevas | Costo en pesos por unidad y cotización usada al confirmar el comprobante; nullable para las ventas anteriores. `authenticated` no tiene `select` sobre esas dos columnas. | `20270202201005_comprobante_lineas_costo_cotizacion.sql` |
| `public.confirmar_comprobante(uuid)` | RPC alterada | Misma firma: al confirmar guarda en cada línea el costo del producto (en pesos) y la cotización vigente, una sola vez e idempotente. | `20270202201006_confirmar_comprobante_costo_cotizacion.sql` |
| `private.copiar_costo_linea_nota()` + disparador `comprobantes_venta_lineas_costo_nota` | disparador | Al insertar una línea de nota de crédito de devolución, copia `costo_unitario` y `cotizacion` de la línea original. | `20270202201006_confirmar_comprobante_costo_cotizacion.sql` |
| `analitica.rentabilidad_ventas_real` | vista nueva | Margen de lo efectivamente vendido: una fila por organización × empresa × producto × fecha, con `unidades`, `vendido`, `costo`, `costos_adicionales`, `margen`, `margen_pct`, `estado` y `umbral_margen_bajo`. | `20270202201007_analitica_rentabilidad_ventas_real.sql` |

La tabla nueva guarda datos y tiene RLS por organización, empresa accesible y sección `rentabilidad`
(`lectura` o `edicion`); `authenticated` solo tiene `select`, porque la única vía de escritura son las RPC
`security definer`. Las vistas de `analitica` siguen cerradas para `anon` y `authenticated`, y las lee solo
`superset_analitica`.

### Cálculo del margen con costos adicionales

`analitica.margen_producto_canal` conserva la fórmula de MSF-120 y le resta el costo adicional por unidad de
la empresa:

```text
costos_adicionales = analitica.costos_adicionales_de(empresa, precio_neto)
margen             = precio_neto - costo - costos_adicionales
margen_pct         = margen / precio_neto
estado             = negativo si margen_pct < 0
                     bajo     si margen_pct < umbral
                     ok       en otro caso
```

- Un costo de tipo `porcentaje` se aplica sobre el **neto sin IVA**; uno de tipo `monto`, por **unidad**.
- Solo cuentan los costos `activo`; darlos de baja los saca del cálculo sin borrar la fila.
- **Sin costos activos la vista devuelve exactamente los valores de MSF-120**: la épica es aditiva y no
  cambia el resultado de quien no cargó costos.
- La columna `costos_adicionales` se agrega al final de la vista; es un **BREAKING de semántica** de
  `margen`/`margen_pct`, no de firma, documentado en el contrato de la épica.

### Ventas reales

`analitica.rentabilidad_ventas_real` usa el **costo guardado en la línea al confirmar la venta**, no el costo
vigente hoy:

```text
lineas  = líneas de comprobantes que cuentan (factura o nota de crédito) con costo_unitario no nulo
signo   = analitica.signo_comprobante(tipo)          -- nota de crédito = -1
unidades            = Σ signo × cantidad
vendido             = Σ signo × subtotal_sin_iva     -- neto sin IVA
costo               = Σ signo × cantidad × costo_unitario
costos_adicionales  = Σ signo × cantidad × costos_adicionales_de(empresa, subtotal_sin_iva / cantidad)
margen              = vendido - costo - costos_adicionales
margen_pct          = margen / vendido               -- null si vendido ≤ 0
```

- **Las ventas anteriores a la columna no figuran**: una línea sin `costo_unitario` queda fuera de la vista;
  no se inventa un costo retroactivo.
- Las notas de crédito restan unidades, vendido, costo y costos adicionales.
- Los costos adicionales que se descuentan son los **vigentes hoy** (la vista no guarda su historia); el
  costo del producto sí es el de la venta.
- `estado` usa el mismo umbral de `dominio.rentabilidad_config` (`ok`/`bajo`/`negativo`).
- `fecha` es la del comprobante y `empresa_nombre`, `producto_nombre` y `sku` se leen de las tablas de
  dominio. La vista expone `organizacion_id` y `empresa_id` para la cláusula `rls` del guest token.

### Frontend de Costos adicionales

- Ruta `/rentabilidad/costos` (`RentabilidadCostosAdicionales`), pestaña **Costos adicionales** en
  `PESTANAS_RENTABILIDAD` (`apps/web/src/lib/rentabilidad.ts`).
- La pantalla usa `useFiltroPorEmpresaActiva`: muestra los costos de la empresa activa o de todas con
  «Todas las tiendas». Es la única pestaña de Rentabilidad que sigue a la barra superior (Principio VIII).
- `useNivelSeccion('rentabilidad')` decide los botones: con `edicion` aparecen **Nuevo costo adicional**,
  **Editar** y **Dar de baja**; con `lectura` (Administración) solo se ve la lista.
- `DialogoCostoAdicional` se carga con `lazy` y se monta al abrir. En el alta se puede marcar **varias
  empresas**: se hace una llamada por empresa y, si alguna falla, las ya guardadas quedan y el diálogo sigue
  abierto con el error de la que faltó. En edición la empresa queda fija.
- Al cambiar la empresa activa con el diálogo abierto, se cierra sin guardar y se muestra el aviso «Cambiaste
  de empresa: cerramos el formulario sin guardar…». Nunca guarda datos bajo la empresa anterior.
- Los mensajes de validación y de error de la base se traducen en `apps/web/src/lib/costosAdicionales.ts`
  (`42501`, `23505`, `23514`, `P0002` o `PT404`), sin mostrar el texto técnico.

### Frontend de Ventas reales

- Ruta `/rentabilidad/ventas-reales` (`RentabilidadVentasReales`), con `ReporteEmbebido` y el mismo patrón de
  error con **Reintentar** y acceso restringido de las otras pestañas.
- No depende de la empresa activa: muestra todas las empresas de la organización (excepción declarada al
  Principio VIII).
- El rango Desde/Hasta vive en el tablero (`NATIVE_FILTER-rango`); la nota de la pantalla explica que solo
  cuentan las ventas confirmadas con costo guardado.
- El tablero **Rentabilidad · Ventas reales** (`rentabilidad-ventas-reales`) tiene tres gráficos: totales del
  período, tabla por empresa y tabla por producto. Se registra en `public.reportes` con
  `seccion = 'rentabilidad'` y rol por defecto `administracion`.

### Pruebas de MSF-192

| Prueba | Qué cubre |
|---|---|
| `supabase/tests/database/costos_adicionales_canal.test.sql` | Alta, edición, baja lógica, nombre único por empresa, tipo/valor y efecto en el margen. |
| `supabase/tests/database/costos_adicionales_aislamiento.test.sql` | Dos organizaciones, empresas no accesibles, RLS y 42501 sin `rentabilidad`. |
| `supabase/tests/database/rentabilidad_ventas_real.test.sql` | Costo guardado en la venta, nota de crédito resta, líneas sin costo fuera, costos adicionales y estados. |
| `supabase/tests/database/rentabilidad_ventas_real_aislamiento.test.sql` | Dos organizaciones y superficie cerrada para `anon`/`authenticated`. |
| `apps/web/src/pages/rentabilidad/CostosAdicionales.test.tsx` | Lista, permisos, alta simple y multiempresa, falla parcial, validaciones, edición, baja y cambio de empresa. |
| `apps/web/src/pages/rentabilidad/VentasReales.test.tsx` | Estados, error/reintento, acceso restringido y que no dependa de la empresa activa. |
| `apps/web/src/pages/rentabilidad/tableroVentasReales.contrato.test.ts` | Contrato del YAML: totales, tablas, nota y registro en `reportes.json`. |
| `apps/web/e2e/rentabilidad-real-reportes-roles.e2e.ts` | `[MSF-741:T041]`: los cuatro reportes y la sección de costos con Administrador, Administración y Operador/Consulta. |

### Cómo probarlo (MSF-192)

> El paso a paso para quien usa el sistema está en el manual de usuario
> ([Rentabilidad](../producto/rentabilidad.md)). Acá va la **guía de prueba técnica**: qué sembrar, cómo
> comprobarlo en la base y qué test lo cubre.

#### Prerrequisitos

- **Entorno:** stack local con la rama de la épica (`pnpm dev:supabase` + `pnpm dev`; panel en
  `http://localhost:5173`) **con un Superset real** —los tableros no se simulan: sin él, la pantalla de
  «Ventas reales» muestra «El tablero de Rentabilidad todavía no está disponible: falta importarlo en este entorno»— o el
  ambiente **DEV** con la épica desplegada y los tableros importados:

  ```bash
  pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/rentabilidad --entorno staging
  ```

- **Personas y permisos** (en la organización de prueba):
  - **Administrador** con la sección **Rentabilidad** en edición: crea, edita y da de baja costos.
  - **Administración** con la sección en lectura: ve la lista sin botones.
  - **Operador** o **Consulta** sin la sección: ven «No tenés acceso a esta sección».
- **Datos a sembrar:**
  - Dos **empresas** (tiendas) de la misma organización.
  - Un producto con **neto $ 10.000** y **costo $ 6.000** en la empresa A (y el mismo producto en la B).
  - Una **factura confirmada** de 3 unidades a $ 10.000 (para que la línea quede con `costo_unitario`) y una
    **nota de crédito de devolución** sobre esa factura.
  - Una **factura anulada** y un **presupuesto** (no pueden contar en el margen real).

#### Pasos

1. **Cargar un costo adicional.** Con el Administrador, abrí `/rentabilidad` → pestaña **Costos
   adicionales** → **Nuevo costo adicional**: nombre «Envío», tipo **Porcentaje sobre el neto**, valor `5`,
   **Aplica a** = empresa A → **Guardar**. Tenés que ver el aviso «Costo «Envío» creado.» y la fila con
   **Empresa** = A, **Tipo** = «Porcentaje sobre el neto» y **Valor** = «5 %».
2. **Comprobar que el margen lo descuenta.** En `/rentabilidad` → **Por producto**, la tabla tiene una fila
   por producto y **Canal** (empresa): el producto con neto $ 10.000 y costo $ 6.000 tiene que mostrar
   **margen $ 3.500 (35 %)** en el canal A y **$ 4.000 (40 %)** en el B. En la base:

   ```sql
   select empresa_nombre, precio_neto, costo, costos_adicionales, margen, margen_pct, estado
     from analitica.margen_producto_canal
    where producto_nombre = 'Producto de prueba';
   ```

   `costos_adicionales` da 500 (= 5 % de 10.000) en la empresa A y 0 en la B.
3. **Costo por unidad.** Cargá «Envío fijo» con tipo **Monto por unidad** = `200`: el margen de la empresa A
   baja $ 200 por unidad y el de la B no cambia.
4. **Dar de baja.** Con **Dar de baja** en la fila: el costo sale de la lista y `costos_adicionales` vuelve a
   0; el margen queda igual al de MSF-120 (`neto − costo`). La fila **no se borra**: `activo` queda en `false`.
5. **Nombre repetido.** Creá otra vez «Envío» en la misma empresa: el formulario lo rechaza con «Ya hay un
   costo con ese nombre en <empresa>» (la base devuelve `23505`).
6. **Valor inválido.** Porcentaje `120` → «El porcentaje debe estar entre 0 y 100»; valor `-5` o texto no
   numérico → «Ingresá un valor mayor o igual a 0, por ejemplo 5 o 12,5.»; nombre vacío → «Ingresá un nombre
   para el costo.»
7. **Permisos.** Con Administración, la lista se ve pero **no** aparecen «Nuevo costo adicional», «Editar» ni
   «Dar de baja». Con Operador o Consulta, `/rentabilidad` muestra «No tenés acceso a esta sección» y **no**
   pide token.
8. **Cambio de empresa.** Con el formulario abierto, cambiá la empresa activa en la barra superior: el
   formulario se cierra con el aviso «Cambiaste de empresa: cerramos el formulario sin guardar…» y **no** se
   guarda nada bajo la empresa anterior.
9. **Margen real.** Confirmá una factura de 3 unidades a $ 10.000 con costo $ 6.000 y abrí `/rentabilidad` →
   **Ventas reales** con un rango que incluya la fecha: los totales del período tienen que dar **vendido
   $ 30.000**, **costo $ 18.000** y **margen $ 12.000 (40 %)**. En la base:

   ```sql
   select v.numero, l.cantidad, l.subtotal_sin_iva, l.costo_unitario, l.cotizacion
     from dominio.comprobantes_venta_lineas l
     join dominio.comprobantes_venta v on v.id = l.comprobante_id
    where v.estado = 'confirmada';
   ```

   `costo_unitario` = 6000 y `cotizacion` = el dólar vigente **en ese momento**.
10. **El costo guardado no se mueve.** Cambiá el costo del producto y la cotización **después** de confirmar:
    el margen real de esa venta no cambia (usa el `costo_unitario` guardado), mientras que el margen de lista
    de **Por producto** sí cambia.
11. **La nota de crédito resta.** Emití una nota de crédito de devolución sobre esa factura: las unidades, el
    vendido y el costo bajan en el mismo importe; el disparador
    `comprobantes_venta_lineas_costo_nota` copió `costo_unitario` y `cotizacion` de la línea original.
12. **Lo que no cuenta.** La factura anulada y el presupuesto no aparecen en **Ventas reales**, y una factura
    confirmada **antes** de la migración (sin `costo_unitario`) tampoco: no se inventa un costo.
13. **Los costos adicionales que se descuentan son los de hoy.** Cargá un costo nuevo y volvé al rango de la
    venta vieja: el margen real descuenta el costo vigente, no el de la fecha de la venta.

#### Resultado esperado

- **Given** una empresa sin costos adicionales, **when** se mira el margen de lista, **then** es exactamente
  `neto − costo`: la vista no cambia los valores de MSF-120.
- **Given** un costo del 5 % sobre el neto en la empresa A, **when** se calcula el margen, **then** es
  `neto − costo − 5 % del neto` en A y sigue igual en las demás empresas.
- **Given** un costo por unidad, **when** se dan de baja varios costos activos de la misma empresa, **then** se
  descuentan todos y, dados de baja, dejan de descontarse sin borrarse.
- **Given** una factura confirmada, **when** se cambia el costo o la cotización después, **then** el margen
  real no cambia (usa lo guardado) y las ventas sin costo guardado no figuran.
- **Given** una nota de crédito, **when** se calcula el margen real, **then** resta unidades, vendido, costo y
  costos adicionales.
- **Given** una persona sin la sección `rentabilidad`, **when** abre `/rentabilidad`, **then** ve «No tenés
  acceso a esta sección» y no se emite token.

#### Cómo automatizarlo

| Recorrido | Cobertura | Rótulo |
|---|---|---|
| Alta, edición, baja, nombre único, tipo/valor y efecto en el margen | pgTAP `supabase/tests/database/costos_adicionales_canal.test.sql` | — |
| Aislamiento entre organizaciones, empresas no accesibles y RLS | pgTAP `supabase/tests/database/costos_adicionales_aislamiento.test.sql` | — |
| Costo guardado, nota de crédito, líneas sin costo, estados | pgTAP `supabase/tests/database/rentabilidad_ventas_real.test.sql` | — |
| Aislamiento de la vista de ventas reales | pgTAP `supabase/tests/database/rentabilidad_ventas_real_aislamiento.test.sql` | — |
| Pantalla de costos: permisos, alta multiempresa, falla parcial, cambio de empresa | Vitest `apps/web/src/pages/rentabilidad/CostosAdicionales.test.tsx` | — |
| Pantalla de ventas reales: estados, error con reintento, acceso restringido | Vitest `apps/web/src/pages/rentabilidad/VentasReales.test.tsx` | — |
| Contrato del tablero (totales, tablas, nota, registro en `reportes.json`) | Vitest `apps/web/src/pages/rentabilidad/tableroVentasReales.contrato.test.ts` | — |
| Los cuatro reportes y la sección de costos con los tres roles | E2E `apps/web/e2e/rentabilidad-real-reportes-roles.e2e.ts` | `[MSF-741:T041]` |

```bash
pnpm test:db                                    # pgTAP (requiere pnpm dev:supabase)
pnpm --filter @platform/web test:e2e rentabilidad-real-reportes-roles
```

**Pendiente de automatizar:** el E2E `[MSF-741:T041]` está escrito pero **no se ejecutó** en el entorno de la
épica (sin Docker); requiere `pnpm dev:supabase` y **no monta Superset**: valida el marco, la pestaña y el
acceso contra la base. Tampoco se verificó contra un Superset real que los filtros nativos lleguen al tablero.

### Capturas pendientes

Las pestañas **Ventas reales** y **Costos adicionales** no tienen captura en `docs/producto/img/rentabilidad/`:
`pnpm docs:capturas` **no existe en esta rama** (vive en la rama no mergeada
`origin/docs/dataset-demo-y-capturas`, commit `78a94d97`), y el código de la épica tampoco está en `main`.
**Dueño:** cierre de MSF-192, cuando la épica esté mergeada y la herramienta disponible. No se inventan
capturas.

## Frontend

- Rutas: `/rentabilidad` (`RentabilidadResumen`), `/rentabilidad/productos` (`RentabilidadPorProducto`),
  `/rentabilidad/comparativo` (`RentabilidadComparativo`), `/rentabilidad/historia` (`RentabilidadHistoria`),
  `/rentabilidad/ventas-reales` (`RentabilidadVentasReales`) y `/rentabilidad/costos`
  (`RentabilidadCostosAdicionales`), en `apps/web/src/App.tsx`. Menú **Análisis**, ícono `Insights`.
- Pestañas: **Resumen**, **Por producto**, **Comparativo**, **Historia**, **Ventas reales** y **Costos
  adicionales**. «Por publicación de ML» no se monta (Etapa 2).
- El resumen usa `useConteoMargen` para el aviso y el estado vacío; si no hay productos con margen
  calculado muestra `EstadoVacio`, y si no hay reporte asignado o falla el montaje muestra `EstadoError`
  con reintento (`apps/web/src/pages/rentabilidad/index.tsx`).
- El diálogo `DialogoUmbral` se monta bajo demanda, lee el umbral vigente al abrir y mapea los códigos de
  la base a mensajes claros (`apps/web/src/lib/rentabilidad.ts`). Solo se ofrece con `edicion`.
- «Por producto» pasa el filtro inicial por `urlParams` al tablero: `?estado=bajo_o_negativo` o
  `?estado=negativo` se traducen a `native_filters` (rison) del filtro `NATIVE_FILTER-estado`
  (`apps/web/src/lib/rentabilidad.ts`). Cualquier otro valor se ignora.
- **Desvíos de F-REN-03 (MSF-555, límite permanente decidido en MSF-896):** el orden está fijo por menor margen (no hay selector
  «Mayor/Menor margen primero») y la búsqueda es un `filter_select` de Superset, no un campo de texto
  libre. La tabla no pagina en el cliente (`row_limit` 10000); el volumen esperado es de cientos de filas
  producto × tienda.
- «Cómo se calcula» toma las empresas activas de `useEmpresas`; no consulta una tabla nueva.
- **Comparativo** e **Historia** (MSF-127) son la misma pantalla con otro reporte: `useReportesAsignados`
  busca el reporte por nombre, `ReporteEmbebido` lo monta y el error con **Reintentar** remonta el tablero
  repitiendo el token. Detalle en
  [Comparativo e historia (MSF-127)](#comparativo-e-historia-msf-127).

## Tableros y operación de Superset

- YAML versionado en `infra/superset/dashboards/rentabilidad/`: base de datos lógica
  `Rentabilidad_analitica`, datasets `margen_producto_canal`, `rentabilidad_resumen_empresa`,
  `rentabilidad_consolidado`, `margen_comparativo_producto`, `margen_historico_producto_canal` y
  `rentabilidad_ventas_real`, charts y los dashboards `rentabilidad-resumen`, `rentabilidad-por-producto`,
  `rentabilidad-comparativo`, `rentabilidad-historia` y `rentabilidad-ventas-reales`.
- `infra/superset/dashboards/rentabilidad/reportes.json` registra los nombres que busca la pantalla:
  `Rentabilidad · Resumen`, `Rentabilidad · Por producto`, `Rentabilidad · Comparativo`,
  `Rentabilidad · Historia` y `Rentabilidad · Ventas reales`, todos con `seccion = 'rentabilidad'` y rol por
  defecto `administracion`. El Administrador no se lista porque tiene acceso incondicional.
- Importación (idempotente) desde `infra/superset/importar-dashboards.mjs`, usada por el despliegue:

  ```bash
  pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/rentabilidad --entorno staging
  pnpm superset:importar-dashboards -- --directorio infra/superset/dashboards/rentabilidad --entorno production
  ```

- Variables (solo en `.env`/secrets): `SUPERSET_ANALITICA_DB_HOST`, `SUPERSET_ANALITICA_DB_PASSWORD`,
  `SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` (server-side) y `SUPERSET_REPORTE_CREADO_POR`.
- El rol `superset_analitica` nace `nologin` y sin contraseña en la migración; el despliegue
  (`pnpm db:migrar:cloud`) le habilita login con la contraseña del entorno. Tiene `usage` en `analitica`,
  `select` en las vistas y `execute` en las dos funciones de apoyo.
- El detalle operativo de red, orígenes permitidos, permisos de `Guest` y UUIDs está en
  [Operar Superset](../operar-superset.md#tableros-de-rentabilidad-msf-120).

## Seguridad e aislamiento

- `dominio.rentabilidad_config`: RLS por organización y sección; `select` con lectura/edición,
  `insert`/`update` solo con edición, sin `DELETE`; `anon` sin privilegios.
- `dominio.producto_costos_historial` (MSF-127): RLS por organización y sección `rentabilidad`; solo
  `select` para `authenticated`; **sin políticas de escritura** (la escribe el disparador `security definer`);
  `anon` sin privilegios.
- `dominio.costos_adicionales_canal` (MSF-192): RLS por organización, empresa accesible y sección
  `rentabilidad` (`lectura` o `edicion`); solo `select` para `authenticated`; escriben las RPC
  `security definer`; `anon` sin privilegios. `costo_unitario` y `cotizacion` de
  `dominio.comprobantes_venta_lineas` quedan fuera del `select` de `authenticated`.
- `analitica.margen_producto_canal` (MSF-192) descuenta los costos adicionales; la función
  `analitica.costos_adicionales_de` revoca `execute` a `public`, `anon` y `authenticated` y solo la ejecuta
  `superset_analitica`.
- `analitica`: `revoke all` para `public`, `anon` y `authenticated`; solo `superset_analitica` lo usa. Las
  funciones nuevas de MSF-127 además revocan `execute` a `public`, `anon` y `authenticated`.
- Las vistas no aplican RLS dentro de Superset: el aislamiento depende de la cláusula `rls` del guest
  token. Por eso **toda vista nueva de `analitica` debe exponer `organizacion_id`**.
- **Secreto de costos (MSF-127):** los importes de la historia de costos y del margen histórico no salen por
  Actividad (que sigue registrando «Cambió el costo de X» sin importes) ni por ninguna vista o función
  legible por `authenticated` sin la sección `rentabilidad`; los RPC de costo no cambiaron de firma.
- Las pruebas `supabase/tests/database/rentabilidad_aislamiento.test.sql` y
  `rentabilidad_permisos.test.sql` cubren dos organizaciones, 403 sin sección y la matriz de roles.
- Revisión de cierre (T031): RLS/grants de tabla y RPC, `anon` sin acceso, esquema `analitica` cerrado,
  rol de Superset y token por sección; guardas en `rentabilidad_superficie.test.sql` y
  `rls_en_toda_tabla`.
- Revisión de cierre de MSF-127 (T022, FR-016): la superficie nueva (`margen_comparativo_producto`,
  `margen_historico_producto_canal`, `costo_en_fecha`, `cotizacion_cercana`,
  `dominio.producto_costos_historial` y el disparador) se revisó en las migraciones `20270111100000`–
  `20270111110100`: sin hallazgos nuevos ni cambios de código.

## Pruebas

| Prueba | Qué cubre |
|---|---|
| `supabase/tests/database/rentabilidad_margen.test.sql` | Fórmula, conversión USD/ARS, sin fila, bordes de estado, umbral y evento. |
| `supabase/tests/database/rentabilidad_permisos.test.sql` | RPC del umbral, matriz de roles y bloqueo optimista. |
| `supabase/tests/database/rentabilidad_aislamiento.test.sql` | Dos organizaciones, token con `rls` y 403 sin sección. |
| `supabase/tests/database/rentabilidad_consolidado.test.sql` | Ponderación Σ márgenes ÷ Σ netos y coherencia del conteo. |
| `supabase/tests/database/rentabilidad_por_producto.test.sql` | Un producto en dos tiendas = dos filas, estados, filtros y orden. |
| `supabase/tests/database/rentabilidad_comparativo.test.sql` (MSF-127) | Comparabilidad (≥ 2 empresas), diferencia en pp (40 % vs 33,3 % → 6,7), mejor/peor con desempate por nombre, exclusiones, valores iguales a la vista base, `anon`/`authenticated` sin acceso y rol de Superset de solo lectura. |
| `supabase/tests/database/rentabilidad_comparativo_aislamiento.test.sql` (MSF-127) | Dos organizaciones y token rechazado (403) para roles sin `rentabilidad`. |
| `supabase/tests/database/rentabilidad_historia.test.sql` (MSF-127) | Disparador (alta, cambio y mismo costo sin fila), siembra, `costo_en_fecha`, `cotizacion_cercana` con empate, USD se mueve y ARS queda plano, varias cargas el mismo día, exclusiones y acceso. |
| `supabase/tests/database/rentabilidad_historia_aislamiento.test.sql` (MSF-127) | Dos organizaciones, 403 sin sección y secreto de costos para roles sin `rentabilidad` y para `anon`. |
| Vitest `apps/web/src/pages/rentabilidad/*.test.tsx` y `lib/rentabilidad.test.ts` | Tarjetas, aviso, navegación, estados, diálogo, permisos y ocultación de ML. |
| Vitest `apps/web/src/pages/rentabilidad/Comparativo.test.tsx` y `Historia.test.tsx` (MSF-127) | Pestañas: error y reintento, acceso restringido, sin Mercado Libre, teclado/lector y que cambiar la empresa de la barra superior no altera el tablero. |
| Vitest `apps/web/src/pages/rentabilidad/tableroComparativo.contrato.test.ts` y `tableroHistoria.contrato.test.ts` (MSF-127) | Contrato de los YAML: columnas de las tablas, contador «N productos», estados vacíos con motivo de negocio, filtros nativos, serie por empresa y registro en `reportes.json`. |
| `apps/web/e2e/rentabilidad-roles.e2e.ts` | Administrador edita el umbral, Administración lee, Operador/Consulta restringidos (SC-008); desde MSF-127 recorre además `/rentabilidad/comparativo` y `/rentabilidad/historia` (SC-007). |
| `apps/web/e2e/rentabilidad-real-reportes-roles.e2e.ts` (MSF-192) | `[MSF-741:T041]`: los cuatro reportes de ventas, `/rentabilidad/ventas-reales` y la sección de costos con Administrador, Administración y Operador/Consulta. |

El E2E con roles está **escrito pero no ejecutado** en el entorno del desarrollo (sin Docker); requiere
`pnpm dev:supabase` y se corre con `pnpm --filter @platform/web test:e2e rentabilidad-roles`. No monta
Superset: valida aviso, diálogo y acceso contra la base real. Ver [E2E de la app](../e2e-app.md).

## Reversión

Las migraciones son aditivas y su camino de vuelta está en el encabezado de cada una. Se aplica en una
migración posterior, nunca en el PR que crea los objetos: quitar las vistas de `analitica` y el esquema,
las RPC del umbral y del conteo, `dominio.rentabilidad_config` (exportar antes los datos) y
`public.reportes.seccion`, y restaurar `resolver_organizacion_reporte` de la spec 007. Para deshacer la
épica completa: `git revert -m 1` del merge.

Para MSF-127, la reversión de cada migración está en su encabezado; el camino completo para deshacer la épica
es (migración posterior, nunca en el PR que crea los objetos):

```sql
drop view analitica.margen_historico_producto_canal;
drop view analitica.margen_comparativo_producto;
drop function analitica.costo_en_fecha(uuid, uuid, timestamptz);
drop function analitica.cotizacion_cercana(uuid, timestamptz);
drop trigger producto_costos_historial on dominio.producto_costos;
drop function private.registrar_costo_historial();
drop table dominio.producto_costos_historial;  -- exportar antes los datos
```

Además hay que borrar las filas de `public.reportes` de «Comparativo» y «Historia». La tabla de historia de
costos es el único objeto de MSF-127 que **guarda datos**: exportala antes de borrarla.

Para MSF-192, la reversión de cada migración está en su encabezado; el camino completo es (migración
posterior, nunca en el PR que crea los objetos):

```sql
drop view analitica.rentabilidad_ventas_real;
drop function analitica.costos_adicionales_de(uuid, numeric);
drop trigger comprobantes_venta_lineas_costo_nota on dominio.comprobantes_venta_lineas;
drop function private.copiar_costo_linea_nota();
alter table dominio.comprobantes_venta_lineas
  drop column cotizacion, drop column costo_unitario;
drop function public.dar_baja_costo_adicional(uuid);
drop function public.guardar_costo_adicional(uuid, uuid, text, text, numeric);
drop function public.listar_costos_adicionales(uuid);
drop table dominio.costos_adicionales_canal;  -- exportar antes los datos
-- restaurar public.confirmar_comprobante y analitica.margen_producto_canal con su definición previa
```

Además hay que borrar la fila de `public.reportes` de «Ventas reales» y restaurar
`public.confirmar_comprobante` y la vista `margen_producto_canal` a su versión de MSF-120. La tabla de
costos adicionales **guarda datos**: exportala antes de borrarla.

## Pendientes y deuda trazada

| Pendiente | Dueño / seguimiento |
|---|---|
| Verificar en un Superset real la importación de los tableros y el filtro inicial desde el aviso. | Cierre de MSF-120 (SC-003/SC-009) |
| Ejecutar el E2E de tres roles con el stack local. | MSF-499 / cierre de MSF-120 |
| Selector de orden «Mayor/Menor margen primero» y búsqueda de texto libre. Límite permanente de Superset (no se implementa). | MSF-555 / MSF-896 |
| Ponderar el consolidado por stock o ventas reales. | MSF-192 |
| Confirmar si Administración debe ver los tableros y si Consulta debe ver costos. | Cliente / producto |
| Dónde viven los eventos de Actividad (F-AUD-01 no está cargada en Jira). | Plataforma / producto |
| Verificar en un Superset real la importación de «Comparativo» y «Historia» y el selector de producto del histórico. | Cierre de MSF-127 |
| Capturas a 320/768/1440 px y revisión visual de la pestaña «Comparativo» (`pantallas:capturar` toma un solo viewport y la pestaña no está en el prototipo). | MSF-570 (seguimiento de F-REN-06) |
| Ejecutar el E2E con los dos tableros nuevos (MSF-569, ya escrito). | Cierre de MSF-127 |
| Columnas y series de cuentas de Mercado Libre en los dos tableros. | Épica de Mercado Libre (Etapa 2) |
| Validar con el cliente los márgenes de ejemplo de los escenarios (40 % contra 33,3 %). | Producto (AGE-1102) |
| Verificar en un Superset real el tablero «Ventas reales» y los costos adicionales descontados en los otros cuatro. | Cierre de MSF-192 |
| Capturas de **Ventas reales** y **Costos adicionales**: `pnpm docs:capturas` no existe en esta rama. | Cierre de MSF-192 |
| Ejecutar el E2E `rentabilidad-real-reportes-roles.e2e.ts` (`[MSF-741:T041]`) con el stack local. | Cierre de MSF-192 |

## Después de costos fijos (MSF-469, F-GAS-03)

Cuatro vistas nuevas de `analitica` (`costos_fijos_empresa_mes`, `ventas_netas_empresa_mes`, `margen_despues_costos_fijos`, `margen_costos_fijos_empresa_mes`) y la función `analitica.bandera_activa(text)`, detrás de la bandera `margen_costos_fijos`. **No se redefinió** `analitica.margen_real_categoria` ni `analitica.rentabilidad_ventas_real`: la medida se apoya en ellas y suma `tasa_fija`, `cargo_costos_fijos`, `margen_despues_fijos` y `margen_despues_fijos_pct`. Pestaña `pages/rentabilidad/CostosFijos.tsx` (la ruta redirige a `/rentabilidad` con la bandera apagada), `PestanasRentabilidad` (suma la pestaña solo con la bandera) y tablero `Rentabilidad · Después de costos fijos` (`reportes.filtro_empresa = true`). Fórmula, seguridad y reversión: [Gastos de la empresa](../gastos.md#margen-despues-de-costos-fijos-fase-3-f-gas-03).

Rentabilidad de productos suma la ganancia sobre el costo, el mínimo de margen y la marca «Bajo el mínimo» (columna «Ganancia s/ costo» y filtro «Mínimo de margen» en el tablero «Por producto»; vista `analitica.margen_producto_canal`). Detalle en [Protección de margen](../proteccion-margen.md).
