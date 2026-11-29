"""Pruebas de asegurar_cuenta_admin.py y de la rama «cuenta existente» de crear_cuenta_servicio_guest_token.py (MSF-713).

Corre sin Superset: se simulan `superset.security_manager` y `superset.extensions.db`. Ejecutar: `pnpm test:superset:config`.
"""
import os
import runpy
import sys
import types
import unittest
from pathlib import Path

AQUI = Path(__file__).resolve().parent


class Usuario:
    def __init__(self, id_, roles):
        self.id, self.roles = id_, roles


class Rol:
    def __init__(self, nombre):
        self.nombre, self.permissions = nombre, []

    def __repr__(self):
        return f"Rol({self.nombre})"


class SecurityManagerFalso:
    def __init__(self, usuario=None, crea=True, admin=True):
        self.usuario, self.crea = usuario, crea
        self.roles = {"Admin": Rol("Admin")} if admin else {}
        self.llamadas = []

    def find_role(self, nombre):
        return self.roles.get(nombre)

    def add_role(self, nombre):
        self.roles[nombre] = Rol(nombre)
        return self.roles[nombre]

    def find_permission_view_menu(self, *_):
        return None

    def add_permission_view_menu(self, *_):
        return object()

    def add_permission_role(self, *_):
        pass

    def find_user(self, username=None):
        return self.usuario

    def add_user(self, **kwargs):
        self.llamadas.append(("add_user", kwargs))
        return self.crea

    def reset_password(self, userid, password):
        self.llamadas.append(("reset_password", userid, password))


def correr(script, sm, entorno):
    commits = []
    superset = types.ModuleType("superset")
    superset.security_manager = sm
    extensions = types.ModuleType("superset.extensions")
    extensions.db = types.SimpleNamespace(session=types.SimpleNamespace(commit=lambda: commits.append(1)))
    previo_env = dict(os.environ)
    previos = {k: sys.modules.get(k) for k in ("superset", "superset.extensions")}
    os.environ.update(entorno)
    sys.modules["superset"], sys.modules["superset.extensions"] = superset, extensions
    try:
        runpy.run_path(str(AQUI / script))
    finally:
        os.environ.clear()
        os.environ.update(previo_env)
        for k, v in previos.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v
    return commits


ENTORNO_ADMIN = {"SUPERSET_ADMIN_USERNAME": "admin", "SUPERSET_ADMIN_PASSWORD": "nueva-clave"}
ENTORNO_GUEST = {"SUPERSET_GUEST_TOKEN_USERNAME": "guest-token-service", "SUPERSET_GUEST_TOKEN_PASSWORD": "nueva-clave"}


class AseguraCuentaAdmin(unittest.TestCase):
    def test_crea_la_cuenta_si_no_existe(self):
        sm = SecurityManagerFalso()
        commits = correr("asegurar_cuenta_admin.py", sm, ENTORNO_ADMIN)
        self.assertEqual(sm.llamadas[0][0], "add_user")
        self.assertEqual(sm.llamadas[0][1]["password"], "nueva-clave")
        self.assertEqual(commits, [1])

    def test_si_existe_alinea_la_contrasena_para_que_la_rotacion_tenga_efecto(self):
        sm = SecurityManagerFalso(usuario=Usuario(7, []))
        correr("asegurar_cuenta_admin.py", sm, ENTORNO_ADMIN)
        self.assertEqual(sm.llamadas, [("reset_password", 7, "nueva-clave")])
        self.assertEqual(sm.usuario.roles, [sm.roles["Admin"]])

    def test_una_falla_real_al_crear_corta_en_vez_de_enmascararse(self):
        sm = SecurityManagerFalso(crea=False)
        with self.assertRaises(SystemExit) as ctx:
            correr("asegurar_cuenta_admin.py", sm, ENTORNO_ADMIN)
        self.assertEqual(ctx.exception.code, 1)

    def test_sin_rol_admin_corta(self):
        with self.assertRaises(SystemExit):
            correr("asegurar_cuenta_admin.py", SecurityManagerFalso(admin=False), ENTORNO_ADMIN)


class CuentaDeServicioDeGuestToken(unittest.TestCase):
    def test_si_existe_alinea_la_contrasena(self):
        sm = SecurityManagerFalso(usuario=Usuario(9, []))
        correr("crear_cuenta_servicio_guest_token.py", sm, ENTORNO_GUEST)
        self.assertIn(("reset_password", 9, "nueva-clave"), sm.llamadas)

    def test_si_no_existe_la_crea(self):
        sm = SecurityManagerFalso()
        correr("crear_cuenta_servicio_guest_token.py", sm, ENTORNO_GUEST)
        self.assertEqual(sm.llamadas[0][0], "add_user")


if __name__ == "__main__":
    unittest.main()
