import { useEffect, useRef, useState } from 'react'
import { leerDolarDeProveedor } from '../lib/precios'
import { supabaseClient } from '../lib/supabase'

type Lectura = { proveedorId: string; valor: number | null; fallo: boolean }

// Dólar con el que se calculan los productos en USD del proveedor elegido en el formulario (F-PRE-18b): el de su tipo
// o su valor propio; null si no hay proveedor, no trabaja en dólares con uno propio o falla la lectura (entonces rige el
// General). «Última petición gana»; solo vale la lectura del proveedor que está elegido ahora. Un error no se traga: queda
// en `hayError` y en consola, y el formulario cae al General.
export function useDolarProveedor(proveedorId: string, activo: boolean) {
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const ultimaPeticion = useRef(0)

  useEffect(() => {
    const peticion = ++ultimaPeticion.current
    if (!activo || proveedorId === '') return
    leerDolarDeProveedor(supabaseClient, proveedorId)
      .then((valor) => {
        if (peticion === ultimaPeticion.current) setLectura({ proveedorId, valor, fallo: false })
      })
      .catch((error) => {
        console.error('No pudimos leer el dólar del proveedor; se usa el General.', error)
        if (peticion === ultimaPeticion.current) setLectura({ proveedorId, valor: null, fallo: true })
      })
  }, [proveedorId, activo])

  const vigente = activo && proveedorId !== '' && lectura !== null && lectura.proveedorId === proveedorId ? lectura : null
  return { valor: vigente?.valor ?? null, hayError: vigente?.fallo ?? false }
}
