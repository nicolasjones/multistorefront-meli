"""Verifica, DENTRO de la imagen real apache/superset:6.1.0, el CSV exportado (MSF-761).

Ejecuta el exportador real de Superset (`superset.utils.csv.df_to_escaped_csv`, el que usan la descarga de gráficos y SQL Lab)
con el `CSV_EXPORT` de `superset_config.py` y pasa el resultado por el `after_request` real de la configuración, sobre una
respuesta Flask `text/csv`. Comprueba: (a) los bytes `EF BB BF` iniciales, (b) el escape de fórmulas (`=`, `+`, `-`, `@`), (c) el
separador `;` y la coma decimal, (d) tildes y ñ intactas. No levanta Superset completo ni su base: el clic de «Download» en el
navegador sigue siendo el paso 3/4 manual de `docs/operar-superset.md`. Se corre con `pnpm superset:verificar-csv-imagen`.
"""
import importlib.util
import sys

from flask import Flask, Response
from decimal import Decimal
import pandas as pd

from superset.utils import csv as csv_superset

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
app = Flask("verificar-csv")
config.FLASK_APP_MUTATOR(app)  # parchea df_to_escaped_csv (Decimal -> float) y registra el BOM
exportado = csv_superset.df_to_escaped_csv(df, index=False, **config.CSV_EXPORT)


@app.route("/csv")
def descargar():
    return Response(exportado, mimetype="text/csv")


cuerpo = app.test_client().get("/csv").data
errores = []
from superset import config as base  # defaults de la imagen: tope real de filas por consulta

if not config.CSV_STREAMING_ROW_THRESHOLD > max(base.SQL_MAX_ROW, base.ROW_LIMIT):
    errores.append("CSV_STREAMING_ROW_THRESHOLD no supera SQL_MAX_ROW/ROW_LIMIT: el streaming sin escape se podría usar")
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
