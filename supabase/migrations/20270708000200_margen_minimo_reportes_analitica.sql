-- MSF-1090 (F-PRE-32, épica MSF-1087): Rentabilidad de productos (tablero de Superset) suma la ganancia sobre el costo, el margen mínimo y la
-- marca «bajo el mínimo» (D21). Parte 2 de 4. Esquemas (Principio VII): `analitica` es el contrato de solo lectura de Superset; sin tablas nuevas.
--
-- Parte de la definición VIGENTE (20270616000600) y solo AGREGA tres columnas al final: ganancia_costo_pct, margen_minimo y bajo_minimo.
-- La vista no es `security_invoker`: aísla por la cláusula `rls` por `organizacion_id` del guest token (D21) y cada fila usa su propia
-- organización. El rol de Superset no ejecuta funciones de `private`, por eso la fórmula se escribe acá con la MISMA conversión de dólar de la
-- vista (precedente 20270616000600); un pgTAP compara su resultado con el núcleo `private.margen_calculo`. Compara todas las empresas y no
-- depende de la empresa activa. Sin costo, con costo 0 o sin mínimo efectivo (producto y, si no, empresa) las columnas quedan nulas.
-- Migración aditiva. Reversión (migración posterior): recrear la vista con la definición de 20270616000600 (`drop view` y `create`, porque
-- `create or replace` no quita columnas) y volver a otorgar `select` a `superset_analitica`.

create or replace view analitica.margen_producto_canal as
select p.organizacion_id, e.id as empresa_id, e.nombre as empresa_nombre, p.id as producto_id, p.nombre as producto_nombre, p.sku,
  x.precio_neto, x.costo, 0::numeric as comision,
  x.precio_neto - x.costo - x.costos_adicionales as margen,
  (x.precio_neto - x.costo - x.costos_adicionales) / x.precio_neto as margen_pct,
  case when ((x.precio_neto - x.costo - x.costos_adicionales) / x.precio_neto) < 0 then 'negativo'
       when ((x.precio_neto - x.costo - x.costos_adicionales) / x.precio_neto) < coalesce(c.umbral_margen_bajo, 0.10) then 'bajo'
       else 'ok' end as estado,
  x.costos_adicionales,
  case when x.costo > 0 then round((x.precio_neto - x.costo) / x.costo * 100, 2) end as ganancia_costo_pct,
  coalesce(p.margen_minimo, r.margen_minimo) as margen_minimo,
  case when x.costo > 0 and coalesce(p.margen_minimo, r.margen_minimo) is not null
       then x.precio_neto < round(x.costo * (1 + coalesce(p.margen_minimo, r.margen_minimo) / 100), 2) end as bajo_minimo
from dominio.productos p
-- La cotización se calcula una vez por empresa (`offset 0` evita que el planificador la evalúe por cada producto).
join (
  select e0.id, e0.organizacion_id, e0.nombre, e0.activa, analitica.cotizacion_para(e0.organizacion_id, e0.id) as cotizacion
    from dominio.empresas e0
  offset 0
) e on e.organizacion_id = p.organizacion_id
join dominio.producto_costos k on k.producto_id = p.id and k.organizacion_id = p.organizacion_id
left join dominio.rentabilidad_config c on c.organizacion_id = p.organizacion_id
-- Dólar del proveedor del producto (F-PRE-18, solo si está en USD): el rol de Superset ejecuta solo `analitica`.
left join analitica.dolares_proveedores() dp on dp.proveedor_id = p.proveedor_id and p.moneda = 'USD'
cross join lateral (select coalesce(dp.tasa, e.cotizacion) as tasa) dp_t
left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
left join dominio.precios_propios_empresa pp on pp.producto_id = p.id and pp.empresa_id = e.id and pp.organizacion_id = p.organizacion_id
cross join lateral (
  select case when p.precio_lista is null then null when p.moneda = 'ARS' then p.precio_lista when p.moneda = 'USD' then round(p.precio_lista * dp_t.tasa, 2) end as lista
) l
cross join lateral (
  -- Regla de precio de la tienda, escrita acá y no como llamada a `private.aplicar_regla_precio`: el permiso de EJECUTAR una
  -- función se comprueba contra quien consulta (el rol de solo lectura de Superset), no contra el dueño de la vista, y ese rol no
  -- puede ejecutar funciones de `private`. Misma fórmula que esa función.
  select case when pp.importe is not null
                then case pp.moneda when 'ARS' then pp.importe else round(pp.importe * dp_t.tasa, 2) end
              when l.lista is null then null
              when coalesce(r.base, 'central') = 'central_ajuste'
                then round(l.lista * (1 + coalesce(r.ajuste_pct, 0) / 100) / coalesce(r.redondeo_pesos, 10)) * coalesce(r.redondeo_pesos, 10)
              else l.lista end as precio_neto
) n
cross join lateral (
  select n.precio_neto,
         case when k.costo is null then null when p.moneda = 'ARS' then k.costo when p.moneda = 'USD' then round(k.costo * dp_t.tasa, 2) end as costo,
         (select coalesce(sum(case a.tipo when 'porcentaje' then n.precio_neto * a.valor / 100 else a.valor end), 0)
            from dominio.costos_adicionales_canal a where a.empresa_id = e.id and a.activo) as costos_adicionales
) x
where p.activo and e.activa and x.precio_neto > 0 and x.costo is not null;

