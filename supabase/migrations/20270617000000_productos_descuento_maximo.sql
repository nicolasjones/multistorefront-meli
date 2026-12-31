-- MSF-1088 (F-PRE-30, épica MSF-1087 Protección de margen): «Descuento máximo» por producto.
-- Columna nulable en `dominio.productos` (esquema `dominio`: dato de negocio del producto, Principio VII): nulo = sin máximo,
-- 0 = el producto no admite descuento, 0–100 con 2 decimales. Más `private.descuento_con_tope`, la única regla de tope que van a
-- llamar el descuento por total (MSF-1078) y por cantidad (MSF-1132). Esta migración no cambia ningún precio ni descuento actual.
-- Las RPC `crear_producto`/`actualizar_producto` y los triggers de auditoría se redefinen en 20270617000100.
--
-- Migración aditiva. Reversión (migración posterior; exportar antes los valores): `drop function private.descuento_con_tope(uuid, uuid, numeric)`;
-- luego `delete from private.exportacion_total_columnas where tabla = 'productos' and columna = 'descuento_maximo'` y por último `alter table dominio.productos drop column descuento_maximo`, tras dejar las RPC y los triggers sin la columna (ver 20270617000100).

alter table dominio.productos
  add column if not exists descuento_maximo numeric(5,2),
  add constraint productos_descuento_maximo_rango check (descuento_maximo is null or (descuento_maximo >= 0 and descuento_maximo <= 100));

comment on column dominio.productos.descuento_maximo is
  'MSF-1088: porcentaje máximo de descuento (por total o por cantidad) que admite el producto. Nulo = sin máximo; 0 = no admite descuento. No frena la lista mayorista ni una promoción publicada. Interno: no se publica en la tienda.';

-- Las RPC son security invoker: los privilegios de `authenticated` sobre `dominio.productos` son por columna.
grant insert (descuento_maximo) on dominio.productos to authenticated;
grant update (descuento_maximo) on dominio.productos to authenticated;

create or replace function private.descuento_con_tope(p_producto uuid, p_organizacion uuid, p_descuento numeric)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  -- Filtro explícito por organización (no depende de RLS ni del rol de quien llama). Producto inexistente, de otra
  -- organización o sin máximo: el descuento pasa sin cambios.
  -- `least` ignora los nulos: sin descuento (nulo) el resultado sigue siendo nulo.
  select case when p_descuento is null then null else coalesce(
    (select least(p_descuento, p.descuento_maximo)
       from dominio.productos p
      where p.id = p_producto
        and p.organizacion_id = p_organizacion
        and p.descuento_maximo is not null),
    p_descuento
  ) end;
$$;

comment on function private.descuento_con_tope(uuid, uuid, numeric) is
  'MSF-1088: descuento topado por el «Descuento máximo» del producto: least(descuento, máximo) si lo tiene; si no, el descuento sin cambios. p_organizacion sale de private.organizacion_id() o de un pedido ya validado, nunca de un valor del cliente. Solo la llaman RPC security definer de los consumidores (sin grant a authenticated: no es un oráculo del máximo). Se aplica a cada descuento por separado; no frena la lista mayorista ni una promoción publicada.';

revoke execute on function private.descuento_con_tope(uuid, uuid, numeric) from public, anon, authenticated;
grant execute on function private.descuento_con_tope(uuid, uuid, numeric) to service_role;

-- Exportación total: la columna nueva exporta con la organización (es un dato del producto, no un secreto).
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
values ('dominio', 'productos', 'descuento_maximo', true, null)
on conflict do nothing;
