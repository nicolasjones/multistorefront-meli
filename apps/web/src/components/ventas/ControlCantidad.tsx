import { type KeyboardEvent, useState } from 'react'
import { IconButton, Stack, TextField } from '@mui/material'
import { MENSAJE_CANTIDAD_MOSTRADOR, parsearCantidadMostrador } from '../../lib/ventasMostrador'

export type Props = {
  cantidad: number
  producto: string
  deshabilitado?: boolean
  onCambiar: (cantidad: number) => void
}

// Cantidad de una línea de la venta de mostrador (F-VTA-42): «−», campo y «+». Lo escrito se guarda al salir del campo
// o con Enter; una cantidad inválida (vacía, 0, negativa o decimal) no se guarda y vuelve a la última válida.
export function ControlCantidad({ cantidad, producto, deshabilitado = false, onCambiar }: Props) {
  const [texto, setTexto] = useState<string | null>(null)
  const [invalida, setInvalida] = useState(false)

  function confirmar() {
    if (texto === null) return
    const valor = parsearCantidadMostrador(texto)
    setTexto(null)
    if (valor === null) {
      setInvalida(true)
      return
    }
    setInvalida(false)
    if (valor !== cantidad) onCambiar(valor)
  }

  function alTeclear(evento: KeyboardEvent) {
    if (evento.key === 'Enter') {
      evento.preventDefault()
      confirmar()
    }
  }

  return (
    <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="flex-end">
      <IconButton size="small" aria-label={`Restar uno a ${producto}`} disabled={deshabilitado || cantidad <= 1} onClick={() => onCambiar(cantidad - 1)}>
        −
      </IconButton>
      <TextField
        size="small"
        value={texto ?? String(cantidad)}
        disabled={deshabilitado}
        error={invalida}
        helperText={invalida ? MENSAJE_CANTIDAD_MOSTRADOR : undefined}
        onChange={(evento) => { setTexto(evento.target.value); setInvalida(false) }}
        onBlur={confirmar}
        onKeyDown={alTeclear}
        slotProps={{ htmlInput: { 'aria-label': 'Cantidad', inputMode: 'numeric', style: { textAlign: 'center', width: '4.5em' } } }}
      />
      <IconButton size="small" aria-label={`Sumar uno a ${producto}`} disabled={deshabilitado} onClick={() => onCambiar(cantidad + 1)}>
        +
      </IconButton>
    </Stack>
  )
}
