-- MSF-1112 (F-VTA-40, épica MSF-1111, spec MSF-1111-venta-de-mostrador, RF-VTA-40-1/2/5, D2/D2b/D10/D12): RPC de
-- lectura `public.buscar_productos_mostrador`, con la que la venta de mostrador sugiere productos por nombre, código
-- web, SKU o código de barras, con el stock del depósito y el precio con IVA de una unidad.
--
-- Esquemas (Principio VII): no se crea ni altera ninguna tabla. La RPC es de plataforma (`public`) y lee `dominio`.
--
-- Reglas:
-- · `security definer` + `set search_path = ''`: el aislamiento lo hacen el filtro por organización de la sesión y el
--   nivel por empresa (`private.nivel_ventas_en_empresa(p_empresa_id) = 'edicion'`, el de `guardar_lineas_comprobante`),
--   no la RLS del llamador. Otra empresa, sin sesión o sin edición responden el mismo `42501`.
-- · Solo productos activos de la organización. Sin mayúsculas ni tildes (`private.normalizar_busqueda`). Mínimo 2
--   caracteres y máximo 100 (`22023`); tope de 1 a 20 sugerencias (8 por defecto). La comparación es por posición
--   (`strpos`), así que `%`, `_` y `\` se tratan como texto.
-- · Nombre: subcadena o similitud `pg_trgm` (umbral de la búsqueda global); SKU y código web: subcadena; código de
--   barras: igual o subcadena desde 4 dígitos. Orden: código exacto, SKU o código web que empieza con lo escrito, resto.
-- · Devuelve solo el disponible y el estado (el mínimo no sale, D3); el stock es el del depósito que la base asigna a
--   una línea sin depósito (`private.deposito_mostrador`). El precio es el de `private.precio_linea_venta` con 1 unidad
--   y el cliente «Consumidor final» de la organización, con la regla de IVA del guardado de líneas.
-- · No registra actividad (D2b-g): límite declarado. `buscar_producto_por_codigo_barras` no cambia.
--
-- Migración aditiva. Reversión (migración posterior, no en este PR):
--   drop function public.buscar_productos_mostrador(uuid, text, integer);

create or replace function public.buscar_productos_mostrador(p_empresa_id uuid, p_q text, p_limite integer default 8)
returns table (
  producto_id uuid, nombre text, sku text, codigo_web text, codigo_barras text,
  precio_con_iva numeric, disponible integer, estado_stock text
)
language plpgsql
stable
security definer
set search_path = ''
as $$
#variable_conflict use_variable
declare
  v_org uuid := (select private.organizacion_id());
  v_q text;
  v_limite integer := least(greatest(coalesce(p_limite, 8), 1), 20);
  v_umbral real := private.umbral_similitud_busqueda();
  v_deposito uuid;
  v_cliente_id uuid;
  v_tipo_cliente text;
  v_descuento numeric := 0;
  v_ahora timestamptz := clock_timestamp();
begin
  if v_org is null or (select auth.uid()) is null then
    raise exception 'Necesitás una sesión con organización para vender en el mostrador' using errcode = '42501';
  end if;
  if p_empresa_id is null or (select private.nivel_ventas_en_empresa(p_empresa_id)) <> 'edicion' then
    raise exception 'Tu rol no puede vender en el mostrador de esta tienda' using errcode = '42501';
  end if;
  if char_length(coalesce(p_q, '')) > 100 then
    raise exception 'La búsqueda admite hasta 100 caracteres' using errcode = '22023';
  end if;
  v_q := private.normalizar_busqueda(p_q);
  if char_length(v_q) < 2 then
    raise exception 'Escribí al menos 2 caracteres para buscar' using errcode = '22023';
  end if;

  v_deposito := private.deposito_mostrador(v_org, p_empresa_id);
  select cl.id, cl.tipo, coalesce(cl.descuento, 0) into v_cliente_id, v_tipo_cliente, v_descuento
    from dominio.clientes cl
   where cl.organizacion_id = v_org and cl.es_consumidor_final and cl.archivado_en is null
   order by cl.id
   limit 1;

  return query
  with candidatos as (
    select p.id, p.nombre, p.sku, p.codigo_web, p.codigo_barras,
           private.normalizar_busqueda(p.nombre) as norm_nombre,
           private.normalizar_busqueda(p.sku) as norm_sku,
           private.normalizar_busqueda(p.codigo_web) as norm_web
      from dominio.productos p
     where p.organizacion_id = v_org and p.activo
  ),
  elegidos as (
    select c.*,
           (case when c.norm_sku = v_q or c.norm_web = v_q or c.codigo_barras = v_q then 3
                 when (c.norm_sku <> '' and strpos(c.norm_sku, v_q) = 1)
                   or (c.norm_web <> '' and strpos(c.norm_web, v_q) = 1) then 2
                 else 1 end) as rango,
           extensions.word_similarity(v_q, c.norm_nombre) as similitud
      from candidatos c
     where strpos(c.norm_nombre, v_q) > 0
        or strpos(c.norm_sku, v_q) > 0
        or strpos(c.norm_web, v_q) > 0
        or c.codigo_barras = v_q
        or (v_q ~ '^[0-9]{4,}$' and strpos(coalesce(c.codigo_barras, ''), v_q) > 0)
        or extensions.word_similarity(v_q, c.norm_nombre) >= v_umbral
     order by rango desc, similitud desc, c.norm_nombre, c.id
     limit v_limite
  )
  select e.id, e.nombre, e.sku, e.codigo_web, e.codigo_barras,
         (case when pr.neto_unitario is null then null
               else round(pr.neto_unitario, 2)
                    + round(round(pr.neto_unitario, 2)
                            * (case when pr.alicuota_exenta then 0 else coalesce(pr.alicuota_porcentaje, 0) end) / 100, 2)
          end)::numeric,
         st.disponible, st.estado
    from elegidos e
    left join lateral (
      select *
        from private.precio_linea_venta(e.id, p_empresa_id, v_tipo_cliente, 1, v_descuento, v_ahora, true, v_cliente_id)
       where v_cliente_id is not null
    ) pr on true
    left join lateral private.stock_mostrador(v_org, p_empresa_id, e.id, v_deposito) st on true
   order by e.rango desc, e.similitud desc, e.norm_nombre, e.id;
end;
$$;

revoke execute on function public.buscar_productos_mostrador(uuid, text, integer) from public, anon;
grant execute on function public.buscar_productos_mostrador(uuid, text, integer) to authenticated;

comment on function public.buscar_productos_mostrador(uuid, text, integer) is
  'MSF-1112 (F-VTA-40): sugerencias de la venta de mostrador por nombre, código web, SKU o código de barras, con el disponible del depósito de la tienda y el precio con IVA de 1 unidad a Consumidor final. Exige ventas en edición en la empresa pedida; mínimo 2 y máximo 100 caracteres; no devuelve el mínimo de stock.';
