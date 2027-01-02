import { Box, Link, Stack, Typography } from '@mui/material'
import { Link as RouterLink } from 'react-router'
import { EtiquetaEstado } from '../../components/base/EtiquetaEstado'
import { ETIQUETA_CANAL_COMPRA, textoCompras, type OpinionPanel } from '../../lib/opiniones'

const fechaLarga = (fecha: string) => {
  const [anio, mes, dia] = fecha.slice(0, 10).split('-')
  return anio && mes && dia ? `${dia}/${mes}/${anio}` : fecha
}

// Recuadro del cliente (solo panel): nombre completo, correo y N.º de cliente, y las compras de ESTE producto por ESTE cliente.
// Nunca llega a la tienda. Los textos son texto plano (nada se interpreta como HTML).
export function RecuadroCliente({ opinion }: { opinion: OpinionPanel }) {
  const { compras } = opinion
  const datos = [opinion.cliente_nombre, opinion.cliente_correo, opinion.cliente_numero !== null ? `Cliente N.º ${opinion.cliente_numero}` : null]
    .filter(Boolean)
    .join(' · ')
  return (
    <Box
      aria-label={`Datos del cliente de la opinión de ${opinion.cliente_nombre}`}
      role="group"
      sx={{ mt: 1.5, border: 1, borderColor: 'divider', borderRadius: (tema) => `${tema.shape.borderRadius}px`, px: 1.75, py: 1.25, bgcolor: 'background.default', maxWidth: '100%' }}
    >
      <Typography variant="body2" sx={{ overflowWrap: 'anywhere' }}>{datos}</Typography>
      {compras.compras > 0 ? (
        <>
          <Typography variant="caption" color="text.secondary" component="p" sx={{ my: 0.5 }}>
            Compró este producto: <Box component="b">{textoCompras(compras)}</Box> · visible solo en el panel
          </Typography>
          <Box component="ul" aria-label="Compras del producto" sx={{ listStyle: 'none', m: 0, p: 0 }}>
            {compras.filas.map((compra) => (
              <Stack component="li" key={compra.comprobante_id} direction="row" spacing={2} useFlexGap flexWrap="wrap" sx={{ py: 0.5, borderTop: 1, borderColor: 'divider', fontVariantNumeric: 'tabular-nums' }}>
                <Typography variant="caption" component="span">{fechaLarga(compra.fecha)}</Typography>
                <Typography variant="caption" component="span" sx={{ fontWeight: 600 }}>{compra.cantidad} u.</Typography>
                <Link component={RouterLink} to={`/ventas/comprobantes/${compra.comprobante_id}`} variant="caption" underline="hover" sx={{ fontWeight: 600 }}>
                  {compra.comprobante_numero}
                </Link>
                {compra.canal ? <Typography variant="caption" color="text.secondary" component="span">{ETIQUETA_CANAL_COMPRA[compra.canal]}</Typography> : null}
              </Stack>
            ))}
          </Box>
          {compras.omitidas > 0 ? (
            <Typography variant="caption" color="text.secondary" component="p" sx={{ mt: 0.5 }}>
              y {compras.omitidas} {compras.omitidas === 1 ? 'compra más' : 'compras más'} (se muestran las más recientes)
            </Typography>
          ) : null}
        </>
      ) : (
        <Box sx={{ mt: 0.75 }}><EtiquetaEstado texto="No registra compras de este producto" variante="aviso" /></Box>
      )}
    </Box>
  )
}
