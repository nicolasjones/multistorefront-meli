import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type ContadoresEscalasListado,
  type EscalaPropia,
  type FilaEscalasListado,
  TANDA_ESCALAS_LISTADO,
  contarEscalasProductosRpc,
  listarEscalasProductosRpc,
} from '../lib/escalasListado'
import { supabaseClient } from '../lib/supabase'

type Tandas = { filas: FilaEscalasListado[]; hayMas: boolean; cargando: boolean; error: null | 'primera' | 'mas' }
const INICIAL: Tandas = { filas: [], hayMas: false, cargando: true, error: null }

// Productos con sus escalas, por tandas (carga infinita). Son de la ORGANIZACIÓN: la empresa activa no entra en la consulta ni la recarga
// (Empresa activa: no aplica). Buscar o filtrar reinicia la lista; «última petición gana»; un error no se traga.
export function useEscalasListado(buscar: string, soloPropios: boolean) {
  const [tandas, setTandas] = useState<Tandas>(INICIAL)
  const [contadores, setContadores] = useState<ContadoresEscalasListado | null>(null)
  const peticion = useRef(0)
  const peticionConteo = useRef(0)
  const filasRef = useRef<FilaEscalasListado[]>([])

  // El conteo tiene su propia «última petición gana»: pedir más filas no lo descarta.
  const contarFiltro = useCallback(() => {
    const mio = ++peticionConteo.current
    contarEscalasProductosRpc(supabaseClient, { buscar, soloPropios })
      .then((c) => { if (mio === peticionConteo.current) setContadores(c) })
      .catch((error) => { console.error('No pudimos contar los productos con escalas.', error); if (mio === peticionConteo.current) setContadores(null) })
  }, [buscar, soloPropios])

  const cargarPrimera = useCallback(async () => {
    const mia = ++peticion.current
    filasRef.current = []
    setTandas({ ...INICIAL })
    setContadores(null)
    contarFiltro()
    try {
      const filas = await listarEscalasProductosRpc(supabaseClient, { buscar, soloPropios, despues: null })
      if (mia !== peticion.current) return
      filasRef.current = filas
      setTandas({ filas, hayMas: filas.length === TANDA_ESCALAS_LISTADO, cargando: false, error: null })
    } catch (error) {
      console.error('No pudimos cargar los descuentos por cantidad.', error)
      if (mia === peticion.current) setTandas({ filas: [], hayMas: false, cargando: false, error: 'primera' })
    }
  }, [buscar, soloPropios, contarFiltro])

  const cargarMas = useCallback(async () => {
    const ultima = filasRef.current[filasRef.current.length - 1]
    if (!ultima) return
    const mia = ++peticion.current
    setTandas((t) => ({ ...t, cargando: true, error: null }))
    try {
      const nuevas = await listarEscalasProductosRpc(supabaseClient, { buscar, soloPropios, despues: { orden: ultima.ordenNombre, id: ultima.productoId } })
      if (mia !== peticion.current) return
      filasRef.current = [...filasRef.current, ...nuevas]
      setTandas({ filas: filasRef.current, hayMas: nuevas.length === TANDA_ESCALAS_LISTADO, cargando: false, error: null })
    } catch (error) {
      console.error('No pudimos cargar más productos.', error)
      if (mia === peticion.current) setTandas((t) => ({ ...t, cargando: false, error: 'mas' }))
    }
  }, [buscar, soloPropios])

  // Tras guardar una casilla: se actualiza esa fila en su lugar (sin reiniciar la lista ni perder la posición) y se recuentan los totales.
  const actualizarFila = useCallback((productoId: string, escalas: EscalaPropia[]) => {
    filasRef.current = filasRef.current.map((f) => (f.productoId === productoId ? { ...f, escalas } : f))
    setTandas((t) => ({ ...t, filas: filasRef.current }))
    contarFiltro()
  }, [contarFiltro])

  // Tras editar la ficha: relee lo ya cargado sin vaciarlo (hasta 200 filas; más allá solo se recuentan los totales).
  const refrescar = useCallback(async () => {
    contarFiltro()
    const n = filasRef.current.length
    if (n === 0 || n > 200) return
    const mia = peticion.current
    try {
      const filas = await listarEscalasProductosRpc(supabaseClient, { buscar, soloPropios, despues: null }, n)
      if (mia !== peticion.current) return
      filasRef.current = filas
      setTandas((t) => ({ ...t, filas }))
    } catch (error) {
      console.error('No pudimos refrescar los productos.', error)
    }
  }, [buscar, soloPropios, contarFiltro])

  useEffect(() => { void cargarPrimera() }, [cargarPrimera])

  return { ...tandas, contadores, cargarPrimera, cargarMas, actualizarFila, refrescar }
}
