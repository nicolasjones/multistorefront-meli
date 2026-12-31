-- F-PRE-16 (MSF-1071, épica MSF-1070, spec cotizacion-por-proveedor): el historial de cotizaciones suma el tipo de dólar y el proveedor.
--
-- `dominio.cotizaciones` es el historial inmutable (append-only) de las cargas del dólar. Desde esta épica guarda también las
-- cargas de un TIPO de dólar (`tipo_dolar_id`) y el valor PROPIO de un proveedor (`proveedor_id`); una fila sin ninguno de los dos
-- es el General (todas las anteriores a la épica: salen como «General» sin tocar nada). Esta migración no cambia ningún precio ni
-- ninguna pantalla: solo agrega las columnas y hace que TODO lector del General las ignore.
--
-- Esquema (Principio VII): `dominio.cotizaciones` (existente, dominio) recibe cuatro columnas nuevas; las funciones y la vista son
-- las que ya existían, en su esquema (`private`, `public`, `analitica`). Ninguna tabla nueva.
--
--   tipo_dolar_id        uuid     tipo de dólar cargado (nulo = General o valor propio)
--   proveedor_id         uuid     proveedor dueño del valor propio (nulo = General o tipo)
--   tipo_dolar_nombre    text     instantánea del nombre del tipo al cargar (el nombre del proveedor NO se copia: se une al leer)
--   productos_alcanzados integer  productos en USD alcanzados por la carga (lo calcula el servidor; 0 en el General)
--
-- Claves compuestas contra la MISMA organización, `no action` (un tipo o proveedor con historial no se borra: el tipo se
-- desactiva, el proveedor también). `check (tipo_dolar_id is null or proveedor_id is null)`: una fila es de un tipo o de un
-- proveedor, nunca de los dos. El trigger append-only `cotizaciones_inmutable_fila` compara la fila entera (`to_jsonb(new)`), así que
-- ya cubre las columnas nuevas: se verifica con pgTAP, no se reescribe.
--
-- AUDITORÍA DE LECTORES (grep `dominio.cotizaciones` sobre toda la base, versión vigente de cada función). TODOS filtran el General
-- con `tipo_dolar_id is null and proveedor_id is null`, y la variación se mide por serie (General, cada tipo, cada valor propio):
--   private.cotizacion_vigente(uuid)                 última carga del General (base de la variación y de `cotizacion_vigente_para`)
--   private.cotizacion_vigente_para(uuid, uuid)      última carga del General o de la empresa (la lee `confirmar_cotizacion` para valor_anterior)
--   public.estado_cotizacion(uuid)                   cotización vigente que muestra la pantalla (dos lecturas)
--   public.cotizacion_del_dia(uuid)                  «¿se cargó el dólar hoy?» del aviso de Inicio (dos lecturas)
--   public.listar_cotizaciones(integer, text, uuid)  historial: solo el General; la variación usa `partition by tipo_dolar_id, proveedor_id`
--   public.recalcular_alertas_inicio(uuid)           alerta «dolar_sin_cargar» (dos lecturas)
--   analitica.cotizacion_cercana(uuid, timestamptz)           cotización del General más cercana a una fecha (historia de márgenes)
--   analitica.cotizacion_cercana(uuid, timestamptz, uuid)     ídem entre las aplicadas del General y las de la empresa
--   analitica.margen_historico_producto_canal (vista)         puntos de la historia: una carga de un tipo o un valor propio no es un punto
-- Sin lectura directa de la tabla (pasan por las anteriores): cargar_cotizacion, previsualizar_cotizacion, confirmar_cotizacion
-- (solo INSERTA; las columnas nuevas quedan nulas = General), descartar_cotizacion y `private.cotizacion_para` (lee
-- `cotizacion_aplicada` / `cotizacion_inicial`: cargar un tipo o un valor propio no cambia lo que rige los precios).
-- `listar_cotizaciones` conserva su firma y su JSON: la pantalla actual no cambia; F-PRE-17 abre el filtro por tipo.
--
-- Cada función de abajo parte de su definición VIGENTE y solo agrega el filtro:
--   private.cotizacion_vigente, private.cotizacion_vigente_para, analitica.cotizacion_cercana(2 args)   20270213100002
--   public.estado_cotizacion                                                                            20270218500200
--   public.cotizacion_del_dia, public.listar_cotizaciones                                               20270213100004
--   public.recalcular_alertas_inicio                                                                    20270325000000
--   analitica.cotizacion_cercana(3 args) y la vista margen_historico_producto_canal                     20270218500500
-- (`create or replace` conserva privilegios, comentarios y dueño; no hay drop ni grant nuevo.)
--
-- Exportación total (MSF-817): las columnas nuevas se decidieron en `private.exportacion_total_columnas` (sin secretos: se exportan).
--
-- Migración aditiva. Reversión (migración posterior; exportar antes el historial):
--   1. restaurar cada función y la vista al cuerpo de la migración que se cita arriba (sin el filtro);
--   2. delete from private.exportacion_total_columnas where esquema = 'dominio' and tabla = 'cotizaciones'
--        and columna in ('tipo_dolar_id', 'proveedor_id', 'tipo_dolar_nombre', 'productos_alcanzados');
--   3. SOLO si no hay filas con tipo o proveedor (select count(*) from dominio.cotizaciones where tipo_dolar_id is not null or proveedor_id is not null):
--        alter table dominio.cotizaciones drop constraint cotizaciones_tipo_o_proveedor_chk, drop constraint cotizaciones_tipo_dolar_fk,
--          drop constraint cotizaciones_proveedor_fk, drop constraint cotizaciones_productos_alcanzados_chk,
--          drop column tipo_dolar_id, drop column proveedor_id, drop column tipo_dolar_nombre, drop column productos_alcanzados;
--        drop index dominio.cotizaciones_org_tipo_proveedor_idx; drop index dominio.cotizaciones_proveedor_fk_idx;

alter table dominio.cotizaciones add column if not exists tipo_dolar_id uuid;
alter table dominio.cotizaciones add column if not exists proveedor_id uuid;
alter table dominio.cotizaciones add column if not exists tipo_dolar_nombre text;
alter table dominio.cotizaciones add column if not exists productos_alcanzados integer not null default 0;

do $$
begin
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'dominio.cotizaciones'::regclass and conname = 'cotizaciones_productos_alcanzados_chk') then
    alter table dominio.cotizaciones
      add constraint cotizaciones_productos_alcanzados_chk check (productos_alcanzados >= 0);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'dominio.cotizaciones'::regclass and conname = 'cotizaciones_tipo_o_proveedor_chk') then
    alter table dominio.cotizaciones
      add constraint cotizaciones_tipo_o_proveedor_chk check (tipo_dolar_id is null or proveedor_id is null);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'dominio.cotizaciones'::regclass and conname = 'cotizaciones_tipo_dolar_fk') then
    alter table dominio.cotizaciones
      add constraint cotizaciones_tipo_dolar_fk
      foreign key (tipo_dolar_id, organizacion_id) references dominio.tipos_dolar (id, organizacion_id);
  end if;
  if not exists (select 1 from pg_catalog.pg_constraint where conrelid = 'dominio.cotizaciones'::regclass and conname = 'cotizaciones_proveedor_fk') then
    alter table dominio.cotizaciones
      add constraint cotizaciones_proveedor_fk
      foreign key (proveedor_id, organizacion_id) references dominio.proveedores (id, organizacion_id);
  end if;
end
$$;

-- Lectura por serie (historial por tipo y por valor propio) y soporte de las claves compuestas.
create index if not exists cotizaciones_org_tipo_proveedor_idx
  on dominio.cotizaciones (organizacion_id, tipo_dolar_id, proveedor_id, cargada_en desc);
create index if not exists cotizaciones_proveedor_fk_idx
  on dominio.cotizaciones (proveedor_id, organizacion_id) where proveedor_id is not null;

comment on column dominio.cotizaciones.tipo_dolar_id is
  'F-PRE-16: tipo de dólar al que pertenece la carga; nulo = General o valor propio de un proveedor.';
comment on column dominio.cotizaciones.proveedor_id is
  'F-PRE-16: proveedor dueño de un valor propio; nulo = General o tipo. El nombre del proveedor no se copia: se une al leer.';
comment on column dominio.cotizaciones.tipo_dolar_nombre is
  'F-PRE-16: instantánea del nombre del tipo al momento de la carga (el tipo se puede renombrar).';
comment on column dominio.cotizaciones.productos_alcanzados is
  'F-PRE-16: productos en USD cuyo dólar efectivo es el del tipo o proveedor al guardar (lo calcula el servidor); 0 en el General.';

-- Exportación total (MSF-817): decisión por columna de las columnas nuevas.
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
select 'dominio', c.relname::text, a.attname::text, true, null
  from pg_catalog.pg_class c
  join pg_catalog.pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
 where c.relnamespace = 'dominio'::regnamespace
   and c.relname in ('cotizaciones')
   and a.attname in ('tipo_dolar_id', 'proveedor_id', 'tipo_dolar_nombre', 'productos_alcanzados')
on conflict do nothing;

-- ============================================================================
-- Lectores del General: ignoran las filas de un tipo o de un valor propio
-- ============================================================================

create or replace function private.cotizacion_vigente(p_organizacion uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select coalesce(
    (select c.valor from dominio.cotizaciones c
      where c.organizacion_id = p_organizacion and c.empresa_id is null
        and c.tipo_dolar_id is null and c.proveedor_id is null
      order by c.cargada_en desc, c.id desc limit 1),
    (select i.valor from dominio.cotizacion_inicial i where i.organizacion_id = p_organizacion)
  );
$$;

comment on function private.cotizacion_vigente(uuid) is
  'F-PRE-03/F-PRE-06/F-PRE-16: cotización GENERAL contra la que se mide la variación (última confirmada sin empresa, sin tipo y sin proveedor, o la inicial); null si no hay ninguna.';

create or replace function private.cotizacion_vigente_para(p_organizacion uuid, p_empresa uuid)
returns numeric
language sql
stable
security invoker
set search_path = ''
as $$
  select case
    when p_empresa is not null and (select k.alcance from private.cotizacion_config(p_organizacion) k) = 'empresa' then
      coalesce(
        -- Lo más reciente entre su última carga y su valor aplicado: al volver a alcance «empresa» el valor
        -- inicial (cotizacion_aplicada) es posterior al historial viejo de la empresa y es el que rige.
        (select x.valor from (
           (select c.valor, c.cargada_en as desde from dominio.cotizaciones c
             where c.organizacion_id = p_organizacion and c.empresa_id = p_empresa
               and c.tipo_dolar_id is null and c.proveedor_id is null
             order by c.cargada_en desc, c.id desc limit 1)
           union all
           (select a.valor, a.aplicada_en from dominio.cotizacion_aplicada a
             where a.organizacion_id = p_organizacion and a.empresa_id = p_empresa)
         ) x order by x.desde desc limit 1),
        private.cotizacion_vigente(p_organizacion)
      )
    else private.cotizacion_vigente(p_organizacion)
  end;
$$;

comment on function private.cotizacion_vigente_para(uuid, uuid) is
  'F-PRE-06/F-PRE-16: cotización vigente de la empresa (su última carga confirmada o su valor inicial) con alcance «empresa»; la general con alcance «sistema». Ignora las cargas de un tipo o de un valor propio.';

create or replace function public.estado_cotizacion(p_empresa uuid default null)
returns jsonb
language plpgsql
stable
-- Definer: la cotización aplicada tiene RLS por `productos` y este estado lo ve quien tiene `cotizacion_dolar`. La organización
-- sale de la SESIÓN, todo se filtra por ella y la empresa pasa por `private.empresa_de_cotizacion` (rechaza empresas ajenas).
security definer
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_empresa uuid;
  v_config record;
  v_vigente jsonb;
  v_productos integer;
  v_pendiente jsonb;
  v_edita boolean;
begin
  if v_organizacion is null
     or (select private.nivel_seccion('cotizacion_dolar')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver la cotización del dólar' using errcode = '42501';
  end if;
  v_edita := (select private.nivel_seccion('cotizacion_dolar')) = 'edicion';
  select * into v_config from private.cotizacion_config(v_organizacion);
  -- La pantalla pide el estado de la organización aun con alcance «empresa» y «Todas mis empresas»: ahí no
  -- hay empresa que mostrar y se devuelve la cotización general.
  v_empresa := case when v_config.alcance = 'empresa' and p_empresa is not null
                    then private.empresa_de_cotizacion(v_organizacion, p_empresa) end;

  select jsonb_build_object('valor', c.valor, 'cargada_en', c.cargada_en, 'cargada_por', c.cargada_por_nombre)
    into v_vigente
    from dominio.cotizaciones c
    where c.organizacion_id = v_organizacion and c.empresa_id is not distinct from v_empresa
      and c.tipo_dolar_id is null and c.proveedor_id is null
    order by c.cargada_en desc, c.id desc
    limit 1;

  -- Rige lo más reciente: el valor aplicado al volver a alcance «empresa» pisa el historial viejo de la empresa.
  if v_empresa is not null then
    v_vigente := coalesce((
      select jsonb_build_object('valor', a.valor, 'cargada_en', a.aplicada_en, 'cargada_por', null)
        from dominio.cotizacion_aplicada a
       where a.organizacion_id = v_organizacion and a.empresa_id = v_empresa
         and (v_vigente is null or a.aplicada_en > (v_vigente->>'cargada_en')::timestamptz)
    ), v_vigente);
  end if;

  if v_vigente is null and v_empresa is not null then
    select jsonb_build_object('valor', c.valor, 'cargada_en', c.cargada_en, 'cargada_por', c.cargada_por_nombre)
      into v_vigente
      from dominio.cotizaciones c
      where c.organizacion_id = v_organizacion and c.empresa_id is null
        and c.tipo_dolar_id is null and c.proveedor_id is null
      order by c.cargada_en desc, c.id desc
      limit 1;
  end if;

  if v_vigente is null then
    select jsonb_build_object('valor', i.valor, 'cargada_en', i.updated_at, 'cargada_por', null)
      into v_vigente
      from dominio.cotizacion_inicial i
      where i.organizacion_id = v_organizacion;
  end if;

  select count(*)::integer into v_productos
    from dominio.productos p
    where p.organizacion_id = v_organizacion and p.activo and p.moneda = 'USD';

  select jsonb_build_object('valor', p.valor, 'expira_en', p.expira_en)
    into v_pendiente
    from dominio.cotizacion_pendiente p
    where v_edita and p.organizacion_id = v_organizacion and p.empresa_id is not distinct from v_empresa and p.expira_en > now();

  return jsonb_build_object(
    'vigente', v_vigente, 'aplicada', private.cotizacion_para(v_organizacion, v_empresa), 'productos_usd', v_productos, 'pendiente', v_pendiente, 'alcance', v_config.alcance,
    'umbral_pct', v_config.umbral_pct, 'confirmacion_pct', v_config.confirmacion_pct,
    'redondeo_pesos', v_config.redondeo_pesos
  );
end;
$$;

create or replace function public.cotizacion_del_dia(p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_config record;
  v_empresa uuid;
  v_hoy_inicio timestamptz :=
    date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires';
  v_carga dominio.cotizaciones;
  v_cargada_hoy boolean;
begin
  if v_organizacion is null
     or (select private.nivel_seccion('cotizacion_dolar')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver la cotización del dólar' using errcode = '42501';
  end if;
  select * into v_config from private.cotizacion_config(v_organizacion);
  -- Con alcance «empresa» y «Todas mis empresas» (sin empresa) el día está cargado cuando cada empresa activa cargó.
  v_empresa := case when v_config.alcance = 'empresa' and p_empresa is not null
                    then private.empresa_de_cotizacion(v_organizacion, p_empresa) end;

  -- «Hoy» = desde la medianoche de Buenos Aires; la cota superior evita contar cargas con fecha futura.
  select c.* into v_carga
    from dominio.cotizaciones c
    where c.organizacion_id = v_organizacion
      and (v_config.alcance = 'empresa' and p_empresa is null or c.empresa_id is not distinct from v_empresa)
      and c.tipo_dolar_id is null and c.proveedor_id is null
      and c.cargada_en >= v_hoy_inicio
      and c.cargada_en < v_hoy_inicio + interval '1 day'
    order by c.cargada_en desc, c.id desc
    limit 1;

  v_cargada_hoy := v_carga.id is not null;
  if v_config.alcance = 'empresa' and p_empresa is null and v_cargada_hoy then
    v_cargada_hoy := not exists (
      select 1 from dominio.empresas e
       where e.organizacion_id = v_organizacion and e.activa
         and not exists (
           select 1 from dominio.cotizaciones c
            where c.organizacion_id = v_organizacion and c.empresa_id = e.id
              and c.tipo_dolar_id is null and c.proveedor_id is null
              and c.cargada_en >= v_hoy_inicio and c.cargada_en < v_hoy_inicio + interval '1 day'
         )
    );
  end if;

  if not v_cargada_hoy then
    return jsonb_build_object('cargada_hoy', false, 'cargada_en', null, 'cargada_por', null, 'valor', null,
                              'aviso_activo', v_config.aviso_activo, 'alcance', v_config.alcance);
  end if;

  return jsonb_build_object(
    'cargada_hoy', true,
    'cargada_en', v_carga.cargada_en,
    'cargada_por', v_carga.cargada_por_nombre,
    'valor', v_carga.valor,
    'aviso_activo', v_config.aviso_activo,
    'alcance', v_config.alcance
  );
end;
$$;

create or replace function public.listar_cotizaciones(p_limite integer default 10, p_cursor text default null, p_empresa uuid default null)
returns jsonb
language plpgsql
stable
security invoker
set search_path = ''
as $$
declare
  v_organizacion uuid := (select private.organizacion_id());
  v_empresa uuid;
  v_limite integer := least(greatest(coalesce(p_limite, 10), 1), 100);
  v_cursor_en timestamptz;
  v_cursor_id uuid;
  v_filas jsonb;
  v_hay_mas boolean;
  v_siguiente text;
begin
  if v_organizacion is null
     or (select private.nivel_seccion('cotizacion_dolar')) not in ('lectura', 'edicion') then
    raise exception 'Tu rol no puede ver la cotización del dólar' using errcode = '42501';
  end if;
  v_empresa := private.empresa_de_cotizacion(v_organizacion, p_empresa);

  if p_cursor is not null then
    begin
      v_cursor_en := split_part(p_cursor, '|', 1)::timestamptz;
      v_cursor_id := split_part(p_cursor, '|', 2)::uuid;
    exception when others then
      raise exception 'Cursor inválido' using errcode = '22023';
    end;
  end if;

  -- Una fila de más: sirve para saber si hay otra página y como «anterior» de la última fila devuelta.
  with pagina as (
    select c.id, c.cargada_en, c.valor, c.cargada_por_nombre, c.recalculo_aplicado, c.precios_recalculados, c.umbral_pct,
           lead(c.valor) over (partition by c.tipo_dolar_id, c.proveedor_id order by c.cargada_en desc, c.id desc) as valor_previo,
           row_number() over (order by c.cargada_en desc, c.id desc) as posicion
      from dominio.cotizaciones c
     where c.organizacion_id = v_organizacion
       and c.empresa_id is not distinct from v_empresa
       -- Solo el General (los tipos y los valores propios los suma F-PRE-17 con su filtro); la variación ya se mide por serie.
       and c.tipo_dolar_id is null and c.proveedor_id is null
       and (v_cursor_en is null or (c.cargada_en, c.id) < (v_cursor_en, v_cursor_id))
     order by c.cargada_en desc, c.id desc
     limit v_limite + 1
  )
  select
    coalesce(jsonb_agg(
      jsonb_build_object(
        'id', p.id,
        'cargada_en', p.cargada_en,
        'valor', p.valor,
        'variacion_pct', case when p.valor_previo > 0 then round((p.valor / p.valor_previo - 1) * 100, 4) end,
        'cargada_por_nombre', p.cargada_por_nombre,
        'recalculo_aplicado', p.recalculo_aplicado,
        'precios_recalculados', p.precios_recalculados,
        'umbral_pct', p.umbral_pct
      ) order by p.posicion
    ) filter (where p.posicion <= v_limite), '[]'::jsonb),
    coalesce(bool_or(p.posicion > v_limite), false),
    max(p.cargada_en::text || '|' || p.id::text) filter (where p.posicion = v_limite)
  into v_filas, v_hay_mas, v_siguiente
  from pagina p;

  return jsonb_build_object('filas', v_filas, 'siguiente_cursor', case when v_hay_mas then v_siguiente end);
end;
$$;

comment on function public.listar_cotizaciones(integer, text, uuid) is
  'F-PRE-04/F-PRE-06/F-PRE-16: historial de cotizaciones confirmadas del General (de la organización o de p_empresa), más nueva primero, paginado por cursor, con variación contra la fila anterior de la misma serie. 42501 sin acceso a cotizacion_dolar; 22023 con cursor inválido o sin empresa con alcance «empresa».';

create or replace function public.recalcular_alertas_inicio(p_organizacion uuid)
returns jsonb
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_ahora timestamptz := now();
  v_hoy_inicio timestamptz :=
    date_trunc('day', now() at time zone 'America/Argentina/Buenos_Aires') at time zone 'America/Argentina/Buenos_Aires';
  v_total integer;
begin
  if p_organizacion is null or not exists (select 1 from public.organizaciones where id = p_organizacion) then
    raise exception 'La organización no existe' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('alertas_inicio:' || p_organizacion::text, 0));

  delete from dominio.alertas_inicio where organizacion_id = p_organizacion;

  -- Stock (por organización): productos activos sin stock o bajo el mínimo.
  insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, referencia_id, enlace, calculada_en)
  select p_organizacion, null, e.estado, 'stock', count(*)::integer,
         case when count(*) = 1 then (array_agg(e.producto_id))[1] end, '/stock', v_ahora
    from public.stock_estados e
   where e.organizacion_id = p_organizacion
     and e.activo
     and e.estado in ('sin_stock', 'stock_bajo')
   group by e.estado;

  -- Consultas nuevas sin atender, por empresa activa.
  insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace, calculada_en)
  select p_organizacion, c.empresa_id, 'consultas_sin_atender', 'consultas', count(*)::integer, '/consultas', v_ahora
    from dominio.consultas c
    join dominio.empresas em on em.id = c.empresa_id and em.organizacion_id = c.organizacion_id and em.activa
   where c.organizacion_id = p_organizacion
     and c.estado = 'nueva'
   group by c.empresa_id;

  -- Dólar: sin carga confirmada hoy. No se genera si «Aviso en Inicio» está apagado (F-PRE-06); con alcance
  -- «empresa» aparece si alguna empresa activa no cargó el dólar de hoy.
  insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace, calculada_en)
  select p_organizacion, null, 'dolar_sin_cargar', 'cotizacion_dolar', 1, '/cotizacion', v_ahora
   where (select k.aviso_activo from private.cotizacion_config(p_organizacion) k)
     and case
       when (select k.alcance from private.cotizacion_config(p_organizacion) k) = 'empresa' then exists (
         select 1 from dominio.empresas em
          where em.organizacion_id = p_organizacion and em.activa
            and not exists (
              select 1 from dominio.cotizaciones z
               where z.organizacion_id = p_organizacion and z.empresa_id = em.id
                 and z.tipo_dolar_id is null and z.proveedor_id is null
                 and z.cargada_en >= v_hoy_inicio
                 and z.cargada_en < v_hoy_inicio + interval '1 day'
            )
       )
       else not exists (
         select 1 from dominio.cotizaciones z
          where z.organizacion_id = p_organizacion and z.empresa_id is null
            and z.tipo_dolar_id is null and z.proveedor_id is null
            and z.cargada_en >= v_hoy_inicio
            and z.cargada_en < v_hoy_inicio + interval '1 day'
       )
     end;

  -- Margen negativo por empresa, solo si el contrato de rentabilidad existe.
  if to_regclass('analitica.margen_producto_canal') is not null then
    execute $q$
      insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, referencia_id, enlace, calculada_en)
      select $1::uuid, m.empresa_id, 'margen_negativo', 'rentabilidad', count(*)::integer,
             case when count(*) = 1 then (array_agg(m.producto_id))[1] end, '/rentabilidad/productos', $2::timestamptz
        from analitica.margen_producto_canal m
       where m.organizacion_id = $1
         and m.estado = 'negativo'
       group by m.empresa_id
    $q$ using p_organizacion, v_ahora;
  end if;

  -- Cobros pendientes por empresa (MSF-930): facturas confirmadas con saldo neto mayor a cero (total menos cobros y
  -- notas de crédito, el mismo saldo de private.saldo_comprobante). Sin umbral: basta con una.
  insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace, calculada_en)
  select p_organizacion, s.empresa_id, 'cobros_pendientes', 'ventas', count(*)::integer, '/ventas/comprobantes', v_ahora
    from (
      select c.empresa_id,
             round(greatest(
               c.total_con_iva
               - coalesce((select sum(b.importe) from dominio.cobros_comprobante b where b.comprobante_id = c.id), 0)
               - coalesce((select sum(n.total_con_iva) from dominio.comprobantes_venta n
                            where n.organizacion_id = c.organizacion_id and n.comprobante_origen_id = c.id
                              and n.tipo = 'nota_credito' and n.cliente_id = c.cliente_id
                              and private.comprobante_cuenta_como_facturado(n.tipo, n.estado)), 0),
               0), 2) as saldo
        from dominio.comprobantes_venta c
        join dominio.empresas em on em.id = c.empresa_id and em.organizacion_id = c.organizacion_id and em.activa
       where c.organizacion_id = p_organizacion
         and c.tipo = 'factura'
         and c.estado = 'confirmada'
    ) s
   where s.saldo > 0
   group by s.empresa_id;

  -- Faltantes avisados y sin resolver por empresa (MSF-930): líneas «A pedido» de factura confirmada con reserva
  -- activa (private.faltante_abierta) cuyo aviso de reposición está en cola o enviado (MSF-161).
  insert into dominio.alertas_inicio (organizacion_id, empresa_id, tipo, seccion, cantidad, enlace, calculada_en)
  select p_organizacion, a.empresa_id, 'faltantes', 'stock', count(*)::integer, '/stock/faltantes', v_ahora
    from dominio.faltantes_avisos a
    join dominio.empresas em on em.id = a.empresa_id and em.organizacion_id = a.organizacion_id and em.activa
   where a.organizacion_id = p_organizacion
     and a.estado in ('pendiente', 'enviado')
     and private.faltante_abierta(a.linea_id)
   group by a.empresa_id;

  select count(*)::integer into v_total from dominio.alertas_inicio where organizacion_id = p_organizacion;

  insert into dominio.alertas_inicio_calculos (organizacion_id, calculada_en, alertas)
  values (p_organizacion, v_ahora, v_total)
  on conflict (organizacion_id) do update set calculada_en = excluded.calculada_en, alertas = excluded.alertas;

  return jsonb_build_object('alertas', v_total, 'calculada_en', v_ahora);
end;
$$;

create or replace function analitica.cotizacion_cercana(p_organizacion uuid, p_fecha timestamptz)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select c.valor
  from dominio.cotizaciones c
  where c.organizacion_id = p_organizacion and c.empresa_id is null
    and c.tipo_dolar_id is null and c.proveedor_id is null
  order by abs(extract(epoch from (c.cargada_en - p_fecha))), c.cargada_en, c.id
  limit 1;
$$;

create or replace function analitica.cotizacion_cercana(p_organizacion uuid, p_fecha timestamptz, p_empresa uuid)
returns numeric
language sql
stable
security definer
set search_path = ''
as $$
  select c.valor
  from dominio.cotizaciones c
  where c.organizacion_id = p_organizacion and (c.empresa_id is null or c.empresa_id = p_empresa)
    and c.tipo_dolar_id is null and c.proveedor_id is null
    -- Solo las cargas que se APLICARON: una confirmada bajo el umbral se registra pero la tienda nunca cobró con ella.
    and c.recalculo_aplicado
  order by abs(extract(epoch from (c.cargada_en - p_fecha))), c.cargada_en, c.id
  limit 1;
$$;

create or replace view analitica.margen_historico_producto_canal as
select f.organizacion_id, e.id as empresa_id, e.nombre as empresa_nombre, p.id as producto_id, p.nombre as producto_nombre, p.sku,
  f.fecha, x.cotizacion, x.precio_neto, x.costo,
  x.precio_neto - x.costo as margen,
  (x.precio_neto - x.costo) / x.precio_neto as margen_pct
from (
  select h.organizacion_id, h.producto_id, h.vigente_desde as fecha, null::uuid as empresa_carga
    from dominio.producto_costos_historial h
  union
  select p2.organizacion_id, p2.id, c.cargada_en, c.empresa_id
    from dominio.productos p2 join dominio.cotizaciones c on c.organizacion_id = p2.organizacion_id and c.recalculo_aplicado
      and c.tipo_dolar_id is null and c.proveedor_id is null
) f
join dominio.productos p on p.id = f.producto_id and p.organizacion_id = f.organizacion_id
join dominio.empresas e on e.organizacion_id = p.organizacion_id and (f.empresa_carga is null or f.empresa_carga = e.id)
left join dominio.precios_empresa r on r.empresa_id = e.id and r.organizacion_id = e.organizacion_id
cross join lateral (select analitica.cotizacion_cercana(f.organizacion_id, f.fecha, e.id) as cotizacion) q
cross join lateral (
  select case when p.moneda = 'ARS' then p.precio_lista when p.moneda = 'USD' then round(p.precio_lista * q.cotizacion, 2) else null end as lista
) l
cross join lateral (
  -- Regla de precio de la tienda escrita acá (igual a `private.aplicar_regla_precio`): el rol de solo lectura de Superset no
  -- puede ejecutar funciones de `private` y el permiso de ejecutar se comprueba contra quien consulta, no contra el dueño de la vista.
  select q.cotizacion,
         case when l.lista is null then null
              when coalesce(r.base, 'central') = 'central_ajuste'
                then round(l.lista * (1 + coalesce(r.ajuste_pct, 0) / 100) / coalesce(r.redondeo_pesos, 10)) * coalesce(r.redondeo_pesos, 10)
              else l.lista end as precio_neto,
         case when p.moneda = 'ARS' then analitica.costo_en_fecha(p.id, p.organizacion_id, f.fecha)
              when p.moneda = 'USD' then round(analitica.costo_en_fecha(p.id, p.organizacion_id, f.fecha) * q.cotizacion, 2)
              else null end as costo
) x
where p.activo and e.activa and (p.moneda = 'ARS' or q.cotizacion is not null) and x.precio_neto > 0 and x.costo is not null;

