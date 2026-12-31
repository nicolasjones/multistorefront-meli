---
owner: plataforma
sources:
  - supabase/migrations/20270613000000_control_publicaciones.sql
  - supabase/migrations/20270613000100_control_publicaciones_rpc.sql
  - supabase/migrations/20270613000200_control_publicaciones_exportacion_total.sql
  - supabase/migrations/20270613000300_control_publicaciones_consulta.sql
  - supabase/migrations/20270613000350_control_publicaciones_historial_consulta.sql
  - supabase/migrations/20270613000355_control_publicaciones_productividad.sql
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
| `listar_historial_control`, `contar_historial_control` | `lectura` | Historial con cursor `(created_at desc, id desc)` (entero o ninguno: a medias da `22023`), filtros de empresa, persona (quien actuó), cuenta, período y Desde–hasta con la fecha de Buenos Aires del evento; devuelve el texto de «Qué hizo» ya armado y el nombre visible, nunca el correo |
| `sugerir_cuentas_control`, `personas_control_publicaciones` | `lectura` | Opciones de los filtros y del diálogo (Persona del Registro: quienes cargaron) |
| `productividad_control` | `lectura` | Por persona (quien cargó): Cargadas, Subidas, Vinculadas, Pendientes de publicar (estado «Publicar»), Unidades (suma de cantidades) y Comparación (cargadas de la persona sobre el total filtrado; la suma de las personas mostradas es 1). Mismos filtros que el Registro salvo estado y búsqueda (empresa, persona, cuenta, período y Desde–hasta sobre la fecha de la publicación); solo personas con publicaciones en el filtro; cálculo en SQL al leer, sin tabla de totales; índice `(organizacion_id, empresa_id, cargado_por, fecha)` |
| `personas_historial_control` | `lectura` | Opciones del filtro Persona del Historial: quienes actuaron (editaron, cambiaron el estado o importaron), aunque nunca hayan cargado una publicación |

Todas se acotan a las empresas accesibles de la organización; una empresa, producto o cuenta ajenos contestan igual que «no existe» (`PT404`). `anon` no ejecuta ninguna. Ninguna lee ni escribe tablas de stock: «Suma stock» es una marca.

## Pantalla

`/mercado-libre/control-publicaciones` (menú Canales). Pestañas **Registro**, **Historial** y **Productividad**, con los mismos filtros de empresa, persona, cuenta, período y Desde–hasta; el Historial y la Productividad no usan estado ni búsqueda y son de solo lectura (el historial lo escriben las RPC de guardado; la productividad se calcula al leer). Registro e Historial cargan por tandas; la Productividad es un agregado con una fila por persona, así que se ve completa (excepción declarada a la carga infinita: no es una lista de registros y su tamaño lo acota la cantidad de personas). La pestaña que no se ve no consulta nada. Al cambiar la empresa activa se recarga todo y el diálogo abierto se cierra con aviso. La referencia se muestra como texto, nunca como enlace.

«Qué hizo»: «Registró la publicación» (acción Subida), «Vinculó la publicación» (Vinculada), «Editó la publicación», «Cambió el estado a «X»» (cuando el estado cambió, aunque cambien otros campos) e «Importó la publicación». Nadie puede modificar ni borrar una fila del historial: la tabla no admite `UPDATE` ni `DELETE` para ningún rol.

## Pendiente (fases siguientes)

Importar/exportar (MSF-1131).
