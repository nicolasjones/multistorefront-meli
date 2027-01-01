-- MSF-1106 (F-STK-19): helper `private.categoria_rama(uuid)`: la categoría y todas sus descendientes (hasta 3 niveles).
-- Lo usan las RPC de stock y de «Por categoría» para filtrar «una categoría = toda su rama». Sin `grant` a `authenticated`:
-- solo lo llaman funciones `security definer` que ya validaron la organización; igual filtra por la organización de la sesión
-- de la categoría raíz, así que otra organización devuelve vacío.
-- Migración aditiva. Reversión: `drop function private.categoria_rama(uuid)`.

create or replace function private.categoria_rama(p_categoria uuid)
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  with recursive rama(id, nivel) as (
    select c.id, 1
      from dominio.categorias c
     where c.id = p_categoria
       and c.organizacion_id = (select private.organizacion_id())
    union
    select h.id, r.nivel + 1
      from rama r
      join dominio.categorias h on h.padre_id = r.id and h.organizacion_id = (select private.organizacion_id())
     where r.nivel < 5
  )
  select id from rama;
$$;

comment on function private.categoria_rama(uuid) is
  'MSF-1106: id de la categoría y de todas sus descendientes dentro de la organización de la sesión (vacío si es de otra).';

revoke execute on function private.categoria_rama(uuid) from public, anon, authenticated;
