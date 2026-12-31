import { useCallback, useEffect, useRef, useState } from 'react'
import { type EscalasCargadas, listarEscalasProducto } from '../lib/escalasCantidad'
import { supabaseClient } from '../lib/supabase'

// Escalas por cantidad de UN producto (F-PRE-27). Son de la organización: cambiar la empresa activa no las recarga (Empresa activa: no aplica).
// «Última petición gana»; un error no se traga.
export function useEscalasProducto(productoId: string) {
  const [datos, setDatos] = useState<EscalasCargadas | null>(null)
  const [cargando, setCargando] = useState(true)
  const [hayError, setHayError] = useState(false)
  const ultimaPeticion = useRef(0)

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    setHayError(false)
    try {
      const resultado = await listarEscalasProducto(supabaseClient, productoId)
      if (peticion === ultimaPeticion.current) setDatos(resultado)
    } catch (error) {
      console.error('No pudimos leer las escalas por cantidad del producto.', error)
      if (peticion === ultimaPeticion.current) {
        setDatos(null)
        setHayError(true)
      }
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [productoId])

  useEffect(() => {
    setDatos(null)
    void cargar()
  }, [cargar])

  return { datos, cargando, hayError, recargar: cargar }
}
