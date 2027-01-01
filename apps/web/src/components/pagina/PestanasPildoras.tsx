import { Tab, Tabs } from '@mui/material'
import { tokens } from '../../tema/tokens'

type Props<T extends string> = {
  etiqueta: string
  valor: T
  pestanas: ReadonlyArray<{ valor: T; etiqueta: string }>
  onCambiar: (valor: T) => void
  // id del panel que controlan; cada pestaña queda como `pestana-<valor>`.
  idPanel: string
}

// Pestañas de vista dibujadas como píldoras (`.chip.btn` del prototipo). Siguen siendo pestañas (`tablist`/`tab`), con teclado.
export function PestanasPildoras<T extends string>({ etiqueta, valor, pestanas, onCambiar, idPanel }: Props<T>) {
  return (
    <Tabs
      value={valor}
      onChange={(_, nuevo: T) => onCambiar(nuevo)}
      aria-label={etiqueta}
      variant="scrollable"
      scrollButtons={false}
      sx={{
        border: 0,
        '& .MuiTabs-list': { gap: 0.75 },
        '& .MuiTabs-indicator': { display: 'none' },
        '& .MuiTab-root': {
          minWidth: 0,
          height: tokens.forma.altoBotonChico,
          py: 0,
          px: 1.75,
          fontSize: 13,
          border: `1px solid ${tokens.color.borde}`,
          borderRadius: `${tokens.forma.radioEtiqueta}px`,
          backgroundColor: tokens.color.superficie,
          color: tokens.color.texto,
          '&.Mui-selected': { backgroundColor: tokens.color.texto, color: tokens.color.superficie, borderColor: tokens.color.texto },
        },
      }}
    >
      {pestanas.map((p) => <Tab key={p.valor} value={p.valor} label={p.etiqueta} id={`pestana-${p.valor}`} aria-controls={idPanel} />)}
    </Tabs>
  )
}
