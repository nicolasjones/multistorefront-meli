-- MSF-1090 (F-PRE-32, épica MSF-1087): el listado de productos informa el margen mínimo (D21, D22, D23).
-- Parte 1 de 4. Esquemas (Principio VII): cálculo → `private`; la vista de lectura sigue en `public`; sin tablas ni columnas nuevas de datos.
--
-- `public.v_productos_listado` (security_invoker, definición vigente de 20270610000100) suma tres columnas AL FINAL, cada una como subconsulta
-- escalar del `select` (no `join lateral`): el planificador descarta las que la consulta no pide, así que el listado que no las selecciona
-- cuesta lo mismo que hoy y `exportar_productos`, `nombre_norm(v_productos_listado)` y demás dependientes no pagan el cálculo.
--   empresas_bajo_minimo uuid[]   empresas accesibles y activas donde el producto queda bajo el mínimo (vacía sin `rentabilidad`).
--   ganancia_empresas jsonb       {empresa_id: ganancia sobre el costo en %} de las empresas accesibles donde se puede evaluar (vacío sin permiso).
--   filtro_bajo_minimo uuid[]     SOLO PARA FILTRAR: lo mismo que `empresas_bajo_minimo`, pero calculado por conjuntos con `private.bajo_minimo_sesion()`
--                                 (una sola pasada del núcleo para todo el catálogo) y unido con un `left join` a un subselect agrupado por producto: si la
--                                 consulta no lo pide, el planificador quita la unión y no cuesta nada; si filtra por él, cuesta una pasada en vez de una
--                                 llamada por fila (medido en el CI: por fila, 3 min con 50.000 productos y 2 empresas). La pantalla pide el dato por
--                                 fila solo para las filas de la página y filtra con este.
--   minimo_visible boolean        la persona tiene `rentabilidad` ≥ lectura. El filtro «Bajo el mínimo» se arma como
--                                 `minimo_visible.eq.false` OR `empresas_bajo_minimo.ov.{…}`: sin permiso todas las filas pasan y el contador no
--                                 cambia, ni con un filtro armado a mano (SR-004, D19).
-- Las dos funciones de apoyo son `security definer` (el núcleo `margen_calculo` es solo `service_role`), con la compuerta `rentabilidad`
-- y las empresas accesibles DENTRO; se evalúa el precio neto vigente de la empresa, sin descuentos por cantidad ni por total (D23).
--
-- Migración aditiva. Reversión (migración posterior): recrear `public.v_productos_listado` sin las tres columnas (definición de
-- 20270610000100: `create or replace` no quita columnas, así que `drop view public.v_productos_listado` y volver a crearla con sus
-- `revoke`/`grant`; sus dependientes se recrean con ella) y `drop function private.minimo_visible()`, `private.bajo_minimo_sesion()`,
-- `private.empresas_bajo_minimo_de(uuid)` y `private.ganancias_por_empresa_de(uuid)`.

create or replace function private.minimo_visible()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select private.organizacion_id()) is not null
     and (select private.nivel_seccion('rentabilidad')) in ('lectura', 'edicion');
$$;

comment on function private.minimo_visible() is
  'MSF-1090: la persona de la sesión tiene rentabilidad ≥ lectura en su organización. Lo usa el listado de productos para que el filtro «Bajo el mínimo» no cambie el resultado sin permiso.';

revoke execute on function private.minimo_visible() from public, anon;
grant execute on function private.minimo_visible() to authenticated;

create or replace function private.empresas_bajo_minimo_de(p_producto uuid)
returns uuid[]
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  if not (select private.minimo_visible()) then
    return '{}'::uuid[];
  end if;
  return coalesce((
    select array_agg(e.id order by e.id)
      from (select a as id from private.empresas_accesibles() a) e
      cross join lateral private.margen_calculo(v_organizacion, e.id, array[p_producto]) m
     where m.bajo_minimo
  ), '{}'::uuid[]);
end;
$$;

comment on function private.empresas_bajo_minimo_de(uuid) is
  'MSF-1090 (D22): empresas accesibles y activas donde el producto de la organización de la sesión queda bajo el margen mínimo. Vacía sin rentabilidad ≥ lectura. Usa el núcleo margen_calculo (una sola fórmula).';

revoke execute on function private.empresas_bajo_minimo_de(uuid) from public, anon;
grant execute on function private.empresas_bajo_minimo_de(uuid) to authenticated;

create or replace function private.ganancias_por_empresa_de(p_producto uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  if not (select private.minimo_visible()) then
    return '{}'::jsonb;
  end if;
  return coalesce((
    select jsonb_object_agg(e.id::text, m.ganancia_pct)
      from (select a as id from private.empresas_accesibles() a) e
      cross join lateral private.margen_calculo(v_organizacion, e.id, array[p_producto]) m
  ), '{}'::jsonb);
end;
$$;

comment on function private.ganancias_por_empresa_de(uuid) is
  'MSF-1090 (D22): {empresa_id: ganancia sobre el costo en %} del producto en cada empresa accesible donde se puede evaluar (con costo > 0 y un mínimo efectivo). Vacío sin rentabilidad ≥ lectura.';

revoke execute on function private.ganancias_por_empresa_de(uuid) from public, anon;
grant execute on function private.ganancias_por_empresa_de(uuid) to authenticated;

create or replace function private.bajo_minimo_sesion()
returns table (producto_id uuid, empresa_id uuid)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
begin
  if not (select private.minimo_visible()) then
    return;
  end if;
  -- Activos (el núcleo sin lista) más los inactivos por lista: el listado muestra el chip de un producto inactivo (filtro de estado),
  -- así que el filtro lo trae igual que la columna por fila.
  return query
    select m.producto_id, e.id
      from (select a as id from private.empresas_accesibles() a) e
      cross join lateral private.margen_calculo(v_organizacion, e.id) m
     where m.bajo_minimo
    union all
    select m.producto_id, e.id
      from (select a as id from private.empresas_accesibles() a) e
      cross join lateral private.margen_calculo(
        v_organizacion, e.id,
        coalesce((select array_agg(p.id) from dominio.productos p where p.organizacion_id = v_organizacion and not p.activo), '{}'::uuid[])) m  -- lista vacía, no null: null evalúa todos los activos
     where m.bajo_minimo;
end;
$$;

comment on function private.bajo_minimo_sesion() is
  'MSF-1090 (D22): pares (producto, empresa accesible) de la organización de la sesión que quedan bajo el margen mínimo, calculados por conjuntos (una pasada del núcleo por empresa). Vacío sin rentabilidad ≥ lectura. Lo usa el filtro del listado.';

revoke execute on function private.bajo_minimo_sesion() from public, anon;
grant execute on function private.bajo_minimo_sesion() to authenticated;

create or replace view public.v_productos_listado
with (security_invoker = true) as
SELECT id,
    organizacion_id,
    nombre,
    sku,
    activo,
    ( SELECT i.ruta
           FROM dominio.producto_imagenes i
          WHERE ((i.producto_id = p.id) AND (i.organizacion_id = p.organizacion_id))
          ORDER BY i.posicion
         LIMIT 1) AS imagen_ruta,
    updated_at,
    COALESCE(( SELECT array_agg(pe.empresa_id ORDER BY pe.empresa_id) AS array_agg
           FROM dominio.producto_empresa pe
          WHERE ((pe.producto_id = p.id) AND (pe.organizacion_id = p.organizacion_id))), '{}'::uuid[]) AS empresa_ids,
    categoria_id,
    ( WITH RECURSIVE r(id, nombre, padre_id, camino, nivel) AS (
                 SELECT c.id, c.nombre, c.padre_id, c.nombre, 1
                   FROM dominio.categorias c
                  WHERE c.id = p.categoria_id AND c.organizacion_id = p.organizacion_id
                UNION ALL
                 SELECT q.id, q.nombre, q.padre_id, q.nombre || ' > ' || r.camino, r.nivel + 1
                   FROM r
                     JOIN dominio.categorias q ON q.id = r.padre_id AND q.organizacion_id = p.organizacion_id
                  WHERE r.nivel < 5
                )
         SELECT r.camino FROM r ORDER BY r.nivel DESC LIMIT 1) AS categoria_ruta,
    ( SELECT array_agg(a.id ORDER BY a.nivel)
           FROM ( WITH RECURSIVE ca(id, padre_id, nivel) AS (
                         SELECT c.id, c.padre_id, 1
                           FROM dominio.categorias c
                          WHERE c.id = p.categoria_id AND c.organizacion_id = p.organizacion_id
                        UNION ALL
                         SELECT c2.id, c2.padre_id, ca.nivel + 1
                           FROM ca
                             JOIN dominio.categorias c2 ON c2.id = ca.padre_id AND c2.organizacion_id = p.organizacion_id
                          WHERE ca.nivel < 5
                        )
                 SELECT ca.id, ca.nivel FROM ca) a) AS categoria_ids,
    COALESCE(disponibilidad_manual,
        CASE
            WHEN (id IN ( SELECT private.productos_con_stock() AS productos_con_stock)) THEN 'stock'::text
            ELSE 'sin_stock'::text
        END) AS disponibilidad,
    codigo_barras,
    compatible_con,
    ( SELECT
                CASE
                    WHEN ((e.cantidad - e.reservado) <= 0) THEN 'sin_stock'::text
                    WHEN ((e.cantidad - e.reservado) <= e.minimo) THEN 'stock_bajo'::text
                    ELSE 'disponible'::text
                END AS "case"
           FROM dominio.existencias e
          WHERE ((e.producto_id = p.id) AND (e.organizacion_id = p.organizacion_id))) AS estado_stock,
    codigo_web,
    private.empresas_bajo_minimo_de(p.id) AS empresas_bajo_minimo,
    private.ganancias_por_empresa_de(p.id) AS ganancia_empresas,
    (SELECT private.minimo_visible()) AS minimo_visible,
    COALESCE(bm.empresas, '{}'::uuid[]) AS filtro_bajo_minimo
   FROM dominio.productos p
     LEFT JOIN ( SELECT b.producto_id, array_agg(b.empresa_id ORDER BY b.empresa_id) AS empresas
           FROM private.bajo_minimo_sesion() b(producto_id, empresa_id)
          GROUP BY b.producto_id) bm ON bm.producto_id = p.id;

revoke all on public.v_productos_listado from public, anon;
grant select on public.v_productos_listado to authenticated;
