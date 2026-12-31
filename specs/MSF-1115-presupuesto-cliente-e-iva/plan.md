# Plan: Presupuesto, cliente e IVA (MSF-1115)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md)

## Enfoque

Tres historias en una misma pantalla: primero la base (columnas, catálogo y RPC), después la pantalla (US1 y US2 comparten el formulario) y por último la presentación para consumidor final (US3, solo frontend e impresión). Cada historia se entrega en su propio PR (regla del repo), en el orden US1 → US2 → US3, porque US2 y US3 se apoyan en las columnas de US1.

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

- `dominio.condiciones_iva` → **`dominio`** (dato de negocio de Ventas).
- Columnas nuevas en `dominio.comprobantes_venta` → `dominio`. Las RPC públicas van en `public` (patrón existente).
- `public.clientes`/`dominio.clientes` no se altera.

## Migraciones (aditivas; la máxima hoy en `origin/dokploy` es `20270620000000`; se propone `20270621…` y se renumera al integrar con `verificar-migraciones --estricto`)

1. `…_condiciones_iva.sql` (US1): tabla con RLS (select por organización y sección `ventas` `lectura`/`edicion`), índice único `(organizacion_id, lower(btrim(nombre)))`, índice único parcial de una sola `es_consumidor_final` por organización, `grant … to authenticated` (select) y `service_role`, siembra de las cuatro condiciones por organización existente y por organización nueva (disparador `after insert` en `public.organizaciones`), RPC `agregar_condicion_iva(text)` y `listar_condiciones_iva()` con `revoke … from public, anon` y `grant execute … to authenticated`.
2. `…_condiciones_iva_exportacion_total.sql` (US1): agrega la tabla a `private.conjuntos_exportacion_total()` partiendo de la versión vigente en `origin/dokploy` (trampa T4/T6).
3. `…_comprobante_cliente_iva.sql` (US1): `add column` de `condicion_iva_id` (FK compuesta `(id, organizacion_id)`), `documento_cliente` (≤ 40) y, para US2, las 5 de entrega con `check (length(...) <= n)`; relleno único desde el cliente y su `condicion_iva`; redefine `crear_comprobante`, `guardar_comprobante`, `obtener_comprobante` y `copiar_presupuesto` **partiendo de su última versión vigente (verificada con `grep` en la primera tarea)**, con validación `private.documento_cliente_valido` y la compuerta de edición existente.
4. `…_comprobante_entrega.sql` (US2): si se separa de la 3, las 5 columnas de entrega y su paso por las mismas RPC y por remito/impresión (`solicitar_documento_presupuesto`, funciones de documento).

**Reversión** (por migración, antes de que haya datos): `drop column` de las columnas nuevas y `drop table dominio.condiciones_iva`, devolver las RPC a su versión previa; documentada en cada migración.

## Piezas fuera de la base (`apps/web`)

- `lib/ventas.ts`: tipos `Comprobante` y `FormularioComprobante` con los campos nuevos; `obtenerClienteParaComprobante` devuelve también condición, localidad, código postal y teléfono.
- `lib/condicionesIva.ts` (nuevo): listar y agregar con RPC.
- `pages/ventas/comprobante.tsx`: los campos de solo lectura pasan a controles editables, con `puedeEditar`; regla de re-propuesta (D5) con seguimiento de campos editados.
- Componente de enlace WhatsApp con normalización del teléfono (función pura y probada: prefijo 54, «9» de móvil, quita 0 y 15).
- `components/ventas/LineasComprobante.tsx`: modo `consumidorFinal` (columnas «Precio»/«Subtotal» con IVA, un solo «Total»); conversión final↔neto en el editor de precio manual.
- Impresión: `ventasImpresion` y el documento del presupuesto/factura respetan el mismo criterio (S3).
- Ayuda y manual: entrada en `ayuda/contenidos` y capturas del manual (`pnpm docs:capturas`).

## RLS, permisos y grants

Sin grant a `anon`; `authenticated` solo ejecuta las RPC y lee el catálogo de su organización con `ventas` ≥ `lectura`; escribir el catálogo y los campos del comprobante requiere `ventas` en `edicion` y comprobante editable. Todo texto se escapa al imprimir (datos adicionales es texto libre). El enlace de WhatsApp se arma solo con dígitos (nunca con texto libre en el href) y con `rel="noopener noreferrer"`.

## Pruebas previstas (por riesgo, TDD primero)

- pgTAP: catálogo (único normalizado, una sola CF, RLS entre organizaciones, `anon` cerrado, `lectura` sin escritura), comprobante (documento válido/inválido, largos, 409 si no editable, round-trip por `obtener_comprobante`/`copiar_presupuesto`), exportación total, relleno de comprobantes viejos sin tocar importes.
- Vitest: re-propuesta D5, agregar condición, normalización de teléfono, `LineasComprobante` con y sin consumidor final, precio manual, solo `lectura`, cambio de empresa.
- E2E: un flujo completo (presupuesto a consumidor final con entrega, WhatsApp, cambio a Responsable inscripto).

## Riesgos

- Redefinir cuatro RPC compartidas: partir de la última versión y correr los tests existentes de Ventas (`comprobante.*.test.tsx`, pgTAP de comprobantes).
- Conversión final↔neto con redondeo (RF-VTA-45-2).
- Colisión de migraciones con otras épicas en vuelo: renumerar al integrar.
