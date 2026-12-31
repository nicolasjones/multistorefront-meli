-- F-MLP-10 (MSF-1130, RF-MLP-10, RF-MLP-11, RF-MLP-20, spec control-de-publicaciones): productividad por persona.
-- Esquema: `public` (superficie de ejecución; sin datos propios) y un índice de apoyo sobre `dominio.publicaciones_control`.
--   * productividad_control: por persona (quien cargó) las seis medidas del Registro filtrado igual: Cargadas, Subidas, Vinculadas,
--     Pendientes de publicar (estado «Publicar»), Unidades (suma de cantidades) y Comparación (parte de las cargadas de esa persona
--     sobre el total filtrado: la suma de las personas mostradas es 1). Filtros de empresa, persona, cuenta, período y Desde–hasta con
--     la misma semántica que `listar_publicaciones_control` (la fecha es la de la publicación); NO filtra por estado ni por texto.
--     Solo aparecen personas con publicaciones en el filtro. El cálculo es SQL al leer: no hay tabla de totales (RF-MLP-10).
-- Leer exige `lectura` o `edicion` en `mercado_libre` (42501 si no) y se acota por la organización del contexto y las empresas
-- accesibles; una empresa pedida que no es accesible contesta `PT404`, igual que una inexistente. Nombre visible (nombre y apellido;
-- nunca el correo).
--
-- Migración aditiva. Reversión (migración posterior):
--   drop function public.productividad_control(uuid, uuid, uuid, text, date, date);
--   drop index if exists dominio.publicaciones_control_productividad_idx;

-- Sostiene el agrupado por persona dentro de una empresa y un rango de fechas.
create index if not exists publicaciones_control_productividad_idx
  on dominio.publicaciones_control (organizacion_id, empresa_id, cargado_por, fecha);

create or replace function public.productividad_control(
  p_empresa uuid default null,
  p_persona uuid default null,
  p_cuenta uuid default null,
  p_periodo text default null,
  p_desde date default null,
  p_hasta date default null
)
returns table (
  persona_id uuid,
  persona_nombre text,
  cargadas bigint,
  subidas bigint,
  vinculadas bigint,
  pendientes bigint,
  unidades bigint,
  comparacion numeric
)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_desde date;
  v_hasta date;
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  select r.desde, r.hasta into v_desde, v_hasta from private.rango_fechas_control(p_periodo, p_desde, p_hasta) r;
  return query
    with filtradas as (
      select p.cargado_por, p.accion, p.estado, p.cantidad
        from dominio.publicaciones_control p
       where p.organizacion_id = v_org
         and p.empresa_id in (select private.empresas_accesibles())
         and (p_empresa is null or p.empresa_id = p_empresa)
         and (p_persona is null or p.cargado_por = p_persona)
         and (p_cuenta is null or p.cuenta_id = p_cuenta)
         and (v_desde is null or p.fecha >= v_desde)
         and (v_hasta is null or p.fecha <= v_hasta)
    ), por_persona as (
      select f.cargado_por,
             count(*) as cargadas,
             count(*) filter (where f.accion = 'Subida') as subidas,
             count(*) filter (where f.accion = 'Vinculada') as vinculadas,
             count(*) filter (where f.estado = 'Publicar') as pendientes,
             coalesce(sum(f.cantidad), 0)::bigint as unidades
        from filtradas f
       group by f.cargado_por
    )
    select q.cargado_por,
           coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre'),
           q.cargadas, q.subidas, q.vinculadas, q.pendientes, q.unidades,
           q.cargadas::numeric / sum(q.cargadas) over ()
      from por_persona q
      left join public.perfiles_usuario pu on pu.user_id = q.cargado_por
     order by q.cargadas desc, 2, q.cargado_por;
end;
$$;

comment on function public.productividad_control(uuid, uuid, uuid, text, date, date) is
  'F-MLP-10: productividad por persona (cargadas, subidas, vinculadas, pendientes de publicar, unidades y comparación) con los filtros del Registro, salvo estado y texto. Solo personas con publicaciones en el filtro; nombre visible sin correo. 42501 sin lectura en mercado_libre; PT404 empresa no accesible.';

revoke execute on function public.productividad_control(uuid, uuid, uuid, text, date, date) from public, anon;
grant execute on function public.productividad_control(uuid, uuid, uuid, text, date, date) to authenticated;
