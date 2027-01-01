import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { revisionEmpresaActiva, suscribirEmpresaActiva } from '../lib/empresaActivaRevision'
import { supabaseClient } from '../lib/supabase'

export const MAXIMO_OPCIONES_COMPRA = 50
const ESPERA_BUSQUEDA_MS = 250

// Un nombre agregado desde una instancia («Compra a nombre de») recarga las demás («Ver compras de»).
let revisionNombres = 0
const suscriptoresNombres = new Set<() => void>()
const suscribirNombres = (suscriptor: () => void) => {
  suscriptoresNombres.add(suscriptor)
  return () => { suscriptoresNombres.delete(suscriptor) }
}
const leerRevisionNombres = () => revisionNombres
function avisarNombreAgregado() {
  revisionNombres += 1
  for (const suscriptor of suscriptoresNombres) suscriptor()
}

// Opción de «Compra a nombre de» (F-STK-20): una empresa accesible o un nombre de la organización
// (Todas las empresas, Mercado Libre y los agregados). Un nombre es solo un nombre: no es una empresa.
export type OpcionCompra = {
  id: string
  tipo: 'empresa' | 'todas' | 'mercado_libre' | 'agregado'
  nombre: string
}

// Lista de `listar_opciones_compra` con búsqueda en el servidor y alta de nombres con `crear_nombre_compra`.
// La lista se vuelve a pedir cuando cambia la empresa activa de la barra superior.
export function useOpcionesCompra() {
  const [opciones, setOpciones] = useState<OpcionCompra[]>([])
  const [cargando, setCargando] = useState(true)
  const [hayError, setHayError] = useState(false)
  const [texto, setTexto] = useState('')
  const revision = useSyncExternalStore(suscribirEmpresaActiva, revisionEmpresaActiva, revisionEmpresaActiva)
  const nombres = useSyncExternalStore(suscribirNombres, leerRevisionNombres, leerRevisionNombres)
  // Texto con el que se pidió la lista que se está mostrando.
  const [textoCargado, setTextoCargado] = useState<string | null>(null)
  const ultimaPeticion = useRef(0)

  const cargar = useCallback(async (busqueda: string) => {
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    try {
      const { data, error } = await supabaseClient.rpc('listar_opciones_compra', { p_buscar: busqueda.trim() === '' ? null : busqueda.trim() })
      if (error) throw error
      if (peticion !== ultimaPeticion.current) return
      setOpciones((data ?? []) as unknown as OpcionCompra[])
      setTextoCargado(busqueda.trim())
      setHayError(false)
    } catch (error) {
      console.error('No pudimos cargar las opciones de «Compra a nombre de».', error)
      if (peticion !== ultimaPeticion.current) return
      setOpciones([])
      setHayError(true)
    }
    if (peticion === ultimaPeticion.current) setCargando(false)
  }, [])

  useEffect(() => {
    const espera = setTimeout(() => void cargar(texto), texto === '' ? 0 : ESPERA_BUSQUEDA_MS)
    return () => clearTimeout(espera)
    // `revision` y `nombres` solo disparan la recarga (cambio de empresa activa o nombre agregado).
  }, [cargar, texto, revision, nombres])

  const crear = useCallback(async (nombre: string): Promise<OpcionCompra> => {
    const { data, error } = await supabaseClient.rpc('crear_nombre_compra', { p_nombre: nombre })
    if (error) throw error
    const fila = data as unknown as { id: string; nombre: string; tipo: OpcionCompra['tipo'] }
    avisarNombreAgregado()
    return { id: fila.id, nombre: fila.nombre, tipo: fila.tipo }
  }, [])

  return {
    opciones,
    cargando,
    hayError,
    truncado: texto.trim() === '' && opciones.length >= MAXIMO_OPCIONES_COMPRA,
    // La lista está entera: sin búsqueda y sin recorte. Solo entonces «no está» significa «no existe».
    completa: textoCargado === '' && texto.trim() === '' && opciones.length < MAXIMO_OPCIONES_COMPRA,
    buscar: setTexto,
    crear,
    recargar: () => cargar(texto),
  }
}
