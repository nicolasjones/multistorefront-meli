"""Pruebas de asegurar_cuenta_admin.py y de la rama «cuenta existente» de crear_cuenta_servicio_guest_token.py (MSF-713).

Corre sin Superset: se simulan `superset.security_manager` y `superset.extensions.db`. Ejecutar: `pnpm test:superset:config`.
"""
import contextlib
import io
import os
import runpy
import sys
import types
import unittest
from pathlib import Path

AQUI = Path(__file__).resolve().parent


class Usuario:
    def __init__(self, id_, roles, nombre=("Local", "Admin")):
        self.id, self.roles = id_, roles
        self.first_name, self.last_name = nombre


class Rol:
    def __init__(self, nombre):
        self.nombre, self.permissions = nombre, []

    def __repr__(self):
        return f"Rol({self.nombre})"


class SecurityManagerFalso:
    def __init__(self, usuario=None, crea=True, admin=True, entra=True):
        self.usuario, self.crea, self.entra = usuario, crea, entra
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

    def auth_user_db(self, username, password):
        self.llamadas.append(("auth_user_db", username))
        return object() if self.entra else None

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


def salida(script, sm, entorno):
    """Corre el script y devuelve (código de salida, texto impreso)."""
    buffer = io.StringIO()
    codigo = 0
    with contextlib.redirect_stdout(buffer):
        try:
            correr(script, sm, entorno)
        except SystemExit as exc:
            codigo = exc.code
    return codigo, buffer.getvalue()


class AseguraCuentaAdmin(unittest.TestCase):
    def test_crea_la_cuenta_y_verifica_el_login(self):
        sm = SecurityManagerFalso()
        commits = correr("asegurar_cuenta_admin.py", sm, ENTORNO_ADMIN)
        self.assertEqual(sm.llamadas[0][0], "add_user")
        self.assertEqual(sm.llamadas[0][1]["password"], "nueva-clave")
        self.assertIn(("auth_user_db", "admin"), sm.llamadas)
        self.assertEqual(commits, [1])

    def test_si_existe_alinea_la_contrasena_para_que_la_rotacion_tenga_efecto(self):
        sm = SecurityManagerFalso(usuario=Usuario(7, []))
        correr("asegurar_cuenta_admin.py", sm, ENTORNO_ADMIN)
        self.assertEqual(sm.llamadas[0], ("reset_password", 7, "nueva-clave"))
        self.assertEqual(sm.usuario.roles, [sm.roles["Admin"]])

    def test_una_falla_al_crear_corta(self):
        codigo, _ = salida("asegurar_cuenta_admin.py", SecurityManagerFalso(crea=False), ENTORNO_ADMIN)
        self.assertEqual(codigo, 1)

    def test_sin_rol_admin_corta(self):
        codigo, _ = salida("asegurar_cuenta_admin.py", SecurityManagerFalso(admin=False), ENTORNO_ADMIN)
        self.assertEqual(codigo, 1)

    def test_variable_faltante_corta_con_codigo_1_aunque_superset_shell_saldria_con_0(self):
        codigo, texto = salida("asegurar_cuenta_admin.py", SecurityManagerFalso(), {"SUPERSET_ADMIN_PASSWORD": "x"})
        self.assertEqual(codigo, 1)
        self.assertNotIn("Traceback", texto)

    def test_una_excepcion_ajena_corta_y_solo_imprime_su_tipo_sin_la_contrasena(self):
        class Roto(SecurityManagerFalso):
            def reset_password(self, *_):
                raise RuntimeError("detalle con nueva-clave dentro")

        codigo, texto = salida("asegurar_cuenta_admin.py", Roto(usuario=Usuario(7, [])), ENTORNO_ADMIN)
        self.assertEqual(codigo, 1)
        self.assertIn("RuntimeError", texto)
        self.assertNotIn("nueva-clave", texto)

    def test_si_el_login_de_verificacion_falla_corta(self):
        codigo, _ = salida("asegurar_cuenta_admin.py", SecurityManagerFalso(entra=False), ENTORNO_ADMIN)
        self.assertEqual(codigo, 1)

    def test_contrasena_vacia_corta(self):
        codigo, _ = salida("asegurar_cuenta_admin.py", SecurityManagerFalso(usuario=Usuario(7, [])), {**ENTORNO_ADMIN, "SUPERSET_ADMIN_PASSWORD": ""})
        self.assertEqual(codigo, 1)

    def test_no_pisa_una_cuenta_existente_con_la_contrasena_de_ejemplo(self):
        for ejemplo in ("change-me-local", "algo-local", "postgres"):
            sm = SecurityManagerFalso(usuario=Usuario(7, []))
            correr("asegurar_cuenta_admin.py", sm, {**ENTORNO_ADMIN, "SUPERSET_ADMIN_PASSWORD": ejemplo})
            self.assertEqual([c for c in sm.llamadas if c[0] == "reset_password"], [], ejemplo)

    def test_si_no_existe_la_contrasena_de_ejemplo_sirve_para_crear_en_local(self):
        sm = SecurityManagerFalso()
        correr("asegurar_cuenta_admin.py", sm, {**ENTORNO_ADMIN, "SUPERSET_ADMIN_PASSWORD": "change-me-local"})
        self.assertEqual(sm.llamadas[0][0], "add_user")

    def test_no_toca_una_cuenta_ajena_con_el_mismo_nombre(self):
        ajena = Usuario(3, ["Gamma"], nombre=("Ana", "Perez"))
        sm = SecurityManagerFalso(usuario=ajena)
        codigo, _ = salida("asegurar_cuenta_admin.py", sm, ENTORNO_ADMIN)
        self.assertEqual(codigo, 1)
        self.assertEqual(ajena.roles, ["Gamma"])
        self.assertEqual([c for c in sm.llamadas if c[0] == "reset_password"], [])


class CuentaDeServicioDeGuestToken(unittest.TestCase):
    def test_si_existe_alinea_la_contrasena(self):
        sm = SecurityManagerFalso(usuario=Usuario(9, [], nombre=("Guest Token", "Service")))
        correr("crear_cuenta_servicio_guest_token.py", sm, ENTORNO_GUEST)
        self.assertIn(("reset_password", 9, "nueva-clave"), sm.llamadas)
        self.assertIn(("auth_user_db", "guest-token-service"), sm.llamadas)

    def test_si_no_existe_la_crea_y_comprueba_el_retorno(self):
        sm = SecurityManagerFalso()
        correr("crear_cuenta_servicio_guest_token.py", sm, ENTORNO_GUEST)
        self.assertEqual(sm.llamadas[0][0], "add_user")
        codigo, _ = salida("crear_cuenta_servicio_guest_token.py", SecurityManagerFalso(crea=False), ENTORNO_GUEST)
        self.assertEqual(codigo, 1)

    def test_no_toca_una_cuenta_ajena_con_el_mismo_nombre(self):
        ajena = Usuario(3, ["Gamma"], nombre=("Ana", "Perez"))
        sm = SecurityManagerFalso(usuario=ajena)
        codigo, _ = salida("crear_cuenta_servicio_guest_token.py", sm, ENTORNO_GUEST)
        self.assertEqual(codigo, 1)
        self.assertEqual(ajena.roles, ["Gamma"])
        self.assertEqual([c for c in sm.llamadas if c[0] == "reset_password"], [])

    def test_variable_faltante_corta(self):
        codigo, _ = salida("crear_cuenta_servicio_guest_token.py", SecurityManagerFalso(), {})
        self.assertEqual(codigo, 1)

    def test_login_de_verificacion_fallido_corta(self):
        codigo, _ = salida("crear_cuenta_servicio_guest_token.py", SecurityManagerFalso(entra=False), ENTORNO_GUEST)
        self.assertEqual(codigo, 1)

    def test_no_pisa_con_la_contrasena_de_ejemplo(self):
        sm = SecurityManagerFalso(usuario=Usuario(9, [], nombre=("Guest Token", "Service")))
        correr("crear_cuenta_servicio_guest_token.py", sm, {**ENTORNO_GUEST, "SUPERSET_GUEST_TOKEN_PASSWORD": "change-me-local"})
        self.assertEqual([c for c in sm.llamadas if c[0] == "reset_password"], [])


if __name__ == "__main__":
    unittest.main()
