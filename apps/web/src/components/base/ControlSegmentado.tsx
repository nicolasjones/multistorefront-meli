import { ToggleButton, ToggleButtonGroup } from '@mui/material'
import { tokens } from '../../tema/tokens'

type Props<T extends string> = {
  etiqueta: string
  valor: T
  opciones: ReadonlyArray<{ valor: T; etiqueta: string }>
  onCambiar: (valor: T) => void
}

// Control segmentado del prototipo (`.seg`): opciones pegadas dentro de un mismo borde y una sola marcada. A diferencia de
// las píldoras del tema (`.chip.btn`), es para elegir una vista o un orden, no para filtrar.
export function ControlSegmentado<T extends string>({ etiqueta, valor, opciones, onCambiar }: Props<T>) {
  return (
    <ToggleButtonGroup
      exclusive
      size="small"
      aria-label={etiqueta}
      value={valor}
      onChange={(_, nuevo: T | null) => { if (nuevo) onCambiar(nuevo) }}
      sx={{
        alignSelf: 'flex-start',
        maxWidth: '100%',
        overflowX: 'auto',
        gap: 0,
        border: `1px solid ${tokens.color.borde}`,
        borderRadius: `${tokens.forma.radioSegmentado}px`,
        backgroundColor: tokens.color.superficie,
        '& .MuiToggleButtonGroup-grouped.MuiToggleButton-root': {
          border: '0 !important',
          borderRadius: '0 !important',
          height: tokens.forma.altoSegmentado,
          color: tokens.color.textoSecundario,
          whiteSpace: 'nowrap',
          flexShrink: 0,
          '&.Mui-selected': { color: tokens.color.superficie },
        },
      }}
    >
      {opciones.map((opcion) => <ToggleButton key={opcion.valor} value={opcion.valor}>{opcion.etiqueta}</ToggleButton>)}
    </ToggleButtonGroup>
  )
}
