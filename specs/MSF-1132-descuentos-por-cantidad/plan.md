# Plan: Descuentos por cantidad (MSF-1132)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md) · **Estado**: spec redactada, sin implementar.

## Enfoque

- **Dos tablas y un motor único**: catálogo de conceptos por organización y escalas por producto con valores propios nulos = general. El precio de línea se resuelve en el motor existente (`private.precio_para_calculo` / `precio_linea_venta`), que gana una rama «escala por cantidad» detrás de **una sola función** (`private.descuento_escala_aplicable`), punto de enganche del tope de MSF-1088.
- **Paridad primero**: con un producto sin escalas el motor devuelve lo mismo que hoy (prueba de paridad contra una copia del cálculo anterior, como en `precio_lista_cliente.test.sql`).
- **Orden por riesgo**: 1) catálogo (F-PRE-26), 2) escalas, conversión y motor (F-PRE-27, la de más riesgo: precios reales), 3) aviso de cambio general (F-PRE-28), 4) vista de todos los productos (F-PRE-29), 5) cierre. Cada fase se implementa y se mergea por separado.

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

| Objeto | Esquema | Por qué |
|---|---|---|
| `conceptos_escala`, `producto_escalas`, columnas nuevas de `comprobantes_venta_lineas` | `dominio` | Datos de negocio del producto |
| RPC `guardar_concepto_escala`, `eliminar_concepto_escala`, `listar_conceptos_escala`, `guardar_escalas_producto`, `contar_impacto_concepto`, `listar_impacto_concepto`, `aplicar_cambio_concepto`, `listar_escalas_productos`, `contar_escalas_productos` | `public` | Superficie de ejecución sin datos propios |
| `descuento_escala_aplicable`, `escala_para_linea` (cambia), validadores y disparadores | `private` | Sin `execute` para `anon`/`authenticated` |

## Migraciones (aditivas; la máxima hoy es `20270609000000`; se propone `20270611…` y se renumera al integrar con `verificar-migraciones --estricto`)

| Migración | Fase | Contenido |
|---|---|---|
| `20270611000000_conceptos_escala.sql` | 1 | Tabla, `check`, único normalizado, RLS, grants (incl. `service_role`), RPC de alta/edición/baja/listado, Actividad |
| `20270611000100_conceptos_escala_exportacion_total.sql` | 1 | Las dos tablas en `private.conjuntos_exportacion_total()` partiendo de la última versión vigente en `origin/dokploy` (T4/T6); la tabla de escalas se declara en la fase 2 |
| `20270611000200_producto_escalas.sql` | 2 | Tabla `producto_escalas` (FK compuestas, `on delete restrict` al concepto), disparador de unicidad efectiva, `guardar_escalas_producto`, columnas de snapshot en la línea (con `check`), exportación total |
| `20270611000300_escalas_motor_precio.sql` | 2 | `descuento_escala_aplicable`, `escala_para_linea` por cantidad, extensión de `precio_para_calculo` / `precio_linea_venta` (columnas nuevas al final, mismas firmas con valores por omisión), snapshot en `guardar_lineas_comprobante`, `precio_final_publico_escala` por cantidad |
| `20270611000400_escalas_conversion.sql` | 2 | Conversión x5/x10/x50 → escalas propias (aborta si algún neto difiere al centavo, cuenta los no convertibles); `guardar_precios_escala` pasa a convertir (RF-DQ-6) |
| `20270611000500_concepto_cambio_general.sql` | 3 | `contar_impacto_concepto`, `listar_impacto_concepto`, `aplicar_cambio_concepto` |
| `20270611000600_escalas_listado.sql` | 4 | `listar_escalas_productos`, `contar_escalas_productos` e índices de apoyo |

Una migración por fase: ninguna ya mergeada se amplía después. **Antes del merge de la fase 2**: consulta de verificación en cada entorno (cuántos precios x5/x10/x50 hay, cuántos no se convierten); si hay no convertibles se informa al dueño (S2).

Reversión (documentada, no ejecutada en este PR): `drop function` de las RPC y de las funciones `private`, restaurar los cuerpos anteriores del motor (de `20270348000100`), `drop` de las columnas de snapshot y de las dos tablas en una migración posterior, exportando antes los datos; la tabla heredada `producto_precios_escala` no se toca, por lo que se puede volver a precios fijos.

## Piezas fuera de la base (`apps/web`)

- `components/productos/EscalasPrecio.tsx` se reescribe como tarjeta de escalas por concepto (filas, valores propios, precio c/u, «+ Agregar escala», «Guardar escalas»); `lib/escalas.ts` y `escalasPrecio.ts` se reemplazan por `lib/escalasCantidad.ts` (cálculo espejo del precio c/u, solo informativo: la autoridad es la base).
- Diálogo «Conceptos…» y aviso de cambio general (tres opciones, lista «uno por uno» con buscador y carga por tandas).
- Vista «Descuentos por cantidad» en `pages/productos/` (ruta lazy, cuarta vista del listado), con `MiniaturaProducto`, carga infinita con `IntersectionObserver` y «Cargar más».
- Adaptaciones: `ventasLineas.ts` (texto de la escala en la línea y la nota de crédito), `LineasComprobante`, tienda (`tiendaPedido.ts`, `tiendaPreciosCliente.ts`, `LineaLista.tsx`: dejan de depender del tipo de cliente), `ProductoAlta` y `ProductosCarga`, importación de productos (`importacion-productos.ts`, workers) y `supabase/functions/api-v1` / `entregar-webhook` / `openapi.json` solo si dependen de columnas que cambian de significado (se verifica en T-fase 2 y se declara en el PR).
- Ayuda y manual (`ayuda/contenidos/…`, `manualPorDestino.ts`, capturas con `pnpm docs:capturas`), `docs/precios.md` y `docs/tecnico/` (nuevo `descuentos-por-cantidad.md`), roadmap.
- Sin `kestra`, `superset` ni `workers` nuevos.

## RLS, permisos y grants

- Tablas: RLS por organización y `private.nivel_seccion('productos') >= lectura` para `select`; sin políticas de `insert`/`update`/`delete`; `revoke all` a `public`/`anon`/`authenticated` y `grant select` solo a `authenticated`; `grant … to service_role` (T1).
- RPC: `security definer`, `search_path = ''`, `revoke … from public, anon`, `grant execute … to authenticated`; nivel y organización dentro (`42501`); errores indistinguibles entre ajeno e inexistente; listas acotadas (RF-DQ-8); el conteo de impacto y el cambio general exigen `edicion`.
- Actividad: eventos `concepto_escala.creado|editado|eliminado` y `concepto_escala.cambio_general_aplicado` (conteos, sin importes), declarados en el seed de `registro_inalterable.test.sql`.

## Pruebas previstas (por riesgo)

- **pgTAP**: `conceptos_escala`, `producto_escalas`, `escalas_conversion` (antes = después al centavo, USD, no convertibles), `escalas_motor_precio` (paridad sin escalas, cantidad, lista del cliente, promoción, snapshot, nota de crédito, `guardar_precios_escala`), `concepto_cambio_general`, `escalas_listado`, `escalas_seguridad` (dos organizaciones, `anon`, `lectura`, `search_path`, topes de lista) y guardianes `rls_en_toda_tabla`, `privilegios_anon_endurecidos`, `exportacion_total`.
- **Vitest**: tarjeta de escalas, «Conceptos…», aviso (tres opciones y cancelar), vista nueva (carga infinita, filtro, ventana), cambio de empresa (no cierra nada), axe a 320/768/1440 px, cobertura de ayuda y `manual.test`.
- **E2E**: `apps/web/e2e/descuentos-por-cantidad.e2e.ts` (concepto → escala en un producto → cambio de general con aviso → venta de una cantidad que alcanza la escala).
- **Checks del repo**: `pnpm der:check`, `matriz:check`, `ui:empresas:check`, `estilos:check`, `tareas:check`, `docs:check`, `verificar-migraciones --estricto`, `prepush`.

## Riesgos

- Conversión de precios reales (fase 2): verificación previa por entorno y aborto si hay diferencia.
- Dos ramas que redefinen `conjuntos_exportacion_total()`: rebasar sobre la vigente antes de cada merge.
- Motor compartido: cambios con firmas retrocompatibles y paridad probada; la guarda de precios desactualizados no detecta escalas (limitación MSF-970).
