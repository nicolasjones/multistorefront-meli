import { type KeyboardEvent, useRef, useState } from 'react'
import { IconButton, Stack, TextField } from '@mui/material'
import { CANTIDAD_MAXIMA_MOSTRADOR, MENSAJE_CANTIDAD_MOSTRADOR, parsearCantidadMostrador } from '../../lib/ventasMostrador'

export type CambioCantidad = { cantidad: number } | { delta: number }

export type Props = {
  cantidad: number
  producto: string
  deshabilitado?: boolean
  onCambiar: (cambio: CambioCantidad) => void
}

// Cantidad de una línea de la venta de mostrador (F-VTA-42): «−», campo y «+». «−» y «+» mandan un cambio relativo (la pantalla lo
// aplica sobre la cantidad vigente de la venta). Lo escrito se guarda al salir del campo o con Enter; una cantidad inválida (vacía, 0,
// negativa o decimal) no se guarda y vuelve a la última válida.
export function ControlCantidad({ cantidad, producto, deshabilitado = false, onCambiar }: Props) {
  const [texto, setTexto] = useState<string | null>(null)
  const [invalida, setInvalida] = useState(false)
  // Espejo síncrono del texto editado: Enter y blur seguidos (antes del re-render) guardan una sola vez.
  const editado = useRef<string | null>(null)

  function confirmar() {
    const escrito = editado.current
    if (escrito === null) return
    editado.current = null
    const valor = parsearCantidadMostrador(escrito)
    setTexto(null)
    if (valor === null) {
      setInvalida(true)
      return
    }
    setInvalida(false)
    if (valor !== cantidad) onCambiar({ cantidad: valor })
  }

  function alTeclear(evento: KeyboardEvent) {
    if (evento.key === 'Enter') {
      evento.preventDefault()
      confirmar()
    }
  }

  return (
    <Stack direction="row" spacing={0.5} alignItems="center" justifyContent="flex-end">
      <IconButton size="small" aria-label={`Restar uno a ${producto}`} disabled={deshabilitado || cantidad <= 1} onClick={() => onCambiar({ delta: -1 })}>
        −
      </IconButton>
      <TextField
        size="small"
        value={texto ?? String(cantidad)}
        disabled={deshabilitado}
        error={invalida}
        helperText={invalida ? MENSAJE_CANTIDAD_MOSTRADOR : undefined}
        onChange={(evento) => { editado.current = evento.target.value; setTexto(evento.target.value); setInvalida(false) }}
        onBlur={confirmar}
        onKeyDown={alTeclear}
        sx={{ width: (tema) => tema.spacing(10), '& input': { textAlign: 'center' } }}
        slotProps={{ htmlInput: { 'aria-label': 'Cantidad', inputMode: 'numeric' } }}
      />
      <IconButton size="small" aria-label={`Sumar uno a ${producto}`} disabled={deshabilitado || cantidad >= CANTIDAD_MAXIMA_MOSTRADOR} onClick={() => onCambiar({ delta: 1 })}>
        +
      </IconButton>
    </Stack>
  )
}
