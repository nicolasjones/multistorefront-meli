import type { ChangeEvent, Ref } from 'react'
import { InputAdornment, TextField } from '@mui/material'
import { AYUDA_MARGEN_MINIMO_PRODUCTO } from '../../lib/margenMinimo'

type Props = {
  valor: string
  error?: string
  onCambiar: (event: ChangeEvent<HTMLInputElement>) => void
  inputRef?: Ref<HTMLInputElement>
  // Sin edición de productos el campo se ve pero no se escribe (el servidor también lo rechaza).
  soloLectura?: boolean
  deshabilitado?: boolean
}

// Campo «Margen mínimo» del producto (MSF-1089, F-PRE-31), junto a «Descuento por monto». No hay prototipo (D25).
// Es ganancia mínima SOBRE EL COSTO (no sobre el precio). Vacío = rige el mínimo de cada empresa; 0 % = no vender bajo
// el costo. Es del producto (de toda la organización), no de una tienda.
export function MargenMinimoProducto({ valor, error, onCambiar, inputRef, soloLectura = false, deshabilitado = false }: Props) {
  return (
    <TextField
      label="Margen mínimo"
      value={valor}
      onChange={onCambiar}
      error={Boolean(error)}
      helperText={error ?? AYUDA_MARGEN_MINIMO_PRODUCTO}
      inputRef={inputRef}
      autoComplete="off"
      disabled={soloLectura || deshabilitado}
      placeholder="Rige el de la empresa"
      slotProps={{
        htmlInput: { inputMode: 'decimal' },
        input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
      }}
      sx={{ width: { xs: '100%', sm: 320 } }}
    />
  )
}
