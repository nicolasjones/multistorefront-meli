---
owner: tecnico
sources:
  - specs
---

# Roadmap

Entrega en cuatro olas más pruebas y salida. Meta: **31/12/2026**.

```mermaid
gantt
  dateFormat YYYY-MM-DD
  title Olas hasta diciembre
  section Base
  Ola 1 Base y acceso           :2026-10-12, 2026-10-30
  section Núcleo
  Ola 2 Catálogo y stock        :2026-10-26, 2026-11-20
  Ola 3 Ventas y clientes       :2026-11-09, 2026-12-04
  section Canales
  Ola 4 Tiendas online          :2026-11-23, 2026-12-11
  section Cierre
  Pruebas y salida              :2026-12-14, 2026-12-31
```

| Ola | Contenido |
|---|---|
| 1 Base y acceso | Hosting, accesos, roles por tienda, tienda activa |
| 2 Catálogo y stock | Productos, escalas de precio, depósitos, reservas, movimientos |
| 3 Ventas y clientes | Comprobantes, cobranza, despacho, clientes y proveedores, service |
| 4 Tiendas online | Vitrinas por tienda, publicación, reportes con Superset |
| Pruebas y salida | Pruebas integrales, carga inicial, capacitación, puesta en marcha |

## Etapa 2 (enero 2027)

Lo previsto para la Etapa 2 y su estado hoy en el código:

| Tema | Estado |
|---|---|
| Mercado Libre | Pendiente (no hay integración: lo único que existe es la columna «Mercado Libre» del listado de Empresas, que muestra «Sin configurar») |
| Rentabilidad y reportes avanzados | Construidos: [Rentabilidad](../producto/rentabilidad.md) y [Reportes de ventas](../producto/ventas-reportes.md) |
| Motos con rendición | Construido: [Envíos en moto](../producto/ventas-motos.md) |
| Gastos | Construido: [Gastos](../producto/gastos.md) |
| Newsletter (épica MSF-468) | Construido pero **apagado por defecto**: ver [Newsletter de la tienda](../tecnico/newsletter.md) |
| Opiniones de productos | Construidas (moderación en el panel, lectura en la ficha de la tienda pública y formulario del cliente con «Mis opiniones») pero **apagadas por defecto** (bandera `tienda_opiniones`): [Opiniones](../producto/opiniones.md) |
| Matriz de permisos editable | Construida: «Roles y permisos» en [Usuarios y roles](../producto/usuarios-y-roles.md) |

## Decisiones abiertas del cliente

Hosting y accesos, definición de los seis roles, exportación de productos,
clientes y proveedores, numeración de comprobantes, escala por línea o total y
fecha de corte del panel actual.
