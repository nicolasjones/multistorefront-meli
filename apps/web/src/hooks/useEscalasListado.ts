import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type ContadoresEscalasListado,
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
  const filasRef = useRef<FilaEscalasListado[]>([])

  const cargarPrimera = useCallback(async () => {
    const mia = ++peticion.current
    filasRef.current = []
    setTandas({ ...INICIAL })
    contarEscalasProductosRpc(supabaseClient, { buscar, soloPropios })
      .then((c) => { if (mia === peticion.current) setContadores(c) })
      .catch((error) => { console.error('No pudimos contar los productos con escalas.', error); if (mia === peticion.current) setContadores(null) })
    try {
      const filas = await listarEscalasProductosRpc(supabaseClient, { buscar, soloPropios, despues: null })
      if (mia !== peticion.current) return
      filasRef.current = filas
      setTandas({ filas, hayMas: filas.length === TANDA_ESCALAS_LISTADO, cargando: false, error: null })
    } catch (error) {
      console.error('No pudimos cargar los descuentos por cantidad.', error)
      if (mia === peticion.current) setTandas({ filas: [], hayMas: false, cargando: false, error: 'primera' })
    }
  }, [buscar, soloPropios])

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

  useEffect(() => { void cargarPrimera() }, [cargarPrimera])

  return { ...tandas, contadores, cargarPrimera, cargarMas }
}
