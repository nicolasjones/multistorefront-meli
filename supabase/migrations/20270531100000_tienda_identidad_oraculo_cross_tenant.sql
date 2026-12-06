-- MSF-560 / revisión de #1003 (lote 109): cierra el oráculo cross-tenant de `private.ruta_identidad_referenciada` (MSF-796).
-- Portada de la migración 20270507200101 de la rama `fix/bug-MSF-560` (PR #1003), que nunca llegó a `dokploy`.
--
-- El problema: la función es `security definer` y `authenticated` la ejecuta (20270323100000, línea 71: la política de borrado
-- de `storage.objects` se evalúa con los privilegios de quien borra). Cualquier usuario autenticado podía llamarla con una ruta
-- de OTRA organización y obtener un booleano sobre si esa ruta la referencia la identidad publicada, el borrador o una versión.
-- Arreglo: para quien llega por la API (rol distinto de `service_role`) solo responde por su propia organización; si la empresa
-- de la ruta es de otra (o no existe) devuelve «no referenciada», igual que una ruta sin referencia. El contrato no cambia
-- (mismo nombre, firma y privilegios: `create or replace` los conserva) y el borrado queda igual de protegido: la política ya
-- exigía que la carpeta fuera de la organización de quien borra. `service_role` y las tareas de mantenimiento (sin JWT, p. ej.
-- `rutas_tienda_sin_referencia`) siguen viendo la respuesta completa.
--
-- Decisión tomada (delegada): solo se porta el hallazgo 1 (oráculo cross-tenant, corrige una fuga real). NO se porta el hallazgo 2
-- de #1003 (prefijo `hmac:` en `dominio.tienda_envios.visitante`): es una defensa para un escenario operativo (borrar y recrear
-- el secreto de Vault) y reescribe datos que leen otras funciones de cupo (20270324120000, 20270347000300, 20270513000000);
-- queda como seguimiento aparte.
--
-- Migración aditiva e idempotente (`create or replace`). Reversión (migración posterior): volver a crear
-- `private.ruta_identidad_referenciada(text)` sin la guarda de organización (ver 20270323100000).

create or replace function private.ruta_identidad_referenciada(p_ruta text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_empresa uuid;
  v_organizacion uuid;
begin
  if p_ruta is null then
    return false;
  end if;
  begin
    v_empresa := split_part(p_ruta, '/', 2)::uuid;
  exception when invalid_text_representation then
    return false;
  end;

  -- Quien llega por la API solo puede preguntar por su propia organización: si la empresa de la ruta es de otra (o no
  -- existe), la respuesta es «no referenciada», igual que una ruta sin referencia. El `service_role` y las tareas de
  -- mantenimiento (sin JWT) siguen viendo la respuesta real.
  if coalesce(auth.role(), 'service_role') <> 'service_role' then
    select e.organizacion_id into v_organizacion from dominio.empresas e where e.id = v_empresa;
    if v_organizacion is null or v_organizacion is distinct from private.organizacion_id() then
      return false;
    end if;
  end if;

  return exists (
           select 1 from dominio.tienda_identidad i
            where i.empresa_id = v_empresa
              and p_ruta in (i.logo_ruta, i.banner_ruta, i.banner_movil_ruta))
      or exists (
           select 1 from dominio.tienda_borrador b
            where b.empresa_id = v_empresa
              and p_ruta in (b.identidad ->> 'logo_ruta', b.identidad ->> 'banner_ruta', b.identidad ->> 'banner_movil_ruta'))
      or exists (
           select 1 from dominio.tienda_versiones v
            where v.empresa_id = v_empresa
              and p_ruta in (v.instantanea -> 'identidad' ->> 'logo_ruta',
                             v.instantanea -> 'identidad' ->> 'banner_ruta',
                             v.instantanea -> 'identidad' ->> 'banner_movil_ruta'));
end;
$$;

comment on function private.ruta_identidad_referenciada(text) is
  'MSF-796 (revisión PR #1003): true si la ruta del bucket tienda-identidad la usa la identidad publicada, el borrador o alguna versión (logo, banner o banner móvil). Para quien llega por la API responde solo por su propia organización (una ruta de otra organización es «no referenciada»): sin oráculo cross-tenant. La usa la política de borrado de storage.objects; sin acceso para anon.';
