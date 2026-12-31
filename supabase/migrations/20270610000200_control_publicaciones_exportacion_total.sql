-- F-MLP-08 (MSF-1128, RF-MLP-15, trampas T4/T6): `dominio.cuentas_control_publicaciones`, `dominio.publicaciones_control` y
-- `dominio.historial_control_publicaciones` (20270610000000) tienen `organizacion_id`: son datos de negocio de la organización y SE
-- EXPORTAN en el volcado total (la prueba de completitud de `exportacion_total.test.sql` lo exige).
--
-- Desde 20270516000100 (MSF-817) `private.conjuntos_exportacion_total()` lee la lista blanca por columna
-- `private.exportacion_total_columnas` en vez de llevar su propia lista de tablas: por eso esta migración NO redefine la función
-- (hacerlo la pisaría y la dejaría de leer la tabla de decisiones) y se limita a decidir cada columna con `exportar = true`,
-- como `cierres_caja` (20270607000000). Ninguna columna lleva secretos ni correos: `cargado_por` y `persona_id` son ids de usuario
-- y `cambios` solo guarda antes/después de campos de negocio. La exportación solo lee: no restaura, así que no choca con el
-- trigger de inmutabilidad del historial.
--
-- Esquemas (Principio VII): sin tablas nuevas; solo filas de una tabla de plataforma en `private`. Migración aditiva.
-- Reversión (migración posterior):
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla in
--     ('cuentas_control_publicaciones', 'publicaciones_control', 'historial_control_publicaciones');

insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text, true, null
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname in ('cuentas_control_publicaciones', 'publicaciones_control', 'historial_control_publicaciones')
on conflict do nothing;
