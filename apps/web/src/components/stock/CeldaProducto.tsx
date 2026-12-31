import { Stack, Typography } from '@mui/material'
import { MiniaturaProducto } from '../base/MiniaturaProducto'
import { tokens } from '../../tema/tokens'

type Props = { nombre: string; sku: string | null; categoria?: string | null; imagen?: string }

// Celda «Producto» de las pantallas de Stock (prototipo): miniatura, nombre y «SKU · categoría».
export function CeldaProducto({ nombre, sku, categoria, imagen }: Props) {
  return (
    <Stack direction="row" spacing={1.5} alignItems="center">
      <MiniaturaProducto alt="" src={imagen} />
      <Stack spacing={0} sx={{ minWidth: (tema) => tema.spacing(22) }}>
        <Typography variant="b" sx={{ fontWeight: tokens.tipografia.pesoEnfasis }}>{nombre}</Typography>
        <Typography variant="xs">{`${sku ?? '—'} · ${categoria ?? 'Sin categoría'}`}</Typography>
      </Stack>
    </Stack>
  )
}
