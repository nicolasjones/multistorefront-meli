import { Box, Button, Stack, Typography } from '@mui/material'
import { ContenidoAdaptable, type ColumnaAdaptable } from '../pagina/ContenidoAdaptable'
import type { ResumenMensajeroMercaderia } from '../../lib/ventas/enviosMotoMercaderia'

type Props = {
  filas: ReadonlyArray<ResumenMensajeroMercaderia>
  cargando: boolean
  // `true` cuando la consulta falló: se ofrece reintentar.
  error: boolean
  onReintentar: () => void
}

const columnas: ColumnaAdaptable<ResumenMensajeroMercaderia>[] = [
  { clave: 'mensajero', encabezado: 'Mensajero', render: (f) => <Typography component="span" fontWeight={600}>{f.mensajero}</Typography> },
  { clave: 'en_calle', encabezado: 'Unidades en la calle', align: 'right', render: (f) => f.en_calle },
  { clave: 'no_aparecieron', encabezado: 'No aparecieron', align: 'right', render: (f) => f.no_aparecieron },
]

// Mercadería en la calle por mensajero (F-VTA-51), debajo de la tabla de envíos. Solo lee: se recalcula con cada cierre.
export function ResumenMercaderiaMotos({ filas, cargando, error, onReintentar }: Props) {
  if (error) {
    return (
      <Stack direction="row" spacing={1} alignItems="center" role="alert">
        <Typography variant="s">No pudimos calcular la mercadería por mensajero.</Typography>
        <Button size="small" onClick={onReintentar}>Reintentar</Button>
      </Stack>
    )
  }
  if (cargando && filas.length === 0) {
    return <Typography variant="s" role="status">Calculando la mercadería por mensajero…</Typography>
  }
  if (filas.length === 0) {
    return <Typography variant="s">Ningún mensajero tiene mercadería en la calle ni sin aparecer.</Typography>
  }
  return (
    <Box aria-busy={cargando}>
      <ContenidoAdaptable
        items={[...filas]}
        columnas={columnas}
        obtenerClave={(f) => f.mensajero.toLowerCase()}
        etiquetaTabla="Mercadería por mensajero"
      />
    </Box>
  )
}
