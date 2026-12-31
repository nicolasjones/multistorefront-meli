-- F-PRE-18a (MSF-1073, épica MSF-1070, spec cotizacion-por-proveedor): precio central y neto por empresa con el dólar efectivo.
--
-- Familia «precio central y neto por empresa». Las funciones pasan de convertir con el General (`private.a_pesos`, `private.cotizacion_para`) al
-- dólar efectivo del producto (R1): `private.precio_neto_empresa` usa `private.a_pesos_producto` y `private.precio_propio_empresa` usa
-- `private.cotizacion_producto` (migración 20270616000000). La vista `public.precios_empresa_neto` une una sola vez
-- `private.dolares_proveedores()` y convierte con `private.a_pesos_con_tasa`, sin una llamada por fila. Cada objeto parte de su definición
-- VIGENTE y solo cambia la conversión: firma, columnas, volatilidad, `security` y `search_path` no cambian, así que `create or replace`
-- conserva sus privilegios. Sin asignaciones de dólar (sin fila en proveedor_moneda_dolar) el resultado es idéntico al anterior.
-- Esquema (Principio VII): ninguna tabla nueva ni alterada.
--
-- Migración aditiva. Reversión: volver a aplicar la definición anterior de cada objeto:
--   private.precio_neto_empresa(uuid, uuid): 20270213100006_precios_propios_calculo.sql
--   private.precio_propio_empresa(uuid, uuid, numeric): 20270213100006_precios_propios_calculo.sql
--   public.precios_empresa_neto: 20270213100006_precios_propios_calculo.sql

create or replace function private.precio_neto_empresa(p_producto uuid, p_empresa uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select case
           when pp.moneda is not null then pp.neto_ars
           else private.aplicar_regla_precio(
                  private.a_pesos_producto(p.precio_lista, p.moneda, p.id, e.id),
                  coalesce(r.base, 'central'), coalesce(r.ajuste_pct, 0), coalesce(r.redondeo_pesos, 10)
                )
         end
  from dominio.productos p
  join dominio.empresas e on e.id = p_empresa and e.organizacion_id = p.organizacion_id
  left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
  left join lateral private.precio_propio_empresa(p.id, e.id) pp on true
  where p.id = p_producto;
$$;

create or replace function private.precio_propio_empresa(p_producto uuid, p_empresa uuid, p_cotizacion numeric default null)
returns table (moneda text, importe numeric, neto_ars numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select x.moneda, x.importe,
         case x.moneda
           when 'ARS' then x.importe
           else round(x.importe * private.cotizacion_producto(x.producto_id, x.empresa_id, p_cotizacion), 2)
         end
    from dominio.precios_propios_empresa x
   where x.producto_id = p_producto
     and x.empresa_id = p_empresa
     and ((select auth.uid()) is null or x.organizacion_id = (select private.organizacion_id()));
$$;

create or replace view public.precios_empresa_neto
with (security_invoker = true)
as
select
  p.id as producto_id,
  e.id as empresa_id,
  p.organizacion_id,
  p.nombre,
  p.sku,
  p.moneda,
  x.central as central_ars,
  case
    when pp.moneda is not null then pp.neto_ars
    else private.aplicar_regla_precio(
           x.central, coalesce(r.base, 'central'), coalesce(r.ajuste_pct, 0), coalesce(r.redondeo_pesos, 10)
         )
  end as neto_ars,
  (pp.moneda is not null) as precio_propio
from dominio.productos p
join dominio.empresas e on e.organizacion_id = p.organizacion_id
left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
-- Dólar del proveedor del producto (solo si está en USD), unido una sola vez como tabla (sin una llamada por fila).
left join private.dolares_proveedores() dp on dp.proveedor_id = p.proveedor_id and p.moneda = 'USD'
cross join lateral (
  select private.a_pesos_con_tasa(p.precio_lista, p.moneda, case when p.moneda = 'USD' then coalesce(dp.tasa, private.cotizacion_para(p.organizacion_id, e.id)) end) as central
) x
left join lateral private.precio_propio_empresa(p.id, e.id) pp on true
where (select private.nivel_seccion('empresas')) in ('lectura', 'edicion');

comment on view public.precios_empresa_neto is
  'F-PRE-07/F-PRE-06/F-PRE-08/F-PRE-18: central y neto en pesos (sin IVA) por producto y empresa, con el dólar efectivo del producto (el de su proveedor o el General de la empresa según el alcance); `precio_propio` indica que el neto es el precio propio. Solo con la sección empresas.';

