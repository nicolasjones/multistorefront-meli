"""Pruebas de superset_config.py y del permiso de descarga (FR-007/FR-008).

Corre sin Superset instalado: se simula `superset.config` y las variables de
entorno que el archivo exige. Ejecutar: `pnpm test:superset:config`.
"""
import ast
import importlib.util
import os
import sys
import types
import unittest
from pathlib import Path

AQUI = Path(__file__).resolve().parent


def cargar_config():
    superset = types.ModuleType("superset")
    base = types.ModuleType("superset.config")
    base.WTF_CSRF_EXEMPT_LIST = ["superset.charts.data.api.data"]
    superset.config = base
    entorno = {
        "SUPERSET_SECRET_KEY": "x",
        "SUPERSET_DB_PASSWORD": "x",
        "SUPERSET_GUEST_TOKEN_JWT_SECRET": "x",
    }
    previo = dict(os.environ)
    os.environ.update(entorno)
    sys.modules["superset"], sys.modules["superset.config"] = superset, base
    try:
        spec = importlib.util.spec_from_file_location(
            "superset_config_bajo_prueba", AQUI / "superset_config.py"
        )
        modulo = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(modulo)
        return modulo
    finally:
        os.environ.clear()
        os.environ.update(previo)
        sys.modules.pop("superset", None)
        sys.modules.pop("superset.config", None)


class ConfiguracionGuestToken(unittest.TestCase):
    def test_el_guest_token_vence_en_un_plazo_explicito_y_corto(self):
        # MSF-678: el vencimiento es explícito; el front pide un token nuevo en cada renovación.
        exp = cargar_config().GUEST_TOKEN_JWT_EXP_SECONDS
        self.assertIsInstance(exp, int)
        self.assertGreaterEqual(exp, 60)
        self.assertLessEqual(exp, 3600)


class ConfiguracionCsv(unittest.TestCase):
    def test_csv_export_formato_excel_es(self):
        csv = cargar_config().CSV_EXPORT
        self.assertEqual(csv["sep"], ";")
        self.assertEqual(csv["decimal"], ",")

    def test_bom_se_antepone_a_la_respuesta_csv_real(self):
        # pandas ignora "encoding" cuando to_csv no tiene ruta (caso de Superset),
        # así que el BOM sale de un after_request: se ejercita con una Response real.
        try:
            from flask import Flask
        except ImportError:
            self.skipTest("flask no instalado")
        modulo = cargar_config()
        self.assertNotIn("encoding", modulo.CSV_EXPORT)
        modulo._parchear_exportador_csv = lambda: None  # el parche del exportador se prueba aparte
        modulo._parchear_streaming_csv = lambda: None  # y el del streaming también
        app = Flask(__name__)
        modulo.FLASK_APP_MUTATOR(app)

        @app.route("/csv")
        def _csv():
            return app.response_class("Cotización;María\n", mimetype="text/csv")

        @app.route("/json")
        def _json():
            return app.response_class("{}", mimetype="application/json")

        c = app.test_client()
        self.assertEqual(c.get("/csv").data[:3], b"\xef\xbb\xbf")
        self.assertEqual(c.get("/csv").data[3:].decode("utf-8"), "Cotización;María\n")
        self.assertEqual(c.get("/json").data, b"{}")

    def test_mutador_no_registra_el_after_request_del_bom_dos_veces(self):
        # Hallazgo bajo de #1264: si FLASK_APP_MUTATOR corre dos veces sobre la misma app, el hook se registra una sola vez.
        modulo = cargar_config()
        modulo._parchear_exportador_csv = lambda: None
        modulo._parchear_streaming_csv = lambda: None
        modulo._bloquear_export_streaming = lambda app: None

        class App:
            def __init__(s): s.hooks = []
            def after_request(s, f): s.hooks.append(f)

        app = App()
        modulo.FLASK_APP_MUTATOR(app)
        modulo.FLASK_APP_MUTATOR(app)
        self.assertEqual(app.hooks, [modulo._anteponer_bom_csv])
        otra = App()  # otra app sí lo recibe
        modulo.FLASK_APP_MUTATOR(otra)
        self.assertEqual(otra.hooks, [modulo._anteponer_bom_csv])

    def test_bom_idempotente_y_solo_csv(self):
        modulo = cargar_config()

        class R:
            mimetype, direct_passthrough, status_code = "text/csv", False, 200
            def __init__(s, d): s.d = d
            def get_data(s): return s.d
            def set_data(s, d): s.d = d

        r = modulo._anteponer_bom_csv(R(b"a;b"))
        self.assertEqual(r.d, b"\xef\xbb\xbfa;b")
        self.assertEqual(modulo._anteponer_bom_csv(r).d, b"\xef\xbb\xbfa;b")

    def test_bom_no_toca_lo_que_no_es_csv_200_en_memoria(self):
        # MSF-761: cada condición del hook se muta por separado (mimetype, passthrough, status).
        modulo = cargar_config()

        def respuesta(mimetype="text/csv", passthrough=False, status=200, datos=b"a;b"):
            class R:
                def __init__(s):
                    s.mimetype, s.direct_passthrough, s.status_code, s.d = mimetype, passthrough, status, datos
                def get_data(s): return s.d
                def set_data(s, d): s.d = d
            return R()

        for kwargs in (
            {"mimetype": "application/json"},
            {"mimetype": "text/plain"},
            {"passthrough": True},
            {"status": 500},
            {"status": 304},
            {"status": 199},
        ):
            r = modulo._anteponer_bom_csv(respuesta(**kwargs))
            self.assertEqual(r.d, b"a;b", kwargs)
        # Frontera del BOM: los dos primeros bytes de un BOM no cuentan como BOM y se antepone el completo.
        r = modulo._anteponer_bom_csv(respuesta(datos=b"\xef\xbbx"))
        self.assertEqual(r.d, b"\xef\xbb\xbf\xef\xbbx")
        # Un CSV vacío 200 también lleva BOM (Excel abre bien el archivo vacío) y no se duplica.
        r = modulo._anteponer_bom_csv(respuesta(datos=b""))
        self.assertEqual(r.d, b"\xef\xbb\xbf")

    def test_ningun_consumidor_del_repo_parsea_csv_de_superset(self):
        # CSV_EXPORT es global (cambia Ventas y Rentabilidad): si algún código
        # versionado leyera CSV bajados de Superset esperando "," y ".", se
        # rompería. Hoy ninguno lo hace; esta prueba avisa si aparece uno.
        raiz = AQUI.parent.parent
        for base in ("workers", "infra/kestra", "apps/web/src"):
            for f in (raiz / base).rglob("*"):
                if not f.is_file() or f.suffix not in (".ts", ".tsx", ".py", ".yml", ".yaml", ".mjs"):
                    continue
                if "node_modules" in f.parts or ".test." in f.name:
                    continue
                t = f.read_text(errors="ignore").lower()
                self.assertFalse(
                    "chart/data" in t and "csv" in t,
                    f"{f} parece consumir CSV de Superset; revisar CSV_EXPORT",
                )

    def test_guest_conserva_permiso_de_descarga(self):
        # configurar_embebido.py corre dentro de `superset shell`, no se importa:
        # se lee su lista PERMISOS_GUEST del árbol sintáctico.
        arbol = ast.parse((AQUI / "configurar_embebido.py").read_text())
        permisos = next(
            ast.literal_eval(n.value)
            for n in arbol.body
            if isinstance(n, ast.Assign)
            and any(getattr(t, "id", None) == "PERMISOS_GUEST" for t in n.targets)
        )
        self.assertIn(("can_csv", "Superset"), permisos)
        # Sin "View query": la descarga no abre otro camino a las consultas.
        self.assertNotIn(("can_view_query", "Dashboard"), permisos)


class SupersetCsvFalso:
    """Instala un superset.utils.csv de mentira (to_csv puro) para probar el parche sin Superset."""

    def __enter__(self):
        self.previos = {k: sys.modules.get(k) for k in ("superset", "superset.utils", "superset.utils.csv")}
        sup, utils, csv = (types.ModuleType(n) for n in ("superset", "superset.utils", "superset.utils.csv"))
        csv.df_to_escaped_csv = lambda df, **kw: df.to_csv(escapechar="\\", **kw)
        csv.original = csv.df_to_escaped_csv
        sup.utils, utils.csv = utils, csv
        sys.modules.update({"superset": sup, "superset.utils": utils, "superset.utils.csv": csv})
        return csv

    def __exit__(self, *a):
        for k, v in self.previos.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v


class ExportadorCsvDecimal(unittest.TestCase):
    """MSF-761: las columnas NUMERIC (Decimal) deben salir con coma decimal."""

    def setUp(self):
        try:
            import pandas as pd
        except ImportError:
            self.skipTest("pandas no instalado (corre en verificar_csv_imagen.py)")
        self.pd = pd
        self.modulo = cargar_config()

    def exportar(self, df):
        with SupersetCsvFalso() as csv:
            self.modulo._parchear_exportador_csv()
            return csv.df_to_escaped_csv(df, index=False, **self.modulo.CSV_EXPORT)

    def test_decimal_sale_con_coma_y_sin_ceros_finales(self):
        from decimal import Decimal as D
        df = self.pd.DataFrame({"t": list("abcde"), "n": [D("1234.5"), D("6098.40"), D("-5.00"), None, D("NaN")]})
        self.assertEqual(self.exportar(df).splitlines(), ["t;n", "a;1234,5", "b;6098,4", "c;-5,0", "d;", "e;"])

    def test_negativo_no_se_rompe_con_apostrofo(self):
        from decimal import Decimal as D
        self.assertEqual(self.exportar(self.pd.DataFrame({"n": [D("-0.5")]})).splitlines()[1], "-0,5")

    def test_columna_de_texto_y_float_intactas(self):
        df = self.pd.DataFrame({"t": ["a.b", "1.5"], "f": [1.5, 2.0], "i": [1, 2]})
        self.assertEqual(self.exportar(df).splitlines(), ["t;f;i", "a.b;1,5;1", "1.5;2,0;2"])

    def test_columna_mixta_no_se_toca(self):
        from decimal import Decimal as D
        df = self.pd.DataFrame({"m": [D("1.5"), "x"]})
        self.assertEqual(self.exportar(df).splitlines(), ["m", "1.5", "x"])

    def test_no_muta_el_dataframe_original(self):
        from decimal import Decimal as D
        df = self.pd.DataFrame({"n": [D("1.5")]})
        self.exportar(df)
        self.assertIsInstance(df["n"].iloc[0], D)

    def test_parche_idempotente(self):
        with SupersetCsvFalso() as csv:
            self.modulo._parchear_exportador_csv()
            primero = csv.df_to_escaped_csv
            self.modulo._parchear_exportador_csv()
            self.assertIs(csv.df_to_escaped_csv, primero)

    def test_degrada_con_log_de_error_si_superset_no_se_puede_parchear(self):
        # Decisión delegada (MSF-761): no abortar el arranque; log ERROR con «MSF-761» y el exportador queda intacto.
        previos = {k: sys.modules.get(k) for k in ("superset", "superset.utils", "superset.utils.csv")}
        sys.modules.update({"superset.utils.csv": None})  # None en sys.modules fuerza ImportError
        try:
            with self.assertLogs(self.modulo._LOG, level="ERROR") as logs:
                self.modulo._parchear_exportador_csv()  # no lanza
            self.assertIn("MSF-761", logs.output[0])
        finally:
            for k, v in previos.items():
                if v is None:
                    sys.modules.pop(k, None)
                else:
                    sys.modules[k] = v

    def test_degrada_ante_cualquier_excepcion_no_solo_import(self):
        with SupersetCsvFalso() as csv:
            del csv.df_to_escaped_csv  # AttributeError al leer el original
            with self.assertLogs(self.modulo._LOG, level="ERROR"):
                self.modulo._parchear_exportador_csv()

    def test_si_la_conversion_falla_exporta_el_original_con_log(self):
        from decimal import Decimal as D
        df = self.pd.DataFrame({"t": ["a"], "n": [D("1.5")]})
        self.modulo._decimales_a_float = lambda d: (_ for _ in ()).throw(ValueError("rara"))
        with self.assertLogs(self.modulo._LOG, level="ERROR") as logs:
            salida = self.exportar(df)
        self.assertIn("MSF-761", logs.output[0])
        self.assertEqual(salida.splitlines(), ["t;n", "a;1.5"])

    def test_decimales_no_finitos_o_fuera_de_rango_dejan_la_columna_como_estaba(self):
        from decimal import Decimal as D
        for valor in ("Infinity", "-Infinity", "sNaN", "1E+400", "1E+30", "1E+15", "0.00001"):
            df = self.pd.DataFrame({"t": ["a", "b"], "n": [D("1.5"), D(valor)]})
            esperado = ["t;n", "a;1.5", "b;" + str(D(valor))]
            self.assertEqual(self.exportar(df).splitlines(), esperado, valor)
        # En el borde interior sí se convierte; el cero, el NaN silencioso y el nulo no impiden convertir.
        df = self.pd.DataFrame({"t": list("abcde"), "n": [D("999999999999999.5"), D("0.0001"), D("0.000"), D("NaN"), None]})
        self.assertEqual(
            self.exportar(df).splitlines(),
            ["t;n", "a;999999999999999,5", "b;0,0001", "c;0,0", "d;", "e;"],
        )

    def test_columna_mixta_con_decimal_finito_no_finito_y_texto_no_se_toca(self):
        from decimal import Decimal as D
        df = self.pd.DataFrame({"m": [D("1.5"), D("Infinity"), "x"]})
        self.assertEqual(self.exportar(df).splitlines(), ["m", "1.5", "Infinity", "x"])

    def test_nombres_de_columna_duplicados(self):
        from decimal import Decimal as D
        df = self.pd.DataFrame([[D("1.5"), D("2.50")]], columns=["x", "x"])
        self.assertEqual(self.exportar(df).splitlines(), ["x;x", "1,5;2,5"])
        self.assertIsInstance(df.iloc[0, 0], D)

    def test_topes_de_filas_y_umbral_de_streaming(self):
        m = self.modulo
        self.assertEqual(m.TABLE_VIZ_MAX_ROW_SERVER, m.SQL_MAX_ROW)  # paginación en servidor no sube el tope
        self.assertGreaterEqual(m.CSV_STREAMING_ROW_THRESHOLD, 10**9)  # defensa en profundidad



class StreamingCsvBloqueado(unittest.TestCase):
    """MSF-761: el streaming de CSV (sin escape de fórmulas) no debe ser alcanzable."""

    def setUp(self):
        try:
            import flask
        except ImportError:
            self.skipTest("flask no instalado")
        self.flask = flask
        self.modulo = cargar_config()
        self.previos = {k: sys.modules.get(k) for k in ("superset", "superset.charts", "superset.charts.data", "superset.charts.data.api")}
        api = types.ModuleType("superset.charts.data.api")

        class ChartDataRestApi:
            def _should_use_streaming(self, result, form_data=None):
                return form_data["row_limit"] >= 100000

        api.ChartDataRestApi = ChartDataRestApi
        self.api = api
        for nombre in ("superset", "superset.charts", "superset.charts.data"):
            sys.modules[nombre] = types.ModuleType(nombre)
        sys.modules["superset.charts.data.api"] = api

    def tearDown(self):
        for k, v in self.previos.items():
            if v is None:
                sys.modules.pop(k, None)
            else:
                sys.modules[k] = v

    def test_should_use_streaming_devuelve_siempre_false_e_idempotente(self):
        cls = self.api.ChartDataRestApi
        self.assertTrue(cls()._should_use_streaming({}, {"row_limit": 10**12}))  # el original sí lo activa
        self.modulo._parchear_streaming_csv()
        primero = cls._should_use_streaming
        self.assertFalse(cls()._should_use_streaming({}, {"row_limit": 10**12}))
        self.assertFalse(cls()._should_use_streaming({}, None))
        self.modulo._parchear_streaming_csv()
        self.assertIs(cls._should_use_streaming, primero)

    def test_before_request_responde_403_solo_a_export_streaming(self):
        app = self.flask.Flask(__name__)

        @app.route("/api/v1/sqllab/export_streaming/", methods=["POST", "GET"])
        def _stream():
            return "csv sin escape"

        @app.route("/api/v1/sqllab/export/<cid>/")
        def _export(cid):
            return "ok"

        self.modulo._bloquear_export_streaming(app)
        self.modulo._bloquear_export_streaming(app)  # idempotente: un solo hook
        self.assertEqual(len(app.before_request_funcs[None]), 1)
        c = app.test_client()
        for url in ("/api/v1/sqllab/export_streaming/", "/api/v1/sqllab/export_streaming"):
            r = c.post(url, json={"client_id": "x"})
            self.assertEqual(r.status_code, 403, url)
            self.assertIn("MSF-761", r.get_json()["message"])
        self.assertEqual(c.get("/api/v1/sqllab/export_streaming/").status_code, 403)
        self.assertEqual(c.get("/api/v1/sqllab/export/abc/").data, b"ok")

    def test_degrada_con_log_si_no_se_puede_parchear_el_streaming(self):
        sys.modules["superset.charts.data.api"] = None  # fuerza ImportError
        with self.assertLogs(self.modulo._LOG, level="ERROR") as logs:
            self.modulo._parchear_streaming_csv()
        self.assertIn("MSF-761", logs.output[0])

    def test_el_mutator_aplica_ambos(self):
        self.modulo._parchear_exportador_csv = lambda: None
        app = self.flask.Flask(__name__)
        self.modulo.FLASK_APP_MUTATOR(app)
        self.assertFalse(self.api.ChartDataRestApi()._should_use_streaming({}, {"row_limit": 10**12}))
        self.assertEqual(app.test_client().post("/api/v1/sqllab/export_streaming/").status_code, 403)


if __name__ == "__main__":
    unittest.main()
