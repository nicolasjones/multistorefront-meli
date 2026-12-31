import { Alert, Box, Button, TextField, Typography } from '@mui/material'
import { useEffect, useId, useRef, useState } from 'react'
import { MiniaturaProducto } from '../../../components/base/MiniaturaProducto'
import { type EstadoOpinion } from '../../../lib/estadoOpinion'
import { esSinAcceso } from '../../../lib/tiendaCuentaDatos'
import { guardarOpinion, type ResultadoGuardar } from '../../../lib/tiendaOpiniones'
import { borrarFotoOpinion, jwtDeSesion, MAX_FOTOS_OPINION, mensajeDeSubida, MENSAJES_FOTO, subirFotoOpinion, validarFotos, type FotoOpinion } from '../../../lib/tiendaOpinionesFotos'
import { FotoFirmadaOpinion } from './FotoFirmadaOpinion'
import { EstrellasPuntuacion } from './EstrellasPuntuacion'
import { COMENTARIO_MAXIMO, COMENTARIO_MINIMO, largoComentario, validarOpinion, type CampoOpinion } from './validacion'

export const TEXTO_GRACIAS = 'Gracias, tu opinión se publicará cuando la revisemos'
export const TEXTO_ERROR_PUNTUACION = 'Elegí de 1 a 5 estrellas'
export const TEXTO_ERROR_COMENTARIO = `Escribí entre ${COMENTARIO_MINIMO} y ${COMENTARIO_MAXIMO} caracteres, sin enlaces ni saltos de línea`
const TEXTO_ERROR = 'No pudimos guardar tu opinión. Probá de nuevo.'
const TEXTO_LIMITE_OPINIONES = 'Llegaste al máximo de opiniones. Borrá alguna desde «Mi cuenta» para opinar de nuevo.'
const TEXTO_LIMITE_PENDIENTES = 'Tenés varias opiniones esperando revisión. Probá de nuevo cuando las revisemos.'
const TEXTO_NO_ENCONTRADO = 'Este producto ya no está disponible para opinar.'
const TEXTO_LIMITE = 'Hiciste muchos intentos seguidos. Probá de nuevo en un minuto.'

export const TEXTO_FOTOS_REVISION = 'Se publicará cuando la revisemos: al cambiar las fotos, tu opinión vuelve a revisión.'
const TEXTO_FOTOS_PARCIAL = 'Tu opinión quedó guardada, pero algunas fotos no se subieron. Reintentá o seguí sin ellas.'

type EstadoFoto = 'pendiente' | 'subiendo' | 'ok' | 'error'
type FotoNueva = { clave: string; archivo: File; vista: string | null; estado: EstadoFoto; mensaje: string | null }
const vistaPrevia = (archivo: File): string | null => (typeof URL.createObjectURL === 'function' ? URL.createObjectURL(archivo) : null)
const soltarVista = (vista: string | null) => { if (vista && typeof URL.revokeObjectURL === 'function') URL.revokeObjectURL(vista) }

type Guardada = Extract<ResultadoGuardar, { estado: 'ok' }>['opinion']

// Formulario «Tu opinión» (MSF-467, RF-OPI-11): estrellas con teclado, comentario con contador y errores por campo. La validación
// del cliente es un espejo para avisar antes de enviar; el servidor manda. La opinión nueva o editada queda pendiente.
export function FormularioOpinion({ host, productoId, inicial = null, fotosIniciales = [], estadoInicial = null, textoEnviar = 'Enviar opinión', alGuardar, alCancelar, alSinAcceso }: {
  host: string
  productoId: string
  inicial?: { puntuacion: number; comentario: string } | null
  // Fotos ya confirmadas de la opinión que se edita y su estado (aceptada o rechazada: tocar fotos la devuelve a revisión).
  fotosIniciales?: FotoOpinion[]
  estadoInicial?: EstadoOpinion | null
  textoEnviar?: string
  alGuardar: (opinion: Guardada) => void
  // `huboCambiosEnServidor`: se quitaron fotos ya guardadas (se borran al instante y la opinión vuelve a revisión): quien muestra la
  // opinión debe recargarla.
  alCancelar?: (huboCambiosEnServidor: boolean) => void
  alSinAcceso: () => void
}) {
  const id = useId()
  const [puntuacion, setPuntuacion] = useState<number | null>(inicial?.puntuacion ?? null)
  const [comentario, setComentario] = useState(inicial?.comentario ?? '')
  const [errores, setErrores] = useState<ReadonlySet<CampoOpinion>>(new Set())
  const [aviso, setAviso] = useState<string | null>(null)
  const [enviando, setEnviando] = useState(false)
  const [existentes, setExistentes] = useState<FotoOpinion[]>(fotosIniciales)
  const [nuevas, setNuevas] = useState<FotoNueva[]>([])
  const [erroresFotos, setErroresFotos] = useState<string[]>([])
  const [fotosTocadas, setFotosTocadas] = useState(false)
  const [guardada, setGuardada] = useState<Guardada | null>(null)
  const [quitando, setQuitando] = useState<string | null>(null)
  const [quitadasEnServidor, setQuitadasEnServidor] = useState(false)
  const claves = useRef(0)
  const entradaArchivos = useRef<HTMLInputElement>(null)
  const vistas = useRef<Array<string | null>>([])
  useEffect(() => () => { vistas.current.forEach(soltarVista) }, [])

  const total = existentes.length + nuevas.length
  const bloqueado = enviando || guardada !== null
  const cambiarNueva = (clave: string, cambios: Partial<FotoNueva>) => setNuevas((previas) => previas.map((foto) => (foto.clave === clave ? { ...foto, ...cambios } : foto)))

  const elegir = async (evento: React.ChangeEvent<HTMLInputElement>) => {
    const elegidos = Array.from(evento.target.files ?? [])
    evento.target.value = ''
    if (elegidos.length === 0) return
    const { aceptadas, errores: rechazos } = await validarFotos(elegidos, total)
    setErroresFotos(rechazos)
    if (aceptadas.length === 0) return
    setFotosTocadas(true)
    setNuevas((previas) => [...previas, ...aceptadas.map((archivo): FotoNueva => {
      const vista = vistaPrevia(archivo)
      vistas.current.push(vista)
      claves.current += 1
      return { clave: `nueva-${claves.current}`, archivo, vista, estado: 'pendiente', mensaje: null }
    })])
  }

  const quitarNueva = (clave: string) => {
    const quitada = nuevas.find((foto) => foto.clave === clave)
    if (quitada) {
      soltarVista(quitada.vista)
      vistas.current = vistas.current.map((vista) => (vista === quitada.vista ? null : vista))
    }
    const quedan = nuevas.filter((foto) => foto.clave !== clave)
    setNuevas(quedan)
    setErroresFotos([])
    if (guardada && quedan.every((foto) => foto.estado === 'ok')) alGuardar(guardada)
  }

  const quitarExistente = async (foto: FotoOpinion) => {
    if (quitando) return
    setQuitando(foto.fotoId)
    setErroresFotos([])
    try {
      const resultado = await borrarFotoOpinion(host, foto.fotoId, await jwtDeSesion())
      if (resultado.estado === 'ok') { setExistentes((previas) => previas.filter((otra) => otra.fotoId !== foto.fotoId)); setFotosTocadas(true); setQuitadasEnServidor(true) }
      else if (resultado.estado === 'sin_acceso') alSinAcceso()
      else setErroresFotos([resultado.estado === 'limite' ? MENSAJES_FOTO.limite : 'No pudimos quitar la foto. Probá de nuevo.'])
    } finally {
      setQuitando(null)
    }
  }

  // Sube una foto de la opinión ya guardada. Devuelve si quedó confirmada.
  const subir = async (opinionId: string, foto: FotoNueva, jwt: string | null): Promise<boolean> => {
    cambiarNueva(foto.clave, { estado: 'subiendo', mensaje: null })
    const resultado = await subirFotoOpinion(host, opinionId, foto.archivo, jwt)
    if (resultado.estado === 'ok') { cambiarNueva(foto.clave, { estado: 'ok', mensaje: null }); return true }
    if (resultado.estado === 'sin_acceso') alSinAcceso()
    cambiarNueva(foto.clave, { estado: 'error', mensaje: mensajeDeSubida(resultado.estado) })
    return false
  }

  const subirPendientes = async (opinion: Guardada, lista: FotoNueva[]) => {
    setEnviando(true)
    try {
      const jwt = await jwtDeSesion()
      let fallaron = 0
      for (const foto of lista) if (!(await subir(opinion.id, foto, jwt))) fallaron += 1
      if (fallaron === 0) alGuardar(opinion)
      else setAviso(TEXTO_FOTOS_PARCIAL)
    } finally {
      setEnviando(false)
    }
  }

  const reintentar = async (foto: FotoNueva) => {
    if (!guardada || enviando) return
    setEnviando(true)
    try {
      const subida = await subir(guardada.id, foto, await jwtDeSesion())
      if (subida) {
        const otras = nuevas.filter((otra) => otra.clave !== foto.clave && otra.estado !== 'ok')
        if (otras.length === 0) alGuardar(guardada)
      }
    } finally {
      setEnviando(false)
    }
  }

  const enviar = async (evento: React.FormEvent) => {
    evento.preventDefault()
    if (enviando) return
    const validacion = validarOpinion(puntuacion, comentario)
    setAviso(null)
    setErrores(new Set(validacion.campos))
    if (!validacion.ok || puntuacion === null) return
    setEnviando(true)
    try {
      const resultado = await guardarOpinion(host, productoId, puntuacion, validacion.comentario)
      switch (resultado.estado) {
        case 'ok': {
          const porSubir = nuevas.filter((foto) => foto.estado !== 'ok')
          if (porSubir.length === 0) { alGuardar(resultado.opinion); break }
          setGuardada(resultado.opinion)
          await subirPendientes(resultado.opinion, porSubir)
          break
        }
        case 'invalido': setErrores(new Set(resultado.campos)); break
        case 'limite_opiniones': setAviso(TEXTO_LIMITE_OPINIONES); break
        case 'limite_pendientes': setAviso(TEXTO_LIMITE_PENDIENTES); break
        case 'no_encontrado': setAviso(TEXTO_NO_ENCONTRADO); break
        case 'limite': setAviso(TEXTO_LIMITE); break
      }
    } catch (error) {
      if (esSinAcceso(error)) alSinAcceso()
      else setAviso(TEXTO_ERROR)
    } finally {
      setEnviando(false)
    }
  }

  const largo = largoComentario(comentario)
  const idErrorPuntuacion = `${id}-error-puntuacion`
  return (
    <Box component="form" noValidate onSubmit={(evento: React.FormEvent) => { void enviar(evento) }} aria-label="Tu opinión" sx={{ display: 'grid', gap: 1.5 }}>
      <Box>
        <Typography id={`${id}-etiqueta`} component="p" sx={{ fontWeight: 600 }}>Tu puntuación</Typography>
        <EstrellasPuntuacion
          valor={puntuacion}
          alCambiar={(nuevo) => { setPuntuacion(nuevo); setErrores((previos) => { const resto = new Set(previos); resto.delete('puntuacion'); return resto }) }}
          deshabilitado={bloqueado}
          idDescripcion={errores.has('puntuacion') ? idErrorPuntuacion : undefined}
        />
        {errores.has('puntuacion') ? <Typography id={idErrorPuntuacion} role="alert" color="error" sx={{ fontSize: 13 /* estilos-sueltos: ok */ }}>{TEXTO_ERROR_PUNTUACION}</Typography> : null}
      </Box>
      <TextField
        label="Tu comentario"
        multiline
        minRows={3}
        value={comentario}
        onChange={(evento) => setComentario(evento.target.value)}
        disabled={bloqueado}
        error={errores.has('comentario')}
        helperText={errores.has('comentario') ? TEXTO_ERROR_COMENTARIO : `${largo} de ${COMENTARIO_MAXIMO} caracteres (mínimo ${COMENTARIO_MINIMO})`}
        slotProps={{ htmlInput: { 'aria-required': true } }}
        fullWidth
      />
      <Box component="fieldset" aria-describedby={`${id}-fotos-ayuda`} sx={{ border: 0, m: 0, p: 0, minWidth: 0, display: 'grid', gap: 1 }}>
        <Typography component="legend" sx={{ fontWeight: 600, p: 0 }}>Fotos (opcional)</Typography>
        <Typography id={`${id}-fotos-ayuda`} color="text.secondary" sx={{ fontSize: 13 /* estilos-sueltos: ok */ }}>Hasta {MAX_FOTOS_OPINION} fotos JPG, PNG o WebP de hasta 5 MB cada una.</Typography>
        {total > 0 ? (
          <Box component="ul" aria-label="Fotos de tu opinión" sx={{ listStyle: 'none', m: 0, p: 0, display: 'grid', gap: 1 }}>
            {existentes.map((foto) => (
              <Box component="li" key={foto.fotoId} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                <FotoFirmadaOpinion host={host} fotoId={foto.fotoId} alt={`Foto ${foto.orden} de tu opinión`} />
                <Typography component="span">Foto {foto.orden}</Typography>
                <Button type="button" size="small" variant="outlined" disabled={bloqueado || quitando !== null} aria-label={`Quitar la foto ${foto.orden}`} onClick={() => { void quitarExistente(foto) }} sx={{ minHeight: (tema) => tema.spacing(5.5) }}>Quitar</Button>
              </Box>
            ))}
            {nuevas.map((foto, indice) => (
              <Box component="li" key={foto.clave} sx={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 1 }}>
                <MiniaturaProducto alt={`Vista previa de ${foto.archivo.name || 'la foto'}`} src={foto.vista} />
                <Typography component="span" sx={{ overflowWrap: 'anywhere' }}>{foto.archivo.name || `Foto ${existentes.length + indice + 1}`}</Typography>
                <Typography component="span" role="status" color={foto.estado === 'error' ? 'error' : 'text.secondary'} sx={{ fontSize: 13 /* estilos-sueltos: ok */ }}>
                  {foto.estado === 'pendiente' ? 'Se sube al enviar' : foto.estado === 'subiendo' ? 'Subiendo…' : foto.estado === 'ok' ? 'Subida' : foto.mensaje}
                </Typography>
                {foto.estado === 'error' ? <Button type="button" size="small" variant="outlined" disabled={enviando} aria-label={`Reintentar ${foto.archivo.name || 'la foto'}`} onClick={() => { void reintentar(foto) }} sx={{ minHeight: (tema) => tema.spacing(5.5) }}>Reintentar</Button> : null}
                {foto.estado !== 'subiendo' && foto.estado !== 'ok' ? <Button type="button" size="small" variant="outlined" disabled={enviando} aria-label={`Quitar ${foto.archivo.name || 'la foto'}`} onClick={() => quitarNueva(foto.clave)} sx={{ minHeight: (tema) => tema.spacing(5.5) }}>Quitar</Button> : null}
              </Box>
            ))}
          </Box>
        ) : null}
        <Box>
          <Button type="button" variant="outlined" disabled={bloqueado || total >= MAX_FOTOS_OPINION} onClick={() => entradaArchivos.current?.click()} sx={{ minHeight: (tema) => tema.spacing(5.5), width: { xs: '100%', sm: 'auto' } }}>Agregar fotos</Button>
          <input ref={entradaArchivos} type="file" hidden tabIndex={-1} aria-hidden="true" multiple accept="image/jpeg,image/png,image/webp" onChange={(evento) => { void elegir(evento) }} />
        </Box>
        {erroresFotos.length > 0 ? <Box role="alert" sx={{ color: 'error.main' }}>{erroresFotos.map((error) => <Typography key={error} sx={{ fontSize: 13 /* estilos-sueltos: ok */ }}>{error}</Typography>)}</Box> : null}
        {fotosTocadas && (estadoInicial === 'aceptada' || estadoInicial === 'rechazada') ? <Alert severity="info" role="status">{TEXTO_FOTOS_REVISION}</Alert> : null}
      </Box>
      {aviso ? <Alert severity="error" role="alert">{aviso}</Alert> : null}
      <Box sx={{ display: 'flex', flexWrap: 'wrap', gap: 1 }}>
        <Button type="submit" variant="contained" disabled={bloqueado} sx={{ minHeight: (tema) => tema.spacing(5.5), width: { xs: '100%', sm: 'auto' } }}>{enviando ? 'Enviando…' : textoEnviar}</Button>
        {guardada && !enviando ? <Button type="button" variant="outlined" onClick={() => alGuardar(guardada)} sx={{ minHeight: (tema) => tema.spacing(5.5), width: { xs: '100%', sm: 'auto' } }}>Seguir sin esas fotos</Button> : null}
        {alCancelar && !guardada ? <Button type="button" variant="outlined" disabled={enviando} onClick={() => alCancelar(quitadasEnServidor)} sx={{ minHeight: (tema) => tema.spacing(5.5), width: { xs: '100%', sm: 'auto' } }}>Cancelar</Button> : null}
      </Box>
    </Box>
  )
}
