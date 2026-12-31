-- F-PRE-18a (MSF-1073, épica MSF-1070, spec cotizacion-por-proveedor): costo y margen con el dólar efectivo del producto.
--
-- Familia «costo y margen» (T021). Tres objetos pasan de convertir con el General a usar el dólar efectivo (R1): el proveedor del
-- producto (un tipo o un valor propio) si el producto está en USD y el proveedor trabaja en dólares; el General en cualquier otro caso.
--   private.precio_central_ars(uuid)               función  usa private.a_pesos_producto.
--   public.productos_precio_costo                  vista    (invoker) une una sola vez `private.dolares_proveedores()`: sin una llamada por fila.
--   analitica.inventario_productos_stock           vista    une `analitica.dolares_proveedores()`: el rol de Superset solo ejecuta `analitica`.
-- Esquema (Principio VII): ninguna tabla nueva ni alterada; solo objetos existentes redefinidos (`create or replace`, mismas columnas).
-- Sin asignaciones (sin fila en proveedor_moneda_dolar) el resultado es idéntico al anterior.
--
-- Migración aditiva. Reversión: volver a aplicar las definiciones anteriores:
--   private.precio_central_ars(uuid): 20261022121001_precios_conversion_central.sql
--   public.productos_precio_costo: 20261022121100_precios_costo_margen.sql
--   analitica.inventario_productos_stock: 20270202201200_analitica_inventario_productos_stock.sql

create or replace function private.precio_central_ars(p_producto uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select private.a_pesos_producto(p.precio_lista, p.moneda, p.id, null)
    from dominio.productos p
   where p.id = p_producto;
$$;

comment on function private.precio_central_ars(uuid) is
  'F-PRE-01/F-PRE-18: precio de lista del producto en pesos sin IVA con el dólar efectivo del producto (el de su proveedor o el General); null si es USD y no hay cotización.';

create or replace view public.productos_precio_costo
with (security_invoker = true)
as
select
  p.id as producto_id,
  p.organizacion_id,
  p.moneda,
  p.precio_lista,
  c.valor as cotizacion,
  c.updated_at as cotizacion_fecha,
  private.a_pesos_con_tasa(p.precio_lista, p.moneda, x.tasa) as precio_central_ars,
  private.a_pesos_con_tasa(k.costo, p.moneda, x.tasa) as costo_ars,
  case
    when private.a_pesos_con_tasa(p.precio_lista, p.moneda, x.tasa) > 0
      and private.a_pesos_con_tasa(k.costo, p.moneda, x.tasa) is not null
    then round(
      (private.a_pesos_con_tasa(p.precio_lista, p.moneda, x.tasa)
        - private.a_pesos_con_tasa(k.costo, p.moneda, x.tasa))
      / private.a_pesos_con_tasa(p.precio_lista, p.moneda, x.tasa), 4)
  end as margen
from dominio.productos p
left join dominio.cotizacion_inicial c on c.organizacion_id = p.organizacion_id
left join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
-- Dólar del proveedor del producto (solo si el producto está en USD), sin una llamada por fila: la función devuelve las asignaciones
-- de la organización de la sesión una sola vez y se une como una tabla.
left join private.dolares_proveedores() dp on dp.proveedor_id = p.proveedor_id and p.moneda = 'USD'
cross join lateral (select case when p.moneda = 'USD' then coalesce(dp.tasa, private.cotizacion_para(p.organizacion_id, null)) end as tasa) x;

comment on view public.productos_precio_costo is
  'F-PRE-01/F-PRE-18: precio central en pesos (sin IVA), costo en pesos y margen, con el dólar efectivo de cada producto (el de su proveedor o el General); un solo cálculo del dólar por fila. costo_ars y margen solo con la sección rentabilidad.';

create or replace view analitica.inventario_productos_stock as
select
  p.organizacion_id,
  p.id as producto_id,
  p.nombre as producto_nombre,
  p.sku,
  c.nombre as categoria,
  e.cantidad,
  e.minimo,
  case
    when e.cantidad = 0 then 'sin_stock'
    when e.cantidad <= e.minimo then 'stock_bajo'
    else 'disponible'
  end as estado,
  case when k.costo is null then null else p.moneda end as moneda_costo,
  k.costo,
  x.costo_ars,
  e.cantidad * x.costo_ars as valor_ars
from dominio.productos p
join dominio.existencias e
  on e.producto_id = p.id and e.organizacion_id = p.organizacion_id
left join dominio.categorias c
  on c.id = p.categoria_id and c.organizacion_id = p.organizacion_id
left join dominio.producto_costos k
  on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
-- Dólar efectivo (F-PRE-18): el del proveedor del producto si está en USD; si no, el General. El rol de Superset solo ejecuta
-- funciones de `analitica`.
left join analitica.dolares_proveedores() dp on dp.proveedor_id = p.proveedor_id and p.moneda = 'USD'
cross join lateral (
  select case
           when k.costo is null then null
           when p.moneda = 'ARS' then k.costo
           when p.moneda = 'USD' then round(k.costo * coalesce(dp.tasa, analitica.cotizacion_para(p.organizacion_id, null)), 2)
         end as costo_ars
) x
where p.activo;

comment on view analitica.inventario_productos_stock is
  'F-REP-01/F-PRE-18: una fila por producto activo con cantidad, mínimo, estado (sin_stock / stock_bajo / disponible), costo en su moneda y en pesos (con el dólar efectivo del producto: el de su proveedor o el General) y valor = cantidad × costo en pesos; sin costo o sin cotización no hay valor. Contrato en specs/20270201-100000-reportes-de-inventario-y-exportacion/contracts/analitica-inventario.md.';

