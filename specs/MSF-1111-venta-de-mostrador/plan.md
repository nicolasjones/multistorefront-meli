# Plan: Venta de mostrador (MSF-1111)

**Spec:** [`spec.md`](./spec.md) · **Decisiones:** [`decisiones.md`](./decisiones.md) · **Alcance de entrega:** `refine` y `supabase`.

## Estructura

- **Una migración por PR** (ventana libre mayor a la máxima de `origin/dokploy` al abrirlo; nunca se edita una ya mergeada), cada una con su reversión de `drop function` en el encabezado: (1) `…_mostrador_stock_base.sql` con `private.stock_mostrador` y `private.deposito_mostrador` (PR de MSF-1112); (2) `…_mostrador_busqueda.sql` con `public.buscar_productos_mostrador` (PR de MSF-1112); (3) `…_mostrador_stock_de_venta.sql` con `public.stock_de_venta_mostrador` (PR de MSF-1113, la última historia). La fase 1 va en el PR de MSF-1112.
- `apps/web/src/lib/ventasMostrador.ts`: clientes de las dos RPC, `marcaDeStock`, `esBusquedaPorLector` (13 dígitos exactos), `precioConIva`, mensajes.
- `apps/web/src/components/ventas/`: `LectorCodigoBarras` pasa a campo de búsqueda con lista de sugerencias (`BuscadorMostrador`, patrón combobox accesible) y `MarcaStock` (chip con texto de estado).
- `apps/web/src/pages/ventas/mostrador.tsx`: columna Stock, cantidad editable, «Quitar», aviso, **Cobrar** frenado, totales con IVA.
- Documentación: `docs/tecnico/ventas-mostrador.md`, `docs/ventas-mostrador.md`, `docs/producto/ventas-mostrador.md`, ayuda y `manualPorDestino.ts`, capturas.

## Decisiones técnicas

1. **Función `private.stock_mostrador(p_org, p_empresa, p_producto, p_deposito)`** (sin grant a `authenticated`/`anon`): calcula `disponible = greatest(cantidad − reservado, 0)` y el estado con la regla de `estado_stock` (D6). Sin grant a `authenticated`/`anon`; la usan las dos RPC (D2b-c). El depósito de una sugerencia lo da `private.deposito_mostrador(p_org, p_empresa)`, función nueva que replica la resolución en línea de `guardar_lineas_comprobante` (depósito principal que vende para la empresa, vía `depositos_empresas`) **sin tocar esa función**; un pgTAP prueba la igualdad con lo que la línea guarda (CA-VTA-41-7). El estado «a pedido» sale de `productos.disponibilidad_manual`, como `a_pedido` de la línea (D7b).
2. **`buscar_productos_mostrador(p_empresa_id uuid, p_q text, p_limite int default 8)`** devuelve `producto_id, nombre, sku, codigo_web, codigo_barras, precio_con_iva, disponible, estado_stock`. Basada en `buscar_productos_global` (normalización, `pg_trgm` calificado, umbral) con SKU, código web y barras sumados y patrón escapado. `security definer`, `search_path = ''`, guardas de D2b.
3. **Precio de la sugerencia:** `private.precio_linea_venta(producto, empresa, tipo_cliente, 1, descuento, ahora, true, cliente_id)` (el envoltorio que usa el guardado, con la compuerta de sesión `precio_sesion_alcanza`: si no pasa, el precio de la sugerencia es nulo y la pantalla muestra «—»), con el cliente «Consumidor final» de la organización (`es_consumidor_final`, no archivado) para `tipo`, `descuento` y `cliente_id`; IVA con la regla del guardado (`alicuota_exenta` = 0, redondeo de línea). No se extrae ni se redefine nada. Sin Consumidor final no hay precio y la pantalla ya avisa que no se puede vender.
4. **`stock_de_venta_mostrador(p_comprobante_id uuid)`** devuelve `linea_id, producto_id, deposito_id, disponible, estado_stock`; exige `private.nivel_ventas_en_empresa(empresa del comprobante) = 'edicion'` y borrador, y devuelve un único `42501` para ajeno, inexistente o confirmado (D2b, desvío deliberado de `PT404`/`PT409`).
5. **Pantalla:** estado único de la venta con cola serializada para alta, cantidad y quitar (extiende la cola de escaneos). El stock se pide con `useQuery` por `(empresaId, comprobanteId, version)`; al cambiar de empresa la clave cambia y se descarta lo viejo. Cantidad: se guarda en `blur`/Enter y con −/+; validación entera de 1 a 9 999 999 y hasta 200 líneas en el cliente (la base lo vuelve a validar) y la base repreciando. Totales: `total_con_iva` de la base; precio y subtotal con IVA derivados de `alicuota_porcentaje` solo para mostrar.
6. **Buscador:** consulta con retardo de 250 ms y mínimo de 2 caracteres, ignora respuestas viejas (por texto y empresa), cierra con Esc, `role="combobox"`/`listbox`, navegación con flechas. Texto de 13 dígitos + Enter va directo al escaneo exacto (D11).
7. **Estilos:** solo valores del tema (`pnpm estilos:check`); el `Chip` de estado con color + texto.

## Pruebas por riesgo

- pgTAP (TDD primero): `ventas_mostrador_busqueda.test.sql` y `ventas_mostrador_stock.test.sql` (guardas, aislamiento por organización y empresa, depósito, tope, normalización, patrón escapado, `anon`). Respetar trampas T2/T7: sin `:'var'` dentro de `$$`, fechas de Buenos Aires.
- Vitest: buscador, marcas, cantidad, quitar, aviso y **Cobrar** frenado, cambio de empresa, regresión de F-VTA-31 (suite existente, con los tests de «menos de 13 dígitos» y de totales actualizados).
- E2E (un solo flujo): buscar → agregar sin stock → aviso y Cobrar deshabilitado → quitar (no cobra: el sembrado no crea forma de pago, ver el Desvío de T028; el cobro lo cubre Vitest); omitido sin stack local como el existente.

## Orden de fases
1. Base compartida (en el PR de MSF-1112). 2. Búsqueda (US1, MSF-1112). 3. Cantidad, quitar y presentación (US3, MSF-1114): antes del stock porque el aviso de stock se resuelve quitando o bajando la cantidad. 4. Stock y cobro frenado (US2, MSF-1113). 5. Cierre y documentación. Un PR por historia según la regla del repo.

## Constitución y reglas
Datos de prueba: solo productos, códigos y personas inventados. Principio VII: RPC de plataforma en `public`, ninguna tabla nueva. Principio VIII: empresa activa declarada en la matriz y con test. RLS sin cambios; sin service-role en el navegador. `pnpm der:check` en verde (sin cambios de esquema).
