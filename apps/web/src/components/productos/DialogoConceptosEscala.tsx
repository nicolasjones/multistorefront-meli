import { useRef, useState } from 'react'
import { Alert, Button, Dialog, DialogActions, DialogContent, DialogContentText, InputAdornment, Stack, TextField, Typography } from '@mui/material'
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

type Valores = { nombre: string; unidades: string; pct: string }

type Cambio = { concepto: ConceptoEscala; datos: DatosConcepto }

const VACIO: Valores = { nombre: '', unidades: '', pct: '' }

const valoresDe = (concepto: ConceptoEscala): Valores => ({ nombre: concepto.nombre, unidades: String(concepto.unidades), pct: formatearPct(concepto.descuentoPct) })

const igualA = (valores: Valores, concepto: ConceptoEscala) => {
  const original = valoresDe(concepto)
  return valores.nombre.trim() === original.nombre && valores.unidades.trim() === original.unidades && valores.pct.trim() === original.pct
}

type FilaProps = {
  concepto: ConceptoEscala
  valores: Valores
  soloLectura: boolean
  bloqueada: boolean
  onEditar: (valores: Valores) => void
  onEliminar: () => void
}

function FilaConcepto({ concepto, valores, soloLectura, bloqueada, onEditar, onEliminar }: FilaProps) {
  const enUso = concepto.enUso > 0
  const motivoEliminar = `Lo usan ${concepto.enUso} producto${concepto.enUso === 1 ? '' : 's'}: no se puede eliminar.`
  const lectura = soloLectura || bloqueada
  return (
    <Stack component="li" direction="row" useFlexGap flexWrap="wrap" spacing={1} sx={{ alignItems: 'flex-start', listStyle: 'none' }}>
      <TextField size="small" value={valores.nombre} placeholder="Nombre" disabled={lectura} onChange={(evento) => onEditar({ ...valores, nombre: evento.target.value })} sx={{ flex: 1, minWidth: 160 }} slotProps={{ htmlInput: { 'aria-label': `Nombre de ${concepto.nombre}` } }} />
      <TextField size="small" value={valores.unidades} placeholder="0" disabled={lectura} onChange={(evento) => onEditar({ ...valores, unidades: evento.target.value })} sx={{ width: 96 }} slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': `Unidades de ${concepto.nombre}` } }} />
      <TextField size="small" value={valores.pct} placeholder="0" disabled={lectura} onChange={(evento) => onEditar({ ...valores, pct: evento.target.value })} sx={{ width: 104 }} slotProps={{ input: { endAdornment: <InputAdornment position="end">%</InputAdornment> }, htmlInput: { inputMode: 'decimal', 'aria-label': `Porcentaje general de ${concepto.nombre}` } }} />
      {soloLectura ? null : (
        <Button size="small" color="inherit" disabled={bloqueada || enUso} aria-label={`${enUso ? 'En uso' : 'Eliminar'}: ${concepto.nombre}`} onClick={onEliminar} sx={{ alignSelf: 'center', minWidth: 76 }}>
          {enUso ? 'En uso' : 'Eliminar'}
        </Button>
      )}
      {enUso ? <Typography variant="xs" sx={{ width: '100%' }}>{`${motivoEliminar} ${soloLectura ? '' : MENSAJE_CONCEPTO_EN_USO}`.trim()}</Typography> : null}
    </Stack>
  )
}

// «Conceptos de escala» (F-PRE-26; ProductoEditar.dc.html): lista con Nombre, Unidades y % general editables en el lugar, alta en la
// última fila, «Eliminar» («En uso» y deshabilitado si el concepto está en uso) y «Listo», que guarda todo lo editado; un cambio de
// unidades o % de un concepto en uso pasa antes por el aviso, uno por concepto (F-PRE-28). Nada tipeado se pierde sin avisar: «Listo»
// no cierra con datos inválidos ni con un alta sin agregar, y cerrar de otra forma pide confirmar el descarte. Sin permiso de edición
// solo se lee. Empresa activa: no aplica; el diálogo no depende de la empresa y no se cierra ni pierde lo escrito al cambiarla.
export function DialogoConceptosEscala({ open, onCerrar, conceptos, soloLectura, cargando, hayError, escribiendo, onReintentar, onGuardar, onEliminar, onContarImpacto, onListarImpacto, onAplicarCambio }: Props) {
  const [nuevo, setNuevo] = useState<Valores>(VACIO)
  // Solo los conceptos con algo distinto de lo guardado (id → lo tipeado).
  const [ediciones, setEdiciones] = useState<Record<string, Valores>>({})
  const [aviso, setAviso] = useState<string | null>(null)
  // Conceptos en uso cuyo cambio espera la decisión del aviso, de a uno.
  const [cola, setCola] = useState<Cambio[]>([])
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const enVuelo = useRef(false)

  const hayAlta = Object.values(nuevo).some((valor) => valor.trim() !== '')
  const pendiente = !soloLectura && (hayAlta || Object.keys(ediciones).length > 0)
  const bloqueado = escribiendo || guardando

  const olvidar = (id: string) => setEdiciones((actuales) => Object.fromEntries(Object.entries(actuales).filter(([clave]) => clave !== id)))

  const editar = (concepto: ConceptoEscala, valores: Valores) => {
    setAviso(null)
    if (igualA(valores, concepto)) olvidar(concepto.id)
    else setEdiciones((actuales) => ({ ...actuales, [concepto.id]: valores }))
  }

  const agregar = async () => {
    const validacion = validarConcepto(nuevo.nombre, nuevo.unidades, nuevo.pct, conceptos)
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
    setNuevo(VACIO)
  }

  const eliminar = async (id: string) => {
    const resultado = await onEliminar(id)
    if (resultado.ok) olvidar(id)
    setAviso(resultado.ok ? null : resultado.mensaje)
  }

  const guardarYCerrar = async () => {
    if (!pendiente) {
      onCerrar()
      return
    }
    if (hayAlta) {
      setAviso('Hay un concepto nuevo sin agregar: tocá «Agregar» o borrá sus campos.')
      return
    }
    if (Object.keys(ediciones).some((id) => !conceptos.some((concepto) => concepto.id === id))) {
      setAviso('No pudimos releer todos los conceptos que editaste. Reintentá antes de tocar «Listo».')
      return
    }
    // Se valida contra la lista como quedaría, antes de escribir nada.
    const resultantes = conceptos.map((concepto) => (ediciones[concepto.id] ? { ...concepto, nombre: ediciones[concepto.id].nombre.trim() } : concepto))
    const directos: Cambio[] = []
    const conAviso: Cambio[] = []
    for (const concepto of conceptos) {
      const valores = ediciones[concepto.id]
      if (!valores) continue
      const validacion = validarConcepto(valores.nombre, valores.unidades, valores.pct, resultantes, concepto.id)
      if (!validacion.ok) {
        setAviso(`«${concepto.nombre}»: ${validacion.mensaje}`)
        return
      }
      const { datos } = validacion
      const cambiaGeneral = datos.unidades !== concepto.unidades || datos.descuentoPct !== concepto.descuentoPct
      if (concepto.enUso > 0 && cambiaGeneral) conAviso.push({ concepto, datos })
      else if (cambiaGeneral || datos.nombre !== concepto.nombre) directos.push({ concepto, datos })
    }
    setAviso(null)
    enVuelo.current = true
    setGuardando(true)
    try {
      for (const { concepto, datos } of directos) {
        const resultado = await onGuardar(concepto.id, datos)
        if (!resultado.ok) {
          setAviso(`«${concepto.nombre}»: ${resultado.mensaje}`)
          return
        }
        olvidar(concepto.id)
      }
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
    if (conAviso.length > 0) setCola(conAviso)
    else onCerrar()
  }

  const listo = () => { if (!enVuelo.current) void guardarYCerrar() }

  const cerrar = () => {
    if (enVuelo.current) return
    if (pendiente) setConfirmandoDescarte(true)
    else onCerrar()
  }

  // Resuelto un aviso (aplicado o cancelado, que vuelve al valor guardado) se pasa al siguiente; sin más, el diálogo se cierra.
  const siguienteAviso = (id: string) => {
    olvidar(id)
    setCola((actual) => actual.slice(1))
    if (cola.length === 1) onCerrar()
  }
  const cambioPendiente = cola[0]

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
            key={concepto.id}
            concepto={concepto}
            valores={ediciones[concepto.id] ?? valoresDe(concepto)}
            soloLectura={soloLectura}
            bloqueada={bloqueado}
            onEditar={(valores) => editar(concepto, valores)}
            onEliminar={() => void eliminar(concepto.id)}
          />
        ))}
        </Stack>
      </Stack>
    )
  }

  return (
    <Dialog open={open} onClose={cerrar} fullWidth maxWidth="sm" aria-labelledby="titulo-conceptos-escala">
      <TituloDialogo id="titulo-conceptos-escala" onCerrar={cerrar}>Conceptos de escala</TituloDialogo>
      <DialogContent>
        <Stack spacing={2}>
          <Typography variant="s">Lo que cambies acá vale para todos los productos, salvo los que tengan un % propio.</Typography>
          {contenido}
          {soloLectura ? null : (
            <Stack direction="row" useFlexGap flexWrap="wrap" spacing={1} sx={{ alignItems: 'flex-start' }}>
              <TextField size="small" value={nuevo.nombre} placeholder="Nombre, ej.: Caja x12" disabled={bloqueado} onChange={(evento) => setNuevo({ ...nuevo, nombre: evento.target.value })} sx={{ flex: 1, minWidth: 160 }} slotProps={{ htmlInput: { 'aria-label': 'Nombre del concepto nuevo' } }} />
              <TextField size="small" value={nuevo.unidades} placeholder="Unid." disabled={bloqueado} onChange={(evento) => setNuevo({ ...nuevo, unidades: evento.target.value })} sx={{ width: 96 }} slotProps={{ htmlInput: { inputMode: 'numeric', 'aria-label': 'Unidades del concepto nuevo' } }} />
              <TextField size="small" value={nuevo.pct} placeholder="%" disabled={bloqueado} onChange={(evento) => setNuevo({ ...nuevo, pct: evento.target.value })} sx={{ width: 104 }} slotProps={{ htmlInput: { inputMode: 'decimal', 'aria-label': 'Porcentaje general del concepto nuevo' } }} />
              <Button variant="outlined" disabled={bloqueado} onClick={() => void agregar()}>Agregar</Button>
            </Stack>
          )}
          {aviso ? <Alert severity="error" role="alert" onClose={() => setAviso(null)}>{aviso}</Alert> : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" disabled={bloqueado} onClick={listo}>Listo</Button>
      </DialogActions>
      {cambioPendiente ? (
        <AvisoCambioConcepto
          key={cambioPendiente.concepto.id}
          concepto={cambioPendiente.concepto}
          datos={cambioPendiente.datos}
          escribiendo={escribiendo}
          onContar={onContarImpacto}
          onListar={onListarImpacto}
          onAplicar={async (modo, productos, actualizadoEn) => {
            const resultado = await onAplicarCambio(cambioPendiente.concepto.id, cambioPendiente.datos, actualizadoEn, modo, productos)
            if (resultado.ok) siguienteAviso(cambioPendiente.concepto.id)
            return resultado
          }}
          onCancelar={() => siguienteAviso(cambioPendiente.concepto.id)}
        />
      ) : null}
      {confirmandoDescarte ? (
        <Dialog open onClose={() => setConfirmandoDescarte(false)} aria-labelledby="titulo-descartar-conceptos">
          <TituloDialogo id="titulo-descartar-conceptos" onCerrar={() => setConfirmandoDescarte(false)}>Descartar cambios</TituloDialogo>
          <DialogContent>
            <DialogContentText>Hay cambios sin guardar en los conceptos. Si cerrás ahora, se pierden.</DialogContentText>
          </DialogContent>
          <DialogActions>
            <Button onClick={() => setConfirmandoDescarte(false)} autoFocus>Seguir editando</Button>
            <Button color="error" onClick={onCerrar}>Descartar cambios</Button>
          </DialogActions>
        </Dialog>
      ) : null}
    </Dialog>
  )
}
