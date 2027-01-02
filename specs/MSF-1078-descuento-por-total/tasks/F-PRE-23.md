# Marcas de F-PRE-23 (aplicar el descuento por total en la venta, MSF-1080)

Fase 2 de MSF-1078. Las marcas viven acá (MSF-914): `tasks.md` no se toca en este PR. El nodo de implementación no tiene Docker ni Postgres: los pgTAP y el E2E se escribieron pero se ejecutan en el CI (la sintaxis SQL se verificó con `libpg-query`).

- [x] T010 Inventario de versiones de partida en el encabezado de `20270717000000_descuento_total_motor.sql` (motor y `guardar_lineas_comprobante` en `20270619000400`, `obtener_comprobante` en `20270619000700`, guarda en `20270604000000`, `descuento_con_tope` en `20270617000000`), re-verificado con `grep` sobre `origin/dokploy`.
- [x] T011 pgTAP `descuento_total_motor.test.sql` (74 aserciones): paridad con bandera, tienda o tramos apagados, bordes, USD, tope y máximo 0, empates, escala y promoción, snapshot de `guardar_lineas_comprobante`, claves de `obtener_comprobante` y `copiar_presupuesto` sin cambios (D37).
- [x] T012 pgTAP `descuento_total_guarda.test.sql` (20 aserciones): cambio de tramo, máximo a la baja y al alza, origen presupuesto, bandera apagada y sin falso positivo.
- [x] T013 Catálogo en `descuento_total_seguridad.test.sql`: firmas públicas sin parámetros de total o tramo y `p_total_referencia` solo en el motor privado.
- [x] T014 pgTAP `descuento_total_seguridad.test.sql` (25 aserciones): funciones privadas sin ejecución, `search_path`, aislamiento por organización y tienda, `anon`, columnas nuevas sin `select` directo.
- [x] T015 Migración `20270717000000_descuento_total_motor.sql`: bandera apagada (`on conflict do nothing`), columnas con `check`, filas de exportación, funciones privadas, motor de 9 parámetros, `guardar_lineas_comprobante` en dos pasadas, `obtener_comprobante` y guarda; reversión en el encabezado. Ninguna migración enciende la bandera.
- [x] T016 pgTAP vigentes actualizados por D36 (firma de 9 parámetros y columnas nuevas): `escalas_motor_precio`, `precio_lista_cliente`, `precio_sin_sesion`, `ventas_precio_promocional`.
- [x] T017 Vitest de `marcaTotalLinea`, `fraseTotalCompra`, `aLineas`, `esCambioDeDescuentoTotal` y los mensajes de cambio de descuento (`ventasLineas.test.ts`, `ventasConfirmacion.test.ts`).
- [x] T018 `ventasLineas.ts`, `LineasComprobante`, `ConfirmarFacturaDialog` y `pages/ventas/comprobante.tsx`: frase, marca y aviso de cambio del descuento, sin recalcular en la pantalla (`comprobante.test.tsx`).
- [x] T019 Mostrador con los mismos helpers (`mostrador.tsx`, `ventasMostrador.ts`) y tests, incluido el cambio de empresa que descarta la venta con aviso. Diferencia con el prototipo: `VentasMostrador.dc.html` no tiene tramo (D31).
- [x] T020 Fila «Empresa activa» del comprobante: test que cambia la empresa con un comprobante con tramo abierto; se cierra con aviso, sin reprecio ni relectura.
- [x] T021 E2E `descuento-por-total.e2e.ts`: enciende `descuento_total` (restaurada en `finally`), carga tramos, una unidad no llega al tramo, dos cobran el 5 % con su marca y frase, y volver a una vuelve al precio de lista. Se ejecuta en el CI.
- [x] T022 Documentación: ayuda (`ayuda/contenidos/ventas.ts`, `ventas-comprobantes`), `docs/precios.md` (aplicación en la venta, bandera y cómo apagarla), `docs/proteccion-margen.md` y fila de `docs/roadmap-template.md`. Desvío: `pnpm docs:capturas` no se corre en el nodo (sin Docker ni dataset demo); las capturas del manual quedan pendientes (seguimiento en el 📌 Pendiente de MSF-1080).
- [x] T023 Guardas de la fase: ver la descripción del PR. pgTAP y E2E solo en el CI.
- [x] T024 Verificación previa al merge: los pgTAP de motor, guarda y seguridad cubren la tabla de CA-PRE-23-1 y corren en el CI con la bandera fijada en ambos sentidos.
