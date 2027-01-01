-- MSF-1127: el «Código web» ahora también se escribe desde Control de publicaciones.
--   1. `guardar_codigo_web` acepta el valor que la persona estaba viendo (`p_esperado`; '' = sin código) y responde PT412 si
--      otra persona lo cambió: no se pisa. Sin el parámetro se comporta como antes.
--   2. El cambio hecho desde Control de publicaciones (la llamada con `p_esperado`) deja rastro: avanza `updated_at` (así la
--      ficha del producto abierta detecta la edición simultánea) y por eso el disparador de actividad vigente registra
--      `producto.editado`. La ficha y el alta llaman sin `p_esperado`: el código va junto a su propio guardado y no suma otro
--      evento. Disparador propio que corre después de `productos_updated_at_real`, sin redefinir las funciones compartidas.
-- Reversión (migración posterior): `drop trigger productos_updated_at_real_codigo_web on dominio.productos`,
-- `drop function private.tocar_producto_codigo_web()`, `drop function public.guardar_codigo_web(uuid, text, text)` y recrear la
-- función de dos argumentos de 20270610000100.

create or replace function private.tocar_producto_codigo_web()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  return new;
end;
$$;

revoke execute on function private.tocar_producto_codigo_web() from public, anon, authenticated;

-- El nombre ordena después de `productos_updated_at_real`, que de otro modo repone el `updated_at` anterior.
create trigger productos_updated_at_real_codigo_web
  before update of codigo_web on dominio.productos
  for each row when (old.codigo_web is distinct from new.codigo_web and current_setting('catalogo.codigo_web_rastro', true) = 'on')
  execute function private.tocar_producto_codigo_web();

drop function if exists public.guardar_codigo_web(uuid, text);

create function public.guardar_codigo_web(p_producto_id uuid, p_codigo_web text, p_esperado text default null)
returns text
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_codigo text := nullif(btrim(coalesce(p_codigo_web, '')), '');
  v_esperado text := nullif(btrim(coalesce(p_esperado, '')), '');
  v_actual text;
  v_filas integer;
begin
  if (select private.organizacion_id()) is null or (select private.nivel_seccion('productos')) <> 'edicion' then
    raise exception 'Tu rol no puede editar productos' using errcode = '42501';
  end if;
  if v_codigo is not null and length(v_codigo) > 60 then
    raise exception 'El código web admite hasta 60 caracteres' using errcode = '22023';
  end if;

  perform set_config('catalogo.codigo_web_rastro', case when p_esperado is null then 'off' else 'on' end, true);
  update dominio.productos
     set codigo_web = v_codigo
   where id = p_producto_id
     and organizacion_id = (select private.organizacion_id())
     and codigo_web is distinct from v_codigo
     and (p_esperado is null or codigo_web is not distinct from v_esperado);
  get diagnostics v_filas = row_count;
  perform set_config('catalogo.codigo_web_rastro', 'off', true);

  if v_filas = 0 then
    select codigo_web into v_actual from dominio.productos
     where id = p_producto_id and organizacion_id = (select private.organizacion_id());
    if not found then
      raise exception 'El producto no existe' using errcode = 'PT404';
    end if;
    if v_actual is distinct from v_codigo then
      raise exception 'El código web cambió mientras tanto' using errcode = 'PT412';
    end if;
  end if;

  return v_codigo;
end;
$$;

comment on function public.guardar_codigo_web(uuid, text, text) is
  'MSF-1106/MSF-1127: guarda el código web del producto (recortado; vacío = sin código; hasta 60 caracteres). Exige edición en Productos. Con p_esperado, PT412 si cambió.';

revoke execute on function public.guardar_codigo_web(uuid, text, text) from public, anon;
grant execute on function public.guardar_codigo_web(uuid, text, text) to authenticated;
