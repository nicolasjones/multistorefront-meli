import { Button, Tooltip, Typography } from '@mui/material'
import { etiquetaMercadoLibre } from '../../lib/stockCategorias'

type Props = { total: number | null | undefined; cuentas: Parameters<typeof etiquetaMercadoLibre>[1] | null | undefined }

// Celda «Mercado Libre» de las pantallas de stock: «Sin publicar», el total o «en N cuentas» con el detalle al tocarlo.
export function CeldaMercadoLibre({ total, cuentas }: Props) {
  const etiqueta = etiquetaMercadoLibre(total ?? null, cuentas ?? [])
  if (etiqueta.cuentas.length <= 1) return <Typography variant="s">{etiqueta.texto}</Typography>
  const detalle = etiqueta.cuentas.map((cuenta) => `${cuenta.cuenta}: ${cuenta.unidades}`).join(' · ')
  return (
    <Tooltip title={detalle}>
      <Button size="small" aria-label={`${etiqueta.texto}: ${detalle}`}>{etiqueta.texto}</Button>
    </Tooltip>
  )
}
