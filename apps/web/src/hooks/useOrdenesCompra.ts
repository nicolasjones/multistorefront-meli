import { useCallback, useEffect, useRef, useState } from 'react'
import { supabaseClient } from '../lib/supabase'
import type { EstadoOrdenCompra, ItemParaRpc } from '../lib/ordenesCompra'

export const TAMANO_PAGINA_ORDENES = 25

// Fila del listado de órdenes (`listar_ordenes_compra`): una por orden. `proveedor` nulo = «Sin definir».
export type OrdenFila = {
  orden_id: string
  numero: number
  fecha: string
  estado: EstadoOrdenCompra
  proveedor: string | null
  empresa: string
  pedido_por_nombre: string | null
  unidades: number
  fecha_recepcion: string | null
  motivo_anulacion: string | null
  // Ingreso de mercadería que recibió la orden (F-PRV-11); nulo si no vino de un ingreso.
  ingreso_id: string | null
  ingreso_fecha: string | null
  total: number | string
}

// Detalle de la orden (`detalle_orden_compra`).
export type LineaOrdenDetalle = {
  producto_id: string
  producto_nombre: string
  producto_sku: string | null
  cantidad: number
}

export type DetalleOrden = {
  id: string
  numero: number
  fecha: string
  estado: EstadoOrdenCompra
  observaciones: string | null
  fecha_recepcion: string | null
  motivo_anulacion: string | null
  empresa: string | null
  proveedor_id: string | null
  proveedor: string | null
  pedido_por: string | null
  pedido_por_nombre: string | null
  ingreso_id: string | null
  ingreso_fecha: string | null
  lineas: LineaOrdenDetalle[]
}

// Producto en alerta de reposición de un proveedor (`productos_en_reposicion_de_proveedor`).
export type ProductoEnReposicion = {
  producto_id: string
  nombre: string
  sku: string | null
  disponible: number
  minimo: number
  estado: 'sin_stock' | 'stock_bajo'
  cantidad_sugerida: number
}

export type FiltrosOrdenes = {
  estado?: EstadoOrdenCompra | null
  empresaId?: string | null
  pagina: number
  tamano?: number
}

// Listado por tandas en servidor (F-PRV-09, F-PRV-10). `pagina` es el número de tanda (1, 2, …): la pantalla
// las acumula con `useListadoAcumulado` y la base recibe `p_desde`/`p_limite`. «Última petición gana»: una
// respuesta vieja no pisa a una más nueva cuando cambian el filtro o la tanda.
export function useOrdenesCompra({
  estado = null, empresaId = null, pagina, tamano = TAMANO_PAGINA_ORDENES,
}: FiltrosOrdenes) {
  const [filas, setFilas] = useState<OrdenFila[] | null>(null)
  const [total, setTotal] = useState(0)
  const [hayError, setHayError] = useState(false)
  const [cargando, setCargando] = useState(false)
  const ultimaPeticion = useRef(0)

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setHayError(false)
    setCargando(true)
    try {
      const { data, error } = await supabaseClient.rpc('listar_ordenes_compra', {
        p_estado: estado,
        p_empresa: empresaId || null,
        p_desde: (pagina - 1) * tamano,
        p_limite: tamano,
      })
      if (error) throw error
      if (peticion !== ultimaPeticion.current) return
      const resultado = (data ?? []) as unknown as OrdenFila[]
      setFilas(resultado)
      setTotal(resultado.length > 0 ? Number(resultado[0].total) : 0)
    } catch (error) {
      console.error('No pudimos cargar las órdenes de compra.', error)
      if (peticion === ultimaPeticion.current) setHayError(true)
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [estado, empresaId, pagina, tamano])

  useEffect(() => {
    void cargar()
  }, [cargar])

  return { filas, total, hayError, cargando, recargar: cargar }
}

// Detalle de una orden. `null` cuando no hay ninguna abierta: no se consulta nada.
export function useDetalleOrdenCompra(ordenId: string | null) {
  const [detalle, setDetalle] = useState<DetalleOrden | null>(null)
  const [hayError, setHayError] = useState(false)
  const [cargando, setCargando] = useState(false)
  const ultimaPeticion = useRef(0)

  const cargar = useCallback(async () => {
    if (!ordenId) {
      setDetalle(null)
      return
    }
    const peticion = ++ultimaPeticion.current
    setHayError(false)
    setCargando(true)
    try {
      const { data, error } = await supabaseClient.rpc('detalle_orden_compra', { p_orden: ordenId })
      if (error) throw error
      if (peticion !== ultimaPeticion.current) return
      setDetalle((data ?? null) as DetalleOrden | null)
    } catch (error) {
      console.error('No pudimos cargar el detalle de la orden.', error)
      if (peticion === ultimaPeticion.current) setHayError(true)
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [ordenId])

  useEffect(() => {
    void cargar()
  }, [cargar])

  return { detalle, hayError, cargando, recargar: cargar }
}

// «Sumar los que están por faltar»: productos en alerta de reposición (los del proveedor elegido o, sin
// proveedor, todos) con su cantidad sugerida. Se consulta al pulsar el botón, no al abrir el diálogo.
export function useProductosEnReposicion() {
  const [cargando, setCargando] = useState(false)

  const obtener = useCallback(async (proveedorId: string | null) => {
    setCargando(true)
    try {
      const { data, error } = await supabaseClient.rpc('productos_en_reposicion_de_proveedor', {
        p_proveedor: proveedorId || null,
      })
      if (error) return { ok: false as const, error }
      return { ok: true as const, productos: (data ?? []) as unknown as ProductoEnReposicion[] }
    } catch (error) {
      return { ok: false as const, error }
    } finally {
      setCargando(false)
    }
  }, [])

  return { obtener, cargando }
}

// Producto hallado por el buscador del alta (`buscar_productos_orden_compra`): sin costos.
export type ProductoBuscado = {
  producto_id: string
  nombre: string
  sku: string | null
  disponible: number
}

export function useBuscarProductosOrden() {
  const buscar = useCallback(async (texto: string) => {
    try {
      const { data, error } = await supabaseClient.rpc('buscar_productos_orden_compra', { p_texto: texto })
      if (error) return { ok: false as const, error }
      return { ok: true as const, productos: (data ?? []) as unknown as ProductoBuscado[] }
    } catch (error) {
      return { ok: false as const, error }
    }
  }, [])

  return { buscar }
}

// Persona que puede figurar como «Pedido por» (`listar_personas_orden_compra`): nombre y rol, nunca el correo.
export type PersonaOrden = {
  user_id: string
  nombre: string
  rol: string
  es_actual: boolean
}

// Personas con acceso a Stock (y a la empresa de la compra, si ya se eligió). «Última petición gana».
export function usePersonasOrdenCompra(empresaId: string) {
  const [personas, setPersonas] = useState<PersonaOrden[]>([])
  const [cargando, setCargando] = useState(false)
  const [hayError, setHayError] = useState(false)
  const ultimaPeticion = useRef(0)

  useEffect(() => {
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    setHayError(false)
    void (async () => {
      try {
        const { data, error } = await supabaseClient.rpc('listar_personas_orden_compra', { p_empresa: empresaId || null })
        if (error) throw error
        if (peticion === ultimaPeticion.current) setPersonas((data ?? []) as unknown as PersonaOrden[])
      } catch (error) {
        console.error('No pudimos cargar las personas para «Pedido por».', error)
        if (peticion === ultimaPeticion.current) {
          setPersonas([])
          setHayError(true)
        }
      } finally {
        if (peticion === ultimaPeticion.current) setCargando(false)
      }
    })()
    return () => {
      ultimaPeticion.current += 1
    }
  }, [empresaId])

  return { personas, cargando, hayError }
}

// Alta de la orden. La base valida empresa, proveedor (opcional), fecha, productos, «pedido por» y permiso.
export function useCrearOrdenCompra() {
  const [enviando, setEnviando] = useState(false)

  const crear = useCallback(async (datos: {
    empresa_id: string
    proveedor_id: string
    fecha: string
    pedido_por: string
    observaciones: string
    items: ItemParaRpc[]
  }) => {
    setEnviando(true)
    try {
      const { data, error } = await supabaseClient.rpc('crear_orden_compra', {
        p_empresa: datos.empresa_id,
        p_proveedor: datos.proveedor_id || null,
        p_fecha: datos.fecha,
        p_observaciones: datos.observaciones.trim() || null,
        p_items: datos.items,
        p_pedido_por: datos.pedido_por || null,
      })
      if (error) return { ok: false as const, error }
      return { ok: true as const, id: String(data) }
    } catch (error) {
      return { ok: false as const, error }
    } finally {
      setEnviando(false)
    }
  }, [])

  return { crear, enviando }
}

// Recepción y anulación. La base valida el estado actual y el motivo.
export function useCambiarEstadoOrdenCompra() {
  const [enviando, setEnviando] = useState(false)

  const cambiar = useCallback(async (ordenId: string, estado: 'recibida' | 'anulada', motivo?: string) => {
    setEnviando(true)
    try {
      const { error } = await supabaseClient.rpc('cambiar_estado_orden_compra', {
        p_orden: ordenId,
        p_estado: estado,
        p_fecha_recepcion: null,
        p_motivo: motivo?.trim() || null,
      })
      if (error) return { ok: false as const, error }
      return { ok: true as const }
    } catch (error) {
      return { ok: false as const, error }
    } finally {
      setEnviando(false)
    }
  }, [])

  return { cambiar, enviando }
}

// Definir el proveedor de una orden emitida que no lo tenía (F-PRV-10). La base valida el estado y el proveedor.
export function useDefinirProveedorOrden() {
  const [enviando, setEnviando] = useState(false)

  const definir = useCallback(async (ordenId: string, proveedorId: string) => {
    setEnviando(true)
    try {
      const { error } = await supabaseClient.rpc('definir_proveedor_orden_compra', {
        p_orden: ordenId,
        p_proveedor: proveedorId,
      })
      if (error) return { ok: false as const, error }
      return { ok: true as const }
    } catch (error) {
      return { ok: false as const, error }
    } finally {
      setEnviando(false)
    }
  }, [])

  return { definir, enviando }
}
