-- MSF-944 historia 3 (lote 117): vaciado por plazo de la nota de los presupuestos de la tienda.
--
-- Decisión tomada (delegada): mismo plazo que la retención de consultas, 24 MESES desde el alta del presupuesto
-- (`dominio.presupuestos_tienda.creado_en`; la nota se escribe al enviar y no se edita, así que no hay otra «última actividad»).
-- Pasado el plazo se VACÍA solo la columna `nota` (dato personal que escribió la persona); NO se borra la fila ni se toca el
-- comprobante de venta (un comprobante se anula, no se borra). Alternativa descartada: borrar los presupuestos (rompe el vínculo
-- con el comprobante y la contabilidad).
--
-- `private.vaciar_notas_presupuestos_tienda_antiguos(p_meses int default 24)`:
--   · `security definer`, `search_path = ''`; sin privilegios para public, anon ni authenticated; `execute` solo para `service_role`
--     y `kestra_orquestacion` (la invoca el flow mensual `anonimizar-consultas`, como segunda tarea).
--   · `p_meses` debe ser un entero >= 12 (22023): un valor mal puesto no puede vaciar de más.
--   · Vacía las notas con `creado_en` ESTRICTAMENTE anterior a `now() - p_meses meses` y todavía no vacías: idempotente (segunda corrida = 0).
--   · Devuelve la cantidad y deja, por organización, un evento de Actividad `sistema.notas_presupuestos_vaciadas` con la cantidad, sin datos personales.
--
-- Migración aditiva (sin tablas ni columnas). Reversión (lo ya vaciado no se recupera):
--   drop function private.vaciar_notas_presupuestos_tienda_antiguos(integer);
--   drop index if exists dominio.presupuestos_tienda_nota_creado_en_idx;
--   delete from public.tipos_evento_actividad where tipo = 'sistema.notas_presupuestos_vaciadas';

insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('sistema.notas_presupuestos_vaciadas', false, 'Vaciado por retención de la nota de presupuestos de la tienda')
on conflict (tipo) do nothing;

-- Índice parcial para la corrida mensual: solo las filas que todavía tienen nota (chico y se vacía solo con la función).
create index if not exists presupuestos_tienda_nota_creado_en_idx on dominio.presupuestos_tienda (creado_en) where nota is not null;

create or replace function private.vaciar_notas_presupuestos_tienda_antiguos(p_meses integer default 24)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_corte timestamptz;
  v_total integer := 0;
  r record;
begin
  if p_meses is null or p_meses < 12 then
    raise exception 'El plazo de retención de notas de presupuestos no puede ser menor a 12 meses' using errcode = '22023', hint = 'p_meses';
  end if;
  v_corte := pg_catalog.now() - pg_catalog.make_interval(months => p_meses);

  for r in
    with vaciadas as (
      update dominio.presupuestos_tienda p
         set nota = null
       where p.creado_en < v_corte
         and p.nota is not null
      returning p.organizacion_id
    )
    select v.organizacion_id, count(*)::integer as cantidad
      from vaciadas v
     group by v.organizacion_id
  loop
    v_total := v_total + r.cantidad;
    perform private.insertar_actividad(
      r.organizacion_id,
      null,
      'sistema.notas_presupuestos_vaciadas',
      format('Vació la nota de %s %s de la tienda con más de %s meses', r.cantidad,
             case when r.cantidad = 1 then 'presupuesto' else 'presupuestos' end, p_meses)
    );
  end loop;
  return v_total;
end;
$$;

revoke all on function private.vaciar_notas_presupuestos_tienda_antiguos(integer) from public, anon, authenticated;
grant execute on function private.vaciar_notas_presupuestos_tienda_antiguos(integer) to service_role;

do $$
begin
  if exists (select 1 from pg_catalog.pg_roles where rolname = 'kestra_orquestacion') then
    grant usage on schema private to kestra_orquestacion;
    grant execute on function private.vaciar_notas_presupuestos_tienda_antiguos(integer) to kestra_orquestacion;
  end if;
end;
$$;

comment on function private.vaciar_notas_presupuestos_tienda_antiguos(integer) is
  'MSF-944 US3: vacía la nota de los presupuestos de la tienda con más de p_meses (>= 12, por defecto 24) desde su alta. No borra filas ni toca el comprobante. Idempotente; devuelve la cantidad y deja un evento sistema.notas_presupuestos_vaciadas por organización. Solo roles de servicio.';
