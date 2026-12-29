# Plan de implementación: Ventas backlog (MSF-208)

**Spec**: [spec.md](spec.md) · **Decisiones**: [decisiones.md](decisiones.md)

## Resumen

Épica de backlog: no hay construcción. El entregable es la compuerta documentada en la spec y su reflejo en el roadmap. Cuando se priorice cada historia se abre su spec de construcción con su propio plan.

## Alcance de entrega y despliegue

| Producto | Cambia en esta spec | Archivo / destino |
|---|---|---|
| refine | No | `infra/refine/compose.yaml` (Vercel) — sin cambios |
| supabase | No | Sin migraciones (Supabase CLI / Cloud) |
| kestra | No | — |
| superset | No | — |
| workers | No | Previsto solo para F-VTA-34 (firma ante ARCA), futuro |

## Decisiones técnicas

- Sin esquema, sin RPC, sin RLS nueva: no hay superficie nueva que proteger. La seguridad se fija como condición de entrada (CE-4 y CE-9 de la spec).
- Esquemas (Principio VII): al construir, lo fiscal de la factura va donde vive `dominio.comprobantes_venta` (`dominio`); los certificados no van en tablas ni en RPC: solo en un secreto de infraestructura que usa un worker aislado (CE-4). Se re-verifica en la spec de construcción.
- Migraciones: ninguna. No hay reversión que documentar.

## Pruebas

Ninguna (no hay código). Verificación: `pnpm docs:check`, `pnpm der:check`, `pnpm tareas:check` y `pnpm prepush`.

## Documentación

- `docs/roadmap-template.md`: fila de F-VTA-34 y F-VTA-35 como backlog con link a esta spec (paso manual al cerrar).
- No hay pantallas: no se rehacen capturas del manual.

## Riesgos

| Riesgo | Mitigación |
|---|---|
| Que la compuerta se lea como compromiso de entrega | Estado «Backlog, sin fecha» repetido en la spec y el roadmap |
| Que alguien construya F-VTA-35 sin F-TDA-26 | CE-6 y CE-9 |
| Que los certificados fiscales lleguen al repo, al navegador o a la base | CE-4 |
