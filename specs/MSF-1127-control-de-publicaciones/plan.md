# Plan: Control de publicaciones de Mercado Libre (MSF-1127)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Estado**: spec redactada, sin implementar.

## Enfoque

- **Registro simple escrito por RPC**: tres tablas en `dominio`; la pantalla lista, filtra, totaliza y exporta. Nada mueve el stock ni depende de la integración con Mercado Libre.
- **Calculado al leer**: la productividad es SQL sobre `publicaciones_control`; no se guarda ningún total.
- **Orden por riesgo**: 1) modelo y escritura (F-MLP-08), 2) historial (F-MLP-09), 3) productividad (F-MLP-10), 4) exportar/importar (F-MLP-11, la de más superficie de abuso), 5) cierre. Cada fase se implementa y se mergea por separado (`/speckit-implement` fase por fase).

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

| Objeto | Esquema | Por qué |
|---|---|---|
| `cuentas_control_publicaciones`, `publicaciones_control`, `bitacora_control_publicaciones` | `dominio` | Datos de negocio de la empresa |
| RPC `guardar_publicacion_control`, `personas_control_publicaciones`, `listar_publicaciones_control`, `contar_publicaciones_control`, `listar_historial_control`, `productividad_control`, `exportar_publicaciones_control`, `validar_importacion_control`, `importar_publicaciones_control`, `sugerir_cuentas_control` | `public` | Superficie de ejecución sin datos propios |
| Funciones de apoyo (normalizar referencia, resolver persona, registrar historial) | `private` | Sin `execute` para `anon`/`authenticated` |

## Migraciones (aditivas; ventana a verificar con `node scripts/verificar-migraciones.mjs --estricto`, la máxima al renumerar era `20270612000100`; se propone `20270613…` y se renumera al integrar)

| Migración | Fase | Contenido |
|---|---|---|
| `20270613000000_control_publicaciones.sql` | 1 | Tres tablas con `unique (empresa_id, id)` en cuentas y `unique (id, empresa_id)` en publicaciones, FK compuestas (cuenta–empresa, historial–publicación, producto–organización), checks, índices (incl. `historial (persona_id, tipo, created_at desc)`), único parcial de referencia, RLS, grants exactos (incl. `service_role`), triggers de inmutabilidad del historial y de `organizacion_id`/`empresa_id`/`cargado_por`/`fecha`/`created_at` |
| `20270613000100_control_publicaciones_rpc.sql` | 1 | `guardar_publicacion_control` (alta, edición, cuenta nueva, historial, tope de altas), `sugerir_cuentas_control`, `personas_control_publicaciones`, funciones `private` |
| `20270613000200_control_publicaciones_exportacion_total.sql` | 1 | Decide cada columna de las tres tablas con `exportar = true` en `private.exportacion_total_columnas` (desde MSF-817 la función lee esa lista blanca: no se redefine `conjuntos_exportacion_total()`; trampas T4/T6) |
| `20270613000300_control_publicaciones_consulta.sql` | 1 | `listar_publicaciones_control`, `contar_publicaciones_control` |
| `20270613000350_control_publicaciones_historial_consulta.sql` | 2 | `listar_historial_control` |
| `20270613000355_control_publicaciones_productividad.sql` | 3 | índice `(organizacion_id, empresa_id, cargado_por, fecha)` y `productividad_control` |
| `20270613000400_control_publicaciones_importacion.sql` | 4 | `exportar_*`, `validar_importacion_control`, `importar_publicaciones_control`, tope por persona sobre el historial |

El orden del Registro es `fecha desc, created_at desc, id desc` (lo recién cargado queda arriba) y el cursor lleva los tres valores. Una migración por fase: ninguna ya mergeada se amplía después. Los topes de uso se calculan sobre el propio historial: **no hay tabla de contadores** (no se reutiliza el cupo de IA ni el de accesos de cliente, que son de otro dominio).

Reversión (documentada, no ejecutada en este PR): `drop function` de las RPC y `drop table` de las tres tablas en una migración posterior, exportando antes los datos.

## Piezas fuera de la base (`apps/web`)

- `pages/mercado-libre/control-publicaciones/` (ruta lazy bajo Mercado Libre, tres pestañas), `lib/controlPublicaciones.ts` y hooks; `SelectorEmpresas` con `unica` (ya existía: no se extiende); diálogo con buscador de producto, `MiniaturaProducto`, `FiltroEmpresa` y `SelectorEmpresas`; entrada por el menú Canales (el botón en la pantalla de publicaciones queda para cuando exista esa pantalla); carga infinita con `IntersectionObserver` y «Cargar más».
- `lib/exportarPublicacionesControl.ts` (patrón de `exportarClientes.ts`, con neutralización de fórmulas) y `lib/importarPublicacionesControl.ts` (`read-excel-file`, tamaño y extensión antes de parsear; el tope de filas apenas leída la hoja, antes de enviar nada al servidor).
- Ayuda de la pantalla (`ayuda/contenidos/…`, `manualPorDestino.ts`), manual de usuario con capturas (`pnpm docs:capturas`), `docs/` de plataforma y entrada del roadmap.
- Sin `kestra`, `superset` ni `workers`; sin cambios en `openapi/*.json` (RPC del panel).

## RLS, permisos y grants

- Tablas: RLS por `organizacion_id`, `empresa_id in (select private.empresas_accesibles())` y `private.nivel_seccion('mercado_libre') >= lectura` para `select`; sin políticas de `insert`/`update`/`delete`; `revoke all` a `public`/`anon`/`authenticated` y `grant select` solo a `authenticated`; `grant … to service_role` (T1).
- RPC: `revoke … from public, anon`, `grant execute … to authenticated`; nivel y empresa se comprueban adentro (`42501`); errores indistinguibles entre «no existe» y «no es tuyo».
- Actividad: `publicacion_control.exportada|importada` con conteos, declarados en el seed de `registro_inalterable.test.sql`.

## Pruebas previstas (por riesgo)

- **pgTAP**: `publicaciones_control_rpc`, `_historial`, `_consulta`, `_importacion`, `_seguridad` (dos organizaciones, dos empresas, `anon`, `search_path`, `lectura` sin escritura, stock intacto) y los guardianes `rls_en_toda_tabla`, `privilegios_anon_endurecidos`, `exportacion_total`.
- **Vitest**: diálogo, pestañas, carga infinita, cambio de empresa con diálogo y vista previa abiertos, exportación (fórmulas neutralizadas), importación (límites, errores por fila), axe a 320/768/1440 px, cobertura de ayuda y `manual.test`.
- **E2E**: `apps/web/e2e/control-publicaciones.e2e.ts` (registrar, editar, historial, productividad); importar un archivo pequeño.
- **Checks del repo**: `pnpm der:check`, `matriz:check`, `ui:empresas:check`, `estilos:check`, `docs:check`, `verificar-migraciones --estricto`, `prepush`.

## Riesgos

- Dos ramas que redefinen `conjuntos_exportacion_total()`: rebasar sobre la vigente antes del merge.
- Rendimiento de la productividad: índice `(organizacion_id, empresa_id, cargado_por, fecha)`; la medición con unos 50.000 registros corre como pgTAP con tope de 2 s antes de cerrar la fase 3 (ver el punto siguiente).
- La Productividad es un agregado con una fila por persona, no una lista de registros: se ve completa y no usa carga infinita (excepción a la regla de listados, acotada por la cantidad de personas). La medición de rendimiento corre como pgTAP con ~50.000 publicaciones (`publicaciones_control_productividad.test.sql`), con tope de 2 segundos.
