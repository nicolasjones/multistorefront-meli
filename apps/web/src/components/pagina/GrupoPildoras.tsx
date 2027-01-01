import { Box, ToggleButton, ToggleButtonGroup, Typography } from '@mui/material'
import { tokens } from '../../tema/tokens'

export type OpcionPildora<T extends string> = { valor: T; etiqueta: string }

type Props<T extends string> = {
  etiqueta: string
  opciones: ReadonlyArray<OpcionPildora<T>>
  // null = ninguna marcada.
  valor: T | null
  onCambiar: (valor: T) => void
  deshabilitado?: boolean
}

// Grupo de píldoras con su rótulo, como lo dibuja el prototipo (`<p class="s">` + `.chip.btn`): una sola marcada. Volver a tocar la
// marcada la informa de nuevo (no la desmarca). Las píldoras salen del tema (`MuiToggleButton`). No es para elegir empresas:
// para eso están `FiltroEmpresa` y `SelectorEmpresas`.
export function GrupoPildoras<T extends string>({ etiqueta, opciones, valor, onCambiar, deshabilitado = false }: Props<T>) {
  return (
    <Box sx={{ minWidth: 0 }}>
      <Typography variant="s" component="p" sx={{ fontWeight: tokens.tipografia.pesoEnfasis, mb: 0.75 }}>{etiqueta}</Typography>
      <ToggleButtonGroup
        exclusive
        size="small"
        aria-label={etiqueta}
        value={valor}
        disabled={deshabilitado}
        onChange={(_, nuevo: T | null) => { const elegido = nuevo ?? valor; if (elegido !== null) onCambiar(elegido) }}
        sx={{ flexWrap: 'wrap' }}
      >
        {opciones.map((o) => <ToggleButton key={o.valor} value={o.valor}>{o.etiqueta}</ToggleButton>)}
      </ToggleButtonGroup>
    </Box>
  )
}
