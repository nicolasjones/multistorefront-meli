import { Chip } from '@mui/material'
import { marcaDeStock, type EstadoStock } from '../../lib/ventasMostrador'

export type Props = { estado: EstadoStock; disponible: number; cantidad?: number }

// Marca de stock de la venta de mostrador (F-VTA-41): chip con el estado en texto, no solo en color. Con `cantidad` (una línea de la venta)
// suma «Hay N» cuando se pide más de lo que hay.
export function MarcaStock({ estado, disponible, cantidad }: Props) {
  const marca = marcaDeStock(estado, disponible, cantidad)
  return <Chip size="small" color={marca.color} variant={marca.color === 'default' ? 'outlined' : 'filled'} label={marca.texto} />
}
