import { Chip } from '@mui/material'
import { marcaDeStock, type EstadoStock } from '../../lib/ventasMostrador'

export type Props = { estado: EstadoStock; disponible: number; cantidad?: number }

// Marca de stock de la venta de mostrador (F-VTA-41): chip con el estado en texto, no solo en color.
export function MarcaStock({ estado, disponible, cantidad = 1 }: Props) {
  const marca = marcaDeStock(estado, disponible, cantidad)
  return <Chip size="small" color={marca.color} variant={marca.color === 'default' ? 'outlined' : 'filled'} label={marca.texto} />
}
