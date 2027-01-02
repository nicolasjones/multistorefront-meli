import { useCallback, useEffect, useState } from 'react'
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, Stack, Typography } from '@mui/material'
import { etiquetaDeMotivo, codigoDeError, type EnvioMoto } from '../../lib/ventas/enviosMoto'
import { ETIQUETA_RESULTADO, listarItemsEnvioMoto, type ItemEnvioMoto } from '../../lib/ventas/enviosMotoMercaderia'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { TituloDialogo } from '../base/TituloDialogo'

type Props = {
  open: boolean
  envio: EnvioMoto
  onCerrar: () => void
}

// Diálogo «Mercadería del envío» (MSF-1122): lo que lleva la moto y lo que trajo del cliente. En esta entrega es de
// solo lectura (los botones de cierre por producto llegan con F-VTA-50); la base acota la lectura a la tienda del envío.
export function MercaderiaEnvioMotoDialog({ open, envio, onCerrar }: Props) {
  const [items, setItems] = useState<ItemEnvioMoto[] | null>(null)
  const [error, setError] = useState(false)

  const cargar = useCallback(async () => {
    setError(false)
    setItems(null)
    try {
      setItems(await listarItemsEnvioMoto(envio.id))
    } catch (falla) {
      console.error('No pudimos cargar la mercadería del envío.', codigoDeError(falla))
      setError(true)
    }
  }, [envio.id])

  useEffect(() => {
    if (open) void cargar()
  }, [open, cargar])

  const lleva = (items ?? []).filter((i) => i.sentido === 'lleva')
  const trae = (items ?? []).filter((i) => i.sentido === 'trae')
  const subtitulo = `${envio.mensajero} · ${envio.cliente ?? 'Sin cliente'} · ${etiquetaDeMotivo(envio.motivo)}`

  return (
    <Dialog open={open} onClose={onCerrar} fullWidth maxWidth="sm" aria-labelledby="titulo-mercaderia-envio-moto">
      <TituloDialogo id="titulo-mercaderia-envio-moto" onCerrar={onCerrar}>Mercadería del envío</TituloDialogo>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Typography variant="s" color="text.secondary">{subtitulo}</Typography>
          {error ? (
            <Alert severity="error" action={<Button color="inherit" onClick={() => void cargar()}>Reintentar</Button>}>
              No pudimos cargar la mercadería del envío.
            </Alert>
          ) : items === null ? (
            <Box sx={{ display: 'flex', justifyContent: 'center', py: 2 }}><CircularProgress size={24} aria-label="Cargando mercadería" /></Box>
          ) : items.length === 0 ? (
            <Typography>Este envío no lleva productos.</Typography>
          ) : (
            <>
              {lleva.map((item) => (
                <Stack key={item.id} direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                  <Typography component="span">{item.producto} <b>× {item.cantidad}</b></Typography>
                  {item.resultado
                    ? <EtiquetaEstado texto={ETIQUETA_RESULTADO[item.resultado].texto} variante={ETIQUETA_RESULTADO[item.resultado].variante} />
                    : <EtiquetaEstado texto="Sin cerrar" variante="neutral" />}
                </Stack>
              ))}
              {trae.map((item) => (
                <Stack key={item.id} direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                  <Typography component="span">Trajo del cliente: {item.producto}</Typography>
                  {item.resultado
                    ? <EtiquetaEstado texto={ETIQUETA_RESULTADO[item.resultado].texto} variante={ETIQUETA_RESULTADO[item.resultado].variante} />
                    : <EtiquetaEstado texto="Sin revisar" variante="neutral" />}
                </Stack>
              ))}
            </>
          )}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onCerrar}>Listo</Button>
      </DialogActions>
    </Dialog>
  )
}
