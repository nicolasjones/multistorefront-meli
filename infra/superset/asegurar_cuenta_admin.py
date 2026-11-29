# Crea o ALINEA la cuenta administradora interactiva de Superset con SUPERSET_ADMIN_* (MSF-713). Se corre con `superset shell`
# (mismo mecanismo que crear_cuenta_servicio_guest_token.py), después de `superset init`.
#
# Antes el compose hacía `superset fab create-admin ... || true`: no actualizaba una cuenta existente (rotar SUPERSET_ADMIN_PASSWORD
# en el secret no cambiaba la clave real) y el `|| true` enmascaraba también las fallas de verdad. Acá:
#   - la cuenta NO existe: se crea con el rol Admin; si Superset no la puede crear, se aborta (exit 1) y el deploy se corta;
#   - la cuenta existe y es la de este script (nombre «Local Admin», o ya es Admin): se le pone la contraseña del entorno
#     (`reset_password`) y se asegura el rol Admin. Es idempotente;
#   - el nombre configurado coincide con una cuenta AJENA: se corta, no se le toca ni la clave ni los roles;
#   - contraseña vacía: se corta. Contraseña de ejemplo (`change-me*`, `*-local`, `postgres`…): sirve para CREAR la cuenta en un
#     Superset local, pero NO se usa para pisar la clave de una cuenta que ya existe (no se retrocede a un valor público);
#   - tras crear o alinear, se inicia sesión con esa contraseña: si no entra, el init falla.
# Sin funciones a nivel de módulo (`superset shell` ejecuta con `exec`) y con todo dentro de un `try`: `superset shell` sale con 0 ante
# una excepción no capturada, y el `&&` del compose seguiría en verde. Solo se imprime el TIPO de una excepción ajena (nunca su texto).
import os
import sys

NOMBRE_RESERVADO = ("Local", "Admin")


class ErrorPropio(Exception):
    """Error de este script, con texto controlado que sí se imprime."""


try:
    from superset import security_manager
    from superset.extensions import db

    username = os.environ.get("SUPERSET_ADMIN_USERNAME", "")
    password = os.environ.get("SUPERSET_ADMIN_PASSWORD", "")
    email = os.environ.get("SUPERSET_ADMIN_EMAIL", "admin@local.test")
    if not username or not password:
        raise ErrorPropio("faltan SUPERSET_ADMIN_USERNAME o SUPERSET_ADMIN_PASSWORD (o están vacías)")

    rol = security_manager.find_role("Admin")
    if rol is None:
        raise ErrorPropio("el rol Admin no existe (¿corrió `superset init`?)")

    es_de_ejemplo = password.startswith("change-me") or password.endswith("-local") or password in ("postgres", "password", "admin", "changeme", "secret")
    alineada = False
    usuario = security_manager.find_user(username=username)
    if usuario is None:
        creado = security_manager.add_user(
            username=username,
            first_name=NOMBRE_RESERVADO[0],
            last_name=NOMBRE_RESERVADO[1],
            email=email,
            role=rol,
            password=password,
        )
        if not creado:
            raise ErrorPropio("Superset no pudo crear la cuenta administradora")
        alineada = True
        print("asegurar_cuenta_admin: cuenta administradora creada.")
    elif (usuario.first_name, usuario.last_name) != NOMBRE_RESERVADO and rol not in usuario.roles:
        raise ErrorPropio("SUPERSET_ADMIN_USERNAME coincide con una cuenta ajena que no es administradora; no se toca")
    elif es_de_ejemplo:
        print("asegurar_cuenta_admin: la contraseña configurada es la de ejemplo; no se pisa la de la cuenta existente.")
    else:
        security_manager.reset_password(usuario.id, password)
        alineada = True
        if rol not in usuario.roles:
            usuario.roles = [*usuario.roles, rol]
        print("asegurar_cuenta_admin: cuenta administradora existente, contraseña alineada con el entorno.")

    db.session.commit()
    if alineada and security_manager.auth_user_db(username, password) is None:
        raise ErrorPropio("la cuenta administradora no inicia sesión con la contraseña configurada")
except SystemExit:
    raise
except ErrorPropio as exc:
    print(f"ERROR asegurar_cuenta_admin: {exc}")
    sys.exit(1)
except BaseException as exc:
    print(f"ERROR asegurar_cuenta_admin: {type(exc).__name__}")
    sys.exit(1)
