-- F-PRE-18a (MSF-1073, épica MSF-1070, spec cotizacion-por-proveedor): precio final de la tienda (con y sin escala, con y sin cliente) con el dólar efectivo.
--
-- Familia «precio final de la tienda». `private.precio_final_publico` y `private.precio_final_publico_escala` pasan de convertir con el General
-- (`private.a_pesos`, `private.cotizacion_para`) al dólar efectivo del producto (R1): usan `private.a_pesos_producto` y, para un precio
-- propio, `private.neto_precio_propio_producto` (migración 20270616000000). Cada una parte de su definición VIGENTE y solo cambia la
-- conversión: firma, volatilidad, `security` y `search_path` no cambian, así que `create or replace` conserva sus privilegios. Sin
-- asignaciones de dólar (sin fila en proveedor_moneda_dolar) el resultado es idéntico al anterior.
-- Esquema (Principio VII): ninguna tabla nueva ni alterada.
--
-- Migración aditiva. Reversión: volver a aplicar la definición anterior de cada objeto:
--   private.precio_final_publico(uuid, uuid): 20270218500600_precio_final_publico_sin_escala_x1.sql
--   private.precio_final_publico_escala(uuid, uuid, text, uuid): 20270348000300_tienda_precios_lista_cliente.sql

create or replace function private.precio_final_publico(p_producto uuid, p_empresa uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case
           when coalesce(r.mostrar_con_iva, false)
             then private.aplicar_iva(x.neto, al.porcentaje, coalesce(al.exento, false))
           else x.neto
         end
    from dominio.productos p
    join dominio.empresas e on e.id = p_empresa and e.organizacion_id = p.organizacion_id
    join dominio.producto_empresa pe
      on pe.producto_id = p.id and pe.empresa_id = e.id and pe.organizacion_id = p.organizacion_id
    left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
    left join dominio.categorias c on c.id = p.categoria_id and c.organizacion_id = p.organizacion_id
    left join dominio.alicuotas_iva al
      on al.id = coalesce(p.alicuota_iva_id, c.alicuota_iva_id) and al.organizacion_id = p.organizacion_id
    left join dominio.precios_propios_empresa pp
      on pp.producto_id = p.id and pp.empresa_id = e.id and pp.organizacion_id = p.organizacion_id
    cross join lateral (
      select case
               when pp.moneda is not null
                 then private.neto_precio_propio_producto(pp.moneda, pp.importe, p.id, e.id)
               else private.aplicar_regla_precio(
                      private.a_pesos_producto(p.precio_lista, p.moneda, p.id, e.id),
                      coalesce(r.base, 'central'), coalesce(r.ajuste_pct, 0), coalesce(r.redondeo_pesos, 10))
             end as neto
    ) x
   where p.id = p_producto;
$$;

create or replace function private.precio_final_publico_escala(p_producto uuid, p_empresa uuid, p_escala text, p_cliente uuid default null)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_final numeric;
begin
  if p_escala is null or p_escala not in ('x1', 'x5', 'x10', 'x50') then
    raise exception 'La escala % no existe: usá x1, x5, x10 o x50', coalesce(p_escala, '(vacía)')
      using errcode = '22023';
  end if;

  select case
           when coalesce(r.mostrar_con_iva, false)
             then private.aplicar_iva(x.neto, al.porcentaje, coalesce(al.exento, false))
           else x.neto
         end
    into v_final
    from dominio.productos p
    join dominio.empresas e on e.id = p_empresa and e.organizacion_id = p.organizacion_id
    join dominio.producto_empresa pe
      on pe.producto_id = p.id and pe.empresa_id = e.id and pe.organizacion_id = p.organizacion_id
    left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
    left join dominio.producto_precios_escala s
      on s.producto_id = p.id and s.organizacion_id = p.organizacion_id and s.escala = p_escala
    left join dominio.categorias c on c.id = p.categoria_id and c.organizacion_id = p.organizacion_id
    left join dominio.alicuotas_iva al
      on al.id = coalesce(p.alicuota_iva_id, c.alicuota_iva_id) and al.organizacion_id = p.organizacion_id
    left join dominio.precios_propios_empresa pp
      on pp.producto_id = p.id and pp.empresa_id = e.id and pp.organizacion_id = p.organizacion_id
    left join lateral private.lista_precios_cliente(p_cliente, p.organizacion_id) lp on true
    cross join lateral (
      select case
               when pp.moneda is not null and (p_escala = 'x1' or s.precio is null)
                 then private.neto_precio_propio_producto(pp.moneda, pp.importe, p.id, e.id)
               -- F-CLI-21 (D5): la lista del cliente rige si no hay escala cargada ni precio propio (misma regla que precio_para_calculo).
               when lp.lista_id is not null and not (s.precio is not null and p_escala <> 'x1')
                 then private.aplicar_regla_precio(
                        private.a_pesos_producto(coalesce(s.precio, p.precio_lista), p.moneda, p.id, e.id),
                        'central_ajuste', lp.ajuste_pct, coalesce(r.redondeo_pesos, 10))
               else private.aplicar_regla_precio(
                      private.a_pesos_producto(coalesce(s.precio, p.precio_lista), p.moneda, p.id, e.id),
                      coalesce(r.base, 'central'), coalesce(r.ajuste_pct, 0), coalesce(r.redondeo_pesos, 10))
             end as neto
    ) x
   where p.id = p_producto;

  return v_final;
end;
$$;

