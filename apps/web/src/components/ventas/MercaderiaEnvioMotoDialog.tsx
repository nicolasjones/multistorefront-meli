import { useCallback, useEffect, useState } from 'react'
import { Alert, Box, Button, CircularProgress, Dialog, DialogActions, DialogContent, Stack, Tooltip, Typography } from '@mui/material'
import { etiquetaDeMotivo, codigoDeError, type EnvioMoto } from '../../lib/ventas/enviosMoto'
import {
  agregarItemTraeEnvioMoto, avisoDeCierre, cerrarItemEnvioMoto, ETIQUETA_RESULTADO, listarItemsEnvioMoto, mensajeDeErrorCierre,
  type ItemEnvioMoto, type ResultadoItemEnvioMoto,
} from '../../lib/ventas/enviosMotoMercaderia'
import { buscarProductoPorCodigoBarras } from '../../lib/ventasMostrador'
import { BuscadorMostrador } from './BuscadorMostrador'
import { EtiquetaEstado } from '../base/EtiquetaEstado'
import { TituloDialogo } from '../base/TituloDialogo'

type Props = {
  open: boolean
  envio: EnvioMoto
  onCerrar: () => void
  // `ventas` en edición: se ofrecen los botones de cierre (la base además exige el rol Operador o Administrador en la tienda).
  puedeCerrar?: boolean
  // `stock` en edición: «En buen estado» suma al stock lo que trajo el cliente y la base lo exige además.
  puedeStock?: boolean
  // Avisa a la lista que cambió la mercadería (la etiqueta de la columna se calcula en el servidor).
  onCambio?: () => void
}

const BOTON: Record<'entregado' | 'volvio' | 'no_aparecio', string> = { entregado: 'Entregado', volvio: 'Volvió', no_aparecio: 'No apareció' }

const SIN_PERMISO_STOCK = 'Necesitás permiso de edición en Stock para sumar al stock lo que trajo el cliente'

// Diálogo «Mercadería del envío» (MSF-1122): lo que lleva la moto y lo que trajo del cliente, con el cierre por producto.
// La base acota la lectura a la tienda del envío y decide quién puede cerrar; sin permiso de edición se ve sin botones.
export function MercaderiaEnvioMotoDialog({ open, envio, onCerrar, puedeCerrar = false, puedeStock = false, onCambio }: Props) {
  const [items, setItems] = useState<ItemEnvioMoto[] | null>(null)
  const [error, setError] = useState(false)
  // Renglón que se está cerrando (o «trae» para el alta): evita el doble toque y deshabilita el resto.
  const [ocupado, setOcupado] = useState<string | null>(null)
  const [aviso, setAviso] = useState<{ texto: string; severidad: 'success' | 'info' | 'error' } | null>(null)
  const [agregando, setAgregando] = useState(false)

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

  const recargarSilencioso = async () => {
    try {
      setItems(await listarItemsEnvioMoto(envio.id))
    } catch (falla) {
      console.error('No pudimos recargar la mercadería del envío.', codigoDeError(falla))
    }
  }

  const cerrar = async (item: ItemEnvioMoto, resultado: ResultadoItemEnvioMoto) => {
    if (ocupado) return
    setOcupado(item.id)
    setAviso(null)
    try {
      await cerrarItemEnvioMoto(item.id, resultado)
      setAviso({ texto: avisoDeCierre(resultado, envio.motivo, envio.mensajero), severidad: 'success' })
      await recargarSilencioso()
      onCambio?.()
    } catch (falla) {
      console.error('No pudimos cerrar el producto.', codigoDeError(falla))
      setAviso({ texto: mensajeDeErrorCierre(falla, 'No pudimos cerrar el producto. Intentá de nuevo.'), severidad: 'error' })
      await recargarSilencioso()
    } finally {
      setOcupado(null)
    }
  }

  const agregarTrae = async (productoId: string) => {
    if (ocupado) return
    setOcupado('trae')
    setAviso(null)
    try {
      await agregarItemTraeEnvioMoto(envio.id, productoId)
      setAgregando(false)
      await recargarSilencioso()
      onCambio?.()
    } catch (falla) {
      console.error('No pudimos sumar el producto traído.', codigoDeError(falla))
      setAviso({ texto: mensajeDeErrorCierre(falla, 'No pudimos sumar el producto. Intentá de nuevo.', true), severidad: 'error' })
    } finally {
      setOcupado(null)
    }
  }

  const lleva = (items ?? []).filter((i) => i.sentido === 'lleva')
  const trae = (items ?? []).filter((i) => i.sentido === 'trae')
  const subtitulo = `${envio.mensajero} · ${envio.cliente ?? 'Sin cliente'} · ${etiquetaDeMotivo(envio.motivo)}`

  return (
    <Dialog open={open} onClose={onCerrar} fullWidth maxWidth="sm" aria-labelledby="titulo-mercaderia-envio-moto">
      <TituloDialogo id="titulo-mercaderia-envio-moto" onCerrar={onCerrar}>Mercadería del envío</TituloDialogo>
      <DialogContent>
        <Stack spacing={1.5} sx={{ pt: 1 }}>
          <Typography variant="s" color="text.secondary">{subtitulo}</Typography>
          {aviso ? <Alert severity={aviso.severidad} role={aviso.severidad === 'error' ? 'alert' : 'status'}>{aviso.texto}</Alert> : null}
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
                    : puedeCerrar
                      ? (
                        <Stack direction="row" spacing={0.5} role="group" aria-label={`Cerrar ${item.producto}`}>
                          {(['entregado', 'volvio', 'no_aparecio'] as const).map((r) => (
                            <Button key={r} size="small" variant="outlined" disabled={ocupado !== null} onClick={() => void cerrar(item, r)}>
                              {BOTON[r]}
                            </Button>
                          ))}
                        </Stack>
                      )
                      : <EtiquetaEstado texto="Sin cerrar" variante="neutral" />}
                </Stack>
              ))}
              {trae.map((item) => (
                <Stack key={item.id} direction="row" justifyContent="space-between" alignItems="center" spacing={1}>
                  <Typography component="span">Trajo del cliente: {item.producto}</Typography>
                  {item.resultado
                    ? <EtiquetaEstado texto={ETIQUETA_RESULTADO[item.resultado].texto} variante={ETIQUETA_RESULTADO[item.resultado].variante} />
                    : puedeCerrar
                      ? (
                        <Stack direction="row" spacing={0.5} role="group" aria-label={`Revisar ${item.producto}`}>
                          <Tooltip title={puedeStock ? '' : SIN_PERMISO_STOCK}>
                            <span>
                              <Button
                                size="small"
                                variant="outlined"
                                disabled={ocupado !== null || !puedeStock}
                                aria-describedby={puedeStock ? undefined : `sin-stock-${item.id}`}
                                onClick={() => void cerrar(item, 'buen_estado')}
                              >
                                En buen estado
                              </Button>
                            </span>
                          </Tooltip>
                          <Button size="small" variant="outlined" disabled={ocupado !== null} onClick={() => void cerrar(item, 'fallado')}>
                            Fallado
                          </Button>
                          {puedeStock ? null : <span id={`sin-stock-${item.id}`} hidden>{SIN_PERMISO_STOCK}</span>}
                        </Stack>
                      )
                      : <EtiquetaEstado texto="Sin revisar" variante="neutral" />}
                </Stack>
              ))}
            </>
          )}
          {puedeCerrar && items !== null && !error ? (
            agregando ? (
              <Stack spacing={1}>
                <BuscadorMostrador
                  empresaId={envio.empresa_id}
                  deshabilitado={ocupado !== null}
                  onAgregar={(p) => void agregarTrae(p.producto_id)}
                  onEscanear={async (codigo) => {
                    const p = await buscarProductoPorCodigoBarras(codigo)
                    if (p) await agregarTrae(p.producto_id)
                  }}
                />
                <Button size="small" onClick={() => setAgregando(false)}>Cancelar</Button>
              </Stack>
            ) : (
              <Box>
                <Button size="small" variant="outlined" disabled={ocupado !== null} onClick={() => setAgregando(true)}>
                  + Trajo un producto del cliente
                </Button>
              </Box>
            )
          ) : null}
        </Stack>
      </DialogContent>
      <DialogActions>
        <Button variant="contained" onClick={onCerrar}>Listo</Button>
      </DialogActions>
    </Dialog>
  )
}
