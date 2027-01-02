import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { type ContenidoAviso, esSinPermisoDeRentabilidad } from '../lib/margenMinimo'
import { useVersionEmpresaActiva } from './useVersionEmpresaActiva'

// Aviso «Queda bajo el margen mínimo» antes de guardar (F-PRE-31, D18/D27). NUNCA bloquea: si la consulta falla (sin
// permiso, sin red, RPC ausente) se guarda igual. Si mientras se consulta o se espera la respuesta se cambia la
// empresa activa (o el contexto, p. ej. la empresa de la ruta), el aviso se cierra y NO se guarda: nunca se guardan
// datos de la empresa anterior (Principio VIII). `confirmo` solo es un dato del evento de Actividad.
export type ResultadoAviso = { continuar: boolean; confirmo: boolean }

type Pendiente = { contenido: ContenidoAviso; clave: string; resolver: (resultado: ResultadoAviso) => void }

export type ControlBajoMinimo = {
  confirmar: (consultar: () => Promise<ContenidoAviso | null>) => Promise<ResultadoAviso>
  contenido: ContenidoAviso | null
  responder: (guardarIgual: boolean) => void
  cerradoPorCambioDeEmpresa: boolean
  descartarAviso: () => void
}

export function useConfirmarBajoMinimo(contexto = ''): ControlBajoMinimo {
  const version = useVersionEmpresaActiva()
  const clave = `${version}|${contexto}`
  const claveVigente = useRef(clave)
  useLayoutEffect(() => {
    claveVigente.current = clave
  }, [clave])
  const [pendiente, setPendiente] = useState<Pendiente | null>(null)
  const [cerradoPorCambio, setCerradoPorCambio] = useState(false)
  const pendienteRef = useRef<Pendiente | null>(null)
  useLayoutEffect(() => {
    pendienteRef.current = pendiente
  }, [pendiente])

  // Cambió la empresa (o el contexto) con el aviso abierto: se cierra con aviso y el guardado no sigue.
  useEffect(() => {
    if (pendiente && pendiente.clave !== clave) {
      pendiente.resolver({ continuar: false, confirmo: false })
      setPendiente(null)
      setCerradoPorCambio(true)
    }
  }, [clave, pendiente])

  // Al desmontarse (p. ej. al reencuadrar la pantalla por el cambio de empresa) nada queda esperando.
  useEffect(() => () => pendienteRef.current?.resolver({ continuar: false, confirmo: false }), [])

  const confirmar = useCallback(async (consultar: () => Promise<ContenidoAviso | null>): Promise<ResultadoAviso> => {
    const inicio = claveVigente.current
    setCerradoPorCambio(false)
    let contenido: ContenidoAviso | null = null
    try {
      contenido = await consultar()
    } catch (error) {
      // Sin `rentabilidad` el servidor responde 42501: es lo esperado. Cualquier otro fallo se registra y se guarda igual.
      if (!esSinPermisoDeRentabilidad(error)) console.error('No pudimos consultar el margen mínimo; se guarda sin aviso.', error)
    }
    if (claveVigente.current !== inicio) {
      setCerradoPorCambio(true)
      return { continuar: false, confirmo: false }
    }
    if (contenido === null) return { continuar: true, confirmo: false }
    return new Promise<ResultadoAviso>((resolver) => setPendiente({ contenido, clave: inicio, resolver }))
  }, [])

  const responder = useCallback((guardarIgual: boolean) => {
    const actual = pendienteRef.current
    if (!actual) return
    setPendiente(null)
    actual.resolver({ continuar: guardarIgual, confirmo: guardarIgual })
  }, [])

  const descartarAviso = useCallback(() => setCerradoPorCambio(false), [])

  return { confirmar, contenido: pendiente?.contenido ?? null, responder, cerradoPorCambioDeEmpresa: cerradoPorCambio, descartarAviso }
}
