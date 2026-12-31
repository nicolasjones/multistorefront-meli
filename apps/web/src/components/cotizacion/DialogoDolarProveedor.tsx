import { useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, InputAdornment, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { TituloDialogo } from '../base/TituloDialogo'
import type { ResultadoAsignacion } from '../../hooks/useProveedoresDolar'
import { caracteresDelCampoDolar, parsearCotizacion } from '../../lib/cotizacion'
import {
  AVISO_CAMBIO_MONEDA,
  AVISO_MONEDA_PESOS,
  MENSAJE_VALOR_PROPIO_INVALIDO,
  ROTULO_SIN_APLICAR,
  type MonedaCosto,
  type ParametrosAsignacion,
  type ProveedorDolar,
  type TipoDolar,
  formatearDolar,
} from '../../lib/cotizacionProveedor'

type Props = {
  proveedor: ProveedorDolar
  // Solo los tipos activos se ofrecen (R5).
  tipos: TipoDolar[]
  valorGeneral: number | null
  onCerrar: () => void
  onAplicado: () => void
  onAsignar: (parametros: ParametrosAsignacion) => Promise<ResultadoAsignacion>
}

const GENERAL = 'general'
const PROPIO = 'propio'

function seleccionInicial(proveedor: ProveedorDolar): string {
  if (proveedor.dolarModo === 'propio') return PROPIO
  if (proveedor.dolarModo === 'tipo' && proveedor.tipoDolarId) return proveedor.tipoDolarId
  return GENERAL
}

// «Moneda y dólar de …» (F-PRE-16, FR-002; CotizacionProveedor.dc.html). Moneda de costo, dólar que usa (General, un
// tipo activo o «Propio») y avisos. Sin vista previa de costos (llega con F-PRE-17) y sin efecto en los precios hasta
// F-PRE-18: se rotula «Todavía no se aplica a los precios». Si la base exige confirmar (variación mayor al umbral o
// cambio de moneda con productos en USD) se muestra su alerta y «Aplicar» pasa a «Confirmar y aplicar». El dueño lo
// MONTA al abrir y lo desmonta al cerrar (también al cambiar de empresa), así nunca guarda datos de la anterior.
export function DialogoDolarProveedor({ proveedor, tipos, valorGeneral, onCerrar, onAplicado, onAsignar }: Props) {
  const [moneda, setMoneda] = useState<MonedaCosto>(proveedor.monedaCosto)
  const [seleccion, setSeleccion] = useState(() => seleccionInicial(proveedor))
  const [valorPropio, setValorPropio] = useState(() => (proveedor.dolarModo === 'propio' && proveedor.valor !== null ? String(proveedor.valor).replace('.', ',') : ''))
  const [mensaje, setMensaje] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [pideConfirmar, setPideConfirmar] = useState(false)
  const [enviando, setEnviando] = useState(false)

  const opciones = [
    { clave: GENERAL, etiqueta: valorGeneral === null ? 'General' : `General · ${formatearDolar(valorGeneral)}` },
    ...tipos.map((tipo) => ({ clave: tipo.id, etiqueta: `${tipo.nombre} · ${formatearDolar(tipo.valor)}` })),
    { clave: PROPIO, etiqueta: 'Propio' },
  ]
  // Un tipo ya desactivado que el proveedor todavía apunta (no debería ocurrir: D9) se muestra para no ocultarlo.
  const tipoActual = proveedor.tipoDolarId
  if (tipoActual && !tipos.some((tipo) => tipo.id === tipoActual) && proveedor.dolarModo === 'tipo') {
    opciones.splice(1, 0, { clave: tipoActual, etiqueta: proveedor.tipoDolarNombre ?? 'Tipo de dólar' })
  }

  const cambioDeSeleccion = () => {
    setPideConfirmar(false)
    setError(null)
    setMensaje(null)
  }

  const aplicar = async () => {
    if (enviando) return
    let modo: ParametrosAsignacion['modo'] = 'general'
    let tipoDolarId: string | null = null
    let valorNumero: number | null = null
    if (moneda === 'USD') {
      if (seleccion === PROPIO) {
        valorNumero = parsearCotizacion(valorPropio)
        if (valorNumero === null) {
          setMensaje(MENSAJE_VALOR_PROPIO_INVALIDO)
          return
        }
        modo = 'propio'
      } else if (seleccion !== GENERAL) {
        modo = 'tipo'
        tipoDolarId = seleccion
      }
    }
    setEnviando(true)
    setError(null)
    setMensaje(null)
    const resultado = await onAsignar({ proveedorId: proveedor.proveedorId, moneda, modo, tipoDolarId, valorPropio: valorNumero, confirmar: pideConfirmar })
    setEnviando(false)
    if (resultado.ok) {
      onAplicado()
      return
    }
    if (resultado.requiereConfirmar) {
      setPideConfirmar(true)
      setMensaje(resultado.mensaje)
      return
    }
    setPideConfirmar(false)
    setError(resultado.mensaje)
  }

  const cerrar = () => { if (!enviando) onCerrar() }

  return (
    <Dialog open onClose={cerrar} fullWidth maxWidth="md" aria-labelledby="titulo-dolar-proveedor">
      <TituloDialogo id="titulo-dolar-proveedor" onCerrar={cerrar}>{`Moneda y dólar de ${proveedor.nombre}`}</TituloDialogo>
      <DialogContent>
        <Stack spacing={2} sx={{ pt: 1 }}>
          <Alert severity="info">{ROTULO_SIN_APLICAR}</Alert>
          <Stack spacing={0.75}>
            <Typography variant="s" sx={{ fontWeight: 600 }}>Moneda de costo</Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              value={moneda}
              aria-label="Moneda de costo"
              onChange={(_, nueva: MonedaCosto | null) => { if (nueva) { setMoneda(nueva); cambioDeSeleccion() } }}
            >
              <ToggleButton value="USD">Dólares</ToggleButton>
              <ToggleButton value="ARS">Pesos</ToggleButton>
            </ToggleButtonGroup>
          </Stack>
          {moneda !== proveedor.monedaCosto ? <Alert severity="warning">{AVISO_CAMBIO_MONEDA}</Alert> : null}
          {moneda === 'ARS' ? <Alert severity="info">{AVISO_MONEDA_PESOS}</Alert> : (
            <Stack spacing={1}>
              <Typography variant="s" sx={{ fontWeight: 600 }}>Dólar que usa</Typography>
              <ToggleButtonGroup
                exclusive
                size="small"
                value={seleccion}
                aria-label="Dólar que usa"
                sx={{ flexWrap: 'wrap' }}
                onChange={(_, nueva: string | null) => { if (nueva) { setSeleccion(nueva); cambioDeSeleccion() } }}
              >
                {opciones.map((opcion) => <ToggleButton key={opcion.clave} value={opcion.clave}>{opcion.etiqueta}</ToggleButton>)}
              </ToggleButtonGroup>
              {seleccion === PROPIO ? (
                <TextField
                  label="Valor propio (pesos por dólar)"
                  size="small"
                  value={valorPropio}
                  slotProps={{ input: { startAdornment: <InputAdornment position="start">$</InputAdornment> }, htmlInput: { inputMode: 'decimal' } }}
                  onChange={(evento) => { setValorPropio(caracteresDelCampoDolar(evento.target.value)); cambioDeSeleccion() }}
                  sx={{ maxWidth: 320 }}
                />
              ) : null}
            </Stack>
          )}
          {mensaje ? <Alert severity={pideConfirmar ? 'warning' : 'info'} role={pideConfirmar ? 'alert' : undefined}>{mensaje}</Alert> : null}
          {error ? <Alert severity="error">{error}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button onClick={cerrar} disabled={enviando}>Cancelar</Button>
        <Button variant="contained" disabled={enviando} onClick={() => void aplicar()}>
          {enviando ? 'Aplicando…' : pideConfirmar ? 'Confirmar y aplicar' : 'Aplicar'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
