-- F-PRE-18a (MSF-1073, épica MSF-1070, FR-009, SC-002): catálogo de los lugares que convierten USD a pesos.
--
-- El inventario se GENERA recorriendo `pg_proc` y las vistas en vivo (no es una lista a mano): toda función o vista que llame a
-- `a_pesos(`, `cotizacion_para(`, `cotizacion_vigente(` o `cotizacion_vigente_para(` (la conversión con el General) tiene que estar en
-- la lista explícita y justificada de excepciones de abajo. Una función o vista NUEVA que convierta con el General sin pasar por el dólar
-- efectivo del producto (`private.a_pesos_producto`, `private.cotizacion_producto`) hace fallar este test: o se la cambia al dólar efectivo
-- o se la agrega acá con su razón. Los comentarios de línea del cuerpo no cuentan.
begin;

select plan(9);

create temp table candidatos as
select n.nspname || '.' || p.proname as objeto, 'función'::text as clase, regexp_replace(p.prosrc, '--[^\n]*', '', 'g') as codigo
  from pg_proc p
  join pg_namespace n on n.oid = p.pronamespace
 where n.nspname in ('public', 'private', 'analitica', 'dominio', 'publico') and p.prokind = 'f'
union all
select schemaname || '.' || viewname, 'vista', regexp_replace(definition, '--[^\n]*', '', 'g')
  from pg_views
 where schemaname in ('public', 'private', 'analitica', 'dominio', 'publico')
union all
select schemaname || '.' || matviewname, 'vista materializada', regexp_replace(definition, '--[^\n]*', '', 'g')
  from pg_matviews
 where schemaname in ('public', 'private', 'analitica', 'dominio', 'publico');

create temp table convierten as
select distinct objeto, clase
  from candidatos
 where codigo ~* '\m(a_pesos|cotizacion_para|cotizacion_vigente_para|cotizacion_vigente)\s*\(';

create temp table excepciones (objeto text primary key, motivo text not null);
insert into excepciones (objeto, motivo) values
  -- La conversión con el General y sus envoltorios: son la definición, no un uso con un producto a mano.
  ('private.a_pesos', 'Conversión con el General (con o sin empresa): la definición que reemplaza a_pesos_producto para los productos; solo la usan las funciones del General'),
  ('analitica.a_pesos', 'Envoltorio definer de private.a_pesos para el rol de Superset: conversión con el General sin producto'),
  ('private.cotizacion_para', 'Punto único de lectura del General aplicado por empresa según el alcance: lo usan el dólar efectivo y las cargas del General'),
  ('analitica.cotizacion_para', 'Envoltorio definer de private.cotizacion_para para el rol de Superset'),
  ('private.cotizacion_vigente', 'Lectura de la cotización General vigente de la organización: base de private.cotizacion_para'),
  ('private.cotizacion_vigente_para', 'Lectura de la cotización General vigente de una empresa: base de private.cotizacion_para'),
  ('private.cotizacion_producto', 'El punto único del dólar efectivo: cuando el producto no tiene un dólar de proveedor, devuelve el General de la empresa'),
  -- Cargas, estado y vistas previas del General: usan el General solo para medir variaciones y umbrales; ninguna convierte un importe
  -- de un producto con él (las muestras de productos de las vistas previas pasan por a_pesos_producto y cotizacion_producto).
  ('public.cargar_cotizacion', 'Carga del General: compara con el General aplicado para el umbral y la variación; no convierte importes de productos'),
  ('public.confirmar_cotizacion', 'Confirmación del General: mide la variación y recalcula contra el General aplicado; no convierte importes de productos'),
  ('public.estado_cotizacion', 'Estado del General (pantalla de Cotización): muestra el General vigente'),
  ('public.cambiar_alcance_cotizacion', 'Cambio de alcance del General: compara el General de cada empresa; no convierte importes de productos'),
  ('public.previsualizar_cotizacion', 'Vista previa del General: variación contra el General aplicado; la muestra de productos usa a_pesos_producto y cotizacion_producto'),
  ('public.previsualizar_impacto_dolar', 'Vista previa del impacto del General: variación contra el General aplicado; la muestra de productos usa a_pesos_producto y cotizacion_producto'),
  ('public.previsualizar_cambio_alcance', 'Vista previa del cambio de alcance: compara el General por empresa; la muestra de productos usa a_pesos_producto y cotizacion_producto'),
  ('public.asignar_dolar_proveedor', 'Asignación de dólar a un proveedor: compara contra el General vigente de la empresa para la confirmación; no convierte importes'),
  ('public.previsualizar_dolar_proveedor', 'Vista previa del dólar de un proveedor: toma el General vigente como punto de comparación y convierte la muestra con a_pesos_con_tasa y la tasa hipotética'),
  -- Vistas de listado: el dólar del proveedor se une una sola vez (sin una llamada por fila) y el General es solo el respaldo del COALESCE.
  ('public.productos_precio_costo', 'Listado de precio, costo y margen: une dolares_proveedores() y usa el General como respaldo del dólar efectivo (sin una llamada por fila)'),
  ('public.precios_empresa_neto', 'Listado de precios por empresa: une dolares_proveedores() y usa el General de la empresa como respaldo del dólar efectivo'),
  ('analitica.inventario_productos_stock', 'Vista de Superset: une analitica.dolares_proveedores() y usa el General como respaldo del dólar efectivo'),
  ('analitica.margen_producto_canal', 'Vista de Superset: une analitica.dolares_proveedores() y usa el General de la empresa como respaldo del dólar efectivo'),
  ('private.dolar_efectivo_proveedor', 'Dólar efectivo de un proveedor para el precio calculado (MSF-1074): el del proveedor y, sin él, el General de la organización; sirve también al alta y a cambios de proveedor o moneda que todavía no están guardados'),
  ('private.margen_calculo', 'Núcleo por conjuntos del margen mínimo: une el dólar de proveedor una sola vez (sin una llamada por fila) y usa el General de la empresa como respaldo del dólar efectivo');

-- 1. Que el recorrido ande: el inventario encuentra un conjunto razonable (un regex roto no puede dar verde; tras migrar el motor quedan unos 20 objetos que aún nombran al General).
select cmp_ok((select count(*)::int from convierten), '>=', 15, 'el inventario generado encuentra las funciones y vistas que convierten con el General');

-- 2. Toda función o vista que convierte con el General está en la lista explícita de excepciones (SC-002).
select is_empty(
  $$select c.objeto || ' (' || c.clase || ')' from convierten c where c.objeto not in (select objeto from excepciones) order by 1$$,
  'ninguna función ni vista convierte con el General por su cuenta fuera de la lista justificada de excepciones'
);

-- 3. Cada excepción tiene una razón escrita.
select is((select count(*)::int from excepciones where length(btrim(motivo)) < 30), 0, 'cada excepción lleva su razón');

-- 4. Las vistas de listado que usan el General como respaldo unen los dólares de los proveedores.
select is_empty(
  $$select c.objeto from candidatos c
     where c.objeto in ('public.productos_precio_costo', 'public.precios_empresa_neto', 'analitica.inventario_productos_stock', 'analitica.margen_producto_canal')
       and c.codigo !~* 'dolares_proveedores\s*\('$$,
  'las vistas con respaldo del General unen los dólares de los proveedores'
);

-- 5. Y no llaman a una función por fila para resolver el dólar efectivo (el listado no hace una llamada por producto).
select is_empty(
  $$select c.objeto from candidatos c
     where c.objeto in ('public.productos_precio_costo', 'public.precios_empresa_neto', 'analitica.inventario_productos_stock', 'analitica.margen_producto_canal')
       and c.codigo ~* '(a_pesos_producto|cotizacion_producto)\s*\('$$,
  'las vistas de listado no llaman al dólar efectivo fila por fila'
);

-- 6. Cada familia convierte con el dólar efectivo del producto.
select is_empty(
  $$select f.objeto from (values
       ('private.precio_central_ars'), ('private.precio_neto_empresa'), ('private.precio_propio_empresa'),
       ('private.precio_final_publico'), ('private.precio_final_publico_escala'), ('private.precio_para_calculo'),
       ('private.promocion_con_aviso'), ('public.previsualizar_precios_empresa'), ('public.confirmar_comprobante'),
       ('public.previsualizar_impacto_dolar'), ('public.previsualizar_cambio_alcance'), ('public.previsualizar_cotizacion')
     ) f (objeto)
     where not exists (select 1 from candidatos c where c.objeto = f.objeto and c.clase = 'función'
                         and c.codigo ~* '(a_pesos_producto|cotizacion_producto|neto_precio_propio_producto)\s*\(')$$,
  'cada familia de conversión usa el dólar efectivo del producto'
);

-- 7. Y ninguna de ellas llama ya a la conversión con el General de un producto a mano.
select is_empty(
  $$select c.objeto from candidatos c
     where c.objeto in ('private.precio_central_ars', 'private.precio_neto_empresa', 'private.precio_final_publico',
                        'private.precio_final_publico_escala', 'private.precio_para_calculo', 'private.promocion_con_aviso',
                        'public.previsualizar_precios_empresa', 'public.confirmar_comprobante')
       and c.codigo ~* '\ma_pesos\s*\('$$,
  'las familias de precio, costo y comprobante no llaman a a_pesos con un producto a mano'
);

-- 8. La función vieja del neto del precio propio ya no existe (su reemplazo recibe el producto).
select hasnt_function('private', 'neto_precio_propio', array['text', 'numeric', 'uuid', 'uuid'], 'private.neto_precio_propio (con la organización) fue reemplazada por neto_precio_propio_producto');

-- 9. El catálogo no confunde `a_pesos_producto(` ni `a_pesos_con_tasa(` con una conversión con el General.
select is(
  (select count(*)::int from (values ('select private.a_pesos_producto(1, ''USD'', null, null)'), ('select private.a_pesos_con_tasa(1, ''USD'', 2)')) v (t)
    where v.t ~* '\m(a_pesos|cotizacion_para|cotizacion_vigente_para|cotizacion_vigente)\s*\('),
  0, 'el patrón del catálogo distingue las conversiones con el producto o con una tasa dada'
);

select * from finish();
rollback;
