-- F-PRE-18a (MSF-1073, épica MSF-1070, spec cotizacion-por-proveedor): simulador de precios por empresa e impacto del dólar y del cambio de alcance con el dólar efectivo.
--
-- Familia «simulador e impacto del dólar». Cada objeto de abajo pasa de convertir con el General (`private.a_pesos`, `private.cotizacion_para`) a usar el
-- dólar efectivo del producto (R1, `private.cotizacion_producto` y `private.a_pesos_producto`, migración 20270614000500). Cada uno parte
-- de su definición VIGENTE (la última migración que lo define) y solo cambia la conversión: firma, columnas, volatilidad, `security` y
-- `search_path` no cambian, así que `create or replace` conserva sus privilegios. Sin asignaciones de dólar (sin fila en
-- proveedor_moneda_dolar) el resultado es idéntico al anterior.
-- Esquema (Principio VII): ninguna tabla nueva ni alterada.
-- En las vistas previas del impacto del dólar y del cambio de alcance, «Nuevo» cambia solo lo que depende del General: un producto cuyo
-- dólar es el de su proveedor conserva el suyo (`private.cotizacion_producto(producto, empresa, general_hipotético)`).
--
-- Migración aditiva. Reversión: volver a aplicar la definición anterior de cada objeto:
--   public.previsualizar_precios_empresa(uuid, text, numeric, integer): 20270507420000_alicuotas_escalas_precios_y_proveedores_responden_4xx.sql
--   public.previsualizar_impacto_dolar(numeric, uuid): 20270305130000_previsualizar_impacto_dolar.sql
--   public.previsualizar_cambio_alcance(text): 20270218500300_cotizacion_configuracion_y_alcance_revision.sql
--   public.previsualizar_cotizacion(uuid): 20270507470000_listas_precios_variantes_y_precios_masivos_responden_4xx.sql

create or replace function public.previsualizar_precios_empresa(
  p_empresa uuid,
  p_base text,
  p_ajuste_pct numeric default 0,
  p_muestra integer default 6
)
returns table (
  producto_id uuid,
  nombre text,
  sku text,
  moneda text,
  central_ars numeric,
  neto_ars numeric,
  final_ars numeric,
  precio_propio boolean
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_ajuste numeric;
begin
  if v_organizacion is null or (select private.nivel_seccion('empresas')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver los precios de la empresa' using errcode = '42501';
  end if;
  if p_base is null or p_base not in ('central', 'central_ajuste') then
    raise exception 'Elegí una base de precio válida' using errcode = '23514';
  end if;
  v_ajuste := case when p_base = 'central' then 0 else p_ajuste_pct end;
  if v_ajuste is null or v_ajuste <= -100 or v_ajuste <> round(v_ajuste, 3) then
    raise exception 'El ajuste debe ser mayor a −100 %% y tener hasta 3 decimales' using errcode = '23514';
  end if;
  if abs(v_ajuste) >= 10000 then
    raise exception 'El ajuste es demasiado grande' using errcode = '22003';
  end if;
  if not exists (
    select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = v_organizacion
  ) then
    raise exception 'La empresa no existe en tu organización' using errcode = 'PT404';
  end if;

  -- La muestra se recorta ANTES de calcular nada: primero se ordena y limita (barato, solo columnas de la tabla) y
  -- recién sobre esas filas se resuelven la conversión, el precio propio y el IVA. Con un catálogo grande, cada
  -- cambio del ajuste cuesta como mucho `p_muestra` evaluaciones, no una por producto de la organización.
  return query
  select m.id, m.nombre, m.sku, m.moneda, x.central,
         case when pp.moneda is not null then pp.neto_ars
              else private.aplicar_regla_precio(x.central, p_base, v_ajuste, 10) end,
         private.aplicar_iva(
           case when pp.moneda is not null then pp.neto_ars
                else private.aplicar_regla_precio(x.central, p_base, v_ajuste, 10) end,
           al.porcentaje, coalesce(al.exento, false)),
         (pp.moneda is not null)
    from (
      select p.id, p.nombre, p.sku, p.moneda, p.precio_lista, p.organizacion_id
        from dominio.productos p
       where p.organizacion_id = v_organizacion and p.activo
       order by lower(p.nombre), p.id
       limit least(greatest(coalesce(p_muestra, 6), 1), 20)
    ) m
    cross join lateral (
      select private.a_pesos_producto(m.precio_lista, m.moneda, m.id, p_empresa) as central
    ) x
    left join lateral private.precio_propio_empresa(m.id, p_empresa) pp on true
    left join lateral private.alicuota_producto(m.id) al on true
   order by lower(m.nombre), m.id;
end;
$$;

create or replace function public.previsualizar_impacto_dolar(p_valor numeric, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_config record;
  v_empresa uuid;
  v_vigente numeric;
  v_variacion numeric;
  v_recalcula boolean;
  v_empresas jsonb;
  v_muestra jsonb;
begin
  if v_organizacion is null or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede ver la vista previa de la cotización' using errcode = '42501';
  end if;
  select * into v_config from private.cotizacion_config(v_organizacion);
  v_empresa := private.empresa_de_cotizacion(v_organizacion, p_empresa);

  -- Mismo criterio que `cargar_cotizacion` (lo que la vista previa acepta es lo que luego se puede cargar):
  -- mayor a cero, sin NaN ni infinito, hasta 4 decimales y menor a 1e10 (evita números gigantes en la respuesta).
  if p_valor is null or p_valor::text in ('NaN', 'Infinity', '-Infinity') or p_valor <= 0
     or p_valor <> round(p_valor, 4) or p_valor >= 10000000000 then
    raise exception 'El valor del dólar no es válido' using errcode = '22023';
  end if;

  -- Contra la cotización APLICADA, la misma que decide `confirmar_cotizacion` (MSF-352).
  v_vigente := private.cotizacion_para(v_organizacion, v_empresa);
  v_variacion := case when v_vigente is null then null else round((p_valor / v_vigente - 1) * 100, 4) end;
  -- Mismo criterio que `confirmar_cotizacion`: sin cotización previa siempre se aplica; si no, |variación| ≥ umbral.
  v_recalcula := v_vigente is null or abs(p_valor - v_vigente) * 100 >= v_vigente * v_config.umbral_pct;

  select coalesce(jsonb_agg(jsonb_build_object('empresa_id', u.empresa_id, 'nombre', u.nombre, 'precios', u.precios)
                            order by lower(u.nombre), u.empresa_id), '[]'::jsonb)
    into v_empresas
    from private.precios_usd_por_empresa(v_organizacion) u
   where v_empresa is null or u.empresa_id = v_empresa;

  -- Muestra: productos que alguna empresa del alcance calcula en USD (el producto en USD sin precio propio en pesos, o
  -- cualquier producto con precio propio en USD). «Nuevo» convierte con la cotización pendiente; un precio propio en
  -- pesos no cambia y un producto en ARS no se multiplica por el dólar.
  select coalesce(jsonb_agg(m.fila order by m.orden), '[]'::jsonb) into v_muestra
    from (
      select row_number() over (order by lower(p.nombre), p.id) as orden,
             jsonb_build_object(
               'producto', p.nombre, 'sku', p.sku, 'usd', case when p.moneda = 'USD' then p.precio_lista end,
               'por_empresa', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'empresa_id', e.id,
                          'usd', case when x.moneda is not null then case when x.moneda = 'USD' then x.importe end
                                      when p.moneda = 'USD' then p.precio_lista end,
                          'hoy', private.precio_visible_con_redondeo(
                                   private.a_pesos_producto(p.precio_lista, p.moneda, p.id, e.id),
                                   p.id, e.id, v_config.redondeo_pesos),
                          'nuevo', private.precio_visible_con_cotizacion(
                                   case p.moneda when 'USD' then round(p.precio_lista * private.cotizacion_producto(p.id, e.id, p_valor), 2) else p.precio_lista end,
                                   p.id, e.id, v_config.redondeo_pesos, p_valor)
                        ) order by lower(e.nombre), e.id), '[]'::jsonb)
                   from dominio.empresas e
                   left join dominio.precios_propios_empresa x
                     on x.producto_id = p.id and x.empresa_id = e.id and x.organizacion_id = p.organizacion_id
                  where e.organizacion_id = p.organizacion_id and e.activa
                    and (v_empresa is null or e.id = v_empresa)
               )
             ) as fila
        from dominio.productos p
       where p.organizacion_id = v_organizacion and p.activo
         and exists (
           select 1 from dominio.empresas e
             left join dominio.precios_propios_empresa x
               on x.producto_id = p.id and x.empresa_id = e.id and x.organizacion_id = p.organizacion_id
            where e.organizacion_id = p.organizacion_id and e.activa
              and (v_empresa is null or e.id = v_empresa)
              and coalesce(x.moneda, p.moneda) = 'USD')
       order by lower(p.nombre), p.id
       limit 6
    ) m;

  return jsonb_build_object(
    'variacion_pct', v_variacion,
    'recalcula', v_recalcula,
    'empresas', v_empresas,
    'muestra', v_muestra,
    'umbral_pct', v_config.umbral_pct,
    'confirmacion_pct', v_config.confirmacion_pct,
    'redondeo_pesos', v_config.redondeo_pesos
  );
end;
$$;

create or replace function public.previsualizar_cambio_alcance(p_alcance text)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_config record;
  v_general numeric;
  v_empresas jsonb;
  v_muestra jsonb;
begin
  if v_organizacion is null or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede cambiar el alcance de la cotización' using errcode = '42501';
  end if;
  if p_alcance is null or p_alcance not in ('sistema', 'empresa') then
    raise exception 'Elegí un alcance válido' using errcode = '22023';
  end if;

  select * into v_config from private.cotizacion_config(v_organizacion);
  v_general := private.cotizacion_para(v_organizacion, null);
  -- «Hoy»: el valor que rige a cada empresa ahora. «Nuevo»: el general (sistema→empresa: cada empresa arranca
  -- con la vigente, así que no cambia ninguna; empresa→sistema: todas pasan a la general).
  select coalesce(jsonb_agg(jsonb_build_object(
           'empresa_id', e.id, 'nombre', e.nombre,
           'precios_que_cambian',
             case when p_alcance <> v_config.alcance
                       and private.cotizacion_para(v_organizacion, e.id) is distinct from v_general
                  then (select u.precios from private.precios_usd_por_empresa(v_organizacion) u where u.empresa_id = e.id)
                  else 0 end
         ) order by lower(e.nombre), e.id), '[]'::jsonb)
    into v_empresas
    from dominio.empresas e
   where e.organizacion_id = v_organizacion and e.activa;

  select coalesce(jsonb_agg(m.fila order by m.orden), '[]'::jsonb) into v_muestra
    from (
      select row_number() over (order by lower(p.nombre), p.id) as orden,
             jsonb_build_object(
               'producto', p.nombre, 'sku', p.sku, 'usd', case when p.moneda = 'USD' then p.precio_lista end,
               'por_empresa', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'empresa_id', e.id,
                          'usd', case when x.moneda is not null then case when x.moneda = 'USD' then x.importe end
                                      when p.moneda = 'USD' then p.precio_lista end,
                          'hoy', private.precio_visible_con_redondeo(
                                   private.a_pesos_producto(p.precio_lista, p.moneda, p.id, e.id),
                                   p.id, e.id, v_config.redondeo_pesos),
                          -- «Nuevo»: con la cotización DESTINO (la general), también para el precio propio en USD.
                          'nuevo', private.precio_visible_con_cotizacion(
                                   case p.moneda when 'USD' then round(p.precio_lista * private.cotizacion_producto(p.id, e.id, v_general), 2) else p.precio_lista end,
                                   p.id, e.id, v_config.redondeo_pesos, v_general)
                        ) order by lower(e.nombre), e.id), '[]'::jsonb)
                   from dominio.empresas e
                   left join dominio.precios_propios_empresa x
                     on x.producto_id = p.id and x.empresa_id = e.id and x.organizacion_id = p.organizacion_id
                  where e.organizacion_id = p.organizacion_id and e.activa
               )
             ) as fila
        from dominio.productos p
       where p.organizacion_id = v_organizacion and p.activo
         and p_alcance <> v_config.alcance
         and exists (
           select 1 from dominio.empresas e
             left join dominio.precios_propios_empresa x
               on x.producto_id = p.id and x.empresa_id = e.id and x.organizacion_id = p.organizacion_id
            where e.organizacion_id = p.organizacion_id and e.activa and coalesce(x.moneda, p.moneda) = 'USD')
       order by lower(p.nombre), p.id
       limit 6
    ) m;

  return jsonb_build_object(
    'alcance_actual', v_config.alcance, 'empresas', v_empresas, 'muestra', v_muestra,
    'redondeo_pesos', v_config.redondeo_pesos
  );
end;
$$;

CREATE OR REPLACE FUNCTION public.previsualizar_cotizacion(p_empresa uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO ''
AS $function$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_config record;
  v_empresa uuid;
  v_pendiente dominio.cotizacion_pendiente;
  v_vigente numeric;
  v_variacion numeric;
  v_recalcula boolean;
  v_empresas jsonb;
  v_muestra jsonb;
begin
  if v_organizacion is null or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion' then
    raise exception 'Tu rol no puede ver la vista previa de la cotización' using errcode = '42501';
  end if;
  select * into v_config from private.cotizacion_config(v_organizacion);
  v_empresa := private.empresa_de_cotizacion(v_organizacion, p_empresa);

  select * into v_pendiente from dominio.cotizacion_pendiente p
   where p.organizacion_id = v_organizacion and p.empresa_id is not distinct from v_empresa and p.expira_en > now();
  if not found then
    raise exception 'sin_cotizacion_pendiente' using errcode = 'PT404';
  end if;

  -- Contra la cotización APLICADA, la misma que decide `confirmar_cotizacion` (MSF-352).
  v_vigente := private.cotizacion_para(v_organizacion, v_empresa);
  v_variacion := case when v_vigente is null then null else round((v_pendiente.valor / v_vigente - 1) * 100, 4) end;
  -- Mismo criterio que `confirmar_cotizacion`: sin cotización previa siempre se aplica; si no, |variación| ≥ umbral.
  v_recalcula := v_vigente is null or abs(v_pendiente.valor - v_vigente) * 100 >= v_vigente * v_config.umbral_pct;

  select coalesce(jsonb_agg(jsonb_build_object('empresa_id', u.empresa_id, 'nombre', u.nombre, 'precios', u.precios)
                            order by lower(u.nombre), u.empresa_id), '[]'::jsonb)
    into v_empresas
    from private.precios_usd_por_empresa(v_organizacion) u
   where v_empresa is null or u.empresa_id = v_empresa;

  -- Muestra: productos que alguna empresa del alcance calcula en USD (el producto en USD sin precio propio en pesos, o
  -- cualquier producto con precio propio en USD). «Nuevo» convierte con la cotización pendiente; un precio propio en
  -- pesos no cambia y un producto en ARS no se multiplica por el dólar.
  select coalesce(jsonb_agg(m.fila order by m.orden), '[]'::jsonb) into v_muestra
    from (
      select row_number() over (order by lower(p.nombre), p.id) as orden,
             jsonb_build_object(
               'producto', p.nombre, 'sku', p.sku, 'usd', case when p.moneda = 'USD' then p.precio_lista end,
               'por_empresa', (
                 select coalesce(jsonb_agg(jsonb_build_object(
                          'empresa_id', e.id,
                          'usd', case when x.moneda is not null then case when x.moneda = 'USD' then x.importe end
                                      when p.moneda = 'USD' then p.precio_lista end,
                          'hoy', private.precio_visible_con_redondeo(
                                   private.a_pesos_producto(p.precio_lista, p.moneda, p.id, e.id),
                                   p.id, e.id, v_config.redondeo_pesos),
                          'nuevo', private.precio_visible_con_cotizacion(
                                   case p.moneda when 'USD' then round(p.precio_lista * private.cotizacion_producto(p.id, e.id, v_pendiente.valor), 2) else p.precio_lista end,
                                   p.id, e.id, v_config.redondeo_pesos, v_pendiente.valor)
                        ) order by lower(e.nombre), e.id), '[]'::jsonb)
                   from dominio.empresas e
                   left join dominio.precios_propios_empresa x
                     on x.producto_id = p.id and x.empresa_id = e.id and x.organizacion_id = p.organizacion_id
                  where e.organizacion_id = p.organizacion_id and e.activa
                    and (v_empresa is null or e.id = v_empresa)
               )
             ) as fila
        from dominio.productos p
       where p.organizacion_id = v_organizacion and p.activo
         and exists (
           select 1 from dominio.empresas e
             left join dominio.precios_propios_empresa x
               on x.producto_id = p.id and x.empresa_id = e.id and x.organizacion_id = p.organizacion_id
            where e.organizacion_id = p.organizacion_id and e.activa
              and (v_empresa is null or e.id = v_empresa)
              and coalesce(x.moneda, p.moneda) = 'USD')
       order by lower(p.nombre), p.id
       limit 6
    ) m;

  return jsonb_build_object(
    'variacion_pct', v_variacion,
    'recalcula', v_recalcula,
    'empresas', v_empresas,
    'muestra', v_muestra,
    'umbral_pct', v_config.umbral_pct,
    'confirmacion_pct', v_config.confirmacion_pct,
    'redondeo_pesos', v_config.redondeo_pesos
  );
end;
$function$;

