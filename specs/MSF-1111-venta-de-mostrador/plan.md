# Plan: Venta de mostrador (MSF-1111)

**Spec:** [`spec.md`](./spec.md) · **Decisiones:** [`decisiones.md`](./decisiones.md) · **Alcance de entrega:** `refine` y `supabase`.

## Estructura

- `supabase/migrations/<ventana libre mayor a la de origin/dokploy>_mostrador_busqueda_y_stock.sql`: una migración aditiva con `private.stock_mostrador(...)`, `public.buscar_productos_mostrador` y `public.stock_de_venta_mostrador`. Reversión en el encabezado: `drop function` de las tres (sin tablas que tocar).
- `apps/web/src/lib/ventasMostrador.ts`: clientes de las dos RPC, `marcaDeStock`, `esBusquedaPorLector` (13 dígitos exactos), `precioConIva`, mensajes.
- `apps/web/src/components/ventas/`: `LectorCodigoBarras` pasa a campo de búsqueda con lista de sugerencias (`BuscadorMostrador`, patrón combobox accesible) y `MarcaStock` (chip con texto de estado).
- `apps/web/src/pages/ventas/mostrador.tsx`: columna Stock, cantidad editable, «Quitar», aviso, **Cobrar** frenado, totales con IVA.
- Documentación: `docs/tecnico/ventas-mostrador.md`, `docs/ventas-mostrador.md`, `docs/producto/ventas-mostrador.md`, ayuda y `manualPorDestino.ts`, capturas.

## Decisiones técnicas

1. **Función `private.stock_mostrador(p_org, p_empresa, p_producto, p_deposito)`**: calcula `disponible = greatest(cantidad − reservado, 0)` y el estado con la regla de `estado_stock` (D6). Sin grant a `authenticated`/`anon`; la usan las dos RPC (D2b-c). El depósito de una sugerencia se obtiene reutilizando la resolución que ya hace `guardar_lineas_comprobante` para una línea sin depósito (se extrae a una función `private` si hoy está en línea, sin cambiar su comportamiento).
2. **`buscar_productos_mostrador(p_empresa_id uuid, p_q text, p_limite int default 8)`** devuelve `producto_id, nombre, sku, codigo_web, codigo_barras, precio_con_iva, disponible, estado_stock`. Basada en `buscar_productos_global` (normalización, `pg_trgm` calificado, umbral) con SKU, código web y barras sumados y patrón escapado. `security definer`, `search_path = ''`, guardas de D2b.
3. **Precio de la sugerencia (riesgo del plan):** T001 identifica la función del motor de precios (`private.precio_para_calculo`/`precio_linea_venta`) y confirma si se puede invocar sin comprobante con cliente Consumidor final, la empresa y 1 unidad. Si no, se extrae su núcleo a una función `private` que usan el guardado de líneas y la búsqueda (nunca un cálculo paralelo). CA-VTA-40-6 verifica la igualdad con la línea.
4. **`stock_de_venta_mostrador(p_comprobante_id uuid)`** devuelve `linea_id, producto_id, deposito_id, disponible, estado_stock`; exige el mismo acceso que `guardar_lineas_comprobante` y borrador (D4).
5. **Pantalla:** estado único de la venta con cola serializada para alta, cantidad y quitar (extiende la cola de escaneos). El stock se pide con `useQuery` por `(empresaId, comprobanteId, version)`; al cambiar de empresa la clave cambia y se descarta lo viejo. Cantidad: se guarda en `blur`/Enter y con −/+; validación entera ≥ 1 en el cliente y la base repreciando. Totales: `total_con_iva` de la base; precio y subtotal con IVA derivados de `alicuota_porcentaje` solo para mostrar.
6. **Buscador:** consulta con retardo de 250 ms y mínimo de 2 caracteres, ignora respuestas viejas (por texto y empresa), cierra con Esc, `role="combobox"`/`listbox`, navegación con flechas. Texto de 13 dígitos + Enter va directo al escaneo exacto (D11).
7. **Estilos:** solo valores del tema (`pnpm estilos:check`); el `Chip` de estado con color + texto.

## Pruebas por riesgo

- pgTAP (TDD primero): `ventas_mostrador_busqueda.test.sql` y `ventas_mostrador_stock.test.sql` (guardas, aislamiento por organización y empresa, depósito, tope, normalización, patrón escapado, `anon`). Respetar trampas T2/T7: sin `:'var'` dentro de `$$`, fechas de Buenos Aires.
- Vitest: buscador, marcas, cantidad, quitar, aviso y **Cobrar** frenado, cambio de empresa, regresión de F-VTA-31 (suite existente, con los tests de «menos de 13 dígitos» y de totales actualizados).
- E2E (un solo flujo): buscar → agregar sin stock → aviso → quitar → cobrar; omitido sin stack local como el existente.

## Orden de fases
1. Base y búsqueda (US1). 2. Stock y cobro frenado (US2). 3. Cantidad, quitar y presentación (US3). 4. Cierre y documentación. Un PR por historia según la regla del repo.

## Constitución y reglas
Principio VII: RPC de plataforma en `public`, ninguna tabla nueva. Principio VIII: empresa activa declarada en la matriz y con test. RLS sin cambios; sin service-role en el navegador. `pnpm der:check` en verde (sin cambios de esquema).
