// MSF-1142 (F-NOT-03): el destino de un aviso llega de la base como ruta interna; el cliente lo revalida antes de navegar
// (defensa en profundidad: una fila mal escrita nunca saca a la persona del panel ni abre una ruta desconocida).
const FORMATO =
  /^\/([A-Za-z0-9_-]+(\/[A-Za-z0-9_-]+)*)?(\?[A-Za-z0-9_-]+=[A-Za-z0-9_-]+(&[A-Za-z0-9_-]+=[A-Za-z0-9_-]+)*)?$/

const LARGO_MAXIMO = 200

// Primeros segmentos de ruta del panel a los que un aviso puede llevar (vacío = Inicio). Un test comprueba que cada uno
// exista en `App.tsx`; para sumar un destino nuevo se agrega acá.
export const SEGMENTOS_DESTINO = ['', 'consultas', 'ventas', 'stock', 'rentabilidad', 'cotizacion', 'organizacion'] as const

// Claves de query que el panel acepta en un destino de aviso: `consulta` abre el detalle de una consulta y `orden` el de una orden
// de compra (aviso «Llegó tu pedido»).
const CLAVES_QUERY = ['consulta', 'orden']

export function validarDestino(destino: string | null | undefined): string | null {
  if (typeof destino !== 'string' || destino.length === 0 || destino.length > LARGO_MAXIMO) return null
  if (!FORMATO.test(destino)) return null
  const [ruta, query] = destino.split('?') as [string, string | undefined]
  const primero = ruta.split('/')[1] ?? ''
  if (!(SEGMENTOS_DESTINO as readonly string[]).includes(primero)) return null
  if (query !== undefined) {
    const claves = query.split('&').map((par) => par.split('=')[0] as string)
    if (claves.some((clave) => !CLAVES_QUERY.includes(clave))) return null
  }
  return destino
}
