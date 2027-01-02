-- MSF-1122 · F-VTA-51 (MSF-1126): resumen de la mercadería en la calle por mensajero.
--
-- · `public.resumen_mercaderia_motos(p_empresa_id)`: por mensajero (agrupado sin distinguir mayúsculas ni espacios sobrantes, igual
--   que `rendir_envios_moto`) suma las unidades «lleva» abiertas (`en_calle`: sin resultado) y las que no aparecieron
--   (`no_aparecieron`: resultado `no_aparecio`). Solo salen los mensajeros con alguna de las dos en más de cero. Se recalcula solo: no
--   guarda nada, lee `dominio.envios_moto_items`, así que cada cierre lo actualiza en la próxima consulta.
-- · Alcance: las mismas reglas que `listar_envios_moto` (`ventas` en lectura o edición en la empresa del envío, empresas accesibles y
--   filtro opcional de tienda). Un envío de una tienda sin acceso no suma.
-- · Seguridad: `security definer`, `search_path = ''`, `stable`, `revoke ... from public, anon`, `grant ... to authenticated`. No devuelve
--   el cliente escrito a mano ni ningún dato personal: solo el nombre del mensajero y dos cantidades.
-- · Esquema (Principio VII): sin tablas ni columnas nuevas. La RPC vive en `public` (API para la app) y lee dominio del producto.
-- · Reversión: `drop function public.resumen_mercaderia_motos(uuid)`. No hay datos que deshacer.

create or replace function public.resumen_mercaderia_motos(
  p_empresa_id uuid default null
)
returns table (
  mensajero text,
  en_calle integer,
  no_aparecieron integer
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid := (select private.organizacion_id());
begin
  if v_org is null or (select private.nivel_seccion('ventas')) not in ('lectura', 'edicion') then
    raise exception 'Necesitás acceso a Ventas para ver los envíos en moto' using errcode = '42501';
  end if;

  return query
  -- El nombre mostrado es el primero en orden de código (`collate "C"`: «Juan» antes que «juan»), igual en cualquier base.
  select (min(private.normalizar_mensajero(e.mensajero) collate "C"))::text as mensajero,
         coalesce(sum(i.cantidad) filter (where i.resultado is null), 0)::integer as en_calle,
         coalesce(sum(i.cantidad) filter (where i.resultado = 'no_aparecio'), 0)::integer as no_aparecieron
    from dominio.envios_moto e
    join dominio.envios_moto_items i on i.envio_id = e.id and i.organizacion_id = e.organizacion_id
   where e.organizacion_id = v_org
     and i.sentido = 'lleva'
     and (i.resultado is null or i.resultado = 'no_aparecio')
     and e.empresa_id in (select private.empresas_accesibles())
     and (select private.nivel_ventas_en_empresa(e.empresa_id)) in ('lectura', 'edicion')
     and (p_empresa_id is null or e.empresa_id = p_empresa_id)
   group by lower(private.normalizar_mensajero(e.mensajero))
   order by lower(private.normalizar_mensajero(e.mensajero));
end;
$$;

revoke execute on function public.resumen_mercaderia_motos(uuid) from public, anon;
grant execute on function public.resumen_mercaderia_motos(uuid) to authenticated;
comment on function public.resumen_mercaderia_motos(uuid) is
  'Resumen por mensajero de la mercadería de los envíos en moto (F-VTA-51): unidades «lleva» en la calle (sin resultado) y unidades que no aparecieron, agrupadas sin distinguir mayúsculas ni espacios, sobre las empresas accesibles y el filtro opcional de tienda.';
