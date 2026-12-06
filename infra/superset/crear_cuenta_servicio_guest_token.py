# Crea (si no existe) la cuenta de servicio dedicada que
# supabase/functions/emitir-acceso-reporte usa para pedir guest tokens
# (spec 007, research.md #3) — antes reusaba la cuenta interactiva
# SUPERSET_ADMIN_*, que el plan de la spec ya decía que debía ser una
# cuenta separada. Se corre con `superset shell` (Flask shell: ejecuta
# este archivo statement por statement en el contexto de la app, igual que
# `superset fab create-admin` en el mismo `command` de compose.yaml) porque
# no hay API REST propia para crear roles/permisos hasta que Superset ya
# esté completamente inicializado, y el propio proceso de init es el que
# lo inicializa.
#
# El rol solo tiene el permiso mínimo real que la cuenta necesita:
# `can_grant_guest_token` sobre `SecurityRestApi` (confirmado contra el
# código fuente de Superset 6.1.0, superset/security/api.py — el endpoint
# `POST /security/guest_token/` está protegido con
# `@permission_name("grant_guest_token")` en esa clase, pero
# Flask-AppBuilder antepone siempre el prefijo "can_" al registrar el
# permiso real de cada método — flask_appbuilder/api/__init__.py:
# `self.base_permissions.add(PERMISSION_PREFIX + _permission_name)`. Usar
# "grant_guest_token" a secas crea un permiso nuevo que nadie chequea en
# ningún lado (probado contra una base real: quedaba en la tabla,
# asignado al rol, y el `POST /guest_token/` igual daba 403 — el chequeo
# real es contra "can_grant_guest_token", ya presente en la base desde que
# Superset registra sus vistas al arrancar). Nada de acceso a
# dashboards/charts/datasets: eso lo resuelve el guest token en sí
# (resources/rls), no el RBAC de quien lo pide.
import os
import sys

# MSF-713: sin funciones ni clases a nivel de módulo. `superset shell` ejecuta este archivo con `exec` y, sin garantía de que globals y
# locals coincidan, un `def` no vería las demás variables; el `try` envuelve todo para convertir cualquier excepción en `sys.exit(1)`
# (`superset shell` sale con 0 ante una excepción no capturada y el `&&` del compose seguiría en verde). Solo se imprime el TIPO de
# la excepción (y el texto de las propias de este script): nunca el de Superset, que podría traer datos de la cuenta.
NOMBRE_RESERVADO = ("Guest Token", "Service")  # marca de la cuenta que crea este script


class ErrorPropio(Exception):
    """Error de este script, con texto controlado que sí se imprime."""


try:
    from superset import security_manager
    from superset.extensions import db

    username = os.environ.get("SUPERSET_GUEST_TOKEN_USERNAME", "")
    password = os.environ.get("SUPERSET_GUEST_TOKEN_PASSWORD", "")
    if not username or not password:
        raise ErrorPropio("faltan SUPERSET_GUEST_TOKEN_USERNAME o SUPERSET_GUEST_TOKEN_PASSWORD")

    role_name = "Guest Token Service"
    role = security_manager.find_role(role_name)
    if role is None:
        role = security_manager.add_role(role_name)

    # add_permission_view_menu (a diferencia de find_permission_view_menu) crea
    # el par permiso/view-menu si todavía no existe — Superset no lo registra
    # de fábrica: FAB solo auto-sincroniza los permisos "de modelo" (can_add,
    # can_edit, ...) de cada vista, no un @permission_name a medida como este
    # (confirmado corriendo esto contra una base real: la fila en
    # ab_permission y en ab_view_menu ya existía por separado, pero el par en
    # ab_permission_view no).
    permiso = security_manager.add_permission_view_menu("can_grant_guest_token", "SecurityRestApi")
    if permiso not in role.permissions:
        security_manager.add_permission_role(role, permiso)

    # Aislamiento entre tableros (allowlist, reportes.datasets_permitidos): el rol Guest es uno solo y ve todos los
    # datasets embebidos, así que `emitir-acceso-reporte` lista TODOS los datasets de Superset (`GET /api/v1/dataset/`) y
    # agrega al token una regla `rls` `1 = 0` por cada uno que no sea del tablero. La lista de datasets de Superset se
    # filtra por `datasource_access` del usuario, y como hay que ver los de TODOS los tableros no existe un permiso más
    # estrecho que `all_datasource_access` (hay que verlos todos para vedar los ajenos); `can_read Dataset` habilita el
    # endpoint.
    #
    # RIESGO: si se filtra la contraseña de esta cuenta, además de forjar guest tokens (que ya podía) puede LISTAR todos
    # los datasets de Superset (nombres, no datos: la cuenta no tiene `can_read Chart`, `can_query` ni SQL Lab).
    # MITIGACIONES: la credencial vive solo en el entorno de la Edge Function (SUPERSET_GUEST_TOKEN_*), nunca en el
    # navegador; la cuenta no tiene acceso a la UI de datos; rotar la contraseña si se sospecha.
    #
    # Un permiso ausente NO rompe el init de Superset: se avisa y se sigue. La emisión del token falla cerrada (503) si la
    # cuenta no puede listar los datasets, así que no hay aislamiento perdido, solo tableros no disponibles hasta corregirlo.
    for permiso_existente, vista in (("can_read", "Dataset"), ("all_datasource_access", "all_datasource_access")):
        permiso_vista = security_manager.find_permission_view_menu(permiso_existente, vista)
        if permiso_vista is None:
            print(
                f"ADVERTENCIA crear_cuenta_servicio_guest_token: Superset no registra el permiso {permiso_existente} sobre {vista}; "
                "la cuenta no podrá listar datasets y emitir-acceso-reporte responderá 503 (falla cerrado) hasta resolverlo."
            )
            continue
        if permiso_vista not in role.permissions:
            security_manager.add_permission_role(role, permiso_vista)

    usuario = security_manager.find_user(username=username)
    alineada = False
    if usuario is None:
        creado = security_manager.add_user(
            username=username,
            first_name=NOMBRE_RESERVADO[0],
            last_name=NOMBRE_RESERVADO[1],
            email=f"{username}@local.test",
            role=role,
            password=password,
        )
        if not creado:
            raise ErrorPropio("Superset no pudo crear la cuenta de servicio")
        alineada = True
    elif (usuario.first_name, usuario.last_name) != NOMBRE_RESERVADO:
        # MSF-713: el nombre configurado coincide con una cuenta AJENA (no la que crea este script): no se le pisa la clave ni se le
        # reemplazan los roles; se corta para que se elija otro SUPERSET_GUEST_TOKEN_USERNAME.
        raise ErrorPropio("SUPERSET_GUEST_TOKEN_USERNAME coincide con una cuenta que no es la de servicio; no se toca")
    elif password.startswith("change-me") or password.endswith("-local") or password in ("postgres", "password", "admin", "changeme", "secret"):
        print("crear_cuenta_servicio_guest_token: la contraseña configurada es la de ejemplo; no se pisa la de la cuenta existente.")
    else:
        # Ya existe (re-arranque del contenedor o rotación de la credencial): MSF-713, la contraseña se ALINEA con
        # SUPERSET_GUEST_TOKEN_PASSWORD. Antes no se pisaba y rotar el secret no tenía efecto: la Edge Function
        # `emitir-acceso-reporte` (que lleva el mismo valor) fallaba el login con 503 y todos los tableros caían. Se rota
        # siempre los DOS lados juntos (ver docs/operar-superset.md). Además se asegura el rol correcto.
        security_manager.reset_password(usuario.id, password)
        alineada = True
        if role not in usuario.roles:
            usuario.roles = [role]

    db.session.commit()
    # Login de verificación: si la cuenta alineada no entra con la contraseña del entorno, el init falla (no queda en verde con los tableros caídos).
    if alineada and security_manager.auth_user_db(username, password) is None:
        raise ErrorPropio("la cuenta de servicio no inicia sesión con la contraseña configurada")

except SystemExit:
    raise
except ErrorPropio as exc:  # errores propios de este script, con texto controlado
    print(f"ERROR crear_cuenta_servicio_guest_token: {exc}")
    sys.exit(1)
except BaseException as exc:
    print(f"ERROR crear_cuenta_servicio_guest_token: {type(exc).__name__}")
    sys.exit(1)
