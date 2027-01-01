# Marcas de F-PRE-32 (reportes de margen, MSF-1090)

Rama `epic/MSF-1087-fase-3-reportes-de-margen`. Los pgTAP y el E2E no corren en este nodo (sin Docker); los valida el CI. Vitest y tipos se corrieron localmente.

- [x] T021 Estado de MSF-1132 y MSF-1078 re-verificado al empezar: ninguna guarda todavía un precio final con descuento por cantidad o por total, así que se evalúa con el neto vigente de la empresa (D23); anotado en `docs/proteccion-margen.md`.
- [x] T022 pgTAP `supabase/tests/database/margen_minimo_reportes.test.sql` (listado con y sin `rentabilidad`, filtro armado a mano, contador, empresa y todas, aislamiento, contrato de `analitica` contra el núcleo, alerta por empresa y sección, `check` ampliados, rendimiento con 50.000 productos). Desvío: no se corrió localmente (sin Docker); lo ejecuta el CI.
- [x] T023 Migraciones `20270708000100_margen_minimo_reportes_listado.sql`, `20270708000200_margen_minimo_reportes_analitica.sql` y `20270708000300_margen_minimo_reportes_alerta.sql`. Desvío: el listado calcula con subconsultas escalares por fila (no por conjuntos); el recálculo de la alerta sí va por conjuntos. La ganancia peor no es una columna aparte: la pantalla la saca de `ganancia_empresas`.
- [x] T024 Vitest de `productosListado.ts`, de la página de productos (columna, marca, filtro, permiso, cambio de empresa, llegada desde la alerta) y de la alerta de Inicio.
- [x] T025 `productosListado.ts`, `FiltrosListado.tsx`, `pages/productos/list.tsx`, `lib/inicio.ts` y `AlertasInicio.tsx`.
- [x] T026 Superset: dataset `margen_producto_canal.yaml`, gráfico `Productos_por_canal_3.yaml`, dashboard `Rentabilidad_Por_producto_2.yaml` y `tableroPorProducto.contrato.test.ts`.
- [x] T027 E2E `productos-margen-reportes.e2e.ts`, `docs/proteccion-margen.md`, `docs/inicio-y-alertas.md`, ayuda de Productos. Desvío: las capturas del manual (`pnpm docs:capturas`) no se rehicieron por falta de stack local con dataset demo; mismo seguimiento que F-PRE-30 y F-PRE-31.

Seguimiento: medir en el CI el filtro completo «Bajo el mínimo» con 50.000 productos y pasarlo a un cálculo por conjuntos si no entra en el límite del pgTAP.
