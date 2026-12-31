-- F-MLP-09 (MSF-1129, RF-MLP-7, RF-MLP-9, RF-MLP-20, spec control-de-publicaciones): consulta del Historial de cambios.
-- Esquema: `public` (superficie de ejecución; sin datos propios).
--   * listar_historial_control: tanda con cursor por (created_at desc, id desc): lo más reciente primero. Filtros de empresa, persona
--     (quien actuó), cuenta (la de la publicación), período y Desde–hasta sobre la fecha del evento en Buenos Aires. `p_limite` acotado a 200.
--     Devuelve el texto de «Qué hizo» ya armado (una sola fuente para la pantalla y la exportación): «Registró la publicación»,
--     «Vinculó la publicación», «Editó la publicación», «Cambió el estado a «X»» e «Importó la publicación».
--   * contar_historial_control: total con los mismos filtros (el contador del listado).
--   * personas_historial_control: opciones del filtro Persona del Historial: quienes ACTUARON (editaron, cambiaron el estado o importaron),
--     no solo quienes cargaron publicaciones (esas son las de `personas_control_publicaciones`, del Registro).
-- Leer exige `lectura` o `edicion` en `mercado_libre` (42501 si no) y se acota por la organización del contexto y las empresas
-- accesibles; una empresa pedida que no es accesible contesta `PT404`, igual que una inexistente. Nombre visible de quien actuó
-- (nombre y apellido; nunca el correo). El historial no se escribe acá: solo lo escriben las RPC de la migración de registro.
--
-- Migración aditiva. Reversión (migración posterior):
--   drop function public.personas_historial_control(uuid);
--   drop function public.contar_historial_control(uuid, uuid, uuid, text, date, date);
--   drop function public.listar_historial_control(uuid, uuid, uuid, text, date, date, uuid, timestamptz, integer);

create or replace function public.listar_historial_control(
  p_empresa uuid default null,
  p_persona uuid default null,
  p_cuenta uuid default null,
  p_periodo text default null,
  p_desde date default null,
  p_hasta date default null,
  p_cursor_id uuid default null,
  p_cursor_creado timestamptz default null,
  p_limite integer default 50
)
returns table (
  id uuid,
  empresa_id uuid,
  empresa_nombre text,
  created_at timestamptz,
  persona_id uuid,
  persona_nombre text,
  tipo text,
  estado_nuevo text,
  que_hizo text,
  publicacion_id uuid,
  producto_id uuid,
  producto_nombre text,
  producto_sku text,
  cuenta_nombre text,
  referencia text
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
  -- El cursor viaja entero (momento e id) o no viaja: uno a medias repetiría o saltearía filas sin avisar.
  if (p_cursor_id is null) <> (p_cursor_creado is null) then
    raise exception 'El cursor debe traer momento e id, o ninguno' using errcode = '22023', detail = 'cursor';
  end if;
  select r.desde, r.hasta into v_desde, v_hasta from private.rango_fechas_control(p_periodo, p_desde, p_hasta) r;
  return query
    select b.id, b.empresa_id, e.nombre, b.created_at, b.persona_id,
           coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre'),
           b.tipo, b.estado_nuevo,
           case b.tipo
             when 'registro' then 'Registró la publicación'
             when 'vinculo' then 'Vinculó la publicación'
             when 'cambio_estado' then 'Cambió el estado a «' || b.estado_nuevo || '»'
             when 'importacion' then 'Importó la publicación'
             else 'Editó la publicación'
           end,
           b.publicacion_id, p.producto_id, pr.nombre, pr.sku, c.nombre, p.referencia
      from dominio.bitacora_control_publicaciones b
      join dominio.publicaciones_control p on p.id = b.publicacion_id and p.empresa_id = b.empresa_id
      join dominio.empresas e on e.id = b.empresa_id and e.organizacion_id = b.organizacion_id
      join dominio.productos pr on pr.id = p.producto_id and pr.organizacion_id = p.organizacion_id
      join dominio.cuentas_control_publicaciones c on c.id = p.cuenta_id and c.empresa_id = p.empresa_id
      left join public.perfiles_usuario pu on pu.user_id = b.persona_id
     where b.organizacion_id = v_org
       and b.empresa_id in (select private.empresas_accesibles())
       and (p_empresa is null or b.empresa_id = p_empresa)
       and (p_persona is null or b.persona_id = p_persona)
       and (p_cuenta is null or p.cuenta_id = p_cuenta)
       and (v_desde is null or (b.created_at at time zone 'America/Argentina/Buenos_Aires')::date >= v_desde)
       and (v_hasta is null or (b.created_at at time zone 'America/Argentina/Buenos_Aires')::date <= v_hasta)
       and (p_cursor_creado is null or b.created_at < p_cursor_creado
            or (b.created_at = p_cursor_creado and b.id < p_cursor_id))
     order by b.created_at desc, b.id desc
     limit greatest(1, least(coalesce(p_limite, 50), 200));
end;
$$;

comment on function public.listar_historial_control(uuid, uuid, uuid, text, date, date, uuid, timestamptz, integer) is
  'F-MLP-09: tanda del historial (cursor created_at desc, id desc; tope 200) de las empresas accesibles, con el texto de «Qué hizo» y el nombre visible de quien actuó (sin correo). Cursor entero o ninguno (22023). 42501 sin lectura en mercado_libre; PT404 empresa no accesible.';

create or replace function public.contar_historial_control(
  p_empresa uuid default null,
  p_persona uuid default null,
  p_cuenta uuid default null,
  p_periodo text default null,
  p_desde date default null,
  p_hasta date default null
)
returns bigint
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_desde date;
  v_hasta date;
  v_total bigint;
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  select r.desde, r.hasta into v_desde, v_hasta from private.rango_fechas_control(p_periodo, p_desde, p_hasta) r;
  select count(*) into v_total
    from dominio.bitacora_control_publicaciones b
    join dominio.publicaciones_control p on p.id = b.publicacion_id and p.empresa_id = b.empresa_id
   where b.organizacion_id = v_org
     and b.empresa_id in (select private.empresas_accesibles())
     and (p_empresa is null or b.empresa_id = p_empresa)
     and (p_persona is null or b.persona_id = p_persona)
     and (p_cuenta is null or p.cuenta_id = p_cuenta)
     and (v_desde is null or (b.created_at at time zone 'America/Argentina/Buenos_Aires')::date >= v_desde)
     and (v_hasta is null or (b.created_at at time zone 'America/Argentina/Buenos_Aires')::date <= v_hasta);
  return v_total;
end;
$$;

comment on function public.contar_historial_control(uuid, uuid, uuid, text, date, date) is
  'F-MLP-09: total del historial con los filtros del listado, en las empresas accesibles. 42501 sin lectura en mercado_libre; PT404 empresa no accesible.';

create or replace function public.personas_historial_control(p_empresa uuid default null)
returns table (user_id uuid, nombre text)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_org uuid;
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  return query
    select q.persona_id,
           coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre')
      from (
        select distinct b.persona_id
          from dominio.bitacora_control_publicaciones b
         where b.organizacion_id = v_org
           and b.empresa_id in (select private.empresas_accesibles())
           and (p_empresa is null or b.empresa_id = p_empresa)
      ) q
      left join public.perfiles_usuario pu on pu.user_id = q.persona_id
     order by 2, 1;
end;
$$;

comment on function public.personas_historial_control(uuid) is
  'F-MLP-09: opciones del filtro Persona del Historial (id y nombre visible, sin correo) de quienes actuaron en las empresas accesibles. 42501, PT404.';

revoke execute on function public.listar_historial_control(uuid, uuid, uuid, text, date, date, uuid, timestamptz, integer) from public, anon;
revoke execute on function public.contar_historial_control(uuid, uuid, uuid, text, date, date) from public, anon;
grant execute on function public.listar_historial_control(uuid, uuid, uuid, text, date, date, uuid, timestamptz, integer) to authenticated;
grant execute on function public.contar_historial_control(uuid, uuid, uuid, text, date, date) to authenticated;
revoke execute on function public.personas_historial_control(uuid) from public, anon;
grant execute on function public.personas_historial_control(uuid) to authenticated;
