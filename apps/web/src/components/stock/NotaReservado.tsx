import { Typography } from '@mui/material'
import { tokens } from '../../tema/tokens'

// Recuadro del prototipo que explica «Reservado» y «Mercado Libre» (RF-STK-19-7).
export function NotaReservado() {
  return (
    <Typography
      component="p"
      variant="s"
      sx={{ px: 1.75, py: 1.25, color: 'text.primary', backgroundColor: tokens.color.etiqueta.primario.fondo, borderRadius: (tema) => `${tema.shape.borderRadius}px` }}
    >
      <b>Reservado:</b> unidades vendidas «a pedido» que esperan mercadería. Los pedidos y presupuestos de la web no reservan.{' '}
      <b>Mercado Libre:</b> unidades publicadas en tus cuentas.
    </Typography>
  )
}
