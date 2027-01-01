import type { ChangeEvent, Ref } from 'react'
import { Box, InputAdornment, TextField, Typography } from '@mui/material'

type Props = {
  valor: string
  error?: string
  onCambiar: (event: ChangeEvent<HTMLInputElement>) => void
  inputRef?: Ref<HTMLInputElement>
  // Sin edición de productos el campo se ve pero no se escribe (el servidor también lo rechaza).
  soloLectura?: boolean
  deshabilitado?: boolean
}

// Tarjeta «Descuento por monto» de la ficha de producto (MSF-1088, F-PRE-30): un solo campo, «Descuento máximo».
// Vacío = sin máximo; 0 % = el producto no admite descuento. Es del producto (de toda la organización), no de una tienda.
export function DescuentoMaximoProducto({ valor, error, onCambiar, inputRef, soloLectura = false, deshabilitado = false }: Props) {
  return (
    <Box component="section" aria-labelledby="descuento-maximo-titulo">
      <Typography id="descuento-maximo-titulo" variant="t3" component="h2">Descuento por monto</Typography>
      <Typography variant="s" component="p" sx={{ mt: 0.5, mb: 1.5 }}>
        Si el total de la compra da un descuento mayor, este producto no pasa del máximo.
      </Typography>
      <TextField
        label="Descuento máximo"
        value={valor}
        onChange={onCambiar}
        error={Boolean(error)}
        helperText={error ?? 'Vacío: recibe el descuento completo. 0 %: no admite descuento.'}
        inputRef={inputRef}
        autoComplete="off"
        disabled={soloLectura || deshabilitado}
        placeholder="Sin máximo"
        slotProps={{
          htmlInput: { inputMode: 'decimal' },
          // La etiqueta queda arriba para que «Sin máximo» se vea con el campo vacío, como en la maqueta.
          inputLabel: { shrink: true },
          input: { endAdornment: <InputAdornment position="end">%</InputAdornment> },
        }}
        sx={{ width: { xs: '100%', sm: 320 } }}
      />
    </Box>
  )
}
