-- F-PRE-16 (MSF-1071, épica MSF-1070, spec cotizacion-por-proveedor): moneda de costo y dólar de cada proveedor.
--
-- Cada proveedor tiene una moneda de costo (dólares o pesos) y, si es en dólares, el dólar que usa: el General (la cotización
-- actual), un tipo de dólar de la organización o un valor propio. Sin fila = dólares + General: las asignaciones nacen vacías y el
-- comportamiento es idéntico al de hoy hasta que el administrador asigne algo (reversión funcional: borrar las asignaciones).
-- Esta migración NO cambia ningún precio: el motor sigue usando el General (el dólar efectivo llega con F-PRE-18).
-- La ficha del proveedor no cambia: la asignación vive en una tabla propia (D6).
--
-- Esquema (Principio VII), objeto por objeto:
--   dominio.proveedor_moneda_dolar        dominio  (NUEVA) dato de negocio del producto: una fila opcional por proveedor. Claves
--                                         compuestas contra la MISMA organización: a `proveedores` con `on delete cascade` (es
--                                         configuración: el proveedor que se elimina se lleva su asignación) y a `tipos_dolar` con
--                                         `no action` (D9 lo hace cumplir `eliminar_tipo_dolar`). Coherencia por `check`: modo
--                                         «tipo» ⇒ tipo y sin valor propio; «propio» ⇒ valor y sin tipo; «general» ⇒ ninguno;
--                                         moneda ARS ⇒ modo «general». RLS por organización; `select` con `cotizacion_dolar` ≥
--                                         lectura; SIN escritura para `authenticated` (solo la RPC). `anon` sin privilegios;
--                                         `service_role` con grant explícito.
--   public.asignar_dolar_proveedor        public   RPC SECURITY DEFINER (la tabla no tiene escritura para `authenticated`, escribe el
--                                         historial `dominio.cotizaciones` y el evento de Actividad): exige `cotizacion_dolar` =
--                                         edición y `proveedores` ≥ lectura; organización y persona salen de la SESIÓN.
--   public.listar_proveedores_dolar       public   RPC SECURITY INVOKER: rige la RLS de quien consulta; exige `proveedores` y
--                                         `cotizacion_dolar` ≥ lectura juntas; devuelve nombre, moneda, dólar, valor y cantidad de
--                                         productos (D13): NO el CUIT ni el contacto.
--
-- `asignar_dolar_proveedor(p_proveedor, p_moneda, p_modo, p_tipo_dolar, p_valor_propio, p_confirmar)`:
--   · moneda «ARS» fuerza modo «general» (en pesos no se usa ningún dólar; el tipo o el valor que lleguen se ignoran);
--   · «tipo»: el tipo tiene que existir en la organización y estar activo (toma `select … for update` sobre el tipo, contra la
--     carrera con desactivar/eliminar; ajeno o inexistente = PT404); «propio»: valor de 1 a 1.000.000 con hasta 4 decimales;
--   · CONFIRMACIÓN EN EL SERVIDOR (D8): se compara el dólar efectivo del proveedor ANTES y DESPUÉS (valor del tipo, valor propio o
--     el General de la organización; si uno de los dos no existe porque cambia de moneda, se compara con el General). Si la
--     variación supera `confirmacion_pct` de `cotizacion_configuracion` (15 % por defecto), o si cambia la moneda y el proveedor tiene
--     productos activos en USD, y no llega `p_confirmar = true`: 22023 (hint `variacion_inusual` o `cambio_moneda`) sin escribir nada;
--   · el valor propio se escribe en el historial `dominio.cotizaciones` (con `proveedor_id`, variación contra la carga anterior de
--     la misma serie y los productos en USD alcanzados) en la misma transacción; repetir la misma asignación completa no suma fila (pasar de propio a General y volver a propio con el mismo valor sí suma una, con variación 0 %);
--   · registra el evento de Actividad `proveedor.dolar_asignado` (moneda y dólar; sin CUIT, contacto ni costos) solo ante un cambio
--     real: repetir la misma asignación no duplica ni escribe;
--   · la moneda de los productos existentes NO cambia (D4): cambiar la del proveedor no convierte costos.
-- Códigos: 42501 sin permiso; 22023 regla de negocio (hints moneda_invalida, modo_invalido, tipo_obligatorio, tipo_desactivado,
-- valor_propio_invalido, variacion_inusual, cambio_moneda); PT404 proveedor o tipo inexistente o de otra organización.
-- `listar_proveedores_dolar(p_empresa)`: tipos y asignaciones son de la organización, así que la empresa activa NO filtra filas
-- (la interfaz la pasa para recargar al cambiarla); el conteo de productos corre bajo la RLS de quien consulta.
--
-- Exportación total (MSF-817): decisión por columna en `private.exportacion_total_columnas` (sin secretos: se exporta todo).
--
-- Migración aditiva. Reversión (migración posterior; exportar antes los datos):
--   delete from public.tipos_evento_actividad where tipo = 'proveedor.dolar_asignado';
--   delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla = 'proveedor_moneda_dolar';
--   drop function public.listar_proveedores_dolar(uuid);
--   drop function public.asignar_dolar_proveedor(uuid, text, text, uuid, numeric, boolean);
--   drop table dominio.proveedor_moneda_dolar;

create table if not exists dominio.proveedor_moneda_dolar (
  proveedor_id uuid primary key,
  organizacion_id uuid not null references public.organizaciones (id) on delete cascade,
  moneda_costo text not null default 'USD'
    constraint proveedor_moneda_dolar_moneda_chk check (moneda_costo in ('USD', 'ARS')),
  dolar_modo text not null default 'general'
    constraint proveedor_moneda_dolar_modo_chk check (dolar_modo in ('general', 'tipo', 'propio')),
  tipo_dolar_id uuid,
  valor_propio numeric(14, 4)
    constraint proveedor_moneda_dolar_valor_propio_chk check (valor_propio between 1 and 1000000),
  updated_at timestamptz not null default now(),
  constraint proveedor_moneda_dolar_proveedor_fk
    foreign key (proveedor_id, organizacion_id) references dominio.proveedores (id, organizacion_id) on delete cascade,
  constraint proveedor_moneda_dolar_tipo_fk
    foreign key (tipo_dolar_id, organizacion_id) references dominio.tipos_dolar (id, organizacion_id),
  constraint proveedor_moneda_dolar_coherencia_chk check (
    (dolar_modo = 'general' and tipo_dolar_id is null and valor_propio is null)
    or (dolar_modo = 'tipo' and tipo_dolar_id is not null and valor_propio is null)
    or (dolar_modo = 'propio' and valor_propio is not null and tipo_dolar_id is null)
  ),
  constraint proveedor_moneda_dolar_pesos_sin_dolar_chk check (moneda_costo = 'USD' or dolar_modo = 'general')
);

comment on table dominio.proveedor_moneda_dolar is
  'F-PRE-16: moneda de costo y dólar (general, tipo o valor propio) de un proveedor. Una fila opcional por proveedor: sin fila = dólares + General. Escritura solo por public.asignar_dolar_proveedor.';
comment on column dominio.proveedor_moneda_dolar.dolar_modo is
  'general = la cotización actual de la empresa; tipo = tipo_dolar_id; propio = valor_propio. En pesos (ARS) siempre general: no se usa dólar.';

-- Las claves foráneas buscan por estas columnas (borrar un tipo, una organización): sin índice serían un recorrido completo.
create index if not exists proveedor_moneda_dolar_organizacion_id_idx
  on dominio.proveedor_moneda_dolar (organizacion_id);
create index if not exists proveedor_moneda_dolar_proveedor_fk_idx
  on dominio.proveedor_moneda_dolar (proveedor_id, organizacion_id);
create index if not exists proveedor_moneda_dolar_tipo_fk_idx
  on dominio.proveedor_moneda_dolar (tipo_dolar_id, organizacion_id);

alter table dominio.proveedor_moneda_dolar enable row level security;

drop policy if exists proveedor_moneda_dolar_select on dominio.proveedor_moneda_dolar;
create policy proveedor_moneda_dolar_select on dominio.proveedor_moneda_dolar
  for select to authenticated
  using (
    organizacion_id = (select private.organizacion_id())
    and (select private.nivel_seccion('cotizacion_dolar')) in ('lectura', 'edicion')
  );

grant usage on schema dominio to authenticated;

revoke all on dominio.proveedor_moneda_dolar from public, anon, authenticated;
grant select on dominio.proveedor_moneda_dolar to authenticated;
-- service_role (API admin) opera las tablas como toda tabla operativa de dominio (pgTAP `service_role_privilegios`).
grant select, insert, update, delete on dominio.proveedor_moneda_dolar to service_role;

-- Exportación total de la organización (MSF-817): decisión por columna.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text, true, null
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname in ('proveedor_moneda_dolar')
on conflict do nothing;

-- Evento de Actividad (FR-010): no sensible; sin CUIT, contacto ni importes de costo.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('proveedor.dolar_asignado', false, 'Moneda de costo o dólar de un proveedor asignado')
on conflict (tipo) do nothing;

-- ============================================================================
-- RPC
-- ============================================================================

create or replace function public.asignar_dolar_proveedor(
  p_proveedor uuid,
  p_moneda text,
  p_modo text,
  p_tipo_dolar uuid default null,
  p_valor_propio numeric default null,
  p_confirmar boolean default false
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_usuario uuid := (select auth.uid());
  v_modo text := p_modo;
  v_tipo_id uuid := p_tipo_dolar;
  v_propio numeric := p_valor_propio;
  v_proveedor dominio.proveedores;
  v_tipo dominio.tipos_dolar;
  v_actual dominio.proveedor_moneda_dolar;
  v_hay boolean;
  v_moneda_antes text;
  v_modo_antes text;
  v_tipo_antes uuid;
  v_propio_antes numeric;
  v_config record;
  v_general numeric;
  v_antes numeric;
  v_despues numeric;
  v_variacion numeric;
  v_productos_usd integer;
  v_anterior numeric;
  v_nombre text;
  v_descripcion text;
begin
  if v_organizacion is null or v_usuario is null
     or (select private.nivel_seccion('cotizacion_dolar')) <> 'edicion'
     or (select private.nivel_seccion('proveedores')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede cambiar el dólar de un proveedor' using errcode = '42501';
  end if;

  if p_moneda is null or p_moneda not in ('USD', 'ARS') then
    raise exception 'La moneda de costo tiene que ser dólares o pesos.' using errcode = '22023', hint = 'moneda_invalida';
  end if;
  if p_modo is null or p_modo not in ('general', 'tipo', 'propio') then
    raise exception 'Elegí el dólar del proveedor: el General, un tipo o un valor propio.' using errcode = '22023', hint = 'modo_invalido';
  end if;

  if p_moneda = 'ARS' then
    -- En pesos no se usa ningún dólar: el tipo o el valor que lleguen se ignoran.
    v_modo := 'general';
    v_tipo_id := null;
    v_propio := null;
  elsif v_modo = 'tipo' then
    v_propio := null;
    if v_tipo_id is null then
      raise exception 'Elegí un tipo de dólar.' using errcode = '22023', hint = 'tipo_obligatorio';
    end if;
  elsif v_modo = 'propio' then
    v_tipo_id := null;
    if v_propio is null or v_propio::text in ('NaN', 'Infinity', '-Infinity') or v_propio <= 0 then
      raise exception 'Cargá un valor propio mayor que cero.' using errcode = '22023', hint = 'valor_propio_invalido';
    end if;
    if v_propio < 1 or v_propio > 1000000 then
      raise exception 'El valor propio tiene que estar entre 1 y 1.000.000.' using errcode = '22023', hint = 'valor_propio_invalido';
    end if;
    if v_propio <> round(v_propio, 4) then
      raise exception 'El valor propio admite hasta 4 decimales.' using errcode = '22023', hint = 'valor_propio_invalido';
    end if;
  else
    v_tipo_id := null;
    v_propio := null;
  end if;

  -- Serializa asignaciones del mismo proveedor; la organización de la sesión acota la búsqueda (uno ajeno no existe).
  select * into v_proveedor
    from dominio.proveedores p
   where p.id = p_proveedor and p.organizacion_id = v_organizacion
   for no key update;
  if not found then
    raise exception 'El proveedor no existe' using errcode = 'PT404';
  end if;

  -- Contra la carrera con desactivar/eliminar el tipo: mismo bloqueo, y `activo` se verifica con la fila bloqueada.
  if v_tipo_id is not null then
    select * into v_tipo
      from dominio.tipos_dolar t
     where t.id = v_tipo_id and t.organizacion_id = v_organizacion
     for update;
    if not found then
      raise exception 'El tipo de dólar no existe' using errcode = 'PT404';
    end if;
    if not v_tipo.activo then
      raise exception 'El tipo de dólar «%» está desactivado: elegí otro.', v_tipo.nombre
        using errcode = '22023', hint = 'tipo_desactivado';
    end if;
  end if;

  select * into v_actual from dominio.proveedor_moneda_dolar a where a.proveedor_id = p_proveedor for update;
  v_hay := found;
  v_moneda_antes := case when v_hay then v_actual.moneda_costo else 'USD' end;
  v_modo_antes := case when v_hay then v_actual.dolar_modo else 'general' end;
  v_tipo_antes := case when v_hay then v_actual.tipo_dolar_id end;
  v_propio_antes := case when v_hay then v_actual.valor_propio end;

  -- Sin cambio real (también «sin fila» pedida como dólares + General): no se escribe ni se registra nada.
  if v_moneda_antes = p_moneda and v_modo_antes = v_modo
     and v_tipo_antes is not distinct from v_tipo_id and v_propio_antes is not distinct from v_propio then
    return;
  end if;

  -- Dólar efectivo antes y después. El General es el de la organización (sin empresa); si uno de los dos no existe porque cambia de
  -- moneda (en pesos no hay dólar), se compara contra el General.
  select * into v_config from private.cotizacion_config(v_organizacion);
  v_general := private.cotizacion_para(v_organizacion, null);
  v_antes := case when v_moneda_antes = 'USD' then
    case v_modo_antes
      when 'tipo' then (select t.valor from dominio.tipos_dolar t where t.id = v_tipo_antes and t.organizacion_id = v_organizacion)
      when 'propio' then v_propio_antes
      else v_general
    end
  end;
  v_despues := case when p_moneda = 'USD' then
    case v_modo
      when 'tipo' then v_tipo.valor
      when 'propio' then v_propio
      else v_general
    end
  end;
  v_antes := coalesce(v_antes, v_general);
  v_despues := coalesce(v_despues, v_general);

  select count(*)::integer into v_productos_usd
    from dominio.productos x
   where x.proveedor_id = p_proveedor and x.organizacion_id = v_organizacion and x.moneda = 'USD' and x.activo;

  -- Confirmación exigida en el servidor (no solo en la interfaz).
  if not coalesce(p_confirmar, false) then
    if v_moneda_antes <> p_moneda and v_productos_usd > 0 then
      raise exception 'Al cambiar la moneda de «%», sus % producto(s) en dólares siguen en dólares y sus costos no se convierten solos: confirmalo explícitamente.',
        v_proveedor.razon_social, v_productos_usd
        using errcode = '22023', hint = 'cambio_moneda', detail = format('productos_usd=%s', v_productos_usd);
    end if;
    if v_antes is not null and v_despues is not null and v_antes > 0 then
      v_variacion := round((v_despues / v_antes - 1) * 100, 4);
      if abs(v_variacion) > v_config.confirmacion_pct then
        raise exception 'El dólar de «%» varía % %% (más del % %% configurado): confirmalo explícitamente.',
          v_proveedor.razon_social, trim_scale(round(v_variacion, 2))::text, trim_scale(v_config.confirmacion_pct)::text
          using errcode = '22023', hint = 'variacion_inusual',
                detail = format('variacion_pct=%s;confirmacion_pct=%s', trim_scale(v_variacion)::text, trim_scale(v_config.confirmacion_pct)::text);
      end if;
    end if;
  end if;

  insert into dominio.proveedor_moneda_dolar as a (proveedor_id, organizacion_id, moneda_costo, dolar_modo, tipo_dolar_id, valor_propio, updated_at)
  values (p_proveedor, v_organizacion, p_moneda, v_modo, v_tipo_id, v_propio, now())
  on conflict (proveedor_id) do update
    set moneda_costo = excluded.moneda_costo,
        dolar_modo = excluded.dolar_modo,
        tipo_dolar_id = excluded.tipo_dolar_id,
        valor_propio = excluded.valor_propio,
        updated_at = excluded.updated_at;

  -- El valor propio queda en el historial (serie del proveedor), en la misma transacción.
  if v_modo = 'propio' then
    select c.valor into v_anterior
      from dominio.cotizaciones c
     where c.organizacion_id = v_organizacion and c.proveedor_id = p_proveedor
     order by c.cargada_en desc, c.id desc
     limit 1;

    select coalesce(nullif(btrim(concat_ws(' ', pf.nombre, pf.apellido)), ''), u.email::text)
      into v_nombre
      from auth.users u
      left join public.perfiles_usuario pf on pf.user_id = u.id
     where u.id = v_usuario;
    v_nombre := coalesce(v_nombre, 'Usuario');

    insert into dominio.cotizaciones (
      organizacion_id, valor, valor_anterior, variacion_pct, cargada_por, cargada_por_nombre,
      recalculo_aplicado, precios_recalculados, proveedor_id, productos_alcanzados
    ) values (
      v_organizacion, v_propio, v_anterior,
      case when v_anterior is null then null else round((v_propio / v_anterior - 1) * 100, 4) end,
      v_usuario, v_nombre, false, 0, p_proveedor, v_productos_usd
    );
  end if;

  v_descripcion := case
    when p_moneda = 'ARS' then 'costos en pesos (sin dólar)'
    when v_modo = 'tipo' then 'costos en dólares con el tipo ' || v_tipo.nombre
    when v_modo = 'propio' then 'costos en dólares con un valor propio de $ ' || trim_scale(v_propio)::text
    else 'costos en dólares con el General'
  end;
  perform private.insertar_actividad(
    v_organizacion, v_usuario, 'proveedor.dolar_asignado',
    format('Asignó el dólar de %s: %s', v_proveedor.razon_social, v_descripcion), null
  );
end;
$$;

comment on function public.asignar_dolar_proveedor(uuid, text, text, uuid, numeric, boolean) is
  'F-PRE-16: asigna moneda de costo y dólar (general, tipo o propio) a un proveedor; en pesos no hay dólar. Exige confirmar (p_confirmar) si el dólar efectivo varía más que confirmacion_pct o cambia la moneda con productos en USD. El valor propio queda en el historial. Solo con edición en cotizacion_dolar y lectura en proveedores. 42501 sin permiso; 22023 regla de negocio; PT404 proveedor o tipo inexistente.';

revoke execute on function public.asignar_dolar_proveedor(uuid, text, text, uuid, numeric, boolean) from public, anon;
grant execute on function public.asignar_dolar_proveedor(uuid, text, text, uuid, numeric, boolean) to authenticated;

-- Invoker: rige la RLS de quien consulta (proveedores, asignaciones, tipos y productos). Sin CUIT ni contacto (D13).
create or replace function public.listar_proveedores_dolar(p_empresa uuid default null)
returns table (
  proveedor_id uuid, nombre text, moneda_costo text, dolar_modo text, tipo_dolar_id uuid, tipo_dolar_nombre text,
  valor numeric, productos integer
)
language plpgsql
stable
security invoker
set search_path = ''
as $$
begin
  if (select private.organizacion_id()) is null
     or (select private.nivel_seccion('cotizacion_dolar')) not in ('lectura', 'edicion')
     or (select private.nivel_seccion('proveedores')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver el dólar de los proveedores' using errcode = '42501';
  end if;

  -- p_empresa no filtra: tipos y asignaciones son de la organización (la interfaz lo pasa para recargar al cambiar de empresa).
  return query
  select p.id, p.razon_social,
         coalesce(a.moneda_costo, 'USD'), coalesce(a.dolar_modo, 'general'),
         a.tipo_dolar_id, t.nombre,
         case a.dolar_modo when 'tipo' then t.valor when 'propio' then a.valor_propio end,
         (select count(*)::integer from dominio.productos x
           where x.proveedor_id = p.id and x.organizacion_id = p.organizacion_id and x.activo)
    from dominio.proveedores p
    left join dominio.proveedor_moneda_dolar a on a.proveedor_id = p.id and a.organizacion_id = p.organizacion_id
    left join dominio.tipos_dolar t on t.id = a.tipo_dolar_id and t.organizacion_id = a.organizacion_id
   where p.organizacion_id = (select private.organizacion_id())
   order by lower(p.razon_social), p.id;
end;
$$;

comment on function public.listar_proveedores_dolar(uuid) is
  'F-PRE-16: proveedores de la organización con su moneda de costo, dólar (general, tipo o propio), valor (nulo con el General: la pantalla muestra el de la empresa activa) y cantidad de productos activos; sin CUIT ni contacto. 42501 sin cotizacion_dolar y proveedores en lectura.';

revoke execute on function public.listar_proveedores_dolar(uuid) from public, anon;
grant execute on function public.listar_proveedores_dolar(uuid) to authenticated;
