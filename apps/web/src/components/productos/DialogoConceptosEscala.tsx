import { useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, InputAdornment, Stack, TextField, Typography } from '@mui/material'
import { TituloDialogo } from '../base/TituloDialogo'
import { EstadoCargaPagina, EstadoError, EstadoVacio } from '../estados/EstadosPagina'
import type { ResultadoEscrituraConcepto } from '../../hooks/useConceptosEscala'
import { AvisoCambioConcepto } from './AvisoCambioConcepto'
import {
  type ConceptoEscala,
  type DatosConcepto,
  type FilaImpacto,
  type ImpactoConcepto,
  type ModoCambioConcepto,
  MENSAJE_CONCEPTO_EN_USO,
  formatearPct,
  validarConcepto,
} from '../../lib/conceptosEscala'

type Props = {
  open: boolean
  onCerrar: () => void
  conceptos: ConceptoEscala[]
  soloLectura: boolean
  cargando: boolean
  hayError: boolean
  escribiendo: boolean
  onReintentar: () => void
  onGuardar: (id: string | null, datos: DatosConcepto) => Promise<ResultadoEscrituraConcepto>
  onEliminar: (id: string) => Promise<ResultadoEscrituraConcepto>
  // F-PRE-28: el cambio de unidades o % de un concepto en uso pasa por el aviso.
  onContarImpacto: (id: string, datos: DatosConcepto) => Promise<ImpactoConcepto>
  onListarImpacto: (id: string, datos: DatosConcepto, buscar: string, despues: string | null) => Promise<FilaImpacto[]>
  onAplicarCambio: (id: string, datos: DatosConcepto, actualizadoEn: string, modo: ModoCambioConcepto, productos: readonly string[]) => Promise<ResultadoEscrituraConcepto>
}

type FilaProps = {
  concepto: ConceptoEscala
  conceptos: ConceptoEscala[]
  soloLectura: boolean
  escribiendo: boolean
  onGuardar: Props['onGuardar']
  onEliminar: Props['onEliminar']
  onAviso: (mensaje: string | null) => void
  onCambioConAviso: (concepto: ConceptoEscala, datos: DatosConcepto) => void
}

function FilaConcepto({ concepto, conceptos, soloLectura, escribiendo, onGuardar, onEliminar, onAviso, onCambioConAviso }: FilaProps) {
  const [nombre, setNombre] = useState(concepto.nombre)
  const [unidades, setUnidades] = useState(String(concepto.unidades))
  const [pct, setPct] = useState(formatearPct(concepto.descuentoPct))
  const enUso = concepto.enUso > 0
  const cambiado = nombre.trim() !== concepto.nombre || unidades.trim() !== String(concepto.unidades) || pct.trim() !== formatearPct(concepto.descuentoPct)
  const motivoEliminar = `Lo usan ${concepto.enUso} producto${concepto.enUso === 1 ? '' : 's'}: no se puede eliminar.`

  const aplicar = async () => {
    const validacion = validarConcepto(nombre, unidades, pct, conceptos, concepto.id)
    if (!validacion.ok) {
      onAviso(validacion.mensaje)
      return
    }
    // Un concepto en uso que cambia unidades o %: antes de aplicar se avisa a cuántos productos afecta (F-PRE-28).
    if (enUso && (validacion.datos.unidades !== concepto.unidades || validacion.datos.descuentoPct !== concepto.descuentoPct)) {
      onAviso(null)
      onCambioConAviso(concepto, validacion.datos)
      return
    }
    const resultado = await onGuardar(concepto.id, validacion.datos)
    onAviso(resultado.ok ? null : resultado.mensaje)
  }

  const eliminar = async () => {
    const resultado = await onEliminar(concepto.id)
    onAviso(resultado.ok ? null : resultado.mensaje)
  }

  const lectura = soloLectura || escribiendo
  return (
    <Stack component="li" direction="row" useFlexGap flexWrap="wrap" spacing={1} sx={{ alignItems: 'flex-start', listStyle: 'none' }}>
      <TextField size="small" value={nombre} disabled={lectura} onChange={(evento) => setNombre(evento.target.value)} sx={{ flex: 1, minWidth: 160 }} slotProps={{ htmlInput: { 'aria-label': `Nombre de ${concepto.nombre}` } }} />
      <TextField size="small" value={unidades} disabled={lectura} onChange={(evento) => setUnidades(evento.target.value)} sx={{ width: 96 }} slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': `Unidades de ${concepto.nombre}` } }} />
      <TextField size="small" value={pct} disabled={lectura} onChange={(evento) => setPct(evento.target.value)} sx={{ width: 104 }} slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> }, htmlInput: { inputMode: 'decimal', 'aria-label': `Porcentaje general de ${concepto.nombre}` } }} />
      {soloLectura ? null : (
        <Stack direction="row" spacing={0.5} sx={{ alignItems: 'center' }}>
          {cambiado ? <Button size="small" variant="contained" disabled={escribiendo} aria-label={`Aplicar cambios de ${concepto.nombre}`} onClick={() => void aplicar()}>Aplicar</Button> : null}
          <Button size="small" color="inherit" disabled={escribiendo || enUso} aria-label={`Eliminar ${concepto.nombre}`} onClick={() => void eliminar()}>Eliminar</Button>
        </Stack>
      )}
      {enUso ? <Typography variant="xs" sx={{ width: '100%' }}>{`${motivoEliminar} ${soloLectura ? '' : MENSAJE_CONCEPTO_EN_USO}`.trim()}</Typography> : null}
    </Stack>
  )
}

// «Conceptos de escala» (F-PRE-26; ProductoEditar.dc.html): lista con Nombre, Unidades y % general, alta en la última fila, «Eliminar»
// deshabilitado si el concepto está en uso y «Listo». Sin permiso de edición solo se lee. Empresa activa: no aplica; el diálogo no
// depende de la empresa y no se cierra ni pierde lo escrito al cambiarla.
export function DialogoConceptosEscala({ open, onCerrar, conceptos, soloLectura, cargando, hayError, escribiendo, onReintentar, onGuardar, onEliminar, onContarImpacto, onListarImpacto, onAplicarCambio }: Props) {
  const [nombre, setNombre] = useState('')
  const [unidades, setUnidades] = useState('')
  const [pct, setPct] = useState('')
  const [aviso, setAviso] = useState<string | null>(null)
  // Concepto en uso cuyo cambio espera la decisión del aviso: se descarta al cancelar y no se escribe nada.
  const [cambioPendiente, setCambioPendiente] = useState<{ concepto: ConceptoEscala; datos: DatosConcepto } | null>(null)

  const agregar = async () => {
    const validacion = validarConcepto(nombre, unidades, pct, conceptos)
    if (!validacion.ok) {
      setAviso(validacion.mensaje)
      return
    }
    const resultado = await onGuardar(null, validacion.datos)
    if (!resultado.ok) {
      setAviso(resultado.mensaje)
      return
    }
    setAviso(null)
    setNombre('')
    setUnidades('')
    setPct('')
  }

  let contenido
  if (hayError) contenido = <EstadoError descripcion="No pudimos leer los conceptos de escala." reintentar={onReintentar} />
  else if (cargando && conceptos.length === 0) contenido = <EstadoCargaPagina lineas={2} />
  else if (conceptos.length === 0) contenido = <EstadoVacio titulo="Todavía no hay conceptos" descripcion={soloLectura ? 'Quien administra productos los puede crear.' : 'Agregá el primero abajo: por ejemplo, Caja x12.'} />
  else {
    contenido = (
      <Stack spacing={1.5}>
        <Stack direction="row" spacing={1} aria-hidden="true">
          <Typography variant="xs" sx={{ flex: 1, minWidth: 160 }}>Nombre</Typography>
          <Typography variant="xs" sx={{ width: 96 }}>Unidades</Typography>
          <Typography variant="xs" sx={{ width: 104 }}>% general</Typography>
        </Stack>
        <Stack component="ul" spacing={1.5} sx={{ m: 0, p: 0 }} aria-label="Conceptos de escala">
        {conceptos.map((concepto) => (
          <FilaConcepto
            key={`${concepto.id}:${concepto.nombre}:${concepto.unidades}:${concepto.descuentoPct}`}
            concepto={concepto}
            conceptos={conceptos}
            soloLectura={soloLectura}
            escribiendo={escribiendo}
            onGuardar={onGuardar}
            onEliminar={onEliminar}
            onAviso={setAviso}
            onCambioConAviso={(concepto, datos) => setCambioPendiente({ concepto, datos })}
          />
        ))}
        </Stack>
      </Stack>
    )
  }

  return (
    <Dialog open={open} onClose={onCerrar} fullWidth maxWidth="sm" aria-labelledby="titulo-conceptos-escala">
      <TituloDialogo id="titulo-conceptos-escala" onCerrar={onCerrar}>Conceptos de escala</TituloDialogo>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="s">Lo que cambies acá vale para todos los productos, salvo los que tengan un % propio.</Typography>
          {contenido}
          {soloLectura ? null : (
            <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1} sx={{ alignItems: 'flex-start' }}>
              <TextField size="small" value={nombre} placeholder="Nombre, ej.: Caja x12" disabled={escribiendo} onChange={(evento) => setNombre(evento.target.value)} sx={{ flex: 1, minWidth: 160 }} slotProps={{ htmlInput: { 'aria-label': 'Nombre del concepto nuevo' } }} />
              <TextField size="small" value={unidades} placeholder="Unid." disabled={escribiendo} onChange={(evento) => setUnidades(evento.target.value)} sx={{ width: 96 }} slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Unidades del concepto nuevo' } }} />
              <TextField size="small" value={pct} placeholder="%" disabled={escribiendo} onChange={(evento) => setPct(evento.target.value)} sx={{ width: 104 }} slotProps={{ htmlInput: { inputMode: 'decimal', 'aria-label': 'Porcentaje general del concepto nuevo' } }} />
              <Button variant="outlined" disabled={escribiendo} onClick={() => void agregar()}>Agregar</Button>
            </Stack>
          )}
          {aviso ? <Alert severity="error" role="alert" onClose={() => setAviso(null)}>{aviso}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onCerrar}>Listo</Button>
      </DialogActions>
      {cambioPendiente ? (
        <AvisoCambioConcepto
          concepto={cambioPendiente.concepto}
          datos={cambioPendiente.datos}
          escribiendo={escribiendo}
          onContar={onContarImpacto}
          onListar={onListarImpacto}
          onAplicar={async (modo, productos, actualizadoEn) => {
            const resultado = await onAplicarCambio(cambioPendiente.concepto.id, cambioPendiente.datos, actualizadoEn, modo, productos)
            if (resultado.ok) setCambioPendiente(null)
            return resultado
          }}
          onCancelar={() => setCambioPendiente(null)}
        />
      ) : null}
    </Dialog>
  )
}
