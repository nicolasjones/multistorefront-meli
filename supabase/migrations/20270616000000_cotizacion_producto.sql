-- F-PRE-18a (MSF-1073, épica MSF-1070, spec cotizacion-por-proveedor): el punto único del dólar efectivo de un producto.
--
-- Regla R1 (D5): un producto en USD cuyo proveedor trabaja en dólares usa el dólar de ese proveedor (un tipo de dólar o su valor propio);
-- cualquier otro caso (sin proveedor, proveedor en pesos, sin asignación o asignado a «General») usa el General de la empresa según el
-- alcance (`private.cotizacion_para`). Un producto en pesos no usa ningún dólar. Esta migración solo agrega las funciones; las que hoy
-- convierten con `private.a_pesos` pasan a usarlas en las migraciones siguientes (`…000100` a `…000800`).
--
-- Esquema (Principio VII), objeto por objeto: ninguna tabla nueva ni alterada.
--   private.cotizacion_producto(uuid, uuid)            private  SECURITY DEFINER: el dólar efectivo del producto (R1); deduce la organización
--                                                      del producto y no depende de los permisos de quien llama (la RLS de las tablas de
--                                                      dólares exige `cotizacion_dolar`, y el precio no puede cambiar según el rol).
--   private.cotizacion_producto(uuid, uuid, numeric)   private  ídem con un General hipotético (vistas previas del impacto del dólar y
--                                                      del cambio de alcance): lo usan los productos cuyo dólar es el General.
--   private.a_pesos_producto(numeric, text, uuid, uuid) private  importe → pesos con el dólar efectivo del producto (ARS tal cual).
--   private.dolares_proveedores()                       private  SECURITY DEFINER: los dólares de los proveedores de la organización de la
--                                                      sesión (proveedor, tasa) para unirlos como tabla en un listado sin una llamada por fila.
--   private.neto_precio_propio_producto(text, numeric, uuid, uuid) private  neto de un precio propio con el dólar efectivo del producto.
--   analitica.dolares_proveedores()                     analitica SECURITY DEFINER: lo mismo para las vistas de Superset (todas las
--                                                      organizaciones, como el resto de `analitica`); solo el rol `superset_analitica`.
--
-- Seguridad (D11, FR-013): `cotizacion_producto` devuelve solo un número y deduce la organización de la FILA del producto, nunca de un
-- argumento ni de la sesión. NO compara con la organización de la sesión de panel: la tienda pública calcula precios con cualquier sesión
-- (una persona de otra organización o un cliente que mira una tienda ajena) y esas funciones `definer` llaman a esta; un rechazo por
-- sesión rompería esa tienda (lo prueba precios_propios_empresa / simulador_precio_propio con la sesión de otra organización). La barrera
-- es estructural: el esquema `private` no está expuesto por PostgREST, `anon` no ejecuta nada de esto, un producto inexistente da null igual
-- que uno ajeno inaccesible y lo único que sale es una tasa que ya se deduce del precio que la tienda muestra (D13). Las listas de
-- dólares de los proveedores (`dolares_proveedores`) sí se acotan a la organización de la sesión de panel. Todas las funciones nuevas
-- tienen `search_path = ''`, `revoke … from public, anon` y `grant execute` explícito.
--
-- Migración aditiva. Reversión (migración posterior, después de restaurar las funciones de las migraciones siguientes):
--   drop function analitica.dolares_proveedores();
--   drop function private.neto_precio_propio_producto(text, numeric, uuid, uuid);
--   drop function private.dolares_proveedores();
--   drop function private.a_pesos_producto(numeric, text, uuid, uuid);
--   drop function private.cotizacion_producto(uuid, uuid, numeric);
--   drop function private.cotizacion_producto(uuid, uuid);

-- ============================================================================
-- El dólar efectivo de un producto
-- ============================================================================

create or replace function private.cotizacion_producto(p_producto uuid, p_empresa uuid, p_general numeric)
returns numeric
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid;
  v_proveedor uuid;
  v_moneda text;
  v_tasa numeric;
begin
  select p.organizacion_id, p.proveedor_id, p.moneda
    into v_organizacion, v_proveedor, v_moneda
    from dominio.productos p
   where p.id = p_producto;

  -- Producto inexistente: null, igual para cualquier sesión (no revela si existe). La organización sale SIEMPRE de la fila del producto.
  if v_organizacion is null then
    return null;
  end if;

  if v_moneda = 'USD' and v_proveedor is not null then
    select case a.dolar_modo when 'propio' then a.valor_propio when 'tipo' then t.valor end
      into v_tasa
      from dominio.proveedor_moneda_dolar a
      left join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id = a.organizacion_id
     where a.proveedor_id = v_proveedor and a.organizacion_id = v_organizacion
       and a.moneda_costo = 'USD' and a.dolar_modo in ('tipo', 'propio');
  end if;

  return coalesce(v_tasa, p_general, private.cotizacion_para(v_organizacion, p_empresa));
end;
$$;

comment on function private.cotizacion_producto(uuid, uuid, numeric) is
  'F-PRE-18 (R1): dólar efectivo de un producto: el de su proveedor (tipo o valor propio) si el producto está en USD y el proveedor trabaja en dólares; si no, `p_general` (un General hipotético, para las vistas previas) o el General de la empresa según el alcance. Deduce la organización de la fila del producto (nunca de la sesión: la tienda la usa con cualquier sesión); un producto inexistente da null. Definer: no depende de los permisos de quien llama. Devuelve solo un número.';

create or replace function private.cotizacion_producto(p_producto uuid, p_empresa uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select private.cotizacion_producto(p_producto, p_empresa, null::numeric);
$$;

comment on function private.cotizacion_producto(uuid, uuid) is
  'F-PRE-18 (R1, FR-007, D11): punto único del dólar efectivo de un producto con el General de la empresa (ver la versión de tres argumentos).';

revoke execute on function private.cotizacion_producto(uuid, uuid, numeric) from public, anon;
grant execute on function private.cotizacion_producto(uuid, uuid, numeric) to authenticated;
revoke execute on function private.cotizacion_producto(uuid, uuid) from public, anon;
grant execute on function private.cotizacion_producto(uuid, uuid) to authenticated;

-- ============================================================================
-- Importe en pesos con el dólar efectivo del producto
-- ============================================================================

create or replace function private.a_pesos_producto(p_importe numeric, p_moneda text, p_producto uuid, p_empresa uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_importe is null then null
    when p_moneda = 'ARS' then p_importe
    when p_moneda = 'USD' then round(p_importe * private.cotizacion_producto(p_producto, p_empresa), 2)
    else null
  end;
$$;

comment on function private.a_pesos_producto(numeric, text, uuid, uuid) is
  'F-PRE-18 (FR-007, D11): importe en pesos con el dólar efectivo del producto en la empresa (ver private.cotizacion_producto). ARS tal cual; USD × dólar; sin cotización → null. Reemplaza a private.a_pesos en todo lugar que convierte el importe de un producto.';

revoke execute on function private.a_pesos_producto(numeric, text, uuid, uuid) from public, anon;
grant execute on function private.a_pesos_producto(numeric, text, uuid, uuid) to authenticated;

-- Neto de un precio propio de empresa con el dólar efectivo del producto (el precio propio en USD usa el dólar del producto).
create or replace function private.neto_precio_propio_producto(p_moneda text, p_importe numeric, p_producto uuid, p_empresa uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select case p_moneda when 'ARS' then p_importe else round(p_importe * private.cotizacion_producto(p_producto, p_empresa), 2) end;
$$;

comment on function private.neto_precio_propio_producto(text, numeric, uuid, uuid) is
  'F-PRE-18: neto en pesos de un precio propio de empresa con el dólar efectivo del producto (ARS tal cual; USD × dólar). Reemplaza a private.neto_precio_propio en los cálculos de precio.';

revoke execute on function private.neto_precio_propio_producto(text, numeric, uuid, uuid) from public, anon, authenticated;

-- ============================================================================
-- Dólares de los proveedores como tabla (listados sin una llamada por fila)
-- ============================================================================

create or replace function private.dolares_proveedores()
returns table (proveedor_id uuid, tasa numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select a.proveedor_id,
         case a.dolar_modo when 'propio' then a.valor_propio else t.valor end
    from dominio.proveedor_moneda_dolar a
    left join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id = a.organizacion_id
   where a.moneda_costo = 'USD' and a.dolar_modo in ('tipo', 'propio')
     and a.organizacion_id = (select private.organizacion_id());
$$;

comment on function private.dolares_proveedores() is
  'F-PRE-18: dólar (tasa) de cada proveedor de la organización de la sesión que usa un tipo o un valor propio; los demás usan el General y no figuran. Definer para que el precio no dependa del permiso `cotizacion_dolar` de quien consulta; sin sesión de panel no devuelve filas. Se une como tabla en los listados.';

revoke execute on function private.dolares_proveedores() from public, anon;
grant execute on function private.dolares_proveedores() to authenticated;

create or replace function analitica.dolares_proveedores()
returns table (proveedor_id uuid, tasa numeric)
language sql
stable
security definer
set search_path = ''
as $$
  select a.proveedor_id,
         case a.dolar_modo when 'propio' then a.valor_propio else t.valor end
    from dominio.proveedor_moneda_dolar a
    left join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id = a.organizacion_id
   where a.moneda_costo = 'USD' and a.dolar_modo in ('tipo', 'propio');
$$;

comment on function analitica.dolares_proveedores() is
  'F-PRE-18: envoltorio SECURITY DEFINER para el rol de Superset: dólar de cada proveedor con un tipo o un valor propio (las vistas de analitica ya exponen todas las organizaciones y las acota el panel). Los demás proveedores usan el General.';

revoke execute on function analitica.dolares_proveedores() from public, anon, authenticated;
grant execute on function analitica.dolares_proveedores() to superset_analitica;
