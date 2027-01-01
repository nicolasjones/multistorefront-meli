import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type ConceptoEscala,
  type DatosConcepto,
  type ModoCambioConcepto,
  aplicarCambioConceptoRpc,
  contarImpactoConceptoRpc,
  eliminarConceptoEscalaRpc,
  listarImpactoConceptoRpc,
  guardarConceptoEscalaRpc,
  listarConceptosEscalaRpc,
  mensajeDeErrorConcepto,
} from '../lib/conceptosEscala'
import { supabaseClient } from '../lib/supabase'
import { useOrganizacionDeTrabajo } from './useOrganizacionDeTrabajo'

export type ResultadoEscrituraConcepto = { ok: true } | { ok: false; mensaje: string }

// Conceptos de escala de la ORGANIZACIÓN (F-PRE-26). No dependen de la empresa: cambiar la empresa activa no los recarga ni toca el
// diálogo abierto (Empresa activa: no aplica). «Última petición gana»; un error no se traga. `habilitado` en false no llama a la base.
export function useConceptosEscala(habilitado = true) {
  const { organizacionId } = useOrganizacionDeTrabajo()
  const [conceptos, setConceptos] = useState<ConceptoEscala[]>([])
  const [cargando, setCargando] = useState(habilitado)
  const [hayError, setHayError] = useState(false)
  const [escribiendo, setEscribiendo] = useState(false)
  const ultimaPeticion = useRef(0)

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    setHayError(false)
    try {
      const resultado = await listarConceptosEscalaRpc(supabaseClient)
      if (peticion === ultimaPeticion.current) setConceptos(resultado)
      return resultado
    } catch (error) {
      console.error('No pudimos leer los conceptos de escala.', error)
      if (peticion === ultimaPeticion.current) {
        setConceptos([])
        setHayError(true)
      }
      return null
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [])

  useEffect(() => {
    setConceptos([])
    if (habilitado) void cargar()
    else ultimaPeticion.current++
  }, [cargar, organizacionId, habilitado])

  const escribir = useCallback(async (accion: () => Promise<unknown>, falla: string): Promise<ResultadoEscrituraConcepto> => {
    setEscribiendo(true)
    try {
      await accion()
      await cargar()
      return { ok: true }
    } catch (error) {
      console.error(falla, error)
      const detalle = error as { code?: string; message?: string; hint?: string }
      // Otra persona cambió, borró o empezó a usar el concepto: se relee el catálogo para que el reintento parta de lo vigente.
      if (detalle?.code === '40001' || detalle?.code === 'PT404' || detalle?.hint === 'concepto_en_uso') await cargar()
      return { ok: false, mensaje: mensajeDeErrorConcepto(detalle) }
    } finally {
      setEscribiendo(false)
    }
  }, [cargar])

  const guardar = useCallback((id: string | null, datos: DatosConcepto) => escribir(() => guardarConceptoEscalaRpc(supabaseClient, id, datos), 'No pudimos guardar el concepto de escala.'), [escribir])
  const eliminar = useCallback((id: string) => escribir(() => eliminarConceptoEscalaRpc(supabaseClient, id), 'No pudimos eliminar el concepto de escala.'), [escribir])

  const aplicarCambio = useCallback(
    (id: string, datos: DatosConcepto, actualizadoEn: string, modo: ModoCambioConcepto, productos: readonly string[]) =>
      escribir(() => aplicarCambioConceptoRpc(supabaseClient, id, datos, actualizadoEn, modo, productos), 'No pudimos aplicar el cambio del concepto de escala.'),
    [escribir],
  )
  // Lecturas del aviso (F-PRE-28): no escriben ni recargan el catálogo.
  const contarImpacto = useCallback((id: string, datos: DatosConcepto) => contarImpactoConceptoRpc(supabaseClient, id, datos), [])
  const listarImpacto = useCallback((id: string, datos: DatosConcepto, buscar: string, despues: string | null) => listarImpactoConceptoRpc(supabaseClient, id, datos, buscar, despues), [])

  return { conceptos, cargando: habilitado && cargando, hayError, escribiendo, recargar: cargar, guardar, eliminar, aplicarCambio, contarImpacto, listarImpacto }
}
