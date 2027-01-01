import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { revisionEmpresaActiva, suscribirEmpresaActiva } from '../lib/empresaActivaRevision'
import { listarDepositosActivos, type DepositoOpcion } from '../lib/depositos'

// Depósitos activos como destino del ingreso. Mientras la persona no elija, vale el depósito por defecto; si el elegido
// deja de estar disponible no se lo reemplaza solo: hay que elegir otro (la mercadería nunca cambia de destino sin aviso).
export function useDepositosDestino() {
  const [depositos, setDepositos] = useState<DepositoOpcion[]>([])
  const [elegidoId, setElegidoId] = useState<string | null>(null)
  const [hayError, setHayError] = useState(false)
  const [vuelta, setVuelta] = useState(0)
  const revisionEmpresa = useSyncExternalStore(suscribirEmpresaActiva, revisionEmpresaActiva, revisionEmpresaActiva)

  useEffect(() => {
    let vigente = true
    listarDepositosActivos()
      .then((lista) => {
        if (!vigente) return
        setDepositos(lista)
        setHayError(false)
        setElegidoId((actual) => actual ?? lista.find((deposito) => deposito.por_defecto)?.id ?? null)
      })
      .catch((error) => {
        console.error('No pudimos cargar los depósitos de destino.', error)
        if (!vigente) return
        setDepositos([])
        setHayError(true)
      })
    return () => { vigente = false }
  }, [vuelta, revisionEmpresa])

  const elegido = depositos.find((deposito) => deposito.id === elegidoId) ?? null
  const recargar = useCallback(() => setVuelta((valor) => valor + 1), [])

  return {
    depositos,
    elegido,
    elegir: setElegidoId,
    faltaElegir: depositos.length > 0 && elegido === null,
    hayError,
    recargar,
    revisionEmpresa,
  }
}
