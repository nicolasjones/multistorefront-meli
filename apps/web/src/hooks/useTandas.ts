import { useCallback, useEffect, useRef, useState } from 'react'
import type { TandaStock } from '../lib/stockCategorias'

// Tope de filas por pedido de las RPC de Stock.
const MAXIMO_POR_PEDIDO = 200

type Estado<T> = { clave: string; filas: T[]; total: number | null; cargando: boolean; hayError: boolean }

// Carga infinita por desplazamiento sobre una RPC por tandas. `clave` identifica tienda, depósito, búsqueda, categoría…:
// al cambiar se descarta lo cargado y una respuesta tardía de la clave anterior no pisa a la nueva.
// Si cambia `version` (hubo un movimiento), se vuelve a pedir lo ya cargado sin vaciarlo.
export function useTandas<T>(cargar: (desde: number, limite: number) => Promise<TandaStock<T>>, clave: string, limite: number, activo = true, version = 0) {
  const vacio: Estado<T> = { clave, filas: [], total: null, cargando: activo, hayError: false }
  const [estado, setEstado] = useState<Estado<T>>(vacio)
  const vigente = estado.clave === clave ? estado : vacio
  const cargarRef = useRef(cargar)
  const enCurso = useRef<string | null>(null)
  // Una recarga deja sin efecto lo que estaba en vuelo.
  const generacion = useRef(0)
  const cargadas = useRef(0)
  const versionVista = useRef(version)

  useEffect(() => {
    cargarRef.current = cargar
    cargadas.current = vigente.filas.length
  })

  const pedir = useCallback(async (desde: number) => {
    const marca = `${clave}|${desde}`
    if (enCurso.current === marca) return
    enCurso.current = marca
    const propia = generacion.current
    setEstado((previo) => (previo.clave === clave
      ? { ...previo, cargando: true, hayError: false }
      : { clave, filas: [], total: null, cargando: true, hayError: false }))
    try {
      const tanda = await cargarRef.current(desde, limite)
      if (propia !== generacion.current) return
      setEstado((previo) => {
        if (previo.clave !== clave) return previo
        const filas = desde === 0 ? tanda.filas : [...previo.filas, ...tanda.filas]
        // Una tanda siguiente vacía (se borró algo) deja el total en lo ya cargado: no se vuelve a pedir en bucle.
        const total = desde > 0 && tanda.filas.length === 0 ? filas.length : tanda.total
        return { clave, filas, total, cargando: false, hayError: false }
      })
    } catch (fallo) {
      console.error('No pudimos cargar los productos.', fallo)
      if (propia !== generacion.current) return
      setEstado((previo) => (previo.clave === clave ? { ...previo, cargando: false, hayError: true } : previo))
    } finally {
      if (enCurso.current === marca) enCurso.current = null
    }
  }, [clave, limite])

  useEffect(() => {
    if (activo) void pedir(0)
  }, [pedir, activo])

  const recargar = useCallback(async () => {
    const propia = ++generacion.current
    enCurso.current = null
    const cuantas = Math.max(cargadas.current, limite)
    setEstado((previo) => (previo.clave === clave ? { ...previo, cargando: true, hayError: false } : previo))
    try {
      const filas: T[] = []
      let total = 0
      while (filas.length < cuantas) {
        const pedidas = Math.min(MAXIMO_POR_PEDIDO, cuantas - filas.length)
        const tanda = await cargarRef.current(filas.length, pedidas)
        if (propia !== generacion.current) return
        if (filas.length === 0) total = tanda.total
        filas.push(...tanda.filas)
        if (tanda.filas.length < pedidas) break
      }
      setEstado((previo) => (previo.clave === clave ? { clave, filas, total, cargando: false, hayError: false } : previo))
    } catch (fallo) {
      // Se conserva lo que ya se veía; el próximo aviso o movimiento vuelve a pedirlo.
      console.error('No pudimos actualizar los productos.', fallo)
      if (propia !== generacion.current) return
      setEstado((previo) => (previo.clave === clave ? { ...previo, cargando: false, hayError: previo.total === null } : previo))
    }
  }, [clave, limite])

  useEffect(() => {
    if (versionVista.current === version) return
    versionVista.current = version
    if (activo) void recargar()
  }, [version, activo, recargar])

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
