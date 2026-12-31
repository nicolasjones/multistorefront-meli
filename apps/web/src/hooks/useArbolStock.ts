import { useCallback, useEffect, useRef, useState } from 'react'
import { leerArbolStock, type FiltrosArbolStock, type NodoCategoriaStock } from '../lib/stockCategorias'

// Árbol de categorías del stock de una pantalla (F-STK-19). Cada lectura queda atada a la clave de sus filtros
// (tienda, depósito, búsqueda, estado y período): si la clave cambia, lo anterior se descarta de inmediato y
// una respuesta tardía de la clave anterior no pisa a la nueva (Principio VIII).
type Lectura = { clave: string; nodos: NodoCategoriaStock[] } | { clave: string; error: true }

export function claveFiltrosArbol(filtros: FiltrosArbolStock): string {
  return JSON.stringify([
    filtros.empresaId, filtros.depositoId ?? null, filtros.busqueda ?? '', filtros.estado ?? 'todos',
    filtros.periodo?.desde ?? null, filtros.periodo?.hasta ?? null,
  ])
}

export function useArbolStock(filtros: FiltrosArbolStock, activo: boolean) {
  const clave = claveFiltrosArbol(filtros)
  const filtrosRef = useRef(filtros)
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [reintento, setReintento] = useState(0)
  const ultima = useRef(0)

  useEffect(() => {
    filtrosRef.current = filtros
  })

  useEffect(() => {
    if (!activo) return
    const peticion = ++ultima.current
    leerArbolStock(filtrosRef.current)
      .then((nodos) => { if (peticion === ultima.current) setLectura({ clave, nodos }) })
      .catch((error) => {
        console.error('No pudimos cargar las categorías del stock.', error)
        if (peticion === ultima.current) setLectura({ clave, error: true })
      })
  }, [clave, activo, reintento])

  const vigente = lectura !== null && lectura.clave === clave
  const reintentar = useCallback(() => {
    setLectura(null)
    setReintento((valor) => valor + 1)
  }, [])
  return {
    clave,
    nodos: vigente && 'nodos' in lectura ? lectura.nodos : null,
    cargando: activo && !vigente,
    hayError: vigente && 'error' in lectura,
    reintentar,
  }
}
