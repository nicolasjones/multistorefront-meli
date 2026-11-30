import decimal
import logging
import os

from superset.config import WTF_CSRF_EXEMPT_LIST as _WTF_CSRF_EXEMPT_LIST_BASE

SECRET_KEY = os.environ["SUPERSET_SECRET_KEY"]
SQLALCHEMY_DATABASE_URI = (
    "postgresql+psycopg2://superset:"
    f"{os.environ['SUPERSET_DB_PASSWORD']}@superset-postgres:5432/superset"
)
REDIS_HOST = "superset-redis"
REDIS_PORT = 6379
WTF_CSRF_ENABLED = True
TALISMAN_ENABLED = False  # TLS is terminated by the VPS reverse proxy.

# La cuenta de servicio de emitir-acceso-reporte (research.md #3) llama a
# /security/guest_token/ server-to-server, solo con el Bearer del login —
# sin cookie de sesión que darle a la protección CSRF (verificado con el
# quickstart de la spec 007, sección 2: sin esto, ese endpoint devuelve 400
# "The CSRF token is missing" incluso mandando X-CSRFToken, porque la
# validación exige la sesión asociada, no solo el token). /security/login
# ya viene exento por Flask-AppBuilder — no hace falta agregarlo acá.
#
# WTF_CSRF_EXEMPT_LIST toma "<módulo>.<nombre de función>" de la vista real
# (lo que csrf.exempt() compara en cada request — ver
# flask_wtf.csrf.CSRFProtect.exempt), no una ruta ni una regex.
#
# IMPORTANTE: se EXTIENDE la lista default de Superset
# (`superset.config.WTF_CSRF_EXEMPT_LIST`), nunca se reemplaza — esa lista
# trae de fábrica `superset.charts.data.api.data` (el POST que arma
# `/api/v1/chart/data`, lo que efectivamente pinta un chart). Sobreescribirla
# sin el `+` de abajo saca esa exención sin querer y el SDK embebido se cae
# con "The CSRF token is missing" al pedir los datos del chart — mismo
# problema estructural que guest_token: los usuarios guest nunca tienen
# sesión, así que cualquier endpoint que llamen necesita estar acá (bug
# real de esta spec, encontrado y corregido en quickstart.md sección 2).
WTF_CSRF_EXEMPT_LIST = _WTF_CSRF_EXEMPT_LIST_BASE + [
    "superset.security.api.guest_token",
]

# Analítica embebida por organización (spec 007). El propio SDK
# (@superset-ui/embedded-sdk) requiere este feature flag para servir un
# dashboard dentro de un iframe ajeno a Superset.
#
# EMBEDDABLE_CHARTS en False por default: su default real de Superset es
# True, y agrupa "Embed code" en el mismo menú que "Copy permalink"/"Share
# by email" de cada chart — un producto derivado que lo necesite lo prende
# a propósito, pero por defecto nadie debería poder generar un embed nuevo
# desde la UI de Superset sin decisión explícita (ver docs/operar-superset.md).
FEATURE_FLAGS = {"EMBEDDED_SUPERSET": True, "EMBEDDABLE_CHARTS": False}

# Firma los guest tokens de embedding (research.md #3/#5 de la spec 007) —
# distinto de SECRET_KEY, para no acoplar la rotación de uno con la del
# otro.
GUEST_TOKEN_JWT_SECRET = os.environ["SUPERSET_GUEST_TOKEN_JWT_SECRET"]

# Vencimiento del guest token (MSF-678). Explícito (no el default implícito de Superset) y corto: el token vive lo mínimo y
# el front (`ReporteEmbebido.tsx`) pide uno NUEVO a `emitir-acceso-reporte` cada vez que el SDK renueva, así cada renovación
# vuelve a validar el acceso de la persona. Configurable por entorno (segundos).
GUEST_TOKEN_JWT_EXP_SECONDS = int(os.environ.get("SUPERSET_GUEST_TOKEN_JWT_EXP_SECONDS", "600"))

# Rol asignado a cualquier guest token. El acceso a LOS DATOS del
# dashboard (qué filas ve, vía `rls`) lo resuelve el propio guest token,
# no este rol — pero el rol SÍ necesita permisos de LECTURA de metadata
# propios, porque el bootstrap del SDK hace varias llamadas de solo
# lectura antes de pintar nada, cada una protegida por el RBAC normal de
# Superset (el bypass de guest token solo cubre el query de datos en sí,
# `chart/data`, no estas). Sin estos permisos el navegador solo muestra
# "Something went wrong with embedded authentication" o "SupersetApiError:
# Forbidden", sin más detalle (encontrado en quickstart.md sección 2,
# T023):
#   - `can_read` sobre `CurrentUserRestApi` (`GET /api/v1/me/roles/`)
#   - `can_read` sobre `Dashboard` (`GET /api/v1/dashboard/<id>`)
# Esto alcanza para que el bootstrap del SDK no falle, pero cada chart
# embebido individual necesita además una segunda capa de permisos para
# que su pedido de datos no dé "Forbidden". Las dos capas las otorga
# configurar_embebido.py en cada `superset-init` (antes se cargaban a mano
# y se perdían con el volumen) — ver docs/operar-superset.md.
GUEST_ROLE_NAME = "Guest"

# Habilita que el navegador de Refine (otro origen) pueda pedir el iframe
# embebido. El dominio real se toma de una variable de entorno, no se
# hardcodea localhost — salvo las dos variantes de loopback de desarrollo
# local (localhost/127.0.0.1), que se agregan siempre además de
# REFINE_ORIGIN: el navegador las trata como orígenes distintos para CORS
# aunque apunten al mismo servidor, y quedarse solo con la que puso
# REFINE_ORIGIN rompía el embedding apenas alguien entraba por la otra
# (encontrado corriendo el quickstart de la spec 007, T023). En producción
# esto no habilita nada real: nadie externo puede pegarle a
# localhost/127.0.0.1 del servidor.
#
# El puerto de esas dos variantes sale de WEB_PORT (spec 015) en vez de
# quedar como literal fijo — si un fork corre Refine en otro puerto y
# olvida setear REFINE_ORIGIN, las variantes de loopback igual apuntan al
# puerto correcto en vez de quedarse en el 3100 del template.
_web_port = os.environ.get("WEB_PORT", "3100")
ENABLE_CORS = True
CORS_OPTIONS = {
    "supports_credentials": True,
    "origins": [
        os.environ.get("REFINE_ORIGIN", f"http://localhost:{_web_port}"),
        f"http://localhost:{_web_port}",
        f"http://127.0.0.1:{_web_port}",
    ],
}

# Idioma de la interfaz de Superset (los tableros embebidos): castellano. Por defecto Superset trae
# `LANGUAGES = {}` (traducciones apagadas) y el iframe del embebido muestra «Filters and controls»,
# «1000 options», etc. en inglés. Con `es` como único idioma habilitado y como predeterminado, el
# selector de idioma de la sesión resuelve a `es` también para el usuario invitado (guest token). Para
# revertir, quitar estas dos claves (la imagen se reconstruye: la config va horneada, ver Dockerfile).
BABEL_DEFAULT_LOCALE = "es"
LANGUAGES = {"es": {"flag": "es", "name": "Español"}}

# Exportación CSV de todo reporte embebido (spec 20270201, FR-008): separador ";"
# y coma decimal, para que el archivo abra bien en Excel en español. Superset
# pasa este dict tal cual a pandas.DataFrame.to_csv. Es global: aplica a todos
# los tableros (Ventas, Rentabilidad, Inventario).
# OJO: Superset llama a to_csv sin ruta de salida, así que pandas devuelve un str
# e IGNORA "encoding" (utf-8-sig no agregaría BOM). El BOM lo antepone
# _anteponer_bom_csv más abajo.
# Las fórmulas (=, +, -, @) las neutraliza Superset al exportar
# (superset.utils.csv.escape_value), ver docs/operar-superset.md.
# Decimal (MSF-761): pandas aplica decimal="," solo a floats; las columnas NUMERIC de
# Postgres (facturado, stock, márgenes) llegan como decimal.Decimal en una columna
# object y salían con punto. _parchear_exportador_csv las pasa a float antes de
# exportar (decisión delegada: parche en la configuración y no cast a float8 en las
# vistas, que cambiaría el tipo del dinero para los dashboards). Limitación aceptada
# para exportes de lectura: se pierden los ceros finales (6098,4 y no 6098,40) y más
# de ~15 dígitos significativos pierden precisión.
# Para revertir, quitar esta clave y FLASK_APP_MUTATOR.
CSV_EXPORT = {"sep": ";", "decimal": ","}

# Exportes grandes (MSF-761): con >= CSV_STREAMING_ROW_THRESHOLD filas (default 100000) Superset
# usa el CSV por streaming (csv.writer de la stdlib), que NO pasa por df_to_escaped_csv: sin
# ";", coma decimal ni escape de fórmulas. Defensa en capas: (1) el umbral se sube muy por
# encima de los topes de filas, así la UI nunca pide el streaming; (2) _parchear_streaming_csv
# hace que ChartDataRestApi._should_use_streaming devuelva siempre False (el umbral se compara
# con el row_limit del cuerpo de la petición, que controla quien llama); (3) el before_request
# de _bloquear_export_streaming responde 403 a /api/v1/sqllab/export_streaming/ (que no consulta
# ningún umbral; la UI solo lo usa por encima del umbral). Con esto todo exporte pasa por el
# exportador con escape y queda acotado por el tope de filas de la consulta: SQL_MAX_ROW, y
# TABLE_VIZ_MAX_ROW_SERVER (500000 por defecto; con paginación en servidor apply_max_row_limit
# usa ese) igualado a SQL_MAX_ROW. Se arma en memoria: ver la recomendación de mem_limit en
# docs/operar-superset.md.
SQL_MAX_ROW = 100000  # igual al default de la imagen 6.1.0, explícito para igualar el de abajo
TABLE_VIZ_MAX_ROW_SERVER = SQL_MAX_ROW
CSV_STREAMING_ROW_THRESHOLD = 10**9

_BOM_UTF8 = b"\xef\xbb\xbf"


def _anteponer_bom_csv(respuesta):
    """after_request: antepone el BOM UTF-8 a toda respuesta text/csv en memoria.

    Sin BOM Excel abre el CSV con doble clic como ANSI y rompe tildes y ñ.
    Idempotente: no lo duplica si ya viene.
    """
    if (
        respuesta.mimetype == "text/csv"
        and not respuesta.direct_passthrough
        and respuesta.status_code == 200
    ):
        datos = respuesta.get_data()
        if not datos.startswith(_BOM_UTF8):
            respuesta.set_data(_BOM_UTF8 + datos)
    return respuesta


_LOG = logging.getLogger(__name__)

# Rango en el que float -> texto sale en notación decimal simple: pandas escribe los floats
# con repr(), que pasa a notación científica (1e+16, 1e-05) fuera de [1e-4, 1e16).
_DECIMAL_MIN_ABS = decimal.Decimal("0.0001")
_DECIMAL_MAX_ABS = decimal.Decimal(10) ** 15


def _decimal_convertible(v):
    """True si v (Decimal) se puede pasar a float sin perder el dato ni salir en notación científica.

    NaN silencioso cuenta como nulo (sale vacío). sNaN, Infinity, magnitudes >= 1e15 o
    menores a 1e-4 (salvo el cero) NO son convertibles: la columna entera queda como estaba
    (texto con punto) antes que salir `inf`, `1e+30` o `1e-05`.
    """
    if v.is_qnan():
        return True
    if not v.is_finite():
        return False
    return v == 0 or _DECIMAL_MIN_ABS <= abs(v) < _DECIMAL_MAX_ABS


def _decimales_a_float(df):
    """Devuelve df con las columnas object de solo Decimal (y nulos) pasadas a float.

    Las columnas de texto, de otro tipo, mixtas (Decimal junto a otros valores no nulos) o con
    algún Decimal no convertible (ver _decimal_convertible) no se tocan. No convierte a texto:
    escape_value antepone apóstrofo a los textos que empiezan con "-" salvo `^-[0-9.]+$`, así
    que "-5,0" saldría roto.
    """
    import pandas as pd

    a_convertir = []
    for i in range(df.shape[1]):
        col = df.iloc[:, i]
        if col.dtype != object:
            continue
        valores = [v for v in col.values if v is not None and not (isinstance(v, float) and v != v)]
        if (
            valores
            and all(isinstance(v, decimal.Decimal) for v in valores)
            and all(_decimal_convertible(v) for v in valores)
        ):
            a_convertir.append(i)
    if not a_convertir:
        return df
    df = df.copy()
    for i in a_convertir:
        df.isetitem(i, pd.to_numeric(df.iloc[:, i], errors="coerce").astype(float))
    return df


def _parchear_exportador_csv():
    """Envuelve superset.utils.csv.df_to_escaped_csv para convertir los Decimal (idempotente).

    DEGRADA, no aborta (decisión delegada, MSF-761; descartado: fallar duro): si no se puede
    parchear se registra un ERROR con «MSF-761» y Superset sigue arrancando con el exportador
    original intacto (el escape de fórmulas se conserva; solo las columnas NUMERIC salen con
    punto). Un detalle de formato no justifica un crash-loop de la analítica. El control de que
    el parche está aplicado es verificar_csv_imagen.py y el chequeo post-redeploy de
    docs/operar-superset.md. Tampoco rompe el exporte en runtime: si la conversión falla, sale
    el DataFrame original (con punto) y se registra el error.
    """
    try:
        import pandas as pd
        from superset.utils import csv as csv_superset

        original = csv_superset.df_to_escaped_csv
        if not hasattr(pd.DataFrame, "isetitem"):
            raise AttributeError("pandas sin DataFrame.isetitem")
        if getattr(original, "_msf_decimal_a_float", False):
            return

        def df_to_escaped_csv(df, **kwargs):
            try:
                convertido = _decimales_a_float(df)
            except Exception:
                _LOG.error(
                    "MSF-761: falló la conversión Decimal->float del CSV; se exporta sin convertir (con punto)",
                    exc_info=True,
                )
                convertido = df
            return original(convertido, **kwargs)

        df_to_escaped_csv._msf_decimal_a_float = True
        csv_superset.df_to_escaped_csv = df_to_escaped_csv
    except Exception:
        _LOG.error(
            "MSF-761: NO se pudo parchear superset.utils.csv.df_to_escaped_csv; los CSV con columnas "
            "NUMERIC saldrán con punto decimal. Revisar la versión de Superset/pandas.",
            exc_info=True,
        )


def _parchear_streaming_csv():
    """Desactiva el streaming de CSV de gráficos (idempotente; degrada con log ERROR «MSF-761»)."""
    try:
        from superset.charts.data.api import ChartDataRestApi

        actual = ChartDataRestApi._should_use_streaming
        if getattr(actual, "_msf_sin_streaming", False):
            return

        def _should_use_streaming(self, *args, **kwargs):
            return False

        _should_use_streaming._msf_sin_streaming = True
        ChartDataRestApi._should_use_streaming = _should_use_streaming
    except Exception:
        _LOG.error(
            "MSF-761: NO se pudo desactivar el streaming de CSV de gráficos; un POST a chart/data con "
            "row_limit alto saldría sin escape de fórmulas. Revisar la versión de Superset.",
            exc_info=True,
        )


_RUTA_EXPORT_STREAMING = "/api/v1/sqllab/export_streaming"


def _bloquear_export_streaming(app):
    """before_request idempotente: 403 JSON a /api/v1/sqllab/export_streaming/ (CSV sin escape)."""
    if getattr(app, "_msf_bloqueo_export_streaming", False):
        return
    try:
        from flask import jsonify, request

        def _responder_403():
            if request.path.rstrip("/") == _RUTA_EXPORT_STREAMING:
                respuesta = jsonify(
                    {"message": "Exportación por streaming deshabilitada: usar la descarga CSV normal (MSF-761)."}
                )
                respuesta.status_code = 403
                return respuesta
            return None

        app.before_request(_responder_403)
        app._msf_bloqueo_export_streaming = True
    except Exception:
        _LOG.error("MSF-761: NO se pudo bloquear /api/v1/sqllab/export_streaming/.", exc_info=True)


def FLASK_APP_MUTATOR(app):
    _parchear_exportador_csv()
    _parchear_streaming_csv()
    _bloquear_export_streaming(app)
    app.after_request(_anteponer_bom_csv)
