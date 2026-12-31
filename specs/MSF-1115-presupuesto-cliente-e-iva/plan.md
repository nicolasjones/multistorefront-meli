# Plan: Presupuesto, cliente e IVA (MSF-1115)

**Spec**: [`spec.md`](./spec.md) · **Decisiones**: [`decisiones.md`](./decisiones.md)

## Enfoque

Tres historias en una misma pantalla: primero la base (columnas, catálogo y RPC), después la pantalla (US1 y US2 comparten el formulario) y por último la presentación para consumidor final (US3, solo frontend e impresión). Cada historia se entrega en su propio PR (regla del repo), en el orden US1 → US2 → US3, porque US2 y US3 se apoyan en las columnas de US1.

## Esquemas (Principio VII, re-verificado en spec, plan y tareas)

- `dominio.condiciones_iva` → **`dominio`** (dato de negocio de Ventas).
- Columnas nuevas en `dominio.comprobantes_venta` → `dominio`. Las RPC públicas van en `public` (patrón existente).
- `public.clientes`/`dominio.clientes` no se altera.

## Migraciones (aditivas; la máxima hoy en `origin/dokploy` es `20270620000000`; se propone `20270621…` y se renumera al integrar con `verificar-migraciones --estricto`)

1. `…_condiciones_iva.sql` (US1): tabla con `unique (id, organizacion_id)`, RLS (select por organización y sección `ventas` `lectura`/`edicion`), índice único `(organizacion_id, lower(btrim(nombre)))`, índice único parcial de una sola `es_consumidor_final` por organización, `grant select` a `authenticated` (sin insert/update/delete) y `service_role`, siembra de las cuatro condiciones por organización existente y por organización nueva (disparador `after insert` en `public.organizaciones`, `security definer`, `search_path = ''`, sin ejecución directa; patrón de `20270510000000`), RPC `agregar_condicion_iva(text)` y `listar_condiciones_iva()` **`security definer` con `search_path = ''` y nombres calificados**, organización y permiso `ventas` en `edicion` derivados de la sesión, tope de 50, evento de Actividad `condicion_iva_creada` (solo el nombre), `revoke … from public, anon` y `grant execute … to authenticated`.
2. `…_condiciones_iva_exportacion_total.sql` (US1): agrega la tabla a `private.conjuntos_exportacion_total()` partiendo de la versión vigente en `origin/dokploy` (trampa T4/T6).
3. `…_comprobante_cliente_iva.sql` (US1): `add column` de `condicion_iva_id` (FK compuesta `(id, organizacion_id)`) y `documento_cliente` (≤ 40) **solamente**; relleno único desde el cliente (regla D5); redefine `crear_comprobante`, `guardar_comprobante`, `obtener_comprobante` y `copiar_presupuesto` **partiendo de su última versión vigente** (hoy: `crear_comprobante` en `20261203100400`, `guardar_comprobante` en `20270507440000`, `obtener_comprobante` en `20270619000700`, `copiar_presupuesto` en `20270619000400`; se re-verifica contra `origin/dokploy`), con `drop function` de la firma anterior, parámetros nuevos `default null`, `revoke … from public, anon` y `grant execute … to authenticated` re-emitidos, validación `private.documento_cliente_valido` (error sin el valor), validación de `condicion_iva_id` contra la organización y la compuerta de edición existente. También ajusta `private.datos_documento_comprobante` para que `cliente.documento` y `cliente.condicion_iva` salgan del comprobante.
4. `…_comprobante_entrega.sql` (US2): las 5 columnas de entrega con `check (length(...) <= n)` y su paso por las 4 RPC (otra vez `drop` de la firma de US1 y grants) y por `private.datos_documento_comprobante` (`cliente.direccion` compuesta desde el comprobante más la provincia de la ficha); parte de la versión de US1. Teléfono y datos adicionales no van al JSON de documentos.

5. `…_documento_consumidor_final.sql` (US3): redefine `private.datos_documento_comprobante` (`create or replace`, misma firma, conserva el grant a `workers_orquestacion`; partida: la versión de US2) para agregar `cliente.consumidor_final` calculado desde la condición del comprobante; `tipos.ts` del worker suma el campo opcional.

**Reversión** (por migración, antes de que haya datos): `drop column` de las columnas nuevas y `drop table dominio.condiciones_iva`, devolver las RPC a su versión previa; documentada en cada migración.

## Piezas fuera de la base (`apps/web`)

- `lib/ventas.ts`: tipos `Comprobante` y `FormularioComprobante` con los campos nuevos; `obtenerClienteParaComprobante` devuelve también condición, localidad, código postal y teléfono.
- `lib/condicionesIva.ts` (nuevo): listar y agregar con RPC.
- `pages/ventas/comprobante.tsx`: los campos de solo lectura pasan a controles editables, con `puedeEditar`; regla de re-propuesta (D5) con seguimiento de campos editados.
- Componente de enlace WhatsApp que reutiliza `lib/whatsapp.ts` (o extiende su normalización: prefijo 54, «9» de móvil, quita 0 y 15; internacionales con `+`; máximo 15 dígitos), `href` solo con dígitos y `rel="noopener noreferrer"`.
- `components/ventas/LineasComprobante.tsx`: modo `consumidorFinal` (columnas «Precio»/«Subtotal» con IVA, un solo «Total» = `total_con_iva`); conversión final→neto redondeado a 2 decimales en el editor de precio manual (S6).
- Worker `workers/comprobantes-pdf` (US3): las plantillas `factura.ts` y `presupuesto.ts` (hoy «Precio s/IVA» y «Subtotal sin IVA / IVA / Total») pasan a precio final y un total si la condición es consumidor final; el JSON trae el booleano `consumidor_final` desde el servidor. `remito.ts` no cambia. `ventasImpresion` en `apps/web` solo decide qué documentos ofrece.
- Ayuda y manual: entrada en `ayuda/contenidos` y capturas del manual (`pnpm docs:capturas`).

## RLS, permisos y grants

Sin grant a `anon`; `authenticated` solo ejecuta las RPC y lee el catálogo de su organización con `ventas` ≥ `lectura`; escribir el catálogo y los campos del comprobante requiere `ventas` en `edicion` y comprobante editable. Eventos de Actividad, logs y errores no copian documento, teléfono, dirección ni datos adicionales. «Datos adicionales» es texto libre: en pantalla y en los PDF se trata como texto (sin `innerHTML`), con test. El enlace de WhatsApp se arma solo con dígitos (nunca con texto libre en el href) y con `rel="noopener noreferrer"`.

## Pruebas previstas (por riesgo, TDD primero)

- pgTAP: catálogo (único normalizado, una sola CF, RLS entre organizaciones, `anon` cerrado, `lectura` sin escritura), comprobante (documento válido/inválido, largos, 409 si no editable, round-trip por `obtener_comprobante`/`copiar_presupuesto`), exportación total, relleno de comprobantes viejos sin tocar importes.
- Vitest: re-propuesta D5, agregar condición, normalización de teléfono, `LineasComprobante` con y sin consumidor final, precio manual, solo `lectura`, cambio de empresa.
- E2E: un flujo completo (presupuesto a consumidor final con entrega, WhatsApp, cambio a Responsable inscripto).

## Riesgos

- Redefinir cuatro RPC compartidas: partir de la última versión y correr los tests existentes de Ventas (`comprobante.*.test.tsx`, pgTAP de comprobantes).
- Diferencia de 1 centavo en precio manual a consumidor final (S6, aceptada y a confirmar).
- Colisión de migraciones con otras épicas en vuelo: renumerar al integrar.
