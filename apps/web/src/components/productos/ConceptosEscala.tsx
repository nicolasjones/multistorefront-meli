import { useState } from 'react'
import { Button } from '@mui/material'
import { useConceptosEscala } from '../../hooks/useConceptosEscala'
import { DialogoConceptosEscala } from './DialogoConceptosEscala'

type Props = { soloLectura: boolean; onCerrar?: () => void }

// El catálogo se carga recién al abrir: este componente solo existe mientras el diálogo está abierto.
function DialogoAbierto({ soloLectura, onCerrar }: Props & { onCerrar: () => void }) {
  const { conceptos, cargando, hayError, escribiendo, recargar, guardar, eliminar, aplicarCambio, contarImpacto, listarImpacto } = useConceptosEscala(true)
  return (
    <DialogoConceptosEscala
      open
      onCerrar={onCerrar}
      conceptos={conceptos}
      soloLectura={soloLectura}
      cargando={cargando}
      hayError={hayError}
      escribiendo={escribiendo}
      onReintentar={() => void recargar()}
      onReleer={recargar}
      onGuardar={guardar}
      onEliminar={eliminar}
      onContarImpacto={contarImpacto}
      onListarImpacto={listarImpacto}
      onAplicarCambio={aplicarCambio}
    />
  )
}

// Acceso «Conceptos…» de la ficha del producto (ProductoEditar.dc.html).
export function ConceptosEscala({ soloLectura, onCerrar }: Props) {
  const [abierto, setAbierto] = useState(false)
  return (
    <>
      <Button variant="text" color="inherit" size="small" sx={{ alignSelf: 'flex-start' }} onClick={() => setAbierto(true)}>Conceptos…</Button>
      {abierto ? <DialogoAbierto soloLectura={soloLectura} onCerrar={() => { setAbierto(false); onCerrar?.() }} /> : null}
    </>
  )
}
