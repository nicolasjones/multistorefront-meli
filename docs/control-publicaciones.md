---
owner: plataforma
sources:
  - supabase/migrations/20270613000000_control_publicaciones.sql
  - supabase/migrations/20270613000100_control_publicaciones_rpc.sql
  - supabase/migrations/20270613000200_control_publicaciones_exportacion_total.sql
  - supabase/migrations/20270613000300_control_publicaciones_consulta.sql
  - apps/web/src/pages/mercado-libre/control-publicaciones
---

# Control de publicaciones de Mercado Libre (MSF-1127)

Registro manual de las publicaciones subidas o vinculadas, sin integración con Mercado Libre. Spec: `specs/MSF-1127-control-de-publicaciones/`. Manual de usuario: [Control de publicaciones](producto/mercado-libre-control-de-publicaciones.md).

## Modelo (esquema `dominio`)

- `cuentas_control_publicaciones`: cuentas de Mercado Libre por empresa (nombre normalizado único, tope de 200 por empresa). No hay pantalla de cuentas: se crean al registrar.
- `publicaciones_control`: una fila por publicación (producto, cuenta, acción, cantidad, «suma stock», estado, referencia normalizada). `fecha` (día de Buenos Aires) y `cargado_por` los fija el servidor y no se pueden cambiar; no admite `DELETE`.
- `bitacora_control_publicaciones`: inmutable (trigger que rechaza `UPDATE` y `DELETE`); una fila por alta y por edición con cambios.

## RPC (esquema `public`, `security definer`, `search_path = ''`)

| Función | Nivel en `mercado_libre` | Uso |
|---|---|---|
| `guardar_publicacion_control` | `edicion` | Alta y edición (bloqueo optimista por `updated_at`, tope de 120 cambios por minuto) |
| `listar_publicaciones_control`, `contar_publicaciones_control` | `lectura` | Registro con cursor `(fecha desc, created_at desc, id desc)` (lo recién cargado queda arriba; un cursor a medias da `22023`) y filtros |
| `sugerir_cuentas_control`, `personas_control_publicaciones` | `lectura` | Opciones de los filtros y del diálogo |

Todas se acotan a las empresas accesibles de la organización; una empresa, producto o cuenta ajenos contestan igual que «no existe» (`PT404`). `anon` no ejecuta ninguna. Ninguna lee ni escribe tablas de stock: «Suma stock» es una marca.

## Pantalla

`/mercado-libre/control-publicaciones` (menú Canales). Registro con carga infinita; al cambiar la empresa activa se recarga todo y el diálogo abierto se cierra con aviso. La referencia se muestra como texto, nunca como enlace.

## Pendiente (fases siguientes)

Historial (MSF-1129), productividad (MSF-1130) e importar/exportar (MSF-1131).
