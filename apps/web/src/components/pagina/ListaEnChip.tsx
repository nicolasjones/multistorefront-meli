import { useRef, useState, type KeyboardEvent } from 'react'
import { Box, Button, MenuItem, MenuList, Popover, TextField, Typography } from '@mui/material'
import ArrowDropDownIcon from '@mui/icons-material/ArrowDropDown'

export type OpcionEnChip = { id: string; nombre: string }

type Props<T extends OpcionEnChip> = {
  // Nombre accesible del botón y de la lista; el texto visible del botón es lo elegido.
  etiqueta: string
  texto: string
  valorId: string | null
  opciones: ReadonlyArray<T>
  placeholderBusqueda: string
  onBuscar: (texto: string) => void
  onElegir: (opcion: T) => void
  // Con `onAgregar` se ofrece «+ Agregar «X»» cuando lo escrito no existe.
  onAgregar?: (nombre: string) => void
  mensajeError?: string
  cargando?: boolean
  ancho?: number
  anchoBoton?: number
}

// Lista del prototipo detrás de un botón en forma de chip: buscador, opciones y, si se puede, alta del texto escrito.
export function ListaEnChip<T extends OpcionEnChip>({
  etiqueta, texto, valorId, opciones, placeholderBusqueda, onBuscar, onElegir, onAgregar, mensajeError, cargando = false, ancho = 300, anchoBoton = 0,
}: Props<T>) {
  const [ancla, setAncla] = useState<HTMLElement | null>(null)
  const [busqueda, setBusqueda] = useState('')
  const lista = useRef<HTMLUListElement>(null)
  const nuevo = busqueda.trim()
  const existe = nuevo !== '' && opciones.some((opcion) => opcion.nombre.trim().toLowerCase() === nuevo.toLowerCase())

  const escribir = (valor: string) => {
    setBusqueda(valor)
    onBuscar(valor)
  }
  const cerrar = () => {
    setAncla(null)
    escribir('')
  }
  const alTeclear = (evento: KeyboardEvent) => {
    if (evento.key !== 'ArrowDown') return
    evento.preventDefault()
    lista.current?.querySelector<HTMLElement>('[role="option"]')?.focus()
  }

  return (
    <>
      <Button
        type="button"
        variant="outlined"
        color="inherit"
        size="small"
        aria-label={`${etiqueta}: ${texto}`}
        aria-haspopup="listbox"
        aria-expanded={ancla !== null}
        endIcon={<ArrowDropDownIcon />}
        onClick={(evento) => setAncla(evento.currentTarget)}
        sx={{ borderRadius: 999, borderColor: 'divider', bgcolor: 'background.paper', justifyContent: 'space-between', textTransform: 'none', minWidth: anchoBoton }}
      >
        {texto}
      </Button>
      <Popover
        open={ancla !== null}
        anchorEl={ancla}
        onClose={cerrar}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
        slotProps={{ paper: { sx: { width: ancho, maxWidth: 'calc(100vw - 32px)', p: 1, mt: 0.5 } } }}
      >
        <TextField
          autoFocus
          fullWidth
          size="small"
          placeholder={placeholderBusqueda}
          value={busqueda}
          onChange={(evento) => escribir(evento.target.value)}
          onKeyDown={alTeclear}
          slotProps={{ htmlInput: { 'aria-label': `${placeholderBusqueda}: ${etiqueta}` } }}
          sx={{ mb: 0.75 }}
        />
        <Box sx={{ maxHeight: 230, overflow: 'auto' }}>
          <MenuList ref={lista} role="listbox" aria-label={etiqueta} aria-busy={cargando} dense disablePadding>
            {opciones.map((opcion) => (
              <MenuItem
                key={opcion.id}
                role="option"
                aria-selected={opcion.id === valorId}
                selected={opcion.id === valorId}
                onClick={() => { onElegir(opcion); cerrar() }}
                sx={{ whiteSpace: 'normal' }}
              >
                {opcion.nombre}
              </MenuItem>
            ))}
          </MenuList>
        </Box>
        {mensajeError ? <Typography variant="xs" color="error" component="p" sx={{ p: 1 }}>{mensajeError}</Typography> : null}
        {onAgregar && !existe ? (
          <Button
            type="button"
            fullWidth
            onClick={() => { if (nuevo === '') return; onAgregar(nuevo); cerrar() }}
            sx={{ justifyContent: 'flex-start', textTransform: 'none', borderTop: 1, borderColor: 'divider', borderRadius: 0 }}
          >
            {nuevo === '' ? '+ Agregar (escribí el nombre arriba)' : `+ Agregar «${nuevo}»`}
          </Button>
        ) : null}
      </Popover>
    </>
  )
}
