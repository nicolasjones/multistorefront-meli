import { useRef, useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, TextField, Typography } from '@mui/material'
import { TituloDialogo } from '../base/TituloDialogo'
import { LARGO_MAXIMO_MOTIVO_REAPERTURA, mensajeDeErrorCierreCaja, validarMotivoReapertura } from '../../lib/cierreCaja'

type Props = {
  open: boolean
  accion: 'cerrar' | 'reabrir'
  empresa: string
  // Fecha legible del día que se reabre; al cerrar se omite: el día lo decide la base (zona de la organización).
  fecha?: string
  onCerrar: () => void
  // Ejecuta la RPC; si falla, el diálogo muestra el error sin cerrarse.
  // Al reabrir recibe el motivo (obligatorio).
  onConfirmar: (motivo: string) => Promise<void>
}

// Confirmación de «Cerrar caja» y «Reabrir» (F-VTA-33, FR-024). La base vuelve a verificar el rol.
export function CerrarCajaDialog({ open, accion, empresa, fecha, onCerrar, onConfirmar }: Props) {
  return (
    <Dialog open={open} onClose={onCerrar} fullWidth maxWidth="xs" aria-labelledby="titulo-cierre-caja">
      {/* El contenido se monta al abrir: cada apertura parte sin errores previos. */}
      <Contenido accion={accion} empresa={empresa} fecha={fecha} onCerrar={onCerrar} onConfirmar={onConfirmar} />
    </Dialog>
  )
}

function Contenido({ accion, empresa, fecha, onCerrar, onConfirmar }: Omit<Props, 'open'>) {
  const [enCurso, setEnCurso] = useState(false)
  // La guarda síncrona: dos clics seguidos llegan antes de que el estado deshabilite el botón.
  const enviando = useRef(false)
  const [error, setError] = useState<string | null>(null)
  const [motivo, setMotivo] = useState('')
  const [errorMotivo, setErrorMotivo] = useState<string | null>(null)
  const cerrando = accion === 'cerrar'

  const confirmar = async () => {
    // El doble clic no envía dos veces: el botón se deshabilita y la guarda corta el segundo.
    if (enviando.current) return
    if (!cerrando) {
      const mensaje = validarMotivoReapertura(motivo)
      setErrorMotivo(mensaje)
      if (mensaje) return
    }
    enviando.current = true
    setEnCurso(true)
    setError(null)
    try {
      await onConfirmar(motivo)
    } catch (falla) {
      setError(mensajeDeErrorCierreCaja(
        falla,
        cerrando ? 'No pudimos cerrar la caja. Intentá de nuevo.' : 'No pudimos reabrir la caja. Intentá de nuevo.',
      ))
      enviando.current = false
      setEnCurso(false)
    }
  }

  return (
    <>
      <TituloDialogo id="titulo-cierre-caja" onCerrar={enCurso ? undefined : onCerrar}>
        {cerrando ? 'Cerrar caja' : 'Reabrir caja'}
      </TituloDialogo>
      <DialogContent>
        <Typography variant="body2">
          {cerrando
            ? `Vas a cerrar la caja de ${empresa} de hoy (según la zona horaria de la organización). Se resumen los cobros del día por forma de pago y cuenta, y no se podrán registrar ni modificar cobros de ese día hasta reabrirla.`
            : `Vas a reabrir la caja de ${empresa} del ${fecha}. Se podrán registrar y modificar cobros de ese día; al volver a cerrarla se rehace el resumen.`}
        </Typography>
        {cerrando ? null : (
          <TextField
            label="Motivo de la reapertura"
            value={motivo}
            onChange={(e) => { setMotivo(e.target.value); setErrorMotivo(null) }}
            required
            fullWidth
            multiline
            minRows={2}
            margin="normal"
            disabled={enCurso}
            error={errorMotivo !== null}
            helperText={errorMotivo ?? `Queda registrado en el cierre y en la actividad: no escribas datos personales de clientes. Hasta ${LARGO_MAXIMO_MOTIVO_REAPERTURA} caracteres.`}
            slotProps={{ htmlInput: { maxLength: LARGO_MAXIMO_MOTIVO_REAPERTURA } }}
          />
        )}
        {error ? <Alert severity="error" role="alert" sx={{ mt: 2 }}>{error}</Alert> : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onCerrar} disabled={enCurso}>Cancelar</Button>
        <Button variant="contained" onClick={() => void confirmar()} disabled={enCurso}>
          {cerrando ? 'Cerrar caja' : 'Reabrir'}
        </Button>
      </DialogActions>
    </>
  )
}
