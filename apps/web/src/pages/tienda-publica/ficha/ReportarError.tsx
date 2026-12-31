import BugReportOutlinedIcon from '@mui/icons-material/BugReportOutlined'
import { Alert, Box, Button, Dialog, DialogActions, DialogContent, DialogTitle, MenuItem, TextField, Typography } from '@mui/material'
import { useEffect, useId, useRef, useState } from 'react'
import { minutosDeEspera } from '../../../lib/tiendaContacto'
import {
  enviarReporteError,
  leerCapacidadReportarError,
  MAX_CONTACTO_REPORTE,
  MAX_DESCRIPCION,
  MAX_NOMBRE_REPORTE,
  MENSAJES_REPORTE,
  sinSaltos,
  validarReporte,
  type CampoReporte,
  type DatosReporte,
  type ErroresReporte,
  type PaginaReporte,
} from '../../../lib/tiendaReportarError'

export const TEXTO_REPORTAR_ERROR = 'Reportar un error'
export const TEXTO_CONFIRMACION_REPORTE = 'Recibimos tu reporte. Gracias por avisarnos.'
export const TEXTO_ERROR_REPORTE = 'No pudimos enviar tu reporte. Probá de nuevo.'
export const TEXTO_SIN_ACCESO_REPORTE = 'Por ahora no podemos recibir reportes.'
export const SIN_PRODUCTO = ''
const VACIO: DatosReporte = { descripcion: '', nombre: '', contacto: '' }

export type ProductoReportable = { id: string; nombre: string }

// «Reportar un error» (MSF-1092): acción y diálogo de la ficha y del carrito. Se dibuja solo con la bandera encendida
// (`leerCapacidadReportarError`); apagada o con la lectura fallida no ocupa lugar. La tienda sale del host y la descripción es
// siempre texto. Desde la ficha viaja el producto; desde el carrito se elige el de una línea o «error general» (sin producto).
export function ReportarError({ host, pagina, productos, margenSuperior = 0, margenInferior = 0 }: {
  host: string
  pagina: PaginaReporte
  productos: readonly ProductoReportable[]
  // Los márgenes viven acá: con la bandera apagada el componente no ocupa lugar (ni siquiera el aire alrededor).
  margenSuperior?: number
  margenInferior?: number
}) {
  const [habilitado, setHabilitado] = useState(false)
  const [abierto, setAbierto] = useState(false)
  const [datos, setDatos] = useState<DatosReporte>(VACIO)
  const [productoId, setProductoId] = useState<string>(pagina === 'ficha' ? (productos[0]?.id ?? SIN_PRODUCTO) : SIN_PRODUCTO)
  const [errores, setErrores] = useState<ErroresReporte>({})
  const [enviando, setEnviando] = useState(false)
  const [aviso, setAviso] = useState<'error' | 'sin_acceso' | { limite: number } | null>(null)
  const [enviado, setEnviado] = useState(false)
  const enVuelo = useRef(false)
  const idTitulo = useId()

  useEffect(() => {
    if (host === '') return
    let cancelada = false
    leerCapacidadReportarError(host).then(
      (activa) => { if (!cancelada) setHabilitado(activa) },
      () => { if (!cancelada) setHabilitado(false) },
    )
    return () => { cancelada = true }
  }, [host])

  // La ficha mostrada cambia (otro producto) o la lista del carrito cambia: el producto elegido deja de valer.
  const clave = productos.map((p) => p.id).join('|')
  useEffect(() => {
    setProductoId(pagina === 'ficha' ? (productos[0]?.id ?? SIN_PRODUCTO) : SIN_PRODUCTO)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [clave, pagina])

  if (!habilitado) return null

  function abrir() {
    setDatos(VACIO)
    setErrores({})
    setAviso(null)
    setEnviado(false)
    setAbierto(true)
  }

  function cerrar() {
    if (enVuelo.current) return
    setAbierto(false)
  }

  function cambiar(campo: CampoReporte, valor: string) {
    setDatos((previos) => ({ ...previos, [campo]: valor }))
    if (errores[campo]) setErrores((previos) => ({ ...previos, [campo]: undefined }))
  }

  async function enviar() {
    if (enVuelo.current) return
    const encontrados = validarReporte(datos)
    setErrores(encontrados)
    setAviso(null)
    if (Object.keys(encontrados).length > 0) return
    enVuelo.current = true
    setEnviando(true)
    try {
      const idProducto = productoId === SIN_PRODUCTO ? null : productoId
      const resultado = await enviarReporteError(host, datos, pagina, idProducto)
      switch (resultado.estado) {
        case 'ok': setEnviado(true); break
        case 'invalido': {
          const nuevos: ErroresReporte = {}
          for (const campo of resultado.campos) nuevos[campo] = MENSAJES_REPORTE[campo]
          setErrores(nuevos)
          if (resultado.campos.length === 0) setAviso('error')
          break
        }
        case 'limite': setAviso({ limite: minutosDeEspera(resultado.esperaSegundos) }); break
        case 'sin_acceso': setAviso('sin_acceso'); break
        default: setAviso('error')
      }
    } finally {
      enVuelo.current = false
      setEnviando(false)
    }
  }

  const eligeProducto = pagina === 'carrito' && productos.length > 0

  return (
    <Box sx={{ mt: margenSuperior, mb: margenInferior, display: 'flex' }}>
      <Button variant="text" color="inherit" size="small" startIcon={<BugReportOutlinedIcon />} onClick={abrir} sx={{ alignSelf: 'flex-start' }}>
        {TEXTO_REPORTAR_ERROR}
      </Button>
      <Dialog open={abierto} onClose={cerrar} fullWidth maxWidth="sm" aria-labelledby={idTitulo}>
        <DialogTitle id={idTitulo}>{TEXTO_REPORTAR_ERROR}</DialogTitle>
        {enviado ? (
          <>
            <DialogContent><Alert severity="success" role="status">{TEXTO_CONFIRMACION_REPORTE}</Alert></DialogContent>
            <DialogActions><Button onClick={cerrar} autoFocus>Cerrar</Button></DialogActions>
          </>
        ) : (
          <Box component="form" noValidate onSubmit={(e) => { e.preventDefault(); void enviar() }}>
            <DialogContent sx={{ display: 'grid', gap: 2 }}>
              <Typography color="text.secondary">Contanos qué falla. Si querés que te respondamos, dejanos un contacto (es opcional).</Typography>
              {aviso === 'error' ? <Alert severity="error" role="alert" action={<Button color="inherit" size="small" onClick={() => void enviar()} disabled={enviando}>Reintentar</Button>}>{TEXTO_ERROR_REPORTE}</Alert> : null}
              {aviso === 'sin_acceso' ? <Alert severity="warning" role="alert">{TEXTO_SIN_ACCESO_REPORTE}</Alert> : null}
              {aviso !== null && typeof aviso === 'object' ? <Alert severity="warning" role="alert">Enviaste varios reportes seguidos. Probá de nuevo en {aviso.limite} {aviso.limite === 1 ? 'minuto' : 'minutos'}.</Alert> : null}
              {eligeProducto ? (
                <TextField select label="¿Sobre qué producto?" value={productoId} onChange={(e) => setProductoId(e.target.value)} disabled={enviando}>
                  <MenuItem value={SIN_PRODUCTO}>Error general del carrito</MenuItem>
                  {productos.map((p) => <MenuItem key={p.id} value={p.id}>{p.nombre}</MenuItem>)}
                </TextField>
              ) : null}
              <TextField
                label="Qué falla"
                required
                multiline
                minRows={3}
                value={datos.descripcion}
                onChange={(e) => cambiar('descripcion', e.target.value)}
                error={Boolean(errores.descripcion)}
                helperText={errores.descripcion ?? `${sinSaltos(datos.descripcion).length}/${MAX_DESCRIPCION}`}
                disabled={enviando}
                autoFocus
              />
              <TextField
                label="Nombre (opcional)"
                value={datos.nombre}
                onChange={(e) => cambiar('nombre', e.target.value)}
                error={Boolean(errores.nombre)}
                helperText={errores.nombre}
                disabled={enviando}
                slotProps={{ htmlInput: { maxLength: MAX_NOMBRE_REPORTE + 20 } }}
              />
              <TextField
                label="Correo o teléfono (opcional)"
                value={datos.contacto}
                onChange={(e) => cambiar('contacto', e.target.value)}
                error={Boolean(errores.contacto)}
                helperText={errores.contacto}
                disabled={enviando}
                slotProps={{ htmlInput: { maxLength: MAX_CONTACTO_REPORTE + 20 } }}
              />
            </DialogContent>
            <DialogActions>
              <Button onClick={cerrar} color="inherit" disabled={enviando}>Cancelar</Button>
              <Button type="submit" variant="contained" disabled={enviando}>{enviando ? 'Enviando…' : 'Enviar reporte'}</Button>
            </DialogActions>
          </Box>
        )}
      </Dialog>
    </Box>
  )
}
