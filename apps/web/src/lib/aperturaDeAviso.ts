// MSF-1142: una apertura desde la campana activa la empresa del contenido y navega al detalle (`/consultas?consulta=<id>`). Las
// pantallas que cierran su detalle al cambiar la empresa activa (Consultas) lo harían justo después de la navegación; esta marca
// les dice que ESE cambio de empresa (a esa empresa, dentro de unos segundos) lo produjo la apertura de un aviso y que el detalle
// pedido debe quedar abierto. La marca se consume al usarla: un segundo cambio de empresa a mano cierra el detalle como siempre.
const VIGENCIA_MS = 10_000
let marca: { empresaId: string; en: number } | null = null

export function registrarAperturaDeAviso(empresaId: string, ahora: number = Date.now()): void {
  marca = { empresaId, en: ahora }
}

export function anularAperturaDeAviso(): void {
  marca = null
}

// `true` una sola vez: si hay una apertura reciente hacia `empresaId`. Cualquier otra consulta la deja igual o la vence.
export function consumirAperturaDeAviso(empresaId: string | null, ahora: number = Date.now()): boolean {
  if (marca === null) return false
  const vigente = ahora - marca.en <= VIGENCIA_MS
  const coincide = empresaId !== null && marca.empresaId === empresaId
  if (!vigente || coincide) {
    const usar = vigente && coincide
    marca = null
    return usar
  }
  return false
}
