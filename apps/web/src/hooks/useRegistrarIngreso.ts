import { useCallback, useState } from 'react'
import { supabaseClient } from '../lib/supabase'
import { listarDepositosActivos } from '../lib/depositos'
import { CODIGO_DEPOSITO_NO_DISPONIBLE, type LineaIngreso, lineasParaRpc } from '../lib/ingresos'

export type ParametrosRegistrarIngreso = {
  empresaId: string | null
  nombreCompraId?: string | null
  depositoId: string
  proveedorId: string
  fecha: string
  comprobante: string
  lineas: LineaIngreso[]
  actualizarCosto: boolean
  claveIdempotencia: string
  // F-PRV-11: orden de compra que este ingreso recibe; se manda solo si hay una.
  ordenCompraId?: string | null
}

export type IngresoRegistrado = {
  id: string
  estado: 'registrado' | 'anulado'
  fecha: string
  creado_en: string
}

// F-PRV-04: llama a la RPC atómica. La validación de negocio y los permisos viven en
// la base; este hook solo traduce el formulario y expone el estado de envío.
export function useRegistrarIngreso() {
  const [enviando, setEnviando] = useState(false)

  const registrar = useCallback(async (parametros: ParametrosRegistrarIngreso) => {
    setEnviando(true)
    try {
      const argumentos = {
        p_empresa: parametros.empresaId,
        p_nombre_compra: parametros.nombreCompraId ?? null,
        p_proveedor: parametros.proveedorId,
        p_fecha: parametros.fecha,
        p_comprobante: parametros.comprobante.trim() === '' ? null : parametros.comprobante.trim(),
        p_lineas: lineasParaRpc(parametros.lineas),
        p_actualizar_costo: parametros.actualizarCosto,
        p_clave_idempotencia: parametros.claveIdempotencia,
        ...(parametros.ordenCompraId ? { p_orden_compra: parametros.ordenCompraId } : {}),
      }
      let respuesta = await supabaseClient.rpc('registrar_ingreso_mercaderia', { ...argumentos, p_deposito: parametros.depositoId })
      // El panel se publica antes que la migración: la base anterior no conoce `p_deposito` (PGRST202, no movió nada).
      // Solo se reintenta sin él si lo elegido sigue siendo el depósito por defecto, que es adonde entraría.
      if (respuesta.error?.code === 'PGRST202') {
        const activos = await listarDepositosActivos()
        if (activos.find((deposito) => deposito.por_defecto)?.id !== parametros.depositoId) {
          return { ok: false as const, error: { code: CODIGO_DEPOSITO_NO_DISPONIBLE } }
        }
        respuesta = await supabaseClient.rpc('registrar_ingreso_mercaderia', argumentos)
      }
      const { data, error } = respuesta
      if (error) return { ok: false as const, error }
      return { ok: true as const, data: data as unknown as IngresoRegistrado }
    } catch (error) {
      return { ok: false as const, error }
    } finally {
      setEnviando(false)
    }
  }, [])

  return { registrar, enviando }
}
