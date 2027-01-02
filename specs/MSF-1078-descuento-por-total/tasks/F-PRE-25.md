# Marcas de F-PRE-25 (conservar el descuento al copiar, facturar y en notas de crédito, MSF-1082)

Fase 4 de MSF-1078. Las marcas viven acá (MSF-914): `tasks.md` no se toca en este PR. El nodo de implementación no tiene Docker ni Postgres: el pgTAP y el E2E se escribieron pero se ejecutan en el CI.

- [x] T032 pgTAP `descuento_total_documentos.test.sql` (bandera apagada tras las migraciones, privilegios, copia con los tramos vigentes y con la tienda o la bandera apagadas, precio manual que no suma, guarda de confirmar sobre la copia, factura que conserva aunque los tramos cambien o se borren, nota de crédito parcial y total al precio cobrado con la misma marca y sin frase) y ajuste de `descuento_total_motor.test.sql` (la copia ya aplica el tramo vigente, D37).
- [x] T033 Migración `20270718020000_descuento_total_documentos.sql`: `copiar_presupuesto`, `facturar_presupuesto` y `emitir_nota_credito` desde su última versión vigente (`20270619000400`); no enciende la bandera; reversión en el encabezado. Desvío: el plan la numeraba `20270621000300`; se renumera por encima de la máxima de `dokploy`.
- [x] T034 Vitest (`comprobante.test.tsx`): la nota de crédito muestra la marca de la línea al precio cobrado y sin frase; la copia y la factura muestran frase y marca.
- [x] T035 UI: sin código nuevo. `obtener_comprobante` ya devuelve el snapshot y `LineasComprobante` ya lo muestra; el documento impreso no muestra el rótulo de la escala (verificado con `grep`), así que no cambia. Desvío: la tarjeta de la nota en la factura conserva las columnas del prototipo; la marca se ve al abrir la nota como comprobante.
- [x] T036 E2E `descuento-por-total.e2e.ts`: presupuesto con tramo, copia con otro tramo, factura del original y nota de crédito parcial (la bandera se restaura en el `finally`). Se ejecuta en el CI.
- [x] T037 Documentación: `docs/precios.md`, `docs/ventas-comprobantes.md`, manual `docs/producto/ventas-comprobantes.md`, ayuda (`ventas-presupuestos`) y `docs/ayuda-en-panel.md`. Desvío: `pnpm docs:capturas` no se corre en el nodo (sin Docker ni dataset demo); las capturas del manual quedan pendientes con seguimiento trazado en MSF-1082 («Pendiente»).
- [x] T038 `docs/deployment.md`: procedimiento para encender y apagar la bandera `descuento_total` por SQL, entorno por entorno.
- [x] T039 Guardas de la fase: ver la descripción del PR. pgTAP y E2E solo en el CI.
