import { useCallback, useEffect, useRef, useState } from 'react'
import type { TandaStock } from '../lib/stockCategorias'

type Estado<T> = { clave: string; filas: T[]; total: number | null; cargando: boolean; hayError: boolean }

// Carga infinita por desplazamiento sobre una RPC por tandas. `clave` identifica tienda, depósito, búsqueda, categoría…:
// al cambiar se descarta lo cargado y una respuesta tardía de la clave anterior no pisa a la nueva.
export function useTandas<T>(cargar: (desde: number, limite: number) => Promise<TandaStock<T>>, clave: string, limite: number, activo = true) {
  const vacio: Estado<T> = { clave, filas: [], total: null, cargando: activo, hayError: false }
  const [estado, setEstado] = useState<Estado<T>>(vacio)
  const vigente = estado.clave === clave ? estado : vacio
  const cargarRef = useRef(cargar)
  const enCurso = useRef<string | null>(null)

  useEffect(() => {
    cargarRef.current = cargar
  })

  const pedir = useCallback(async (desde: number) => {
    const marca = `${clave}|${desde}`
    if (enCurso.current === marca) return
    enCurso.current = marca
    setEstado((previo) => (previo.clave === clave
      ? { ...previo, cargando: true, hayError: false }
      : { clave, filas: [], total: null, cargando: true, hayError: false }))
    try {
      const tanda = await cargarRef.current(desde, limite)
      setEstado((previo) => {
        if (previo.clave !== clave) return previo
        const filas = desde === 0 ? tanda.filas : [...previo.filas, ...tanda.filas]
        // Una tanda siguiente vacía (se borró algo) deja el total en lo ya cargado: no se vuelve a pedir en bucle.
        const total = desde > 0 && tanda.filas.length === 0 ? filas.length : tanda.total
        return { clave, filas, total, cargando: false, hayError: false }
      })
    } catch (fallo) {
      console.error('No pudimos cargar los productos.', fallo)
      setEstado((previo) => (previo.clave === clave ? { ...previo, cargando: false, hayError: true } : previo))
    } finally {
      if (enCurso.current === marca) enCurso.current = null
    }
  }, [clave, limite])

  useEffect(() => {
    if (activo) void pedir(0)
  }, [pedir, activo])

  return {
    filas: vigente.filas,
    total: vigente.total,
    cargando: vigente.cargando,
    hayError: vigente.hayError,
    hayMas: vigente.total !== null && vigente.filas.length < vigente.total,
    cargarMas: () => void pedir(vigente.filas.length),
    reintentar: () => void pedir(vigente.filas.length),
  }
}
