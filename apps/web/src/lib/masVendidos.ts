// Productos más vendidos (F-STK-18, MSF-414). La RPC `public.listar_mas_vendidos_categoria`
// suma las UNIDADES de las líneas de las facturas que CUENTAN, del período
// y de las tiendas elegidas. La base manda: presupuestos, borradores y anuladas no suman, y solo
// cuentan las tiendas con `ventas` visible para quien consulta.
//
// Período (FR-404): los mismos atajos y la misma validación que el ranking de clientes
// (`periodosRanking`): zona America/Argentina/Buenos_Aires y rango máximo de 5 años. El control de la
// pantalla es una comodidad; la garantía es la revalidación del servidor.
import {
  ATAJOS_PERIODO, rangoDeAtajo, validarRango,
  type RangoFechas,
} from './periodosRanking'

export { ATAJOS_PERIODO, rangoDeAtajo, validarRango }

// 25 por página (FR-405). El servidor acepta hasta 200.
export const TAMANO_PAGINA_MAS_VENDIDOS = 25

/** El período por defecto del reporte: el mes en curso (misma zona que el ranking de clientes). */
export function periodoInicial(): RangoFechas {
  return rangoDeAtajo('este-mes')
}
