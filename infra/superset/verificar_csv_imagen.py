"""Verifica, DENTRO de la imagen real apache/superset:6.1.0, el CSV exportado (MSF-761).

Ejecuta el exportador real de Superset (`superset.utils.csv.df_to_escaped_csv`, el que usan la descarga de gráficos y SQL Lab)
con el `CSV_EXPORT` de `superset_config.py` y pasa el resultado por el `after_request` real de la configuración, sobre una
respuesta Flask `text/csv`. Comprueba: (a) los bytes `EF BB BF` iniciales, (b) el escape de fórmulas (`=`, `+`, `-`, `@`), (c) el
separador `;` y la coma decimal, (d) tildes y ñ intactas. Levanta la app de Superset (create_app, con SQLite de metadatos) pero no sirve tráfico real: el clic de «Download» en el
navegador sigue siendo el paso 3/4 manual de `docs/operar-superset.md`. Se corre con `pnpm superset:verificar-csv-imagen`.
"""
import importlib.util
import os
import sys
import tempfile
from decimal import Decimal

from flask import Response
import pandas as pd

# La app REAL de Superset (create_app) con la configuración del repo: así FLASK_APP_MUTATOR corre
# donde corre en producción (un import tardío de charts.data.api desde un Flask pelado rompe).
# Solo se cambia la base de metadatos por un SQLite temporal (la imagen oficial no trae psycopg2).
tmp = tempfile.mkdtemp()
with open(os.path.join(tmp, "superset_config.py"), "w") as f:
    f.write("exec(open('/app/pythonpath/superset_config.py').read())\n")
    f.write(f"SQLALCHEMY_DATABASE_URI = 'sqlite:///{tmp}/meta.db'\n")
os.environ["SUPERSET_CONFIG_PATH"] = os.path.join(tmp, "superset_config.py")
from superset.app import create_app  # noqa: E402

app = create_app()

from superset.utils import csv as csv_superset  # noqa: E402

spec = importlib.util.spec_from_file_location("superset_config_repo", "/app/pythonpath/superset_config.py")
config = importlib.util.module_from_spec(spec)
spec.loader.exec_module(config)

df = pd.DataFrame(
    {
        "cliente": ["=1+1", "+SUM(A1)", "-2+3", "@cmd", "Ñandú Pérez", "normal"],
        "total": [1.5, 2.25, 3, 4, 5, 6],
        # NUMERIC de Postgres llega como Decimal (MSF-761): debe salir con coma.
        # Columna con un Decimal no convertible (1E+30): queda como estaba, sin `inf` ni pérdida de datos.
        "grande": [Decimal("1E+30")] * 6,
        "monto": [Decimal("1234.5"), Decimal("6098.40"), Decimal("-5.00"), None, Decimal("0.5"), Decimal("7")],
    }
)
exportado = csv_superset.df_to_escaped_csv(df, index=False, **config.CSV_EXPORT)


@app.route("/csv-verificacion")
def descargar():
    return Response(exportado, mimetype="text/csv")


from superset import config as base  # noqa: E402  (defaults de la imagen: tope real de filas)
from superset.charts.data.api import ChartDataRestApi  # noqa: E402

errores = []
if not config.CSV_STREAMING_ROW_THRESHOLD > max(config.SQL_MAX_ROW, config.TABLE_VIZ_MAX_ROW_SERVER, base.ROW_LIMIT):
    errores.append("CSV_STREAMING_ROW_THRESHOLD no supera los topes de filas (SQL_MAX_ROW, TABLE_VIZ_MAX_ROW_SERVER, ROW_LIMIT)")
if config.TABLE_VIZ_MAX_ROW_SERVER != config.SQL_MAX_ROW:
    errores.append("TABLE_VIZ_MAX_ROW_SERVER debe igualar SQL_MAX_ROW (paginación en servidor sube el tope si no)")
if ChartDataRestApi()._should_use_streaming({"query_context": None}, {"row_limit": 10**12}) is not False:
    errores.append("ChartDataRestApi._should_use_streaming no quedó desactivado: row_limit alto entra al streaming sin escape")
# GET: el CSRF de Flask-WTF corta antes los POST sin token; el before_request de MSF-761 corre antes que el 405.
if app.test_client().get("/api/v1/sqllab/export_streaming/").status_code != 403:
    errores.append("/api/v1/sqllab/export_streaming/ no responde 403")

cuerpo = app.test_client().get("/csv-verificacion").data
if cuerpo[:3] != b"\xef\xbb\xbf":
    errores.append(f"el CSV no empieza con EF BB BF: {cuerpo[:3].hex(' ')}")
if cuerpo[3:6] == b"\xef\xbb\xbf":
    errores.append("el BOM está duplicado")
filas = cuerpo[3:].decode("utf-8").splitlines()
esperadas = {
    "cabecera": (filas[0], "cliente;total;grande;monto"),
    "=1+1": (filas[1], "'=1+1;1,5;1E+30;1234,5"),
    "+SUM": (filas[2], "'+SUM(A1);2,25;1E+30;6098,4"),
    "-2+3": (filas[3], "'-2+3;3,0;1E+30;-5,0"),
    "@cmd": (filas[4], "'@cmd;4,0;1E+30;"),
    "tildes": (filas[5], "Ñandú Pérez;5,0;1E+30;0,5"),
    "normal": (filas[6], "normal;6,0;1E+30;7,0"),
}
for nombre, (real, esperada) in esperadas.items():
    if real != esperada:
        errores.append(f"{nombre}: esperaba {esperada!r} y salió {real!r}")
print("bytes iniciales:", cuerpo[:3].hex(" "))
print("\n".join(filas))
if errores:
    print("FALLA:", *errores, sep="\n  ")
    sys.exit(1)
print("OK: BOM, escape de fórmulas, separador y decimal verificados sobre la imagen de Superset")
