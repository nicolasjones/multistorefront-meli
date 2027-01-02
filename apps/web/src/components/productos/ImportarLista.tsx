import { useEffect, useRef, useState, type ChangeEvent } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle, Paper, Stack, Typography } from '@mui/material'
import { EstadoCargaPagina, EstadoExito, EstadoVacio } from '../estados/EstadosPagina'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { CargaInfinita } from '../pagina/CargaInfinita'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import { useCapacidadesPrecios } from '../../hooks/useCapacidadesPrecios'
import { useVersionEmpresaActiva } from '../../hooks/useVersionEmpresaActiva'
import { MOTIVO_PRECIOS_MASIVOS_APAGADOS, MOTIVO_PRECIOS_MASIVOS_SIN_TIENDAS } from '../../lib/capacidadesPrecios'
import { formatearNumeroImporte } from '../../lib/formatoImporte'
import {
  ErrorImportacion, NOMBRE_MODELO, aplicarTandaImportacion, csvDeFallidas, leerListaProveedor, modeloCsv, previsualizarImportacion,
  tandasDeImportacion, type FilaImportacion, type FilaVistaImportacion, type VistaImportacion,
} from '../../lib/importacionCostos'
import { descargarCsv } from '../../lib/migracionCsv'
import { TAMANO_TANDA, claveDeTanda, etiquetaModo, invalidaLaVista, mensajeErrorSimulacion } from '../../lib/recalculoPrecios'
import { supabaseClient } from '../../lib/supabase'

const FILAS_VISIBLES_POR_VEZ = 25

const dinero = (valor: number | null | undefined, moneda: string | null) =>
  valor === null || valor === undefined ? '—' : `${formatearNumeroImporte(valor, { centavos: 'siempre' })}${moneda ? ` ${moneda}` : ''}`

// «Importar lista del proveedor» (MSF-1074, F-PRE-21): se elige el Excel (.xlsx) o CSV del proveedor, se lee en el navegador (solo valores, nunca fórmulas),
// el servidor dice qué fila corresponde a qué producto y cuáles fallan, y lo correcto pasa por «Revisar antes de aplicar» antes de cambiar nada.
// Nada se guarda hasta confirmar. Es de la organización: no se filtra por empresa; al cambiar de empresa se descarta la importación con aviso.
export function ImportarLista({ puedeEditar }: { puedeEditar: boolean }) {
  const version = useVersionEmpresaActiva()
  const { capacidades, cargando: cargandoCapacidades, hayError: errorCapacidades } = useCapacidadesPrecios()
  const entrada = useRef<HTMLInputElement | null>(null)

  const [archivo, setArchivo] = useState<FilaImportacion[] | null>(null)
  const [nombreArchivo, setNombreArchivo] = useState('')
  const [vista, setVista] = useState<VistaImportacion | null>(null)
  const [revisando, setRevisando] = useState(false)
  const [leyendo, setLeyendo] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [aviso, setAviso] = useState<string | null>(null)
  const [confirmando, setConfirmando] = useState(false)
  const [aplicando, setAplicando] = useState(false)
  const [visibles, setVisibles] = useState(FILAS_VISIBLES_POR_VEZ)
  const [visiblesRevision, setVisiblesRevision] = useState(FILAS_VISIBLES_POR_VEZ)
  const progreso = useRef({ hechas: 0, aplicados: 0 })
  const [tandaActual, setTandaActual] = useState<{ n: number; total: number } | null>(null)
  const [aplicados, setAplicados] = useState<number | null>(null)
  // Una clave por vista previa: un reintento tras un corte de red no aplica dos veces.
  const clave = useRef<string>(crypto.randomUUID())
  const generacion = useRef(0)

  const descartar = () => {
    progreso.current = { hechas: 0, aplicados: 0 }
    setVisibles(FILAS_VISIBLES_POR_VEZ)
    setVisiblesRevision(FILAS_VISIBLES_POR_VEZ)
    setArchivo(null)
    setNombreArchivo('')
    setVista(null)
    setRevisando(false)
    setError(null)
    setConfirmando(false)
    if (entrada.current) entrada.current.value = ''
  }

  // Empresa activa: la importación en curso es de la pantalla anterior; se descarta con aviso y nada se aplica con esos datos.
  const versionAnterior = useRef(version)
  useEffect(() => {
    if (versionAnterior.current === version) return
    versionAnterior.current = version
    generacion.current += 1
    const habiaAlgo = archivo !== null || confirmando
    const estabaAplicando = aplicando
    descartar()
    setAplicados(null)
    setLeyendo(false)
    setAplicando(false)
    setTandaActual(null)
    setAviso(estabaAplicando
      ? 'Cambiaste de empresa mientras se aplicaba la lista: la aplicación estaba en curso y pudo haberse aplicado en parte. Revisá el historial antes de volver a importar.'
      : habiaAlgo ? 'Cambiaste de empresa: descartamos la importación. Volvé a elegir el archivo para ver los datos actuales.' : null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version])

  const elegirArchivo = async (evento: ChangeEvent<HTMLInputElement>) => {
    const elegido = evento.target.files?.[0]
    if (!elegido) return
    descartar()
    setAviso(null)
    setAplicados(null)
    const actual = ++generacion.current
    setLeyendo(true)
    try {
      const filas = await leerListaProveedor(elegido)
      if (actual !== generacion.current) return
      const resultado = await previsualizarImportacion(supabaseClient, filas)
      if (actual !== generacion.current) return
      setArchivo(filas)
      setNombreArchivo(elegido.name)
      setVista(resultado)
      clave.current = crypto.randomUUID()
    } catch (excepcion) {
      if (actual !== generacion.current) return
      setError(excepcion instanceof ErrorImportacion ? excepcion.message : mensajeErrorSimulacion(excepcion))
      if (entrada.current) entrada.current.value = ''
    } finally {
      if (actual === generacion.current) setLeyendo(false)
    }
  }

  const confirmar = async () => {
    if (vista === null || archivo === null) return
    const actual = generacion.current
    const tandas = tandasDeImportacion(vista, TAMANO_TANDA)
    setAplicando(true)
    setError(null)
    try {
      for (let indice = progreso.current.hechas; indice < tandas.length; indice += 1) {
        setTandaActual({ n: indice + 1, total: tandas.length })
        const resultado = await aplicarTandaImportacion(supabaseClient, archivo, tandas[indice], claveDeTanda(clave.current, indice), bajoMinimo > 0)
        if (actual !== generacion.current) return
        progreso.current = { hechas: indice + 1, aplicados: progreso.current.aplicados + resultado.aplicados }
      }
      setAplicados(progreso.current.aplicados)
      descartar()
    } catch (excepcion) {
      if (actual !== generacion.current) return
      const parcial = progreso.current.aplicados
      const invalida = invalidaLaVista(excepcion)
      const detalle = parcial > 0
        ? ` Se aplicaron ${parcial} de ${vista.afectados} productos antes del error${invalida ? '; el resto no se aplicó' : ': podés reintentar la tanda que falló'}.`
        : ''
      setError(`${mensajeErrorSimulacion(excepcion)}${detalle}`)
      setConfirmando(false)
      if (invalida) {
        setVista(null)
        setArchivo(null)
        setRevisando(false)
        if (entrada.current) entrada.current.value = ''
      }
    } finally {
      if (actual === generacion.current) {
        setAplicando(false)
        setTandaActual(null)
      }
    }
  }

  const fallidas = vista?.con_error ?? 0
  const bajoMinimo = vista?.bajo_minimo ?? 0

  const columnasLectura: ColumnaAdaptable<FilaVistaImportacion>[] = [
    { clave: 'fila', encabezado: 'Fila', render: (f) => f.fila },
    { clave: 'codigo', encabezado: 'Código', render: (f) => f.codigo || '—' },
    { clave: 'costo', encabezado: 'Costo leído', align: 'right', render: (f) => archivo?.find((a) => a.fila === f.fila)?.costo_texto || '—' },
    {
      clave: 'resultado',
      encabezado: 'Resultado',
      render: (f) => f.error
        ? <EtiquetaEstado texto={f.error} variante="error" />
        : f.no_calculable
          ? <EtiquetaEstado texto={`No se puede calcular: ${f.no_calculable}`} variante="aviso" />
          : <EtiquetaEstado texto={f.cambia ? `Correcta · ${f.nombre ?? ''}` : 'Correcta · sin cambio'} variante={f.cambia ? 'exito' : 'neutral'} />,
    },
  ]
  const columnasRevision: ColumnaAdaptable<FilaVistaImportacion>[] = [
    { clave: 'producto', encabezado: 'Producto', render: (f) => f.nombre ?? '—' },
    { clave: 'proveedor', encabezado: 'Proveedor', render: (f) => f.proveedor_nombre ?? '—' },
    { clave: 'costo_hoy', encabezado: 'Costo hoy', align: 'right', render: (f) => dinero(f.costo_antes, f.moneda) },
    { clave: 'costo_nuevo', encabezado: 'Costo nuevo', align: 'right', render: (f) => dinero(f.costo_despues, f.moneda) },
    { clave: 'precio_hoy', encabezado: 'Precio hoy', align: 'right', render: (f) => dinero(f.lista_antes, f.moneda) },
    { clave: 'precio_nuevo', encabezado: 'Precio nuevo', align: 'right', render: (f) => dinero(f.lista_despues, f.moneda) },
    { clave: 'modo', encabezado: 'Modo', render: (f) => (f.modo ? etiquetaModo(f.modo) : '—') },
  ]

  const filasRevision = vista?.filas.filter((f) => f.error === null && f.cambia) ?? []
  const puedeAplicar = puedeEditar && vista !== null && vista.afectados > 0 && !aplicando
  const textoAplicar = `Aplicar ${vista?.afectados ?? 0} ${vista?.afectados === 1 ? 'precio' : 'precios'}`

  if (cargandoCapacidades) return <EstadoCargaPagina etiqueta="Verificando permisos" />
  const bloqueo = errorCapacidades
    ? 'No pudimos verificar si la actualización de precios está activa. Recargá la página.'
    : !capacidades.preciosMasivos
      ? MOTIVO_PRECIOS_MASIVOS_APAGADOS
      : !capacidades.edicionEnTodasLasTiendas
        ? MOTIVO_PRECIOS_MASIVOS_SIN_TIENDAS
        : null
  if (bloqueo) return <Alert severity={errorCapacidades ? 'warning' : 'info'}>{bloqueo}</Alert>

  return (
    <Stack spacing={2}>
      {aviso ? <Alert severity="info" onClose={() => setAviso(null)}>{aviso}</Alert> : null}
      {aplicados !== null ? (
        <EstadoExito
          titulo={aplicados === 1 ? 'Listo: se importó 1 costo.' : `Listo: se importaron ${aplicados} costos.`}
          descripcion="Los costos y los precios calculados quedaron actualizados. Los ves en el historial."
        />
      ) : null}
      <Paper variant="outlined" component="section" aria-label="Importar lista del proveedor" sx={{ p: 2 }}>
        <Typography variant="subtitle1" component="h2" sx={{ mb: 1 }}>Importar lista del proveedor</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
          Subí el Excel (.xlsx) o el CSV del proveedor con el código del proveedor o el SKU, el costo y, si querés, la moneda. Se leen solo los valores, hasta 1.500 filas y 2 MB.
          Lo que falle se informa y lo demás se puede cargar.
        </Typography>
        <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
          <Button variant="contained" component="label" disabled={leyendo || aplicando}>
            Elegir Excel
            <input ref={entrada} hidden type="file" accept=".xlsx,.csv" onChange={(evento) => void elegirArchivo(evento)} aria-label="Elegir Excel" />
          </Button>
          <Button variant="outlined" onClick={() => descargarCsv(NOMBRE_MODELO, modeloCsv())}>Descargar modelo</Button>
        </Stack>
      </Paper>

      {error ? <Alert severity="error" role="alert">{error}</Alert> : null}
      {leyendo ? <EstadoCargaPagina etiqueta="Leyendo el archivo" /> : null}

      {vista !== null && archivo !== null && !leyendo ? (
        <Paper variant="outlined" component="section" aria-label="Resultado de la lectura">
          <Stack spacing={2} sx={{ p: 2 }} aria-live="polite">
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Typography variant="subtitle1" component="h2">{`Resultado de la lectura${nombreArchivo ? ` · ${nombreArchivo}` : ''}`}</Typography>
              <Stack direction="row" spacing={1}>
                {fallidas > 0 ? (
                  <Button variant="outlined" onClick={() => descargarCsv('filas-con-errores.csv', csvDeFallidas(vista, archivo))}>Descargar las que fallan</Button>
                ) : null}
                <Button variant="contained" disabled={vista.afectados === 0 || revisando} onClick={() => setRevisando(true)}>Continuar con las correctas</Button>
              </Stack>
            </Stack>
            <Stack direction="row" spacing={1} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <EtiquetaEstado texto={`${vista.afectados} se actualizan`} variante="exito" />
              <EtiquetaEstado texto={`${vista.sin_cambio} sin cambio`} variante="neutral" />
              {fallidas > 0 ? <EtiquetaEstado texto={`${fallidas} ${fallidas === 1 ? 'falla' : 'fallan'}`} variante="error" /> : null}
              {vista.no_calculables > 0 ? <EtiquetaEstado texto={`${vista.no_calculables} no se pueden calcular`} variante="aviso" /> : null}
            </Stack>
            <ContenidoAdaptable
              items={vista.filas.slice(0, visibles)}
              columnas={columnasLectura}
              obtenerClave={(fila, indice) => `${fila.fila}-${indice}`}
              etiquetaTabla="Resultado de la lectura"
            />
            <Typography variant="body2" color="text.secondary" role="status">{`Mostrando ${Math.min(visibles, vista.filas.length)} de ${vista.filas.length}`}</Typography>
            <CargaInfinita hayMas={visibles < vista.filas.length} cargando={false} sustantivo="filas" onCargarMas={() => setVisibles((actual) => actual + FILAS_VISIBLES_POR_VEZ)} />
          </Stack>
        </Paper>
      ) : null}

      {vista !== null && revisando && !leyendo ? (
        <Paper variant="outlined" component="section" aria-label="Revisar antes de aplicar">
          <Stack spacing={2} sx={{ p: 2 }} aria-live="polite">
            <Stack direction="row" justifyContent="space-between" alignItems="center" spacing={2} useFlexGap sx={{ flexWrap: 'wrap' }}>
              <Typography variant="subtitle1" component="h2">Revisar antes de aplicar</Typography>
              <Button variant="contained" disabled={!puedeAplicar} onClick={() => setConfirmando(true)}>{textoAplicar}</Button>
            </Stack>
            {bajoMinimo > 0 ? <EtiquetaEstado texto={`${bajoMinimo} ${bajoMinimo === 1 ? 'queda' : 'quedan'} bajo el margen mínimo`} variante="aviso" /> : null}
            {!puedeEditar ? <Alert severity="info">Con tu rol podés revisar, pero no aplicar: aplicar exige editar Rentabilidad.</Alert> : null}
            {filasRevision.length === 0 ? (
              <EstadoVacio titulo="No hay costos para cambiar." />
            ) : (
              <>
                <ContenidoAdaptable
                  items={filasRevision.slice(0, visiblesRevision)}
                  columnas={columnasRevision}
                  obtenerClave={(fila, indice) => fila.producto_id ?? `fila-${indice}`}
                  etiquetaTabla="Revisar antes de aplicar"
                />
                <Typography variant="body2" color="text.secondary" role="status">{`Mostrando ${Math.min(visiblesRevision, filasRevision.length)} de ${filasRevision.length}`}</Typography>
                <CargaInfinita hayMas={visiblesRevision < filasRevision.length} cargando={false} onCargarMas={() => setVisiblesRevision((actual) => actual + FILAS_VISIBLES_POR_VEZ)} />
              </>
            )}
          </Stack>
        </Paper>
      ) : null}

      <Dialog open={confirmando} onClose={() => { if (!aplicando) setConfirmando(false) }} aria-labelledby="titulo-confirmar-importacion">
        <DialogTitle id="titulo-confirmar-importacion">{`¿Aplicar ${vista?.afectados ?? 0} ${vista?.afectados === 1 ? 'costo' : 'costos'}?`}</DialogTitle>
        <DialogContent>
          <DialogContentText>
            Se van a actualizar {vista?.afectados ?? 0} {vista?.afectados === 1 ? 'producto' : 'productos'}. Los productos a mano cambian su costo pero no su precio.{' '}
            {(vista?.afectados ?? 0) > TAMANO_TANDA
              ? `Se aplica en ${Math.ceil((vista?.afectados ?? 0) / TAMANO_TANDA)} tandas de hasta ${TAMANO_TANDA} productos: cada tanda es todo o nada y, si una falla, las anteriores quedan aplicadas y podés reintentar la que falló.`
              : 'Se aplica todo junto: si algo falla, no se cambia nada.'}
          </DialogContentText>
          {tandaActual !== null && tandaActual.total > 1 ? (
            <DialogContentText sx={{ mt: 1 }} role="status">{`Aplicando tanda ${tandaActual.n} de ${tandaActual.total}…`}</DialogContentText>
          ) : null}
          {bajoMinimo > 0 ? (
            <DialogContentText sx={{ mt: 1 }}>
              {bajoMinimo === 1 ? 'Queda 1 producto bajo el margen mínimo.' : `Quedan ${bajoMinimo} productos bajo el margen mínimo.`} Se aplica igual: no se bloquea nada.
            </DialogContentText>
          ) : null}
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setConfirmando(false)} disabled={aplicando}>Cancelar</Button>
          <Button variant="contained" onClick={() => void confirmar()} disabled={aplicando}>{aplicando ? 'Aplicando…' : 'Aplicar'}</Button>
        </DialogActions>
      </Dialog>
    </Stack>
  )
}
