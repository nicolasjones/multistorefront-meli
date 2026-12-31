import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type ErrorServidor,
  type ParametrosAsignacion,
  type ProveedorDolar,
  asignarDolarProveedorRpc,
  exigeConfirmacion,
  listarProveedoresDolarRpc,
  mensajeDeErrorDolar,
  textoAlertaConfirmacion,
} from '../lib/cotizacionProveedor'
import { supabaseClient } from '../lib/supabase'
import { useOrganizacionDeTrabajo } from './useOrganizacionDeTrabajo'

export type ResultadoAsignacion =
  | { ok: true }
  | { ok: false; mensaje: string; requiereConfirmar: boolean }

// Proveedores con su moneda y dólar (F-PRE-16, FR-003). Es de la organización pero la columna `Cotización` de quien
// usa el General sigue a la empresa activa: se recarga al cambiar la organización o la empresa (Principio VIII).
// `empresaId` null = sin empresa elegida. «Última petición gana»; un error no se traga.
export function useProveedoresDolar(empresaId: string | null, habilitado = true) {
  const { organizacionId } = useOrganizacionDeTrabajo()
  const [proveedores, setProveedores] = useState<ProveedorDolar[]>([])
  const [cargando, setCargando] = useState(habilitado)
  const [hayError, setHayError] = useState(false)
  const [asignando, setAsignando] = useState(false)
  const ultimaPeticion = useRef(0)

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    setHayError(false)
    try {
      const resultado = await listarProveedoresDolarRpc(supabaseClient, empresaId)
      if (peticion === ultimaPeticion.current) setProveedores(resultado)
    } catch (error) {
      console.error('No pudimos leer los proveedores y su dólar.', error)
      if (peticion === ultimaPeticion.current) {
        setProveedores([])
        setHayError(true)
      }
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [empresaId])

  useEffect(() => {
    // Nunca muestra los proveedores de la organización o empresa anterior mientras llegan los nuevos.
    setProveedores([])
    if (habilitado) void cargar()
    else ultimaPeticion.current++
  }, [cargar, organizacionId, habilitado])

  const asignar = useCallback(async (parametros: ParametrosAsignacion): Promise<ResultadoAsignacion> => {
    setAsignando(true)
    try {
      await asignarDolarProveedorRpc(supabaseClient, parametros)
      await cargar()
      return { ok: true }
    } catch (error) {
      const falla = error as ErrorServidor
      if (exigeConfirmacion(falla)) return { ok: false, mensaje: textoAlertaConfirmacion(falla), requiereConfirmar: true }
      console.error('No pudimos asignar el dólar al proveedor.', error)
      return { ok: false, mensaje: mensajeDeErrorDolar(falla), requiereConfirmar: false }
    } finally {
      setAsignando(false)
    }
  }, [cargar])

  return { proveedores, cargando: habilitado && cargando, hayError, asignando, recargar: cargar, asignar }
}
