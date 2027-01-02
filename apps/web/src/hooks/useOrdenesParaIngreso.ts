import { useCallback, useEffect, useRef, useState } from 'react'
import { listarOrdenesParaIngreso, type OrdenParaIngreso } from '../lib/ordenesIngreso'

const SIN_ORDENES: OrdenParaIngreso[] = []

// F-PRV-11: órdenes emitidas para «Traer de una orden…». Con empresa activa se piden solo las de esa empresa; con «Todas mis
// empresas» (`null`) todas las accesibles. «Última petición gana»: al cambiar de empresa, una respuesta vieja no pisa la nueva.
export function useOrdenesParaIngreso(empresaId: string | null, habilitado = true) {
  // La lista recuerda de qué empresa es: al cambiar de empresa no se ofrece una orden de la anterior mientras llega la nueva.
  const [lista, setLista] = useState<{ empresaId: string | null; ordenes: OrdenParaIngreso[] }>({ empresaId, ordenes: [] })
  const [cargando, setCargando] = useState(false)
  const [hayError, setHayError] = useState(false)
  const ultimaPeticion = useRef(0)

  const recargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setHayError(false)
    setCargando(true)
    try {
      const resultado = await listarOrdenesParaIngreso(empresaId)
      if (peticion === ultimaPeticion.current) setLista({ empresaId, ordenes: resultado })
    } catch (error) {
      console.error('No pudimos cargar las órdenes para ingresar.', error)
      if (peticion === ultimaPeticion.current) {
        setLista({ empresaId, ordenes: [] })
        setHayError(true)
      }
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [empresaId])

  useEffect(() => {
    if (!habilitado) return
    void recargar()
  }, [habilitado, recargar])

  const ordenes = lista.empresaId === empresaId ? lista.ordenes : SIN_ORDENES
  const total = ordenes.reduce((maximo, orden) => Math.max(maximo, Number(orden.total) || 0), ordenes.length)
  return { ordenes, total, truncado: total > ordenes.length, cargando, hayError, recargar }
}
