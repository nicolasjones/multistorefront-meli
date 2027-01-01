-- F-PRE-18a (MSF-1073, épica MSF-1070, FR-011, SC-001): `private.precios_usd_por_empresa` cuenta SOLO los precios que se calculan con el
-- dólar General. Un producto en USD cuyo proveedor trabaja en dólares con un tipo o un valor propio usa el dólar de ese proveedor: su precio
-- no se mueve cuando cambia el General, así que no cuenta como «precio que cambia». La función la usan las vistas previas
-- (`previsualizar_cotizacion`, `previsualizar_cambio_alcance` y `previsualizar_impacto_dolar`) y los conteos de
-- `confirmar_cotizacion` / `cambiar_alcance_cotizacion` (`precios_recalculados`, `precios_afectados`), que quedan exactos.
-- Con precio propio manda su moneda; si el producto está en USD pero el importe propio es en pesos, no cuenta (igual que antes).
-- Un precio propio en USD sobre un producto en pesos usa el General (`cotizacion_producto` solo da el dólar del proveedor a un producto en USD),
-- por eso sigue contando.
--
-- Esquema (Principio VII): sin tablas nuevas; función de `private`, `security invoker`, `search_path = ''`, mismos privilegios que antes.
-- Une `private.dolares_proveedores()` (definer, acotada a la organización de la sesión) para que el conteo no dependa del permiso
-- `cotizacion_dolar` de quien consulta.
-- Migración aditiva (`create or replace` con la misma firma). Reversión: restaurar la definición de `20270213100006_precios_propios_calculo.sql`.

create or replace function private.precios_usd_por_empresa(p_organizacion uuid)
returns table (empresa_id uuid, nombre text, precios integer)
language sql
stable
security invoker
set search_path = ''
as $$
  -- Con precio propio manda su moneda; sin él, la del producto. Se excluye el producto en USD con dólar de proveedor.
  select e.id, e.nombre,
         (select count(*)::integer from dominio.productos p
            left join dominio.precios_propios_empresa x
              on x.producto_id = p.id and x.empresa_id = e.id and x.organizacion_id = p.organizacion_id
            left join private.dolares_proveedores() dp
              on dp.proveedor_id = p.proveedor_id and p.moneda = 'USD'
           where p.organizacion_id = p_organizacion and p.activo
             and coalesce(x.moneda, p.moneda) = 'USD'
             and dp.proveedor_id is null)
    from dominio.empresas e
   where e.organizacion_id = p_organizacion and e.activa
   order by lower(e.nombre), e.id;
$$;

comment on function private.precios_usd_por_empresa(uuid) is
  'F-PRE-03/F-PRE-08/F-PRE-18: por empresa activa, cuántos precios se calculan con el dólar General (productos activos en USD sin precio propio en pesos, más los precios propios en USD), sin los productos en USD cuyo proveedor tiene su propio dólar.';
