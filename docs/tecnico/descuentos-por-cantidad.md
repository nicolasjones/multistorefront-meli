---
owner: tecnico
sources:
  - supabase/migrations/20270615000000_conceptos_escala.sql
  - supabase/migrations/20270619000300_producto_escalas_rpc.sql
  - supabase/migrations/20270619000400_escalas_motor_precio.sql
  - supabase/migrations/20270620000100_concepto_cambio_general.sql
  - supabase/migrations/20270705000000_escalas_listado.sql
---

# Descuentos por cantidad · nota técnica y de seguridad

Spec: [`specs/MSF-1132-descuentos-por-cantidad`](../../specs/MSF-1132-descuentos-por-cantidad/spec.md). Guía funcional: [`precios.md`](../precios.md).

## Piezas

| Historia | Qué entrega | Migración |
|---|---|---|
| F-PRE-26 | Catálogo de conceptos (`dominio.conceptos_escala`) y escalas por producto (`dominio.producto_escalas`) | `20270615000000` |
| F-PRE-27 | Escalas propias o generales por producto, motor de precio por cantidad, conversión de los x5/x10/x50 cargados, tienda, importación y snapshot en las líneas | `20270619000300` … `20270619000700` |
| F-PRE-28 | Aviso al cambiar un valor general (contar, listar y aplicar el impacto) | `20270620000100` |
| F-PRE-29 | Vista «Descuentos por cantidad» de todos los productos | `20270705000000` |

## Revisión de seguridad integral (cierre)

- **RLS**: ambas tablas nuevas tienen RLS activa; `anon` y `public` no tienen ningún privilegio, `authenticated` solo `select` y `service_role` el CRUD (regla de `CLAUDE.md`). Toda escritura pasa por RPC.
- **RPC de `public`**: todas llevan `revoke … from public, anon` y `grant execute … to authenticated` explícitos. Las `SECURITY DEFINER` fijan `search_path = ''` y resuelven la organización con `private.organizacion_id()`; las RPC públicas acotan por organización y por permiso de `productos`. Las funciones de `private` del módulo (`validar_*`, `impacto_concepto`, `version_escalas_producto`, `escala_por_cantidad`, `descuento_escala_aplicable`) están cerradas a `authenticated` y **no filtran por organización por sí mismas**: reciben un producto ya acotado por la RPC que las llama, así que un llamador nuevo debe acotar antes.
- **Aislamiento entre organizaciones**: un concepto de otra organización no se puede asociar a un producto propio (FK compuestas por `organizacion_id`); lo cubre `escalas_seguridad.test.sql`.
- **Concurrencia**: `guardar_escalas_producto` exige la versión leída (`private.version_escalas_producto`) y rechaza un guardado sobre datos cambiados.
- **Motor**: el precio por cantidad elige la escala de mayores unidades efectivas ≤ cantidad y aplica el tope de `private.descuento_con_tope` (MSF-1087); el snapshot de la línea congela concepto, unidades y % para que un cambio posterior no reescriba comprobantes.
- **Conversión**: aditiva; los precios fijos heredados quedan congelados en su tabla y la reversión está en el encabezado de cada migración.
- **Actividad**: los eventos nuevos están declarados en `registro_inalterable.test.sql` y `lib/actividad.ts`.

Esta nota es una lectura de las migraciones y sus pgTAP; los pgTAP corren en el job `database` del CI (el nodo de implementación no tiene Docker).

## Contradicción maqueta / requisitos (D5)

La maqueta `ProductoEditar.dc.html` elige la escala por el orden de los conceptos; los requisitos y el código eligen **por cantidad** (mayores unidades efectivas ≤ cantidad). Rige la cantidad. La maqueta no se edita: queda anotada acá y en la spec.

## Retiro de `private.escala_para_linea` (T032)

No se retira: el motor de línea ya no la llama, pero la siguen usando tres pgTAP de equivalencia histórica (`precio_lista_cliente`, `precio_sin_sesion`, `ventas_precio_promocional`), el test de privilegios de `ventas_comprobantes_lineas` y migraciones vigentes de la tienda. Queda como seguimiento (comentario «📌 Pendiente» de MSF-1132 en el tracker): migración posterior que la elimine junto con esos tests.
