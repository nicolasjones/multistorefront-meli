-- F-PRE-18b (MSF-1074, épica MSF-1070, FR-007, US3·4): `public.dolar_de_proveedor(p_proveedor)` entrega al formulario de producto el dólar con el
-- que se calculan los productos en USD de un proveedor (un tipo de dólar o su valor propio), para que la vista previa del precio en pesos
-- del formulario coincida con lo que calcula el servidor al guardar. Devuelve `null` cuando el proveedor no tiene un dólar propio en USD
-- (sin asignación, asignado a General, en pesos, de otra organización o inexistente): el formulario usa entonces el General.
-- No exige `cotizacion_dolar`: el precio en pesos de un producto lo ve cualquier rol con acceso al producto y no puede cambiar según el rol
-- (R2). Solo devuelve un número, acotado a la organización de la sesión por `private.dolares_proveedores()`; no muestra nada de otro proveedor.
--
-- Esquema (Principio VII): ninguna tabla nueva ni alterada; una función de `public` (superficie de la aplicación). `security invoker`, `search_path = ''`;
-- `revoke … from public, anon` y `grant execute … to authenticated` explícitos.
-- Migración aditiva. Reversión (migración posterior): `drop function public.dolar_de_proveedor(uuid);`.

create or replace function public.dolar_de_proveedor(p_proveedor uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select d.tasa from private.dolares_proveedores() d where d.proveedor_id = p_proveedor;
$$;

comment on function public.dolar_de_proveedor(uuid) is
  'F-PRE-18b: dólar de los productos en USD de un proveedor (tipo o valor propio) para la vista previa del formulario de producto; null si usa el General. Acotada a la organización de la sesión.';

revoke execute on function public.dolar_de_proveedor(uuid) from public, anon;
grant execute on function public.dolar_de_proveedor(uuid) to authenticated;
