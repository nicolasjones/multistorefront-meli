-- MSF-1143 (F-NOT-04, épica MSF-1141): las alertas de «Qué hacer hoy» llegan a la campana, por episodio.
--
-- Esquema (Principio VII): sin tablas nuevas; funciones de plataforma en `private` y `public`.
--   · private.emitir_notificacion: emisión común para los tipos `correo_propio` y `solo_campana` (sin cola de correo).
--   · private.destinatarios_alertas_inicio: quién ve cada alerta viva = la política de `dominio.alertas_inicio`
--     (nivel de la sección ≥ lectura Y empresa accesible, evaluadas por separado; `dolar_sin_cargar` solo con edición).
--   · private.avisar_alertas_inicio: cierra, reabre, crea y actualiza los avisos de las alertas de una organización.
--   · private.emitir_aviso (cola de correo) se redefine desde 20270707000100 y rechaza los tipos de campana.
--   · public.recalcular_alertas_inicio: se redefine desde su cuerpo vigente (20270614000200, sin cambios de lo que calcula)
--     y al final llama a avisar_alertas_inicio en un bloque que aísla cualquier fallo (RF-NOT-04-8).
--
-- Migración aditiva. Reversión (migración posterior): volver a crear public.recalcular_alertas_inicio con el cuerpo de
-- 20270614000200, private.emitir_aviso con el de 20270707000100 y luego `drop function private.avisar_alertas_inicio(uuid); drop function
-- private.destinatarios_alertas_inicio(uuid); drop function private.emitir_notificacion(text, uuid, jsonb, text, uuid, text, uuid);`.

-- ---------------------------------------------------------------------------
-- Emisión común para avisos que no pasan por la cola de correo.
-- ---------------------------------------------------------------------------
create or replace function private.emitir_notificacion(
  p_tipo text,
  p_organizacion uuid,
  p_datos jsonb,
  p_destino text,
  p_empresa uuid,
  p_clave_episodio text,
  p_solo_user uuid default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seccion text;
  v_canal text;
  v_creados integer;
begin
  select t.seccion, t.canal into v_seccion, v_canal from public.tipos_aviso t where t.clave = p_tipo;
  if not found then
    raise exception 'Tipo de aviso desconocido' using errcode = '22023';
  end if;
  -- Cada función sirve a sus canales: un tipo de cola de correo no se emite sin correo.
  if v_canal not in ('correo_propio', 'solo_campana') then
    raise exception 'El tipo de aviso no es de campana' using errcode = '22023';
  end if;
  if p_empresa is not null and not exists (
    select 1 from dominio.empresas e where e.id = p_empresa and e.organizacion_id = p_organizacion
  ) then
    raise exception 'La empresa no pertenece a la organización' using errcode = '22023';
  end if;

  -- `p_solo_user` solo reduce el conjunto de destinatarios válidos: una persona ajena a la organización no recibe nada.
  insert into public.avisos_pendientes
    (organizacion_id, user_id, tipo_aviso, grupo_id, datos, estado, ventana_vence_en, destino, empresa_id, clave_episodio)
  select p_organizacion, u.user_id, p_tipo, gen_random_uuid(), coalesce(p_datos, '{}'::jsonb), 'solo_campana', now(),
         p_destino, p_empresa, p_clave_episodio
    from public.usuarios_organizacion u
   where u.organizacion_id = p_organizacion
     and u.estado = 'activo'
     and (p_solo_user is null or u.user_id = p_solo_user)
     and private.nivel_seccion_de_usuario(u.user_id, v_seccion) <> 'ninguno'
     and (
       p_empresa is null
       or exists (select 1 from private.empresas_accesibles_de_usuario(u.user_id) ea(id) where ea.id = p_empresa)
     )
     -- La baja personal vale solo donde el correo sale por otra vía; una alerta de campana no se apaga.
     and (
       v_canal = 'solo_campana'
       or coalesce((select p.activo from public.preferencias_aviso p
                     where p.user_id = u.user_id and p.tipo_aviso = p_tipo), true)
     )
  on conflict (user_id, clave_episodio) where clave_episodio is not null do nothing;
  get diagnostics v_creados = row_count;
  return v_creados;
end;
$$;

comment on function private.emitir_notificacion(text, uuid, jsonb, text, uuid, text, uuid) is
  'MSF-1143: crea avisos de solo campana (estado solo_campana, sin correo) para las personas activas con acceso a la sección del tipo (y a la empresa si viene). Respeta preferencias_aviso solo en canal correo_propio. Idempotente por (persona, p_clave_episodio). p_solo_user solo reduce los destinatarios. Rechaza tipos de cola_correo.';

revoke execute on function private.emitir_notificacion(text, uuid, jsonb, text, uuid, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Quién ve cada alerta viva: la política de dominio.alertas_inicio, persona por persona.
-- ---------------------------------------------------------------------------
create or replace function private.destinatarios_alertas_inicio(p_organizacion uuid)
returns table (
  user_id uuid, clave text, tipo text, empresa_id uuid, empresa_nombre text, cantidad integer, enlace text
)
language sql
stable
security definer
set search_path = ''
as $$
  with vivas as (
    select a.tipo, a.seccion, a.empresa_id, a.cantidad, a.enlace,
           'alerta:' || a.tipo || ':' || coalesce(a.empresa_id::text, 'org') as clave
      from dominio.alertas_inicio a
     where a.organizacion_id = p_organizacion
  ),
  usuarios as materialized (
    select u.user_id from public.usuarios_organizacion u
     where u.organizacion_id = p_organizacion and u.estado = 'activo'
  ),
  niveles as materialized (
    select u.user_id, s.seccion, private.nivel_seccion_de_usuario(u.user_id, s.seccion) as nivel
      from usuarios u cross join (select distinct v.seccion from vivas v) s
  ),
  empresas as materialized (
    select u.user_id, ea.id as empresa_id
      from usuarios u cross join lateral private.empresas_accesibles_de_usuario(u.user_id) ea(id)
  )
  select n.user_id, v.clave, v.tipo, v.empresa_id, em.nombre, v.cantidad, v.enlace
    from vivas v
    join niveles n on n.seccion = v.seccion
     and (n.nivel = 'edicion' or (n.nivel = 'lectura' and v.tipo <> 'dolar_sin_cargar'))
    left join dominio.empresas em on em.id = v.empresa_id and em.organizacion_id = p_organizacion
   where v.empresa_id is null
      or exists (select 1 from empresas e where e.user_id = n.user_id and e.empresa_id = v.empresa_id);
$$;

comment on function private.destinatarios_alertas_inicio(uuid) is
  'MSF-1143: (persona, alerta viva) de la organización según la política de Inicio: sección ≥ lectura y empresa accesible por separado; dolar_sin_cargar solo con edición. Sin correo requerido.';

revoke execute on function private.destinatarios_alertas_inicio(uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Episodios de alertas: cerrar, reabrir, crear/actualizar y barrer lo viejo.
-- ---------------------------------------------------------------------------
create or replace function private.avisar_alertas_inicio(p_organizacion uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  -- 1) Cierra los episodios de las alertas que ya no existen: el aviso sin leer se descarta (y queda a la espera
  --    de una reaparición); todo aviso de esa alerta pierde su episodio. Un aviso leído con la alerta viva no se toca.
  update public.avisos_pendientes a
     set estado = case when a.leido_en is null then 'descartado' else a.estado end,
         descartado_en = case when a.leido_en is null then now() else a.descartado_en end,
         clave_episodio = null
   where a.organizacion_id = p_organizacion
     and a.clave_episodio like 'alerta:%'
     and not exists (
       select 1 from dominio.alertas_inicio v
        where v.organizacion_id = p_organizacion
          and 'alerta:' || v.tipo || ':' || coalesce(v.empresa_id::text, 'org') = a.clave_episodio
     );

  -- 2) Reabre, por persona y alerta viva sin aviso abierto, el aviso sin leer descartado más reciente si se descartó
  --    hace menos de 6 horas (la alerta titila: un solo aviso, no uno por ciclo).
  with faltan as (
    select d.* from private.destinatarios_alertas_inicio(p_organizacion) d
     where not exists (
       select 1 from public.avisos_pendientes x where x.user_id = d.user_id and x.clave_episodio = d.clave
     )
  ),
  candidato as (
    select distinct on (f.user_id, f.clave) f.clave, f.cantidad, f.empresa_nombre, f.enlace, av.id
      from faltan f
      join public.avisos_pendientes av
        on av.user_id = f.user_id
       and av.organizacion_id = p_organizacion
       and av.tipo_aviso = 'alerta_' || f.tipo
       and av.empresa_id is not distinct from f.empresa_id
       and av.estado = 'descartado'
       and av.leido_en is null
       and av.clave_episodio is null
       and av.descartado_en > now() - interval '6 hours'
     order by f.user_id, f.clave, av.descartado_en desc, av.id
  )
  update public.avisos_pendientes a
     set estado = 'solo_campana', clave_episodio = c.clave, descartado_en = null, destino = c.enlace,
         datos = jsonb_strip_nulls(jsonb_build_object('Cantidad', c.cantidad, 'Empresa', c.empresa_nombre))
    from candidato c
   where a.id = c.id;

  -- 3) Crea el aviso de cada persona sin episodio abierto; con uno abierto sin leer actualiza la cantidad; con uno
  --    leído no lo toca (mientras la alerta viva no nace otro).
  insert into public.avisos_pendientes as ap
    (organizacion_id, user_id, tipo_aviso, grupo_id, datos, estado, ventana_vence_en, destino, empresa_id, clave_episodio)
  select p_organizacion, d.user_id, 'alerta_' || d.tipo, gen_random_uuid(),
         jsonb_strip_nulls(jsonb_build_object('Cantidad', d.cantidad, 'Empresa', d.empresa_nombre)),
         'solo_campana', now(), d.enlace, d.empresa_id, d.clave
    from private.destinatarios_alertas_inicio(p_organizacion) d
  on conflict (user_id, clave_episodio) where clave_episodio is not null
  do update set datos = excluded.datos, destino = excluded.destino
   -- Sin leer y con algo distinto: un recálculo que no cambia nada no reescribe la fila.
   where ap.leido_en is null
     and (ap.datos, ap.destino) is distinct from (excluded.datos, excluded.destino);

  -- 4) Retención: la campana muestra 90 días; se borran de ESTA organización las filas de estado solo_campana más
  --    viejas (de cualquier canal). La cola de correo no se toca. El episodio abierto de una alerta que sigue viva se
  --    conserva aunque sea viejo: si se borrara, el recálculo siguiente la volvería a notificar como nueva.
  delete from public.avisos_pendientes a
   where a.organizacion_id = p_organizacion
     and a.estado = 'solo_campana'
     and a.creado_en < now() - interval '90 days'
     and (a.clave_episodio is null or a.clave_episodio not like 'alerta:%');

  -- Los avisos descartados de una alerta ya no se pueden reabrir (la amortiguación dura 6 horas): se purgan a los 90 días.
  delete from public.avisos_pendientes a
   where a.organizacion_id = p_organizacion
     and a.estado = 'descartado'
     and a.descartado_en < now() - interval '90 days';
end;
$$;

comment on function private.avisar_alertas_inicio(uuid) is
  'MSF-1143: deja los avisos de campana de las alertas de Inicio de la organización al día (episodios: crea, actualiza la cantidad si sigue sin leer, descarta al desaparecer, reabre dentro de 6 horas) y barre, de su organización, las filas solo_campana de más de 90 días (salvo el episodio abierto de una alerta viva) y los descartados de más de 90 días. La llama recalcular_alertas_inicio, que ya tomó el lock de la organización.';

revoke execute on function private.avisar_alertas_inicio(uuid) from public, anon, authenticated;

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

  -- MSF-1143: las alertas vivas llegan también a la campana. Un fallo acá (RF-NOT-04-8) nunca frena el recálculo:
  -- el bloque solo registra el sqlstate (sqlerrm podría traer datos de la organización).
  begin
    perform private.avisar_alertas_inicio(p_organizacion);
  exception when others then
    raise warning 'No se pudieron emitir los avisos de las alertas de Inicio: %', sqlstate;
  end;

  return jsonb_build_object('alertas', v_total, 'calculada_en', v_ahora);
end;
$$;

-- ---------------------------------------------------------------------------
-- emitir_aviso (cola de correo) rechaza los tipos de campana: cada emisor sirve solo a sus canales (RF-NOT-04-7).
-- Cuerpo vigente de 20270707000100; suma solo la verificación del canal. Los permisos y el comentario se conservan.
-- ---------------------------------------------------------------------------
create or replace function private.emitir_aviso(
  p_tipo text,
  p_organizacion uuid,
  p_datos jsonb,
  p_empresa uuid default null,
  p_destino text default null
)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_seccion text;
  v_canal text;
  v_destinatario uuid;
  v_encolados integer := 0;
  v_grupo uuid;
  v_vence timestamptz;
begin
  select t.seccion, t.canal into v_seccion, v_canal from public.tipos_aviso t where t.clave = p_tipo;
  if not found then
    raise exception 'Tipo de aviso desconocido' using errcode = '22023';
  end if;
  -- MSF-1143: la cola de correo es solo de los tipos cola_correo; los de campana se emiten con emitir_notificacion.
  if v_canal <> 'cola_correo' then
    raise exception 'El tipo de aviso no es de cola de correo' using errcode = '22023';
  end if;

  -- Nunca se amplía el alcance por error: una empresa de otra organización no emite.
  if p_empresa is not null and not exists (
    select 1 from dominio.empresas e
    where e.id = p_empresa and e.organizacion_id = p_organizacion
  ) then
    raise exception 'La empresa no pertenece a la organización' using errcode = '22023';
  end if;

  for v_destinatario in
    select u.user_id
    from public.usuarios_organizacion u
    join auth.users a on a.id = u.user_id
    where u.organizacion_id = p_organizacion
      and u.estado = 'activo'
      and btrim(coalesce(a.email, '')) <> ''
      and private.nivel_seccion_de_usuario(u.user_id, v_seccion) <> 'ninguno'
      and (
        p_empresa is null
        or exists (
          select 1 from private.empresas_accesibles_de_usuario(u.user_id) ea(id)
          where ea.id = p_empresa
        )
      )
      and coalesce(
        (select p.activo from public.preferencias_aviso p
          where p.user_id = u.user_id and p.tipo_aviso = p_tipo),
        true
      )
  loop
    -- Evita que dos emisiones simultáneas abran dos grupos para lo mismo.
    perform pg_advisory_xact_lock(hashtextextended(v_destinatario::text || ':' || p_tipo, 0));

    v_grupo := null;
    select a.grupo_id, a.ventana_vence_en into v_grupo, v_vence
    from public.avisos_pendientes a
    where a.user_id = v_destinatario
      and a.tipo_aviso = p_tipo
      and a.organizacion_id = p_organizacion
      and a.estado = 'pendiente'
      and a.ventana_vence_en > now()
    order by a.ventana_vence_en desc
    limit 1;

    if v_grupo is null then
      v_grupo := gen_random_uuid();
      v_vence := now() + (select private.ventana_agrupacion_aviso());
    end if;

    insert into public.avisos_pendientes
      (organizacion_id, user_id, tipo_aviso, grupo_id, datos, ventana_vence_en, creado_en, destino, empresa_id)
    values
      -- clock_timestamp(): el orden de llegada del detalle no se pierde entre avisos de una misma transacción.
      (p_organizacion, v_destinatario, p_tipo, v_grupo, coalesce(p_datos, '{}'::jsonb), v_vence, clock_timestamp(), p_destino, p_empresa);
    v_encolados := v_encolados + 1;
  end loop;

  return v_encolados;
end;
$$;
