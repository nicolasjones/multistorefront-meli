-- MSF-1089 (F-PRE-31, épica MSF-1087 Protección de margen): «Margen mínimo» (spec specs/MSF-1087-proteccion-margen, D13–D20, D29).
-- Parte 1 de 5: columnas, grants, auditoría de la regla de la empresa, exportación total y tipos de evento de Actividad.
--
-- Margen mínimo = porcentaje mínimo de ganancia SOBRE EL COSTO (recargo). Un producto está «bajo el mínimo» en una empresa si
-- `precio_neto < round(costo × (1 + mínimo / 100), 2)`; el mínimo efectivo es `coalesce(productos.margen_minimo, precios_empresa.margen_minimo)`.
-- Esta migración solo agrega los datos; el cálculo (`…000100`), la lectura de Actividad (`…000200`), las RPC de guardado (`…000300`) y las
-- RPC de aviso (`…000400`) van en las siguientes. Sin mínimo cargado nada cambia (aditiva).
--
-- Esquemas (Principio VII, re-verificado objeto por objeto): ambas columnas son datos de negocio, en las tablas de `dominio` donde ya viven
-- el producto y la regla de precios de la empresa; no hay tablas nuevas (no aplican T1 ni T4 de `verificar-trampas-conocidas`, y no se
-- redefine `private.conjuntos_exportacion_total()`: T6 tampoco). Los dos tipos de evento son filas del catálogo transversal `public`.
--
--   dominio.productos.margen_minimo          numeric(6,2) nulable, check >= 0. Nulo = rige el de la empresa; 0 = no vender bajo el costo.
--   dominio.precios_empresa.margen_minimo    numeric(6,2) nulable, check >= 0. Nulo = sin mínimo.
--
-- Las RPC de escritura son `security invoker`: los privilegios de `authenticated` son por columna (como `descuento_maximo` y
-- `mostrar_con_iva`). `anon` no recibe nada. `private.tocar_precios_empresa()` suma la columna a su tupla (si no, cambiar solo el mínimo
-- no movería `updated_at` y el bloqueo optimista no lo vería). `private.registrar_regla_precio_empresa()` deja el evento
-- `empresa.regla_precio_actualizada` también al cambiar el mínimo (es una política, no un costo).
--
-- Migración aditiva. Reversión (migración posterior; exportar antes los valores): restaurar `private.tocar_precios_empresa()` y
-- `private.registrar_regla_precio_empresa()` a sus versiones de 20261022140200 (sin `margen_minimo`); `delete from
-- private.exportacion_total_columnas where (tabla, columna) in (('productos','margen_minimo'), ('precios_empresa','margen_minimo'))`;
-- `alter table dominio.productos drop column margen_minimo` y `alter table dominio.precios_empresa drop column margen_minimo` (tras restaurar
-- las RPC de 20270630000300 y los triggers de `productos` a su tupla de 20270617000100); los dos tipos de evento se retiran de
-- `public.tipos_evento_actividad` solo si no tienen filas (el registro de Actividad es inalterable).

alter table dominio.productos
  add column if not exists margen_minimo numeric(6,2)
    constraint productos_margen_minimo_chk check (margen_minimo is null or margen_minimo >= 0);

alter table dominio.precios_empresa
  add column if not exists margen_minimo numeric(6,2)
    constraint precios_empresa_margen_minimo_chk check (margen_minimo is null or margen_minimo >= 0);

comment on column dominio.productos.margen_minimo is
  'MSF-1089: porcentaje mínimo de ganancia sobre el costo que debe dejar el precio neto de este producto en cualquier empresa. Nulo = rige el mínimo de la empresa; 0 = no vender bajo el costo. Interno: no se publica en la tienda.';
comment on column dominio.precios_empresa.margen_minimo is
  'MSF-1089: porcentaje mínimo de ganancia sobre el costo para los productos de la empresa que no tienen uno propio. Nulo = sin mínimo. Interno: no se publica en la tienda.';

-- Las RPC (`crear_producto`, `actualizar_producto`, `guardar_regla_precio_empresa`) son security invoker: privilegios por columna.
grant insert (margen_minimo) on dominio.productos to authenticated;
grant update (margen_minimo) on dominio.productos to authenticated;
grant insert (margen_minimo) on dominio.precios_empresa to authenticated;
grant update (margen_minimo) on dominio.precios_empresa to authenticated;

-- updated_at avanza solo ante un cambio real, ahora también del mínimo (definición de partida: 20261022140200).
create or replace function private.tocar_precios_empresa()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if (new.base, new.ajuste_pct, new.redondeo_pesos, new.mostrar_con_iva, new.margen_minimo)
     is not distinct from (old.base, old.ajuste_pct, old.redondeo_pesos, old.mostrar_con_iva, old.margen_minimo) then
    new.updated_at := old.updated_at;
  else
    new.updated_at := greatest(clock_timestamp(), old.updated_at + interval '1 microsecond');
  end if;
  return new;
end;
$$;

-- Actividad de la regla de la empresa: la regla y el interruptor (como antes) y, aparte, el mínimo (definición de partida: 20261022140200).
create or replace function private.registrar_regla_precio_empresa()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor uuid := (select auth.uid());
  v_antes text := case when tg_op = 'UPDATE' then private.describir_regla_precio(old.base, old.ajuste_pct)
                       else private.describir_regla_precio('central', 0) end;
  v_despues text := private.describir_regla_precio(new.base, new.ajuste_pct);
  v_iva_antes boolean := case when tg_op = 'UPDATE' then old.mostrar_con_iva else false end;
  v_minimo_antes numeric := case when tg_op = 'UPDATE' then old.margen_minimo else null end;
  v_nombre text;
begin
  if v_actor is null then
    return new;
  end if;
  select e.nombre into v_nombre from dominio.empresas e where e.id = new.empresa_id;
  if v_antes <> v_despues then
    perform private.insertar_actividad(
      new.organizacion_id, v_actor, 'empresa.regla_precio_actualizada',
      format('Cambió la regla de precio de %s: %s → %s', coalesce(v_nombre, 'la empresa'), v_antes, v_despues),
      new.empresa_id
    );
  end if;
  if new.mostrar_con_iva is distinct from v_iva_antes then
    perform private.insertar_actividad(
      new.organizacion_id, v_actor, 'empresa.regla_precio_actualizada',
      format('Los precios de %s que ve el cliente pasaron a %s', coalesce(v_nombre, 'la empresa'),
        case when new.mostrar_con_iva then 'Con IVA incluido' else 'Sin IVA' end),
      new.empresa_id
    );
  end if;
  if new.margen_minimo is distinct from v_minimo_antes then
    perform private.insertar_actividad(
      new.organizacion_id, v_actor, 'empresa.regla_precio_actualizada',
      format('Cambió el margen mínimo de %s: %s → %s', coalesce(v_nombre, 'la empresa'),
        coalesce(replace(trim_scale(v_minimo_antes)::text, '.', ',') || ' %', 'sin mínimo'),
        coalesce(replace(trim_scale(new.margen_minimo)::text, '.', ',') || ' %', 'sin mínimo')),
      new.empresa_id
    );
  end if;
  return new;
end;
$$;

revoke execute on function private.registrar_regla_precio_empresa() from public, anon, authenticated;

-- Exportación total: las dos columnas exportan con la organización (son políticas del negocio, no secretos).
insert into private.exportacion_total_columnas (esquema, tabla, columna, exportar, motivo)
values
  ('dominio', 'productos', 'margen_minimo', true, null),
  ('dominio', 'precios_empresa', 'margen_minimo', true, null)
on conflict do nothing;

-- Eventos de Actividad (D20): no sensibles (no exigen valor anterior y nuevo) y sin importes de costo, precio ni ganancia.
-- La lectura de estos dos tipos exige `rentabilidad` (D31, migración 20270630000200): aun sin importes acotan el costo.
insert into public.tipos_evento_actividad (tipo, sensible, descripcion) values
  ('producto.precio_bajo_minimo', false, 'Un producto quedó bajo el margen mínimo tras un guardado (sin importes)'),
  ('precios.bajo_minimo_lote', false, 'Una regla de empresa o una edición masiva dejó productos bajo el margen mínimo (solo cantidad)')
on conflict (tipo) do nothing;
