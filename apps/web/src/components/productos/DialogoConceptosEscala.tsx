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
  // Lectura fresca antes de guardar lo editado; `null` si falló.
  onReleer: () => Promise<ConceptoEscala[] | null>
  onGuardar: (id: string | null, datos: DatosConcepto) => Promise<ResultadoEscrituraConcepto>
  onEliminar: (id: string) => Promise<ResultadoEscrituraConcepto>
  // F-PRE-28: el cambio de unidades o % de un concepto en uso pasa por el aviso.
  onContarImpacto: (id: string, datos: DatosConcepto) => Promise<ImpactoConcepto>
  onListarImpacto: (id: string, datos: DatosConcepto, buscar: string, despues: string | null) => Promise<FilaImpacto[]>
  onAplicarCambio: (id: string, datos: DatosConcepto, actualizadoEn: string, modo: ModoCambioConcepto, productos: readonly string[]) => Promise<ResultadoEscrituraConcepto>
}

type Valores = { nombre: string; unidades: string; pct: string }

type Campo = keyof Valores

// Solo lo tocado: `campos` es lo tipeado y `base` el valor guardado que había al tocarlo, para notar si otra persona lo cambió.
type Edicion = { nombre: string; campos: Partial<Valores>; base: Partial<Valores> }

type Cambio = { concepto: ConceptoEscala; datos: DatosConcepto; conAviso: boolean }

const ETIQUETAS_CAMPO: Record<Campo, string> = { nombre: 'el nombre', unidades: 'las unidades', pct: 'el % general' }

const CAMPOS = Object.keys(ETIQUETAS_CAMPO) as Campo[]

const sinClave = <T,>(registro: Record<string, T>, id: string): Record<string, T> => Object.fromEntries(Object.entries(registro).filter(([clave]) => clave !== id))

const conEdicion = (concepto: ConceptoEscala, edicion: Edicion | undefined): Valores => ({ ...valoresDe(concepto), ...edicion?.campos })

const clave = (nombre: string) => nombre.trim().toLowerCase()

// Orden de guardado: primero quien libera un nombre que otro va a usar (el servidor no admite repetidos ni un instante). Sin esa
// dependencia se respeta el orden recibido. Un intercambio (o un ciclo) no tiene orden posible: se devuelven sus nombres.
function ordenarCambios(cambios: readonly Cambio[]): { orden: Cambio[] } | { ciclo: string[] } {
  const pendientes = [...cambios]
  const orden: Cambio[] = []
  const esperaA = (cambio: Cambio) => pendientes.some((otro) => otro !== cambio && clave(otro.concepto.nombre) === clave(cambio.datos.nombre) && clave(otro.datos.nombre) !== clave(otro.concepto.nombre))
  while (pendientes.length > 0) {
    const indice = pendientes.findIndex((cambio) => !esperaA(cambio))
    if (indice < 0) return { ciclo: pendientes.map((cambio) => cambio.concepto.nombre) }
    orden.push(...pendientes.splice(indice, 1))
  }
  return { orden }
}

const VACIO: Valores = { nombre: '', unidades: '', pct: '' }

const valoresDe = (concepto: ConceptoEscala): Valores => ({ nombre: concepto.nombre, unidades: String(concepto.unidades), pct: formatearPct(concepto.descuentoPct) })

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
// unidades o % de un concepto en uso pasa antes por el aviso, uno por concepto (F-PRE-28). Antes de guardar se relee el catálogo y solo
// se pisan los campos tocados. Nada tipeado se pierde sin avisar: «Listo»
// no cierra con datos inválidos ni con un alta sin agregar, y cerrar de otra forma pide confirmar el descarte. Sin permiso de edición
// solo se lee. Empresa activa: no aplica; el diálogo no depende de la empresa y no se cierra ni pierde lo escrito al cambiarla.
export function DialogoConceptosEscala({ open, onCerrar, conceptos, soloLectura, cargando, hayError, escribiendo, onReintentar, onReleer, onGuardar, onEliminar, onContarImpacto, onListarImpacto, onAplicarCambio }: Props) {
  const [nuevo, setNuevo] = useState<Valores>(VACIO)
  // Solo los conceptos con algo distinto de lo guardado (id → campos tocados).
  const [ediciones, setEdiciones] = useState<Record<string, Edicion>>({})
  const [aviso, setAviso] = useState<string | null>(null)
  // Cambios que faltan, en orden de guardado; se detiene en el primero que necesita el aviso. La referencia evita avanzar dos veces.
  const [cola, setCola] = useState<Cambio[]>([])
  const colaActual = useRef<Cambio[]>([])
  const [confirmandoDescarte, setConfirmandoDescarte] = useState(false)
  const [guardando, setGuardando] = useState(false)
  const enVuelo = useRef(false)

  const hayAlta = Object.values(nuevo).some((valor) => valor.trim() !== '')
  const pendiente = !soloLectura && (hayAlta || Object.keys(ediciones).length > 0)
  const bloqueado = escribiendo || guardando

  const olvidar = (id: string) => setEdiciones((actuales) => sinClave(actuales, id))

  const ponerCola = (cambios: Cambio[]) => {
    colaActual.current = cambios
    setCola(cambios)
  }

  const editar = (concepto: ConceptoEscala, valores: Valores) => {
    setAviso(null)
    setEdiciones((actuales) => {
      const previa = actuales[concepto.id]
      const guardado = valoresDe(concepto)
      const mostrado = conEdicion(concepto, previa)
      const campos = { ...previa?.campos }
      const base = { ...previa?.base }
      for (const campo of CAMPOS) {
        if (valores[campo] === mostrado[campo]) continue
        // Comparación exacta: con recorte, el espacio de «Caja grande» se borraría mientras se lo escribe.
        if (valores[campo] === guardado[campo]) {
          delete campos[campo]
          delete base[campo]
        } else {
          campos[campo] = valores[campo]
          base[campo] ??= guardado[campo]
        }
      }
      if (Object.keys(campos).length === 0) return sinClave(actuales, concepto.id)
      return { ...actuales, [concepto.id]: { nombre: concepto.nombre, campos, base } }
    })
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

  // Ediciones de conceptos que otra persona eliminó: se quitan avisando (no hay dónde guardarlas).
  const quitarHuerfanas = (lista: readonly ConceptoEscala[]): string | null => {
    const huerfanas = Object.entries(ediciones).filter(([id]) => !lista.some((concepto) => concepto.id === id))
    if (huerfanas.length === 0) return null
    for (const [id] of huerfanas) olvidar(id)
    const nombres = huerfanas.map(([, edicion]) => `«${edicion.nombre}»`).join(', ')
    return `Otra persona eliminó ${nombres}: se quitó lo que habías cambiado ahí. Tocá «Listo» otra vez.`
  }

  // Un campo tocado que además cambió en el servidor no se pisa sin avisar: se muestra el valor vigente y decide la persona.
  const avisarCambioAjeno = (concepto: ConceptoEscala): boolean => {
    const edicion = ediciones[concepto.id]
    if (!edicion) return false
    const guardado = valoresDe(concepto)
    const distintos = CAMPOS.filter((campo) => edicion.campos[campo] !== undefined && guardado[campo] !== edicion.base[campo] && guardado[campo] !== edicion.campos[campo]?.trim())
    if (distintos.length === 0) return false
    const detalle = distintos.map((campo) => `${ETIQUETAS_CAMPO[campo]} (ahora: ${guardado[campo]})`).join(' y ')
    setEdiciones((actuales) => ({ ...actuales, [concepto.id]: { ...edicion, base: { ...edicion.base, ...Object.fromEntries(distintos.map((campo) => [campo, guardado[campo]])) } } }))
    setAviso(`«${concepto.nombre}»: otra persona cambió ${detalle}. Lo tuyo sigue en la fila: corregilo o tocá «Listo» otra vez para guardarlo igual.`)
    return true
  }

  // Lo que hay que escribir de un concepto: el valor vigente más los campos tocados. `null` si no queda nada; `undefined` si no es válido.
  const armarCambio = (concepto: ConceptoEscala, resultantes: readonly ConceptoEscala[]): Cambio | null | undefined => {
    const valores = conEdicion(concepto, ediciones[concepto.id])
    const validacion = validarConcepto(valores.nombre, valores.unidades, valores.pct, resultantes, concepto.id)
    if (!validacion.ok) {
      setAviso(`«${concepto.nombre}»: ${validacion.mensaje}`)
      return undefined
    }
    const { datos } = validacion
    const cambiaGeneral = datos.unidades !== concepto.unidades || datos.descuentoPct !== concepto.descuentoPct
    if (cambiaGeneral || datos.nombre !== concepto.nombre) return { concepto, datos, conAviso: concepto.enUso > 0 && cambiaGeneral }
    olvidar(concepto.id)
    return null
  }

  // Los nombres como quedarían con lo tocado en los conceptos `ids`.
  const conNombresTocados = (lista: readonly ConceptoEscala[], ids: readonly string[]) =>
    lista.map((concepto) => (ids.includes(concepto.id) ? { ...concepto, nombre: conEdicion(concepto, ediciones[concepto.id]).nombre.trim() } : concepto))

  const releer = async (): Promise<ConceptoEscala[] | null> => {
    const lista = await onReleer()
    if (!lista) setAviso('No pudimos releer los conceptos. Reintentá antes de tocar «Listo».')
    return lista
  }

  // El cambio siguiente de la cola rearmado con el catálogo releído: mientras se guardaba o se decidía un aviso, otra persona pudo
  // tocar el concepto. `undefined` detiene la cola (ya se avisó por qué).
  const rearmar = async (cambios: readonly Cambio[]): Promise<Cambio | null | undefined> => {
    const lista = await releer()
    if (!lista) return undefined
    const concepto = lista.find((actual) => actual.id === cambios[0].concepto.id)
    if (!concepto) {
      setAviso(quitarHuerfanas(lista))
      return undefined
    }
    if (avisarCambioAjeno(concepto)) return undefined
    return armarCambio(concepto, conNombresTocados(lista, cambios.map((cambio) => cambio.concepto.id)))
  }

  // Guarda en orden hasta el primer cambio que pide el aviso; sin nada pendiente, cierra. `desactualizado`: hay que releer antes de seguir.
  const procesar = async (cambios: Cambio[], desactualizado: boolean) => {
    let resto = cambios
    let viejo = desactualizado
    ponerCola([])
    enVuelo.current = true
    setGuardando(true)
    try {
      while (resto.length > 0) {
        if (viejo) {
          const vigente = await rearmar(resto)
          if (vigente === undefined) return
          resto = vigente ? [vigente, ...resto.slice(1)] : resto.slice(1)
          // Sin nada que escribir en ese concepto, el siguiente también se rearma.
          viejo = !vigente
          continue
        }
        if (resto[0].conAviso) break
        const { concepto, datos } = resto[0]
        const resultado = await onGuardar(concepto.id, datos)
        if (!resultado.ok) {
          setAviso(`«${concepto.nombre}»: ${resultado.mensaje}`)
          return
        }
        olvidar(concepto.id)
        resto = resto.slice(1)
        viejo = true
      }
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
    ponerCola(resto)
    if (resto.length === 0) onCerrar()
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
    setAviso(null)
    enVuelo.current = true
    setGuardando(true)
    let lista: ConceptoEscala[] | null
    try {
      lista = await releer()
    } finally {
      enVuelo.current = false
      setGuardando(false)
    }
    if (!lista) return
    const huerfanas = quitarHuerfanas(lista)
    if (huerfanas) {
      setAviso(huerfanas)
      return
    }
    if (lista.some(avisarCambioAjeno)) return
    // Se valida contra la lista como quedaría, antes de escribir nada.
    const resultantes = conNombresTocados(lista, Object.keys(ediciones))
    const cambios: Cambio[] = []
    for (const concepto of lista) {
      if (!ediciones[concepto.id]) continue
      const cambio = armarCambio(concepto, resultantes)
      if (cambio === undefined) return
      if (cambio) cambios.push(cambio)
    }
    const ordenados = ordenarCambios([...cambios.filter((cambio) => !cambio.conAviso), ...cambios.filter((cambio) => cambio.conAviso)])
    if ('ciclo' in ordenados) {
      setAviso(`No se pueden intercambiar nombres de una vez (${ordenados.ciclo.map((nombre) => `«${nombre}»`).join(', ')}). Poné un nombre provisorio en uno, tocá «Listo» y después cambialo.`)
      return
    }
    await procesar(ordenados.orden, false)
  }

  const listo = () => { if (!enVuelo.current) void guardarYCerrar() }

  const cerrar = () => {
    if (bloqueado || enVuelo.current) return
    if (pendiente) setConfirmandoDescarte(true)
    else onCerrar()
  }

  // Resuelto un aviso (aplicado, o cancelado y vuelto al valor guardado) se sigue con lo que falta. Por id: repetirlo no saltea nada.
  const resolverAviso = (id: string) => {
    if (!colaActual.current.some((cambio) => cambio.concepto.id === id)) return
    const resto = colaActual.current.filter((cambio) => cambio.concepto.id !== id)
    olvidar(id)
    // La cola queda vacía mientras se relee: el aviso siguiente no se muestra con datos viejos.
    void procesar(resto, true)
  }
  const cambioPendiente = cola[0]?.conAviso ? cola[0] : undefined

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
            valores={conEdicion(concepto, ediciones[concepto.id])}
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
            if (resultado.ok) resolverAviso(cambioPendiente.concepto.id)
            return resultado
          }}
          onCancelar={() => resolverAviso(cambioPendiente.concepto.id)}
          onVolver={() => ponerCola([])}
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
