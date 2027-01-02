import { useCallback, useEffect, useRef, useState } from 'react'
import { stockDeVentaMostrador, type FilaStockVenta } from '../lib/ventasMostrador'

type Resultado = { clave: string; filas: FilaStockVenta[] | null; error: boolean }

// Stock de las líneas de la venta de mostrador (F-VTA-41, D8/D9): se pide por (tienda, venta, versión), es decir de nuevo tras cada
// guardado de líneas; al cambiar la tienda o la venta la clave cambia y lo viejo no se usa. Si la lectura falla no bloquea el cobro
// (la base sigue rechazando por stock) y `reintentar` la pide de nuevo.
export function useStockMostrador(empresaId: string | null, ventaId: string | null, version: string | null) {
  const clave = empresaId && ventaId && version ? `${empresaId}|${ventaId}|${version}` : null
  const [resultado, setResultado] = useState<Resultado | null>(null)
  const [intento, setIntento] = useState(0)
  const ultima = useRef(0)

  useEffect(() => {
    if (!clave || !ventaId) return
    const numero = ++ultima.current
    void stockDeVentaMostrador(ventaId).then(
      (filas) => { if (numero === ultima.current) setResultado({ clave, filas, error: false }) },
      (error: unknown) => {
        console.error('No se pudo leer el stock de la venta del mostrador', (error as { code?: string } | null)?.code ?? 'sin código')
        if (numero === ultima.current) setResultado({ clave, filas: null, error: true })
      },
    )
    return () => { ultima.current += 1 }
  }, [clave, ventaId, intento])

  const vigente = clave !== null && resultado?.clave === clave ? resultado : null
  const reintentar = useCallback(() => {
    setResultado(null)
    setIntento((n) => n + 1)
  }, [])
  return {
    filas: vigente?.filas ?? null,
    error: vigente?.error ?? false,
    cargando: clave !== null && vigente === null,
    reintentar,
  }
}
