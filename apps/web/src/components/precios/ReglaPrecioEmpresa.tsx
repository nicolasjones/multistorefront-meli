import type { ChangeEvent } from 'react'
import { Link as RouterLink } from 'react-router'
import { Box, Button, InputAdornment, Stack, TextField, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import {
  AYUDA_AJUSTE,
  BASES_REGLA,
  TEXTO_REDONDEO,
  type BaseRegla,
  type Cotizacion,
  formatearFechaCotizacion,
  formatearPesosPrecio,
} from '../../lib/precios'
import { formatearCotizacion } from '../../lib/cotizacion'
import { AYUDA_IVA_EMPRESA } from '../../lib/iva'
import { AYUDA_MARGEN_MINIMO_EMPRESA } from '../../lib/margenMinimo'
import { SOLO_LECTORES } from '../base/solo-lectores'

// Producto de muestra con su neto y su final para el texto de ejemplo del interruptor (viene de la
// vista previa del servidor; null si la muestra no trae un precio con IVA).
export type EjemploIva = { nombre: string; netoArs: number; finalArs: number }

type Props = {
  nombreEmpresa: string
  base: BaseRegla
  ajuste: string
  errorAjuste?: string
  onBase: (base: BaseRegla) => void
  onAjuste: (event: ChangeEvent<HTMLInputElement>) => void
  mostrarConIva: boolean
  onMostrarConIva: (mostrarConIva: boolean) => void
  // F-PRE-31: «Margen mínimo» de la empresa (% sobre el costo; vacío = sin mínimo). Solo `empresas` = edición lo escribe.
  margenMinimo: string
  errorMargenMinimo?: string
  onMargenMinimo: (event: ChangeEvent<HTMLInputElement>) => void
  ejemplo: EjemploIva | null
  soloLectura: boolean
  cotizacion: Cotizacion | null
  cargandoCotizacion: boolean
  errorCotizacion: boolean
  // F-PRE-06, FR-010: «La general del sistema» o «La de <Empresa>» según el alcance de la cotización.
  cotizacionQueUsa?: string
  // Con acceso a «Cotización del dólar», `Cotización →` lleva a /cotizacion; sin él queda deshabilitado.
  puedeAbrirCotizacion?: boolean
}

// Bloques «Precio de venta de <Empresa>» y «Moneda y cotización» de la pestaña «Precios y moneda»
// (F-PRE-07, FR-012; StorePrecios.dc.html). Es presentación pura: el estado y el guardado viven
// en la pantalla. «Precios que ve el cliente» (IVA, F-PRE-12 FR-022) elige qué importe ve el cliente.
export function ReglaPrecioEmpresa({
  nombreEmpresa, base, ajuste, errorAjuste, onBase, onAjuste, mostrarConIva, onMostrarConIva, margenMinimo, errorMargenMinimo, onMargenMinimo, ejemplo, soloLectura, cotizacion, cargandoCotizacion, errorCotizacion, cotizacionQueUsa = 'La general del sistema', puedeAbrirCotizacion = false,
}: Props) {
  const fecha = cotizacion ? formatearFechaCotizacion(cotizacion.fecha) : ''
  let textoDolar: string
  if (errorCotizacion) textoDolar = 'No pudimos cargar la cotización. Recargá la página.'
  else if (cargandoCotizacion) textoDolar = 'Cargando la cotización…'
  else if (cotizacion) {
    textoDolar = `Dólar vigente ${formatearCotizacion(cotizacion.valor)}${fecha ? ` (${fecha})` : ''}. Los productos en USD se convierten con este valor.`
  } else textoDolar = 'Cargá la cotización: sin ella los productos en USD no tienen precio en pesos.'

  return (
    <Stack spacing={2}>
      <Box component="section" aria-labelledby="regla-precio-titulo" sx={{ p: 2.5, border: 1, borderColor: 'divider', borderRadius: 2 }}>
        <Typography id="regla-precio-titulo" component="h2" variant="h6" sx={{ mb: 2 }}>
          Precio de venta de {nombreEmpresa}
        </Typography>
        <Stack spacing={2}>
          <Box>
            <Typography id="regla-base-etiqueta" variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>Base</Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              color="primary"
              value={base}
              aria-labelledby="regla-base-etiqueta"
              disabled={soloLectura}
              onChange={(_evento, valor: BaseRegla | null) => {
                if (valor) onBase(valor)
              }}
            >
              {BASES_REGLA.map((opcion) => (
                <ToggleButton key={opcion.valor} value={opcion.valor}>{opcion.etiqueta}</ToggleButton>
              ))}
            </ToggleButtonGroup>
          </Box>
          {base === 'central_ajuste' ? (
            <TextField
              label="Ajuste sobre el precio central"
              value={ajuste}
              onChange={onAjuste}
              error={Boolean(errorAjuste)}
              helperText={errorAjuste ?? AYUDA_AJUSTE}
              disabled={soloLectura}
              slotProps={{
                input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
                htmlInput: { inputMode: 'decimal' },
              }}
              sx={{ maxWidth: 180 }}
            />
          ) : null}
          <TextField label="Redondeo" value={TEXTO_REDONDEO} disabled sx={{ maxWidth: 360 }} />
          <TextField
            label="Margen mínimo"
            value={margenMinimo}
            onChange={onMargenMinimo}
            error={Boolean(errorMargenMinimo)}
            helperText={errorMargenMinimo ?? AYUDA_MARGEN_MINIMO_EMPRESA}
            disabled={soloLectura}
            autoComplete="off"
            placeholder="Sin mínimo"
            slotProps={{
              input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
              htmlInput: { inputMode: 'decimal' },
              // La etiqueta queda arriba para que «Sin mínimo» se vea con el campo vacío.
              inputLabel: { shrink: true },
            }}
            sx={{ maxWidth: 240 }}
          />
          <Box>
            <Typography id="regla-iva-etiqueta" variant="body2" sx={{ fontWeight: 600, mb: 0.5 }}>Precios que ve el cliente</Typography>
            <ToggleButtonGroup
              exclusive
              size="small"
              color="primary"
              value={mostrarConIva ? 'con' : 'sin'}
              aria-labelledby="regla-iva-etiqueta"
              disabled={soloLectura}
              onChange={(_evento, valor: 'con' | 'sin' | null) => {
                if (valor) onMostrarConIva(valor === 'con')
              }}
            >
              <ToggleButton value="sin">Sin IVA</ToggleButton>
              <ToggleButton value="con">Con IVA incluido</ToggleButton>
            </ToggleButtonGroup>
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.75 }}>
              {AYUDA_IVA_EMPRESA}
              {ejemplo
                ? ` Con IVA incluido, ${ejemplo.nombre} se vería a ${formatearPesosPrecio(ejemplo.finalArs)} en lugar de ${formatearPesosPrecio(ejemplo.netoArs)}.`
                : ''}
            </Typography>
          </Box>
          <Typography variant="caption" color="text.secondary">
            Los productos con <b>precio propio</b> en esta empresa ignoran el ajuste. Se cargan al editar el producto, en «Precio propio por empresa».
          </Typography>
        </Stack>
      </Box>

      <Box component="section" aria-labelledby="moneda-cotizacion-titulo" sx={{ p: 2.5, border: 1, borderColor: 'divider', borderRadius: 2 }}>
        <Typography id="moneda-cotizacion-titulo" component="h2" variant="h6" sx={{ mb: 2 }}>Moneda y cotización</Typography>
        <Stack spacing={1.5}>
          <Stack direction={{ xs: 'column', sm: 'row' }} spacing={2}>
            <TextField label="Moneda de la tienda" value="ARS · Peso argentino" disabled fullWidth />
            <TextField label="Cotización que usa" value={cotizacionQueUsa} disabled fullWidth />
          </Stack>
          <Stack direction="row" spacing={1.5} alignItems="center" sx={{ p: 1.5, bgcolor: 'action.hover', borderRadius: 2 }}>
            <Typography variant="body2" sx={{ flex: 1 }}>{textoDolar}</Typography>
            {puedeAbrirCotizacion ? (
              <Button size="small" component={RouterLink} to="/cotizacion">Cotización →</Button>
            ) : (
              <>
                <Button size="small" disabled aria-describedby="cotizacion-pendiente">Cotización →</Button>
                <Box id="cotizacion-pendiente" component="span" sx={SOLO_LECTORES}>Tu rol no tiene acceso a la cotización del dólar</Box>
              </>
            )}
          </Stack>
        </Stack>
      </Box>
    </Stack>
  )
}
