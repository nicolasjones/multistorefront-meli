import { useEffect, useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, Stack, Typography } from '@mui/material'
import { TituloDialogo } from '../base/TituloDialogo'
import { EstadoCargaPagina } from '../estados/EstadosPagina'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import type { ResultadoGuardadoCotizaciones } from '../../hooks/useTiposDolar'
import { formatearVariacion } from '../../lib/cotizacion'
import {
  type CambioTipo,
  type FilaVistaPreviaTipo,
  type VistaPreviaTipos,
  ROTULO_SIN_APLICAR,
  formatearDolar,
  mensajeDeErrorDolar,
  textoVariacionInusual,
} from '../../lib/cotizacionProveedor'

type Props = {
  cambios: CambioTipo[]
  onCerrar: () => void
  onGuardado: (guardados: number) => void
  onPrevisualizar: (cambios: CambioTipo[]) => Promise<VistaPreviaTipos>
  onGuardar: (cambios: CambioTipo[], confirmar: boolean) => Promise<ResultadoGuardadoCotizaciones>
}

const columnas: ColumnaAdaptable<FilaVistaPreviaTipo>[] = [
  { clave: 'tipo', encabezado: 'Tipo de dólar', render: (fila) => <Typography component="span" sx={{ fontWeight: 600 }}>{fila.nombre}</Typography> },
  { clave: 'antes', encabezado: 'Valor actual', align: 'right', render: (fila) => formatearDolar(fila.valorAnterior) },
  { clave: 'nuevo', encabezado: 'Valor nuevo', align: 'right', render: (fila) => <b>{formatearDolar(fila.valor)}</b> },
  { clave: 'variacion', encabezado: 'Variación', render: (fila) => `${formatearVariacion(fila.variacionPct)}${fila.inusual ? ' · inusual' : ''}` },
  { clave: 'proveedores', encabezado: 'Proveedores', align: 'right', render: (fila) => fila.proveedores },
  { clave: 'productos', encabezado: 'Costos y precios', align: 'right', render: (fila) => `${fila.productos} producto(s)` },
]

// «Guardar cotizaciones» (F-PRE-17, FR-004; CotizacionProveedor.dc.html): vista previa del impacto por tipo y recién al confirmar
// se guarda todo en una transacción; «Cancelar» no escribe. Si algún tipo varía más que `confirmacion_pct` del General se muestra
// la alerta de «Variación inusual» y el botón pasa a «Confirmar variación y guardar»: el servidor la exige igual (`p_confirmar`).
// Un conflicto (otra persona cambió el tipo) bloquea el guardado con el aviso del servidor. Todavía no mueve precios (F-PRE-18).
export function DialogoGuardarCotizaciones({ cambios, onCerrar, onGuardado, onPrevisualizar, onGuardar }: Props) {
  const [vista, setVista] = useState<VistaPreviaTipos | null>(null)
  const [falloVista, setFalloVista] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [guardando, setGuardando] = useState(false)

  useEffect(() => {
    let vigente = true
    onPrevisualizar(cambios)
      .then((resultado) => { if (vigente) setVista(resultado) })
      .catch((falla: unknown) => {
        console.error('No pudimos calcular la vista previa de las cotizaciones.', falla)
        if (vigente) setFalloVista(mensajeDeErrorDolar(falla as { code?: string; message?: string }))
      })
    return () => { vigente = false }
    // El diálogo se monta con los cambios que se revisan y se desmonta al cerrar: no se vuelve a calcular.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const conflictos = vista?.filas.filter((fila) => fila.conflicto) ?? []
  const requiereConfirmar = vista?.requiereConfirmacion ?? false

  const guardar = async () => {
    if (!vista || guardando || conflictos.length > 0) return
    setGuardando(true)
    setError(null)
    const resultado = await onGuardar(cambios, requiereConfirmar)
    setGuardando(false)
    if (resultado.ok) onGuardado(resultado.guardados)
    else setError(resultado.mensaje)
  }

  const cerrar = () => { if (!guardando) onCerrar() }

  let cuerpo
  if (falloVista) cuerpo = <Alert severity="error">{falloVista}</Alert>
  else if (!vista) cuerpo = <EstadoCargaPagina lineas={2} />
  else {
    cuerpo = (
      <>
        <ContenidoAdaptable items={vista.filas} columnas={columnas} obtenerClave={(fila) => fila.tipoDolarId} etiquetaTabla="Vista previa de las cotizaciones por tipo" />
        {requiereConfirmar ? <Alert severity="warning" role="alert">{textoVariacionInusual(vista.confirmacionPct)}</Alert> : null}
        {conflictos.map((fila) => (
          <Alert key={fila.tipoDolarId} severity="error" role="alert">
            {`«${fila.nombre}» cambió mientras editabas (ahora vale ${formatearDolar(fila.valorAnterior)}): cerrá este cuadro y revisalo.`}
          </Alert>
        ))}
      </>
    )
  }

  return (
    <Dialog open onClose={cerrar} fullWidth maxWidth="md" aria-labelledby="titulo-guardar-cotizaciones">
      <TituloDialogo id="titulo-guardar-cotizaciones" onCerrar={cerrar}>Guardar cotizaciones</TituloDialogo>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="info">{ROTULO_SIN_APLICAR}</Alert>
          <Typography variant="s">Así cambian los tipos de dólar. Se guardan todos juntos y quedan en el historial.</Typography>
          {cuerpo}
          {error ? <Alert severity="error" role="alert">{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={cerrar} disabled={guardando}>Cancelar</Button>
        <Button variant="contained" disabled={!vista || guardando || conflictos.length > 0} onClick={() => void guardar()}>
          {guardando ? 'Guardando…' : requiereConfirmar ? 'Confirmar variación y guardar' : 'Guardar'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
