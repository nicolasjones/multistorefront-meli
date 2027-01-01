import { useCallback, useEffect, useRef, useState } from 'react'
import { leerDolarDeProveedor } from '../lib/precios'
import { supabaseClient } from '../lib/supabase'

type Lectura = { proveedorId: string; valor: number | null; fallo: boolean }

// Dólar con el que se calculan los productos en USD del proveedor elegido en el formulario: el de su tipo o su valor
// propio; `valor` es null si no hay proveedor o no trabaja en dólares con uno propio (rige el General). «Última petición
// gana»; solo vale la lectura del proveedor que está elegido ahora. Mientras se lee `cargando` es true y si falla `hayError`
// es true (el formulario avisa y ofrece `reintentar`: no muestra el General, porque el servidor guarda con el dólar del proveedor).
export function useDolarProveedor(proveedorId: string, activo: boolean) {
  const [lectura, setLectura] = useState<Lectura | null>(null)
  const [intento, setIntento] = useState(0)
  const ultimaPeticion = useRef(0)

  useEffect(() => {
    const peticion = ++ultimaPeticion.current
    if (!activo || proveedorId === '') return
    leerDolarDeProveedor(supabaseClient, proveedorId)
      .then((valor) => {
        if (peticion === ultimaPeticion.current) setLectura({ proveedorId, valor, fallo: false })
      })
      .catch((error) => {
        console.error('No pudimos leer el dólar del proveedor.', error)
        if (peticion === ultimaPeticion.current) setLectura({ proveedorId, valor: null, fallo: true })
      })
  }, [proveedorId, activo, intento])

  const reintentar = useCallback(() => {
    setLectura(null)
    setIntento((n) => n + 1)
  }, [])

  const consulta = activo && proveedorId !== ''
  const vigente = consulta && lectura !== null && lectura.proveedorId === proveedorId ? lectura : null
  return {
    valor: vigente?.valor ?? null,
    cargando: consulta && vigente === null,
    hayError: vigente?.fallo ?? false,
    reintentar,
  }
}
