import { useCallback, useEffect, useRef, useState } from 'react'
import {
  type TipoDolar,
  cambiarEstadoTipoDolarRpc,
  eliminarTipoDolarRpc,
  guardarTipoDolarRpc,
  listarTiposDolarRpc,
  mensajeDeErrorDolar,
} from '../lib/cotizacionProveedor'
import { supabaseClient } from '../lib/supabase'
import { useOrganizacionDeTrabajo } from './useOrganizacionDeTrabajo'

export type ResultadoEscrituraDolar = { ok: true } | { ok: false; mensaje: string }

// Tipos de dólar de la ORGANIZACIÓN (F-PRE-16, FR-001). No dependen de la empresa, pero se recargan igual al cambiar
// la empresa activa (Principio VIII) para no dejar números viejos (`proveedoresUsan`). «Última petición gana»; un
// error no se traga. `habilitado` en false (sin acceso o con la vista cerrada) no llama a la base.
export function useTiposDolar(habilitado = true, empresaId: string | null = null) {
  const { organizacionId } = useOrganizacionDeTrabajo()
  const [tipos, setTipos] = useState<TipoDolar[]>([])
  const [cargando, setCargando] = useState(habilitado)
  const [hayError, setHayError] = useState(false)
  const [escribiendo, setEscribiendo] = useState(false)
  const ultimaPeticion = useRef(0)

  const cargar = useCallback(async () => {
    const peticion = ++ultimaPeticion.current
    setCargando(true)
    setHayError(false)
    try {
      const resultado = await listarTiposDolarRpc(supabaseClient)
      if (peticion === ultimaPeticion.current) setTipos(resultado)
    } catch (error) {
      console.error('No pudimos leer los tipos de dólar.', error)
      if (peticion === ultimaPeticion.current) {
        setTipos([])
        setHayError(true)
      }
    } finally {
      if (peticion === ultimaPeticion.current) setCargando(false)
    }
  }, [])

  useEffect(() => {
    setTipos([])
    if (habilitado) void cargar()
    else ultimaPeticion.current++
  }, [cargar, organizacionId, empresaId, habilitado])

  const escribir = useCallback(async (accion: () => Promise<unknown>, falla: string): Promise<ResultadoEscrituraDolar> => {
    setEscribiendo(true)
    try {
      await accion()
      await cargar()
      return { ok: true }
    } catch (error) {
      console.error(falla, error)
      return { ok: false, mensaje: mensajeDeErrorDolar(error as { code?: string; message?: string }) }
    } finally {
      setEscribiendo(false)
    }
  }, [cargar])

  const crear = useCallback((nombre: string, valor: number) => escribir(() => guardarTipoDolarRpc(supabaseClient, null, nombre, valor), 'No pudimos crear el tipo de dólar.'), [escribir])
  const cambiarEstado = useCallback((id: string, activo: boolean) => escribir(() => cambiarEstadoTipoDolarRpc(supabaseClient, id, activo), 'No pudimos cambiar el estado del tipo de dólar.'), [escribir])
  const eliminar = useCallback((id: string) => escribir(() => eliminarTipoDolarRpc(supabaseClient, id), 'No pudimos eliminar el tipo de dólar.'), [escribir])

  return { tipos, cargando: habilitado && cargando, hayError, escribiendo, recargar: cargar, crear, cambiarEstado, eliminar }
}
