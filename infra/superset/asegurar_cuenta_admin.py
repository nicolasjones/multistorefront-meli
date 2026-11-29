# Crea o ALINEA la cuenta administradora interactiva de Superset con SUPERSET_ADMIN_* (MSF-713). Se corre con `superset shell`
# (mismo mecanismo que crear_cuenta_servicio_guest_token.py), después de `superset init`.
#
# Antes el compose hacía `superset fab create-admin ... || true`: no actualizaba una cuenta existente (rotar SUPERSET_ADMIN_PASSWORD
# en el secret no cambiaba la clave real) y el `|| true` enmascaraba también las fallas de verdad. Acá:
#   - la cuenta NO existe: se crea con el rol Admin; si Superset no la puede crear, se aborta (exit 1) y el deploy se corta;
#   - la cuenta ya existe: se le pone la contraseña del entorno (`reset_password`) y se asegura el rol Admin. Es idempotente.
import os
import sys

from superset import security_manager
from superset.extensions import db

username = os.environ["SUPERSET_ADMIN_USERNAME"]
password = os.environ["SUPERSET_ADMIN_PASSWORD"]
email = os.environ.get("SUPERSET_ADMIN_EMAIL", "admin@local.test")

rol = security_manager.find_role("Admin")
if rol is None:
    print("ERROR asegurar_cuenta_admin: el rol Admin no existe (¿corrió `superset init`?).")
    sys.exit(1)

usuario = security_manager.find_user(username=username)
if usuario is None:
    creado = security_manager.add_user(
        username=username,
        first_name="Local",
        last_name="Admin",
        email=email,
        role=rol,
        password=password,
    )
    if not creado:
        print("ERROR asegurar_cuenta_admin: Superset no pudo crear la cuenta administradora.")
        sys.exit(1)
    print("asegurar_cuenta_admin: cuenta administradora creada.")
else:
    security_manager.reset_password(usuario.id, password)
    if rol not in usuario.roles:
        usuario.roles = [*usuario.roles, rol]
    print("asegurar_cuenta_admin: cuenta administradora existente, contraseña alineada con el entorno.")

db.session.commit()
