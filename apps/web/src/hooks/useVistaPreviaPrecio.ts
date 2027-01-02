import { useEffect, useRef, useState } from 'react'
import { type VistaPrevia, mensajeErrorCalculo, previsualizarPrecio } from '../lib/precioCalculado'
import { supabaseClient } from '../lib/supabase'

const ESPERA_MS = 350

// Vista previa del precio calculado por el servidor: con espera al escribir y cancelando la petición anterior
// («la última gana»). `parametros` null = no consultar (modo a mano o sin permiso).
export function useVistaPreviaPrecio(productoId: string | null, parametros: Record<string, unknown> | null) {
  const [vista, setVista] = useState<VistaPrevia | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [cargando, setCargando] = useState(false)
  const clave = parametros === null ? null : JSON.stringify(parametros)
  const ultima = useRef(0)

  useEffect(() => {
    if (clave === null) {
      setVista(null)
      setError(null)
      setCargando(false)
      return
    }
    const peticion = ++ultima.current
    const control = new AbortController()
    setCargando(true)
    const espera = setTimeout(() => {
      previsualizarPrecio(supabaseClient, productoId, JSON.parse(clave) as Record<string, unknown>, control.signal)
        .then((resultado) => {
          if (peticion !== ultima.current) return
          setVista(resultado)
          setError(null)
          setCargando(false)
        })
        .catch((e) => {
          if (peticion !== ultima.current || control.signal.aborted) return
          console.error('No pudimos calcular el precio.', e)
          setError(mensajeErrorCalculo(e))
          setCargando(false)
        })
    }, ESPERA_MS)
    return () => {
      clearTimeout(espera)
      control.abort()
    }
  }, [productoId, clave])

  return { vista, error, cargando }
}
