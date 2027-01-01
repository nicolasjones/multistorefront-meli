-- MSF-1127 (F-MLP-08/11, spec control-de-publicaciones): «Código web» en el Registro, en la búsqueda y en la exportación.
-- El dato es el del producto (`dominio.productos.codigo_web`, MSF-1106): no se crea ni se altera ninguna tabla.
-- Esquema (Principio VII): solo funciones de `public` (superficie de ejecución, sin datos propios).
--
-- `listar_publicaciones_control` y `exportar_publicaciones_control` suman al final la columna `producto_codigo_web`. Cambiar el tipo de
-- retorno exige `drop` y `create` (mismos argumentos: no queda ninguna sobrecarga) y volver a dar los privilegios. La búsqueda de las
-- tres consultas suma el código web. Compatible en las dos direcciones durante el despliegue: el panel nuevo sin esta migración muestra
-- la columna vacía, y el panel anterior ignora la columna de más.
--
-- Reversión (migración posterior): volver a crear las tres funciones con las definiciones de `20270613000300_control_publicaciones_consulta`
-- y `20270613000400_control_publicaciones_importacion` (con su `drop function` previo para las dos que cambian el tipo de retorno) y sus grants.

drop function if exists public.listar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer);

create function public.listar_publicaciones_control(
  p_empresa uuid default null,
  p_persona uuid default null,
  p_cuenta uuid default null,
  p_estado text default null,
  p_periodo text default null,
  p_desde date default null,
  p_hasta date default null,
  p_texto text default null,
  p_cursor_fecha date default null,
  p_cursor_id uuid default null,
  p_cursor_creado timestamptz default null,
  p_limite integer default 50
)
returns table (
  id uuid,
  empresa_id uuid,
  empresa_nombre text,
  fecha date,
  producto_id uuid,
  producto_nombre text,
  producto_sku text,
  cuenta_id uuid,
  cuenta_nombre text,
  accion text,
  cantidad integer,
  suma_stock boolean,
  estado text,
  referencia text,
  cargado_por uuid,
  cargado_por_nombre text,
  created_at timestamptz,
  updated_at timestamptz,
  producto_codigo_web text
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
  v_texto text := lower(left(btrim(coalesce(p_texto, '')), 100));
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  if p_estado is not null and p_estado not in ('Revisar', 'Analizar', 'Publicar', 'Sumar') then
    raise exception 'El estado debe ser Revisar, Analizar, Publicar o Sumar' using errcode = '22023', detail = 'estado';
  end if;
  -- El cursor viaja entero (fecha, momento de carga e id) o no viaja: uno a medias repetiría o saltearía filas sin avisar.
  if (p_cursor_fecha is null) <> (p_cursor_id is null) or (p_cursor_fecha is null) <> (p_cursor_creado is null) then
    raise exception 'El cursor debe traer fecha, momento de carga e id, o ninguno' using errcode = '22023', detail = 'cursor';
  end if;
  select r.desde, r.hasta into v_desde, v_hasta from private.rango_fechas_control(p_periodo, p_desde, p_hasta) r;
  return query
    select p.id, p.empresa_id, e.nombre, p.fecha, p.producto_id, pr.nombre, pr.sku, p.cuenta_id, c.nombre,
           p.accion, p.cantidad, p.suma_stock, p.estado, p.referencia, p.cargado_por,
           coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre'),
           p.created_at, p.updated_at, pr.codigo_web
      from dominio.publicaciones_control p
      join dominio.empresas e on e.id = p.empresa_id and e.organizacion_id = p.organizacion_id
      join dominio.productos pr on pr.id = p.producto_id and pr.organizacion_id = p.organizacion_id
      join dominio.cuentas_control_publicaciones c on c.id = p.cuenta_id and c.empresa_id = p.empresa_id
      left join public.perfiles_usuario pu on pu.user_id = p.cargado_por
     where p.organizacion_id = v_org
       and p.empresa_id in (select private.empresas_accesibles())
       and (p_empresa is null or p.empresa_id = p_empresa)
       and (p_persona is null or p.cargado_por = p_persona)
       and (p_cuenta is null or p.cuenta_id = p_cuenta)
       and (p_estado is null or p.estado = p_estado)
       and (v_desde is null or p.fecha >= v_desde)
       and (v_hasta is null or p.fecha <= v_hasta)
       and (v_texto = ''
            or strpos(lower(pr.nombre), v_texto) > 0
            or strpos(lower(coalesce(pr.sku, '')), v_texto) > 0
            or strpos(lower(coalesce(pr.codigo_web, '')), v_texto) > 0
            or strpos(lower(coalesce(p.referencia, '')), v_texto) > 0)
       and (p_cursor_fecha is null or p.fecha < p_cursor_fecha
            or (p.fecha = p_cursor_fecha and (p.created_at < p_cursor_creado
                or (p.created_at = p_cursor_creado and p.id < p_cursor_id))))
     order by p.fecha desc, p.created_at desc, p.id desc
     limit greatest(1, least(coalesce(p_limite, 50), 200));
end;
$$;

comment on function public.listar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) is
  'F-MLP-08: tanda de publicaciones (cursor fecha desc, created_at desc, id desc; tope 200) de las empresas accesibles, con nombre visible de quien cargó (sin correo). 42501 sin lectura en mercado_libre; PT404 empresa no accesible; 22023 filtro o cursor inválido.';

revoke execute on function public.listar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) from public, anon;
grant execute on function public.listar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) to authenticated;

create or replace function public.contar_publicaciones_control(
  p_empresa uuid default null,
  p_persona uuid default null,
  p_cuenta uuid default null,
  p_estado text default null,
  p_periodo text default null,
  p_desde date default null,
  p_hasta date default null,
  p_texto text default null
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
  v_texto text := lower(left(btrim(coalesce(p_texto, '')), 100));
  v_total bigint;
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  if p_estado is not null and p_estado not in ('Revisar', 'Analizar', 'Publicar', 'Sumar') then
    raise exception 'El estado debe ser Revisar, Analizar, Publicar o Sumar' using errcode = '22023', detail = 'estado';
  end if;
  select r.desde, r.hasta into v_desde, v_hasta from private.rango_fechas_control(p_periodo, p_desde, p_hasta) r;
  select count(*) into v_total
    from dominio.publicaciones_control p
    join dominio.productos pr on pr.id = p.producto_id and pr.organizacion_id = p.organizacion_id
   where p.organizacion_id = v_org
     and p.empresa_id in (select private.empresas_accesibles())
     and (p_empresa is null or p.empresa_id = p_empresa)
     and (p_persona is null or p.cargado_por = p_persona)
     and (p_cuenta is null or p.cuenta_id = p_cuenta)
     and (p_estado is null or p.estado = p_estado)
     and (v_desde is null or p.fecha >= v_desde)
     and (v_hasta is null or p.fecha <= v_hasta)
     and (v_texto = ''
          or strpos(lower(pr.nombre), v_texto) > 0
          or strpos(lower(coalesce(pr.sku, '')), v_texto) > 0
          or strpos(lower(coalesce(pr.codigo_web, '')), v_texto) > 0
          or strpos(lower(coalesce(p.referencia, '')), v_texto) > 0);
  return v_total;
end;
$$;

comment on function public.contar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text) is
  'F-MLP-08: total de publicaciones con los filtros del listado, en las empresas accesibles. 42501 sin lectura en mercado_libre; PT404 empresa no accesible; 22023 filtro inválido.';

revoke execute on function public.contar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text) from public, anon;
grant execute on function public.contar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text) to authenticated;

drop function if exists public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer);

create function public.exportar_publicaciones_control(
  p_empresa uuid default null,
  p_persona uuid default null,
  p_cuenta uuid default null,
  p_estado text default null,
  p_periodo text default null,
  p_desde date default null,
  p_hasta date default null,
  p_texto text default null,
  p_cursor_fecha date default null,
  p_cursor_id uuid default null,
  p_cursor_creado timestamptz default null,
  p_limite integer default 1000
)
returns table (
  id uuid,
  empresa_id uuid,
  empresa_nombre text,
  fecha date,
  producto_id uuid,
  producto_nombre text,
  producto_sku text,
  cuenta_id uuid,
  cuenta_nombre text,
  accion text,
  cantidad integer,
  suma_stock boolean,
  estado text,
  referencia text,
  cargado_por uuid,
  cargado_por_nombre text,
  created_at timestamptz,
  updated_at timestamptz,
  producto_codigo_web text
)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_org uuid;
  v_desde date;
  v_hasta date;
  v_texto text := lower(left(btrim(coalesce(p_texto, '')), 100));
  v_n bigint;
begin
  v_org := private.autorizar_control_publicaciones('lectura', p_empresa);
  if p_estado is not null and p_estado not in ('Revisar', 'Analizar', 'Publicar', 'Sumar') then
    raise exception 'El estado debe ser Revisar, Analizar, Publicar o Sumar' using errcode = '22023', detail = 'estado';
  end if;
  if (p_cursor_fecha is null) <> (p_cursor_id is null) or (p_cursor_fecha is null) <> (p_cursor_creado is null) then
    raise exception 'El cursor debe traer fecha, momento de carga e id, o ninguno' using errcode = '22023', detail = 'cursor';
  end if;
  select r.desde, r.hasta into v_desde, v_hasta from private.rango_fechas_control(p_periodo, p_desde, p_hasta) r;

  return query
    select p.id, p.empresa_id, e.nombre, p.fecha, p.producto_id, pr.nombre, pr.sku, p.cuenta_id, c.nombre,
           p.accion, p.cantidad, p.suma_stock, p.estado, p.referencia, p.cargado_por,
           coalesce(nullif(btrim(concat_ws(' ', pu.nombre, pu.apellido)), ''), 'Sin nombre'),
           p.created_at, p.updated_at, pr.codigo_web
      from dominio.publicaciones_control p
      join dominio.empresas e on e.id = p.empresa_id and e.organizacion_id = p.organizacion_id
      join dominio.productos pr on pr.id = p.producto_id and pr.organizacion_id = p.organizacion_id
      join dominio.cuentas_control_publicaciones c on c.id = p.cuenta_id and c.empresa_id = p.empresa_id
      left join public.perfiles_usuario pu on pu.user_id = p.cargado_por
     where p.organizacion_id = v_org
       and p.empresa_id in (select private.empresas_accesibles())
       and (p_empresa is null or p.empresa_id = p_empresa)
       and (p_persona is null or p.cargado_por = p_persona)
       and (p_cuenta is null or p.cuenta_id = p_cuenta)
       and (p_estado is null or p.estado = p_estado)
       and (v_desde is null or p.fecha >= v_desde)
       and (v_hasta is null or p.fecha <= v_hasta)
       and (v_texto = ''
            or strpos(lower(pr.nombre), v_texto) > 0
            or strpos(lower(coalesce(pr.sku, '')), v_texto) > 0
            or strpos(lower(coalesce(pr.codigo_web, '')), v_texto) > 0
            or strpos(lower(coalesce(p.referencia, '')), v_texto) > 0)
       and (p_cursor_fecha is null or p.fecha < p_cursor_fecha
            or (p.fecha = p_cursor_fecha and (p.created_at < p_cursor_creado
                or (p.created_at = p_cursor_creado and p.id < p_cursor_id))))
     order by p.fecha desc, p.created_at desc, p.id desc
     limit greatest(1, least(coalesce(p_limite, 1000), 1000));

  -- Un evento por lote (aunque el cursor sea forjado no se evade): solo el conteo, nunca productos ni referencias. Un primer lote
  -- vacío también queda declarado.
  get diagnostics v_n = row_count;
  if v_n > 0 or p_cursor_fecha is null then
    perform private.registrar_actividad(
      'publicacion_control.exportada',
      format('Exportó %s %s del control de publicaciones a Excel', v_n, case when v_n = 1 then 'publicación' else 'publicaciones' end),
      p_empresa);
  end if;
end;
$$;

comment on function public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) is
  'F-MLP-11: lote (≤ 1000, cursor fecha desc, created_at desc, id desc) del Registro filtrado para armar el .xlsx; cada lote deja el evento publicacion_control.exportada con el conteo de sus filas. 42501 sin lectura en mercado_libre; PT404 empresa no accesible; 22023 filtro o cursor inválido.';

revoke execute on function public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) from public, anon;
grant execute on function public.exportar_publicaciones_control(uuid, uuid, uuid, text, text, date, date, text, date, uuid, timestamptz, integer) to authenticated;
