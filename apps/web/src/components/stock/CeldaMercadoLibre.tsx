import { Button, Stack, Tooltip, Typography } from '@mui/material'
import { etiquetaMercadoLibre } from '../../lib/stockCategorias'

type Props = { total: number | null | undefined; cuentas: Parameters<typeof etiquetaMercadoLibre>[1] | null | undefined }

// Celda «Mercado Libre» de las pantallas de stock (prototipo): la cifra y debajo «sin publicar» o «en N cuentas» con el detalle.
export function CeldaMercadoLibre({ total, cuentas }: Props) {
  const etiqueta = etiquetaMercadoLibre(total ?? null, cuentas ?? [])
  if (total === null || total === undefined) {
    return (
      <Stack spacing={0} alignItems="flex-end">
        <Typography variant="b">—</Typography>
        <Typography variant="xs">sin publicar</Typography>
      </Stack>
    )
  }
  if (etiqueta.cuentas.length <= 1) return <Typography variant="b">{etiqueta.texto}</Typography>
  const detalle = etiqueta.cuentas.map((cuenta) => `${cuenta.cuenta}: ${cuenta.unidades}`).join(' · ')
  return (
    <Tooltip title={detalle}>
      <Button size="small" aria-label={`${etiqueta.texto}: ${detalle}`}>{etiqueta.texto}</Button>
    </Tooltip>
  )
}
